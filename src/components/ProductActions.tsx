"use client";
import { useState } from "react";
import type { Product } from "@/lib/types";
import type { Dict } from "@/lib/i18n";
import { site, igUrl, zaloUrl } from "@/config/site";
import { Checkout } from "./Checkout";

/** Nút mua / giữ giày. "Mua ngay" mở form đặt hàng + mã VietQR. "Giữ giày" làm ở bước sau. */
export function ProductActions({ p, t }: { p: Product; t: Dict }) {
  const [msg, setMsg] = useState("");
  const [buy, setBuy] = useState(false);
  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(""), 3200); };
  const ig = igUrl(p.gender === "nu" ? site.instagram.women : site.instagram.men);
  const zalo = zaloUrl(site.zalo);
  const copy = () => navigator.clipboard?.writeText(p.code).then(() => flash(`${t.product.copied}: ${p.code}`));
  return (
    <div className="actions">
      {p.status === "available" ? (
        <div className="actions__row">
          <button className="btn btn--dark btn--block" onClick={() => setBuy(true)}>{t.checkout.buy}</button>
          <button className="btn btn--ghost btn--block" onClick={() => flash(t.product.soon)}>{t.product.hold}</button>
        </div>
      ) : (
        <p className={`notice notice--${p.status}`}>{p.status === "locked" ? t.product.lockedNote : p.status === "held" ? t.product.heldNote : t.product.soldNote}</p>
      )}
      <div className="actions__ask">
        <span>{t.product.ask}:</span>
        {zalo && <a className="btn btn--sm btn--sage" href={zalo} target="_blank" rel="noopener">Zalo</a>}
        <a className="btn btn--sm btn--sage" href={ig} target="_blank" rel="noopener" onClick={copy}>Instagram</a>
        <button className="btn btn--sm btn--ghost" onClick={copy}>{t.product.copy} {p.code}</button>
      </div>
      {msg && <div className="toast" role="status">{msg}</div>}
      {buy && <Checkout p={p} t={t} onClose={() => setBuy(false)} />}
    </div>
  );
}
