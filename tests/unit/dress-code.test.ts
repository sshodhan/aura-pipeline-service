import { describe, expect, it } from "vitest";

import { dressLevel, NOT_FORMAL, TOO_CASUAL, garmentText } from "../../src/engine/garments";
import { interpretContext } from "../../src/engine/context";
import { TemplateOutfitWriter } from "../../src/engine/outfit-writer";
import { recommend } from "../../src/engine/recommend";
import { TemplateConceptWriter } from "../../src/engine/writer";
import type { RecommendationContext } from "../../src/baseline/fixtures";
import { AS_OF, store } from "./engine-helpers";

const plan = (occasion: string, lifestyle = "casual", temperatureC = 24): RecommendationContext => ({ requestId: "t", city: "Seattle", occasion, lifestyle, weather: { temperatureC, condition: "Cloudy" } });
const signals = (occasion: string, lifestyle?: string) => interpretContext(plan(occasion, lifestyle), store, { asOf: AS_OF }).signals;
const looks = async (c: RecommendationContext) => recommend(c, store, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf: AS_OF });

describe("a stated dress code", () => {
  it.each([
    ["Black tie gala", [4, 5], 5],
    ["Birthday dinner, cocktail attire", [4, 5], 4],
    ["Housewarming, cocktail attire", [4, 5], 4],
    ["Conference, business formal", [4, 5], 4],
    ["Dinner, business casual", [3, 4], 3],
    ["Party, smart casual", [3, 4], 3],
  ])("%s sets the formality, whatever the lifestyle", (occasion, band, target) => {
    for (const lifestyle of ["casual", "professional", "athletic"]) {
      expect(signals(occasion, lifestyle)).toMatchObject({ formalityBand: band, targetFormality: target, strictFormality: true });
    }
  });

  it("is ignored when it's denied, only nearby in time, or another sense", () => {
    for (const occasion of ["Dinner, not black tie", "Cocktails after work", "Dinner"]) {
      expect(signals(occasion)).not.toHaveProperty("dressCode");
      // An evening out aims at 3 (plan-character.ts), not at the 4 a cocktail code asks for.
      expect(signals(occasion).targetFormality).toBe(3);
    }
  });

  it("is read however it's written, and not when it's waved off", () => {
    const code = (occasion: string) => signals(occasion).dressCode ?? null;
    expect(["Smart-casual dinner", "Business-casual conference", "Cocktail-attire wedding", "Dress code: cocktail", "Black-tie gala"].map(code)).toEqual(["smart_casual", "business_casual", "cocktail", "cocktail", "black_tie"]);
    expect(["Dinner, not quite black tie", "Dinner, doesn't need to be cocktail attire", "Dinner, I don't want business casual", "No dress code, just dinner"].map(code)).toEqual([null, null, null, null]);
  });

  it("isn't read from an earlier event", () => {
    // The occasion reader still calls this plan formal; only the code is checked here.
    expect(signals("Drinks after a black tie event")).not.toHaveProperty("dressCode");
  });

  it("leaves sport in sportswear", () => {
    expect(signals("Playing tennis, smart casual")).toMatchObject({ occasionKind: "athletic", targetFormality: 1 });
  });

  it("names the code, not the occasion, as the reason", () => {
    const { constraints } = interpretContext(plan("Birthday dinner, cocktail attire"), store, { asOf: AS_OF });
    expect(constraints.find((c) => c.code === "formality")!.text).toContain("the stated dress code (cocktail)");
  });

  it("dresses every look for cocktail, with a tailored layer on a warm evening", async () => {
    const r = await looks(plan("Birthday dinner, cocktail attire"));
    expect(r.status).toBe("ok");
    for (const { outfit } of r.recommendations) for (const g of outfit.garments) expect(garmentText(g)).not.toMatch(new RegExp(`${TOO_CASUAL.source}|${NOT_FORMAL.source}`));
    expect(r.recommendations[0]!.outfit.garments.some((g) => g.category === "outerwear")).toBe(true);
  });

  it("gives the writer and the validator one rule for how dressed to be", () => {
    expect(dressLevel({ occasionKind: "dinner", dressCode: "cocktail" })).toBe("formal");
    expect(dressLevel({ occasionKind: "dinner", dressCode: "business_formal" })).toBe("business");
    expect(dressLevel({ occasionKind: "formal_event" })).toBe("formal");
    expect(dressLevel({ occasionKind: "office", dressCode: "business_casual" })).toBeNull();
    // A stated code replaces the occasion here too, up or down.
    expect(dressLevel({ occasionKind: "formal_event", dressCode: "smart_casual" })).toBeNull();
    expect(dressLevel({ occasionKind: "formal_event", dressCode: "business_formal" })).toBe("business");
  });
});
