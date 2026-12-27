/**
 * Đăng 1 bài trong hàng chờ (bảng ig_posts) lên Instagram.
 * Trang /admin gọi lần lượt từng bài: POST { id }. Chỉ chủ shop đăng được (nhân viên soạn bài, chủ shop duyệt).
 */
import { requireOwner } from "@/lib/server/sb-admin";
import { publicOrigin, publishPost, storagePath, userDb, type IgAccount } from "@/lib/server/instagram";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: Request) {
  const who = await requireOwner(req);
  if (!who.ok) return Response.json({ error: who.status === 403 ? "Chỉ chủ shop mới duyệt đăng bài được" : "Phiên đăng nhập đã hết, đăng nhập lại" }, { status: who.status });
  const body = (await req.json().catch(() => null)) as { id?: number } | null;
  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0) return Response.json({ error: "bad_request" }, { status: 400 });
  const db = userDb(req);

  // giữ chỗ: chỉ bài đang chờ hoặc bị lỗi mới được đăng (tránh bấm 2 lần thành 2 bài)
  const { data: claimed, error: e1 } = await db.from("ig_posts").update({ status: "posting", error: null })
    .eq("id", id).in("status", ["queued", "failed"]).select("id, product_code, account, caption, cover, frame").maybeSingle();
  if (e1) return Response.json({ error: e1.message }, { status: 500 });
  if (!claimed) return Response.json({ error: "Bài này đã đăng hoặc đang được đăng" }, { status: 409 });

  const fail = async (msg: string) => {
    await db.from("ig_posts").update({ status: "failed", error: msg.slice(0, 500) }).eq("id", id);
    return Response.json({ error: msg }, { status: 502 });
  };

  const { data: prod } = await db.from("products").select("images, status").eq("code", claimed.product_code).maybeSingle();
  if (prod?.status === "sold") return fail("Đôi này đã bán, không đăng nữa");
  const images = (prod?.images as string[] | undefined) ?? [];
  const paths = images.map(storagePath);
  if (!images.length) return fail("Đôi này chưa có ảnh");
  if (paths.some((p) => !p)) return fail("Có ảnh không nằm trong kho ảnh của web (ảnh mẫu?), không đăng được");

  // ảnh có khung đứng đầu, rồi tới ảnh bìa không khung và các ảnh chi tiết
  const cover = claimed.cover as string | null;
  if (cover && !cover.startsWith(`${claimed.product_code}/`)) return fail("Ảnh có khung không đúng của đôi này, mở bài ra lưu lại khung");

  // ảnh có khung phải được ghép từ đúng ảnh đầu hiện tại; ảnh vừa đổi thì không đăng khung cũ (có thể là đôi khác)
  const frame = claimed.frame as { slot?: string | null; photo?: string } | null;
  if (frame?.slot && (!cover || frame.photo !== images[0])) return fail("Ảnh đầu của đôi này vừa đổi, bấm Tải lại rồi đăng lại để web ghép khung theo ảnh mới");

  const origin = publicOrigin(req);
  const urls = [...(cover ? [cover] : []), ...(paths as string[])].slice(0, 10).map((p) => `${origin}/api/ig/img?p=${encodeURIComponent(p)}`);
  try {
    const r = await publishPost(claimed.account as IgAccount, urls, claimed.caption);
    await db.from("ig_posts").update({ status: "posted", media_id: r.mediaId, permalink: r.permalink, posted_at: new Date().toISOString(), error: null }).eq("id", id);
    return Response.json({ ok: true, ...r });
  } catch (e) {
    return fail((e as Error).message);
  }
}
