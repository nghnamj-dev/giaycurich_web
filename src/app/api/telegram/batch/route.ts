/**
 * Chạy hàng đợi "gửi ảnh hàng loạt" của bot Telegram (mỗi đôi: up 6 ảnh + tách nền ảnh bìa).
 * Bot gọi ngay sau khi nhận "xong"; mỗi lần chạy tối đa ~4 phút rồi tự gọi lần tiếp theo nếu còn đôi.
 * Trang /admin cũng gọi (kèm đăng nhập nhân viên) sau khi thêm giày, để up các ảnh đã gửi trước vào nhóm.
 * Vercel Cron gọi mỗi ngày 1 lần để dọn việc còn sót.
 */
import { after } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { botSecret, requireStaff } from "@/lib/server/sb-admin";
import { kickBatch, runBatch } from "@/lib/server/batch";

export const runtime = "nodejs";
export const maxDuration = 300;

function internal(req: Request) {
  const a = Buffer.from(req.headers.get("x-gcr-secret") || ""), b = Buffer.from(botSecret());
  return b.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

async function work(origin: string) {
  const r = await runBatch(230_000);
  if (r.more) await kickBatch(origin);
  return r;
}

export async function GET(req: Request) {
  const want = process.env.CRON_SECRET;
  if (!want || req.headers.get("authorization") !== `Bearer ${want}`) return Response.json({ error: "forbidden" }, { status: 403 });
  return Response.json(await work(new URL(req.url).origin));
}

export async function POST(req: Request) {
  if (!internal(req) && !(await requireStaff(req))) return Response.json({ error: "forbidden" }, { status: 403 });
  const origin = new URL(req.url).origin;
  after(() => work(origin).catch((e) => console.error("[batch]", (e as Error).message)));
  return Response.json({ ok: true });
}
