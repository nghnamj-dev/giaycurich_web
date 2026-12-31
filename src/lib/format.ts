export const vnd = (n: number) => n.toLocaleString("vi-VN") + "₫";
export const fmtSize = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100)); // 25.25 → "25.25", 25.5 → "25.5"
export const daysAgo = (iso: string, now = Date.now()) => (now - new Date(iso).getTime()) / 86400000;
/** Cộng 1 tháng, cuối tháng thì lùi về ngày cuối (31/01 → 28/02), giống cách tính của cơ sở dữ liệu. */
export function plusMonth(day: string) {
  const [y, m, dd] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(dd, last))).toISOString().slice(0, 10);
}
