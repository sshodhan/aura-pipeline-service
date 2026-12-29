import { describe, expect, it } from "vitest";

import type { RecommendationContext } from "../../src/baseline/fixtures";
import { allowedForm, limitsIn, readExclusion, readExclusions } from "../../src/engine/exclusions";
import { garmentIndex } from "../../src/engine/garments";
import { interpretContext } from "../../src/engine/context";
import { ModelOutfitWriter, TemplateOutfitWriter } from "../../src/engine/outfit-writer";
import { recommend } from "../../src/engine/recommend";
import { ModelConceptWriter, TemplateConceptWriter } from "../../src/engine/writer";
import { AS_OF, ScriptedModel, store } from "./engine-helpers";
import { leaning, profile } from "./taste-helpers";

const vocabulary = [...garmentIndex(store).values()];
const removes = (limit: string) => vocabulary.filter(readExclusion(limit).test).map((g) => g.type);

type Preferences = NonNullable<RecommendationContext["preferences"]>;
const ask = (occasion: string, preferences: Preferences = {}, temperatureC = 8, condition = "Cloudy"): RecommendationContext => ({
  requestId: "limits",
  city: "Seattle",
  occasion,
  lifestyle: "casual",
  weather: { temperatureC, condition },
  preferences,
});
const template = { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf: AS_OF };
const looks = (context: RecommendationContext) => recommend(context, store, template);
type Collection = Awaited<ReturnType<typeof looks>>;
const every = (c: Collection) => [...c.recommendations, ...c.weatherAlternatives].map((r) => r.outfit);

/** Written apart from the module's own table, so a wrong table can't pass its own test. */
const words = (g: { type: string; material: string; name: string }) => `${g.type} ${g.material} ${g.name}`.replace(/vegan (patent )?(leather|suede)/g, "");
const LEATHER = /leather|suede|shearling/;
const WOOL = /wool|merino|cashmere|tweed|boucle|flannel|felt/;

describe("BUG-20261228-2397: clothing limits are honored", () => {
  it.each([
    ["said in the plan", ask("Dinner, no leather, no boots")],
    ["sent as a list", ask("dinner", { avoidedItems: ["leather", "boots"] })],
    ["said in the comfort note", ask("dinner", { comfortPriority: "no leather or boots" })],
  ])("no leather and no boots, %s", async (_how, context) => {
    const c = await looks(context);
    expect(c.status).toBe("ok");
    expect(c.interpreted!.signals.avoidedItems).toEqual(["leather", "boots"]);
    expect(c.interpreted!.hardConstraints).toContain("Never use these garments or materials: leather, boots");
    for (const o of every(c)) for (const g of o.garments) expect(words(g)).not.toMatch(/leather|suede|shearling|\bboots?\b/);
    // Without the limits, the same request does get leather: the check above can fail.
    expect((await looks(ask("dinner"))).recommendations.flatMap((r) => r.outfit.garments).some((g) => /leather|suede|shearling|\bboots?\b/.test(words(g)))).toBe(true);
  });

  const LIMITS: [string, string[], (g: { category: string; type: string; material: string; name: string }) => boolean][] = [
    ["leather", ["No leather"], (g) => LEATHER.test(words(g))],
    ["wool", ["No wool"], (g) => WOOL.test(words(g))],
    ["animal materials", ["vegan"], (g) => LEATHER.test(words(g)) || WOOL.test(words(g)) || /silk|\bdown\b/.test(words(g))],
    ["the app's common notes", ["No denim", "No wool", "No leather", "No heels", "No shorts", "No skirts", "No dresses", "No jewelry"], (g) => LEATHER.test(words(g)) || WOOL.test(words(g)) || /denim|jeans|shorts|skirt|heel/.test(words(g)) || g.category === "dress"],
    ["trousers", ["pants"], (g) => g.category === "bottom" && !/skirt|shorts/.test(g.type)],
    ["sneakers", ["sneakers"], (g) => /sneaker|high-tops|running shoes|runners/.test(g.type)],
  ];
  const DAYS: [string, number, string][] = [["dinner", 8, "Rain"], ["office day", 24, "Clear"], ["job interview", 3, "Clear"], ["black-tie gala", 17, "Cloudy"], ["morning run", 9, "Windy"], ["errands", -6, "Snow"]];
  it.each(LIMITS)("%s: no look breaks it, in any occasion, weather or requested style", async (_name, avoidedItems, bad) => {
    const broken: string[] = [];
    for (const [occasion, t, condition] of DAYS)
      for (const style of [undefined, "rugged utility", "quiet luxury", "streetwear", "bohemian"]) {
        const c = await looks(ask(occasion, { avoidedItems, ...(style && { preferredAesthetics: [style] }) }, t, condition));
        expect(c.recommendations).toHaveLength(3);
        for (const o of every(c)) broken.push(...o.garments.filter(bad).map((g) => `${occasion} ${style}: ${g.name}`));
        expect(c.errors.filter((e) => e.includes("avoided_item"))).toEqual([]);
        expect(c.validation.concepts!.issues.filter((i) => i.code === "avoided_item")).toEqual([]);
      }
    expect(broken).toEqual([]);
  });

  it("says so when a limit and the day can't both be met, and keeps the limit", async () => {
    const snow = await looks(ask("errands", { avoidedItems: ["boots"] }, -6, "Snow"));
    expect(snow.status).toBe("constraints_unmet");
    expect(snow.errors.join()).toContain("snow needs boots, which the request rules out");
    for (const o of every(snow)) for (const g of o.garments) expect(g.type).not.toMatch(/\bboots?\b/);
    // Nothing left to wear on the legs or the feet: reported, readable and no crash.
    for (const avoidedItems of [["pants", "skirts", "shorts"], ["shoes"]]) {
      const c = await looks(ask("dinner", { avoidedItems }));
      expect(c.status).toBe("constraints_unmet");
      expect(c.errors.join()).toContain("incomplete_outfit");
      expect(JSON.stringify(c.recommendations)).not.toContain("undefined");
    }
  });

  it("leaves a request without limits as it was", () => {
    const i = interpretContext(ask("dinner"), store, { asOf: AS_OF });
    expect(i.signals).not.toHaveProperty("avoidedItems");
    expect(i.constraints.map((c) => c.code)).not.toContain("avoid_items");
  });

  it("keeps a limit ahead of learned taste", async () => {
    const context = { ...ask("dinner", { avoidedItems: ["boots"] }), taste: profile([leaning("footwear.family", "boots")]) };
    const c = await looks(context);
    expect(c.diagnostics.tasteApplied).toEqual([expect.objectContaining({ value: "boots", outcome: "overridden:avoid_items" })]);
  });
});

describe("a model writer is held to the limits", () => {
  it("gets them as data, revises once with codes only, then is replaced", async () => {
    const plain = await looks(ask("dinner"));
    const concepts = plain.recommendations.map(({ concept: { id: _i, knowledgeVersion: _k, ...d } }) => d);
    const outfits = plain.recommendations.map(({ outfit: { id: _i, conceptId: _c, knowledgeVersion: _k, garments, ...rest } }) => ({ ...rest, garments: garments.map(({ id: _g, ...g }) => g) }));
    const conceptModel = new ScriptedModel([JSON.stringify({ concepts })]);
    const outfitModel = new ScriptedModel([JSON.stringify({ outfits })]);
    const c = await recommend(ask("dinner", { avoidedItems: ["leather", "boots"] }), store, {
      conceptWriter: new ModelConceptWriter(conceptModel, "m"),
      outfitWriter: new ModelOutfitWriter(outfitModel, "m"),
      asOf: AS_OF,
    });
    expect(c.status).toBe("fallback");
    expect(c.diagnostics.outfits!.attempts[0]!.issueCodes).toContain("avoided_item");
    for (const o of every(c)) for (const g of o.garments) expect(words(g)).not.toMatch(/leather|suede|\bboots?\b/);
    for (const prompt of [conceptModel.prompts[0]!, outfitModel.prompts[0]!]) {
      expect(prompt).toContain('"avoidedItems":["leather","boots"]');
      expect(prompt).toContain("garments and materials this person never wears");
    }
    expect(outfitModel.prompts[1]).toMatch(/avoided_item · best_bet · footwear · avoid_items/);
    // The options it may draw on no longer offer what was ruled out.
    expect(outfitModel.prompts[0]).not.toContain('"type":"leather lace-up work boots"');
  });

  it("sends the same prompt as before when there are no limits", async () => {
    const model = new ScriptedModel(["not json"]);
    await recommend(ask("dinner"), store, { ...template, conceptWriter: new ModelConceptWriter(model, "m"), sleep: async () => {} });
    expect(model.prompts[0]).not.toContain("avoidedItems");
  });
});

describe("reading a limit", () => {
  it("covers what a person means, not only the word", () => {
    expect(removes("wool")).toEqual(expect.arrayContaining(["fine merino turtleneck", "cashmere crewneck", "cropped boucle jacket", "wide-brim felt hat"]));
    expect(removes("no leather")).toEqual(expect.arrayContaining(["suede loafers", "shearling-lined canvas chore coat", "rubber-soled duck boots"]));
    expect(removes("denim")).toContain("loose straight jeans");
    expect(removes("cotton")).not.toContain("wool peacoat");
  });
  it("reads a fabric with a garment as that garment in that fabric", () => {
    expect(removes("leather boots")).toContain("lug-sole leather boots");
    expect(removes("leather boots")).not.toContain("insulated water-resistant trail boots");
    expect(removes("leather boots")).not.toContain("leather penny loafers");
  });
  it("doesn't mistake a set phrase for the garment inside it", () => {
    for (const phrase of ["dress shoes", "button-down shirts", "cap sleeves", "tie-dye"]) {
      expect(removes(phrase), phrase).toEqual([]);
      expect(readExclusion(phrase).known, phrase).toBe(false);
    }
    expect(removes("animal print")).not.toContain("wool scarf");
    expect(removes("mini skirts")).not.toContain("pleated midi skirt");
  });
  it.each([
    ["vegan", "leather trim and wool lining", true],
    ["vegan", "fur collar", true],
    ["vegan", "goose down fill", true],
    ["vegan", "vegan leather trim, button-down collar", false],
    ["leather", "leather trim", true],
    ["polyester", "polyester lining", true],
    ["polyester", "technical seams", false],
  ])("%s, on a cotton jacket with %s: %s", (limit, details, removed) =>
    expect(readExclusion(limit).test({ category: "outerwear", type: "cotton jacket", material: "cotton", details })).toBe(removed));
  it("allows imitations unless they are ruled out too", () => {
    const loafers = vocabulary.find((g) => g.type === "leather penny loafers")!;
    expect(allowedForm(loafers, readExclusions(["leather"]))!.type).toBe("vegan leather penny loafers");
    expect(allowedForm(loafers, readExclusions(["no leather", "no faux leather"]))).toBeNull();
    expect(allowedForm(loafers, readExclusions(["loafers"]))).toBeNull();
    expect(allowedForm(loafers, [])).toBe(loafers);
  });
  it("reads its own words back the same way", () => {
    for (const phrase of ["vegan", "faux leather", "leather jackets", "high heels", "roll necks", "t-shirts", "polyester", "plaid", "no wool", "leather shoes", "floral dresses", "jewellery"]) {
      const { phrase: read, known } = readExclusion(phrase);
      expect(known, phrase).toBe(true);
      expect(readExclusion(read).phrase, phrase).toBe(read);
    }
  });
  it("tells a caller when a limit was matched word for word, and treats a color as a color", () => {
    const i = interpretContext(ask("dinner", { avoidedItems: ["toggles", "black"] }), store, { asOf: AS_OF });
    expect(i.unknowns).toContain('Limit "toggles" is matched word for word: only garments described with those words are left out');
    expect(i.signals.avoidedColors).toEqual(["black"]);
    expect(i.signals.avoidedItems).toEqual(["toggles"]);
  });
  it.each([
    ["dinner, no leather, no boots", ["leather", "boots"]],
    ["office, no wool, leather or heels", ["wool", "leather", "heels"]],
    ["no heels, sneakers", ["heels"]],
    ["dinner, no leather, wool and boots", ["leather", "wool", "boots"]],
    ["no leather, wool, and boots", ["leather", "wool", "boots"]],
    ["no heels, just sneakers and jeans", ["heels"]],
    ["no heels, just sneakers or loafers", ["heels"]],
    ["no blazer, a hat or a scarf", ["blazers", "hats", "scarves"]],
    ["no heels, sneakers and a dress", ["heels"]],
    ["no heels, sneakers and jeans are fine", ["heels"]],
    ["no wool or leather, sneakers", ["wool", "leather"]],
    ["no wool and leather, sneakers", ["wool", "leather"]],
    ["dinner without leather", ["leather"]],
    ["I can't wear wool", ["wool"]],
    ["party, no skinny jeans tonight", ["jeans"]],
    ["wedding, no dress code", []],
    ["brunch, no rush", []],
    ["gym, no down time", []],
    ["no boots party", []],
    ["dinner, heels are not ok", ["heels"]],
    ["dinner, flats only", ["heels"]],
    ["I hate wool and I'm not a fan of denim", ["wool", "denim"]],
    ["not without heels", []],
    ["can't go without heels", []],
    ["I can't do without leather", []],
    ["I don't mind heels", []],
    ["no flats", []],
    ["heels are ok", []],
    ["vegan dinner", []],
  ])("finds the limits in %j", (text, limits) => expect(limitsIn(text).limits).toEqual(limits));
  it("reports a refusal it doesn't use", () => {
    const i = interpretContext(ask("wedding, no dress code"), store, { asOf: AS_OF });
    expect(i.unknowns).toContain('Not used as a clothing limit: "no dress code"');
  });
  it.each([
    ["leather", "Swap the canvas pair for leather loafers.", true],
    ["leather", "Vegan leather in place of leather keeps the line.", false],
    ["wool", "Skip the wool or cashmere today.", false],
    ["boots", "No boots needed.", false],
    ["leather boots", "Rubber boots and a leather belt.", false],
    ["dresses", "Dress it up with a scarf.", false],
    ["down", "Button-down collar, sleeves pushed down.", false],
  ])("%s in %j: %s", (limit, prose, named) => expect(readExclusion(limit).namedIn(prose)).toBe(named));
});
