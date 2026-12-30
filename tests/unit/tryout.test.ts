import { createHash } from "node:crypto";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";
import { beforeAll, describe, expect, it } from "vitest";

import { loadScenarios } from "../../src/baseline/fixtures";
import type { RecommendationCollection } from "../../src/engine/outfit-types";
import { TemplateOutfitWriter } from "../../src/engine/outfit-writer";
import { recommend } from "../../src/engine/recommend";
import { TemplateConceptWriter } from "../../src/engine/writer";
import { loadKnowledge } from "../../src/knowledge/store";
import { buildPage } from "../../src/tryout/build";
import { sha256Hex } from "../../src/tryout/shims/crypto";

const AS_OF = "2026-12-28";
const store = loadKnowledge();

/** Timings differ between runs; everything else must match. */
const stable = (value: unknown) => JSON.parse(JSON.stringify(value, (k, v) => (k === "latencyMs" ? undefined : v))) as unknown;

let page = "";
beforeAll(async () => {
  page = await buildPage(store, { commit: "test", builtOn: AS_OF });
});

/** The engine exactly as the page loads it: its own scripts and data, no Node globals. */
function engineFromPage() {
  const scripts = [...page.matchAll(/<script(?: type="application\/json" id="data")?>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
  const [engine, data] = scripts as [string, string];
  const sandbox = createContext({ TextEncoder });
  runInContext(engine, sandbox);
  runInContext(`globalThis.engine = AuraEngine.createEngine(JSON.parse(${JSON.stringify(data)}).knowledge)`, sandbox);
  return {
    scripts: scripts.length,
    recommend: (context: unknown) =>
      runInContext(`engine.recommend(JSON.parse(${JSON.stringify(JSON.stringify(context))}), "${AS_OF}")`, sandbox) as Promise<RecommendationCollection>,
  };
}

describe("try-out page", () => {
  it("returns what the service's engine returns, for every benchmark and a refused request", async () => {
    const engine = engineFromPage();
    const inputs: unknown[] = [...loadScenarios().map((s) => s.context), { occasion: "dinner" }];
    for (const input of inputs) {
      const expected = await recommend(input, store, { asOf: AS_OF, conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter() });
      expect(stable(await engine.recommend(input))).toEqual(stable(expected));
    }
  });

  it("offers plans to judge that the engine understands and can dress", async () => {
    const engine = engineFromPage();
    const data = JSON.parse(page.match(/id="data">([\s\S]*?)<\/script>/)![1]!) as { evaluationSet: { plan: string; temperatureF: number; sky: string }[] };
    expect(data.evaluationSet).toHaveLength(9);
    for (const { plan, temperatureF, sky } of data.evaluationSet) {
      expect(page, `${sky} is not one of the form's skies`).toMatch(new RegExp(`['">]${sky}['<]`));
      const response = await engine.recommend({
        requestId: "set", city: "Seattle, WA", occasion: plan, lifestyle: "casual",
        weather: { temperatureC: Math.round((((temperatureF - 32) * 5) / 9) * 10) / 10, condition: sky },
      });
      expect(response.status, plan).toBe("ok");
      expect(response.interpreted.signals.occasionKind, plan).not.toBe("unrecognized");
      expect(response.recommendations, plan).toHaveLength(3);
    }
  });

  it("is one complete file: every placeholder filled, three scripts, nothing that ends one early", () => {
    expect(page).not.toContain("/*{{");
    expect(engineFromPage().scripts).toBe(3);
    expect(page.match(/<\/script>/g)).toHaveLength(3);
  });

  it("hashes like Node, across block boundaries and non-ASCII text", () => {
    for (const text of ["", "abc", "é 日本 👗", ...[55, 56, 63, 64, 65, 1000].map((n) => "x".repeat(n))]) {
      expect(sha256Hex(text)).toBe(createHash("sha256").update(text, "utf8").digest("hex"));
    }
  });
});
