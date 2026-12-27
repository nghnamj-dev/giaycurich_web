"use client";
/**
 * Sửa ảnh của 1 đôi khi ảnh bị gắn sai mã: thay hết bằng ảnh đúng, thay / xóa / đổi chỗ từng tấm,
 * hoặc gỡ hết ảnh sai ngay (đôi đó tạm ẩn khỏi web) rồi up ảnh đúng sau.
 * Dùng chung cho mục Giày và mục Instagram. Chưa bấm Lưu thì web chưa đổi gì.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { sb } from "@/lib/sb-browser";
import { fmtSize, vnd } from "@/lib/format";
import { parseName, uploadImage } from "./images";

type P = { code: string; name: string; size_eu: number; length_cm: number; price: number; images: string[]; status: string; locked_until: string | null };
/** src: link ảnh đang có trên web, hoặc link tạm của ảnh vừa chọn (khi có file). */
type Item = { src: string; file?: File };

const COLS = "code, name, size_eu, length_cm, price, images, status, locked_until";
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Nhờ máy chủ tách nền ảnh đầu (điện thoại khỏi phải tải bộ tách nền nặng). Lỗi thì web tự làm lại sau. */
async function serverCut() {
  const { data } = await sb().auth.getSession();
  await fetch("/api/cutout", { method: "POST", headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}`, "Content-Type": "application/json" }, body: "{}" }).catch(() => null);
}

export function FixPhotos({ code, onClose, onChanged }: {
  code: string; onClose: () => void;
  /** Gọi khi ảnh đã đổi trên web (msg: báo kết quả), và gọi lại không có msg khi tách nền xong. */
  onChanged: (msg?: string, removed?: boolean) => void;
}) {
  const [p, setP] = useState<P | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [posted, setPosted] = useState<string | null | undefined>(undefined); // link bài đã đăng; undefined = chưa đăng
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([
      sb().from("products").select(COLS).eq("code", code).single(),
      sb().from("ig_posts").select("permalink").eq("product_code", code).eq("status", "posted").order("posted_at", { ascending: false }).limit(1),
    ]);
    if (a.error) { setErr(`Không tải được đôi này: ${a.error.message}`); return; }
    const row = a.data as P;
    setP(row); setItems(row.images.map((src) => ({ src })));
    setPosted(b.data?.length ? (b.data[0].permalink as string | null) : undefined);
  }, [code]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- tải dữ liệu từ máy chủ (bất đồng bộ)
  useEffect(() => { load(); }, [load]);

  const temp = useRef<string[]>([]);
  useEffect(() => () => temp.current.forEach((u) => URL.revokeObjectURL(u)), []);
  const wrap = (files: FileList | null): Item[] => Array.from(files ?? []).map((file) => {
    const src = URL.createObjectURL(file);
    temp.current.push(src);
    return { src, file };
  });

  const locked = !!p?.locked_until && new Date(p.locked_until) > new Date();
  const canClear = p?.status === "hidden" || (p?.status === "available" && !locked);
  const changed = !!p && !sameList(items.map((x) => x.src), p.images);

  function replaceAll(files: FileList | null) {
    const next = wrap(files);
    if (!next.length) return;
    // ảnh đặt tên theo mã: báo ngay nếu tên file là của đôi khác, và xếp theo số _1, _2… nếu đủ tên
    const names = next.map((x) => parseName(x.file!.name));
    if (names.every((n) => n?.code === code)) next.sort((a, b) => parseName(a.file!.name)!.n - parseName(b.file!.name)!.n);
    setItems(next); setErr("");
  }
  const replaceOne = (i: number, files: FileList | null) => { const [x] = wrap(files); if (x) setItems((a) => a.map((y, j) => (j === i ? x : y))); };
  const move = (i: number, d: -1 | 1) => setItems((a) => { const j = i + d; if (j < 0 || j >= a.length) return a; const b = [...a]; [b[i], b[j]] = [b[j], b[i]]; return b; });

  /** Kiểm tra lại ngay trước khi ghi: không đè lên ảnh người khác vừa đổi, không đổi giữa lúc bài đang đăng. */
  async function check(cur: P): Promise<P> {
    const [a, b] = await Promise.all([
      sb().from("products").select(COLS).eq("code", code).single(),
      sb().from("ig_posts").select("id").eq("product_code", code).eq("status", "posting").limit(1),
    ]);
    if (a.error || b.error) throw new Error((a.error ?? b.error)!.message);
    if (b.data.length) throw new Error("bài Instagram của đôi này đang được đăng. Chờ đăng xong rồi sửa (nếu bị kẹt, vào Hàng chờ bấm \"Bị kẹt?\")");
    const now = a.data as P;
    if (!sameList(now.images, cur.images)) throw new Error("ảnh của đôi này vừa được đổi ở máy khác. Đóng ô này rồi mở lại để xem ảnh mới nhất");
    return now;
  }

  async function save() {
    if (!p || !items.length) return;
    setErr("");
    try {
      setBusy("Đang kiểm tra…");
      await check(p);
      const n = items.filter((x) => x.file).length;
      const images: string[] = [];
      let k = 0;
      for (const [i, it] of items.entries()) {
        if (it.file) setBusy(`Đang up ảnh ${++k}/${n}…`);
        images.push(it.file ? await uploadImage(code, i + 1, it.file) : it.src);
      }
      setBusy("Đang lưu…");
      const now = await check(p);
      const newCover = images[0] !== now.images[0];
      const show = now.status === "hidden" && now.images.length === 0; // đôi đang chờ ảnh → có ảnh thì tự lên web
      const { data, error } = await sb().from("products")
        .update({ images, ...(newCover ? { cutout: null } : {}), ...(show ? { status: "available" } : {}), updated_at: new Date().toISOString() })
        .eq("code", code).select("code");
      if (error || !data?.length) throw new Error(error?.message ?? "không có quyền sửa đôi này");
      onChanged(`✓ ${code}: đã lưu ${images.length} ảnh${show ? " · đã hiện lại trên web" : ""}${newCover ? " · đang tách nền ảnh đầu" : ""}`);
      onClose();
      if (newCover) serverCut().then(() => onChanged());
    } catch (e) { setErr(`Chưa lưu: ${(e as Error).message}.`); setBusy(""); }
  }

  async function clearAll() {
    if (!p || !confirm(`Gỡ hết ${p.images.length} ảnh của ${code}?\n\nĐôi này sẽ tạm ẩn khỏi web cho tới khi có ảnh đúng.`)) return;
    setErr("");
    try {
      setBusy("Đang gỡ ảnh…");
      const now = await check(p);
      // chỉ gỡ khi chưa ai đặt: điều kiện nằm trong lệnh ghi để không đụng đôi vừa có khách
      let q = sb().from("products").update({ images: [], cutout: null, status: "hidden", updated_at: new Date().toISOString() }).eq("code", code).eq("status", now.status);
      if (now.status === "available") q = q.or(`locked_until.is.null,locked_until.lt.${new Date().toISOString()}`);
      const { data, error } = await q.select("code");
      if (error) throw new Error(error.message);
      if (!data.length) throw new Error("đôi này vừa có khách đặt. Hãy chọn ảnh đúng để thay luôn");
      onChanged(`✓ ${code}: đã gỡ ảnh sai, đang ẩn khỏi web. Có ảnh đúng thì vào mục Giày → "Chưa có ảnh" → Chọn ảnh, đôi này tự hiện lại.`, true);
      onClose();
    } catch (e) { setErr(`Chưa gỡ: ${(e as Error).message}.`); setBusy(""); }
  }

  const wrongName = [...new Set(items.filter((x) => x.file).map((x) => parseName(x.file!.name)?.code).filter((c): c is string => !!c && /\d/.test(c) && c !== code && c.replace(/\d+$/, "") === code.replace(/\d+$/, "")))];

  return (
    <div className="adm-modal adm-fix" role="dialog" aria-modal="true" aria-label={`Sửa ảnh ${code}`}>
      <div className="adm-card adm-editor">
        <header><h3>Sửa ảnh {code}</h3><button type="button" className="adm-x" aria-label="Đóng" disabled={!!busy} onClick={onClose}>×</button></header>
        {!p ? <p className="adm-note">{err || "Đang tải…"}</p> : (
          <>
            <p className="adm-fix__who"><b>{p.name}</b><br />EU {fmtSize(Number(p.size_eu))} · {fmtSize(Number(p.length_cm))} cm · {vnd(p.price)}</p>
            <fieldset disabled={!!busy}>
              <div className="adm-row">
                <label className="adm-btn adm-pick">{p.images.length ? "Thay hết bằng ảnh đúng" : "Chọn ảnh"}
                  <input type="file" accept="image/*" multiple onChange={(e) => { replaceAll(e.target.files); e.target.value = ""; }} />
                </label>
                {items.length > 0 && (
                  <label className="adm-btn adm-btn--ghost adm-pick">Thêm ảnh
                    <input type="file" accept="image/*" multiple onChange={(e) => { const x = wrap(e.target.files); setItems((a) => [...a, ...x]); e.target.value = ""; }} />
                  </label>
                )}
                {changed && <button type="button" className="adm-link" onClick={() => setItems(p.images.map((src) => ({ src })))}>Quay lại ảnh cũ</button>}
              </div>
              <div className="adm-fix__grid">
                {items.map((it, i) => (
                  <figure key={it.src} className={it.file ? "is-new" : ""}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={it.src} alt={`Ảnh ${i + 1}`} />
                    <span>{i === 0 ? "Ảnh bìa" : i + 1}{it.file ? " · mới" : ""}</span>
                    <figcaption>
                      <button type="button" aria-label={`Đưa ảnh ${i + 1} lên trước`} disabled={i === 0} onClick={() => move(i, -1)}>←</button>
                      <label className="adm-pick">Thay<input type="file" accept="image/*" aria-label={`Thay ảnh ${i + 1}`} onChange={(e) => { replaceOne(i, e.target.files); e.target.value = ""; }} /></label>
                      <button type="button" aria-label={`Xóa ảnh ${i + 1}`} onClick={() => setItems((a) => a.filter((_, j) => j !== i))}>Xóa</button>
                      <button type="button" aria-label={`Đưa ảnh ${i + 1} ra sau`} disabled={i === items.length - 1} onClick={() => move(i, 1)}>→</button>
                    </figcaption>
                  </figure>
                ))}
              </div>
            </fieldset>
            {wrongName.length > 0 && <p className="adm-msg adm-msg--err">Tên file ghi mã {wrongName.join(", ")}, không phải {code}. Kiểm tra lại trước khi lưu.</p>}
            {!items.length && p.images.length > 0 && <p className="adm-msg">Chưa có ảnh nào. Chọn ảnh đúng, hoặc bấm &quot;Gỡ ảnh, up sau&quot;.</p>}
            {posted !== undefined && <p className="adm-msg">Đôi này đã đăng Instagram. Sửa ở đây chỉ đổi ảnh trên web, bài đã đăng vẫn giữ ảnh cũ{posted ? <>: <a href={posted} target="_blank" rel="noreferrer">xem bài</a></> : ""}.</p>}
            {p.images.length > 0 && !canClear && <p className="adm-note">Đôi này đã bán hoặc đang có khách đặt nên không gỡ trống ảnh được, chỉ thay ảnh.</p>}
            {err && <p className="adm-msg adm-msg--err">{err}</p>}
            <footer>
              {p.images.length > 0 && canClear && <button type="button" className="adm-link adm-link--red" disabled={!!busy} onClick={clearAll}>Gỡ ảnh, up sau</button>}
              <button type="button" className="adm-btn adm-btn--ghost" disabled={!!busy} onClick={onClose}>Hủy</button>
              <button type="button" className="adm-btn" disabled={!!busy || !changed || !items.length} onClick={save}>{busy || "Lưu ảnh"}</button>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
