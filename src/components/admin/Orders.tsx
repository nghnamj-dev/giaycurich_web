"use client";
/** Danh sách đơn: xem đủ thông tin, Copy để lên đơn KiotViet, đổi trạng thái (giày tự đổi theo). */
import { useCallback, useEffect, useMemo, useState } from "react";
import { sb } from "@/lib/sb-browser";
import { vnd } from "@/lib/format";
import type { Role } from "./AdminApp";

export type Order = {
  id: string; order_no: string; product_code: string; product_name: string; size_eu: number; price: number;
  customer_name: string; phone: string; delivery: "ship" | "pickup" | "sameday";
  province: string | null; ward: string | null; street: string | null; pickup_date: string | null; note: string | null;
  pay_type: "deposit" | "full"; amount: number; paid_amount: number; shipping_fee: number; transfer_content: string;
  status: Status; admin_note: string | null; tracking_no: string | null; created_at: string; source?: "web" | "chat";
};
type Status = "pending" | "paid" | "holding" | "done" | "cancelled";

export const STATUS: Record<Status, { label: string; hint: string }> = {
  pending: { label: "Chờ chuyển khoản", hint: "Khách vừa đặt, chưa kiểm tra tiền" },
  paid: { label: "Đã nhận tiền · chờ giao", hint: "Giày chuyển sang Sold" },
  holding: { label: "Đang giữ giày", hint: "Khách tới shop lấy, giày hiện \"Đang được giữ\"" },
  done: { label: "Hoàn tất", hint: "Khách đã nhận giày" },
  cancelled: { label: "Hủy", hint: "Giày mở bán lại" },
};
const DELIVERY = { ship: "Giao tận nơi", pickup: "Lấy tại shop", sameday: "Giao trong ngày" };
const FILTERS: { k: "issue" | "overdue" | Status | "all"; label: string }[] = [
  { k: "issue", label: "Có vấn đề" }, { k: "paid", label: "Chờ giao" }, { k: "overdue", label: "Giữ quá hạn" },
  { k: "pending", label: "Chờ CK" }, { k: "holding", label: "Đang giữ" }, { k: "done", label: "Hoàn tất" },
  { k: "cancelled", label: "Hủy" }, { k: "all", label: "Tất cả" },
];

const unpaidChat = (o: Order) => o.source === "chat" && o.status === "pending"; // nhân viên chốt, `amount` mới là số ít nhất phải chuyển
const shipText = (o: Order) => `${DELIVERY[o.delivery]}${o.delivery === "ship" ? ` (ship ${vnd(o.shipping_fee)})` : ""}`;
const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10); // ngày theo giờ VN
const dt = (iso: string) => {
  const v = new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString(); // giờ VN
  return `${v.slice(8, 10)}/${v.slice(5, 7)} ${v.slice(11, 16)}`;
};
const d = (iso: string) => iso.split("-").reverse().join("/");
const isOverdue = (o: Order) => o.status === "holding" && !!o.pickup_date && o.pickup_date < today();
/* SePay ghi các chữ này vào admin_note (hàm apply_bank_tx). Đơn chuyển thiếu mà bị hủy thì số tiền đã nhận cũng phải hoàn. */
const EXTRA_DONE = "ĐÃ HOÀN TIỀN DƯ";
const isShort = (o: Order) => o.status === "pending" && !!o.admin_note?.includes("CHUYỂN THIẾU");
/** Số tiền khách chuyển dư so với cả đơn (paid_amount do SePay ghi; đơn cọc trả thêm phần còn lại thì không phải dư) */
const extra = (o: Order) => o.status === "cancelled" || o.admin_note?.includes(EXTRA_DONE) ? 0 : Math.max(0, o.paid_amount - Math.max(o.amount, o.price + o.shipping_fee));
const needsRefund = (o: Order) => {
  const n = o.admin_note ?? "";
  if (n.includes("CẦN HOÀN TIỀN")) return true;
  if (o.status !== "cancelled") return false;
  // đơn đã hủy: chuyển thiếu, hoặc đã trả đủ tiền rồi shop hủy
  return n.includes("CHUYỂN THIẾU") || (o.paid_amount >= o.price + o.shipping_fee && !n.replaceAll(EXTRA_DONE, "").includes("ĐÃ HOÀN TIỀN"));
};
const hasIssue = (o: Order) => isShort(o) || needsRefund(o) || extra(o) > 0;
const addr = (o: Order) => [o.street, o.ward, o.province].filter(Boolean).join(", ");

/** Đoạn chữ để dán vào KiotViet / Zalo */
export function orderText(o: Order) {
  const lines = [
    `Đơn ${o.order_no} · ${dt(o.created_at)}`,
    `Khách: ${o.customer_name} · ${o.phone || "chưa có SĐT"}`,
    `Giày: ${o.product_code} · ${o.product_name} · EU ${o.size_eu} · ${vnd(o.price)}`,
    `Nhận: ${shipText(o)}${o.delivery === "pickup" && o.pickup_date ? ` · hẹn lấy ${d(o.pickup_date)}` : ""}`,
  ];
  if (o.delivery !== "pickup") lines.push(`Địa chỉ: ${addr(o)}`);
  if (unpaidChat(o)) lines.push("Thanh toán: chưa nhận tiền");
  else lines.push(`Thanh toán: ${o.pay_type === "deposit" ? "Cọc" : "Trả đủ"} ${vnd(o.amount)} (ND: ${o.transfer_content})`);
  const total = o.price + o.shipping_fee;
  const rest = unpaidChat(o) ? total : total - o.amount;
  if (rest > 0) lines.push(`Còn thu khi nhận: ${vnd(rest)}`);
  if (o.note) lines.push(`Ghi chú: ${o.note}`);
  return lines.join("\n");
}

export function Orders({ role, onStatus }: { role: Role; onStatus?: () => void }) {
  const [list, setList] = useState<Order[]>([]);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["k"]>("paid");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [covers, setCovers] = useState<Record<string, string> | null>(null); // mã giày → ảnh đầu tiên; null = chưa tải xong

  const load = useCallback(async () => {
    setBusy(true);
    const { data, error } = await sb().from("orders").select("*").order("created_at", { ascending: false }).limit(500);
    if (error) setMsg(`Lỗi tải đơn: ${error.message}`); else {
      setList(data as Order[]);
      if (!(data as Order[]).some(hasIssue)) setFilter((f) => (f === "issue" ? "paid" : f)); // ô "Có vấn đề" vừa trống thì ẩn, về Chờ giao
    }
    setBusy(false);
    const codes = [...new Set(((data ?? []) as Order[]).map((o) => o.product_code))];
    if (!codes.length) return;
    const { data: shoes } = await sb().from("products").select("code,images").in("code", codes);
    if (shoes) setCovers(Object.fromEntries((shoes as { code: string; images: string[] }[]).filter((p) => p.images[0]).map((p) => [p.code, p.images[0]])));
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- tải dữ liệu từ máy chủ (bất đồng bộ)
  useEffect(() => { load(); const id = setInterval(load, 60_000); return () => clearInterval(id); }, [load]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase().replace(/\s/g, "");
    return list.filter((o) => {
      if (s && !`${o.order_no}${o.phone}${o.product_code}${o.customer_name}`.toLowerCase().replace(/\s/g, "").includes(s)) return false;
      if (filter === "all") return true;
      if (filter === "issue") return hasIssue(o);
      if (filter === "overdue") return isOverdue(o);
      return o.status === filter;
    });
  }, [list, filter, q]);
  const overdue = list.filter(isOverdue).length;
  const issues = list.filter(hasIssue).length;

  async function setStatus(o: Order, status: Status) {
    if (status === o.status) return;
    if (status === "cancelled" && !confirm(`Hủy đơn ${o.order_no}? Giày ${o.product_code} sẽ mở bán lại.`)) return;
    const { error } = await sb().from("orders").update({ status }).eq("id", o.id);
    if (error) setMsg(`Không đổi được: ${error.message}`); else { setMsg(`${o.order_no} → ${STATUS[status].label}`); load(); onStatus?.(); }
  }
  async function saveNote(o: Order, admin_note: string) {
    await sb().from("orders").update({ admin_note }).eq("id", o.id);
    load(); // nhãn đỏ và ô "Có vấn đề" đọc từ ghi chú này
  }
  async function markRefunded(o: Order) {
    if (!confirm(`Đã chuyển trả tiền cho khách của đơn ${o.order_no}?`)) return;
    const old = o.admin_note ?? "";
    let admin_note = old;
    if (needsRefund(o)) {
      admin_note = old.replaceAll("CẦN HOÀN TIỀN", "ĐÃ HOÀN TIỀN").replaceAll("CHUYỂN THIẾU", "ĐÃ HOÀN TIỀN chuyển thiếu");
      if (admin_note === old) admin_note = [old, "ĐÃ HOÀN TIỀN"].filter(Boolean).join(" | ");
    } else admin_note = [old, `${EXTRA_DONE} ${vnd(extra(o))}`].filter(Boolean).join(" | ");
    // chỉ ghi khi ghi chú chưa đổi, để không đè lên khoản tiền SePay vừa báo thêm
    const q = sb().from("orders").update({ admin_note }).eq("id", o.id).eq("paid_amount", o.paid_amount);
    const { data, error } = await (o.admin_note === null ? q.is("admin_note", null) : q.eq("admin_note", o.admin_note)).select("id");
    if (error) setMsg(`Chưa lưu được: ${error.message}`);
    else setMsg(data.length ? `${o.order_no}: đã ghi là hoàn tiền xong` : `${o.order_no} vừa có thay đổi, xem lại rồi bấm lần nữa`);
    load();
  }
  async function saveTracking(o: Order, raw: string) {
    const tracking_no = raw.trim() || null;
    if (tracking_no === (o.tracking_no ?? null)) return;
    const { error } = await sb().from("orders").update({ tracking_no }).eq("id", o.id);
    if (error) setMsg(`Chưa lưu được mã vận đơn: ${error.message}`);
    else { setMsg(tracking_no ? `${o.order_no}: đã lưu mã vận đơn ${tracking_no}` : `${o.order_no}: đã xóa mã vận đơn`); load(); }
  }
  async function copy(o: Order) {
    await navigator.clipboard.writeText(orderText(o));
    setMsg(`Đã copy đơn ${o.order_no}`);
  }

  return (
    <section>
      <div className="adm-bar">
        <h2>Đơn hàng</h2>
        <input className="adm-search" placeholder="Tìm SĐT, mã đơn, mã giày…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="adm-btn adm-btn--ghost" onClick={load} disabled={busy}>{busy ? "Đang tải…" : "Tải lại"}</button>
      </div>
      <div className="adm-chips">
        {FILTERS.filter((f) => f.k !== "issue" || issues > 0).map((f) => (
          <button key={f.k} className={`${f.k === "issue" ? "is-red" : ""} ${filter === f.k ? "is-on" : ""}`} onClick={() => setFilter(f.k)}>
            {f.label}{f.k === "overdue" && overdue > 0 ? ` (${overdue})` : f.k === "issue" ? ` (${issues})` : ""}
          </button>
        ))}
      </div>
      {msg && <p className="adm-msg">{msg}</p>}
      {shown.length === 0 && <p className="adm-empty">Không có đơn nào ở mục này.</p>}
      <div className="adm-orders">
        {shown.map((o) => (
          <article key={o.id} className={`adm-order is-${o.status} ${isOverdue(o) ? "is-overdue" : ""} ${hasIssue(o) ? "is-issue" : ""}`}>
            <header>
              <b>{o.order_no}</b>
              <span className="adm-tag">{STATUS[o.status].label}</span>
              {o.source === "chat" && <span className="adm-tag">NV chốt</span>}
              {needsRefund(o) && <span className="adm-tag adm-tag--red">Cần hoàn tiền</span>}
              {!needsRefund(o) && extra(o) > 0 && <span className="adm-tag adm-tag--red">Chuyển dư {vnd(extra(o))}</span>}
              {isShort(o) && <span className="adm-tag adm-tag--red">Chuyển thiếu</span>}
              {isOverdue(o) && <span className="adm-tag adm-tag--red">Quá hạn lấy {d(o.pickup_date!)}</span>}
              <time>{dt(o.created_at)}</time>
            </header>
            <div className="adm-order__info">
              <dl>
                <dt>Khách</dt><dd>{o.customer_name} · {o.phone ? <><a href={`tel:${o.phone}`}>{o.phone}</a> · <a href={`https://zalo.me/${o.phone}`} target="_blank" rel="noopener">Zalo</a></> : "chưa có SĐT"}</dd>
                <dt>Giày</dt><dd><a href={`/vi/giay/${o.product_code}`} target="_blank">{o.product_code}</a> · {o.product_name} · EU {o.size_eu} · {vnd(o.price)}</dd>
                <dt>Nhận</dt><dd>{shipText(o)}{o.delivery === "pickup" && o.pickup_date ? ` · hẹn ${d(o.pickup_date)}` : ""}{o.delivery !== "pickup" ? <><br />{addr(o) || "Chưa có địa chỉ"}</> : null}</dd>
                <dt>Tiền</dt><dd>{unpaidChat(o) ? <><b>Chưa nhận tiền</b> · ND <code>{o.transfer_content}</code> · tổng {vnd(o.price + o.shipping_fee)}</> : <>{o.pay_type === "deposit" ? "Cọc" : "Trả đủ"} <b>{vnd(o.amount)}</b> · ND <code>{o.transfer_content}</code>{o.price + o.shipping_fee > o.amount ? ` · còn thu ${vnd(o.price + o.shipping_fee - o.amount)}` : ""}</>}</dd>
                {o.note && <><dt>Ghi chú</dt><dd>{o.note}</dd></>}
              </dl>
              {covers?.[o.product_code]
                ? <a className="adm-order__pic" href={covers?.[o.product_code]} target="_blank" rel="noopener" title="Bấm để xem ảnh lớn">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={covers?.[o.product_code]} alt={`Giày ${o.product_code}`} loading="lazy" />
                  </a>
                : <span className="adm-order__pic adm-order__pic--none">{covers ? "Chưa có ảnh" : ""}</span>}
            </div>
            <div className="adm-order__act">
              <select value={o.status} onChange={(e) => setStatus(o, e.target.value as Status)} title={STATUS[o.status].hint}>
                {(Object.keys(STATUS) as Status[]).map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
              </select>
              <button className="adm-btn" onClick={() => copy(o)}>Copy cho KiotViet</button>
              {(needsRefund(o) || extra(o) > 0) && <button className="adm-btn adm-btn--ghost" onClick={() => markRefunded(o)}>{needsRefund(o) ? "Đã hoàn tiền" : "Đã hoàn tiền dư"}</button>}
            </div>
            {o.delivery !== "pickup" && (
              <label className="adm-track">
                <span>Mã vận đơn</span>
                <input key={o.tracking_no ?? ""} placeholder="Dán mã vận đơn từ KiotViet, khách sẽ thấy ở trang tra cứu" maxLength={60} defaultValue={o.tracking_no ?? ""}
                  onBlur={(e) => saveTracking(o, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
              </label>
            )}
            <input key={`note-${o.admin_note ?? ""}`} className="adm-note-in" placeholder="Ghi chú nội bộ (vd. đã lên đơn KiotViet)" defaultValue={o.admin_note ?? ""} onBlur={(e) => e.target.value !== (o.admin_note ?? "") && saveNote(o, e.target.value)} />
            {role === "owner" && o.status === "cancelled" && (
              <button className="adm-link adm-link--red" onClick={async () => { if (confirm(`Xóa hẳn đơn ${o.order_no}?`)) { await sb().from("orders").delete().eq("id", o.id); load(); } }}>Xóa đơn</button>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
