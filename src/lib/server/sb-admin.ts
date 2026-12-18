/**
 * Máy chủ web (Vercel) làm việc cần quyền cao qua Edge Function "tg-bot" của Supabase,
 * kèm mật khẩu bot GCR_BOT_SECRET (biến môi trường trên Vercel; Supabase chỉ giữ mã băm).
 * Không cần khóa bí mật Supabase trên Vercel.
 */
import { createClient } from "@supabase/supabase-js";
import { supabaseConfig } from "@/config/supabase";

export const botSecret = () => process.env.GCR_BOT_SECRET || "";

export async function botDb<T = Record<string, unknown>>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`${supabaseConfig.url}/functions/v1/tg-bot`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-gcr-secret": botSecret(), apikey: supabaseConfig.key },
    body: JSON.stringify({ action, ...body }), cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error || `tg-bot ${res.status}`);
  return json;
}

/** Người gọi là nhân viên/chủ shop đã đăng nhập /admin. */
export async function requireStaff(req: Request): Promise<boolean> {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const sb = createClient(supabaseConfig.url, supabaseConfig.key, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
  const { data: u, error } = await sb.auth.getUser(token);
  if (error || !u.user) return false;
  const { data: s } = await sb.from("staff").select("role").eq("user_id", u.user.id).maybeSingle();
  return !!s?.role;
}

/** Kiểm tra người gọi là chủ shop (dựa vào token đăng nhập /admin gửi kèm; RLS chỉ cho nhân viên đọc bảng staff). */
export async function requireOwner(req: Request): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return { ok: false, status: 401, error: "not_logged_in" };
  const sb = createClient(supabaseConfig.url, supabaseConfig.key, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
  const { data: u, error } = await sb.auth.getUser(token);
  if (error || !u.user) return { ok: false, status: 401, error: "not_logged_in" };
  const { data: s } = await sb.from("staff").select("role").eq("user_id", u.user.id).maybeSingle();
  if (s?.role !== "owner") return { ok: false, status: 403, error: "not_owner" };
  return { ok: true };
}
