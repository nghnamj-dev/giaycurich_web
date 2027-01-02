/**
 * Ghi cọc bằng tin nhắn trong nhóm Telegram. Mẫu:
 *   cọc HH2475
 *   Khách: Anh Tuấn
 *   SĐT: 0901234567
 *   Tiền: 200k
 *   Ngày cọc: 31/12   (không ghi thì là hôm nay)
 *   Ngày lấy: 20/01   (không ghi thì giữ đủ 1 tháng; tối đa 1 tháng kể từ ngày cọc)
 *   Ghi chú: …        (không bắt buộc)
 *   Giày: …           (không bắt buộc, cho đôi chưa có trên web)
 * Viết liền 1 dòng cũng được: "cọc HH2475 Anh Tuấn 0901234567 200k".
 * Nhắn lại cùng mã, cùng khách → sửa phiếu đang có.
 * "bỏ cọc HH2475" → mở bán lại; "đã lấy HH2475" → đã bán.
 * HẸN LẠI: trả lời (Reply) tin nhắc của bot bằng "hẹn lại 3 ngày nữa", "hẹn lại ngày 10/1", "hẹn lại thứ 7";
 * hoặc ghi kèm mã giày / mã đơn: "HH2475 hẹn lại 3 ngày nữa". Số ngày tính từ hôm nhắn; "gia hạn thêm 3 ngày" tính từ hạn cũ.
 * Trả lời tin của bot thì "bỏ cọc", "đã lấy" cũng không cần ghi mã. Dùng được cho cả đơn web.
 * Thiếu hoặc không chắc thì KHÔNG ghi gì, chỉ nhắc lại mẫu. Quy tắc cọc nằm trong SQL (tg_deposit và trigger của bảng deposits).
 */
import { fmtSize, vnd } from "@/lib/format";
import { botDb } from "./sb-admin";
import { reply } from "./telegram";

export type DepositCommand =
  | { act: "open"; code: string; customer: string; phone: string | null; amount: number; since: string | null; due: string | null; note: string | null; shoe: string | null }
  | { act: "done" | "cancelled"; code: string }
  | { act: "extend"; code: string; days: number | null; due: string | null; from_due: boolean }
  | { act: "no_code" }
  | { act: "unclear"; code: string; why: string[] };

const CODE = "[a-z][a-z0-9._-]*\\d[a-z0-9._-]*";
/** Bỏ dấu nhưng GIỮ NGUYÊN số ký tự, để cắt lại đúng chữ gốc (tên khách còn dấu). */
export const plain = (s: string) => [...s].map((c) => { const p = c.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d"); return p.length === c.length ? p : c; }).join("");
export const vnToday = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 86400_000).toISOString().slice(0, 10);
/** Ngày viết trong tin: 20/1, 20/01/2027, 20-1, hôm nay, hôm qua, mai. */
export const DATE = "(?:(hom nay|hom qua|(?:ngay )?mai)(?![a-z0-9])|(\\d{1,2})[/.-](\\d{1,2})(?:[/.-](\\d{4}|\\d{2}))?(?!\\d))";
/** Không ghi năm: "after" = ngày gần nhất từ mốc trở đi (ngày lấy), "before" = gần nhất tính tới mốc (ngày cọc). Ngày không có thật → null. */
export function dayFrom([word, dd, mm, yy]: (string | undefined)[], base: string, dir: "after" | "before", today: string) {
  if (word) return word === "hom nay" ? today : addDays(today, word === "hom qua" ? -1 : 1);
  const make = (y: number) => {
    const t = new Date(Date.UTC(y, Number(mm) - 1, Number(dd)));
    return t.getUTCDate() === Number(dd) && t.getUTCMonth() === Number(mm) - 1 ? t.toISOString().slice(0, 10) : null;
  };
  const y = Number(base.slice(0, 4));
  if (yy) return make(yy.length === 2 ? 2000 + Number(yy) : Number(yy));
  const near = make(y);
  if (dir === "before") return near && near <= base ? near : make(y - 1);
  return near && near >= base ? near : make(y + 1);
}

/** Mã trong tin: đơn web (DH1010) được ưu tiên hơn mã giày. Nhiều đôi → "many". */
function codeIn(text: string): string | "many" | null {
  const all = (re: RegExp) => [...new Set([...text.toUpperCase().matchAll(re)].map((m) => m[1]))];
  const dh = all(/(?<![A-Z0-9])(DH\d{4,})(?![A-Z0-9])/g);
  let shoes = all(/(?<![A-Z0-9])((?:HH|GCR)\d+)(?![A-Z0-9])/g);
  if (!shoes.length) shoes = all(/(?<![A-Z0-9])((?!DH)[A-Z]{2,5}\d{3,})(?![A-Z0-9])/g);
  if (dh.length > 1 || shoes.length > 1) return "many";
  return dh[0] ?? shoes[0] ?? null;
}

const WORDS: Record<string, number> = { mot: 1, hai: 2, ba: 3, bon: 4, nam: 5, sau: 6, bay: 7, tam: 8, chin: 9, muoi: 10 };
/** "3 ngày", "1 tuần", "ngày 10/1", "10 tháng 1", "mai", "thứ 7", "chủ nhật" → số ngày hoặc ngày cụ thể. */
function whenIn(t: string, today: string): { days: number | null; due: string | null } | null {
  const dm = t.match(/(?<!\d)(\d{1,2}) thang (\d{1,2})(?!\d)/);
  if (dm) { const due = dayFrom([undefined, dm[1], dm[2], undefined], today, "after", today); return due ? { days: null, due } : null; }
  const n = t.match(new RegExp(`(?<![a-z0-9/.-])(\\d{1,3}|${Object.keys(WORDS).join("|")})\\s*(ngay|hom|bua|tuan|thang)(?![a-z0-9])`));
  if (n) return { days: (WORDS[n[1]] ?? Number(n[1])) * (n[2] === "tuan" ? 7 : n[2] === "thang" ? 30 : 1), due: null };
  const w = t.match(/(?<![a-z0-9])(?:thu (hai|ba|tu|nam|sau|bay|[2-7])|(chu nhat|cn))(?![a-z0-9])/);
  if (w) {
    const day = w[2] ? 0 : ({ hai: 1, ba: 2, tu: 3, nam: 4, sau: 5, bay: 6 } as Record<string, number>)[w[1]] ?? Number(w[1]) - 1;
    return { days: null, due: addDays(today, (day - new Date(today).getUTCDay() + 7) % 7 || 7) };
  }
  const at = t.match(new RegExp(`(?<![a-z0-9])${DATE}`));
  const due = at && dayFrom(at.slice(1), today, "after", today);
  return due ? { days: null, due } : null;
}

/** Hẹn lại, và "bỏ cọc"/"đã lấy" không ghi mã khi trả lời tin của bot. */
function followUp(t: string, today: string, replied?: string): DepositCommand | null {
  if (/^(?:(?:hh|gcr)?[\s:.-]*[a-z0-9._-]*\d\s*:?\s*)?(?:dat )?coc(?![a-z0-9])/.test(t) || /^(?:ban|mo lai)(?![a-z0-9])/.test(t)) return null; // ghi cọc mới, lệnh kho
  const fixed = t.replace(/(?<![a-z0-9])(hh|gcr|dh)[\s:.-]+(?=\d{3,})/g, "$1");
  const own = codeIn(fixed), from = replied ? codeIn(replied.normalize("NFC")) : null;
  const close = fixed.replace(/[.!]+$/, "").match(/^(?:khach )?(?:nay )?(?:da )?(bo coc|huy coc|lay roi|da lay|lay giay roi|toi lay roi)(?: roi)?$/);
  if (close && from) return from === "many" ? { act: "no_code" } : { act: /coc/.test(close[1]) ? "cancelled" : "done", code: from };

  const strong = /(?<![a-z0-9])(hen lai|hen them|gia han|doi hen|doi lai|doi ngay|noi them|xin them)(?![a-z0-9])/.test(fixed);
  const weak = from ? /(?<![a-z0-9])(hen|doi|them|cho|nua)(?![a-z0-9])/ : /(?<![a-z0-9])hen(?![a-z0-9])/;
  if (!strong && !((from || own) && weak.test(fixed))) return null;
  const when = whenIn(fixed.replace(/(?<![a-z0-9])(?:hh|gcr|dh)\d+/g, " "), today);
  const code = own ?? from;
  if (!when) return strong && code && code !== "many" ? { act: "unclear", code, why: ["chưa rõ hẹn lại tới ngày nào"] } : null;
  if (!code || code === "many") return strong || replied ? { act: "no_code" } : null;
  return { act: "extend", code, ...when, from_due: when.days != null && /(?<![a-z0-9])(them|gia han)(?![a-z0-9])/.test(fixed) };
}

/** Không phải tin về cọc → null. replied = nội dung tin của bot mà người nhắn đang trả lời (Reply). */
export function depositCommand(text?: string, today = vnToday(), replied?: string): DepositCommand | null {
  if (!text) return null;
  const more = followUp(plain(text.normalize("NFC").trim().replace(/^\//, "").replace(/#/g, "")).replace(/\s+/g, " "), today, replied);
  if (more) return more;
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

  let since: string | null = null, due: string | null = null;
  const c = t.match(new RegExp(`(?<![a-z0-9])(?:ngay (?:dat )?coc|coc ngay|dat ngay)\\s*:?\\s*${DATE}`));
  if (c) { since = dayFrom(c.slice(1), today, "before", today); if (!since || since > today || since < addDays(today, -60)) why.push("ngày cọc chưa đúng"); cut(c.index!, c[0].length); }
  const h = t.match(new RegExp(`(?<![a-z0-9])(?:khach[ \\t]+)?(?:ngay|hen|lay|han|den|toi|giu)(?:[ \\t]+(?:ngay|hen|khach|den|toi|lay|giay|hang))*\\s*:?\\s*${DATE}`));
  if (h && /lay|han|den|toi|giu|hen/.test(h[0].slice(0, h[0].search(/\d|hom|mai/)))) {
    const from = since ?? today;
    due = dayFrom(h.slice(1), from, "after", today);
    if (!due || due < from) why.push("ngày lấy chưa đúng");
    cut(h.index!, h[0].length);
  }
  const loner = t.match(/(?<![\d.])\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?(?!\d)/);
  if (loner) { why.push(`ngày ${loner[0]} là ngày cọc hay ngày lấy`); cut(loner.index!, loner[0].length); }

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
  const label = /(?<![a-z0-9])(?:ten khach|khach hang|khach|ten|sdt|so dien thoai|dien thoai|dt|zalo|tien coc|so tien|tien|coc|ngay coc|ngay lay|ngay hen lay|ngay|han)\s*:|(?<![a-z0-9])(?:khach hang|sdt|tien coc|so tien|coc)(?![a-z0-9])/;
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
  return { act: "open", code, customer, phone, amount: amount!, since, due, note, shoe };
}

type Dep = { deposit_date: string; product_code: string; product_name: string; size_eu: number | null; price: number | null; customer_name: string; phone: string | null; amount: number; due_date: string; note: string | null };
type Ord = { order_no: string; product_code: string; product_name: string; size_eu: number | null; customer_name: string; phone: string; status: string; source?: string };
type Result = { order?: Ord; old_due?: string; due?: string; result: string; deposit?: Dep; order_no?: string | null; no_photo?: boolean; off_web?: boolean; product_status?: string };

const d = (iso: string) => iso.split("-").reverse().join("/");
const form = (code: string) => `cọc ${code}\nKhách: \nSĐT: \nTiền: \nNgày cọc: \nNgày lấy: `;

export async function runDeposit(chatId: number, cmd: DepositCommand, msgId: number) {
  let text: string;
  if (cmd.act === "no_code") text = "✋ Chưa rõ là đôi nào. Trả lời (Reply) đúng tin nhắc của đôi đó, hoặc ghi kèm mã, ví dụ: HH2475 hẹn lại 3 ngày nữa.";
  else if (cmd.act === "unclear" && /hẹn lại/.test(cmd.why[0])) text = `✋ Chưa đổi ngày ${cmd.code}: ${cmd.why[0]}. Ghi kiểu "hẹn lại 3 ngày nữa" hoặc "hẹn lại ngày 10/1".`;
  else if (cmd.act === "unclear") text = `✋ Chưa ghi cọc ${cmd.code}: ${cmd.why.join("; ")}.\nCopy mẫu này, điền vào rồi gửi lại:\n\n${form(cmd.code)}`;
  else {
    try {
      const r = await botDb<Result>("deposit", { ...cmd, chat_id: chatId });
      text = resultText(cmd, r);
    } catch (e) {
      text = `⚠️ Chưa làm được (${(e as Error).message}). Nhắn lại giúp mình, hoặc làm trong trang quản trị → Thêm → Giày cọc.`;
    }
  }
  await reply(chatId, text, msgId);
}

export function resultText(cmd: Exclude<DepositCommand, { act: "unclear" | "no_code" }>, r: Result): string {
  if (r.order) return orderText(cmd, r, r.order);
  const x = r.deposit, code = cmd.code;
  const shoe = x ? `${code} (${x.product_name}${x.size_eu ? `, size ${fmtSize(x.size_eu)}` : ""})` : code;
  const who = x ? `${x.customer_name}${x.phone ? ` · ${x.phone}` : ""}` : "";
  if ((r.result === "ok" || r.result === "updated") && x) {
    if (cmd.act === "done") return `✅ ${shoe}: ${x.customer_name} đã lấy${r.product_status ? ", chuyển sang ĐÃ BÁN trên web" : ". Đã đóng phiếu cọc"}.`;
    if (cmd.act === "cancelled") return `✅ ${shoe}: ${x.customer_name} bỏ cọc${!r.product_status ? "" : r.product_status === "available" ? ", đã MỞ BÁN LẠI trên web" : r.product_status === "sold" ? ". Trên web đôi này đang ghi Đã bán nên mình giữ nguyên" : ""}.`;
    if (cmd.act === "extend") return `📅 ${shoe}: đã hẹn lại.\nKhách: ${who}\nNgày lấy mới: ${d(x.due_date)} (trước là ${d(r.old_due!)}). Mình sẽ nhắc trước 1 ngày.`;
    const rest = x.price == null ? 0 : x.price - x.amount;
    return [
      `✅ ${r.result === "updated" ? "Đã sửa phiếu cọc" : "Đã ghi cọc"} ${shoe}`,
      `Khách: ${who}`,
      `Đã cọc ${vnd(x.amount)}${rest > 0 ? `, còn thu ${vnd(rest)}` : ""}`,
      `Ngày cọc ${d(x.deposit_date)} · ngày lấy ${d(x.due_date)}. Mình sẽ nhắc trước 1 ngày.`,
      ...(x.note ? [`Ghi chú: ${x.note}`] : []),
      ...(r.off_web ? [`⚠️ Mã ${code} chưa có trên web. Nếu gõ nhầm mã thì nhắn "bỏ cọc ${code}" rồi ghi lại.`] : []),
      ...(r.no_photo ? ["Đôi này đang ẩn trên web, khi hiện lên sẽ ghi \"Đang được giữ\"."] : []),
      `Ghi nhầm: nhắn "bỏ cọc ${code}". Khách tới lấy: nhắn "đã lấy ${code}".`,
    ].join("\n");
  }
  switch (r.result) {
    case "bad_day": return `✋ Chưa đổi ngày ${code}: ngày hẹn lại phải từ hôm nay tới tối đa 90 ngày nữa.`;
    case "not_allowed": return "✋ Nhóm này chưa được dùng lệnh cọc.";
    case "same": return `☑️ ${shoe} đã ghi cọc từ trước, thông tin giống hệt: ${who}, đã cọc ${vnd(x!.amount)}, ngày cọc ${d(x!.deposit_date)}, ngày lấy ${d(x!.due_date)}.`;
    case "already": return `☑️ ${shoe} đang có khách cọc rồi: ${who}, đã cọc ${vnd(x!.amount)}, ngày lấy ${d(x!.due_date)}. Chưa đổi gì.\nKhách này bỏ thì nhắn "bỏ cọc ${code}" trước, rồi ghi khách mới.`;
    case "none": return `❓ ${code} không có khách nào đang cọc. Chưa đổi gì.`;
    case "web_order": return `✋ ${code} đang giữ cho khách web, đơn ${r.order_no}. Chưa đổi gì. Vào trang quản trị → Đơn hàng để xử lý.`;
    case "deposit_chat_order": return `✋ ${code} đã được chốt cho khách khác, đang chờ tiền. Chưa ghi cọc. Khách đó không lấy thì nhắn "hủy bán ${code}" trước.`;
    case "deposit_sold": return `✋ ${code} trên web đang ghi Đã bán, chưa ghi cọc. Nếu nhầm thì nhắn "mở lại ${code}" trước.`;
    case "deposit_locked": return `✋ Có khách web đang chuyển khoản đôi ${code}. Chờ 5 phút rồi nhắn lại.`;
    case "deposits_max_1_month": return `✋ Chưa ghi cọc ${code}: ngày lấy phải trong vòng 1 tháng kể từ ngày cọc. Sửa lại, hoặc bỏ dòng Ngày lấy để giữ đủ 1 tháng.`;
    default: return `⚠️ ${code}: chưa làm được (${r.result}).`;
  }
}

/** Kết quả cho đơn đặt trên web. */
function orderText(cmd: Exclude<DepositCommand, { act: "unclear" | "no_code" }>, r: Result, o: Ord): string {
  const shoe = `Đơn ${o.order_no} · ${o.product_code} (${o.product_name}${o.size_eu ? `, size ${fmtSize(Number(o.size_eu))}` : ""})`;
  if (r.result === "order_full") return `✋ ${shoe}: khách đã trả đủ tiền nên chưa đổi gì. Vào trang quản trị → Đơn hàng để xử lý.`;
  if (r.result === "order_status") return `❓ ${shoe} ${o.status === "done" ? "đã hoàn tất" : o.status === "cancelled" ? "đã hủy" : "chưa nhận tiền"}. Chưa đổi gì.${o.status === "pending" && o.source === "chat" ? ` Khách không lấy thì nhắn "hủy bán ${o.product_code}".` : ""}`;
  if (cmd.act === "done") return `✅ ${shoe}: ${o.customer_name} đã lấy. Đơn chuyển sang Hoàn tất, giày là ĐÃ BÁN trên web.`;
  if (cmd.act === "cancelled") return `✅ ${shoe}: ${o.customer_name} bỏ cọc. Đơn đã hủy, giày MỞ BÁN LẠI trên web.`;
  return `📅 ${shoe}: đã hẹn lại.\nKhách: ${o.customer_name} · ${o.phone}\nNgày lấy mới: ${d(r.due!)} (trước là ${d(r.old_due!)}). Mình sẽ nhắc trước 1 ngày.`;
}

/** Nhóm chưa "Cho phép" nhưng nhận báo đơn / nhắc cọc thì vẫn được dùng lệnh cọc. */
export const depositAllowed = (chatId: number) =>
  botDb<{ allowed?: boolean }>("deposit", { act: "check", chat_id: chatId }).then((r) => !!r.allowed).catch(() => false);
