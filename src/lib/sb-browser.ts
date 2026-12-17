"use client";
/** Supabase cho trang quản trị (chạy trên trình duyệt, đăng nhập bằng email + mật khẩu). Quyền xem đơn do RLS trong cơ sở dữ liệu quyết định. */
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseConfig } from "@/config/supabase";

let client: SupabaseClient | null = null;
export function sb() {
  if (!client) client = createBrowserClient(supabaseConfig.url, supabaseConfig.key);
  return client;
}
export const publicImageUrl = (path: string) => `${supabaseConfig.url}/storage/v1/object/public/products/${path}`;
