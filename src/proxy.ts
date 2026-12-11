import { NextRequest, NextResponse } from "next/server";
import {
  isValidAgentBearer,
  SESSION_COOKIE_NAME,
  verifySessionJwt,
} from "./lib/auth/session";

const PUBLIC_PATHS = new Set(["/login", "/api/health"]);

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon.ico") ||
    pathname.startsWith("/api/auth/") ||
    PUBLIC_PATHS.has(pathname)
  ) {
    return NextResponse.next();
  }

  if (
    pathname.startsWith("/api/") &&
    !pathname.startsWith("/api/users") &&
    !pathname.startsWith("/api/servers") &&
    isValidAgentBearer(request.headers.get("authorization"))
  ) {
    return NextResponse.next();
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const claims = token ? await verifySessionJwt(token) : null;

  if (!claims) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
