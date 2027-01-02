/**
 * Thông tin cửa hàng. Ở giai đoạn 2 các mục này chuyển vào trang Cài đặt trong admin.
 * Chỗ nào để trống ("") là thông tin chủ shop CHƯA cung cấp — đừng tự điền.
 */
export const site = {
  name: "Giày Cũ Rích",
  shortName: "GCR",
  domain: "giaycurich.com",
  url: process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000",
  foundedYear: 2021,
  address: "238/3A Hoàng Diệu 2, Thủ Đức, TP.HCM",
  mapQuery: "238/3A Hoàng Diệu 2, Linh Trung, Thủ Đức, Hồ Chí Minh",
  hours: "10:00 – 22:00",
  phone: "0764586791",
  zalo: "0764586791",       // Zalo shop: Giày Cũ Rích
  // Đơn vị vận chuyển (trang tra cứu chính thức, có captcha nên không điền sẵn mã được)
  carrier: { name: "Viettel Post", trackUrl: "https://viettelpost.com.vn/tra-cuu-hanh-trinh-don/" },
  zaloCommunity: "https://zalo.me/g/1yhbhpctjww4cngythrd",
  zaloGroups: [] as { name: string; url: string }[], // TODO: link nhóm cộng đồng Zalo
  instagram: {
    men: "giaycurich.sg",
    women: "giaycuxinh.sg",
  },
  tiktok: "",               // TODO: link TikTok
  shippingFee: 25000,
  deposit: 100000, // tiền cọc tối thiểu, khách tự nhập số lớn hơn được (đổi thì sửa cả hàm place_order)
  soldHideAfterDays: 14,
  newArrivalDays: 7,
};

export const igUrl = (handle: string) => `https://instagram.com/${handle}`;
export const zaloUrl = (phone: string) => (phone ? `https://zalo.me/${phone}` : "");
