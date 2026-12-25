/**
 * Ô "Chờ set SOLD" (/admin → Đơn hàng): chủ shop bấm duyệt thì web bình luận SOLD dưới bài Instagram của đôi đó.
 * POST { id, action: "comment" } = bình luận SOLD · { id, action: "remove" } = gỡ bình luận khi đôi mở bán lại.
 * (Instagram không cho phần mềm sửa caption bài đã đăng, nên caption phải sửa tay trên Instagram.)
 */
import { requireOwner } from "@/lib/server/sb-admin";
import { addComment, deleteComment, userDb, type IgAccount } from "@/lib/server/instagram";

export const runtime = "nodejs";
export const maxDuration = 30;

const COMMENT = "SOLD";
const BUSY = "posting"; // giữ chỗ trong lúc đang bình luận, để bấm 2 lần không thành 2 bình luận

export async function POST(req: Request) {
  const own = await requireOwner(req);
  if (!own.ok) return Response.json({ error: own.error }, { status: own.status });
  const b = (await req.json().catch(() => null)) as { id?: number; action?: string } | null;
  const id = Number(b?.id);
  if (!Number.isInteger(id) || id <= 0 || !["comment", "remove"].includes(b?.action ?? "")) return Response.json({ error: "bad_request" }, { status: 400 });
  const db = userDb(req);

  const { data: post, error } = await db.from("ig_posts").select("product_code, account, media_id, sold_comment_id").eq("id", id).eq("status", "posted").maybeSingle();
  if (error) return Response.json({ error: error.message }, { status: 500 });
  if (!post) return Response.json({ error: "Không thấy bài này" }, { status: 404 });
  const acc = post.account as IgAccount;

  if (b!.action === "remove") {
    if (!post.sold_comment_id) return Response.json({ ok: true });
    try { if (post.sold_comment_id !== BUSY) await deleteComment(acc, post.sold_comment_id); }
    catch (e) { return Response.json({ error: `Chưa gỡ được bình luận: ${(e as Error).message}` }, { status: 502 }); }
    const { error: e2 } = await db.from("ig_posts").update({ sold_comment_id: null }).eq("id", id);
    return e2 ? Response.json({ error: e2.message }, { status: 500 }) : Response.json({ ok: true });
  }

  const { data: prod } = await db.from("products").select("status").eq("code", post.product_code).maybeSingle();
  if (prod?.status !== "sold") return Response.json({ error: "Đôi này không còn ở trạng thái đã bán" }, { status: 409 });
  if (!post.media_id) return Response.json({ error: "Web không có mã của bài này" }, { status: 400 });
  const { data: claimed, error: e1 } = await db.from("ig_posts").update({ sold_comment_id: BUSY }).eq("id", id).is("sold_comment_id", null).select("id");
  if (e1) return Response.json({ error: e1.message }, { status: 500 });
  if (!claimed?.length) return Response.json({ error: "Bài này đã bình luận SOLD rồi" }, { status: 409 });
  try {
    const commentId = await addComment(acc, post.media_id, COMMENT);
    const { error: e2 } = await db.from("ig_posts").update({ sold_comment_id: commentId }).eq("id", id);
    if (e2) console.error("[ig sold] lưu id bình luận", id, e2.message);
    return Response.json({ ok: true });
  } catch (e) {
    await db.from("ig_posts").update({ sold_comment_id: null }).eq("id", id);
    return Response.json({ error: `Instagram chưa cho bình luận: ${(e as Error).message}` }, { status: 502 });
  }
}
