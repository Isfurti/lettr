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
 * they sign in and confirm on the job. Draws nothing for a member (their rows have their own buttons) and while the page is still
 * working out who is looking.
 */
export function VisitorRowIcons({
  slug,
  title,
  company,
}: {
  slug: string;
  title: string;
  company: string;
}) {
  const { status } = useSession();
  const [open, setOpen] = useState<PromptAction | null>(null);
  if (status !== "unauthenticated") return null;
  return (
    <>
      <button
        type="button"
        aria-label={`Save ${title}`}
        title="Save"
        onClick={() => setOpen("save")}
        className={icon}
      >
        <Bookmark className="w-4 h-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={`Hide ${title}`}
        title="Hide"
        onClick={() => setOpen("hide")}
        className={icon}
      >
        <EyeOff className="w-4 h-4" aria-hidden="true" />
      </button>
      {open && (
        <SignInPrompt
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
