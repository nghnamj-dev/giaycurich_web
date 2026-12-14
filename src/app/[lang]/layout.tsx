import type { Metadata, Viewport } from "next";
import { Be_Vietnam_Pro } from "next/font/google";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import "../globals.css";
import { getDict, hasLocale, locales } from "@/lib/i18n";
import { site } from "@/config/site";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { FloatingContact } from "@/components/FloatingContact";

const font = Be_Vietnam_Pro({ subsets: ["latin", "vietnamese"], weight: ["400", "500", "600", "700", "800"], display: "swap", variable: "--font" });

export const viewport: Viewport = { themeColor: "#9CAF88", width: "device-width", initialScale: 1 };

export async function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const t = getDict(lang);
  return {
    metadataBase: new URL(site.url),
    title: { default: t.meta.title, template: `%s · ${site.name}` },
    description: t.meta.desc,
    alternates: { languages: { vi: "/vi", en: "/en" } },
    openGraph: { siteName: site.name, locale: lang === "vi" ? "vi_VN" : "en_US", type: "website" },
  };
}

export default async function LangLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const t = getDict(lang);
  return (
    <html lang={lang} className={font.variable}>
      <body>
        <div className="ticker" aria-hidden="true">
          <div className="ticker__track">{[...t.ticker, ...t.ticker, ...t.ticker].map((x, i) => <span key={i}>{x}</span>)}</div>
        </div>
        <Suspense fallback={<div className="header" />}>
          <Header lang={lang} t={t} />
        </Suspense>
        <main>{children}</main>
        <Footer lang={lang} t={t} />
        <FloatingContact t={t} />
      </body>
    </html>
  );
}
