-- NHÂN VIÊN CHỐT với khách (Instagram, Zalo...): nhắn bot "chốt HH2640" → khóa đôi ngay, ghi thành đơn DHxxxx (thông tin khách không bắt buộc).
-- Lên đơn KiotViet xong: "đã lên đơn HH2640 <mã vận đơn>" → đơn hoàn tất, giày Sold. Sau này API KiotViet gọi cùng phần sale_shipped.
-- Chưa nhận tiền: đơn "pending", giày "Đang được giữ" tới khi có tiền hoặc nhân viên hủy. Có tiền: như đơn web đã nhận tiền.
-- Thứ tự đưa lên: chạy file này → gộp code web. tg-bot không phải deploy lại.
begin;

alter table public.orders add column if not exists source text not null default 'web' check (source in ('web', 'chat'));
alter table public.orders add column if not exists chat_ref text; -- tin nhắn đã tạo đơn, để biết khi sửa tin sang mã khác
-- lúc vừa chốt có thể chưa có số điện thoại
alter table public.orders drop constraint if exists orders_phone_check;
alter table public.orders add constraint orders_phone_check check (phone ~ '^0[0-9]{9}$' or (source = 'chat' and phone = ''));
-- mỗi đôi chỉ có 1 đơn chốt đang chờ tiền
create unique index if not exists orders_one_chat_pending on public.orders (product_code) where source = 'chat' and status = 'pending';

-- Hủy đơn đã chốt mà chưa nhận tiền (ở bot hoặc /admin) → mở bán lại
create or replace function private.orders_chat_release() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.products set status = 'available', sold_at = null, locked_until = null, updated_at = now() where code = new.product_code and status = 'held'
    and not exists (select 1 from public.orders o where o.product_code = new.product_code and o.status = 'holding');
  return null;
end $$;
drop trigger if exists orders_chat_release on public.orders;
create trigger orders_chat_release after update of status on public.orders for each row
  when (new.source = 'chat' and old.status = 'pending' and new.status = 'cancelled') execute function private.orders_chat_release();

-- Báo đơn: lúc bot đang ghi đơn thì bot tự gửi hình + thông tin vào nhóm, không báo thêm lần nữa
create or replace function private.orders_notify() returns trigger
language plpgsql security definer set search_path to '' as $function$
declare s public.notify_settings;
begin
  if current_setting('gcr.quiet', true) = '1' then return new; end if;
  select * into s from public.notify_settings where id = 1;
  if s is null then return new; end if;
  if tg_op = 'INSERT' and s.on_new then
    perform private.notify_send('new', to_jsonb(new));
  elsif tg_op = 'UPDATE' and s.on_paid and old.status = 'pending' and new.status in ('paid', 'holding', 'done') then
    perform private.notify_send('paid', to_jsonb(new));
  end if;
  return new;
exception when others then
  return new; -- báo đơn lỗi không được làm hỏng việc đặt hàng
end $function$;

-- Ghi đơn / bổ sung / hủy. p: act (sale | sale_cancel | sale_shipped), code (mã giày hoặc DHxxxx), chat_id, ref, same (đang trả lời tin của bot → chắc chắn cùng khách),
-- hold (chỉ khóa, không kèm thông tin khách), tracking (mã vận đơn), customer, phone, address, delivery, pickup_date, note, price, fee, received, full. Không ghi trong tin = null.
-- Quyền của nhóm đã được tg_deposit kiểm tra trước.
create or replace function public.tg_sale(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.products%rowtype; o public.orders%rowtype; b public.orders%rowtype; v_x record;
  v_code text := p->>'code'; v_name text := nullif(btrim(p->>'customer'), ''); v_phone text := nullif(p->>'phone', '');
  v_got int := (p->>'received')::int; v_full boolean := coalesce((p->>'full')::boolean, false); v_total int; v_new boolean; v_late text; v_hold boolean := coalesce((p->>'hold')::boolean, false); v_track text := nullif(upper(btrim(p->>'tracking')), ''); v_moved text; v_chats jsonb;
begin
  if v_code ~ '^DH[0-9]{4,}$' then
    select product_code into v_code from public.orders where order_no = v_code and source = 'chat';
    if v_code is null then return jsonb_build_object('result', 'none'); end if;
  end if;
  -- khóa đôi giày: tin nhắn và khách web đặt cùng lúc thì chỉ một bên được
  select * into s from public.products where code = v_code for update;
  if not found then return jsonb_build_object('result', 'not_found'); end if;
  select * into o from public.orders where product_code = v_code and source = 'chat' and status in ('pending', 'paid', 'holding') order by created_at desc limit 1 for update;
  v_new := o.id is null; b := o;
  select coalesce(jsonb_agg(c.chat_id), '[]') into v_chats from public.tg_chats c where c.order_notify and c.chat_id <> (p->>'chat_id')::bigint;

  if p->>'act' = 'sale_cancel' then
    if v_new then return jsonb_build_object('result', 'none'); end if;
    if o.status <> 'pending' then return jsonb_build_object('result', 'paid', 'order', to_jsonb(o)); end if;
    update public.orders set status = 'cancelled', admin_note = concat_ws(' | ', nullif(admin_note, ''), 'Khách không lấy (nhắn bot)') where id = o.id returning * into o;
    select * into s from public.products where code = v_code;
    return jsonb_build_object('result', 'cancelled', 'order', to_jsonb(o), 'product', jsonb_build_object('status', s.status, 'image', s.images[1]), 'chats', v_chats);
  end if;

  if p->>'act' = 'sale_shipped' then
    if v_new then return jsonb_build_object('result', 'none'); end if;
    perform set_config('gcr.quiet', '1', true); -- bot tự báo nhóm
    -- chưa ghi nhận tiền nào thì amount = 0, để không tính nhầm là đã thu
    update public.orders set tracking_no = coalesce(v_track, tracking_no), amount = case when status = 'pending' then 0 else amount end,
      status = case when status = 'pending' then 'done' else status end where id = o.id returning * into o;
    perform set_config('gcr.quiet', '', true);
    return jsonb_build_object('result', 'shipped', 'order', to_jsonb(o), 'product', jsonb_build_object('status', s.status, 'image', s.images[1]), 'chats', v_chats);
  end if;

  if v_new then
    select d.customer_name as name, d.phone as phone into v_x from public.deposits d where d.product_code = v_code and d.status = 'active';
    if found then return jsonb_build_object('result', 'deposit', 'who', concat_ws(' · ', v_x.name, v_x.phone)); end if;
    select x.order_no as no into v_x from public.orders x where x.product_code = v_code and x.status in ('holding', 'paid') order by x.created_at desc limit 1;
    if found and s.status <> 'available' then return jsonb_build_object('result', 'web_order', 'order_no', v_x.no); end if;
    if s.status = 'sold' then return jsonb_build_object('result', 'sold', 'sold_at', s.sold_at); end if;
    if s.status = 'held' then return jsonb_build_object('result', 'held'); end if;
    if s.locked_until > now() then return jsonb_build_object('result', 'locked', 'minutes', ceil(extract(epoch from s.locked_until - now()) / 60)); end if;
    if v_name is null and not v_hold then return jsonb_build_object('result', 'need_name'); end if;
    o.source := 'chat'; o.product_code := s.code; o.status := 'pending'; o.price := s.price; o.paid_amount := 0; o.phone := ''; o.pay_type := 'deposit'; o.amount := 0;
    o.delivery := coalesce(p->>'delivery', 'ship'); o.shipping_fee := case when o.delivery = 'pickup' then 0 else 25000 end;
    -- khách web vừa đặt đôi này, đã hết 5 phút giữ nhưng có thể vẫn đang chuyển khoản
    select x.order_no into v_late from public.orders x where x.product_code = v_code and x.source = 'web' and x.status = 'pending' and x.created_at > now() - interval '1 hour' order by x.created_at desc limit 1;
  elsif not coalesce((p->>'same')::boolean, false) and o.chat_ref is distinct from p->>'ref' and (case when v_hold then true when v_phone is not null and o.phone <> '' then v_phone <> o.phone
      else v_name is not null and lower(v_name) <> lower(o.customer_name) end) then
    return jsonb_build_object('result', 'taken', 'order', to_jsonb(o)); -- đã chốt cho khách khác
  end if;

  if p->>'delivery' <> o.delivery then
    o.delivery := p->>'delivery'; o.shipping_fee := case when o.delivery = 'pickup' then 0 else 25000 end;
  end if;
  o.customer_name := coalesce(v_name, o.customer_name, 'Chưa ghi tên');
  o.phone := coalesce(v_phone, o.phone);
  o.street := coalesce(nullif(btrim(p->>'address'), ''), o.street);
  o.note := coalesce(nullif(btrim(p->>'note'), ''), o.note);
  o.pickup_date := coalesce((p->>'pickup_date')::date, o.pickup_date);
  o.price := coalesce((p->>'price')::int, o.price);
  o.shipping_fee := coalesce((p->>'fee')::int, o.shipping_fee);
  v_total := o.price + o.shipping_fee;
  if v_got > v_total then return jsonb_build_object('result', 'too_much', 'total', v_total); end if;
  if v_full then v_got := v_total; end if;
  if v_got > 0 then o.amount := v_got;
  elsif o.status = 'pending' then o.amount := least(100000, v_total); end if; -- số ít nhất phải chuyển để SePay tự xác nhận
  o.pay_type := case when (v_got > 0 or o.status <> 'pending') and o.amount >= v_total then 'full' else 'deposit' end;

  perform set_config('gcr.quiet', '1', true);
  if v_new then
    o.order_no := 'DH' || nextval('public.order_no_seq');
    select y.order_no || ' ' || y.product_code into v_moved from public.orders y where y.chat_ref = p->>'ref' and y.source = 'chat' and y.status <> 'cancelled' and y.product_code <> v_code limit 1;
    insert into public.orders(order_no, product_code, product_name, size_eu, price, customer_name, phone, delivery, street, pickup_date, note, pay_type, amount, shipping_fee, transfer_content, source, chat_ref)
      values (o.order_no, s.code, s.name, s.size_eu, o.price, o.customer_name, o.phone, o.delivery, o.street, o.pickup_date, o.note, o.pay_type, o.amount, o.shipping_fee, s.code || ' ' || o.order_no, 'chat', p->>'ref')
      returning * into o;
    -- đôi đang ẩn (chưa có ảnh) thì cứ ẩn; có ảnh sẽ lên web ở trạng thái "Đang được giữ"
    update public.products set status = 'held', locked_until = null, updated_at = now() where code = s.code and status = 'available';
  else
    update public.orders set customer_name = o.customer_name, phone = o.phone, delivery = o.delivery, street = o.street, pickup_date = o.pickup_date, note = o.note,
      price = o.price, shipping_fee = o.shipping_fee, amount = o.amount, pay_type = o.pay_type where id = o.id;
  end if;
  if v_got > 0 and o.status = 'pending' then
    -- như khi SePay báo đủ tiền: lấy tại shop thì giữ giày, giao hàng thì Sold. paid_amount để 0 (chỉ SePay ghi), để tiền SePay báo sau không bị cộng hai lần
    update public.orders set status = case when o.delivery = 'pickup' then 'holding' else 'paid' end where id = o.id;
  elsif o.status = 'holding' and o.delivery <> 'pickup' then
    update public.orders set status = 'paid' where id = o.id; -- hẹn lấy rồi đổi sang giao hàng
  end if;
  perform set_config('gcr.quiet', '', true);
  select * into o from public.orders where id = o.id;
  return jsonb_build_object('result', case when v_new then 'new' when to_jsonb(o) - 'updated_at' = to_jsonb(b) - 'updated_at' then 'same' else 'updated' end,
    'order', to_jsonb(o), 'product', jsonb_build_object('status', s.status, 'image', s.images[1]), 'chats', v_chats, 'late', v_late, 'moved', v_moved);
end $$;
revoke all on function public.tg_sale(jsonb) from public, anon, authenticated;
grant execute on function public.tg_sale(jsonb) to service_role;

-- Đôi đã chốt cho khách thì không tự mở bán lại (giống đôi đang cọc)
create or replace function private.products_keep_deposit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.deposits d where d.product_code = new.code and d.status = 'active')
    or exists (select 1 from public.orders o where o.product_code = new.code and o.source = 'chat' and o.status = 'pending') then new.status := 'held'; end if;
  return new;
end $$;

-- Đôi đã chốt cho khách thì không ghi cọc cho người khác
create or replace function private.deposits_before() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p public.products%rowtype;
begin
  if tg_op = 'INSERT' then
    new.status := 'active'; new.closed_at := null; new.notified_at := null;
    select * into p from public.products where code = new.product_code for update;
    if found then
      if p.status = 'sold' then raise exception 'deposit_sold'; end if;
      if exists (select 1 from public.orders o where o.product_code = p.code and o.status = 'holding') then raise exception 'deposit_web_order'; end if;
      if exists (select 1 from public.orders o where o.product_code = p.code and o.source = 'chat' and o.status = 'pending') then raise exception 'deposit_chat_order'; end if;
      if p.locked_until > now() then raise exception 'deposit_locked'; end if; -- khách web đang chuyển khoản
    end if;
    return new;
  end if;
  if new.product_code <> old.product_code then raise exception 'deposit_code_fixed'; end if;
  if old.status <> 'active' and new.status <> old.status then raise exception 'deposit_closed'; end if;
  if new.status <> old.status then new.closed_at := now(); end if;
  if new.due_date <> old.due_date then new.notified_at := null; end if; -- đổi ngày hạn thì báo lại theo ngày mới
  return new;
end $$;

-- "bán"/"mở lại" không kèm thông tin khách (hàm cũ, thêm phần đơn đã chốt)
create or replace function public.tg_stock_set(p_codes text[], p_sold boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c text; p public.products%rowtype; o record; r text; v_no text; v_ig boolean; v_chat text; v_out jsonb := '[]';
begin
  foreach c in array p_codes loop
    v_no := null; v_ig := false;
    select * into p from public.products where code = c for update;
    if not found then
      v_out := v_out || jsonb_build_object('code', c, 'result', 'not_found'); continue;
    end if;
    -- đơn web đang còn hiệu lực của đôi này
    select x.order_no, x.status into o from public.orders x
      where x.product_code = c and x.status in ('paid', 'holding', 'done') order by x.created_at desc limit 1;
    if found then v_no := o.order_no; end if;
    -- đơn nhân viên chốt, chưa nhận tiền
    select x.order_no into v_chat from public.orders x where x.product_code = c and x.source = 'chat' and x.status = 'pending' limit 1;

    if p_sold then
      if p.status = 'sold' then r := 'already';
      elsif exists (select 1 from public.deposits d where d.product_code = c and d.status = 'active') then r := 'deposit';
      elsif v_chat is not null then r := 'order_chat'; v_no := v_chat;
      elsif v_no is not null and o.status = 'holding' then r := 'order_holding';
      else
        update public.products set status = 'sold', sold_at = now(), locked_until = null, updated_at = now() where code = c;
        r := 'sold';
        -- khách web vừa đặt đôi này, có thể đang chuyển khoản
        select x.order_no into v_no from public.orders x
          where x.product_code = c and x.status = 'pending' and x.created_at > now() - interval '1 hour' order by x.created_at desc limit 1;
      end if;
    else
      if v_chat is not null then -- khách đổi ý: hủy đơn đã chốt rồi mở bán
        update public.orders set status = 'cancelled' where order_no = v_chat;
      end if;
      if p.status = 'available' then r := 'already';
      elsif exists (select 1 from public.deposits d where d.product_code = c and d.status = 'active') then r := 'deposit';
      elsif v_no is not null then r := 'order_' || o.status;
      elsif coalesce(cardinality(p.images), 0) = 0 then
        update public.products set status = 'hidden', sold_at = null, locked_until = null, updated_at = now() where code = c;
        r := 'no_photo';
      else
        update public.products set status = 'available', sold_at = null, locked_until = null, updated_at = now() where code = c;
        r := 'open';
        v_ig := exists (select 1 from public.ig_posts i where i.product_code = c and i.status = 'posted' and i.sold_caption_at is not null);
      end if;
    end if;
    v_out := v_out || jsonb_build_object('code', c, 'result', r, 'name', p.name, 'size', p.size_eu, 'order_no', v_no, 'ig_sold', v_ig);
  end loop;
  return v_out;
end $$;

-- SePay báo tiền về cho đơn đã chốt: khách chuyển bao nhiêu (từ 100k) cũng nhận (hàm cũ, thêm phần source = 'chat')
create or replace function public.apply_bank_tx(p jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_id bigint := (p->>'id')::bigint;
  v_amount int := coalesce((p->>'transferAmount')::numeric, 0)::int;
  v_content text := upper(concat_ws(' ', p->>'code', p->>'content', p->>'description'));
  v_nos text[]; o public.orders; v_prod text; v_paid int; v_res text; v_note text; v_new text;
begin
  if coalesce(p->>'transferType', 'in') <> 'in' or v_amount <= 0 then return jsonb_build_object('result', 'ignored'); end if;
  insert into private.bank_tx(id, gateway, account, amount, content, tx_date, ref)
    values (v_id, p->>'gateway', coalesce(nullif(p->>'subAccount', ''), p->>'accountNumber'), v_amount, p->>'content', p->>'transactionDate', p->>'referenceCode')
    on conflict (id) do nothing;
  if not found then return jsonb_build_object('result', 'duplicate'); end if;

  -- mọi mã có dạng DHxxxx; đọc nguyên văn trước, rồi mới tới bản bỏ hết dấu cách (phòng ngân hàng chèn dấu giữa mã)
  select array_agg('DH' || m[1]) into v_nos from (
    select m from regexp_matches(v_content, 'DH[^A-Z0-9]*([0-9]{4,})', 'g') m
    union all
    select m from regexp_matches(regexp_replace(v_content, '[^A-Z0-9]', '', 'g'), 'DH([0-9]{4,})', 'g') m
  ) t;
  if v_nos is null then
    update private.bank_tx set result = 'no_order_code' where id = v_id;
    return jsonb_build_object('result', 'no_order_code');
  end if;

  select * into o from public.orders x where x.order_no = any (v_nos)
    order by array_position(v_nos, x.order_no) limit 1 for update;
  if not found then
    update private.bank_tx set order_no = v_nos[1], result = 'order_not_found' where id = v_id;
    return jsonb_build_object('result', 'order_not_found', 'order_no', v_nos[1]);
  end if;

  v_paid := o.paid_amount + v_amount;
  -- khóa đôi giày để 2 khoản tiền về cùng lúc không cùng "mua" được 1 đôi
  select status into v_prod from public.products where code = o.product_code for update;

  if o.status = 'cancelled' then
    v_res := 'refund';
    v_note := format('CẦN HOÀN TIỀN: SePay nhận %s₫ nhưng đơn đã hủy', v_amount);
  elsif o.status = 'pending' and (case when o.source = 'chat'
      -- đơn nhân viên chốt: đôi đang giữ cho chính đơn này, chỉ hoàn tiền khi đôi đã thuộc về khách khác
      then exists (select 1 from public.orders x where x.product_code = o.product_code and x.id <> o.id and x.status in ('paid', 'holding', 'done') and x.created_at > o.created_at)
      else v_prod is distinct from 'available' end) then
    v_res := 'refund';
    v_note := format('CẦN HOÀN TIỀN: SePay nhận %s₫ nhưng giày không còn bán', v_paid);
  elsif o.status <> 'pending' and o.paid_amount = 0 and v_amount = o.amount then
    v_res := 'matched'; -- shop đã xác nhận tay (paid_amount để 0), giờ tiền thật mới được SePay báo
    v_note := format('SePay: khớp %s₫ shop đã xác nhận', v_amount);
  elsif v_paid < o.amount then
    v_res := 'underpaid';
    v_note := format('SePay: CHUYỂN THIẾU, mới nhận %s₫ / cần %s₫', v_paid, o.amount);
  elsif o.status = 'pending' then
    v_res := 'paid';
    v_new := case when o.delivery = 'pickup' then 'holding' else 'paid' end;
    v_note := format('SePay: đã nhận %s₫ (%s)', v_paid, coalesce(p->>'gateway', ''));
  else
    v_res := 'check_status';
    v_note := format('SePay: nhận thêm %s₫ khi đơn đang "%s", kiểm tra lại', v_amount, o.status);
  end if;

  update public.orders set paid_amount = v_paid, paid_at = coalesce(paid_at, now()), updated_at = now(),
    status = coalesce(v_new, status),
    -- đơn nhân viên chốt: lúc ghi chưa biết khách chuyển bao nhiêu, nên lấy đúng số vừa nhận
    amount = case when source = 'chat' and v_new is not null then v_paid else amount end,
    pay_type = case when source = 'chat' and v_new is not null then case when v_paid >= price + shipping_fee then 'full' else 'deposit' end else pay_type end,
    admin_note = concat_ws(' | ', nullif(admin_note, ''), v_note)
    where id = o.id;
  update private.bank_tx set order_no = o.order_no, result = v_res where id = v_id;
  return jsonb_build_object('result', v_res, 'order_no', o.order_no);
end $function$;

-- Tổng kết 22h: thêm các đôi đã chốt mà chưa nhận tiền
create or replace function public.tg_day_summary() returns jsonb
language sql stable security definer set search_path = '' as $$
  with t as (select (now() at time zone 'Asia/Ho_Chi_Minh')::date as today)
  select jsonb_build_object(
    'today', (select today from t),
    'chats', coalesce((select jsonb_agg(c.chat_id) from public.tg_chats c where c.order_notify), '[]'),
    'paid', (select jsonb_build_object('n', count(*), 'sum', coalesce(sum(coalesce(nullif(o.paid_amount, 0), o.amount)), 0))
      from public.orders o, t where o.status in ('paid', 'holding', 'done') and (o.amount > 0 or o.paid_amount > 0) and (o.paid_at at time zone 'Asia/Ho_Chi_Minh')::date = t.today),
    'deposits', (select jsonb_build_object('n', count(*), 'sum', coalesce(sum(d.amount), 0))
      from public.deposits d, t where d.status <> 'cancelled' and (d.created_at at time zone 'Asia/Ho_Chi_Minh')::date = t.today),
    'to_ship', coalesce((select jsonb_agg(jsonb_build_object('order_no', o.order_no, 'code', o.product_code, 'customer', o.customer_name) order by o.created_at)
      from public.orders o where o.status = 'paid' and o.delivery <> 'pickup' and coalesce(o.tracking_no, '') = ''), '[]'),
    'to_pay', coalesce((select jsonb_agg(jsonb_build_object('order_no', o.order_no, 'code', o.product_code, 'customer', o.customer_name) order by o.created_at)
      from public.orders o where o.source = 'chat' and o.status = 'pending'
        and not exists (select 1 from public.products q where q.code = o.product_code and q.status = 'sold')), '[]'), -- file KiotViet đã báo hết tồn = đã lên đơn
    'due', public.deposits_due()->'items');
$$;

-- Lệnh trong nhóm đi qua action "deposit" có sẵn của tg-bot, nên không phải deploy lại tg-bot (hàm cũ, thêm 1 dòng)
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
  if v_act in ('sale', 'sale_cancel', 'sale_shipped') then return public.tg_sale(p); end if; -- đơn nhân viên chốt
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
commit;
