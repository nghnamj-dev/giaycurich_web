"use client";
/**
 * TRANG QUẢN TRỊ /admin
 * - Đăng nhập bằng email + mật khẩu (Supabase Auth).
 * - Chỉ tài khoản có trong bảng "staff" mới xem được đơn / sửa giày (cơ sở dữ liệu tự chặn, không phụ thuộc giao diện).
 * - Chủ shop (owner) thêm nhân viên; nhân viên (staff) xem đơn, đổi trạng thái, đăng giày.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { Session } from "@supabase/supabase-js";
import { sb } from "@/lib/sb-browser";
import { Orders } from "./Orders";
import { Products } from "./Products";
import { Staff } from "./Staff";
import { Telegram } from "./Telegram";
import { Notify } from "./Notify";
import { Instagram } from "./Instagram";
import { SendPhotos } from "./SendPhotos";
import { Labels } from "./Labels";
import { InstallApp } from "./InstallApp";

export type Role = "owner" | "staff";
type Tab = "orders" | "products" | "send" | "labels" | "instagram" | "staff" | "telegram" | "notify";

export function AdminApp() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [role, setRole] = useState<Role | null>(null);
  const [tab, setTab] = useState<Tab>("orders");

  useEffect(() => {
    sb().auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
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

  return (
    <div className="adm">
      <header className="adm-top">
        <Link href="/vi" className="adm-brand">giàycũrích <small>quản trị</small></Link>
        {role && (
          <nav className="adm-tabs">
            <button className={tab === "orders" ? "is-on" : ""} onClick={() => setTab("orders")}>Đơn hàng</button>
            <button className={tab === "products" ? "is-on" : ""} onClick={() => setTab("products")}>Giày</button>
            <button className={tab === "send" ? "is-on" : ""} onClick={() => setTab("send")}>Gửi khách</button>
            <button className={tab === "labels" ? "is-on" : ""} onClick={() => setTab("labels")}>In tem</button>
            <button className={tab === "instagram" ? "is-on" : ""} onClick={() => setTab("instagram")}>Instagram</button>
            {role === "owner" && <button className={tab === "staff" ? "is-on" : ""} onClick={() => setTab("staff")}>Nhân viên</button>}
            {role === "owner" && <button className={tab === "telegram" ? "is-on" : ""} onClick={() => setTab("telegram")}>Telegram</button>}
            {role === "owner" && <button className={tab === "notify" ? "is-on" : ""} onClick={() => setTab("notify")}>Báo đơn</button>}
          </nav>
        )}
        <div className="adm-me">
          <InstallApp />
          <span>{session.user.email}{role === "owner" ? " · chủ shop" : role === "staff" ? " · nhân viên" : ""}</span>
          <button className="adm-link" onClick={() => sb().auth.signOut()}>Đăng xuất</button>
        </div>
      </header>
      <main className="adm-main">
        {!role ? (
          <div className="adm-card">
            <h2>Tài khoản chưa có quyền</h2>
            <p>Bạn đã đăng nhập bằng <b>{session.user.email}</b> nhưng tài khoản này chưa được cấp quyền quản trị.</p>
            <p>Nhờ chủ shop vào mục <b>Nhân viên</b> và thêm email này. Xong thì bấm nút dưới.</p>
            <button className="adm-btn" onClick={loadRole}>Kiểm tra lại</button>
          </div>
        ) : tab === "orders" ? <Orders role={role} />
          : tab === "products" ? <Products role={role} />
          : tab === "send" ? <SendPhotos />
          : tab === "labels" ? <Labels />
          : tab === "instagram" ? <Instagram role={role} />
          : tab === "staff" ? <Staff /> : tab === "notify" ? <Notify /> : <Telegram />}
      </main>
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
