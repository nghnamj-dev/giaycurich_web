"use client";
/**
 * Up ảnh hàng loạt TỪ ĐIỆN THOẠI (ảnh tên IMG_xxxx, không cần đặt tên theo mã):
 * chọn ảnh theo đúng thứ tự dòng của file KiotViet nhập gần nhất, cứ 6 ảnh = 1 đôi (ảnh đầu là ảnh bìa).
 * Số ảnh phải đúng bằng (số đôi chờ ảnh × 6), sai thì không up gì. Xem trước cách chia rồi mới bấm up.
 * Up xong máy chủ tự tách nền ảnh bìa (không bắt điện thoại chạy bộ tách nền nặng).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { sb } from "@/lib/sb-browser";
import { uploadImage } from "./images";

export const PER_PAIR = 6;
type P = { code: string; name: string; size_eu: number; images: string[]; status: string; is_sample: boolean; imported_at?: string | null; import_row?: number | null };

/** Các đôi của file KiotViet nhập gần nhất chưa có ảnh, theo thứ tự dòng trong file. */
export function photoQueue<T extends P>(list: T[]): T[] {
  const last = list.reduce<string | null>((m, p) => (!p.is_sample && p.imported_at && (!m || p.imported_at > m) ? p.imported_at : m), null);
  if (!last) return [];
  return list.filter((p) => !p.is_sample && p.imported_at === last && p.images.length === 0)
    .sort((a, b) => (a.import_row ?? 1e9) - (b.import_row ?? 1e9) || a.code.localeCompare(b.code));
}

export function PhoneBulk({ list, onDone }: { list: P[]; onDone: () => void }) {
  const queue = useMemo(() => photoQueue(list), [list]);
  const [picked, setPicked] = useState<{ files: File[]; thumbs: string[] }>({ files: [], thumbs: [] });
  const { files, thumbs } = picked;
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);

  // ảnh xem trước: tạo link tạm cho ảnh mới chọn, bỏ link tạm của lần chọn trước
  const live = useRef<string[]>([]);
  function setFiles(next: File[]) {
    live.current.forEach((u) => URL.revokeObjectURL(u));
    live.current = next.map((f) => URL.createObjectURL(f));
    setPicked({ files: next, thumbs: live.current });
  }
  useEffect(() => () => live.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const need = queue.length * PER_PAIR;
  const ok = files.length > 0 && files.length === need;
  // nếu số ảnh sai vẫn cho xem trước theo nhóm 6 để dễ tìm chỗ thiếu/thừa
  const groups = Array.from({ length: Math.ceil(files.length / PER_PAIR) }, (_, k) => ({ p: queue[k], idx: files.slice(k * PER_PAIR, (k + 1) * PER_PAIR).map((_, i) => k * PER_PAIR + i) }));

  async function upload() {
    if (!ok) return;
    setBusy(true);
    const out: string[] = [];
    let done = 0;
    for (const [k, p] of queue.entries()) {
      const part = files.slice(k * PER_PAIR, (k + 1) * PER_PAIR);
      try {
        const urls: string[] = [];
        for (const [i, f] of part.entries()) {
          setLog([...out, `(${k + 1}/${queue.length}) ${p.code}: đang up ảnh ${i + 1}/${part.length}…`]);
          urls.push(await uploadImage(p.code, i + 1, f));
        }
        const show = p.status === "hidden";
        const { error } = await sb().from("products").update({ images: urls, cutout: null, ...(show ? { status: "available" } : {}), updated_at: new Date().toISOString() }).eq("code", p.code);
        if (error) throw error;
        out.push(`${p.code}: xong ${urls.length} ảnh ✓${show ? " · đã hiện lên web" : ""}`);
        done++;
      } catch (e) { out.push(`${p.code}: lỗi ${(e as Error).message}, up lại riêng đôi này bằng nút 📷`); }
      setLog([...out]);
    }
    setFiles([]);
    onDone();
    // nhờ máy chủ tách nền ảnh bìa các đôi vừa up (mỗi lần gọi ~40 giây, gọi tới khi hết)
    setLog([...out, `Đã up ${done}/${queue.length} đôi. ✂️ Máy chủ đang tách nền ảnh bìa…`]);
    const { data } = await sb().auth.getSession();
    let cut = 0;
    for (let i = 0; i < 12; i++) {
      const r = await fetch("/api/cutout", { method: "POST", headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}`, "Content-Type": "application/json" }, body: "{}" })
        .then((x) => x.json()).catch(() => null) as { done?: string[]; left?: number } | null;
      cut += r?.done?.length ?? 0;
      setLog([...out, `Đã up ${done}/${queue.length} đôi. ✂️ Đã tách nền ${cut} đôi${r?.left ? `, còn ${r.left}…` : "."}`]);
      if (!r || !r.left || !r.done?.length) break;
    }
    setLog([...out, `Hoàn tất: up ${done}/${queue.length} đôi, tách nền ${cut} đôi.${cut < done ? " Đôi nào chưa tách nền, web sẽ tự làm lại sau." : ""}`]);
    setBusy(false);
    onDone();
  }

  if (!queue.length && !log.length) return null;
  return (
    <div className="adm-card adm-bulk adm-phone">
      <b>📱 Up ảnh hàng loạt từ điện thoại (6 ảnh = 1 đôi)</b>
      {queue.length > 0 && (
        <p>File KiotViet mới nhất còn <b>{queue.length} đôi</b> chưa có ảnh → chọn đúng <b>{need} ảnh</b>, lần lượt theo thứ tự:{" "}
          {queue.slice(0, 8).map((p) => p.code).join(", ")}{queue.length > 8 ? "…" : ""}. Mỗi đôi 6 ảnh, ảnh đầu là ảnh bìa (tự tách nền).
          Trên iPhone: bấm nút dưới → Thư viện ảnh → chạm chọn ảnh theo đúng thứ tự (iPhone đánh số 1, 2, 3…) → Thêm. Trong lúc up đừng tắt màn hình.</p>
      )}
      {queue.length > 0 && !busy && (
        <label className="adm-btn adm-phone__pick">
          {files.length ? "Chọn lại ảnh" : `Chọn ${need} ảnh`}
          <input type="file" accept="image/*" multiple hidden onChange={(e) => { setLog([]); setFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
        </label>
      )}
      {files.length > 0 && !busy && (
        <>
          <p className={ok ? "adm-phone__ok" : "adm-phone__bad"}>
            {ok ? `✓ Đủ ${need} ảnh cho ${queue.length} đôi. Kiểm tra cách chia bên dưới rồi bấm "Up lên web".`
              : `⚠️ Đã chọn ${files.length} ảnh, cần đúng ${need} ảnh (${queue.length} đôi × 6). ${files.length < need ? `Thiếu ${need - files.length}` : `Thừa ${files.length - need}`} ảnh. Chưa up gì cả, bấm "Chọn lại ảnh".`}
          </p>
          {ok && <button className="adm-btn adm-btn--go" onClick={upload}>⬆️ Up {queue.length} đôi lên web</button>}
          <div className="adm-phone__groups">
            {groups.map((g, k) => (
              <div key={k} className={`adm-phone__pair${g.p && g.idx.length === PER_PAIR ? "" : " is-bad"}`}>
                <div className="adm-phone__head"><b>{k + 1}. {g.p?.code ?? "(không có đôi)"}</b> <span>{g.p ? `${g.p.name} · EU ${g.p.size_eu}` : "thừa ảnh"}{g.idx.length !== PER_PAIR ? ` · chỉ có ${g.idx.length} ảnh` : ""}</span></div>
                <div className="adm-phone__row">
                  {g.idx.map((i, j) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={i} src={thumbs[i]} alt="" loading="lazy" decoding="async" className={j === 0 ? "is-cover" : ""} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      {log.length > 0 && <ul className="adm-log">{log.map((l, i) => <li key={i}>{l}</li>)}</ul>}
    </div>
  );
}
