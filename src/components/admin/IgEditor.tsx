"use client";
/** Xem thử 1 bài Instagram (ảnh lướt ngang + caption như trên điện thoại), chỉnh khung ảnh đầu và sửa caption riêng cho đôi đó. */
import { useState } from "react";
import { DEFAULT_POS, SLOT_NAME, type FramePick, type Frames, type FrameText, type Slot } from "./frames";
import { FramePreview } from "./FramePreview";

const MAX = 2200; // giới hạn caption của Instagram
const MAX_TAGS = 5; // Instagram giới hạn 5 hashtag mỗi bài (từ 12/2025)

export function IgEditor({ code, handle, images, caption, template, frames, text: info, pick, auto, onClose, onSave, onFixPhotos }: {
  code: string; handle: string; images: string[]; caption: string;
  /** Caption mẫu đã điền sẵn; có thì hiện nút quay về mẫu. */
  template?: string;
  frames: Frames;
  /** Size, cm, giá của đôi này để điền vào khung; không có (đôi đã xóa) thì không chỉnh khung được. */
  text?: FrameText;
  pick: FramePick;
  /** Khung và tên web tự chọn. */
  auto?: FramePick;
  onClose: () => void; onSave: (caption: string, pick: FramePick) => void;
  /** Mở ô Sửa ảnh (ảnh gắn sai đôi); không có khi đôi đã bị xóa. */
  onFixPhotos?: () => void;
}) {
  const [text, setText] = useState(caption);
  const [f, setF] = useState(pick);
  const [i, setI] = useState(0);
  const [photoRatio, setPhotoRatio] = useState(1);
  const canFrame = !!info && images.length > 0;
  const fr = canFrame && f.slot ? frames[f.slot] : null;
  const pics = images.slice(0, fr ? 9 : 10);
  const total = pics.length + (fr ? 1 : 0);
  const at = Math.min(i, Math.max(0, total - 1));
  const pic = fr ? pics[at - 1] : pics[at];
  const ratio = Math.max(0.8, Math.min(1.91, fr ? fr.W / fr.H : photoRatio));
  const name = handle.replace("@", "");
  const tags = text.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0;
  const go = (n: number) => setI(Math.max(0, Math.min(total - 1, n)));
  const tune = (patch: Partial<FramePick>) => { setF((x) => ({ ...x, ...patch })); setI(0); };
  const setSlot = (v: string) => tune({ slot: (v || null) as Slot | null, name: f.name || auto?.name || "" });

  return (
    <div className="adm-modal" role="dialog" aria-modal="true" aria-label={`Bài đăng ${code}`}>
      <div className="adm-card adm-editor">
        <header><h3>Bài đăng {code}</h3><button type="button" className="adm-x" aria-label="Đóng" onClick={onClose}>×</button></header>
        <div className="adm-igp">
          <div className="adm-igp__phone">
            <div className="adm-igp__top"><i aria-hidden="true">{name[0].toUpperCase()}</i><b>{name}</b></div>
            {/* Instagram cắt mọi ảnh theo tỷ lệ ảnh đầu, dọc nhất 4:5, ngang nhất 1.91:1 */}
            <div className="adm-igp__pic" style={{ aspectRatio: ratio }}>
              {fr && info && <div className="adm-igp__frame" hidden={at !== 0}><FramePreview frame={fr} photo={images[0]} text={{ ...info, name: f.name }} adj={f} label="Ảnh 1, có khung" /></div>}
              {pic ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={pic} alt={`Ảnh ${at + 1}`} onLoad={(e) => { if (at === 0) setPhotoRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight || 1); }} />
              ) : !total && <p>Đôi này chưa có ảnh</p>}
              {total > 1 && <span>{at + 1}/{total}</span>}
              {at > 0 && <button type="button" className="is-prev" aria-label="Ảnh trước" onClick={() => go(at - 1)}>‹</button>}
              {at < total - 1 && <button type="button" className="is-next" aria-label="Ảnh sau" onClick={() => go(at + 1)}>›</button>}
            </div>
            <p className="adm-igp__cap"><b>{name}</b> {text}</p>
          </div>
          <div className="adm-igp__edit">
            {onFixPhotos && <button type="button" className="adm-btn adm-btn--ghost" onClick={onFixPhotos}>Ảnh sai đôi? Sửa ảnh</button>}
            {canFrame && (
              <fieldset className="adm-igp__fr">
                <legend>Khung ảnh đầu</legend>
                <label>Khung
                  <select value={f.slot ?? ""} onChange={(e) => setSlot(e.target.value)}>
                    {(["nam", "nu"] as Slot[]).map((s) => <option key={s} value={s}>{SLOT_NAME[s]}</option>)}
                    <option value="">Không dùng khung</option>
                  </select>
                </label>
                {fr && <>
                  <label>Tên trên khung<input value={f.name} maxLength={60} onChange={(e) => tune({ name: e.target.value })} /></label>
                  <label>Kéo giày lên / xuống<input type="range" min={0} max={1} step={0.01} value={f.pos} onChange={(e) => tune({ pos: Number(e.target.value) })} /></label>
                  <label>Phóng to<input type="range" min={1} max={2} step={0.01} value={f.zoom} onChange={(e) => tune({ zoom: Number(e.target.value) })} /></label>
                </>}
                {auto && <button type="button" className="adm-link" onClick={() => tune({ ...auto, pos: DEFAULT_POS, zoom: 1 })}>Để web tự chọn lại</button>}
              </fieldset>
            )}
            <label>Caption của đôi này
              <textarea rows={12} value={text} onChange={(e) => setText(e.target.value)} />
            </label>
            <small className={text.length > MAX ? "adm-ig-err" : ""}>{text.length.toLocaleString("vi-VN")}/2.200 ký tự</small>
            {tags > MAX_TAGS && <small className="adm-ig-err">Đang có {tags} hashtag, Instagram chỉ cho tối đa {MAX_TAGS}.</small>}
            {template != null && text !== template && <button type="button" className="adm-link" onClick={() => setText(template)}>Dùng lại caption mẫu</button>}
          </div>
        </div>
        <footer>
          <button type="button" className="adm-btn adm-btn--ghost" onClick={onClose}>Hủy</button>
          <button type="button" className="adm-btn" disabled={!text.trim() || text.length > MAX || tags > MAX_TAGS || (!!fr && !f.name.trim())} onClick={() => onSave(text, { ...f, name: f.name.trim() })}>Lưu bài này</button>
        </footer>
      </div>
    </div>
  );
}
