"use client";

import { afterSignIn } from "@/lib/after-sign-in";
import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import Link from "next/link";
import { AuthShell } from "@/components/AuthShell";
import { OAuthButtons } from "@/components/OAuthButtons";
import { completeGuestExport } from "@/lib/guest-draft";
import { PasswordInput } from "@/components/PasswordInput";
import { trackSignUp } from "@/lib/analytics";
import { errorSummary, validateSignup, SIGNUP_MESSAGES, type SignupErrors, type SignupField } from "@/lib/signup-form";

function SignupForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [errors, setErrors] = useState<SignupErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // The count in the summary is fixed at each try; it does not change while the person types, so a screen reader is not interrupted.
  const [summary, setSummary] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const summaryRef = useRef<HTMLDivElement>(null);

  function showErrors(next: SignupErrors) {
    setErrors(next);
    setSummary(errorSummary(next));
    setAttempt((n) => n + 1);
  }

  // After the errors are drawn, move to the summary: a screen reader says what is wrong, and a phone shows it above the keyboard.
  useEffect(() => {
    if (attempt > 0) summaryRef.current?.focus();
  }, [attempt]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const found = validateSignup({ name, email, password, ageConfirmed });
    if (Object.keys(found).length > 0) {
      showErrors(found);
      return;
    }
    setErrors({});
    setSummary(null);
    setLoading(true);

    let res: Response;
    try {
      res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), email: email.trim(), password, ageConfirmed }),
      });
    } catch {
      setFormError("Couldn't reach the server. Check your connection and try again.");
      setLoading(false);
      return;
    }

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const fields = (body.fields ?? {}) as SignupErrors;
      if (res.status === 409) {
        showErrors({ email: fields.email ?? SIGNUP_MESSAGES.exists });
      } else if (res.status === 400 && Object.keys(fields).length > 0) {
        showErrors(fields);
      } else {
        setFormError(body.error ?? "Something went wrong. Please try again.");
      }
      setLoading(false);
      return;
    }

    trackSignUp("email");

    const signInResult = await signIn("credentials", { email: email.trim(), password, redirect: false }).catch(() => undefined);

    if (!signInResult || signInResult.error) {
      setLoading(false);
      router.push(searchParams.get("continue") ? `/login?continue=${encodeURIComponent(searchParams.get("continue")!)}` : "/login");
      return;
    }

    // If they were mid-export as a guest, finish that instead of just
    // dropping them on the dashboard - this is the whole point of letting
    // people build before signing up.
    if (searchParams.get("continue") === "export" || searchParams.get("continue") === "builder") {
      const handled = await completeGuestExport((path) => router.push(path));
      setLoading(false);
      if (handled) return;
    }

    setLoading(false);
    router.push(afterSignIn(searchParams.get("continue")));
  }

  // Clearing a message as soon as the person fixes that field.
  function clear(field: SignupField) {
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
  }

  const loginHref = searchParams.get("continue") ? `/login?continue=${encodeURIComponent(searchParams.get("continue")!)}` : "/login";

  return (
    <>
      <OAuthButtons placement="above" callbackUrl={afterSignIn(searchParams.get("continue"))} />

      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <div ref={summaryRef} tabIndex={-1} className="rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue">
          {summary && Object.values(errors).some(Boolean) && (
            <p className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-red-700">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <path d="M12 8v5M12 16.5v.01" />
              </svg>
              {summary}
            </p>
          )}
          {formError && (
            <p role="alert" className="text-sm font-bold text-red-700">
              {formError}
            </p>
          )}
        </div>

        <Field
          id="signup-name"
          label="Full name"
          value={name}
          onChange={(v) => {
            setName(v);
            clear("name");
          }}
          autoComplete="name"
          error={errors.name}
        />
        <Field
          id="signup-email"
          label="Email"
          type="email"
          value={email}
          onChange={(v) => {
            setEmail(v);
            clear("email");
          }}
          autoComplete="email"
          error={errors.email}
          extra={
            errors.email === SIGNUP_MESSAGES.exists ? (
              <>
                {" "}
                <Link href={loginHref} className="underline">
                  Sign in
                </Link>{" "}
                or{" "}
                <Link href="/forgot-password" className="underline">
                  reset your password
                </Link>
                .
              </>
            ) : undefined
          }
        />
        <Field
          id="signup-password"
          label="Password"
          type="password"
          value={password}
          onChange={(v) => {
            setPassword(v);
            clear("password");
          }}
          autoComplete="new-password"
          hint="At least 8 characters"
          error={errors.password}
        />

        <div>
          <label className="flex items-start gap-3 cursor-pointer min-h-11">
            <input
              type="checkbox"
              checked={ageConfirmed}
              onChange={(e) => {
                setAgeConfirmed(e.target.checked);
                if (e.target.checked) clear("age");
              }}
              aria-invalid={errors.age ? true : undefined}
              aria-describedby={errors.age ? "signup-age-error" : undefined}
              className="mt-0.5 h-5 w-5 shrink-0 accent-brand-blue"
            />
            <span className="text-sm text-ink">
              I am 16 or older. If you are 16 or 17, your profile stays hidden from other members until you turn 18.
            </span>
          </label>
          {errors.age && (
            <p id="signup-age-error" className="mt-1 text-sm font-bold text-red-700">
              {errors.age}
            </p>
          )}
        </div>

        <p className="rounded-xl bg-cream px-4 py-3 text-sm text-ink-soft">
          You can share a profile page with other Lettr members. Nothing is shared unless you make one.
        </p>

        <button
          type="submit"
          disabled={loading}
          className="w-full min-h-12 rounded-full bg-brand-blue text-white font-bold disabled:opacity-60"
        >
          {loading ? "Creating account…" : "Create account"}
        </button>

        <p className="text-sm text-slate text-center">
          By joining you agree to the{" "}
          <Link href="/terms" className="font-bold text-brand-blue hover:underline">
            Terms of service
          </Link>{" "}
          and{" "}
          <Link href="/privacy" className="font-bold text-brand-blue hover:underline">
            Privacy policy
          </Link>
          .
        </p>
      </form>

      <p className="text-slate mt-8 text-center">
        Already a member?{" "}
        <Link href={loginHref} className="font-bold text-brand-blue hover:underline">
          Sign in
        </Link>
      </p>
    </>
  );
}

export default function SignupPage() {
  return (
    <AuthShell title="Join Lettr free" subtitle="Jobs, a resume that fits each one, and a tracker that keeps every application in order.">
      <Suspense fallback={<p className="text-slate">Loading…</p>}>
        <SignupForm />
      </Suspense>
    </AuthShell>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  type = "text",
  hint,
  autoComplete,
  error,
  extra,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  hint?: string;
  autoComplete?: string;
  error?: string;
  /** Links placed after the error text. */
  extra?: React.ReactNode;
}) {
  const errId = `${id}-error`;
  const hintId = `${id}-hint`;
  const describedBy = [error ? errId : null, hint && !error ? hintId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <label htmlFor={id} className="text-sm font-bold text-slate">
        {label}
      </label>
      {type === "password" ? (
        <PasswordInput id={id} invalid={Boolean(error)} describedBy={describedBy} autoComplete={autoComplete} value={value} onChange={onChange} />
      ) : (
        <input
          id={id}
          type={type}
          autoComplete={autoComplete}
          value={value}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)}
          className={`field-input mt-1.5${error ? " field-input-error" : ""}`}
        />
      )}
      {error ? (
        <span id={errId} className="block mt-1 text-sm font-bold text-red-700">
          {extra ? SIGNUP_MESSAGES.existsShort : error}
          {extra}
        </span>
      ) : (
        hint && (
          <span id={hintId} className="block mt-1 text-sm text-slate">
            {hint}
          </span>
        )
      )}
    </div>
  );
}
