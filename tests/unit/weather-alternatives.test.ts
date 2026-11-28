import { describe, expect, it } from "vitest";

import { toOutfitDrafts } from "../../src/engine/compose";
import { garmentIndex } from "../../src/engine/garments";
import { ModelOutfitWriter, TemplateOutfitWriter } from "../../src/engine/outfit-writer";
import { outfitDraftSchema, type RecommendationCollection } from "../../src/engine/outfit-types";
import { outfitIssues } from "../../src/engine/outfit-validate";
import { evidenceForWriter } from "../../src/engine/plan";
import { recommend } from "../../src/engine/recommend";
import { TemplateConceptWriter } from "../../src/engine/writer";
import { regionForScenario } from "../../src/knowledge/coverage";
import { AS_OF, ScriptedModel, scenario, scenarios, store } from "./engine-helpers";

/**
 * The store-attendant rule (BUG-20261128-d915, LESSON-20261128-3828): show what the person
 * asked for first, then follow with something better suited to the weather; never replace it.
 */
const ask = (id: string, aesthetic: string, options: Partial<Parameters<typeof recommend>[2]> = {}) => {
  const s = scenario(id);
  const context = { ...s.context, preferences: { ...s.context.preferences, preferredAesthetics: [aesthetic] } };
  return recommend(context, store, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf: AS_OF, region: regionForScenario(s), ...options });
};

/** Every outfit check on an alternative, weather included. */
function alternativeIssues(c: RecommendationCollection, i: number) {
  const alt = c.weatherAlternatives[i]!;
  const evidence = evidenceForWriter(store, c.interpreted!, [...c.selection!.assignments.map((a) => a.evidenceId), ...alt.concept.evidenceIds.filter((e) => e.startsWith("ar-"))], AS_OF);
  return outfitIssues(toOutfitDrafts([alt.outfit])[0]!, {
    interpreted: c.interpreted!,
    concepts: [alt.concept],
    providedEvidenceIds: evidence.map((h) => h.evidence.id),
    hasRegionalEvidence: false,
    hasContemporaryEvidence: false,
    garments: garmentIndex(store),
  });
}

describe("a requested style the weather does not suit", () => {
  it("is still shown first, with its weather gaps as advice rather than failures", async () => {
    const c = await ask("chicago-work-snow", "romantic");
    expect(c.status).toBe("ok");
    expect(c.recommendations[0]!.concept.aesthetic).toBe("romantic");
    expect(c.validation.outfits?.passed).toBe(true);
    const advice = c.recommendations[0]!.weatherAdvice!;
    expect(advice.note).toMatch(/style you asked for/);
    expect(advice.gaps.map((g) => g.constraint)).toContain("rain_protection");
    // Only the requested look carries advice.
    expect(c.recommendations.slice(1).every((r) => r.weatherAdvice === undefined)).toBe(true);
  });

  it("is shown first even when every climate it claims is far from today's", async () => {
    // Relaxed coastal claims only warm and hot; Chicago snow is cold. It used to be dropped with a note.
    const c = await ask("chicago-work-snow", "relaxed-coastal");
    expect(c.recommendations[0]!.concept.aesthetic).toBe("relaxed-coastal");
    expect(c.selection!.notes.join("\n")).toMatch(/relaxed-coastal is kept as the best bet although unsuited to cold weather/);
    expect(c.status).toBe("ok");
    expect(c.recommendations[0]!.weatherAdvice?.gaps.length).toBeGreaterThan(0);
  });

  it("is followed by a weather-ready version of the same style and the style that best suits the weather", async () => {
    const c = await ask("chicago-work-snow", "romantic");
    const kinds = c.weatherAlternatives.map((a) => a.kind);
    expect(kinds).toEqual(["weather_ready", "weather_first"]);
    const [ready, first] = c.weatherAlternatives;

    // Same concept, only the weather pieces borrowed; it now passes every check.
    expect(ready!.concept.id).toBe(c.recommendations[0]!.concept.id);
    expect(ready!.outfit.aesthetic).toBe("romantic");
    expect(ready!.borrowed.length).toBeGreaterThan(0);
    expect(ready!.note).toMatch(/Your romantic look, ready for the/);
    expect(ready!.outfit.id).not.toBe(c.recommendations[0]!.outfit.id);

    // A different style, not already among the three looks.
    expect(c.recommendations.map((r) => r.concept.aesthetic)).not.toContain(first!.concept.aesthetic);
    expect(first!.note).toMatch(/suits today's weather best/);

    for (let i = 0; i < c.weatherAlternatives.length; i++) {
      expect(alternativeIssues(c, i), c.weatherAlternatives[i]!.kind).toEqual([]);
      const { id: _i, conceptId: _c, knowledgeVersion: _k, garments, ...rest } = c.weatherAlternatives[i]!.outfit;
      expect(outfitDraftSchema.safeParse({ ...rest, garments: garments.map(({ id: _g, ...g }) => g) }).success).toBe(true);
    }
  });

  it("makes no extra model calls", async () => {
    const template = await ask("chicago-work-snow", "romantic");
    expect(template.diagnostics.totalModelCalls).toBe(0);
    // With a model writing the outfits, alternatives are still template-built: calls stay within the 5-call budget.
    const { recommendations } = template;
    const json = JSON.stringify({ outfits: toOutfitDrafts(recommendations.map((r) => r.outfit)) });
    const model = new ScriptedModel([json]);
    const c = await ask("chicago-work-snow", "romantic", { outfitWriter: new ModelOutfitWriter(model, "m"), sleep: async () => {} });
    expect(c.diagnostics.outfits?.generationMode).toBe("model");
    expect(c.weatherAlternatives.map((a) => a.kind)).toContain("weather_ready");
    expect(c.diagnostics.totalModelCalls).toBeLessThanOrEqual(5);
    expect(model.prompts.length).toBe(c.diagnostics.outfits!.modelCalls + (c.diagnostics.curation?.modelCalls ?? 0));
  });
});

describe("weather alternatives appear only on a weather gap", () => {
  it("never appear for the 20 benchmark fixtures", async () => {
    for (const s of scenarios) {
      const c = await recommend(s.context, store, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf: AS_OF, region: regionForScenario(s) });
      expect(c.weatherAlternatives, s.id).toEqual([]);
      expect(c.recommendations.every((r) => r.weatherAdvice === undefined), s.id).toBe(true);
    }
  });

  it("never appear for a requested style that copes with the weather", async () => {
    const c = await ask("chicago-work-snow", "quiet-luxury");
    expect(c.recommendations[0]!.concept.aesthetic).toBe("quiet-luxury");
    expect(c.weatherAlternatives).toEqual([]);
  });
});

describe("a requested look's weather gap that its own style can fill", () => {
  // Advice is for gaps the style cannot fill. When the style has the piece, a missing one is the writer's
  // mistake: it is revised, and a revision never adds one (both slipped through when gaps became advice).
  const coldRain = async () => {
    const opts = { reviseBelow: 4 } as const;
    const first = toOutfitDrafts((await ask("nyc-work-cold-rain", "quiet-luxury", { curate: false })).recommendations.map((r) => r.outfit));
    const repaired = toOutfitDrafts((await ask("nyc-work-cold-rain", "quiet-luxury", opts)).recommendations.map((r) => r.outfit));
    // Quiet luxury has a water-repellent coat; this swaps it for its dense wool coat, which is not rain-capable.
    const dropRainCoat = (ds: typeof first) =>
      ds.map((d) => (d.role !== "best_bet" ? d : { ...d, garments: d.garments.map((g) => (g.layer !== "outer" ? g : { ...g, type: "double-faced wool coat", material: "wool", name: g.name.replace(g.type, "double-faced wool coat") })) }));
    return { first, repaired, dropRainCoat };
  };

  it("is revised when a model leaves it out", async () => {
    const { first, dropRainCoat } = await coldRain();
    const model = new ScriptedModel([JSON.stringify({ outfits: dropRainCoat(first) }), JSON.stringify({ outfits: first })]);
    const c = await ask("nyc-work-cold-rain", "quiet-luxury", { outfitWriter: new ModelOutfitWriter(model, "m"), sleep: async () => {} });
    expect(c.diagnostics.outfits).toMatchObject({ generationMode: "model", modelCalls: 2, revisions: 1 });
    expect(model.prompts[1]).toContain("missing_constraint");
    expect(c.recommendations[0]!.weatherAdvice).toBeUndefined();
    expect(c.validation.outfits?.advisories).toEqual([]);
  });

  it("is never introduced by a curation revision, however it scores", async () => {
    const { first, repaired, dropRainCoat } = await coldRain();
    const model = new ScriptedModel([JSON.stringify({ outfits: first }), JSON.stringify({ outfits: dropRainCoat(repaired) })]);
    const c = await ask("nyc-work-cold-rain", "quiet-luxury", { outfitWriter: new ModelOutfitWriter(model, "m"), reviseBelow: 4, sleep: async () => {} });
    expect(c.diagnostics.curation?.mode).toBe("model_revision");
    expect(c.quality!.revisedRoles).not.toContain("best_bet");
    expect(c.recommendations[0]!.outfit.garments.some((g) => g.type === "double-faced wool coat")).toBe(false);
    expect(c.recommendations[0]!.weatherAdvice).toBeUndefined();
  });
});

describe("a revision may remove weather gaps, never trade them", () => {
  // Without an outer layer the outer-layer protection checks are skipped, so dropping an inadequate coat
  // swaps its gaps for one missing_outer_layer: fewer or as many gaps by count, but a coat lost.
  const snow = async () => {
    const first = toOutfitDrafts((await ask("chicago-work-snow", "romantic", { curate: false })).recommendations.map((r) => r.outfit));
    const repaired = toOutfitDrafts((await ask("chicago-work-snow", "romantic", { reviseBelow: 4 })).recommendations.map((r) => r.outfit));
    const noCoat = (ds: typeof first) => ds.map((d) => (d.role !== "best_bet" ? d : { ...d, garments: d.garments.filter((g) => g.layer !== "outer") }));
    return { first, repaired, noCoat };
  };
  const hasCoat = (c: RecommendationCollection) => c.recommendations[0]!.outfit.garments.some((g) => g.layer === "outer");

  it("in curation", async () => {
    const { first, repaired, noCoat } = await snow();
    const model = new ScriptedModel([JSON.stringify({ outfits: first }), JSON.stringify({ outfits: noCoat(repaired) })]);
    const c = await ask("chicago-work-snow", "romantic", { outfitWriter: new ModelOutfitWriter(model, "m"), reviseBelow: 4, sleep: async () => {} });
    expect(c.diagnostics.curation?.mode).toBe("model_revision");
    expect(hasCoat(c)).toBe(true);
    expect(c.validation.outfits?.advisories.map((a) => a.code)).not.toContain("missing_outer_layer");
  });

  it("in composition", async () => {
    const { first, noCoat } = await snow();
    // A coat with neither rain nor cold protection (two gaps); the revision drops it (one gap).
    const duster = first.map((d) => (d.role !== "best_bet" ? d : { ...d, garments: d.garments.map((g) => (g.layer !== "outer" ? g : { ...g, type: "linen duster", material: "linen", name: g.name.replace(g.type, "linen duster") })) }));
    const model = new ScriptedModel([JSON.stringify({ outfits: duster }), JSON.stringify({ outfits: noCoat(duster) })]);
    const c = await ask("chicago-work-snow", "romantic", { outfitWriter: new ModelOutfitWriter(model, "m"), curate: false, sleep: async () => {} });
    expect(c.diagnostics.outfits?.modelCalls).toBe(2);
    expect(hasCoat(c)).toBe(true);
  });
});

describe("weather alternatives for two requested looks", () => {
  it("have distinct ids", async () => {
    // Bohemian and romantic both stated in Denver snow: both looks carry advice, so each gets its own alternatives.
    const s = scenario("denver-home-snow");
    const context = { ...s.context, preferences: { ...s.context.preferences, preferredAesthetics: ["bohemian", "romantic"] } };
    const c = await recommend(context, store, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf: AS_OF, region: regionForScenario(s) });
    expect(c.weatherAlternatives.filter((a) => a.kind === "weather_first").map((a) => a.follows)).toEqual(["best_bet", "adjacent"]);
    const unique = (xs: string[]) => expect(new Set(xs).size, xs.join(", ")).toBe(xs.length);
    unique(c.weatherAlternatives.filter((a) => a.kind === "weather_first").map((a) => a.concept.id));
    unique(c.weatherAlternatives.map((a) => a.outfit.id));
    unique(c.weatherAlternatives.flatMap((a) => a.outfit.garments.map((g) => g.id)));
  });
});

describe("a requested style that does not suit the occasion", () => {
  it("is still not shown first (open decision, BUG-20261128-29df)", async () => {
    // Sport-luxe at a formal event: formality, not weather. Today's behavior, pinned until the owner decides.
    const c = await ask("miami-formal-warm", "sport-luxe");
    expect(c.recommendations[0]!.concept.aesthetic).not.toBe("sport-luxe");
    expect(c.selection!.notes.join("\n")).toMatch(/stated preference sport-luxe does not suit this context: formality/);
  });
});
