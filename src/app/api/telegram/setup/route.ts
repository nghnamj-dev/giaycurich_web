/** Chủ shop bấm "Kết nối bot" trong /admin → báo Telegram gửi tin về web (setWebhook). GET = xem tình trạng. */
import { requireOwner } from "@/lib/server/sb-admin";
import { botToken, tg, webhookSecret } from "@/lib/server/telegram";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function missing() {
  return [!process.env.TELEGRAM_BOT_TOKEN && "TELEGRAM_BOT_TOKEN", !process.env.SUPABASE_SECRET_KEY && "SUPABASE_SECRET_KEY"].filter(Boolean) as string[];
}

export async function GET(req: Request) {
  const miss = missing();
  if (miss.length) return Response.json({ missing: miss });
  const auth = await requireOwner(req);
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status });
  try {
    const [me, info] = await Promise.all([
      tg<{ username: string }>("getMe"),
      tg<{ url: string; pending_update_count: number; last_error_message?: string }>("getWebhookInfo"),
    ]);
    const expected = `${new URL(req.url).origin}/api/telegram`;
    return Response.json({ bot: me.username, connected: info.url === expected, url: info.url, lastError: info.last_error_message ?? null });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}

export async function POST(req: Request) {
  const miss = missing();
  if (miss.length) return Response.json({ missing: miss }, { status: 400 });
  const auth = await requireOwner(req);
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status });
  if (!botToken()) return Response.json({ error: "no_token" }, { status: 400 });
  try {
    const url = `${new URL(req.url).origin}/api/telegram`;
    await tg("setWebhook", { url, secret_token: webhookSecret(), allowed_updates: ["message"], drop_pending_updates: false });
    const me = await tg<{ username: string }>("getMe");
    return Response.json({ ok: true, bot: me.username, url });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
