"use client";
import { useState } from "react";
import { site, igUrl, zaloUrl } from "@/config/site";
import type { Dict } from "@/lib/i18n";

export function FloatingContact({ t }: { t: Dict }) {
  const [open, setOpen] = useState(false);
  const zalo = zaloUrl(site.zalo);
  return (
    <div className={`fab ${open ? "is-open" : ""}`}>
      {open && (
        <div className="fab__menu" role="menu">
          <a role="menuitem" href={zalo || undefined} target="_blank" rel="noopener" aria-disabled={!zalo} className={zalo ? "" : "is-off"}>
            <span className="fab__ico fab__ico--zalo">Z</span>{t.contactFab.zalo} {!zalo && <small>{t.contactFab.missing}</small>}
          </a>
          <a role="menuitem" href={igUrl(site.instagram.men)} target="_blank" rel="noopener">
            <span className="fab__ico fab__ico--ig">IG</span>{t.contactFab.igMen}<small>@{site.instagram.men}</small>
          </a>
          <a role="menuitem" href={igUrl(site.instagram.women)} target="_blank" rel="noopener">
            <span className="fab__ico fab__ico--ig">IG</span>{t.contactFab.igWomen}<small>@{site.instagram.women}</small>
          </a>
        </div>
      )}
      <button className="fab__btn" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={t.contactFab.title}>
        {open ? "×" : (
          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a8.5 8.5 0 0 1-12.6 7.4L3 21l1.6-5.2A8.5 8.5 0 1 1 21 12Z"/></svg>
        )}
        <span className="fab__label">{t.contactFab.title}</span>
      </button>
    </div>
  );
}
