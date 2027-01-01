"use client";
/** Quản lý giày: thêm / sửa, đổi trạng thái, up ảnh từng đôi hoặc up hàng loạt theo tên file <mã hàng>_1.jpg (vd. HH000026_1.jpg). */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { sb } from "@/lib/sb-browser";
import { vnd } from "@/lib/format";
import { sizeChart } from "@/data/size-chart";
import { parseName, uploadImage } from "./images";
import { cutCover } from "./cutout";
import { PhoneBulk } from "./PhoneBulk";
import { FixPhotos } from "./FixPhotos";
import { parseKiotViet, type KvParse } from "./kiotviet";
import type { Role } from "./AdminApp";

type Row = {
  code: string; name: string; brand: string; gender: "nam" | "nu" | "unisex"; size_eu: number; length_cm: number;
  price: number; condition_pct: number; images: string[]; cutout: string | null; status: "available" | "held" | "sold" | "hidden";
  locked_until: string | null; sold_at: string | null; published_at: string; note_vi: string | null; note_en: string | null; is_sample: boolean;
  imported_at?: string | null; import_row?: number | null;
};
const STATUS = { available: "Còn hàng", held: "Đang được giữ", sold: "Sold", hidden: "Ẩn khỏi web" } as const;
const empty = (code: string): Row => ({
  code, name: "", brand: "", gender: "unisex", size_eu: 40.5, length_cm: 25.5, price: 0, condition_pct: 90, images: [], cutout: null,
  status: "available", locked_until: null, sold_at: null, published_at: new Date().toISOString(), note_vi: null, note_en: null, is_sample: false,
});

/** Nhờ máy chủ up các ảnh nhân viên đã gửi trước vào nhóm Telegram cho mã vừa thêm. */
async function upHeldPhotos() {
  const { data } = await sb().auth.getSession();
  await fetch("/api/telegram/batch", { method: "POST", headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}` } }).catch(() => null);
}

export function Products({ role }: { role: Role }) {
  const [list, setList] = useState<Row[]>([]);
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<Row | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [fix, setFix] = useState("");
  const [msg, setMsg] = useState("");
  const [bulk, setBulk] = useState<string[]>([]);

  const load = useCallback(async () => {
    const { data, error } = await sb().from("products").select("*")
      // file KiotViet nhập gần nhất lên đầu, trong mỗi file theo đúng thứ tự dòng; đôi thêm tay (không qua file) xếp sau, mới nhất trước
      .order("imported_at", { ascending: false, nullsFirst: false }).order("import_row", { ascending: true }).order("published_at", { ascending: false });
    if (error) setMsg(`Lỗi tải giày: ${error.message}`); else setList(data as Row[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  // Tự nhờ máy chủ tách nền các đôi thật còn sót (vd. up qua Telegram lúc máy chủ bận) — 1 lần mỗi lần mở trang
  const [sweep, setSweep] = useState("");
  const swept = useRef(false);
  useEffect(() => {
    if (swept.current || !list.length) return;
    swept.current = true;
    const left = list.filter((p) => !p.is_sample && p.images.length > 0 && !p.cutout).length;
    if (!left) return;
    (async () => {
      setSweep(`✂️ Máy chủ đang tự tách nền ${left} đôi…`);
      const { data } = await sb().auth.getSession();
      const r = await fetch("/api/cutout", { method: "POST", headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}`, "Content-Type": "application/json" }, body: "{}" })
        .then((x) => x.json()).catch(() => null) as { done?: string[]; left?: number } | null;
      setSweep(r?.done?.length ? `✂️ Đã tự tách nền ${r.done.length} đôi${r.left ? `, còn ${r.left} đôi sẽ làm tiếp lần sau` : ""}.` : "");
      load();
    })();
  }, [list, load]);

  // gợi ý mã kế tiếp theo mã thật mới nhất (vd. HH000027 sau HH000026); sửa lại cho trùng KiotViet nếu cần
  const nextCode = useMemo(() => {
    const real = list.filter((p) => !p.is_sample).map((p) => p.code.match(/^(.*?)(\d+)$/)).filter(Boolean) as RegExpMatchArray[];
    if (!real.length) return "";
    const last = real.reduce((a, b) => (Number(b[2]) > Number(a[2]) ? b : a));
    return last[1] + String(Number(last[2]) + 1).padStart(last[2].length, "0");
  }, [list]);
  const [view, setView] = useState<"all" | "nophoto" | "nocut" | "available" | "sold">("all");
  const noPhoto = (p: Row) => p.images.length === 0;
  const noCut = (p: Row) => p.images.length > 0 && !p.cutout;
  const shown = list.filter((p) => (!q || `${p.code} ${p.name} ${p.brand}`.toLowerCase().includes(q.toLowerCase()))
    && (view === "all" || (view === "nophoto" ? noPhoto(p) : view === "nocut" ? noCut(p) : view === "sold" ? p.status === "sold" : p.status === "available")));
  const [upCode, setUpCode] = useState("");
  const [upMsg, setUpMsg] = useState<Record<string, string>>({});
  const [cutting, setCutting] = useState(false);

  /** Tách nền ảnh bìa (_1) của các đôi, lần lượt từng đôi, ngay trên máy này. */
  async function runCut(jobs: { code: string; cover: string }[]) {
    if (!jobs.length) return;
    setCutting(true);
    for (const [i, j] of jobs.entries()) {
      const pre = jobs.length > 1 ? `(${i + 1}/${jobs.length}) ` : "";
      try {
        await cutCover(j.code, j.cover, (st) => setUpMsg((m) => ({ ...m, [j.code]: `✂️ ${pre}${st}` })));
        setUpMsg((m) => ({ ...m, [j.code]: "✓ Đã tách nền ảnh bìa" }));
      } catch (e) {
        setUpMsg((m) => ({ ...m, [j.code]: `Tách nền lỗi: ${(e as Error).message}` }));
      }
    }
    setCutting(false);
    load();
  }
  async function revertCut(p: Row) {
    const { error } = await sb().from("products").update({ cutout: null, updated_at: new Date().toISOString() }).eq("code", p.code);
    if (error) setMsg(error.message); else { setUpMsg((m) => ({ ...m, [p.code]: "Đang dùng ảnh gốc" })); load(); }
  }

  /** Chọn ảnh trực tiếp cho 1 đôi (trên iPhone mở Thư viện ảnh, chọn nhiều ảnh; ảnh chọn trước = ảnh bìa). Ảnh được THÊM vào sau ảnh cũ. */
  async function addPhotos(p: Row, files: FileList | null) {
    if (!files?.length) return;
    const arr = Array.from(files);
    setUpCode(p.code);
    try {
      const start = p.images.length;
      const urls: string[] = [];
      for (const [i, f] of arr.entries()) {
        setUpMsg((m) => ({ ...m, [p.code]: `Đang up ${i + 1}/${arr.length}…` }));
        urls.push(await uploadImage(p.code, start + i + 1, f));
      }
      const show = p.status === "hidden" && p.images.length === 0;
      const { error } = await sb().from("products").update({ images: [...p.images, ...urls], cutout: p.images.length ? p.cutout : null, ...(show ? { status: "available" } : {}), updated_at: new Date().toISOString() }).eq("code", p.code);
      if (error) throw error;
      setUpMsg((m) => ({ ...m, [p.code]: `✓ Đã thêm ${urls.length} ảnh${show ? " · đã hiện lên web" : ""}` }));
      load();
      if (!p.images.length && urls.length) runCut([{ code: p.code, cover: urls[0] }]);
    } catch (e) {
      setUpMsg((m) => ({ ...m, [p.code]: `Lỗi: ${(e as Error).message}` }));
    } finally { setUpCode(""); }
  }
  const samples = list.filter((p) => p.is_sample).length;

  async function quickStatus(p: Row, status: Row["status"]) {
    const patch: Partial<Row> = { status, locked_until: null };
    if (status === "sold") patch.sold_at = p.sold_at ?? new Date().toISOString();
    if (status === "available") patch.sold_at = null;
    const { data, error } = await sb().from("products").update({ ...patch, updated_at: new Date().toISOString() }).eq("code", p.code).select("status").maybeSingle();
    if (error) { setMsg(error.message); return; }
    // cơ sở dữ liệu không cho đôi đang cọc tự mở bán lại
    setMsg(status === "available" && data?.status === "held" ? `${p.code} đang có khách cọc nên vẫn giữ. Khách bỏ thì vào Thêm → Giày cọc, bấm "Khách bỏ cọc".` : "");
    load();
  }

  /** Up hàng loạt: chọn nhiều ảnh tên HH000026_1.jpg, HH000026_2.jpg… web tự gắn vào đúng đôi (thay toàn bộ ảnh cũ của đôi đó). */
  async function bulkUpload(files: FileList | null) {
    if (!files?.length) return;
    const groups = new Map<string, { n: number; f: File }[]>();
    const bad: string[] = [];
    for (const f of Array.from(files)) {
      const k = parseName(f.name);
      if (!k) { bad.push(f.name); continue; }
      groups.set(k.code, [...(groups.get(k.code) ?? []), { n: k.n, f }]);
    }
    const log: string[] = bad.length ? [`Bỏ qua (tên không đúng dạng MãHàng_1, vd. HH000026_1): ${bad.join(", ")}`] : [];
    setBulk([...log, "Đang up…"]);
    const toCut: { code: string; cover: string }[] = [];
    for (const [code, items] of groups) {
      if (!list.some((p) => p.code === code)) { log.push(`${code}: chưa có đôi này, thêm thông tin giày trước rồi up lại`); continue; }
      try {
        items.sort((a, b) => a.n - b.n);
        const urls: string[] = [];
        for (const it of items) { urls.push(await uploadImage(code, it.n, it.f)); setBulk([...log, `${code}: đã up ${urls.length}/${items.length} ảnh…`]); }
        const cur = list.find((p) => p.code === code)!;
        const show = cur.status === "hidden" && cur.images.length === 0; // giày nhập từ KiotViet đang chờ ảnh → có ảnh thì tự lên web
        const { error } = await sb().from("products").update({ images: urls, cutout: null, ...(show ? { status: "available" } : {}), updated_at: new Date().toISOString() }).eq("code", code);
        if (error) throw error;
        log.push(`${code}: xong ${urls.length} ảnh ✓${show ? " · đã hiện lên web" : ""}`);
        if (urls.length) toCut.push({ code, cover: urls[0] });
      } catch (e) { log.push(`${code}: lỗi ${(e as Error).message}`); }
      setBulk([...log]);
    }
    setBulk([...log, toCut.length ? `Đã up xong. Đang tách nền ảnh bìa ${toCut.length} đôi (xem dưới từng đôi)…` : "Hoàn tất."]);
    load();
    await runCut(toCut);
    if (toCut.length) setBulk([...log, "Hoàn tất (đã tách nền ảnh bìa)."]);
  }

  async function removeSamples() {
    if (!confirm(`Xóa ${samples} đôi giày MẪU khỏi web? (Không ảnh hưởng giày thật bạn đã đăng.)`)) return;
    const { data: used } = await sb().from("orders").select("product_code");
    const keep = new Set((used ?? []).map((o) => o.product_code));
    const codes = list.filter((p) => p.is_sample && !keep.has(p.code)).map((p) => p.code);
    const { error } = await sb().from("products").delete().in("code", codes);
    if (error) setMsg(error.message); else { setMsg(`Đã xóa ${codes.length} đôi mẫu.`); load(); }
  }

  // Chủ shop xoá TẤT CẢ giày (để nhập lại file KiotViet từ đầu). Đôi đang có đơn chưa xong được giữ lại.
  async function removeAll() {
    const typed = prompt(`XÓA TẤT CẢ ${list.length} đôi giày khỏi web, kèm toàn bộ ảnh của chúng. Không hoàn tác được!\n(Đôi đang có đơn chờ trả / giữ giày / đã trả sẽ được giữ lại. Lịch sử đơn hàng vẫn còn.)\n\nGõ đúng chữ XOA HET rồi bấm OK để xóa:`);
    if (typed == null) return;
    if (typed.trim().toUpperCase() !== "XOA HET") { setMsg("Chưa xóa gì: phải gõ đúng chữ XOA HET."); return; }
    setMsg("Đang xóa…");
    const { data, error } = await sb().rpc("owner_delete_all_products", { p_confirm: "XOA HET" });
    if (error) { setMsg(`Lỗi: ${error.message}`); return; }
    const { deleted, kept } = data as { deleted: string[]; kept: string[] };
    // dọn ảnh trong kho ảnh (mỗi đôi 1 thư mục theo mã)
    let files = 0;
    for (const code of deleted) {
      const { data: objs } = await sb().storage.from("products").list(code, { limit: 100 });
      const paths = (objs ?? []).map((o) => `${code}/${o.name}`);
      if (paths.length && !(await sb().storage.from("products").remove(paths)).error) files += paths.length;
    }
    setMsg(`Đã xóa ${deleted.length} đôi giày và ${files} ảnh.${kept.length ? ` Giữ lại ${kept.length} đôi đang có đơn chưa xong: ${kept.join(", ")}.` : ""}`);
    load();
  }

  return (
    <section>
      <div className="adm-bar">
        <h2>Giày ({list.length})</h2>
        <input className="adm-search" placeholder="Tìm mã, tên, hãng…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="adm-btn" onClick={() => { setEdit(empty(nextCode)); setIsNew(true); }}>+ Thêm giày</button>
      </div>

      <details className="adm-tools">
        <summary>Công cụ: nhập file KiotViet · up ảnh hàng loạt từ máy tính{role === "owner" ? " · xóa tất cả giày" : ""}</summary>
      <div className="adm-card adm-bulk">
        <b>Up ảnh hàng loạt theo tên file (máy tính)</b>
        <p>Đặt tên ảnh theo mã hàng KiotViet: <code>HH000026_1.jpg</code>, <code>HH000026_2.jpg</code>… (ảnh _1 là ảnh bìa). Chọn nhiều ảnh của nhiều đôi cùng lúc, web tự nén và gắn đúng đôi. Ảnh mới sẽ <b>thay</b> ảnh cũ của đôi đó.</p>
        <input type="file" accept="image/*" multiple onChange={(e) => { bulkUpload(e.target.files); e.target.value = ""; }} />
        {bulk.length > 0 && <ul className="adm-log">{bulk.map((l, i) => <li key={i}>{l}</li>)}</ul>}
      </div>

      <KvImport list={list} onDone={load} />
      {role === "owner" && list.length > 0 && (
        <div className="adm-card adm-bulk">
          <b>Xóa tất cả giày</b>
          <p>Xóa hết {list.length} mã giày và ảnh trên web (vd. để nhập lại file KiotViet từ đầu). Không hoàn tác được. Đôi đang có đơn chưa xong sẽ được giữ lại; lịch sử đơn hàng vẫn còn.</p>
          <button className="adm-link adm-link--red" onClick={removeAll}>🗑 Xóa tất cả giày…</button>
        </div>
      )}
      </details>

      {role === "owner" && samples > 0 && (
        <p className="adm-msg">Đang có {samples} đôi giày mẫu. <button className="adm-link adm-link--red" onClick={removeSamples}>Xóa hết giày mẫu</button></p>
      )}
      {msg && <p className="adm-msg">{msg}</p>}
      {sweep && <p className="adm-msg">{sweep}</p>}

      <PhoneBulk list={list} onDone={load} />

      <div className="adm-chips">
        {([["all", "Tất cả"], ["nophoto", `Chưa có ảnh (${list.filter(noPhoto).length})`], ["nocut", `Chưa tách nền (${list.filter(noCut).length})`], ["available", "Còn hàng"], ["sold", "Sold"]] as const).map(([k, l]) => (
          <button key={k} className={view === k ? "is-on" : ""} onClick={() => setView(k)}>{l}</button>
        ))}
      </div>
      {view === "nocut" && list.some(noCut) && (
        <p className="adm-msg">Web tự tách nền các đôi này (sau khi bot up ảnh, khi mở trang này, và mỗi đêm). Muốn làm ngay thì bấm:{" "}
          <button className="adm-btn" disabled={cutting} onClick={() => runCut(list.filter(noCut).map((p) => ({ code: p.code, cover: p.images[0] })))}>
            {cutting ? "Đang tách…" : `✂️ Tách nền tất cả (${list.filter(noCut).length})`}
          </button>
        </p>
      )}
      <div className="adm-plist">
        {shown.map((p) => {
          const locked = p.locked_until && new Date(p.locked_until) > new Date();
          return (
            <article key={p.code} className={`adm-prod is-${p.status}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={p.cutout ? "is-cut" : ""} src={p.cutout || p.images[0] || ""} alt="" loading="lazy" />
              <div>
                <b>{p.code}</b> {p.is_sample && <span className="adm-tag">mẫu</span>} {locked && <span className="adm-tag adm-tag--warn">đang có người đặt</span>} {p.status === "hidden" && p.images.length === 0 && <span className="adm-tag adm-tag--warn">chờ ảnh</span>}
                <p>{p.name}</p>
                <small>EU {p.size_eu} · {p.length_cm} cm · {vnd(p.price)} · {p.images.length} ảnh</small>
              </div>
              <select value={p.status} onChange={(e) => quickStatus(p, e.target.value as Row["status"])}>
                {(Object.keys(STATUS) as Row["status"][]).map((s) => <option key={s} value={s}>{STATUS[s]}</option>)}
              </select>
              <div className="adm-prod__act">
                <label className={`adm-btn adm-pick ${upCode === p.code ? "is-busy" : ""}`}>
                  📷 {p.images.length ? "Thêm ảnh" : "Chọn ảnh"}
                  <input type="file" accept="image/*" multiple disabled={!!upCode} onChange={(e) => { addPhotos(p, e.target.files); e.target.value = ""; }} />
                </label>
                {p.images.length > 0 && <button className="adm-btn adm-btn--ghost" disabled={!!upCode || cutting} onClick={() => setFix(p.code)}>Sửa ảnh</button>}
                <button className="adm-btn adm-btn--ghost" onClick={() => { setEdit(p); setIsNew(false); }}>Sửa</button>
                {p.images.length > 0 && <button className="adm-btn adm-btn--ghost" disabled={cutting} onClick={() => runCut([{ code: p.code, cover: p.images[0] }])}>✂️ {p.cutout ? "Tách lại" : "Tách nền"}</button>}
                {p.cutout && <button className="adm-btn adm-btn--ghost" onClick={() => revertCut(p)}>Dùng ảnh gốc</button>}
              </div>
              {upMsg[p.code] && <small className="adm-prod__msg">{upMsg[p.code]}</small>}
            </article>
          );
        })}
      </div>

      {fix && <FixPhotos key={fix} code={fix} onClose={() => setFix("")} onChanged={(m) => { if (m) setUpMsg((x) => ({ ...x, [fix]: m })); else setUpMsg((x) => ({ ...x, [fix]: `✓ ${fix}: đã lưu ảnh mới` })); load(); }} />}
      {edit && <Editor row={edit} isNew={isNew} role={role} codes={list.map((p) => p.code)} onClose={() => setEdit(null)} onSaved={(job) => { setEdit(null); load(); if (job) runCut([job]); }} />}
    </section>
  );
}

function Editor({ row, isNew, role, codes, onClose, onSaved }: { row: Row; isNew: boolean; role: Role; codes: string[]; onClose: () => void; onSaved: (cut?: { code: string; cover: string }) => void }) {
  const [r, setR] = useState<Row>(row);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const set = <K extends keyof Row>(k: K, v: Row[K]) => setR((x) => ({ ...x, [k]: v }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    const code = r.code.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9._-]{0,39}$/.test(code)) return setErr("Nhập mã hàng giống hệt KiotViet, vd. HH000026 (chỉ chữ, số, dấu . _ -).");
    if (isNew && codes.includes(code)) return setErr(`Mã ${code} đã có.`);
    if (!r.name.trim()) return setErr("Nhập tên giày.");
    if (!(r.price > 0)) return setErr("Nhập giá bán.");
    try {
      let images = r.images;
      if (files.length) {
        const sorted = [...files].sort((a, b) => (parseName(a.name)?.n ?? 0) - (parseName(b.name)?.n ?? 0) || a.name.localeCompare(b.name));
        const urls: string[] = [];
        for (const [i, f] of sorted.entries()) { setBusy(`Đang nén và up ảnh ${i + 1}/${sorted.length}…`); urls.push(await uploadImage(code, i + 1, f)); }
        images = [...images, ...urls];
      }
      setBusy("Đang lưu…");
      const data = {
        code, name: r.name.trim(), brand: r.brand.trim(), gender: r.gender, size_eu: r.size_eu, length_cm: r.length_cm,
        price: r.price, condition_pct: r.condition_pct, images, cutout: images[0] === row.images[0] ? r.cutout : null, // đổi ảnh bìa → tách nền lại
        status: r.status === "hidden" && row.status === "hidden" && row.images.length === 0 && images.length > 0 ? "available" : r.status,
        note_vi: r.note_vi?.trim() || null, note_en: r.note_en?.trim() || null, updated_at: new Date().toISOString(),
        sold_at: r.status === "sold" ? r.sold_at ?? new Date().toISOString() : null,
        ...(isNew ? { published_at: new Date().toISOString(), is_sample: false } : {}),
      };
      const { error } = isNew ? await sb().from("products").insert(data) : await sb().from("products").update(data).eq("code", row.code);
      if (error) throw error;
      if (isNew) upHeldPhotos();
      onSaved(images.length && (images[0] !== row.images[0] || !r.cutout) ? { code, cover: images[0] } : undefined);
    } catch (e2) {
      setErr(`Lỗi: ${(e2 as Error).message}`);
    } finally { setBusy(""); }
  }

  async function del() {
    if (!confirm(`Xóa hẳn ${row.code}? Nếu đôi này đã có đơn thì không xóa được, hãy chọn "Ẩn khỏi web".`)) return;
    const { error } = await sb().from("products").delete().eq("code", row.code);
    if (error) setErr(error.message.includes("foreign key") ? "Đôi này đã có đơn, không xóa được. Hãy đổi trạng thái thành \"Ẩn khỏi web\"." : error.message);
    else onSaved();
  }

  const move = (i: number, dir: -1 | 1) => { const a = [...r.images]; const j = i + dir; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; set("images", a); };

  return (
    <div className="adm-modal" role="dialog" aria-modal="true">
      <form className="adm-card adm-editor" onSubmit={save}>
        <header><h3>{isNew ? "Thêm giày" : `Sửa ${row.code}`}</h3><button type="button" className="adm-x" onClick={onClose}>×</button></header>
        <div className="adm-grid">
          <label>Mã hàng (giống KiotViet)<input value={r.code} placeholder="HH000026" onChange={(e) => set("code", e.target.value.toUpperCase())} disabled={!isNew} /></label>
          <label>Hãng<input value={r.brand} onChange={(e) => set("brand", e.target.value)} placeholder="Onitsuka Tiger" /></label>
          <label className="wide">Tên giày<input value={r.name} onChange={(e) => set("name", e.target.value)} placeholder="Onitsuka Tiger Mexico 66 Yellow" /></label>
          <label>Size (theo bảng size)
            <select value={sizeChart.some((s) => s[3] === r.size_eu && s[0] === r.length_cm) ? r.size_eu : ""} onChange={(e) => { const eu = Number(e.target.value); const row = sizeChart.find((s) => s[3] === eu); if (row) setR((x) => ({ ...x, length_cm: row[0], size_eu: eu })); }}>
              {!sizeChart.some((s) => s[3] === r.size_eu && s[0] === r.length_cm) && <option value="">{r.length_cm} cm · EU {r.size_eu}</option>}
              {sizeChart.map((s) => <option key={s[3]} value={s[3]}>EU {s[3]} · {s[0]} cm</option>)}
            </select>
          </label>
          <label>Size EU<input type="number" step="0.5" value={r.size_eu} onChange={(e) => set("size_eu", Number(e.target.value))} /></label>
          <label>Giá bán (đ)<input type="number" step="1000" value={r.price || ""} onChange={(e) => set("price", Number(e.target.value))} placeholder="1190000" /></label>
          <label>Độ mới (%)<input type="number" min="1" max="100" value={r.condition_pct} onChange={(e) => set("condition_pct", Number(e.target.value))} /></label>
          <label>Dành cho
            <select value={r.gender} onChange={(e) => set("gender", e.target.value as Row["gender"])}><option value="unisex">Unisex</option><option value="nam">Nam</option><option value="nu">Nữ</option></select>
          </label>
          <label>Trạng thái
            <select value={r.status} onChange={(e) => set("status", e.target.value as Row["status"])}>{(Object.keys(STATUS) as Row["status"][]).map((s) => <option key={s} value={s}>{STATUS[s]}</option>)}</select>
          </label>
          <label className="wide">Ghi chú (tiếng Việt, không bắt buộc)<textarea rows={2} value={r.note_vi ?? ""} onChange={(e) => set("note_vi", e.target.value)} placeholder="vd. Đế còn dày, có vết ố nhẹ mũi trái" /></label>
          <label className="wide">Ghi chú tiếng Anh (không bắt buộc)<textarea rows={2} value={r.note_en ?? ""} onChange={(e) => set("note_en", e.target.value)} /></label>
        </div>

        <div className="adm-photos">
          <b>Ảnh ({r.images.length})</b> <small>Ảnh đầu tiên là ảnh bìa. Dùng ← → để đổi thứ tự.</small>
          <div className="adm-thumbs">
            {r.images.map((src, i) => (
              <figure key={src}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt="" />
                <figcaption>
                  <button type="button" onClick={() => move(i, -1)}>←</button>
                  <button type="button" onClick={() => set("images", r.images.filter((x) => x !== src))}>Xóa</button>
                  <button type="button" onClick={() => move(i, 1)}>→</button>
                </figcaption>
              </figure>
            ))}
          </div>
          <label className="adm-file">Thêm ảnh (chọn nhiều ảnh, tự nén)
            <input type="file" accept="image/*" multiple onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
          </label>
          {files.length > 0 && <small>{files.length} ảnh mới sẽ được thêm khi bấm Lưu.</small>}
        </div>

        {err && <p className="adm-msg adm-msg--err">{err}</p>}
        <footer>
          {!isNew && role === "owner" && <button type="button" className="adm-link adm-link--red" onClick={del}>Xóa giày</button>}
          <button type="button" className="adm-btn adm-btn--ghost" onClick={onClose}>Hủy</button>
          <button className="adm-btn" disabled={!!busy}>{busy || "Lưu"}</button>
        </footer>
      </form>
    </div>
  );
}

/** Nhập giày từ file sản phẩm KiotViet (.xlsx). Giày mới vào trạng thái "Ẩn" (chờ ảnh); up ảnh xong tự hiện lên web. */
function KvImport({ list, onDone }: { list: Row[]; onDone: () => void }) {
  const [res, setRes] = useState<KvParse | null>(null);
  const [log, setLog] = useState("");
  const [busy, setBusy] = useState(false);
  const byCode = new Map(list.map((p) => [p.code, p]));

  async function read(f: File | undefined) {
    if (!f) return;
    setLog(""); setRes(null);
    try {
      const { readSheet } = await import("read-excel-file/browser");
      setRes(parseKiotViet((await readSheet(f)) as never));
    } catch (e) { setLog(`Không đọc được file: ${(e as Error).message}`); }
  }

  async function run() {
    if (!res) return;
    setBusy(true);
    let added = 0, updated = 0, sold = 0;
    const errs: string[] = [];
    const now = new Date().toISOString();
    // đôi đang cọc: KiotViet hết tồn kho cũng giữ nguyên, chờ bấm "Khách đã lấy" trong mục Giày cọc
    const { data: dep, error: depErr } = await sb().from("deposits").select("product_code").eq("status", "active");
    if (depErr) { setLog(`Chưa nhập được, thử lại giúp mình: ${depErr.message}`); setBusy(false); return; }
    const deposited = new Set(dep.map((d) => d.product_code));
    for (const it of res.items) {
      const cur = byCode.get(it.code);
      const sell = it.stock === 0 && !deposited.has(it.code) && (cur?.status === "available" || cur?.status === "held");
      // imported_at + import_row: nhớ thứ tự dòng của file đợt này, để bot Telegram chia ảnh hàng loạt (6 ảnh/đôi) đúng thứ tự
      const base = { name: it.name, size_eu: it.sizeEU, length_cm: it.lengthCm, price: it.price, updated_at: now, imported_at: now, import_row: it.row, ...(it.brand ? { brand: it.brand } : {}) };
      const { error } = cur
        ? await sb().from("products").update({ ...base, ...(sell ? { status: "sold", sold_at: now, locked_until: null } : {}) }).eq("code", it.code)
        : await sb().from("products").insert({ ...base, code: it.code, brand: it.brand, status: "hidden", published_at: now, is_sample: false });
      if (error) errs.push(`${it.code}: ${error.message}`);
      else if (cur) { updated++; if (sell) sold++; }
      else added++;
    }
    setLog(`Xong: thêm mới ${added} đôi (đang ẩn, chờ ảnh), cập nhật ${updated} đôi${sold ? `, chuyển ${sold} đôi sang Sold vì tồn kho = 0` : ""}.${errs.length ? ` Lỗi: ${errs.join("; ")}` : ""} Gửi ảnh hàng loạt: vào nhóm Telegram nhắn "bắt đầu", gửi ảnh theo đúng thứ tự file (6 ảnh/đôi), rồi nhắn "xong".`);
    if (added) upHeldPhotos();
    setRes(null); setBusy(false); onDone();
  }

  const fresh = res?.items.filter((i) => !byCode.has(i.code)).length ?? 0;
  return (
    <div className="adm-card adm-bulk">
      <b>Nhập giày từ file KiotViet (.xlsx)</b>
      <p>Dùng đúng file bạn up lên KiotViet. Web lấy <b>Mã hàng</b> (giữ nguyên mã KiotViet, vd. HH000026), <b>Tên hàng</b> (số cuối tên là size EU, tự đổi ra cm), <b>Giá bán</b>, <b>Tồn kho</b> (0 = đã bán). Giày mới sẽ <b>ẩn</b> cho tới khi có ảnh.</p>
      <input type="file" accept=".xlsx" onChange={(e) => { read(e.target.files?.[0]); e.target.value = ""; }} />
      {res && (
        <div className="adm-kv">
          <p><b>{res.items.length}</b> đôi đọc được: {fresh} đôi mới, {res.items.length - fresh} đôi đã có (sẽ cập nhật tên, size, giá).</p>
          {res.items.length > 0 && (
            <table className="adm-table"><thead><tr><th>Mã</th><th>Tên</th><th>Size</th><th>Giá</th><th>Tồn</th></tr></thead>
              <tbody>{res.items.map((i) => (
                <tr key={i.code}><td>{i.code}{byCode.has(i.code) ? "" : " (mới)"}</td><td>{i.name}{i.brand ? ` · ${i.brand}` : ""}</td><td>EU {i.sizeEU} · {i.lengthCm} cm</td><td>{vnd(i.price)}</td><td>{i.stock}</td></tr>
              ))}</tbody></table>
          )}
          {res.skipped.length > 0 && (
            <details open={res.items.length === 0}><summary>Bỏ qua {res.skipped.length} dòng</summary>
              <ul className="adm-log">{res.skipped.map((s) => <li key={s.row}>Dòng {s.row}: {s.reason}</li>)}</ul></details>
          )}
          <div className="adm-row">
            <button className="adm-btn" onClick={run} disabled={busy || res.items.length === 0}>{busy ? "Đang nhập…" : `Nhập ${res.items.length} đôi`}</button>
            <button className="adm-btn adm-btn--ghost" onClick={() => setRes(null)}>Hủy</button>
          </div>
        </div>
      )}
      {log && <p className="adm-msg">{log}</p>}
    </div>
  );
}
