"use client";
/**
 * Tra cứu đơn: khách nhập SĐT + mã đơn DHxxxx → hàm lookup_orders (Supabase) trả về mọi đơn của SĐT đó.
 * Chưa dùng OTP (chủ shop chọn 19/12). Hàm có chặn dò: 8 lần sai / SĐT / giờ.
 * Máy khách nhớ SĐT + mã đơn gần nhất (localStorage "gcr_last_order", Checkout lưu khi đặt) để điền sẵn.
 */
import { useEffect, useState } from "react";
import type { Dict, Locale } from "@/lib/i18n";
import { fill } from "@/lib/i18n";
import { vnd, fmtSize } from "@/lib/format";
import { site, zaloUrl } from "@/config/site";
import { sbRpc } from "@/lib/supabase";

type Row = {
  order_no: string; created_at: string; product_code: string; product_name: string; size_eu: number | null;
  price: number; shipping_fee: number; amount: number; paid_amount: number; pay_type: string; delivery: "ship" | "pickup" | "sameday";
  status: "pending" | "paid" | "holding" | "done" | "cancelled"; pickup_date: string | null; province: string | null; ward: string | null; image: string | null;
};

export const LAST_ORDER_KEY = "gcr_last_order";
const clean = (s: string) => s.replace(/[\s.]/g, "");
const PENDING_OLD_MIN = 30; // đơn chờ thanh toán quá 30 phút → "chưa nhận được thanh toán"

export function OrderLookup({ t, lang }: { t: Dict; lang: Locale }) {
  const c = t.lookup;
  const [phone, setPhone] = useState("");
  const [no, setNo] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [shownPhone, setShownPhone] = useState("");
  const [checkedAt, setCheckedAt] = useState(0);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    let saved: { phone?: string; order_no?: string } = {};
    try { saved = JSON.parse(localStorage.getItem(LAST_ORDER_KEY) || "{}"); } catch {}
    const qNo = q.get("ma") || "";
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNo(qNo || saved.order_no || "");
    if (!qNo || qNo === saved.order_no) setPhone(saved.phone || "");
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const p = clean(phone);
    const n = clean(no).toUpperCase();
    if (!/^0\d{9}$/.test(p)) return setErr(c.errPhone);
    if (!/^(DH)?\d{1,12}$/.test(n)) return setErr(c.errNo);
    setErr(""); setBusy(true);
    try {
      const r = await sbRpc<Row[]>("lookup_orders", { p_phone: p, p_order_no: n });
      if (!r.length) { setErr(c.notFound); return; }
      setRows(r); setShownPhone(p); setCheckedAt(Date.now());
      try { localStorage.setItem(LAST_ORDER_KEY, JSON.stringify({ phone: p, order_no: n.startsWith("DH") ? n : `DH${n}` })); } catch {}
    } catch (ex) {
      const m = ex instanceof Error ? ex.message : "";
      setErr(m === "too_many_tries" ? c.tooMany : m === "invalid_phone" ? c.errPhone : m === "invalid_order_no" ? c.errNo : c.errServer);
    } finally { setBusy(false); }
  };

  const dateFmt = (iso: string) => new Date(iso).toLocaleDateString(lang === "vi" ? "vi-VN" : "en-GB", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });

  return (
    <div className="lk__wrap">
      {!rows ? (
        <form className="lk__form" onSubmit={submit} noValidate>
          <label className="fld"><span>{c.phone}</span>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="09xx xxx xxx" required />
          </label>
          <label className="fld"><span>{c.orderNo}</span>
            <input value={no} onChange={(e) => setNo(e.target.value)} autoCapitalize="characters" autoComplete="off" placeholder={c.orderNoPh} required />
          </label>
          <p className="co__muted lk__forgot">{c.forgot}</p>
          {err && <p className="co__err" role="alert">{err}</p>}
          <button className="btn btn--dark" type="submit" disabled={busy}>{busy ? c.searching : c.submit}</button>
        </form>
      ) : (
        <div className="lk__result">
          <div className="lk__head">
            <h2 className="section__title section__title--sm">{fill(c.found, { phone: shownPhone.replace(/^(\d{4})(\d{3})(\d{3})$/, "$1 $2 $3") })}</h2>
            <button className="link-btn" onClick={() => { setRows(null); setErr(""); }}>{c.again}</button>
          </div>
          {rows.map((o) => {
            const old = o.status === "pending" && checkedAt - new Date(o.created_at).getTime() > PENDING_OLD_MIN * 60000;
            const st = old ? c.status.pendingOld : c.status[o.status];
            const total = o.price + (o.shipping_fee || 0);
            const remain = Math.max(0, total - (o.paid_amount || 0));
            const done = o.status === "done" || o.status === "cancelled";
            return (
              <article key={o.order_no} className={`lk__card lk__card--${old ? "old" : o.status}`}>
                <header className="lk__cardHead">
                  <b>{o.order_no}</b>
                  <span className="lk__st">{st}</span>
                </header>
                <div className="lk__item">
                  {o.image
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={o.image} alt="" width={88} height={88} loading="lazy" />
                    : <span className="lk__noimg" />}
                  <div>
                    <p className="lk__name">{o.product_name}</p>
                    <p className="co__muted">{o.product_code}{o.size_eu ? ` · ${c.size} EU ${fmtSize(Number(o.size_eu))}` : ""} · {c.placed} {dateFmt(o.created_at)}</p>
                  </div>
                </div>
                <dl className="co__sum">
                  <dt>{c.shoe}</dt><dd>{vnd(o.price)}</dd>
                  <dt>{c.shipFee}</dt><dd>{o.delivery === "ship" ? vnd(o.shipping_fee) : o.delivery === "sameday" ? c.later : c.free}</dd>
                  <dt>{c.total}</dt><dd>{vnd(total)}</dd>
                  <dt>{c.paid}</dt><dd>{vnd(o.paid_amount || 0)}</dd>
                  {!done && remain > 0 && <><dt>{c.remain}</dt><dd>{vnd(remain)}</dd></>}
                  <dt>{c.receive}</dt>
                  <dd>{c[o.delivery]}{o.delivery === "pickup" && o.pickup_date ? <small> · {c.pickupOn} {o.pickup_date.split("-").reverse().join("/")}</small>
                    : o.province ? <small> · {[o.ward, o.province].filter(Boolean).join(", ")}</small> : null}</dd>
                </dl>
                {old && <p className="co__muted">{c.pendingOldNote}</p>}
              </article>
            );
          })}
        </div>
      )}

      <aside className="lk__zalo">
        <h2 className="section__title section__title--sm">{c.zaloTitle}</h2>
        <p>{c.zaloText}</p>
        {site.zalo && (
          <a className="zalo-btn" href={zaloUrl(site.zalo)} target="_blank" rel="noopener">
            <span className="zalo-btn__ico">Zalo</span>
            <span><b>{c.zaloBtn}</b><small>{c.zaloSub}</small></span>
          </a>
        )}
        {site.zaloCommunity && <a className="link-arrow" href={site.zaloCommunity} target="_blank" rel="noopener">{c.community} →</a>}
      </aside>
    </div>
  );
}
