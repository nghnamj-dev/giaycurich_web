/** Gọi Telegram Bot API. Token đặt trong Vercel → Environment Variables → TELEGRAM_BOT_TOKEN (không dán vào chat). Chỉ dùng trên máy chủ. */
import { createHash } from "node:crypto";

export const botToken = () => process.env.TELEGRAM_BOT_TOKEN || "";

/** Mật khẩu riêng Telegram gửi kèm mỗi lần báo tin; suy ra từ token nên không cần cài thêm. */
export const webhookSecret = () => createHash("sha256").update(`gcr-webhook:${botToken()}`).digest("hex").slice(0, 48);

export async function tg<T = unknown>(method: string, body?: Record<string, unknown>): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${botToken()}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}), cache: "no-store",
  });
  const json = (await res.json()) as { ok: boolean; result: T; description?: string };
  if (!json.ok) throw new Error(json.description || `telegram_${method}_failed`);
  return json.result;
}

export async function downloadFile(fileId: string): Promise<Buffer> {
  const f = await tg<{ file_path: string }>("getFile", { file_id: fileId });
  const res = await fetch(`https://api.telegram.org/file/bot${botToken()}/${f.file_path}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`download_${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Đôi vừa có ảnh lần đầu là có sẵn bài trong /admin → Đăng Instagram → Chờ duyệt. */
export const igReady = (site: string) => `\n📸 Bài Instagram có khung đã sẵn, chờ chủ shop duyệt: ${site}/admin?muc=instagram`;

export const reply = (chatId: number, text: string, replyTo?: number) =>
  tg("sendMessage", { chat_id: chatId, text, ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}) }).catch(() => null);
