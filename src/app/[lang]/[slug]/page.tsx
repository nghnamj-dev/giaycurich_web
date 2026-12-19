import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDict, hasLocale } from "@/lib/i18n";
import { getPage, pages } from "@/data/pages";
import { sizeChart } from "@/data/size-chart";
import { Title } from "@/components/Title";
import { site, igUrl, zaloUrl } from "@/config/site";

export const dynamicParams = false;
export function generateStaticParams() {
  return ["vi", "en"].flatMap((lang) => pages.map((p) => ({ lang, slug: p.slug })));
}

export async function generateMetadata({ params }: PageProps<"/[lang]/[slug]">): Promise<Metadata> {
  const { lang, slug } = await params;
  const pg = getPage(slug);
  return pg && hasLocale(lang) ? { title: pg.title[lang], description: pg.intro[lang] || undefined } : {};
}

export default async function ContentPage({ params }: PageProps<"/[lang]/[slug]">) {
  const { lang, slug } = await params;
  if (!hasLocale(lang)) notFound();
  const pg = getPage(slug);
  if (!pg) notFound();
  const t = getDict(lang);
  const vi = lang === "vi";
  return (
    <section className="section">
      <div className="container prose">
        <Title as="h1" text={pg.title[lang]} />
        {pg.intro[lang] && <p className="lead">{pg.intro[lang]}</p>}

        {pg.kind === "size" ? (
          <ol className="tips">{pg.body[lang].map((b, i) => <li key={i} className={b.startsWith("[") ? "placeholder" : ""}>{b}</li>)}</ol>
        ) : (
          pg.body[lang].map((b, i) => <p key={i} className={b.startsWith("[") ? "placeholder" : ""}>{b}</p>)
        )}

        {pg.kind === "size" && (
          <div className="sizetable">
            <p className="sizetable__cap">Onitsuka Tiger · {vi ? "Bảng size" : "Size chart"}</p>
            <table>
              <thead><tr><th>{vi ? "Nhật (cm)" : "Japan (cm)"}</th><th>US<br /><small>{vi ? "Nam / Unisex" : "Men / Unisex"}</small></th><th>US<br /><small>{vi ? "Nữ" : "Women"}</small></th><th>EU</th></tr></thead>
              <tbody>{sizeChart.map(([cm, m, w, eu]) => (
                <tr key={eu}><td><b>{cm % 0.5 ? cm.toFixed(2) : cm.toFixed(1)}</b></td><td>{m || "–"}</td><td>{w || "–"}</td><td><b>{eu}</b></td></tr>
              ))}</tbody>
            </table>
          </div>
        )}

        {pg.kind === "gallery" && (
          <>
            <p className="placeholder">{t.pending}</p>
            <div className="masonry">{Array.from({ length: 8 }, (_, i) => <div key={i} className="ph-tile" style={{ aspectRatio: i % 3 === 0 ? "3/4" : "1/1" }} />)}</div>
          </>
        )}

        {pg.kind === "contact" && (
          <div className="contact">
            <dl className="contact__list">
              <div><dt>{vi ? "Địa chỉ" : "Address"}</dt><dd>{site.address}</dd></div>
              <div><dt>{vi ? "Giờ mở cửa" : "Opening hours"}</dt><dd>{site.hours} {vi ? "hằng ngày" : "daily"}</dd></div>
              <div><dt>{vi ? "Điện thoại cửa hàng" : "Store phone"}</dt><dd><a href={`tel:${site.phone}`}>{site.phone}</a></dd></div>
              <div><dt>Zalo</dt><dd>{site.zalo ? <a href={zaloUrl(site.zalo)} target="_blank" rel="noopener">{site.zalo}</a> : <span className="placeholder">{t.pending}</span>}</dd></div>
              <div><dt>Instagram</dt><dd>
                <a href={igUrl(site.instagram.men)} target="_blank" rel="noopener">@{site.instagram.men}</a> ({vi ? "giày nam" : "men"})<br />
                <a href={igUrl(site.instagram.women)} target="_blank" rel="noopener">@{site.instagram.women}</a> ({vi ? "giày nữ" : "women"})
              </dd></div>
              <div><dt>TikTok</dt><dd>{site.tiktok ? <a href={site.tiktok} target="_blank" rel="noopener">TikTok</a> : <span className="placeholder">{t.pending}</span>}</dd></div>
              <div><dt>{vi ? "Nhóm Zalo nhận thông báo drop" : "Zalo drop-alert groups"}</dt><dd>
                {site.zaloGroups.length ? site.zaloGroups.map((g) => <a key={g.url} href={g.url} target="_blank" rel="noopener">{g.name}<br /></a>) : <span className="placeholder">{t.pending}</span>}
              </dd></div>
            </dl>
            <iframe className="map" title="Google Maps" loading="lazy" referrerPolicy="no-referrer-when-downgrade"
              src={`https://www.google.com/maps?q=${encodeURIComponent(site.mapQuery)}&output=embed`} />
          </div>
        )}
      </div>
    </section>
  );
}
