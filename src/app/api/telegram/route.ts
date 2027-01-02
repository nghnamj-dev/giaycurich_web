/**
 * BOT TELEGRAM → WEB
 * Nhân viên gửi ảnh của 1 đôi (bao nhiêu ảnh cũng được) vào nhóm, rồi nhắn MÃ HÀNG (vd. HH000026) ngay bên dưới
 * (hoặc ghi mã ở chú thích ảnh/album). Bot lấy đúng các ảnh của người đó nằm PHÍA TRÊN mã này và sau mã trước
 * (theo số thứ tự tin nhắn của Telegram, nên gửi nhiều đôi liên tục hay ảnh tới trễ vẫn không lẫn), chờ ảnh về đủ rồi mới up,
 * nén thành WebP 1600px, up lên kho ảnh, gắn vào đúng đôi (thay ảnh cũ) và hiện đôi đó lên web.
 * NHẮN NHẦM MÃ: bấm Sửa (Edit) tin nhắn mã đó → ảnh chuyển sang mã đúng, mã nhầm trở lại như trước.
 * GỬI HÀNG LOẠT: nhắn "bắt đầu" → gửi ảnh của nhiều đôi liền nhau, mỗi đôi đúng 6 ảnh, theo thứ tự dòng
 * trong file KiotViet nhập gần nhất → nhắn "xong". Bot chia mỗi 6 ảnh = 1 đôi, up hết lên web và tách nền ảnh đầu
 * (việc up chạy ở /api/telegram/batch). Nhắn "huỷ" để bỏ đợt đang gửi.
 * Mã CHƯA CÓ trên web: bot giữ ảnh theo mã (bảng tg_holds), khi file Excel hoặc /admin thêm mã đó thì tự up.
 * CẬP NHẬT KHO: nhắn "bán HH2475" / "mở lại HH2475" (nhiều mã cách nhau dấu cách), hoặc thả file .xlsx KiotViet vào nhóm
 * (xem lib/server/stock.ts).
 * GIÀY CỌC: nhắn "cọc HH2475" kèm tên khách, SĐT, tiền; "bỏ cọc HH2475"; "đã lấy HH2475" (xem lib/server/deposit-chat.ts).
 * Chỉ nhóm đã được chủ shop duyệt trong /admin → Telegram mới dùng được.
 */
import { after } from "next/server";
import { botDb, botSecret } from "@/lib/server/sb-admin";
import { botToken, ensureUpdates, igReady, reply, webhookSecret } from "@/lib/server/telegram";
import { uploadPair, type PairResult } from "@/lib/server/pair";
import { kickBatch, releaseHolds } from "@/lib/server/batch";
import { depositAllowed, depositCommand, runDeposit } from "@/lib/server/deposit-chat";
import { importFile, isSheet, setStock, stockCommand } from "@/lib/server/stock";

export const runtime = "nodejs";
export const maxDuration = 180;

type Msg = {
  message_id: number; chat: { id: number; title?: string; type: string; first_name?: string; username?: string };
  from?: { id: number; is_bot?: boolean }; text?: string; caption?: string;
  photo?: { file_id: string; width: number; height: number }[]; media_group_id?: string;
  reply_to_message?: { text?: string; from?: { is_bot?: boolean } };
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

const botText = (m: Msg) => (m.reply_to_message?.from?.is_bot ? m.reply_to_message.text : undefined);

export async function POST(req: Request) {
  if (!botToken() || req.headers.get("x-telegram-bot-api-secret-token") !== webhookSecret()) {
    return new Response("forbidden", { status: 403 });
  }
  if (!botSecret()) return new Response("missing bot secret", { status: 500 });

  const update = (await req.json().catch(() => null)) as { message?: Msg; edited_message?: Msg } | null;
  const origin = new URL(req.url).origin;
  after(ensureUpdates);
  if (update?.edited_message && !update.edited_message.from?.is_bot) {
    await edited(update.edited_message, origin);
    return Response.json({ ok: true });
  }
  const m = update?.message;
  if (!m || m.from?.is_bot) return Response.json({ ok: true });

  const chatId = m.chat.id;
  const title = m.chat.title || [m.chat.first_name, m.chat.username && `@${m.chat.username}`].filter(Boolean).join(" ") || String(chatId);
  const chat = await botDb<{ approved: boolean; isNew?: boolean }>("chat", { chat_id: chatId, title });

  // trả lời (Reply) tin của bot thì bot biết đang nói đôi nào
  const deposit = depositCommand(m.text ?? m.caption, undefined, botText(m)); // chú thích ảnh cũng được, vd. ảnh chụp chuyển khoản
  if (!chat.approved) {
    if (deposit && await depositAllowed(chatId)) {
      after(() => runDeposit(chatId, deposit, m.message_id));
      return Response.json({ ok: true });
    }
    if (m.text && m.chat.type === "private") after(() => reply(chatId, `Đã kết nối với bot.\nMuốn nhận tin giày cọc đến hạn tại đây: chủ shop vào trang quản trị → Telegram, tìm "${title}" và tick "Nhận báo giày cọc".`, m.message_id));
    // chỉ nhắc 1 lần lúc bot mới vào nhóm: nhóm chỉ nhận báo đơn cũng ở trạng thái này, mọi người trò chuyện thì bot im lặng
    else if (m.chat.type !== "private" && chat.isNew) after(() => reply(chatId, `Bot đã vào nhóm "${title}". Chủ shop vào trang quản trị để chọn việc cho nhóm này:\n• Nhận báo đơn hàng: mục Báo đơn, tick tên nhóm.\n• Up ảnh giày, cập nhật kho: mục Telegram, bấm "Cho phép".`));
    return Response.json({ ok: true });
  }

  // 0) Cập nhật kho: lệnh "bán"/"mở lại" (kể cả ghi ở chú thích ảnh, vd. ảnh hóa đơn → ảnh đó không phải ảnh giày) và file KiotViet
  if (deposit) {
    after(() => runDeposit(chatId, deposit, m.message_id));
    return Response.json({ ok: true });
  }
  const stock = stockCommand(m.text ?? m.caption);
  if (stock) {
    after(() => setStock(chatId, stock, m.message_id));
    return Response.json({ ok: true });
  }
  if (m.document && isSheet(m.document)) {
    const doc = m.document;
    after(() => importFile(chatId, doc, m.message_id, origin));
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
    if (cmd === "done") after(() => batchDone(who, m.message_id, origin));
    return Response.json({ ok: true });
  }

  // 3) Mã hàng (tin nhắn riêng, hoặc chú thích của ảnh) → gắn ảnh
  const code = codeFrom(m.text ?? m.caption);
  if (code) {
    // chỉ mã có trên web, hoặc đúng kiểu mã hàng, mới làm mốc chia ảnh (chữ nhắn linh tinh không cắt ngang bộ ảnh).
    // Ghi mốc ngay (trước khi trả lời Telegram) để mã nhắn sau biết ranh giới, dù 2 mã nhắn sát nhau.
    const ref: Ref = { chat_id: chatId, from_id: m.from?.id ?? null, message_id: m.message_id };
    const group = fileId ? m.media_group_id ?? null : null;
    if (looksLikeCode(code) || await getProduct(code)) {
      await botDb("mark", { ...ref, code, media_group_id: group });
      after(async () => { await waitPhotos({ ...ref, code, media_group_id: group }); await attach(ref, !!fileId, origin); });
    } else if (!fileId) {
      after(() => reply(chatId, `❓ Không thấy mã ${code} trên web. Nhập file KiotViet (hoặc thêm giày) trong trang quản trị trước, rồi nhắn lại mã.`, m.message_id));
    }
  }
  return Response.json({ ok: true });
}

/** Nhân viên bấm Sửa (Edit) 1 tin nhắn cũ: chỉ quan tâm tin có mã hàng. */
async function edited(m: Msg, origin: string) {
  const chatId = m.chat.id;
  const { approved } = await botDb<{ approved: boolean }>("chat", { chat_id: chatId, title: m.chat.title ?? null });
  const text = m.text ?? m.caption;
  const deposit = depositCommand(text, undefined, botText(m));
  if (!approved && !(deposit && await depositAllowed(chatId))) return; // tin cọc ghi thiếu, bấm Sửa cho đủ → ghi; đã ghi rồi thì bot chỉ báo "đang có khách cọc"
  if (deposit) {
    // "thêm 3 ngày" cộng từ hạn cũ, sửa tin mà làm lại thì cộng 2 lần
    if (deposit.act === "extend" && deposit.from_due) after(() => reply(chatId, "ℹ️ Sửa tin \"thêm ... ngày\" thì bot không cộng lại. Nhắn tin mới kiểu \"hẹn lại ngày 10/1\" giúp mình.", m.message_id));
    else after(() => runDeposit(chatId, deposit, m.message_id));
    return;
  }
  if (stockCommand(text)) {
    after(() => reply(chatId, "ℹ️ Sửa tin \"bán\" hoặc \"mở lại\" thì bot không làm lại. Nhắn nhầm mã thì nhắn tin mới: \"mở lại\" mã nhầm, rồi \"bán\" mã đúng.", m.message_id));
    return;
  }
  const code = codeFrom(text);
  if (!code || !(looksLikeCode(code) || await getProduct(code))) return;
  const ref: Ref = { chat_id: chatId, from_id: m.from?.id ?? null, message_id: m.message_id };
  const isPhoto = !!m.photo?.length || !!m.document;
  const { result } = await botDb<{ result: "new" | "same" | "changed" }>("code_edit", { ...ref, code, media_group_id: isPhoto ? m.media_group_id ?? null : null });
  if (result !== "same") after(() => attach(ref, isPhoto, origin));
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

/** Nhắn mã trước: chờ ảnh gửi ngay sau mã (tối đa ~60 giây), rồi chờ về đủ. Trả về có ảnh hay không. */
async function waitAfter(r: Ref & { code: string }) {
  let last = 0, stable = 0;
  for (let t = 0; t < 40; t++) {
    const { photos } = await botDb<{ photos: Photo[] }>("claim_after", { ...r, dry: true }).catch(() => ({ photos: [] as Photo[] }));
    const n = photos.length;
    if (n > 0 && n === last) { if (++stable >= 2) return true; } else stable = 0;
    if (n === 0 && t >= 30) return false; // ~60 giây không thấy ảnh nào
    last = n;
    await sleep(2000);
  }
  return last > 0;
}

type Turn = { state: "busy" | "none" | "claim" | "move"; code: string; old: string | null; group: string | null };
type Ref = { chat_id: number; from_id: number | null; message_id: number };

/** Xử lý 1 tin nhắn mã, dùng chung cho tin mới và tin vừa sửa. Mã luôn đọc lại từ bảng tg_codes nên sửa lúc bot đang chờ ảnh vẫn đúng. */
async function attach(ref: Ref, fromCaption: boolean, origin: string) {
  const say = (t: string) => reply(ref.chat_id, t, ref.message_id);
  let turn: Turn;
  for (let t = 0; ; t++) {
    turn = await botDb<Turn>("code_begin", ref);
    if (turn.state !== "busy") break;
    if (t >= 30) return say("⚠️ Bot đang bận up ảnh của tin này. Chờ khoảng 1 phút rồi sửa lại mã giúp mình.");
    await sleep(2000); // lượt trước (đang up ảnh) xong mới chuyển được
  }
  if (turn.state === "none") return;
  let applied: string | null = null;
  try {
    applied = turn.state === "move" ? await move(ref, turn, origin, say) : await claim(ref, turn, fromCaption, origin, say);
  } catch (e) {
    console.error("[telegram] gắn ảnh lỗi", turn.code, (e as Error).message);
    await say(`⚠️ ${turn.code}: bot gặp lỗi, gửi lại ảnh kèm mã giúp mình nhé.`);
  } finally {
    await botDb("code_end", { ...ref, applied }).catch(() => null);
  }
}

type Say = (t: string) => Promise<unknown>;
const EDIT_TIP = "Ghi sai mã thì bấm giữ tin nhắn có mã, chọn Sửa (Edit) thành mã đúng, bot tự chuyển ảnh.";
const getProduct = (code: string) => botDb<{ product: Product | null }>("product", { code }).then((r) => r.product);

/** Tin mã mới: lấy ảnh phía trên mã rồi up, hoặc giữ chờ file Excel. Trả về mã đã nhận ảnh (null = chưa có ảnh). */
async function claim(ref: Ref, turn: Turn, fromCaption: boolean, origin: string, say: Say): Promise<string | null> {
  const { code } = turn;
  let { photos, error } = await botDb<{ photos: Photo[]; error?: string }>("claim_range", { ...ref, code, media_group_id: turn.group });
  if (error) { await say(`⚠️ Lỗi: ${error}`); return null; }
  if (!photos?.length && !fromCaption && await waitAfter({ ...ref, code })) {
    // nhắn mã trước rồi mới gửi ảnh: lấy ảnh nằm ngay sau mã
    ({ photos, error } = await botDb<{ photos: Photo[]; error?: string }>("claim_after", { ...ref, code }));
    if (error) { await say(`⚠️ Lỗi: ${error}`); return null; }
  }
  const prod = await getProduct(code);
  if (!photos?.length) {
    if (!prod && fromCaption) return null;
    await say(prod
      ? `📷 Chưa thấy ảnh nào cho ${code}, cả phía trên lẫn ngay sau mã. Gửi ảnh của đôi này rồi nhắn lại mã ngay bên dưới.\n${EDIT_TIP}`
      : `❓ Mã ${code} chưa có trên web và mình chưa thấy ảnh nào phía trên mã. Gửi ảnh trước rồi nhắn mã ngay bên dưới, hoặc thả file Excel có mã này vào nhóm.\n${EDIT_TIP}`);
    return null;
  }
  photos.sort((a, b) => a.message_id - b.message_id || a.id - b.id);
  const files = photos.map((p) => p.file_id);
  if (!prod) {
    try { await botDb("hold_put", { ...ref, code, file_ids: files }); }
    catch {
      await botDb("release", { ids: photos.map((p) => p.id) }).catch(() => null);
      await say(`⚠️ ${code}: chưa giữ được ảnh, nhắn lại mã giúp mình nhé.`);
      return null;
    }
    const { released } = await releaseHolds(); // file Excel có thể vừa vào web trong lúc chờ ảnh
    await say(released.includes(code)
      ? `📥 ${code}: đã nhận ${files.length} ảnh, đang up lên web.`
      : `📥 Đã giữ ${files.length} ảnh cho ${code}. Mã này chưa có trên web, khi nào thả file Excel có mã này vào nhóm thì web tự up, không cần gửi lại ảnh.\n${EDIT_TIP}`);
    if (released.length) await kickBatch(origin);
    return code;
  }
  const r = await uploadPair(code, files);
  if (!r.urls.length) {
    await botDb("release", { ids: photos.map((p) => p.id) });
    await say(`⚠️ ${code}: up ảnh không được, gửi lại giúp mình nhé.`);
    return null;
  }
  if (!r.ok) { await say(`⚠️ ${code}: lưu ảnh lỗi (${r.error}).`); return null; }
  await botDb("hold_drop", { code }).catch(() => null); // bộ ảnh vừa gửi mới hơn bộ đang giữ (nếu có)
  await say(uploaded(code, r, prod));
  return code;
}

/** Tin mã vừa sửa: gỡ ảnh khỏi mã nhầm (trả đôi đó về như trước), gắn sang mã đúng. */
async function move(ref: Ref, turn: Turn, origin: string, say: Say): Promise<string | null> {
  const { code } = turn, old = turn.old!;
  type Moved = { wait?: boolean; files: string[]; old_state: string; ig?: boolean };
  let m = await botDb<Moved>("code_move", { ...ref, old, code });
  for (let t = 0; m.wait && t < 25; t++) { await sleep(2000); m = await botDb<Moved>("code_move", { ...ref, old, code }); } // ảnh đang được up ở hàng đợi
  if (m.wait) { await say(`⚠️ Ảnh đang được up cho ${old}. Chờ khoảng 1 phút rồi sửa lại mã giúp mình.`); return null; }
  if (!m.files.length) { await say(`⚠️ Không tìm lại được ảnh của tin này. Gửi lại ảnh kèm mã ${code} giúp mình.`); return code; }

  const was = ({
    restored: `\n↩️ ${old} đã trở lại ảnh cũ.`,
    emptied: `\n↩️ ${old} đã gỡ ảnh nhầm, đang ẩn chờ ảnh đúng.`,
    kept: `\nℹ️ Ảnh của ${old} đã được thay sau đó nên mình để nguyên, bạn xem lại giúp.`,
  } as Record<string, string>)[m.old_state] ?? "";
  const ig = m.ig ? `\n⚠️ ${old} đã có bài Instagram làm từ ảnh nhầm. Chủ shop kiểm tra trong mục Đăng Instagram.` : "";
  const head = `🔁 Đã đổi mã ${old} → ${code}.`;

  const prod = await getProduct(code);
  if (prod) {
    const r = await uploadPair(code, m.files);
    if (r.ok) {
      await botDb("hold_drop", { code }).catch(() => null);
      await say(`${head}\n${uploaded(code, r, prod)}${prod.images?.length ? `\nℹ️ ${code} trước đó đã có ảnh, giờ dùng bộ ảnh này.` : ""}${was}${ig}`);
      return code;
    }
  }
  // mã đúng chưa có trên web, hoặc up lỗi → cất ảnh theo mã đúng (đã có trên web thì hàng đợi thử up lại)
  const { replaced } = await botDb<{ replaced: boolean }>("hold_force", { ...ref, code, file_ids: m.files });
  const { released } = await releaseHolds();
  await say(`${head}\n📥 ` + (released.includes(code) ? `${m.files.length} ảnh đang được up lên web.` : `Đang giữ ${m.files.length} ảnh cho ${code}, chờ file Excel có mã này.`)
    + (replaced ? `\nℹ️ Trước đó đã giữ bộ ảnh khác cho ${code}, giờ dùng bộ ảnh này.` : "") + was + ig);
  if (released.length) await kickBatch(origin);
  return code;
}

function uploaded(code: string, r: PairResult, prod: Product) {
  const ig = !prod.images?.length && (r.shown || prod.status === "available") ? igReady(site()) : "";
  const cut = r.cut ? "\n✂️ Đã tự tách nền ảnh bìa." : "\n✂️ Chưa tách nền được ảnh bìa, web sẽ tự thử lại khi mở trang quản trị.";
  const n = r.urls.length + r.failed.length;
  return `✅ ${code}: đã up ${r.urls.length} ảnh${r.failed.length ? ` (lỗi ảnh số ${r.failed.join(", ")})` : ""}.` +
    (n < 6 ? ` ⚠️ Chỉ có ${n} ảnh, thiếu thì gửi lại đủ bộ rồi nhắn lại mã.` : "") +
    `${r.shown ? " Đôi này đã hiện lên web." : r.hidden ? " Đôi này đang ẩn, bật lại trong trang quản trị." : ""}\n${site()}/vi/giay/${encodeURIComponent(code)}${cut}${ig}`;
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
