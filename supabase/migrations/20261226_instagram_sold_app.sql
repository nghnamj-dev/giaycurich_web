-- App "Tổng hợp tin nhắn GCR" trên máy tiệm đọc danh sách "Chờ set SOLD". CHƯA chạy trên Supabase: chạy ngay trước khi đưa bản này lên web.
-- Hàm công khai (anon) vì chỉ trả về thứ khách đã xem được: mã, size, ảnh của đôi đã bán và link bài Instagram công khai.
-- Không trả về caption, đơn hàng hay thông tin khách. Chỉ đọc.
create function public.ig_cho_set_sold()
returns table (id bigint, product_code text, size_eu numeric, account text, permalink text, image text)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.product_code, pr.size_eu::numeric, p.account, p.permalink, pr.images[1]
  from public.ig_posts p join public.products pr on pr.code = p.product_code
  where p.status = 'posted' and p.permalink is not null and p.sold_caption_at is null and pr.status = 'sold'
  order by p.posted_at
  limit 100
$$;
revoke all on function public.ig_cho_set_sold() from public;
grant execute on function public.ig_cho_set_sold() to anon, authenticated;
