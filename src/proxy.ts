import { NextResponse, type NextRequest } from "next/server";

/** Đường link không có /vi hay /en thì tự chuyển: khách chọn tiếng Anh trước đó → /en, còn lại → /vi. */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (/^\/(vi|en)(\/|$)/.test(pathname)) return;
  const pref = request.cookies.get("lang")?.value;
  const accept = request.headers.get("accept-language") || "";
  const lang = pref === "en" || pref === "vi" ? pref : /^\s*vi/i.test(accept) || !/^\s*en/i.test(accept) ? "vi" : "en";
  request.nextUrl.pathname = `/${lang}${pathname === "/" ? "" : pathname}`;
  return NextResponse.redirect(request.nextUrl);
}

export const config = {
  // bỏ qua file tĩnh, ảnh, _next
  matcher: ["/((?!_next|api|admin|samples|brand|favicon.ico|robots.txt|sitemap.xml|.*\\.[a-z0-9]+$).*)"],
};
