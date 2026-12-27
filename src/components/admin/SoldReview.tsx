"use client";
/**
 * Ô "Chờ set SOLD": hình giày + link bài Instagram của các đôi đã bán. Bấm vào mở bài, tự thêm SOLD lên đầu caption,
 * hoặc bấm đồng ý trong app GCR ở máy tiệm (app đọc cùng danh sách qua hàm Supabase ig_cho_set_sold).
 * Web tự đọc lại caption (lúc mở trang, lúc quay lại trang, và mỗi phút), thấy SOLD thì link tự mất.
 */
import { useCallback, useEffect, useState } from "react";
import { sb } from "@/lib/sb-browser";

type Post = { id: number; code: string; account: "men" | "women"; permalink: string | null; name: string; image: string | null };
const HANDLE = { men: "@giaycurich.sg", women: "@giaycuxinh.sg" };

export function SoldReview({ tick }: { tick: number }) {
  const [posts, setPosts] = useState<Post[]>([]);
  const [warn, setWarn] = useState("");

  const load = useCallback(async () => {
    if (document.hidden) return;
    const { data } = await sb().auth.getSession();
    const r = await fetch("/api/ig/sold", { headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}` } })
      .then((x) => x.json() as Promise<{ posts?: Post[]; warn?: string | null; error?: string }>).catch((e) => ({ error: String(e) }) as { posts?: Post[]; warn?: string | null; error?: string });
    if (r.posts) setPosts(r.posts);
    setWarn(r.error ? `Không tải được danh sách chờ set SOLD: ${r.error}` : r.warn ? `Chưa đọc được caption trên Instagram nên link chưa tự mất: ${r.warn}` : "");
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- tải dữ liệu từ máy chủ (bất đồng bộ)
    load();
    const id = setInterval(load, 60_000);
    document.addEventListener("visibilitychange", load);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", load); };
  }, [load, tick]);

  if (!posts.length && !warn) return null;
  return (
    <section className="adm-card adm-sold">
      <h2>Chờ set SOLD trên Instagram ({posts.length})</h2>
      <p className="adm-note">App GCR trên máy tiệm sẽ hỏi “Set sold bài này?”, bấm đồng ý là xong. Hoặc bấm vào hình để mở bài, tự thêm chữ SOLD lên đầu caption. Sửa xong link tự mất.</p>
      {warn && <p className="adm-msg adm-msg--err">{warn}</p>}
      <div className="adm-sold__list">
        {posts.map((p) => (
          <a key={p.id} href={p.permalink ?? `https://www.instagram.com/${HANDLE[p.account].slice(1)}/`} target="_blank" rel="noopener" title={p.name}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {p.image ? <img src={p.image} alt={p.name} loading="lazy" /> : <span className="adm-sold__none">Chưa có ảnh</span>}
            <b>{p.code}</b>
            <small>{HANDLE[p.account]}</small>
          </a>
        ))}
      </div>
    </section>
  );
}
