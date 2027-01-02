/** Gọi Telegram Bot API. Token đặt trong Vercel → Environment Variables → TELEGRAM_BOT_TOKEN (không dán vào chat). Chỉ dùng trên máy chủ. */
import { createHash } from "node:crypto";
import sharp from "sharp";

export const botToken = () => process.env.TELEGRAM_BOT_TOKEN || "";

/** Mật khẩu riêng Telegram gửi kèm mỗi lần báo tin; suy ra từ token nên không cần cài thêm. */
export const webhookSecret = () => createHash("sha256").update(`gcr-webhook:${botToken()}`).digest("hex").slice(0, 48);

export class TgError extends Error {
  constructor(message: string, readonly migrateTo?: number) { super(message); }
}

export async function tg<T = unknown>(method: string, body?: Record<string, unknown>): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${botToken()}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}), cache: "no-store",
  });
  const json = (await res.json()) as { ok: boolean; result: T; description?: string; parameters?: { migrate_to_chat_id?: number } };
  if (!json.ok) throw new TgError(json.description || `telegram_${method}_failed`, json.parameters?.migrate_to_chat_id);
  return json.result;
}

/** Nhắn vào 1 nhóm/người. Telegram đổi số nhóm khi nhóm được nâng cấp → gửi lại vào số mới. */
export async function sendText(chat_id: number, text: string) {
  const body = { text, link_preview_options: { is_disabled: true } };
  try { await tg("sendMessage", { chat_id, ...body }); }
  catch (e) {
    if (!(e instanceof TgError) || !e.migrateTo) throw e;
    await tg("sendMessage", { chat_id: e.migrateTo, ...body });
  }
}

/** Gửi 1 ảnh kèm chữ. Đổi sang JPEG rồi up thẳng (ảnh web là WebP, Telegram hay từ chối). Lỗi ảnh thì vẫn gửi chữ. */
export async function sendPhoto(chat_id: number, image: string | null | undefined, text: string, replyTo?: number): Promise<void> {
  try {
    if (!image) throw new Error("no_image");
    const src = await fetch(image, { cache: "no-store" });
    if (!src.ok) throw new Error(`image_${src.status}`);
    const jpg = await sharp(Buffer.from(await src.arrayBuffer())).flatten({ background: "#ffffff" }).resize(1280, 1280, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
    const form = new FormData();
    form.set("chat_id", String(chat_id));
    form.set("photo", new Blob([new Uint8Array(jpg)], { type: "image/jpeg" }), "giay.jpg");
    const long = text.length > 1000; // chú thích ảnh tối đa 1024 chữ
    if (!long) form.set("caption", text);
    if (replyTo) form.set("reply_parameters", JSON.stringify({ message_id: replyTo, allow_sending_without_reply: true }));
    const res = await fetch(`https://api.telegram.org/bot${botToken()}/sendPhoto`, { method: "POST", body: form, cache: "no-store" });
    const json = (await res.json()) as { ok: boolean; description?: string; parameters?: { migrate_to_chat_id?: number } };
    if (!json.ok) throw new TgError(json.description || "sendPhoto_failed", json.parameters?.migrate_to_chat_id);
    if (!long) return;
  } catch (e) {
    if (image) console.error("[telegram] gửi ảnh lỗi", (e as Error).message);
  }
  if (replyTo) await reply(chat_id, text, replyTo); else await sendText(chat_id, text);
}

export async function downloadFile(fileId: string): Promise<Buffer> {
  const f = await tg<{ file_path: string }>("getFile", { file_id: fileId });
  const res = await fetch(`https://api.telegram.org/file/bot${botToken()}/${f.file_path}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`download_${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Các loại tin Telegram gửi về web: tin mới + tin vừa được sửa (để đổi mã nhầm). */
export const UPDATES = ["message", "edited_message"];
let checked = false;
/** Bot kết nối từ trước chỉ nhận tin mới → tự đăng ký thêm tin đã sửa, khỏi phải bấm "Kết nối lại". Mỗi máy chủ kiểm tra 1 lần. */
export async function ensureUpdates() {
  if (checked) return;
  checked = true;
  try {
    const info = await tg<{ url: string; allowed_updates?: string[] }>("getWebhookInfo");
    if (info.url && info.allowed_updates && !UPDATES.every((u) => info.allowed_updates!.includes(u))) {
      await tg("setWebhook", { url: info.url, secret_token: webhookSecret(), allowed_updates: UPDATES, drop_pending_updates: false });
    }
  } catch (e) { checked = false; console.error("[telegram] đăng ký tin sửa lỗi", (e as Error).message); }
}

/** Đôi vừa có ảnh lần đầu là có sẵn bài trong /admin → Đăng Instagram → Chờ duyệt. */
export const igReady = (site: string) => `\n📸 Bài Instagram có khung đã sẵn, chờ chủ shop duyệt: ${site}/admin?muc=instagram`;

export const reply = (chatId: number, text: string, replyTo?: number) =>
  tg("sendMessage", { chat_id: chatId, text, ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}) }).catch(() => null);
