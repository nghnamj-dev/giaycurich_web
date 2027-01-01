"use client";
/**
 * Đặt mua 1 đôi: (1) điền thông tin → (2) xác nhận → (3) mã VietQR có sẵn số tiền + mã giày, giữ giày 5 phút.
 * Bấm xác nhận → lưu đơn vào Supabase (hàm place_order) và khóa giày 5 phút. Sau này SePay tự xác nhận tiền.
 */
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import type { Product } from "@/lib/types";
import { fill, type Dict } from "@/lib/i18n";
import { plusMonth, vnd } from "@/lib/format";
import { site, zaloUrl } from "@/config/site";
import { payment } from "@/config/payment";
import { provinces } from "@/data/provinces";
import { vietQrPayload } from "@/lib/vietqr";
import { sbRpc } from "@/lib/supabase";
import { TigerQr, preloadTiger } from "./TigerQr";

type Placed = { order_no: string; amount: number; transfer_content: string; locked_until: string };

type Delivery = "ship" | "pickup" | "sameday";
type Pay = "deposit" | "full";
type Form = { name: string; phone: string; delivery: Delivery; province: string; ward: string; street: string; note: string; pay: Pay; deposit: number; pickupDate: string };

/** Hôm nay, yyyy-mm-dd theo giờ máy khách */
const isoDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const viDate = (iso: string) => iso.split("-").reverse().join("/");
const lastPickup = () => plusMonth(isoDay()); // giữ giày tối đa 1 tháng, giống hàm place_order

export function Checkout({ p, t, onClose }: { p: Product; t: Dict; onClose: () => void }) {
  const c = t.checkout;
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [f, setF] = useState<Form>({ name: "", phone: "", delivery: "ship", province: provinces[0], ward: "", street: "", note: "", pay: "deposit", deposit: site.deposit, pickupDate: "" });
  const [err, setErr] = useState("");
  const [qr, setQr] = useState("");
  const [deadline, setDeadline] = useState(0);
  const [now, setNow] = useState(0);
  const [order, setOrder] = useState<Placed | null>(null);
  const [busy, setBusy] = useState(false);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const needAddr = f.delivery !== "pickup";
  const pay: Pay = f.delivery === "sameday" ? "full" : f.pay; // giao trong ngày: bắt buộc trả đủ
  const zalo = zaloUrl(site.zalo);
  const fee = f.delivery === "ship" ? site.shippingFee : 0;
  const total = p.price + fee;
  const payNow = pay === "deposit" ? f.deposit : total;
  const minDeposit = Math.min(site.deposit, total);
  const content = order?.transfer_content ?? p.code;

  useEffect(() => { preloadTiger(); }, []);

  // khóa cuộn trang phía sau + phím Esc để đóng
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", onKey); };
  }, [onClose]);

  // Tự kiểm tra đơn đã nhận tiền chưa (SePay báo tiền vào, hoặc shop bấm "đã trả" trong /admin)
  const [paidOk, setPaidOk] = useState(false);
  useEffect(() => {
    if ((step !== 3 && step !== 4) || !order || paidOk) return;
    let stop = false;
    const check = async () => {
      try {
        const rows = await sbRpc<{ status: string }[]>("order_status", { p_order_no: order.order_no, p_phone: f.phone.replace(/[\s.]/g, "") });
        if (!stop && rows?.[0] && ["paid", "holding", "done"].includes(rows[0].status)) { setPaidOk(true); setStep(4); }
      } catch { /* thử lại lần sau */ }
    };
    check();
    const id = setInterval(check, 4000);
    return () => { stop = true; clearInterval(id); };
  }, [step, order, paidOk, f.phone]);

  // đồng hồ đếm ngược ở bước QR
  useEffect(() => {
    if (step !== 3) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [step]);

  function validate() {
    if (f.name.trim().length < 2) return c.errName;
    if (!/^0\d{9}$/.test(f.phone.replace(/[\s.]/g, ""))) return c.errPhone;
    if (needAddr && (!f.ward.trim() || !f.street.trim())) return c.errAddr;
    if (f.delivery === "pickup" && (!f.pickupDate || f.pickupDate < isoDay() || f.pickupDate > lastPickup())) return c.errDate;
    if (pay === "deposit" && f.deposit < minDeposit) return fill(f.deposit ? c.errDepositMin : c.errDepositEmpty, { min: vnd(minDeposit) });
    if (pay === "deposit" && f.deposit > total) return fill(c.errDepositMax, { total: vnd(total) });
    return "";
  }

  const errText = (m: string) =>
    m === "locked" ? c.errLocked : m === "not_available" ? c.errSold : m === "too_many_orders" ? c.errMany
    : m === "invalid_phone" ? c.errPhone : m === "invalid_name" ? c.errName : m === "invalid_address" ? c.errAddr
    : m === "invalid_pickup_date" ? c.errDate : m === "invalid_deposit" ? fill(c.errDepositMin, { min: vnd(minDeposit) }) : c.errServer;

  async function showQr(o: Placed) {
    const payload = vietQrPayload({ bin: payment.bin, account: payment.account, service: payment.service, amount: o.amount, content: o.transfer_content });
    setQr(await QRCode.toDataURL(payload, { width: 740, margin: 0, errorCorrectionLevel: "M", color: { dark: "#000000ff", light: "#f8f8f8ff" } }));
    const t0 = Date.now();
    setNow(t0);
    setDeadline(t0 + payment.lockMinutes * 60_000);
    setStep(3);
  }

  /** Lưu đơn + khóa giày (lần đầu), hoặc giữ thêm 5 phút cho đơn cũ (khi hết giờ). */
  async function makeQr() {
    if (busy) return;
    setBusy(true); setErr("");
    try {
      if (order) {
        await sbRpc<string>("renew_order_lock", { p_order_no: order.order_no, p_phone: f.phone });
        await showQr(order);
      } else {
        const rows = await sbRpc<Placed[]>("place_order", {
          p_code: p.code, p_name: f.name, p_phone: f.phone, p_delivery: f.delivery,
          p_province: needAddr ? f.province : null, p_ward: needAddr ? f.ward : null, p_street: needAddr ? f.street : null,
          p_pickup_date: f.delivery === "pickup" ? f.pickupDate : null, p_note: f.note || null, p_pay_type: pay, p_deposit: pay === "deposit" ? f.deposit : null,
        });
        const o = rows[0];
        setOrder(o);
        // nhớ đơn trên máy khách để trang Tra cứu đơn điền sẵn (xem OrderLookup.tsx)
        try { localStorage.setItem("gcr_last_order", JSON.stringify({ phone: f.phone.replace(/[^0-9]/g, "") })); } catch {}
        await showQr(o);
      }
    } catch (e) {
      setErr(errText((e as Error).message));
    } finally {
      setBusy(false);
    }
  }

  const left = Math.max(0, deadline - now);
  const mm = String(Math.floor(left / 60000)).padStart(2, "0"), ss = String(Math.floor((left % 60000) / 1000)).padStart(2, "0");
  const addr = needAddr ? `${f.street}, ${f.ward}, ${f.province}` : c.pickupNote;
  const dLabel = { ship: c.ship, pickup: c.pickup, sameday: c.sameday }[f.delivery];

  return (
    <div className="co" role="dialog" aria-modal="true" aria-label={c.buy}>
      <div className="co__backdrop" onClick={onClose} />
      <div className="co__panel">
        <div className="co__head">
          <ol className="co__steps">{[c.step1, c.step2, c.step3].map((s, i) => <li key={s} className={step >= i + 1 ? "is-on" : ""}><b>{i + 1}</b><span>{s}</span></li>)}</ol>
          <button className="x" onClick={onClose} aria-label={c.close}>×</button>
        </div>

        <div className="co__item">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={p.cutout ?? p.images[0]} alt="" />
          <div><b>{p.name}</b><span>{p.code} · EU {p.sizeEU} · {p.lengthCm} cm</span><strong>{vnd(p.price)}</strong></div>
        </div>

        {step === 1 && (
          <form className="co__body" onSubmit={(e) => { e.preventDefault(); const v = validate(); setErr(v); if (!v) setStep(2); }} noValidate>
            <label className="fld"><span>{c.name}</span><input value={f.name} onChange={(e) => set("name", e.target.value)} autoComplete="name" required /></label>
            <label className="fld"><span>{c.phone}</span><input value={f.phone} onChange={(e) => set("phone", e.target.value)} inputMode="tel" autoComplete="tel" placeholder="09xx xxx xxx" required /></label>

            <fieldset className="opts"><legend>{c.delivery}</legend>
              {(["ship", "pickup", "sameday"] as Delivery[]).map((d) => (
                <label key={d} className={`opt ${f.delivery === d ? "is-on" : ""}`}>
                  <input type="radio" name="delivery" checked={f.delivery === d} onChange={() => set("delivery", d)} />
                  <b>{c[d]}</b><small>{c[`${d}Note` as "shipNote"]}</small>
                </label>
              ))}
            </fieldset>

            {f.delivery === "pickup" && (
              <label className="fld"><span>{c.pickupDate}</span>
                <input type="date" value={f.pickupDate} min={isoDay()} max={lastPickup()} onChange={(e) => set("pickupDate", e.target.value)} />
                <small className="fld__note">{c.pickupDateNote}</small>
              </label>
            )}
            {needAddr && (
              <div className="co__addr">
                <label className="fld"><span>{c.province}</span>
                  <select value={f.province} onChange={(e) => set("province", e.target.value)}>{provinces.map((x) => <option key={x}>{x}</option>)}</select>
                </label>
                <label className="fld"><span>{c.ward}</span><input value={f.ward} onChange={(e) => set("ward", e.target.value)} /></label>
                <label className="fld fld--wide"><span>{c.street}</span><input value={f.street} onChange={(e) => set("street", e.target.value)} autoComplete="street-address" /></label>
              </div>
            )}
            <label className="fld"><span>{c.note}</span><textarea rows={2} value={f.note} onChange={(e) => set("note", e.target.value)} /></label>

            {f.delivery === "sameday" ? (
              <div className="co__sameday">
                <p><b>{c.pay}: {c.full}</b><br />{c.samedayPay}</p>
                <ZaloBtn href={zalo} c={c} />
              </div>
            ) : (
            <fieldset className="opts opts--2"><legend>{c.pay}</legend>
              {(["deposit", "full"] as Pay[]).map((d) => (
                <label key={d} className={`opt ${f.pay === d ? "is-on" : ""}`}>
                  <input type="radio" name="pay" checked={f.pay === d} onChange={() => set("pay", d)} />
                  <b>{c[d]}</b><small>{c[`${d}Note` as "depositNote"]}</small>
                </label>
              ))}
            </fieldset>
            )}
            {pay === "deposit" && (
              <label className="fld"><span>{c.depositAmount}</span>
                <input inputMode="numeric" value={f.deposit ? f.deposit.toLocaleString("vi-VN") : ""} placeholder={minDeposit.toLocaleString("vi-VN")}
                  onChange={(e) => set("deposit", Number(e.target.value.replace(/\D/g, "").slice(0, 9)))} />
                <small className="fld__note">{fill(c.depositHint, { min: vnd(minDeposit) })}</small>
              </label>
            )}
            {err && <p className="co__err" role="alert">{err}</p>}
            <button className="btn btn--dark btn--block" type="submit">{c.next}</button>
          </form>
        )}

        {step === 2 && (
          <div className="co__body">
            <dl className="co__sum">
              <dt>{c.to}</dt><dd>{f.name} · {f.phone}</dd>
              <dt>{c.receive}</dt><dd>{dLabel}<br /><small>{addr}</small></dd>
              {f.delivery === "pickup" && <><dt>{c.pickupDate}</dt><dd>{viDate(f.pickupDate)}</dd></>}
              {f.note && <><dt>{c.note}</dt><dd>{f.note}</dd></>}
            </dl>
            <dl className="co__money">
              <dt>{c.shoe}</dt><dd>{vnd(p.price)}</dd>
              <dt>{c.shipFee}</dt><dd>{f.delivery === "ship" ? vnd(fee) : f.delivery === "pickup" ? c.free : c.later}</dd>
              <dt>{c.total}</dt><dd>{vnd(total)}</dd>
              <dt className="big">{c.payNow}</dt><dd className="big">{vnd(payNow)}</dd>
              {total > payNow && <><dt>{c.remain}</dt><dd>{vnd(total - payNow)}</dd></>}
            </dl>
            <div className="co__row">
              <button className="btn btn--ghost" onClick={() => setStep(1)}>{c.back}</button>
              <button className="btn btn--dark" onClick={makeQr} disabled={busy}>{busy ? c.sending : c.confirm}</button>
            </div>
            {err && <p className="co__err" role="alert">{err}</p>}
            {err && <ZaloBtn href={zalo} c={c} />}
          </div>
        )}

        {step === 3 && (
          <div className="co__body co__pay">
            {/* Khung hổ của shop; mã QR động (có sẵn số tiền + nội dung) đặt vào miệng hổ */}
            <TigerQr qr={qr} caption={`${payment.bankName} · VietQR`} expired={left === 0} />
            {left > 0
              ? <p className="co__timer">{c.timer} <b>{mm}:{ss}</b></p>
              : <p className="co__err">{c.expired} <button className="link-btn" onClick={makeQr} disabled={busy}>{c.renew}</button></p>}
            {err && <p className="co__err" role="alert">{err}</p>}
            <dl className="co__money">
              <dt>{c.orderNo}</dt><dd><b>{order?.order_no}</b></dd>
              <dt>{c.amount}</dt><dd className="big">{vnd(order?.amount ?? payNow)}</dd>
              <dt>{c.content}</dt><dd><code>{content}</code><CopyBtn text={content} t={t} /></dd>
              <dt>{c.bank}</dt><dd>{payment.bankName}</dd>
              {/^\d+$/.test(payment.account) && <><dt>{c.account}</dt><dd>{payment.account}<CopyBtn text={payment.account} t={t} /></dd></>}
              <dt>{c.holder}</dt><dd>{payment.accountName || c.notSet}</dd>
            </dl>
            <p className="co__hint">{c.qrHint}</p>
            {f.delivery === "sameday" && <ZaloBtn href={zalo} c={c} />}
            <button className="btn btn--dark btn--block" disabled={left === 0} onClick={() => setStep(4)}>{c.paid}</button>
          </div>
        )}

        {step === 4 && (
          <div className="co__body co__done">
            {paidOk ? <>
              <p className="co__check">✓</p>
              <h3 className="co__okTitle">{c.paidOk}</h3>
              <p>{c.paidOkText}</p>
            </> : <>
              <p className="co__check co__check--wait">…</p>
              <p>{c.thanks}</p>
              <p className="co__muted">{c.waitingAuto}</p>
            </>}
            {f.delivery === "sameday" && <ZaloBtn href={zalo} c={c} />}
            {order && <p className="co__muted">{c.previewNote}<b>{order.order_no}</b>. {t.lookup.saveHint} <a href={t.lookup.href}>{t.lookup.nav}</a>.</p>}
            <button className="btn btn--dark btn--block" onClick={onClose}>{c.close}</button>
          </div>
        )}
      </div>
    </div>
  );
}

function CopyBtn({ text, t }: { text: string; t: Dict }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" className="co__copy" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 2000); } catch {}
    }}>{ok ? t.product.copied : t.product.copy}</button>
  );
}

function ZaloBtn({ href, c }: { href: string; c: Dict["checkout"] }) {
  if (!href) return null;
  return (
    <a className="zalo-btn" href={href} target="_blank" rel="noopener">
      <span className="zalo-btn__ico">Zalo</span>
      <span><b>{c.zaloBtn}</b><small>{c.zaloSub}</small></span>
    </a>
  );
}
