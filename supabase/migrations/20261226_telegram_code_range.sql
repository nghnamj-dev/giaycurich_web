-- Bot Telegram: mỗi mã hàng chỉ lấy đúng các ảnh nằm PHÍA TRÊN mã đó (sau mã trước của cùng người gửi).
-- Trước đây bot lấy mọi ảnh chưa dùng trong 60 phút, nên khi gửi 2 đôi liên tục, ảnh tới trễ có thể bị tính sang đôi sau.
-- Telegram đánh số tin nhắn (message_id) theo đúng thứ tự gửi trong nhóm, nên dù ảnh tới máy chủ trễ, vẫn biết nó nằm trên hay dưới mã nào.

-- album (nhiều ảnh gửi 1 lần) → để mã ghi ở chú thích album lấy được cả album
alter table public.tg_photos add column if not exists media_group_id text;

-- mỗi lần nhân viên nhắn mã = 1 "mốc" chia ảnh
create table if not exists public.tg_codes (
  id bigint generated always as identity primary key,
  chat_id bigint not null,
  from_id bigint,
  message_id bigint not null,
  code text not null,
  media_group_id text,
  created_at timestamptz not null default now(),
  unique (chat_id, message_id)
);
alter table public.tg_codes enable row level security; -- không mở cho ai, chỉ máy chủ (service_role) dùng
create index if not exists tg_codes_sender on public.tg_codes (chat_id, from_id, message_id);
create index if not exists tg_photos_sender on public.tg_photos (chat_id, from_id, message_id);

-- Ghi mốc mã. p_msg = số tin nhắn có mã; p_group = album nếu mã ghi ở chú thích ảnh.
create or replace function public.tg_mark_code(p_chat bigint, p_from bigint, p_msg bigint, p_code text, p_group text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.tg_codes (chat_id, from_id, message_id, code, media_group_id)
  values (p_chat, p_from, p_msg, p_code, p_group)
  on conflict (chat_id, message_id) do nothing;
  delete from public.tg_codes where created_at < now() - interval '7 days'; -- bảng luôn nhỏ
end $$;

-- Ảnh của 1 mã = ảnh chưa dùng (60 phút gần nhất) của cùng người gửi, nằm sau mốc mã trước và không quá tin nhắn có mã,
-- cộng cả album chứa mã (nếu mã ghi ở chú thích). Mốc mã trước tính tới ảnh cuối của album của nó.
-- p_dry = true: chỉ đếm (để chờ ảnh về đủ), không đánh dấu đã dùng.
create or replace function public.tg_claim_range(p_chat bigint, p_from bigint, p_msg bigint, p_code text, p_group text, p_dry boolean)
returns table (id bigint, message_id bigint, file_id text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_since timestamptz := now() - interval '60 minutes';
  v_prev bigint;
begin
  select max(greatest(c.message_id, coalesce((
           select max(ph.message_id) from public.tg_photos ph
           where c.media_group_id is not null and ph.chat_id = c.chat_id and ph.media_group_id = c.media_group_id), 0)))
    into v_prev
  from public.tg_codes c
  where c.chat_id = p_chat and c.from_id is not distinct from p_from and c.message_id < p_msg and c.created_at >= v_since;
  v_prev := coalesce(v_prev, 0);

  if p_dry then
    return query
      select t.id, t.message_id, t.file_id from public.tg_photos t
      where t.chat_id = p_chat and t.from_id is not distinct from p_from and t.used_for is null and t.created_at >= v_since
        and ((t.message_id > v_prev and t.message_id <= p_msg) or (p_group is not null and t.media_group_id = p_group));
  else
    return query
      update public.tg_photos t set used_for = p_code
      where t.chat_id = p_chat and t.from_id is not distinct from p_from and t.used_for is null and t.created_at >= v_since
        and ((t.message_id > v_prev and t.message_id <= p_msg) or (p_group is not null and t.media_group_id = p_group))
      returning t.id, t.message_id, t.file_id;
  end if;
end $$;

revoke all on function public.tg_mark_code(bigint, bigint, bigint, text, text) from public, anon, authenticated;
revoke all on function public.tg_claim_range(bigint, bigint, bigint, text, text, boolean) from public, anon, authenticated;
grant execute on function public.tg_mark_code(bigint, bigint, bigint, text, text) to service_role;
grant execute on function public.tg_claim_range(bigint, bigint, bigint, text, text, boolean) to service_role;
