-- Sửa lỗi thả file Excel: "UPDATE requires a WHERE clause" (hàm giữ nguyên, chỉ thêm WHERE khi đánh dấu đôi mới).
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
