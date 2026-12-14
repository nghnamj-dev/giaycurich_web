/**
 * LỚP DỮ LIỆU — mọi trang lấy giày qua các hàm ở đây.
 * Giai đoạn 1: đọc dữ liệu mẫu. Giai đoạn 2: đổi ruột sang Supabase, giao diện không phải sửa.
 */
import { sampleProducts } from "@/data/sample-products";
import { sampleJapan } from "@/data/sample-japan";
import { site } from "@/config/site";
import { daysAgo } from "@/lib/format";
import type { Product } from "@/lib/types";

/** Đôi Sold out quá 14 ngày thì ẩn khỏi web. */
export function isVisible(p: Product, now = Date.now()) {
  if (p.status !== "sold") return true;
  return !p.soldAt || daysAgo(p.soldAt, now) <= site.soldHideAfterDays;
}

export async function getProducts(): Promise<Product[]> {
  return sampleProducts.filter((p) => isVisible(p));
}

export async function getProduct(code: string): Promise<Product | null> {
  const p = sampleProducts.find((x) => x.code.toLowerCase() === code.toLowerCase());
  return p && isVisible(p) ? p : null;
}

export async function getNewArrivals(): Promise<Product[]> {
  const list = await getProducts();
  return list
    .filter((p) => p.status !== "sold" && daysAgo(p.publishedAt) <= site.newArrivalDays)
    .sort((a, b) => a.sizeEU - b.sizeEU);
}

export async function getJapanItems() {
  return sampleJapan;
}
export async function getJapanItem(slug: string) {
  return sampleJapan.find((x) => x.slug === slug) ?? null;
}
