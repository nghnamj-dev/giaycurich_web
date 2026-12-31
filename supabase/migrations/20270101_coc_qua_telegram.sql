-- Nhắn "cọc <mã>" / "bỏ cọc <mã>" / "đã lấy <mã>" trong nhóm Telegram. Chỉ máy chủ gọi được (Edge Function tg-bot, action "deposit").
-- Thứ tự đưa lên: chạy file này → deploy tg-bot → gộp code web.
create or replace function public.tg_deposit(p_act text, p_code text, p_customer text, p_phone text, p_amount int, p_due date, p_note text, p_shoe text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.products%rowtype; d public.deposits%rowtype; v_no text; v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date; v_msg text; v_con text;
begin
  if p_act not in ('open', 'done', 'cancelled') then raise exception 'bad_act'; end if;
  select * into p from public.products where code = p_code for update;
  select * into d from public.deposits where product_code = p_code and status = 'active' for update;
  if d.id is null then
    select o.order_no into v_no from public.orders o where o.product_code = p_code and o.status = 'holding' order by o.created_at desc limit 1;
  end if;

  if p_act = 'open' then
    if d.id is not null then return jsonb_build_object('result', 'already', 'deposit', to_jsonb(d)); end if;
    if v_no is not null then return jsonb_build_object('result', 'web_order', 'order_no', v_no); end if;
    begin
      insert into public.deposits(product_code, product_name, size_eu, price, customer_name, phone, amount, deposit_date, due_date, note)
        values (p_code, coalesce(p.name, nullif(btrim(p_shoe), ''), 'Chưa có trên web'), p.size_eu, -- đôi cũ trong tiệm, chưa từng lên web, vẫn ghi được
           p.price, p_customer, p_phone, p_amount, v_today, coalesce(p_due, (v_today + interval '1 month')::date), p_note)
        returning * into d;
    exception when raise_exception or check_violation then
      get stacked diagnostics v_msg = message_text, v_con = constraint_name;
      return jsonb_build_object('result', coalesce(nullif(v_con, ''), v_msg));
    end;
    return jsonb_build_object('result', 'ok', 'deposit', to_jsonb(d), 'no_photo', coalesce(p.status = 'hidden', false), 'off_web', p.code is null);
  end if;

  if d.id is null then return jsonb_build_object('result', case when v_no is null then 'none' else 'web_order' end, 'order_no', v_no); end if;
  update public.deposits set status = p_act where id = d.id;
  select * into p from public.products where code = p_code;
  return jsonb_build_object('result', 'ok', 'deposit', to_jsonb(d), 'product_status', p.status);
end $$;
revoke all on function public.tg_deposit(text, text, text, text, int, date, text, text) from public, anon, authenticated;
grant execute on function public.tg_deposit(text, text, text, text, int, date, text, text) to service_role;
