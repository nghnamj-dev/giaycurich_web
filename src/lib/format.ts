export const vnd = (n: number) => n.toLocaleString("vi-VN") + "₫";
export const fmtSize = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
export const daysAgo = (iso: string, now = Date.now()) => (now - new Date(iso).getTime()) / 86400000;
