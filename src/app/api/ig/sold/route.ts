/**
 * Ô "Chờ set SOLD" (/admin → Đơn hàng): GET trả về các bài Instagram (đăng từ web) của đôi đã bán mà caption chưa ghi SOLD.
 * Chủ shop tự sửa caption, hoặc bấm đồng ý trong app GCR ở máy tiệm (API Instagram không cho web sửa). Mỗi lần gọi, web đọc lại caption:
 * dòng đầu có chữ SOLD, hoặc bài đã bị xóa, thì ghi sold_caption_at và bài đó không hiện nữa.
 */
import { requireOwner } from "@/lib/server/sb-admin";
import { readCaptions, userDb, type IgAccount } from "@/lib/server/instagram";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** "SOLD", "🔴 sold out", "[SOLD] Mexico 66", chữ kiểu 𝗦𝗢𝗟𝗗… ở dòng đầu tiên có chữ của caption. */
function isSold(caption: string) {
  const first = caption.normalize("NFKC").split("\n").find((l) => /[\p{L}\p{N}]/u.test(l)) ?? "";
  return /(^|[^\p{L}\p{N}])sold($|[^\p{L}\p{N}])/iu.test(first);
}

export async function GET(req: Request) {
  const own = await requireOwner(req);
  if (!own.ok) return Response.json({ error: own.error }, { status: own.status });
  const db = userDb(req);
  const { data, error } = await db.from("ig_posts").select("id, product_code, account, media_id, permalink, posted_at, products!inner(name, status, images)")
    .eq("status", "posted").eq("products.status", "sold").is("sold_caption_at", null).order("posted_at", { ascending: false }).limit(500);
  if (error) return Response.json({ error: error.message }, { status: 500 });
  const posts = data as unknown as { id: number; product_code: string; account: IgAccount; media_id: string | null; permalink: string | null; posted_at: string; products: { name: string; images: string[] } }[];

  const done = new Set<number>(), warn: string[] = [];
  await Promise.all((["men", "women"] as IgAccount[]).map(async (acc) => {
    const mine = posts.filter((p) => p.account === acc && p.media_id);
    if (!mine.length) return;
    try {
      const { captions, gone } = await readCaptions(acc, mine.map((p) => ({ mediaId: p.media_id!, postedAt: p.posted_at })));
      for (const p of mine) if (isSold(captions.get(p.media_id!) ?? "") || gone.includes(p.media_id!)) done.add(p.id);
    } catch (e) { warn.push((e as Error).message); }
  }));
  if (done.size) {
    const { error: e2 } = await db.from("ig_posts").update({ sold_caption_at: new Date().toISOString() }).in("id", [...done]);
    if (e2) console.error("[ig sold]", e2.message); // chưa lưu được thì lần sau đọc lại
  }
  return Response.json({
    posts: posts.filter((p) => !done.has(p.id)).map((p) => ({ id: p.id, code: p.product_code, account: p.account, permalink: p.permalink, name: p.products.name, image: p.products.images[0] ?? null })),
    warn: warn.length ? warn.join("; ") : null,
  });
}
