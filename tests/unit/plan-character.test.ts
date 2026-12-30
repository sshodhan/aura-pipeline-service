import { describe, expect, it } from "vitest";

import type { RecommendationContext } from "../../src/baseline/fixtures";
import { interpretContext } from "../../src/engine/context";
import { selectDirections } from "../../src/engine/directions";
import { TemplateOutfitWriter } from "../../src/engine/outfit-writer";
import { CHARACTER_RULES, PLAN_CHARACTERS, broaderMatch, characterMatch } from "../../src/engine/plan-character";
import { recommend } from "../../src/engine/recommend";
import { TemplateConceptWriter } from "../../src/engine/writer";
import plans from "../../src/tryout/plans.json";
import { AS_OF, store } from "./engine-helpers";

const plan = (occasion: string, over: Partial<RecommendationContext> = {}): RecommendationContext =>
  ({ requestId: "t", city: "Seattle", occasion, lifestyle: "casual", weather: { temperatureC: 15, condition: "Cloudy" }, ...over });
const signals = (c: RecommendationContext) => interpretContext(c, store, { asOf: AS_OF }).signals;
const best = (c: RecommendationContext) => selectDirections(interpretContext(c, store, { asOf: AS_OF }), store, AS_OF).assignments[0]!;
const APP_PLANS = plans.groups.flatMap((g) => g.plans);

describe("what a plan is like", () => {
  it.each([
    ["Errands", "easy"], ["Long walk", "easy"], ["Class", "campus"], ["Cookout", "outdoors"], ["Beach day", "beach"], ["Book club", "bookish"],
    ["Movie date", "friends"], ["Daytime date", "daytime_social"], ["Dinner date", "romance"], ["Drinks date", "drinks"], ["Birthday dinner", "dinner"],
    ["Festival", "festival"], ["Concert", "night_out"], ["Theater night", "theater"], ["Holiday party", "party"], ["Retirement party", "milestone"],
    ["Office", "office"], ["Interview", "business"], ["Part-time job", "on_shift"],
    // A denied or neighboring word isn't the plan.
    ["Dinner date near the theater", "romance"], ["Dinner date, not drinks", "romance"],
    // The same word in another sense.
    ["Date to play mini golf", "friends"], ["Date to see a play", "theater"], ["Playing pool with friends", "friends"], ["Pool day with the kids", "beach"],
    // Other rules own these, and an unread plan is not guessed at.
    ["Gym", "workout"], ["Run club", "workout"], ["Hike", "outdoors"], ["Wedding guest", null], ["Quarterly thing", null],
  ])("%s: %s", (occasion, character) => expect(signals(plan(occasion)).character ?? null).toBe(character));

  it("names only styles that exist, each once", () => {
    const known = new Set(store.query({ types: ["aesthetic_reference"] }).map((h) => h.evidence.aesthetics[0]));
    for (const c of PLAN_CHARACTERS) {
      const { styles } = CHARACTER_RULES[c];
      expect(new Set(styles).size, c).toBe(styles.length);
      for (const s of styles) {
        expect(known.has(s), `${c}: ${s}`).toBe(true);
        expect(characterMatch(c, s), `${c}: ${s}`).toBeGreaterThan(0);
      }
    }
  });
});

describe("what the character changes", () => {
  it("leads unlike plans with different styles, and says why", () => {
    const leads = ["Errands", "Class", "Dinner date", "Festival", "Party", "Book club"].map((o) => best(plan(o)));
    expect(new Set(leads.map((a) => a.aesthetic)).size).toBe(6);
    expect(leads[3]!.reasons).toContain("suits a festival");
  });

  it("aims an evening out above everyday casual, within the occasion's range, and leaves a dress code alone", () => {
    expect(signals(plan("Dinner date")).targetFormality).toBe(3);
    expect(signals(plan("Dinner date", { lifestyle: "professional" })).targetFormality).toBe(4);
    expect(signals(plan("Errands")).targetFormality).toBe(2);
    expect(signals(plan("Party, black tie")).targetFormality).toBe(5);
  });

  it("gives way to a stated style and to a lifestyle that names one", () => {
    for (const occasion of ["Class", "Dinner date", "Festival"]) {
      expect(best(plan(occasion, { preferences: { preferredAesthetics: ["minimal"] } })).aesthetic, occasion).toBe("artistic-minimal");
      expect(best(plan(occasion, { lifestyle: "streetwear" })).aesthetic, occasion).toBe("streetwear");
    }
  });

  it("isn't blocked by a lifestyle that is only a dress level", () => {
    for (const lifestyle of ["casual", "elevated casual", "professional"]) expect(new Set(["Class", "Dinner date", "Family day"].map((o) => best(plan(o, { lifestyle })).aesthetic)).size, lifestyle).toBe(3);
  });

  it("never leads with a style the weather or the formality rules out", () => {
    for (const temperatureC of [-3, 8, 15, 24, 30]) for (const occasion of APP_PLANS) {
      const i = interpretContext(plan(occasion, { weather: { temperatureC, condition: "Cloudy" } }), store, { asOf: AS_OF });
      const s = selectDirections(i, store, AS_OF);
      for (const a of s.assignments) expect(s.candidates.find((c) => c.aesthetic === a.aesthetic)!.eligible, `${occasion} ${temperatureC}: ${a.aesthetic}`).toBe(true);
    }
  });
});

describe("the app's 60 plans (BUG-20261228-f5d1)", () => {
  it.each([["casual", 8], ["casual", 15], ["elevated casual", 15], ["professional", 15]] as const)("%s at %i°C: no first look serves more than 12 plans", async (lifestyle, temperatureC) => {
    const count = new Map<string, number>();
    for (const occasion of APP_PLANS) {
      const r = await recommend(plan(occasion, { lifestyle, weather: { temperatureC, condition: "Cloudy" } }), store, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf: AS_OF });
      expect(r.status, occasion).toBe("ok");
      const look = r.recommendations[0]!.outfit.garments.map((g) => g.type).join(", ");
      count.set(look, (count.get(look) ?? 0) + 1);
    }
    expect(APP_PLANS).toHaveLength(60);
    expect(Math.max(...count.values())).toBeLessThanOrEqual(12);
  });
});

describe("the third look", () => {
  const third = (occasion: string, temperatureC: number, lifestyle = "casual", condition = "Clear") =>
    selectDirections(interpretContext(plan(occasion, { lifestyle, weather: { temperatureC, condition } }), store, { asOf: AS_OF }), store, AS_OF).assignments[2]!;

  it("lists only real styles, and none that the plan already favors", () => {
    for (const [name, rule] of Object.entries(CHARACTER_RULES)) for (const style of rule.broader) {
      expect(store.aesthetics(), name).toContain(style);
      expect(rule.styles, name).not.toContain(style);
    }
    expect([broaderMatch("business", "quiet-luxury"), broaderMatch("business", "artistic-minimal"), broaderMatch("business", "eclectic-maximalist"), broaderMatch(undefined, "romantic")]).toEqual([1, 1, 0, 0]);
  });

  it("spreads over the app's 60 plans: no style takes more than 20", () => {
    for (const lifestyle of ["casual", "elevated casual", "professional"]) for (const t of [-3, 8, 18, 28]) {
      const count = new Map<string, number>();
      for (const occasion of APP_PLANS) { const a = third(occasion, t, lifestyle).aesthetic; count.set(a, (count.get(a) ?? 0) + 1); }
      expect(Math.max(...count.values()), `${lifestyle} ${t}`).toBeLessThanOrEqual(20);
    }
  });

  it("is never the boldest style at work, and still can be on a night out", () => {
    for (const occasion of ["Office", "Big meeting", "Interview", "Conference", "First day at work"]) for (const t of [-3, 8, 18, 28]) for (const lifestyle of ["casual", "professional"])
      expect(third(occasion, t, lifestyle).aesthetic, `${occasion} ${t}`).not.toBe("eclectic-maximalist");
    expect(third("Concert", 18).aesthetic).toBe("eclectic-maximalist");
  });

  it("the plan adds nothing for weather the style doesn't claim", () => {
    // Bohemian suits a coffee, and owns no coat for the snow.
    expect(third("Coffee", 18).aesthetic).toBe("bohemian");
    expect(third("Coffee", -3, "casual", "Snow").aesthetic).not.toBe("bohemian");
  });
});
