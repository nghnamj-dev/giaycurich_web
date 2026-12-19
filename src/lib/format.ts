export const vnd = (n: number) => n.toLocaleString("vi-VN") + "₫";
export const fmtSize = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100)); // 25.25 → "25.25", 25.5 → "25.5"
export const daysAgo = (iso: string, now = Date.now()) => (now - new Date(iso).getTime()) / 86400000;
