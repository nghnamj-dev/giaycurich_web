/**
 * Kênh EMAIL: gửi bằng Gmail của shop (mật khẩu ứng dụng Google).
 * Biến môi trường trên Vercel: GMAIL_USER (vd nghnamj@gmail.com) và GMAIL_APP_PASSWORD (16 ký tự).
 * Người nhận: chủ shop sửa trong /admin → Báo đơn.
 */
import nodemailer from "nodemailer";
import type { Channel } from "./types";

const user = () => process.env.GMAIL_USER?.trim() || "";
const pass = () => (process.env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, "");

export const emailConfigured = () => !!user() && !!pass();

export const email: Channel = {
  name: "email",
  ready: (t) => emailConfigured() && t.email_to.length > 0,
  async send(msg, t) {
    const tr = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: user(), pass: pass() } });
    await tr.sendMail({ from: `"Giày Cũ Rích - Báo đơn" <${user()}>`, to: t.email_to.join(", "), subject: msg.subject, text: msg.text, html: msg.html });
  },
};
