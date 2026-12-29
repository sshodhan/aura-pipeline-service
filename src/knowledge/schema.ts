/**
 * Fashion Knowledge Schema
 *
 * Based on the evidence contract in docs/FASHION_INTELLIGENCE_DESIGN.md, with
 * three questions kept apart (see docs/FASHION_KNOWLEDGE.md):
 *
 * - basis: where the claim comes from (Aura's own judgment, an external
 *   observation, or a measurement).
 * - sourceCheck: whether an external claim was confirmed against the source
 *   it cites. Only meaningful for external observations and measurements.
 * - editorialStatus / editorialReview: whether a human editor approved the
 *   record for use. Approval never implies the claim was externally verified.
 *
 * The design contract's single "verified" status maps to editorialStatus
 * "approved" here; external verification is recorded in sourceCheck.
 */

import { z } from "zod";

import { appliesWhenSchema } from "./situations";

// =============================================================================
// Vocabularies
// =============================================================================

export const EVIDENCE_TYPES = [
  "timeless_principle",
  "contemporary_observation",
  "regional_influence",
  "aesthetic_reference",
] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];

/** Durable types describe lasting knowledge: they become due for review but never expire. */
export const DURABLE_TYPES: readonly EvidenceType[] = ["timeless_principle", "aesthetic_reference"];

/** Editorial lifecycle: proposed → approved by a human editor → retired. */
export const EDITORIAL_STATUSES = ["provisional", "approved", "historical"] as const;
export type EditorialStatus = (typeof EDITORIAL_STATUSES)[number];

export const EVIDENCE_BASES = ["editorial_judgment", "external_observation", "measured"] as const;
export type EvidenceBasis = (typeof EVIDENCE_BASES)[number];

export const SOURCE_CHECK_STATUSES = ["checked_against_source", "not_checked"] as const;
export const SOURCE_CHECK_METHODS = ["full_page_read", "dataset_query", "excerpt_only"] as const;

export const SEASONS = ["spring", "summer", "fall", "winter"] as const;
export type KnowledgeSeason = (typeof SEASONS)[number];

/** Matches the pipeline's OutfitItem categories (src/models/outfit.ts). */
export const GARMENT_CATEGORIES = ["top", "bottom", "dress", "outerwear", "footwear", "accessory"] as const;

export const SOURCE_KINDS = ["aura_editorial", "publication", "brand", "dataset", "legacy_unsourced"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/** Region slug for evidence that applies everywhere. */
export const GLOBAL_REGION = "global";

/** Geographic level of the population a source measured or observed. */
export const COHORT_LEVELS = ["city", "national", "global"] as const;
export type CohortLevel = (typeof COHORT_LEVELS)[number];

/**
 * What a source reports. Kept apart so that search or shopping interest is
 * never read as what people wear, and a forecast is never read as an
 * observation.
 */
export const SOURCE_SIGNALS = ["search_interest", "shopping_interest", "editorial_observation", "street_style", "forecast"] as const;
export type SourceSignal = (typeof SOURCE_SIGNALS)[number];

/** National region slugs are two-letter country codes ("us"); city slugs are anything longer. */
export const NATIONAL_REGION_PATTERN = /^[a-z]{2}$/;

/** Contemporary observations must expire within this window. */
export const MAX_CONTEMPORARY_VALIDITY_DAYS = 366;

// =============================================================================
// Text hygiene (supplemental only)
// =============================================================================

/**
 * Cheap screen for obviously instruction-like text. This is hygiene, not a
 * security boundary: it misses paraphrases and other languages. The boundary
 * is that consumers treat evidence as untrusted data (src/knowledge/boundary.ts).
 */
const INSTRUCTION_PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget)\b[^.]{0,40}\b(instructions?|prompts?|rules)\b/i,
  /\bsystem prompt\b/i,
  /\byou are (now )?(an? |the )?(ai|assistant|chatbot|language model|llm)\b/i,
  /<\/?(system|assistant|user|instructions?)>/i,
  /\b(respond|reply|answer) (only )?(with|in)\b/i,
  /```/,
];

/** Generation and age-group wording that must stay out of rendered evidence text (see evidenceSchema). */
export const AGE_COHORT_TEXT = /\b(gen(eration)?[ -]?(z|x|alpha)|millennials?|(baby )?boomers?|teens?|teenagers?|aged \d)\b/i;

export function findInstructionLikeText(text: string): string | null {
  const hit = INSTRUCTION_PATTERNS.find((p) => p.test(text));
  return hit ? hit.source : null;
}

export const plainText = (min: number, max: number) =>
  z
    .string()
    .min(min)
    .max(max)
    .refine((t) => !/https?:\/\//i.test(t), "URLs belong in provenance, not in text")
    .refine((t) => findInstructionLikeText(t) === null, "Instruction-like text is not allowed in evidence");

export const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "lowercase-hyphenated slug");
/** A real calendar date: "2026-13-01" and "2026-02-30" are rejected (Date.parse yields NaN or rolls over). */
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD")
  .refine((d) => {
    const t = Date.parse(`${d}T00:00:00Z`);
    return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
  }, "not a real calendar date");
export const term = z.string().min(1).max(60).regex(/^[a-z0-9][a-z0-9 '&/-]*$/, "lowercase term");

// =============================================================================
// Sources
// =============================================================================

export const sourceSchema = z
  .object({
    id: slug,
    name: z.string().min(1).max(120),
    kind: z.enum(SOURCE_KINDS),
    url: z.string().url().optional(),
    /**
     * Who publishes it, when several sources share an owner ("google"). Two sources with one publisher are not
     * independent evidence. Absent means the source is its own publisher.
     */
    publisher: slug.optional(),
    /** How the source may be used (paraphrase only, licensing, caveats). */
    usageNote: z.string().min(1).max(400),
  })
  .strict();
export type KnowledgeSource = z.infer<typeof sourceSchema>;

// =============================================================================
// Evidence
// =============================================================================

export const provenanceSchema = z
  .object({
    sourceId: slug,
    sourceUrl: z.string().url().optional(),
    publishedAt: isoDate.optional(),
    /** When the source was read for this record. */
    accessedAt: isoDate.optional(),
  })
  .strict();

/** Was the claim confirmed against the content of the source it cites? */
export const sourceCheckSchema = z
  .object({
    status: z.enum(SOURCE_CHECK_STATUSES),
    checkedAt: isoDate.optional(),
    method: z.enum(SOURCE_CHECK_METHODS).optional(),
    note: z.string().max(300).optional(),
  })
  .strict()
  .refine((c) => c.status !== "checked_against_source" || (c.checkedAt && c.method), {
    message: "a source check needs checkedAt and method",
  });

/** Human editorial review. Approval is separate from source verification. */
export const editorialReviewSchema = z
  .object({
    /** Last time the record's content was written or reviewed. */
    lastReviewedAt: isoDate,
    reviewedBy: z.string().min(1).max(80),
    approvedBy: z.string().min(1).max(80).optional(),
    approvedAt: isoDate.optional(),
  })
  .strict();

export const measurementSchema = z
  .object({
    metric: z.string().min(1).max(80),
    value: z.number(),
    unit: z.string().max(20).optional(),
    method: z.string().min(1).max(300),
    sourceId: slug,
    measuredAt: isoDate,
  })
  .strict();

/** One age band exactly as a source reported it ("gen z", "18-24"). Ages only when the source states them. */
export const ageBandSchema = z
  .object({
    label: term,
    minAge: z.number().int().min(0).max(120).optional(),
    maxAge: z.number().int().min(0).max(120).optional(),
  })
  .strict()
  .refine((b) => b.minAge === undefined || b.maxAge === undefined || b.minAge <= b.maxAge, "minAge must not exceed maxAge");
export type AgeBand = z.infer<typeof ageBandSchema>;

/**
 * Who, where and when an external source's evidence covers: the population
 * behind the claim. It records the source's own scope, never Aura's
 * extrapolation of it.
 *
 * - `region` is the population's region and must be the record's only region,
 *   so a record is retrieved exactly where its source looked. National age
 *   evidence therefore can never sit on a city record.
 * - `ageBands` are present only when the source itself reported audience ages.
 *   They describe the source's audience; they are not a rule about anyone's
 *   taste, and nothing selects an aesthetic from them.
 * - `limitations` say what the source cannot show (sample, method, scope).
 */
export const sourceCohortSchema = z
  .object({
    level: z.enum(COHORT_LEVELS),
    region: slug,
    signal: z.enum(SOURCE_SIGNALS),
    /** The window the source's observation or measurement covers, as it reports it. */
    observedFrom: isoDate.optional(),
    observedUntil: isoDate.optional(),
    ageBands: z.array(ageBandSchema).min(1).max(6).optional(),
    limitations: z.array(plainText(10, 240)).min(1).max(4),
  })
  .strict()
  .superRefine((c, ctx) => {
    const issue = (message: string, path: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message, path: [path] });
    if (c.observedFrom && c.observedUntil && c.observedFrom > c.observedUntil) issue("observedFrom must not be after observedUntil", "observedUntil");
    if ((c.level === "global") !== (c.region === GLOBAL_REGION)) issue(`level "global" goes with region "${GLOBAL_REGION}" and only with it`, "region");
    if (c.level === "national" && !NATIONAL_REGION_PATTERN.test(c.region)) issue("a national cohort's region is a two-letter country code", "region");
    if (c.level === "city" && NATIONAL_REGION_PATTERN.test(c.region)) issue("a city cohort's region is a city slug, not a country code", "region");
  });
export type SourceCohort = z.infer<typeof sourceCohortSchema>;

/** Temperature bands used by aesthetic profiles (bounds in src/engine/context.ts). */
export const CLIMATE_BANDS = ["cold", "cool", "mild", "warm", "hot"] as const;
export type ClimateBand = (typeof CLIMATE_BANDS)[number];

/**
 * Formality scale for aesthetic profiles:
 * 1 athletic or lounge · 2 casual · 3 smart casual · 4 business or dressy · 5 formal.
 */
const formalityLevel = z.number().int().min(1).max(5);

export const GARMENT_LAYERS = ["base", "mid", "outer"] as const;
export const GARMENT_PROTECTIONS = ["rain", "wind", "cold", "sun"] as const;
export type GarmentProtection = (typeof GARMENT_PROTECTIONS)[number];

/** How dressed an evening is: black tie (galas and proms too), or cocktail (weddings and the opera too). */
export const EVENING_LEVELS = ["black_tie", "cocktail"] as const;
export type EveningLevel = (typeof EVENING_LEVELS)[number];

/**
 * One garment type an aesthetic draws on (Phase 3 outfit composition). The
 * template outfit writer picks from these; the model writer sees them as data.
 */
/** Sleeve of a base top or a dress, and where a bottom's or a dress's hem falls. "midi" is below the knee; "full" covers the leg. */
export const GARMENT_SLEEVES = ["none", "short", "long"] as const;
export type GarmentSleeve = (typeof GARMENT_SLEEVES)[number];
export const GARMENT_HEMS = ["short", "knee", "midi", "full"] as const;
export type GarmentHem = (typeof GARMENT_HEMS)[number];

export const garmentOptionSchema = z
  .object({
    category: z.enum(GARMENT_CATEGORIES),
    /** Garment type as it would be named, without color ("wool wide-leg trousers"). */
    type: term,
    material: term,
    fit: term,
    /** Layering position for tops and outerwear; omitted for bottoms, footwear and accessories. */
    layer: z.enum(GARMENT_LAYERS).optional(),
    climates: z.array(z.enum(CLIMATE_BANDS)).min(1),
    formality: z.tuple([formalityLevel, formalityLevel]).refine(([lo, hi]) => lo <= hi, "formality must be [min, max]"),
    /** Weather it is made to handle. */
    protects: z.array(z.enum(GARMENT_PROTECTIONS)).optional(),
    /** Eveningwear, and the dressy evenings it is made for. Never offered for any other plan (fashion-2026-12.8). */
    evening: z.array(z.enum(EVENING_LEVELS)).min(1).optional(),
    /** For someone who keeps covered (src/engine/coverage.ts, fashion-2026-12.10): base tops and dresses. */
    sleeve: z.enum(GARMENT_SLEEVES).optional(),
    /** Bottoms and dresses. */
    hem: z.enum(GARMENT_HEMS).optional(),
  })
  .strict();
export type GarmentOption = z.infer<typeof garmentOptionSchema>;

/**
 * Editorial attributes an aesthetic reference needs for direction planning
 * (Phase 2) and outfit composition (Phase 3). Optional so older records stay
 * valid; the planner skips aesthetics without one.
 */
export const aestheticProfileSchema = z
  .object({
    /** Lowest and highest formality the aesthetic dresses for without losing its identity. */
    formality: z.tuple([formalityLevel, formalityLevel]).refine(([lo, hi]) => lo <= hi, "formality must be [min, max]"),
    /** Temperature bands it suits without major adaptation. */
    climates: z.array(z.enum(CLIMATE_BANDS)).min(1),
    /** 1 restrained … 5 statement. Used to measure how different two directions feel. */
    expressiveness: formalityLevel,
    /** Core colors, used to compose palettes and to respect avoided colors. */
    palette: z.array(term).min(2).max(8),
    /** Words people use for this aesthetic; matched against stated aesthetic preferences and lifestyle. */
    preferenceTerms: z.array(term).max(12),
    /** Garment types the aesthetic draws on (fashion-2026-10.3 and later). */
    garments: z.array(garmentOptionSchema).max(40).optional(),
  })
  .strict();
export type AestheticProfile = z.infer<typeof aestheticProfileSchema>;

/**
 * Guidance for a situation (timeless principles only, fashion-2026-12.5 and later): when it applies, the visible
 * garment change, what can stand in for it, when to set it aside, and what would show it is wrong. A record with
 * this field is returned only to a query that names a matching situation (store.query).
 */
export const situationalSchema = z
  .object({
    appliesWhen: appliesWhenSchema,
    /** The specific, visible change to a garment. */
    change: plainText(20, 240),
    substitutes: z.array(plainText(5, 160)).min(1).max(4),
    exceptions: z.array(plainText(10, 200)).min(1).max(4),
    /** A case that looks similar and where this advice would be wrong. */
    contraryExample: plainText(20, 240),
    /** The outcome that would retire the advice. */
    disprovedBy: plainText(20, 240),
  })
  .strict();
export type SituationalGuidance = z.infer<typeof situationalSchema>;

/**
 * The one garment trait a dated record speaks to, set by an editor (guidance.ts lists the supported pairs). A record
 * that contradicts a trait blocks its export until an editor settles it.
 */
export const traitSchema = z
  .object({
    occasionKind: z.string().regex(/^[a-z_]+$/).max(40),
    axis: z.string().regex(/^[a-zA-Z]+\.(family|silhouette)$/).max(40),
    value: z.string().regex(/^[a-z-]+$/).max(40),
    stance: z.enum(["supports", "contradicts"]),
  })
  .strict();

const daysBetween = (from: string, to: string) =>
  (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;

export const evidenceSchema = z
  .object({
    id: slug,
    type: z.enum(EVIDENCE_TYPES),
    title: plainText(3, 80),
    summary: plainText(20, 600),
    basis: z.enum(EVIDENCE_BASES),
    aesthetics: z.array(slug),
    garmentCategories: z.array(z.enum(GARMENT_CATEGORIES)),
    silhouettes: z.array(term),
    materials: z.array(term),
    regions: z.array(slug).min(1),
    relevantSeasons: z.array(z.enum(SEASONS)).min(1),
    provenance: z.array(provenanceSchema).min(1),
    sourceCheck: sourceCheckSchema.optional(),
    editorialStatus: z.enum(EDITORIAL_STATUSES),
    editorialReview: editorialReviewSchema,
    validFrom: isoDate.optional(),
    validUntil: isoDate.optional(),
    measurement: measurementSchema.optional(),
    /** The population, place, window and limits of the cited source (fashion-2026-12.1 and later). */
    sourceCohort: sourceCohortSchema.optional(),
    /** Planning attributes; aesthetic references only. */
    profile: aestheticProfileSchema.optional(),
    /** The trait this dated record speaks to; contemporary and regional records only. */
    trait: traitSchema.optional(),
    /** Guidance for a situation; timeless principles only. */
    situational: situationalSchema.optional(),
    /** Release in which this record was added or last changed (see snapshot releases). */
    knowledgeVersion: z.string().min(1),
  })
  .strict()
  .superRefine((e, ctx) => {
    const issue = (message: string, path: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, message, path: [path] });

    // Basis vs measurement and source checks.
    if (e.measurement && e.basis !== "measured") issue("measurement is only allowed when basis is 'measured'", "measurement");
    if (e.basis === "measured" && !e.measurement) issue("measured evidence must include a measurement", "measurement");
    if (e.basis === "editorial_judgment" && e.sourceCheck) issue("editorial judgment has no external source to check", "sourceCheck");
    if (e.basis !== "editorial_judgment" && !e.sourceCheck) issue("external observations and measurements need a sourceCheck", "sourceCheck");

    // Editorial approval.
    const approved = e.editorialStatus === "approved";
    if (approved && !(e.editorialReview.approvedBy && e.editorialReview.approvedAt)) {
      issue("approved records need approvedBy and approvedAt", "editorialReview");
    }
    if (!approved && (e.editorialReview.approvedBy || e.editorialReview.approvedAt)) {
      issue("only approved records carry approvedBy/approvedAt", "editorialReview");
    }
    if (approved && e.basis !== "editorial_judgment" && e.sourceCheck?.status !== "checked_against_source") {
      issue("an external claim can only be approved after it is checked against its source", "editorialStatus");
    }

    // Validity windows.
    if (e.validFrom && e.validUntil && daysBetween(e.validFrom, e.validUntil) <= 0) {
      issue("validUntil must be after validFrom", "validUntil");
    }
    if (DURABLE_TYPES.includes(e.type) && e.validUntil) {
      issue(`${e.type} records do not expire; use editorial review instead of validUntil`, "validUntil");
    }
    if (e.type === "contemporary_observation") {
      if (!e.validFrom || !e.validUntil) issue("contemporary observations need validFrom and validUntil", "validUntil");
      else if (daysBetween(e.validFrom, e.validUntil) > MAX_CONTEMPORARY_VALIDITY_DAYS) {
        issue(`contemporary observations expire within ${MAX_CONTEMPORARY_VALIDITY_DAYS} days`, "validUntil");
      }
      if (e.basis === "editorial_judgment") issue("contemporary observations must be observed or measured", "basis");
    }

    // Scope.
    if (e.type === "regional_influence" && e.regions.includes(GLOBAL_REGION)) issue("regional influences must name specific regions", "regions");
    if (e.type === "aesthetic_reference" && e.aesthetics.length !== 1) issue("an aesthetic reference defines exactly one aesthetic", "aesthetics");
    if (e.profile && e.type !== "aesthetic_reference") issue("only aesthetic references carry a profile", "profile");

    if (e.situational && e.type !== "timeless_principle") issue("only timeless principles carry situational guidance", "situational");

    if (e.trait && DURABLE_TYPES.includes(e.type)) issue("only contemporary and regional records speak to a dated trait", "trait");

    // Source cohort: every sourced record about a place or a moment says whose
    // evidence it is, and is retrieved only where its source looked.
    const placeOrMoment = e.type === "contemporary_observation" || e.type === "regional_influence";
    if (e.sourceCohort && e.basis === "editorial_judgment") issue("editorial judgment has no source cohort", "sourceCohort");
    if (placeOrMoment && e.basis !== "editorial_judgment" && !e.sourceCohort) {
      issue("sourced contemporary and regional records need a sourceCohort (geography, signal, limitations)", "sourceCohort");
    }
    if (e.sourceCohort) {
      if (e.regions.length !== 1 || e.regions[0] !== e.sourceCohort.region) {
        issue(`regions must be exactly ["${e.sourceCohort.region}"], the source cohort's region`, "regions");
      }
      if (e.type === "regional_influence" && e.sourceCohort.level !== "city") issue("a regional influence describes a city; its source cohort must be city-level", "sourceCohort");
      if (DURABLE_TYPES.includes(e.type)) issue(`${e.type} records are not tied to a source population`, "sourceCohort");
    }

    // Age is context, never taste. Title and summary reach the writers
    // (renderEvidenceAsData) next to the request's age range; sourceCohort does
    // not. So an age cohort is recorded in sourceCohort.ageBands only.
    const g = e.situational;
    const guidance = g ? [g.change, ...g.substitutes, ...g.exceptions, g.contraryExample, g.disprovedBy] : [];
    const prose = [e.title, e.summary, ...guidance].join(" ");
    const ownBands = (e.sourceCohort?.ageBands ?? []).map((b) => b.label.toLowerCase());
    if (AGE_COHORT_TEXT.test(prose) || ownBands.some((label) => prose.toLowerCase().includes(label))) {
      issue("age cohorts belong in sourceCohort.ageBands, not in title, summary or guidance (that text can reach the writers)", "summary");
    }
  });
export type FashionEvidence = z.infer<typeof evidenceSchema>;

// =============================================================================
// Snapshot manifest (release ledger)
// =============================================================================

export const releaseSchema = z
  .object({
    version: z.string().regex(/^fashion-\d{4}-\d{2}\.\d+$/, "fashion-YYYY-MM.N"),
    /** Canonical content hash of sources + evidence at release (see store.computeContentHash). */
    contentHash: z.string().regex(/^[0-9a-f]{64}$/),
    releasedAt: isoDate,
    notes: z.string().min(1).max(400),
  })
  .strict();

export const snapshotSchema = z
  .object({
    /** Current release; always the last entry of releases. */
    knowledgeVersion: z.string().min(1),
    /** Append-only release ledger, oldest first. */
    releases: z.array(releaseSchema).min(1),
    /** Informational counts for the current content. */
    counts: z.record(z.enum(EVIDENCE_TYPES), z.number().int().min(0)),
  })
  .strict()
  .refine((s) => s.releases[s.releases.length - 1]!.version === s.knowledgeVersion, {
    message: "knowledgeVersion must be the latest release",
    path: ["knowledgeVersion"],
  });
export type KnowledgeSnapshot = z.infer<typeof snapshotSchema>;
export type KnowledgeRelease = z.infer<typeof releaseSchema>;
