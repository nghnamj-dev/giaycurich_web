/**
 * THÔNG TIN NHẬN TIỀN (VietQR).
 * bin + account lấy từ mã QR Vietcombank in sẵn của shop (đọc tự động, KHÔNG tự bịa).
 * accountName: chủ shop tự điền tên chủ tài khoản (in hoa, không dấu) để khách đối chiếu.
 * Giai đoạn sau sẽ chuyển các ô này vào trang Cài đặt của admin.
 */
export const payment = {
  bankName: "Vietcombank",
  bin: "970436",
  account: "MBFFE2FBF3B99E64VCB", // mã tài khoản trên QR in sẵn
  service: "QRIBFTTA",
  accountName: "", // TODO: tên chủ tài khoản
  lockMinutes: 5,
};
