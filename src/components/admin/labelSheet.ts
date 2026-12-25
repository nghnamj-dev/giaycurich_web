/** Tem mã dán đế giày: chia tờ A7 (74 × 105 mm) thành nhiều tem nhỏ, in rồi cắt theo đường đứt. */
export const LABEL_SIZES = {
  small: { name: "Nhỏ", cols: 3, rows: 7 },
  medium: { name: "Vừa", cols: 2, rows: 5 },
} as const;
export type LabelSize = keyof typeof LABEL_SIZES;

const PAGE = { w: 74, h: 105 };
const EDGE = 4; // lề trắng mỗi bên, để máy in không cắt mất tem ngoài cùng
const SHEET_H = PAGE.h - 0.5; // thấp hơn giấy một chút để không đẩy ra thêm tờ trắng

export const perSheet = (s: LabelSize) => LABEL_SIZES[s].cols * LABEL_SIZES[s].rows;
export function labelMm(s: LabelSize) {
  const { cols, rows } = LABEL_SIZES[s];
  return { w: (PAGE.w - 2 * EDGE) / cols, h: (SHEET_H - 2 * EDGE) / rows };
}

/** "hh2501" → { prefix: "HH", num: 2501, pad: 4 }; null nếu mã không kết thúc bằng số. */
export function splitCode(code: string) {
  const m = code.trim().toUpperCase().match(/^([A-Z0-9._-]*?)(\d{1,9})$/);
  return m ? { prefix: m[1], num: Number(m[2]), pad: m[2].length } : null;
}
/** Dãy mã liên tiếp, giữ nguyên số 0 đứng đầu (HH000026 → HH000027). */
export function codeRange(start: string, count: number): string[] {
  const c = splitCode(start);
  if (!c) return [];
  return Array.from({ length: count }, (_, i) => c.prefix + String(c.num + i).padStart(c.pad, "0"));
}
/** Mã có số lớn nhất trong danh sách. */
export function lastCode(codes: string[]): string {
  return codes.reduce((a, b) => ((splitCode(b)?.num ?? -1) > (splitCode(a)?.num ?? -1) ? b : a), "");
}

/** Trang HTML riêng chỉ có tem, dùng cho cả xem thử lẫn in. Mã phải là chuỗi từ codeRange (chỉ gồm A-Z, 0-9, . _ -). */
export function labelsHtml(codes: string[], size: LabelSize): string {
  const { cols, rows } = LABEL_SIZES[size];
  const mm = labelMm(size);
  const longest = Math.max(1, ...codes.map((c) => c.length));
  const font = Math.min(mm.h * 0.6, (mm.w - 3) / (longest * 0.7)); // chữ to nhất mà vẫn lọt trong tem
  const n = perSheet(size);
  const sheets: string[] = [];
  for (let i = 0; i < codes.length; i += n) {
    sheets.push(`<div class="sheet">${codes.slice(i, i + n).map((c) => `<b>${c}</b>`).join("")}</div>`);
  }
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>Tem mã ${codes[0] ?? ""}</title><style>
@page { size: ${PAGE.w}mm ${PAGE.h}mm; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #000; }
.sheet { width: ${PAGE.w}mm; height: ${SHEET_H}mm; padding: ${EDGE}mm; background: #fff; overflow: hidden; display: grid; grid-template-columns: repeat(${cols}, ${mm.w}mm); grid-template-rows: repeat(${rows}, ${mm.h}mm); }
.sheet + .sheet { break-before: page; }
b { display: grid; place-items: center; font-size: ${font.toFixed(2)}mm; line-height: 1; white-space: nowrap; outline: .2mm dashed #888; }
@media screen { body { background: #d9d9d4; padding: 4mm; display: grid; gap: 4mm; justify-content: center; } }
</style></head><body>${sheets.join("")}</body></html>`;
}
