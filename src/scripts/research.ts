/**
 * Weekly research dry run. Reads files, writes a report. No network, model or key.
 *
 *   npm run research:weekly -- --batch 2026-w53 [--as-of YYYY-MM-DD] [--previous <state.json>] [--proposals <file>]
 *     [--permitted <file>] [--limit N] [--source-owner NAME] [--approval-owner NAME] [--out <dir>]
 *
 * Writes weekly.json, weekly.md and state.json (next week's --previous) to baselines/local/ unless --out says
 * otherwise; never into knowledge/.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";

import { findGaps, loadGapCases } from "../harness/gaps";
import { buildWeekly, captureState, costAssumptionsSchema, permittedSourcesSchema, proposalFileSchema, renderWeekly, researchStateSchema } from "../knowledge/research";
import { isoDate, slug } from "../knowledge/schema";
import { DEFAULT_KNOWLEDGE_DIR, loadKnowledge } from "../knowledge/store";

const json = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));

async function main() {
  const text = { type: "string" } as const;
  const { values: a } = parseArgs({ options: { batch: text, "as-of": text, previous: text, proposals: text, permitted: text, limit: text, "source-owner": text, "approval-owner": text, out: text } });
  if (!a.batch) throw new Error("--batch is required");
  const batch = slug.parse(a.batch);
  const asOf = isoDate.parse(a["as-of"] ?? new Date().toISOString().slice(0, 10));
  const limit = Number(a.limit ?? 10);
  if (!Number.isInteger(limit) || limit < 0) throw new Error("--limit must be a whole number");
  const out = resolve(a.out ?? join("baselines", "local", `research-${batch}`));
  if (!relative(DEFAULT_KNOWLEDGE_DIR, out).startsWith("..")) throw new Error("--out must be outside knowledge/");

  const research = join(DEFAULT_KNOWLEDGE_DIR, "research");
  const permitted = permittedSourcesSchema.parse(json(a.permitted ?? join(research, "permitted-sources.json")));
  const costs = costAssumptionsSchema.parse(json(join(research, "cost-assumptions.json")));
  const proposals = a.proposals ? proposalFileSchema.parse(json(a.proposals)) : null;
  const previous = a.previous ? researchStateSchema.parse(json(a.previous)) : null;

  const store = loadKnowledge();
  const { gaps, invariantFailures } = await findGaps(store, loadGapCases(), asOf);
  if (invariantFailures.length > 0) throw new Error(`age or city changed the clothes; fix that first:\n- ${invariantFailures.slice(0, 5).join("\n- ")}`);
  const report = buildWeekly(store, { batch, asOf, limit, gaps, proposals, permitted, previous, costs, owners: { sources: a["source-owner"], approval: a["approval-owner"] } });

  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "weekly.json"), JSON.stringify(report, null, 2) + "\n");
  writeFileSync(join(out, "weekly.md"), renderWeekly(report));
  writeFileSync(join(out, "state.json"), JSON.stringify(captureState(store, asOf), null, 2) + "\n");
  console.log(renderWeekly(report));
  console.log(`Wrote ${out}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
