import Link from "next/link";
import type { CSSProperties } from "react";
import type { Product } from "@/lib/types";
import type { Dict, Locale } from "@/lib/i18n";
import { fmtSize, vnd, daysAgo } from "@/lib/format";
import { site } from "@/config/site";

/** Một đôi giày đứng trên kệ đèn (kho giày). Trỏ chuột / chạm: đèn sáng lên, giày nhấc lên. */
export function ShelfItem({ p, lang, t, i = 0 }: { p: Product; lang: Locale; t: Dict; i?: number }) {
  const isNew = p.status !== "sold" && daysAgo(p.publishedAt) <= site.newArrivalDays;
  return (
    <Link href={`/${lang}/giay/${p.code}`} className={`shelf is-${p.status}`} prefetch={false} style={{ "--i": i % 10 } as CSSProperties}>
      <span className="shelf__stage">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="shelf__shoe" src={p.cutout ?? p.images[0]} alt={p.name} loading={i < 6 ? "eager" : "lazy"} width={800} height={360} />
        {isNew && p.status === "available" && <span className="shelf__new">{t.badge.new}</span>}
        {p.status !== "available" && <span className={`shelf__status shelf__status--${p.status}`}>{t.status[p.status]}</span>}
      </span>
      <span className="shelf__ledge" aria-hidden="true" />
      <span className="shelf__info">
        <span className="shelf__size"><b>EU {fmtSize(p.sizeEU)}</b><span className="shelf__cm"> · {fmtSize(p.lengthCm)} cm</span></span>
        <span className="shelf__name">{p.name}</span>
        <span className="shelf__price">{vnd(p.price)}</span>
      </span>
    </Link>
  );
}
