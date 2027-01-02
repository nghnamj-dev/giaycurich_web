// Supabase Edge Function "tg-bot": phần việc cần quyền cao của máy chủ web: bot Telegram (ghi bảng tg_*, up ảnh, gắn ảnh vào giày)
// và ghi nhận tiền vào từ SePay (action "bank_tx").
// Chỉ máy chủ web (Vercel) gọi được: phải gửi kèm mật khẩu bot (x-gcr-secret), đối chiếu với mã băm trong private.app_secrets.
import { createClient } from "npm:@supabase/supabase-js@2.120.1";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const J = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return J({ error: "method" }, 405);
  const secret = req.headers.get("x-gcr-secret") || "";
  const { data: okSecret } = await sb.rpc("check_app_secret", { p_name: "gcr_bot", p_sha256: await sha256(secret) });
  if (!secret || okSecret !== true) return J({ error: "forbidden" }, 403);

  const b = await req.json();
  switch (b.action) {
    // ---- Gửi ảnh hàng loạt: "bắt đầu" → ảnh → "xong", mỗi 6 ảnh = 1 đôi theo thứ tự file KiotViet gần nhất ----
    case "batch_start": { const { data, error } = await sb.rpc("tg_batch_start", { p_chat: b.chat_id, p_from: b.from_id, p_msg: b.message_id }); return J(error ? { ok: false, error: error.message } : data); }
    case "batch_done": { const { data, error } = await sb.rpc("tg_batch_done", { p_chat: b.chat_id, p_from: b.from_id }); return J(error ? { ok: false, error: error.message } : data); }
    case "batch_cancel": { const { data, error } = await sb.rpc("tg_batch_cancel", { p_chat: b.chat_id, p_from: b.from_id }); return J(error ? { ok: false, error: error.message } : data); }
    case "batch_set_msg": { const { error } = await sb.rpc("tg_batch_set_msg", { p_batch: b.batch_id, p_msg: b.message_id }); return J({ ok: !error }); }
    case "job_next": { const { data, error } = await sb.rpc("tg_job_next"); return J(error ? { error: error.message } : { job: data }, error ? 500 : 200); }
    case "job_done": { const { data, error } = await sb.rpc("tg_job_done", { p_id: b.id, p_ok: !!b.ok, p_note: b.note ?? null }); return J(error ? { error: error.message } : data, error ? 500 : 200); }
    // ---- Cập nhật kho: "bán <mã>" / "mở lại <mã>" và file KiotViet thả vào nhóm ----
    case "stock_set": { const { data, error } = await sb.rpc("tg_stock_set", { p_codes: b.codes, p_sold: !!b.sold }); return J(error ? { error: error.message } : { items: data }, error ? 500 : 200); }
    case "kv_import": { const { data, error } = await sb.rpc("tg_kv_import", { p_chat: b.chat_id, p_items: b.items, p_has_stock: !!b.has_stock }); return J(error ? { ok: false, error: error.message } : data); }
    // ---- Ảnh gửi trước khi mã có trên web: giữ theo mã, có mã thì chuyển sang hàng đợi up ----
    case "hold_put": { const { error } = await sb.rpc("tg_hold_put", { p_chat: b.chat_id, p_from: b.from_id, p_msg: b.message_id, p_code: b.code, p_file_ids: b.file_ids }); return J(error ? { error: error.message } : { ok: true }, error ? 500 : 200); }
    case "hold_release": { const { data, error } = await sb.rpc("tg_hold_release"); return J(error ? { error: error.message } : data, error ? 500 : 200); }
    case "hold_drop": { const { error } = await sb.from("tg_holds").delete().eq("code", b.code); return J({ ok: !error, error: error?.message }); }
    // ---- Giày cọc đến hạn (mục Giày cọc trong /admin) ----
    case "deposits_due": { const { data, error } = await sb.rpc("deposits_due"); return J(error ? { error: error.message } : data, error ? 500 : 200); }
    case "deposit": { const { data, error } = await sb.rpc("tg_deposit", { p: b }); return J(error ? { error: error.message } : data, error ? 500 : 200); }
    case "deposits_notified": { const { error } = await sb.rpc("deposits_notified", { p_deposits: b.deposits, p_orders: b.orders }); return J(error ? { error: error.message } : { ok: true }, error ? 500 : 200); }
    // ---- File Excel → KiotViet: web cất file, app GCR trên máy tiệm lấy về nhập ----
    case "kvq_put": { const { data, error } = await sb.rpc("kvq_put", { p_chat: b.chat_id, p_msg: b.message_id, p_name: b.file_name, p_content: b.content, p_codes: b.codes }); return J(error ? { error: error.message } : data, error ? 500 : 200); }
    case "kvq_next":
    case "kvq_file":
    case "kvq_done": { // app phải kèm khoá riêng của máy tiệm (chỉ mã băm nằm trong private.app_secrets, tên gcr_app)
      const key = String(b.app_key || "");
      const { data: okApp } = await sb.rpc("check_app_secret", { p_name: "gcr_app", p_sha256: await sha256(key) });
      if (key.length < 32 || okApp !== true) return J({ error: "forbidden" }, 403);
      const { data, error } = b.action === "kvq_next" ? await sb.rpc("kvq_next", { p_ready: !!b.ready })
        : b.action === "kvq_file" ? await sb.rpc("kvq_file", { p_id: b.id })
        : await sb.rpc("kvq_done", { p_id: b.id, p_ok: !!b.ok, p_result: b.result ?? null });
      return J(error ? { error: error.message } : { data }, error ? 500 : 200);
    }
    // ---- Sửa (Edit) tin nhắn mã → chuyển ảnh sang mã đúng ----
    case "code_edit": { const { data, error } = await sb.rpc("tg_code_edit", { p_chat: b.chat_id, p_from: b.from_id, p_msg: b.message_id, p_code: b.code, p_group: b.media_group_id ?? null }); return J(error ? { error: error.message } : { result: data }, error ? 500 : 200); }
    case "code_begin": { const { data, error } = await sb.rpc("tg_code_begin", { p_chat: b.chat_id, p_msg: b.message_id }); return J(error ? { error: error.message } : data, error ? 500 : 200); }
    case "code_end": { const { error } = await sb.rpc("tg_code_end", { p_chat: b.chat_id, p_msg: b.message_id, p_applied: b.applied ?? null }); return J(error ? { error: error.message } : { ok: true }, error ? 500 : 200); }
    case "code_move": { const { data, error } = await sb.rpc("tg_code_move", { p_chat: b.chat_id, p_msg: b.message_id, p_old: b.old, p_new: b.code }); return J(error ? { error: error.message } : data, error ? 500 : 200); }
    case "hold_force": { const { data, error } = await sb.rpc("tg_hold_force", { p_chat: b.chat_id, p_from: b.from_id, p_msg: b.message_id, p_code: b.code, p_file_ids: b.file_ids }); return J(error ? { error: error.message } : { replaced: data }, error ? 500 : 200); }
    case "bank_tx": { // 1 giao dịch SePay (đã kiểm chữ ký ở Vercel) → khớp mã đơn DHxxxx, đủ tiền thì đơn thành "đã trả"
      const { data, error } = await sb.rpc("apply_bank_tx", { p: b.tx });
      return J(error ? { error: error.message } : data, error ? 500 : 200);
    }
    case "pending_cut": { // các đôi thật đã có ảnh nhưng chưa tách nền ảnh bìa
      const { data, error } = await sb.from("products").select("code, images").is("cutout", null).eq("is_sample", false).neq("images", "{}").order("updated_at", { ascending: false }).limit(50);
      if (error) return J({ error: error.message }, 500);
      return J({ items: (data ?? []).filter((p) => p.images?.length).map((p) => ({ code: p.code, cover: p.images[0] })) });
    }
    case "set_cutout": { // chỉ ghi nếu ảnh bìa chưa bị đổi trong lúc tách
      const { data: p } = await sb.from("products").select("images").eq("code", b.code).maybeSingle();
      if (!p || p.images?.[0] !== b.cover) return J({ ok: false, error: "cover_changed" });
      const { error } = await sb.from("products").update({ cutout: b.url, updated_at: new Date().toISOString() }).eq("code", b.code);
      return J({ ok: !error, error: error?.message });
    }
    case "chat": { // ghi nhận nhóm, trả về đã được duyệt chưa
      const { data: c } = await sb.from("tg_chats").select("approved").eq("chat_id", b.chat_id).maybeSingle();
      await sb.from("tg_chats").upsert({ chat_id: b.chat_id, title: b.title, last_seen: new Date().toISOString(), ...(c ? {} : { approved: false }) });
      return J({ approved: !!c?.approved, isNew: !c });
    }
    case "photo": {
      const { error } = await sb.from("tg_photos").upsert({ chat_id: b.chat_id, from_id: b.from_id, message_id: b.message_id, file_id: b.file_id, media_group_id: b.media_group_id ?? null }, { onConflict: "chat_id,message_id,file_id", ignoreDuplicates: true });
      return J({ ok: !error, error: error?.message });
    }
    case "product": {
      const { data } = await sb.from("products").select("code, status, images").eq("code", b.code).maybeSingle();
      return J({ product: data });
    }
    case "claim": { // giành ảnh chờ (60 phút) của người gửi cho mã này
      const since = new Date(Date.now() - 60 * 60_000).toISOString();
      let q = sb.from("tg_photos").update({ used_for: b.code }).eq("chat_id", b.chat_id).is("used_for", null).gte("created_at", since);
      q = b.from_id == null ? q.is("from_id", null) : q.eq("from_id", b.from_id);
      const { data, error } = await q.select("id, message_id, file_id");
      return J({ photos: data ?? [], error: error?.message });
    }
    case "mark": { // nhân viên nhắn mã → ghi mốc chia ảnh
      const { error } = await sb.rpc("tg_mark_code", { p_chat: b.chat_id, p_from: b.from_id, p_msg: b.message_id, p_code: b.code, p_group: b.media_group_id ?? null });
      return J({ ok: !error, error: error?.message });
    }
    case "claim_range": { // ảnh nằm giữa mã trước và mã này (dry = chỉ đếm)
      const { data, error } = await sb.rpc("tg_claim_range", { p_chat: b.chat_id, p_from: b.from_id, p_msg: b.message_id, p_code: b.code, p_group: b.media_group_id ?? null, p_dry: !!b.dry });
      return J({ photos: data ?? [], error: error?.message });
    }
    case "claim_after": { // nhắn mã trước: ảnh nằm ngay sau mã, tới trước mã kế tiếp (dry = chỉ đếm)
      const { data, error } = await sb.rpc("tg_claim_after", { p_chat: b.chat_id, p_from: b.from_id, p_msg: b.message_id, p_code: b.code, p_dry: !!b.dry });
      return J({ photos: data ?? [], error: error?.message });
    }
    case "release": {
      await sb.from("tg_photos").update({ used_for: null }).in("id", b.ids);
      return J({ ok: true });
    }
    case "store": { // 1 ảnh webp (base64) → kho ảnh, trả link
      const bytes = Uint8Array.from(atob(b.data), (c) => c.charCodeAt(0));
      if (bytes.length > 5 * 1024 * 1024) return J({ error: "too_big" }, 400);
      const path = `${b.code}/${b.n}-${b.stamp}.webp`;
      const { error } = await sb.storage.from("products").upload(path, bytes, { contentType: "image/webp", cacheControl: "31536000" });
      if (error) return J({ error: error.message }, 500);
      return J({ url: sb.storage.from("products").getPublicUrl(path).data.publicUrl });
    }
    case "finish": { // gắn ảnh vào giày (thay ảnh cũ), giày đang ẩn chờ ảnh thì hiện lên
      if (b.file_ids) { const { data, error } = await sb.rpc("tg_finish", { p_code: b.code, p_urls: b.urls, p_file_ids: b.file_ids }); return J(error ? { error: error.message } : data, error ? 500 : 200); }
      const { data: p } = await sb.from("products").select("status, images").eq("code", b.code).maybeSingle();
      if (!p) return J({ error: "no_product" }, 404);
      const show = p.status === "hidden" && (!p.images || p.images.length === 0);
      const { error } = await sb.from("products").update({ images: b.urls, cutout: null, ...(show ? { status: "available" } : {}), updated_at: new Date().toISOString() }).eq("code", b.code);
      return J({ ok: !error, error: error?.message, shown: show, hidden: p.status === "hidden" && !show });
    }
  }
  return J({ error: "unknown_action" }, 400);
});
