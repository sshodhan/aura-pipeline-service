import { describe, expect, it } from "vitest";

import { classifyColor } from "../../src/engine/colors";
import type { OutfitDraft } from "../../src/engine/outfit-types";
import PHRASES from "../../src/engine/data/phrases-1.json";
import { contextFacts, contrastFacts, groundingFlags, stockPhrasesIn, ties } from "../../src/engine/grounding";
import { QUALITY_DIMENSIONS, scoreCollection, type QualityIssueCode, type RubricResult } from "../../src/engine/quality";
import type { InterpretedContext } from "../../src/engine/types";
import { scenario, scenarios, store, templateOutfitJson } from "./engine-helpers";

async function fixture(id = "nyc-casual-hangout-cool") {
  const { outfits, collection } = await templateOutfitJson(scenario(id));
  return { drafts: outfits as OutfitDraft[], interpreted: collection.interpreted! };
}

const score = (drafts: OutfitDraft[], interpreted: InterpretedContext) => scoreCollection({ outfits: drafts, interpreted, store });
const codes = (r: RubricResult) => r.issues.map((i) => i.code);
const replace = (drafts: OutfitDraft[], i: number, change: (d: OutfitDraft) => OutfitDraft) => drafts.map((d, j) => (j === i ? change(d) : d));
const recolor = (d: OutfitDraft, colors: string[]) => ({ ...d, garments: d.garments.map((g, i) => ({ ...g, color: colors[i] ?? "pewter" })) });

describe("color families", () => {
  it("classifies by the longest whole-word match and leaves unknown names unclassified", () => {
    expect(classifyColor("ink blue")).toEqual({ role: "neutral", temperature: "cool" });
    expect(classifyColor("dusty blue")).toEqual({ role: "accent", temperature: "cool" });
    expect(classifyColor("Camel")).toEqual({ role: "neutral", temperature: "warm" });
    expect(classifyColor("pewter")).toEqual({ role: "unclassified", temperature: "unknown" });
    expect(classifyColor("redwood")).toEqual({ role: "unclassified", temperature: "unknown" });
  });
});

describe("rubric over the template fixtures", () => {
  it("gives every outfit four integer scores from 1 to 5, each with reasons", async () => {
    for (const s of scenarios) {
      const { drafts, interpreted } = await fixture(s.id);
      for (const r of score(drafts, interpreted)) {
        for (const d of QUALITY_DIMENSIONS) {
          expect(Number.isInteger(r.scores[d]) && r.scores[d] >= 1 && r.scores[d] <= 5, `${s.id} ${r.role} ${d}`).toBe(true);
          expect(r.reasons[d].length, `${s.id} ${r.role} ${d}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it("is deterministic", async () => {
    const { drafts, interpreted } = await fixture("boston-dinner-cold");
    expect(score(drafts, interpreted)).toEqual(score(drafts, interpreted));
  });
});

describe("composition", () => {
  it("penalizes more accents than a restrained aesthetic carries", async () => {
    const { drafts, interpreted } = await fixture();
    const loud = replace(drafts, 0, (d) => recolor({ ...d, aesthetic: "quiet-luxury" }, ["rust", "cobalt", "emerald", "black"]));
    const calm = replace(drafts, 0, (d) => recolor({ ...d, aesthetic: "quiet-luxury" }, ["rust", "navy", "grey", "black"]));
    const [l] = score(loud, interpreted);
    const [c] = score(calm, interpreted);
    expect(codes(l!)).toContain("too_many_accents");
    expect(codes(c!)).not.toContain("too_many_accents");
    expect(l!.scores.composition).toBeLessThan(c!.scores.composition);
    // An expressive aesthetic carries the same three accents without penalty.
    const [x] = score(replace(drafts, 0, (d) => recolor({ ...d, aesthetic: "eclectic-maximalist" }, ["rust", "cobalt", "emerald", "black"])), interpreted);
    expect(codes(x!)).not.toContain("too_many_accents");
  });

  it("counts distinct accent colors, so one accent repeated in a second place is still one", async () => {
    const { drafts, interpreted } = await fixture();
    const [repeated] = score(replace(drafts, 0, (d) => recolor({ ...d, aesthetic: "quiet-luxury" }, ["rust", "navy", "grey", "rust"])), interpreted);
    expect(codes(repeated!)).not.toContain("too_many_accents");
    expect(repeated!.reasons.composition.join(" ")).toMatch(/1 accent color/);
    const [two] = score(replace(drafts, 0, (d) => recolor({ ...d, aesthetic: "quiet-luxury" }, ["rust", "navy", "grey", "cobalt"])), interpreted);
    expect(codes(two!)).toContain("too_many_accents");
  });

  it("flags warm and cool neutrals competing with neither leading", async () => {
    const { drafts, interpreted } = await fixture();
    const [clash] = score(replace(drafts, 0, (d) => recolor(d, ["cream", "grey", "camel", "navy"])), interpreted);
    const [led] = score(replace(drafts, 0, (d) => recolor(d, ["cream", "camel", "tan", "navy"])), interpreted);
    expect(codes(clash!)).toContain("neutral_temperature_clash");
    expect(codes(led!)).not.toContain("neutral_temperature_clash");
  });

  it("flags two full halves unless the aesthetic is built on volume", async () => {
    const { drafts, interpreted } = await fixture();
    const full = (d: OutfitDraft, aesthetic: string): OutfitDraft => ({
      ...d,
      aesthetic,
      garments: d.garments.map((g) => (g.category === "top" && g.layer !== "mid") || g.category === "bottom" ? { ...g, fit: "oversized" } : g),
    });
    const [tailored] = score(replace(drafts, 0, (d) => full(d, "quiet-luxury")), interpreted);
    const [street] = score(replace(drafts, 0, (d) => full(d, "streetwear")), interpreted);
    expect(codes(tailored!)).toContain("proportion_unbalanced");
    expect(codes(street!)).not.toContain("proportion_unbalanced");
  });

  it("flags a single material family", async () => {
    const { drafts, interpreted } = await fixture();
    const wool = replace(drafts, 0, (d) => ({ ...d, garments: d.garments.map((g) => (g.category === "footwear" || g.category === "accessory" ? g : { ...g, material: "merino wool" })) }));
    const [r] = score(wool, interpreted);
    expect(codes(r!)).toContain("single_texture");
  });
});

describe("contextual relevance", () => {
  it("flags garments outside the target formality", async () => {
    const { drafts, interpreted } = await fixture();
    const formal = { ...interpreted, signals: { ...interpreted.signals, targetFormality: 5 } };
    const r = score(drafts, formal);
    expect(r.some((x) => codes(x).includes("formality_drift"))).toBe(true);
    expect(Math.min(...r.map((x) => x.scores.contextualRelevance))).toBeLessThan(Math.min(...score(drafts, interpreted).map((x) => x.scores.contextualRelevance)));
  });

  it("flags garments meant for other weather", async () => {
    const { drafts, interpreted } = await fixture("nyc-work-cold-rain");
    const hot = { ...interpreted, signals: { ...interpreted.signals, climate: "hot" as const } };
    expect(score(drafts, hot).every((x) => codes(x).includes("climate_drift"))).toBe(true);
  });

  it("flags a preferred color that is never used", async () => {
    const { drafts, interpreted } = await fixture();
    const prefers = { ...interpreted, signals: { ...interpreted.signals, preferredColors: ["chartreuse"] } };
    expect(score(drafts, prefers).every((x) => codes(x).includes("preferred_colors_unused"))).toBe(true);
    const [used] = score(replace(drafts, 0, (d) => recolor(d, ["chartreuse", "black", "grey", "black"])), prefers);
    expect(codes(used!)).not.toContain("preferred_colors_unused");
  });
});

describe("distinctiveness", () => {
  it("scores near-duplicates low and flags shared colors", async () => {
    const { drafts, interpreted } = await fixture();
    const copy = replace(drafts, 1, (d) => ({ ...drafts[0]!, role: d.role, aesthetic: d.aesthetic }));
    const [a, b] = score(copy, interpreted);
    for (const r of [a!, b!]) {
      expect(r.scores.distinctiveness).toBe(1);
      expect(codes(r)).toEqual(expect.arrayContaining<QualityIssueCode>(["low_distinctiveness", "color_repetition"]));
    }
  });
});

describe("visual potential (specificity proxy)", () => {
  it("penalizes garments too vague to depict", async () => {
    const { drafts, interpreted } = await fixture();
    const vague = replace(drafts, 0, (d) => ({
      ...d,
      garments: d.garments.map((g, i) => (i === 0 ? { ...g, color: "neutral" } : i === 1 ? { ...g, material: "fabric" } : i === 2 ? { ...g, type: "trousers" } : g)),
    }));
    const [r] = score(vague, interpreted);
    expect(codes(r!)).toContain("low_specificity");
    expect(r!.scores.visualPotential).toBe(2);
  });
});

describe("hollow words", () => {
  it("never raise a score: prose is read only to find faults, and only contextualRelevance can drop", async () => {
    for (const id of ["nyc-casual-hangout-cool", "boston-dinner-cold", "chicago-work-snow"]) {
      const { drafts, interpreted } = await fixture(id);
      const praise = (s: string) => `${s} Perfect, elegant, flawless.`;
      const praised = drafts.map((d) => ({
        ...d,
        title: "The perfect elegant look",
        stylingRationale: praise(d.stylingRationale),
        colorStrategy: praise(d.colorStrategy),
        textureStrategy: praise(d.textureStrategy),
        proportionStrategy: praise(d.proportionStrategy),
        proTip: praise(d.proTip),
        garments: d.garments.map((g) => ({ ...g, why: praise(g.why) })),
      }));
      const plain = drafts.map((d) => ({ ...d, title: "Look", stylingRationale: "-", colorStrategy: "-", textureStrategy: "-", proportionStrategy: "-", proTip: "-" }));
      const scores = (x: OutfitDraft[]) => score(x, interpreted).map((r) => r.scores);
      // "Perfect, elegant, flawless" are praise, not phrases-1 entries, and the grounded text is still there.
      expect(scores(praised)).toEqual(scores(drafts));
      // Emptying the styling rationale makes it ungrounded: one point off contextualRelevance, nothing else moves.
      const base = scores(drafts);
      scores(plain).forEach((p, i) => expect(p).toEqual({ ...base[i]!, contextualRelevance: Math.max(1, base[i]!.contextualRelevance - 1) }));
    }
  });

  it("cannot rescue a vague outfit", async () => {
    const { drafts, interpreted } = await fixture();
    const vague = replace(drafts, 0, (d) => ({ ...d, stylingRationale: "A perfect, elegant, flawless outfit.", garments: d.garments.map((g) => ({ ...g, color: "neutral" })) }));
    const [r] = score(vague, interpreted);
    expect(r!.scores.visualPotential).toBeLessThanOrEqual(2);
  });
});

describe("grounded rationales (rubric-0.2)", () => {
  /** The best bet with one garment's why (or the styling rationale) replaced. */
  const withWhy = (drafts: OutfitDraft[], slot: string, text: string) =>
    replace(drafts, 0, (d) => (slot === "stylingRationale" ? { ...d, stylingRationale: text } : { ...d, garments: d.garments.map((g) => (g.category === slot ? { ...g, why: text } : g)) }));
  const first = (drafts: OutfitDraft[], category: string) => drafts[0]!.garments.find((g) => g.category === category)!;

  it("the template writer's rationales are grounded on every benchmark fixture", async () => {
    for (const s of scenarios) {
      const { drafts, interpreted } = await fixture(s.id);
      for (const r of score(drafts, interpreted)) {
        expect(codes(r).filter((c) => ["ungrounded_rationale", "stock_phrase", "not_specific"].includes(c)), `${s.id} ${r.role}`).toEqual([]);
        expect(r.reasons.contextualRelevance).toContain("every rationale ties a detail of its garment to this request");
      }
    }
  });

  it("flags a rationale that names a garment detail but ties it to nothing in the request", async () => {
    const { drafts, interpreted } = await fixture();
    const jeans = first(drafts, "bottom");
    const [r] = score(withWhy(drafts, "bottom", `The ${jeans.type} have a clean, considered line.`), interpreted);
    expect(codes(r!)).toContain("ungrounded_rationale");
    expect(r!.issues.find((i) => i.code === "ungrounded_rationale")!.message).toContain(`why (${jeans.name})`);
  });

  it("flags a rationale that ties to the context but names no detail of its garment", async () => {
    const { drafts, interpreted } = await fixture();
    const [r] = score(withWhy(drafts, "bottom", `Right for a casual hangout at ${interpreted.signals.temperatureC}°C.`), interpreted);
    expect(codes(r!)).toContain("ungrounded_rationale");
  });

  it("passes a rationale that ties a garment detail to the weather, occasion, a stated preference, evidence or a leaning", async () => {
    const { drafts, interpreted } = await fixture();
    const s = interpreted.signals;
    const jeans = first(drafts, "bottom");
    const detail = jeans.type.split(" ")[0]!;
    const ok = (text: string, i: InterpretedContext = interpreted) => expect(codes(score(withWhy(drafts, "bottom", text), i)[0]!), text).not.toContain("ungrounded_rationale");
    ok(`The ${detail} cut holds up at ${s.temperatureC}°C.`);
    ok(`The ${detail} cut suits a casual hangout.`);
    ok(`The ${detail} cut picks up your ocher.`, { ...interpreted, signals: { ...s, preferredColors: ["ocher"] } });
    ok(`The ${detail} cut follows tp-volume-balance.`, { ...interpreted, relevantEvidenceIds: ["tp-volume-balance"] });
    const taste = { confirmed: [{ axis: "lowerBody.family" as const, value: "jeans", strength: "confirmed" as const, evidence: 4, lastSeen: "2026-12-01T00:00:00Z" }], tentative: [], passes: [], unknownAxes: [], varyAxis: null, overridden: [] };
    const leaning = `The ${detail} cut follows your picks of jeans.`;
    ok(leaning, { ...interpreted, signals: { ...s, taste } });
    // Without the leaning in the request, the same sentence ties to nothing.
    expect(codes(score(withWhy(drafts, "bottom", leaning), interpreted)[0]!)).toContain("ungrounded_rationale");
  });

  it("does not count a garment's own name as a tie: work boots are not the office", () => {
    const office = contextFacts({ temperatureC: 12, climate: "cool", precipitation: "none", windy: false, sunny: false, occasionKind: "office", preferredColors: [], fit: null, preferredAesthetics: [] });
    expect(ties("The leather lace-up work boots are sturdy.", office)).toBeGreaterThan(0);
    expect(ties("The leather lace-up work boots are sturdy.", office, ["leather lace-up work boots"])).toBe(0);
  });

  it("ties a rationale to the meal the person named, not to dinner (BUG-20261224-c993)", () => {
    const facts = (occasionKind: "brunch" | "drinks" | "dinner" | "meal_out") =>
      contextFacts({ temperatureC: 12, climate: "cool", precipitation: "none", windy: false, sunny: false, occasionKind, preferredColors: [], fit: null, preferredAesthetics: [] });
    expect(ties("Easy enough for brunch.", facts("brunch"))).toBe(1);
    expect(ties("Easy enough for dinner.", facts("brunch"))).toBe(0);
    expect(ties("Easy enough for cocktails.", facts("drinks"))).toBe(1);
    expect(ties("Easy enough for dinner.", facts("drinks"))).toBe(0);
    expect(ties("Easy enough for dinner.", facts("dinner"))).toBe(1);
    expect(ties("It looks right at a restaurant table.", facts("meal_out"))).toBe(1);
    expect(ties("Easy enough for dinner.", facts("meal_out"))).toBe(0);
    // Each is a dressed occasion like dinner, so the swap test still contrasts it with a hangout.
    for (const occasionKind of ["brunch", "drinks", "meal_out"] as const) expect(contrastFacts({ climate: "hot", occasionKind }).map((f) => f.id)).toContain("occasion:hangout");
  });

  it("flags every phrases-1 stock phrase, as whole words only", async () => {
    const { drafts, interpreted } = await fixture();
    const top = first(drafts, "top");
    for (const phrase of PHRASES.stockPhrases) {
      expect(stockPhrasesIn(`A ${phrase} piece.`), phrase).toEqual([phrase]);
      const [r] = score(withWhy(drafts, "top", `${top.why} It is ${phrase}.`), interpreted);
      expect(codes(r!), phrase).toContain("stock_phrase");
      expect(r!.issues.find((i) => i.code === "stock_phrase")!.message).toContain(phrase);
    }
    expect(stockPhrasesIn("chicken, versatility, the timelessness of it")).toEqual([]);
  });

  it("swap test: flags a rationale that fits a different day just as well", async () => {
    const { drafts, interpreted } = await fixture();
    const jeans = first(drafts, "bottom");
    // Ties a casual hangout in cool weather, and equally the contrast day (hot, at the office).
    const hedged = `The ${jeans.type} work for a casual hangout or the office, in cool or hot weather.`;
    const [r] = score(withWhy(drafts, "bottom", hedged), interpreted);
    expect(codes(r!)).toContain("not_specific");
    expect(codes(r!)).not.toContain("ungrounded_rationale");
  });

  it("swap test against another real scenario: a rationale tied only to the occasion fits every scenario with that occasion", async () => {
    const own = await fixture("nyc-casual-hangout-cool");
    const sameOccasion = await fixture("chicago-hangout-windy");
    const otherOccasion = await fixture("boston-dinner-cold");
    const jeans = first(own.drafts, "bottom");
    const outfit = withWhy(own.drafts, "bottom", `The ${jeans.type} suit a casual hangout.`)[0]!;
    const facts = (x: InterpretedContext) => contextFacts(x.signals, x.relevantEvidenceIds);
    expect(groundingFlags(outfit, facts(own.interpreted), facts(sameOccasion.interpreted)).map((f) => f.code)).toContain("not_specific");
    expect(groundingFlags(outfit, facts(own.interpreted), facts(otherOccasion.interpreted)).map((f) => f.code)).not.toContain("not_specific");
    // The template's base-layer why names the temperature, so it stays specific against the same occasion elsewhere.
    const top = first(own.drafts, "top");
    expect(groundingFlags(own.drafts[0]!, facts(own.interpreted), facts(sameOccasion.interpreted)).map((f) => f.field)).not.toContain(`why (${top.name})`);
  });

  it("the canned contrast is the opposite weather and the other register", () => {
    const hot = contrastFacts({ climate: "hot", occasionKind: "dinner" }).map((f) => f.id);
    expect(hot).toEqual(expect.arrayContaining(["climate:cold", "snow", "wind", "occasion:hangout"]));
    const cool = contrastFacts({ climate: "cool", occasionKind: "hangout" }).map((f) => f.id);
    expect(cool).toEqual(expect.arrayContaining(["climate:hot", "sun", "occasion:office"]));
  });

  it("lowers only contextualRelevance, by one point however many rationales fail", async () => {
    const { drafts, interpreted } = await fixture();
    const [before] = score(drafts, interpreted);
    const hollow = replace(drafts, 0, (d) => ({ ...d, stylingRationale: "Effortless and timeless.", garments: d.garments.map((g) => ({ ...g, why: "A versatile must-have." })) }));
    const [after] = score(hollow, interpreted);
    expect(codes(after!)).toEqual(expect.arrayContaining(["ungrounded_rationale", "stock_phrase"]));
    expect(after!.scores).toEqual({ ...before!.scores, contextualRelevance: Math.max(1, before!.scores.contextualRelevance - 1) });
  });
});
