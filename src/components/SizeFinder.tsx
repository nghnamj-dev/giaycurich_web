"use client";
import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Dict } from "@/lib/i18n";

/** Nhập chiều dài bàn chân X cm → chỉ lọc những đôi dài X cm hoặc X + 0.5 cm. */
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
      const fit = cms.filter((c) => c >= v - 0.001 && c <= v + 0.501);
      // không có đôi nào vừa → vẫn lọc theo đúng số cm để hiện "chưa có đôi phù hợp" (không hiện cả kho)
      const pick = fit.length ? fit : [Math.round(v * 2) / 2];
      // kết quả nằm ở trang Kho giày riêng (/vi/kho-giay)
      const shop = pathname.endsWith("/kho-giay") ? pathname : `/${pathname.split("/")[1]}/kho-giay`;
      router.push(`${shop}?by=cm&cm=${pick.join(",")}`);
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
