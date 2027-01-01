/** Tin Telegram báo giày cọc đến hạn. Dữ liệu và quy tắc hạn nằm trong hàm SQL deposits_due (supabase/migrations/20261231_giay_coc.sql). */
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
const MAX = 15; // tin Telegram dài nhất 4096 ký tự

function card(i: DueItem, today: string) {
  return [
    `👟 ${i.code} · ${i.name}${i.size ? ` · size ${fmtSize(i.size)}` : ""}${i.order_no ? ` (đơn web ${i.order_no})` : ""}`,
    `Khách: ${i.customer}${i.phone ? ` · ${i.phone}` : ""}`,
    `Đã trả ${vnd(i.amount)} ngày ${d(i.since)}${i.rest && i.rest > 0 ? `, còn thu ${vnd(i.rest)}` : ""}`,
    `Ngày lấy: ${d(i.due)}${i.due < today ? " (đã quá hạn)" : " (hôm nay)"}`,
  ].join("\n");
}

/** null = không có đôi nào mới đến hạn, khỏi nhắn. */
export function dueMessage(items: DueItem[], today: string): string | null {
  const fresh = items.filter((i) => !i.seen), old = items.filter((i) => i.seen);
  if (!fresh.length) return null;
  return [
    `⏰ ${fresh.length} đôi giày cọc đến hạn`,
    ...fresh.slice(0, MAX).map((i) => card(i, today)),
    ...(fresh.length > MAX ? [`… và ${fresh.length - MAX} đôi nữa`] : []),
    ...(old.length ? [`Đã báo trước đó, vẫn chưa xử lý: ${old.slice(0, 20).map((i) => i.code).join(", ")}${old.length > 20 ? "…" : ""}`] : []),
    `Bấm "Khách đã lấy" hoặc "Khách bỏ cọc" tại: ${site()}/admin?muc=deposits\nĐôi có mã đơn web thì đổi trạng thái tại: ${site()}/admin?muc=orders`,
  ].join("\n\n");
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
  const text = dueMessage(r.items, r.today);
  if (!text) return { due: 0, sent: 0 };
  const fresh = r.items.filter((i) => !i.seen);
  const sent = await deliver(r, text);
  if (!sent) throw new Error("no_recipient"); // chưa đánh dấu đã báo → hôm sau báo lại
  await botDb("deposits_notified", {
    deposits: fresh.filter((i) => i.kind === "deposit").map((i) => Number(i.id)),
    orders: fresh.filter((i) => i.kind === "order").map((i) => i.id),
  });
  return { due: fresh.length, sent };
}

export async function testDeposits() {
  const r = await botDb<Due>("deposits_due");
  return deliver(r, "🔔 Tin thử: khi có giày cọc đến hạn, bot sẽ nhắn ở đây.");
}
