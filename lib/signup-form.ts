import { z } from "zod";

/**
 * The sign-up rules, written once so the form and the server give the same answer and the same words.
 * No database code in here: the sign-up page is a client component and imports it.
 */
export type SignupField = "name" | "email" | "password" | "age";
export type SignupInput = {
  name: string;
  email: string;
  password: string;
  ageConfirmed: boolean;
};
export type SignupErrors = Partial<Record<SignupField, string>>;

export const SIGNUP_MESSAGES = {
  name: "Enter your full name.",
  email: "Enter a full email address, like name@example.com.",
  passwordMissing: "Choose a password.",
  passwordShort: "Use at least 8 characters.",
  passwordLong: "Use at most 200 characters.",
  age: "Tick this box to continue.",
  existsShort: "You already have an account with this email.",
  exists:
    "You already have an account with this email. Sign in instead, or reset your password.",
} as const;

const EMAIL = z.string().email();

/** Every field that is wrong, with its message. Empty object when the form is fine. */
export function validateSignup(input: Partial<SignupInput>): SignupErrors {
  return parseSignup(input).errors;
}

export type SignupParse = {
  errors: SignupErrors;
  data: { name: string; email: string; password: string } | null;
};

/** The one check, for the form and the server: the errors, and (only when there are none) the cleaned values to save. */
export function parseSignup(input: Partial<SignupInput>): SignupParse {
  const errors: SignupErrors = {};
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 120) errors.name = SIGNUP_MESSAGES.name;

  const email = typeof input.email === "string" ? input.email.trim() : "";
  if (!EMAIL.safeParse(email).success) errors.email = SIGNUP_MESSAGES.email;

  const password = typeof input.password === "string" ? input.password : "";
  if (!password) errors.password = SIGNUP_MESSAGES.passwordMissing;
  else if (password.length < 8) errors.password = SIGNUP_MESSAGES.passwordShort;
  else if (password.length > 200)
    errors.password = SIGNUP_MESSAGES.passwordLong;

  if (input.ageConfirmed !== true) errors.age = SIGNUP_MESSAGES.age;
  if (Object.keys(errors).length > 0) return { errors, data: null };
  return { errors, data: { name, email: email.toLowerCase(), password } };
}

/** "Fix the 3 things marked below." for the line above the form. Null when nothing is wrong. */
export function errorSummary(errors: SignupErrors): string | null {
  const n = Object.keys(errors).length;
  if (n === 0) return null;
  return `Fix the ${n} ${n === 1 ? "thing" : "things"} marked below.`;
}
