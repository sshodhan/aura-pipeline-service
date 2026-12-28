/**
 * guidance-1: the optional file of approved, dated traits the app may pin
 *
 * `compileGuidance` turns approved, current, corroborated records into a small closed bundle, plus a separate
 * report of what was skipped and why. Nothing here is fetched, deployed or read by the engine. An empty bundle is
 * a valid release, and today it is the true one.
 *
 * Rules:
 * - eligibility is the store's: `store.query()` with no statuses decides what is approved and current;
 * - a cue is a trait, never an outfit or a rule, and only for the exploration role;
 * - a place's cue needs evidence from that place: support is grouped by the record's own region, so a global
 *   forecast can never become a Seattle cue;
 * - support needs two publishers. A forecast on its own is a prediction, so at least one record must observe;
 * - a cue is usable only while all of its evidence is, and never longer than the release policy;
 * - one bad entry rejects the whole bundle. The reader then carries on without guidance.
 *
 * Pure and key-free. Deterministic: the same records, date and release id give the same bytes.
 */

import { createHash } from "node:crypto";

import { z } from "zod";

import { UNSPECIFIED, axisValues, type TasteAxis } from "../engine/taste";
import { GLOBAL_REGION, isoDate, slug, type FashionEvidence } from "./schema";
import { byCodeUnit, canonical, type KnowledgeStore } from "./store";

export const GUIDANCE_SCHEMA = "guidance-1" as const;
export const GUIDANCE_CLASSIFIER = "garment-families-1" as const;
export const GUIDANCE_REGIONS = ["seattle-wa", "new-york-ny", "los-angeles-ca", GLOBAL_REGION] as const;
/** What the app can act on. Grow it here, together with the app's reader and the shared fixture. */
export const SUPPORTED_TRAITS: readonly { occasionKind: string; axis: TasteAxis; value: string }[] = [
  { occasionKind: "office", axis: "lowerBody.silhouette", value: "wide" },
];
/** Release policy: how long a cue may be used, in days, both ends included. Uncalibrated. */
export const MAX_CUE_DAYS = 45;
export const MIN_PUBLISHERS = 2;
const MAX_CUES = 50;
const MAX_EVIDENCE = 8;

const isSupported = (t: { occasionKind: string; axis: string; value: string }) =>
  SUPPORTED_TRAITS.some((s) => s.occasionKind === t.occasionKind && s.axis === t.axis && s.value === t.value);

const opaqueId = slug.max(64);
export const guidanceCueSchema = z
  .object({
    id: opaqueId,
    editorialStatus: z.literal("approved"),
    evidenceIds: z.array(opaqueId).min(1).max(MAX_EVIDENCE).refine((v) => new Set(v).size === v.length, "evidence ids must not repeat"),
    region: z.enum(GUIDANCE_REGIONS),
    occasionKind: z.string().max(40),
    role: z.literal("exploration"),
    axis: z.string().max(40),
    value: z.string().max(40),
    validFrom: isoDate,
    validUntil: isoDate,
  })
  .strict()
  .refine(isSupported, "not a supported occasion and trait")
  .refine((c) => c.validFrom <= c.validUntil, "validFrom must not be after validUntil");

export const guidanceBundleSchema = z
  .object({
    schemaVersion: z.literal(GUIDANCE_SCHEMA),
    releaseId: opaqueId,
    knowledgeVersion: z.string().regex(/^[a-z0-9.-]+$/).max(64),
    publishedOn: isoDate,
    classifier: z.literal(GUIDANCE_CLASSIFIER),
    cues: z.array(guidanceCueSchema).max(MAX_CUES),
  })
  .strict()
  .refine((b) => new Set(b.cues.map((c) => c.id)).size === b.cues.length, "cue ids must not repeat");
export type GuidanceBundle = z.infer<typeof guidanceBundleSchema>;
export type GuidanceCue = z.infer<typeof guidanceCueSchema>;

/** The exact bytes to publish: sorted keys, two spaces, one final newline. */
export const serializeGuidance = (b: GuidanceBundle): string => JSON.stringify(canonical(b), null, 2) + "\n";
export const guidanceDigest = (b: GuidanceBundle): string => createHash("sha256").update(serializeGuidance(b), "utf8").digest("hex");

export const SKIP_REASONS = [
  "awaiting_approval", "not_current", "no_trait", "unsupported_trait", "unsupported_region", "contradicted",
  "one_publisher", "forecast_only", "no_shared_window", "enough_evidence",
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

export interface GuidanceReport {
  releaseId: string;
  digest: string;
  knowledgeVersion: string;
  asOf: string;
  eligibleCues: number;
  /** Every dated record that reached no cue, once. */
  skipped: { recordId: string; reason: SkipReason }[];
  /** Records used in a cue that are due for routine review. Usable, but an editor should look. */
  reviewDue: string[];
  /** Region and supported trait pairs with no cue. */
  uncovered: { region: string; occasionKind: string; axis: string; value: string }[];
}

const DAY_MS = 86_400_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

const traitKeys = (e: FashionEvidence) => (e.trait ? e.regions.map((r) => [r, e.trait!.occasionKind, e.trait!.axis, e.trait!.value].join("|")) : []);
const isForecast = (e: FashionEvidence) => e.sourceCohort?.signal === "forecast";
// Aura's own judgment corroborates nothing, and two outlets of one publisher are one voice.
const publishersOf = (e: FashionEvidence, store: KnowledgeStore) => e.provenance.map((p) => store.source(p.sourceId)!).filter((s) => s.kind !== "aura_editorial").map((s) => s.publisher ?? s.id);

/**
 * Traits that live evidence argues against. An unapproved contradiction can't support anything, but it does hold the
 * idea back until an editor reads it.
 */
const disputedKeys = (store: KnowledgeStore, asOf: string) =>
  new Set(
    store.query({ types: ["contemporary_observation", "regional_influence"], statuses: ["approved", "provisional"], asOf })
      .flatMap(({ evidence: e }) => (e.trait?.stance === "contradicts" ? traitKeys(e) : []))
  );

/**
 * Whether these records support a cue on this date, and for how long. Compiling and rolling back both ask here, so an
 * old cue has to meet today's rules.
 */
function support(records: readonly FashionEvidence[], key: string, disputed: ReadonlySet<string>, store: KnowledgeStore, asOf: string): { validFrom: string; validUntil: string } | SkipReason {
  if (disputed.has(key)) return "contradicted";
  if (new Set(records.flatMap((r) => publishersOf(r, store))).size < MIN_PUBLISHERS) return "one_publisher";
  if (records.every(isForecast)) return "forecast_only";
  // Usable only while every supporting record is, and within the release policy.
  const validFrom = [asOf, ...records.flatMap((r) => r.validFrom ?? [])].sort().at(-1)!;
  const validUntil = [addDays(asOf, MAX_CUE_DAYS - 1), ...records.flatMap((r) => r.validUntil ?? [])].sort()[0]!;
  return validFrom > validUntil ? "no_shared_window" : { validFrom, validUntil };
}

/** The records a cue cites when there are more than it may list: an observation, then new publishers, then the longest valid. */
function boundedSupport(records: readonly FashionEvidence[], store: KnowledgeStore): FashionEvidence[] {
  if (records.length <= MAX_EVIDENCE) return [...records];
  const left = [...records].sort((a, b) => byCodeUnit(b.validUntil ?? "9999", a.validUntil ?? "9999") || byCodeUnit(a.id, b.id));
  const chosen: FashionEvidence[] = [];
  const voices = new Set<string>();
  const take = (fits: (e: FashionEvidence) => boolean) => {
    const i = left.findIndex(fits);
    if (i < 0) return;
    const [e] = left.splice(i, 1);
    chosen.push(e!);
    publishersOf(e!, store).forEach((p) => voices.add(p));
  };
  take((e) => !isForecast(e));
  while (voices.size < MIN_PUBLISHERS && left.some((e) => publishersOf(e, store).some((p) => !voices.has(p)))) take((e) => publishersOf(e, store).some((p) => !voices.has(p)));
  while (chosen.length < MAX_EVIDENCE) take(() => true);
  return chosen;
}

export function compileGuidance(store: KnowledgeStore, options: { asOf: string; releaseId: string }): { bundle: GuidanceBundle; report: GuidanceReport } {
  const { asOf, releaseId } = options;
  const types = ["contemporary_observation", "regional_influence"] as const;
  const eligible = new Map(store.query({ types: [...types], asOf }).map((h) => [h.evidence.id, h]));
  const skipped = new Map<string, SkipReason>();
  const groups = new Map<string, FashionEvidence[]>();

  for (const e of store.evidence) {
    if (!(types as readonly string[]).includes(e.type) || e.editorialStatus === "historical") continue;
    if (!eligible.has(e.id)) skipped.set(e.id, e.editorialStatus === "approved" ? "not_current" : "awaiting_approval");
    else if (!e.trait) skipped.set(e.id, "no_trait");
    else if (!isSupported(e.trait)) skipped.set(e.id, "unsupported_trait");
    else if (e.regions.length !== 1 || !(GUIDANCE_REGIONS as readonly string[]).includes(e.regions[0]!)) skipped.set(e.id, "unsupported_region");
    else {
      const key = traitKeys(e)[0]!;
      groups.set(key, [...(groups.get(key) ?? []), e]);
    }
  }

  const disputed = disputedKeys(store, asOf);
  const cues: GuidanceCue[] = [];
  const reviewDue = new Set<string>();
  for (const [key, all] of groups) {
    const [region, occasionKind, axis, value] = key.split("|") as [GuidanceCue["region"], string, string, string];
    const records = boundedSupport(all, store);
    const window = support(records, key, disputed, store, asOf);
    if (typeof window === "string") {
      all.forEach((r) => skipped.set(r.id, window));
      continue;
    }
    for (const r of all) if (!records.includes(r)) skipped.set(r.id, "enough_evidence");
    for (const r of records) if (eligible.get(r.id)!.freshness.review === "review_due") reviewDue.add(r.id);
    const id = `cue-${createHash("sha256").update(key).digest("hex").slice(0, 12)}`;
    cues.push({ id, editorialStatus: "approved", evidenceIds: records.map((r) => r.id).sort(byCodeUnit), region, occasionKind, role: "exploration", axis, value, ...window });
  }
  cues.sort((a, b) => byCodeUnit(a.id, b.id));

  const bundle = guidanceBundleSchema.parse({ schemaVersion: GUIDANCE_SCHEMA, releaseId, knowledgeVersion: store.knowledgeVersion, publishedOn: asOf, classifier: GUIDANCE_CLASSIFIER, cues });
  const covers = (region: string, t: (typeof SUPPORTED_TRAITS)[number]) => cues.some((c) => c.region === region && c.occasionKind === t.occasionKind && c.axis === t.axis && c.value === t.value);
  return {
    bundle,
    report: {
      releaseId,
      digest: guidanceDigest(bundle),
      knowledgeVersion: store.knowledgeVersion,
      asOf,
      eligibleCues: cues.length,
      skipped: [...skipped].map(([recordId, reason]) => ({ recordId, reason })).sort((a, b) => byCodeUnit(a.recordId, b.recordId)),
      reviewDue: [...reviewDue].sort(byCodeUnit),
      uncovered: GUIDANCE_REGIONS.flatMap((region) => SUPPORTED_TRAITS.filter((t) => !covers(region, t)).map((t) => ({ region, ...t }))),
    },
  };
}

/** A pinned file, or null when anything about it is wrong. `digest` is the one recorded when it was pinned. */
export function readGuidance(text: string, digest?: string): GuidanceBundle | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = guidanceBundleSchema.safeParse(raw);
  if (!parsed.success) return null;
  return digest !== undefined && guidanceDigest(parsed.data) !== digest ? null : parsed.data;
}

/**
 * Rolls back to an earlier bundle under a new release id. Each old cue must pass today's rules on its own evidence, so
 * going back never revives an idea that was withdrawn, has expired or is now contradicted, and never outlasts evidence
 * whose window has since been shortened. `disableAll` publishes no cues.
 */
export function rollbackGuidance(previous: GuidanceBundle, store: KnowledgeStore, options: { asOf: string; releaseId: string; disableAll?: boolean }): GuidanceBundle {
  const { asOf } = options;
  const usable = new Map(store.query({ types: ["contemporary_observation", "regional_influence"], asOf }).map((h) => [h.evidence.id, h.evidence]));
  const disputed = disputedKeys(store, asOf);
  const cues = (options.disableAll ? [] : previous.cues).flatMap((c): GuidanceCue[] => {
    const key = [c.region, c.occasionKind, c.axis, c.value].join("|");
    const records = c.evidenceIds.flatMap((id) => usable.get(id) ?? []);
    if (records.length < c.evidenceIds.length || !records.every((r) => r.regions.length === 1 && traitKeys(r)[0] === key)) return [];
    const window = support(records, key, disputed, store, asOf);
    if (typeof window === "string") return [];
    const validFrom = window.validFrom > c.validFrom ? window.validFrom : c.validFrom;
    const validUntil = window.validUntil < c.validUntil ? window.validUntil : c.validUntil;
    return validFrom <= validUntil ? [{ ...c, validFrom, validUntil }] : [];
  });
  return guidanceBundleSchema.parse({ ...previous, releaseId: options.releaseId, knowledgeVersion: store.knowledgeVersion, publishedOn: asOf, cues });
}

/** What the reader knows about one request. Everything here stays on the reader's side of the boundary. */
export interface CueContext {
  /** UTC date of use. */
  date: string;
  role: string;
  occasionKind: string;
  /** Null when city context is off or the place is unknown. */
  region: string | null;
  /** The value the wearer or a locked piece already fixes on an axis. */
  fixed?: Readonly<Record<string, string>>;
  /** Trait values that conflict with weather, limits or other pieces ("lowerBody.silhouette=wide"). */
  conflicts?: readonly string[];
  /** Trait values with a real piece available. */
  available: readonly string[];
}

/** Reference reader for the shared contract test: the first usable cue, or null. A skipped cue has no substitute. */
export function cueFor(bundle: GuidanceBundle | null, c: CueContext): GuidanceCue | null {
  if (!bundle || c.region === null || c.date < bundle.publishedOn) return null;
  const fits = (q: GuidanceCue) => {
    const trait = `${q.axis}=${q.value}`;
    const fixed = c.fixed?.[q.axis];
    return q.role === c.role && q.occasionKind === c.occasionKind && (q.region === c.region || q.region === GLOBAL_REGION) && q.validFrom <= c.date && c.date <= q.validUntil &&
      (fixed === undefined || fixed === q.value) && !c.conflicts?.includes(trait) && c.available.includes(trait);
  };
  return bundle.cues.find(fits) ?? null;
}

/** True when every supported value exists in the classifier. Checked by tests, since the two lists live apart. */
export const supportedTraitsAreClassified = () => SUPPORTED_TRAITS.every((t) => t.value !== UNSPECIFIED && axisValues(t.axis).includes(t.value));

export interface GuidanceDiff { added: string[]; removed: string[]; changed: string[] }
export function diffGuidance(previous: GuidanceBundle | null, next: GuidanceBundle): GuidanceDiff {
  const before = new Map((previous?.cues ?? []).map((c) => [c.id, JSON.stringify(canonical(c))]));
  const after = new Map(next.cues.map((c) => [c.id, JSON.stringify(canonical(c))]));
  return {
    added: [...after.keys()].filter((id) => !before.has(id)),
    removed: [...before.keys()].filter((id) => !after.has(id)),
    changed: [...after.keys()].filter((id) => before.has(id) && before.get(id) !== after.get(id)),
  };
}
