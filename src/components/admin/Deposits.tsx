"use client";
/**
 * Mục "Giày cọc": ghi khách cọc giữ giày (tối đa 1 tháng), xem đôi nào sắp hoặc đã đến hạn, xử lý khi khách lấy hoặc bỏ.
 * Giày tự đổi trạng thái theo (trigger trong supabase/migrations/20261231_giay_coc.sql). Đơn web đang giữ giày cũng hiện ở đây.
 * Đến hạn thì bot Telegram báo (api/telegram/coc).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { sb } from "@/lib/sb-browser";
import { fmtSize, vnd } from "@/lib/format";
import type { Role } from "./AdminApp";
import type { Order } from "./Orders";

type Deposit = {
  id: number; product_code: string; product_name: string; size_eu: number | null; price: number | null;
  customer_name: string; phone: string | null; amount: number; deposit_date: string; due_date: string;
  note: string | null; status: "active" | "done" | "cancelled"; closed_at: string | null;
};
type Shoe = { code: string; name: string; size_eu: number; price: number; images: string[]; status: string };
type Item = {
  key: string; code: string; name: string; size: number | null; customer: string; phone: string | null; amount: number; rest: number | null;
  since: string; due: string; note: string | null; status: Deposit["status"]; closed: string | null; dep?: Deposit; order?: Order;
};
type View = "active" | "due" | "closed";

const vnDay = (iso: string | number) => new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString().slice(0, 10);
const d = (day: string) => day.split("-").reverse().join("/");
/** Cộng 1 tháng, cuối tháng thì lùi về ngày cuối (31/01 → 28/02), giống cách tính của cơ sở dữ liệu. */
function plusMonth(day: string) {
  const [y, m, dd] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(dd, last))).toISOString().slice(0, 10);
}
const daysLeft = (due: string, today: string) => Math.round((Date.parse(due) - Date.parse(today)) / 86400_000);
const ERR: [string, string][] = [
  ["deposit_sold", "Đôi này đã bán rồi, không ghi cọc được."],
  ["deposit_web_order", "Đôi này đang giữ cho một đơn trên web, đã có sẵn trong danh sách."],
  ["deposit_locked", "Có khách web đang chuyển khoản đôi này. Chờ 5 phút rồi thử lại."],
  ["deposits_one_active", "Đôi này đang có khách cọc rồi."],
  ["deposits_max_1_month", "Hạn giữ phải trong vòng 1 tháng kể từ ngày cọc."],
  ["deposit_closed", "Phiếu này đã xử lý rồi. Bấm Tải lại để xem."],
];
const explain = (m: string) => ERR.find(([k]) => m.includes(k))?.[1] ?? `Chưa lưu được: ${m}`;

export function Deposits({ role }: { role: Role }) {
  const [deps, setDeps] = useState<Deposit[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [shoes, setShoes] = useState<Map<string, Shoe>>(new Map());
  const [ready, setReady] = useState(false);
  const [view, setView] = useState<View>("active");
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  const [form, setForm] = useState<Deposit | "new" | null>(null);
  const [today, setToday] = useState(() => vnDay(Date.now()));

  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([
      sb().from("deposits").select("*").order("due_date").limit(1000),
      sb().from("orders").select("*").eq("status", "holding"),
      sb().from("products").select("code,name,size_eu,price,images,status").order("code"),
    ]);
    const error = a.error ?? b.error ?? c.error;
    if (error) { setMsg(`Lỗi tải danh sách: ${error.message}`); return; }
    setToday(vnDay(Date.now())); // để trang mở qua đêm
    setDeps(a.data as Deposit[]); setOrders(b.data as Order[]);
    setShoes(new Map((c.data as Shoe[]).map((s) => [s.code, s])));
    setReady(true);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- tải dữ liệu từ máy chủ (bất đồng bộ)
  useEffect(() => { load(); }, [load]);

  const items = useMemo<Item[]>(() => [
    ...deps.map((x) => ({
      key: `d${x.id}`, code: x.product_code, name: x.product_name, size: x.size_eu, customer: x.customer_name, phone: x.phone, amount: x.amount,
      rest: x.price == null ? null : x.price - x.amount, since: x.deposit_date, due: x.due_date, note: x.note, status: x.status, closed: x.closed_at && vnDay(x.closed_at), dep: x,
    })),
    ...orders.map((o) => ({
      key: o.id, code: o.product_code, name: o.product_name, size: o.size_eu, customer: o.customer_name, phone: o.phone, amount: o.amount,
      rest: o.price + o.shipping_fee - o.amount, since: vnDay(o.created_at), due: o.pickup_date ?? plusMonth(vnDay(o.created_at)), note: o.note, status: "active" as const, closed: null, order: o,
    })),
  ], [deps, orders]);
  const active = items.filter((i) => i.status === "active");
  const isDue = (i: Item) => i.status === "active" && i.due <= today;
  const s = q.trim().toLowerCase();
  const shown = items
    .filter((i) => (view === "closed" ? i.status !== "active" : view === "due" ? isDue(i) : i.status === "active")
      && (!s || `${i.code} ${i.customer} ${i.phone ?? ""} ${i.name} ${i.order?.order_no ?? ""}`.toLowerCase().includes(s)))
    .sort((a, b) => (view === "closed" ? (b.closed ?? "").localeCompare(a.closed ?? "") : a.due.localeCompare(b.due)));

  async function close(i: Item, status: "done" | "cancelled") {
    const sold = shoes.get(i.code)?.status === "sold";
    const ask = status === "done"
      ? `${i.customer} đã lấy đôi ${i.code}?${i.rest && i.rest > 0 ? ` Còn thu ${vnd(i.rest)}.` : ""} Giày sẽ chuyển sang Đã bán.`
      : `${i.customer} bỏ cọc đôi ${i.code}? ${sold ? "Giày vẫn ghi Đã bán trên web." : "Giày sẽ mở bán lại trên web."}`;
    if (!confirm(ask)) return;
    const { error } = i.order
      ? await sb().from("orders").update({ status }).eq("id", i.order.id)
      : await sb().from("deposits").update({ status }).eq("id", i.dep!.id);
    setMsg(error ? explain(error.message) : status === "done" ? `${i.code}: khách đã lấy, giày chuyển sang Đã bán.` : `${i.code}: đã bỏ cọc${sold ? "" : ", giày mở bán lại"}.`);
    load();
  }
  async function remove(i: Item) {
    if (!confirm(`Xóa hẳn phiếu cọc ${i.code} của ${i.customer}?`)) return;
    const { error } = await sb().from("deposits").delete().eq("id", i.dep!.id);
    setMsg(error ? `Chưa xóa được: ${error.message}` : `Đã xóa phiếu cọc ${i.code}.`);
    load();
  }

  return (
    <section>
      <div className="adm-bar">
        <h2>Giày cọc</h2>
        <input className="adm-search" placeholder="Tìm mã giày, tên khách, SĐT…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="adm-btn" onClick={() => setForm("new")} disabled={!ready}>+ Ghi cọc</button>
      </div>
      <p className="adm-note">Giữ tối đa 1 tháng. Đến hạn, bot Telegram nhắn vào buổi sáng. Đơn đang giữ giày trên web cũng nằm ở đây.</p>
      <div className="adm-chips">
        {([["active", `Đang cọc (${active.length})`], ["due", `Đến hạn (${items.filter(isDue).length})`], ["closed", "Đã xong"]] as [View, string][]).map(([k, l]) => (
          <button key={k} className={view === k ? "is-on" : ""} onClick={() => setView(k)}>{l}</button>
        ))}
      </div>
      {msg && <p className="adm-msg" role="status">{msg}</p>}
      {!ready && !msg && <p className="adm-empty">Đang tải…</p>}
      {ready && !shown.length && <p className="adm-empty">{s ? "Không tìm thấy phiếu cọc nào." : view === "due" ? "Chưa có đôi nào đến hạn." : view === "closed" ? "Chưa có phiếu nào xử lý xong." : "Chưa có đôi nào đang cọc. Bấm “Ghi cọc” khi khách đặt cọc."}</p>}
      <div className="adm-orders">
        {shown.map((i) => {
          const left = daysLeft(i.due, today), pic = shoes.get(i.code)?.images[0], st = shoes.get(i.code)?.status;
          return (
            <article key={i.key} className={`adm-order ${isDue(i) ? "is-overdue" : ""}`}>
              <header>
                <b>{i.code}</b>
                {i.order && <span className="adm-tag">Đơn web {i.order.order_no}</span>}
                {i.status !== "active"
                  ? <span className="adm-tag">{i.status === "done" ? "Khách đã lấy" : "Đã bỏ cọc"}{i.closed ? ` ${d(i.closed)}` : ""}</span>
                  : left < 0 ? <span className="adm-tag adm-tag--red">Quá hạn {-left} ngày</span>
                    : left === 0 ? <span className="adm-tag adm-tag--red">Đến hạn hôm nay</span>
                      : <span className={`adm-tag ${left <= 3 ? "adm-tag--warn" : ""}`}>Còn {left} ngày</span>}
              </header>
              {i.dep && i.status === "active" && st === "sold" && <p className="adm-msg adm-msg--err">Trên web đôi này đang ghi Đã bán. Kiểm tra lại, rồi bấm một trong hai nút dưới.</p>}
              <div className="adm-order__info">
                <dl>
                  <dt>Giày</dt><dd>{i.name}{i.size ? ` · EU ${fmtSize(i.size)}` : ""}</dd>
                  <dt>Khách</dt><dd>{i.customer}{i.phone && <> · <a href={`tel:${i.phone}`}>{i.phone}</a> · <a href={`https://zalo.me/${i.phone.replace(/\D/g, "")}`} target="_blank" rel="noopener">Zalo</a></>}</dd>
                  <dt>Tiền</dt><dd>Đã trả <b>{vnd(i.amount)}</b>{i.rest && i.rest > 0 ? ` · còn thu ${vnd(i.rest)}` : ""}</dd>
                  <dt>Ngày</dt><dd>Cọc {d(i.since)} · hạn <b>{d(i.due)}</b></dd>
                  {i.note && <><dt>Ghi chú</dt><dd>{i.note}</dd></>}
                </dl>
                {pic
                  ? <a className="adm-order__pic" href={pic} target="_blank" rel="noopener" title="Bấm để xem ảnh lớn">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={pic} alt={`Giày ${i.code}`} loading="lazy" />
                    </a>
                  : <span className="adm-order__pic adm-order__pic--none">Chưa có ảnh</span>}
              </div>
              {i.status === "active" ? (
                <div className="adm-order__act">
                  <button className="adm-btn" onClick={() => close(i, "done")}>Khách đã lấy</button>
                  <button className="adm-btn adm-btn--ghost" onClick={() => close(i, "cancelled")}>Khách bỏ cọc</button>
                  {i.dep && <button className="adm-link" onClick={() => setForm(i.dep!)}>Sửa</button>}
                </div>
              ) : role === "owner" && <button className="adm-link adm-link--red" style={{ justifySelf: "start" }} onClick={() => remove(i)}>Xóa phiếu</button>}
            </article>
          );
        })}
      </div>
      {form && <DepositForm cur={form === "new" ? null : form} shoes={shoes} today={today} onClose={() => setForm(null)} onSaved={(m) => { setForm(null); setMsg(m); load(); }} />}
    </section>
  );
}

function DepositForm({ cur, shoes, today, onClose, onSaved }: { cur: Deposit | null; shoes: Map<string, Shoe>; today: string; onClose: () => void; onSaved: (m: string) => void }) {
  const [code, setCode] = useState(cur?.product_code ?? "");
  const [name, setName] = useState(cur?.product_name ?? "");
  const [customer, setCustomer] = useState(cur?.customer_name ?? "");
  const [phone, setPhone] = useState(cur?.phone ?? "");
  const [amount, setAmount] = useState(cur ? String(cur.amount) : "");
  const [since, setSince] = useState(cur?.deposit_date ?? today);
  const [due, setDue] = useState(cur?.due_date ?? plusMonth(today));
  const [note, setNote] = useState(cur?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const key = code.trim().toUpperCase();
  const shoe = shoes.get(key);
  const money = Number(amount.replace(/\D/g, ""));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    const row = { customer_name: customer.trim(), phone: phone.replace(/[\s.]/g, "") || null, amount: money, deposit_date: since, due_date: due, note: note.trim() || null };
    const { error } = cur
      ? await sb().from("deposits").update(row).eq("id", cur.id)
      : await sb().from("deposits").insert({ ...row, product_code: key, product_name: shoe?.name ?? name.trim(), size_eu: shoe?.size_eu ?? null, price: shoe?.price ?? null });
    setBusy(false);
    if (error) setErr(explain(error.message));
    else onSaved(cur ? `Đã lưu phiếu cọc ${key}.` : `Đã ghi cọc ${key}, giữ tới ${d(due)}.`);
  }

  return (
    <div className="adm-modal" role="dialog" aria-modal="true" aria-label={cur ? "Sửa phiếu cọc" : "Ghi cọc"}>
      <form className="adm-card adm-editor adm-dep" onSubmit={save}>
        <header><h3>{cur ? `Sửa phiếu cọc ${cur.product_code}` : "Ghi cọc"}</h3><button type="button" className="adm-x" onClick={onClose} aria-label="Đóng">×</button></header>
        <div className="adm-grid">
          {!cur && <label className="wide">Mã giày
            <input list="adm-dep-codes" value={code} onChange={(e) => setCode(e.target.value)} placeholder="vd. HH2558" pattern="\s*[A-Za-z0-9][A-Za-z0-9._\-]*\s*" maxLength={40} autoCapitalize="characters" autoComplete="off" required />
            <datalist id="adm-dep-codes">{[...shoes.values()].filter((x) => x.status === "available").map((x) => <option key={x.code} value={x.code}>{x.name} · EU {fmtSize(x.size_eu)}</option>)}</datalist>
          </label>}
          {!cur && shoe && (
            <div className="wide adm-dep__shoe">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {shoe.images[0] && <img src={shoe.images[0]} alt="" />}
              <span><b>{shoe.name}</b><br />EU {fmtSize(shoe.size_eu)} · {vnd(shoe.price)}</span>
            </div>
          )}
          {!cur && key.length > 3 && !shoe && (
            <label className="wide">Tên giày (mã này chưa có trên web)
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} required />
            </label>
          )}
          <label>Tên khách<input value={customer} onChange={(e) => setCustomer(e.target.value)} maxLength={80} autoComplete="off" required /></label>
          <label>SĐT<input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} autoComplete="off" /></label>
          <label className="wide">Tiền cọc (đồng)
            <input inputMode="numeric" value={money || amount === "0" ? money.toLocaleString("vi-VN") : ""} onChange={(e) => setAmount(e.target.value)} placeholder="vd. 100.000" required />
          </label>
          <label>Ngày cọc<input type="date" value={since} max={today} onChange={(e) => { setSince(e.target.value); if (e.target.value) setDue(plusMonth(e.target.value)); }} required /></label>
          <label>Giữ tới ngày<input type="date" value={due} min={since} max={since ? plusMonth(since) : undefined} onChange={(e) => setDue(e.target.value)} required /></label>
          <label className="wide">Ghi chú<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></label>
        </div>
        {err && <p className="adm-msg adm-msg--err" role="alert">{err}</p>}
        <footer>
          <button type="button" className="adm-btn adm-btn--ghost" onClick={onClose}>Đóng</button>
          <button className="adm-btn" disabled={busy}>{busy ? "Đang lưu…" : "Lưu"}</button>
        </footer>
      </form>
    </div>
  );
}
