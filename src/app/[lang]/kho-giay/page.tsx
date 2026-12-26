import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getDict, hasLocale } from "@/lib/i18n";
import { getProducts } from "@/lib/data";
import { ShopBrowser } from "@/components/ShopBrowser";
import { Title } from "@/components/Title";

export const dynamic = "force-dynamic"; // dữ liệu từ Supabase, luôn mới

export async function generateMetadata({ params }: PageProps<"/[lang]/kho-giay">): Promise<Metadata> {
  const { lang } = await params;
  return hasLocale(lang) ? { title: getDict(lang).shop.title } : {};
}

/** Trang riêng "Kho giày": toàn bộ giày 2hand trên bức tường kệ đèn, có lọc size / sắp xếp. */
export default async function ShopPage({ params }: PageProps<"/[lang]/kho-giay">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const t = getDict(lang);
  const products = await getProducts();
  return (
    <section className="section section--tight" id="kho-giay">
      <div className="container">
        <div className="section__head">
          <div><p className="eyebrow">{t.shop.eyebrow}</p><Title as="h1" text={t.shop.title} /></div>
        </div>
        <Suspense fallback={<div className="wall wall--loading" />}>
          <ShopBrowser products={products} lang={lang} t={t} />
        </Suspense>
      </div>
    </section>
  );
}
