/**
 * THÔNG TIN NHẬN TIỀN (VietQR).
 * Đổi tài khoản nhận tiền trên web: sửa dòng ACTIVE bên dưới.
 *  - vcb: lấy từ mã QR Vietcombank in sẵn của shop (đọc tự động, KHÔNG tự bịa).
 *  - mb:  chạy thử SePay, số và tên do chủ shop gửi 1/1/2027.
 * CHỈ đổi sang "mb" khi SePay đã báo được tiền MB về web (xem /api/sepay), để không có khoản tiền nào bị sót.
 */
type Account = { bankName: string; bin: string; account: string; service: string; accountName: string };

const accounts: Record<"vcb" | "mb", Account> = {
  vcb: {
    bankName: "Vietcombank",
    bin: "970436",
    account: "MBFFE2FBF3B99E64VCB", // mã tài khoản trên QR in sẵn
    service: "QRIBFTTA",
    accountName: "HKD GIÀY CŨ RÍCH",
  },
  mb: {
    bankName: "MB Bank",
    bin: "970422", // mã NAPAS của MB
    account: "50399111",
    service: "QRIBFTTA",
    accountName: "Giay Cu Rich", // tên chủ shop muốn hiện trên web
  },
};

const ACTIVE: "vcb" | "mb" = "vcb";

const pick = accounts[ACTIVE];

export const payment = {
  ...(pick.account ? pick : accounts.vcb), // chưa điền số tài khoản thì vẫn dùng Vietcombank
  lockMinutes: 5,
};
