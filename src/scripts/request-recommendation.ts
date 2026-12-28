/**
 * Sends one signed request to a running recommendation route, the way the app's server would.
 *
 *   npm run serve:request -- <request.json> [--url http://127.0.0.1:8090/v2/recommendations] [--json]
 *
 * The file is a request, or a scenario holding one under `context`
 * (fixtures/app-scenarios, fixtures/scenarios). Signs with the first secret in
 * AURA_SIGNING_SECRETS. Prints the looks, or the whole response with --json.
 */

import "dotenv/config";
import { readFileSync } from "node:fs";

import type { RecommendationResponse } from "../api/routes/recommendations";
import { parseSecrets, signedHeaders } from "../api/signature";

async function main(argv: string[]): Promise<void> {
  let url = "http://127.0.0.1:8090/v2/recommendations";
  let json = false;
  let file: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--json") json = true;
    else if (arg === "--url") {
      const value = argv[++i];
      if (!value) throw new Error("--url needs a value");
      url = value;
    } else if (arg.startsWith("--")) throw new Error(`Unknown option: ${arg}`);
    else file = arg;
  }
  if (!file) throw new Error("Usage: npm run serve:request -- <request.json> [--url <url>] [--json]");

  const contents = JSON.parse(readFileSync(file, "utf8")) as { context?: unknown };
  const body = JSON.stringify(contents.context ?? contents);
  const [secret] = parseSecrets(process.env.AURA_SIGNING_SECRETS);
  const { pathname, search } = new URL(url);
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...signedHeaders(secret!, { method: "POST", target: pathname + search, body }) },
    body,
  });
  const text = await response.text();
  if (!response.ok) process.exitCode = 1;
  if (json) {
    process.stdout.write(`${text}\n`);
    return;
  }
  const result = JSON.parse(text) as Partial<RecommendationResponse> & { error?: { code: string; message: string } };
  const lines = [`HTTP ${response.status}, status ${result.status ?? result.error?.code}`];
  if (result.error) lines.push(result.error.message);
  for (const e of result.errors ?? []) lines.push(`  problem: ${e}`);
  for (const e of result.diagnostics?.tasteRejected ?? []) lines.push(`  learned taste set aside: ${e}`);
  for (const r of result.recommendations ?? []) {
    lines.push("", `${r.role}: ${r.outfit.title}`, ...(r.weatherAdvice ? [`  ${r.weatherAdvice.note}`] : []), ...r.outfit.garments.map((g) => `  - ${g.name}`));
    // The advice above promises these, so they're shown right after the look they follow.
    for (const w of (result.weatherAlternatives ?? []).filter((alternative) => alternative.follows === r.role)) {
      lines.push(`  instead, ${w.outfit.title}: ${w.note}`, ...w.outfit.garments.map((g) => `    - ${g.name}`));
    }
  }
  process.stdout.write(`${lines.join("\n")}\n`);
}

main(process.argv.slice(2)).catch((error: Error & { cause?: { code?: string } }) => {
  process.stderr.write(`${error.message}${error.cause?.code ? ` (${error.cause.code}; is npm run serve running?)` : ""}\n`);
  process.exitCode = 1;
});
