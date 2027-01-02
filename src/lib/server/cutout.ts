/**
 * Tách nền ảnh bìa NGAY TRÊN MÁY CHỦ WEB (Vercel), không cần mở /admin.
 * Cùng bộ tách IS-Net (Apache-2.0, ~46MB) như trong /admin, chạy bằng onnxruntime-web (WASM) trong Node.
 * File model được đóng gói kèm hàm nhờ outputFileTracingIncludes trong next.config.ts.
 */
import path from "node:path";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import type * as OrtNS from "onnxruntime-web";
import { cleanMask } from "@/lib/cutmask";
import { botDb } from "./sb-admin";

const SIDE = 1024;
const OUT_MAX = 1200;

let sessionP: Promise<{ ort: typeof OrtNS; s: OrtNS.InferenceSession }> | null = null;
function session() {
  if (!sessionP) {
    sessionP = (async () => {
      const ort = await import("onnxruntime-web");
      ort.env.wasm.numThreads = 2;
      const model = await readFile(path.join(process.cwd(), "public/models/isnet-u8.onnx"));
      const s = await ort.InferenceSession.create(model, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
      return { ort, s };
    })().catch((e) => { sessionP = null; throw e; });
  }
  return sessionP;
}

/** Ảnh (bytes) → WebP nền trong suốt, cắt sát giày. */
export async function removeBackground(input: Buffer): Promise<Buffer> {
  const { ort, s } = await session();
  const img = sharp(input, { failOn: "none" }).rotate(); // xoay theo EXIF
  const { data: small } = await img.clone().removeAlpha().resize(SIDE, SIDE, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
  const n = SIDE * SIDE;
  const f = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    f[i] = small[i * 3] / 255 - 0.5;
    f[n + i] = small[i * 3 + 1] / 255 - 0.5;
    f[2 * n + i] = small[i * 3 + 2] / 255 - 0.5;
  }
  const out = await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", f, [1, 3, SIDE, SIDE]) });
  const m = out[s.outputNames[0]].data as Float32Array;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) { if (m[i] < lo) lo = m[i]; if (m[i] > hi) hi = m[i]; }
  const mask = Buffer.alloc(n);
  for (let i = 0; i < n; i++) mask[i] = Math.round(((m[i] - lo) / (hi - lo + 1e-8)) * 255);
  if (!cleanMask(mask, SIDE, SIDE)) throw new Error("no_shoe_found");

  // ảnh gốc (tối đa 1200px) + mặt nạ cùng cỡ
  const base = img.clone().removeAlpha().resize(OUT_MAX, OUT_MAX, { fit: "inside", withoutEnlargement: true });
  const { data: rgb, info } = await base.raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height;
  const alpha = await sharp(mask, { raw: { width: SIDE, height: SIDE, channels: 1 } }).resize(W, H, { fit: "fill" }).extractChannel(0).raw().toBuffer();

  // khung sát giày (chừa 3%)
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (alpha[y * W + x] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) throw new Error("no_shoe_found");
  const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.03);
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);

  const rgba = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    rgba[i * 4] = rgb[i * 3]; rgba[i * 4 + 1] = rgb[i * 3 + 1]; rgba[i * 4 + 2] = rgb[i * 3 + 2]; rgba[i * 4 + 3] = alpha[i];
  }
  return sharp(rgba, { raw: { width: W, height: H, channels: 4 } })
    .extract({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 })
    .webp({ quality: 85, alphaQuality: 90 })
    .toBuffer();
}

/** Tách nền ảnh bìa của 1 đôi và lưu vào web. */
export async function cutCover(code: string, cover: string): Promise<string> {
  const res = await fetch(cover);
  if (!res.ok) throw new Error(`fetch_${res.status}`);
  const webp = await removeBackground(Buffer.from(await res.arrayBuffer()));
  const st = await botDb<{ url?: string; error?: string }>("store", { code, n: "cut", stamp: Date.now().toString(36), data: webp.toString("base64") });
  if (!st.url) throw new Error(st.error || "store_failed");
  const r = await botDb<{ ok?: boolean; error?: string }>("set_cutout", { code, cover, url: st.url });
  if (!r.ok) throw new Error(r.error || "set_cutout_failed");
  return st.url;
}

/** Các đôi đã có ảnh nhưng chưa tách nền. */
export async function pendingCuts(): Promise<{ code: string; cover: string }[]> {
  const r = await botDb<{ items?: { code: string; cover: string }[] }>("pending_cut", {});
  return r.items ?? [];
}
