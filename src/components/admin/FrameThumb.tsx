"use client";
/**
 * Ảnh đầu có khung của 1 bài chờ duyệt, bản nhỏ. Chỉ vẽ khi cuộn gần tới, vẽ xong bỏ ảnh gốc khỏi bộ nhớ
 * (danh sách có thể vài chục đôi, giữ hết ảnh gốc thì điện thoại hết bộ nhớ).
 */
import { useEffect, useRef, useState } from "react";
import { drawFrame, loadPhoto, prepare, type FrameDef, type FramePick, type FrameText } from "./frames";

const W = 720;

export function FrameThumb({ frame, photo, text, adj, label }: { frame: FrameDef; photo: string; text: FrameText; adj: Pick<FramePick, "pos" | "zoom">; label: string }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    const el = cv.current;
    if (!el || near) return;
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setNear(true); }, { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);

  const { name, size, cm, price, code } = text, { pos, zoom } = adj;
  useEffect(() => {
    if (!near) return;
    let live = true;
    const t = { name, size, cm, price, code };
    (async () => {
      const [art, bmp] = await Promise.all([prepare(frame, t), loadPhoto(photo)]);
      const out = cv.current;
      if (live && out) {
        const full = document.createElement("canvas");
        drawFrame(full, frame, art, bmp, t, { pos, zoom });
        out.width = W; out.height = Math.round((full.height * W) / full.width);
        const g = out.getContext("2d")!;
        g.imageSmoothingQuality = "high";
        g.drawImage(full, 0, 0, out.width, out.height);
        full.width = full.height = 0; // Safari trên iPhone chỉ trả bộ nhớ khi thu canvas về 0
        setErr("");
      }
      bmp.close();
    })().catch((e: Error) => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, [near, frame, photo, name, size, cm, price, code, pos, zoom]);

  return <>
    <canvas ref={cv} role="img" aria-label={label} />
    {err && <small className="adm-ig-err">{err}</small>}
  </>;
}
