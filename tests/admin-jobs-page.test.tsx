import { beforeEach, describe, expect, it, vi } from "vitest";

let email: string | null = null;
vi.mock("@/lib/auth", () => ({ auth: async () => (email ? { user: { id: "u1", email } } : null) }));
vi.mock("@/components/AdminSidebar", () => ({ AdminSidebar: () => null }));

beforeEach(() => {
  process.env.ADMIN_EMAIL = "boss@example.com";
});

describe("admin jobs page", () => {
  it("is for the admin only", async () => {
    const { default: Page } = await import("@/app/admin/jobs/page");
    email = "someone@example.com";
    await expect(Page()).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK|NEXT_NOT_FOUND/);
    email = null;
    await expect(Page()).rejects.toThrow(/NEXT_REDIRECT/);
  });
  it("renders for the admin", async () => {
    const { default: Page } = await import("@/app/admin/jobs/page");
    email = "boss@example.com";
    await expect(Page()).resolves.toBeTruthy();
    const pool = (await import("@/lib/db")).default;
    await pool.end();
  });
});
