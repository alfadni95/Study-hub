import { NextResponse, type NextRequest } from "next/server";

// First gate only: visitors without a session cookie never reach a page.
// The real check (valid session, active user, role) happens on the server in every page,
// action and route handler through src/lib/auth.ts. API routes are excluded here because
// they authenticate themselves and uploads must not be buffered by the proxy.
const PUBLIC = [/^\/login$/, /^\/invite\/[^/]+$/];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (PUBLIC.some((p) => p.test(pathname))) return NextResponse.next();
  if (!request.cookies.get("sh_session")) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api/|_next/|favicon.ico|icons/|pdfjs/|manifest.webmanifest|sw.js|offline.html).*)"],
};
