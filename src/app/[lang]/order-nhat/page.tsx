import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDict, hasLocale } from "@/lib/i18n";
import { getJapanItems } from "@/lib/data";
import { vnd } from "@/lib/format";
import { Title } from "@/components/Title";

export async function generateMetadata({ params }: PageProps<"/[lang]/order-nhat">): Promise<Metadata> {
  const { lang } = await params;
  return hasLocale(lang) ? { title: getDict(lang).japan.title } : {};
}

export default async function JapanPage({ params }: PageProps<"/[lang]/order-nhat">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const t = getDict(lang);
  const items = await getJapanItems();
  return (
    <section className="section">
      <div className="container">
        <p className="eyebrow">{t.japan.eyebrow}</p>
        <Title as="h1" text={t.japan.title} />
        <p className="lead">{t.japan.lead}</p>
        <ol className="steps">{t.japan.steps.map((s, i) => <li key={i}><span>{i + 1}</span>{s}</li>)}</ol>
        <div className="grid">
          {items.map((it) => (
            <Link key={it.slug} href={`/${lang}/order-nhat/${it.slug}`} className="card" prefetch={false}>
              <span className="card__media">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={it.images[0]} alt={it.name} loading="lazy" width={800} height={800} />
                <span className="pill pill--jp">JP</span>
              </span>
              <span className="card__body">
                <span className="card__sizes"><b>{t.japan.sizes} {it.sizeRange}</b></span>
                <span className="card__name">{it.name}</span>
                <span className="card__price">{it.refPrice ? <>{vnd(it.refPrice)} <small>· {t.japan.refPrice}</small></> : t.japan.contactPrice}</span>
              </span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
