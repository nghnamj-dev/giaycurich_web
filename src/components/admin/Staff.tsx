"use client";
/** Chủ shop thêm / bớt người quản trị. Người được thêm phải tự "Tạo tài khoản" ở trang đăng nhập trước. */
import { useCallback, useEffect, useState } from "react";
import { sb } from "@/lib/sb-browser";

type S = { user_id: string; email: string; role: "owner" | "staff"; created_at: string };

export function Staff() {
  const [list, setList] = useState<S[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"staff" | "owner">("staff");
  const [msg, setMsg] = useState("");
  const [me, setMe] = useState("");

  const load = useCallback(async () => {
    const [{ data }, { data: u }] = await Promise.all([sb().from("staff").select("*").order("created_at"), sb().auth.getUser()]);
    setList((data as S[]) ?? []); setMe(u.user?.id ?? "");
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- tải dữ liệu từ máy chủ (bất đồng bộ)
  useEffect(() => { load(); }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault(); setMsg("");
    const { error } = await sb().rpc("add_staff", { p_email: email, p_role: role });
    if (error) setMsg(error.message.includes("user_not_found")
      ? "Chưa có tài khoản đã xác nhận với email này. Nhờ người đó vào /admin → Tạo tài khoản → bấm link trong email, rồi thêm lại."
      : `Lỗi: ${error.message}`);
    else { setMsg(`Đã cấp quyền cho ${email}.`); setEmail(""); load(); }
  }
  async function remove(s: S) {
    if (!confirm(`Bỏ quyền quản trị của ${s.email}?`)) return;
    const { error } = await sb().from("staff").delete().eq("user_id", s.user_id);
    if (error) setMsg(error.message); else load();
  }

  return (
    <section>
      <div className="adm-bar"><h2>Nhân viên</h2></div>
      <div className="adm-card">
        <table className="adm-table">
          <thead><tr><th>Email</th><th>Quyền</th><th /></tr></thead>
          <tbody>
            {list.map((s) => (
              <tr key={s.user_id}>
                <td>{s.email}</td><td>{s.role === "owner" ? "Chủ shop" : "Nhân viên"}</td>
                <td>{s.user_id !== me && <button className="adm-link adm-link--red" onClick={() => remove(s)}>Bỏ quyền</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form className="adm-card adm-addstaff" onSubmit={add}>
        <b>Thêm người quản trị</b>
        <p>Bước 1: người đó mở <code>/admin</code>, bấm <b>Tạo tài khoản</b> và xác nhận email. Bước 2: bạn nhập email của họ ở đây.</p>
        <div className="adm-row">
          <input type="email" placeholder="email@vidu.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <select value={role} onChange={(e) => setRole(e.target.value as "staff" | "owner")}><option value="staff">Nhân viên</option><option value="owner">Chủ shop</option></select>
          <button className="adm-btn">Cấp quyền</button>
        </div>
        <small>Nhân viên: xem đơn, đổi trạng thái, đăng/sửa giày. Chủ shop: thêm quyền xóa và quản lý nhân viên.</small>
        {msg && <p className="adm-msg">{msg}</p>}
      </form>
    </section>
  );
}
