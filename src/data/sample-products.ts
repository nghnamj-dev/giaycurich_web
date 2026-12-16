import type { Product } from "@/lib/types";

/**
 * 20 ĐÔI GIÀY MẪU (size EU theo bảng size Onitsuka: src/data/size-chart.ts) để xem thử giao diện (ảnh là hình vẽ minh họa).
 * Giai đoạn 2 sẽ thay bằng dữ liệu thật từ Supabase, đăng qua trang admin.
 * Ngày lên kệ tính lùi từ hôm nay để mục "Hàng mới về" luôn có hàng khi xem thử.
 */
const ago = (days: number) => new Date(Date.now() - days * 86400000).toISOString();
const imgs = (code: string) => Array.from({ length: 7 }, (_, i) => `/samples/${code}_${i + 1}.svg`);
/** 4 đôi dùng ẢNH THẬT chủ shop chụp (tên/size/giá vẫn là số mẫu). */
const real = (n: number) => ({ images: [`/real/real${n}.webp`], cutout: `/real/real${n}_cut.webp` });

export const sampleProducts: Product[] = [
  { code: "GCR1", name: "Nike Air Force 1 '07 White", brand: "Nike", gender: "unisex", sizeEU: 42, lengthCm: 26.5, price: 1150000, conditionPct: 90, status: "available", publishedAt: ago(2), soldAt: null, images: imgs("GCR1"), cutout: "/samples/GCR1_cut.svg" },
  { code: "GCR2", name: "Adidas Samba OG Black Gum", brand: "Adidas", gender: "unisex", sizeEU: 41.5, lengthCm: 26, price: 1490000, conditionPct: 90, status: "available", publishedAt: ago(2), soldAt: null, images: imgs("GCR2"), cutout: "/samples/GCR2_cut.svg" },
  { code: "GCR3", name: "New Balance 550 White Green", brand: "New Balance", gender: "nam", sizeEU: 43.5, lengthCm: 27.5, price: 1290000, conditionPct: 95, status: "sold", publishedAt: ago(2), soldAt: ago(1), images: imgs("GCR3"), cutout: "/samples/GCR3_cut.svg" },
  { code: "GCR4", name: "Converse Chuck 70 Hi Parchment", brand: "Converse", gender: "unisex", sizeEU: 39, lengthCm: 24.5, price: 690000, conditionPct: 85, status: "available", publishedAt: ago(2), soldAt: null, images: imgs("GCR4"), cutout: "/samples/GCR4_cut.svg" },
  { code: "GCR5", name: "Dr. Martens 1461 Black", brand: "Dr. Martens", gender: "nam", sizeEU: 44, lengthCm: 28, price: 1850000, conditionPct: 90, status: "held", publishedAt: ago(2), soldAt: null, images: imgs("GCR5"), cutout: "/samples/GCR5_cut.svg" },
  { code: "GCR6", name: "Nike Dunk Low Panda", brand: "Nike", gender: "nu", sizeEU: 38, lengthCm: 24, price: 1690000, conditionPct: 95, status: "available", publishedAt: ago(2), soldAt: null, images: imgs("GCR6"), cutout: "/samples/GCR6_cut.svg" },
  { code: "GCR7", name: "Onitsuka Tiger Mexico 66 Yellow", brand: "Onitsuka Tiger", gender: "nu", sizeEU: 37.5, lengthCm: 23.5, price: 1190000, conditionPct: 90, status: "locked", publishedAt: ago(3), soldAt: null, ...real(1) },
  { code: "GCR8", name: "Onitsuka Tiger Mexico 66 Cream Navy Red", brand: "Onitsuka Tiger", gender: "nam", sizeEU: 42.5, lengthCm: 27, price: 1590000, conditionPct: 90, status: "available", publishedAt: ago(3), soldAt: null, ...real(4) },
  { code: "GCR9", name: "Vans Old Skool Black", brand: "Vans", gender: "unisex", sizeEU: 39.5, lengthCm: 25, price: 550000, conditionPct: 80, status: "available", publishedAt: ago(9), soldAt: null, images: imgs("GCR9"), cutout: "/samples/GCR9_cut.svg" },
  { code: "GCR10", name: "Onitsuka Tiger Mexico 66 White Navy Pink", brand: "Onitsuka Tiger", gender: "nam", sizeEU: 41.5, lengthCm: 26, price: 590000, conditionPct: 85, status: "available", publishedAt: ago(9), soldAt: null, ...real(3) },
  { code: "GCR11", name: "Clarks Desert Boot Sand", brand: "Clarks", gender: "nam", sizeEU: 42, lengthCm: 26.5, price: 990000, conditionPct: 90, status: "available", publishedAt: ago(9), soldAt: null, images: imgs("GCR11"), cutout: "/samples/GCR11_cut.svg" },
  { code: "GCR12", name: "Nike Air Max 90 Infrared", brand: "Nike", gender: "nam", sizeEU: 45, lengthCm: 28.5, price: 1390000, conditionPct: 85, status: "sold", publishedAt: ago(9), soldAt: ago(20), images: imgs("GCR12"), cutout: "/samples/GCR12_cut.svg" },
  { code: "GCR13", name: "Birkenstock Boston Taupe", brand: "Birkenstock", gender: "nu", sizeEU: 38, lengthCm: 24, price: 1250000, conditionPct: 90, status: "available", publishedAt: ago(9), soldAt: null, images: imgs("GCR13"), cutout: "/samples/GCR13_cut.svg" },
  { code: "GCR14", name: "Adidas Stan Smith White Green", brand: "Adidas", gender: "nu", sizeEU: 37, lengthCm: 23, price: 650000, conditionPct: 90, status: "available", publishedAt: ago(16), soldAt: null, images: imgs("GCR14"), cutout: "/samples/GCR14_cut.svg" },
  { code: "GCR15", name: "Salomon XT-6 Black", brand: "Salomon", gender: "nam", sizeEU: 46, lengthCm: 29, price: 2390000, conditionPct: 95, status: "available", publishedAt: ago(16), soldAt: null, images: imgs("GCR15"), cutout: "/samples/GCR15_cut.svg" },
  { code: "GCR16", name: "New Balance 2002R Grey", brand: "New Balance", gender: "nam", sizeEU: 46, lengthCm: 29, price: 1790000, conditionPct: 90, status: "available", publishedAt: ago(16), soldAt: null, images: imgs("GCR16"), cutout: "/samples/GCR16_cut.svg" },
  { code: "GCR17", name: "Nike Cortez Red White", brand: "Nike", gender: "nu", sizeEU: 36, lengthCm: 22.5, price: 790000, conditionPct: 90, status: "sold", publishedAt: ago(16), soldAt: ago(5), images: imgs("GCR17"), cutout: "/samples/GCR17_cut.svg" },
  { code: "GCR18", name: "Onitsuka Tiger Mexico 66 Silver Red", brand: "Onitsuka Tiger", gender: "nu", sizeEU: 38, lengthCm: 24, price: 1090000, conditionPct: 90, status: "available", publishedAt: ago(23), soldAt: null, ...real(2) },
  { code: "GCR19", name: "Crocs Classic Clog Mint", brand: "Crocs", gender: "nu", sizeEU: 37.5, lengthCm: 23.5, price: 350000, conditionPct: 90, status: "available", publishedAt: ago(23), soldAt: null, images: imgs("GCR19"), cutout: "/samples/GCR19_cut.svg" },
  { code: "GCR20", name: "Converse One Star Pro Black", brand: "Converse", gender: "nam", sizeEU: 40.5, lengthCm: 25.5, price: 890000, conditionPct: 90, status: "available", publishedAt: ago(23), soldAt: null, images: imgs("GCR20"), cutout: "/samples/GCR20_cut.svg" },
];
