-- Báo đơn web vào nhóm Telegram: chủ shop tick nhóm trong /admin → Báo đơn.
-- Nhóm nhận báo đơn KHÔNG cần "Cho phép" (approved), nên bot không nhận ảnh, mã hay lệnh bán từ nhóm đó.
alter table public.tg_chats add column if not exists order_notify boolean not null default false;

-- Đơn mới: nhóm Telegram luôn được báo; email chỉ gửi khi bật on_new. Đơn đã trả tiền: báo cả hai (on_paid).
create or replace function private.notify_send(p_event text, p_order jsonb)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare s public.notify_settings; v_secret text; v_mail jsonb; v_tg jsonb;
begin
  select * into s from public.notify_settings where id = 1;
  if s is null then return; end if;
  v_mail := case when p_event = 'new' and not s.on_new then '[]'::jsonb else coalesce(to_jsonb(s.email_to), '[]'::jsonb) end;
  select coalesce(jsonb_agg(c.chat_id), '[]'::jsonb) into v_tg from public.tg_chats c where c.order_notify;
  if jsonb_array_length(v_mail) = 0 and jsonb_array_length(v_tg) = 0 then return; end if;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'notify_secret';
  if v_secret is null then return; end if;
  perform net.http_post(
    url := s.endpoint,
    body := jsonb_build_object('event', p_event, 'order', p_order, 'email_to', v_mail, 'tg_to', v_tg),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', v_secret),
    timeout_milliseconds := 10000
  );
end $function$;

create or replace function private.orders_notify()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare s public.notify_settings;
begin
  select * into s from public.notify_settings where id = 1;
  if s is null then return new; end if;
  if tg_op = 'INSERT' then
    perform private.notify_send('new', to_jsonb(new));
  elsif tg_op = 'UPDATE' and s.on_paid and old.status = 'pending' and new.status in ('paid', 'holding', 'done') then
    perform private.notify_send('paid', to_jsonb(new));
  end if;
  return new;
exception when others then
  return new; -- báo đơn lỗi không được làm hỏng việc đặt hàng
end $function$;
