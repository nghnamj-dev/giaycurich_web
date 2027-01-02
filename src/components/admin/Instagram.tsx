"use client";
/**
 * Đăng giày lên Instagram (@giaycurich.sg giày nam, @giaycuxinh.sg giày nữ).
 * Đôi vừa có ảnh (bot Telegram up, hoặc up trong /admin) là có sẵn bài trong mục "Chờ duyệt": ảnh bìa đã ghép khung, caption mẫu đã điền.
 * Bài chờ duyệt không lưu riêng mà dựng thẳng từ thông tin đôi giày, nên đổi giá, đổi ảnh, đổi khung thì bài tự đổi theo, đôi đã bán thì bài tự rút.
 * Chủ shop bấm duyệt → web lưu ảnh có khung → đăng carousel (ảnh có khung, ảnh bìa không khung, các ảnh chi tiết). Nhân viên chỉ sửa bài và lưu vào hàng chờ.
 * Các bài được đăng lần lượt trong lúc trang này đang mở.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { sb, publicImageUrl } from "@/lib/sb-browser";
import { vnd, fmtSize } from "@/lib/format";
import type { Role } from "./AdminApp";
import { IgEditor } from "./IgEditor";
import { FixPhotos } from "./FixPhotos";
import { IgFrames, mergeFrames } from "./IgFrames";
import { KEEP_POSTED_MS } from "@/lib/ig-keep";
import { frameName } from "@/lib/frame-name";
import { FrameThumb } from "./FrameThumb";
import { CopyFramed, type CopyItem } from "./CopyFramed";
import { storagePath } from "./copyPhotos";
import { DEFAULT_POS, readFrame, removeFramed, saveFramed, slotForSize, type FramePick, type Frames, type FrameText } from "./frames";

type Acc = "men" | "women";
type Prod = { code: string; name: string; brand: string; gender: "nam" | "nu" | "unisex"; size_eu: number; length_cm: number; price: number; condition_pct: number; images: string[]; status: string; is_sample: boolean; ig_skipped_at: string | null; published_at: string };
const PROD_COLS = "code, name, brand, gender, size_eu, length_cm, price, condition_pct, images, status, is_sample, ig_skipped_at, published_at";
/** photo: ảnh giày đã dùng để ghép khung. Khác ảnh đầu hiện tại của đôi đó → ảnh có khung đã cũ, phải ghép lại. */
type SavedPick = FramePick & { photo?: string };
type Post = { id: number; product_code: string; account: Acc; price: number; caption: string; cover: string | null; frame: SavedPick | null; status: "queued" | "posting" | "posted" | "failed"; error: string | null; permalink: string | null; created_at: string; posted_at: string | null; limited_until?: string | null };
type AccStatus = { account: Acc; handle: string; username?: string | null; used?: number | null; total?: number; missing?: string[]; error?: string };
/** caption, frame: chỉ có khi đã sửa riêng cho đôi này; không có thì dùng caption mẫu và khung tự chọn. */
type Draft = { on: boolean; price: number; account: Acc; caption?: string; frame?: FramePick };

const HANDLE: Record<Acc, string> = { men: "@giaycurich.sg", women: "@giaycuxinh.sg" };
const TAGS = "{ten} {hang} {size} {cm} {gia} {ma} {domoi}";
const DONE = "Xong lượt đăng.";
const GAPS = [[0, "Đăng liền nhau"], [2, "Cách 2 phút"], [5, "Cách 5 phút"], [10, "Cách 10 phút"], [15, "Cách 15 phút"]] as const;

export function fillCaption(tpl: string, p: Prod, price: number) {
  const map: Record<string, string> = {
    ten: p.name, hang: p.brand, size: fmtSize(Number(p.size_eu)), cm: fmtSize(Number(p.length_cm)),
    gia: vnd(price), ma: p.code, domoi: `${p.condition_pct}%`,
  };
  return tpl.replace(/\{(ten|hang|size|cm|gia|ma|domoi)\}/g, (_, k: string) => map[k] ?? "");
}

/** Khung tự chọn theo size, tên lấy theo tên dòng giày. */
const autoFrame = (p: Prod): FramePick => ({ slot: slotForSize(Number(p.size_eu)), name: frameName(p.name, p.brand), pos: DEFAULT_POS, zoom: 1 });
const frameText = (p: Prod, name: string, price: number): FrameText => ({ name, size: Number(p.size_eu), cm: Number(p.length_cm), price, code: p.code });
const same = (a: FramePick, b: FramePick) => a.slot === b.slot && a.name === b.name && a.pos === b.pos && a.zoom === b.zoom;

async function api<T>(path: string, init: RequestInit = {}) {
  const { data } = await sb().auth.getSession();
  const res = await fetch(path, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${data.session?.access_token ?? ""}`, "Content-Type": "application/json" } });
  return (await res.json().catch(() => ({ error: `HTTP ${res.status}` }))) as T & { error?: string };
}

/** Bài có khung nhưng ảnh có khung không còn khớp ảnh đầu hiện tại của đôi đó (vừa sửa ảnh sai mã, up lại từ Telegram…). */
const stale = (x: Post, images: string[] | undefined) => !!x.frame?.slot && !!images?.length && (!x.cover || x.frame.photo !== images[0]);
/** Khung đã lưu của bài. Ảnh đã đổi thì vị trí và độ phóng chỉnh cho ảnh cũ không còn đúng → về mặc định. */
const postPick = (x: Post, images?: string[]): FramePick => {
  if (!x.frame) return { slot: null, name: "", pos: DEFAULT_POS, zoom: 1 };
  const { photo, slot, name, pos, zoom } = x.frame;
  return photo && images?.length && photo !== images[0] ? { slot, name, pos: DEFAULT_POS, zoom: 1 } : { slot, name, pos, zoom };
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function Instagram({ role }: { role: Role }) {
  const [accs, setAccs] = useState<AccStatus[] | null>(null);
  const [tpl, setTpl] = useState<Record<Acc, string>>({ men: "", women: "" });
  const [tplEdit, setTplEdit] = useState<Record<Acc, string> | null>(null);
  const [all, setAll] = useState<Prod[]>([]);
  const prods = useMemo(() => all.filter((x) => x.status !== "hidden" && x.images.length > 0), [all]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [draft, setDraft] = useState<Record<string, Draft>>({});
  const [view, setView] = useState<"todo" | "queue" | "done" | "gone">("todo");
  const [q, setQ] = useState("");
  const [custom, setCustom] = useState<Partial<Frames>>({});
  const [making, setMaking] = useState("");
  const [gap, setGap] = useState(0);
  const [syncPrice, setSyncPrice] = useState(true);
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [msg, setMsg] = useState("");
  const [fix, setFix] = useState("");
  const [copying, setCopying] = useState<{ items: CopyItem[]; picked: string[] } | null>(null);
  const [editing, setEditing] = useState<{ kind: "draft"; code: string } | { kind: "post"; id: number } | null>(null);
  const stop = useRef(false);
  const busy = useRef(false);
  const [loadedAt, setLoadedAt] = useState(0);

  const loadStatus = useCallback(async () => {
    const r = await api<{ accounts?: AccStatus[] }>("/api/ig/status").catch((e) => ({ error: String(e), accounts: undefined }));
    setAccs(r.accounts ?? []);
    if (r.error) setMsg(`Không kiểm tra được Instagram: ${r.error}`);
  }, []);

  const load = useCallback(async () => {
    const [s, p, h] = await Promise.all([
      sb().from("ig_settings").select("caption_men, caption_women, frames").eq("id", 1).maybeSingle(),
      sb().from("products").select(PROD_COLS)
        .eq("is_sample", false)
        .order("imported_at", { ascending: false, nullsFirst: false }).order("import_row", { ascending: true }).order("published_at", { ascending: false }),
      sb().from("ig_posts").select("*").order("created_at", { ascending: false }).limit(500),
    ]);
    if (s.error || p.error || h.error) setMsg(`Lỗi tải dữ liệu: ${(s.error || p.error || h.error)!.message}`);
    if (s.data) {
      setTpl({ men: s.data.caption_men as string, women: s.data.caption_women as string });
      const f = (s.data.frames ?? {}) as Record<string, unknown>;
      setCustom({ nam: readFrame(f.nam) ?? undefined, nu: readFrame(f.nu) ?? undefined });
    }
    // đôi đã bán → rút bài chưa đăng khỏi hàng chờ
    const sold = new Set(((p.data as Prod[]) ?? []).filter((x) => x.status === "sold").map((x) => x.code));
    const drop = ((h.data as Post[]) ?? []).filter((x) => (x.status === "queued" || x.status === "failed") && sold.has(x.product_code)).map((x) => x.id);
    let gone: { id: number; cover: string | null }[] = [];
    if (drop.length) {
      const { data } = await sb().from("ig_posts").delete().in("id", drop).in("status", ["queued", "failed"]).select("id, cover");
      gone = data ?? [];
      await removeFramed(gone.map((x) => x.cover));
    }
    setAll((p.data as Prod[]) ?? []);
    setPosts(((h.data as Post[]) ?? []).filter((x) => !gone.some((g) => g.id === x.id)));
    setLoadedAt(Date.now());
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- tải dữ liệu từ máy chủ (bất đồng bộ)
  useEffect(() => { load(); loadStatus(); }, [load, loadStatus]);

  // dọn ảnh có khung của bài đăng quá 2 ngày; không được thì lần mở sau dọn tiếp
  useEffect(() => { api("/api/ig/cleanup", { method: "POST" }).catch(() => {}); }, []);

  // quay lại trang (vd. vừa xem Telegram) → thấy ngay các đôi mới up
  useEffect(() => {
    const back = () => { if (document.visibilityState === "visible" && !running && !editing && !making && !copying) load(); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [load, running, editing, making, copying]);

  const postsBy = useMemo(() => {
    const m = new Map<string, Post[]>();
    for (const p of posts) m.set(p.product_code, [...(m.get(p.product_code) ?? []), p]);
    return m;
  }, [posts]);
  const prodBy = useMemo(() => new Map(all.map((p) => [p.code, p])), [all]);

  // nữ → @giaycuxinh.sg, nam → @giaycurich.sg; unisex: size EU 39 trở xuống → trang nữ (đổi lại được từng đôi)
  const defAcc = (p: Prod): Acc => (p.gender === "nu" || (p.gender === "unisex" && Number(p.size_eu) <= 39) ? "women" : "men");
  const d = (p: Prod): Draft => draft[p.code] ?? { on: false, price: p.price, account: defAcc(p) };
  const setD = (p: Prod, patch: Partial<Draft>) => setDraft((x) => ({ ...x, [p.code]: { ...d(p), ...patch } }));

  const frames = useMemo(() => mergeFrames(custom), [custom]);
  const pickOf = (p: Prod) => d(p).frame ?? autoFrame(p);
  const captionOf = (p: Prod) => d(p).caption ?? fillCaption(tpl[d(p).account], p, d(p).price);
  /** Đổi giá: caption đã sửa riêng cũng đổi theo, để giá trong bài không bị cũ. */
  const setPrice = (p: Prod, price: number) => {
    const cur = d(p);
    setD(p, { price, on: true, ...(cur.caption && cur.price > 0 ? { caption: cur.caption.replaceAll(vnd(cur.price), vnd(price)) } : {}) });
  };

  const match = (p: Prod) => !q || `${p.code} ${p.name} ${p.brand}`.toLowerCase().includes(q.toLowerCase());
  // "Chờ duyệt": đôi còn bán, có ảnh, chưa có bài nào (đã đăng, đang chờ, hoặc bị lỗi đang nằm trong Hàng chờ)
  const waiting = prods.filter((p) => p.status === "available" && !postsBy.has(p.code) && match(p));
  const todo = waiting.filter((p) => !p.ig_skipped_at);
  const skipped = waiting.filter((p) => p.ig_skipped_at);
  const queue = posts.filter((x) => x.status !== "posted" && (!q || match(prodBy.get(x.product_code) ?? ({ code: x.product_code, name: "", brand: "" } as Prod))));
  // bài đăng quá 2 ngày không hiện nữa (web vẫn nhớ mã giày để không đưa lại vào Chờ duyệt)
  const done = posts.filter((x) => x.status === "posted" && loadedAt - new Date(x.posted_at ?? x.created_at).getTime() < KEEP_POSTED_MS && (!q || match(prodBy.get(x.product_code) ?? ({ code: x.product_code, name: "", brand: "" } as Prod))));
  const picked = todo.filter((p) => d(p).on);
  /** Trang đang bị Instagram giới hạn tới giờ nào (0 = không). */
  const lockedTo = (a: Acc) => Math.max(0, ...posts.filter((x) => x.account === a && x.limited_until).map((x) => new Date(x.limited_until!).getTime()).filter((t) => t > loadedAt));
  const connected = (a: Acc) => !!accs?.find((x) => x.account === a && !x.missing && !x.error);
  const ready = (a: Acc) => connected(a) && !lockedTo(a);
  const anyReady = ready("men") || ready("women");
  const left = (a: Acc) => { const s = accs?.find((x) => x.account === a); return s?.used != null ? (s.total ?? 50) - s.used : null; };

  async function saveTpl() {
    if (!tplEdit) return;
    const { error } = await sb().from("ig_settings").update({ caption_men: tplEdit.men, caption_women: tplEdit.women, updated_at: new Date().toISOString() }).eq("id", 1);
    if (error) setMsg(`Không lưu được caption: ${error.message}`);
    else { setTpl(tplEdit); setTplEdit(null); setMsg("Đã lưu caption mẫu."); }
  }

  /** Ảnh đầu của đôi này đã đổi sau khi lưu bài → ghép lại khung bằng ảnh mới trước khi đăng. */
  async function refreshCover(post: Post) {
    const { data, error } = await sb().from("products").select(PROD_COLS).eq("code", post.product_code).maybeSingle();
    if (error) throw new Error(error.message);
    const p = data as Prod | null;
    if (!p || !stale(post, p.images)) return;
    await remakeCover(post, p, postPick(post, p.images));
  }
  /** Ghép khung mới, ghi vào bài, rồi bỏ ảnh có khung cũ. */
  async function remakeCover(post: Post, p: Prod, f: FramePick, caption = post.caption) {
    const cover = f.slot ? await saveFramed(p.code, frames[f.slot], p.images[0], frameText(p, f.name, post.price), f) : null;
    const { data, error } = await sb().from("ig_posts").update({ caption, cover, frame: { ...f, photo: p.images[0] } }).eq("id", post.id).in("status", ["queued", "failed"]).select("id");
    if (error || !data?.length) { await removeFramed([cover]); throw new Error(error?.message ?? "bài này đang đăng hoặc đã đăng"); }
    await removeFramed([post.cover]);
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
      try { await refreshCover(post); }
      catch (e) { lines[lines.length - 1] = `❌ ${tag}: chưa đăng, không ghép lại được khung theo ảnh mới (${(e as Error).message})`; setLog([...lines]); continue; }
      const r = await api<{ ok?: boolean; permalink?: string | null; limited?: boolean }>("/api/ig/publish", { method: "POST", body: JSON.stringify({ id }) })
        .catch((e) => ({ error: String(e) }) as { error: string; ok?: boolean; permalink?: string | null; limited?: boolean });
      lines[lines.length - 1] = r.ok ? `✅ ${tag}: đã đăng${r.permalink ? ` · ${r.permalink}` : ""}` : `❌ ${tag}: ${r.error}`;
      setLog([...lines]);
      await load();
      if (r.limited) { // đăng tiếp chỉ làm bị chặn lâu hơn
        const rest = items.length - 1 - i;
        push(`⏸ Đã dừng vì Instagram đang giới hạn.${rest ? ` Còn ${rest} đôi chưa đăng, vẫn nằm trong Hàng chờ.` : ""}`);
        setRunning(false); loadStatus();
        return;
      }
      if (gap > 0 && i < items.length - 1 && !stop.current) {
        push(`… chờ ${gap} phút rồi đăng đôi tiếp theo (giữ trang này mở)`);
        for (let s = gap * 60; s > 0 && !stop.current; s--) await sleep(1000);
        lines.pop();
      }
    }
    if (!stop.current) push(DONE);
    setRunning(false);
    loadStatus();
  }

  /** Duyệt và đăng (hoặc chỉ lưu vào hàng chờ) các đôi trong list. */
  async function submit(list: Prod[], queueOnly: boolean) {
    if (!list.length || busy.current) return;
    busy.current = true; // bấm 2 lần liền không tạo 2 bài
    try { await submitNow(list, queueOnly); } finally { busy.current = false; }
  }
  async function submitNow(list: Prod[], queueOnly: boolean) {
    if (!queueOnly) {
      const notReady = [...new Set(list.map((p) => d(p).account).filter((a) => !ready(a)))];
      if (notReady.length) { setMsg(`Trang ${notReady.map((a) => HANDLE[a]).join(", ")} chưa kết nối hoặc đang bị Instagram giới hạn (xem ở trên). Bạn vẫn lưu được vào Hàng chờ.`); return; }
      for (const a of ["men", "women"] as Acc[]) {
        const n = list.filter((p) => d(p).account === a).length, l = left(a);
        if (list.length > 1 && n && l != null && n > l && !confirm(`${HANDLE[a]} chỉ còn đăng được ${l} bài qua API trong 24 giờ tới (giới hạn của Instagram), bạn đang chọn ${n} bài. Các bài vượt sẽ báo lỗi và nằm lại Hàng chờ để đăng sau. Tiếp tục?`)) return;
      }
    }
    const long = list.find((p) => captionOf(p).length > 2200);
    if (long) { setMsg(`Caption của ${long.code} dài quá 2.200 ký tự, Instagram không nhận.`); return; }
    if (list.some((p) => !(d(p).price > 0))) { setMsg("Có đôi chưa nhập giá."); return; }
    setMsg("");
    // danh sách trên màn hình có thể đã cũ: người khác vừa duyệt, đôi vừa bán, ảnh vừa đổi → không đăng, cho xem lại
    const codes = list.map((p) => p.code);
    const [live, dup] = await Promise.all([
      sb().from("products").select("code, status, images, ig_skipped_at").in("code", codes),
      sb().from("ig_posts").select("product_code").in("product_code", codes),
    ]);
    if (live.error || dup.error) { setMsg(`Không kiểm tra lại được bài: ${(live.error || dup.error)!.message}`); return; }
    const changed = list.filter((p) => {
      const now = live.data.find((x) => x.code === p.code);
      return now?.status !== "available" || !!now.ig_skipped_at || now.images?.[0] !== p.images[0] || dup.data.some((x) => x.product_code === p.code);
    }).map((p) => p.code);
    if (changed.length) { await load(); setMsg(`${changed.join(", ")} vừa thay đổi (đã bán, đổi ảnh, đã xóa bài, hoặc đã có người duyệt). Chưa đăng gì, bạn xem lại rồi duyệt nhé.`); return; }
    const rows: Pick<Post, "product_code" | "account" | "price" | "caption" | "cover" | "frame">[] = [];
    const undo = () => removeFramed(rows.map((r) => r.cover));
    for (const [i, p] of list.entries()) {
      const f = pickOf(p);
      setMaking(`Đang ghép khung ${i + 1}/${list.length}…`);
      try {
        const cover = f.slot ? await saveFramed(p.code, frames[f.slot], p.images[0], frameText(p, f.name, d(p).price), f) : null;
        rows.push({ product_code: p.code, account: d(p).account, price: d(p).price, caption: captionOf(p), cover, frame: { ...f, photo: p.images[0] } });
      } catch (e) {
        setMaking(""); setMsg(`Không ghép được khung cho ${p.code}: ${(e as Error).message}. Chưa có đôi nào được lưu, bạn thử lại nhé.`);
        await undo(); return;
      }
    }
    setMaking("");
    if (syncPrice) {
      for (const p of list.filter((x) => d(x).price !== x.price)) {
        const { error } = await sb().from("products").update({ price: d(p).price, updated_at: new Date().toISOString() }).eq("code", p.code);
        if (error) { setMsg(`Không đổi được giá ${p.code}: ${error.message}`); await undo(); return; }
      }
    }
    const { data, error } = await sb().from("ig_posts").insert(rows).select("*");
    if (error) { setMsg(`Không tạo được hàng chờ: ${error.message}`); await undo(); return; }
    const created = (data as Post[]).sort((a, b) => rows.findIndex((r) => r.product_code === a.product_code) - rows.findIndex((r) => r.product_code === b.product_code));
    setPosts((x) => [...created, ...x]);
    setDraft((x) => Object.fromEntries(Object.entries(x).filter(([code]) => !list.some((p) => p.code === code))));
    if (queueOnly || list.length > 1) setView("queue");
    if (queueOnly) { setMsg(`Đã lưu ${created.length} đôi vào Hàng chờ. Chưa có gì được đăng lên Instagram.`); load(); return; }
    await runQueue(created);
  }

  /** Sửa caption và khung của bài còn trong hàng chờ. Đổi khung thì ghép lại ảnh mới rồi bỏ ảnh cũ. */
  async function savePost(post: Post, caption: string, f: FramePick) {
    const p = prodBy.get(post.product_code);
    const redo = !!p?.images.length && (!same(f, postPick(post)) || stale(post, p.images));
    try {
      if (redo) {
        setMaking("Đang ghép lại khung…");
        await remakeCover(post, p, f, caption);
      } else {
        const { data, error } = await sb().from("ig_posts").update({ caption }).eq("id", post.id).in("status", ["queued", "failed"]).select("id");
        if (error || !data?.length) throw new Error(error?.message ?? "bài này đang đăng hoặc đã đăng");
      }
      setMsg("Đã lưu bài."); load();
    } catch (e) { setMsg(`Không lưu được bài: ${(e as Error).message}`); }
    setMaking("");
  }

  async function removePost(p: Post) {
    if (!confirm(`Bỏ ${p.product_code} khỏi hàng chờ?`)) return;
    const { error } = await sb().from("ig_posts").delete().eq("id", p.id).neq("status", "posted");
    if (error) setMsg(error.message); else { await removeFramed([p.cover]); load(); }
  }
  async function resetStuck(p: Post) {
    // bài "đang đăng" quá 5 phút (vd. tắt trang giữa chừng) → cho đăng lại. Kiểm tra trên Instagram trước để khỏi đăng trùng.
    const { error } = await sb().from("ig_posts").update({ status: "failed", error: "Bị gián đoạn khi đang đăng. Kiểm tra trên Instagram trước khi đăng lại để tránh trùng." }).eq("id", p.id).eq("status", "posting");
    if (error) setMsg(error.message); else load();
  }

  /** Bỏ bài khỏi Chờ duyệt (skip) hoặc lấy lại. Chỉ động tới bài Instagram, đôi giày vẫn bán bình thường trên web. */
  async function setSkip(list: Prod[], skip: boolean) {
    const codes = list.map((p) => p.code);
    if (!codes.length) return;
    if (skip && codes.length > 1 && !confirm(`Xóa ${codes.length} bài khỏi Chờ duyệt?\n\nGiày vẫn còn trên web. Xóa nhầm thì lấy lại ở mục Đã xóa.`)) return;
    const { data, error } = await sb().from("products").update({ ig_skipped_at: skip ? new Date().toISOString() : null }).in("code", codes).select("code");
    if (error || !data?.length) { setMsg(`Chưa ${skip ? "xóa" : "lấy lại"} được bài: ${error?.message ?? "không có quyền"}`); return; }
    setDraft((x) => Object.fromEntries(Object.entries(x).filter(([code]) => !codes.includes(code))));
    await load();
    const what = data.length === 1 ? `bài ${data[0].code}` : `${data.length} bài`;
    setMsg(skip ? `Đã xóa ${what} khỏi Chờ duyệt, giày vẫn còn trên web. Xóa nhầm thì lấy lại ở mục Đã xóa.` : `Đã đưa ${what} về Chờ duyệt.`);
  }

  /** Mở bảng copy ảnh có khung. codes: các đôi chọn sẵn; để trống thì bảng mở đợt up mới nhất. */
  function openCopy(codes: string[] = []) {
    const items = prods.map((p): CopyItem => {
      const post = postsBy.get(p.code)?.[0]; // posts xếp mới nhất trước
      const base = { code: p.code, size: Number(p.size_eu), price: post?.price ?? d(p).price, status: p.status, at: p.published_at };
      const f = post?.frame ? postPick(post, p.images) : pickOf(p);
      if (!f.slot) return { ...base, path: storagePath(p.images[0]) }; // chủ shop chọn không dùng khung cho đôi này
      if (post?.cover && !stale(post, p.images)) return { ...base, path: post.cover };
      return { ...base, make: { frame: frames[f.slot], photo: p.images[0], text: frameText(p, f.name, base.price), adj: { pos: f.pos, zoom: f.zoom } } };
    });
    setCopying({ items, picked: codes });
  }

  /** Duyệt 1 bài ngay trong danh sách. */
  function approve(p: Prod) {
    if (confirm(`Đăng ${p.code} lên ${HANDLE[d(p).account]} với giá ${vnd(d(p).price)}?`)) submit([p], false);
  }

  const editDraft = editing?.kind === "draft" ? prodBy.get(editing.code) : undefined;
  const editPost = editing?.kind === "post" ? posts.find((x) => x.id === editing.id) : undefined;
  const editPostProd = editPost && prodBy.get(editPost.product_code);

  const owner = role === "owner";
  const allOn = todo.length > 0 && todo.every((p) => d(p).on);
  const toggleAll = () => setDraft((x) => { const n = { ...x }; for (const p of todo) n[p.code] = { ...d(p), on: !allOn }; return n; });

  return (
    <section>
      {fix && <FixPhotos key={fix} code={fix} onClose={() => setFix("")} onChanged={(m, removed) => { if (m) setMsg(m); if (removed) setEditing(null); load(); }} />}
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
              <li>Vào developers.facebook.com tạo 1 app loại Business, thêm Instagram → <b>API setup with Instagram login</b>, bấm <b>Add account</b> cho từng trang rồi <b>Generate token</b> và chép token (bắt đầu bằng IGAA…).</li>
              <li>Vào Vercel → dự án web → Settings → Environment Variables, thêm <code>IG_TOKEN_MEN</code> (@giaycurich.sg) và <code>IG_TOKEN_WOMEN</code> (@giaycuxinh.sg), rồi bấm Redeploy. Không dán token vào chat.</li>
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

      <IgFrames frames={frames} custom={custom} canEdit={role === "owner"} photo={prods[0]?.images[0]} onChange={setCustom} />

      {(["men", "women"] as Acc[]).filter((a) => lockedTo(a)).map((a) => (
        <p key={a} className="adm-msg">Instagram đang giới hạn {HANDLE[a]}. Web tạm khóa nút đăng của trang này tới <b>{new Date(lockedTo(a)).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}</b>. Các bài chưa đăng vẫn nằm trong Hàng chờ.</p>
      ))}
      {accs && !connected("men") && !connected("women") && <p className="adm-msg adm-ig-demo">Chưa kết nối Instagram nên <b>chưa đăng được bài</b>. Bạn vẫn xem và sửa bài được; kết nối xong thì bấm duyệt.</p>}
      {msg && !(view === "todo" && todo.length > 0) && <p className="adm-msg">{msg}</p>}

      <div className="adm-chips">
        <button className={view === "todo" ? "is-on" : ""} onClick={() => setView("todo")}>Chờ duyệt ({todo.length})</button>
        <button className={view === "queue" ? "is-on" : ""} onClick={() => setView("queue")}>Hàng chờ / lỗi ({queue.length})</button>
        <button className={view === "done" ? "is-on" : ""} onClick={() => setView("done")}>Đã đăng 2 ngày qua ({done.length})</button>
        {(skipped.length > 0 || view === "gone") && <button className={view === "gone" ? "is-on" : ""} onClick={() => setView("gone")}>Đã xóa ({skipped.length})</button>}
      </div>

      {prods.length > 0 && <div className="adm-row"><button className="adm-btn adm-btn--ghost" onClick={() => openCopy()}>Copy ảnh có khung theo đợt up</button></div>}

      {log.length > 0 && (
        <div className="adm-card">
          <ul className="adm-log">{log.map((l, i) => <li key={i}>{l}</li>)}</ul>
          {running && <button className="adm-btn adm-btn--ghost" onClick={() => { stop.current = true; }}>Dừng sau bài này</button>}
          {!running && <button className="adm-link" onClick={() => setLog([])}>Ẩn</button>}
        </div>
      )}

      {view === "todo" && (
        <>
          {todo.length === 0 ? <p className="adm-empty">Không còn bài nào chờ duyệt. Đôi còn hàng vừa có ảnh là bài tự hiện ở đây.</p> : (
            <>
              <div className="adm-row adm-ig-head">
                <label><input type="checkbox" checked={allOn} onChange={toggleAll} /> Chọn tất cả ({todo.length})</label>
                <label><input type="checkbox" checked={syncPrice} onChange={(e) => setSyncPrice(e.target.checked)} /> Giá sửa ở đây cũng đổi trên web</label>
              </div>
              <p className="adm-note">{owner ? "Mỗi đôi vừa có ảnh là có sẵn 1 bài ở đây. Chỉ khi bạn bấm duyệt thì bài mới lên Instagram." : "Bạn sửa bài và lưu vào hàng chờ được, chủ shop sẽ duyệt đăng."}</p>
              <div className="adm-ig-grid">
                {todo.map((p) => {
                  const x = d(p), f = pickOf(p);
                  return (
                    <article key={p.code} className={`adm-ig-card ${x.on ? "is-on" : ""}`}>
                      <div className="adm-ig-cardhead">
                        <label className="adm-ig-pick"><input type="checkbox" checked={x.on} onChange={(e) => setD(p, { on: e.target.checked })} /> <b>{p.code}</b> <small>{Math.min(10, p.images.length + (f.slot ? 1 : 0))} ảnh</small></label>
                        <button type="button" className="adm-link adm-link--red" aria-label={`Xóa bài ${p.code}`} disabled={running || !!making} onClick={() => setSkip([p], true)}>Xóa</button>
                      </div>
                      <button type="button" className="adm-ig-thumb" aria-label={`Xem bài ${p.code}`} onClick={() => setEditing({ kind: "draft", code: p.code })}>
                        {f.slot ? <FrameThumb frame={frames[f.slot]} photo={p.images[0]} text={frameText(p, f.name, x.price)} adj={f} label={`Ảnh đầu có khung của ${p.code}`} />
                          // eslint-disable-next-line @next/next/no-img-element
                          : <img src={p.images[0]} alt="" loading="lazy" />}
                      </button>
                      <p>{p.name} · EU {fmtSize(Number(p.size_eu))}</p>
                      <p className="adm-ig-cap">{captionOf(p)}</p>
                      <div className="adm-ig-ctl">
                        <label>Giá (đ)<input type="number" inputMode="numeric" step="1000" value={x.price || ""} onChange={(e) => setPrice(p, Number(e.target.value))} /></label>
                        <label>Trang
                          <select value={x.account} onChange={(e) => setD(p, { account: e.target.value as Acc })}>
                            <option value="men">{HANDLE.men}</option><option value="women">{HANDLE.women}</option>
                          </select>
                        </label>
                        <button type="button" className="adm-btn adm-btn--ghost" onClick={() => setEditing({ kind: "draft", code: p.code })}>Xem / sửa bài</button>
                        {owner && <button type="button" className="adm-btn" disabled={running || !!making || !ready(x.account)} onClick={() => approve(p)}>Duyệt & đăng</button>}
                      </div>
                    </article>
                  );
                })}
              </div>
              {(picked.length > 0 || log.length > 0 || msg || making) && <div className="adm-ig-go">
                {msg && <p className="adm-ig-last" role="status">{msg}</p>}
                {log.length > 0 && <p className="adm-ig-last" role="status">{log[log.length - 1] === DONE && log.length > 1 ? log[log.length - 2] : log[log.length - 1]}</p>}
                {owner && picked.length > 1 && <select value={gap} onChange={(e) => setGap(Number(e.target.value))}>{GAPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}
                {making && <p className="adm-ig-last" role="status">{making}</p>}
                {picked.length > 0 && <><button className="adm-btn adm-btn--ghost adm-ig-copy" disabled={!!making} onClick={() => openCopy(picked.map((p) => p.code))}>{`Copy ${picked.length} ảnh khung`}</button>
                <button className="adm-btn adm-btn--ghost adm-ig-del" disabled={running || !!making} onClick={() => setSkip(picked, true)}>{`Xóa ${picked.length} bài`}</button>
                <button className="adm-btn adm-btn--ghost" disabled={running || !!making} onClick={() => submit(picked, true)}>{`Lưu ${picked.length} đôi để sau`}</button>
                {owner && <button className="adm-btn" disabled={running || !!making || !anyReady} onClick={() => submit(picked, false)}>
                  {running ? "Đang đăng…" : `Duyệt & đăng ${picked.length} đôi`}
                </button>}</>}
              </div>}
            </>
          )}
        </>
      )}

      {view === "queue" && (
        queue.length === 0 ? <p className="adm-empty">Hàng chờ trống.</p> : (
          <>
            <div className="adm-row adm-ig-head">
              {!owner && <p className="adm-note">Các bài đã lưu, chờ chủ shop duyệt đăng.</p>}
              {owner && <><select value={gap} onChange={(e) => setGap(Number(e.target.value))}>{GAPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              <button className="adm-btn" disabled={running || !queue.some((x) => (x.status === "queued" || x.status === "failed") && ready(x.account))}
                onClick={() => runQueue(queue.filter((x) => (x.status === "queued" || x.status === "failed") && ready(x.account)).reverse())}>
                {running ? "Đang đăng…" : "Duyệt & đăng các bài trong hàng chờ"}
              </button></>}
            </div>
            <PostList list={queue} prodBy={prodBy} onRemove={removePost} onReset={resetStuck} onEdit={(p) => setEditing({ kind: "post", id: p.id })} running={running} now={loadedAt} />
          </>
        )
      )}

      {view === "done" && (done.length === 0 ? <p className="adm-empty">Không có bài nào đăng trong 2 ngày qua.</p> : <PostList list={done} prodBy={prodBy} running={running} now={loadedAt} />)}

      {view === "gone" && (skipped.length === 0 ? <p className="adm-empty">Chưa có bài nào bị xóa.</p> : (
        <>
          <p className="adm-note">Các đôi này vẫn bán trên web, chỉ không có bài Instagram chờ duyệt.</p>
          {skipped.length > 1 && <div className="adm-row adm-ig-head"><button className="adm-btn adm-btn--ghost" onClick={() => setSkip(skipped, false)}>Lấy lại tất cả ({skipped.length})</button></div>}
          <div className="adm-plist">
            {skipped.map((p) => (
              <article key={p.code} className="adm-prod adm-ig-post">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.images[0]} alt="" loading="lazy" />
                <div><b>{p.code}</b><p>{p.name} · EU {fmtSize(Number(p.size_eu))} · {vnd(p.price)}</p></div>
                <div className="adm-prod__act"><button className="adm-btn adm-btn--ghost" onClick={() => setSkip([p], false)}>Lấy lại</button></div>
              </article>
            ))}
          </div>
        </>
      ))}

      {copying && <CopyFramed items={copying.items} picked={copying.picked} onClose={() => setCopying(null)} />}
      {editDraft && (
        <IgEditor key={editDraft.code} code={editDraft.code} handle={HANDLE[d(editDraft).account]} images={editDraft.images} caption={captionOf(editDraft)}
          frames={frames} text={frameText(editDraft, "", d(editDraft).price)} onFixPhotos={() => setFix(editDraft.code)} pick={pickOf(editDraft)} auto={autoFrame(editDraft)}
          template={fillCaption(tpl[d(editDraft).account], editDraft, d(editDraft).price)} onClose={() => setEditing(null)}
          onSave={(c, f) => { const base = fillCaption(tpl[d(editDraft).account], editDraft, d(editDraft).price); setD(editDraft, { on: true, caption: c === base ? undefined : c, frame: same(f, autoFrame(editDraft)) ? undefined : f }); setEditing(null); }} />
      )}
      {editPost && (
        <IgEditor key={editPost.id} code={editPost.product_code} handle={HANDLE[editPost.account]} images={editPostProd?.images ?? []} caption={editPost.caption}
          frames={frames} text={editPostProd && frameText(editPostProd, "", editPost.price)} onFixPhotos={editPostProd && !running ? () => setFix(editPost.product_code) : undefined} pick={postPick(editPost, editPostProd?.images)} auto={editPostProd && autoFrame(editPostProd)}
          onClose={() => setEditing(null)} onSave={(c, f) => { savePost(editPost, c, f); setEditing(null); }} />
      )}
    </section>
  );
}

function PostList({ list, prodBy, onRemove, onReset, onEdit, running, now }: { list: Post[]; onEdit?: (p: Post) => void; prodBy: Map<string, Prod>; onRemove?: (p: Post) => void; onReset?: (p: Post) => void; running: boolean; now: number }) {
  const stuck = (p: Post) => p.status === "posting" && now - new Date(p.created_at).getTime() > 5 * 60000;
  return (
    <div className="adm-plist">
      {list.map((x) => {
        const p = prodBy.get(x.product_code);
        return (
          <article key={x.id} className="adm-prod adm-ig-post">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={(x.status !== "posted" && stale(x, p?.images) ? p?.images[0] : x.cover ? publicImageUrl(x.cover) : p?.images[0]) || undefined} alt="" loading="lazy" />
            <div>
              <b>{x.product_code}</b> → {HANDLE[x.account]}{" "}
              {x.status === "posted" ? <span className="adm-tag">đã đăng</span>
                : x.status === "failed" ? <span className="adm-tag adm-tag--red">lỗi</span>
                : x.status === "posting" ? <span className="adm-tag adm-tag--warn">đang đăng</span>
                : <span className="adm-tag adm-tag--warn">chờ đăng</span>}
              <p>{p?.name ?? ""} · {vnd(x.price)}</p>
              {x.error && <small className="adm-ig-err">{x.error}</small>}
              {x.status !== "posted" && p && !p.images.length && <small className="adm-ig-err">Đã gỡ ảnh sai, đang chờ ảnh đúng nên chưa đăng được</small>}
              {x.status !== "posted" && x.frame?.photo && stale(x, p?.images) && <small>Ảnh vừa đổi, khung sẽ tự ghép lại khi đăng</small>}
              {x.posted_at && <small>{new Date(x.posted_at).toLocaleString("vi-VN")}</small>}
            </div>
            <div className="adm-prod__act">
              {x.permalink && <a className="adm-btn adm-btn--ghost" href={x.permalink} target="_blank" rel="noreferrer">Xem bài</a>}
              {onEdit && x.status !== "posting" && <button className="adm-btn adm-btn--ghost" disabled={running} onClick={() => onEdit(x)}>Xem / sửa bài</button>}
              {onRemove && x.status !== "posting" && <button className="adm-link adm-link--red" disabled={running} onClick={() => onRemove(x)}>Bỏ khỏi hàng chờ</button>}
              {onReset && stuck(x) && <button className="adm-link" disabled={running} onClick={() => onReset(x)}>Bị kẹt? Cho đăng lại</button>}
            </div>
          </article>
        );
      })}
    </div>
  );
}
