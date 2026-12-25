"use client";
/**
 * Ô "Chờ set SOLD": các đôi đã bán mà bài Instagram (đăng từ web) chưa ghi SOLD.
 * Chủ shop duyệt từng đôi → web bình luận SOLD. Caption thì Instagram không cho phần mềm sửa:
 * bấm nút để copy caption mới và mở bài, tự dán vào, rồi bấm "Đã sửa caption" cho đôi đó rời danh sách.
 * Đôi mở bán lại (đơn bị hủy) sau khi đã ghi SOLD cũng hiện ở đây để gỡ.
 */
import { useCallback, useEffect, useState } from "react";
import { sb } from "@/lib/sb-browser";

type Post = { id: number; product_code: string; account: "men" | "women"; caption: string; permalink: string | null; sold_comment_id: string | null; sold_caption_at: string | null };
type Shoe = { code: string; name: string; status: string; images: string[] };
const HANDLE = { men: "@giaycurich.sg", women: "@giaycuxinh.sg" };
const MAX_CAPTION = 2200; // giới hạn của Instagram

export function SoldReview({ tick }: { tick: number }) {
  const [rows, setRows] = useState<{ post: Post; shoe: Shoe }[]>([]);
  const [busy, setBusy] = useState(0);
  const [msg, setMsg] = useState<Record<number, { ok: boolean; text: string }>>({});
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await sb().from("ig_posts").select("id, product_code, account, caption, permalink, sold_comment_id, sold_caption_at, products!inner(code, name, status, images)")
      .eq("status", "posted").in("products.status", ["sold", "available"]).order("posted_at", { ascending: false }).limit(1000);
    if (error) { setErr(`Không tải được danh sách chờ set SOLD: ${error.message}`); return; }
    setErr("");
    setRows((data as unknown as (Post & { products: Shoe })[]).map(({ products, ...post }) => ({ post, shoe: products }))
      .filter(({ post, shoe }) => shoe.status === "sold" ? !post.sold_caption_at : !!(post.sold_comment_id || post.sold_caption_at)));
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- tải dữ liệu từ máy chủ (bất đồng bộ)
    load();
    const id = setInterval(load, 60_000);
    return () => clearInterval(id);
  }, [load, tick]);

  const say = (id: number, ok: boolean, text: string) => setMsg((m) => ({ ...m, [id]: { ok, text } }));

  async function comment(p: Post, action: "comment" | "remove") {
    setBusy(p.id);
    const { data } = await sb().auth.getSession();
    const r = await fetch("/api/ig/sold", { method: "POST", headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}`, "Content-Type": "application/json" }, body: JSON.stringify({ id: p.id, action }) })
      .then((x) => x.json() as Promise<{ ok?: boolean; error?: string }>).catch((e) => ({ ok: false, error: String(e) }));
    if (r.ok) say(p.id, true, ""); else say(p.id, false, r.error ?? "Có lỗi, thử lại nhé");
    await load();
    setBusy(0);
  }
  /** Copy trước rồi mới mở bài, cả hai ngay trong lúc bấm để trình duyệt điện thoại không chặn. */
  function copyOpen(p: Post, caption: string) {
    navigator.clipboard.writeText(caption).then(
      () => say(p.id, true, "Đã copy caption. Trên Instagram: dấu ⋯ → Chỉnh sửa → xóa caption cũ → dán → Xong."),
      () => say(p.id, false, "Chưa copy được, bạn thử bấm lại nhé."));
    if (p.permalink) window.open(p.permalink, "_blank", "noopener");
  }
  async function captionDone(p: Post, done: boolean) {
    const { error } = await sb().from("ig_posts").update({ sold_caption_at: done ? new Date().toISOString() : null }).eq("id", p.id);
    if (error) say(p.id, false, `Chưa lưu được: ${error.message}`); else { setMsg((m) => { const n = { ...m }; delete n[p.id]; return n; }); load(); }
  }

  if (err) return <p className="adm-msg adm-msg--err">{err}</p>;
  if (!rows.length) return null;
  return (
    <section className="adm-card adm-sold">
      <h2>Chờ set SOLD trên Instagram ({rows.length})</h2>
      <div className="adm-plist">
        {rows.map(({ post: p, shoe }) => {
          const sold = shoe.status === "sold", m = msg[p.id];
          return (
            <article key={p.id} className="adm-prod adm-ig-post">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={shoe.images[0]} alt="" loading="lazy" />
              <div>
                <b>{p.product_code}</b> → {HANDLE[p.account]}{" "}
                <span className={`adm-tag ${sold ? "adm-tag--red" : ""}`}>{sold ? "đã bán" : "mở bán lại, cần gỡ SOLD"}</span>
                <p>{shoe.name}</p>
                {sold && p.sold_comment_id && <small>✅ Đã bình luận SOLD, còn sửa caption</small>}
                {m?.text && <small className={m.ok ? "" : "adm-ig-err"}>{m.text}</small>}
              </div>
              <div className="adm-prod__act">
                {sold
                  ? !p.sold_comment_id && <button className="adm-btn" disabled={!!busy} onClick={() => comment(p, "comment")}>{busy === p.id ? "Đang bình luận…" : "Duyệt: bình luận SOLD"}</button>
                  : p.sold_comment_id && <button className="adm-btn" disabled={!!busy} onClick={() => comment(p, "remove")}>{busy === p.id ? "Đang gỡ…" : "Gỡ bình luận SOLD"}</button>}
                {(sold || p.sold_caption_at) && <>
                  <button className="adm-btn adm-btn--ghost" onClick={() => copyOpen(p, sold ? `SOLD\n\n${p.caption}`.slice(0, MAX_CAPTION) : p.caption)}>{sold ? "Copy caption SOLD và mở bài" : "Copy caption cũ và mở bài"}</button>
                  <button className="adm-btn adm-btn--ghost" onClick={() => captionDone(p, sold)}>{sold ? "Đã sửa caption" : "Đã trả caption cũ"}</button>
                </>}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
