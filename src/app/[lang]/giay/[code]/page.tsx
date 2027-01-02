import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDict, hasLocale } from "@/lib/i18n";
import { getProduct, getProducts } from "@/lib/data";
import { fmtSize, vnd } from "@/lib/format";
import { Gallery } from "@/components/Gallery";
import { ProductActions } from "@/components/ProductActions";
import { ProductCard } from "@/components/ProductCard";

export const dynamic = "force-dynamic";

/** Ảnh xem trước khi chia sẻ link lên Instagram/Zalo/Facebook = ảnh bìa của đôi giày. */
export async function generateMetadata({ params }: PageProps<"/[lang]/giay/[code]">): Promise<Metadata> {
  const { lang, code } = await params;
  const p = await getProduct(code);
  if (!p || !hasLocale(lang)) return {};
  const t = getDict(lang);
  const title = `${p.name} · EU ${fmtSize(p.sizeEU)} · ${vnd(p.price)}`;
  const description = `${p.code} · ${t.product.length} ${fmtSize(p.lengthCm)} cm · ${t.product.condition} ${p.conditionPct}% · ${t.status[p.status]}`;
  return {
    title, description,
    alternates: { canonical: `/${lang}/giay/${p.code}`, languages: { vi: `/vi/giay/${p.code}`, en: `/en/giay/${p.code}` } },
    openGraph: { title, description, images: [{ url: p.images[0], width: 800, height: 800, alt: p.name }], type: "website" },
    twitter: { card: "summary_large_image", title, description, images: [p.images[0]] },
  };
}

export default async function ProductPage({ params }: PageProps<"/[lang]/giay/[code]">) {
  const { lang, code } = await params;
  if (!hasLocale(lang)) notFound();
  const t = getDict(lang);
  const p = await getProduct(code);
  if (!p) notFound();
  const similar = (await getProducts())
    .filter((x) => x.code !== p.code && x.status === "available" && Math.abs(x.sizeEU - p.sizeEU) <= 0.5)
    .slice(0, 8);

  return (
    <>
      <div className="container pd">
        <Link href={`/${lang}/kho-giay`} className="pd__back">{t.product.back}</Link>
        <div className="pd__grid">
          <Gallery images={p.images} alt={p.name} tapHint={t.product.tapZoom} dim={p.status === "sold"} />
          <div className="pd__info">
            <p className="eyebrow">{p.brand} · {t.gender[p.gender]}</p>
            <h1 className="pd__title">{p.name}</h1>
            <div className="pd__priceRow">
              <span className={`pd__price ${p.status === "sold" ? "is-struck" : ""}`}>{vnd(p.price)}</span>
              <span className={`status status--${p.status}`}><i />{t.status[p.status]}</span>
            </div>
            <dl className="specs">
              <div className="specs__big"><dt>{t.product.size}</dt><dd>{fmtSize(p.sizeEU)}</dd></div>
              <div className="specs__big"><dt>{t.product.length}</dt><dd>{fmtSize(p.lengthCm)} <small>cm</small></dd></div>
              <div><dt>{t.product.condition}</dt><dd>{p.conditionPct}%</dd></div>
              <div><dt>{t.product.code}</dt><dd>{p.code}</dd></div>
            </dl>
            {p.note?.[lang] && <p className="pd__note">{p.note[lang]}</p>}
            <ProductActions p={p} t={t} />
            <ul className="pd__trust">
              <li>✓ {t.product.authentic}</li>
              <li>✓ {t.product.ship}</li>
              <li>✓ <Link href={`/${lang}/chon-size`}>{t.product.sizeGuide}</Link></li>
            </ul>
          </div>
        </div>
      </div>
      {similar.length > 0 && (
        <section className="section section--tight">
          <div className="container">
            <h2 className="section__title section__title--sm">{t.product.similar}</h2>
            <div className="rail">{similar.map((x) => <ProductCard key={x.code} p={x} lang={lang} t={t} />)}</div>
          </div>
        </section>
      )}
    </>
  );
}
