/**
 * Kết nối cơ sở dữ liệu Supabase (dự án "giaycurich", máy chủ Singapore).
 * Đây là khóa CÔNG KHAI (publishable): chỉ đọc được giày và gọi hàm đặt đơn, không đọc được đơn hàng.
 * Có thể ghi đè bằng biến môi trường NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.
 */
export const supabaseConfig = {
  url: process.env.NEXT_PUBLIC_SUPABASE_URL || "https://kfchwybikwebtmpjpadl.supabase.co",
  key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_qehgRC8gfjCOKMAEE8bSEg_F8bIaHdC",
};
