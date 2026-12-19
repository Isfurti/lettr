import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { sendEmail } from "@/lib/email";

beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const answer = (status: number) => vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status })));

describe("sendEmail says whether a failed send is worth trying again", () => {
  it.each([500, 502, 429, 408, 401, 403])("%i is retryable", async (status) => {
    answer(status);
    const r = await sendEmail({ to: "a@example.com", subject: "s", text: "t" });
    expect(r).toMatchObject({ sent: false, retryable: true });
  });
  it.each([400, 422])("%i is permanent", async (status) => {
    answer(status);
    expect(await sendEmail({ to: "a@example.com", subject: "s", text: "t" })).toMatchObject({ sent: false, retryable: false });
  });
  it("no API key is permanent", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    expect(await sendEmail({ to: "a@example.com", subject: "s", text: "t" })).toMatchObject({ sent: false, retryable: false });
  });
  it("a network error is retryable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("socket"); }));
    expect(await sendEmail({ to: "a@example.com", subject: "s", text: "t" })).toMatchObject({ sent: false, retryable: true });
  });
});
