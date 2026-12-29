import { describe, expect, it } from "vitest";

import type { RecommendationContext } from "../../src/baseline/fixtures";
import { interpretContext } from "../../src/engine/context";
import { garmentIndex, garmentText, knitAtBlackTie, suitsEvening, templateUsable } from "../../src/engine/garments";
import { renderConceptsAsData } from "../../src/engine/outfit-prompt";
import { TemplateOutfitWriter } from "../../src/engine/outfit-writer";
import { recommend } from "../../src/engine/recommend";
import { TemplateConceptWriter } from "../../src/engine/writer";
import { AS_OF, store } from "./engine-helpers";

type Over = Partial<Omit<RecommendationContext, "weather">>;
const WEATHER = [[-2, "Snow"], [8, "Rain"], [18, "Cloudy"], [31, "Sunny"]] as const;
const plan = (occasion: string, [temperatureC, condition]: readonly [number, string] = WEATHER[2], over: Over = {}): RecommendationContext =>
  ({ requestId: "t", city: "Seattle", occasion, lifestyle: "casual", weather: { temperatureC, condition }, ...over });
const evening = (occasion: string) => interpretContext(plan(occasion), store, { asOf: AS_OF }).signals.evening ?? null;
const looks = (c: RecommendationContext) => recommend(c, store, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf: AS_OF });
const index = garmentIndex(store);
const isEvening = (type: string) => index.get(type.replace("vegan ", ""))?.evening !== undefined;

describe("which plans call for eveningwear", () => {
  it.each([
    ["Black tie gala", "black_tie"],
    ["Charity gala", "black_tie"],
    ["Prom", "black_tie"],
    ["Formal wedding", "black_tie"],
    ["Wedding guest", "cocktail"],
    ["Opera", "cocktail"],
    ["Birthday dinner, cocktail attire", "cocktail"],
    // A stated code beats the event, up or down.
    ["Wedding, black tie", "black_tie"],
    ["Wedding, smart casual", null],
    ["Gala, business formal", null],
    // Dressed for the day, or for grief.
    ["Afternoon wedding", null],
    ["Beach wedding", null],
    ["Funeral", null],
    ["Formal funeral", null],
    ["Formal memorial", null],
    // The word beside the event isn't the event.
    ["Black tie gala at Memorial Hall", "black_tie"],
    ["Gala at Memorial Hall", "black_tie"],
    ["Gala, not a funeral", "black_tie"],
    ["Graduation ceremony", null],
    ["Wedding, not black tie", "cocktail"],
    ["Cocktails after work", null],
    ["Client meeting", null],
    ["Dinner", null],
  ])("%s: %s", (occasion, level) => expect(evening(occasion)).toBe(level));
});

describe("eveningwear in the looks (BUG-20261216-bdf0, BUG-20261228-cc5d)", () => {
  it.each(["Black tie gala", "Prom", "Formal wedding"])("%s: every look has a jacket and trousers made for it, in any weather, and no knitwear", async (occasion) => {
    for (const w of WEATHER) {
      const r = await looks(plan(occasion, w));
      expect(r.status).toBe("ok");
      for (const { outfit } of r.recommendations) {
        const worn = outfit.garments.filter((g) => isEvening(g.type));
        expect(worn.map((g) => g.category)).toEqual(expect.arrayContaining(["top", "outerwear", "bottom"]));
        expect(outfit.garments.filter((g) => knitAtBlackTie(g, { evening: "black_tie" }))).toEqual([]);
        if (w[1] !== "Snow") expect(worn.some((g) => g.category === "footwear")).toBe(true);
      }
    }
  });

  it("dresses a wedding guest for the evening, with a coat over it in the cold", async () => {
    const [first] = (await looks(plan("Wedding guest", [8, "Cloudy"]))).recommendations;
    expect(first!.outfit.garments.filter((g) => isEvening(g.type)).length).toBeGreaterThanOrEqual(3);
    for (const g of first!.outfit.garments.filter((x) => x.layer === "outer")) expect(g.type).toMatch(/coat|trench/);
  });

  it("never reaches a plan that doesn't call for it", async () => {
    for (const occasion of ["Office", "Client meeting", "Dinner date", "Holiday party", "Funeral", "Conference, business formal", "Graduation"])
      for (const w of WEATHER)
        for (const { outfit } of (await looks(plan(occasion, w, { lifestyle: "professional" }))).recommendations) expect(outfit.garments.filter((g) => isEvening(g.type)).map((g) => `${occasion}: ${g.type}`)).toEqual([]);
  });

  it("still obeys what the person ruled out, and dresses a style with no eveningwear of its own", async () => {
    const limited = await looks(plan("Black tie wedding", WEATHER[2], { preferences: { avoidedItems: ["leather", "wool"], avoidedColors: ["black", "white"] } }));
    expect(limited.status).toBe("ok");
    for (const { outfit } of limited.recommendations) {
      for (const g of outfit.garments) {
        expect(["black", "white"]).not.toContain(g.color);
        expect(garmentText(g).replace(/vegan (patent )?leather/g, "")).not.toMatch(/\b(leather|wool)\b/);
      }
    }
    const prep = await looks(plan("Wedding guest, cocktail attire", WEATHER[2], { preferences: { preferredAesthetics: ["preppy"] } }));
    expect(prep.recommendations[0]!.concept.aesthetic).toBe("classic-prep");
    expect(prep.recommendations[0]!.outfit.garments.some((g) => isEvening(g.type))).toBe(true);
  });

  it("reports a black tie look that a limit leaves with only knitwear, instead of passing it", async () => {
    const r = await looks(plan("Black tie gala", [8, "Cloudy"], { preferences: { avoidedItems: ["jackets"] } }));
    expect(r.status).toBe("constraints_unmet");
    expect(r.errors.join(" ")).toContain("daytime knitwear");
  });

  it("puts a stated color on the jacket and keeps the shirt white", async () => {
    const [first] = (await looks(plan("Black tie gala", WEATHER[2], { preferences: { preferredColors: ["burgundy"] } }))).recommendations;
    const color = (layer: string) => first!.outfit.garments.find((g) => g.layer === layer)!.color;
    expect([color("base"), color("mid")]).toEqual(["white", "burgundy"]);
  });
});

describe("three different looks when limits leave few evening pieces", () => {
  it.each([
    ["Black tie gala", 8, "Rain", ["leather", "silk"]],
    ["Black tie gala", 24, "Rain", ["leather", "silk"]],
    ["Prom", 24, "Rain", ["wool", "velvet", "satin"]],
    ["Wedding guest", 24, "Rain", ["leather", "silk"]],
    ["Wedding guest", 33, "Sunny", ["leather", "silk"]],
  ] as const)("%s at %i°C, %s, without %j", async (occasion, t, condition, avoidedItems) => {
    for (const preferredAesthetics of [undefined, ["preppy"], ["minimal"], ["romantic"]]) {
      const r = await looks(plan(occasion, [t, condition], { preferences: { avoidedItems: [...avoidedItems], ...(preferredAesthetics && { preferredAesthetics }) } }));
      expect(r.status, `${preferredAesthetics}: ${r.errors.join("; ")}`).toBe("ok");
    }
  });
});

describe("the vocabulary", () => {
  const all = store.query({ types: ["aesthetic_reference"] }).flatMap(({ evidence: e }) => (e.profile?.garments ?? []).map((g) => ({ g, status: e.editorialStatus })));

  it("holds eveningwear as unapproved drafts, dressy enough for every level it names", () => {
    const pieces = all.filter((x) => x.g.evening);
    expect(pieces.length).toBeGreaterThan(20);
    for (const { g, status } of pieces) {
      expect(status, g.type).toBe("provisional");
      expect(g.formality, g.type).toEqual([4, 5]);
    }
  });

  it("gives one type the same tags in every aesthetic", () => {
    for (const { g } of all.filter((x) => x.g.evening)) expect(index.get(g.type)!.evening).toEqual(g.evening);
  });

  it("isn't offered to a model writer for other plans, and is for these", () => {
    const concepts = [{ role: "best_bet", aesthetic: "quiet-luxury" }] as Parameters<typeof renderConceptsAsData>[0];
    expect(renderConceptsAsData(concepts, store, "n1").text).not.toContain("tuxedo");
    expect(renderConceptsAsData(concepts, store, "n2", [], { evening: "black_tie" }).text).toContain("tuxedo");
    expect(all.filter((x) => templateUsable(x.g) && !suitsEvening(x.g, {})).length).toBeGreaterThan(20);
  });
});
