-- Nút "Xóa" trong /admin → Đăng Instagram → Chờ duyệt. CHƯA chạy trên Supabase: chạy ngay trước khi đưa bản này lên web.
-- ig_skipped_at: lúc bỏ bài Instagram của đôi này. Đôi giày vẫn bán bình thường trên web; lấy lại bài = đặt về null.
alter table public.products add column ig_skipped_at timestamptz;
