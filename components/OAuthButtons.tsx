"use client";

import { useEffect, useState } from "react";
import { getProviders, signIn } from "next-auth/react";

/**
 * "Continue with Google / LinkedIn". Each button only shows when that sign-in
 * is actually set up on the server (see lib/auth.ts), so nobody lands on an
 * error page by tapping a provider that isn't configured.
 */
export function OAuthButtons({
  callbackUrl = "/home",
  placement = "below",
}: {
  callbackUrl?: string;
  /** "above": the buttons come first, then "or use your email" (the sign-up page). "below": a divider, then the buttons (sign-in). */
  placement?: "above" | "below";
}) {
  const [available, setAvailable] = useState<{ google: boolean; linkedin: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    getProviders()
      .then((p) => {
        if (!cancelled) setAvailable({ google: Boolean(p?.google), linkedin: Boolean(p?.linkedin) });
      })
      .catch(() => {
        if (!cancelled) setAvailable({ google: false, linkedin: false });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const above = placement === "above";
  // On the sign-up page the buttons sit above the form: keep their room while the providers load, so the form below doesn't jump.
  if (!available) return above ? <div className="min-h-[98px]" aria-hidden="true" /> : null;
  if (!available.google && !available.linkedin) return null;
  const both = available.google && available.linkedin;

  const divider = (
    <div className="relative my-6 text-center">
      <hr className="border-rule" />
      <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-white px-4 text-sm font-bold text-slate">
        {above ? "or use your email" : "Or continue with"}
      </span>
    </div>
  );

  return (
    <>
      {!above && divider}

      <div className={`grid gap-3 ${both && !above ? "grid-cols-2" : "grid-cols-1"}`}>
        {available.google && (
          <button
            type="button"
            onClick={() => signIn("google", { callbackUrl })}
            className="flex items-center justify-center gap-2.5 min-h-12 border border-rule rounded-full text-[15px] font-bold hover:border-ink transition-colors"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24">
              <path
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                fill="#4285F4"
              />
              <path
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                fill="#34A853"
              />
              <path
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
                fill="#FBBC05"
              />
              <path
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                fill="#EA4335"
              />
            </svg>
            {above ? "Continue with Google" : "Google"}
          </button>
        )}
        {available.linkedin && (
          <button
            type="button"
            onClick={() => signIn("linkedin", { callbackUrl })}
            className="flex items-center justify-center gap-2.5 min-h-12 border border-rule rounded-full text-[15px] font-bold hover:border-ink transition-colors"
          >
            <svg className="w-4 h-4" fill="#0077b5" viewBox="0 0 24 24">
              <path d="M4.98 3.5c0 1.381-1.11 2.5-2.48 2.5s-2.48-1.119-2.48-2.5c0-1.38 1.11-2.5 2.48-2.5s2.48 1.12 2.48 2.5zm.02 4.5h-5v16h5v-16zm7.982 0h-4.968v16h4.969v-8.399c0-4.67 6.029-5.052 6.029 0v8.399h4.989v-10.131c0-7.88-8.922-7.593-11.018-3.714v-2.155z" />
            </svg>
            {above ? "Continue with LinkedIn" : "LinkedIn"}
          </button>
        )}
      </div>
      {above && divider}
    </>
  );
}
