/**
 * Đăng 1 bài trong hàng chờ (bảng ig_posts) lên Instagram.
 * Trang /admin gọi lần lượt từng bài: POST { id }. Chỉ chủ shop đăng được (nhân viên soạn bài, chủ shop duyệt).
 */
import { requireOwner } from "@/lib/server/sb-admin";
import { IgError, isPublished, publicOrigin, publishPost, recentByCaption, storagePath, userDb, type IgAccount } from "@/lib/server/instagram";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: Request) {
  const who = await requireOwner(req);
  if (!who.ok) return Response.json({ error: who.status === 403 ? "Chỉ chủ shop mới duyệt đăng bài được" : "Phiên đăng nhập đã hết, đăng nhập lại" }, { status: who.status });
  const body = (await req.json().catch(() => null)) as { id?: number } | null;
  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0) return Response.json({ error: "bad_request" }, { status: 400 });
  const db = userDb(req);

  // trang đang bị Instagram giới hạn thì không gọi nữa, gọi thêm chỉ bị chặn lâu hơn
  const { data: want, error: e0 } = await db.from("ig_posts").select("account").eq("id", id).maybeSingle();
  if (e0) return Response.json({ error: e0.message }, { status: 500 });
  if (!want) return Response.json({ error: "Bài này không còn trong hàng chờ" }, { status: 404 });
  const { data: lock, error: e2 } = await db.from("ig_posts").select("limited_until").eq("account", want.account).gt("limited_until", new Date().toISOString())
    .order("limited_until", { ascending: false }).limit(1).maybeSingle();
  if (e2) return Response.json({ error: e2.message }, { status: 500 });
  if (lock) return Response.json({ error: "Instagram đang giới hạn trang này, chưa đăng được", limited: true }, { status: 429 });

  // giữ chỗ: chỉ bài đang chờ hoặc bị lỗi mới được đăng (tránh bấm 2 lần thành 2 bài)
  const { data: claimed, error: e1 } = await db.from("ig_posts").update({ status: "posting", error: null })
    .eq("id", id).in("status", ["queued", "failed"]).select("id, product_code, account, caption, cover, frame, container_id").maybeSingle();
  if (e1) return Response.json({ error: e1.message }, { status: 500 });
  if (!claimed) return Response.json({ error: "Bài này đã đăng hoặc đang được đăng" }, { status: 409 });

  const fail = async (msg: string) => {
    await db.from("ig_posts").update({ status: "failed", error: msg.slice(0, 500) }).eq("id", id);
    return Response.json({ error: msg }, { status: 502 });
  };

  const failIg = async (e: unknown) => {
    if (!(e instanceof IgError)) return fail((e as Error).message);
    if (!e.limitedMs) return fail(e.vi);
    await db.from("ig_posts").update({ status: "failed", error: e.vi.slice(0, 500), limited_until: new Date(Date.now() + e.limitedMs).toISOString() }).eq("id", id);
    return Response.json({ error: e.vi, limited: true }, { status: 429 });
  };
  const acc = claimed.account as IgAccount;
  const markPosted = async (mediaId: string | null, permalink: string | null) => {
    if (!mediaId) {
      // bài đã lên nhưng chưa biết link: chỉ nhận khi có đúng 1 bài trùng caption mà web chưa ghi nhận
      const found = await recentByCaption(acc, claimed.caption).catch(() => []);
      const { data: known } = await db.from("ig_posts").select("media_id").in("media_id", found.map((m) => m.id));
      const free = found.filter((m) => !known?.some((k) => k.media_id === m.id));
      if (known && free.length === 1) { mediaId = free[0].id; permalink = free[0].permalink ?? null; }
    }
    const { error } = await db.from("ig_posts").update({ status: "posted", media_id: mediaId, permalink, posted_at: new Date().toISOString(), error: null, limited_until: null }).eq("id", id);
    if (error) console.error("[ig publish]", id, error.message); // bài kẹt ở "đang đăng"; đăng lại thì container_id cho biết đã lên
    return Response.json({ ok: true, mediaId, permalink });
  };

  // lần trước báo lỗi hoặc bị ngắt giữa chừng: hỏi Instagram bài đó đã lên chưa, để không đăng trùng
  if (claimed.container_id) {
    try { if (await isPublished(acc, claimed.container_id)) return await markPosted(null, null); }
    catch (e) { return failIg(e); }
  }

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
    const r = await publishPost(acc, urls, claimed.caption, async (container) => {
      const { error } = await db.from("ig_posts").update({ container_id: container }).eq("id", id);
      if (error) throw new Error(`Chưa đăng, web không lưu được bài nháp: ${error.message}`);
    });
    return await markPosted(r.mediaId, r.permalink);
  } catch (e) {
    return failIg(e);
  }
}
