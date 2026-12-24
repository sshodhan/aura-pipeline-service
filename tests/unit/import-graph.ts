import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * The runtime import graph from a file, for the key-free checks. Follows relative imports; `import type` is
 * erased at compile time and skipped, and a `.json` data file is a leaf.
 */
export function importGraph(entry: string): Set<string> {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    if (file.endsWith(".json")) return;
    for (const [, typeOnly, spec] of readFileSync(file, "utf8").matchAll(/^(?:import|export)\s+(type\s+)?[^;]*?from\s+"(\.{1,2}\/[^"]+)"/gm)) {
      if (typeOnly) continue;
      const base = join(dirname(file), spec!);
      visit(spec!.endsWith(".json") ? base : existsSync(`${base}.ts`) ? `${base}.ts` : join(base, "index.ts"));
    }
  };
  visit(entry);
  return seen;
}

/** The TypeScript files directly in a directory (data folders are skipped). */
export const tsFilesIn = (dir: string): string[] =>
  readdirSync(dir)
    .filter((f) => f.endsWith(".ts"))
    .map((f) => join(dir, f));
