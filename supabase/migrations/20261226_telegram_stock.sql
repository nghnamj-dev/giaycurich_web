-- Bot Telegram cập nhật kho: "bán <mã>", "mở lại <mã>" và nhập file KiotViet thả vào nhóm.
-- Chỉ máy chủ (service_role, qua Edge Function tg-bot) gọi được. Phải chạy TRƯỚC khi đưa code web lên.

-- 1) Đổi trạng thái theo lệnh nhắn trong nhóm. Đôi đang vướng đơn của khách web thì không tự đổi, trả về mã đơn để báo lại.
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

-- 2) Nhập file KiotViet. p_items: [{code,name,brand,size,cm,price,stock,row}]; name = null nghĩa là dòng chỉ đọc được mã + tồn kho.
-- Khác nút nhập trong /admin ở chỗ file có thể là file xuất TOÀN BỘ kho:
--  * mã chưa có trên web chỉ thêm khi còn hàng và không cũ hơn mã nhỏ nhất đang có trên web;
--  * chỉ đôi MỚI được ghi imported_at/import_row, để không đảo thứ tự hàng đợi ảnh "bắt đầu … xong";
--  * không bao giờ tự mở bán lại đôi web đã bán, chỉ báo lệch.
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
    select min(substring(q.code from '([0-9]{1,15})$')::bigint) from public.products q
    where not q.is_sample and substring(q.code from '^(.*?)[0-9]+$') = kv.pre), false);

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
      if found then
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

revoke all on function public.tg_stock_set(text[], boolean) from public, anon, authenticated;
revoke all on function public.tg_kv_import(bigint, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.tg_stock_set(text[], boolean) to service_role;
grant execute on function public.tg_kv_import(bigint, jsonb, boolean) to service_role;
