/**
 * Instagram tải ảnh từ link này khi đăng bài. Lấy ảnh giày trong kho ảnh Supabase (bucket "products"),
 * đổi sang JPEG (Instagram không nhận WebP) và đưa về tỷ lệ Instagram cho phép (dọc 4:5 đến ngang 1.91:1).
 * Chỉ đọc được ảnh trong kho ảnh giày, không dùng làm proxy cho link khác.
 */
import { supabaseConfig } from "@/config/supabase";
import { toIgJpeg } from "@/lib/server/ig-image";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET(req: Request) {
  const p = new URL(req.url).searchParams.get("p") || "";
  if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(p)) return new Response("bad path", { status: 400 });
  try {
    const src = await fetch(`${supabaseConfig.url}/storage/v1/object/public/products/${p}`, { cache: "no-store" });
    if (!src.ok) return new Response("not found", { status: 404 });
    const out = await toIgJpeg(Buffer.from(await src.arrayBuffer()));
    return new Response(new Uint8Array(out), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=86400" } });
  } catch {
    return new Response("image failed", { status: 502 });
  }
}
