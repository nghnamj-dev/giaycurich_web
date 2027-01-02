/** Dữ liệu chung cho mọi kênh báo đơn. */
export type NotifyEvent = "new" | "paid" | "test";

export type OrderRow = {
  order_no: string; product_code: string; product_name: string; size_eu: number | null; price: number;
  customer_name: string; phone: string; delivery: "ship" | "pickup" | "sameday";
  province: string | null; ward: string | null; street: string | null; pickup_date: string | null; note: string | null;
  pay_type: "deposit" | "full"; amount: number; shipping_fee: number | null; paid_amount?: number | null;
  transfer_content: string | null; status: string; created_at: string; source?: "web" | "chat";
};

/** Cài đặt lấy từ bảng notify_settings (database gửi kèm mỗi lần). */
export type NotifyTargets = { email_to: string[]; tg_to: number[] };

export type Message = { subject: string; text: string; html: string };

/** Một kênh báo (Email, Telegram, sau này Zalo…). Thêm kênh mới = viết 1 file theo mẫu này rồi gắn vào channels trong index.ts. */
export type Channel = {
  name: string;
  /** Kênh đã được cài đủ (có mật khẩu, có người nhận) chưa. */
  ready: (t: NotifyTargets) => boolean;
  send: (msg: Message, t: NotifyTargets) => Promise<void>;
};
