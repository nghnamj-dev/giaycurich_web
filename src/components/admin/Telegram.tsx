"use client";
/** Chủ shop: kết nối bot Telegram với web và cho phép nhóm nào được up ảnh và cập nhật kho. */
import { useCallback, useEffect, useState } from "react";
import { sb } from "@/lib/sb-browser";

type Chat = { chat_id: number; title: string | null; approved: boolean; deposit_notify?: boolean; last_seen: string };
type Status = { missing?: string[]; bot?: string; connected?: boolean; url?: string; lastError?: string | null; error?: string };

async function call(method: "GET" | "POST") {
  const { data } = await sb().auth.getSession();
  const res = await fetch("/api/telegram/setup", { method, headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}` } });
  return (await res.json()) as Status;
}

export function Telegram() {
  const [st, setSt] = useState<Status | null>(null);
  const [chats, setChats] = useState<Chat[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setSt(await call("GET").catch((e) => ({ error: String(e) })));
    const { data } = await sb().from("tg_chats").select("*").order("last_seen", { ascending: false });
    setChats((data as Chat[]) ?? []);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- tải dữ liệu từ máy chủ (bất đồng bộ)
  useEffect(() => { load(); }, [load]);

  async function connect() { setBusy(true); setSt(await call("POST")); setBusy(false); load(); }
  async function approve(c: Chat, approved: boolean) { await sb().from("tg_chats").update({ approved }).eq("chat_id", c.chat_id); load(); }
  async function notify(c: Chat, deposit_notify: boolean) { await sb().from("tg_chats").update({ deposit_notify }).eq("chat_id", c.chat_id); load(); }
  const [test, setTest] = useState("");
  async function sendTest() {
    setTest("Đang gửi…");
    const { data } = await sb().auth.getSession();
    const r = await fetch("/api/telegram/coc", { method: "POST", headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}` } })
      .then((x) => x.json() as Promise<{ sent?: number; error?: string }>).catch((e) => ({ error: String(e) }) as { sent?: number; error?: string });
    setTest(r.sent ? `✅ Đã gửi tin thử tới ${r.sent} nơi. Mở Telegram xem.` : `Chưa gửi được: ${r.error ?? "không có nơi nào nhận"}`);
  }
  async function remove(c: Chat) { if (confirm(`Xóa "${c.title}" khỏi danh sách?`)) { await sb().from("tg_chats").delete().eq("chat_id", c.chat_id); load(); } }

  return (
    <section>
      <div className="adm-bar"><h2>Bot Telegram</h2><button className="adm-btn adm-btn--ghost" onClick={load}>Tải lại</button></div>

      <div className="adm-card">
        <b>1. Kết nối bot với web</b>
        {!st ? <p>Đang kiểm tra…</p>
          : st.missing?.length ? (
            <div className="adm-msg adm-msg--err">
              <p>Web chưa có khóa: <b>{st.missing.join(", ")}</b>.</p>
              <p>Vào Vercel → dự án giaycurich-web → Settings → Environment Variables, thêm khóa đó, rồi bấm Redeploy. Không dán khóa vào chat.</p>
            </div>
          ) : st.error ? <p className="adm-msg adm-msg--err">Lỗi: {st.error}</p>
          : (
            <p>Bot <b>@{st.bot}</b>: {st.connected ? "✅ đã kết nối với web" : "chưa kết nối"}{st.lastError ? ` · lỗi gần nhất: ${st.lastError}` : ""}</p>
          )}
        {!st?.missing?.length && <button className="adm-btn" onClick={connect} disabled={busy}>{busy ? "Đang kết nối…" : st?.connected ? "Kết nối lại" : "Kết nối bot"}</button>}
      </div>

      <div className="adm-card">
        <b>2. Cho phép nhóm</b>
        <p className="adm-note">Thêm bot vào nhóm Telegram của shop và nhắn 1 tin bất kỳ trong nhóm. Nhóm sẽ hiện ở đây, bấm <b>Cho phép</b>. Nhóm lạ (người ngoài tự thêm bot vào) sẽ không dùng được bot. Nhóm chỉ để <b>báo đơn hàng</b> thì không bấm Cho phép, mà tick ở mục <b>Báo đơn</b>.</p>
        {chats.length === 0 ? <p className="adm-empty">Chưa có nhóm nào nhắn cho bot.</p> : (
          <table className="adm-table"><tbody>
            {chats.map((c) => (
              <tr key={c.chat_id}>
                <td>{c.title}<br /><small className="adm-note">{c.approved ? "✅ được dùng bot" : "⛔ chưa cho phép"}</small></td>
                <td>{c.approved
                  ? <button className="adm-btn adm-btn--ghost" onClick={() => approve(c, false)}>Chặn</button>
                  : <button className="adm-btn" onClick={() => approve(c, true)}>Cho phép</button>}</td>
                <td><button className="adm-link adm-link--red" onClick={() => remove(c)}>Xóa</button></td>
              </tr>
            ))}
          </tbody></table>
        )}
      </div>

      <div className="adm-card">
        <b>Báo giày cọc đến hạn</b>
        <p className="adm-note">Mỗi sáng khoảng 9 đến 10 giờ, bot nhắn đôi cọc còn 1 ngày tới hạn và đôi quá hạn (chưa xử lý thì 3 ngày nhắc lại một lần). Trả lời tin đó <b>hẹn lại 3 ngày nữa</b>, <b>bỏ cọc</b> hoặc <b>đã lấy</b> là bot tự lưu. Muốn nhận riêng: mở {st?.bot ? <a href={`https://t.me/${st.bot}`} target="_blank" rel="noopener">@{st.bot}</a> : "bot"} trong Telegram, bấm <b>Start</b>, bấm Tải lại ở trang này, rồi tick tên bạn. Không tick ai thì bot nhắn vào nhóm đã được phép.</p>
        {chats.map((c) => (
          <label key={c.chat_id} className="adm-dep-chat"><input type="checkbox" checked={!!c.deposit_notify} onChange={(e) => notify(c, e.target.checked)} /> {c.title}</label>
        ))}
        <button className="adm-btn adm-btn--ghost" onClick={sendTest}>Gửi tin thử</button>
        {test && <p className="adm-msg">{test}</p>}
      </div>

      <div className="adm-card">
        <b>3. Cách nhân viên gửi ảnh</b>
        <ol className="adm-note">
          <li>Gửi 6–7 ảnh của <b>1 đôi</b> vào nhóm (gửi ảnh bìa đầu tiên, ảnh chưa có khung).</li>
          <li>Nhắn <b>mã hàng KiotViet</b> ngay sau đó, vd. <code>HH000026</code> (hoặc ghi mã ở chú thích ảnh).</li>
          <li>Bot trả lời ✅ kèm link khi ảnh đã lên web. Gửi lại ảnh + mã = thay ảnh cũ.</li>
          <li>Gửi ảnh trước hay file Excel trước đều được. Mã chưa có trên web thì bot giữ ảnh, có file là tự up.</li>
          <li>Nhắn nhầm mã: bấm giữ tin nhắn có mã, chọn <b>Sửa (Edit)</b> thành mã đúng. Bot tự chuyển ảnh, đôi bị nhầm trở lại như trước.</li>
        </ol>
      </div>

      <div className="adm-card">
        <b>4. Cập nhật kho ngay trong nhóm</b>
        <ol className="adm-note">
          <li>Chốt với khách qua Instagram, Zalo: nhắn <code>bán HH2475</code>, xuống dòng ghi <code>Khách</code>, <code>SĐT</code>, <code>Địa chỉ</code>, <code>Đã nhận</code>. Bot khóa đôi ngay và trả lời lại đơn kèm hình. Chờ bot trả lời rồi hãy báo khách. Khách không lấy: <code>hủy bán HH2475</code>.</li>
          <li>Vừa bán tại tiệm: nhắn <code>bán HH2475</code>. Nhiều đôi thì ghi liền: <code>bán HH2475 HH2480</code>.</li>
          <li>Khách trả hàng hoặc nhắn nhầm: nhắn <code>mở lại HH2475</code>.</li>
          <li>Khách cọc giữ giày: nhắn <code>cọc HH2475 Anh Tuấn 0901234567 200k ngày lấy 20/1</code>. Khách tới lấy: <code>đã lấy HH2475</code>. Khách bỏ: <code>bỏ cọc HH2475</code>.</li>
          <li>Có giày mới, đổi giá, đối chiếu cuối ngày: thả file .xlsx của KiotViet vào nhóm.</li>
          <li>Đôi đang có đơn của khách web thì bot không tự đổi, mà báo mã đơn để xử lý ở mục Đơn hàng.</li>
        </ol>
      </div>
    </section>
  );
}
