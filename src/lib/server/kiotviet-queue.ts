/**
 * File Excel thả vào nhóm Telegram → KiotViet, KHÔNG dùng API KiotViet:
 * web cất file vào hàng đợi (bảng kv_files), app GCR trên máy tiệm lấy về, tra mã nào chưa có trong KiotViet
 * rồi tự bấm Import các mã đó, xong báo lại qua /api/kiotviet để bot trả lời vào nhóm.
 */
import { botDb } from "./sb-admin";
import { reply } from "./telegram";

const MAX = 2 * 1024 * 1024;

/** Không bao giờ làm hỏng phần cập nhật web: lỗi thì chỉ báo. */
export async function queueKiotViet(chatId: number, msgId: number, fileName: string, buf: Buffer, codes: string[]) {
  if (!codes.length) return;
  if (buf.length > MAX) return reply(chatId, "⚠️ File lớn hơn 2 MB nên app không tự nhập vào KiotViet. Bạn nhập tay trong KiotViet giúp mình.", msgId);
  try {
    const q = await botDb<{ id: number | null; online: boolean; ready: boolean }>("kvq_put", { chat_id: chatId, message_id: msgId, file_name: fileName, content: buf.toString("base64"), codes });
    if (q.id == null) return; // Telegram gửi lại tin cũ
    if (!q.online) await reply(chatId, "🕒 Máy tiệm hoặc app GCR đang tắt. File đang chờ, mở app lên là tự nhập vào KiotViet.", msgId);
    else if (!q.ready) await reply(chatId, "🔑 App GCR chưa đăng nhập KiotViet. File đang chờ: trên máy tiệm, chuột phải biểu tượng GCR cạnh đồng hồ → KiotViet (đăng nhập / mở).", msgId);
  } catch (e) {
    console.error("[kiotviet] không cất được file", (e as Error).message);
    await reply(chatId, "⚠️ Web đã cập nhật, nhưng chưa chuyển được file sang KiotViet. Thả lại file, hoặc nhập tay trong KiotViet.", msgId);
  }
}

export type KvResult = { added: string[]; existed: string[]; error?: string; unsure?: boolean };

const codes = (l: string[]) => l.slice(0, 30).join(", ") + (l.length > 30 ? ` … và ${l.length - 30} mã nữa` : "");

export function kvReport(ok: boolean, r: KvResult): string {
  const had = r.existed.length ? `\nℹ️ ${r.existed.length} mã đã có sẵn trong KiotViet nên giữ nguyên, không ghi đè.` : "";
  if (ok) return r.added.length ? `✅ KiotViet: đã nhập ${r.added.length} mã mới: ${codes(r.added)}.${had}` : `✅ KiotViet: không có mã mới, không phải nhập gì.${had}`;
  if (r.unsure) return `⚠️ KiotViet: app đã gửi file nhưng chưa thấy đủ mã (${r.error ?? "không rõ kết quả"}). Mở KiotViet → Hàng hóa kiểm tra trước khi nhập lại.${r.added.length ? `\nĐã thấy: ${codes(r.added)}.` : ""}`;
  return `⚠️ KiotViet: chưa nhập được (${r.error ?? "lỗi không rõ"}). Bạn nhập tay file này trong KiotViet → Hàng hóa → Import giúp mình.${had}`;
}
