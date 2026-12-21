"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "./Logo";
import { ThemeToggle } from "./ThemeToggle";
import type { Dict, Locale } from "@/lib/i18n";

export function Header({ lang, t }: { lang: Locale; t: Dict }) {
  const [open, setOpen] = useState(false);
  // bấm Esc để đóng menu
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  // Chỉ 2 mục chính hiện trên thanh menu; mọi thứ khác nằm trong nút 3 gạch
  const main = [
    { href: `/${lang}#kho-giay`, label: t.nav.shop },
    { href: `/${lang}/order-nhat`, label: t.nav.japan },
  ];
  const links = [
    ...main,
    { href: `/${lang}/chon-size`, label: t.nav.size },
    { href: `/${lang}/gioi-thieu`, label: t.nav.about },
    { href: `/${lang}/tra-cuu-don`, label: t.lookup.nav },
    { href: `/${lang}/lien-he`, label: t.nav.contact },
  ];
  const extra = [
    { href: `/${lang}/chinh-hang`, label: lang === "vi" ? "Cam kết chính hãng" : "Authenticity" },
    { href: `/${lang}/doi-tra`, label: lang === "vi" ? "Chính sách mua hàng / đổi trả" : "Ordering & returns" },
    { href: `/${lang}/review`, label: "Review" },
    { href: `/${lang}/outfit`, label: "Outfit inspo" },
  ];
  return (
    <header className="header">
      <div className="container header__inner">
        <div className="header__left">
          <button className={`burger${open ? " is-open" : ""}`} aria-label={t.nav.menu} aria-expanded={open} onClick={() => setOpen(!open)}>
            <span /><span /><span />
          </button>
          <nav className="header__nav" aria-label="Chính">
            {main.map((l) => <Link key={l.href} href={l.href}>{l.label}</Link>)}
          </nav>
        </div>
        <Link href={`/${lang}`} className="header__logo" aria-label="Giày Cũ Rích"><Logo /></Link>
        <div className="header__tools">
          <ThemeToggle lang={lang} />
          <LangSwitch lang={lang} />
        </div>
      </div>
      {open && (
        <div className="drawer">
          <nav>
            {[...links, ...extra].map((l, i) => <Link key={l.href} href={l.href} className={i < main.length ? "drawer__main" : undefined} onClick={() => setOpen(false)}>{l.label}</Link>)}
          </nav>
        </div>
      )}
    </header>
  );
}

const setCookie = (l: Locale) => { document.cookie = `lang=${l}; path=/; max-age=31536000; samesite=lax`; };

export function LangSwitch({ lang }: { lang: Locale }) {
  const pathname = usePathname() || `/${lang}`;
  const sp = useSearchParams();
  const swap = (to: Locale) => {
    const rest = pathname.replace(/^\/(vi|en)(?=\/|$)/, "");
    const q = sp?.toString();
    return `/${to}${rest}${q ? `?${q}` : ""}`;
  };
  return (
    <div className="lang" role="group" aria-label="Ngôn ngữ / Language">
      <Link href={swap("vi")} className={lang === "vi" ? "is-on" : ""} hrefLang="vi" onClick={() => setCookie("vi")}>VI</Link>
      <Link href={swap("en")} className={lang === "en" ? "is-on" : ""} hrefLang="en" onClick={() => setCookie("en")}>EN</Link>
    </div>
  );
}
