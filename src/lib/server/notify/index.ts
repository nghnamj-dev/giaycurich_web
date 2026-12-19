/**
 * BÁO ĐƠN: gửi 1 tin qua mọi kênh đã cài.
 * Muốn thêm kênh (Telegram, Zalo…): tạo file kênh theo kiểu Channel (xem types.ts) rồi thêm vào mảng dưới.
 */
import { email } from "./email";
import { buildMessage } from "./message";
import type { Channel, NotifyEvent, NotifyTargets, OrderRow } from "./types";

const channels: Channel[] = [email];

export async function notifyOrder(event: NotifyEvent, order: OrderRow, targets: NotifyTargets, baseUrl: string) {
  const msg = buildMessage(event, order, baseUrl);
  const results: { channel: string; ok: boolean; error?: string; skipped?: boolean }[] = [];
  for (const c of channels) {
    if (!c.ready(targets)) { results.push({ channel: c.name, ok: false, skipped: true }); continue; }
    try { await c.send(msg, targets); results.push({ channel: c.name, ok: true }); }
    catch (e) { results.push({ channel: c.name, ok: false, error: e instanceof Error ? e.message : String(e) }); }
  }
  return results;
}
