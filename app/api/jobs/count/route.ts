import { NextResponse } from "next/server";
import { countJobs, parseFilters } from "@/lib/jobs-search";
import { anonymousClientKey } from "@/lib/client-key";
import { checkAndRecordRateLimit } from "@/lib/rate-limit";

/**
 * How many jobs a set of filters finds, for the "Show N jobs" button on the phone filter sheet. Public, like the search page
 * itself: it gives a number and nothing about any member. The filters are read exactly as the Search page reads them, so the
 * number is the one the page will show. A busy tap rate is the person changing choices, so the limit is generous, and the
 * answer is cached for a minute because the same filters give the same number to everyone.
 */
export async function GET(req: Request) {
  const limit = await checkAndRecordRateLimit(
    anonymousClientKey(req.headers),
    "jobs-count",
    240,
    5,
  ).catch(() => ({ allowed: true as const }));
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many requests." },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfterSeconds) },
      },
    );
  }
  const url = new URL(req.url);
  const raw: Record<string, string> = {};
  url.searchParams.forEach((v, k) => {
    if (!(k in raw)) raw[k] = v;
  });
  try {
    const count = await countJobs(parseFilters(raw));
    return NextResponse.json(
      { count },
      {
        headers: {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
        },
      },
    );
  } catch {
    return NextResponse.json(
      { error: "Could not count jobs." },
      { status: 500 },
    );
  }
}
