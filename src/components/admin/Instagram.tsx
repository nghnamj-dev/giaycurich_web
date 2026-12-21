"use client";
/**
 * Đăng giày lên Instagram (@giaycurich.sg giày nam, @giaycuxinh.sg giày nữ).
 * Chọn các đôi đã có ảnh → sửa giá nếu cần → web tự chèn giá vào caption mẫu → đăng carousel (ảnh bìa + ảnh chi tiết).
 * Các bài được đăng lần lượt trong lúc trang này đang mở.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { sb } from "@/lib/sb-browser";
import { vnd, fmtSize } from "@/lib/format";
import type { Role } from "./AdminApp";

type Acc = "men" | "women";
type Prod = { code: string; name: string; brand: string; gender: "nam" | "nu" | "unisex"; size_eu: number; length_cm: number; price: number; condition_pct: number; images: string[]; status: string; is_sample: boolean };
type Post = { id: number; product_code: string; account: Acc; price: number; caption: string; status: "queued" | "posting" | "posted" | "failed"; error: string | null; permalink: string | null; created_at: string; posted_at: string | null };
type AccStatus = { account: Acc; handle: string; username?: string | null; used?: number | null; total?: number; missing?: string[]; error?: string };
type Draft = { on: boolean; price: number; account: Acc };

const HANDLE: Record<Acc, string> = { men: "@giaycurich.sg", women: "@giaycuxinh.sg" };
const TAGS = "{ten} {hang} {size} {cm} {gia} {ma} {domoi}";
const GAPS = [[0, "Đăng liền nhau"], [2, "Cách 2 phút"], [5, "Cách 5 phút"], [10, "Cách 10 phút"], [15, "Cách 15 phút"]] as const;

export function fillCaption(tpl: string, p: Prod, price: number) {
  const map: Record<string, string> = {
    ten: p.name, hang: p.brand, size: fmtSize(Number(p.size_eu)), cm: fmtSize(Number(p.length_cm)),
    gia: vnd(price), ma: p.code, domoi: `${p.condition_pct}%`,
  };
  return tpl.replace(/\{(ten|hang|size|cm|gia|ma|domoi)\}/g, (_, k: string) => map[k] ?? "");
}

async function api<T>(path: string, init: RequestInit = {}) {
  const { data } = await sb().auth.getSession();
  const res = await fetch(path, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${data.session?.access_token ?? ""}`, "Content-Type": "application/json" } });
  return (await res.json().catch(() => ({ error: `HTTP ${res.status}` }))) as T & { error?: string };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function Instagram({ role }: { role: Role }) {
  const [accs, setAccs] = useState<AccStatus[] | null>(null);
  const [tpl, setTpl] = useState<Record<Acc, string>>({ men: "", women: "" });
  const [tplEdit, setTplEdit] = useState<Record<Acc, string> | null>(null);
  const [prods, setProds] = useState<Prod[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [draft, setDraft] = useState<Record<string, Draft>>({});
  const [view, setView] = useState<"todo" | "queue" | "done">("todo");
  const [q, setQ] = useState("");
  const [gap, setGap] = useState(0);
  const [syncPrice, setSyncPrice] = useState(true);
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [msg, setMsg] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const stop = useRef(false);
  const [loadedAt, setLoadedAt] = useState(0);

  const loadStatus = useCallback(async () => {
    const r = await api<{ accounts?: AccStatus[] }>("/api/ig/status").catch((e) => ({ error: String(e), accounts: undefined }));
    setAccs(r.accounts ?? []);
    if (r.error) setMsg(`Không kiểm tra được Instagram: ${r.error}`);
  }, []);

  const load = useCallback(async () => {
    const [s, p, h] = await Promise.all([
      sb().from("ig_settings").select("caption_men, caption_women").eq("id", 1).maybeSingle(),
      sb().from("products").select("code, name, brand, gender, size_eu, length_cm, price, condition_pct, images, status, is_sample")
        .eq("is_sample", false).neq("status", "hidden")
        .order("imported_at", { ascending: false, nullsFirst: false }).order("import_row", { ascending: true }).order("published_at", { ascending: false }),
      sb().from("ig_posts").select("*").order("created_at", { ascending: false }).limit(500),
    ]);
    if (s.error || p.error || h.error) setMsg(`Lỗi tải dữ liệu: ${(s.error || p.error || h.error)!.message}`);
    if (s.data) setTpl({ men: s.data.caption_men as string, women: s.data.caption_women as string });
    setProds(((p.data as Prod[]) ?? []).filter((x) => x.images.length > 0));
    setPosts((h.data as Post[]) ?? []);
    setLoadedAt(Date.now());
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- tải dữ liệu từ máy chủ (bất đồng bộ)
  useEffect(() => { load(); loadStatus(); }, [load, loadStatus]);

  const postsBy = useMemo(() => {
    const m = new Map<string, Post[]>();
    for (const p of posts) m.set(p.product_code, [...(m.get(p.product_code) ?? []), p]);
    return m;
  }, [posts]);
  const prodBy = useMemo(() => new Map(prods.map((p) => [p.code, p])), [prods]);

  // nữ → @giaycuxinh.sg, nam → @giaycurich.sg; unisex: size EU 39 trở xuống → trang nữ (đổi lại được từng đôi)
  const defAcc = (p: Prod): Acc => (p.gender === "nu" || (p.gender === "unisex" && Number(p.size_eu) <= 39) ? "women" : "men");
  const d = (p: Prod): Draft => draft[p.code] ?? { on: false, price: p.price, account: defAcc(p) };
  const setD = (p: Prod, patch: Partial<Draft>) => setDraft((x) => ({ ...x, [p.code]: { ...d(p), ...patch } }));

  const match = (p: Prod) => !q || `${p.code} ${p.name} ${p.brand}`.toLowerCase().includes(q.toLowerCase());
  // "Chưa đăng": đôi còn bán, có ảnh, chưa có bài nào (đã đăng / đang chờ) trên Instagram
  const todo = prods.filter((p) => p.status === "available" && !(postsBy.get(p.code) ?? []).some((x) => x.status !== "failed") && match(p));
  const queue = posts.filter((x) => x.status !== "posted" && (!q || match(prodBy.get(x.product_code) ?? ({ code: x.product_code, name: "", brand: "" } as Prod))));
  const done = posts.filter((x) => x.status === "posted" && (!q || match(prodBy.get(x.product_code) ?? ({ code: x.product_code, name: "", brand: "" } as Prod))));
  const picked = todo.filter((p) => d(p).on);
  const ready = (a: Acc) => !!accs?.find((x) => x.account === a && !x.missing && !x.error);
  const left = (a: Acc) => { const s = accs?.find((x) => x.account === a); return s?.used != null ? (s.total ?? 50) - s.used : null; };

  async function saveTpl() {
    if (!tplEdit) return;
    const { error } = await sb().from("ig_settings").update({ caption_men: tplEdit.men, caption_women: tplEdit.women, updated_at: new Date().toISOString() }).eq("id", 1);
    if (error) setMsg(`Không lưu được caption: ${error.message}`);
    else { setTpl(tplEdit); setTplEdit(null); setMsg("Đã lưu caption mẫu."); }
  }

  /** Đăng lần lượt các bài trong hàng chờ (theo id), dừng được giữa chừng. */
  async function runQueue(items: Post[]) {
    if (!items.length) return;
    setRunning(true); stop.current = false;
    const lines: string[] = [];
    const push = (l: string) => { lines.push(l); setLog([...lines]); };
    for (const [i, post] of items.entries()) {
      if (stop.current) { push("⏸ Đã dừng. Các bài còn lại vẫn nằm trong mục Hàng chờ."); break; }
      const id = post.id;
      const tag = `(${i + 1}/${items.length}) ${post.product_code} → ${HANDLE[post.account]}`;
      push(`⏳ ${tag}: đang đăng…`);
      const r = await api<{ ok?: boolean; permalink?: string | null }>("/api/ig/publish", { method: "POST", body: JSON.stringify({ id }) })
        .catch((e) => ({ error: String(e) }) as { error: string; ok?: boolean; permalink?: string | null });
      lines[lines.length - 1] = r.ok ? `✅ ${tag}: đã đăng${r.permalink ? ` · ${r.permalink}` : ""}` : `❌ ${tag}: ${r.error}`;
      setLog([...lines]);
      await load();
      if (gap > 0 && i < items.length - 1 && !stop.current) {
        push(`… chờ ${gap} phút rồi đăng đôi tiếp theo (giữ trang này mở)`);
        for (let s = gap * 60; s > 0 && !stop.current; s--) await sleep(1000);
        lines.pop();
      }
    }
    if (!stop.current) push("Xong lượt đăng.");
    setRunning(false);
    loadStatus();
  }

  async function postPicked() {
    if (!picked.length) return;
    const notReady = [...new Set(picked.map((p) => d(p).account).filter((a) => !ready(a)))];
    if (notReady.length) { setMsg(`Trang ${notReady.map((a) => HANDLE[a]).join(", ")} chưa kết nối (xem ô Kết nối ở trên).`); return; }
    for (const a of ["men", "women"] as Acc[]) {
      const n = picked.filter((p) => d(p).account === a).length, l = left(a);
      if (n && l != null && n > l && !confirm(`${HANDLE[a]} chỉ còn đăng được ${l} bài qua API trong 24 giờ tới (giới hạn của Instagram), bạn đang chọn ${n} bài. Các bài vượt sẽ báo lỗi và nằm lại Hàng chờ để đăng sau. Tiếp tục?`)) return;
    }
    if (picked.some((p) => !(d(p).price > 0))) { setMsg("Có đôi chưa nhập giá."); return; }
    setMsg("");
    const rows = picked.map((p) => ({ product_code: p.code, account: d(p).account, price: d(p).price, caption: fillCaption(tpl[d(p).account], p, d(p).price) }));
    if (syncPrice) {
      for (const p of picked.filter((x) => d(x).price !== x.price)) {
        const { error } = await sb().from("products").update({ price: d(p).price, updated_at: new Date().toISOString() }).eq("code", p.code);
        if (error) { setMsg(`Không đổi được giá ${p.code}: ${error.message}`); return; }
      }
    }
    const { data, error } = await sb().from("ig_posts").insert(rows).select("*");
    if (error) { setMsg(`Không tạo được hàng chờ: ${error.message}`); return; }
    const created = (data as Post[]).sort((a, b) => rows.findIndex((r) => r.product_code === a.product_code) - rows.findIndex((r) => r.product_code === b.product_code));
    setPosts((x) => [...created, ...x]);
    setDraft({});
    setView("queue");
    await runQueue(created);
  }

  async function removePost(p: Post) {
    if (!confirm(`Bỏ ${p.product_code} khỏi hàng chờ?`)) return;
    const { error } = await sb().from("ig_posts").delete().eq("id", p.id).neq("status", "posted");
    if (error) setMsg(error.message); else load();
  }
  async function resetStuck(p: Post) {
    // bài "đang đăng" quá 5 phút (vd. tắt trang giữa chừng) → cho đăng lại. Kiểm tra trên Instagram trước để khỏi đăng trùng.
    const { error } = await sb().from("ig_posts").update({ status: "failed", error: "Bị gián đoạn khi đang đăng. Kiểm tra trên Instagram trước khi đăng lại để tránh trùng." }).eq("id", p.id).eq("status", "posting");
    if (error) setMsg(error.message); else load();
  }

  const allOn = todo.length > 0 && todo.every((p) => d(p).on);
  const toggleAll = () => setDraft((x) => { const n = { ...x }; for (const p of todo) n[p.code] = { ...d(p), on: !allOn }; return n; });

  return (
    <section>
      <div className="adm-bar">
        <h2>Đăng Instagram</h2>
        <input className="adm-search" placeholder="Tìm mã, tên, hãng…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="adm-btn adm-btn--ghost" onClick={() => { load(); loadStatus(); }} disabled={running}>Tải lại</button>
      </div>

      <div className="adm-card adm-ig-acc">
        <b>Kết nối</b>
        {!accs ? <p className="adm-note">Đang kiểm tra…</p> : (
          <ul>
            {accs.map((a) => (
              <li key={a.account}>
                <b>{HANDLE[a.account]}</b>{" "}
                {a.missing ? <span className="adm-tag adm-tag--warn">chưa kết nối · thiếu {a.missing.join(", ")}</span>
                  : a.error ? <span className="adm-tag adm-tag--red">lỗi: {a.error}</span>
                  : <>
                      <span className="adm-tag">✅ @{a.username}</span>{" "}
                      {a.used != null && <small className="adm-note">đã đăng qua web {a.used}/{a.total} bài trong 24 giờ</small>}
                    </>}
              </li>
            ))}
          </ul>
        )}
        {accs?.some((a) => a.missing || a.error) && (
          <details className="adm-note">
            <summary>Cách kết nối</summary>
            <ol>
              <li>Mỗi trang Instagram phải là tài khoản <b>Business</b> hoặc <b>Creator</b>.</li>
              <li>Vào developers.facebook.com tạo 1 app, thêm sản phẩm Instagram, đăng nhập 2 trang để lấy <b>ID tài khoản</b> và <b>access token</b> (quyền đăng bài: instagram_business_content_publish hoặc instagram_content_publish).</li>
              <li>Vào Vercel → dự án web → Settings → Environment Variables, thêm <code>IG_ID_MEN</code>, <code>IG_TOKEN_MEN</code> (@giaycurich.sg) và <code>IG_ID_WOMEN</code>, <code>IG_TOKEN_WOMEN</code> (@giaycuxinh.sg), rồi bấm Redeploy. Không dán token vào chat.</li>
              <li>Token thường hết hạn sau 60 ngày: khi trang báo lỗi token, lấy token mới và thay trên Vercel.</li>
            </ol>
          </details>
        )}
      </div>

      <details className="adm-card adm-tools" open={!tpl.men && !tpl.women}>
        <summary><b>Caption mẫu</b> <small className="adm-note">· web tự thay {TAGS}</small></summary>
        {(["men", "women"] as Acc[]).map((a) => (
          <label key={a} className="adm-ig-tpl">{HANDLE[a]}
            <textarea rows={8} value={(tplEdit ?? tpl)[a]} readOnly={role !== "owner"}
              onChange={(e) => setTplEdit({ ...(tplEdit ?? tpl), [a]: e.target.value })} />
          </label>
        ))}
        {role === "owner"
          ? <div className="adm-row"><button className="adm-btn" onClick={saveTpl} disabled={!tplEdit}>Lưu caption</button>{tplEdit && <button className="adm-btn adm-btn--ghost" onClick={() => setTplEdit(null)}>Hủy</button>}</div>
          : <p className="adm-note">Chỉ chủ shop sửa được caption mẫu.</p>}
        <p className="adm-note">{"{ten}"} tên giày · {"{hang}"} hãng · {"{size}"} size EU · {"{cm}"} chiều dài · {"{gia}"} giá (vd. 1.190.000₫) · {"{ma}"} mã KiotViet · {"{domoi}"} độ mới</p>
      </details>

      {msg && <p className="adm-msg">{msg}</p>}

      <div className="adm-chips">
        <button className={view === "todo" ? "is-on" : ""} onClick={() => setView("todo")}>Chưa đăng ({todo.length})</button>
        <button className={view === "queue" ? "is-on" : ""} onClick={() => setView("queue")}>Hàng chờ / lỗi ({queue.length})</button>
        <button className={view === "done" ? "is-on" : ""} onClick={() => setView("done")}>Đã đăng ({done.length})</button>
      </div>

      {log.length > 0 && (
        <div className="adm-card">
          <ul className="adm-log">{log.map((l, i) => <li key={i}>{l}</li>)}</ul>
          {running && <button className="adm-btn adm-btn--ghost" onClick={() => { stop.current = true; }}>Dừng sau bài này</button>}
          {!running && <button className="adm-link" onClick={() => setLog([])}>Ẩn</button>}
        </div>
      )}

      {view === "todo" && (
        <>
          {todo.length === 0 ? <p className="adm-empty">Không còn đôi nào chưa đăng. Đôi phải có ảnh và đang còn hàng mới hiện ở đây.</p> : (
            <>
              <div className="adm-row adm-ig-head">
                <label><input type="checkbox" checked={allOn} onChange={toggleAll} /> Chọn tất cả ({todo.length})</label>
              </div>
              <div className="adm-plist">
                {todo.map((p) => {
                  const x = d(p);
                  return (
                    <article key={p.code} className={`adm-prod adm-ig-row ${x.on ? "is-on" : ""}`}>
                      <input type="checkbox" checked={x.on} onChange={(e) => setD(p, { on: e.target.checked })} aria-label={`Chọn ${p.code}`} />
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.images[0]} alt="" loading="lazy" />
                      <div>
                        <b>{p.code}</b> <small>{p.images.length} ảnh{p.images.length > 10 ? " (đăng 10 ảnh đầu)" : ""}</small>
                        <p>{p.name}</p>
                        <small>EU {fmtSize(Number(p.size_eu))} · {fmtSize(Number(p.length_cm))} cm</small>
                      </div>
                      <div className="adm-ig-ctl">
                        <label>Giá (đ)<input type="number" inputMode="numeric" step="1000" value={x.price || ""} onChange={(e) => setD(p, { price: Number(e.target.value), on: true })} /></label>
                        <label>Trang
                          <select value={x.account} onChange={(e) => setD(p, { account: e.target.value as Acc })}>
                            <option value="men">{HANDLE.men}</option><option value="women">{HANDLE.women}</option>
                          </select>
                        </label>
                        <button type="button" className="adm-link" onClick={() => setPreview(preview === p.code ? null : p.code)}>{preview === p.code ? "Ẩn caption" : "Xem caption"}</button>
                      </div>
                      {preview === p.code && <pre className="adm-ig-cap">{fillCaption(tpl[x.account], p, x.price)}</pre>}
                    </article>
                  );
                })}
              </div>
              <div className="adm-ig-go">
                <label><input type="checkbox" checked={syncPrice} onChange={(e) => setSyncPrice(e.target.checked)} /> Giá sửa ở đây cũng đổi trên web</label>
                <select value={gap} onChange={(e) => setGap(Number(e.target.value))}>{GAPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                <button className="adm-btn" disabled={!picked.length || running} onClick={postPicked}>
                  {running ? "Đang đăng…" : `Đăng ${picked.length} đôi lên Instagram`}
                </button>
              </div>
            </>
          )}
        </>
      )}

      {view === "queue" && (
        queue.length === 0 ? <p className="adm-empty">Hàng chờ trống.</p> : (
          <>
            <div className="adm-row adm-ig-head">
              <select value={gap} onChange={(e) => setGap(Number(e.target.value))}>{GAPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              <button className="adm-btn" disabled={running || !queue.some((x) => x.status === "queued" || x.status === "failed")}
                onClick={() => runQueue(queue.filter((x) => x.status === "queued" || x.status === "failed").reverse())}>
                {running ? "Đang đăng…" : "Đăng các bài trong hàng chờ"}
              </button>
            </div>
            <PostList list={queue} prodBy={prodBy} onRemove={removePost} onReset={resetStuck} running={running} now={loadedAt} />
          </>
        )
      )}

      {view === "done" && (done.length === 0 ? <p className="adm-empty">Chưa có bài nào đăng qua web.</p> : <PostList list={done} prodBy={prodBy} running={running} now={loadedAt} />)}
    </section>
  );
}

function PostList({ list, prodBy, onRemove, onReset, running, now }: { list: Post[]; prodBy: Map<string, Prod>; onRemove?: (p: Post) => void; onReset?: (p: Post) => void; running: boolean; now: number }) {
  const stuck = (p: Post) => p.status === "posting" && now - new Date(p.created_at).getTime() > 5 * 60000;
  return (
    <div className="adm-plist">
      {list.map((x) => {
        const p = prodBy.get(x.product_code);
        return (
          <article key={x.id} className="adm-prod adm-ig-post">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p?.images[0] ?? ""} alt="" loading="lazy" />
            <div>
              <b>{x.product_code}</b> → {HANDLE[x.account]}{" "}
              {x.status === "posted" ? <span className="adm-tag">đã đăng</span>
                : x.status === "failed" ? <span className="adm-tag adm-tag--red">lỗi</span>
                : x.status === "posting" ? <span className="adm-tag adm-tag--warn">đang đăng</span>
                : <span className="adm-tag adm-tag--warn">chờ đăng</span>}
              <p>{p?.name ?? ""} · {vnd(x.price)}</p>
              {x.error && <small className="adm-ig-err">{x.error}</small>}
              {x.posted_at && <small>{new Date(x.posted_at).toLocaleString("vi-VN")}</small>}
            </div>
            <div className="adm-prod__act">
              {x.permalink && <a className="adm-btn adm-btn--ghost" href={x.permalink} target="_blank" rel="noreferrer">Xem bài</a>}
              {onRemove && x.status !== "posting" && <button className="adm-link adm-link--red" disabled={running} onClick={() => onRemove(x)}>Bỏ khỏi hàng chờ</button>}
              {onReset && stuck(x) && <button className="adm-link" disabled={running} onClick={() => onReset(x)}>Bị kẹt? Cho đăng lại</button>}
            </div>
          </article>
        );
      })}
    </div>
  );
}
