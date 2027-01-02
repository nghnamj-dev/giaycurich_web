/**
 * NHÂN VIÊN CHỐT với khách (Instagram, Zalo...) bằng tin nhắn Telegram.
 *   chốt HH2640                      → khóa đôi trên web ngay, bot trả lời kèm hình. Lúc đó mới báo khách.
 *   đã lên đơn HH2640 VTP123456789   → đã tạo đơn bên KiotViet: bot báo nhóm kèm mã vận đơn, giày thành Sold.
 *   hủy chốt HH2640                  → khách không lấy, mở bán lại.
 * Trả lời (Reply) tin của bot thì không cần ghi mã: "đã lên đơn VTP123456789", "hủy".
 * Không bắt buộc: ghi luôn thông tin khách, kiểu "bán HH2640" rồi xuống dòng Khách / SĐT / Địa chỉ / Đã nhận (Giá, Ship, Ghi chú, "lấy tại shop").
 * "bán HH2640" không kèm gì vẫn là bán tại tiệm (stock.ts). Quy tắc khóa giày nằm trong hàm SQL tg_sale.
 */
import { fmtSize, vnd } from "@/lib/format";
import { DATE, dayFrom, plain, vnToday } from "./deposit-chat";
import { botDb } from "./sb-admin";
import { reply, sendPhoto } from "./telegram";

export type SaleInfo = {
  customer: string | null; phone: string | null; address: string | null; delivery: "ship" | "pickup" | null; pickup_date: string | null; note: string | null;
  price: number | null; fee: number | null; received: number | null; full: boolean;
};
export type SaleCommand =
  | ({ act: "sale"; code: string; same: boolean; hold?: boolean } & SaleInfo)
  | { act: "sale_cancel"; code: string }
  | { act: "sale_shipped"; code: string; tracking: string | null }
  | { act: "unclear"; code: string; why: string[] };

export const saleForm = (code: string) => `bán ${code}\nKhách: \nSĐT: \nĐịa chỉ: \nĐã nhận: `;

const HOW = "muốn khóa đôi cho khách thì nhắn \"chốt\" kèm mã";
const MARK = "🧾"; // mọi tin bot xác nhận đơn bắt đầu bằng dấu này, để biết nhân viên đang trả lời tin nào
const SHOE = "(?:hh|gcr)\\d+|(?!dh)[a-z]{2,5}\\d{3,}";
const B = "(?<![a-z0-9])", E = "(?![a-z0-9])";
const MONEY = `(\\d+(?:[.,]\\d+)*)\\s*(trieu|tr|k|nghin|ngan|vnd|dong|d|₫)?(\\d{1,3})?${E}`;
const GOT = "(?:da (?:nhan|ck|chuyen khoan|chuyen|tra|coc|dat coc)|dat coc|tien coc|coc|ck|chuyen khoan|tien)(?: truoc| roi)?";
const PRICE = "gia(?: chot| ban| giay)?", FEE = "(?:phi |tien )?ship";
const NAME = "(?:ten khach(?: hang)?|khach hang|khach|nguoi nhan|ho ten|ten)", ADDR = "(?:dia chi(?: nhan(?: hang)?)?|d/c|dc|giao toi|giao den|ship ve)", TEL = "(?:sdt|so dien thoai|dien thoai|dt|phone|zalo)";
const NEXT = new RegExp(`\\n|${B}(?:${TEL}|${NAME}|${ADDR}|ghi chu|note|ngay lay|hen lay|${GOT}|${PRICE}|${FEE})\\s*:|${B}(?:${GOT}|${PRICE}|${FEE})\\s*\\d+(?:[.,]\\d+)*\\s*(?:k|tr|trieu|nghin|ngan|d|₫)(?![a-z])|${B}(?:da (?:tra|ck|chuyen|nhan) du|chua (?:ck|chuyen|nhan|coc|tra)|free ?ship|mien (?:phi )?ship)${E}`);
const PLACE = new RegExp(`${B}(?:duong|phuong|quan|huyen|xa|tinh|thanh pho|tp|hem|so nha|chung cu|toa|ap|thon|kp|khu pho)${E}|\\d`);

/** 200k, 1tr2, 1.200.000, 200.000đ → số đồng; không chắc → NaN */
function toVnd(num: string, unit = "", tail = ""): number {
  if (unit.startsWith("tr")) return Math.round(Number(num.replace(",", ".")) * 1e6) + (tail ? Number(tail.padEnd(3, "0")) * 1000 : 0);
  if (tail) return NaN;
  if (/^(k|nghin|ngan)$/.test(unit)) return Number(num.replace(/[.,]/g, "")) * 1000;
  return /^\d+$|^\d{1,3}([.,]\d{3})+$/.test(num) ? Number(num.replace(/[.,]/g, "")) : NaN;
}

/** Đọc phần thông tin khách. known = có dấu hiệu chắc chắn là thông tin đơn (nhãn, SĐT, số tiền), không phải nói chuyện. */
function readInfo(text: string, today: string): { info: SaleInfo; why: string[]; known: boolean; labels: boolean } {
  let raw = text, t = plain(text);
  const why: string[] = [];
  const info: SaleInfo = { customer: null, phone: null, address: null, delivery: null, pickup_date: null, note: null, price: null, fee: null, received: null, full: false };
  let known = false;
  const cut = (at: number, len: number) => { raw = raw.slice(0, at) + "\n" + raw.slice(at + len); t = t.slice(0, at) + "\n" + t.slice(at + len); };
  const tidy = (s: string) => s.replace(/\s*\n\s*/g, ", ").replace(/\s+/g, " ").replace(/^[\s,;:.\-–|]+|[\s,;:\-–|]+$/g, "").trim();
  /** Lấy phần sau nhãn, tới hết dòng hoặc tới nhãn kế tiếp */
  const field = (label: string): string | null => {
    const m = t.match(new RegExp(`${B}${label}`));
    if (!m) return null;
    const from = m.index! + m[0].length, stop = t.slice(from).search(NEXT);
    const end = stop < 0 ? t.length : from + stop;
    const value = tidy(raw.slice(from, end));
    cut(m.index!, end - m.index!);
    known = true;
    return value || null;
  };

  const n = t.match(/(?<![a-z0-9])(?:ghi chu|note)\s*:?[ \t]*([^\n]*)/);
  if (n) { info.note = raw.slice(n.index! + n[0].length - n[1].length, n.index! + n[0].length).trim() || null; cut(n.index!, n[0].length); known = true; }

  const ph = t.match(new RegExp(`(?:${B}${TEL}\\s*:?\\s*)?(?<![\\d.])(?:\\+?84|0)(?:[ .-]?\\d){9}(?!\\d)`));
  if (ph) { info.phone = ph[0].replace(/^[^\d+]*/, "").replace(/\D/g, "").replace(/^84/, "0"); cut(ph.index!, ph[0].length); known = true; }
  const tel = t.match(new RegExp(`${B}${TEL}\\s*:?[ \\t]*([\\d .+-]*)`)); // nhãn SĐT còn lại: để trống, hoặc số chưa đúng
  if (tel) {
    if (/\d/.test(tel[1])) why.push("số điện thoại chưa đúng 10 số");
    cut(tel.index!, tel[0].length); known = true;
  }

  info.address = field(`(?:${ADDR}\\s*:|dia chi${E})`);
  const named = field(`${NAME}\\s*:`);

  const day = t.match(new RegExp(`${B}(?:khach )?(?:ngay lay|hen lay|lay ngay|lay hang ngay|lay)(?: giay| hang)?(?: (?:tai |o )?(?:shop|tiem|cua hang))?(?: ngay)?\\s*:?\\s*${DATE}`)) ?? t.match(new RegExp(`${B}${DATE}\\s+(?:khach )?(?:toi |ghe |qua |den )?(?:shop |tiem |cua hang )?lay(?: giay| hang)?${E}`));
  if (day) {
    info.pickup_date = dayFrom(day.slice(1), today, "after", today);
    if (!info.pickup_date) why.push("ngày lấy chưa đúng");
    info.delivery = "pickup"; cut(day.index!, day[0].length); known = true;
  }
  const PICK = new RegExp(`${B}(?:khach )?(?:(?:tu |toi |ghe |qua |den )*(?:lay|nhan)(?: giay| hang)?\\s*:?\\s*(?:tai |o )(?:shop|tiem|cua hang)|(?:toi|ghe|qua|den) (?:shop|tiem|cua hang)(?: lay)?|tai (?:shop|tiem|cua hang)|(?:tu|toi|ghe|qua) (?:den |toi )?lay)${E}`);
  if (info.address && PICK.test(plain(info.address))) { info.address = null; info.delivery = "pickup"; }
  const pick = t.match(PICK);
  if (pick) { info.delivery = "pickup"; cut(pick.index!, pick[0].length); known = true; }

  const flag = (re: string) => { const m = t.match(new RegExp(`${B}(?:${re})${E}`)); if (m) { cut(m.index!, m[0].length); known = true; } return !!m; };
  const unpaid = flag("chua (?:ck|chuyen khoan|chuyen|nhan|coc|tra)(?: tien)?");
  info.full = flag("(?:da )?(?:nhan|tra|ck|chuyen khoan|chuyen|thanh toan|coc)\\s*:?\\s*(?:du|het|full)(?: tien| roi)*|du tien");
  if (flag("free ?ship|mien (?:phi )?ship|(?:phi )?ship\\s*:?\\s*(?:free|mien phi|0(?: ?d)?)")) info.fee = 0;
  const cod = t.match(new RegExp(`${B}(?:cod|thu ho|con thu)\\s*:?\\s*(?:${MONEY})?`));
  if (cod) { info.note = [info.note, tidy(raw.slice(cod.index!, cod.index! + cod[0].length))].filter(Boolean).join(". "); cut(cod.index!, cod[0].length); known = true; }

  const money = (label: string, what: string, min: number): number | null => {
    const re = new RegExp(`${B}${label}\\s*:?\\s*${MONEY}`);
    let got: number | null = null;
    for (let m = t.match(re); m; m = t.match(re)) {
      const v = toVnd(m[1], m[2], m[3]);
      if (!(v === 0 || (v >= min && v <= 100_000_000))) why.push(`${what} chưa rõ, ghi kiểu 200k hoặc 200.000`);
      else if (got !== null) why.push(`có 2 số ${what}`);
      got = v; cut(m.index!, m[0].length); known = true;
    }
    return got;
  };
  info.price = money(PRICE, "giá giày", 10_000);
  const fee = money(FEE, "tiền ship", 1000);
  info.fee = fee ?? info.fee;
  info.received = money(GOT, "tiền đã nhận", 1000);
  if (info.price === 0) why.push("giá giày chưa rõ");
  if (unpaid && (info.full || info.received)) why.push("vừa ghi chưa nhận tiền vừa ghi số tiền đã nhận");

  const lone = t.match(new RegExp(`${B}\\d+(?:[.,]\\d+)*\\s*(?:trieu|tr|k|nghin|ngan|vnd|dong|₫)\\d{0,3}${E}|${B}\\d{1,3}(?:[.,]\\d{3})+(?:\\s*d)?${E}`));
  if (lone) { why.push(`"${raw.slice(lone.index!, lone.index! + lone[0].length).trim()}" là tiền gì, ghi rõ "Đã nhận", "Giá" hoặc "Ship"`); cut(lone.index!, lone[0].length); known = true; }

  // nhãn để trống thì bỏ, phần còn lại: đoạn đầu không có số là tên, các đoạn sau là địa chỉ
  for (let l = t.match(new RegExp(`${B}(?:${NAME}|${ADDR}|${GOT}|${PRICE}|${FEE}|ngay lay|hen lay|nhan(?: hang)?)\\s*:`)); l; l = t.match(new RegExp(`${B}(?:${NAME}|${ADDR}|${GOT}|${PRICE}|${FEE}|ngay lay|hen lay|nhan(?: hang)?)\\s*:`))) { cut(l.index!, l[0].length); known = true; }
  let parts = raw.split("\n").map(tidy).filter(Boolean);
  let name = named;
  if (!name && parts.length) {
    const comma = parts[0].indexOf(",");
    if (comma > 0 && PLACE.test(plain(parts[0])) && !PLACE.test(plain(parts[0].slice(0, comma)))) parts = [parts[0].slice(0, comma), tidy(parts[0].slice(comma)), ...parts.slice(1)];
    if (!PLACE.test(plain(parts[0]))) name = parts.shift()!;
  }
  info.customer = name?.replace(/^(?:cho|khách|khach)\s+(?=\S)/i, "") || null;
  if (parts.length) info.address = [info.address, ...parts].filter(Boolean).join(", ");
  if (info.address) info.delivery ??= "ship";
  if (/^\d/.test(info.customer ?? "")) why.push("tên khách chưa rõ");
  if ((info.customer?.length ?? 0) > 80) why.push("tên khách dài quá");
  if ((info.address?.length ?? 0) > 200) why.push("địa chỉ dài quá 200 chữ");
  if ((info.note?.length ?? 0) > 500) why.push("ghi chú dài quá");
  return { info, why: [...new Set(why)], known, labels: !!named || n !== null };
}

/**
 * Không phải tin chốt đơn → null. replied = tin của bot đang được trả lời.
 * strict = nhóm chỉ nhận báo đơn: ở đó "bán HH2640" trống không đổi kho, nên bot phải nói rõ là chưa ghi.
 */
export function saleCommand(text?: string, today = vnToday(), replied?: string, strict = false): SaleCommand | null {
  if (!text) return null;
  const raw = text.normalize("NFC").trim().replace(/^\//, "").replace(/#/g, "");
  const t = plain(raw);
  const line = t.replace(/[.!\s]+$/, "").replace(/\s+/g, " ").replace(/(?<![a-z0-9])(hh|gcr)[\s:.-]+(?=\d{3,})/g, "$1");

  const stop = line.match(new RegExp(`^(?:huy ban|bo ban|huy don|huy chot|bo chot|khach huy|khach bo)\\s*:?\\s+(${SHOE}|dh\\d{4,})$`))
    ?? (strict ? line.match(new RegExp(`^(?:mo ban lai|mo lai|mo ban)\\s*:?\\s+(${SHOE})$`)) : null);
  if (stop) return { act: "sale_cancel", code: stop[1].toUpperCase() };

  const order = replied?.startsWith(MARK) ? replied.match(/(?<![A-Z0-9])DH\d{4,}/)?.[0] : undefined;
  const ship = line.match(new RegExp(`^(?:da |vua )?(?:len|tao) don(?: hang)?(?: kiotviet| kv)?(?: roi)?(?:\\s*:?\\s+(${SHOE}|dh\\d{4,}))?(?:[\\s,:-]+(?:roi )?(?:(?:ma )?(?:van don|vd|vtp)(?:\\s*:\\s*|\\s+))?([a-z0-9]{6,40})| roi)?$`));
  if (ship && (ship[1] || order)) {
    if (ship[2] && !/\d{4,}/.test(ship[2])) return { act: "unclear", code: (ship[1] ?? order!).toUpperCase(), why: ["mã vận đơn chưa đúng"] };
    return { act: "sale_shipped", code: (ship[1] ?? order!).toUpperCase(), tracking: ship[2]?.toUpperCase() ?? null };
  }

  const head = t.match(new RegExp(`^(?:da )?(ban|chot|sold)(?: don| doi)?\\s*:?\\s+(?:ma\\s*:?\\s*)?((?:hh|gcr)[\\s:.-]+\\d{3,}|${SHOE})${E}`));
  if (!head) {
    if (!order) return null;
    if (/^(?:khach )?(?:nay )?(?:huy|bo|huy don|huy ban|khong lay(?: nua)?|bo don|doi y|boom|bom)(?: roi)?$/.test(line)) return { act: "sale_cancel", code: order };
    if (/^(?:khach )?(?:nay )?(?:da )?(?:bo coc|huy coc|lay roi|da lay|lay giay roi|toi lay roi)|(?:hen|doi|gia han|noi) (?:lai|them|ngay)/.test(line)) return null; // lệnh cọc, xem deposit-chat.ts
    const r = readInfo(raw, today);
    if (!r.known && !/\d/.test(line)) return null; // "ok", "cảm ơn"
    if (r.why.length) return { act: "unclear", code: order, why: r.why };
    return { act: "sale", code: order, same: true, ...r.info, customer: r.labels ? r.info.customer : null };
  }

  const code = head[2].replace(/[\s:.-]/g, "").toUpperCase();
  const rest = raw.slice(head[0].length);
  if (new RegExp(`${B}(?:hh|gcr)[\\s:.-]?\\d{3,}${E}`).test(plain(rest))) {
    // nhiều mã liền nhau không kèm gì khác là lệnh kho
    const bare = plain(rest).replace(new RegExp(`${B}(?:(?:hh|gcr)[\\s:.-]?\\d{3,}|va)${E}|[\\s,;+&.!]`, "g"), "") === "";
    return bare && !strict && head[1] !== "chot" ? null : { act: "unclear", code, why: ["mỗi tin chỉ ghi 1 đôi"] };
  }
  if (head[1] === "chot") {
    const more = plain(rest).replace(/[\s.!,:]+/g, " ").trim();
    if (/\?|(?<![a-z])(?:chua|khong|ko|dc|duoc k)$/.test(more)) return null; // hỏi chứ không phải chốt
    if (/^(?:roi|xong|nha|nhe|a|luon|gium|giup| )*$/.test(more)) return { act: "sale", code, same: false, hold: true, ...readInfo("", today).info };
  }
  const r = readInfo(rest, today);
  const body = rest.replace(/[\s.!:]/g, "") !== "";
  if (!r.known && !(body && /\n\s*\S/.test(rest))) // không kèm thông tin, hoặc chỉ là câu nói ("bán HH2640 chưa?")
    return head[1] === "chot" ? { act: "sale", code, same: false, hold: true, ...r.info, customer: null, address: null, note: rest.trim().slice(0, 500) } // "chốt HH2640 cho anh Tuấn"
      : strict ? { act: "unclear", code, why: [HOW] } : null;
  if (r.why.length) return { act: "unclear", code, why: r.why };
  return { act: "sale", code, same: false, ...r.info };
}

type Order = {
  order_no: string; product_code: string; product_name: string; size_eu: number; price: number; shipping_fee: number; amount: number; paid_amount: number;
  customer_name: string; phone: string; delivery: "ship" | "pickup" | "sameday"; street: string | null; pickup_date: string | null; note: string | null; status: string; created_at: string; transfer_content: string; tracking_no: string | null;
};
type Result = {
  result: string; order?: Order; product?: { status: string; image: string | null }; chats?: number[]; late?: string | null; moved?: string | null;
  who?: string; order_no?: string; sold_at?: string | null; minutes?: number; total?: number;
};

const d = (iso: string) => iso.split("-").reverse().join("/");
const at = (iso: string) => new Date(iso).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });

const NO_NAME = "Chưa ghi tên"; // hàm SQL tg_sale ghi chữ này khi chỉ khóa đôi
const warn = (r: Result) => [
  ...(r.late ? [`\n⚠️ Có khách web vừa đặt đôi này, đơn ${r.late}, chưa thấy tiền vào. Nếu khách đó chuyển trễ, web sẽ ghi "Cần hoàn tiền".`] : []),
  ...(r.moved ? [`\n⚠️ ${r.moved.split(" ")[1]} chốt từ tin này trước khi sửa vẫn đang bị khóa. Ghi nhầm thì nhắn "hủy chốt ${r.moved.split(" ")[1]}".`] : []),
];

/** Tin xác nhận đơn. inform = bản gửi sang nhóm đơn hàng, không kèm lời nhắc cho người vừa nhắn. */
export function orderCard(r: Result, inform = false): string {
  const o = r.order!, got = o.status === "pending" ? 0 : Math.max(o.paid_amount, o.amount), total = o.price + o.shipping_fee;
  const head = { new: "ĐÃ GHI ĐƠN", updated: "ĐÃ SỬA ĐƠN", same: "ĐƠN KHÔNG CÓ GÌ MỚI" }[r.result] ?? "ĐƠN";
  const lack = [...(o.phone ? [] : ["SĐT"]), ...(o.delivery !== "pickup" && !o.street ? ["địa chỉ"] : [])];
  const code = o.product_code, size = fmtSize(Number(o.size_eu));
  if (r.result === "shipped") return [
    `${MARK} ĐÃ LÊN ĐƠN ${code} (${o.order_no})`,
    `👟 ${o.product_name} · size ${size}`,
    ...(o.customer_name === NO_NAME ? [] : [`Khách: ${o.customer_name}${o.phone ? ` · ${o.phone}` : ""}`]),
    `🚚 Mã vận đơn: ${o.tracking_no || "chưa có"}`,
    ...(inform || o.tracking_no ? [] : [`Có mã thì trả lời (Reply) tin này: "đã lên đơn" kèm mã vận đơn.`]),
  ].join("\n");
  if (o.customer_name === NO_NAME && !got) return [
    `${MARK} ĐÃ CHỐT ${code} (${o.order_no})${r.result === "same" ? "" : " · web đã khóa đôi này"}`,
    `👟 ${o.product_name} · size ${size} · ${vnd(o.price)}`,
    ...(o.note ? [`Ghi chú: ${o.note}`] : []),
    ...(inform ? [] : [`\nLên đơn KiotViet xong: trả lời tin này "đã lên đơn" kèm mã vận đơn.`, `Khách không lấy: trả lời "hủy".`, ...warn(r)]),
  ].join("\n");
  return [
    `${MARK} ${head} ${o.order_no}${r.result === "new" ? " · web đã khóa đôi này" : ""}`,
    `👟 ${code} · ${o.product_name} · size ${fmtSize(Number(o.size_eu))}`,
    `Khách: ${o.customer_name}`,
    `SĐT: ${o.phone || "chưa có"}`,
    o.delivery === "pickup" ? `Nhận: lấy tại shop${o.pickup_date ? `, ngày ${d(o.pickup_date)}` : ""}` : `Địa chỉ: ${o.street || "chưa có"}`,
    `Giá ${vnd(o.price)}${o.delivery === "pickup" && !o.shipping_fee ? "" : ` + ship ${vnd(o.shipping_fee)} = ${vnd(total)}`}`,
    got ? `Đã nhận ${vnd(got)}, ${total > got ? `còn thu ${vnd(total - got)}` : "đã trả đủ"}` : "Chưa nhận tiền",
    ...(o.note ? [`Ghi chú: ${o.note}`] : []),
    ...(inform ? [] : [
      ...(lack.length ? [`\n⚠️ Còn thiếu ${lack.join(", ")}. Trả lời (Reply) tin này để bổ sung.`] : []),
      ...(got ? [] : [`\n💳 Khách chuyển khoản ghi "${o.transfer_content}" thì bot tự báo đã nhận. Nhận cách khác: trả lời "đã nhận 200k" hoặc "đã trả đủ".`, `Khách không lấy: nhắn "hủy chốt ${code}".`]),
      ...warn(r),
    ]),
  ].join("\n");
}

/** Các trường hợp không ghi được đơn. */
export function refuseText(code: string, r: Result): string {
  const o = r.order;
  switch (r.result) {
    case "not_found": return `❓ Không thấy mã ${code} trên web, chưa ghi đơn. Kiểm tra lại mã giúp mình.`;
    case "not_allowed": return "✋ Nhóm này chưa được dùng lệnh bán.";
    case "need_name": return `✋ Chưa ghi đơn và CHƯA khóa ${code}: thiếu tên khách. Nhắn lại theo mẫu:\n\n${saleForm(code)}`;
    case "locked": return `✋ KHOAN CHỐT ${code}: có khách web đang chuyển khoản đôi này, còn khoảng ${r.minutes} phút. Hết giờ mà web chưa bán thì nhắn lại.`;
    case "taken": return `✋ ${code} đã có người chốt lúc ${at(o!.created_at)}${o!.customer_name === NO_NAME ? "" : ` cho ${o!.customer_name}${o!.phone ? ` · ${o!.phone}` : ""}`}, đơn ${o!.order_no}. Chưa đổi gì, hỏi lại nhau trước khi báo khách.\nNếu là cùng một khách thì trả lời (Reply) tin xác nhận của bot để sửa.`;
    case "deposit": return `✋ ${code} đang có khách cọc: ${r.who}. Chưa ghi đơn.\nKhách đó lấy thì nhắn "đã lấy ${code}". Khách đó bỏ thì nhắn "bỏ cọc ${code}" trước.`;
    case "web_order": return `✋ ${code} đã có khách web mua, đơn ${r.order_no}. Chưa ghi đơn, đừng chốt với khách khác.`;
    case "sold": return `✋ ${code} trên web đã ghi Đã bán${r.sold_at ? ` lúc ${at(r.sold_at)}` : ""}. Chưa ghi đơn.\nNếu chính bạn vừa nhắn "bán ${code}" cho khách này thì nhắn "mở lại ${code}" trong nhóm up ảnh, rồi gửi lại tin này.`;
    case "held": return `✋ ${code} trên web đang ghi "Đang được giữ". Chưa ghi đơn. Kiểm tra trong trang quản trị → Giày.`;
    case "too_much": return `✋ ${code}: số tiền đã nhận lớn hơn tổng đơn (${vnd(r.total!)}). Chưa ghi. Bán giá khác thì ghi thêm dòng "Giá: ...".`;
    case "none": return `❓ ${code} không có đơn nào nhân viên đã chốt. Chưa đổi gì.`;
    case "paid": return `✋ Đơn ${o!.order_no} (${o!.product_code}) đã nhận ${vnd(Math.max(o!.paid_amount, o!.amount))} nên bot không tự hủy. Vào trang quản trị → Đơn hàng, đổi sang "Hủy", giày tự mở bán lại. Nhớ trả tiền cho khách nếu cần.`;
    default: return `⚠️ ${code}: chưa làm được (${r.result}).`;
  }
}

export async function runSale(chatId: number, cmd: SaleCommand, msgId: number) {
  if (cmd.act === "unclear") {
    const known = /^DH/.test(cmd.code);
    return reply(chatId, known ? `✋ Chưa sửa đơn ${cmd.code}: ${cmd.why.join("; ")}.` : `✋ CHƯA khóa ${cmd.code}: ${cmd.why.join("; ")}.${cmd.why[0] === HOW ? "" : `\nChỉ cần khóa đôi thì nhắn: chốt ${cmd.code}`}\nGhi kèm khách thì copy mẫu này, điền vào rồi gửi lại:\n\n${saleForm(cmd.code)}`, msgId);
  }
  let r: Result;
  try { r = await botDb<Result>("deposit", { ...cmd, act: cmd.act, chat_id: chatId, ref: `${chatId}:${msgId}` }); }
  catch (e) { return reply(chatId, `⚠️ Chưa ghi được ${cmd.code} (${(e as Error).message}). Đôi này CHƯA chắc đã khóa, nhắn lại giúp mình.`, msgId); }

  if (r.result === "cancelled") {
    const o = r.order!, text = `↩️ Đã hủy đơn ${o.order_no} · ${o.product_code}, khách ${o.customer_name}.${r.product?.status === "available" ? " Giày đã MỞ BÁN LẠI trên web." : r.product?.status === "sold" ? " Trên web đôi này đang ghi Đã bán nên mình giữ nguyên." : ""}`;
    await reply(chatId, text, msgId);
    return inform(r.chats, (id) => sendPhoto(id, null, text));
  }
  if (!["new", "updated", "same", "shipped"].includes(r.result)) return reply(chatId, refuseText(cmd.code, r), msgId);
  await sendPhoto(chatId, r.product?.image, orderCard(r), msgId);
  if (r.result !== "same") await inform(r.chats, (id) => sendPhoto(id, r.product?.image, orderCard(r, true)));
}

/** Báo sang các nhóm nhận báo đơn khác; lỗi 1 nhóm không ảnh hưởng nhóm kia. */
async function inform(chats: number[] | undefined, send: (id: number) => Promise<void>) {
  const all = await Promise.allSettled((chats ?? []).map(send));
  all.forEach((x) => { if (x.status === "rejected") console.error("[chot don] báo nhóm lỗi", (x.reason as Error).message); });
}
