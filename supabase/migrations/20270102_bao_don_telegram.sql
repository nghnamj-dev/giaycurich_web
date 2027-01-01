-- Báo đơn web vào nhóm Telegram: chủ shop tick nhóm trong /admin → Báo đơn.
-- Nhóm nhận báo đơn KHÔNG cần "Cho phép" (approved), nên bot không nhận ảnh, mã hay lệnh bán từ nhóm đó.
alter table public.tg_chats add column if not exists order_notify boolean not null default false;

-- Nhóm Telegram chỉ nhận tin khi khách đã cọc hoặc trả đủ (sự kiện 'paid'), không nhận đơn mới chưa chuyển tiền.
-- Điều kiện gọi hàm này vẫn nằm ở private.orders_notify, không đổi.
create or replace function private.notify_send(p_event text, p_order jsonb)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare s public.notify_settings; v_secret text; v_mail jsonb; v_tg jsonb;
begin
  select * into s from public.notify_settings where id = 1;
  if s is null then return; end if;
  v_mail := coalesce(to_jsonb(s.email_to), '[]'::jsonb);
  select coalesce(jsonb_agg(c.chat_id), '[]'::jsonb) into v_tg from public.tg_chats c where c.order_notify and p_event <> 'new';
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

-- Nhắc giày cọc quá hạn: đôi chưa xử lý thì cứ 3 ngày nhắc lại (trước đây chỉ báo 1 lần).
-- Thêm đơn web mới trả tiền cọc ở trạng thái "Đã trả" mà chưa gửi (chưa có mã vận đơn); trước đây chỉ tính "Đang giữ giày".
create or replace function public.deposits_due() returns jsonb
language sql stable security definer set search_path = '' as $$
  with t as (select (now() at time zone 'Asia/Ho_Chi_Minh')::date as today),
  due as (
    select 'deposit' as kind, d.id::text as id, d.product_code as code, d.product_name as name, d.size_eu as size, d.price - d.amount as rest,
      d.customer_name as customer, d.phone, d.amount, d.deposit_date as since, d.due_date as due, null::text as order_no,
      coalesce((d.notified_at at time zone 'Asia/Ho_Chi_Minh')::date > t.today - 3, false) as seen
    from public.deposits d, t where d.status = 'active' and d.due_date <= t.today
    union all
    select 'order', o.id::text, o.product_code, o.product_name, o.size_eu, o.price + o.shipping_fee - x.got,
      o.customer_name, o.phone, x.got, x.since, x.due, o.order_no,
      coalesce((o.deposit_notified_at at time zone 'Asia/Ho_Chi_Minh')::date > t.today - 3, false)
    from public.orders o, t, lateral (select (o.created_at at time zone 'Asia/Ho_Chi_Minh')::date as since,
      coalesce(nullif(o.paid_amount, 0), o.amount) as got,
      coalesce(o.pickup_date, ((o.created_at at time zone 'Asia/Ho_Chi_Minh') + interval '1 month')::date) as due) x
    where (o.status = 'holding' or (o.status = 'paid' and o.pay_type = 'deposit' and coalesce(o.tracking_no, '') = '')) and x.due <= t.today
  )
  select jsonb_build_object(
    'today', (select today from t),
    'items', coalesce((select jsonb_agg(to_jsonb(x) order by x.due, x.code) from due x), '[]'),
    'chosen', coalesce((select jsonb_agg(c.chat_id) from public.tg_chats c where c.deposit_notify), '[]'),
    'groups', coalesce((select jsonb_agg(c.chat_id) from public.tg_chats c where c.approved), '[]'));
$$;
