"use client";
/** Hai khung đang dùng cho bài Instagram; chủ shop tải khung mới lên thay (vd. hết Noel, Tết). */
import { useState } from "react";
import { sb } from "@/lib/sb-browser";
import { BUILTIN, DEFAULT_POS, SLOT_NAME, readFrameFile, uploadFrame, type FrameDef, type Frames, type Slot } from "./frames";
import { FramePreview } from "./FramePreview";

const RULE: Record<Slot, string> = { nam: "Size 39.5 trở lên", nu: "Size 39 trở xuống" };

export function IgFrames({ frames, custom, canEdit, photo, onChange }: {
  frames: Frames; custom: Partial<Frames>; canEdit: boolean; photo?: string; onChange: (custom: Partial<Frames>) => void;
}) {
  const [draft, setDraft] = useState<Partial<Frames>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const drop = (s: Slot) => setDraft((x) => { const n = { ...x }; delete n[s]; return n; });

  async function pick(slot: Slot, file?: File) {
    if (!file) return;
    setMsg("");
    try { const fr = await readFrameFile(file, frames[slot]); setDraft((x) => ({ ...x, [slot]: fr })); }
    catch (e) { setMsg((e as Error).message); }
  }
  async function store(slot: Slot, fr: FrameDef | null) {
    setBusy(true); setMsg("");
    try {
      const next = { ...custom };
      if (fr) next[slot] = await uploadFrame(slot, fr); else delete next[slot];
      const { data, error } = await sb().from("ig_settings").update({ frames: next, updated_at: new Date().toISOString() }).eq("id", 1).select("id");
      if (error || !data?.length) throw new Error(error?.message ?? "không có quyền lưu");
      onChange(next); drop(slot);
      setMsg(fr ? `Đã lưu. Bài mới sẽ dùng ${SLOT_NAME[slot].toLowerCase()} này; bài đang ở Hàng chờ vẫn giữ ảnh cũ.` : `${SLOT_NAME[slot]}: đã dùng lại khung gốc.`);
    } catch (e) { setMsg(`Không lưu được khung: ${(e as Error).message}`); }
    setBusy(false);
  }

  return (
    <details className="adm-card adm-tools">
      <summary><b>Khung ảnh</b> <small className="adm-note">· ảnh đầu bài tự ghép vào khung theo size</small></summary>
      <div className="adm-frames">
        {(["nam", "nu"] as Slot[]).map((s) => (
          <div key={s}>
            <b>{SLOT_NAME[s]}</b><small className="adm-note">{RULE[s]}</small>
            <FramePreview frame={draft[s] ?? frames[s]} photo={photo} label={SLOT_NAME[s]} adj={{ pos: DEFAULT_POS, zoom: 1 }}
              text={{ name: "Onitsuka Tiger Mexico 66", size: s === "nam" ? 42 : 38, cm: s === "nam" ? 26.5 : 24, price: 1090000, code: "HH0000" }} />
            {canEdit && (draft[s] ? (
              <div className="adm-row">
                <button type="button" className="adm-btn" disabled={busy} onClick={() => store(s, draft[s]!)}>{busy ? "Đang lưu…" : "Lưu khung này"}</button>
                <button type="button" className="adm-btn adm-btn--ghost" disabled={busy} onClick={() => drop(s)}>Hủy</button>
              </div>
            ) : (
              <div className="adm-row">
                <label className="adm-btn adm-btn--ghost">Tải khung mới
                  <input type="file" accept=".json,application/json,image/png,image/webp" hidden onChange={(e) => { pick(s, e.target.files?.[0]); e.target.value = ""; }} />
                </label>
                {custom[s] && <button type="button" className="adm-link" disabled={busy} onClick={() => confirm("Bỏ khung đã tải lên và dùng lại khung gốc?") && store(s, null)}>Dùng lại khung gốc</button>}
              </div>
            ))}
          </div>
        ))}
      </div>
      {msg && <p className="adm-msg">{msg}</p>}
      <p className="adm-note">{canEdit
        ? <>Chọn <b>file khung</b> (.json) lấy từ nút &quot;Xuất file khung&quot; trong app ghép khung, chữ sẽ nằm đúng chỗ bạn đã đặt. Hoặc chọn ảnh PNG có chỗ đặt giày trong suốt, chữ đặt theo bố cục chuẩn của khung xanh gốc (nên làm khung đúng khổ 1284 × 1712) cho cả khung nam và nữ. Xem thử ở trên rồi mới bấm lưu.</>
        : "Chỉ chủ shop đổi được khung."}</p>
    </details>
  );
}

/** Khung chủ shop đã tải lên (nếu có) thay cho khung gốc. */
export const mergeFrames = (custom: Partial<Frames>): Frames => ({ nam: custom.nam ?? BUILTIN.nam, nu: custom.nu ?? BUILTIN.nu });
