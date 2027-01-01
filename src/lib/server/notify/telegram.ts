/**
 * Kênh TELEGRAM: bot của shop nhắn vào các nhóm chủ shop đã tick trong /admin → Báo đơn.
 * Dùng chung TELEGRAM_BOT_TOKEN với bot up ảnh.
 */
import { botToken, tg, TgError } from "../telegram";
import type { Channel } from "./types";

async function send(chat_id: number, text: string) {
  const body = { text, link_preview_options: { is_disabled: true } };
  try { await tg("sendMessage", { chat_id, ...body }); }
  catch (e) {
    // Telegram đổi số nhóm khi nhóm được nâng cấp (vd. bật lịch sử cho người mới) → gửi lại vào số mới
    if (!(e instanceof TgError) || !e.migrateTo) throw e;
    await tg("sendMessage", { chat_id: e.migrateTo, ...body });
  }
}

export const telegram: Channel = {
  name: "telegram",
  ready: (t) => !!botToken() && t.tg_to.length > 0,
  async send(msg, t) {
    const r = await Promise.allSettled(t.tg_to.map((id) => send(id, msg.text)));
    const bad = r.flatMap((x) => (x.status === "rejected" ? [(x.reason as Error).message] : []));
    if (bad.length) throw new Error(bad.join("; "));
  },
};
