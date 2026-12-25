/**
 * Đăng bài lên Instagram qua API chính thức của Meta (Content Publishing API).
 *
 * Khóa đặt trong Vercel → Settings → Environment Variables (không để trong code):
 *   IG_TOKEN_MEN   (+ IG_ID_MEN)   → @giaycurich.sg (giày nam)
 *   IG_TOKEN_WOMEN (+ IG_ID_WOMEN) → @giaycuxinh.sg (giày nữ)
 *   IG_ID_* không bắt buộc với token "IGA…" (web tự hỏi Instagram ID của tài khoản); token "EAA…" thì bắt buộc.
 *   IG_TOKEN (không bắt buộc)    → dùng chung cho cả 2 trang nếu 1 token quản lý được cả 2
 *   IG_PUBLIC_ORIGIN (không bắt buộc) → tên miền công khai của web, vd. https://giaycurich.com
 *
 * Token bắt đầu bằng "IGA" (đăng nhập bằng Instagram) gọi graph.instagram.com,
 * còn lại (EAA…, đăng nhập qua Facebook Page) gọi graph.facebook.com.
 */
import { createClient } from "@supabase/supabase-js";
import { supabaseConfig } from "@/config/supabase";

export type IgAccount = "men" | "women";
export const IG_HANDLE: Record<IgAccount, string> = { men: "giaycurich.sg", women: "giaycuxinh.sg" };

const VERSION = () => process.env.IG_API_VERSION || "v24.0";

export function igConfig(acc: IgAccount) {
  // ID tài khoản Instagram (không phải bí mật): @giaycurich.sg và @giaycuxinh.sg
  const id = (acc === "men" ? process.env.IG_ID_MEN || "17841448796260379" : process.env.IG_ID_WOMEN || "17841455082444929");
  const token = (acc === "men" ? process.env.IG_TOKEN_MEN : process.env.IG_TOKEN_WOMEN) || process.env.IG_TOKEN || "";
  const host = token.startsWith("IGA") ? "graph.instagram.com" : "graph.facebook.com";
  return { id, token, host, ok: !!token && (!!id || host === "graph.instagram.com") };
}

export function igMissing(acc: IgAccount): string[] {
  const c = igConfig(acc);
  const up = acc === "men" ? "MEN" : "WOMEN";
  return [!c.token && `IG_TOKEN_${up}`, !!c.token && !c.ok && `IG_ID_${up}`].filter(Boolean) as string[];
}

const idCache: Partial<Record<IgAccount, string>> = {};
/** ID tài khoản Instagram để đăng bài: lấy từ biến môi trường, hoặc hỏi Instagram (token đăng nhập bằng Instagram). */
async function igId(acc: IgAccount): Promise<string> {
  const c = igConfig(acc);
  if (c.id) return c.id;
  if (idCache[acc]) return idCache[acc]!;
  const me = await graph<{ user_id?: string | number; id?: string }>(acc, "GET", "me", { fields: "user_id,username" });
  const id = String(me.user_id ?? me.id ?? "");
  if (!id) throw new Error("Không lấy được ID tài khoản Instagram từ token");
  idCache[acc] = id;
  return id;
}

type GraphErr = { error?: { message?: string; error_user_msg?: string; code?: number } };

async function graph<T>(acc: IgAccount, method: "GET" | "POST" | "DELETE", path: string, params: Record<string, string> = {}): Promise<T> {
  const c = igConfig(acc);
  if (!c.ok) throw new Error(`Chưa cài khóa Instagram: ${igMissing(acc).join(", ")}`);
  const url = new URL(`https://${c.host}/${VERSION()}/${path}`);
  const body = new URLSearchParams({ ...params, access_token: c.token });
  const res = method !== "POST"
    ? await fetch(`${url}?${body}`, { method, cache: "no-store" })
    : await fetch(url, { method: "POST", body, cache: "no-store" });
  const json = (await res.json().catch(() => ({}))) as T & GraphErr;
  if (!res.ok || json.error) {
    const e = json.error;
    throw new Error(e?.error_user_msg || e?.message || `Instagram trả lỗi ${res.status}`);
  }
  return json;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Chờ Instagram tải xong ảnh vào container (thường vài giây). */
async function waitReady(acc: IgAccount, container: string, maxMs = 40000) {
  const until = Date.now() + maxMs;
  for (let wait = 1500; ; wait = Math.min(wait + 1000, 4000)) {
    const r = await graph<{ status_code?: string; status?: string }>(acc, "GET", container, { fields: "status_code,status" });
    if (r.status_code === "FINISHED" || r.status_code === "PUBLISHED") return;
    if (r.status_code === "ERROR" || r.status_code === "EXPIRED") throw new Error(`Instagram không xử lý được ảnh (${r.status || r.status_code})`);
    if (Date.now() > until) throw new Error("Instagram xử lý ảnh quá lâu, thử đăng lại sau");
    await sleep(wait);
  }
}

/** Đăng 1 bài: 1 ảnh = bài thường, 2–10 ảnh = carousel. Trả về id bài và link. */
export async function publishPost(acc: IgAccount, imageUrls: string[], caption: string) {
  const urls = imageUrls.slice(0, 10);
  if (!urls.length) throw new Error("Đôi này chưa có ảnh");
  const me = await igId(acc);
  let creation: string;
  if (urls.length === 1) {
    creation = (await graph<{ id: string }>(acc, "POST", `${me}/media`, { image_url: urls[0], caption })).id;
  } else {
    const children = await Promise.all(urls.map((u) => graph<{ id: string }>(acc, "POST", `${me}/media`, { image_url: u, is_carousel_item: "true" }).then((r) => r.id)));
    await Promise.all(children.map((c) => waitReady(acc, c)));
    creation = (await graph<{ id: string }>(acc, "POST", `${me}/media`, { media_type: "CAROUSEL", children: children.join(","), caption })).id;
  }
  await waitReady(acc, creation);
  const { id } = await graph<{ id: string }>(acc, "POST", `${me}/media_publish`, { creation_id: creation });
  const info = await graph<{ permalink?: string }>(acc, "GET", id, { fields: "permalink" }).catch(() => ({ permalink: undefined }));
  return { mediaId: id, permalink: info.permalink ?? null };
}

/** Bình luận dưới 1 bài đã đăng, trả về id bình luận. Token cần quyền instagram_business_manage_comments. */
export async function addComment(acc: IgAccount, mediaId: string, message: string) {
  return (await graph<{ id: string }>(acc, "POST", `${mediaId}/comments`, { message })).id;
}
export const deleteComment = (acc: IgAccount, commentId: string) => graph<{ success?: boolean }>(acc, "DELETE", commentId);

/** Tên trang + số bài đã đăng qua API trong 24 giờ qua. */
export async function accountInfo(acc: IgAccount) {
  const me = await igId(acc);
  const [u, q] = await Promise.all([
    graph<{ username?: string }>(acc, "GET", me, { fields: "username" }),
    graph<{ data?: { quota_usage?: number; config?: { quota_total?: number } }[] }>(acc, "GET", `${me}/content_publishing_limit`, { fields: "quota_usage,config" }).catch(() => ({ data: [] })),
  ]);
  const d = q.data?.[0];
  return { username: u.username ?? null, used: d?.quota_usage ?? null, total: d?.config?.quota_total ?? 50 };
}

/** Link công khai Instagram dùng để tải ảnh: qua /api/ig/img để đổi sang JPEG (Instagram chỉ nhận JPEG). */
const PREFIX = "/storage/v1/object/public/products/";
export function storagePath(url: string): string | null {
  const i = url.indexOf(PREFIX);
  if (!url.startsWith(supabaseConfig.url) || i < 0) return null;
  const p = decodeURIComponent(url.slice(i + PREFIX.length).split("?")[0]);
  return /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(p) ? p : null;
}

export function publicOrigin(req: Request) {
  const env = process.env.IG_PUBLIC_ORIGIN || process.env.NEXT_PUBLIC_SITE_URL || "";
  return /^https:\/\//.test(env) ? env.replace(/\/$/, "") : new URL(req.url).origin;
}

/** Supabase với quyền của người đang đăng nhập /admin (RLS quyết định được làm gì). */
export function userDb(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  return createClient(supabaseConfig.url, supabaseConfig.key, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
}
