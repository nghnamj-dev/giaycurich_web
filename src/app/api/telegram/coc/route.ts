/** Báo giày cọc đến hạn qua Telegram. Vercel Cron gọi mỗi sáng (2:00 UTC = 9 giờ VN); chủ shop bấm "Gửi tin thử" trong /admin → Telegram. */
import { requireOwner } from "@/lib/server/sb-admin";
import { remindDeposits, testDeposits } from "@/lib/server/deposits";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(req: Request) {
  const want = process.env.CRON_SECRET;
  if (!want || req.headers.get("authorization") !== `Bearer ${want}`) return Response.json({ error: "forbidden" }, { status: 403 });
  try {
    return Response.json(await remindDeposits());
  } catch (e) {
    console.error("[coc]", (e as Error).message);
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requireOwner(req);
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status });
  try {
    return Response.json({ sent: await testDeposits() });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
