"use client";
/**
 * TRANG QUẢN TRỊ /admin
 * - Đăng nhập bằng email + mật khẩu (Supabase Auth).
 * - Chỉ tài khoản có trong bảng "staff" mới xem được đơn / sửa giày (cơ sở dữ liệu tự chặn, không phụ thuộc giao diện).
 * - Chủ shop (owner) thêm nhân viên; nhân viên (staff) xem đơn, đổi trạng thái, đăng giày.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { Session } from "@supabase/supabase-js";
import { sb } from "@/lib/sb-browser";
import { Orders } from "./Orders";
import { SoldReview } from "./SoldReview";
import { Products } from "./Products";
import { Staff } from "./Staff";
import { Telegram } from "./Telegram";
import { Notify } from "./Notify";
import { Instagram } from "./Instagram";
import { SendPhotos } from "./SendPhotos";
import { Deposits } from "./Deposits";
import { InstallApp } from "./InstallApp";

export type Role = "owner" | "staff";
type Tab = "orders" | "products" | "send" | "deposits" | "instagram" | "staff" | "telegram" | "notify";
type Item = { id: Tab; label: string; ownerOnly?: boolean };

/** Mục dùng hằng ngày: luôn nằm ngoài. */
const DAILY: Item[] = [
  { id: "orders", label: "Đơn hàng" },
  { id: "products", label: "Giày" },
  { id: "send", label: "Gửi khách" },
];
/** Mục ít dùng: nằm trong nút "Thêm". */
const MORE: Item[] = [
  { id: "deposits", label: "Giày cọc" },
  { id: "instagram", label: "Đăng Instagram" },
  { id: "staff", label: "Nhân viên", ownerOnly: true },
  { id: "telegram", label: "Telegram", ownerOnly: true },
  { id: "notify", label: "Báo đơn", ownerOnly: true },
];

/** Mục mở được bằng link (mục nào nhân viên cũng xem được). */
const LINKABLE: Tab[] = ["orders", "products", "send", "deposits", "instagram"];

export function AdminApp() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [role, setRole] = useState<Role | null>(null);
  const [picked, setTab] = useState<Tab | null>(null);
  const [soldTick, setSoldTick] = useState(0); // đổi trạng thái đơn → ô "Chờ set SOLD" tải lại

  useEffect(() => {
    sb().auth.getSession().then(({ data }) => {
      // link từ tin nhắn của bot: /admin?muc=instagram mở thẳng mục đó
      const want = LINKABLE.find((t) => t === new URLSearchParams(location.search).get("muc"));
      if (want) setTab(want);
      setSession(data.session); setReady(true);
    });
    const { data } = sb().auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const loadRole = useCallback(async () => {
    if (!session) { setRole(null); return; }
    const { data } = await sb().from("staff").select("role").eq("user_id", session.user.id).maybeSingle();
    setRole((data?.role as Role) ?? null);
  }, [session]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- tải dữ liệu từ máy chủ (bất đồng bộ)
  useEffect(() => { loadRole(); }, [loadRole]);

  if (!ready) return <div className="adm-center">Đang tải…</div>;
  if (!session) return <Login />;

  // mới mở: nhân viên vào thẳng Gửi khách, chủ shop vào Đơn hàng
  const tab: Tab = picked ?? (role === "staff" ? "send" : "orders");

  return (
    <div className="adm">
      <header className="adm-top">
        <Link href="/vi" className="adm-brand">giàycũrích <small>quản trị</small></Link>
        <nav className="adm-tabs">
          {role && DAILY.map((t) => (
            <button key={t.id} className={tab === t.id ? "is-on" : ""} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
          <MoreMenu
            items={role ? MORE.filter((t) => !t.ownerOnly || role === "owner") : []}
            tab={tab}
            onPick={setTab}
            who={`${session.user.email}${role === "owner" ? " · chủ shop" : role === "staff" ? " · nhân viên" : ""}`}
          />
        </nav>
      </header>
      <main className="adm-main">
        {!role ? (
          <div className="adm-card">
            <h2>Tài khoản chưa có quyền</h2>
            <p>Bạn đã đăng nhập bằng <b>{session.user.email}</b> nhưng tài khoản này chưa được cấp quyền quản trị.</p>
            <p>Nhờ chủ shop vào <b>Thêm → Nhân viên</b> và thêm email này. Xong thì bấm nút dưới.</p>
            <button className="adm-btn" onClick={loadRole}>Kiểm tra lại</button>
          </div>
        ) : tab === "orders" ? <>{role === "owner" && <SoldReview tick={soldTick} />}<Orders role={role} onStatus={() => setSoldTick((n) => n + 1)} /></>
          : tab === "products" ? <Products role={role} />
          : tab === "send" ? <SendPhotos />
          : tab === "deposits" ? <Deposits role={role} />
          : tab === "instagram" ? <Instagram role={role} />
          : tab === "staff" ? <Staff /> : tab === "notify" ? <Notify /> : <Telegram />}
      </main>
    </div>
  );
}

/** Nút "Thêm": các mục ít dùng, tài khoản đang đăng nhập, tải app, đăng xuất. */
function MoreMenu({ items, tab, onPick, who }: { items: Item[]; tab: Tab; onPick: (t: Tab) => void; who: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", esc); };
  }, [open]);

  return (
    <div className="adm-more" ref={box}>
      <button ref={btn} className={items.some((t) => t.id === tab) ? "is-on" : ""} aria-expanded={open} aria-controls="adm-more-list" onClick={() => setOpen(!open)}>Thêm ▾</button>
      {/* chỉ ẩn chứ không gỡ ra: InstallApp phải luôn chạy để nghe lời mời cài app của trình duyệt */}
      <div id="adm-more-list" className="adm-more__list" hidden={!open}>
        {items.map((t) => (
          <button key={t.id} className={tab === t.id ? "is-on" : ""} onClick={() => { onPick(t.id); setOpen(false); }}>{t.label}</button>
        ))}
        <div className="adm-more__me">
          <span>{who}</span>
          <InstallApp />
          <button className="adm-link" onClick={() => sb().auth.signOut()}>Đăng xuất</button>
        </div>
      </div>
    </div>
  );
}

function Login() {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg("");
    if (mode === "in") {
      const { error } = await sb().auth.signInWithPassword({ email, password: pw });
      if (error) setMsg(error.message.includes("Email not confirmed") ? "Email chưa xác nhận. Mở hộp thư và bấm link xác nhận trước." : "Sai email hoặc mật khẩu.");
    } else {
      if (pw.length < 8) { setMsg("Mật khẩu cần ít nhất 8 ký tự."); setBusy(false); return; }
      const { data, error } = await sb().auth.signUp({ email, password: pw, options: { emailRedirectTo: `${location.origin}/admin` } });
      if (error) setMsg(`Chưa tạo được tài khoản: ${error.message}`);
      else if (!data.session) setMsg("Đã tạo tài khoản. Mở email để bấm link xác nhận, rồi quay lại đây đăng nhập.");
    }
    setBusy(false);
  }

  return (
    <div className="adm-center">
      <form className="adm-card adm-login" onSubmit={submit}>
        <h1>giàycũrích <small>quản trị</small></h1>
        <div className="adm-seg">
          <button type="button" className={mode === "in" ? "is-on" : ""} onClick={() => setMode("in")}>Đăng nhập</button>
          <button type="button" className={mode === "up" ? "is-on" : ""} onClick={() => setMode("up")}>Tạo tài khoản</button>
        </div>
        <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required /></label>
        <label>Mật khẩu<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete={mode === "in" ? "current-password" : "new-password"} required /></label>
        {msg && <p className="adm-msg">{msg}</p>}
        <button className="adm-btn" disabled={busy}>{busy ? "Đang xử lý…" : mode === "in" ? "Đăng nhập" : "Tạo tài khoản"}</button>
        {mode === "up" && <p className="adm-note">Tạo tài khoản xong, chủ shop cần cấp quyền thì mới xem được đơn.</p>}
      </form>
    </div>
  );
}
