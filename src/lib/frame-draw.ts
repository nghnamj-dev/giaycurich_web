/**
 * Khung thông tin ghép lên ảnh giày (ảnh đầu bài Instagram, ảnh đại diện trong app Menu ảnh): định nghĩa khung và cách vẽ.
 * Dùng chung cho /admin (trình duyệt) và /api/khung (máy chủ) để 2 nơi ra cùng một ảnh. Nơi gọi tự lo tải phông chữ, qua fontOf.
 */
import { supabaseConfig } from "@/config/supabase";
import { fmtSize } from "@/lib/format";

export const FONT_NAMES = ["Bitter", "Kode Mono", "Nova Mono", "Share Tech Mono", "Orbitron", "system-ui"];
const publicImageUrl = (path: string) => `${supabaseConfig.url}/storage/v1/object/public/products/${path}`;

export type Slot = "nam" | "nu";
const BINDS = ["name", "size", "cm", "sizecm", "cond", "price", "code", "fixed"] as const;
type Bind = (typeof BINDS)[number];
export type Field = { bind: Bind; text: string; x: number; y: number; size: number; maxW: number; color: string; stroke: string; sw: number; font: string; weight: number; italic: boolean; upper: boolean; align: "left" | "center"; sx: number };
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
    font: typeof f.font === "string" && FONT_NAMES.includes(f.font) ? f.font : "Bitter", weight: num(f.weight, 800), italic: !!f.italic, upper: !!f.upper,
    align: f.align === "left" ? "left" : "center", sx: Math.min(2, Math.max(0.3, num(f.sx, 1))),
  }));
  return { name: String(r.name ?? "Khung mới").slice(0, 40), src: r.src, W, H, win: win as FrameDef["win"], bg: hex(r.bg, "#e8eccf"), fields };
}

export type Pic = ImageBitmap | HTMLImageElement;
export type FontOf = (f: Field, size: number) => string;

export function textOf(f: Field, t: FrameText): string {
  const size = fmtSize(t.size), cm = fmtSize(t.cm);
  const s = f.bind === "name" ? t.name : f.bind === "size" ? size : f.bind === "cm" ? `${cm} cm` : f.bind === "sizecm" ? `${size} / ${cm}cm`
    : f.bind === "cond" ? "USED / 2HAND" : f.bind === "price" ? `${t.price.toLocaleString("vi-VN")} VNĐ` : f.bind === "code" ? t.code : f.text;
  return f.upper ? s.toUpperCase().replace(/(\d)CM$/, "$1cm") : s;
}

/** Ảnh ra rộng 1080px. Instagram qua API chỉ nhận dọc tối đa 4:5 → khung cao hơn (3:4) bị cắt đều phần nền ở trên và dưới. */
const OUT_W = 1080, MAX_R = 1.25;

export function drawFrame(cv: HTMLCanvasElement, fr: FrameDef, art: Pic, photo: Pic | null, t: FrameText, adj: Pick<FramePick, "pos" | "zoom">, fontOf: FontOf) {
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
