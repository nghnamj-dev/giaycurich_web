-- App "Menu ảnh giày" trên máy tiệm lấy ảnh khung của web, nối theo mã giày. Chỉ đọc.
-- (27/12: bản đầu của anh_khung chỉ trả các đôi đã đưa vào hàng chờ Instagram, đã chạy trên Supabase; file này thay bản đó.)

-- Mã phiên bản của ảnh khung tự ghép: đổi khi ảnh đầu, chữ trên khung hoặc hình khung đổi. Giá chỉ tính khi khung có ghi giá.
create function private.khung_ban(pr public.products, frames jsonb)
returns text language sql stable set search_path = ''
as $$
  select md5(jsonb_build_array(1, pr.images[1], pr.name, pr.brand, pr.size_eu, pr.length_cm, frames,
    case when frames::text like '%"price"%' then pr.price end)::text)
$$;

drop function if exists public.anh_khung(timestamptz);
-- cover = file khung của bài Instagram mới nhất; chưa có bài, hoặc bài ghép bằng ảnh cũ, thì null và app lấy /api/khung/<code>/<ban>.
create function public.anh_khung(tu_ngay timestamptz default '2026-12-26T17:00:00Z')
returns table (code text, cover text, photo text, ban text)
language sql stable security definer set search_path = ''
as $$
  select pr.code, ig.cover, pr.images[1], private.khung_ban(pr, s.frames)
  from public.products pr
  left join public.ig_settings s on s.id = 1
  left join lateral (
    select case when p.frame->>'photo' = pr.images[1] then p.cover end as cover
    from public.ig_posts p where p.product_code = pr.code and p.cover is not null order by p.id desc limit 1
  ) ig on true
  where not pr.is_sample and pr.status <> 'hidden' and cardinality(pr.images) > 0
    and pr.published_at >= greatest(tu_ngay, '2026-12-26T17:00:00Z'::timestamptz)
$$;
revoke all on function public.anh_khung(timestamptz) from public;
grant execute on function public.anh_khung(timestamptz) to anon, authenticated;

-- Dữ liệu để /api/khung vẽ 1 đôi, chỉ trả khi đúng mã phiên bản hiện tại.
create function public.khung_cua_doi(ma text, ban text)
returns table (code text, name text, brand text, size_eu numeric, length_cm numeric, price integer, photo text, frames jsonb)
language sql stable security definer set search_path = ''
as $$
  select pr.code, pr.name, pr.brand, pr.size_eu, pr.length_cm, pr.price, pr.images[1], s.frames
  from public.products pr left join public.ig_settings s on s.id = 1
  where pr.code = ma and not pr.is_sample and pr.status <> 'hidden' and cardinality(pr.images) > 0
    and private.khung_ban(pr, s.frames) = ban
$$;
revoke all on function public.khung_cua_doi(text, text) from public;
grant execute on function public.khung_cua_doi(text, text) to anon, authenticated;
