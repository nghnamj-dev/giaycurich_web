import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDict, hasLocale } from "@/lib/i18n";
import { Title } from "@/components/Title";
import { OrderLookup } from "@/components/OrderLookup";

export async function generateMetadata({ params }: PageProps<"/[lang]/tra-cuu-don">): Promise<Metadata> {
  const { lang } = await params;
  return hasLocale(lang) ? { title: getDict(lang).lookup.title, robots: { index: false } } : {};
}

export default async function LookupPage({ params }: PageProps<"/[lang]/tra-cuu-don">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const t = getDict(lang);
  return (
    <section className="section">
      <div className="container lk">
        <p className="eyebrow">{t.lookup.eyebrow}</p>
        <Title as="h1" text={t.lookup.title} />
        <p className="lead">{t.lookup.lead}</p>
        <OrderLookup t={t} lang={lang} />
      </div>
    </section>
  );
}
