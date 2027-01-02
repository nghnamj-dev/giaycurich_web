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

type GraphErr = { error?: { message?: string; error_user_msg?: string; code?: number; error_subcode?: number } };

const HOUR = 3_600_000;
/** Lỗi Instagram trả về, kèm mã lỗi để biết nên thử lại, dừng cả lô, hay sửa bài. */
export class IgError extends Error {
  constructor(message: string, readonly code = 0, readonly subcode = 0) { super(message); }
  /** Ảnh chưa xử lý xong: chờ chút rồi đăng lại là được. */
  get notReady() { return this.code === 9007 || this.subcode === 2207027; }
  /** Đang bị giới hạn: nên ngưng bao lâu (ms). 0 = không phải lỗi giới hạn. */
  get limitedMs() {
    if (this.subcode === 2207051 || this.subcode === 2207042 || this.code === 9) return 24 * HOUR;
    return [4, 17, 32, 613].includes(this.code) ? HOUR : 0;
  }
  /** Câu báo lỗi cho người dùng /admin, có mã lỗi ở cuối. */
  get vi() {
    const tag = this.code ? ` (mã ${this.code}${this.subcode ? `/${this.subcode}` : ""})` : "";
    if (this.subcode === 2207051) return `Instagram chặn vì nghi bài giống spam. Nghỉ 24 giờ, rồi đổi caption và đăng thưa hơn${tag}`;
    if (this.subcode === 2207042 || this.code === 9) return `Trang đã đăng đủ số bài Instagram cho phép trong 24 giờ, mai đăng tiếp${tag}`;
    if (this.limitedMs) return `Instagram đang giới hạn vì web gọi quá nhiều, nghỉ ít nhất 1 giờ rồi đăng lại${tag}`;
    if (this.notReady) return `Instagram chưa xử lý xong ảnh, đã thử 3 lần. Vài phút nữa đăng lại${tag}`;
    if (this.code === 190) return `Khóa kết nối Instagram đã hết hạn, cần lấy token mới${tag}`;
    return `${this.message}${tag}`;
  }
}

async function graph<T>(acc: IgAccount, method: "GET" | "POST", path: string, params: Record<string, string> = {}): Promise<T> {
  const c = igConfig(acc);
  if (!c.ok) throw new Error(`Chưa cài khóa Instagram: ${igMissing(acc).join(", ")}`);
  const url = new URL(`https://${c.host}/${VERSION()}/${path}`);
  const body = new URLSearchParams({ ...params, access_token: c.token });
  const res = method === "GET"
    ? await fetch(`${url}?${body}`, { cache: "no-store" })
    : await fetch(url, { method: "POST", body, cache: "no-store" });
  const json = (await res.json().catch(() => ({}))) as T & GraphErr;
  if (!res.ok || json.error) {
    const e = json.error;
    throw new IgError(e?.error_user_msg || e?.message || `Instagram trả lỗi ${res.status}`, e?.code, e?.error_subcode);
  }
  return json;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Container = { status_code?: string; status?: string };
const containerStatus = (acc: IgAccount, id: string) => graph<Container>(acc, "GET", id, { fields: "status_code,status" });

/** Chờ Instagram xử lý xong. Mỗi lần hỏi là 1 lượt gọi (có giới hạn) nên đợi trước rồi mới hỏi, càng về sau hỏi càng thưa. */
async function waitReady(acc: IgAccount, container: string, maxMs = 35000) {
  const until = Date.now() + maxMs;
  for (let wait = 3000; ; wait = Math.min(wait * 1.6, 10000)) {
    await sleep(wait);
    const r = await containerStatus(acc, container);
    if (r.status_code === "FINISHED" || r.status_code === "PUBLISHED") return;
    if (r.status_code === "ERROR" || r.status_code === "EXPIRED") throw new Error(`Instagram không xử lý được ảnh (${r.status || r.status_code})`);
    if (Date.now() > until) throw new Error("Instagram xử lý ảnh quá lâu, thử đăng lại sau");
  }
}

/** Bài nháp này đã lên trang chưa. Không còn bài nháp (hết hạn, mã 100) nghĩa là chưa lên; lỗi khác thì báo ra, không đoán. */
export async function isPublished(acc: IgAccount, container: string) {
  try { return (await containerStatus(acc, container)).status_code === "PUBLISHED"; }
  catch (e) { if (e instanceof IgError && e.code === 100) return false; throw e; }
}

/** Các bài mới nhất có đúng caption này, để tìm lại link của bài đã lên mà web chưa ghi nhận. */
export async function recentByCaption(acc: IgAccount, caption: string) {
  const r = await graph<{ data?: { id: string; caption?: string; permalink?: string }[] }>(acc, "GET", `${await igId(acc)}/media`, { fields: "id,caption,permalink", limit: "50" });
  return (r.data ?? []).filter((m) => (m.caption ?? "").trim() === caption.trim());
}

/**
 * Đăng 1 bài: 1 ảnh = bài thường, 2–10 ảnh = carousel. Trả về id bài và link.
 * onContainer: lưu mã bài nháp trước khi bấm đăng (lưu không được thì không đăng).
 * mediaId = null: bài đã lên nhưng Instagram báo lỗi nên chưa biết id.
 */
export async function publishPost(acc: IgAccount, imageUrls: string[], caption: string, onContainer: (id: string) => Promise<void>): Promise<{ mediaId: string | null; permalink: string | null }> {
  const urls = imageUrls.slice(0, 10);
  if (!urls.length) throw new Error("Đôi này chưa có ảnh");
  const me = await igId(acc);
  let creation: string;
  if (urls.length === 1) {
    creation = (await graph<{ id: string }>(acc, "POST", `${me}/media`, { image_url: urls[0], caption })).id;
  } else {
    const children = await Promise.all(urls.map((u) => graph<{ id: string }>(acc, "POST", `${me}/media`, { image_url: u, is_carousel_item: "true" }).then((r) => r.id)));
    const join = () => graph<{ id: string }>(acc, "POST", `${me}/media`, { media_type: "CAROUSEL", children: children.join(","), caption });
    await sleep(4000);
    // thường ảnh đã xong nên ghép luôn, chỉ hỏi từng ảnh khi Instagram không cho ghép
    creation = (await join().catch(async (e) => {
      if (e instanceof IgError && (e.limitedMs || e.code === 190)) throw e;
      await Promise.all(children.map((c) => waitReady(acc, c, 20000)));
      return join();
    })).id;
  }
  await waitReady(acc, creation);
  await onContainer(creation);
  let id: string;
  for (let n = 1; ; n++) {
    try { id = (await graph<{ id: string }>(acc, "POST", `${me}/media_publish`, { creation_id: creation })).id; break; }
    catch (e) {
      // có khi Instagram báo lỗi mà bài vẫn lên: hỏi lại trước khi coi là lỗi hoặc thử lại
      if (await isPublished(acc, creation).catch(() => false)) return { mediaId: null, permalink: null };
      if (!(e instanceof IgError && e.notReady) || n >= 3) throw e;
      await sleep(10000);
    }
  }
  const info = await graph<{ permalink?: string }>(acc, "GET", id, { fields: "permalink" }).catch(() => ({ permalink: undefined }));
  return { mediaId: id, permalink: info.permalink ?? null };
}

/**
 * Đọc caption hiện tại của các bài đã đăng (lấy theo danh sách bài mới nhất của trang, 100 bài mỗi lần gọi).
 * gone = bài không còn trên trang: danh sách đã đi qua ngày đăng của bài mà không thấy bài.
 */
export async function readCaptions(acc: IgAccount, want: { mediaId: string; postedAt: string }[]) {
  const captions = new Map<string, string>();
  const me = await igId(acc);
  const missing = () => want.filter((w) => !captions.has(w.mediaId));
  let after = "", oldest = Infinity;
  for (let page = 0; page < 20 && missing().length; page++) {
    const r = await graph<{ data?: { id: string; caption?: string; timestamp?: string }[]; paging?: { cursors?: { after?: string }; next?: string } }>(
      acc, "GET", `${me}/media`, { fields: "id,caption,timestamp", limit: "100", ...(after ? { after } : {}) });
    const list = r.data ?? [];
    if (!list.length) break;
    for (const m of list) captions.set(m.id, m.caption ?? "");
    oldest = Math.min(oldest, Date.parse(list[list.length - 1].timestamp ?? "") || oldest);
    after = r.paging?.next ? r.paging.cursors?.after ?? "" : "";
    if (!after || missing().every((w) => oldest < Date.parse(w.postedAt) - DAY)) break;
  }
  const gone = missing().filter((w) => oldest < Date.parse(w.postedAt) - DAY).map((w) => w.mediaId);
  return { captions, gone };
}
const DAY = 86_400_000;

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
