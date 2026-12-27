"use client";
/**
 * Ghép ảnh giày vào khung thông tin (tên, size, cm) để làm ảnh đầu bài Instagram, ngay trên máy người dùng /admin.
 * Lấy từ app "GCR – Ghép khung ảnh giày" của chủ shop: cùng toạ độ, cùng kiểu chữ, đọc được "file khung" (.khung.json) xuất từ app đó.
 */
import { Bitter, Kode_Mono, Nova_Mono, Orbitron, Share_Tech_Mono } from "next/font/google";
import { sb, publicImageUrl } from "@/lib/sb-browser";
import { fmtSize } from "@/lib/format";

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

export type Slot = "nam" | "nu";
const BINDS = ["name", "size", "cm", "sizecm", "cond", "price", "code", "fixed"] as const;
type Bind = (typeof BINDS)[number];
type Field = { bind: Bind; text: string; x: number; y: number; size: number; maxW: number; color: string; stroke: string; sw: number; font: string; weight: number; italic: boolean; upper: boolean; align: "left" | "center"; sx: number };
export type FrameDef = { name: string; src: string; W: number; H: number; win: [number, number, number, number]; bg: string; fields: Field[] };
export type Frames = Record<Slot, FrameDef>;
export type FrameText = { name: string; size: number; cm: number; price: number; code: string };
/** Lựa chọn cho 1 bài: khung nào (null = không dùng khung), tên trên khung, vị trí dọc 0–1, phóng to 1–2. */
export type FramePick = { slot: Slot | null; name: string; pos: number; zoom: number };

export const SLOT_NAME: Record<Slot, string> = { nam: "Khung xanh (nam)", nu: "Khung hồng (nữ)" };
/** Chủ shop chốt 22/12/2026: size 39 trở xuống dùng khung hồng, từ 39.5 trở lên dùng khung xanh. */
export const slotForSize = (eu: number): Slot => (eu <= 39 ? "nu" : "nam");
export const DEFAULT_POS = 0.49;

function field(bind: Bind, x: number, y: number, size: number, maxW: number, stroke: string, sw: number, o: Partial<Field> = {}): Field {
  return { bind, text: "", x, y, size, maxW, color: "#fbf3d5", stroke, sw, font: "Bitter", weight: 800, italic: false, upper: false, align: "center", sx: 1, ...o };
}
const G = "#343c21", P = "#3b1220";
export const BUILTIN: Frames = {
  nam: {
    name: "Nam – xanh", src: "/khung/nam.webp", W: 1284, H: 1712, win: [0, 236, 1284, 1150], bg: "#e8eccf",
    fields: [
      field("name", 545, 190, 64, 700, G, 8, { italic: true }), field("size", 165, 1522, 54, 150, G, 5), field("cm", 418, 1522, 52, 200, G, 5),
      field("fixed", 724, 1503, 34, 205, G, 4, { text: "dưới phần" }), field("fixed", 724, 1540, 34, 205, G, 4, { text: "mô tả" }),
      field("fixed", 1097, 1503, 34, 205, G, 4, { text: "Cam kết" }), field("fixed", 1097, 1540, 34, 205, G, 4, { text: "chính hãng" }),
    ],
  },
  nu: {
    name: "Nữ – hồng", src: "/khung/nu.webp", W: 1772, H: 2363, win: [0, 366, 1772, 1510], bg: "#e8eccf",
    fields: [
      field("name", 760, 303, 90, 1000, P, 11, { italic: true }), field("size", 235, 2064, 75, 240, P, 7), field("cm", 560, 2064, 72, 330, P, 7),
      field("fixed", 997, 2038, 47, 300, P, 6, { text: "dưới phần" }), field("fixed", 997, 2090, 47, 300, P, 6, { text: "mô tả" }),
      field("fixed", 1520, 2038, 47, 300, P, 6, { text: "Cam kết" }), field("fixed", 1520, 2090, 47, 300, P, 6, { text: "chính hãng" }),
    ],
  },
};

const HEX = /^#[0-9a-f]{6}$/i;
const num = (v: unknown, d: number) => (v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : d);
const hex = (v: unknown, d: string) => (typeof v === "string" && HEX.test(v) ? v : d);

/** Kiểm tra dữ liệu khung (từ file khung hoặc từ Supabase). Trả về null nếu không phải khung hợp lệ. */
export function readFrame(v: unknown): FrameDef | null {
  const r = v as Partial<Record<keyof FrameDef, unknown>> | null;
  if (!r || typeof r !== "object" || typeof r.src !== "string" || !Array.isArray(r.fields) || !Array.isArray(r.win)) return null;
  if (!/^data:image\/(png|webp|jpeg);base64,/.test(r.src) && !r.src.startsWith(publicImageUrl("khung/"))) return null;
  const W = num(r.W, 0), H = num(r.H, 0), win = r.win.slice(0, 4).map((x) => num(x, 0));
  if (W < 100 || H < 100 || W > 6000 || H > 6000 || win.length < 4 || win[2] <= 0 || win[3] <= 0) return null;
  const fields = (r.fields as Partial<Record<keyof Field, unknown>>[]).slice(0, 30).filter((f) => f && typeof f === "object").map((f): Field => ({
    bind: BINDS.find((b) => b === f.bind) ?? "fixed", text: String(f.text ?? "").slice(0, 60),
    x: num(f.x, 0), y: num(f.y, 0), size: Math.max(8, num(f.size, 40)), maxW: Math.max(20, num(f.maxW, 400)),
    color: hex(f.color, "#ffffff"), stroke: hex(f.stroke, "#000000"), sw: Math.max(0, num(f.sw, 0)),
    font: typeof f.font === "string" && f.font in FONT ? f.font : "Bitter", weight: num(f.weight, 800), italic: !!f.italic, upper: !!f.upper,
    align: f.align === "left" ? "left" : "center", sx: Math.min(2, Math.max(0.3, num(f.sx, 1))),
  }));
  return { name: String(r.name ?? "Khung mới").slice(0, 40), src: r.src, W, H, win: win as FrameDef["win"], bg: hex(r.bg, "#e8eccf"), fields };
}

/* ---------- vẽ ---------- */
export type Pic = ImageBitmap | HTMLImageElement;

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

function textOf(f: Field, t: FrameText): string {
  const size = fmtSize(t.size), cm = fmtSize(t.cm);
  const s = f.bind === "name" ? t.name : f.bind === "size" ? size : f.bind === "cm" ? `${cm} cm` : f.bind === "sizecm" ? `${size} / ${cm}cm`
    : f.bind === "cond" ? "USED / 2HAND" : f.bind === "price" ? `${t.price.toLocaleString("vi-VN")} VNĐ` : f.bind === "code" ? t.code : f.text;
  return f.upper ? s.toUpperCase().replace(/(\d)CM$/, "$1cm") : s;
}

/** Ảnh ra rộng 1080px. Instagram qua API chỉ nhận dọc tối đa 4:5 → khung cao hơn (3:4) bị cắt đều phần nền ở trên và dưới. */
const OUT_W = 1080, MAX_R = 1.25;

export function drawFrame(cv: HTMLCanvasElement, fr: FrameDef, art: HTMLImageElement, photo: Pic | null, t: FrameText, adj: Pick<FramePick, "pos" | "zoom">) {
  const k = OUT_W / fr.W, H = Math.min(Math.round(fr.H * k), OUT_W * MAX_R);
  if (cv.width !== OUT_W || cv.height !== H) { cv.width = OUT_W; cv.height = H; }
  const ctx = cv.getContext("2d")!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = fr.bg; ctx.fillRect(0, 0, OUT_W, H);
  ctx.setTransform(k, 0, 0, k, 0, (H - fr.H * k) / 2);
  const [x, y, w, h] = fr.win;
  if (photo) {
    const sc = Math.max(w / photo.width, h / photo.height) * adj.zoom, dw = photo.width * sc, dh = photo.height * sc;
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.drawImage(photo, x + (w - dw) / 2, y - (dh - h) * adj.pos, dw, dh);
    ctx.restore();
  }
  ctx.drawImage(art, 0, 0, fr.W, fr.H);
  for (const f of fr.fields) {
    const s = textOf(f, t);
    if (!s) continue;
    let size = f.size;
    for (; size > 14; size -= 2) { ctx.font = fontOf(f, size); if (ctx.measureText(s).width * f.sx <= f.maxW) break; }
    ctx.font = fontOf(f, size); ctx.textAlign = "left"; ctx.textBaseline = "middle";
    const m = ctx.measureText(s), l = m.actualBoundingBoxLeft * f.sx, r = m.actualBoundingBoxRight * f.sx;
    const x0 = f.align === "left" ? f.x + l : f.x - (r - l) / 2;
    ctx.save(); ctx.scale(f.sx, 1);
    if (f.sw > 0) { ctx.lineJoin = "round"; ctx.lineWidth = f.sw; ctx.strokeStyle = f.stroke; ctx.strokeText(s, x0 / f.sx, f.y); }
    ctx.fillStyle = f.color; ctx.fillText(s, x0 / f.sx, f.y);
    ctx.restore();
  }
}

const toBlob = (cv: HTMLCanvasElement, type: string, q: number) => new Promise<Blob | null>((r) => cv.toBlob(r, type, q));

/** Ghép khung rồi lưu vào kho ảnh của đôi đó. Trả về đường dẫn trong kho ("HH2480/ig-….jpg"). */
export async function saveFramed(code: string, fr: FrameDef, photoUrl: string, t: FrameText, adj: Pick<FramePick, "pos" | "zoom">): Promise<string> {
  const [art, photo] = await Promise.all([prepare(fr, t), loadPhoto(photoUrl)]);
  const cv = document.createElement("canvas");
  drawFrame(cv, fr, art, photo, t, adj);
  photo.close();
  const blob = await toBlob(cv, "image/jpeg", 0.95);
  if (!blob) throw new Error("Máy này không xuất được ảnh có khung");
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
 * (giữ vị trí chữ của khung đang dùng, co theo cỡ ảnh mới).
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
  const W = im.naturalWidth, H = im.naturalHeight, kx = W / current.W, ky = H / current.H;
  return {
    name: file.name.replace(/\.\w+$/, "").slice(0, 40), src, W, H, win, bg: current.bg,
    fields: current.fields.map((f) => ({ ...f, x: f.x * kx, y: f.y * ky, size: f.size * kx, maxW: f.maxW * kx, sw: f.sw * kx })),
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
