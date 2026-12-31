/**
 * Kiểu dữ liệu dùng chung. Thiết kế khớp với bảng Supabase ở giai đoạn 2.
 * `code` (vd. "GCR12") là khóa liên kết với Mã hàng trên KiotViet.
 */
export type Gender = "nam" | "nu" | "unisex";

/**
 * Trạng thái một đôi giày 2hand:
 * - available: đang bán
 * - locked:    có khách đang thanh toán (khóa 5 phút) hoặc chờ shop xác nhận tiền
 * - held:      khách đã cọc giữ giày (cọc trên web tối đa 15 ngày, cọc tại tiệm tối đa 1 tháng)
 * - sold:      đã bán (hiện "Sold out", tự ẩn sau 14 ngày)
 */
export type ProductStatus = "available" | "locked" | "held" | "sold";

export interface Product {
  code: string;            // Mã hàng, trùng KiotViet
  name: string;
  brand: string;
  gender: Gender;
  sizeEU: number;
  lengthCm: number;        // chiều dài giày (cm)
  price: number;           // VNĐ
  conditionPct: number;    // độ mới, mặc định 90
  images: string[];
  /** Ảnh đã tách nền (PNG/WebP trong suốt) để đặt giày lên kệ trong kho giày. Giai đoạn 2: web tự tách khi đăng. */
  cutout?: string;        // 7 ảnh, ảnh [0] là ảnh bìa đã chèn khung
  status: ProductStatus;
  soldAt?: string | null;  // ISO date, dùng để tự ẩn sau 14 ngày
  publishedAt: string;     // ISO date lên kệ
  note?: { vi?: string; en?: string } | null;
}

export interface JapanItem {
  slug: string;
  name: string;
  brand: string;
  gender: Gender;
  sizeRange: string;       // vd. "36 – 44"
  refPrice: number | null; // null => "Liên hệ báo giá"
  images: string[];
  description: { vi: string; en: string };
}
