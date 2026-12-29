import { describe, expect, it } from "vitest";

import type { RecommendationContext } from "../../src/baseline/fixtures";
import { interpretContext } from "../../src/engine/context";
import { garmentIndex, isSkirtOrDress, protectsAgainst, statesWoman, suitsEvening } from "../../src/engine/garments";
import { TemplateOutfitWriter, skirtLookRole } from "../../src/engine/outfit-writer";
import { recommend } from "../../src/engine/recommend";
import { TemplateConceptWriter } from "../../src/engine/writer";
import { AS_OF, store } from "./engine-helpers";

// The owner's decision of 2026-12-28: one of a woman's three looks may have a skirt or a dress (BUG-20261228-26f1).

type Over = Partial<Omit<RecommendationContext, "weather">>;
const COLD = [2, "Cloudy"], RAIN = [8, "Rain"], MILD = [15, "Cloudy"], HOT = [31, "Cloudy"], SNOW = [-3, "Snow"];
const WEATHER = [SNOW, COLD, RAIN, MILD, HOT] as [number, string][];
const PLANS = ["Coffee", "Office", "Interview", "Dinner date", "Wedding guest", "Black tie gala", "Shopping"];
const plan = (occasion: string, [temperatureC, condition]: (string | number)[] = MILD, over: Over = {}, genderExpression: string | undefined = "female"): RecommendationContext =>
  ({ requestId: "t", city: "Seattle", occasion, lifestyle: "casual", weather: { temperatureC, condition }, demographics: { ...(genderExpression && { genderExpression }), ageRange: "25-35" }, ...over }) as RecommendationContext;
const looks = (c: RecommendationContext) => recommend(c, store, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf: AS_OF });
type Collection = Awaited<ReturnType<typeof looks>>;
const skirted = (r: Collection) => r.recommendations.filter((x) => x.outfit.garments.some(isSkirtOrDress));
const pieces = (r: Collection) => r.recommendations.flatMap((x) => x.outfit.garments);

describe("who is offered a skirt or a dress", () => {
  it.each([
    ["female", true], ["Woman", true], ["trans woman", true], ["feminine", true],
    ["male", false], ["man", false], ["non-binary", false], ["nonbinary, feminine", false], ["not a woman", false], ["prefer not to say", false], ["", false], [null, false],
  ])("%s: %s", (stated, yes) => expect(statesWoman(stated)).toBe(yes));

  it("one of a woman's three looks has one, whatever the plan and weather, and the request still passes", async () => {
    for (const occasion of PLANS)
      for (const w of WEATHER) {
        const r = await looks(plan(occasion, w));
        expect(r.status, `${occasion} ${w}: ${r.errors.join("; ")}`).toBe("ok");
        expect(skirted(r).map((x) => x.outfit.role), `${occasion} ${w}`).toHaveLength(1);
      }
  });

  it("nobody else is, and their looks don't depend on what they state", async () => {
    for (const occasion of PLANS) {
      const [man, unstated, nonBinary] = await Promise.all(["male", undefined, "non-binary"].map((g) => looks(plan(occasion, MILD, g === undefined ? { demographics: { ageRange: "25-35" } } : {}, g))));
      for (const r of [man!, unstated!, nonBinary!]) expect(skirted(r)).toEqual([]);
      expect(pieces(man!).map((g) => g.name)).toEqual(pieces(unstated!).map((g) => g.name));
    }
  });

  it("not for exercise or a plan nobody recognized", async () => {
    for (const c of [plan("Morning run"), plan("Zorbing with the llamas")]) expect(skirted(await looks(c))).toEqual([]);
  });
});

describe("what the person says wins", () => {
  it("no dresses leaves a skirt, no skirts leaves a dress, and both leave neither", async () => {
    for (const occasion of PLANS) {
      for (const w of WEATHER) {
        const by = async (avoidedItems: string[]) => skirted(await looks(plan(occasion, w, { preferences: { avoidedItems } }))).flatMap((x) => x.outfit.garments.filter(isSkirtOrDress));
        expect((await by(["dresses"])).filter((g) => g.category === "dress")).toEqual([]);
        expect((await by(["skirts"])).filter((g) => g.category === "bottom")).toEqual([]);
        expect(await by(["skirts", "dresses"])).toEqual([]);
      }
    }
    expect(skirted(await looks(plan("Coffee, no dresses or skirts")))).toEqual([]);
  });

  it("stays valid when she rules out what a skirt look would lean on: tights in the cold, a bag in the heat", async () => {
    for (const occasion of PLANS) {
      for (const [w, avoidedItems] of [[COLD, ["tights"]], [RAIN, ["tights"]], [COLD, ["tights", "trousers"]], [HOT, ["handbags"]], [HOT, ["bags"]], [HOT, ["leather"]], [HOT, ["leather", "silk"]]] as const) {
        const request = (g: string) => plan(occasion, w as (string | number)[], { preferences: { avoidedItems: [...avoidedItems] } }, g);
        const [r, man] = [await looks(request("female")), await looks(request("male"))];
        if (man.status === "ok") expect(r.status, `${occasion} ${w} no ${avoidedItems}: ${r.errors.join("; ")}`).toBe("ok");
        if (avoidedItems[0] === "tights" && avoidedItems.length === 1) expect(skirted(r)).toEqual([]);
      }
    }
  });

  it("keeps avoided colors off the dress", async () => {
    const [look] = skirted(await looks(plan("Dinner date", HOT, { preferences: { avoidedColors: ["black"] } })));
    expect(look!.outfit.garments.map((g) => g.color)).not.toContain("black");
  });
});

describe("a dress is a whole look", () => {
  it("replaces the top and bottom, and the words describe it", async () => {
    let dresses = 0;
    for (const occasion of PLANS)
      for (const w of WEATHER)
        for (const { outfit } of skirted(await looks(plan(occasion, w)))) {
          const dress = outfit.garments.find((g) => g.category === "dress");
          if (!dress) continue;
          dresses++;
          expect(outfit.garments.filter((g) => g.category === "bottom" || (g.category === "top" && g.layer === "base"))).toEqual([]);
          expect(outfit.garments.length).toBeGreaterThanOrEqual(3);
          for (const text of [outfit.colorStrategy, outfit.stylingRationale, outfit.proportionStrategy]) {
            expect(text).toContain(dress.type);
            expect(text).not.toMatch(/\bbottom\b/i);
          }
        }
    expect(dresses).toBeGreaterThan(5);
  });

  it("an evening one never comes with a dinner jacket", async () => {
    for (const occasion of ["Black tie gala", "Prom", "Wedding guest"])
      for (const w of WEATHER)
        for (const { outfit } of skirted(await looks(plan(occasion, w))))
          if (outfit.garments.some((g) => g.category === "dress")) expect(outfit.garments.filter((g) => g.layer === "mid").map((g) => g.type)).toEqual([]);
  });

  it("says to wear tights when it's cold", async () => {
    expect(skirted(await looks(plan("Office", COLD)))[0]!.outfit.proTip).toContain("tights");
  });

  it("in snow comes with boots, a warm rain-proof coat and tights, and not at all when boots or tights are ruled out", async () => {
    const index = garmentIndex(store);
    for (const occasion of ["Office", "Dinner date", "Wedding guest", "Prom"]) {
      const { outfit } = skirted(await looks(plan(occasion, SNOW)))[0]!;
      expect(outfit.garments.find((g) => g.category === "footwear")!.type, occasion).toMatch(/\bboots?\b/);
      const coat = outfit.garments.find((g) => g.layer === "outer")!;
      expect([protectsAgainst(coat, "cold", index), protectsAgainst(coat, "rain", index)], `${occasion}: ${coat.type}`).toEqual([true, true]);
      expect(outfit.proTip).toContain("tights");
      for (const limit of ["boots", "tights"]) expect(skirted(await looks(plan(occasion, SNOW, { preferences: { avoidedItems: [limit] } }))), `${occasion} no ${limit}`).toEqual([]);
    }
  });

  it("leaves out slips and bias cuts for someone who may be under 18", async () => {
    for (const w of [MILD, HOT])
      for (const occasion of ["Prom", "Hanging out with friends"]) {
        const r = await looks(plan(occasion, w, { demographics: { genderExpression: "female", ageRange: "15-18" } }));
        expect(r.status).toBe("ok");
        expect(skirted(r)).toHaveLength(1);
        for (const g of pieces(r)) expect(g.type).not.toMatch(/\b(slip|bias-cut)\b/);
      }
  });

  it("brings no festive print to a funeral", async () => {
    for (const w of WEATHER) for (const x of skirted(await looks(plan("Funeral", w)))) for (const g of x.outfit.garments.filter(isSkirtOrDress)) expect(g.type).not.toMatch(/floral|printed|jacquard|tiered/);
  });
});

describe("which look it is", () => {
  it("the first for an evening date, a party, a wedding or prom, and never for an ordinary day", async () => {
    for (const w of [SNOW, MILD]) {
      for (const occasion of ["Dinner date", "Drinks date", "Anniversary dinner", "Party", "School dance", "Wedding guest", "Beach wedding", "Prom"])
        expect(skirted(await looks(plan(occasion, w))).map((x) => x.outfit.role), `${occasion} ${w}`).toEqual(["best_bet"]);
      for (const occasion of ["Coffee", "Office", "Interview", "Shopping", "Drinks with friends", "Coffee date", "Funeral"])
        expect(skirted(await looks(plan(occasion, w))).map((x) => x.outfit.role), `${occasion} ${w}`).not.toContain("best_bet");
    }
  });

  it("opens on trousers for a date when she rules both out", async () => {
    expect(skirted(await looks(plan("Dinner date", MILD, { preferences: { avoidedItems: ["skirts", "dresses"] } })))).toEqual([]);
  });

  it("doesn't change when the same concepts are written again, and a lone concept gets none", async () => {
    const context = plan("Dinner date");
    const r = await looks(context);
    const interpreted = interpretContext(context, store, { asOf: AS_OF });
    const concepts = r.recommendations.map((x) => x.concept);
    const request = { context, interpreted, concepts, evidence: [], store };
    expect(skirtLookRole(request)).toBe(skirted(r)[0]!.outfit.role);
    expect(skirtLookRole({ ...request, templateHints: { adjacent: { avoidTypes: ["denim midi skirt"] } } })).toBe(skirtLookRole(request));
    expect(skirtLookRole({ ...request, concepts: concepts.slice(1, 2) })).toBeNull();
  });

  it("every style has an everyday skirt or dress, and all are drafts", () => {
    for (const { evidence: e } of store.query({ types: ["aesthetic_reference"] })) {
      expect(e.editorialStatus).toBe("provisional");
      expect(e.profile!.garments!.filter((g) => isSkirtOrDress(g) && suitsEvening(g, {})).length, e.id).toBeGreaterThan(0);
    }
  });
});
