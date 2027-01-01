/**
 * Kênh TELEGRAM: bot của shop nhắn vào các nhóm chủ shop đã tick trong /admin → Báo đơn.
 * Dùng chung TELEGRAM_BOT_TOKEN với bot up ảnh.
 */
import { botToken, sendText } from "../telegram";
import type { Channel } from "./types";

export const telegram: Channel = {
  name: "telegram",
  ready: (t) => !!botToken() && t.tg_to.length > 0,
  async send(msg, t) {
    const r = await Promise.allSettled(t.tg_to.map((id) => sendText(id, msg.text)));
    const bad = r.flatMap((x) => (x.status === "rejected" ? [(x.reason as Error).message] : []));
    if (bad.length) throw new Error(bad.join("; "));
  },
};
