import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Signed-in members who open the front page go straight to their Home (the page in the member design).
 * Visitors keep getting the public front page, which stays a cached static page.
 *
 * It only looks for the sign-in cookie (Auth.js splits a long one into `.0`, `.1`, ...). It does not check the
 * cookie is still valid: /home does that, and sends an expired session to the sign-in page.
 */
const SESSION_COOKIE = /(^|\.)(__Secure-)?authjs\.session-token(\.\d+)?$/;

export function hasSessionCookie(names: string[]): boolean {
  return names.some((n) => SESSION_COOKIE.test(n));
}

export function proxy(request: NextRequest) {
  if (hasSessionCookie(request.cookies.getAll().map((c) => c.name))) {
    return NextResponse.redirect(new URL("/home", request.url));
  }
  return NextResponse.next();
}

export const config = { matcher: "/" };
