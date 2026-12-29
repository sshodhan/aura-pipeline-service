import { describe, expect, it } from "vitest";

import type { RecommendationContext } from "../../src/baseline/fixtures";
import { interpretContext } from "../../src/engine/context";
import { GARMENT_PATTERNS as P, garmentIndex, garmentText, gripsSnow } from "../../src/engine/garments";
import { readOccasion } from "../../src/engine/occasion";
import { TemplateOutfitWriter } from "../../src/engine/outfit-writer";
import { recommend } from "../../src/engine/recommend";
import { TemplateConceptWriter } from "../../src/engine/writer";
import { AS_OF, store } from "./engine-helpers";
import { leaning, profile } from "./taste-helpers";

// Two findings of the app's style review of 2026-12-29, checked here: run club in the cold and interviews in the heat.

const plan = (occasion: string, temperatureC: number, condition: string, genderExpression = "female", avoidedItems: string[] = [], over: Partial<RecommendationContext> = {}): RecommendationContext =>
  ({ requestId: "t", city: "Phoenix", occasion, lifestyle: "casual", demographics: { genderExpression, ageRange: "25-35" }, weather: { temperatureC, condition }, preferences: avoidedItems.length ? { avoidedItems } : {}, ...over }) as RecommendationContext;
const looks = (c: RecommendationContext) => recommend(c, store, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf: AS_OF });
const kind = (occasion: string) => readOccasion(occasion.toLowerCase())?.kind;
type Collection = Awaited<ReturnType<typeof looks>>;
const types = (c: Collection) => c.recommendations.map((r) => r.outfit.garments.map((g) => g.type).join(", "));

describe("a cold workout is dressed for the workout (BUG-20261229-91ad)", () => {
  const COLD = [[-10, "Snow"], [-2, "Snow"], [-2, "Clear"], [3, "Rain"]] as const;

  it("every piece but the hat is sports clothing, and nobody runs in boots, a parka, a skirt or a dress", async () => {
    for (const occasion of ["Run club", "Morning run", "Marathon", "Gym", "Yoga"]) for (const [t, condition] of COLD) for (const who of ["female", "male", "non-binary"]) {
      const c = await looks(plan(occasion, t, condition, who));
      expect([c.status, c.recommendations.length], `${occasion} ${t} ${condition}`).toEqual(["ok", 3]);
      for (const look of types(c)) expect(look, `${occasion} ${t} ${condition}`).not.toMatch(/boot|parka|skirt|dress|puffer|jeans/);
      for (const g of c.recommendations.flatMap((r) => r.outfit.garments)) {
        if (g.category === "footwear") expect(garmentText(g)).toMatch(P.athleticFootwear);
        if (g.category === "outerwear") expect(garmentText(g)).toMatch(P.technical);
      }
    }
  }, 30_000);

  it("a cold run opens on running tights, but not for someone who may be under 18", async () => {
    expect(types(await looks(plan("Run club", -2, "Clear")))[0]).toContain("running tights");
    const teen = await looks(plan("Run club", -2, "Clear", "female", [], { demographics: { ageRange: "13-17" } } as Partial<RecommendationContext>));
    expect(types(teen).join()).not.toContain("tights");
  });

  it("a hike in snow keeps its boots", async () => {
    for (const look of types(await looks(plan("Hike", -2, "Snow")))) expect(look).toMatch(/boots/);
  });

  it("with trousers ruled out the stand-in is still something to run in", async () => {
    for (const [who, piece] of [["female", /insulated running skirt/], ["male", /running shorts|trail shorts/]] as const) {
      const c = await looks(plan("Run club", -2, "Snow", who, ["trousers"]));
      for (const look of types(c)) expect(look).toMatch(piece);
    }
  });

  it("only a workout may meet snow in sports shoes, and they must handle the wet", () => {
    const of = (type: string) => garmentIndex(store).get(type)!;
    expect(gripsSnow(of("water-resistant trail runners"), { exercise: "run" })).toBe(true);
    expect(gripsSnow(of("knit running shoes"), { exercise: "run" })).toBe(false);
    expect(gripsSnow(of("water-resistant trail runners"), { exercise: "hike" })).toBe(false);
    expect(gripsSnow(of("water-resistant trail runners"), {})).toBe(false);
  });

  it.each([["Run club", "run"], ["5k race", "run"], ["Hike", "hike"], ["Pilates", "training"], ["Dinner", undefined]])("%s is %s", (occasion, exercise) =>
    expect(interpretContext(plan(occasion, 10, "Clear"), store, { asOf: AS_OF }).signals.exercise).toBe(exercise));
});

describe("a marathon is a race unless it is something else (BUG-20261229-af7a)", () => {
  it.each([
    ["Marathon", "athletic"], ["my first half marathon", "athletic"], ["Triathlon", "athletic"], ["parkrun", "athletic"],
    ["movie marathon", "outing"], ["netflix marathon", "home"], ["marathon party", "party"], ["watching the marathon", "outing"],
    ["cheering at the marathon", "outing"], ["post-marathon brunch", "brunch"],
  ])("%s: %s", (occasion, expected) => expect(kind(occasion)).toBe(expected));
});

describe("a working day in the heat (BUG-20261229-a5e7)", () => {
  const HOT = [28, 33, 38];

  it("has a light, closed-shoe, bareheaded look every time, and nothing heavy", async () => {
    for (const occasion of ["Interview", "Big meeting", "Conference", "Office", "First day at work"]) for (const t of HOT) for (const who of ["female", "male"]) for (const limits of [[], ["leather"]]) {
      const c = await looks(plan(occasion, t, "Clear", who, limits));
      expect([c.status, c.recommendations.length], `${occasion} ${t}`).toEqual(["ok", 3]);
      for (const look of types(c)) expect(look, `${occasion} ${t} ${limits}`).not.toMatch(/sandal|espadrille|western boots|\bhat\b|\bcap\b|corduroy|velvet|tweed/);
      for (const g of c.recommendations.flatMap((r) => r.outfit.garments)) if (/\bwool\b/.test(g.material)) expect(g.material).toBe("tropical wool");
    }
  }, 30_000);

  it("a sun hat comes back when sunglasses are ruled out", async () => {
    const c = await looks(plan("Interview", 38, "Clear", "male", ["sunglasses"]));
    expect(c.status).toBe("ok");
    expect(types(c).join()).toMatch(/hat|cap/);
  });

  it("someone who passed on loafers still isn't sent to an interview in sandals", async () => {
    const taste = profile([], [leaning("footwear.family", "loafers")]);
    for (const occasion of ["Interview", "Office"]) {
      const c = await looks(plan(occasion, 38, "Clear", "male", [], { taste, preferences: { preferredAesthetics: ["romantic"] } } as Partial<RecommendationContext>));
      expect([c.status, c.errors], occasion).toEqual(["ok", []]);
      expect(c.diagnostics.tasteApplied?.length, occasion).toBeGreaterThan(0);
      expect(types(c).join(), occasion).not.toMatch(/sandal|espadrille/);
    }
  });

  it("the jacket is carried outdoors, not worn there", async () => {
    const c = await looks(plan("Interview", 38, "Clear", "male"));
    const text = JSON.stringify(c.recommendations.map((r) => r.outfit));
    expect(text).toContain("put it on when you arrive");
    expect(text).not.toMatch(/on outdoors, off indoors|comes off when it warms up/);
  });

  it("sandals are fine at a summer wedding", async () => {
    const { tooCasualFor } = await import("../../src/engine/garments");
    const sandals = { category: "footwear", type: "leather sandals", material: "leather" };
    expect([tooCasualFor("business", sandals), tooCasualFor("formal", sandals), tooCasualFor(null, sandals)]).toEqual([true, false, false]);
  });
});
