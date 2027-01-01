/**
 * Database Supabase gọi vào đây khi có đơn mới hoặc đơn đã thanh toán.
 * Kèm mật khẩu x-notify-secret = biến NOTIFY_SECRET trên Vercel (Supabase giữ bản trong Vault).
 * GET (nhân viên đăng nhập): xem kênh email đã cài đủ chưa.
 * PUT (chủ shop): gửi tin thử qua 1 kênh ({ channel: "email" | "telegram" }) tới nơi nhận đang lưu, trả kết quả ngay.
 */
import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { supabaseConfig } from "@/config/supabase";
import { requireOwner, requireStaff } from "@/lib/server/sb-admin";
import { notifyOrder } from "@/lib/server/notify";
import { emailConfigured } from "@/lib/server/notify/email";
import type { NotifyEvent, OrderRow } from "@/lib/server/notify/types";

export const runtime = "nodejs";
export const maxDuration = 30;

function fromDb(req: Request) {
  const a = Buffer.from(req.headers.get("x-notify-secret") || ""), b = Buffer.from(process.env.NOTIFY_SECRET || "");
  return b.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

export async function GET(req: Request) {
  if (!(await requireStaff(req))) return Response.json({ error: "forbidden" }, { status: 403 });
  return Response.json({ email: emailConfigured(), from: emailConfigured() ? process.env.GMAIL_USER : null, secret: !!process.env.NOTIFY_SECRET });
}

export async function POST(req: Request) {
  if (!fromDb(req)) return Response.json({ error: "forbidden" }, { status: 403 });
  const b = (await req.json().catch(() => null)) as { event?: NotifyEvent; order?: OrderRow; email_to?: string[]; tg_to?: number[] } | null;
  if (!b?.order || !b.event || !["new", "paid", "test"].includes(b.event)) return Response.json({ error: "bad_request" }, { status: 400 });
  const email_to = (b.email_to ?? []).filter((e) => typeof e === "string" && EMAIL_RE.test(e)).slice(0, 10);
  const tg_to = (b.tg_to ?? []).filter((n) => Number.isSafeInteger(n)).slice(0, 10);
  const results = await notifyOrder(b.event, b.order, { email_to, tg_to }, new URL(req.url).origin);
  if (results.some((r) => r.error)) console.error("notify failed", results);
  return Response.json({ results });
}

const SAMPLE: OrderRow = {
  order_no: "DH-THU", product_code: "GCR0", product_name: "Đơn thử (không có thật)", size_eu: 42, price: 1000000,
  customer_name: "Khách thử", phone: "0900000000", delivery: "ship", province: "TP. Hồ Chí Minh", ward: "Phường Thủ Đức",
  street: "238/3A Hoàng Diệu 2", pickup_date: null, note: null, pay_type: "deposit", amount: 100000, shipping_fee: 25000,
  paid_amount: 100000, transfer_content: "GCR0 DH-THU", status: "paid", created_at: new Date().toISOString(),
};

export async function PUT(req: Request) {
  const own = await requireOwner(req);
  if (!own.ok) return Response.json({ error: own.error }, { status: own.status });
  const token = req.headers.get("authorization")!.replace(/^Bearer\s+/i, "");
  const sb = createClient(supabaseConfig.url, supabaseConfig.key, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
  const { channel } = (await req.json().catch(() => ({}))) as { channel?: string };
  if (channel === "telegram") {
    const { data } = await sb.from("tg_chats").select("chat_id").eq("order_notify", true);
    const tg_to = (data ?? []).map((c) => c.chat_id as number);
    if (!tg_to.length) return Response.json({ error: "no_recipients" }, { status: 400 });
    return Response.json({ results: await notifyOrder("test", SAMPLE, { email_to: [], tg_to }, new URL(req.url).origin) });
  }
  const { data } = await sb.from("notify_settings").select("email_to").eq("id", 1).maybeSingle();
  const email_to = ((data?.email_to as string[]) ?? []).filter((e) => EMAIL_RE.test(e));
  if (!email_to.length) return Response.json({ error: "no_recipients" }, { status: 400 });
  const results = await notifyOrder("test", SAMPLE, { email_to, tg_to: [] }, new URL(req.url).origin);
  return Response.json({ results, email_to });
}
