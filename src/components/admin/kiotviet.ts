/**
 * Đọc file sản phẩm KiotViet (.xlsx, mẫu "ProductTemplate") → danh sách giày cho web.
 * Chỉ lấy: Mã hàng, Tên hàng (số cuối tên = size EU → tự đổi ra cm theo bảng size), Giá bán, Tồn kho, Thương hiệu (nếu có).
 * Tồn kho 1 = còn hàng, 0 = đã có người mua / đã bán.
 */
import { sizeChart } from "@/data/size-chart";

export type KvItem = {
  row: number; code: string; name: string; brand: string; sizeEU: number; lengthCm: number; price: number; stock: number;
};
/** skipped có kèm code + stock khi dòng đó vẫn đọc được mã và tồn kho (chỉ sai tên/size/giá). */
export type KvParse = { items: KvItem[]; skipped: { row: number; reason: string; code?: string; stock?: number }[]; hasStock?: boolean };

type Cell = string | number | boolean | Date | null | undefined;

const BRANDS = ["Onitsuka Tiger", "New Balance", "Dr. Martens", "Nike", "Adidas", "Asics", "Converse", "Vans", "Puma", "Reebok", "Salomon", "Mizuno", "Saucony", "Hoka", "On", "Birkenstock", "Clarks", "Crocs", "Fila", "Jordan", "Veja", "Diadora", "Le Coq Sportif", "Karhu", "Merrell", "Timberland"];
/** Hãng mặc định của shop: tên trong file KiotViet thường chỉ ghi phối màu. */
export const DEFAULT_BRAND = "Onitsuka Tiger";
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().trim();
const num = (v: Cell) => (typeof v === "number" ? v : Number(String(v ?? "").replace(/[^\d.,-]/g, "").replace(/\.(?=\d{3}\b)/g, "").replace(",", ".")));

/** Size EU → cm theo bảng size của shop (null nếu bảng không có size đó, vd. 36.5). */
export const cmFromEu = (eu: number) => sizeChart.find((r) => r[3] === eu)?.[0] ?? null;

/** "Onitsuka Tiger Mexico 66 Yellow 37.5" → { base: "Onitsuka Tiger Mexico 66 Yellow", size: 37.5 } */
export function splitSize(name: string): { base: string; size: number | null } {
  const m = name.trim().match(/^(.*?)[\s\-–|/,]*(?:size|sz|eu)?\s*(\d{2}(?:[.,]5)?)\s*$/i);
  if (!m) return { base: name.trim(), size: null };
  return { base: m[1].trim(), size: Number(m[2].replace(",", ".")) };
}

export function guessBrand(name: string) {
  const n = norm(name);
  return BRANDS.find((b) => n.startsWith(norm(b) + " ") || n === norm(b)) ?? "";
}

export function parseKiotViet(rows: Cell[][]): KvParse {
  const items: KvItem[] = [];
  const skipped: KvParse["skipped"] = [];
  const hi = rows.findIndex((r) => r.some((c) => norm(String(c ?? "")) === "ma hang"));
  if (hi < 0) return { items, skipped: [{ row: 0, reason: "Không thấy cột \"Mã hàng\". File có đúng mẫu KiotViet không?" }] };
  const head = rows[hi].map((c) => norm(String(c ?? "")));
  const col = (name: string) => head.indexOf(name);
  const cCode = col("ma hang"), cName = col("ten hang"), cPrice = col("gia ban"), cStock = col("ton kho"), cBrand = col("thuong hieu");
  if (cName < 0 || cPrice < 0) return { items, skipped: [{ row: 0, reason: "Thiếu cột \"Tên hàng\" hoặc \"Giá bán\"." }] };

  const seen = new Set<string>();
  rows.slice(hi + 1).forEach((r, i) => {
    const row = hi + i + 2; // số dòng như trong Excel
    const code = String(r[cCode] ?? "").trim().toUpperCase();
    const rawName = String(r[cName] ?? "").trim();
    if (!code && !rawName) return; // dòng trống
    if (!/^[A-Z0-9][A-Z0-9._-]{0,39}$/.test(code)) return skipped.push({ row, reason: `Mã hàng "${code || "(trống)"}" trống hoặc có ký tự lạ` });
    if (seen.has(code)) return skipped.push({ row, reason: `${code} bị trùng trong file` });
    const sc = cStock >= 0 ? r[cStock] : null;
    const stockRaw = sc == null || String(sc).trim() === "" ? 1 : num(sc); // để trống = 1 đôi
    const stock = Number.isFinite(stockRaw) && stockRaw > 0 ? 1 : 0;
    const { base, size } = splitSize(rawName);
    if (size == null) return skipped.push({ row, code, stock, reason: `${code}: tên "${rawName}" không có size ở cuối` });
    const cm = cmFromEu(size);
    if (cm == null) return skipped.push({ row, code, stock, reason: `${code}: size ${size} không có trong bảng size (vd. không có 36.5, 38.5, 41, 43). Muốn thêm size mới thì nhắn để cập nhật bảng size` });
    const price = num(r[cPrice]);
    if (!(price > 0)) return skipped.push({ row, code, stock, reason: `${code}: giá bán trống hoặc sai` });
    const brandCell = cBrand >= 0 ? String(r[cBrand] ?? "").trim() : "";
    // File chỉ ghi tên phối màu → tự thêm "Onitsuka Tiger" phía trước (trừ khi tên/cột thương hiệu đã ghi hãng khác)
    const known = guessBrand(base) || (brandCell && norm(brandCell) !== norm(DEFAULT_BRAND) ? brandCell : "");
    const name = known ? base : `${DEFAULT_BRAND} ${base}`;
    seen.add(code);
    items.push({ row, code, name, brand: known || DEFAULT_BRAND, sizeEU: size, lengthCm: cm, price: Math.round(price), stock });
  });
  return { items, skipped, hasStock: cStock >= 0 };
}
