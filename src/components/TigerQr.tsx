"use client";

import { useEffect, useState } from "react";

const ANIM = "/brand/qr-tiger.webp"; // ảnh động nền trong suốt, chạy 1 lần (~0.95s)
const OPEN = "/brand/qr-tiger-open.webp"; // khung cuối: miệng đã há
const ANIM_MS = 950;

// Hổ há miệng (đã xóa mã QR tĩnh của shop) → há xong thì hiện mã QR động
// (đúng số tiền + nội dung đơn) vào giữa miệng.
export function TigerQr({ qr, expired }: { qr: string; expired: boolean }) {
  const [src, setSrc] = useState("");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let url = "";
    let t: ReturnType<typeof setTimeout> | undefined;
    let done = false;
    const finish = () => { if (!done) { done = true; setSrc(OPEN); setOpen(true); } };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { finish(); return; }
    // Tải thành blob → link mới mỗi lần mở, để ảnh động luôn chạy lại từ đầu
    fetch(ANIM)
      .then((r) => (r.ok ? r.blob() : Promise.reject()))
      .then((b) => {
        if (done) return;
        url = URL.createObjectURL(b);
        setSrc(url);
        t = setTimeout(() => setOpen(true), ANIM_MS);
      })
      .catch(finish);
    const safety = setTimeout(finish, 4000);
    return () => { done = true; clearTimeout(t); clearTimeout(safety); if (url) URL.revokeObjectURL(url); };
  }, []);

  return (
    <div className={`co__qr ${open ? "is-open" : ""} ${expired ? "is-expired" : ""}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="co__qrFrame" src={src || undefined} alt="" width={540} height={760} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {qr && <img className="co__qrCode" src={qr} alt="VietQR" width={280} height={280} />}
    </div>
  );
}
