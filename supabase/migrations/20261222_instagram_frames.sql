-- Ảnh có khung cho bài Instagram (đã chạy trên Supabase ngày 22/12/2026).
-- ig_posts.cover: đường dẫn ảnh có khung trong kho ảnh "products", đăng làm ảnh đầu tiên · ig_posts.frame: khung, tên, vị trí ảnh đã chọn (để sửa lại).
-- ig_settings.frames: khung chủ shop tự tải lên, thay cho khung có sẵn ({ "nam": {...}, "nu": {...} }).
alter table public.ig_posts
  add column cover text check (cover ~ '^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$'),
  add column frame jsonb;
alter table public.ig_settings add column frames jsonb not null default '{}'::jsonb;
