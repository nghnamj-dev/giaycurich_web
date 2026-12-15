"use client";
/**
 * Kho giày + bộ lọc. Bộ lọc lưu trên đường link (vd. ?size=42,43) nên
 * shop có thể gửi link "giày size 42" lên Instagram/Zalo cho khách.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { Product } from "@/lib/types";
import { fill, type Dict, type Locale } from "@/lib/i18n";
import { fmtSize } from "@/lib/format";
import { ShelfItem } from "./ShelfItem";

const PRICE_RANGES: [number, number][] = [[0, 700000], [700000, 1000000], [1000000, 1500000], [1500000, Infinity]];
type Sort = "size" | "size-desc" | "new" | "price-asc" | "price-desc";

export function ShopBrowser({ products, lang, t }: { products: Product[]; lang: Locale; t: Dict }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [sheet, setSheet] = useState(false);
  const s = t.shop;

  // ---- đọc trạng thái lọc từ link ----
  const list = (k: string) => (sp.get(k) || "").split(",").filter(Boolean);
  const mode = sp.get("by") === "cm" ? "cm" : "size";
  const sizes = list("size").map(Number);
  const cms = list("cm").map(Number);
  const gender = sp.get("g") || "";
  const brands = list("brand");
  const prices = list("price").map(Number);
  const sort = (sp.get("sort") as Sort) || "size";
  const hideSold = sp.get("sold") === "0";

  function update(patch: Record<string, string | null>) {
    const q = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) q.set(k, v);
      else q.delete(k);
    }
    const qs = q.toString();
    router.replace(`${pathname}${qs ? `?${qs}` : ""}#kho-giay`, { scroll: false });
  }
  const toggleIn = (key: string, arr: (string | number)[], v: string | number) => {
    const next = arr.map(String).includes(String(v)) ? arr.filter((x) => String(x) !== String(v)) : [...arr, v];
    update({ [key]: next.length ? next.join(",") : null });
  };

  // ---- các giá trị có trong kho ----
  const allSizes = useMemo(() => [...new Set(products.map((p) => p.sizeEU))].sort((a, b) => a - b), [products]);
  const allCms = useMemo(() => [...new Set(products.map((p) => p.lengthCm))].sort((a, b) => a - b), [products]);
  const allBrands = useMemo(() => [...new Set(products.map((p) => p.brand))].sort(), [products]);

  function apply() {
    let r = products.filter((p) => {
      if (hideSold && p.status === "sold") return false;
      if (sizes.length && !sizes.includes(p.sizeEU)) return false;
      if (cms.length && !cms.includes(p.lengthCm)) return false;
      if (gender && !(p.gender === gender || p.gender === "unisex")) return false;
      if (brands.length && !brands.includes(p.brand)) return false;
      if (prices.length && !prices.some((i) => p.price >= PRICE_RANGES[i][0] && p.price < PRICE_RANGES[i][1])) return false;
      return true;
    });
    const by: Record<Sort, (a: Product, b: Product) => number> = {
      size: (a, b) => a.sizeEU - b.sizeEU || a.lengthCm - b.lengthCm,
      "size-desc": (a, b) => b.sizeEU - a.sizeEU || b.lengthCm - a.lengthCm,
      new: (a, b) => b.publishedAt.localeCompare(a.publishedAt),
      "price-asc": (a, b) => a.price - b.price,
      "price-desc": (a, b) => b.price - a.price,
    };
    r = [...r].sort(by[sort] ?? by.size);
    // đôi đã bán luôn xuống cuối
    return r.sort((a, b) => Number(a.status === "sold") - Number(b.status === "sold"));
  }
  const shown = apply();
  const avail = shown.filter((p) => p.status === "available").length;
  const extraCount = (gender ? 1 : 0) + brands.length + prices.length + (hideSold ? 1 : 0);
  const anyFilter = sizes.length + cms.length + extraCount > 0;

  // ---- điện thoại (không có chuột): kệ nào cuộn tới giữa màn hình thì tự bật đèn ----
  const gridRef = useRef<HTMLDivElement>(null);
  const shownKey = shown.map((p) => p.code).join(",");
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid || !window.matchMedia("(hover: none)").matches || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.target.classList.toggle("is-lit", e.isIntersecting)),
      { rootMargin: "-42% 0px -42% 0px" }, // dải sáng ở giữa màn hình
    );
    grid.querySelectorAll(".shelf").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [shownKey]);

  return (
    <div className="shop">
      {/* Thanh size/cm — dính trên đầu khi cuộn */}
      <div className="sizebar">
        <div className="sizebar__top">
          <div className="seg" role="tablist">
            <button role="tab" aria-selected={mode === "size"} className={mode === "size" ? "is-on" : ""} onClick={() => update({ by: null, cm: null })}>{s.bySize}</button>
            <button role="tab" aria-selected={mode === "cm"} className={mode === "cm" ? "is-on" : ""} onClick={() => update({ by: "cm", size: null })}>{s.byCm}</button>
          </div>
          <button className="filter-btn" onClick={() => setSheet(true)}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
            {s.filters}{extraCount > 0 && <span className="filter-btn__n">{extraCount}</span>}
          </button>
        </div>
        <div className="chips chips--scroll">
          {(mode === "size" ? allSizes : allCms).map((v) => {
            const on = (mode === "size" ? sizes : cms).includes(v);
            return (
              <button key={v} className={`chip chip--size ${on ? "is-on" : ""}`} aria-pressed={on}
                onClick={() => toggleIn(mode === "size" ? "size" : "cm", mode === "size" ? sizes : cms, v)}>
                {fmtSize(v)}{mode === "cm" && <small>cm</small>}
              </button>
            );
          })}
        </div>
        {mode === "cm" && <p className="sizebar__tip">{s.tipCm}</p>}
      </div>

      <div className="shop__meta">
        <p className="result-count">{fill(s.count, { n: shown.length, a: avail })}</p>
        <select className="sort" value={sort} onChange={(e) => update({ sort: e.target.value === "size" ? null : e.target.value })} aria-label={s.sort}>
          <option value="size">{s.sortSize}</option>
          <option value="size-desc">{s.sortSizeDesc}</option>
          <option value="new">{s.sortNew}</option>
          <option value="price-asc">{s.sortPriceAsc}</option>
          <option value="price-desc">{s.sortPriceDesc}</option>
        </select>
        {anyFilter && <button className="link-btn" onClick={() => router.replace(`${pathname}#kho-giay`, { scroll: false })}>{s.clear}</button>}
      </div>

      <div className="wall">
        {shown.length ? <div className="wall__grid" ref={gridRef}>{shown.map((p, i) => <ShelfItem key={p.code} p={p} lang={lang} t={t} i={i} />)}</div> : <div className="empty empty--wall">{s.empty}</div>}
      </div>

      {/* Bảng lọc phụ (trượt lên từ dưới trên điện thoại) */}
      {sheet && (
        <div className="sheet" role="dialog" aria-modal="true" aria-label={s.filters}>
          <div className="sheet__backdrop" onClick={() => setSheet(false)} />
          <div className="sheet__panel">
            <div className="sheet__head"><b>{s.filters}</b><button className="x" onClick={() => setSheet(false)} aria-label="Đóng">×</button></div>
            <div className="sheet__body">
              <h5>{s.gender}</h5>
              <div className="chips">
                {[["", s.all], ["nam", s.men], ["nu", s.women]].map(([v, l]) => (
                  <button key={v} className={`chip ${gender === v ? "is-on" : ""}`} onClick={() => update({ g: v || null })}>{l}</button>
                ))}
              </div>
              <h5>{s.brand}</h5>
              <div className="chips chips--wrap">
                {allBrands.map((b) => <button key={b} className={`chip ${brands.includes(b) ? "is-on" : ""}`} onClick={() => toggleIn("brand", brands, b)}>{b}</button>)}
              </div>
              <h5>{s.price}</h5>
              <div className="chips chips--wrap">
                {s.priceRanges.map((l, i) => <button key={l} className={`chip ${prices.includes(i) ? "is-on" : ""}`} onClick={() => toggleIn("price", prices, i)}>{l}</button>)}
              </div>
              <label className="switch">
                <input type="checkbox" checked={hideSold} onChange={(e) => update({ sold: e.target.checked ? "0" : null })} />
                <span>{s.hideSold}</span>
              </label>
            </div>
            <div className="sheet__foot">
              <button className="btn btn--ghost" onClick={() => update({ g: null, brand: null, price: null, sold: null })}>{s.clear}</button>
              <button className="btn btn--dark" onClick={() => setSheet(false)}>{fill(s.apply, { n: shown.length })}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
