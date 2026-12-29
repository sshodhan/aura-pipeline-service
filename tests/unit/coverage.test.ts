import { describe, expect, it } from "vitest";

import { BODY_PARTS, type BodyPart, type RecommendationContext } from "../../src/baseline/fixtures";
import { interpretContext } from "../../src/engine/context";
import { leavesBare, readCover } from "../../src/engine/coverage";
import { exclusionsOf } from "../../src/engine/exclusions";
import { garmentIndex, isBaseTop, vocabularyOption } from "../../src/engine/garments";
import { TemplateOutfitWriter } from "../../src/engine/outfit-writer";
import { buildConceptPrompt } from "../../src/engine/prompt";
import { outfitIssues } from "../../src/engine/outfit-validate";
import { recommend } from "../../src/engine/recommend";
import { TemplateConceptWriter } from "../../src/engine/writer";
import { AS_OF, store } from "./engine-helpers";

const WEATHER = [[-3, "Snow"], [8, "Rain"], [15, "Cloudy"], [31, "Sunny"]] as const;
const plan = (occasion: string, preferences: RecommendationContext["preferences"], [temperatureC, condition]: readonly [number, string] = [15, "Cloudy"], genderExpression = "female") =>
  ({ requestId: "t", city: "Seattle", occasion, lifestyle: "casual", weather: { temperatureC, condition }, demographics: { genderExpression, ageRange: "25-35" }, preferences }) as RecommendationContext;
const looks = (c: RecommendationContext) => recommend(c, store, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf: AS_OF });
const read = (occasion: string, preferences: RecommendationContext["preferences"] = {}) => interpretContext(plan(occasion, preferences), store, { asOf: AS_OF });
const index = garmentIndex(store);

describe("reading what someone keeps covered", () => {
  it.each<[string, BodyPart[]]>([
    ["Cover my arms", ["arms"]],
    ["I keep my arms and knees covered", ["arms", "knees"]],
    ["my shoulders, arms are always covered", ["shoulders", "arms"]],
    ["no bare legs", ["legs"]],
    ["don't show my legs", ["legs"]],
    ["nothing sleeveless", ["arms"]],
    ["no short sleeves", ["arms"]],
    ["long sleeves only", ["arms"]],
    ["nothing strapless", ["shoulders"]],
    ["skirts below the knee", ["knees"]],
    ["nothing above the knee", ["knees"]],
    ["I don't need to cover my arms", []],
    ["not covering my arms", []],
    ["I don't like long sleeves", []],
    ["cover band concert", []],
    ["no denim", []],
  ])("%s", (text, parts) => expect(readCover(text).parts).toEqual(parts));

  it("reads the request's list, the limits and the plan, as one hard constraint", () => {
    for (const i of [read("Dinner", { keepCovered: ["arms"] }), read("Dinner", { avoidedItems: ["Cover my arms"] }), read("Dinner, keep my arms covered")]) {
      expect(i.signals.keepCovered).toEqual(["arms"]);
      expect(i.signals.avoidedItems).toBeUndefined();
      expect(i.constraints.map((c) => c.code)).toContain("keep_covered");
      expect(i.unknowns.filter((u) => /word for word|Not used/.test(u))).toEqual([]);
    }
    expect(read("Dinner").signals).not.toHaveProperty("keepCovered");
  });

  it("keeps the other limits in the same sentence", () => {
    const i = read("Dinner", { avoidedItems: ["no bare legs, leather or wool"] });
    expect([i.signals.keepCovered, i.signals.avoidedItems]).toEqual([["legs"], ["leather", "wool"]]);
  });

  it("keeps a color or an unknown word listed beside it, and drops the filler", () => {
    const i = read("Dinner", { avoidedItems: ["cover my arms please, red, sequins", "no bare legs and toggles"] });
    expect([i.signals.keepCovered, i.signals.avoidedColors, i.signals.avoidedItems]).toEqual([["arms", "legs"], ["red"], ["sequins", "toggles"]]);
  });

  it("says that covering hair can't be done", () => {
    const i = read("Dinner", { avoidedItems: ["cover my hair"] });
    expect(i.signals.keepCovered).toBeUndefined();
    expect(i.unknowns).toContain(`Can't be followed yet: "cover my hair"`);
  });
});

describe("the looks", () => {
  it("every base top, bottom and dress says what it covers", () => {
    for (const g of index.values()) {
      if (isBaseTop(g) || g.category === "dress") expect(g.sleeve, g.type).toBeDefined();
      if (g.category === "bottom" || g.category === "dress") expect(g.hem, g.type).toBeDefined();
      // A name that states it agrees with the tag.
      if (/long-sleeve/.test(g.type)) expect(g.sleeve, g.type).toBe("long");
      if (/\bshorts\b/.test(g.type)) expect(g.hem, g.type).toBe("short");
      if (/\bmidi\b/.test(g.type)) expect(g.hem, g.type).toBe("midi");
    }
  });

  it.each(WEATHER)("at %s°C, %s: nobody's look leaves bare what they keep covered, and the request still passes", async (temperatureC, condition) => {
    for (const occasion of ["Coffee", "Office", "Dinner date", "Wedding guest", "Black tie gala", "Morning run"])
      for (const keepCovered of [["arms"], ["knees"], ["legs"], ["shoulders"], ["arms", "legs"]] as BodyPart[][])
        for (const who of ["female", "male"]) {
          const r = await looks(plan(occasion, { keepCovered }, [temperatureC, condition], who));
          const at = `${occasion} ${keepCovered} ${who}`;
          expect(r.status, `${at}: ${r.errors.join("; ")}`).toBe("ok");
          for (const { outfit } of r.recommendations)
            for (const g of outfit.garments) {
              const tags = vocabularyOption(index, g.type);
              for (const part of keepCovered) expect(leavesBare({ ...g, sleeve: tags?.sleeve, hem: tags?.hem }, part), `${at}: ${g.type}`).toBe(false);
            }
        }
  });

  it("changes nothing for a request that doesn't ask", async () => {
    const names = async (p: RecommendationContext["preferences"]) => (await looks(plan("Office", p))).recommendations.flatMap((x) => x.outfit.garments.map((g) => g.name));
    expect(await names({ keepCovered: [] })).toEqual(await names({}));
  });
});

describe("a look a model wrote", () => {
  const top = (type: string, over = {}) => ({ category: "top", layer: "base", type, material: "cotton", ...over });
  it("is judged by its wording, and an undescribed dress or skirt counts as bare", () => {
    expect(["short-sleeve shirt", "tank top", "ribbed tee", "three-quarter-sleeve blouse", "elbow-length sleeve blouse", "3/4 sleeve top"].filter((t) => !leavesBare(top(t), "arms"))).toEqual([]);
    expect(["poplin shirt", "long-sleeve tee"].map((t) => leavesBare(top(t), "arms"))).toEqual([false, false]);
    expect(leavesBare({ category: "dress", type: "wrap dress", material: "silk" }, "arms")).toBe(true);
    expect(leavesBare({ category: "dress", type: "long-sleeve maxi dress", material: "silk" }, "arms")).toBe(false);
    for (const part of ["knees", "legs"] as const) expect(leavesBare({ category: "bottom", type: "wool skirt", material: "wool" }, part)).toBe(true);
    expect(leavesBare({ category: "outerwear", layer: "mid", type: "sleeveless vest", material: "wool" }, "arms")).toBe(false);
  });

  it("fails when a garment or a tip breaks it", async () => {
    const r = await looks(plan("Office", { keepCovered: ["arms"] }));
    const [first] = r.recommendations;
    const input = { interpreted: r.interpreted!, concepts: r.recommendations.map((x) => x.concept), providedEvidenceIds: first!.outfit.evidenceIds, hasRegionalEvidence: false, hasContemporaryEvidence: false, garments: index };
    const issues = (o: object) => outfitIssues({ ...first!.outfit, ...o } as never, input).filter((i) => i.constraint === "keep_covered").map((i) => i.code);
    expect(issues({})).toEqual([]);
    expect(issues({ proTip: "Roll up the sleeves to the elbow for ease." })).toEqual(["avoided_item"]);
    expect(issues({ garments: first!.outfit.garments.map((g) => (g.layer === "base" ? { ...g, type: "boxy cotton tee", name: `${g.color} boxy cotton tee` } : g)) })).toEqual(["avoided_item"]);
  });

  it("is told the rule only when the request asks", async () => {
    const r = await looks(plan("Office", { keepCovered: ["arms"] }));
    expect(exclusionsOf(r.interpreted!.signals).map((x) => x.phrase)).toEqual(["bare arms"]);
    const prompt = (p: RecommendationContext["preferences"]) => {
      const context = plan("Office", p);
      return buildConceptPrompt({ context, interpreted: interpretContext(context, store, { asOf: AS_OF }), assignments: r.recommendations.map((x) => ({ role: x.concept.role, aesthetic: x.concept.aesthetic })) as never, evidence: [] } as never).text;
    };
    expect(prompt({ keepCovered: ["arms"] })).toContain("keepCovered in the request data are parts of the body");
    expect(prompt({})).not.toContain("keepCovered");
    expect(BODY_PARTS).toHaveLength(4);
  });
});
