"use client";
/** Chủ shop: chọn email nhận báo đơn (khi đơn đã thanh toán) và gửi mail thử. */
import { useCallback, useEffect, useState } from "react";
import { sb } from "@/lib/sb-browser";

type Settings = { email_to: string[]; on_new: boolean; on_paid: boolean };
type Status = { email?: boolean; from?: string | null; secret?: boolean; error?: string };
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

async function api(method: "GET" | "PUT") {
  const { data } = await sb().auth.getSession();
  const res = await fetch("/api/notify", { method, headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}` } });
  return (await res.json().catch(() => ({ error: `HTTP ${res.status}` }))) as Status & { results?: { channel: string; ok: boolean; error?: string; skipped?: boolean }[]; email_to?: string[] };
}

export function Notify() {
  const [st, setSt] = useState<Status | null>(null);
  const [set, setSet] = useState<Settings | null>(null);
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setSt(await api("GET").catch((e) => ({ error: String(e) })));
    const { data } = await sb().from("notify_settings").select("email_to, on_new, on_paid").eq("id", 1).maybeSingle();
    if (data) { setSet(data as Settings); setText((data.email_to as string[]).join("\n")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- tải dữ liệu từ máy chủ (bất đồng bộ)
  useEffect(() => { load(); }, [load]);

  async function save() {
    const list = [...new Set(text.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean))];
    const bad = list.filter((e) => !EMAIL_RE.test(e));
    if (bad.length) { setMsg({ ok: false, text: `Email không hợp lệ: ${bad.join(", ")}` }); return; }
    if (list.length > 10) { setMsg({ ok: false, text: "Tối đa 10 email." }); return; }
    setBusy(true);
    const { error } = await sb().from("notify_settings").update({ email_to: list, updated_at: new Date().toISOString() }).eq("id", 1);
    setBusy(false);
    setMsg(error ? { ok: false, text: `Không lưu được: ${error.message}` } : { ok: true, text: list.length ? `Đã lưu ${list.length} email.` : "Đã lưu (không còn email nào nhận báo đơn)." });
    load();
  }

  async function test() {
    setBusy(true); setMsg(null);
    const r = await api("PUT").catch((e) => ({ error: String(e) }) as Awaited<ReturnType<typeof api>>);
    setBusy(false);
    const em = r.results?.find((x) => x.channel === "email");
    if (r.error === "no_recipients") setMsg({ ok: false, text: "Chưa có email nhận. Nhập email rồi bấm Lưu trước." });
    else if (em?.ok) setMsg({ ok: true, text: `Đã gửi mail thử tới ${r.email_to?.join(", ")}. Mở hộp thư xem (nếu không thấy, xem thư mục Spam).` });
    else if (em?.skipped) setMsg({ ok: false, text: "Chưa cài mật khẩu Gmail trên Vercel (xem hướng dẫn bên dưới)." });
    else setMsg({ ok: false, text: `Gửi lỗi: ${em?.error || r.error || "không rõ"}` });
  }

  return (
    <section>
      <div className="adm-bar"><h2>Báo đơn</h2><button className="adm-btn adm-btn--ghost" onClick={load}>Tải lại</button></div>

      <div className="adm-card">
        <b>Email nhận báo đơn</b>
        <p>Web gửi mail khi một đơn <b>đã thanh toán</b> (SePay báo tiền về, hoặc nhân viên đổi trạng thái sang Đã trả / Đang giữ / Xong). Mỗi dòng 1 email, tối đa 10.</p>
        <textarea className="adm-search" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="vd: nghnamj@gmail.com" style={{ width: "100%", fontFamily: "inherit" }} />
        <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
          <button className="adm-btn" disabled={busy || !set} onClick={save}>Lưu</button>
          <button className="adm-btn adm-btn--ghost" disabled={busy || !set} onClick={test}>Gửi mail thử</button>
        </div>
        {msg && <div className={`adm-msg ${msg.ok ? "" : "adm-msg--err"}`} style={{ marginTop: 8 }}>{msg.text}</div>}
      </div>

      <div className="adm-card">
        <b>Gmail gửi đi</b>
        {!st ? <p>Đang kiểm tra…</p>
          : st.email ? <p>✅ Đang gửi bằng <b>{st.from}</b>.</p>
          : (
            <div>
              <p>❌ Chưa cài Gmail gửi đi. Cách cài (chỉ làm 1 lần):</p>
              <ol>
                <li>Tạo mật khẩu ứng dụng Gmail tại <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">myaccount.google.com/apppasswords</a> (cần bật Xác minh 2 bước).</li>
                <li>Vào Vercel → dự án giaycurich-web → Settings → Environment Variables, thêm 2 biến: <code>GMAIL_USER</code> = địa chỉ Gmail, <code>GMAIL_APP_PASSWORD</code> = 16 ký tự vừa tạo.</li>
                <li>Vào Deployments → bản mới nhất → Redeploy. Xong quay lại đây bấm Tải lại.</li>
              </ol>
            </div>
          )}
        {st && !st.secret && <p className="adm-msg adm-msg--err">Thiếu NOTIFY_SECRET trên Vercel: database chưa gọi được web.</p>}
      </div>
    </section>
  );
}
