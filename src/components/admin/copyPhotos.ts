"use client";
/** Copy ảnh giày để dán vào ứng dụng chat: nhiều ảnh rời, hoặc 1 ảnh gộp dạng lưới có mã, size, giá. */
import { fmtSize, vnd } from "@/lib/format";

export type Shot = { url: string; code: string; size: number; price: number };

const cache = new Map<string, Promise<Blob>>();
/** Tải ảnh gốc, giữ lại bản nén (không giữ ảnh đã giải nén vì rất tốn bộ nhớ điện thoại). */
export function loadShot(url: string): Promise<Blob> {
  let p = cache.get(url);
  if (!p) {
    p = fetch(url).then((r) => { if (!r.ok) throw new Error("không tải được ảnh"); return r.blob(); });
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p;
}

const newCanvas = (w: number, h: number) => Object.assign(document.createElement("canvas"), { width: w, height: h });
const toPng = (c: HTMLCanvasElement) => new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("không tạo được ảnh"))), "image/png"));

async function shotPng(url: string): Promise<Blob> {
  const bmp = await createImageBitmap(await loadShot(url));
  const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = newCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return toPng(c);
}

async function sheetPng(list: Shot[]): Promise<Blob> {
  await Promise.all(list.map((s) => loadShot(s.url)));
  const cols = list.length <= 1 ? 1 : list.length <= 4 ? 2 : list.length <= 12 ? 3 : 4;
  const W = Math.floor(1500 / cols), text = 78;
  let H = 0, c: HTMLCanvasElement | null = null, g: CanvasRenderingContext2D | null = null;
  for (const [i, s] of list.entries()) {
    const bmp = await createImageBitmap(await loadShot(s.url));
    if (!c || !g) { // chiều cao ô theo tỷ lệ ảnh đầu tiên
      H = Math.round((W * bmp.height) / bmp.width);
      c = newCanvas(W * cols, Math.ceil(list.length / cols) * (H + text));
      g = c.getContext("2d")!;
      g.fillStyle = "#F7F5EF"; g.fillRect(0, 0, c.width, c.height);
      g.textAlign = "center";
    }
    const x = (i % cols) * W, y = Math.floor(i / cols) * (H + text);
    const k = Math.min((W - 10) / bmp.width, (H - 10) / bmp.height), w = bmp.width * k, h = bmp.height * k;
    g.drawImage(bmp, x + (W - w) / 2, y + (H - h) / 2, w, h);
    bmp.close();
    g.fillStyle = "#161a16";
    g.font = "700 30px system-ui,sans-serif"; g.fillText(`${s.code} · size ${fmtSize(s.size)}`, x + W / 2, y + H + 28, W - 12);
    g.font = "600 28px system-ui,sans-serif"; g.fillText(vnd(s.price), x + W / 2, y + H + 62, W - 12);
  }
  if (!c) throw new Error("chưa chọn ảnh");
  return toPng(c);
}

/** Copy 1 ảnh gộp. Phải gọi ngay trong lúc bấm nút: trình duyệt nhận Promise nên ảnh được tải sau cũng không sao. */
export const copySheet = (list: Shot[]) => navigator.clipboard.write([new ClipboardItem({ "image/png": sheetPng(list) })]);

export const isWindows = () => /Windows NT/.test(navigator.userAgent);
export const isSafari = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Android/.test(navigator.userAgent));

/** Đường dẫn trong kho ảnh ("HH2480/1.webp") của một link ảnh, "" nếu ảnh nằm nơi khác. */
export const storagePath = (url: string) => url.split("/storage/v1/object/public/products/")[1] ?? "";

/** Windows: nhờ chương trình nhỏ đã cài copy các ảnh trong kho. Phải gọi ngay lúc bấm nút, nếu không trình duyệt chặn link. */
export function copyByApp(paths: string[]): string {
  if (paths.length > 60) return "Mỗi lần copy tối đa 60 ảnh, bạn bỏ bớt giúp nhé.";
  if (paths.some((p) => !p)) return "Có ảnh không nằm trong kho ảnh của shop nên chưa copy được.";
  location.href = `gcrcopy:${paths.join(",")}`;
  return `Đang copy ${paths.length} ảnh. Khi góc màn hình báo "Đã copy", sang ứng dụng nhắn tin bấm Ctrl+V. Không thấy báo thì máy này chưa cài chương trình copy ảnh.`;
}

/** Copy nhiều ảnh rời, trả về câu báo cho người dùng.
 *  - Windows: trình duyệt không copy được nhiều ảnh → gọi chương trình nhỏ đã cài (public/cai-copy-anh-gcr.bat) qua link gcrcopy:
 *  - iPhone / Safari: copy thẳng nhiều ảnh.
 *  - Trình duyệt khác: chỉ copy được 1 ảnh mỗi lần. */
export async function copySingles(list: Shot[]): Promise<string> {
  const n = list.length;
  if (isWindows()) return copyByApp(list.map((s) => storagePath(s.url)));
  if (n > 1 && !isSafari()) return "Trình duyệt này chỉ copy được 1 ảnh mỗi lần. Bạn dùng nút Copy 1 ảnh gộp nhé.";
  await navigator.clipboard.write(list.map((s) => new ClipboardItem({ "image/png": shotPng(s.url) })));
  // đếm lại: máy giữ đủ mà ứng dụng chat dán thiếu thì giới hạn nằm ở ứng dụng đó
  const held = await navigator.clipboard.read().then((items) => items.length, () => null);
  if (held !== null && held !== n) return `Máy chỉ giữ được ${held} trong ${n} ảnh.`;
  return `Đã copy ${held === null ? "" : "đủ "}${n} ảnh rời. Sang ứng dụng nhắn tin, giữ ô chat và chọn Dán.`;
}
