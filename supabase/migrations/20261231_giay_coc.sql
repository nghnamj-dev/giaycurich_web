-- Mục "Giày cọc" trong /admin: khách cọc giữ giày tối đa 1 tháng, đến hạn bot Telegram báo.
-- Thứ tự đưa lên: chạy file này → deploy Edge Function tg-bot → gộp code web.

-- 1) Phiếu cọc
create table public.deposits (
  id bigint generated always as identity primary key,
  product_code text not null check (product_code ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'), -- không khóa ngoại: đôi cũ có thể chưa từng lên web
  product_name text not null check (length(btrim(product_name)) between 1 and 200),
  size_eu numeric,
  price integer check (price >= 0),
  customer_name text not null check (length(btrim(customer_name)) between 1 and 80),
  phone text check (length(phone) <= 20),
  amount integer not null check (amount >= 0),
  deposit_date date not null default (now() at time zone 'Asia/Ho_Chi_Minh')::date,
  due_date date not null,
  note text check (length(note) <= 500),
  status text not null default 'active' check (status in ('active', 'done', 'cancelled')), -- done: khách đã lấy; cancelled: bỏ cọc
  notified_at timestamptz, -- bot đã báo đến hạn lúc nào
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint deposits_max_1_month check (due_date >= deposit_date and due_date <= (deposit_date + interval '1 month')::date)
);
create unique index deposits_one_active on public.deposits (product_code) where status = 'active';
create index deposits_due on public.deposits (due_date) where status = 'active';

alter table public.deposits enable row level security;
revoke all on public.deposits from anon;
grant select, insert, update, delete on public.deposits to authenticated;
grant all on public.deposits to service_role;
create policy "staff read deposits" on public.deposits for select to authenticated using ((select private.is_staff()));
create policy "staff add deposits" on public.deposits for insert to authenticated with check ((select private.is_staff()));
create policy "staff edit deposits" on public.deposits for update to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "owner delete deposits" on public.deposits for delete to authenticated using ((select private.is_owner()));

-- Đơn web đang giữ giày cũng được báo đến hạn
alter table public.orders add column if not exists deposit_notified_at timestamptz;
-- Cuộc trò chuyện nhận tin báo cọc (không chọn cái nào thì báo vào các nhóm đã được phép)
alter table public.tg_chats add column if not exists deposit_notify boolean not null default false;

-- 2) Ghi cọc → kiểm tra đôi đó còn cọc được không, giày chuyển "Đang được giữ"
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

create or replace function private.deposits_after() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    -- đôi đang ẩn (chưa có ảnh) thì cứ ẩn; có ảnh sẽ lên web ở trạng thái "Đang được giữ" (xem products_keep_deposit)
    update public.products set status = 'held', locked_until = null, updated_at = now() where code = new.product_code and status = 'available';
  elsif new.status = 'done' and old.status = 'active' then
    update public.products set status = 'sold', sold_at = coalesce(sold_at, now()), locked_until = null, updated_at = now() where code = new.product_code;
  elsif (tg_op = 'UPDATE' and new.status = 'cancelled' and old.status = 'active') then
    update public.products set status = 'available', sold_at = null, locked_until = null, updated_at = now() where code = new.product_code and status = 'held'
      and not exists (select 1 from public.orders o where o.product_code = products.code and o.status = 'holding');
  end if;
  return null;
end $$;

-- Xóa phiếu đang cọc (ghi nhầm) → giày bán lại như bấm "Khách bỏ cọc"
create or replace function private.deposits_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.products set status = 'available', locked_until = null, updated_at = now() where code = old.product_code and status = 'held'
      and not exists (select 1 from public.orders o where o.product_code = products.code and o.status = 'holding');
  return null;
end $$;

create trigger deposits_before before insert or update on public.deposits for each row execute function private.deposits_before();
create trigger deposits_after after insert or update on public.deposits for each row execute function private.deposits_after();
create trigger deposits_deleted after delete on public.deposits for each row when (old.status = 'active') execute function private.deposits_deleted();

-- 3) Đôi đang cọc không bao giờ tự mở bán lại (đổi tay, ảnh mới up, hủy đơn web…): vẫn là "Đang được giữ"
create or replace function private.products_keep_deposit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.deposits d where d.product_code = new.code and d.status = 'active') then new.status := 'held'; end if;
  return new;
end $$;
create trigger products_keep_deposit before insert or update of status on public.products
  for each row when (new.status = 'available') execute function private.products_keep_deposit();

-- 4) Bot hỏi: có đôi nào đến hạn? Trả về cả đôi đã báo mà chưa xử lý (seen = true).
create or replace function public.deposits_due() returns jsonb
language sql stable security definer set search_path = '' as $$
  with t as (select (now() at time zone 'Asia/Ho_Chi_Minh')::date as today),
  due as (
    select 'deposit' as kind, d.id::text as id, d.product_code as code, d.product_name as name, d.size_eu as size, d.price - d.amount as rest,
      d.customer_name as customer, d.phone, d.amount, d.deposit_date as since, d.due_date as due, null::text as order_no, d.notified_at is not null as seen
    from public.deposits d, t where d.status = 'active' and d.due_date <= t.today
    union all
    select 'order', o.id::text, o.product_code, o.product_name, o.size_eu, o.price + o.shipping_fee - o.amount,
      o.customer_name, o.phone, o.amount, x.since, x.due, o.order_no, o.deposit_notified_at is not null
    from public.orders o, t, lateral (select (o.created_at at time zone 'Asia/Ho_Chi_Minh')::date as since,
      coalesce(o.pickup_date, ((o.created_at at time zone 'Asia/Ho_Chi_Minh') + interval '1 month')::date) as due) x
    where o.status = 'holding' and x.due <= t.today
  )
  select jsonb_build_object(
    'today', (select today from t),
    'items', coalesce((select jsonb_agg(to_jsonb(x) order by x.due, x.code) from due x), '[]'),
    'chosen', coalesce((select jsonb_agg(c.chat_id) from public.tg_chats c where c.deposit_notify), '[]'),
    'groups', coalesce((select jsonb_agg(c.chat_id) from public.tg_chats c where c.approved), '[]'));
$$;

create or replace function public.deposits_notified(p_deposits bigint[], p_orders uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.deposits set notified_at = now() where id = any(p_deposits);
  update public.orders set deposit_notified_at = now() where id = any(p_orders);
end $$;

-- 5) "bán"/"mở lại" trong nhóm Telegram: đôi đang cọc thì không tự đổi (hàm cũ, chỉ thêm 2 dòng deposit)
create or replace function public.tg_stock_set(p_codes text[], p_sold boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c text; p public.products%rowtype; o record; r text; v_no text; v_ig boolean; v_out jsonb := '[]';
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

    if p_sold then
      if p.status = 'sold' then r := 'already';
      elsif exists (select 1 from public.deposits d where d.product_code = c and d.status = 'active') then r := 'deposit';
      elsif v_no is not null and o.status = 'holding' then r := 'order_holding';
      else
        update public.products set status = 'sold', sold_at = now(), locked_until = null, updated_at = now() where code = c;
        r := 'sold';
        -- khách web vừa đặt đôi này, có thể đang chuyển khoản
        select x.order_no into v_no from public.orders x
          where x.product_code = c and x.status = 'pending' and x.created_at > now() - interval '1 hour' order by x.created_at desc limit 1;
      end if;
    else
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

-- 6) File KiotViet hết tồn kho: đôi đang cọc giữ nguyên (hàm cũ, chỉ thêm nhánh deposits)
create or replace function public.tg_kv_import(p_chat bigint, p_items jsonb, p_has_stock boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  it record; p public.products%rowtype; v_now timestamptz := now(); v_empty boolean; v_new text[]; v_no text; v_ch text[];
  added jsonb := '[]'; sold jsonb := '[]'; changed jsonb := '[]'; differ jsonb := '[]'; holding jsonb := '[]'; bad jsonb := '[]'; older jsonb := '[]';
begin
  perform pg_advisory_xact_lock(hashtext('tg_kv_import')); -- 2 file thả cùng lúc thì làm lần lượt
  v_empty := not exists (select 1 from public.products where not is_sample);

  create temp table kv on commit drop as
    select x.*, substring(x.code from '^(.*?)[0-9]+$') as pre, substring(x.code from '([0-9]{1,15})$')::bigint as num, false as recent
    from jsonb_to_recordset(p_items) as x(code text, name text, brand text, size numeric, cm numeric, price int, stock int, "row" int)
    where not exists (select 1 from public.products q where q.code = x.code);
  update kv set recent = v_empty or coalesce(kv.num >= (
    select greatest(min(substring(q.code from '([0-9]{1,15})$')::bigint), max(substring(q.code from '([0-9]{1,15})$')::bigint) - 500) from public.products q
    where not q.is_sample and substring(q.code from '^(.*?)[0-9]+$') = kv.pre), false)
    or exists (select 1 from public.tg_holds h where h.code = kv.code) -- đã có ảnh chờ sẵn thì chắc chắn là đôi muốn đưa lên web
    where kv.code is not null; -- máy chủ Supabase từ chối UPDATE không có WHERE

  select array_agg(kv.code) into v_new from kv where kv.recent and kv.name is not null and kv.stock > 0;
  if cardinality(v_new) > 100 then return jsonb_build_object('ok', false, 'error', 'too_many_new', 'n', cardinality(v_new)); end if;
  if v_new is not null and exists (select 1 from public.tg_batches b where b.chat_id = p_chat and b.status = 'collecting' and b.created_at > now() - interval '3 hours') then
    return jsonb_build_object('ok', false, 'error', 'batch_open', 'n', cardinality(v_new));
  end if;

  -- đôi đã có trên web
  for it in select x.* from jsonb_to_recordset(p_items) as x(code text, name text, brand text, size numeric, cm numeric, price int, stock int, "row" int) order by x."row" loop
    select * into p from public.products where code = it.code for update;
    if not found then continue; end if;
    if it.name is null then
      bad := bad || to_jsonb(it.code);
    else
      v_ch := '{}';
      if p.price <> it.price then v_ch := v_ch || format('giá %s → %s', p.price, it.price); end if;
      if p.name <> it.name then v_ch := v_ch || format('tên "%s" → "%s"', p.name, it.name); end if;
      if p.size_eu <> it.size then v_ch := v_ch || format('size %s → %s', p.size_eu, it.size); end if;
      if cardinality(v_ch) > 0 then
        update public.products set name = it.name, brand = coalesce(nullif(it.brand, ''), brand), size_eu = it.size, length_cm = it.cm, price = it.price, updated_at = v_now where code = it.code;
        changed := changed || jsonb_build_object('code', it.code, 'what', to_jsonb(v_ch));
      end if;
    end if;
    if not p_has_stock then continue; end if;
    if it.stock = 0 and (p.status in ('available', 'held') or (p.status = 'hidden' and coalesce(cardinality(p.images), 0) = 0)) then
      select o.order_no into v_no from public.orders o where o.product_code = it.code and o.status = 'holding' order by o.created_at desc limit 1;
      if exists (select 1 from public.deposits d where d.product_code = it.code and d.status = 'active') then
        holding := holding || jsonb_build_object('code', it.code, 'order_no', null); -- khách đã cọc tại tiệm: để nguyên
      elsif v_no is not null then
        holding := holding || jsonb_build_object('code', it.code, 'order_no', v_no); -- đang giữ cho khách web: để nguyên
      else
        select o.order_no into v_no from public.orders o where o.product_code = it.code and o.status = 'pending' and o.created_at > now() - interval '1 hour' order by o.created_at desc limit 1;
        update public.products set status = 'sold', sold_at = v_now, locked_until = null, updated_at = v_now where code = it.code;
        sold := sold || jsonb_build_object('code', it.code, 'name', p.name, 'size', p.size_eu, 'order_no', v_no);
      end if;
    elsif it.stock > 0 and p.status = 'sold' then
      select o.order_no into v_no from public.orders o where o.product_code = it.code and o.status in ('paid', 'done') order by o.created_at desc limit 1;
      differ := differ || jsonb_build_object('code', it.code, 'order_no', v_no);
    end if;
  end loop;

  -- đôi mới
  insert into public.products(code, name, brand, size_eu, length_cm, price, status, published_at, updated_at, imported_at, import_row, is_sample)
    select kv.code, kv.name, coalesce(kv.brand, ''), kv.size, kv.cm, kv.price, 'hidden', v_now, v_now, v_now, kv."row", false
    from kv where kv.code = any(v_new);
  select coalesce(jsonb_agg(jsonb_build_object('code', kv.code, 'name', kv.name, 'size', kv.size, 'price', kv.price) order by kv."row"), '[]') into added from kv where kv.code = any(v_new);
  select coalesce(jsonb_agg(kv.code order by kv."row"), '[]') into older from kv where not kv.recent and kv.name is not null and kv.stock > 0;
  select bad || coalesce(jsonb_agg(kv.code order by kv."row"), '[]') into bad from kv where kv.recent and not v_empty and kv.name is null and kv.stock > 0;

  drop table kv;
  return jsonb_build_object('ok', true, 'added', added, 'sold', sold, 'changed', changed, 'differ', differ, 'holding', holding, 'bad', bad, 'older', older);
end $$;

-- 7) "Xóa tất cả giày": giữ lại cả đôi đang cọc
create or replace function public.owner_delete_all_products(p_confirm text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_deleted text[]; v_kept text[];
begin
  if not private.is_owner() then raise exception 'not_owner' using errcode = '42501'; end if;
  if p_confirm is distinct from 'XOA HET' then raise exception 'confirm_text' using errcode = '22023'; end if;
  select coalesce(array_agg(distinct x.code), '{}') into v_kept from (
    select o.product_code as code from public.orders o where o.status in ('pending','holding','paid')
    union select d.product_code from public.deposits d where d.status = 'active') x;
  with d as (delete from public.products p where not (p.code = any(v_kept)) returning p.code)
  select coalesce(array_agg(code), '{}') into v_deleted from d;
  delete from public.tg_jobs where status = 'pending' and code = any(v_deleted);
  return jsonb_build_object('deleted', v_deleted, 'kept', v_kept);
end $$;

revoke all on function public.deposits_due() from public, anon, authenticated;
revoke all on function public.deposits_notified(bigint[], uuid[]) from public, anon, authenticated;
grant execute on function public.deposits_due() to service_role;
grant execute on function public.deposits_notified(bigint[], uuid[]) to service_role;

-- 8) Khách đặt online, tự ghé lấy: chọn ngày lấy trong vòng 1 tháng (trước đây 15 ngày; phần còn lại của hàm giữ nguyên)
create or replace function public.place_order(p_code text, p_name text, p_phone text, p_delivery text, p_province text, p_ward text, p_street text, p_pickup_date date, p_note text, p_pay_type text)
returns table(order_no text, amount integer, transfer_content text, locked_until timestamp with time zone)
language plpgsql security definer set search_path to '' as $function$
declare
  prod public.products%rowtype;
  v_amount integer;
  v_ship integer := 0;
  v_no text;
  v_until timestamptz := now() + interval '5 minutes';
  v_content text;
begin
  p_name := btrim(coalesce(p_name,''));
  p_phone := regexp_replace(coalesce(p_phone,''), '[^0-9]', '', 'g');
  if length(p_name) < 2 or length(p_name) > 80 then raise exception 'invalid_name'; end if;
  if p_phone !~ '^0[0-9]{9}$' then raise exception 'invalid_phone'; end if;
  if p_delivery not in ('ship','pickup','sameday') then raise exception 'invalid_delivery'; end if;
  if p_pay_type not in ('deposit','full') then raise exception 'invalid_pay'; end if;
  if p_delivery = 'sameday' then p_pay_type := 'full'; end if;
  if p_delivery = 'ship' and (coalesce(btrim(p_province),'') = '' or coalesce(btrim(p_street),'') = '') then raise exception 'invalid_address'; end if;
  if p_delivery = 'pickup' and (p_pickup_date is null or p_pickup_date < (now() at time zone 'Asia/Ho_Chi_Minh')::date
      or p_pickup_date > ((now() at time zone 'Asia/Ho_Chi_Minh') + interval '1 month')::date) then raise exception 'invalid_pickup_date'; end if;
  if length(coalesce(p_note,'')) > 500 or length(coalesce(p_street,'')) > 200 or length(coalesce(p_ward,'')) > 100 or length(coalesce(p_province,'')) > 100 then raise exception 'too_long'; end if;

  -- chống spam: tối đa 3 đơn chờ thanh toán / SĐT / giờ
  if (select count(*) from public.orders o where o.phone = p_phone and o.status = 'pending' and o.created_at > now() - interval '1 hour') >= 3 then
    raise exception 'too_many_orders';
  end if;

  select * into prod from public.products where code = upper(p_code) for update;
  if not found or prod.status <> 'available' then raise exception 'not_available'; end if;
  if prod.locked_until is not null and prod.locked_until > now() then raise exception 'locked'; end if;

  if p_delivery = 'ship' then v_ship := 25000; end if;
  v_amount := case when p_pay_type = 'deposit' then least(100000, prod.price + v_ship) else prod.price + v_ship end;

  v_no := 'DH' || nextval('public.order_no_seq');
  v_content := prod.code || ' ' || v_no;

  insert into public.orders (order_no, product_code, product_name, size_eu, price, customer_name, phone, delivery,
    province, ward, street, pickup_date, note, pay_type, amount, shipping_fee, transfer_content)
  values (v_no, prod.code, prod.name, prod.size_eu, prod.price, p_name, p_phone, p_delivery,
    nullif(btrim(p_province),''), nullif(btrim(p_ward),''), nullif(btrim(p_street),''),
    case when p_delivery = 'pickup' then p_pickup_date end, nullif(btrim(p_note),''), p_pay_type, v_amount, v_ship, v_content);

  update public.products set locked_until = v_until, updated_at = now() where code = prod.code;

  return query select v_no, v_amount, v_content, v_until;
end $function$;
