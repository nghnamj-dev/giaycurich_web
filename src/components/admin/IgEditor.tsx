"use client";
/** Xem thử 1 bài Instagram (ảnh lướt ngang + caption như trên điện thoại) và sửa caption riêng cho đôi đó. */
import { useState } from "react";

const MAX = 2200; // giới hạn caption của Instagram
const MAX_TAGS = 5; // Instagram giới hạn 5 hashtag mỗi bài (từ 12/2025)

export function IgEditor({ code, handle, images, caption, template, onClose, onSave }: {
  code: string; handle: string; images: string[]; caption: string;
  /** Caption mẫu đã điền sẵn; có thì hiện nút quay về mẫu. */
  template?: string;
  onClose: () => void; onSave: (caption: string) => void;
}) {
  const [text, setText] = useState(caption);
  const [i, setI] = useState(0);
  const [ratio, setRatio] = useState(1);
  const pics = images.slice(0, 10);
  const name = handle.replace("@", "");
  const tags = text.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0;
  const go = (n: number) => setI(Math.max(0, Math.min(pics.length - 1, n)));

  return (
    <div className="adm-modal" role="dialog" aria-modal="true" aria-label={`Bài đăng ${code}`}>
      <div className="adm-card adm-editor">
        <header><h3>Bài đăng {code}</h3><button type="button" className="adm-x" aria-label="Đóng" onClick={onClose}>×</button></header>
        <div className="adm-igp">
          <div className="adm-igp__phone">
            <div className="adm-igp__top"><i aria-hidden="true">{name[0].toUpperCase()}</i><b>{name}</b></div>
            {/* Instagram cắt mọi ảnh theo tỷ lệ ảnh đầu, dọc nhất 4:5, ngang nhất 1.91:1 */}
            <div className="adm-igp__pic" style={{ aspectRatio: ratio }}>
              {pics.length ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={pics[i]} alt={`Ảnh ${i + 1}`} onLoad={(e) => { if (i === 0) setRatio(Math.max(0.8, Math.min(1.91, e.currentTarget.naturalWidth / e.currentTarget.naturalHeight || 1))); }} />
              ) : <p>Đôi này chưa có ảnh</p>}
              {pics.length > 1 && <span>{i + 1}/{pics.length}</span>}
              {i > 0 && <button type="button" className="is-prev" aria-label="Ảnh trước" onClick={() => go(i - 1)}>‹</button>}
              {i < pics.length - 1 && <button type="button" className="is-next" aria-label="Ảnh sau" onClick={() => go(i + 1)}>›</button>}
            </div>
            <p className="adm-igp__cap"><b>{name}</b> {text}</p>
          </div>
          <div className="adm-igp__edit">
            <label>Caption của đôi này
              <textarea rows={14} value={text} onChange={(e) => setText(e.target.value)} />
            </label>
            <small className={text.length > MAX ? "adm-ig-err" : ""}>{text.length.toLocaleString("vi-VN")}/2.200 ký tự</small>
            {tags > MAX_TAGS && <small className="adm-ig-err">Đang có {tags} hashtag, Instagram chỉ cho tối đa {MAX_TAGS}.</small>}
            {template != null && text !== template && <button type="button" className="adm-link" onClick={() => setText(template)}>Dùng lại caption mẫu</button>}
            <small>Muốn đổi ảnh hoặc thứ tự ảnh: vào mục Giày, bấm Sửa ở đôi {code}.</small>
          </div>
        </div>
        <footer>
          <button type="button" className="adm-btn adm-btn--ghost" onClick={onClose}>Hủy</button>
          <button type="button" className="adm-btn" disabled={!text.trim() || text.length > MAX || tags > MAX_TAGS} onClick={() => onSave(text)}>Lưu caption</button>
        </footer>
      </div>
    </div>
  );
}
