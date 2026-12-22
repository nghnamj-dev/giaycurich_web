"use client";
/** Vẽ khung + ảnh giày lên màn hình, giống hệt ảnh sẽ đăng. */
import { useEffect, useRef, useState } from "react";
import { drawFrame, loadPhoto, prepare, type FrameDef, type FramePick, type FrameText } from "./frames";

export function FramePreview({ frame, photo, text, adj, label }: { frame: FrameDef; photo?: string; text: FrameText; adj: Pick<FramePick, "pos" | "zoom">; label: string }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const [pic, setPic] = useState<{ url: string; bmp: ImageBitmap } | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!photo) return;
    let live = true, bmp: ImageBitmap | undefined;
    loadPhoto(photo).then((b) => { bmp = b; if (live) { setErr(""); setPic({ url: photo, bmp: b }); } else b.close(); }).catch((e: Error) => { if (live) setErr(e.message); });
    return () => { live = false; bmp?.close(); };
  }, [photo]);

  const { name, size, cm, price, code } = text, { pos, zoom } = adj;
  useEffect(() => {
    let live = true;
    const t = { name, size, cm, price, code };
    const bmp = pic && pic.url === photo ? pic.bmp : null;
    prepare(frame, t).then((art) => { if (live && cv.current) drawFrame(cv.current, frame, art, bmp, t, { pos, zoom }); })
      .catch((e: Error) => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, [frame, photo, pic, name, size, cm, price, code, pos, zoom]);

  return <>
    <canvas ref={cv} role="img" aria-label={label} />
    {err && <p className="adm-ig-err">{err}</p>}
  </>;
}
