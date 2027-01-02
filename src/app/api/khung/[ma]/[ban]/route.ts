/**
 * Ảnh khung của 1 đôi chưa đưa vào hàng chờ Instagram, cho app "Menu ảnh giày" trên máy tiệm.
 * [ban] = mã phiên bản do hàm Supabase anh_khung trả về; tên, size, ảnh đầu hay khung đổi thì mã này đổi theo.
 * Chỉ nhận đúng mã phiên bản hiện tại, nên mỗi ảnh chỉ phải vẽ 1 lần rồi lưu ở bộ nhớ đệm.
 */
import { supabaseConfig } from "@/config/supabase";
import { veKhung, type KhungRow } from "@/lib/server/khung";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET(_req: Request, { params }: { params: Promise<{ ma: string; ban: string }> }) {
  const { ma, ban } = await params;
  if (!/^[A-Za-z0-9._-]{1,40}$/.test(ma) || !/^[0-9a-f]{32}$/.test(ban)) return new Response("not found", { status: 404 });
  try {
    const r = await fetch(`${supabaseConfig.url}/rest/v1/rpc/khung_cua_doi?${new URLSearchParams({ ma, ban })}`, { headers: { apikey: supabaseConfig.key }, cache: "no-store" });
    if (!r.ok) throw new Error(`khung_cua_doi ${r.status}`);
    const [p] = (await r.json()) as KhungRow[];
    if (!p) return new Response("not found", { status: 404 });
    const jpg = await veKhung(p);
    return new Response(new Uint8Array(jpg), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=86400, s-maxage=31536000" } });
  } catch (e) {
    console.error("[khung]", ma, (e as Error).message);
    return new Response("image failed", { status: 502 });
  }
}
