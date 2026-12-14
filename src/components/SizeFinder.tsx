"use client";
import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Dict } from "@/lib/i18n";

/** Nhập chiều dài bàn chân → lọc những đôi dài hơn chân 0.5 – 1.5 cm. */
export function SizeFinder({ cms, t }: { cms: number[]; t: Dict }) {
  const router = useRouter();
  const pathname = usePathname();
  const [err, setErr] = useState("");
  return (
    <form className="finder__form" onSubmit={(e) => {
      e.preventDefault();
      const v = parseFloat(String(new FormData(e.currentTarget).get("cm")).replace(",", "."));
      if (!v || v < 20 || v > 32) { setErr(t.finder.bad); return; }
      setErr("");
      const fit = cms.filter((c) => c >= v + 0.5 && c <= v + 1.5);
      router.push(`${pathname}?by=cm${fit.length ? `&cm=${fit.join(",")}` : ""}#kho-giay`);
    }}>
      <label htmlFor="footCm">{t.finder.label}</label>
      <div className="finder__row">
        <input id="footCm" name="cm" type="number" min="20" max="32" step="0.5" inputMode="decimal" placeholder="25.5" />
        <span>cm</span>
        <button className="btn btn--sage" type="submit">{t.finder.go}</button>
      </div>
      {err && <p className="finder__err">{err}</p>}
      <small>{t.finder.tip}</small>
    </form>
  );
}
