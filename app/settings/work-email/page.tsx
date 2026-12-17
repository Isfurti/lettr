import type { Metadata } from "next";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { CardPage } from "@/components/AuthShell";
import { ConfirmWorkEmail } from "@/components/settings/ConfirmWorkEmail";

export const metadata: Metadata = {
  title: "Confirm work email | Lettr",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

/** The emailed link opens here. Nothing is verified by opening it: the button below does it, signed in as the same member. */
export default async function WorkEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  const session = await auth();
  if (!session?.user) {
    // Sign-in returns only to pages it knows, so the member signs in and opens the emailed link again. Nothing is verified meanwhile.
    return (
      <CardPage>
        <div className="text-center">
          <h1 className="font-brand font-extrabold text-3xl tracking-tight mb-2">
            Sign in first
          </h1>
          <p className="text-slate mb-6">
            Sign in to the Lettr account you are adding this work email to, then
            open the link from the email again.
          </p>
          <Link
            href="/login"
            className="inline-flex items-center justify-center w-full min-h-12 rounded-full bg-brand-blue text-white font-bold"
          >
            Log in
          </Link>
        </div>
      </CardPage>
    );
  }
  return (
    <CardPage>
      <ConfirmWorkEmail token={token ?? ""} />
    </CardPage>
  );
}
