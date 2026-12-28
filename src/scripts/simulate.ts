/**
 * Collective learning simulation on invented people. Keyless; writes to baselines/local/.
 *
 *   npm run simulate:collective -- [--runs 200] [--out <dir>]
 *
 * Exits 1 when a case doesn't come out as expected or a withdrawal leaves a trace.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { cases, creatorCase, howOften, withdrawalLeavesNoTrace } from "../simulation/scenarios";

const { values: a } = parseArgs({ options: { runs: { type: "string" }, out: { type: "string" } } });
const runs = Number(a.runs ?? 200);
if (!Number.isInteger(runs) || runs < 1) throw new Error("--runs must be a whole number above 0");

const pct = (n: number | undefined) => (n === undefined ? "hidden" : `${Math.round(n * 100)}%`);
const points = (n: number | undefined) => (n === undefined ? "hidden" : `${n > 0 ? "+" : ""}${Math.round(n * 100)}`);
const rows = cases();
const clean = withdrawalLeavesNoTrace();
const power = howOften([200, 500, 1000, 2000, 4000], [0, 0.1, 0.2, 0.3], runs);
const creators = creatorCase().results;

const text = [
  "# Collective learning, simulated", "", "Every person here is invented. This shows how the method behaves, not what anyone wears.", "",
  "## Cases", "", "| Case | Result | As expected | Gain in points (cautious) | Kept aside (cautious) | What it shows |", "|---|---|---|---|---|---|",
  ...rows.map((c) => `| ${c.name} | ${c.finding.status} | ${c.finding.status === c.expected ? "yes" : `NO, expected ${c.expected}`} | ${points(c.finding.gain)} (${points(c.finding.low)}) | ${points(c.finding.heldOutGain)} (${points(c.finding.heldOutLow)}) | ${c.shows} |`),
  "", `Withdrawing one person gives the same result as if they had never taken part: ${clean ? "yes" : "NO"}.`, "",
  `## How often boots are suggested (${runs} runs each)`, "", "The shortcut counts which shoe more people ended up in. It always says boots, even with no true gain, because in this invented world people only ever switch towards boots.", "", "| People | True gain | Suggested | By the shortcut |", "|---|---|---|---|",
  ...power.map((p) => `| ${p.people} | ${points(p.gain)} points | ${pct(p.suggested)} | ${pct(p.naive)} |`),
  "", "## Creator looks", "", "| Look | Status | People who answered | Worn as shown | Idea kept after an edit | Cautious score |", "|---|---|---|---|---|---|",
  ...creators.map((r) => `| ${r.lookId} | ${r.status} | ${r.people ?? "hidden"} | ${pct(r.asShown)} | ${pct(r.ideaKept)} | ${points(r.low)} |`),
].join("\n") + "\n";

const out = resolve(a.out ?? join("baselines", "local", "collective"));
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "simulation.md"), text);
writeFileSync(join(out, "simulation.json"), JSON.stringify({ cases: rows, withdrawalLeavesNoTrace: clean, howOften: power, creators }, null, 2) + "\n");
console.log(text + `Wrote ${out}`);
if (!clean || rows.some((c) => c.finding.status !== c.expected)) process.exitCode = 1;
