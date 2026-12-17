/**
 * Supabase với KHÓA BÍ MẬT — chỉ dùng trong route trên máy chủ (src/app/api/...), không bao giờ import vào trang/khách.
 * Khóa đặt trong Vercel → Settings → Environment Variables → SUPABASE_SECRET_KEY.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { supabaseConfig } from "@/config/supabase";

let client: SupabaseClient | null = null;
export function sbAdmin(): SupabaseClient | null {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) return null;
  if (!client) client = createClient(supabaseConfig.url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

/** Kiểm tra người gọi là chủ shop (dựa vào token đăng nhập /admin gửi kèm). */
export async function requireOwner(req: Request): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const sb = sbAdmin();
  if (!sb) return { ok: false, status: 500, error: "missing_secret_key" };
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return { ok: false, status: 401, error: "not_logged_in" };
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data.user) return { ok: false, status: 401, error: "not_logged_in" };
  const { data: s } = await sb.from("staff").select("role").eq("user_id", data.user.id).maybeSingle();
  if (s?.role !== "owner") return { ok: false, status: 403, error: "not_owner" };
  return { ok: true };
}
