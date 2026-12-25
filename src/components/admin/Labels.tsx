"use client";
/** Tab "In tem": in sẵn một loạt tem mã theo số thứ tự, chụp xong đôi nào thì dán tem kế tiếp dưới đế đôi đó. */
import { useEffect, useMemo, useRef, useState } from "react";
import { sb } from "@/lib/sb-browser";
import { codeRange, labelMm, labelsHtml, lastCode, LABEL_SIZES, perSheet, type LabelSize } from "./labelSheet";

const MAX = 500;
const LAST_KEY = "gcr-tem-da-in"; // mã cuối đã bấm in trên máy này
const readLast = () => { try { return localStorage.getItem(LAST_KEY) ?? ""; } catch { return ""; } };
const cm = (mm: number) => (mm / 10).toFixed(1).replace(".", ",");

export function Labels() {
  const [used, setUsed] = useState<string[] | null>(null); // mã đã có trên web
  const [printed, setPrinted] = useState("");
  const [start, setStart] = useState("");
  const [qty, setQty] = useState("42");
  const [size, setSize] = useState<LabelSize>("small");
  const [msg, setMsg] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    (async () => {
      const { data, error } = await sb().from("products").select("code").eq("is_sample", false);
      if (error) setMsg(`Không tải được mã trên web: ${error.message}. Bạn tự điền mã bắt đầu nhé.`);
      const codes = ((data ?? []) as { code: string }[]).map((p) => p.code);
      const last = readLast();
      setUsed(codes); setPrinted(last);
      // gợi ý mã kế tiếp, tính cả tem đã in mà chưa dùng
      setStart(codeRange(lastCode([...codes, last]), 2)[1] ?? "");
    })();
  }, []);

  const count = /^\d+$/.test(qty.trim()) ? Number(qty) : 0;
  const okCount = count >= 1 && count <= MAX;
  const codes = useMemo(() => (okCount ? codeRange(start, count) : []), [start, count, okCount]);
  const html = useMemo(() => (codes.length ? labelsHtml(codes, size) : ""), [codes, size]);
  const dup = useMemo(() => { const s = new Set(used ?? []); return codes.filter((c) => s.has(c)); }, [codes, used]);
  const n = perSheet(size);
  const sheets = Math.ceil(codes.length / n);
  const spare = sheets * n - codes.length;

  function print() {
    const w = frame.current?.contentWindow;
    if (!w) return;
    const last = lastCode([printed, codes[codes.length - 1]]);
    try { localStorage.setItem(LAST_KEY, last); } catch { /* máy chặn lưu: chỉ mất phần gợi ý lần sau */ }
    setPrinted(last);
    w.focus();
    w.print();
  }

  if (!used) return <p className="adm-empty">Đang tải…</p>;
  return (
    <section>
      <div className="adm-bar"><h2>In tem mã</h2></div>
      <p className="adm-note">Mỗi tờ A7 in được nhiều tem nhỏ. In xong cắt theo đường đứt, chụp xong đôi nào thì dán tem kế tiếp dưới đế đôi đó. Tem hỏng thì bỏ luôn số đó.</p>
      {msg && <p className="adm-msg adm-msg--err">{msg}</p>}
      <div className="adm-tem">
        <div className="adm-card adm-tem__form">
          <label>Mã bắt đầu<input value={start} onChange={(e) => setStart(e.target.value.toUpperCase())} placeholder="vd. HH2501" autoCapitalize="characters" /></label>
          <label>Số tem<input type="number" inputMode="numeric" min={1} max={MAX} value={qty} onChange={(e) => setQty(e.target.value)} /></label>
          <div className="adm-seg">
            {(Object.keys(LABEL_SIZES) as LabelSize[]).map((s) => (
              <button key={s} type="button" className={size === s ? "is-on" : ""} onClick={() => setSize(s)}>{LABEL_SIZES[s].name} · {perSheet(s)} tem/tờ</button>
            ))}
          </div>
          <p className="adm-note">Mỗi tem {cm(labelMm(size).w)} × {cm(labelMm(size).h)} cm.</p>
          {codes.length > 0 ? (
            <p className="adm-msg">In <b>{codes[0]}</b> đến <b>{codes[codes.length - 1]}</b>, hết {sheets} tờ A7{spare > 0 ? `, tờ cuối còn trống ${spare} tem` : ""}.</p>
          ) : <p className="adm-msg adm-msg--err">{okCount ? "Mã bắt đầu phải kết thúc bằng số, vd. HH2501." : `Số tem phải từ 1 đến ${MAX}.`}</p>}
          {dup.length > 0 && <p className="adm-msg adm-msg--err">Có {dup.length} mã đã dùng trên web: {dup.slice(0, 5).join(", ")}{dup.length > 5 ? "…" : ""}. Chỉ in lại nếu tem cũ bị mất.</p>}
          <button className="adm-btn" disabled={!codes.length} onClick={print}>In {codes.length || ""} tem</button>
          {printed && <p className="adm-note">Mã cuối đã bấm in trên máy này: <b>{printed}</b>.</p>}
          <p className="adm-note">Trong hộp thoại in, chọn khổ giấy <b>A7</b> và tỉ lệ <b>100%</b>.</p>
        </div>
        {html && <iframe ref={frame} className="adm-tem__view" title="Xem thử tem" srcDoc={html} />}
      </div>
    </section>
  );
}
