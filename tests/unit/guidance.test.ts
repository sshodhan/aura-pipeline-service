import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compileGuidance, cueFor, diffGuidance, guidanceDigest, readGuidance, rollbackGuidance, serializeGuidance, supportedTraitsAreClassified, type CueContext } from "../../src/knowledge/guidance";
import { evidenceSchema, type FashionEvidence, type KnowledgeSource } from "../../src/knowledge/schema";
import { KnowledgeStore } from "../../src/knowledge/store";
import { store } from "./engine-helpers";
import { importGraph } from "./import-graph";
import { APPROVED, DATASET, EDITORIAL, PUBLICATION, observedRecord } from "./knowledge-helpers";

const FIXTURE = readFileSync("fixtures/guidance/shared-contract.json", "utf8");
const shared = JSON.parse(FIXTURE);
const wide = "lowerBody.silhouette=wide";
const seattleOffice: CueContext = { date: "2026-12-27", role: "exploration", occasionKind: "office", region: "seattle-wa", available: [wide] };
const pick = (over: Partial<CueContext> = {}, bundle = readGuidance(FIXTURE)) => cueFor(bundle, { ...seattleOffice, ...over })?.id ?? null;

describe("shared contract test (synthetic fixture)", () => {
  it("offers the cue to Discovery only", () => {
    expect(pick()).toBe("fixture-wide-01");
    expect(pick({ role: "best_bet" })).toBeNull();
    expect(pick({ role: "adjacent" })).toBeNull();
  });
  it("is inclusive of its last day, and silent outside the window", () => {
    expect(pick({ date: "2027-01-15" })).toBe("fixture-wide-01");
    expect(pick({ date: "2027-01-16" })).toBeNull();
    expect(pick({ date: "2026-12-14" })).toBeNull();
  });
  it.each([
    ["New York", { region: "new-york-ny" }],
    ["dinner", { occasionKind: "dinner" }],
    ["city context off", { region: null }],
    ["a fixed straight cut", { fixed: { "lowerBody.silhouette": "straight" } }],
    ["a wet hem conflict", { conflicts: [wide] }],
    ["no drawable match", { available: [] }],
  ])("skips the cue for %s", (_name, over) => expect(pick(over)).toBeNull());

  const cue = shared.cues[0];
  it.each([
    ["provisional", { ...shared, cues: [{ ...cue, editorialStatus: "provisional" }] }],
    ["rawText", { ...shared, cues: [{ ...cue, rawText: "x" }] }],
    ["a new major version", { ...shared, schemaVersion: "guidance-2" }],
    ["a copied cue", { ...shared, cues: [cue, cue] }],
    ["an unknown classifier", { ...shared, classifier: "garment-families-2" }],
    ["an impossible date", { ...shared, cues: [{ ...cue, validUntil: "2027-02-30" }] }],
    ["a reversed window", { ...shared, cues: [{ ...cue, validUntil: "2026-12-01" }] }],
    ["repeated evidence", { ...shared, cues: [{ ...cue, evidenceIds: ["a", "a"] }] }],
    ["an unsupported pair", { ...shared, cues: [{ ...cue, value: "fitted" }] }],
    ["an unknown region", { ...shared, cues: [{ ...cue, region: "paris" }] }],
  ])("rejects the whole bundle for %s", (_name, bad) => {
    expect(readGuidance(JSON.stringify(bad))).toBeNull();
    expect(pick({}, null)).toBeNull();
  });
  it("accepts no cues, and refuses a file that isn't the one pinned", () => {
    expect(readGuidance(JSON.stringify({ ...shared, cues: [] }))?.cues).toEqual([]);
    const digest = guidanceDigest(readGuidance(FIXTURE)!);
    expect(readGuidance(FIXTURE, digest)).not.toBeNull();
    expect(readGuidance(JSON.stringify({ ...shared, cues: [] }), digest)).toBeNull();
    expect(readGuidance("{")).toBeNull();
  });
});

// --- Compiler, on synthetic records in memory only --------------------------------
const SECOND: KnowledgeSource = { ...PUBLICATION, id: "second-pub", name: "Second Publication" };
const trait = { occasionKind: "office", axis: "lowerBody.silhouette", value: "wide", stance: "supports" as const };
const city = (region: string) => ({ level: "city" as const, region, signal: "street_style" as const, limitations: ["Synthetic record for a test, not an observation."] });
const record = (id: string, sourceId: string, over: Partial<FashionEvidence> = {}): FashionEvidence =>
  evidenceSchema.parse(observedRecord({ id, ...APPROVED, regions: ["seattle-wa"], sourceCohort: city("seattle-wa"), trait, validFrom: "2026-12-01", validUntil: "2027-01-20",
    provenance: [{ sourceId, sourceUrl: "https://example.com/a", accessedAt: "2026-12-01" }], ...over }));
const corpus = (evidence: FashionEvidence[], sources = [EDITORIAL, PUBLICATION, DATASET, SECOND]) => new KnowledgeStore(store.snapshot, sources, evidence);
const at = { asOf: "2026-12-28", releaseId: "test-1" };
const good = () => [record("a", "example-pub"), record("b", "second-pub", { validUntil: "2027-01-10" })];
const reasons = (evidence: FashionEvidence[], sources?: KnowledgeSource[]) => {
  const { bundle, report } = compileGuidance(corpus(evidence, sources), at);
  expect(bundle.cues).toEqual([]);
  return [...new Set(report.skipped.map((s) => s.reason))];
};

describe("compiler", () => {
  it("counts the two Google sources as one publisher", () => {
    expect(["google-trends", "google-search-reports"].map((id) => store.source(id)?.publisher)).toEqual(["google", "google"]);
  });
  it("exports nothing from the real corpus, because nothing is approved", () => {
    const { bundle, report } = compileGuidance(store, at);
    expect(bundle.cues).toEqual([]);
    expect(report.skipped.every((s) => s.reason === "awaiting_approval")).toBe(true);
    expect(readGuidance(serializeGuidance(bundle), report.digest)).toEqual(bundle);
  });
  it("compiles corroborated evidence for the window all of it shares, in the same bytes whatever the order", () => {
    const one = compileGuidance(corpus(good()), at);
    const two = compileGuidance(corpus(good().reverse()), at);
    expect(one.bundle.cues).toMatchObject([{ evidenceIds: ["a", "b"], region: "seattle-wa", role: "exploration", validFrom: "2026-12-28", validUntil: "2027-01-10" }]);
    expect(serializeGuidance(one.bundle)).toBe(serializeGuidance(two.bundle));
    expect(one.report).toEqual(two.report);
  });
  it("caps a long window by the release policy", () => {
    const long = good().map((r) => ({ ...r, validUntil: "2027-11-01" }));
    expect(compileGuidance(corpus(long), at).bundle.cues[0]!.validUntil).toBe("2027-02-10");
  });
  it("skips, and says why", () => {
    const [a, b] = good() as [FashionEvidence, FashionEvidence];
    expect(reasons([a])).toEqual(["one_publisher"]);
    expect(reasons([a, b], [EDITORIAL, DATASET, { ...PUBLICATION, publisher: "group" }, { ...SECOND, publisher: "group" }])).toEqual(["one_publisher"]);
    expect(reasons([a, { ...b, trait: { ...trait, stance: "contradicts" } }])).toEqual(["contradicted"]);
    const disputing = record("c", "example-data", { editorialStatus: "provisional", editorialReview: { lastReviewedAt: "2026-12-01", reviewedBy: "test" }, trait: { ...trait, stance: "contradicts" } });
    expect(reasons([a, b, disputing])).toEqual(["contradicted", "awaiting_approval"]);
    expect(reasons([a, b].map((r) => ({ ...r, sourceCohort: { ...r.sourceCohort!, signal: "forecast" as const } })))).toEqual(["forecast_only"]);
    expect(reasons([a, b].map((r) => ({ ...r, validUntil: "2026-12-27" })))).toEqual(["not_current"]);
    expect(reasons([a, b].map((r) => ({ ...r, trait: undefined })))).toEqual(["no_trait"]);
    expect(reasons([a, b].map((r) => ({ ...r, trait: { ...trait, value: "fitted" } })))).toEqual(["unsupported_trait"]);
  });
  it("cites at most eight records, and keeps two publishers and an observation among them", () => {
    const forecast = { sourceCohort: { ...city("seattle-wa"), signal: "forecast" as const } };
    const many = [...Array.from({ length: 10 }, (_, i) => record(`f${i}`, "example-pub", forecast)), record("z", "second-pub", { validUntil: "2027-01-05" })];
    const { bundle, report } = compileGuidance(corpus(many), at);
    expect(bundle.cues[0]!.evidenceIds).toHaveLength(8);
    expect(bundle.cues[0]!.evidenceIds).toContain("z");
    expect(report.skipped.map((s) => s.reason)).toEqual(Array(3).fill("enough_evidence"));
  });
  it("never turns global evidence into a city's cue", () => {
    const global = { level: "global" as const, region: "global", signal: "editorial_observation" as const, limitations: ["Synthetic record for a test, not an observation."] };
    const mixed = [record("a", "example-pub"), record("b", "second-pub", { regions: ["global"], sourceCohort: global })];
    expect(reasons(mixed)).toEqual(["one_publisher"]);
  });
});

describe("rollback", () => {
  const { bundle } = compileGuidance(corpus(good()), at);
  const back = (evidence: FashionEvidence[], asOf: string, disableAll = false) => rollbackGuidance(bundle, corpus(evidence), { asOf, releaseId: "back-1", disableAll }).cues.length;
  it("keeps a still valid cue and drops expired or withdrawn ones", () => {
    expect(back(good(), "2027-01-10")).toBe(1);
    expect(back(good(), "2027-01-11")).toBe(0);
    const [a, b] = good() as [FashionEvidence, FashionEvidence];
    expect(back([a, { ...b, editorialStatus: "historical" }], "2027-01-02")).toBe(0);
    expect(back([a], "2027-01-02")).toBe(0);
    expect(back(good(), "2027-01-02", true)).toBe(0);
  });
  it("holds an old cue to today's evidence", () => {
    const now = (evidence: FashionEvidence[]) => rollbackGuidance(bundle, corpus(evidence), { asOf: "2027-01-02", releaseId: "back-1" }).cues;
    expect(now(good())[0]!.validUntil).toBe("2027-01-10");
    const shortened = [good()[0]!, record("b", "second-pub", { validUntil: "2027-01-03" })];
    expect(now(shortened)[0]!.validUntil).toBe("2027-01-03");
    expect(now([...good(), record("c", "example-pub", { trait: { ...trait, stance: "contradicts" } })])).toEqual([]);
    expect(now([good()[0]!, record("b", "second-pub", { trait: undefined })])).toEqual([]);
  });
  it("diffs releases", () => {
    const empty = { ...bundle, cues: [] };
    expect(diffGuidance(null, bundle).added).toHaveLength(1);
    expect(diffGuidance(bundle, empty).removed).toHaveLength(1);
    expect(diffGuidance(bundle, bundle)).toEqual({ added: [], removed: [], changed: [] });
  });
});

it("supports only traits the classifier knows, and runs without keys", () => {
  expect(supportedTraitsAreClassified()).toBe(true);
  expect([...importGraph("src/scripts/guidance.ts")].filter((f) => f.endsWith("src/utils/config.ts"))).toEqual([]);
});
