import { getPage } from "@/data/pages";
import { sizeChart } from "@/data/size-chart";
import type { Locale } from "@/lib/i18n";

/** Các bước đo chân + bảng size Onitsuka Tiger (dùng ở trang chủ và trang Hướng dẫn chọn size). */
export function SizeGuide({ lang }: { lang: Locale }) {
  const pg = getPage("chon-size");
  const vi = lang === "vi";
  return (
    <>
      {pg && <ol className="tips">{pg.body[lang].map((b, i) => <li key={i} className={b.startsWith("[") ? "placeholder" : ""}>{b}</li>)}</ol>}
      <div className="sizetable">
        <p className="sizetable__cap">Onitsuka Tiger · {vi ? "Bảng size" : "Size chart"}</p>
        <table>
          <thead><tr><th>{vi ? "Nhật (cm)" : "Japan (cm)"}</th><th>US<br /><small>{vi ? "Nam / Unisex" : "Men / Unisex"}</small></th><th>US<br /><small>{vi ? "Nữ" : "Women"}</small></th><th>EU</th></tr></thead>
          <tbody>{sizeChart.map(([cm, m, w, eu]) => (
            <tr key={eu}><td><b>{cm % 0.5 ? cm.toFixed(2) : cm.toFixed(1)}</b></td><td>{m || "–"}</td><td>{w || "–"}</td><td><b>{eu}</b></td></tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}
