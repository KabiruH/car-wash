// middleware.ts

import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth";

/**
 * Route map:
 *   /                public marketing site  (app/page.tsx)
 *   /pay             public customer payment page (QR target)
 *   /receipt/*       public customer receipt
 *   /login           staff sign-in
 *   /queue           attendant + cashier
 *   /transactions    attendant + cashier
 *   /vehicles        attendant + cashier
 *   /admin/*         owner only
 *
 * The (open) / (closed) route groups don't appear in URLs, so this
 * list is the only place that knows which paths need a session.
 * Add a page under (closed) and it must be added here too.
 */

const CLOSED_PREFIXES = [
  "/queue",
  "/transactions",
  "/vehicles",
  "/admin",
  "/services",
  "/reports",
  "/staff",
  "/settings",
];
const ADMIN_PREFIXES = [
  "/admin",
  "/services",
  "/reports",
  "/staff",
  "/settings",
];
/** Matches the prefix itself or anything beneath it, not /admins. */
function matches(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const session = token ? await verifySession(token) : null;

  const isClosed = CLOSED_PREFIXES.some((prefix) => matches(pathname, prefix));
  const isAdminRoute = ADMIN_PREFIXES.some((prefix) => matches(pathname, prefix));

  // Signed-in staff shouldn't sit on the login page
  if (pathname === "/login" && session) {
    const home = session.role === "ADMIN" ? "/admin" : "/queue";
    return NextResponse.redirect(new URL(home, request.url));
  }

  if (!isClosed) {
    return NextResponse.next();
  }

  if (!session) {
    const login = new URL("/login", request.url);
    // Come back here after signing in
    login.searchParams.set("next", `${pathname}${search}`);
    const response = NextResponse.redirect(login);
    // Clear a stale/expired cookie so the next request isn't ambiguous
    if (token) response.cookies.delete(SESSION_COOKIE);
    return response;
  }

  // Owner-only areas: reports, pricing, user management
  if (isAdminRoute && session.role !== "ADMIN") {
    return NextResponse.redirect(new URL("/queue", request.url));
  }

  // Pass identity downstream so server components can skip re-verifying
  const headers = new Headers(request.headers);
  headers.set("x-user-id", session.userId);
  headers.set("x-user-role", session.role);

  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: [
    /*
     * Everything except static assets and API routes.
     * API routes do their own auth — middleware redirects would
     * turn a 401 into a confusing HTML response.
     */
    "/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)",
  ],
};