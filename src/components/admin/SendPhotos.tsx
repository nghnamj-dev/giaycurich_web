"use client";
/** Tab "Gửi khách": lọc đôi còn hàng theo size hoặc mã, chọn ảnh rồi copy để dán vào Zalo, Messenger… */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { sb } from "@/lib/sb-browser";
import { fmtSize, vnd } from "@/lib/format";
import { copySheet, copySingles, isWindows, loadShot, type Shot } from "./copyPhotos";

type Row = { code: string; size_eu: number; price: number; images: string[]; locked_until: string | null };
const SHEET_BEST = 9; // quá số này mỗi ảnh trong ảnh gộp bị nhỏ đi

const bySize = (list: Row[], size: number | null) => list.filter((p) => size === null || Number(p.size_eu) === size);
function byCode(list: Row[], q: string) {
  const words = q.toUpperCase().split(/[\s,;]+/).filter(Boolean);
  return list.filter((p) => words.some((w) => p.code.toUpperCase().includes(w)));
}
const codes = (list: Row[]) => new Set(list.map((p) => p.code));

export function SendPhotos() {
  const [all, setAll] = useState<Row[] | null>(null);
  const [size, setSize] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set()); // mã các đôi đang chọn
  const [openCode, setOpenCode] = useState<string | null>(null); // đôi đang xem ảnh chi tiết
  const [shots, setShots] = useState<Set<string>>(new Set()); // ảnh đang chọn của đôi đó
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [warn, setWarn] = useState(false);
  const [win, setWin] = useState(false);
  const started = useRef(false);
  const listScroll = useRef(0);

  const load = useCallback(async () => {
    const { data, error } = await sb().from("products").select("code,size_eu,price,images,locked_until")
      .eq("status", "available").eq("is_sample", false).order("code");
    if (error) { setMsg(`Lỗi tải giày: ${error.message}`); return; }
    const now = new Date();
    const rows = (data as Row[]).filter((p) => p.images.length > 0 && !(p.locked_until && new Date(p.locked_until) > now));
    setAll(rows);
    if (started.current) return;
    started.current = true; // lần đầu: mở sẵn size đang có nhiều đôi nhất
    setWin(isWindows());
    const count = new Map<number, number>();
    for (const p of rows) count.set(Number(p.size_eu), (count.get(Number(p.size_eu)) ?? 0) + 1);
    const top = [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null;
    setSize(top);
    setPicked(codes(bySize(rows, top)));
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- tải dữ liệu từ máy chủ (bất đồng bộ)
    load();
    // quay lại trang sau khi sang Zalo: tải lại để không gửi đôi vừa bán
    const back = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [load]);

  const rows = useMemo(() => all ?? [], [all]);
  const sizes = useMemo(() => [...new Set(rows.map((p) => Number(p.size_eu)))].sort((a, b) => a - b), [rows]);
  const shown = useMemo(() => (q.trim() ? byCode(rows, q) : bySize(rows, size)), [rows, q, size]);
  const open = openCode ? rows.find((p) => p.code === openCode) ?? null : null;

  const list: Shot[] = useMemo(() => {
    const shot = (p: Row, url: string): Shot => ({ url, code: p.code, size: Number(p.size_eu), price: p.price });
    return open ? open.images.filter((u) => shots.has(u)).map((u) => shot(open, u))
      : shown.filter((p) => picked.has(p.code)).map((p) => shot(p, p.images[0]));
  }, [open, shots, shown, picked]);
  const n = list.length;
  // tải trước khi chọn ít ảnh, để bấm copy là có ngay
  useEffect(() => { if (list.length <= 12) list.forEach((s) => { loadShot(s.url).catch(() => {}); }); }, [list]);

  const keys = open ? open.images : shown.map((p) => p.code);
  const chosen = open ? shots : picked;
  const setChosen = open ? setShots : setPicked;
  const on = keys.filter((k) => chosen.has(k)).length;
  const flip = (k: string) => { setMsg(""); setChosen((old) => { const s = new Set(old); if (!s.delete(k)) s.add(k); return s; }); };

  function pickSize(s: number | null) { setQ(""); setSize(s); setPicked(codes(bySize(rows, s))); setMsg(""); }
  function search(v: string) { setQ(v); setPicked(codes(v.trim() ? byCode(rows, v) : bySize(rows, size))); setMsg(""); }
  function show(p: Row) { listScroll.current = window.scrollY; setOpenCode(p.code); setShots(new Set(p.images)); setMsg(""); window.scrollTo(0, 0); }
  function close() { setOpenCode(null); setMsg(""); requestAnimationFrame(() => window.scrollTo(0, listScroll.current)); }

  async function run(job: () => Promise<string>) {
    setBusy(true); setMsg("Đang copy…");
    try { setMsg(await job()); } catch (e) { setMsg(`Không copy được: ${(e as Error).message}`); }
    setBusy(false);
  }
  const sheet = () => { setWarn(false); run(async () => { await copySheet(list); return `Đã copy 1 ảnh gộp từ ${n} ảnh. Sang ứng dụng nhắn tin và dán.`; }); };

  if (!all) return <p className="adm-empty">{msg || "Đang tải…"}</p>;
  const what = open ? "ảnh" : "đôi";

  return (
    <section>
      {open ? (
        <div className="adm-send__head">
          <button className="adm-btn adm-btn--ghost" onClick={close}>← Quay lại danh sách</button>
          <h2>{open.code} · size {fmtSize(Number(open.size_eu))} · {vnd(open.price)} · {open.images.length} ảnh</h2>
        </div>
      ) : (
        <>
          <div className="adm-bar">
            <h2>Gửi khách</h2>
            <input className="adm-search" type="search" placeholder="Tìm theo mã, vd. 2478 hoặc 2478 2483" value={q} onChange={(e) => search(e.target.value)} />
          </div>
          <p className="adm-note">Chỉ hiện đôi còn hàng. Bấm vào ảnh để xem ảnh chi tiết, bấm ô tròn ở góc để chọn hoặc bỏ chọn.</p>
          {win && <p className="adm-note">Dùng máy này lần đầu? <a href="/cai-copy-anh-gcr.bat" download>Tải chương trình copy ảnh rời</a>, mở file vừa tải để cài một lần.</p>}
          <div className="adm-chips">
            <button className={!q.trim() && size === null ? "is-on" : ""} onClick={() => pickSize(null)}>Tất cả ({rows.length})</button>
            {sizes.map((s) => <button key={s} className={!q.trim() && size === s ? "is-on" : ""} onClick={() => pickSize(s)}>{fmtSize(s)} ({bySize(rows, s).length})</button>)}
          </div>
        </>
      )}

      {keys.length > 0 ? (
        <label className="adm-send__all">
          <input type="checkbox" checked={on === keys.length} ref={(el) => { if (el) el.indeterminate = on > 0 && on < keys.length; }}
            onChange={(e) => { setMsg(""); setChosen(new Set(e.target.checked ? keys : [])); }} />
          {on === keys.length ? "Bỏ chọn tất cả" : "Chọn tất cả"} ({on}/{keys.length})
        </label>
      ) : <p className="adm-empty">{q.trim() ? "Không có đôi còn hàng nào khớp mã này." : "Chưa có đôi còn hàng nào có ảnh."}</p>}

      <div className={`adm-send__grid ${open ? "is-detail" : ""}`}>
        {open
          ? open.images.map((u, i) => <Tile key={u} src={u} label={`Ảnh ${i + 1}`} on={shots.has(u)} onFlip={() => flip(u)} onOpen={() => flip(u)} />)
          : shown.map((p) => <Tile key={p.code} src={p.images[0]} label={`${p.code} · ${fmtSize(Number(p.size_eu))} · ${vnd(p.price)}`} on={picked.has(p.code)} onFlip={() => flip(p.code)} onOpen={() => show(p)} />)}
      </div>

      <div className="adm-send__go">
        <b role="status">{msg || (n ? `Đã chọn ${n} ${what}.` : `Chưa chọn ${what} nào.`)}</b>
        <div>
          <button className="adm-btn" disabled={!n || busy} onClick={() => run(() => copySingles(list))}>Copy {n} ảnh rời</button>
          <button className="adm-btn adm-btn--ghost" disabled={!n || busy} onClick={() => (n > SHEET_BEST ? setWarn(true) : sheet())}>Copy 1 ảnh gộp</button>
        </div>
      </div>

      {warn && (
        <div className="adm-modal adm-send__warn" onClick={() => setWarn(false)}>
          <div className="adm-card" role="alertdialog" aria-modal="true" aria-labelledby="send-warn" onClick={(e) => e.stopPropagation()}>
            <h3 id="send-warn">Nên gộp tối đa {SHEET_BEST} ảnh để có chất lượng cao nhất</h3>
            <p>Bạn đang chọn {n} ảnh.</p>
            <div>
              <button className="adm-btn adm-btn--ghost" onClick={() => setWarn(false)}>Quay lại</button>
              <button className="adm-btn" autoFocus onClick={sheet}>Tiếp tục</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

/** Một ô ảnh: bấm ảnh để mở, bấm ô tròn để chọn. */
function Tile({ src, label, on, onFlip, onOpen }: { src: string; label: string; on: boolean; onFlip: () => void; onOpen: () => void }) {
  return (
    <div className={`adm-send__it ${on ? "is-on" : ""}`}>
      <button className="adm-send__open" onClick={onOpen}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" loading="lazy" crossOrigin="anonymous" />
        <span>{label}</span>
      </button>
      <button className="adm-send__tick" aria-pressed={on} aria-label={`Chọn ${label}`} onClick={onFlip}><i>{on ? "✓" : ""}</i></button>
    </div>
  );
}
