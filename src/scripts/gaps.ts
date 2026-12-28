/**
 * Gap report CLI.
 *
 *   npm run knowledge:gaps -- [--as-of YYYY-MM-DD] [--json] [--out <dir>]
 *
 * Runs the situation grid (src/harness/gaps.ts) and writes gaps.json and gaps.md. Exits 1 when an invariant
 * fails (an age band or a city changed the clothes), never because gaps exist.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { findGaps, loadGapCases, renderGaps } from "../harness/gaps";
import { loadKnowledge } from "../knowledge/store";

async function main() {
  const argv = process.argv.slice(2);
  let asOf = new Date().toISOString().slice(0, 10);
  let json = false;
  let out: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === "--as-of") asOf = value();
    else if (a === "--json") json = true;
    else if (a === "--out") out = value();
    else throw new Error(`Unknown option: ${a}`);
  }
  const t = Date.parse(`${asOf}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== asOf) throw new Error("--as-of must be a real date, YYYY-MM-DD");

  const report = await findGaps(loadKnowledge(), loadGapCases(), asOf);
  const dir = resolve(out ?? join("baselines", "local", `gaps-${asOf}`));
  mkdirSync(dir, { recursive: true });
  const text = JSON.stringify(report, null, 2) + "\n";
  writeFileSync(join(dir, "gaps.json"), text);
  writeFileSync(join(dir, "gaps.md"), renderGaps(report));
  console.log(json ? text : renderGaps(report));
  if (!json) console.log(`Wrote ${dir}`);
  if (report.invariantFailures.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
