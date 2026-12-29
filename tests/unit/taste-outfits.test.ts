import { describe, expect, it } from "vitest";

import type { RecommendationContext } from "../../src/baseline/fixtures";
import type { RecommendationCollection } from "../../src/engine/outfit-types";
import { recommend } from "../../src/engine/recommend";
import { TemplateOutfitWriter } from "../../src/engine/outfit-writer";
import { TemplateConceptWriter } from "../../src/engine/writer";
import { outfitAxisValue, outfitHas } from "../../src/engine/traits";
import { loadAppScenarios } from "../../src/harness/app-scenarios";
import { AS_OF, scenario, scenarios, store } from "./engine-helpers";
import { TASTE_FIXTURES, leaning, profile, withTaste } from "./taste-helpers";

// Phase 5, taste loop S2 (docs/TASTE_LOOP_SERVICE_PLAN.md): what learned taste does to the outfits, with the
// template writers. Stated preferences, weather, formality and minor_safe always win.

const run = (context: RecommendationContext) =>
  recommend(context, store, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf: AS_OF });
const look = (c: RecommendationCollection, role: string) => c.recommendations.find((r) => r.role === role)!.outfit;
const issueCodes = (c: RecommendationCollection) => [...(c.validation.outfits?.issues ?? []), ...(c.validation.concepts?.issues ?? [])].map((i) => i.code).sort();
const app = (id: string) => loadAppScenarios().find((s) => s.id === id)!.context;
const outcomes = (c: RecommendationCollection) => Object.fromEntries((c.diagnostics.tasteApplied ?? []).map((e) => [`${e.kind}:${e.value}`, e.outcome]));

describe("learned taste in the outfits (template writers)", () => {
  it("never breaks a hard promise: every scenario keeps its status and its validation with every taste fixture", async () => {
    for (const s of scenarios) {
      const cold = await run(s.context);
      for (const name of TASTE_FIXTURES) {
        const warm = await run(withTaste(s.context, name));
        expect(warm.status, `${s.id} + ${name}`).toBe(cold.status);
        expect(issueCodes(warm), `${s.id} + ${name}`).toEqual(issueCodes(cold));
      }
    }
  });

  it("has the best bet honor confirmed leanings more often than without taste", async () => {
    let cold = 0;
    let warm = 0;
    const honors = (c: RecommendationCollection) => [["lowerBody.family", "trousers"], ["lowerBody.silhouette", "wide"]].filter(([a, v]) => outfitHas(look(c, "best_bet").garments, a as never, v!)).length;
    for (const s of scenarios) {
      cold += honors(await run(s.context));
      warm += honors(await run(withTaste(s.context, "lean")));
    }
    expect(warm).toBeGreaterThan(cold);
  });

  it("treats a pass as a soft avoid: gone where another garment does the job, kept where a constraint needs it", async () => {
    const passBoots = profile([], [leaning("footwear.family", "boots", "confirmed", 6)]);
    const boots = (c: RecommendationCollection) => c.recommendations.filter((r) => outfitHas(r.outfit.garments, "footwear.family", "boots")).length;
    const mild = { ...app("paris-dinner"), occasion: "Festival" };
    expect(boots(await run(mild))).toBeGreaterThan(0);
    const avoided = await run({ ...mild, taste: passBoots });
    expect(boots(avoided)).toBe(0);
    expect(outcomes(avoided)["pass:boots"]).toBe("honored");
    // Snow needs boots, so the pass yields and the diagnostics say what beat it.
    const snow = await run({ ...scenario("chicago-work-snow").context, taste: passBoots });
    expect(snow.status).toBe("ok");
    expect(boots(snow)).toBe(3);
    expect(outcomes(snow)["pass:boots"]).toBe("overridden:snow_protection");
  });

  it("varies the one chosen unknown axis in the exploration look at least as often as without taste", async () => {
    const axis = "lowerBody.silhouette" as const;
    const differs = (c: RecommendationCollection) => outfitAxisValue(look(c, "best_bet").garments, axis) !== outfitAxisValue(look(c, "exploration").garments, axis);
    let cold = 0;
    let warm = 0;
    for (const s of scenarios) {
      if (differs(await run(s.context))) cold++;
      if (differs(await run({ ...s.context, taste: profile([], [], [axis]) }))) warm++;
    }
    expect(warm).toBeGreaterThan(cold);
  });

  it("reports every conflict and changes nothing when the request wins", async () => {
    const cases = [
      ["seattle-comfort", { "leaning:sandals": "overridden:rain_protection", "leaning:fitted": "overridden:stated_fit" }],
      ["london-work", { "leaning:joggers": "overridden:formality" }],
      ["dubai-hot-errands", { "leaning:parka": "overridden:breathable" }],
    ] as const;
    const garments = (c: RecommendationCollection) => c.recommendations.map((r) => [r.role, r.concept.aesthetic, r.outfit.garments.map((g) => [g.name, g.fit, g.why])]);
    for (const [id, expected] of cases) {
      const conflicted = await run(withTaste(app(id), `conflict-${id}`));
      expect(outcomes(conflicted), id).toEqual(expected);
      expect(garments(conflicted), id).toEqual(garments(await run(app(id))));
    }
  });

  it("reports a stated aesthetic that beat a learned shape, and a leaning nothing here can follow", async () => {
    expect(outcomes(await run(withTaste(app("london-work"), "lean")))).toEqual({
      "leaning:trousers": "honored",
      "leaning:wide": "overridden:stated_aesthetic",
      "leaning:trench": "honored",
      "pass:heels": "honored",
    });
    expect(outcomes(await run(withTaste(app("dubai-hot-errands"), "lean")))["leaning:wide"]).toBe("not_applicable");
  });

  it("lets minor_safe win over a learned bodysuit", async () => {
    const c = await run({ ...scenario("austin-teen-hangout-hot").context, taste: profile([leaning("baseLayer.family", "bodysuit")]) });
    expect(c.status).toBe("ok");
    expect(issueCodes(c)).not.toContain("minor_safety");
    expect(outcomes(c)["leaning:bodysuit"]).toBe("overridden:minor_safe");
    for (const r of c.recommendations) expect(outfitHas(r.outfit.garments, "baseLayer.family", "bodysuit"), r.role).toBe(false);
  });

  it("cites only leanings that are in the request, in the garment's own why, and nothing on a cold request", async () => {
    const warm = await run(withTaste(app("nyc-unknown-taste"), "lean"));
    const whys = (c: RecommendationCollection, role: string) => look(c, role).garments.map((g) => g.why).join(" ");
    expect(whys(warm, "best_bet")).toContain("It follows your 4 picks of trousers.");
    for (const role of ["adjacent", "exploration"]) expect(whys(warm, role)).not.toContain("your 4 picks");
    const cold = await run(app("nyc-unknown-taste"));
    expect(whys(cold, "best_bet")).not.toMatch(/picks? of/);
    expect(cold.diagnostics).not.toHaveProperty("tasteApplied");
  });
});
