-- Khách tự chọn số tiền cọc: tối thiểu 100.000đ, không vượt quá tổng đơn. Cọc bằng tổng đơn thì tính là trả đủ.
-- p_deposit có giá trị mặc định (100.000đ) nên bản web cũ gọi hàm thiếu tham số này vẫn chạy.
-- Thêm tham số = hàm khác tên gọi trong Postgres, nên phải bỏ hàm cũ để không có 2 hàm place_order.
begin;
drop function public.place_order(text, text, text, text, text, text, text, date, text, text);
create function public.place_order(p_code text, p_name text, p_phone text, p_delivery text, p_province text, p_ward text, p_street text, p_pickup_date date, p_note text, p_pay_type text, p_deposit integer default null)
returns table(order_no text, amount integer, transfer_content text, locked_until timestamp with time zone)
language plpgsql security definer set search_path to ''
as $function$
declare
  prod public.products%rowtype;
  v_amount integer;
  v_total integer;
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
  v_total := prod.price + v_ship;
  v_amount := v_total;
  if p_pay_type = 'deposit' then
    v_amount := coalesce(p_deposit, least(100000, v_total));
    if v_amount < least(100000, v_total) or v_amount > v_total then raise exception 'invalid_deposit'; end if;
    if v_amount = v_total then p_pay_type := 'full'; end if;
  end if;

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
revoke all on function public.place_order(text, text, text, text, text, text, text, date, text, text, integer) from public, authenticated;
grant execute on function public.place_order(text, text, text, text, text, text, text, date, text, text, integer) to anon, service_role;
notify pgrst, 'reload schema';
commit;
