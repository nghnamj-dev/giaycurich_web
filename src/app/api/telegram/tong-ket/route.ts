/** Tổng kết cuối ngày vào nhóm đơn hàng. Vercel Cron gọi lúc 15:00 UTC = 22 giờ VN (gói Hobby có thể trễ tới gần 1 tiếng). */
import { sendSummary } from "@/lib/server/deposits";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(req: Request) {
  const want = process.env.CRON_SECRET;
  if (!want || req.headers.get("authorization") !== `Bearer ${want}`) return Response.json({ error: "forbidden" }, { status: 403 });
  try {
    return Response.json(await sendSummary());
  } catch (e) {
    console.error("[tong-ket]", (e as Error).message);
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
