/**
 * BOT TELEGRAM → WEB
 * Nhân viên gửi 6–7 ảnh của 1 đôi vào nhóm, rồi nhắn MÃ HÀNG (vd. HH000026) ngay sau đó
 * (hoặc ghi mã ở chú thích ảnh). Bot lấy các ảnh người đó vừa gửi (trong 60 phút, chưa dùng),
 * nén thành WebP 1600px, up lên kho ảnh, gắn vào đúng đôi (thay ảnh cũ) và hiện đôi đó lên web.
 * Chỉ nhóm đã được chủ shop duyệt trong /admin → Telegram mới dùng được.
 */
import { after } from "next/server";
import sharp from "sharp";
import { botDb, botSecret } from "@/lib/server/sb-admin";
import { botToken, downloadFile, reply, webhookSecret } from "@/lib/server/telegram";
import { cutCover } from "@/lib/server/cutout";

export const runtime = "nodejs";
export const maxDuration = 60;

type Msg = {
  message_id: number; chat: { id: number; title?: string; type: string; first_name?: string; username?: string };
  from?: { id: number; is_bot?: boolean }; text?: string; caption?: string;
  photo?: { file_id: string; width: number; height: number }[];
  document?: { file_id: string; mime_type?: string };
};

const CODE = /^[A-Z0-9][A-Z0-9._-]{1,39}$/;
/** "hh000026" / "Mã: HH000026" / "#HH000026" → "HH000026" (phải có ít nhất 1 chữ số) */
function codeFrom(text?: string) {
  if (!text) return null;
  const t = text.trim().replace(/^(mã|ma|code)\s*[:\-]?\s*/i, "").replace(/^#/, "").split(/\s+/)[0]?.toUpperCase() ?? "";
  return CODE.test(t) && /\d/.test(t) ? t : null;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function POST(req: Request) {
  if (!botToken() || req.headers.get("x-telegram-bot-api-secret-token") !== webhookSecret()) {
    return new Response("forbidden", { status: 403 });
  }
  if (!botSecret()) return new Response("missing bot secret", { status: 500 });

  const update = (await req.json().catch(() => null)) as { message?: Msg } | null;
  const m = update?.message;
  if (!m || m.from?.is_bot) return Response.json({ ok: true });

  const chatId = m.chat.id;
  const title = m.chat.title || [m.chat.first_name, m.chat.username && `@${m.chat.username}`].filter(Boolean).join(" ") || String(chatId);
  const chat = await botDb<{ approved: boolean }>("chat", { chat_id: chatId, title });

  if (!chat.approved) {
    if (m.text) after(() => reply(chatId, `Nhóm "${title}" chưa được phép up ảnh lên web.\nChủ shop vào trang quản trị → mục Telegram → bấm "Cho phép" cho nhóm này.`, m.message_id));
    return Response.json({ ok: true });
  }

  // 1) Ảnh (gửi dạng ảnh hoặc dạng file ảnh) → lưu chờ
  const fileId = m.photo?.length ? m.photo[m.photo.length - 1].file_id
    : m.document?.mime_type?.startsWith("image/") ? m.document.file_id : null;
  if (fileId) {
    await botDb("photo", { chat_id: chatId, from_id: m.from?.id ?? null, message_id: m.message_id, file_id: fileId });
  }

  // 2) Mã hàng (tin nhắn riêng, hoặc chú thích của ảnh) → gắn ảnh
  const code = codeFrom(m.text ?? m.caption);
  if (code) after(() => attach(chatId, m.from?.id ?? null, code, m.message_id, !!fileId));
  return Response.json({ ok: true });
}

async function attach(chatId: number, fromId: number | null, code: string, replyTo: number, fromCaption: boolean) {
  const { product: prod } = await botDb<{ product: { code: string; status: string; images: string[] } | null }>("product", { code });
  if (!prod) {
    if (!fromCaption) await reply(chatId, `❓ Không thấy mã ${code} trên web. Nhập file KiotViet (hoặc thêm giày) trong trang quản trị trước, rồi nhắn lại mã.`, replyTo);
    return;
  }
  await sleep(fromCaption ? 4000 : 1500); // chờ các ảnh cùng album tới đủ

  // giành các ảnh chờ của người này (60 phút gần nhất) để không xử lý 2 lần
  const { photos, error } = await botDb<{ photos: { id: number; message_id: number; file_id: string }[]; error?: string }>("claim", { chat_id: chatId, from_id: fromId, code });
  if (error) return reply(chatId, `⚠️ Lỗi: ${error}`, replyTo);
  if (!photos?.length) return reply(chatId, `📷 Chưa thấy ảnh nào cho ${code}. Gửi ảnh trước rồi nhắn mã ngay sau.`, replyTo);

  photos.sort((a, b) => a.message_id - b.message_id || a.id - b.id);
  const urls: string[] = [];
  const failed: number[] = [];
  const stamp = Date.now().toString(36);
  for (const [i, p] of photos.entries()) {
    try {
      const raw = await downloadFile(p.file_id);
      const webp = await sharp(raw).rotate().resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
      const { url } = await botDb<{ url: string }>("store", { code, n: i + 1, stamp, data: webp.toString("base64") });
      urls.push(url);
    } catch { failed.push(i + 1); }
  }
  if (!urls.length) {
    await botDb("release", { ids: photos.map((p) => p.id) });
    return reply(chatId, `⚠️ ${code}: up ảnh không được, gửi lại giúp mình nhé.`, replyTo);
  }
  const fin = await botDb<{ ok: boolean; error?: string; shown: boolean; hidden: boolean }>("finish", { code, urls }).catch((e) => ({ ok: false, error: (e as Error).message, shown: false, hidden: false }));
  if (!fin.ok) return reply(chatId, `⚠️ ${code}: lưu ảnh lỗi (${fin.error}).`, replyTo);
  const show = fin.shown;

  // tự tách nền ảnh bìa (ảnh đầu tiên) ngay trên máy chủ
  let cut = "";
  try { await Promise.race([cutCover(code, urls[0]), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 30_000))]); cut = "\n✂️ Đã tự tách nền ảnh bìa."; }
  catch (e) { console.error("[telegram] tách nền lỗi", code, (e as Error).message); cut = "\n✂️ Chưa tách nền được ảnh bìa, web sẽ tự thử lại khi mở trang quản trị."; }

  const site = process.env.NEXT_PUBLIC_SITE_URL || "https://giaycurich-web.vercel.app";
  await reply(chatId,
    `✅ ${code}: đã up ${urls.length} ảnh${failed.length ? ` (lỗi ảnh số ${failed.join(", ")})` : ""}.` +
    `${show ? " Đôi này đã hiện lên web." : fin.hidden ? " Đôi này đang ẩn, bật lại trong trang quản trị." : ""}\n${site}/vi/giay/${encodeURIComponent(code)}${cut}`,
    replyTo);
}
