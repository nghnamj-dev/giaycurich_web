/**
 * BOT TELEGRAM → WEB
 * Nhân viên gửi 6–7 ảnh của 1 đôi vào nhóm, rồi nhắn MÃ HÀNG (vd. HH000026) ngay sau đó
 * (hoặc ghi mã ở chú thích ảnh). Bot lấy các ảnh người đó vừa gửi (trong 60 phút, chưa dùng),
 * nén thành WebP 1600px, up lên kho ảnh, gắn vào đúng đôi (thay ảnh cũ) và hiện đôi đó lên web.
 * Chỉ nhóm đã được chủ shop duyệt trong /admin → Telegram mới dùng được.
 */
import { after } from "next/server";
import sharp from "sharp";
import { sbAdmin } from "@/lib/server/sb-admin";
import { botToken, downloadFile, reply, webhookSecret } from "@/lib/server/telegram";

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
  const sb = sbAdmin();
  if (!sb) return new Response("missing secret key", { status: 500 });

  const update = (await req.json().catch(() => null)) as { message?: Msg } | null;
  const m = update?.message;
  if (!m || m.from?.is_bot) return Response.json({ ok: true });

  const chatId = m.chat.id;
  const title = m.chat.title || [m.chat.first_name, m.chat.username && `@${m.chat.username}`].filter(Boolean).join(" ") || String(chatId);
  const { data: chat } = await sb.from("tg_chats").select("approved").eq("chat_id", chatId).maybeSingle();
  await sb.from("tg_chats").upsert({ chat_id: chatId, title, last_seen: new Date().toISOString(), ...(chat ? {} : { approved: false }) });

  if (!chat?.approved) {
    if (m.text) after(() => reply(chatId, `Nhóm "${title}" chưa được phép up ảnh lên web.\nChủ shop vào trang quản trị → mục Telegram → bấm "Cho phép" cho nhóm này.`, m.message_id));
    return Response.json({ ok: true });
  }

  // 1) Ảnh (gửi dạng ảnh hoặc dạng file ảnh) → lưu chờ
  const fileId = m.photo?.length ? m.photo[m.photo.length - 1].file_id
    : m.document?.mime_type?.startsWith("image/") ? m.document.file_id : null;
  if (fileId) {
    await sb.from("tg_photos").upsert({ chat_id: chatId, from_id: m.from?.id ?? null, message_id: m.message_id, file_id: fileId }, { onConflict: "chat_id,message_id,file_id", ignoreDuplicates: true });
  }

  // 2) Mã hàng (tin nhắn riêng, hoặc chú thích của ảnh) → gắn ảnh
  const code = codeFrom(m.text ?? m.caption);
  if (code) after(() => attach(chatId, m.from?.id ?? null, code, m.message_id, !!fileId));
  return Response.json({ ok: true });
}

async function attach(chatId: number, fromId: number | null, code: string, replyTo: number, fromCaption: boolean) {
  const sb = sbAdmin()!;
  const { data: prod } = await sb.from("products").select("code, status, images").eq("code", code).maybeSingle();
  if (!prod) {
    if (!fromCaption) await reply(chatId, `❓ Không thấy mã ${code} trên web. Nhập file KiotViet (hoặc thêm giày) trong trang quản trị trước, rồi nhắn lại mã.`, replyTo);
    return;
  }
  await sleep(fromCaption ? 4000 : 1500); // chờ các ảnh cùng album tới đủ

  // giành các ảnh chờ của người này (60 phút gần nhất) để không xử lý 2 lần
  const since = new Date(Date.now() - 60 * 60_000).toISOString();
  let q = sb.from("tg_photos").update({ used_for: code }).eq("chat_id", chatId).is("used_for", null).gte("created_at", since);
  q = fromId == null ? q.is("from_id", null) : q.eq("from_id", fromId);
  const { data: photos, error } = await q.select("id, message_id, file_id");
  if (error) return reply(chatId, `⚠️ Lỗi: ${error.message}`, replyTo);
  if (!photos?.length) return reply(chatId, `📷 Chưa thấy ảnh nào cho ${code}. Gửi ảnh trước rồi nhắn mã ngay sau.`, replyTo);

  photos.sort((a, b) => a.message_id - b.message_id || a.id - b.id);
  const urls: string[] = [];
  const failed: number[] = [];
  const stamp = Date.now().toString(36);
  for (const [i, p] of photos.entries()) {
    try {
      const raw = await downloadFile(p.file_id);
      const webp = await sharp(raw).rotate().resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
      const path = `${code}/${i + 1}-${stamp}.webp`;
      const up = await sb.storage.from("products").upload(path, webp, { contentType: "image/webp", cacheControl: "31536000" });
      if (up.error) throw up.error;
      urls.push(sb.storage.from("products").getPublicUrl(path).data.publicUrl);
    } catch { failed.push(i + 1); }
  }
  if (!urls.length) {
    await sb.from("tg_photos").update({ used_for: null }).in("id", photos.map((p) => p.id));
    return reply(chatId, `⚠️ ${code}: up ảnh không được, gửi lại giúp mình nhé.`, replyTo);
  }
  const show = prod.status === "hidden" && (!prod.images || prod.images.length === 0);
  const { error: e2 } = await sb.from("products").update({ images: urls, cutout: null, ...(show ? { status: "available" } : {}), updated_at: new Date().toISOString() }).eq("code", code);
  if (e2) return reply(chatId, `⚠️ ${code}: lưu ảnh lỗi (${e2.message}).`, replyTo);

  const site = process.env.NEXT_PUBLIC_SITE_URL || "https://giaycurich-web.vercel.app";
  await reply(chatId,
    `✅ ${code}: đã up ${urls.length} ảnh${failed.length ? ` (lỗi ảnh số ${failed.join(", ")})` : ""}.` +
    `${show ? " Đôi này đã hiện lên web." : prod.status === "hidden" ? " Đôi này đang ẩn, bật lại trong trang quản trị." : ""}\n${site}/vi/giay/${encodeURIComponent(code)}`,
    replyTo);
}
