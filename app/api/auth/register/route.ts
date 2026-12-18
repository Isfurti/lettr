import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { randomUUID, randomBytes } from "node:crypto";
import { createUser, getUserByEmail, setEmailVerificationToken } from "@/lib/db";
import { sendVerificationEmail } from "@/lib/email";
import { getCountryFromHeaders, getTierForCountry } from "@/lib/pricing-region";
import { anonymousClientKey } from "@/lib/client-key";
import { checkAndRecordRateLimit } from "@/lib/rate-limit";
import { parseSignup, SIGNUP_MESSAGES, type SignupInput } from "@/lib/signup-form";

export async function POST(req: Request) {
  // Stops scripted mass sign-ups. Generous enough for a college or office
  // where many people share one internet address.
  const rate = await checkAndRecordRateLimit(anonymousClientKey(req.headers), "register", 20, 60);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many sign-ups from this network. Please try again in a little while." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  const body = await req.json().catch(() => null);
  // The same check the form runs, so a script gets the same field-by-field answer the page shows. The date of birth itself is asked once
  // after sign-in (BirthDateGate), which removes anyone under 16; "I am 16 or older" must be exactly true here.
  const { errors, data } = parseSignup((body && typeof body === "object" ? body : {}) as Partial<SignupInput>);
  if (!data) {
    return NextResponse.json({ error: "Invalid input", fields: errors }, { status: 400 });
  }

  const { name, email, password } = data;
  const normalizedEmail = email;

  if (await getUserByEmail(normalizedEmail)) {
    return NextResponse.json(
      { error: "An account with that email already exists", fields: { email: SIGNUP_MESSAGES.exists } },
      { status: 409 }
    );
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const id = randomUUID();

  // Captured once, at signup, rather than re-detected on every future
  // request - this gives the user a stable price they can plan around
  // instead of one that shifts if they later browse from a different
  // location or a VPN. Only works on Vercel (or another host that sets
  // this header); elsewhere it's null and they land in the default "full"
  // tier via getTierForCountry's fallback.
  const countryCode = getCountryFromHeaders(req.headers);
  const pricingTier = getTierForCountry(countryCode);

  // If no email service is configured, we can't send a verification link at
  // all - blocking signups on an email we're incapable of sending would be
  // worse than not verifying. Auto-verify in that case instead.
  const emailServiceConfigured = Boolean(process.env.RESEND_API_KEY);
  await createUser({
    id,
    email: normalizedEmail,
    passwordHash,
    name,
    emailVerified: !emailServiceConfigured,
    countryCode: countryCode ?? undefined,
    pricingTier,
  });

  let verificationEmailSent = false;
  if (emailServiceConfigured) {
    const token = randomBytes(32).toString("hex");
    const expiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await setEmailVerificationToken(id, token, expiry);
    const result = await sendVerificationEmail(normalizedEmail, token);
    verificationEmailSent = result.sent;
  }

  return NextResponse.json({ id, email: normalizedEmail, name, verificationEmailSent }, { status: 201 });
}
