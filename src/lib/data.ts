/**
 * LỚP DỮ LIỆU — mọi trang lấy giày qua các hàm ở đây.
 * Giày đọc từ Supabase (bảng products). Chỉ khi chạy thử trên máy không vào được mạng
 * (không phải trên Vercel) mới dùng tạm dữ liệu mẫu.
 */
import { sampleProducts } from "@/data/sample-products";
import { sbSelect } from "@/lib/supabase";
import { sampleJapan } from "@/data/sample-japan";
import { site } from "@/config/site";
import { daysAgo } from "@/lib/format";
import type { Product } from "@/lib/types";

/** Đôi Sold out quá 14 ngày, hoặc chưa có ảnh, thì ẩn khỏi web. */
export function isVisible(p: Product, now = Date.now()) {
  if (p.status !== "sold") return true;
  if (!p.images.length) return false; // bán trước khi kịp chụp ảnh thì khỏi hiện
  return !p.soldAt || daysAgo(p.soldAt, now) <= site.soldHideAfterDays;
}

type Row = {
  code: string; name: string; brand: string; gender: Product["gender"]; size_eu: number; length_cm: number;
  price: number; condition_pct: number; images: string[]; cutout: string | null; status: string;
  locked_until: string | null; sold_at: string | null; published_at: string; note_vi: string | null; note_en: string | null;
};

function fromRow(r: Row, now = Date.now()): Product {
  const locked = r.status === "available" && !!r.locked_until && new Date(r.locked_until).getTime() > now;
  return {
    code: r.code, name: r.name, brand: r.brand, gender: r.gender,
    sizeEU: Number(r.size_eu), lengthCm: Number(r.length_cm), price: r.price, conditionPct: r.condition_pct,
    images: r.images?.length ? r.images : [], cutout: r.cutout ?? undefined,
    status: (locked ? "locked" : r.status) as Product["status"],
    soldAt: r.sold_at, publishedAt: r.published_at,
    note: r.note_vi || r.note_en ? { vi: r.note_vi ?? undefined, en: r.note_en ?? undefined } : null,
  };
}

async function loadAll(): Promise<Product[]> {
  try {
    const rows = await sbSelect<Row>("products", "select=*&order=published_at.desc");
    return rows.map((r) => fromRow(r));
  } catch (e) {
    if (process.env.VERCEL) throw e; // trên web thật: báo lỗi chứ không hiện giày mẫu
    console.warn("[data] Không kết nối được Supabase, dùng dữ liệu mẫu:", (e as Error).message);
    return sampleProducts;
  }
}

export async function getProducts(): Promise<Product[]> {
  return (await loadAll()).filter((p) => isVisible(p));
}

export async function getProduct(code: string): Promise<Product | null> {
  const p = (await loadAll()).find((x) => x.code.toLowerCase() === code.toLowerCase());
  return p && isVisible(p) ? p : null;
}

export async function getNewArrivals(): Promise<Product[]> {
  const list = await getProducts();
  return list
    .filter((p) => p.status !== "sold" && daysAgo(p.publishedAt) <= site.newArrivalDays)
    .sort((a, b) => a.sizeEU - b.sizeEU);
}

/** Trang chủ luôn có mục "Hàng mới về": nếu 7 ngày qua chưa lên đôi nào thì lấy các đôi còn hàng lên kệ gần nhất. */
export async function getHomeNewArrivals(limit = 8): Promise<Product[]> {
  const fresh = await getNewArrivals();
  if (fresh.length) return fresh;
  const list = await getProducts();
  return list
    .filter((p) => p.status !== "sold")
    .sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""))
    .slice(0, limit);
}

export async function getJapanItems() {
  return sampleJapan;
}
export async function getJapanItem(slug: string) {
  return sampleJapan.find((x) => x.slug === slug) ?? null;
}
