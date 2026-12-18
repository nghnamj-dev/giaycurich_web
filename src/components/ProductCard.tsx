import Link from "next/link";
import type { Product } from "@/lib/types";
import type { Dict, Locale } from "@/lib/i18n";
import { fmtSize, vnd, daysAgo } from "@/lib/format";
import { site } from "@/config/site";

export function ProductCard({ p, lang, t, priority = false }: { p: Product; lang: Locale; t: Dict; priority?: boolean }) {
  const isNew = p.status !== "sold" && daysAgo(p.publishedAt) <= site.newArrivalDays;
  return (
    <Link href={`/${lang}/giay/${p.code}`} className={`card is-${p.status}`} prefetch={false}>
      <span className="card__media">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={p.images[0]} alt={p.name} loading={priority ? "eager" : "lazy"} width={800} height={800} />
        {p.status !== "available" && <span className={`card__status card__status--${p.status}`}>{t.status[p.status]}</span>}
        {isNew && p.status === "available" && <span className="pill pill--new">{t.badge.new}</span>}
      </span>
      <span className="card__body card__body--soft">
        <span className="card__name">{p.name}</span>
        <span className="card__meta">
          Size {fmtSize(p.sizeEU)} · {fmtSize(p.lengthCm)} cm
          <span className="card__cond">{lang === "vi" ? `mới ${p.conditionPct}%` : `${p.conditionPct}% new`}</span>
        </span>
        <span className="card__foot">
          <span className="card__price">{vnd(p.price)}</span>
          <span className="card__go" aria-hidden="true">→</span>
        </span>
      </span>
    </Link>
  );
}
