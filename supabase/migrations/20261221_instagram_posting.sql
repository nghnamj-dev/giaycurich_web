-- Đăng bài Instagram từ /admin (đã chạy trên Supabase ngày 21/12/2026).
-- ig_settings: caption mẫu cho 2 trang · ig_posts: hàng chờ và lịch sử đăng từng đôi.
create table public.ig_settings (
  id int primary key default 1 check (id = 1),
  caption_men text not null default '',
  caption_women text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.ig_settings enable row level security;
create policy "staff read ig settings" on public.ig_settings for select to authenticated using ((select private.is_staff()));
create policy "owner edit ig settings" on public.ig_settings for update to authenticated using ((select private.is_owner())) with check ((select private.is_owner()));

create table public.ig_posts (
  id bigint generated always as identity primary key,
  product_code text not null references public.products(code) on delete cascade,
  account text not null check (account in ('men','women')),
  price int not null,
  caption text not null,
  status text not null default 'queued' check (status in ('queued','posting','posted','failed')),
  error text,
  media_id text,
  permalink text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  posted_at timestamptz
);
create index ig_posts_product_idx on public.ig_posts (product_code);
create index ig_posts_status_idx on public.ig_posts (status, created_at);
alter table public.ig_posts enable row level security;
create policy "staff read ig posts" on public.ig_posts for select to authenticated using ((select private.is_staff()));
create policy "staff add ig posts" on public.ig_posts for insert to authenticated with check ((select private.is_staff()));
create policy "staff edit ig posts" on public.ig_posts for update to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "staff delete ig posts" on public.ig_posts for delete to authenticated using ((select private.is_staff()));

revoke all on public.ig_posts, public.ig_settings from anon;
revoke truncate, references, trigger on public.ig_posts, public.ig_settings from authenticated;
revoke insert, delete on public.ig_settings from authenticated;
