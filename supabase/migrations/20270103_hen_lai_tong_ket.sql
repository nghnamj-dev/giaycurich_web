-- Nhóm đơn hàng: nhắc trước hạn 1 ngày, "hẹn lại 3 ngày nữa", bỏ cọc/đã lấy cho cả đơn web, tổng kết 22h.
-- tg-bot không phải deploy lại: mọi lệnh đi qua action "deposit" có sẵn. Thứ tự: file này → gộp code web.

-- Chủ shop đồng ý hẹn lại thì được giữ quá 1 tháng (ghi cọc mới vẫn tối đa 1 tháng)
alter table public.deposits add column if not exists extended_at timestamptz;
alter table public.deposits drop constraint if exists deposits_max_1_month;
alter table public.deposits add constraint deposits_max_1_month check (due_date >= deposit_date and (extended_at is not null or due_date <= (deposit_date + interval '1 month')::date));

-- Nhớ lúc đơn được xác nhận tiền, kể cả khi nhân viên đổi trạng thái tay (để tổng kết theo ngày)
create or replace function private.sync_product_from_order() returns trigger
language plpgsql security definer set search_path to '' as $function$
begin
  if new.status is distinct from old.status then
    if old.status = 'pending' and new.status in ('paid', 'holding', 'done') then new.paid_at := coalesce(new.paid_at, now()); end if;
    if new.status = 'holding' then
      update public.products set status = 'held', locked_until = null, updated_at = now() where code = new.product_code and status <> 'sold';
    elsif new.status in ('paid','done') then
      update public.products set status = 'sold', sold_at = coalesce(sold_at, now()), locked_until = null, updated_at = now() where code = new.product_code;
    elsif new.status = 'cancelled' and old.status <> 'pending' then
      update public.products set status = 'available', sold_at = null, locked_until = null, updated_at = now() where code = new.product_code;
    elsif new.status = 'cancelled' then
      update public.products set locked_until = null, updated_at = now() where code = new.product_code;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $function$;

-- Lịch nhắc: trước hạn 1 ngày, ngày đầu quá hạn, rồi 3 ngày một lần tới khi xử lý xong
create or replace function private.reminded(p_at timestamptz, p_due date, p_today date) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce((p_at at time zone 'Asia/Ho_Chi_Minh')::date > p_today - 3
    and not (p_due < p_today and (p_at at time zone 'Asia/Ho_Chi_Minh')::date <= p_due), false);
$$;
create or replace function public.deposits_due() returns jsonb
language sql stable security definer set search_path = '' as $$
  with t as (select (now() at time zone 'Asia/Ho_Chi_Minh')::date as today),
  due as (
    select 'deposit' as kind, d.id::text as id, d.product_code as code, d.product_name as name, d.size_eu as size, d.price - d.amount as rest,
      d.customer_name as customer, d.phone, d.amount, d.deposit_date as since, d.due_date as due, null::text as order_no,
      private.reminded(d.notified_at, d.due_date, t.today) as seen
    from public.deposits d, t where d.status = 'active' and d.due_date <= t.today + 1
    union all
    select 'order', o.id::text, o.product_code, o.product_name, o.size_eu, o.price + o.shipping_fee - x.got,
      o.customer_name, o.phone, x.got, x.since, x.due, o.order_no,
      private.reminded(o.deposit_notified_at, x.due, t.today)
    from public.orders o, t, lateral (select (o.created_at at time zone 'Asia/Ho_Chi_Minh')::date as since,
      coalesce(nullif(o.paid_amount, 0), o.amount) as got,
      coalesce(o.pickup_date, ((o.created_at at time zone 'Asia/Ho_Chi_Minh') + interval '1 month')::date) as due) x
    where (o.status = 'holding' or (o.status = 'paid' and o.pay_type = 'deposit' and coalesce(o.tracking_no, '') = '')) and x.due <= t.today + 1
  )
  select jsonb_build_object(
    'today', (select today from t),
    'items', coalesce((select jsonb_agg(to_jsonb(x) order by x.due, x.code) from due x), '[]'),
    'chosen', coalesce((select jsonb_agg(c.chat_id) from public.tg_chats c where c.deposit_notify), '[]'),
    'groups', coalesce((select jsonb_agg(c.chat_id) from public.tg_chats c where c.approved), '[]'));
$$;

-- Tổng kết trong ngày cho nhóm đơn hàng
create or replace function public.tg_day_summary() returns jsonb
language sql stable security definer set search_path = '' as $$
  with t as (select (now() at time zone 'Asia/Ho_Chi_Minh')::date as today)
  select jsonb_build_object(
    'today', (select today from t),
    'chats', coalesce((select jsonb_agg(c.chat_id) from public.tg_chats c where c.order_notify), '[]'),
    'paid', (select jsonb_build_object('n', count(*), 'sum', coalesce(sum(coalesce(nullif(o.paid_amount, 0), o.amount)), 0))
      from public.orders o, t where o.status in ('paid', 'holding', 'done') and (o.paid_at at time zone 'Asia/Ho_Chi_Minh')::date = t.today),
    'deposits', (select jsonb_build_object('n', count(*), 'sum', coalesce(sum(d.amount), 0))
      from public.deposits d, t where d.status <> 'cancelled' and (d.created_at at time zone 'Asia/Ho_Chi_Minh')::date = t.today),
    'to_ship', coalesce((select jsonb_agg(jsonb_build_object('order_no', o.order_no, 'code', o.product_code, 'customer', o.customer_name) order by o.created_at)
      from public.orders o where o.status = 'paid' and o.delivery <> 'pickup' and coalesce(o.tracking_no, '') = ''), '[]'),
    'due', public.deposits_due()->'items');
$$;
revoke all on function public.tg_day_summary() from public, anon, authenticated;
grant execute on function public.tg_day_summary() to service_role;

create or replace function public.tg_deposit(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.products%rowtype; d public.deposits%rowtype; o public.deposits%rowtype; v_no text; v_msg text; v_con text;
  v_act text := p->>'act'; v_code text := p->>'code'; v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  v_since date := (p->>'since')::date; v_due date := (p->>'due')::date; v_phone text := p->>'phone'; v_new boolean;
  w public.orders%rowtype; v_old date; v_ok boolean;
begin
  -- nhóm chưa "Cho phép" vẫn dùng được lệnh cọc nếu là nhóm nhận báo đơn / nhắc cọc
  if p ? 'chat_id' then
    select c.approved or c.order_notify or c.deposit_notify into v_ok from public.tg_chats c where c.chat_id = (p->>'chat_id')::bigint;
    if v_act = 'check' then return jsonb_build_object('allowed', coalesce(v_ok, false)); end if;
    if not coalesce(v_ok, false) then return jsonb_build_object('result', 'not_allowed'); end if;
  end if;
  if v_act = 'summary' then return public.tg_day_summary(); end if;
  if v_act not in ('open', 'done', 'cancelled', 'extend') then raise exception 'bad_act'; end if;

  -- Đơn web: hẹn lại, bỏ cọc, đã lấy (theo mã đơn DHxxxx, hoặc mã giày khi đôi đó không có phiếu cọc ghi tay)
  if v_act <> 'open' then
    if v_code ~ '^DH[0-9]{4,}$' then
      select * into w from public.orders where order_no = v_code for update;
      if w.id is null then return jsonb_build_object('result', 'none'); end if;
    elsif not exists (select 1 from public.deposits x where x.product_code = v_code and x.status = 'active') then
      select * into w from public.orders where product_code = v_code and status in ('holding', 'paid') order by created_at desc limit 1 for update;
    end if;
    if w.id is not null then
      if w.status not in ('holding', 'paid') then return jsonb_build_object('result', 'order_status', 'order', to_jsonb(w)); end if;
      if v_act = 'done' then
        update public.orders set status = 'done' where id = w.id returning * into w;
      elsif w.pay_type = 'full' and (v_act = 'cancelled' or w.status = 'paid') then
        return jsonb_build_object('result', 'order_full', 'order', to_jsonb(w)); -- đã trả đủ: hủy phải hoàn tiền, làm trong /admin
      elsif v_act = 'cancelled' then
        update public.orders set status = 'cancelled', admin_note = concat_ws(E'\n', admin_note, 'Khách bỏ cọc (nhắn bot ' || to_char(v_today, 'DD/MM') || ')') where id = w.id returning * into w;
      else
        v_old := coalesce(w.pickup_date, ((w.created_at at time zone 'Asia/Ho_Chi_Minh') + interval '1 month')::date);
        v_due := coalesce(v_due, (case when (p->>'from_due')::boolean then greatest(v_old, v_today) else v_today end) + (p->>'days')::int);
        if v_due is null or v_due < v_today or v_due > v_today + 90 then return jsonb_build_object('result', 'bad_day'); end if;
        update public.orders set pickup_date = v_due, deposit_notified_at = null,
          admin_note = concat_ws(E'\n', admin_note, format('Khách hẹn lại từ %s sang %s (nhắn bot %s)', to_char(v_old, 'DD/MM'), to_char(v_due, 'DD/MM'), to_char(v_today, 'DD/MM')))
          where id = w.id returning * into w;
      end if;
      return jsonb_build_object('result', 'ok', 'order', to_jsonb(w), 'old_due', v_old, 'due', v_due);
    end if;
  end if;

  select * into s from public.products where code = v_code for update;
  select * into d from public.deposits where product_code = v_code and status = 'active' for update;
  v_new := d.id is null;
  if v_new then
    select x.order_no into v_no from public.orders x where x.product_code = v_code and x.status = 'holding' order by x.created_at desc limit 1;
    if v_no is not null then return jsonb_build_object('result', 'web_order', 'order_no', v_no); end if;
  end if;

  if v_act = 'open' then
    if not v_new and not coalesce(d.phone = v_phone, lower(btrim(d.customer_name)) = lower(btrim(p->>'customer'))) then
      return jsonb_build_object('result', 'already', 'deposit', to_jsonb(d)); -- khách khác đang cọc
    end if;
    o := d;
    begin
      if v_new then
        v_since := coalesce(v_since, v_today);
        insert into public.deposits(product_code, product_name, size_eu, price, customer_name, phone, amount, deposit_date, due_date, note)
          values (v_code, coalesce(s.name, nullif(btrim(p->>'shoe'), ''), 'Chưa có trên web'), s.size_eu, s.price, p->>'customer', v_phone, (p->>'amount')::int,
            v_since, coalesce(v_due, (v_since + interval '1 month')::date), p->>'note')
          returning * into d;
      else
        -- chỉ đổi phần có ghi trong tin; đổi ngày cọc mà không ghi ngày lấy thì tính lại 1 tháng
        update public.deposits set customer_name = p->>'customer', phone = coalesce(v_phone, phone), amount = (p->>'amount')::int,
            product_name = case when s.code is null then coalesce(nullif(btrim(p->>'shoe'), ''), product_name) else product_name end,
            deposit_date = coalesce(v_since, deposit_date), note = coalesce(p->>'note', note),
            due_date = coalesce(v_due, case when v_since <> deposit_date then (v_since + interval '1 month')::date end, due_date)
          where id = d.id returning * into d;
      end if;
    exception when raise_exception or check_violation then
      get stacked diagnostics v_msg = message_text, v_con = constraint_name;
      return jsonb_build_object('result', coalesce(nullif(v_con, ''), v_msg));
    end;
    return jsonb_build_object('result', case when v_new then 'ok' when o is not distinct from d then 'same' else 'updated' end,
      'deposit', to_jsonb(d), 'no_photo', coalesce(s.status = 'hidden', false), 'off_web', s.code is null);
  end if;

  if v_new then return jsonb_build_object('result', 'none'); end if;
  if v_act = 'extend' then
    v_old := d.due_date;
    v_due := coalesce(v_due, (case when (p->>'from_due')::boolean then greatest(v_old, v_today) else v_today end) + (p->>'days')::int);
    if v_due is null or v_due < v_today or v_due > v_today + 90 then return jsonb_build_object('result', 'bad_day'); end if;
    v_msg := concat_ws('; ', d.note, format('hẹn lại từ %s sang %s', to_char(v_old, 'DD/MM'), to_char(v_due, 'DD/MM')));
    update public.deposits set due_date = v_due, extended_at = now(), notified_at = null, note = case when length(v_msg) <= 500 then v_msg else note end
      where id = d.id returning * into d;
    return jsonb_build_object('result', 'ok', 'deposit', to_jsonb(d), 'old_due', v_old, 'due', v_due);
  end if;
  update public.deposits set status = v_act where id = d.id;
  select * into s from public.products where code = v_code;
  return jsonb_build_object('result', 'ok', 'deposit', to_jsonb(d), 'product_status', s.status);
end $$;
