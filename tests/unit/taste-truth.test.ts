import { describe, expect, it } from "vitest";

import type { RecommendationContext } from "../../src/baseline/fixtures";
import { toOutfitDrafts } from "../../src/engine/compose";
import { garmentIndex } from "../../src/engine/garments";
import type { RecommendationCollection } from "../../src/engine/outfit-types";
import { validateOutfits } from "../../src/engine/outfit-validate";
import { ModelOutfitWriter, TemplateOutfitWriter } from "../../src/engine/outfit-writer";
import { recommend } from "../../src/engine/recommend";
import { TASTE_AXES, UNSPECIFIED, axisValues, type TasteLeaning } from "../../src/engine/taste";
import { garmentConflicts, vocabulary, type TasteContext } from "../../src/engine/taste-signals";
import { consumerSlots, fieldOf, outfitHas, outfitHasPassed } from "../../src/engine/traits";
import { TemplateConceptWriter } from "../../src/engine/writer";
import { loadAppScenarios } from "../../src/harness/app-scenarios";
import { violationsOf } from "../../src/harness/taste-report";
import { AS_OF, ScriptedModel, scenario, scenarios, store } from "./engine-helpers";
import { leaning, profile } from "./taste-helpers";

// Phase 5, taste loop: what a look says about learned taste must match what the finished look shows in the
// app's four slots, for every value the contract accepts, not only the values in the taste fixtures.

const run = (context: RecommendationContext) =>
  recommend(context, store, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf: AS_OF });
const cited = (c: RecommendationCollection) => c.recommendations.flatMap((r) => r.outfit.garments.filter((g) => /It follows your/.test(g.why)).map((g) => `${r.role}: ${g.type}`));
/** The looks without their per-request ids. */
const shown = (c: RecommendationCollection) => c.recommendations.map((r) => [r.role, r.concept.aesthetic, r.outfit.garments.map(({ id: _id, ...g }) => g)]);
const index = garmentIndex(store);
const outcome = (c: RecommendationCollection) => c.diagnostics.tasteApplied?.[0]?.outcome;

const EVERY_VALUE = TASTE_AXES.flatMap((axis) => axisValues(axis).map((value) => [axis, value] as const));
// Cold snow (a mid layer under a coat), a stated structured fit, a rain layer over a mid layer, and heat.
const CONTEXTS: [string, RecommendationContext][] = [
  ...["chicago-work-snow", "boston-dinner-cold", "nyc-work-cold-rain"].map((id): [string, RecommendationContext] => [id, scenario(id).context]),
  ["dubai-hot-errands", loadAppScenarios().find((s) => s.id === "dubai-hot-errands")!.context],
];

describe("tasteApplied reads the finished looks before it gives a reason", () => {
  // The three requests where a leaning the engine had set aside was in the look anyway.
  it.each(["miami-formal-warm", "boston-dinner-cold", "seattle-active-cool"])("%s: a leaning is honored exactly when its look carries it, a pass exactly when none does", async (id) => {
    const { context } = scenario(id);
    const wrong: string[] = [];
    for (const [axis, value] of EVERY_VALUE.filter(([, v]) => v !== UNSPECIFIED)) {
      for (const kind of ["confirmed", "tentative", "pass"] as const) {
        const c = await run({ ...context, taste: kind === "pass" ? profile([], [leaning(axis, value)]) : profile([leaning(axis, value, kind)]) });
        const has = (role: string) => c.recommendations.some((r) => r.role === role && outfitHas(r.outfit.garments, axis, value));
        const expected = kind === "pass" ? !c.recommendations.some((r) => outfitHasPassed(r.outfit.garments, axis, value)) : has(kind === "confirmed" ? "best_bet" : "exploration");
        if ((outcome(c) === "honored") !== expected) wrong.push(`${kind} ${axis}=${value}: ${outcome(c)}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("holds for a model that ships a shape the stated fit rules out", async () => {
    const { context } = loadAppScenarios().find((s) => s.id === "nyc-unknown-taste")!;
    const request = { ...context, preferences: { ...context.preferences, fit: "slim" }, taste: profile([leaning("lowerBody.silhouette", "wide")]) };
    const base = await run(request);
    expect(outcome(base)).toBe("overridden:stated_fit");
    const outfits = toOutfitDrafts(base.recommendations.map((r) => r.outfit));
    const trousers = outfits[0]!.garments.find((g) => g.category === "bottom")!;
    Object.assign(trousers, { type: "wide-leg wool trousers", name: `${trousers.color} wide-leg wool trousers`, material: "wool" });
    const model = new ScriptedModel([JSON.stringify({ outfits })]);
    const c = await recommend(request, store, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new ModelOutfitWriter(model, "scripted"), asOf: AS_OF });
    expect(c.recommendations[0]!.outfit.garments.map((g) => g.type)).toContain("wide-leg wool trousers");
    expect(outcome(c)).toBe("honored");
  });
});

// BUG-20261224-79c0. The patterns are written out here, not read from the engine's word lists, so the test can't agree with itself.
describe("a pass covers what a person would call that garment", () => {
  const PASSED = [
    // The last pattern is what the app's own lists sort elsewhere: a "trench coat" is a trench.
    ["footwear.family", "sneakers", /sneaker|trainer|runner|running shoe|high-top/, /^$/],
    ["footwear.family", "lace-ups", /derby|derbies|oxfords|brogue/, /boots/],
    ["baseLayer.family", "knit", /sweater|knit|roll-?neck|turtleneck|(cashmere|merino) crewneck/, /polo|tee|vest|dress/],
    ["outerwear.family", "coat", /\bcoat|overcoat|duster|\bmac\b/, /trench/],
  ] as const;

  it.each(PASSED)("%s=%s is never reported as honored while a look shows one, on all 26 scenarios", async (axis, value, named, elsewhere) => {
    const wrong: string[] = [];
    for (const s of [...scenarios, ...loadAppScenarios()]) {
      const c = await run({ ...s.context, taste: profile([], [leaning(axis, value)]) });
      expect(c.status, s.id).toBe((await run(s.context)).status);
      const worn = c.recommendations.map((r) => consumerSlots(r.outfit.garments)[axis.split(".")[0] as "footwear"]?.type ?? "");
      const passed = worn.filter((t) => named.test(t) && !elsewhere.test(t));
      if (passed.length > 0 && outcome(c) === "honored") wrong.push(`${s.id}: ${passed.join(", ")}`);
    }
    expect(wrong).toEqual([]);
  });

  it("swaps trail runners for another shoe when the day allows it, and says so when a model doesn't", async () => {
    const context = loadAppScenarios().find((s) => s.id === "seattle-comfort")!.context;
    const request = { ...context, taste: profile([], [leaning("footwear.family", "sneakers")]) };
    const c = await run(request);
    const shoes = c.recommendations.map((r) => consumerSlots(r.outfit.garments).footwear!.type);
    expect(shoes.filter((t) => /sneaker|runner|high-top/.test(t))).toEqual([]);
    expect(outcome(c)).toBe("honored");

    const outfits = toOutfitDrafts(c.recommendations.map((r) => r.outfit));
    Object.assign(outfits.find((o) => o.aesthetic === "sport-luxe")!.garments.find((g) => g.category === "footwear")!, { type: "water-resistant trail runners", name: "black water-resistant trail runners", material: "synthetic" });
    const model = new ScriptedModel([JSON.stringify({ outfits })]);
    const ignored = await recommend(request, store, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new ModelOutfitWriter(model, "scripted"), asOf: AS_OF });
    expect(ignored.recommendations.map((r) => consumerSlots(r.outfit.garments).footwear!.type)).toContain("water-resistant trail runners");
    expect(outcome(ignored)).toBe("not_honored");
  });
});

describe("a pass gives way to the activity and to the person's other passes", () => {
  const request = (occasion: string, temperatureC: number, condition = "Clear"): RecommendationContext => ({ requestId: "r", city: "New York, NY", occasion, lifestyle: "casual", weather: { temperatureC, condition } });
  const shoes = (c: RecommendationCollection) => c.recommendations.map((r) => consumerSlots(r.outfit.garments).footwear!.type);

  it.each([["trail run", 9], ["running", 0], ["running", 10], ["gym workout", 18], ["yoga class", 18], ["morning run", 25]])(`%s at %s°C: a pass on sneakers doesn't put boots on (BUG-20261224-0ac8)`, async (occasion, t) => {
    const c = await run({ ...request(occasion, t), taste: profile([], [leaning("footwear.family", "sneakers")]) });
    expect(shoes(c).filter((x) => /boot/.test(x))).toEqual([]);
    expect(outcome(c)).toBe("overridden:performance");
  });

  it("a learned liking for boots doesn't put them on for a run either, even in snow, but a snowy hike does (BUG-20261224-0ac8, BUG-20261229-91ad)", async () => {
    const boots = profile([leaning("footwear.family", "boots")]);
    const c = await run({ ...request("trail run", 9), taste: boots });
    expect(shoes(c)).toEqual(shoes(await run(request("trail run", 9))));
    expect(outcome(c)).toBe("overridden:performance");
    expect(shoes(await run({ ...request("trail run", -3, "Snow"), taste: boots })).join()).not.toMatch(/boot/);
    const snow = await run({ ...request("winter hike", -3, "Snow"), taste: boots });
    expect(shoes(snow)[0]).toMatch(/boots/);
    expect(outcome(snow)).toBe("honored");
  });

  it("explains a pass by the constraint when the only other garments are passed too (BUG-20261224-450f)", async () => {
    const outcomes = async (id: string, ...passes: TasteLeaning[]) =>
      (await run({ ...scenario(id).context, taste: profile([], passes) })).diagnostics.tasteApplied!.map((e) => `${e.value}: ${e.outcome}`);
    const both = [leaning("outerwear.family", "trench"), leaning("outerwear.family", "coat")];
    expect(await outcomes("atlanta-work-storm", ...both)).toEqual(["trench: overridden:rain_protection", "coat: overridden:rain_protection"]);
    expect((await outcomes("portland-gala-casual-lifestyle", ...both)).join()).not.toContain("not_honored");
    // A model ships a mac, which a pass on coats covers. Only another outer layer could have replaced it, not a cardigan.
    const request = { ...scenario("atlanta-work-storm").context, taste: profile([], both) };
    const outfits = toOutfitDrafts((await run(request)).recommendations.map((r) => r.outfit));
    for (const o of outfits) Object.assign(o.garments.find((g) => g.category === "outerwear" && g.layer === "outer")!, { type: "water-repellent cotton mac", name: "navy water-repellent cotton mac", material: "cotton gabardine", color: "navy" });
    const c = await recommend(request, store, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new ModelOutfitWriter(new ScriptedModel([JSON.stringify({ outfits }), JSON.stringify({ outfits })]), "scripted"), asOf: AS_OF });
    expect(c.recommendations.map((r) => consumerSlots(r.outfit.garments).outerwear!.type)).toContain("water-repellent cotton mac");
    expect(c.diagnostics.tasteApplied!.map((e) => `${e.value}: ${e.outcome}`)).toContain("coat: overridden:rain_protection");
    expect((await outcomes("seattle-active-cool", leaning("footwear.family", "sneakers"), leaning("footwear.family", "boots"))).join()).not.toContain("not_honored");
  });
});

describe("what a look says about learned taste (template writers)", () => {
  it.each(CONTEXTS)("%s: cites a leaning only when tasteApplied says it is honored, and never breaks the request for it", async (id, context) => {
    const cold = await run(context);
    for (const [axis, value] of EVERY_VALUE) {
      const taste = profile([leaning(axis, value)]);
      const c = await run({ ...context, taste });
      if (outcome(c) !== "honored") expect(cited(c), `${id} ${axis}=${value} is ${outcome(c)}`).toEqual([]);
      expect(violationsOf(taste, c, cold, store), `${id} ${axis}=${value}`).toEqual([]);
    }
  });

  it("accepts no garment the outfit validator would reject: every accepted one, alone and in top-and-bottom pairs, in real looks", async () => {
    const rejected: string[] = [];
    let swaps = 0;
    for (const s of [...scenarios, ...loadAppScenarios()]) {
      const c = await run(s.context);
      const { signals, constraints } = c.interpreted!;
      const ctx: TasteContext = { signals, codes: new Set(constraints.map((x) => x.code)) };
      const looks = toOutfitDrafts(c.recommendations.map((r) => r.outfit));
      const input = { interpreted: c.interpreted!, concepts: c.recommendations.map((r) => r.concept), providedEvidenceIds: [], hasRegionalEvidence: false, hasContemporaryEvidence: false, garments: index };
      const issues = (drafts: typeof looks) => {
        const v = validateOutfits(drafts, input);
        return [...v.issues, ...v.advisories].filter((i) => ["missing_constraint", "missing_outer_layer", "occasion_mismatch"].includes(i.code)).map((i) => `${i.role} ${i.code} ${i.constraint ?? ""} ${i.category ?? ""}`);
      };
      const before = new Set(issues(looks));
      const accepted = vocabulary(store).filter((g) => fieldOf(g) !== null && garmentConflicts(g, ctx, "alternative").length === 0);
      type Swap = [slot: number, garment: (typeof accepted)[number]];
      const check = (i: number, swap: Swap[]) => {
        const swapped = structuredClone(looks);
        for (const [j, g] of swap) swapped[i]!.garments[j] = { ...swapped[i]!.garments[j]!, type: g.type, name: g.type, material: g.material };
        swaps++;
        for (const issue of issues(swapped)) if (!before.has(issue)) rejected.push(`${s.id}: ${swap.map(([, g]) => g.type).join(" + ")}: ${issue}`);
      };
      const standIns = (worn: { category: string; type: string }) => accepted.filter((x) => x.category === worn.category && (x.layer ?? null) === (index.get(worn.type)?.layer ?? null));
      for (const [i, o] of looks.entries()) o.garments.forEach((worn, j) => standIns(worn).forEach((g) => check(i, [[j, g]])));
      // A rule about the whole outfit can pass every single swap and fail two, so pair every top with every bottom.
      const best = looks[0]!.garments;
      const [top, bottom] = [best.findIndex((g) => g.category === "top" && g.layer === "base"), best.findIndex((g) => g.category === "bottom")];
      if (top < 0 || bottom < 0) continue; // a dress is the whole look, and was swapped above
      for (const t of standIns(best[top]!)) for (const b of standIns(best[bottom]!)) check(0, [[top, t], [bottom, b]]);
    }
    expect(swaps).toBeGreaterThan(1000);
    expect([...new Set(rejected)]).toEqual([]);
  });

  it("keeps a pass from swapping a breathable top for a wool one in the heat", async () => {
    // Found by random profiles: passes on relaxed shapes put a merino roll-neck in warm rain and the request failed.
    const context = { ...scenario("atlanta-work-storm").context, preferences: { preferredAesthetics: ["relaxed-metropolitan-tailoring"] } };
    const taste = profile([], [leaning("baseLayer.silhouette", "relaxed"), leaning("lowerBody.silhouette", "relaxed")]);
    expect((await run(context)).status).toBe("ok");
    const c = await run({ ...context, taste });
    expect(c.validation.outfits!.issues).toEqual([]);
    expect(c.status).toBe("ok");
  });

  it("reports a pass as not honored only when another garment would do the same job", async () => {
    // A half-zip is not a jacket, but it can't replace the shell on a cool trail run.
    const c = await run({ ...scenario("seattle-active-cool").context, taste: profile([], [leaning("outerwear.family", "jacket")]) });
    expect(outcome(c)).toMatch(/^overridden:/);
  });

  it("does not credit a mid layer the app never shows, or a shape the stated fit replaced", async () => {
    // The cardigan is under the coat, and the app's outerwear slot is the coat.
    const layered = await run({ ...scenario("nyc-work-cold-rain").context, taste: profile([leaning("outerwear.family", "cardigan")]) });
    expect(outcome(layered)).toBe("not_applicable");
    expect(cited(layered)).toEqual([]);
    // The stated structured fit replaces the trousers' own straight one.
    const fitted = await run({ ...scenario("boston-dinner-cold").context, taste: profile([leaning("lowerBody.silhouette", "straight")]) });
    expect(outcome(fitted)).toBe("not_applicable");
    expect(cited(fitted)).toEqual([]);
  });

  it("does not act on `unspecified`: it means the classifier could not tell, so it is not a taste", async () => {
    const context = scenario("nyc-casual-hangout-cool").context;
    const cold = await run(context);
    for (const axis of TASTE_AXES) {
      const l: TasteLeaning = leaning(axis, UNSPECIFIED);
      for (const taste of [profile([l]), profile([{ ...l, strength: "tentative" }]), profile([], [l])]) {
        const c = await run({ ...context, taste });
        expect(shown(c), axis).toEqual(shown(cold));
        expect(JSON.stringify([c.recommendations, c.interpreted]), axis).not.toContain(UNSPECIFIED);
      }
    }
    // Beside a leaning the engine can act on, it is reported as set aside and the other one still counts.
    const other = leaning("lowerBody.family", "jeans");
    const mixed = await run({ ...context, taste: profile([other, leaning("footwear.silhouette", UNSPECIFIED)], [leaning("outerwear.silhouette", UNSPECIFIED)]) });
    expect(mixed.diagnostics.tasteApplied!.filter((e) => e.value === UNSPECIFIED).map((e) => e.outcome)).toEqual(["not_applicable", "not_applicable"]);
    expect(mixed.interpreted!.signals.taste!.confirmed.map((l) => l.value)).toEqual(["jeans"]);
  });
});
