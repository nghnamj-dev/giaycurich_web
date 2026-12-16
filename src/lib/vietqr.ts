/**
 * Tạo nội dung mã VietQR (chuẩn EMVCo / NAPAS 247) có sẵn SỐ TIỀN và NỘI DUNG chuyển khoản.
 * Dữ liệu tài khoản lấy từ mã QR in sẵn của shop (src/config/payment.ts).
 * Module này tách riêng để sau này thay bằng SePay mà không đụng tới form đặt hàng.
 */
const tlv = (id: string, v: string) => id + String(v.length).padStart(2, "0") + v;

/** CRC16-CCITT (0x1021, khởi tạo 0xFFFF) theo chuẩn EMVCo. */
export function crc16(s: string) {
  let crc = 0xffff;
  for (const b of new TextEncoder().encode(s)) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** Bỏ dấu, chỉ giữ chữ/số/khoảng trắng (ngân hàng không nhận ký tự đặc biệt), tối đa 25 ký tự. */
export function cleanContent(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
    .replace(/[^A-Za-z0-9 ]/g, " ").replace(/\s+/g, " ").trim().slice(0, 25);
}

export function vietQrPayload({ bin, account, service = "QRIBFTTA", amount, content }:
  { bin: string; account: string; service?: string; amount?: number; content?: string }) {
  const beneficiary = tlv("00", bin) + tlv("01", account);
  const merchant = tlv("00", "A000000727") + tlv("01", beneficiary) + tlv("02", service);
  let s = tlv("00", "01") + tlv("01", amount ? "12" : "11") + tlv("38", merchant) + tlv("53", "704");
  if (amount) s += tlv("54", String(Math.round(amount)));
  s += tlv("58", "VN");
  const note = content ? cleanContent(content) : "";
  if (note) s += tlv("62", tlv("08", note));
  s += "6304";
  return s + crc16(s);
}
