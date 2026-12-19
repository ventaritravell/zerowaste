import { NextResponse, type NextRequest } from "next/server";
import { isAuthorized } from "@/lib/auth";

/** Kitchen screens need the passcode cookie; the dashboard and badge stay public. */
export async function proxy(request: NextRequest) {
  if (await isAuthorized(request)) return NextResponse.next();
  const url = new URL("/login", request.url);
  url.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/bin", "/orders", "/deliveries", "/whatsapp", "/telegram"],
};
