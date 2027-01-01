-- SePay báo tiền vào → khớp đơn. Sửa các điểm sau của hàm apply_bank_tx trước khi nối SePay thật:
--  1. Ngân hàng ghi thêm số ngay sau mã đơn ("DH1001 0903...") làm đọc sai mã đơn.
--  2. Tiền về trễ khi giày đã bán/đang giữ cho người khác: không đổi đơn thành "đã trả" nữa mà ghi CẦN HOÀN TIỀN.
--  3. Đơn hẹn lấy tại shop đủ tiền thì sang "đang giữ giày" (holding), đơn giao hàng sang "đã nhận tiền" (paid).
--  4. Shop đã xác nhận tay trước rồi SePay mới báo cùng số tiền đó: ghi nhận khớp, không coi là tiền chuyển thêm.
--  5. Ghi chú nối bằng " | " (trước đây hiện ra chữ \n trong ô ghi chú).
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
  elsif o.status = 'pending' and v_prod is distinct from 'available' then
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
    admin_note = concat_ws(' | ', nullif(admin_note, ''), v_note)
    where id = o.id;
  update private.bank_tx set order_no = o.order_no, result = v_res where id = v_id;
  return jsonb_build_object('result', v_res, 'order_no', o.order_no);
end $function$;
revoke all on function public.apply_bank_tx(jsonb) from public, anon, authenticated;
grant execute on function public.apply_bank_tx(jsonb) to service_role;
