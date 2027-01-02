/**
 * Up ảnh của 1 đôi từ Telegram lên web: tải ảnh, nén WebP 1600px, lưu kho ảnh, gắn vào đúng mã (thay ảnh cũ),
 * hiện đôi đang ẩn chờ ảnh, rồi tự tách nền ảnh bìa (ảnh số 1).
 * Dùng chung cho cách gửi lẻ (ảnh + mã) và cách gửi hàng loạt (bắt đầu → ảnh → xong).
 */
import sharp from "sharp";
import { botDb } from "./sb-admin";
import { downloadFile } from "./telegram";
import { cutCover } from "./cutout";

export type PairResult = { ok: boolean; error?: string; urls: string[]; failed: number[]; shown: boolean; hidden: boolean; cut: boolean };

export async function uploadPair(code: string, fileIds: string[], cutTimeoutMs = 30_000): Promise<PairResult> {
  const stamp = Date.now().toString(36);
  const res = await Promise.all(fileIds.map(async (id, i) => {
    try {
      const raw = await downloadFile(id);
      const webp = await sharp(raw).rotate().resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
      const { url } = await botDb<{ url: string }>("store", { code, n: i + 1, stamp, data: webp.toString("base64") });
      return url;
    } catch (e) { console.error("[pair] ảnh lỗi", code, i + 1, (e as Error).message); return null; }
  }));
  const urls = res.filter((u): u is string => !!u);
  const failed = res.flatMap((u, i) => (u ? [] : [i + 1]));
  const base = { urls, failed, shown: false, hidden: false, cut: false };
  if (!urls.length) return { ...base, ok: false, error: "upload_failed" };

  const fin = await botDb<{ ok: boolean; error?: string; shown: boolean; hidden: boolean }>("finish", { code, urls, file_ids: fileIds })
    .catch((e) => ({ ok: false, error: (e as Error).message, shown: false, hidden: false }));
  if (!fin.ok) return { ...base, ok: false, error: fin.error || "finish_failed" };

  let cut = false;
  // chỉ tách nền khi ảnh bìa (ảnh số 1) up được, để ảnh bìa đúng là tấm đầu tiên
  if (res[0]) {
    try { await Promise.race([cutCover(code, urls[0]), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), cutTimeoutMs))]); cut = true; }
    catch (e) { console.error("[pair] tách nền lỗi", code, (e as Error).message); }
  }
  return { ...base, ok: true, shown: fin.shown, hidden: fin.hidden, cut };
}
