/**
 * Keyless offline taste report CLI (Phase 5, taste loop S4).
 *
 *   npm run taste:report -- [--as-of YYYY-MM-DD] [--out <dir>]
 *
 * Runs the app's six scenarios cold, with the lean profile and with the three conflict profiles
 * (src/harness/taste-report.ts), using template writers and scripted models only. Writes report.json and
 * report.md to baselines/local/taste-report-<time>/ (or --out) and exits 1 if a target is missed. Needs no
 * keys and never imports src/utils/config.ts.
 */

import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { renderTasteReportMarkdown, runTasteReport } from "../harness/taste-report";
import { loadKnowledge } from "../knowledge/store";

function parseArgs(argv: string[]) {
  const args = { asOf: new Date().toISOString().slice(0, 10), out: undefined as string | undefined };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${arg} needs a value`);
      return v;
    };
    if (arg === "--as-of") {
      args.asOf = value();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(args.asOf)) throw new Error("--as-of must be YYYY-MM-DD");
    } else if (arg === "--out") args.out = value();
    else throw new Error(`Unknown option: ${arg}`);
  }
  return args;
}

function gitCommit(): string | null {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return null;
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const report = await runTasteReport(loadKnowledge(), { asOf: args.asOf });
  const markdown = renderTasteReportMarkdown(report, { commit: gitCommit() });
  const out = resolve(args.out ?? join("baselines", "local", `taste-report-${new Date().toISOString().replace(/[:.]/g, "-")}`));
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
  writeFileSync(join(out, "report.md"), markdown);
  console.log(markdown);
  console.log(`Wrote ${out}`);
  if (report.targets.some((t) => !t.met)) process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
