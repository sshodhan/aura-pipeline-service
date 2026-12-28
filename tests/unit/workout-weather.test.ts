import { describe, expect, it } from "vitest";

import type { RecommendationContext } from "../../src/baseline/fixtures";
import { dressesIn, garmentCoverageGaps } from "../../src/engine/garments";
import { readOccasion } from "../../src/engine/occasion";
import { TemplateOutfitWriter } from "../../src/engine/outfit-writer";
import type { RecommendationCollection } from "../../src/engine/outfit-types";
import { recommend } from "../../src/engine/recommend";
import { TemplateConceptWriter } from "../../src/engine/writer";
import { loadKnowledge } from "../../src/knowledge/store";

const store = loadKnowledge();
const ask = (occasion: string, temperatureC: number, condition: string, more: Partial<RecommendationContext> = {}): Promise<RecommendationCollection> =>
  recommend({ requestId: "workout", city: "Austin", occasion, lifestyle: "casual", weather: { temperatureC, condition }, ...more }, store, {
    conceptWriter: new TemplateConceptWriter(),
    outfitWriter: new TemplateOutfitWriter(),
    asOf: "2026-12-28",
  });

/** One temperature per climate band, plus a very hot day. */
const TEMPERATURES = [-5, 9, 17, 24, 31, 38];
const CONDITIONS = ["Clear", "Cloudy", "Rain", "Windy"];
const WORKOUT_WEATHER: [number, string][] = [[-5, "Snow"], [3, "Rain"], [17, "Rain"], [24, "Clear"], [31, "Clear"], [36, "Rain"]];
/** One plan for every occasion kind the engine knows. */
const PLANS: Record<string, string> = {
  athletic: "a run",
  formal_event: "wedding guest",
  business: "client presentation",
  home: "working from home",
  office: "office",
  date: "date night",
  dinner: "dinner with friends",
  brunch: "brunch",
  drinks: "drinks",
  meal_out: "a new restaurant",
  celebration: "graduation",
  party: "party",
  night_out: "dancing",
  live_event: "concert",
  casual_work: "volunteering",
  errands: "errands",
  travel: "travel day",
  study: "class",
  outing: "coffee",
  hangout: "beach day",
};

const short = (c: RecommendationCollection) => (c.status === "ok" && c.recommendations.length === 3 ? null : `${c.status}, ${c.recommendations.length} looks: ${c.errors.join("; ")}`);

describe("three suitable looks in any weather (BUG-20261228-8150)", () => {
  it("the plans below cover every kind the engine names", () => {
    for (const [kind, plan] of Object.entries(PLANS)) expect(readOccasion(plan)?.kind, plan).toBe(kind);
  });

  it("every kind of plan gets three looks that pass, in every climate and condition", async () => {
    const failures: string[] = [];
    for (const plan of Object.values(PLANS)) {
      for (const t of TEMPERATURES) {
        for (const condition of t < 5 ? [...CONDITIONS, "Snow"] : CONDITIONS) {
          const problem = short(await ask(plan, t, condition));
          if (problem) failures.push(`${plan}, ${t}°C ${condition}: ${problem}`);
        }
      }
    }
    expect(failures).toEqual([]);
  }, 60_000);

  it("a workout in a stated style, or by a teen, gets three looks too", async () => {
    const failures: string[] = [];
    for (const [t, condition] of WORKOUT_WEATHER) {
      for (const style of store.aesthetics()) {
        const problem = short(await ask("a run", t, condition, { preferences: { preferredAesthetics: [style] } }));
        if (problem) failures.push(`${style}, ${t}°C ${condition}: ${problem}`);
      }
      const problem = short(await ask("team practice", t, condition, { demographics: { ageRange: "13-17" } }));
      if (problem) failures.push(`teen, ${t}°C ${condition}: ${problem}`);
    }
    expect(failures).toEqual([]);
  }, 30_000);

  it("in the heat, a style made for it still comes first and trail kit comes last", async () => {
    for (const t of [24, 31]) {
      const c = await ask("a run", t, "Clear");
      expect(c.recommendations.map((r) => r.outfit.aesthetic)).toEqual(["sport-luxe", "streetwear", "rugged-utility"]);
      expect(c.recommendations[2]!.outfit.garments.map((g) => g.type)).toEqual([
        "lightweight trail tee",
        "lightweight trail shorts",
        "lightweight trail running shoes",
        "packable trail cap",
      ]);
    }
  });
});

describe("sports kit stays with sport", () => {
  /** Garments every style that owns them tags for formality 1 only (sport-luxe wears its running shorts one step up). */
  const top = new Map<string, number>();
  for (const { evidence } of store.query({ types: ["aesthetic_reference"] })) {
    for (const g of evidence.profile?.garments ?? []) top.set(g.type, Math.max(top.get(g.type) ?? 0, g.formality[1]));
  }
  const kit = new Set([...top].filter(([, level]) => level === 1).map(([type]) => type));

  it("never dresses a day that calls for more, even in a stated style and the heat", async () => {
    expect(kit).toContain("lightweight trail shorts");
    const found: string[] = [];
    for (const [t, condition] of WORKOUT_WEATHER) {
      for (const occasion of ["dinner date", "party", "office", "class", "errands"]) {
        for (const style of ["rugged-utility", "streetwear", "sport-luxe"]) {
          const c = await ask(occasion, t, condition, { preferences: { preferredAesthetics: [style] } });
          for (const o of [...c.recommendations.map((r) => r.outfit), ...c.weatherAlternatives.map((w) => w.outfit)]) {
            for (const g of o.garments) if (kit.has(g.type)) found.push(`${occasion}, ${style}, ${t}°C ${condition}: ${g.type}`);
          }
        }
      }
    }
    expect(found).toEqual([]);
  }, 30_000);

  it("gives a style only the days its clothes cover: a hot run, not a hot day at the office", () => {
    const profile = store.query({ types: ["aesthetic_reference"], aesthetics: ["rugged-utility"] })[0]!.evidence.profile!;
    expect(profile.climates).not.toContain("hot");
    expect([1, 2, 3].map((level) => dressesIn(profile, "hot", level))).toEqual([true, false, false]);
  });

  it("the vocabulary check asks for sports shoes in rain and snow, which boots for the office can't satisfy", () => {
    const profile = store.query({ types: ["aesthetic_reference"], aesthetics: ["rugged-utility"] })[0]!.evidence.profile!;
    const without = (type: string) => garmentCoverageGaps({ ...profile, garments: profile.garments!.filter((g) => g.type !== type) });
    expect(garmentCoverageGaps(profile)).toEqual([]);
    expect(without("water-resistant trail running shoes")).toEqual(["mild f1: rain-capable sports footwear"]);
    expect(without("insulated trail hiking boots")).toEqual(["cold f1: sports boots for snow"]);
  });
});
