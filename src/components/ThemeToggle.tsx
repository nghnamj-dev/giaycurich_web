"use client";
import type { Locale } from "@/lib/i18n";

/**
 * Nút chuyển giao diện sáng / tối, nằm cạnh nút VI/EN.
 * Lựa chọn được nhớ trên máy khách (localStorage "theme"); icon đổi theo CSS (html[data-theme]).
 */
export function ThemeToggle({ lang }: { lang: Locale }) {
  const toggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    const root = document.documentElement;
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    const apply = () => {
      root.dataset.theme = next;
      try { localStorage.setItem("theme", next); } catch {}
    };
    // Hiệu ứng nhẹ: màu mới lan ra thành vòng tròn từ chính nút vừa bấm.
    // Máy bật "giảm chuyển động" (Windows: tắt Animation effects): mờ dần thay vì vòng tròn.
    // Trình duyệt không hỗ trợ View Transitions: màu chuyển dần trong 0,45 giây.
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (typeof document.startViewTransition !== "function") {
      root.classList.add("theme-fading");
      apply();
      window.setTimeout(() => root.classList.remove("theme-fading"), 500);
      return;
    }
    if (reduce) root.classList.add("theme-vt-fade");
    const r = e.currentTarget.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const vt = document.startViewTransition(apply);
    vt.finished.finally(() => root.classList.remove("theme-vt-fade"));
    if (reduce) return;
    vt.ready.then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 650, easing: "cubic-bezier(.4, 0, .2, 1)", pseudoElement: "::view-transition-new(root)" },
      );
    }).catch(() => {});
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
