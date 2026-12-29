/**
 * Inspiration catalog CLI. No keys, network or model calls.
 *
 *   npm run catalog:status -- [--json]
 *   npm run catalog:review -- [--out DIR]
 *   npm run catalog:import -- --file SHEET.csv --reviewer stylist-1 [--on YYYY-MM-DD]
 *
 * status  Checks every look, counts looks by review status, and reports coverage of
 *         the 18 pilot situations, the 12 pilot requests and the Phase 1 gate. Exit 1
 *         on a content problem. An unmet gate is reported, not an error.
 * review  Writes the stylist's review sheet (review-sheet.csv) and the preview page
 *         (preview.html). Default folder: baselines/local/catalog (git-ignored).
 * import  Records a stylist's completed sheet in knowledge/catalog/decisions.json.
 *         Refuses the whole sheet if any row has a problem or an out-of-date look.
 *         Records a reviewer code, never a name, and leaves the reasons in the sheet:
 *         this repository is public.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { GATE, runPilot } from "../catalog/pilot";
import { previewPage } from "../catalog/preview";
import { readReview, reviewSheet } from "../catalog/review";
import { CLIMATES, PILOT_CLIMATES, claimIssues, situationCoverage } from "../catalog/situations";
import { DEFAULT_CATALOG_DIR, LOOK_STATUSES, readCatalog, type Catalog, type LookStatus } from "../catalog/store";
import { loadKnowledge } from "../knowledge/store";

const [command = "status", ...rest] = process.argv.slice(2);
const option = (name: string): string | undefined => {
  const i = rest.indexOf(name);
  if (i < 0) return undefined;
  const v = rest[i + 1];
  if (v === undefined || v.startsWith("--")) throw new Error(`${name} needs a value`);
  return v;
};
const today = new Date().toISOString().slice(0, 10);
const knowledge = loadKnowledge();

function validCatalog(): Catalog {
  const { catalog, issues } = readCatalog(knowledge);
  const all = [...issues, ...(catalog ? claimIssues(catalog, knowledge) : [])];
  if (!catalog || all.length > 0) {
    console.error(`${all.length} problem(s) in the catalog:\n- ${all.join("\n- ")}`);
    process.exit(1);
  }
  return catalog;
}

function status(catalog: Catalog) {
  const report = (statuses: LookStatus[]) => {
    const looks = catalog.looks.filter((l) => statuses.includes(l.status));
    const pilot = runPilot(catalog, knowledge, statuses, today);
    return { looks: looks.length, ideas: new Set(looks.map((l) => l.idea.id)).size, coverage: situationCoverage(catalog, knowledge, statuses), pilot };
  };
  const approved = report(["approved"]);
  const usable = report(["approved", "draft"]);
  const counts = Object.fromEntries(LOOK_STATUSES.map((s) => [s, catalog.looks.filter((l) => l.status === s).length]));
  const gate = {
    looks: approved.looks >= GATE.minLooks && approved.looks <= GATE.maxLooks,
    ideas: approved.ideas >= GATE.minIdeas,
    pilot: approved.pilot.every((p) => p.passed),
  };
  if (rest.includes("--json")) {
    console.log(JSON.stringify({ version: catalog.version, counts, gate, approved, usable }, null, 2));
    return;
  }
  console.log(`Catalog ${catalog.version}: ${catalog.looks.length} looks from ${new Set(catalog.looks.map((l) => l.idea.id)).size} styling ideas. All checks pass.`);
  console.log(LOOK_STATUSES.map((s) => `${s.replace("_", " ")}: ${counts[s]}`).join(" · "));
  const changed = catalog.looks.filter((l) => l.changedSinceReview);
  if (changed.length > 0) console.log(`Changed since review, so back to draft: ${changed.map((l) => l.id).join(", ")}`);
  console.log("\nStyling ideas per situation, drafts included (approved only in brackets), women's / menswear:");
  for (const setting of ["work", "everyday", "social"] as const) {
    const cell = (climate: string) =>
      (["womens", "menswear"] as const).map((p) => {
        const find = (r: typeof approved) => r.coverage.find((c) => c.setting === setting && c.climate === climate && c.presentation === p)!.ideas;
        return `${find(usable)} (${find(approved)})`;
      }).join(" / ");
    console.log(`  ${setting.padEnd(9)}${CLIMATES.map((c) => `${PILOT_CLIMATES[c].label}: ${cell(c)}`).join("   ")}`);
  }
  console.log("\nPilot requests, drafts included (approved only in brackets):");
  usable.pilot.forEach((p, i) => console.log(`  ${p.passed ? "ok  " : "MISS"} ${p.result.references.length} (${approved.pilot[i]!.result.references.length}) references  ${p.title}`));
  const line = (ok: boolean, text: string) => console.log(`  ${ok ? "met    " : "not met"} ${text}`);
  console.log("\nPhase 1 gate, approved looks only:");
  line(gate.looks, `${GATE.minLooks}–${GATE.maxLooks} approved looks (now ${approved.looks})`);
  line(gate.ideas, `at least ${GATE.minIdeas} ideas (now ${approved.ideas})`);
  line(gate.pilot, `every pilot request gets at least ${GATE.minIdeasPerRequest} ideas (now ${approved.pilot.filter((p) => p.passed).length} of ${approved.pilot.length})`);
}

function review(catalog: Catalog) {
  const out = resolve(option("--out") ?? "baselines/local/catalog");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "review-sheet.csv"), "\uFEFF" + reviewSheet(catalog, knowledge));
  writeFileSync(join(out, "preview.html"), previewPage(catalog, knowledge));
  console.log(`Wrote review-sheet.csv and preview.html to ${out}`);
}

function importReview(catalog: Catalog) {
  const file = option("--file");
  const reviewer = option("--reviewer");
  if (!file || !reviewer) throw new Error("usage: npm run catalog:import -- --file SHEET.csv --reviewer stylist-1 [--on YYYY-MM-DD]");
  const { decisions, undecided, issues } = readReview(readFileSync(resolve(file), "utf8"), catalog, reviewer, option("--on") ?? today);
  if (issues.length > 0) {
    console.error(`Nothing was recorded. ${issues.length} problem(s) in the sheet:\n- ${issues.join("\n- ")}`);
    process.exit(1);
  }
  const path = join(DEFAULT_CATALOG_DIR, "decisions.json");
  const existing = JSON.parse(readFileSync(path, "utf8")) as unknown[];
  writeFileSync(path, JSON.stringify([...existing, ...decisions], null, 2) + "\n");
  const count = (d: string) => decisions.filter((x) => x.decision === d).length;
  console.log(`Recorded ${decisions.length} decisions by ${reviewer}: ${count("approve")} approved, ${count("edit")} to edit, ${count("reject")} rejected. ${undecided} left blank.\nReasons were not recorded. Keep the sheet somewhere private: it is the only copy.`);
}

const commands: Record<string, (c: Catalog) => void> = { status, review, import: importReview };
const run = commands[command];
if (!run) throw new Error(`Unknown command: ${command}. Use status, review or import.`);
run(validCatalog());
