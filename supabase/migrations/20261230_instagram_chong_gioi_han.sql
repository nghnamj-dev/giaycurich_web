-- Đăng Instagram ổn định hơn. CHƯA chạy trên Supabase: chạy file này ngay trước khi đưa bản web mới lên.
-- container_id: mã bài nháp trên Instagram, lưu trước khi bấm đăng. Đăng lại thì hỏi Instagram bài nháp đó đã lên chưa, để không đăng trùng.
-- limited_until: Instagram đang giới hạn, tạm khóa nút đăng của trang đó tới giờ này.
alter table public.ig_posts
  add column if not exists container_id text,
  add column if not exists limited_until timestamptz;
