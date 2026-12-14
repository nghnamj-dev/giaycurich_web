import { site, igUrl, zaloUrl } from "@/config/site";
import type { Gender } from "@/lib/types";

/** Nút nhắn shop cho giày order Nhật (không có giỏ hàng). */
export function JapanAsk({ gender, label }: { gender: Gender; label: string }) {
  const zalo = zaloUrl(site.zalo);
  return (
    <div className="actions__ask actions__ask--big">
      <span>{label}</span>
      {zalo && <a className="btn btn--dark" href={zalo} target="_blank" rel="noopener">Zalo</a>}
      <a className="btn btn--dark" href={igUrl(gender === "nu" ? site.instagram.women : site.instagram.men)} target="_blank" rel="noopener">
        Instagram @{gender === "nu" ? site.instagram.women : site.instagram.men}
      </a>
    </div>
  );
}
