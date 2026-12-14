import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDict, hasLocale } from "@/lib/i18n";
import { getJapanItem } from "@/lib/data";
import { vnd } from "@/lib/format";
import { Gallery } from "@/components/Gallery";
import { JapanAsk } from "@/components/JapanAsk";

export async function generateMetadata({ params }: PageProps<"/[lang]/order-nhat/[slug]">): Promise<Metadata> {
  const { lang, slug } = await params;
  const it = await getJapanItem(slug);
  if (!it || !hasLocale(lang)) return {};
  return { title: it.name, description: it.description[lang], openGraph: { title: it.name, images: [it.images[0]] } };
}

export default async function JapanItemPage({ params }: PageProps<"/[lang]/order-nhat/[slug]">) {
  const { lang, slug } = await params;
  if (!hasLocale(lang)) notFound();
  const t = getDict(lang);
  const it = await getJapanItem(slug);
  if (!it) notFound();
  return (
    <div className="container pd">
      <Link href={`/${lang}/order-nhat`} className="pd__back">← {t.japan.title}</Link>
      <div className="pd__grid">
        <Gallery images={it.images} alt={it.name} tapHint={t.product.tapZoom} />
        <div className="pd__info">
          <p className="eyebrow">{it.brand} · {t.gender[it.gender]} · {t.japan.eyebrow}</p>
          <h1 className="pd__title">{it.name}</h1>
          <div className="pd__priceRow">
            <span className="pd__price">{it.refPrice ? vnd(it.refPrice) : t.japan.contactPrice}</span>
            {it.refPrice && <span className="muted">{t.japan.refPrice}</span>}
          </div>
          <dl className="specs"><div className="specs__wide"><dt>{t.japan.sizes}</dt><dd>{it.sizeRange}</dd></div></dl>
          <p className="pd__note">{it.description[lang]}</p>
          <JapanAsk gender={it.gender} label={t.japan.ask} />
        </div>
      </div>
    </div>
  );
}
