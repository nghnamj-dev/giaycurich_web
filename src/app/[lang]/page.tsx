import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getDict, hasLocale } from "@/lib/i18n";
import { getNewArrivals, getProducts } from "@/lib/data";
import { ProductCard } from "@/components/ProductCard";
import { ShopBrowser } from "@/components/ShopBrowser";
import { fmtSize } from "@/lib/format";

export const dynamic = "force-dynamic"; // giai đoạn 2: dữ liệu từ Supabase, luôn mới

export default async function Home({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const t = getDict(lang);
  const [products, fresh] = await Promise.all([getProducts(), getNewArrivals()]);
  const avail = products.filter((p) => p.status === "available");
  const sizes = avail.map((p) => p.sizeEU);
  const minS = sizes.length ? Math.min(...sizes) : 0, maxS = sizes.length ? Math.max(...sizes) : 0;

  return (
    <>
      <section className="hero">
        <div className="container hero__inner">
          <div className="hero__copy">
            <p className="eyebrow">{t.hero.eyebrow}</p>
            <h1 className="hero__title">{t.hero.title1} <em>{t.hero.title2}</em><br />{t.hero.title3}</h1>
            <p className="hero__lead">{t.hero.lead}</p>
            <div className="hero__cta">
              <a href="#kho-giay" className="btn btn--dark">{t.hero.ctaSize}</a>
              <a href="#hang-moi" className="btn btn--ghost">{t.hero.ctaNew}</a>
            </div>
          </div>
          <div className="hero__stack" aria-hidden="true">
            {fresh.slice(0, 3).map((p) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={p.code} src={p.images[0]} alt="" width={800} height={800} />
            ))}
          </div>
        </div>
        <div className="container hero__stats">
          <div><b>{avail.length}</b><span>{t.hero.stats.available}</span></div>
          <div><b>{fresh.length}</b><span>{t.hero.stats.newWeek}</span></div>
          <div><b>{fmtSize(minS)}–{fmtSize(maxS)}</b><span>{t.hero.stats.sizes} EU</span></div>
        </div>
      </section>

      {fresh.length > 0 && (
        <section className="section" id="hang-moi">
          <div className="container">
            <div className="section__head">
              <div><p className="eyebrow">{t.newArrivals.eyebrow}</p><h2 className="section__title">{t.newArrivals.title}</h2></div>
              <Link href={`/${lang}?sort=new#kho-giay`} className="link-arrow">{t.newArrivals.seeAll} →</Link>
            </div>
            <div className="rail">
              {fresh.map((p) => <ProductCard key={p.code} p={p} lang={lang} t={t} />)}
            </div>
          </div>
        </section>
      )}

      <section className="section section--tight" id="kho-giay">
        <div className="container">
          <div className="section__head">
            <div><p className="eyebrow">{t.shop.eyebrow}</p><h2 className="section__title">{t.shop.title}</h2></div>
          </div>
          <Suspense fallback={<div className="grid" />}>
            <ShopBrowser products={products} lang={lang} t={t} />
          </Suspense>
        </div>
      </section>
    </>
  );
}
