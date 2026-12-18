/**
 * Tự tách nền ảnh bìa trên máy chủ.
 * - Bot Telegram gọi sau khi up ảnh 1 đôi (kèm mật khẩu bot).
 * - Trang /admin tự gọi khi mở, để dọn các đôi còn sót (kèm đăng nhập nhân viên).
 * Body: { code } để tách 1 đôi, hoặc {} để tách lần lượt các đôi chưa tách (tối đa ~45 giây mỗi lần gọi).
 */
import { timingSafeEqual } from "node:crypto";
import { botSecret, requireStaff } from "@/lib/server/sb-admin";
import { cutCover, pendingCuts } from "@/lib/server/cutout";

export const runtime = "nodejs";
export const maxDuration = 60;

function internal(req: Request) {
  const a = Buffer.from(req.headers.get("x-gcr-secret") || ""), b = Buffer.from(botSecret());
  return b.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

// Vercel Cron (mỗi ngày 1 lần) dọn các đôi còn sót
export async function GET(req: Request) {
  const want = process.env.CRON_SECRET;
  if (!want || req.headers.get("authorization") !== `Bearer ${want}`) return Response.json({ error: "forbidden" }, { status: 403 });
  return run({});
}

export async function POST(req: Request) {
  if (!internal(req) && !(await requireStaff(req))) return Response.json({ error: "forbidden" }, { status: 403 });
  return run((await req.json().catch(() => ({}))) as { code?: string });
}

async function run(body: { code?: string }) {
  const t0 = Date.now();
  const all = await pendingCuts();
  const want = body.code?.toUpperCase();
  const jobs = want ? all.filter((j) => j.code === want) : all;
  const done: string[] = [], failed: { code: string; error: string }[] = [];
  for (const j of jobs) {
    if (Date.now() - t0 > 40_000) break;
    try { await cutCover(j.code, j.cover); done.push(j.code); }
    catch (e) { failed.push({ code: j.code, error: (e as Error).message }); console.error("[cutout]", j.code, (e as Error).message); }
  }
  return Response.json({ done, failed, left: all.length - done.length - failed.length, ms: Date.now() - t0 });
}
