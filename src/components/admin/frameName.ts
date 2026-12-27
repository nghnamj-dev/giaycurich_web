/**
 * Tên ghi trên khung = hãng + tên dòng giày, bỏ phối màu.
 * Quy ước đặt tên trong file KiotViet: "tên dòng + màu + size" → chỉ lấy chữ đầu tiên sau tên hãng.
 *   "Runspark đỏ đen" → "Onitsuka Tiger Runspark" · "Mexico66 trắng" → "Onitsuka Tiger Mexico 66"
 *   chỉ ghi màu, hoặc OG / Basic / Vin → "Onitsuka Tiger Mexico 66"
 */
const DEFAULT_BRAND = "Onitsuka Tiger";
const DEFAULT_LINE = "Mexico 66";

/** Bỏ dấu, chữ thường, gộp chữ lặp ("xaám" → "xam") để so với danh sách bên dưới. */
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/([a-z])\1+/g, "$1");

/** Chữ đầu tiên là một trong các chữ này thì tên không có dòng giày. */
const NOT_A_LINE = new Set([
  "og", "basic", "vin", "mexico",
  "trang", "den", "kem", "xam", "ghi", "bac", "vang", "nau", "do", "cam", "hong", "tim", "xanh", "navy", "be", "reu", "than", "bo", "chuoi", "nhat", "dam",
  "white", "black", "cream", "grey", "gray", "silver", "yellow", "gold", "brown", "red", "orange", "pink", "purple", "blue", "green", "beige",
  "line", "da", "vien", "midsole", "de", "mau", "phoi", "full", "al",
].map(plain));

export function frameName(name: string, brand: string): string {
  const b = brand.trim() || DEFAULT_BRAND;
  let rest = name.trim();
  for (const x of [b, DEFAULT_BRAND]) if (rest.toLowerCase().startsWith(x.toLowerCase())) { rest = rest.slice(x.length).trim(); break; }
  const words = rest.split(/\s+/).filter(Boolean);
  const isDefault = b.toLowerCase() === DEFAULT_BRAND.toLowerCase();
  const first = (words[0] ?? "").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  if (!first || NOT_A_LINE.has(plain(first))) return isDefault ? `${b} ${DEFAULT_LINE}` : b;
  // "Slip On" là tên dòng 2 chữ
  if (/^slip$/i.test(first) && /^on$/i.test(words[1] ?? "")) return `${b} Slip On`;
  const word = /^\p{Lu}{4,}/u.test(first) ? first.toLowerCase() : first; // "MEXICO66" → "mexico66", giữ chữ viết tắt ngắn
  const line = word.replace(/(\p{L})(\d)/u, "$1 $2"); // "Mexico66" → "Mexico 66"
  return `${b} ${line[0].toUpperCase()}${line.slice(1)}`;
}
