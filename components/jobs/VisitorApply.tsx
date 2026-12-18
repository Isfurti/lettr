"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { SignInPrompt } from "@/components/jobs/SignInPrompt";

/**
 * Apply (or View) on a job. It is a real link to the employer's page, so it works without scripts and search engines see it.
 * For a visitor who is not signed in, the tap opens the sign-in prompt instead. A member (or a page still working out who is looking)
 * goes straight to the employer. Because the employer's address is public in the page, this is a prompt, not a lock.
 */
export function VisitorApply({
  href,
  label,
  ariaLabel,
  className,
  slug,
  title,
  company,
}: {
  href: string;
  label: string;
  ariaLabel?: string;
  className: string;
  slug: string;
  title: string;
  company: string;
}) {
  const { status } = useSession();
  const [open, setOpen] = useState(false);
  return (
    <>
      <a
        href={href}
        target="_blank"
        rel="nofollow noopener noreferrer"
        aria-label={ariaLabel}
        className={className}
        onClick={(e) => {
          if (status === "unauthenticated") {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {label}
      </a>
      {open && (
        <SignInPrompt
          action="apply"
          slug={slug}
          title={title}
          company={company}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
