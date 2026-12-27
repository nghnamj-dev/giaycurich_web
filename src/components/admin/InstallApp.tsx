"use client";
/** Nút "Tải app": cài trang quản trị thành app có biểu tượng riêng. Chỉ hiện khi trình duyệt cho cài (Chrome, Edge) và máy chưa cài. */
import { useEffect, useState } from "react";

type InstallEvent = Event & { prompt: () => Promise<unknown> };

export function InstallApp() {
  const [ask, setAsk] = useState<InstallEvent | null>(null);
  useEffect(() => {
    const offer = (e: Event) => { e.preventDefault(); setAsk(e as InstallEvent); };
    const done = () => setAsk(null);
    window.addEventListener("beforeinstallprompt", offer);
    window.addEventListener("appinstalled", done);
    return () => { window.removeEventListener("beforeinstallprompt", offer); window.removeEventListener("appinstalled", done); };
  }, []);
  if (!ask) return null;
  // mỗi lời mời của trình duyệt chỉ dùng được một lần
  return <button className="adm-link" onClick={() => { ask.prompt(); setAsk(null); }}>⬇ Tải app về máy</button>;
}
