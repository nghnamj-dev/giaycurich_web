/**
 * Cập nhật kho qua nhóm Telegram:
 *  - "bán HH2475" → đã bán; "mở lại HH2475" → bán lại. Ghi được nhiều mã trong 1 tin.
 *  - thả file .xlsx của KiotViet → cập nhật giày mới, giá, đôi hết tồn kho, và báo các đôi web với KiotViet đang lệch nhau.
 *  - "bán HH2475" kèm thông tin khách → ghi thành đơn, xem sale-chat.ts.
 * Quy tắc đổi trạng thái nằm trong 2 hàm SQL tg_stock_set và tg_kv_import (supabase/migrations/20261226_telegram_stock.sql).
 */
import { readSheet } from "read-excel-file/node";
import { parseKiotViet } from "@/components/admin/kiotviet";
import { vnd } from "@/lib/format";
import { kickBatch, releaseHolds } from "./batch";
import { botDb } from "./sb-admin";
import { queueKiotViet } from "./kiotviet-queue";
import { saleForm } from "./sale-chat";
import { downloadFile, reply } from "./telegram";

export type StockCommand = { sold: boolean; codes: string[]; unclear?: boolean };

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
const SOLD = "(?:da ban|ban|sold)", OPEN = "(?:mo ban lai|mo lai|mo ban)";
const CODE = "[a-z][a-z0-9._-]*\\d[a-z0-9._-]*"; // phải có chữ đứng đầu và có số: "bán 2 đôi" không phải lệnh
const LIST = `${CODE}(?:(?:\\s*[,;+&]\\s*|\\s+va\\s+|\\s+)${CODE})*`;

/**
 * "bán HH2475", "đã bán hh2475, hh2480", "HH2475 đã bán", "mở lại HH2475" → lệnh.
 * Có thêm chữ khác ("bán HH2475 chưa?") → unclear: không đổi gì, chỉ nhắc cách nhắn đúng. Không liên quan → null.
 */
export function stockCommand(text?: string): StockCommand | null {
  if (!text) return null;
  const t = plain(text).trim().replace(/^\//, "").replace(/[.!\s]+$/, "").replace(/\s+/g, " ").replace(/#/g, "");
  for (const [word, sold] of [[OPEN, false], [SOLD, true]] as const) {
    const m = t.match(new RegExp(`^${word}\\s*:?\\s+(${LIST})$`)) ?? t.match(new RegExp(`^(${LIST})\\s*:?\\s+${word}$`));
    if (m) return { sold, codes: [...new Set(m[1].match(new RegExp(CODE, "g"))!.map((c) => c.toUpperCase()))] };
    const near = t.match(new RegExp(`^${word}\\s*:?\\s+(${CODE})(?![a-z0-9])`));
    if (near) return { sold, codes: [near[1].toUpperCase()], unclear: true };
  }
  return null;
}

type SetItem = { code: string; result: string; name?: string; size?: number; order_no?: string | null; ig_sold?: boolean };

export async function setStock(chatId: number, cmd: StockCommand, msgId: number) {
  const word = cmd.sold ? "bán" : "mở lại";
  if (cmd.unclear) return reply(chatId, `Mình chưa đổi gì. Muốn đổi thì nhắn đúng lệnh và mã, không thêm chữ khác: ${word} ${cmd.codes[0]}` + (cmd.sold ? `\n\nGhi đơn cho khách thì nhắn theo mẫu:\n${saleForm(cmd.codes[0])}` : ""), msgId);
  try {
    const { items } = await botDb<{ items: SetItem[] }>("stock_set", { codes: cmd.codes, sold: cmd.sold });
    await reply(chatId, items.map((i) => stockLine(i, cmd.sold)).join("\n\n"), msgId);
  } catch (e) {
    await reply(chatId, `⚠️ Chưa đổi được (${(e as Error).message}). Nhắn lại giúp mình, hoặc đổi trong trang quản trị → Giày.`, msgId);
  }
}

function stockLine(i: SetItem, sold: boolean): string {
  const shoe = `${i.code}${i.name ? ` (${i.name}${i.size ? `, size ${i.size}` : ""})` : ""}`;
  switch (i.result) {
    case "not_found": return `❓ Không thấy mã ${i.code} trên web, chưa đổi gì.`;
    case "already": return sold ? `☑️ ${shoe} đã là "đã bán" từ trước${i.order_no ? ` (đơn web ${i.order_no})` : ""}.` : `☑️ ${shoe} vẫn đang bán trên web.`;
    case "sold": return `✅ ${shoe}: đã chuyển sang ĐÃ BÁN trên web.` + (i.order_no ? `\n${pendingWarn(i.code, i.order_no)}` : "");
    case "open": return `✅ ${shoe}: đã MỞ BÁN LẠI trên web. Nhớ sửa tồn kho bên KiotViet về 1.` + (i.ig_sold ? "\n📷 Bài Instagram của đôi này đang ghi SOLD, nhớ gỡ chữ đó." : "");
    case "no_photo": return `✅ ${shoe}: đã bỏ "đã bán". Đôi này chưa có ảnh nên vẫn ẩn, gửi ảnh kèm mã là lên web.`;
    case "deposit": return sold
      ? `✋ ${shoe} đang có khách cọc. Chưa đổi gì.\nKhách đó tới lấy: nhắn "đã lấy ${i.code}".\nBán cho người khác: nhắn "bỏ cọc ${i.code}" trước, rồi nhắn lại.`
      : `✋ ${shoe} đang có khách cọc. Chưa đổi gì.\nKhách bỏ thì nhắn "bỏ cọc ${i.code}", web tự mở bán lại.`;
    case "order_chat": return `✋ ${shoe} đã chốt cho khách, đơn ${i.order_no}, đang chờ tiền. Chưa đổi gì.\nNhận tiền rồi: nhắn "bán ${i.code}" kèm dòng "Đã nhận: 200k" (hoặc "đã trả đủ").\nKhách không lấy: nhắn "hủy bán ${i.code}".`;
    case "order_holding": return sold
      ? `✋ ${shoe} đang giữ cho khách web, đơn ${i.order_no}. Chưa đổi gì.\nKhách đó tới lấy: vào Đơn hàng, đổi đơn sang "Hoàn tất".\nBán cho người khác: hủy đơn ${i.order_no} trước, rồi nhắn lại.`
      : `✋ ${shoe} đang giữ cho khách web, đơn ${i.order_no}. Chưa đổi gì.\nKhách bỏ thì vào Đơn hàng, đổi đơn sang "Hủy", web tự mở bán lại.`;
    case "order_paid":
    case "order_done": return `✋ ${shoe} đã bán cho khách web, đơn ${i.order_no}. Chưa đổi gì.\nKhách trả hàng thì vào Đơn hàng, đổi đơn sang "Hủy", web tự mở bán lại.`;
    default: return `⚠️ ${i.code}: ${i.result}`;
  }
}

const pendingWarn = (code: string, no: string) =>
  `⚠️ Có khách web vừa đặt đôi này, đơn ${no}, có thể đang chuyển khoản. Gọi khách báo hết hàng. Nếu tiền đã vào thì hoàn tiền, hủy đơn, rồi nhắn lại "bán ${code}".`;

// ===== File KiotViet =====
type Doc = { file_id: string; file_name?: string; file_size?: number };
export const isSheet = (d: Doc) => /\.(xlsx|xls|csv)$/i.test(d.file_name ?? "");

type Pair = { code: string; name: string; size: number; order_no?: string | null };
type Report = {
  ok: boolean; error?: string; n?: number;
  added: (Pair & { price: number })[]; sold: Pair[]; changed: { code: string; what: string[] }[];
  differ: { code: string; order_no: string | null }[]; holding: { code: string; order_no: string | null }[]; bad: string[]; older: string[];
};

export async function importFile(chatId: number, doc: Doc, msgId: number, origin: string) {
  if (!/\.xlsx$/i.test(doc.file_name ?? "")) return reply(chatId, "⚠️ Bot chỉ đọc được file .xlsx. Xuất lại từ KiotViet dạng Excel (.xlsx) rồi thả vào đây.", msgId);
  if ((doc.file_size ?? 0) > 20 * 1024 * 1024) return reply(chatId, "⚠️ File lớn hơn 20 MB, Telegram không cho bot tải. Nhập trong trang quản trị → Giày.", msgId);
  try {
    const buf = await downloadFile(doc.file_id);
    const kv = parseKiotViet((await readSheet(buf)) as never);
    const whole = kv.skipped.find((s) => s.row === 0); // sai mẫu cả file
    if (whole) return reply(chatId, `⚠️ ${whole.reason} Chưa đổi gì trên web.`, msgId);
    const items = [
      ...kv.items.map((i) => ({ code: i.code, name: i.name, brand: i.brand, size: i.sizeEU, cm: i.lengthCm, price: i.price, stock: i.stock, row: i.row })),
      ...kv.skipped.filter((s) => s.code).map((s) => ({ code: s.code, name: null, stock: s.stock, row: s.row })),
    ];
    const noCode = kv.skipped.filter((s) => !s.code); // trống mã / mã lạ / trùng mã trong file
    if (!items.length) return reply(chatId, ["⚠️ File không có đôi nào đọc được. Chưa đổi gì trên web.", ...rowNotes(noCode)].join("\n\n"), msgId);
    const r = await botDb<Report>("kv_import", { chat_id: chatId, items, has_stock: !!kv.hasStock }).catch((e) => ({ ok: false, error: (e as Error).message }) as Report);
    const holds = r.ok ? await releaseHolds() : { released: [], waiting: [] };
    const why = new Map(kv.skipped.filter((s) => s.code).map((s) => [s.code!, s.reason]));
    await reply(chatId, importReport(r, items.length, !!kv.hasStock, why, noCode, holds), msgId);
    if (r.ok) await queueKiotViet(chatId, msgId, doc.file_name!, buf, kv.items.filter((i) => i.stock > 0).map((i) => i.code));
    if (holds.released.length) await kickBatch(origin);
  } catch (e) {
    console.error("[stock] file KiotViet lỗi", (e as Error).message);
    await reply(chatId, `⚠️ Không đọc được file (${(e as Error).message}). Chưa đổi gì trên web.`, msgId);
  }
}

/** Tối đa 20 dòng mỗi mục (tin Telegram dài nhất 4096 ký tự). */
function section(title: string, lines: string[]) {
  if (!lines.length) return [];
  return [`${title}\n${lines.slice(0, 20).map((l) => `• ${l}`).join("\n")}${lines.length > 20 ? `\n… và ${lines.length - 20} dòng nữa` : ""}`];
}

const short = (codes: string[]) => codes.slice(0, 20).join(", ") + (codes.length > 20 ? "…" : "");
const rowNotes = (rows: { row: number; reason: string }[]) =>
  section(`❗ Bỏ qua ${rows.length} dòng không có mã đúng:`, rows.map((r) => `Dòng ${r.row}: ${r.reason}`));

export function importReport(r: Report, total: number, hasStock: boolean, why: Map<string, string>, noCode: { row: number; reason: string }[] = [], holds: { released: string[]; waiting: string[] } = { released: [], waiting: [] }): string {
  if (!r.ok) {
    if (r.error === "batch_open") return `✋ File có ${r.n} đôi mới, nhưng nhóm đang gửi ảnh dở. Chưa đổi gì trên web.\nNhắn "xong" (hoặc "huỷ") cho đợt ảnh đó trước, rồi thả lại file.`;
    if (r.error === "too_many_new") return `✋ File có tới ${r.n} đôi chưa có trên web, nhiều bất thường nên mình chưa đổi gì.\nNếu đúng là muốn thêm hết, nhập file trong trang quản trị → Giày.`;
    return `⚠️ Lỗi: ${r.error}. Chưa đổi gì trên web.`;
  }
  const shoe = (p: Pair) => `${p.code} · ${p.name} · size ${p.size}`;
  const price = (s: string) => s.replace(/^giá (\d+) → (\d+)$/, (_, a, b) => `giá ${vnd(Number(a))} → ${vnd(Number(b))}`);
  const parts = [
    ...section(`🆕 Thêm mới ${r.added.length} đôi (đang ẩn, chờ ảnh):`, r.added.map((p) => `${shoe(p)} · ${vnd(p.price)}`)),
    ...section(`🔴 Chuyển sang đã bán ${r.sold.length} đôi (KiotViet hết tồn kho):`, r.sold.map((p) => shoe(p))),
    ...r.sold.filter((p) => p.order_no).map((p) => `${p.code}: ${pendingWarn(p.code, p.order_no!)}`),
    ...section(`✏️ Cập nhật ${r.changed.length} đôi:`, r.changed.map((c) => `${c.code}: ${c.what.map(price).join(", ")}`)),
    ...section(`⚠️ ${r.differ.length} đôi web đã bán nhưng KiotViet vẫn còn hàng (mình giữ nguyên "đã bán"):`,
      r.differ.map((d) => d.order_no ? `${d.code}: đơn web ${d.order_no}, cần lên đơn trong KiotViet` : `${d.code}: chưa lên hóa đơn KiotViet, hoặc khách trả hàng thì nhắn "mở lại ${d.code}"`)),
    ...section(`🤝 ${r.holding.length} đôi đang giữ cho khách (giữ nguyên):`, r.holding.map((h) => h.order_no ? `${h.code}: đơn ${h.order_no}` : `${h.code}: đang cọc, khách lấy rồi thì nhắn "đã lấy ${h.code}"`)),
    ...section(`❗ ${r.bad.length} đôi ghi sai tên, size hoặc giá trong KiotViet (chưa cập nhật tên, giá):`, r.bad.map((c) => why.get(c) ?? c)),
    ...rowNotes(noCode),
  ];
  const head = parts.length ? `📄 Đã đọc ${total} dòng trong file.` : `✅ Đã đọc ${total} dòng trong file. Web và KiotViet đang khớp nhau, không có gì phải đổi.`;
  const tail = [
    ...(hasStock ? [] : ['ℹ️ File không có cột "Tồn kho" nên mình không biết đôi nào đã bán.']),
    ...(r.older.length ? [`ℹ️ Bỏ qua ${r.older.length} mã cũ còn hàng trong KiotViet nhưng chưa từng có trên web (${r.older.slice(0, 5).join(", ")}${r.older.length > 5 ? "…" : ""}).`] : []),
    ...(holds.released.length ? [`📥 ${holds.released.length} đôi đã có ảnh gửi trước, đang up lên web: ${short(holds.released)}. Xong bot sẽ báo.`] : []),
    ...(holds.waiting.length ? [`⏳ Còn giữ ảnh của ${holds.waiting.length} mã chưa có trên web: ${short(holds.waiting)}.`] : []),
    ...(r.added.some((p) => !holds.released.includes(p.code)) ? ['📷 Đôi chưa có ảnh: nhắn "bắt đầu", gửi 6 ảnh mỗi đôi theo đúng thứ tự bot liệt kê, rồi nhắn "xong". Hoặc gửi ảnh từng đôi kèm mã.'] : []),
  ];
  const out = [head, ...parts, ...tail].join("\n\n");
  return out.length > 4000 ? `${out.slice(0, 3950)}\n… (còn nữa, xem trong trang quản trị → Giày)` : out;
}
