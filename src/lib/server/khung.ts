/** Ghép ảnh giày vào khung NGAY TRÊN MÁY CHỦ WEB, cùng cách vẽ với /admin (src/lib/frame-draw.ts). */
import path from "node:path";
import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import sharp from "sharp";
import { BUILTIN, DEFAULT_POS, drawFrame, readFrame, slotForSize, type Field, type FrameText, type Pic } from "@/lib/frame-draw";
import { frameName } from "@/lib/frame-name";

export type KhungRow = { code: string; name: string; brand: string; size_eu: number; length_cm: number; price: number; photo: string; frames: Record<string, unknown> | null };

const goc = (...p: string[]) => path.join(/* turbopackIgnore: true */ process.cwd(), ...p);
const FILES: [string, string][] = [
  ["bitter-800.ttf", "Khung Bitter"], ["bitter-800-nghieng.ttf", "Khung Bitter Italic"], ["kode-mono.woff2", "Khung Kode Mono"],
  ["nova-mono.ttf", "Khung Nova Mono"], ["share-tech-mono.ttf", "Khung Share Tech Mono"], ["orbitron.ttf", "Khung Orbitron"],
];
let ready = false;
function fonts() {
  if (ready) return;
  for (const [f, name] of FILES) if (!GlobalFonts.registerFromPath(goc("assets/khung", f), name)) throw new Error(`Thiếu phông chữ ${f}`);
  ready = true;
}
const fontOf = (f: Field, s: number) => {
  if (f.font === "Bitter" || f.font === "system-ui") return `${s}px "Khung Bitter${f.italic ? " Italic" : ""}"`; // file đã là nét 800
  return `${f.italic ? "italic " : ""}${f.weight} ${s}px "Khung ${f.font}"`;
};

async function tai(url: string) {
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error(`Không tải được ${url}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

/** Khung tự chọn theo size và tên dòng giày, giống bài Instagram chưa chỉnh gì trong /admin. */
export async function veKhung(p: KhungRow): Promise<Buffer> {
  fonts();
  const slot = slotForSize(Number(p.size_eu)), fr = readFrame(p.frames?.[slot]) ?? BUILTIN[slot];
  const [art, photo] = await Promise.all([
    loadImage(fr.src.startsWith("/") ? goc("public", fr.src) : fr.src.startsWith("data:") ? fr.src : await tai(fr.src)),
    tai(p.photo).then((b) => sharp(b).rotate().png({ compressionLevel: 1 }).toBuffer()).then((b) => loadImage(b)),
  ]);
  const t: FrameText = { name: frameName(p.name, p.brand), size: Number(p.size_eu), cm: Number(p.length_cm), price: p.price, code: p.code };
  const cv = createCanvas(1080, 1350);
  drawFrame(cv as unknown as HTMLCanvasElement, fr, art as unknown as Pic, photo as unknown as Pic, t, { pos: DEFAULT_POS, zoom: 1 }, fontOf);
  return cv.encode("jpeg", 95);
}
