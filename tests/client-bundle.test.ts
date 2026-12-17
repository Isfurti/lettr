import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.join(__dirname, "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}

/** `import x from "m"` lines that survive the build: type-only imports are erased and so do not count. */
function valueImports(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(/^(?:import|export)\s+(?!type\b)([^;]*?)\s*from\s+["']([^"']+)["']/gm)) {
    const names = m[1].trim();
    const onlyTypes = /^\{[^}]*\}$/.test(names) && names.replace(/[{}]/g, "").split(",").filter((x) => x.trim()).every((x) => /^\s*type\s/.test(x));
    if (!onlyTypes) out.push(m[2]);
  }
  for (const m of src.matchAll(/^import\s+["']([^"']+)["']/gm)) out.push(m[1]);
  return out;
}

function resolve(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? path.join(ROOT, spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(from), spec) : null;
  if (!base) return null;
  for (const c of [base + ".ts", base + ".tsx", path.join(base, "index.ts"), path.join(base, "index.tsx"), base]) {
    if (existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}

/** The database driver, or a module that imports it: a client bundle must never reach one (the build fails on "Can't resolve 'dns'"). */
function reachesDatabase(file: string, seen = new Set<string>(), chain: string[] = []): string[] | null {
  if (seen.has(file)) return null;
  seen.add(file);
  const here = [...chain, path.relative(ROOT, file)];
  for (const spec of valueImports(readFileSync(file, "utf8"))) {
    if (spec === "pg" || spec.startsWith("pg/")) return [...here, "pg"];
    const next = resolve(file, spec);
    if (!next) continue;
    const hit = reachesDatabase(next, seen, here);
    if (hit) return hit;
  }
  return null;
}

describe("client components", () => {
  it("never reach the database driver, directly or through another module", () => {
    const bad: string[] = [];
    for (const dir of ["components", "app"]) {
      for (const f of files(path.join(ROOT, dir))) {
        if (!/^\s*["']use client["']/.test(readFileSync(f, "utf8"))) continue;
        const hit = reachesDatabase(f);
        if (hit) bad.push(hit.join(" -> "));
      }
    }
    expect(bad).toEqual([]);
  });

  it("the check can see a database import (a guard that finds nothing would pass anyway)", () => {
    expect(reachesDatabase(path.join(ROOT, "lib", "job-feed.ts"))).not.toBeNull();
    expect(reachesDatabase(path.join(ROOT, "lib", "job-row.ts"))).toBeNull();
  });
});
