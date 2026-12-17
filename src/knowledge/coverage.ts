/**
 * Scenario Knowledge Coverage
 *
 * Reports, for each benchmark scenario, which current knowledge the store can
 * offer. It reports what exists; it sets no minimums for regional or
 * contemporary evidence, and an empty result is an honest answer, not a gap
 * to fill with weaker claims.
 */

import { getSeason } from "../pipeline/core/trend-defaults";
import type { Scenario } from "../baseline/fixtures";
import { EVIDENCE_TYPES, type EvidenceType, type KnowledgeSeason } from "./schema";
import { regionForCity } from "./regions";
import { awaitsApproval, type KnowledgeStore } from "./store";

export interface ScenarioCoverage {
  scenarioId: string;
  city: string;
  /** Knowledge region slug: `regionForCity(context.city)`, the region a request for this city retrieves. */
  region: string;
  season: KnowledgeSeason;
  /** Records generation may use for this scenario (DEFAULT_QUERY_STATUSES), by type. */
  counts: Record<EvidenceType, number>;
  ids: Record<EvidenceType, string[]>;
  /** Current records for this region and season that wait for editor approval; generation does not see them. */
  awaitingApproval: string[];
  /** Plain statements about what is absent (no thresholds implied). */
  notes: string[];
}

/** The region a request for this scenario's city retrieves (the engine's default, never the fixture's legacy cityId). */
export function regionForScenario(scenario: Scenario): string {
  return regionForCity(scenario.context.city);
}

/** Northern-hemisphere season for a date; all benchmark cities are northern. */
export function seasonFor(asOf: string): KnowledgeSeason {
  return getSeason(new Date(`${asOf}T12:00:00Z`).getUTCMonth()) as KnowledgeSeason;
}

export function scenarioCoverage(store: KnowledgeStore, scenarios: Scenario[], asOf: string): ScenarioCoverage[] {
  const season = seasonFor(asOf);
  return scenarios.map((scenario) => {
    const region = regionForScenario(scenario);
    const hits = store.query({ regions: [region], season, asOf });
    const ids = Object.fromEntries(
      EVIDENCE_TYPES.map((t) => [t, hits.filter((h) => h.evidence.type === t).map((h) => h.evidence.id)])
    ) as Record<EvidenceType, string[]>;
    const counts = Object.fromEntries(EVIDENCE_TYPES.map((t) => [t, ids[t].length])) as Record<EvidenceType, number>;

    const notes: string[] = [];
    if (counts.regional_influence === 0) notes.push(`no regional evidence approved for ${region}`);
    if (counts.contemporary_observation === 0) notes.push(`no current contemporary evidence approved for ${season}`);
    const approved = hits.filter((h) => h.evidence.editorialStatus === "approved").length;
    if (approved === 0) notes.push("all available evidence is provisional (not yet editor-approved)");
    const awaitingApproval = store
      .query({ regions: [region], season, asOf, statuses: ["provisional"] })
      .filter((h) => awaitsApproval(h.evidence))
      .map((h) => h.evidence.id);
    if (awaitingApproval.length > 0) notes.push(`${awaitingApproval.length} record(s) await editor approval and are not used: ${awaitingApproval.join(", ")}`);

    return { scenarioId: scenario.id, city: scenario.context.city, region, season, counts, ids, awaitingApproval, notes };
  });
}

export interface UnattachedEvidence {
  id: string;
  type: EvidenceType;
  regions: string[];
  editorialStatus: string;
  /** Source-reported audience ages, if any (national or global evidence only reaches here). */
  ageBands: string[];
}

/**
 * Records no benchmark scenario can retrieve: their regions name neither a
 * scenario's region nor "global" (for example national "us" evidence). They are
 * reported so an editor can see them; no city borrows them.
 */
export function unattachedEvidence(store: KnowledgeStore, rows: ScenarioCoverage[]): UnattachedEvidence[] {
  const regions = new Set([...rows.map((r) => r.region), "global"]);
  return store.evidence
    .filter((e) => e.editorialStatus !== "historical" && !e.regions.some((r) => regions.has(r)))
    .map((e) => ({
      id: e.id,
      type: e.type,
      regions: e.regions,
      editorialStatus: e.editorialStatus,
      ageBands: e.sourceCohort?.ageBands?.map((b) => b.label) ?? [],
    }));
}
