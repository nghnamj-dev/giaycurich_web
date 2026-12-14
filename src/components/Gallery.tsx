"use client";
/** Ảnh giày: vuốt ngang để xem 7 ảnh, chạm để mở toàn màn hình và phóng to (pinch / double-tap). */
import { useRef, useState } from "react";
import Lightbox from "yet-another-react-lightbox";
import Zoom from "yet-another-react-lightbox/plugins/zoom";
import Counter from "yet-another-react-lightbox/plugins/counter";
import "yet-another-react-lightbox/styles.css";
import "yet-another-react-lightbox/plugins/counter.css";

export function Gallery({ images, alt, tapHint, dim = false }: { images: string[]; alt: string; tapHint: string; dim?: boolean }) {
  const [idx, setIdx] = useState(0);
  const [open, setOpen] = useState(false);
  const track = useRef<HTMLDivElement>(null);

  const go = (i: number) => {
    const el = track.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
  };
  const onScroll = () => {
    const el = track.current;
    if (el) setIdx(Math.round(el.scrollLeft / el.clientWidth));
  };

  return (
    <div className={`gallery ${dim ? "is-dim" : ""}`}>
      <div className="gallery__track" ref={track} onScroll={onScroll}>
        {images.map((src, i) => (
          <button key={src} className="gallery__slide" onClick={() => { setIdx(i); setOpen(true); }} aria-label={`${alt} ${i + 1}/${images.length}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={`${alt} ${i + 1}`} loading={i === 0 ? "eager" : "lazy"} width={800} height={800} />
          </button>
        ))}
      </div>
      <span className="gallery__count">{idx + 1}/{images.length} · {tapHint}</span>
      <div className="gallery__thumbs">
        {images.map((src, i) => (
          <button key={src} className={i === idx ? "is-on" : ""} onClick={() => go(i)} aria-label={`${i + 1}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt="" loading="lazy" width={120} height={120} />
          </button>
        ))}
      </div>
      <Lightbox
        open={open}
        close={() => setOpen(false)}
        index={idx}
        on={{ view: ({ index }) => { setIdx(index); go(index); } }}
        slides={images.map((src) => ({ src, width: 800, height: 800 }))}
        plugins={[Zoom, Counter]}
        zoom={{ maxZoomPixelRatio: 4, scrollToZoom: true }}
        controller={{ closeOnPullDown: true, closeOnBackdropClick: true }}
        styles={{ container: { backgroundColor: "rgba(20,24,20,.96)" } }}
      />
    </div>
  );
}
