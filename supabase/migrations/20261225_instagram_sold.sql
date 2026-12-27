-- Ô "Chờ set SOLD" trong /admin. CHƯA chạy trên Supabase: chạy ngay trước khi đưa bản này lên web.
-- sold_caption_at: lúc web đọc thấy caption đã ghi SOLD (hoặc bài đã bị xóa) → bài rời khỏi ô.
alter table public.ig_posts add column sold_caption_at timestamptz;
