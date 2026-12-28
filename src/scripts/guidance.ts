/**
 * guidance-1 CLI. Writes to baselines/local/ (git-ignored) unless --out says otherwise; never into knowledge/.
 *
 *   npm run guidance -- --release-id <id> [--as-of YYYY-MM-DD] [--previous <file>] [--out <dir>]
 *   npm run guidance -- --release-id <id> --rollback <file> [--disable-all] [--as-of ...] [--out <dir>]
 *
 * Writes guidance.json (the file to pin) and report.json (digest, skipped records, coverage, diff).
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";

import { compileGuidance, diffGuidance, guidanceDigest, readGuidance, rollbackGuidance, serializeGuidance, type GuidanceBundle } from "../knowledge/guidance";
import { isoDate } from "../knowledge/schema";
import { DEFAULT_KNOWLEDGE_DIR, loadKnowledge } from "../knowledge/store";

function load(file: string): GuidanceBundle {
  const bundle = readGuidance(readFileSync(file, "utf8"));
  if (!bundle) throw new Error(`${file} is not a valid guidance-1 bundle`);
  return bundle;
}

try {
  const { values: a } = parseArgs({
    options: { "release-id": { type: "string" }, "as-of": { type: "string" }, previous: { type: "string" }, rollback: { type: "string" }, "disable-all": { type: "boolean" }, out: { type: "string" } },
  });
  const releaseId = a["release-id"];
  if (!releaseId) throw new Error("--release-id is required");
  if (a["disable-all"] && !a.rollback) throw new Error("--disable-all goes with --rollback");
  const asOf = isoDate.parse(a["as-of"] ?? new Date().toISOString().slice(0, 10));
  const out = resolve(a.out ?? join("baselines", "local", `guidance-${releaseId}`));
  if (!relative(DEFAULT_KNOWLEDGE_DIR, out).startsWith("..")) throw new Error("--out must be outside knowledge/");

  const store = loadKnowledge();
  const compiled = a.rollback ? null : compileGuidance(store, { asOf, releaseId });
  const previous = a.rollback ? load(a.rollback) : a.previous ? load(a.previous) : null;
  const bundle = compiled?.bundle ?? rollbackGuidance(previous!, store, { asOf, releaseId, disableAll: a["disable-all"] });
  const report = { ...(compiled?.report ?? { releaseId, asOf, digest: guidanceDigest(bundle), rolledBackFrom: previous!.releaseId, eligibleCues: bundle.cues.length }), diff: diffGuidance(previous, bundle) };
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "guidance.json"), serializeGuidance(bundle));
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
  console.log(`${bundle.cues.length} cue(s). Wrote ${out}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
