"use client";
/** Nén ảnh ngay trên máy trước khi up: cạnh dài tối đa 1600px, định dạng WebP (~150–300 KB/ảnh). */
import { sb, publicImageUrl } from "@/lib/sb-browser";

export async function compress(file: File, maxSide = 1600, quality = 0.82): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const enc = (type: string) => new Promise<Blob | null>((res) => canvas.toBlob(res, type, quality));
  // Safari (iPhone) không nén được WebP mà trả về PNG rất nặng → dùng JPEG thay thế
  const webp = await enc("image/webp");
  if (webp && webp.type === "image/webp") return webp;
  const jpg = await enc("image/jpeg");
  if (!jpg) throw new Error("compress_failed");
  return jpg;
}

/** Up 1 ảnh cho 1 đôi, trả về link công khai. */
export async function uploadImage(code: string, n: number, file: File): Promise<string> {
  const blob = await compress(file);
  const ext = blob.type === "image/webp" ? "webp" : "jpg";
  const path = `${code}/${n}-${Date.now().toString(36)}.${ext}`;
  const { error } = await sb().storage.from("products").upload(path, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
  if (error) throw error;
  return publicImageUrl(path);
}

/** Tên ảnh = mã hàng KiotViet + _ + số thứ tự. "HH000026_3.jpg" → { code: "HH000026", n: 3 }.
 *  Chấp nhận HH000026_3, GCR12-3, GCR12 (3). Số thứ tự 1–2 chữ số ở cuối tên. */
export function parseName(name: string): { code: string; n: number } | null {
  const base = name.replace(/\.[a-z0-9]+$/i, "").trim();
  const m = base.match(/^([A-Za-z0-9][A-Za-z0-9._-]*?)\s*[_\-\s(]\s*(\d{1,2})\)?$/);
  return m ? { code: m[1].toUpperCase(), n: Number(m[2]) } : null;
}
