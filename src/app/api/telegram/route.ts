/**
 * BOT TELEGRAM → WEB
 * Nhân viên gửi ảnh của 1 đôi (bao nhiêu ảnh cũng được) vào nhóm, rồi nhắn MÃ HÀNG (vd. HH000026) ngay bên dưới
 * (hoặc ghi mã ở chú thích ảnh/album). Bot lấy đúng các ảnh của người đó nằm PHÍA TRÊN mã này và sau mã trước
 * (theo số thứ tự tin nhắn của Telegram, nên gửi nhiều đôi liên tục hay ảnh tới trễ vẫn không lẫn), chờ ảnh về đủ rồi mới up,
 * nén thành WebP 1600px, up lên kho ảnh, gắn vào đúng đôi (thay ảnh cũ) và hiện đôi đó lên web.
 * GỬI HÀNG LOẠT: nhắn "bắt đầu" → gửi ảnh của nhiều đôi liền nhau, mỗi đôi đúng 6 ảnh, theo thứ tự dòng
 * trong file KiotViet nhập gần nhất → nhắn "xong". Bot chia mỗi 6 ảnh = 1 đôi, up hết lên web và tách nền ảnh đầu
 * (việc up chạy ở /api/telegram/batch). Nhắn "huỷ" để bỏ đợt đang gửi.
 * Mã CHƯA CÓ trên web: bot giữ ảnh theo mã (bảng tg_holds), khi file Excel hoặc /admin thêm mã đó thì tự up.
 * CẬP NHẬT KHO: nhắn "bán HH2475" / "mở lại HH2475" (nhiều mã cách nhau dấu cách), hoặc thả file .xlsx KiotViet vào nhóm
 * (xem lib/server/stock.ts).
 * Chỉ nhóm đã được chủ shop duyệt trong /admin → Telegram mới dùng được.
 */
import { after } from "next/server";
import { botDb, botSecret } from "@/lib/server/sb-admin";
import { botToken, igReady, reply, webhookSecret } from "@/lib/server/telegram";
import { uploadPair } from "@/lib/server/pair";
import { kickBatch, releaseHolds } from "@/lib/server/batch";
import { importFile, isSheet, setStock, stockCommand } from "@/lib/server/stock";

export const runtime = "nodejs";
export const maxDuration = 120;

type Msg = {
  message_id: number; chat: { id: number; title?: string; type: string; first_name?: string; username?: string };
  from?: { id: number; is_bot?: boolean }; text?: string; caption?: string;
  photo?: { file_id: string; width: number; height: number }[]; media_group_id?: string;
  document?: { file_id: string; mime_type?: string; file_name?: string; file_size?: number };
};

const CODE = /^[A-Z0-9][A-Z0-9._-]{1,39}$/;
/** "hh000026" / "Mã: HH000026" / "#HH000026" → "HH000026" (phải có ít nhất 1 chữ số) */
function codeFrom(text?: string) {
  if (!text) return null;
  const t = text.trim().replace(/^(mã|ma|code)\s*[:\-]?\s*/i, "").replace(/^#/, "").split(/\s+/)[0]?.toUpperCase() ?? "";
  return CODE.test(t) && /\d/.test(t) ? t : null;
}
/** Mã chưa có trên web nhưng đúng kiểu mã hàng (HH2558) → giữ ảnh chờ file Excel. Mã đơn DH1005 thì không phải mã hàng. */
const looksLikeCode = (c: string) => /^[A-Z]{2,5}\d{3,}$/.test(c) && !/^DH\d/.test(c);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const site = () => process.env.NEXT_PUBLIC_SITE_URL || "https://giaycurich-web.vercel.app";

/** "Bắt đầu" / "/batdau@giaycurich_upload_bot" / "XONG" / "Huỷ" → "start" | "done" | "cancel" */
function command(text?: string): "start" | "done" | "cancel" | null {
  if (!text) return null;
  const t = text.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d")
    .replace(/^\//, "").replace(/@\w+$/, "").replace(/[\s_!.]+/g, "");
  if (t === "batdau" || t === "start") return "start";
  if (t === "xong" || t === "xongroi" || t === "done") return "done";
  if (t === "huy" || t === "cancel") return "cancel";
  return null;
}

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

  // 0) Cập nhật kho: lệnh "bán"/"mở lại" (kể cả ghi ở chú thích ảnh, vd. ảnh hóa đơn → ảnh đó không phải ảnh giày) và file KiotViet
  const stock = stockCommand(m.text ?? m.caption);
  if (stock) {
    after(() => setStock(chatId, stock, m.message_id));
    return Response.json({ ok: true });
  }
  if (m.document && isSheet(m.document)) {
    const doc = m.document;
    after(() => importFile(chatId, doc, m.message_id, new URL(req.url).origin));
    return Response.json({ ok: true });
  }

  // 1) Ảnh (gửi dạng ảnh hoặc dạng file ảnh) → lưu chờ
  const fileId = m.photo?.length ? m.photo[m.photo.length - 1].file_id
    : m.document?.mime_type?.startsWith("image/") ? m.document.file_id : null;
  if (fileId) {
    await botDb("photo", { chat_id: chatId, from_id: m.from?.id ?? null, message_id: m.message_id, file_id: fileId, media_group_id: m.media_group_id ?? null });
  }

  // 2) Lệnh gửi hàng loạt
  const cmd = fileId ? null : command(m.text);
  if (cmd) {
    const who = { chat_id: chatId, from_id: m.from?.id ?? null };
    if (cmd === "start") after(() => batchStart(who, m.message_id));
    if (cmd === "cancel") after(() => batchCancel(who, m.message_id));
    if (cmd === "done") after(() => batchDone(who, m.message_id, new URL(req.url).origin));
    return Response.json({ ok: true });
  }

  // 3) Mã hàng (tin nhắn riêng, hoặc chú thích của ảnh) → gắn ảnh
  const code = codeFrom(m.text ?? m.caption);
  if (code) {
    // chỉ mã có trên web, hoặc đúng kiểu mã hàng, mới làm mốc chia ảnh (chữ nhắn linh tinh không cắt ngang bộ ảnh).
    // Ghi mốc ngay (trước khi trả lời Telegram) để mã nhắn sau biết ranh giới, dù 2 mã nhắn sát nhau.
    const { product } = await botDb<{ product: Product | null | undefined }>("product", { code }).catch(() => ({ product: undefined }));
    const group = fileId ? m.media_group_id ?? null : null;
    if (product || looksLikeCode(code)) await botDb("mark", { chat_id: chatId, from_id: m.from?.id ?? null, message_id: m.message_id, code, media_group_id: group }).catch(() => null);
    after(() => attach(chatId, m.from?.id ?? null, code, m.message_id, !!fileId, group, product, new URL(req.url).origin));
  }
  return Response.json({ ok: true });
}

type Product = { code: string; status: string; images: string[] };
type Photo = { id: number; message_id: number; file_id: string };
type Range = { chat_id: number; from_id: number | null; message_id: number; code: string; media_group_id: string | null };

/** Chờ cho ảnh phía trên mã về đủ: đếm lại tới khi 2 lần liền không tăng (tối đa ~15 giây). */
async function waitPhotos(r: Range) {
  await sleep(2500);
  let last = -1;
  for (let t = 0; t < 8; t++) {
    const { photos } = await botDb<{ photos: Photo[] }>("claim_range", { ...r, dry: true }).catch(() => ({ photos: [] as Photo[] }));
    if (photos.length > 0 && photos.length === last) return;
    last = photos.length;
    await sleep(1500);
  }
}

async function attach(chatId: number, fromId: number | null, code: string, replyTo: number, fromCaption: boolean, group: string | null, prod: Product | null | undefined, origin: string) {
  if (prod === undefined) return reply(chatId, `⚠️ ${code}: web đang bận, nhắn lại mã giúp mình nhé.`, replyTo);
  if (!prod && !looksLikeCode(code)) {
    if (!fromCaption) await reply(chatId, `❓ Không thấy mã ${code} trên web. Nhập file KiotViet (hoặc thêm giày) trong trang quản trị trước, rồi nhắn lại mã.`, replyTo);
    return;
  }
  const range: Range = { chat_id: chatId, from_id: fromId, message_id: replyTo, code, media_group_id: group };
  await waitPhotos(range);

  // giành đúng các ảnh nằm trên mã này (sau mã trước) để không xử lý 2 lần
  const { photos, error } = await botDb<{ photos: Photo[]; error?: string }>("claim_range", range);
  if (error) return reply(chatId, `⚠️ Lỗi: ${error}`, replyTo);
  if (!photos?.length && !prod) {
    if (fromCaption) return;
    return reply(chatId, `❓ Mã ${code} chưa có trên web và mình chưa thấy ảnh nào phía trên mã. Gửi ảnh trước rồi nhắn mã ngay bên dưới, hoặc thả file Excel có mã này vào nhóm.`, replyTo);
  }
  if (!photos?.length) return reply(chatId, `📷 Chưa thấy ảnh nào cho ${code}. Gửi ảnh của đôi này trước, rồi nhắn mã ngay bên dưới.`, replyTo);

  photos.sort((a, b) => a.message_id - b.message_id || a.id - b.id);
  if (!prod) {
    try { await botDb("hold_put", { chat_id: chatId, from_id: fromId, message_id: replyTo, code, file_ids: photos.map((p) => p.file_id) }); }
    catch {
      await botDb("release", { ids: photos.map((p) => p.id) }).catch(() => null);
      return reply(chatId, `⚠️ ${code}: chưa giữ được ảnh, nhắn lại mã giúp mình nhé.`, replyTo);
    }
    const { released } = await releaseHolds(); // file Excel có thể vừa vào web trong lúc chờ ảnh
    await reply(chatId, released.includes(code)
      ? `📥 ${code}: đã nhận ${photos.length} ảnh, đang up lên web.`
      : `📥 Đã giữ ${photos.length} ảnh cho ${code}. Mã này chưa có trên web, khi nào thả file Excel có mã này vào nhóm thì web tự up, không cần gửi lại ảnh.\nNếu ghi sai mã thì gửi lại ảnh kèm mã đúng.`, replyTo);
    if (released.length) await kickBatch(origin);
    return;
  }
  const r = await uploadPair(code, photos.map((p) => p.file_id));
  if (!r.urls.length) {
    await botDb("release", { ids: photos.map((p) => p.id) });
    return reply(chatId, `⚠️ ${code}: up ảnh không được, gửi lại giúp mình nhé.`, replyTo);
  }
  if (!r.ok) return reply(chatId, `⚠️ ${code}: lưu ảnh lỗi (${r.error}).`, replyTo);
  await botDb("hold_drop", { code }).catch(() => null); // bộ ảnh vừa gửi mới hơn bộ đang giữ (nếu có)
  const ig = !prod.images?.length && (r.shown || prod.status === "available") ? igReady(site()) : "";
  const cut = r.cut ? "\n✂️ Đã tự tách nền ảnh bìa." : "\n✂️ Chưa tách nền được ảnh bìa, web sẽ tự thử lại khi mở trang quản trị.";
  await reply(chatId,
    `✅ ${code}: đã up ${r.urls.length} ảnh${r.failed.length ? ` (lỗi ảnh số ${r.failed.join(", ")})` : ""}.` +
    (photos.length < 6 ? ` ⚠️ Chỉ có ${photos.length} ảnh, thiếu thì gửi lại đủ bộ rồi nhắn lại mã.` : "") +
    `${r.shown ? " Đôi này đã hiện lên web." : r.hidden ? " Đôi này đang ẩn, bật lại trong trang quản trị." : ""}\n${site()}/vi/giay/${encodeURIComponent(code)}${cut}${ig}`,
    replyTo);
}

// ===== Gửi hàng loạt =====
type Who = { chat_id: number; from_id: number | null };
type QItem = { code: string; name: string; size: number | null };

async function batchStart(who: Who, msgId: number) {
  const r = await botDb<{ ok: boolean; error?: string; queue?: QItem[] }>("batch_start", { ...who, message_id: msgId }).catch((e) => ({ ok: false, error: (e as Error).message, queue: [] }));
  if (!r.ok) {
    return reply(who.chat_id, r.error === "no_queue"
      ? "📭 File KiotViet nhập gần nhất không còn đôi nào chưa có ảnh.\nVào trang quản trị → Giày → \"Nhập từ file KiotViet\" để nhập file đợt mới trước, rồi nhắn \"bắt đầu\" lại."
      : `⚠️ Lỗi: ${r.error}`, msgId);
  }
  const q = r.queue ?? [];
  const lines = q.slice(0, 60).map((p, i) => `${i + 1}. ${p.code} · ${p.name}${p.size ? ` ${p.size}` : ""}`);
  if (q.length > 60) lines.push(`… và ${q.length - 60} đôi nữa`);
  await reply(who.chat_id,
    `📥 Bắt đầu nhận ảnh. Đợt này có ${q.length} đôi, cần gửi đúng ${q.length * 6} ảnh (mỗi đôi 6 ảnh, ảnh đầu là ảnh bìa), theo thứ tự:\n` +
    lines.join("\n") + `\n\nGửi hết ảnh xong thì nhắn "xong". Nhắn "huỷ" để bỏ đợt này.`, msgId);
}

async function batchCancel(who: Who, msgId: number) {
  const r = await botDb<{ ok: boolean; error?: string; photos?: number }>("batch_cancel", who).catch((e) => ({ ok: false, error: (e as Error).message, photos: 0 }));
  await reply(who.chat_id, r.ok
    ? `🗑 Đã huỷ đợt gửi ảnh (bỏ qua ${r.photos ?? 0} ảnh đã gửi). Muốn gửi lại thì nhắn "bắt đầu".`
    : r.error === "no_batch" ? "Không có đợt gửi ảnh nào đang mở." : `⚠️ Lỗi: ${r.error}`, msgId);
}

async function batchDone(who: Who, msgId: number, origin: string) {
  await sleep(4000); // chờ các ảnh gửi cuối cùng tới đủ
  const r = await botDb<{ ok: boolean; error?: string; photos?: number; need?: number; total?: number }>("batch_done", who).catch((e) => ({ ok: false, error: (e as Error).message } as { ok: false; error: string; photos?: number; need?: number }));
  if (!r.ok) {
    if (r.error === "no_batch") return reply(who.chat_id, `Chưa có đợt gửi ảnh nào đang mở. Nhắn "bắt đầu" trước, rồi gửi ảnh, rồi nhắn "xong".`, msgId);
    if (r.error === "no_queue") return reply(who.chat_id, "📭 File KiotViet gần nhất không còn đôi nào chưa có ảnh. Chưa up gì cả.", msgId);
    if (r.error === "count") {
      const got = r.photos ?? 0, need = (r.need ?? 0) * 6;
      return reply(who.chat_id,
        `⚠️ Đợt này cần ${need} ảnh (${r.need} đôi × 6) nhưng bot nhận được ${got} ảnh. Chưa up gì cả.\n` +
        (got < need ? `• Thiếu ${need - got} ảnh: gửi thêm cho đủ rồi nhắn "xong" lại.\n` : `• Thừa ${got - need} ảnh.\n`) +
        `• Gửi nhầm thì nhắn "huỷ", rồi làm lại từ đầu: "bắt đầu" → ảnh → "xong".`, msgId);
    }
    return reply(who.chat_id, `⚠️ Lỗi: ${r.error}`, msgId);
  }
  await reply(who.chat_id, `🚀 Đủ ${(r.total ?? 0) * 6} ảnh cho ${r.total} đôi. Đang up lên web và tách nền ảnh bìa, mỗi đôi khoảng 10–20 giây. Xong bot sẽ báo.`, msgId);
  await kickBatch(origin);
}
