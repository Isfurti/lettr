/** A function that gets one address and returns its parsed JSON. Readers take this so tests can hand them saved feeds. */
export type JsonGetter = (url: string, init?: { headers?: Record<string, string> }) => Promise<unknown>;

const MAX_BYTES = 30 * 1024 * 1024;

/**
 * Real fetch with a time limit, a size limit, one retry, and a check that the answer is JSON
 * (Lever sometimes answers with HTML). Throws with a short reason; ingestFeed records it.
 */
export function makeJsonGetter(opts: { timeoutMs?: number; retries?: number } = {}): JsonGetter {
  const timeoutMs = opts.timeoutMs ?? 20_000;
  const retries = opts.retries ?? 1;
  return async (url, init) => {
    let lastError = "unknown error";
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const res = await fetch(url, {
          headers: { Accept: "application/json", "User-Agent": "LettrJobFeed/1.0 (+https://getlettr.com)", ...init?.headers },
          signal: AbortSignal.timeout(timeoutMs),
          redirect: "follow",
        });
        if (!res.ok) {
          lastError = `HTTP ${res.status}`;
          if (res.status === 404 || res.status === 401 || res.status === 403) break; // retrying will not help
          continue;
        }
        const text = await res.text();
        if (text.length > MAX_BYTES) throw new Error("response too large");
        if (/^\s*</.test(text)) {
          lastError = "answered with HTML, not JSON";
          continue;
        }
        return JSON.parse(text);
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }
    throw new Error(`${lastError} (${new URL(url).host})`);
  };
}
