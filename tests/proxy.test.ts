import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import { proxy, hasSessionCookie, config } from "@/proxy";

function req(cookie?: string) {
  return new NextRequest("https://getlettr.com/", { headers: cookie ? { cookie } : {} });
}

describe("proxy: signed-in members skip the public front page", () => {
  it("sends a member with a session cookie to /home", () => {
    for (const c of ["authjs.session-token=abc", "__Secure-authjs.session-token=abc", "authjs.session-token.0=a; authjs.session-token.1=b"]) {
      const res = proxy(req(c));
      expect(res.status).toBe(307);
      expect(new URL(res.headers.get("location")!).pathname).toBe("/home");
    }
  });
  it("leaves visitors alone, including ones with only other cookies", () => {
    for (const c of [undefined, "theme=dark", "authjs.csrf-token=x; authjs.callback-url=y"]) {
      const res = proxy(req(c));
      expect(res.headers.get("location")).toBeNull();
      expect(res.headers.get("x-middleware-next")).toBe("1");
    }
  });
  it("only looks at the front page", () => {
    expect(config.matcher).toBe("/");
    expect(hasSessionCookie(["xauthjs.session-token"])).toBe(false);
  });
});
