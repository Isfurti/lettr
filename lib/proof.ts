/**
 * The proof line on the homepage. Only real figures, and only once they are
 * big enough to be worth saying. Below a threshold a figure is left out, so
 * the page never shows a thin number or an invented one.
 */
export const PROOF_MIN_RESUMES = 100;
export const PROOF_MIN_REVIEWS = 5;

export type Proof = {
  /** "500+" style text, rounded down. */
  resumes: string | null;
  /** Average of the publicly shown reviews, rounded down to one decimal. */
  rating: { avg: string; total: number } | null;
};

/** Rounds down to a friendly floor: 137 -> "100+", 1,260 -> "1,200+", 12,400 -> "12,000+". */
export function floorLabel(n: number): string {
  const step = n >= 10000 ? 1000 : n >= 1000 ? 100 : n >= 500 ? 100 : 50;
  return `${(Math.floor(n / step) * step).toLocaleString("en-IN")}+`;
}

export function buildProof(resumeCount: number, reviews: { total: number; avgRating: number }): Proof {
  return {
    resumes: resumeCount >= PROOF_MIN_RESUMES ? floorLabel(resumeCount) : null,
    rating: reviews.total >= PROOF_MIN_REVIEWS ? { avg: (Math.floor(reviews.avgRating * 10 + 1e-9) / 10).toFixed(1), total: reviews.total } : null,
  };
}
