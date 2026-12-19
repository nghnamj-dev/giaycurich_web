import Link from "next/link";
import { Logo } from "./Logo";
import { site, igUrl } from "@/config/site";
import type { Dict, Locale } from "@/lib/i18n";

export function Footer({ lang, t }: { lang: Locale; t: Dict }) {
  const L = (s: string) => `/${lang}/${s}`;
  return (
    <footer className="footer">
      <div className="container footer__grid">
        <div>
          <Logo light />
          <p>{t.footer.tagline}</p>
          <p className="footer__muted">{site.address}<br />{t.footer.hours}: {site.hours}<br />☎ <a href={`tel:${site.phone}`}>{site.phone}</a></p>
        </div>
        <div>
          <h4>{t.footer.pages}</h4>
          <Link href={L("gioi-thieu")}>{t.nav.about}</Link>
          <Link href={L("chinh-hang")}>{lang === "vi" ? "Cam kết chính hãng" : "Authenticity"}</Link>
          <Link href={L("doi-tra")}>{lang === "vi" ? "Chính sách mua hàng / đổi trả" : "Ordering & returns"}</Link>
          <Link href={L("chon-size")}>{t.nav.size}</Link>
          <Link href={L("review")}>Review</Link>
          <Link href={L("outfit")}>Outfit inspo</Link>
          <Link href={L("tra-cuu-don")}>{t.lookup.nav}</Link>
          <Link href={L("lien-he")}>{t.nav.contact}</Link>
        </div>
        <div>
          <h4>{t.footer.follow}</h4>
          <a href={igUrl(site.instagram.men)} target="_blank" rel="noopener">Instagram @{site.instagram.men}</a>
          <a href={igUrl(site.instagram.women)} target="_blank" rel="noopener">Instagram @{site.instagram.women}</a>
          {site.zaloCommunity
            ? <a href={site.zaloCommunity} target="_blank" rel="noopener">{lang === "vi" ? "Group cộng đồng Zalo" : "Zalo community group"}</a>
            : <span className="footer__pending">{lang === "vi" ? "Group cộng đồng Zalo (sắp có link)" : "Zalo community group (link coming soon)"}</span>}
          {site.tiktok && <a href={site.tiktok} target="_blank" rel="noopener">TikTok</a>}
        </div>
      </div>
      <div className="container footer__bottom">© {new Date().getFullYear()} Giày Cũ Rích · {site.domain}</div>
    </footer>
  );
}
