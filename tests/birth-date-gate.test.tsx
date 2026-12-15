import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

let status = "authenticated";
let path = "/dashboard";
vi.mock("next-auth/react", () => ({ useSession: () => ({ status }), signOut: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => path }));

import { BirthDateGate } from "@/components/BirthDateGate";

describe("BirthDateGate", () => {
  // The question only appears after the server says it is needed, which happens after the page loads.
  // So the first render is empty in every state: public pages stay cached and show nothing to visitors.
  it("renders nothing before the server has answered, signed in or not", () => {
    for (const s of ["authenticated", "unauthenticated", "loading"]) {
      status = s;
      expect(renderToStaticMarkup(<BirthDateGate />)).toBe("");
    }
  });

  it("renders nothing on the pages a member can always read", () => {
    status = "authenticated";
    for (const p of ["/privacy", "/terms", "/support", "/refund-policy", "/delivery-policy"]) {
      path = p;
      expect(renderToStaticMarkup(<BirthDateGate />)).toBe("");
    }
  });
});
