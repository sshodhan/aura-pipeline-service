import { describe, expect, it } from "vitest";

import { GAP_REASONS, findGaps, gapCasesSchema, loadGapCases, renderGaps } from "../../src/harness/gaps";
import { recommend } from "../../src/engine/recommend";
import { TemplateOutfitWriter } from "../../src/engine/outfit-writer";
import { TemplateConceptWriter } from "../../src/engine/writer";
import { evidenceSchema } from "../../src/knowledge/schema";
import { KnowledgeStore } from "../../src/knowledge/store";
import { store } from "./engine-helpers";
import { APPROVED, observedRecord } from "./knowledge-helpers";
import { importGraph } from "./import-graph";

const asOf = "2026-12-28";
const file = loadGapCases();
/**
 * The store with two gaps the report once found, kept as samples of a failing case: no rain shoes for sport in
 * rugged-utility (BUG-20261228-b68e) and no eveningwear (BUG-20261216-bdf0).
 */
const RAIN_SHOES = ["water-resistant trail running shoes", "insulated trail hiking boots"];
const withGaps = new KnowledgeStore(
  store.snapshot,
  store.sources,
  store.evidence.map((e) => (e.profile?.garments ? { ...e, profile: { ...e.profile, garments: e.profile.garments.filter((g) => !RAIN_SHOES.includes(g.type) && (!g.evening || g.type === "silk bias-cut gown")) } } : e))
);
/** A small grid with the same shape, so each test stays quick. */
const small = (ids: string[], over: Partial<typeof file> = {}) => ({ ...file, cities: ["Seattle", "Unlisted City"], ages: [null, "15-18", "56+"], ...over, cases: file.cases.filter((c) => ids.includes(c.id)) });

describe("gap cases", () => {
  it("cover the pilot cities, a control, all six app age bands and no age", () => {
    expect(file.cities).toEqual(["Seattle", "New York", "Los Angeles", "Unlisted City"]);
    expect(file.ages).toEqual([null, "15-18", "18-25", "25-35", "36-45", "46-55", "56+"]);
  });

  it("reject duplicates and unknown layer values", () => {
    expect(gapCasesSchema.safeParse({ ...file, cases: [file.cases[0], file.cases[0]] }).success).toBe(false);
    expect(gapCasesSchema.safeParse({ ...file, cases: [{ ...file.cases[0], expect: { event: ["picnic"] } }] }).success).toBe(false);
  });
});

describe("gap report", () => {
  it("is the same for the same date, ranked by tier, and every example reproduces", async () => {
    const grid = small(["gala-black-tie", "game-day-player"]);
    const [a, b] = [await findGaps(withGaps, grid, asOf), await findGaps(withGaps, grid, asOf)];
    expect(a).toEqual(b);
    expect(a.gaps.map((g) => g.tier)).toEqual([...a.gaps.map((g) => g.tier)].sort());
    for (const g of a.gaps) expect(g.tier).toBe(GAP_REASONS[g.reason].tier);
    const unmet = a.gaps.find((g) => g.id === "game-day-player:constraints_unmet")!;
    const again = await recommend(unmet.example, withGaps, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf });
    expect(again.status).toBe("constraints_unmet");
    expect(renderGaps(a)).toContain("| gala-black-tie | no_piece_for_dress_code |");
  });

  it("finds no unmet constraint for sport in cool rain (BUG-20261228-b68e)", async () => {
    const r = await findGaps(store, small(["game-day-player"]), asOf);
    expect(r.gaps.map((g) => g.id)).not.toContain("game-day-player:constraints_unmet");
  });

  it("finds no age or city that changes the clothes", async () => {
    const r = await findGaps(store, small(["office-plain", "wedding-guest-cocktail"], { ages: file.ages }), asOf);
    expect(r.invariantFailures).toEqual([]);
  });

  it("tells a missing piece from a buried one", async () => {
    const grid = small(["gala-black-tie", "wedding-guest-cocktail"]);
    const dressGaps = async (s: KnowledgeStore) => (await findGaps(s, grid, asOf)).gaps.map((g) => g.id).filter((id) => /no_piece_for_dress_code|dressier_piece_not_first/.test(id)).sort();
    expect(await dressGaps(withGaps)).toEqual(["gala-black-tie:no_piece_for_dress_code", "wedding-guest-cocktail:dressier_piece_not_first"]);
    // The released vocabulary closes both (BUG-20261216-bdf0, BUG-20261228-cc5d).
    expect(await dressGaps(store)).toEqual([]);
  });

  it("closes a local gap only for the city with approved evidence", async () => {
    const seattle = { level: "city" as const, region: "seattle-wa", signal: "street_style" as const, limitations: ["Synthetic record for a test, not an observation."] };
    const base = observedRecord({ regions: ["seattle-wa"], sourceCohort: seattle });
    const cities = async (over: object) => {
      const probe = new KnowledgeStore(store.snapshot, store.sources, [...store.evidence, evidenceSchema.parse({ ...base, ...over })]);
      return (await findGaps(probe, small(["theater-night"]), asOf)).gaps.find((g) => g.reason === "no_contemporary_evidence")!.slices.cities;
    };
    expect(await cities(APPROVED)).toEqual(["Unlisted City"]);
    expect(await cities({})).toEqual(["Seattle", "Unlisted City"]);
  });

  it("runs without keys", () => {
    const seen = [...importGraph("src/scripts/gaps.ts")];
    expect(seen.some((f) => f.endsWith("src/engine/recommend.ts"))).toBe(true);
    expect(seen.filter((f) => f.endsWith("src/utils/config.ts"))).toEqual([]);
  });
});
