import type { Metadata, Viewport } from "next";
import { Be_Vietnam_Pro } from "next/font/google";
import "../globals.css";
import "./admin.css";

const font = Be_Vietnam_Pro({ subsets: ["latin", "vietnamese"], weight: ["400", "500", "600", "700", "800"], display: "swap", variable: "--font" });

export const metadata: Metadata = {
  title: "Quản trị · Giày Cũ Rích",
  robots: { index: false, follow: false },
  // cài /admin thành app riêng trên máy tính và điện thoại
  manifest: "/admin.webmanifest",
  icons: { apple: "/brand/admin-apple-180.png" },
  appleWebApp: { capable: true, title: "GCR Quản trị", statusBarStyle: "default" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#F7F5EF" };

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" className={font.variable}>
      <body className="adm-body">{children}</body>
    </html>
  );
}
