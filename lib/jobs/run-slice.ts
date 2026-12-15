import { createHash } from "node:crypto";
import { lastRunTimes } from "../jobs-db";
import type { JsonGetter } from "./http";
import { ingestFeed } from "./ingest";
import { PROVIDERS, sourceKey } from "./sources";
import type { Board, IngestSummary } from "./types";

/** Several scheduled calls share the companies, because one call has a time limit. */
export const INGEST_SLICES = 6;

/** Stable: a board stays in the same slice when other boards are added or removed. */
export function sliceOf(source: string, slices = INGEST_SLICES): number {
  return createHash("sha1").update(source).digest().readUInt32BE(0) % slices;
}

export function boardsForSlice(boards: Board[], slice: number, slices = INGEST_SLICES): Board[] {
  return boards.filter((b) => sliceOf(sourceKey(b), slices) === slice);
}

export type SliceResult = {
  results: IngestSummary[];
  /** Boards not started because the time budget ran out; they go first on the next run. */
  skipped: string[];
  elapsedMs: number;
};

/**
 * Runs the boards of one slice. Boards that ran longest ago (or never) go first, so a slice that
 * runs out of time never starves the same boards. Stops starting new boards once `budgetMs` is used.
 * A provider that is switched off (no key) is left out.
 */
export async function runSlice(opts: {
  boards: Board[];
  get: JsonGetter;
  budgetMs: number;
  concurrency?: number;
  clock?: () => number;
  ingest?: typeof ingestFeed;
}): Promise<SliceResult> {
  const clock = opts.clock ?? Date.now;
  const ingest = opts.ingest ?? ingestFeed;
  const started = clock();
  const boards = opts.boards.filter((b) => PROVIDERS[b.provider]?.enabled());
  const last = await lastRunTimes(boards.map(sourceKey));
  const queue = [...boards].sort(
    (a, b) => (last.get(sourceKey(a))?.getTime() ?? 0) - (last.get(sourceKey(b))?.getTime() ?? 0)
  );

  const results: IngestSummary[] = [];
  const skipped: string[] = [];
  const worker = async () => {
    for (;;) {
      const b = queue.shift();
      if (!b) return;
      if (clock() - started >= opts.budgetMs) {
        skipped.push(sourceKey(b));
        continue;
      }
      const p = PROVIDERS[b.provider];
      results.push(await ingest({ source: sourceKey(b), policy: p.policy, fetchJobs: () => p.read(b, opts.get) }));
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, opts.concurrency ?? 4) }, worker));
  return { results, skipped, elapsedMs: clock() - started };
}
