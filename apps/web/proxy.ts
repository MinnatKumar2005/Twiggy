import { NextResponse, type NextRequest } from "next/server";

// Fast guest redirect before rendering. Presence never authorizes data access:
// layouts and private APIs still validate the actual database session.
export function proxy(request: NextRequest) {
  const name =
    process.env.NODE_ENV === "production"
      ? "__Host-twiggy_session"
      : "twiggy_session";
  if (!request.cookies.get(name)?.value) {
    const response = NextResponse.redirect(new URL("/login", request.url));
    response.headers.set("Cache-Control", "no-store");
    return response;
  }
  return NextResponse.next();
}
export const config = {
  matcher: [
    "/dashboard/:path*",
    "/cart/:path*",
    "/orders/:path*",
    "/profile/:path*",
    "/admin/:path*",
  ],
};
