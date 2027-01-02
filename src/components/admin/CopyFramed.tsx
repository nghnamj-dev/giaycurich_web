"use client";
/**
 * Bảng "Copy ảnh có khung": lấy ảnh đầu đã ghép khung của nhiều đôi một lúc, theo từng đợt up (các đôi lên web cùng ngày).
 * Đôi đã có bài Instagram thì dùng đúng ảnh khung của bài; đôi chưa có bài thì ghép tại đây.
 * Ảnh phải chuẩn bị xong TRƯỚC khi bấm nút: trình duyệt chỉ cho copy / chia sẻ ngay lúc bấm.
 *  - Windows: chương trình copy ảnh (gcrcopy) chỉ tải được ảnh trong kho, nên ảnh vừa ghép được lưu vào kho trước.
 *  - iPhone / máy khác: mở bảng Chia sẻ (Lưu hình ảnh, Zalo…), vì các máy này không dán được nhiều ảnh rời một lần.
 */
import { useEffect, useMemo, useState } from "react";
import { sb, publicImageUrl } from "@/lib/sb-browser";
import { fmtSize } from "@/lib/format";
import { copyByApp, copySheet, copySingles, isSafari, isWindows, type Shot } from "./copyPhotos";
import { framedJpeg, loadPhoto, type FrameDef, type FramePick, type FrameText } from "./frames";

type Make = { frame: FrameDef; photo: string; text: FrameText; adj: Pick<FramePick, "pos" | "zoom"> };
/** path: ảnh đã có sẵn trong kho. make: chưa có, phải ghép. at: lúc đôi lên web. */
export type CopyItem = { code: string; size: number; price: number; status: string; at: string } & ({ path: string; make?: undefined } | { path?: undefined; make: Make });
type Ready = { src: string; path?: string; file?: File; err?: string };

const PICKED = "chon";
const STATUS: Record<string, string> = { sold: "đã bán", held: "đang giữ" };
const dayOf = (at: string) => new Date(at).toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
const dayName = (d: string) => { const [y, m, n] = d.split("-"); return `Đợt ${n}/${m}${y === dayOf(new Date().toISOString()).slice(0, 4) ? "" : `/${y}`}`; };

/** Lưu ảnh vừa ghép vào kho. Tên file tính từ nội dung, nên copy lại lần sau không sinh thêm file. */
async function store(code: string, m: Make, blob: Blob): Promise<string> {
  const price = m.frame.fields.some((f) => f.bind === "price") ? m.text.price : 0;
  const sum = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([m.frame, m.photo, { ...m.text, price }, m.adj])));
  const path = `${code}/khung-${[...new Uint8Array(sum)].slice(0, 5).map((b) => b.toString(16).padStart(2, "0")).join("")}.jpg`;
  const { error } = await sb().storage.from("products").upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000", upsert: true });
  if (error) throw error;
  return path;
}

async function prepareItem(it: CopyItem, win: boolean): Promise<Ready> {
  if (win) {
    const path = it.path ?? await store(it.code, it.make!, await framedJpeg(it.make!.frame, it.make!.photo, it.make!.text, it.make!.adj));
    return { src: `${publicImageUrl(path)}?khung`, path };
  }
  let blob: Blob;
  if (it.make) blob = await framedJpeg(it.make.frame, it.make.photo, it.make.text, it.make.adj);
  else if (/\.jpe?g$/i.test(it.path)) {
    const r = await fetch(`${publicImageUrl(it.path)}?khung`);
    if (!r.ok) throw new Error("Không tải được ảnh");
    blob = await r.blob();
  } else { // WebP: nhiều ứng dụng chat không nhận
    const bmp = await loadPhoto(publicImageUrl(it.path));
    const c = Object.assign(document.createElement("canvas"), { width: bmp.width, height: bmp.height });
    c.getContext("2d")!.drawImage(bmp, 0, 0); bmp.close();
    blob = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("Máy này không xuất được ảnh"))), "image/jpeg", 0.95));
    c.width = c.height = 0;
  }
  return { src: URL.createObjectURL(blob), file: new File([blob], `${it.code}-size-${fmtSize(it.size).replace(/[^\d]+/g, "-")}.jpg`, { type: "image/jpeg" }) };
}

export function CopyFramed({ items, picked, onClose }: { items: CopyItem[]; picked: string[]; onClose: () => void }) {
  const [win] = useState(isWindows);
  const days = useMemo(() => [...new Set(items.map((x) => dayOf(x.at)))].sort().reverse(), [items]);
  const inTab = (t: string) => items.filter((x) => (t === PICKED ? picked.includes(x.code) : dayOf(x.at) === t));
  // đôi đã bán hoặc khách đang giữ: vẫn hiện nhưng không chọn sẵn, để khỏi gửi nhầm cho khách
  const preset = (t: string) => new Set(inTab(t).filter((x) => t === PICKED || x.status === "available").map((x) => x.code));
  const [tab, setTab] = useState(picked.length ? PICKED : days[0] ?? "");
  const [on, setOn] = useState(() => preset(tab));
  const [ready, setReady] = useState<Record<string, Ready>>({});
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);
  const shown = inTab(tab);

  // chuẩn bị lần lượt ảnh của đợt đang xem; đổi đợt thì dừng, ảnh đã xong vẫn giữ lại
  useEffect(() => {
    let live = true;
    const todo = shown.filter((x) => !ready[x.code] || ready[x.code].err);
    const work = async () => {
      for (let it = todo.shift(); it && live; it = todo.shift()) {
        const code = it.code;
        const r = await prepareItem(it, win).catch((e): Ready => ({ src: "", err: (e as Error).message || "không tạo được ảnh" }));
        if (live) setReady((x) => ({ ...x, [code]: r }));
        else if (r.file) URL.revokeObjectURL(r.src);
      }
    };
    work(); work();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ chạy lại khi đổi đợt hoặc bấm Thử lại
  }, [tab, items, win, round]);
  // đóng bảng → bỏ ảnh khỏi bộ nhớ
  const [urls] = useState(() => new Set<string>());
  useEffect(() => { Object.values(ready).forEach((r) => { if (r.file) urls.add(r.src); }); }, [ready, urls]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);

  const list = shown.filter((x) => on.has(x.code));
  const n = list.length;
  const okCount = list.filter((x) => ready[x.code] && !ready[x.code].err).length;
  const failed = list.filter((x) => ready[x.code]?.err);
  const canGo = n > 0 && okCount === n && !busy;
  const shots = (): Shot[] => list.map((x) => ({ url: ready[x.code].src, code: x.code, size: x.size, price: x.price }));

  const go = (t: string) => { setTab(t); setOn(preset(t)); setMsg(""); };
  const flip = (code: string) => { setMsg(""); setOn((old) => { const s = new Set(old); if (!s.delete(code)) s.add(code); return s; }); };

  async function run(job: () => string | Promise<string>) {
    setBusy(true); setMsg("");
    try { setMsg(await job()); }
    catch (e) { if ((e as Error).name !== "AbortError") setMsg(`Chưa lấy được ảnh: ${(e as Error).message}`); } // AbortError: tự đóng bảng Chia sẻ
    setBusy(false);
  }
  async function share(): Promise<string> {
    const files = list.map((x) => ready[x.code].file!);
    if (navigator.canShare?.({ files: files.slice(0, 1) })) {
      if (!isSafari() && n > 10) return "Trình duyệt này chỉ chia sẻ được 10 ảnh mỗi lần, bạn bỏ bớt giúp nhé.";
      await navigator.share({ files });
      return `Đã chuyển ${n} ảnh sang bảng Chia sẻ.`;
    }
    for (const x of list) {
      Object.assign(document.createElement("a"), { href: ready[x.code].src, download: ready[x.code].file!.name }).click();
      await new Promise((r) => setTimeout(r, 200));
    }
    return `Đã tải ${n} ảnh về máy.`;
  }

  const status = msg || (failed.length ? `Chưa tạo được ảnh ${failed.map((x) => x.code).join(", ")}: ${ready[failed[0].code].err}`
    : !n ? "Chưa chọn đôi nào." : okCount < n ? `Đang chuẩn bị ảnh ${okCount}/${n}…` : `${n} ảnh đã sẵn sàng.`);

  return (
    <div className="adm-modal" onClick={onClose}>
      <div className="adm-card adm-igc" role="dialog" aria-modal="true" aria-labelledby="igc-title" onClick={(e) => e.stopPropagation()}>
        <div className="adm-igc__top"><h3 id="igc-title">Copy ảnh có khung</h3><button className="adm-x" aria-label="Đóng" onClick={onClose}>×</button></div>
        <div className="adm-chips">
          {picked.length > 0 && <button className={tab === PICKED ? "is-on" : ""} onClick={() => go(PICKED)}>Đang chọn ({picked.length})</button>}
          {days.map((t) => <button key={t} className={tab === t ? "is-on" : ""} onClick={() => go(t)}>{dayName(t)} ({inTab(t).length})</button>)}
        </div>
        {win && <p className="adm-note">Dùng máy này lần đầu? <a href="/cai-copy-anh-gcr.bat" download>Tải chương trình copy ảnh rời</a>, mở file vừa tải để cài một lần.</p>}
        <label className="adm-send__all">
          <input type="checkbox" checked={n > 0 && n === shown.length} ref={(el) => { if (el) el.indeterminate = n > 0 && n < shown.length; }}
            onChange={(e) => { setMsg(""); setOn(new Set(e.target.checked ? shown.map((x) => x.code) : [])); }} />
          Chọn tất cả ({n}/{shown.length})
        </label>
        <div className="adm-send__grid">
          {shown.map((x) => {
            const r = ready[x.code], sel = on.has(x.code);
            return (
              <button key={x.code} type="button" className={`adm-send__it adm-igc__it ${sel ? "is-on" : ""}`} aria-pressed={sel} aria-label={`Chọn ${x.code}`} onClick={() => flip(x.code)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {r?.src ? <img src={r.src} alt="" crossOrigin="anonymous" /> : <i className="adm-igc__wait">{r?.err ? "lỗi" : "…"}</i>}
                <span>{x.code} · {fmtSize(x.size)}{STATUS[x.status] && <em> · {STATUS[x.status]}</em>}</span>
                <b aria-hidden>{sel ? "✓" : ""}</b>
              </button>
            );
          })}
        </div>
        <div className="adm-send__go">
          <b role="status">{status}</b>{failed.length > 0 && <> <button className="adm-link" onClick={() => { setMsg(""); setRound((x) => x + 1); }}>Thử lại</button></>}
          <div>
            {win ? <button className="adm-btn" disabled={!canGo} onClick={() => run(() => copyByApp(list.map((x) => ready[x.code].path ?? "")))}>Copy {n} ảnh rời</button>
              : <button className="adm-btn" disabled={!canGo} onClick={() => run(share)}>Lưu / gửi {n} ảnh</button>}
            {n === 1 && !win ? <button className="adm-btn adm-btn--ghost" disabled={!canGo} onClick={() => run(() => copySingles(shots()))}>Copy ảnh</button>
              : <button className="adm-btn adm-btn--ghost" disabled={!canGo} onClick={() => run(async () => { await copySheet(shots()); return `Đã copy 1 ảnh gộp từ ${n} ảnh. Sang ứng dụng nhắn tin và dán.`; })}>Copy 1 ảnh gộp</button>}
          </div>
          {!win && <small className="adm-note">Bấm Lưu / gửi rồi chọn Lưu hình ảnh, hoặc chọn thẳng Zalo.</small>}
        </div>
      </div>
    </div>
  );
}
