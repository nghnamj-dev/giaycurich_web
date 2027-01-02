-- Bot Telegram: nhân viên nhắn MÃ TRƯỚC rồi mới gửi ảnh (vd. 02/01: HH2640 lúc 13:20, 6 ảnh tới ngay sau).
-- Nếu phía trên mã không có ảnh, bot lấy các ảnh của cùng người gửi nằm NGAY SAU mã, tới trước mã kế tiếp của người đó.
-- Album có ghi mã riêng ở chú thích (vd. album HH2638) vẫn thuộc mã của album, không bị lấy sang.
-- p_dry = true: chỉ đếm (để chờ ảnh về đủ), không đánh dấu đã dùng.
create or replace function public.tg_claim_after(p_chat bigint, p_from bigint, p_msg bigint, p_code text, p_dry boolean)
returns table (id bigint, message_id bigint, file_id text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_since timestamptz := now() - interval '60 minutes';
  v_next bigint;
begin
  select min(c.message_id) into v_next
  from public.tg_codes c
  where c.chat_id = p_chat and c.from_id is not distinct from p_from and c.message_id > p_msg;
  v_next := coalesce(v_next, 9223372036854775807);

  if p_dry then
    return query
      select t.id, t.message_id, t.file_id from public.tg_photos t
      where t.chat_id = p_chat and t.from_id is not distinct from p_from and t.used_for is null and t.created_at >= v_since
        and t.message_id > p_msg and t.message_id < v_next
        and (t.media_group_id is null or not exists (
          select 1 from public.tg_codes c2 where c2.chat_id = p_chat and c2.message_id > p_msg and c2.media_group_id = t.media_group_id));
  else
    return query
      update public.tg_photos t set used_for = p_code
      where t.chat_id = p_chat and t.from_id is not distinct from p_from and t.used_for is null and t.created_at >= v_since
        and t.message_id > p_msg and t.message_id < v_next
        and (t.media_group_id is null or not exists (
          select 1 from public.tg_codes c2 where c2.chat_id = p_chat and c2.message_id > p_msg and c2.media_group_id = t.media_group_id))
      returning t.id, t.message_id, t.file_id;
  end if;
end $$;

revoke all on function public.tg_claim_after(bigint, bigint, bigint, text, boolean) from public, anon, authenticated;
grant execute on function public.tg_claim_after(bigint, bigint, bigint, text, boolean) to service_role;
