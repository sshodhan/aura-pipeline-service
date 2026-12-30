/**
 * Try-out page builder (docs/TRYOUT_PAGE.md).
 *
 * Bundles the engine for the browser and puts it, the released knowledge and
 * the example requests into one HTML file. The file runs by itself: no server,
 * keys or network. Development tool only; nothing the service runs imports it.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { build, type Plugin } from "esbuild";

import { loadScenarios } from "../baseline/fixtures";
import { RECOMMEND_ENGINE_VERSION } from "../engine/outfit-types";
import type { KnowledgeStore } from "../knowledge/store";
import type { EmbeddedKnowledge } from "./browser";

const SHIMS: Record<string, string> = { "node:crypto": "crypto.ts", "node:fs": "files.ts", "node:path": "files.ts" };

/** Only the listed Node modules have a stand-in; any other one the engine starts to import fails the build. */
const nodeShims: Plugin = {
  name: "node-shims",
  setup(b) {
    b.onResolve({ filter: /^node:/ }, ({ path }) =>
      SHIMS[path] ? { path: join(__dirname, "shims", SHIMS[path]!) } : { errors: [{ text: `${path} has no browser stand-in in src/tryout/shims` }] }
    );
  },
};

/** The engine as a script that defines `AuraEngine.createEngine`. */
export async function bundleEngine(): Promise<string> {
  const result = await build({
    entryPoints: [join(__dirname, "browser.ts")],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "AuraEngine",
    platform: "browser",
    target: "es2022",
    define: { __dirname: '"."' },
    plugins: [nodeShims],
    logLevel: "silent",
  });
  return result.outputFiles[0]!.text;
}

export interface PageMeta {
  commit: string | null;
  /** YYYY-MM-DD the page was built. */
  builtOn: string;
}

export const embeddedKnowledge = ({ snapshot, sources, evidence }: KnowledgeStore): EmbeddedKnowledge => ({ snapshot, sources, evidence });

const readJson = (file: string) => JSON.parse(readFileSync(join(__dirname, file), "utf8")) as unknown;
/** JSON that cannot end the script element it sits in. */
const inlineJson = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");

export async function buildPage(store: KnowledgeStore, meta: PageMeta): Promise<string> {
  const data = {
    meta: { ...meta, engineVersion: RECOMMEND_ENGINE_VERSION, knowledgeVersion: store.knowledgeVersion },
    knowledge: embeddedKnowledge(store),
    styles: store.query({ types: ["aesthetic_reference"], asOf: meta.builtOn }).map((h) => h.evidence.title),
    planGroups: (readJson("plans.json") as { groups: unknown }).groups,
    evaluationSet: (readJson("evaluation-set.json") as { plans: unknown }).plans,
    benchmarks: loadScenarios().map(({ id, title, context }) => ({ id, title, context })),
  };
  const parts: Record<string, string> = {
    ENGINE: (await bundleEngine()).replace(/<\/(script)/gi, "<\\/$1"),
    DATA: inlineJson(data),
  };
  return readFileSync(join(__dirname, "page.html"), "utf8").replace(/\/\*\{\{(ENGINE|DATA)\}\}\*\//g, (_, key: string) => parts[key]!);
}
