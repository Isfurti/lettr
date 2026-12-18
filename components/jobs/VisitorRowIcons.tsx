"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { Bookmark, EyeOff } from "lucide-react";
import { SignInPrompt } from "@/components/jobs/SignInPrompt";
import type { PromptAction } from "@/lib/sign-in-prompt";

const icon =
  "inline-flex h-11 w-11 md:h-9 md:w-9 items-center justify-center rounded-full border border-[#c9c2b0] hover:bg-sand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue";

/**
 * Save and Hide on a job row for someone who is not signed in. Each opens the sign-in prompt; nothing is saved or hidden until
 * they sign in and confirm on the job. Draws nothing for a member (their rows have their own buttons).
 */
export function VisitorRowIcons({
  slug,
  title,
  company,
  serverSignedIn,
}: {
  slug: string;
  title: string;
  company: string;
  /** What the search page already knows from the session. */
  serverSignedIn: boolean;
}) {
  const { status } = useSession();
  const [open, setOpen] = useState<PromptAction | null>(null);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  // The server already knows who is looking (the search page reads the session), so the icons are in the first paint and the row does not jump.
  if (serverSignedIn || status === "authenticated") return null;
  return (
    <>
      <button
        type="button"
        aria-label={`Save ${title}`}
        title="Save"
        onClick={(e) => {
          setOpener(e.currentTarget);
          setOpen("save");
        }}
        className={icon}
      >
        <Bookmark className="w-4 h-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={`Hide ${title}`}
        title="Hide"
        onClick={(e) => {
          setOpener(e.currentTarget);
          setOpen("hide");
        }}
        className={icon}
      >
        <EyeOff className="w-4 h-4" aria-hidden="true" />
      </button>
      {open && (
        <SignInPrompt
          returnTo={opener}
          action={open}
          slug={slug}
          title={title}
          company={company}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}
