import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";

/**
 * Route protection (first line of defence only – every server action and API
 * route re-checks the session and role from the database).
 */
export default auth((req) => {
  const { pathname, search } = req.nextUrl;
  const user = req.auth?.user;
  const isLogin = pathname === "/login";

  if (!user && !isLogin) {
    const url = new URL("/login", req.nextUrl);
    if (pathname !== "/") url.searchParams.set("callbackUrl", pathname + search);
    return NextResponse.redirect(url);
  }
  if (user && isLogin) return NextResponse.redirect(new URL("/", req.nextUrl));
  if (pathname.startsWith("/admin") && user?.role !== "ADMIN") {
    return NextResponse.redirect(new URL("/", req.nextUrl));
  }
  return NextResponse.next();
});

export const config = {
  // Skip API routes (they authenticate themselves), static files and PWA assets.
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|icons|manifest.webmanifest|sw.js|offline|robots.txt).*)",
  ],
};
