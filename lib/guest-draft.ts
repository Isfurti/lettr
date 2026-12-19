import type { ResumeData } from "./types";

const DRAFT_KEY = "lettr_guest_draft";

export type GuestDraft = {
  data: ResumeData;
  template: string;
  /** Set when the user clicked an export button while still anonymous, so
   * we know to auto-trigger that export right after they finish signing up. */
  pendingExport?: "pdf" | "docx";
};

export function saveGuestDraft(draft: GuestDraft) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Storage can fail (private browsing, quota) - losing the draft is a
    // degraded experience, not a broken one, so we don't throw.
  }
}

export function loadGuestDraft(): GuestDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function clearGuestDraft() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(DRAFT_KEY);
  } catch {
    // no-op
  }
}

/** True when the draft has anything worth saving (not just an untouched blank form). */
export function guestDraftHasContent(draft: GuestDraft | null): draft is GuestDraft {
  if (!draft?.data) return false;
  const d = draft.data;
  return Boolean(
    d.contact?.fullName?.trim() ||
      d.contact?.email?.trim() ||
      d.summary?.trim() ||
      d.experience?.length ||
      d.education?.length ||
      d.skills?.length
  );
}

/**
 * Called right after a successful signup/login when a guest was mid-export
 * (or just wants to keep building with AI unlocked).
 * Creates the real, saved resume from their local draft, downloads the file
 * they originally asked for, then sends them to the real editor for it.
 * Returns true if it handled everything (caller should not also redirect).
 */
export async function completeGuestExport(navigate: (path: string) => void): Promise<boolean> {
  const draft = loadGuestDraft();
  if (!guestDraftHasContent(draft)) return false;

  const name = draft.data.contact?.fullName?.trim();
  const title = name ? `${name} — Resume` : "Untitled Resume";
  let createRes = await fetch("/api/resumes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, template: draft.template, data: draft.data }),
  });

  // If their chosen template isn't available on the plan they just signed
  // up with (a guest could explore any template, but Free only unlocks
  // 2), don't just fail and silently discard everything they wrote - retry
  // once with a guaranteed-free template so their actual content survives.
  // They can switch templates again from the real editor once they see
  // which ones need Premium.
  let effectiveTemplate = draft.template;
  if (createRes.status === 402) {
    effectiveTemplate = "classic";
    createRes = await fetch("/api/resumes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, template: effectiveTemplate, data: draft.data }),
    });
  }

  if (!createRes.ok) return false;
  const { id } = await createRes.json();

  // No export was pending (e.g. they signed up to unlock AI) - just move
  // their draft into the account and drop them back into the editor.
  if (!draft.pendingExport) {
    clearGuestDraft();
    navigate(`/builder/${id}`);
    return true;
  }

  const exportPath = draft.pendingExport === "docx" ? "/api/resumes/docx" : "/api/resumes/pdf";
  const exportRes = await fetch(exportPath, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ resume: draft.data, template: effectiveTemplate }),
  });

  if (exportRes.ok) {
    const blob = await exportRes.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const ext = draft.pendingExport === "docx" ? "docx" : "pdf";
    a.download = `${(draft.data.contact.fullName || "resume").replace(/\s+/g, "_")}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  }
  // If the export itself failed (e.g. free-tier limit edge case), we still
  // land them in the real editor with their saved resume rather than losing
  // their work - they can just click Export again from there.

  clearGuestDraft();
  navigate(`/builder/${id}`);
  return true;
}
