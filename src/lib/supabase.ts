/** Gọi Supabase qua REST (không cần thư viện). Dùng được cả trên máy chủ lẫn trình duyệt. */
import { supabaseConfig } from "@/config/supabase";

const headers = () => ({ apikey: supabaseConfig.key, Authorization: `Bearer ${supabaseConfig.key}`, "Content-Type": "application/json" });

export async function sbSelect<T>(table: string, query: string): Promise<T[]> {
  const res = await fetch(`${supabaseConfig.url}/rest/v1/${table}?${query}`, { headers: headers(), cache: "no-store" });
  if (!res.ok) throw new Error(`supabase ${table}: ${res.status} ${await res.text()}`);
  return res.json();
}

/** Gọi hàm trong cơ sở dữ liệu. Lỗi trả về dạng Error(message = mã lỗi, vd. "locked"). */
export async function sbRpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${supabaseConfig.url}/rest/v1/rpc/${fn}`, { method: "POST", headers: headers(), body: JSON.stringify(args), cache: "no-store" });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error((body && body.message) || `rpc_${res.status}`);
  return body as T;
}
