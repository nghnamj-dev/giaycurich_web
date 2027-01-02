/**
 * BÁO ĐƠN: gửi 1 tin qua mọi kênh đã cài.
 * Muốn thêm kênh (Zalo…): tạo file kênh theo kiểu Channel (xem types.ts) rồi thêm vào mảng dưới.
 */
import { email } from "./email";
import { buildMessage } from "./message";
import { telegram } from "./telegram";
import type { Channel, NotifyEvent, NotifyTargets, OrderRow } from "./types";

const channels: Channel[] = [email, telegram];

export async function notifyOrder(event: NotifyEvent, order: OrderRow, targets: NotifyTargets, baseUrl: string) {
  const msg = buildMessage(event, order, baseUrl);
  // gửi song song: kênh này chậm hoặc lỗi không giữ kênh kia
  return Promise.all(channels.map(async (c): Promise<{ channel: string; ok: boolean; error?: string; skipped?: boolean }> => {
    if (!c.ready(targets)) return { channel: c.name, ok: false, skipped: true };
    try { await c.send(msg, targets); return { channel: c.name, ok: true }; }
    catch (e) { return { channel: c.name, ok: false, error: e instanceof Error ? e.message : String(e) }; }
  }));
}
