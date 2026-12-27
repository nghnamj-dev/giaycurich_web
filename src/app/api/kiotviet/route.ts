/**
 * App GCR trên máy tiệm gọi vào đây để lấy file Excel chờ nhập KiotViet và báo kết quả.
 * Khoá của máy tiệm (header x-gcr-app) được đối chiếu với mã băm trong Supabase, ở Edge Function tg-bot.
 *   next {ready} → {job: {id, file_name, codes} | null}
 *   file {id, codes} → {content}: file .xlsx (base64) chỉ còn các mã này
 *   done {id, ok, result} → bot báo vào nhóm
 */
import { reply } from "@/lib/server/telegram";
import { botDb, botSecret } from "@/lib/server/sb-admin";
import { kvReport, type KvResult } from "@/lib/server/kiotviet-queue";
import { filterRows } from "@/lib/server/xlsx-filter";

export const runtime = "nodejs";
export const maxDuration = 30;

const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && /^[A-Z0-9][A-Z0-9._-]{0,39}$/.test(x)) : []);

export async function POST(req: Request) {
  const app_key = req.headers.get("x-gcr-app") ?? "";
  if (app_key.length < 32) return Response.json({ error: "forbidden" }, { status: 403 });
  if (!botSecret()) return Response.json({ error: "missing bot secret" }, { status: 500 });
  const b = (await req.json().catch(() => ({}))) as { action?: string; id?: number; ready?: boolean; codes?: unknown; ok?: boolean; result?: Partial<KvResult> };
  try {
    if (b.action === "next") {
      const { data } = await botDb<{ data: unknown }>("kvq_next", { app_key, ready: b.ready === true });
      return Response.json({ job: data ?? null });
    }
    if (!Number.isSafeInteger(b.id)) return Response.json({ error: "bad_request" }, { status: 400 });
    if (b.action === "file") {
      const { data } = await botDb<{ data: { content: string; codes: string[] } | null }>("kvq_file", { app_key, id: b.id });
      const want = list(b.codes);
      if (!data || !want.length || want.some((c) => !data.codes.includes(c))) return Response.json({ error: "bad_request" }, { status: 400 });
      return Response.json({ content: Buffer.from(filterRows(Buffer.from(data.content, "base64"), want)).toString("base64") });
    }
    if (b.action === "done") {
      const result: KvResult = { added: list(b.result?.added), existed: list(b.result?.existed), unsure: b.result?.unsure === true, ...(b.result?.error ? { error: String(b.result.error).slice(0, 300) } : {}) };
      const { data } = await botDb<{ data: { chat_id: number; message_id: number } | null }>("kvq_done", { app_key, id: b.id, ok: b.ok === true, result });
      if (data) await reply(data.chat_id, kvReport(b.ok === true, result), data.message_id);
      return Response.json({ ok: true });
    }
    return Response.json({ error: "bad_request" }, { status: 400 });
  } catch (e) {
    const msg = (e as Error).message;
    return Response.json({ error: msg }, { status: msg === "forbidden" ? 403 : 500 });
  }
}
