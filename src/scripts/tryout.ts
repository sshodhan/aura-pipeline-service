/**
 * Builds the try-out page: a form that runs the real engine in the browser.
 *
 *   npm run tryout -- [--out <file>]
 *
 * Writes baselines/local/tryout.html (git-ignored) by default. Open the file
 * in any browser. Needs no keys. See docs/TRYOUT_PAGE.md.
 */

import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { loadKnowledge } from "../knowledge/store";
import { buildPage } from "../tryout/build";

function parseOut(argv: string[]): string {
  if (argv.length === 0) return resolve("baselines/local/tryout.html");
  if (argv.length === 2 && argv[0] === "--out") return resolve(argv[1]!);
  throw new Error("Usage: npm run tryout -- [--out <file>]");
}

function gitCommit(): string | null {
  try {
    return execSync("git describe --always --dirty", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return null;
  }
}

async function main() {
  const out = parseOut(process.argv.slice(2));
  const page = await buildPage(loadKnowledge(), { commit: gitCommit(), builtOn: new Date().toISOString().slice(0, 10) });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, page);
  console.log(`Wrote ${out}\nOpen it in a browser.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
