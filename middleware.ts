import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth";

/**
 * Route map:
 *   /          public marketing site
 *   /pay       public customer payment page (QR target)
 *   /login     staff sign-in
 *   /staff/*   attendant + cashier (CASHIER and ADMIN)
 *   /admin/*   owner only (ADMIN)
 */

const STAFF_PREFIX = "/staff";
const ADMIN_PREFIX = "/admin";

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const session = token ? await verifySession(token) : null;

  const isStaffRoute = pathname.startsWith(STAFF_PREFIX);
  const isAdminRoute = pathname.startsWith(ADMIN_PREFIX);

  // Signed-in staff shouldn't sit on the login page
  if (pathname === "/login" && session) {
    const home = session.role === "ADMIN" ? ADMIN_PREFIX : STAFF_PREFIX;
    return NextResponse.redirect(new URL(home, request.url));
  }

  if (!isStaffRoute && !isAdminRoute) {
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
    return NextResponse.redirect(new URL(STAFF_PREFIX, request.url));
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