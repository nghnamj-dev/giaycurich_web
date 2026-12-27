-- Bot Telegram: bấm Sửa (Edit) tin nhắn mã thì ảnh tự chuyển sang mã đúng, mã nhầm trở lại như trước. Chạy TRƯỚC khi đưa code web lên.
-- tg_codes.code    = mã đang ghi trên tin nhắn
-- tg_codes.applied = mã mà ảnh của tin đó đang nằm (null = chưa xử lý). Khác nhau nghĩa là phải chuyển ảnh.
-- tg_codes.busy_at = đang có lượt xử lý (mỗi tin chỉ 1 lượt 1 lúc, sửa liên tiếp hay sửa lúc đang up đều phải chờ)
alter table public.tg_codes add column if not exists applied text;
alter table public.tg_codes add column if not exists busy_at timestamptz;
update public.tg_codes set applied = code where applied is null;

-- Mỗi lần gắn ảnh vào 1 đôi: ghi lại đôi đó trước khi gắn ra sao, để trả lại được.
create table if not exists public.tg_uploads (
  id bigint generated always as identity primary key,
  code text not null,
  file_ids text[] not null,
  urls text[] not null,
  prev_images text[] not null,
  prev_cutout text,
  shown boolean not null,         -- lần gắn này làm đôi từ "ẩn chờ ảnh" thành "còn hàng"
  created_at timestamptz not null default now()
);
alter table public.tg_uploads enable row level security; -- không mở cho ai, chỉ máy chủ (service_role) dùng
create index if not exists tg_uploads_code on public.tg_uploads (code, id desc);

create or replace function public.tg_finish(p_code text, p_urls text[], p_file_ids text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.products%rowtype; v_show boolean;
begin
  select * into p from public.products where code = p_code for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no_product'); end if;
  v_show := p.status = 'hidden' and coalesce(cardinality(p.images), 0) = 0;
  delete from public.tg_uploads where created_at < now() - interval '30 days';
  insert into public.tg_uploads(code, file_ids, urls, prev_images, prev_cutout, shown) values (p_code, p_file_ids, p_urls, coalesce(p.images, '{}'), p.cutout, v_show);
  update public.products set images = p_urls, cutout = null, status = case when v_show then 'available' else status end, updated_at = now() where code = p_code;
  return jsonb_build_object('ok', true, 'shown', v_show, 'hidden', p.status = 'hidden' and not v_show);
end $$;

-- Tin mã vừa được sửa. Trả về: 'new' (trước đó không phải mã), 'same' (mã không đổi), 'changed'.
create or replace function public.tg_code_edit(p_chat bigint, p_from bigint, p_msg bigint, p_code text, p_group text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_old text;
begin
  select c.code into v_old from public.tg_codes c where c.chat_id = p_chat and c.message_id = p_msg for update;
  if not found then
    perform public.tg_mark_code(p_chat, p_from, p_msg, p_code, p_group);
    return 'new';
  end if;
  if v_old = p_code then return 'same'; end if;
  update public.tg_codes set code = p_code where chat_id = p_chat and message_id = p_msg;
  return 'changed';
end $$;

-- Bắt đầu 1 lượt xử lý tin mã. state: 'busy' (chờ rồi gọi lại), 'none' (không có gì phải làm), 'claim' (chưa lấy ảnh), 'move' (chuyển từ applied sang code).
create or replace function public.tg_code_begin(p_chat bigint, p_msg bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.tg_codes%rowtype;
begin
  select * into c from public.tg_codes where chat_id = p_chat and message_id = p_msg for update;
  if not found or c.applied = c.code then return jsonb_build_object('state', 'none'); end if;
  if c.busy_at > now() - interval '3 minutes' then return jsonb_build_object('state', 'busy'); end if;
  update public.tg_codes set busy_at = now() where id = c.id;
  return jsonb_build_object('state', case when c.applied is null then 'claim' else 'move' end, 'code', c.code, 'old', c.applied, 'group', c.media_group_id);
end $$;

-- Xong lượt. p_applied = mã ảnh đang nằm; null = giữ nguyên như trước lượt này.
create or replace function public.tg_code_end(p_chat bigint, p_msg bigint, p_applied text)
returns void language sql security definer set search_path = '' as $$
  update public.tg_codes set busy_at = null, applied = coalesce(p_applied, applied) where chat_id = p_chat and message_id = p_msg;
$$;

-- Gỡ ảnh của tin mã khỏi mã nhầm p_old, trả về ảnh để gắn sang p_new.
-- old_state: 'held' (chỉ mới giữ chờ), 'queued' (đang chờ up), 'restored' (trả lại ảnh cũ), 'emptied' (về ẩn, chờ ảnh),
--            'kept' (đôi đó đã có bộ ảnh khác sau này, để nguyên), 'none'.
create or replace function public.tg_code_move(p_chat bigint, p_msg bigint, p_old text, p_new text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c public.tg_codes%rowtype; u public.tg_uploads%rowtype; p public.products%rowtype;
  v_prev bigint; v_ids bigint[]; v_files text[]; v_state text := 'none'; v_ig boolean := false; v_batches bigint[];
begin
  select * into c from public.tg_codes where chat_id = p_chat and message_id = p_msg for update;
  select max(greatest(x.message_id, coalesce((select max(ph.message_id) from public.tg_photos ph
           where x.media_group_id is not null and ph.chat_id = x.chat_id and ph.media_group_id = x.media_group_id), 0))) into v_prev
    from public.tg_codes x where x.chat_id = p_chat and x.from_id is not distinct from c.from_id and x.message_id < p_msg;
  select array_agg(t.id), array_agg(t.file_id order by t.message_id, t.id) into v_ids, v_files from public.tg_photos t
    where t.chat_id = p_chat and t.from_id is not distinct from c.from_id and t.used_for = p_old
      and ((t.message_id > coalesce(v_prev, 0) and t.message_id <= p_msg) or (c.media_group_id is not null and t.media_group_id = c.media_group_id));
  if v_files is null then return jsonb_build_object('files', '[]'::jsonb, 'old_state', 'none'); end if;

  if exists (select 1 from public.tg_jobs j where j.code = p_old and j.status = 'working' and j.file_ids = v_files) then
    return jsonb_build_object('wait', true);
  end if;
  update public.tg_photos set used_for = p_new where id = any(v_ids);

  delete from public.tg_holds where code = p_old and chat_id = p_chat and message_id = p_msg;
  if found then v_state := 'held'; end if;

  with x as (update public.tg_jobs j set status = 'done', note = 'đổi sang ' || p_new, updated_at = now()
             where j.code = p_old and j.status = 'pending' and j.file_ids = v_files returning j.batch_id)
    select array_agg(batch_id) into v_batches from x;
  if v_batches is not null then
    v_state := 'queued';
    update public.tg_batches b set status = 'done', updated_at = now() where b.id = any(v_batches) and b.status = 'queued'
      and not exists (select 1 from public.tg_jobs j where j.batch_id = b.id and j.status in ('pending', 'working'));
  end if;

  select * into u from public.tg_uploads where code = p_old and file_ids = v_files order by id desc limit 1;
  if found then
    select * into p from public.products where code = p_old for update;
    if found then
      if p.images is distinct from u.urls then v_state := 'kept';
      else
        update public.products set images = u.prev_images, cutout = u.prev_cutout, updated_at = now(),
          status = case when u.shown and p.status = 'available' then 'hidden' else p.status end where code = p_old;
        v_state := case when cardinality(u.prev_images) > 0 then 'restored' else 'emptied' end;
      end if;
      v_ig := exists (select 1 from public.ig_posts i where i.product_code = p_old and i.created_at > u.created_at);
    end if;
  end if;
  return jsonb_build_object('files', to_jsonb(v_files), 'old_state', v_state, 'ig', v_ig);
end $$;

-- Khi sửa mã: bộ ảnh này thay bộ đang giữ, dù tin nhắn cũ hơn. Trả về true nếu có thay bộ khác.
create or replace function public.tg_hold_force(p_chat bigint, p_from bigint, p_msg bigint, p_code text, p_file_ids text[])
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_had boolean;
begin
  delete from public.tg_holds where code = p_code;
  v_had := found;
  insert into public.tg_holds(code, chat_id, from_id, message_id, file_ids) values (p_code, p_chat, p_from, p_msg, p_file_ids);
  return v_had;
end $$;

do $$ declare f text; begin
  foreach f in array array['tg_finish(text, text[], text[])', 'tg_code_edit(bigint, bigint, bigint, text, text)', 'tg_code_begin(bigint, bigint)',
    'tg_code_end(bigint, bigint, text)', 'tg_code_move(bigint, bigint, text, text)', 'tg_hold_force(bigint, bigint, bigint, text, text[])'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
end $$;
