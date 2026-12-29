"use client";
/**
 * Ghép ảnh giày vào khung thông tin (tên, size, cm) để làm ảnh đầu bài Instagram, ngay trên máy người dùng /admin.
 * Lấy từ app "GCR – Ghép khung ảnh giày" của chủ shop: cùng toạ độ, cùng kiểu chữ, đọc được "file khung" (.khung.json) xuất từ app đó.
 */
import { Bitter, Kode_Mono, Nova_Mono, Orbitron, Share_Tech_Mono } from "next/font/google";
import { sb, publicImageUrl } from "@/lib/sb-browser";
import { BUILTIN, drawFrame as drawOn, readFrame, textOf, type Field, type FrameDef, type FramePick, type FrameText, type Pic, type Slot } from "@/lib/frame-draw";

export { BUILTIN, DEFAULT_POS, SLOT_NAME, readFrame, slotForSize, type FrameDef, type FramePick, type Frames, type FrameText, type Slot } from "@/lib/frame-draw";

// adjustFontFallback: false vì phông dự phòng của Next cần Arial có sẵn trên máy; máy không có (Android) thì lệnh chờ tải phông báo lỗi
const bitter = Bitter({ subsets: ["latin", "vietnamese"], weight: "800", style: ["normal", "italic"], display: "swap", preload: false, adjustFontFallback: false });
const kode = Kode_Mono({ subsets: ["latin"], display: "swap", preload: false, adjustFontFallback: false });
const nova = Nova_Mono({ subsets: ["latin"], weight: "400", display: "swap", preload: false, adjustFontFallback: false });
const share = Share_Tech_Mono({ subsets: ["latin"], weight: "400", display: "swap", preload: false, adjustFontFallback: false });
const orbitron = Orbitron({ subsets: ["latin"], display: "swap", preload: false, adjustFontFallback: false });
const FONT: Record<string, string> = {
  Bitter: bitter.style.fontFamily, "Kode Mono": kode.style.fontFamily, "Nova Mono": nova.style.fontFamily,
  "Share Tech Mono": share.style.fontFamily, Orbitron: orbitron.style.fontFamily, "system-ui": "system-ui",
};

/* ---------- vẽ ---------- */
const arts = new Map<string, Promise<HTMLImageElement>>();
function loadArt(src: string) {
  let p = arts.get(src);
  if (!p) {
    p = new Promise<HTMLImageElement>((res, rej) => {
      const im = new Image();
      im.crossOrigin = "anonymous";
      im.onload = () => res(im); im.onerror = () => { arts.delete(src); rej(new Error("Không tải được hình khung")); };
      im.src = src;
    });
    arts.set(src, p);
  }
  return p;
}
/** Tải ảnh giày để vẽ. "?khung" để không trùng bản trình duyệt đã lưu lúc hiện ảnh nhỏ (bản đó không cho vẽ rồi xuất ảnh). */
export async function loadPhoto(url: string): Promise<ImageBitmap> {
  const res = await fetch(`${url}${url.includes("?") ? "&" : "?"}khung`, { mode: "cors" });
  if (!res.ok) throw new Error("Không tải được ảnh giày");
  return createImageBitmap(await res.blob(), { imageOrientation: "from-image" });
}

const fontOf = (f: Field, s: number) => `${f.italic ? "italic " : ""}${f.weight} ${s}px ${FONT[f.font]}, Georgia, serif`;

/** Tải sẵn hình khung và phông chữ, để vẽ lần đầu đã đúng. Thiếu phông thì báo lỗi, không ghép ảnh sai chữ. */
export async function prepare(fr: FrameDef, t: FrameText): Promise<HTMLImageElement> {
  const [art] = await Promise.all([loadArt(fr.src), ...fr.fields.map((f) => document.fonts.load(fontOf(f, 24), textOf(f, t) || "A").catch(() => { throw new Error("Chưa tải được phông chữ của khung, kiểm tra mạng rồi thử lại"); }))]);
  return art;
}

export const drawFrame = (cv: HTMLCanvasElement, fr: FrameDef, art: HTMLImageElement, photo: Pic | null, t: FrameText, adj: Pick<FramePick, "pos" | "zoom">) =>
  drawOn(cv, fr, art, photo, t, adj, fontOf);

const toBlob = (cv: HTMLCanvasElement, type: string, q: number) => new Promise<Blob | null>((r) => cv.toBlob(r, type, q));

/** Ghép khung, trả về ảnh JPEG đúng cỡ khung. */
export async function framedJpeg(fr: FrameDef, photoUrl: string, t: FrameText, adj: Pick<FramePick, "pos" | "zoom">): Promise<Blob> {
  const [art, photo] = await Promise.all([prepare(fr, t), loadPhoto(photoUrl)]);
  const cv = document.createElement("canvas");
  drawFrame(cv, fr, art, photo, t, adj);
  photo.close();
  const blob = await toBlob(cv, "image/jpeg", 0.95);
  cv.width = cv.height = 0; // Safari trên iPhone chỉ trả bộ nhớ khi thu canvas về 0
  if (!blob) throw new Error("Máy này không xuất được ảnh có khung");
  return blob;
}

/** Ghép khung rồi lưu vào kho ảnh của đôi đó. Trả về đường dẫn trong kho ("HH2480/ig-….jpg"). */
export async function saveFramed(code: string, fr: FrameDef, photoUrl: string, t: FrameText, adj: Pick<FramePick, "pos" | "zoom">): Promise<string> {
  const blob = await framedJpeg(fr, photoUrl, t, adj);
  const path = `${code}/ig-${Date.now().toString(36)}.jpg`;
  const { error } = await sb().storage.from("products").upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false });
  if (error) throw error;
  return path;
}
export async function removeFramed(paths: (string | null | undefined)[]) {
  const list = paths.filter((p): p is string => !!p);
  if (list.length) await sb().storage.from("products").remove(list);
}

/* ---------- khung mới do chủ shop tải lên ---------- */
/** Dò vùng trong suốt lớn nhất của khung PNG, là chỗ đặt ảnh giày. */
function findWindow(im: HTMLImageElement): FrameDef["win"] | null {
  const s = Math.min(1, 320 / Math.max(im.naturalWidth, im.naturalHeight));
  const w = Math.max(1, Math.round(im.naturalWidth * s)), h = Math.max(1, Math.round(im.naturalHeight * s));
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d")!; g.drawImage(im, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, seen = new Uint8Array(w * h);
  let best = { n: 0, x0: 0, y0: 0, x1: 0, y1: 0 };
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || d[i * 4 + 3] > 30) continue;
    const st = [i], b = { n: 0, x0: w, y0: h, x1: 0, y1: 0 }; seen[i] = 1;
    while (st.length) {
      const p = st.pop()!, x = p % w, y = (p / w) | 0;
      b.n++; b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y);
      for (const [q, ok] of [[p - 1, x > 0], [p + 1, x < w - 1], [p - w, y > 0], [p + w, y < h - 1]] as const) {
        if (ok && !seen[q] && d[q * 4 + 3] <= 30) { seen[q] = 1; st.push(q); }
      }
    }
    if (b.n > best.n) best = b;
  }
  if (best.n < w * h * 0.03) return null;
  return [best.x0 / s, best.y0 / s, (best.x1 - best.x0 + 1) / s, (best.y1 - best.y0 + 1) / s].map(Math.round) as FrameDef["win"];
}

/**
 * Đọc file chủ shop chọn: "file khung" .json xuất từ app ghép khung (đủ vị trí chữ), hoặc ảnh PNG/WebP nền trong suốt
 * (vị trí chữ theo bố cục chuẩn của khung xanh gốc, co theo cỡ ảnh mới).
 */
export async function readFrameFile(file: File, current: FrameDef): Promise<FrameDef> {
  if (/\.json$/i.test(file.name) || file.type === "application/json") {
    const fr = readFrame(await file.text().then(JSON.parse).catch(() => null));
    if (!fr) throw new Error("File khung không hợp lệ. Hãy dùng file lấy từ nút \"Xuất file khung\" trong app ghép khung.");
    return fr;
  }
  if (!/^image\/(png|webp)$/.test(file.type)) throw new Error("Chọn file khung (.json) hoặc ảnh PNG nền trong suốt.");
  const src = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
  const im = await loadArt(src);
  const win = findWindow(im);
  if (!win) throw new Error("Ảnh này không có vùng trong suốt để đặt ảnh giày. Hãy xuất lại PNG, chỗ đặt giày để trống.");
  // Vị trí chữ lấy theo bố cục chuẩn của shop: khung xanh gốc (1284 x 1712, chủ shop chốt 30/12/2026), co theo cỡ ảnh mới.
  // Khung PNG thiết kế đúng khổ đó thì chữ nằm đúng chỗ ở cả 2 ô nam/nữ. Màu chữ, viền chữ, phông vẫn giữ theo khung đang dùng của ô đó.
  const ref = BUILTIN.nam, W = im.naturalWidth, H = im.naturalHeight, kx = W / ref.W, ky = H / ref.H;
  const look = (i: number) => {
    const c = current.fields.length === ref.fields.length ? current.fields[i] : undefined;
    return c ? { color: c.color, stroke: c.stroke, font: c.font, weight: c.weight } : {};
  };
  return {
    name: file.name.replace(/\.\w+$/, "").slice(0, 40), src, W, H, win, bg: current.bg,
    fields: ref.fields.map((f, i) => ({ ...f, ...look(i), x: f.x * kx, y: f.y * ky, size: f.size * kx, maxW: f.maxW * kx, sw: f.sw * kx })),
  };
}

/** Lưu hình khung vào kho ảnh (thu về tối đa 1600px), trả về khung dùng link thay cho dữ liệu ảnh. */
export async function uploadFrame(slot: Slot, fr: FrameDef): Promise<FrameDef> {
  const im = await loadArt(fr.src), s = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight));
  const cv = document.createElement("canvas");
  cv.width = Math.round(im.naturalWidth * s); cv.height = Math.round(im.naturalHeight * s);
  cv.getContext("2d")!.drawImage(im, 0, 0, cv.width, cv.height);
  // Safari không nén được WebP mà trả về PNG: vẫn dùng được vì PNG giữ nền trong suốt
  const blob = await toBlob(cv, "image/webp", 0.92);
  if (!blob) throw new Error("Máy này không đọc được hình khung");
  const path = `khung/${slot}-${Date.now().toString(36)}.${blob.type === "image/webp" ? "webp" : "png"}`;
  const { error } = await sb().storage.from("products").upload(path, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
  if (error) throw error;
  return { ...fr, src: publicImageUrl(path) };
}
