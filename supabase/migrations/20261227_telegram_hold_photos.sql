-- Bot Telegram: gửi ảnh + mã TRƯỚC khi có file Excel cũng được. Ảnh được giữ theo mã, web có mã đó (từ file thả vào nhóm
-- hoặc nhập trong /admin) thì tự chuyển sang hàng đợi up ảnh. Phải chạy TRƯỚC khi đưa code web lên.

create table if not exists public.tg_holds (
  code text primary key,          -- gửi lại cùng mã thì bộ ảnh mới thay bộ cũ
  chat_id bigint not null,
  from_id bigint,
  message_id bigint not null,     -- tin nhắn có mã, để bot trả lời đúng chỗ
  file_ids text[] not null,
  created_at timestamptz not null default now()
);
alter table public.tg_holds enable row level security; -- không mở cho ai, chỉ máy chủ (service_role) dùng

create or replace function public.tg_hold_put(p_chat bigint, p_from bigint, p_msg bigint, p_code text, p_file_ids text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.tg_holds where created_at < now() - interval '60 days';
  insert into public.tg_holds(code, chat_id, from_id, message_id, file_ids) values (p_code, p_chat, p_from, p_msg, p_file_ids)
  on conflict (code) do update set chat_id = excluded.chat_id, from_id = excluded.from_id, message_id = excluded.message_id,
    file_ids = excluded.file_ids, created_at = now()
    where excluded.message_id > public.tg_holds.message_id or excluded.chat_id <> public.tg_holds.chat_id;
end $$;

-- Mã nào đã có trên web thì chuyển ảnh đang giữ sang hàng đợi tg_jobs (mỗi nhóm 1 đợt). Gọi bao nhiêu lần cũng được.
create or replace function public.tg_hold_release()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; v_batch bigint; v_codes text[] := '{}';
begin
  for r in
    with moved as (
      delete from public.tg_holds h using public.products p where p.code = h.code returning h.*, p.import_row
    )
    select chat_id, max(message_id) as msg, count(*)::int as n,
      array_agg(code order by import_row nulls last, code) as codes,
      jsonb_agg(to_jsonb(file_ids) order by import_row nulls last, code) as files
    from moved group by chat_id
  loop
    insert into public.tg_batches(chat_id, from_id, start_msg, status, total) values (r.chat_id, null, r.msg, 'queued', r.n) returning id into v_batch;
    insert into public.tg_jobs(batch_id, pos, code, file_ids)
      select v_batch, i, r.codes[i], array(select jsonb_array_elements_text(r.files -> (i - 1))) from generate_series(1, r.n) i;
    v_codes := v_codes || r.codes;
  end loop;
  return jsonb_build_object('released', to_jsonb(v_codes),
    'waiting', (select coalesce(jsonb_agg(h.code order by h.code), '[]') from public.tg_holds h));
end $$;

-- Như bản 20261226_telegram_stock.sql, chỉ thêm: mã đang có ảnh chờ thì luôn được thêm lên web,
-- và mã "cũ" tính theo 500 số gần nhất (lỡ thêm 1 đôi mã rất cũ thì file cả kho không kéo theo hàng loạt mã cũ khác).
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
    or exists (select 1 from public.tg_holds h where h.code = kv.code); -- đã có ảnh chờ sẵn thì chắc chắn là đôi muốn đưa lên web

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

revoke all on function public.tg_hold_put(bigint, bigint, bigint, text, text[]) from public, anon, authenticated;
revoke all on function public.tg_hold_release() from public, anon, authenticated;
revoke all on function public.tg_kv_import(bigint, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.tg_hold_put(bigint, bigint, bigint, text, text[]) to service_role;
grant execute on function public.tg_hold_release() to service_role;
grant execute on function public.tg_kv_import(bigint, jsonb, boolean) to service_role;
