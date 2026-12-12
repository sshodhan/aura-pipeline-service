import { describe, expect, it } from "vitest";

import { garmentIndex, garmentCoverageGaps, protectsAgainst } from "../../src/engine/garments";
import { recommend } from "../../src/engine/recommend";
import { TemplateOutfitWriter } from "../../src/engine/outfit-writer";
import { TemplateConceptWriter } from "../../src/engine/writer";
import { GARMENT_PROTECTIONS } from "../../src/knowledge/schema";
import { regionForScenario } from "../../src/knowledge/coverage";
import { checkExpectations } from "../../src/harness/expectations";
import { AS_OF, scenario, store } from "./engine-helpers";

/** One definition of weather protection (BUG-20261128-386c, LESSON-20261128-135d). */
describe("weather protection has one definition", () => {
  const index = garmentIndex(store);
  const vocabulary = [...index.values()];

  it("judges a vocabulary garment by its tags, wherever it is checked", () => {
    expect(vocabulary.length).toBeGreaterThan(100);
    for (const g of vocabulary) {
      for (const need of GARMENT_PROTECTIONS) {
        const tagged = (g.protects ?? []).includes(need);
        // As a vocabulary option (template, coverage) and as a written draft (validator): the same answer.
        expect(protectsAgainst(g, need), `${g.type} ${need}`).toBe(tagged);
        expect(protectsAgainst({ type: g.type, material: g.material, category: g.category, name: `navy ${g.type}` }, need, index), `${g.type} ${need} (draft)`).toBe(tagged);
      }
    }
  });

  it("judges a garment a model invented by its wording", () => {
    expect(protectsAgainst({ type: "nylon shell parka", material: "nylon", category: "outerwear" }, "wind", index)).toBe(true);
    expect(protectsAgainst({ type: "boiled wool cape", material: "wool", category: "outerwear" }, "rain", index)).toBe(false);
    expect(protectsAgainst({ type: "rubber rain boots", material: "rubber", category: "footwear" }, "rain", index)).toBe(true);
  });

  it("lets a tagged dense wool coat count as wind-resistant in windy weather", async () => {
    // Windy Chicago with quiet-luxury stated: the double-faced wool coat is tagged for wind. It used to fail the checker's wording.
    const s = scenario("chicago-hangout-windy");
    const context = { ...s.context, preferences: { ...s.context.preferences, preferredAesthetics: ["quiet-luxury"] } };
    const c = await recommend(context, store, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf: AS_OF, region: regionForScenario(s) });
    expect(c.recommendations[0]!.concept.aesthetic).toBe("quiet-luxury");
    expect([...(c.validation.outfits?.issues ?? []), ...(c.validation.outfits?.advisories ?? [])].filter((i) => i.constraint === "wind_protection")).toEqual([]);
    expect(c.weatherAlternatives).toEqual([]);
  });

  it("is the same definition in the harness's fixture expectations", async () => {
    // The harness read wording only: a third copy of the rule. A tagged wool coat must pass there too.
    const s = scenario("chicago-hangout-windy");
    const context = { ...s.context, preferences: { ...s.context.preferences, preferredAesthetics: ["quiet-luxury"] } };
    const c = await recommend(context, store, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf: AS_OF, region: regionForScenario(s) });
    expect(c.recommendations[0]!.outfit.garments.map((g) => g.type)).toContain("double-faced wool coat");
    expect(checkExpectations(s, c, index).find((r) => r.rule === "wind")).toMatchObject({ status: "pass" });
  });

  it("does not count open, unfastened wool coats as wind-protective (knowledge release fashion-2026-11.1)", () => {
    expect(index.get("soft wool wrap coat")?.protects).toEqual(["cold"]);
    expect(index.get("wool blanket coat")?.protects).toEqual(["cold"]);
    expect(index.get("double-faced wool coat")?.protects).toContain("wind");
  });

  it("keeps every aesthetic's claimed coverage after the review", () => {
    for (const { evidence } of store.query({ types: ["aesthetic_reference"], asOf: AS_OF })) {
      expect(garmentCoverageGaps(evidence.profile!), evidence.id).toEqual([]);
    }
  });
});
