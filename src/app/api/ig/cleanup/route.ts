/**
 * Dọn bài đã đăng quá 2 ngày: xóa file ảnh có khung và caption đã lưu. /admin → Instagram tự gọi khi mở.
 * Giữ lại 1 dòng nhỏ (mã giày, link bài) vì "Chờ duyệt" cần biết đôi nào đã đăng, và "Chờ set SOLD" cần link bài.
 * App ở máy tiệm và nút copy ảnh khung tự ghép lại khung khi file không còn.
 */
import { requireStaff } from "@/lib/server/sb-admin";
import { userDb } from "@/lib/server/instagram";
import { KEEP_POSTED_MS } from "@/lib/ig-keep";

export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!(await requireStaff(req))) return Response.json({ error: "forbidden" }, { status: 403 });
  // bản xem trước dùng chung dữ liệu với web thật → không xóa gì
  if (process.env.VERCEL_ENV !== "production") return Response.json({ cleaned: 0, skipped: true });
  const db = userDb(req);
  const { data, error } = await db.from("ig_posts").select("id, product_code, cover").eq("status", "posted").not("cover", "is", null)
    .lt("posted_at", new Date(Date.now() - KEEP_POSTED_MS).toISOString()).limit(100);
  if (error) return Response.json({ error: error.message }, { status: 500 });
  const rows = data.filter((x) => (x.cover as string).startsWith(`${x.product_code}/`));
  if (!rows.length) return Response.json({ cleaned: 0 });
  // xóa file trước: lỗi giữa chừng thì lần sau làm lại được, không để sót file
  const { error: e1 } = await db.storage.from("products").remove(rows.map((x) => x.cover as string));
  if (e1) return Response.json({ error: e1.message }, { status: 500 });
  const { error: e2 } = await db.from("ig_posts").update({ cover: null, caption: "" }).in("id", rows.map((x) => x.id));
  if (e2) return Response.json({ error: e2.message }, { status: 500 });
  return Response.json({ cleaned: rows.length });
}
