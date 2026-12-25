-- Ô "Chờ set SOLD" trong /admin. CHƯA chạy trên Supabase: chạy ngay trước khi đưa bản này lên web.
-- sold_comment_id: bình luận SOLD web đã đăng dưới bài (để gỡ khi mở bán lại) · sold_caption_at: lúc chủ shop báo đã sửa caption.
alter table public.ig_posts
  add column sold_comment_id text,
  add column sold_caption_at timestamptz;
