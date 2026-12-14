import type { JapanItem } from "@/lib/types";

/** Mẫu giày order từ Nhật (xem thử). Không có tồn kho, khách nhắn shop để hỏi size. */
const imgs = (code: string) => Array.from({ length: 7 }, (_, i) => `/samples/${code}_${i + 1}.svg`);

export const sampleJapan: JapanItem[] = [
  { slug: "onitsuka-mexico-66-birch", name: "Onitsuka Tiger Mexico 66 Birch / Green", brand: "Onitsuka Tiger", gender: "unisex", sizeRange: "36 – 45", refPrice: 3200000, images: imgs("GCR18"),
    description: { vi: "Hàng mới chính hãng order từ store Nhật. Shop sẽ nhờ người bên Nhật kiểm tra size trước khi nhận đơn.", en: "Brand-new, ordered from official stores in Japan. We check size availability in Japan before confirming your order." } },
  { slug: "asics-gel-1130-white", name: "Asics Gel-1130 White / Silver", brand: "Asics", gender: "unisex", sizeRange: "36 – 44", refPrice: 2900000, images: imgs("GCR8"),
    description: { vi: "Mẫu chạy bộ phong cách Y2K, đang rất được ưa chuộng.", en: "Y2K-style runner, very popular right now." } },
  { slug: "new-balance-1906r", name: "New Balance 1906R Silver Metallic", brand: "New Balance", gender: "nam", sizeRange: "40 – 45", refPrice: null, images: imgs("GCR16"),
    description: { vi: "Giá thay đổi theo size và đợt hàng, nhắn shop để được báo giá.", en: "Price varies by size and batch, message us for a quote." } },
  { slug: "nike-cortez-leather", name: "Nike Cortez Leather White / Red", brand: "Nike", gender: "nu", sizeRange: "35.5 – 40", refPrice: null, images: imgs("GCR17"),
    description: { vi: "Bản da, form thon gọn, dễ phối đồ.", en: "Leather version, slim silhouette, easy to style." } },
];
