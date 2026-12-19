import { describe, it, expect, vi, beforeEach } from "vitest";

const state: { user: unknown; resumes: { id: string }[] } = {
  user: { id: "u1" },
  resumes: [],
};
const redirect = vi.fn((to: string) => {
  throw new Error(`REDIRECT ${to}`);
});
vi.mock("next/navigation", () => ({
  redirect: (to: string) => redirect(to),
  useRouter: () => ({ replace: vi.fn() }),
}));
vi.mock("@/lib/auth", () => ({
  auth: async () => (state.user ? { user: state.user } : null),
}));
vi.mock("@/lib/db", () => ({ listResumesForUser: async () => state.resumes }));
vi.mock("@/components/GuestResumeEditor", () => ({
  GuestResumeEditor: () => null,
}));

import NewResumeEntryPage from "@/app/builder/new/page";

const open = (sp: { template?: string; tab?: string }) =>
  NewResumeEntryPage({ searchParams: Promise.resolve(sp) });

describe("/builder/new?tab=: how the Services menu opens a tab", () => {
  beforeEach(() => {
    state.user = { id: "u1" };
    state.resumes = [];
    redirect.mockClear();
  });

  it("a member with a resume goes to it, on that tab", async () => {
    state.resumes = [{ id: "r1" }];
    await expect(open({ tab: "tailor" })).rejects.toThrow(
      "REDIRECT /builder/r1?tab=tailor",
    );
  });

  it("a member with no resume has one started, and the tab is handed on to the page that opens it", async () => {
    const el = (await open({ tab: "cover-letter" })) as {
      props: { tab?: string };
    };
    expect(el.props.tab).toBe("cover-letter");
  });

  it("a tab name that is not plain letters is dropped", async () => {
    const el = (await open({ tab: "../x?y" })) as { props: { tab?: string } };
    expect(el.props.tab).toBeUndefined();
  });
});
