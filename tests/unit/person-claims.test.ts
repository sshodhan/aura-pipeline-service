import { describe, expect, it } from "vitest";

import LINES from "./data/person-claims.json";
import type { RecommendationContext } from "../../src/baseline/fixtures";
import { interpretContext } from "../../src/engine/context";
import { validateOutfits } from "../../src/engine/outfit-validate";
import { ModelOutfitWriter, TemplateOutfitWriter } from "../../src/engine/outfit-writer";
import type { OutfitDraft } from "../../src/engine/outfit-types";
import { citePicks, knownAboutPerson, personClaimIn } from "../../src/engine/person-claims";
import { recommend } from "../../src/engine/recommend";
import { ModelConceptWriter, TemplateConceptWriter } from "../../src/engine/writer";
import { AS_OF, ScriptedModel, scenario, store, templateDraftJson, templateOutfitJson } from "./engine-helpers";
import { leaning, profile } from "./taste-helpers";

// BUG-20261223-6f0d: a look may say about the person only what the request says.

const NOTHING = knownAboutPerson({ preferredColors: [], avoidedColors: [], fit: null, comfortPriority: null, preferredAesthetics: [], unmatchedPreferences: [] });
const STATED = knownAboutPerson({ preferredColors: ["navy"], avoidedColors: ["orange"], fit: "relaxed", comfortPriority: null, preferredAesthetics: ["quiet-luxury"], unmatchedPreferences: [] });
const BOOTS = leaning("footwear.family", "boots", "confirmed", 4);

/** Made-up histories in the words a stylist model would use. */
const INVENTED = [
  "It follows your 4 picks of boots.",
  "It follows your 99 picks of boots.",
  "They are the boots you always choose.",
  "These are the boots you’ve always loved.",
  "You keep choosing boots, so these lead the look.",
  "You usually reach for a wide leg.",
  "You tend to wear darker colors to the office.",
  "It echoes your past choices.",
  "Built around your go-to leather boots.",
  "Your usual sneakers would get wet, so these take over.",
  "A nod to your signature trench.",
  "Based on your style history, a trench leads.",
  "You have picked boots four times now.",
  "Boots like these were chosen 4 times.",
  "It matches your learned taste for boots.",
  "It draws on previous picks of tailored coats.",
  "The client always picks a wool coat.",
  "This honors the wearer's 4 picks of boots.",
  "We noticed a run of boots, so here is another pair.",
  "You skipped sneakers, so these are loafers.",
  "You have worn boots like these.",
  "You’re drawn to darker coats.",
  "She rarely wears color near her face.",
  "You don't normally go for sequins.",
  "As always, gold jewelry over silver.",
  "Like last week's dinner look, the coat does the talking.",
];
const INVENTED_PREFERENCES = ["These are the boots you love.", "You prefer a longer coat.", "A coat in your favorite cut.", "Your love of leather shows here.", "The crisp collar you liked is back."];

/** Ordinary styling prose, some of it close to the wording above. */
const FINE = [
  "The rust scarf picks up the leather of the boots.",
  "Your coat picks up the navy of the trousers.",
  "Pick up the hem if the pavement is wet.",
  "Roll the sleeves once if you like a shorter line.",
  "Cuff the trousers as much as you like.",
  "Add whichever belt you prefer.",
  "You can always take the cardigan off indoors.",
  "Keep the coat open so the knit shows.",
  "A light layer keeps you warm from your last meeting to dinner.",
  "Size up from your usual size for a looser line.",
  "The wool keeps the wind off while you walk.",
  "Choose the darker pair for the office.",
  "Two layers you can remove one at a time.",
  "Leather boots keep you dry, and the lug sole grips.",
  "It suits your client meeting without looking stiff.",
  "It holds its shape through the client meeting.",
  "You only need one layer indoors.",
  "The belt lets the wearer adjust the waist.",
  "The rust appears once more at the belt.",
];

describe("what a text says about the person", () => {
  it.each(INVENTED)("catches: %s", (text) => {
    expect(personClaimIn(text, NOTHING, [])).toBe("history");
    expect(personClaimIn(text, STATED, [])).toBe("history");
  });

  it.each(INVENTED_PREFERENCES)("catches with nothing stated: %s", (text) => expect(personClaimIn(text, NOTHING, [])).toBe("preference"));

  it.each(FINE)("leaves alone: %s", (text) => expect(personClaimIn(text, NOTHING, [])).toBeNull());

  // Written by model agents that hadn't seen the check. The rules were then improved on them, so these counts only stop
  // it from getting worse. On lines it hadn't been tuned on, it caught 70% (docs/STYLE_DIRECTIONS.md §6a).
  it("doesn't get worse on 320 harmless and 262 invented lines", () => {
    const rejected = LINES.harmless.filter((t) => personClaimIn(t, NOTHING, []));
    // Each quotes a preference this request doesn't state.
    expect(rejected.map((t) => t.slice(0, 26))).toEqual(["Since you asked for no bla", "You said you wanted to fee", "You asked for something mo"]);
    const missed = LINES.invented.filter((t) => !personClaimIn(t, NOTHING, []));
    expect(missed.length, missed.join("\n")).toBeLessThanOrEqual(31);
  });

  it("accepts a preference the request states, when the sentence names it", () => {
    for (const text of ["The navy you prefer anchors the coat.", "Cut in your preferred relaxed fit.", "It stays in the quiet luxury style you like.", "This is the color the person asked for, kept to one place.", "As you requested, the coat is navy.", "None of the orange you dislike."]) {
      expect(personClaimIn(text, STATED, []), text).toBeNull();
      expect(personClaimIn(text, NOTHING, []), text).toBe("preference");
    }
    // Stating a color says nothing about boots, and naming it in another sentence doesn't count.
    expect(personClaimIn("These are the boots you love.", STATED, [])).toBe("preference");
    expect(personClaimIn("The coat is navy. These are the boots you love.", STATED, [])).toBe("preference");
  });

  it("accepts a stated comfort wish by its own words, but a bare rating names nothing", () => {
    const known = (comfortPriority: string) => knownAboutPerson({ preferredColors: [], avoidedColors: [], fit: null, comfortPriority, preferredAesthetics: [], unmatchedPreferences: [] });
    const text = "You asked for easy movement, so the trousers have stretch.";
    expect(personClaimIn(text, known("easy movement"), [])).toBeNull();
    expect(personClaimIn(text, NOTHING, [])).toBe("preference");
    expect(personClaimIn("These are the boots you love.", known("easy movement"), [])).toBe("preference");
    expect(personClaimIn("You asked for high comfort, so the knit is soft.", known("high"), [])).toBeNull();
    expect(personClaimIn("You love a high neckline.", known("high"), [])).toBe("preference");
  });

  it("treats the person's own words as a quote, and nothing else", () => {
    const known = (color: string) => knownAboutPerson({ preferredColors: [color], avoidedColors: [], fit: null, comfortPriority: null, preferredAesthetics: [], unmatchedPreferences: [] });
    for (const color of ["as always", "the client's favorite navy", "you always love boots", "black (as usual)"]) {
      expect(personClaimIn(`Base of black and grey, with ${color} as the accent the person asked for.`, known(color), []), color).toBeNull();
    }
    expect(personClaimIn("It follows your navy picks.", known("navy"), [])).toBe("history");
    expect(personClaimIn("You always wear navy.", known("navy"), [])).toBe("history");
  });

  it("accepts a leaning in one wording only: its own count, alone", () => {
    expect(citePicks(BOOTS)).toBe("your 4 picks of boots");
    expect(citePicks(leaning("lowerBody.silhouette", "wide", "confirmed", 1))).toBe("your 1 pick of wide shapes");
    const says = (text: string) => personClaimIn(text, NOTHING, [BOOTS]);
    expect(says("The leather sheds rain. It follows your 4 picks of boots.")).toBeNull();
    for (const text of ["It follows your 99 picks of boots.", "It follows your 14 picks of boots.", "It follows your 4 picks of boots and loafers.", "It follows your 4 picks of coats.", "It follows your 4 picks of boots, the pair you always choose.", "You always choose boots."]) {
      expect(says(text), text).toBe("history");
    }
  });

  it("lets the engine's own note about learned taste stand only when some was sent, and never a named one", () => {
    const note = "A close fit for the context that learned taste favors; its garments can follow 2 learned leaning(s): lowerBody.family=trousers.";
    expect(personClaimIn(note, { ...NOTHING, taste: true }, [])).toBeNull();
    expect(personClaimIn(note, NOTHING, [])).toBe("history");
    expect(personClaimIn("It answers a learned taste for boots.", { ...NOTHING, taste: true }, [BOOTS])).toBe("history");
  });

  it("reads a long text in linear time", () => {
    const started = Date.now();
    for (const chunk of ["your ", "you have ", "the wearer's ", "picks ", "4 "]) personClaimIn(chunk.repeat(20_000), STATED, [BOOTS]);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe("the person's own words", () => {
  it("never fail a request, whatever they typed as a color", async () => {
    for (const color of ["as always", "you always love boots", "the usual"]) {
      const { context } = scenario("boston-dinner-cold");
      const c = await recommend({ ...context, preferences: { ...context.preferences, preferredColors: [color] } }, store, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf: AS_OF });
      expect(c.status, color).toBe("ok");
    }
  });
});

describe("no look ships an invented history", () => {
  const cold = scenario("boston-dinner-cold").context;
  const warm: RecommendationContext = { ...cold, taste: profile([BOOTS]) };
  const outfitRun = (context: RecommendationContext, ...replies: OutfitDraft[][]) => {
    const model = new ScriptedModel(replies.map((outfits) => JSON.stringify({ outfits })));
    return recommend(context, store, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new ModelOutfitWriter(model, "scripted"), asOf: AS_OF }).then((c) => ({ c, model }));
  };
  const template = async (context: RecommendationContext) => (await templateOutfitJson({ ...scenario("boston-dinner-cold"), context })).outfits as OutfitDraft[];
  const footwear = (o: OutfitDraft) => o.garments.find((g) => g.category === "footwear")!;
  const claim = (outfits: OutfitDraft[], text: string) => {
    const copy = structuredClone(outfits);
    footwear(copy[0]!).why = `The leather keeps the cold out at dinner. ${text}`;
    return copy;
  };

  it.each([
    ["with no taste in the request", "It follows your 4 picks of boots.", false],
    ["as a habit", "They are the boots you always choose.", false],
    ["with the wrong count", "It follows your 99 picks of boots.", true],
  ])("%s", async (_name, text, taste) => {
    const context = taste ? warm : cold;
    const good = await template(context);
    const { c, model } = await outfitRun(context, claim(good, text), good);
    expect(c.status).toBe("ok");
    expect(JSON.stringify(c.recommendations)).not.toContain(text);
    expect(c.diagnostics.outfits!.attempts[0]!.issueCodes).toEqual(["unsupported_claim"]);
    // The model is told which field to fix, never its own words back.
    expect(model.prompts[1]).toContain("- unsupported_claim · best_bet · why");
    expect(model.prompts[1]).not.toContain(text);
  });

  it("replaces a model that insists with the template", async () => {
    const good = await template(cold);
    const bad = claim(good, "They are the boots you always choose.");
    const { c } = await outfitRun(cold, bad, bad);
    expect(c.status).toBe("fallback");
    expect(JSON.stringify(c.recommendations)).not.toMatch(/you always/);
  });

  it("checks every field of an outfit, and names it", async () => {
    const context = cold;
    const { outfits, collection } = await templateOutfitJson(scenario("boston-dinner-cold"));
    const interpreted = interpretContext(context, store, { asOf: AS_OF });
    const issues = (o: OutfitDraft) =>
      validateOutfits([o, ...(outfits as OutfitDraft[]).slice(1)], { interpreted, concepts: collection.recommendations.map((r) => r.concept), providedEvidenceIds: o.evidenceIds.concat(outfits.flatMap((x) => x.evidenceIds)), hasRegionalEvidence: true, hasContemporaryEvidence: true }).issues;
    for (const field of ["title", "layering", "proportionStrategy", "colorStrategy", "textureStrategy", "stylingRationale", "weatherNotes", "proTip"] as const) {
      const o = { ...(outfits[0] as OutfitDraft), [field]: "Built on the boots you always choose" };
      expect(issues(o).filter((i) => i.code === "unsupported_claim").map((i) => i.field), field).toEqual([field]);
    }
  });

  it("lets a citation stand only on the garment that shows it", async () => {
    const good = await template(warm);
    const cite = "It follows your 4 picks of boots.";
    expect(footwear(good[0]!).why).toContain(cite);
    // As the template writes it: accepted first time.
    expect((await outfitRun(warm, good)).c.diagnostics.outfits!.modelCalls).toBe(1);
    // The same true sentence on the coat, or on a look whose shoes aren't boots, is false there.
    const onCoat = structuredClone(good);
    onCoat[0]!.garments.find((g) => g.category === "outerwear")!.why = `The wool keeps the cold out at dinner. ${cite}`;
    const onLoafers = structuredClone(good);
    Object.assign(footwear(onLoafers[0]!), { type: "polished leather loafers", name: `${footwear(onLoafers[0]!).color} polished leather loafers` });
    for (const draft of [onCoat, onLoafers]) expect((await outfitRun(warm, draft, good)).c.diagnostics.outfits!.attempts[0]!.issueCodes).toEqual(["unsupported_claim"]);
  });

  it("lets the outfit's own prose cite it only when a garment shows it", async () => {
    const good = await template(warm);
    const cited = structuredClone(good);
    cited[0]!.stylingRationale = "The wool coat keeps dinner formal and the boots handle the cold. It follows your 4 picks of boots.";
    expect((await outfitRun(warm, cited)).c.diagnostics.outfits!.modelCalls).toBe(1);
    const shoes = footwear(cited[0]!);
    Object.assign(shoes, { type: "polished leather loafers", name: `${shoes.color} polished leather loafers`, why: "The polished leather keeps dinner formal without a boot shaft." });
    const { c } = await outfitRun(warm, cited, good);
    expect(c.diagnostics.outfits!.attempts[0]!.issueCodes).toEqual(["unsupported_claim"]);
  });

  it("keeps it out of concepts, true or not: a concept shows no garment yet", async () => {
    const s = { ...scenario("boston-dinner-cold"), context: warm };
    const { concepts } = JSON.parse(await templateDraftJson(s)) as { concepts: { contextRationale: string }[] };
    for (const text of ["It follows your 4 picks of boots.", "It is the shape you always choose."]) {
      const bad = structuredClone(concepts);
      bad[0]!.contextRationale += ` ${text}`;
      const model = new ScriptedModel([JSON.stringify({ concepts: bad }), JSON.stringify({ concepts })]);
      const c = await recommend(warm, store, { conceptWriter: new ModelConceptWriter(model, "scripted"), outfitWriter: new TemplateOutfitWriter(), asOf: AS_OF });
      expect(c.status).toBe("ok");
      expect(c.diagnostics.concepts.attempts[0]!.issueCodes).toEqual(["unsupported_claim"]);
      expect(model.prompts[1]).toContain("- unsupported_claim · best_bet · contextRationale");
      expect(JSON.stringify(c.recommendations.map((r) => r.concept))).not.toContain(text);
    }
  });

  it("tells both models the rule, and gives the outfit model the exact wording it may use", async () => {
    for (const context of [cold, warm]) {
      const concepts = new ScriptedModel(["not json"]);
      const outfits = new ScriptedModel(["not json"]);
      await recommend(context, store, { conceptWriter: new ModelConceptWriter(concepts, "m"), outfitWriter: new ModelOutfitWriter(outfits, "m"), asOf: AS_OF, sleep: async () => {} });
      for (const prompt of [concepts.prompts[0]!, outfits.prompts[0]!]) expect(prompt).toMatch(/Never say what this person has picked/);
      expect(concepts.prompts[0]).not.toContain("It follows your");
      expect(outfits.prompts[0]!.includes('"It follows your 4 picks of boots."')).toBe(context === warm);
    }
  });
});
