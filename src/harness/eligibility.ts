/**
 * Evidence eligibility checks (fashion-2026-12.1).
 *
 * Shows, on the benchmark scenarios, that generation consumes only the
 * evidence it may use (DEFAULT_QUERY_STATUSES in src/knowledge/store.ts):
 *
 *   pending-not-consumed   records that await approval never reach a collection
 *   unchanged-by-pending   removing every record that awaits approval changes no collection,
 *                          so adding provisional research cannot move benchmark outputs
 *   probe-*                with synthetic records: an approved, current record reaches only its own
 *                          city; pending, expired, other-city and national records reach none
 *   age-city-not-taste     age and city never change which aesthetics are selected, even when
 *                          approved city evidence and national evidence with age bands exist
 *   traceable              every evidence id a collection cites resolves to a released record,
 *                          and evidence reaches a model only inside the quoted data block
 *
 * The probes add synthetic records to an in-memory copy of the corpus; they
 * never touch knowledge/. This module owns no rule of its own: it only
 * observes what the store and the engine do.
 */

import type { Scenario } from "../baseline/fixtures";
import { interpretContext } from "../engine/context";
import { selectDirections } from "../engine/directions";
import type { RecommendationCollection } from "../engine/outfit-types";
import { TemplateOutfitWriter } from "../engine/outfit-writer";
import { evidenceForWriter } from "../engine/plan";
import { recommend } from "../engine/recommend";
import { TemplateConceptWriter } from "../engine/writer";
import { renderEvidenceAsData } from "../knowledge/boundary";
import { regionForScenario } from "../knowledge/coverage";
import { evidenceSchema, sourceSchema, type AgeBand, type FashionEvidence, type SourceCohort } from "../knowledge/schema";
import { KnowledgeStore, awaitsApproval } from "../knowledge/store";
import type { HarnessCheck } from "./types";

const SECTION = "evidence-eligibility" as const;

/** Cities the probes place records in, with the region slug the benchmark uses for each. */
export const PROBE_CITIES = [
  { city: "Seattle", region: "seattle-wa" },
  { city: "New York City", region: "new-york-ny" },
  { city: "Los Angeles", region: "los-angeles-ca" },
  { city: "Portland", region: "portland-or" },
] as const;
/** Age ranges the age-and-city probe tries; undefined means unstated. */
export const PROBE_AGES = [undefined, "16-17", "25-34", "46-55", "65-74"] as const;

const PROBE_SOURCE = sourceSchema.parse({
  id: "harness-probe",
  name: "Harness probe (synthetic)",
  kind: "publication",
  url: "https://example.invalid/probe",
  usageNote: "Synthetic records for eligibility checks. Never released, never shown.",
});

const DAY_MS = 86_400_000;
const shift = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

interface ProbeSpec {
  id: string;
  region: string;
  level: SourceCohort["level"];
  approved: boolean;
  /** Days relative to asOf. */
  validFrom: number;
  validUntil: number;
  ageBands?: AgeBand[];
}

/** A schema-valid synthetic contemporary observation. */
export function probeRecord(spec: ProbeSpec, asOf: string, knowledgeVersion: string): FashionEvidence {
  const reviewed = shift(asOf, -1);
  return evidenceSchema.parse({
    id: spec.id,
    type: "contemporary_observation",
    title: `Probe ${spec.id}`,
    summary: `Synthetic eligibility probe for ${spec.region}; it names a wide trouser leg so a leak would be visible.`,
    basis: "external_observation",
    aesthetics: [],
    garmentCategories: ["bottom"],
    silhouettes: ["wide leg"],
    materials: [],
    regions: [spec.region],
    relevantSeasons: ["spring", "summer", "fall", "winter"],
    provenance: [{ sourceId: PROBE_SOURCE.id, sourceUrl: `https://example.invalid/probe/${spec.id}`, publishedAt: shift(asOf, spec.validFrom), accessedAt: reviewed }],
    sourceCheck: { status: "checked_against_source", checkedAt: reviewed, method: "full_page_read" },
    sourceCohort: {
      level: spec.level,
      region: spec.region,
      signal: spec.level === "city" ? "editorial_observation" : "search_interest",
      ...(spec.ageBands ? { ageBands: spec.ageBands } : {}),
      limitations: ["Synthetic record used only by the harness."],
    },
    editorialStatus: spec.approved ? "approved" : "provisional",
    editorialReview: spec.approved
      ? { lastReviewedAt: reviewed, reviewedBy: "harness", approvedBy: "harness editor", approvedAt: reviewed }
      : { lastReviewedAt: reviewed, reviewedBy: "harness" },
    validFrom: shift(asOf, spec.validFrom),
    validUntil: shift(asOf, spec.validUntil),
    knowledgeVersion,
  });
}

/** The same release with extra in-memory records (and the probe source). */
export function withEvidence(store: KnowledgeStore, extra: FashionEvidence[]): KnowledgeStore {
  return new KnowledgeStore(store.snapshot, [...store.sources, PROBE_SOURCE], [...store.evidence, ...extra]);
}

/** The same release without the records that await approval. */
export function withoutPending(store: KnowledgeStore): KnowledgeStore {
  return new KnowledgeStore(store.snapshot, store.sources, store.evidence.filter((e) => !awaitsApproval(e)));
}

/** Every evidence id a collection carries or cites. */
export function collectionEvidenceIds(c: RecommendationCollection): Set<string> {
  return new Set([
    ...(c.interpreted?.relevantEvidenceIds ?? []),
    ...c.diagnostics.concepts.evidenceProvided,
    ...(c.diagnostics.outfits?.evidenceProvided ?? []),
    ...c.recommendations.flatMap((r) => [...r.concept.evidenceIds, ...r.outfit.evidenceIds]),
    ...c.weatherAlternatives.flatMap((a) => [...a.concept.evidenceIds, ...a.outfit.evidenceIds]),
  ]);
}

/** Collection JSON with timings zeroed, for equality. */
const comparable = (c: RecommendationCollection) => JSON.stringify(c, (key, value) => (key === "latencyMs" ? 0 : value));

const writers = () => ({ conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter() });

export async function runEligibilityChecks(scenarios: Scenario[], store: KnowledgeStore, asOf: string): Promise<{ checks: HarnessCheck[]; measurements: Record<string, number> }> {
  const checks: HarnessCheck[] = [];
  const check = (id: string, ok: boolean, title: string, detail?: string, scenarioId?: string) =>
    checks.push({ section: SECTION, id, scenarioId, status: ok ? "pass" : "fail", title, detail: ok ? undefined : detail });

  const pendingIds = new Set(store.evidence.filter(awaitsApproval).map((e) => e.id));
  const ledger = new Set(store.snapshot.releases.map((r) => r.version));
  const baseline = withoutPending(store);

  // --- The corpus as released: pending records are invisible to generation. ---
  for (const s of scenarios) {
    const options = { ...writers(), asOf };
    const c = await recommend(s.context, store, options);
    const ids = collectionEvidenceIds(c);
    const leaked = [...ids].filter((id) => pendingIds.has(id));
    check("pending-not-consumed", leaked.length === 0, "No record awaiting approval reaches the collection", `leaked: ${leaked.join(", ")}`, s.id);

    const without = await recommend(s.context, baseline, options);
    check("unchanged-by-pending", comparable(without) === comparable(c), "The collection is identical with every record awaiting approval removed", undefined, s.id);

    const unresolved = [...ids].filter((id) => !store.get(id) || !ledger.has(store.get(id)!.knowledgeVersion));
    check(
      "traceable",
      c.knowledgeVersion === store.knowledgeVersion && unresolved.length === 0,
      "Every cited evidence id resolves to a record in a released version",
      `collection ${c.knowledgeVersion}; unresolved ${unresolved.join(", ")}`,
      s.id
    );
  }

  // --- Probes: synthetic records with known status, dates and place. ---
  const v = store.knowledgeVersion;
  const probes = [
    ...PROBE_CITIES.map(({ region }) => probeRecord({ id: `probe-approved-${region}`, region, level: "city", approved: true, validFrom: -30, validUntil: 300 }, asOf, v)),
    ...PROBE_CITIES.map(({ region }) => probeRecord({ id: `probe-pending-${region}`, region, level: "city", approved: false, validFrom: -30, validUntil: 300 }, asOf, v)),
    ...PROBE_CITIES.map(({ region }) => probeRecord({ id: `probe-expired-${region}`, region, level: "city", approved: true, validFrom: -400, validUntil: -40 }, asOf, v)),
    probeRecord({ id: "probe-national-us", region: "us", level: "national", approved: true, validFrom: -30, validUntil: 300, ageBands: [{ label: "gen z" }, { label: "millennials" }] }, asOf, v),
  ];
  const probed = withEvidence(store, probes);
  const probeIds = new Set(probes.map((p) => p.id));
  for (const s of scenarios) {
    const region = regionForScenario(s);
    const interpreted = interpretContext(s.context, probed, { asOf });
    const selection = selectDirections(interpreted, probed, asOf);
    const used = new Set([
      ...interpreted.relevantEvidenceIds,
      ...(selection.status === "ok" ? evidenceForWriter(probed, interpreted, selection.assignments.map((a) => a.evidenceId), asOf).map((h) => h.evidence.id) : []),
    ]);
    const reached = [...used].filter((id) => probeIds.has(id)).sort();
    const expected = PROBE_CITIES.some((c) => c.region === region) ? [`probe-approved-${region}`] : [];
    check(
      "probe-local-approved-only",
      JSON.stringify(reached) === JSON.stringify(expected),
      "Only an approved, current record for this city reaches generation (not pending, expired, other cities' or national records)",
      `reached [${reached.join(", ")}], expected [${expected.join(", ")}]`,
      s.id
    );
  }

  // A request names its city as a person writes it, with no region option. The engine's
  // default region must find that city's approved record. PROBE_CITIES is the oracle here,
  // not regionForCity, so a wrong mapping fails (BUG-20261216-5876).
  const sample = scenarios[0];
  if (sample) {
    for (const { city, region } of PROBE_CITIES) {
      const interpreted = interpretContext({ ...sample.context, city }, probed, { asOf });
      const reached = interpreted.relevantEvidenceIds.filter((id) => probeIds.has(id)).sort();
      check(
        "probe-city-name",
        JSON.stringify(reached) === JSON.stringify([`probe-approved-${region}`]),
        `A request that names only "${city}" reaches that city's approved record`,
        `reached [${reached.join(", ")}], expected [probe-approved-${region}]`,
        `city:${city}`
      );
    }
  }

  // Evidence reaches a model only as quoted data, with its id intact.
  {
    const s = scenarios.find((x) => regionForScenario(x) === "seattle-wa");
    if (s) {
      const interpreted = interpretContext(s.context, probed, { asOf });
      const selection = selectDirections(interpreted, probed, asOf);
      const hits = selection.status === "ok" ? evidenceForWriter(probed, interpreted, selection.assignments.map((a) => a.evidenceId), asOf) : [];
      const block = renderEvidenceAsData(hits, "probe-nonce-0000");
      const lines = block.text.split("\n");
      let parsed: Array<{ id: string; summary: string }> = [];
      try {
        parsed = JSON.parse(lines[2] ?? "[]");
      } catch {
        parsed = [];
      }
      const probe = parsed.find((r) => r.id === "probe-approved-seattle-wa");
      check(
        "quoted-data",
        lines[0] === "<<<AURA_EVIDENCE_DATA nonce=probe-nonce-0000>>>" &&
          lines.at(-1) === "<<<END_AURA_EVIDENCE_DATA nonce=probe-nonce-0000>>>" &&
          block.ids.includes("probe-approved-seattle-wa") &&
          probe?.summary === probed.get("probe-approved-seattle-wa")!.summary,
        "Approved city evidence reaches a model only inside the nonce-tagged data block, as JSON with its id",
        `ids ${block.ids.join(", ")}`,
        s.id
      );
    }
  }

  // --- Age and city are context, never taste. ---
  let variants = 0;
  for (const s of scenarios) {
    const signatures = new Map<string, string[]>();
    for (const { city } of PROBE_CITIES) {
      for (const ageRange of PROBE_AGES) {
        const demographics = { ...s.context.demographics, ageRange };
        if (ageRange === undefined) delete demographics.ageRange;
        const context = { ...s.context, city, demographics };
        const interpreted = interpretContext(context, probed, { asOf });
        const selection = selectDirections(interpreted, probed, asOf);
        const signature = selection.status === "ok" ? selection.assignments.map((a) => `${a.role}:${a.aesthetic}`).join(" ") : selection.status;
        signatures.set(signature, [...(signatures.get(signature) ?? []), `${city}/${ageRange ?? "unstated"}`]);
        variants++;
      }
    }
    check(
      "age-city-not-taste",
      signatures.size === 1,
      "The selected aesthetics are the same for every age and city, with approved city and national (age-banded) evidence present",
      [...signatures].map(([sig, who]) => `${sig} ← ${who.join(", ")}`).join(" | "),
      s.id
    );
  }

  return {
    checks,
    measurements: {
      "eligibility.awaitingApproval": pendingIds.size,
      "eligibility.ageCityVariants": variants,
    },
  };
}
