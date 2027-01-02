/** Soạn nội dung báo đơn (dùng chung cho mọi kênh). */
import { site } from "@/config/site";
import { vnd, fmtSize } from "@/lib/format";
import type { Message, NotifyEvent, OrderRow } from "./types";

const DELIVERY = { ship: "Giao tận nơi", pickup: "Lấy tại shop", sameday: "Giao trong ngày" } as const;
const TITLE: Record<Exclude<NotifyEvent, "paid">, string> = { new: "🆕 Đơn mới, chờ chuyển khoản", test: "🧪 Tin thử báo đơn" };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const date = (iso: string) => new Date(iso).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });

export function buildMessage(event: NotifyEvent, o: OrderRow, baseUrl: string): Message {
  const addr = [o.street, o.ward, o.province].filter(Boolean).join(", ");
  const got = o.paid_amount || o.amount;
  const rest = o.price + (o.shipping_fee ?? 0) - got;
  const title = event === "paid" ? (rest > 0 ? "💰 Khách đã đặt cọc" : "✅ Khách đã trả đủ") : TITLE[event];
  const rows: [string, string][] = [
    ["Mã đơn", o.order_no],
    ["Giày", `${o.product_code} · ${o.product_name}${o.size_eu ? ` · size ${fmtSize(Number(o.size_eu))}` : ""}`],
    ["Giá giày", vnd(o.price)],
    event === "new" ? ["Cần chuyển", `${vnd(o.amount)} (${o.pay_type === "deposit" ? "đặt cọc" : "trả đủ"})`]
      : ["Đã chuyển", `${vnd(got)} (${rest > 0 ? "đặt cọc" : "trả đủ"})`],
    ...(event !== "new" && rest > 0 ? [["Còn thu", `${vnd(rest)}${o.shipping_fee ? " (gồm phí ship)" : ""}`] as [string, string]] : []),
    ["Khách", o.customer_name],
    ["SĐT", o.phone || "chưa có"],
    ["Nhận hàng", DELIVERY[o.delivery] ?? o.delivery],
  ];
  if (o.delivery === "pickup") { if (o.pickup_date) rows.push(["Hẹn lấy", new Date(o.pickup_date).toLocaleDateString("vi-VN")]); }
  else if (addr) rows.push(["Địa chỉ", addr]);
  if (o.note) rows.push(["Ghi chú", o.note]);
  if (o.transfer_content) rows.push(["Nội dung CK", o.transfer_content]);
  if (o.source === "chat") rows.push(["Nguồn", "Nhân viên chốt với khách"]);
  rows.push(["Lúc đặt", date(o.created_at)]);

  const admin = `${baseUrl}/admin?muc=orders`;
  const subject = `${title} ${o.order_no} · ${o.product_code} · ${o.customer_name}`;
  const text = [`${title} — ${site.name}`, "", ...rows.map(([k, v]) => `${k}: ${v}`), "", `Mở trang quản trị: ${admin}`].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;color:#1a1a1a">
<h2 style="margin:0 0 12px;font-size:18px">${esc(title)}</h2>
<table style="border-collapse:collapse;width:100%;font-size:14px">${rows
    .map(([k, v]) => `<tr><td style="padding:6px 10px 6px 0;color:#666;white-space:nowrap;vertical-align:top">${esc(k)}</td><td style="padding:6px 0;font-weight:600">${esc(v)}</td></tr>`)
    .join("")}</table>
<p style="margin:18px 0"><a href="${esc(admin)}" style="background:#9CAF88;color:#111;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:700">Mở đơn trong trang quản trị</a></p>
<p style="color:#888;font-size:12px">Mail tự động từ web ${esc(site.name)}.</p></div>`;
  return { subject, text, html };
}
