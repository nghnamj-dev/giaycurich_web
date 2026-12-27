"use client";
/**
 * Tách nền ảnh bìa (ảnh _1) NGAY TRÊN MÁY người dùng /admin — miễn phí, ảnh không gửi đi đâu.
 * Bộ tách: IS-Net (DIS, giấy phép Apache-2.0), nén còn ~46MB, tải 1 lần rồi trình duyệt tự nhớ.
 * Chạy bằng onnxruntime-web (WASM). File: public/models/isnet-u8.onnx, public/ort/*.
 */
import type * as OrtNS from "onnxruntime-web";
import { cleanMask } from "@/lib/cutmask";
import { sb, publicImageUrl } from "@/lib/sb-browser";

const MODEL = "/models/isnet-u8.onnx";
const SIDE = 1024; // kích thước bộ tách cần
const OUT_MAX = 1200; // cạnh dài tối đa của ảnh tách nền

let sessionP: Promise<{ ort: typeof OrtNS; s: OrtNS.InferenceSession }> | null = null;

function session(onStatus?: (s: string) => void) {
  if (!sessionP) {
    sessionP = (async () => {
      onStatus?.("Đang tải bộ tách nền (lần đầu ~46MB)…");
      const ort = await import("onnxruntime-web/wasm");
      ort.env.wasm.wasmPaths = "/ort/";
      ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
      const s = await ort.InferenceSession.create(MODEL, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
      return { ort, s };
    })().catch((e) => { sessionP = null; throw e; });
  }
  return sessionP;
}

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}

/** Ảnh (link) → ảnh nền trong suốt, cắt sát giày. */
export async function removeBackground(src: string | Blob, onStatus?: (s: string) => void): Promise<Blob> {
  const blob = typeof src === "string" ? await (await fetch(src, { mode: "cors" })).blob() : src;
  const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
  const { ort, s } = await session(onStatus);
  onStatus?.("Đang tách nền…");

  // 1) ảnh → 1024×1024, chuẩn hóa (x/255 − 0.5)
  const inC = canvas(SIDE, SIDE);
  const ictx = inC.getContext("2d", { willReadFrequently: true })!;
  ictx.drawImage(bmp, 0, 0, SIDE, SIDE);
  const px = ictx.getImageData(0, 0, SIDE, SIDE).data;
  const n = SIDE * SIDE;
  const data = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    data[i] = px[i * 4] / 255 - 0.5;
    data[n + i] = px[i * 4 + 1] / 255 - 0.5;
    data[2 * n + i] = px[i * 4 + 2] / 255 - 0.5;
  }
  const out = await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", data, [1, 3, SIDE, SIDE]) });
  const m = out[s.outputNames[0]].data as Float32Array;

  // 2) mặt nạ 0..255
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) { if (m[i] < lo) lo = m[i]; if (m[i] > hi) hi = m[i]; }
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) mask[i] = Math.round(((m[i] - lo) / (hi - lo + 1e-8)) * 255);
  if (!cleanMask(mask, SIDE, SIDE)) throw new Error("Không tìm thấy giày trong ảnh");
  const maskC = canvas(SIDE, SIDE);
  const mctx = maskC.getContext("2d")!;
  const mImg = mctx.createImageData(SIDE, SIDE);
  for (let i = 0; i < n; i++) mImg.data[i * 4 + 3] = mask[i]; // chỉ cần kênh trong suốt
  mctx.putImageData(mImg, 0, 0);

  // 3) ảnh gốc (tối đa 1200px) + mặt nạ phóng lên cùng cỡ
  const sc = Math.min(1, OUT_MAX / Math.max(bmp.width, bmp.height));
  const W = Math.round(bmp.width * sc), H = Math.round(bmp.height * sc);
  const full = canvas(W, H);
  const fctx = full.getContext("2d", { willReadFrequently: true })!;
  fctx.drawImage(maskC, 0, 0, W, H);
  fctx.globalCompositeOperation = "source-in";
  fctx.drawImage(bmp, 0, 0, W, H);
  bmp.close();

  // 4) cắt sát giày (chừa 3%)
  const all = fctx.getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (all[(y * W + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) throw new Error("Không tìm thấy giày trong ảnh");
  const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.03);
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
  const crop = canvas(x1 - x0 + 1, y1 - y0 + 1);
  crop.getContext("2d")!.drawImage(full, x0, y0, crop.width, crop.height, 0, 0, crop.width, crop.height);

  // Safari không xuất được WebP → tự dùng PNG
  return new Promise((res, rej) => crop.toBlob((b) => (b ? res(b) : rej(new Error("export_failed"))), "image/webp", 0.85));
}

/** Tách nền ảnh bìa của 1 đôi rồi lưu vào web. Chỉ ghi nếu ảnh bìa chưa bị đổi trong lúc tách. */
export async function cutCover(code: string, cover: string, onStatus?: (s: string) => void): Promise<string> {
  const blob = await removeBackground(cover, onStatus);
  onStatus?.("Đang lưu ảnh tách nền…");
  const ext = blob.type === "image/webp" ? "webp" : "png";
  const path = `${code}/cut-${Date.now().toString(36)}.${ext}`;
  const { error } = await sb().storage.from("products").upload(path, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
  if (error) throw error;
  const url = publicImageUrl(path);
  const { data: cur } = await sb().from("products").select("images").eq("code", code).single();
  if (!cur || (cur.images as string[])[0] !== cover) throw new Error("Ảnh bìa vừa bị đổi, hãy tách lại");
  const { error: e2 } = await sb().from("products").update({ cutout: url, updated_at: new Date().toISOString() }).eq("code", code);
  if (e2) throw e2;
  return url;
}
