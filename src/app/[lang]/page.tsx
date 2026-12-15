import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getDict, hasLocale } from "@/lib/i18n";
import { getNewArrivals, getProducts } from "@/lib/data";
import { ProductCard } from "@/components/ProductCard";
import { ShopBrowser } from "@/components/ShopBrowser";
import { fmtSize } from "@/lib/format";
import { Title } from "@/components/Title";
import { SizeFinder } from "@/components/SizeFinder";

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
            <h1 className="hero__title">
              {t.hero.title1}<br />
              {t.hero.title2.split(" ").slice(0, -1).join(" ")} <span className="script">{t.hero.title2.split(" ").slice(-1)[0]}</span><br />
              {t.hero.title3.split(t.hero.title3u)[0]}<u>{t.hero.title3u}</u>{t.hero.title3.split(t.hero.title3u)[1]}
            </h1>
            <p className="hero__lead">{t.hero.lead}</p>
            <div className="hero__cta">
              <a href="#kho-giay" className="btn btn--dark">{t.hero.ctaSize}</a>
              <a href="#hang-moi" className="btn btn--ghost">{t.hero.ctaNew}</a>
            </div>
          </div>
          <div className="hero__stack" aria-hidden="true">
            <div className="hero__badge">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/gcr-logo.webp" alt="" width={820} height={766} fetchPriority="high" />
            </div>
            {/* màn hình nhỏ hơn: hổ nằm ngủ cạnh logo */}
            <SleepyTiger className="tiger--stack" />
            <span className="sticker"><span><b>{t.hero.sticker1}</b>{t.hero.sticker2}</span></span>
          </div>
        </div>
        {/* Bé hổ ngủ ở góc trái dưới (màn hình rộng ≥1500px) */}
        <SleepyTiger className="tiger--side" />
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
              <div><p className="eyebrow">{t.newArrivals.eyebrow}</p><Title text={t.newArrivals.title} /></div>
              <Link href={`/${lang}?sort=new#kho-giay`} className="link-arrow">{t.newArrivals.seeAll} →</Link>
            </div>
            <div className="rail">
              {fresh.map((p) => <ProductCard key={p.code} p={p} lang={lang} t={t} />)}
            </div>
          </div>
        </section>
      )}

      <section className="finder" id="tim-size">
        <div className="container finder__inner">
          <div>
            <Title text={t.finder.title} className="section__title--light" />
            <p>{t.finder.lead}</p>
          </div>
          <SizeFinder cms={[...new Set(products.map((p) => p.lengthCm))]} t={t} />
        </div>
      </section>

      <section className="section section--tight" id="kho-giay">
        <div className="container">
          <div className="section__head">
            <div><p className="eyebrow">{t.shop.eyebrow}</p><Title text={t.shop.title} /></div>
          </div>
          <Suspense fallback={<div className="wall wall--loading" />}>
            <ShopBrowser products={products} lang={lang} t={t} />
          </Suspense>
        </div>
      </section>

      <section className="section section--band" id="cach-mua">
        <div className="container">
          <p className="eyebrow">{t.how.eyebrow}</p>
          <Title text={t.how.title} />
          <ol className="how">
            {t.how.steps.map(([h, p], i) => (
              <li key={h}><span className="how__n">{i + 1}</span><h3>{h}</h3><p>{p}</p></li>
            ))}
          </ol>
        </div>
      </section>
    </>
  );
}

/** Bé hổ pixel nằm ngủ: thở, bong bóng mũi, "z Z Z" bay lên. Trỏ chuột vào thì ngáy to hơn. */
function SleepyTiger({ className }: { className: string }) {
  return (
    <div className={`tiger ${className}`} aria-hidden="true">
      <span className="tiger__z" /><span className="tiger__z" /><span className="tiger__z" />
      <span className="tiger__bubble" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="tiger__img" src="/brand/tiger-sleep.png" alt="" width={59} height={32} />
    </div>
  );
}
