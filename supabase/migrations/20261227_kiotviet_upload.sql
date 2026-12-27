-- File Excel thả vào nhóm Telegram → app GCR trên máy tiệm lấy về và nhập các mã MỚI vào KiotViet (không dùng API KiotViet).
-- Chỉ máy chủ (service_role, qua Edge Function tg-bot) gọi được. Phải chạy TRƯỚC khi đưa code web lên.
create table if not exists public.kv_files (
  id bigint generated always as identity primary key,
  chat_id bigint not null,
  message_id bigint not null,       -- tin nhắn có file, để bot trả lời đúng chỗ
  file_name text not null,
  content text,                     -- file .xlsx (base64); xoá ngay khi xong vì có thể có giá vốn
  codes text[] not null,            -- các mã được phép nhập
  status text not null default 'queued' check (status in ('queued', 'working', 'done', 'error')),
  tries int not null default 0,
  claimed_at timestamptz,
  result jsonb,
  created_at timestamptz not null default now(),
  unique (chat_id, message_id)      -- Telegram gửi lại cùng 1 tin thì không nhập 2 lần
);
alter table public.kv_files enable row level security; -- không mở cho ai

create table if not exists public.kv_app (id boolean primary key default true check (id), last_seen timestamptz, ready boolean not null default false);
alter table public.kv_app enable row level security;

create or replace function public.kvq_put(p_chat bigint, p_msg bigint, p_name text, p_content text, p_codes text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_app public.kv_app%rowtype;
begin
  update public.kv_files set content = null, status = 'error', result = '{"error":"expired"}' where status in ('queued', 'working') and created_at < now() - interval '14 days';
  insert into public.kv_files(chat_id, message_id, file_name, content, codes) values (p_chat, p_msg, p_name, p_content, p_codes)
    on conflict (chat_id, message_id) do nothing returning id into v_id;
  select * into v_app from public.kv_app;
  return jsonb_build_object('id', v_id, 'online', coalesce(v_app.last_seen > now() - interval '5 minutes', false), 'ready', coalesce(v_app.ready, false));
end $$;

-- App hỏi việc. p_ready = app đang đăng nhập được KiotViet; chưa đăng nhập thì chỉ ghi nhận app đang bật.
-- Việc dở quá 40 phút (app tắt giữa chừng) thì giao lại, tối đa 3 lần: app luôn tra mã trong KiotViet trước nên không nhập trùng.
create or replace function public.kvq_next(p_ready boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f public.kv_files%rowtype;
begin
  insert into public.kv_app(id, last_seen, ready) values (true, now(), p_ready) on conflict (id) do update set last_seen = now(), ready = excluded.ready;
  if not p_ready then return null; end if;
  select * into f from public.kv_files
    where tries < 3 and (status = 'queued' or (status = 'working' and claimed_at < now() - interval '40 minutes'))
    order by id limit 1 for update skip locked;
  if not found then return null; end if;
  update public.kv_files set status = 'working', claimed_at = now(), tries = tries + 1 where id = f.id;
  return jsonb_build_object('id', f.id, 'file_name', f.file_name, 'codes', to_jsonb(f.codes));
end $$;

create or replace function public.kvq_file(p_id bigint)
returns jsonb language sql security definer set search_path = '' as $$
  select jsonb_build_object('content', content, 'codes', to_jsonb(codes)) from public.kv_files where id = p_id and status = 'working' and content is not null;
$$;

-- Trả về nhóm + tin nhắn để bot báo; null nếu việc này đã báo rồi.
create or replace function public.kvq_done(p_id bigint, p_ok boolean, p_result jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f public.kv_files%rowtype;
begin
  update public.kv_files set status = case when p_ok then 'done' else 'error' end, result = p_result, content = null
    where id = p_id and status = 'working' returning * into f;
  if not found then return null; end if;
  return jsonb_build_object('chat_id', f.chat_id, 'message_id', f.message_id, 'file_name', f.file_name);
end $$;

revoke all on function public.kvq_put(bigint, bigint, text, text, text[]), public.kvq_next(boolean), public.kvq_file(bigint), public.kvq_done(bigint, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.kvq_put(bigint, bigint, text, text, text[]), public.kvq_next(boolean), public.kvq_file(bigint), public.kvq_done(bigint, boolean, jsonb) to service_role;
