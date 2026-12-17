"use client";

import { useEffect, useRef, useState } from "react";

// Hổ há miệng (video ngắn, đã xóa mã QR tĩnh của shop) → khi há xong thì hiện mã QR động
// (đúng số tiền + nội dung đơn) vào giữa miệng.
export function TigerQr({ qr, expired }: { qr: string; expired: boolean }) {
  const vid = useRef<HTMLVideoElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const v = vid.current;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!v || reduce) { setOpen(true); return; }
    v.play().catch(() => setOpen(true)); // trình duyệt chặn tự phát → hiện luôn
    const t = setTimeout(() => setOpen(true), 3000); // phòng khi video tải chậm
    return () => clearTimeout(t);
  }, []);

  return (
    <div className={`co__qr ${open ? "is-open" : ""} ${expired ? "is-expired" : ""}`}>
      <video
        ref={vid}
        className="co__qrFrame"
        src="/brand/qr-tiger.mp4"
        poster="/brand/qr-tiger-closed.webp"
        muted
        playsInline
        preload="auto"
        width={720}
        height={1014}
        onEnded={() => setOpen(true)}
        onError={() => setOpen(true)}
        aria-hidden="true"
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="co__qrStill" src="/brand/qr-tiger-open.webp" alt="" width={720} height={1014} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {qr && <img className="co__qrCode" src={qr} alt="VietQR" width={280} height={280} />}
    </div>
  );
}
