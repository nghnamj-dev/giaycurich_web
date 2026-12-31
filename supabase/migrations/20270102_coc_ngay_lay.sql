-- Tin nhắn cọc ghi được ngày cọc, ngày lấy; nhắn lại cùng mã + cùng khách thì SỬA phiếu đang có.
-- Nhận cả gói jsonb (thêm thông tin sau này khỏi phải deploy lại tg-bot). Thứ tự: file này → deploy tg-bot → gộp code web.
create or replace function public.tg_deposit(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.products%rowtype; d public.deposits%rowtype; o public.deposits%rowtype; v_no text; v_msg text; v_con text;
  v_act text := p->>'act'; v_code text := p->>'code'; v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  v_since date := (p->>'since')::date; v_due date := (p->>'due')::date; v_phone text := p->>'phone'; v_new boolean;
begin
  if v_act not in ('open', 'done', 'cancelled') then raise exception 'bad_act'; end if;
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
  update public.deposits set status = v_act where id = d.id;
  select * into s from public.products where code = v_code;
  return jsonb_build_object('result', 'ok', 'deposit', to_jsonb(d), 'product_status', s.status);
end $$;
revoke all on function public.tg_deposit(jsonb) from public, anon, authenticated;
grant execute on function public.tg_deposit(jsonb) to service_role;
