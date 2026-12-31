/**
 * Ghi cọc bằng tin nhắn trong nhóm Telegram. Mẫu:
 *   cọc HH2475
 *   Khách: Anh Tuấn
 *   SĐT: 0901234567
 *   Tiền: 200k
 *   Hạn: 20/01        (không ghi thì giữ đủ 1 tháng)
 *   Ghi chú: …        (không bắt buộc)
 *   Giày: …           (không bắt buộc, cho đôi chưa có trên web)
 * Viết liền 1 dòng cũng được: "cọc HH2475 Anh Tuấn 0901234567 200k".
 * "bỏ cọc HH2475" → mở bán lại; "đã lấy HH2475" → đã bán.
 * Thiếu hoặc không chắc thì KHÔNG ghi gì, chỉ nhắc lại mẫu. Quy tắc cọc nằm trong SQL (tg_deposit và trigger của bảng deposits).
 */
import { fmtSize, vnd } from "@/lib/format";
import { botDb } from "./sb-admin";
import { reply } from "./telegram";

export type DepositCommand =
  | { act: "open"; code: string; customer: string; phone: string | null; amount: number; due: string | null; note: string | null; shoe: string | null }
  | { act: "done" | "cancelled"; code: string }
  | { act: "unclear"; code: string; why: string[] };

const CODE = "[a-z][a-z0-9._-]*\\d[a-z0-9._-]*";
/** Bỏ dấu nhưng GIỮ NGUYÊN số ký tự, để cắt lại đúng chữ gốc (tên khách còn dấu). */
const plain = (s: string) => [...s].map((c) => { const p = c.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d"); return p.length === c.length ? p : c; }).join("");
const vnToday = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

/** "20/1" → ngày gần nhất sắp tới. Ngày không có thật → null. */
function dayFrom(dd: string, mm: string, yy: string | undefined, today: string) {
  const make = (y: number) => {
    const t = new Date(Date.UTC(y, Number(mm) - 1, Number(dd)));
    return t.getUTCDate() === Number(dd) && t.getUTCMonth() === Number(mm) - 1 ? t.toISOString().slice(0, 10) : null;
  };
  const y = Number(today.slice(0, 4));
  if (yy) return make(yy.length === 2 ? 2000 + Number(yy) : Number(yy));
  const near = make(y);
  return near && near >= today ? near : make(y + 1);
}

/** Không phải tin về cọc → null. */
export function depositCommand(text?: string, today = vnToday()): DepositCommand | null {
  if (!text) return null;
  let raw = text.normalize("NFC").trim().replace(/^\//, "").replace(/#/g, "");
  let t = plain(raw);
  // "cọc HH:2439", "cọc HH 2439" → "cọc HH2439" (chỉ sửa ở chỗ ghi mã, ngay đầu tin)
  const loose = t.match(/^((?:(?:bo|huy|dat) )?coc\s*:?\s+(?:ma\s*:?\s*)?|(?:khach )?(?:da )?lay\s*:?\s+|)(hh|gcr)[\s:.\-]+(?=\d{3,})/);
  if (loose) {
    const keep = loose[1].length + loose[2].length;
    raw = raw.slice(0, keep) + raw.slice(loose[0].length);
    t = t.slice(0, keep) + t.slice(loose[0].length);
  }

  const end = t.replace(/[.!\s]+$/, "").replace(/\s+/g, " ");
  const close = end.match(new RegExp(`^(bo coc|huy coc|da lay|khach da lay|khach lay)\\s*:?\\s+(${CODE})$`)) ?? end.match(new RegExp(`^(${CODE})\\s*:?\\s+(bo coc|huy coc|da lay|khach da lay|khach bo coc)$`));
  if (close) {
    const [word, code] = /\d/.test(close[1]) ? [close[2], close[1]] : [close[1], close[2]];
    return { act: /coc/.test(word) ? "cancelled" : "done", code: code.toUpperCase() };
  }

  const m = t.match(new RegExp(`^(?:dat )?coc\\s*:?\\s+(?:ma\\s*:?\\s*)?(${CODE})(?![a-z0-9])`)) ?? t.match(new RegExp(`^(${CODE})\\s*:?\\s+(?:dat )?coc(?![a-z0-9])`));
  if (!m) return null;
  const code = m[1].toUpperCase();
  const cut = (at: number, len: number) => { raw = raw.slice(0, at) + "\n" + raw.slice(at + len); t = t.slice(0, at) + "\n" + t.slice(at + len); };
  cut(0, m[0].length);
  const why: string[] = [];

  let note: string | null = null;
  const n = t.match(/(?:^|\n|\s)(?:ghi chu|note)\s*:?[ \t]*([^\n]*)/);
  if (n) { note = raw.slice(n.index! + n[0].length - n[1].length, n.index! + n[0].length).trim().slice(0, 500) || null; cut(n.index!, n[0].length); }

  let shoe: string | null = null;
  const g = t.match(/(?:^|\n)[ \t]*(?:ten )?giay\s*:[ \t]*([^\n]*)/);
  if (g) { shoe = raw.slice(g.index! + g[0].length - g[1].length, g.index! + g[0].length).trim().slice(0, 200) || null; cut(g.index!, g[0].length); }

  let due: string | null = null;
  const h = t.match(/(?:han|den|toi|giu)(?: (?:den|toi|ngay|lay))*\s*:?\s*(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}|\d{2}))?(?!\d)/);
  if (h) { due = dayFrom(h[1], h[2], h[3], today); if (!due || due < today) why.push("ngày hạn chưa đúng"); cut(h.index!, h[0].length); }

  let phone: string | null = null;
  const ph = t.match(/(?<![\d.])(?:\+?84|0)(?:[ .-]?\d){9}(?![\d])/);
  if (ph) { phone = ph[0].replace(/\D/g, "").replace(/^84/, "0"); cut(ph.index!, ph[0].length); }

  let amount: number | null = null, times = 0;
  for (;;) {
    const a = t.match(/(?<![a-z0-9])(\d+(?:[.,]\d+)*)\s*(trieu|tr|k|nghin|ngan|vnd|dong|d|₫)?(\d{1,3})?(?![a-z0-9])/);
    if (!a) break;
    times++;
    const unit = a[2] ?? "";
    if (unit.startsWith("tr")) amount = Math.round(Number(a[1].replace(",", ".")) * 1e6) + (a[3] ? Number(a[3].padEnd(3, "0")) * 1000 : 0);
    else if (/^(k|nghin|ngan)$/.test(unit) && !a[3]) amount = Number(a[1].replace(/[.,]/g, "")) * 1000;
    else if (!a[3] && /^\d+$|^\d{1,3}([.,]\d{3})+$/.test(a[1])) amount = Number(a[1].replace(/[.,]/g, ""));
    else amount = NaN;
    cut(a.index!, a[0].length);
  }

  // phần còn lại, bỏ các nhãn, là tên khách
  const label = /(?<![a-z0-9])(?:ten khach|khach hang|khach|ten|sdt|so dien thoai|dien thoai|dt|zalo|tien coc|so tien|tien|coc)\s*:|(?<![a-z0-9])(?:khach hang|sdt|tien coc|so tien|coc)(?![a-z0-9])/;
  for (let l = t.match(label); l; l = t.match(label)) cut(l.index!, l[0].length);
  const customer = raw.replace(/\s*\n\s*/g, " ").replace(/\s+/g, " ").replace(/^[\s,;:.\-–|]+|[\s,;:.\-–|]+$/g, "").replace(/\s*[,;|–-]\s*(?=[,;|–-]|$)/g, "").trim();

  if (new RegExp(`(?<![a-z0-9])[a-z]{2,5}\\d{3,}(?![a-z0-9])`).test(t)) return { act: "unclear", code, why: ["mỗi tin chỉ ghi 1 đôi"] };
  if (!customer) why.push("thiếu tên khách");
  else if (/\d/.test(customer)) why.push(`chưa đọc được phần "${customer.slice(0, 40)}"`);
  else if (customer.length > 80) why.push("tên khách dài quá");
  if (!times) why.push("thiếu tiền cọc");
  else if (times > 1) why.push("có 2 số tiền, hoặc số điện thoại chưa đủ 10 số");
  else if (!amount || amount < 1000 || amount > 100_000_000) why.push("tiền cọc chưa rõ, ghi kiểu 200k hoặc 200.000");
  if (why.length) return { act: "unclear", code, why };
  return { act: "open", code, customer, phone, amount: amount!, due, note, shoe };
}

type Dep = { product_code: string; product_name: string; size_eu: number | null; price: number | null; customer_name: string; phone: string | null; amount: number; due_date: string; note: string | null };
type Result = { result: string; deposit?: Dep; order_no?: string | null; no_photo?: boolean; off_web?: boolean; product_status?: string };

const d = (iso: string) => iso.split("-").reverse().join("/");
const form = (code: string) => `cọc ${code}\nKhách: \nSĐT: \nTiền: `;

export async function runDeposit(chatId: number, cmd: DepositCommand, msgId: number) {
  let text: string;
  if (cmd.act === "unclear") text = `✋ Chưa ghi cọc ${cmd.code}: ${cmd.why.join("; ")}.\nCopy mẫu này, điền vào rồi gửi lại:\n\n${form(cmd.code)}`;
  else {
    try {
      const r = await botDb<Result>("deposit", cmd);
      text = resultText(cmd, r);
    } catch (e) {
      text = `⚠️ Chưa làm được (${(e as Error).message}). Nhắn lại giúp mình, hoặc làm trong trang quản trị → Thêm → Giày cọc.`;
    }
  }
  await reply(chatId, text, msgId);
}

export function resultText(cmd: Exclude<DepositCommand, { act: "unclear" }>, r: Result): string {
  const x = r.deposit, code = cmd.code;
  const shoe = x ? `${code} (${x.product_name}${x.size_eu ? `, size ${fmtSize(x.size_eu)}` : ""})` : code;
  const who = x ? `${x.customer_name}${x.phone ? ` · ${x.phone}` : ""}` : "";
  if (r.result === "ok" && x) {
    if (cmd.act === "done") return `✅ ${shoe}: ${x.customer_name} đã lấy${r.product_status ? ", chuyển sang ĐÃ BÁN trên web" : ". Đã đóng phiếu cọc"}.`;
    if (cmd.act === "cancelled") return `✅ ${shoe}: ${x.customer_name} bỏ cọc${!r.product_status ? "" : r.product_status === "available" ? ", đã MỞ BÁN LẠI trên web" : r.product_status === "sold" ? ". Trên web đôi này đang ghi Đã bán nên mình giữ nguyên" : ""}.`;
    const rest = x.price == null ? 0 : x.price - x.amount;
    return [
      `✅ Đã ghi cọc ${shoe}`,
      `Khách: ${who}`,
      `Đã cọc ${vnd(x.amount)}${rest > 0 ? `, còn thu ${vnd(rest)}` : ""}`,
      `Giữ tới ${d(x.due_date)}. Đến hạn mình sẽ báo.`,
      ...(x.note ? [`Ghi chú: ${x.note}`] : []),
      ...(r.off_web ? [`⚠️ Mã ${code} chưa có trên web. Nếu gõ nhầm mã thì nhắn "bỏ cọc ${code}" rồi ghi lại.`] : []),
      ...(r.no_photo ? ["Đôi này đang ẩn trên web, khi hiện lên sẽ ghi \"Đang được giữ\"."] : []),
      `Ghi nhầm: nhắn "bỏ cọc ${code}". Khách tới lấy: nhắn "đã lấy ${code}".`,
    ].join("\n");
  }
  switch (r.result) {
    case "already": return `☑️ ${shoe} đang có khách cọc rồi: ${who}, đã cọc ${vnd(x!.amount)}, giữ tới ${d(x!.due_date)}. Chưa đổi gì.\nMuốn sửa thông tin: trang quản trị → Thêm → Giày cọc.`;
    case "none": return `❓ ${code} không có khách nào đang cọc. Chưa đổi gì.`;
    case "web_order": return `✋ ${code} đang giữ cho khách web, đơn ${r.order_no}. Chưa đổi gì. Vào trang quản trị → Đơn hàng để xử lý.`;
    case "deposit_sold": return `✋ ${code} trên web đang ghi Đã bán, chưa ghi cọc. Nếu nhầm thì nhắn "mở lại ${code}" trước.`;
    case "deposit_locked": return `✋ Có khách web đang chuyển khoản đôi ${code}. Chờ 5 phút rồi nhắn lại.`;
    case "deposits_max_1_month": return `✋ Chưa ghi cọc ${code}: chỉ giữ được tối đa 1 tháng. Sửa ngày hạn, hoặc bỏ dòng Hạn để giữ đủ 1 tháng.`;
    default: return `⚠️ ${code}: chưa làm được (${r.result}).`;
  }
}
