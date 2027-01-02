/** Tin Telegram báo giày cọc đến hạn. Dữ liệu và quy tắc hạn nằm trong hàm SQL deposits_due (supabase/migrations/20270103_hen_lai_tong_ket.sql). */
import { fmtSize, vnd } from "@/lib/format";
import { botDb } from "./sb-admin";
import { sendText } from "./telegram";

export type DueItem = {
  kind: "deposit" | "order"; id: string; code: string; name: string; size: number | null; rest: number | null;
  customer: string; phone: string | null; amount: number; since: string; due: string; order_no: string | null; seen: boolean;
};
type Due = { today: string; items: DueItem[]; chosen: number[]; groups: number[] };

const site = () => process.env.NEXT_PUBLIC_SITE_URL || "https://giaycurich-web.vercel.app";
const d = (iso: string) => iso.split("-").reverse().join("/");
const MAX = 15; // Telegram giới hạn khoảng 20 tin/phút cho 1 nhóm

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400_000);

/** Mỗi đôi 1 tin, để trả lời (Reply) đúng tin là bot biết đôi nào. */
export function dueCard(i: DueItem, today: string) {
  const left = days(today, i.due);
  return [
    left > 0 ? "⏰ Ngày mai khách tới hạn lấy giày" : left === 0 ? "⏰ Hôm nay khách tới hạn lấy giày" : `🔴 Quá hạn ${-left} ngày, liên hệ khách`,
    `👟 ${i.code} · ${i.name}${i.size ? ` · size ${fmtSize(i.size)}` : ""}${i.order_no ? ` (đơn web ${i.order_no})` : ""}`,
    `Khách: ${i.customer}${i.phone ? ` · ${i.phone}` : ""}`,
    `Đã trả ${vnd(i.amount)} ngày ${d(i.since)}${i.rest && i.rest > 0 ? `, còn thu ${vnd(i.rest)}` : ""}`,
    `Ngày lấy: ${d(i.due)}`,
    `\nTrả lời tin này: "hẹn lại 3 ngày nữa", "bỏ cọc" hoặc "đã lấy".`,
  ].join("\n");
}

async function send(ids: number[], text: string) {
  const r = await Promise.allSettled(ids.map((chat_id) => sendText(chat_id, text)));
  r.forEach((x) => { if (x.status === "rejected") console.error("[coc] gửi tin lỗi", (x.reason as Error).message); });
  return r.filter((x) => x.status === "fulfilled").length;
}
/** Nơi chủ shop đã chọn; chưa chọn hoặc gửi không được (vd. đã chặn bot) thì nhắn vào nhóm. */
async function deliver(r: Due, text: string) {
  return (r.chosen.length ? await send(r.chosen, text) : 0) || send(r.groups.filter((g) => !r.chosen.includes(g)), text);
}

export async function remindDeposits() {
  const r = await botDb<Due>("deposits_due");
  const fresh = r.items.filter((i) => !i.seen);
  const sent: DueItem[] = [];
  for (const i of fresh.slice(0, MAX)) if (await deliver(r, dueCard(i, r.today))) sent.push(i);
  // chỉ đánh dấu đôi đã gửi được → đôi còn lại hôm sau báo tiếp
  if (sent.length) await botDb("deposits_notified", {
    deposits: sent.filter((i) => i.kind === "deposit").map((i) => Number(i.id)),
    orders: sent.filter((i) => i.kind === "order").map((i) => i.id),
  });
  if (fresh.length && !sent.length) throw new Error("no_recipient");
  if (fresh.length > MAX) await deliver(r, `… và ${fresh.length - MAX} đôi nữa tới hạn, mai mình nhắc tiếp. Xem đủ tại: ${site()}/admin?muc=deposits`);
  return { due: fresh.length, sent: sent.length };
}

type Sum = { n: number; sum: number };
export type Summary = { today: string; chats: number[]; paid: Sum; deposits: Sum; to_ship: { order_no: string; code: string; customer: string }[]; to_pay?: { order_no: string; code: string; customer: string }[]; due: DueItem[] };

/** Tổng kết cuối ngày cho nhóm đơn hàng. */
export function summaryText(s: Summary) {
  const list = (a: string[]) => a.slice(0, MAX).map((x) => `• ${x}`).concat(a.length > MAX ? [`… và ${a.length - MAX} đôi nữa`] : []);
  const late = s.due.filter((i) => i.due < s.today), soon = s.due.filter((i) => i.due >= s.today);
  const line = (i: DueItem) => `${i.order_no ? `${i.order_no} · ` : ""}${i.code} · ${i.customer} · hạn ${d(i.due)}`;
  return [
    `📊 Tổng kết ngày ${d(s.today)}`,
    [`Đơn đã nhận tiền: ${s.paid.n}${s.paid.n ? `, tổng ${vnd(s.paid.sum)}` : ""}`,
      `Cọc ghi tay: ${s.deposits.n}${s.deposits.n ? `, tổng ${vnd(s.deposits.sum)}` : ""}`].join("\n"),
    ...(s.to_ship.length ? [[`📦 Chưa gửi hàng (${s.to_ship.length}):`, ...list(s.to_ship.map((o) => `${o.order_no} · ${o.code} · ${o.customer}`))].join("\n")] : ["📦 Không còn đơn nào chờ gửi."]),
    ...(s.to_pay?.length ? [[`💳 Đã chốt, chưa nhận tiền (${s.to_pay.length}):`, ...list(s.to_pay.map((o) => `${o.order_no} · ${o.code} · ${o.customer}`))].join("\n")] : []),
    ...(soon.length ? [[`⏰ Cọc tới hạn hôm nay hoặc ngày mai (${soon.length}):`, ...list(soon.map(line))].join("\n")] : []),
    ...(late.length ? [[`🔴 Cọc quá hạn (${late.length}):`, ...list(late.map(line))].join("\n")] : []),
  ].join("\n\n");
}

export async function sendSummary() {
  const s = await botDb<Summary>("deposit", { act: "summary" });
  if (!s.chats.length) return { sent: 0 };
  const sent = await send(s.chats, summaryText(s));
  if (!sent) throw new Error("no_recipient");
  return { sent };
}

export async function testDeposits() {
  const r = await botDb<Due>("deposits_due");
  return deliver(r, "🔔 Tin thử: khi có giày cọc đến hạn, bot sẽ nhắn ở đây.");
}
