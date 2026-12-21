"use client";
import type { Locale } from "@/lib/i18n";

/**
 * Nút chuyển giao diện sáng / tối, nằm cạnh nút VI/EN.
 * Lựa chọn được nhớ trên máy khách (localStorage "theme"); icon đổi theo CSS (html[data-theme]).
 */
export function ThemeToggle({ lang }: { lang: Locale }) {
  const toggle = () => {
    const root = document.documentElement;
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch {}
  };
  const label = lang === "vi" ? "Đổi giao diện sáng / tối" : "Toggle light / dark mode";
  return (
    <button type="button" className="theme-btn" onClick={toggle} aria-label={label} title={label}>
      {/* mặt trăng: đang sáng → bấm để tối */}
      <svg className="theme-btn__moon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path d="M20.2 14.6A8.4 8.4 0 0 1 9.4 3.8a8.4 8.4 0 1 0 10.8 10.8Z" fill="currentColor" />
      </svg>
      {/* mặt trời: đang tối → bấm để sáng */}
      <svg className="theme-btn__sun" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4.2" fill="currentColor" />
        <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
      </svg>
    </button>
  );
}
