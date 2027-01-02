/**
 * Hàng đợi "gửi ảnh hàng loạt" qua Telegram: mỗi việc = 1 đôi (6 ảnh) đã được chia sẵn trong bảng tg_jobs.
 * Máy chủ làm lần lượt từng đôi; hết thời gian 1 lần chạy thì tự gọi lần chạy tiếp theo cho tới khi xong.
 */
import { botDb, botSecret } from "./sb-admin";
import { igReady, reply, tg } from "./telegram";
import { uploadPair } from "./pair";

const site = () => process.env.NEXT_PUBLIC_SITE_URL || "https://giaycurich-web.vercel.app";

/** Gọi /api/telegram/batch chạy nền (không chờ chạy xong). */
export async function kickBatch(origin: string) {
  await fetch(`${origin}/api/telegram/batch`, {
    method: "POST", headers: { "x-gcr-secret": botSecret() }, cache: "no-store", signal: AbortSignal.timeout(4000),
  }).catch(() => null); // hết 4 giây thì thôi chờ, máy chủ bên kia vẫn chạy tiếp
}

/** Ảnh gửi trước, giờ mã đã có trên web → vào hàng đợi up. released = mã vừa chuyển, waiting = mã vẫn chờ file Excel. */
export const releaseHolds = () => botDb<{ released: string[]; waiting: string[] }>("hold_release")
  .catch((e) => { console.error("[holds]", (e as Error).message); return { released: [] as string[], waiting: [] as string[] }; });

type Job = { id: number; code: string; file_ids: string[]; pos: number; batch_id: number; chat_id: number; start_msg: number; progress_msg: number | null; total: number };
type Done = { batch_id: number; chat_id: number; start_msg: number; progress_msg: number | null; total: number; done: number; failed: number; left: number; failed_codes: string[]; finished: boolean };

/** Làm các đôi đang chờ cho tới khi hết việc hoặc hết budgetMs. Trả về còn việc hay không. */
export async function runBatch(budgetMs: number): Promise<{ processed: number; more: boolean }> {
  const t0 = Date.now();
  let processed = 0;
  const notCut = new Map<number, string[]>();
  await releaseHolds(); // vd. mã vừa được thêm trong /admin
  while (Date.now() - t0 < budgetMs) {
    const { job } = await botDb<{ job: Job | null }>("job_next");
    if (!job) return { processed, more: false };
    if (job.pos === 1 && !job.progress_msg) {
      const m = await tg<{ message_id: number }>("sendMessage", { chat_id: job.chat_id, text: `⏳ Đang up: 0/${job.total} đôi…` }).catch(() => null);
      if (m) { job.progress_msg = m.message_id; await botDb("batch_set_msg", { batch_id: job.batch_id, message_id: m.message_id }).catch(() => null); }
    }
    let ok = false, note = "";
    try {
      const r = await uploadPair(job.code, job.file_ids, 40_000);
      ok = r.ok; note = r.ok ? (r.failed.length ? `lỗi ảnh ${r.failed.join(",")}` : "") : (r.error || "lỗi");
      if (r.ok && !r.cut) notCut.set(job.batch_id, [...(notCut.get(job.batch_id) ?? []), job.code]);
    } catch (e) { note = (e as Error).message; }
    processed++;
    const d = await botDb<Done>("job_done", { id: job.id, ok, note });
    const pm = d.progress_msg ?? job.progress_msg;
    if (pm) await tg("editMessageText", { chat_id: d.chat_id, message_id: pm, text: `⏳ Đang up: ${d.done + d.failed}/${d.total} đôi… (vừa xong ${job.code})` }).catch(() => null);
    if (d.finished) {
      if (pm) await tg("deleteMessage", { chat_id: d.chat_id, message_id: pm }).catch(() => null);
      const nc = notCut.get(d.batch_id) ?? [];
      await reply(d.chat_id,
        `✅ Xong đợt: đã up ${d.done}/${d.total} đôi lên web, ảnh đầu mỗi đôi đã tách nền${nc.length ? ` (trừ ${nc.join(", ")}: web sẽ tự thử lại)` : ""}.` +
        (d.failed ? `\n⚠️ Up lỗi ${d.failed} đôi: ${d.failed_codes.join(", ")}. Gửi lại riêng từng đôi: 6 ảnh rồi nhắn mã.` : "") +
        `\n${site()}/vi/kho-giay${d.done ? igReady(site()) : ""}`, d.start_msg);
    }
  }
  return { processed, more: true };
}
