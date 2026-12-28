/**
 * Outfit Composition: contracts (Phase 3)
 *
 * Turns each StyleConcept into a complete garment specification that a
 * downstream image model can depict without reinterpreting, and that a
 * consumer adapter can map to its OutfitSuggestion (see
 * docs/CONSUMER_INTEGRATION_CONTRACT.md §A8 and docs/OUTFIT_COMPOSITION.md).
 *
 * Pure and key-free.
 */

import { z } from "zod";

import { GARMENT_CATEGORIES, GARMENT_LAYERS } from "../knowledge/schema";
import type { CollectionQuality, CurationDiagnostics, QualityAssessment } from "./curate";
import type { TasteApplied } from "./taste-signals";
import type { CollectionDiagnostics, CollectionValidation, ConceptRole, ConstraintCode, DirectionSelection, InterpretedContext, StyleConcept } from "./types";
import { ROLES } from "./types";

export const RECOMMEND_ENGINE_VERSION = "recommend-0.3";
export const RECOMMENDATION_SCHEMA_VERSION = "1.0";

/** Garments per outfit: footwear plus a top and bottom (or a dress) at minimum. */
export const MIN_GARMENTS = 3;
export const MAX_GARMENTS = 7;

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const evidenceId = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

export const garmentDraftSchema = z
  .object({
    category: z.enum(GARMENT_CATEGORIES),
    /** Layering position for tops and outerwear; null for bottoms, footwear and accessories. */
    layer: z.enum(GARMENT_LAYERS).nullable(),
    /** Garment type without color ("wool wide-leg trousers"). */
    type: text(3, 60),
    /** Short display name: color word + type, no period (the consumer shows text before the first "."). */
    name: text(3, 80),
    color: text(3, 40),
    material: text(3, 60),
    fit: text(3, 40),
    silhouette: text(3, 60),
    details: text(3, 160).optional(),
    /** Why this garment is in the look (maps to the consumer's per-garment *Why). */
    why: text(10, 240),
  })
  .strict();
export type GarmentDraft = z.infer<typeof garmentDraftSchema>;

export const outfitDraftSchema = z
  .object({
    role: z.enum(ROLES),
    aesthetic: z.string().min(1).max(60),
    title: text(3, 80),
    garments: z.array(garmentDraftSchema).min(MIN_GARMENTS).max(MAX_GARMENTS),
    /** Layering order, and what comes off when it warms up or moves indoors. */
    layering: text(10, 400),
    proportionStrategy: text(10, 400),
    colorStrategy: text(10, 400),
    textureStrategy: text(10, 400),
    /** Concise editorial rationale (maps to the consumer's styleReasoning). */
    stylingRationale: text(20, 600),
    /** How the outfit handles the weather (maps to weatherStory). */
    weatherNotes: text(10, 400),
    proTip: text(10, 300),
    evidenceIds: z.array(evidenceId).min(1).max(16),
  })
  .strict();
export type OutfitDraft = z.infer<typeof outfitDraftSchema>;

export const outfitDraftsSchema = z.object({ outfits: z.array(outfitDraftSchema).length(3) }).strict();

export interface GarmentSpec extends GarmentDraft {
  id: string;
}

export interface OutfitSpec extends Omit<OutfitDraft, "garments"> {
  id: string;
  conceptId: string;
  garments: GarmentSpec[];
  knowledgeVersion: string;
}

// =============================================================================
// Validation
// =============================================================================

export const OUTFIT_ISSUE_CODES = [
  "outfit_coverage",
  "aesthetic_mismatch",
  "incomplete_outfit",
  "missing_outer_layer",
  "missing_constraint",
  "occasion_mismatch",
  "avoided_color",
  "avoided_item",
  "name_format",
  "generic_why",
  "fit_not_honored",
  "not_distinct_garments",
  "evidence_not_provided",
  "unsupported_claim",
  "minor_safety",
  "outfit_schema",
] as const;
export type OutfitIssueCode = (typeof OUTFIT_ISSUE_CODES)[number];

/** `message` may quote request or model text; revision prompts use only code, role, field and category. */
export interface OutfitIssue {
  code: OutfitIssueCode;
  role?: ConceptRole;
  field?: keyof OutfitDraft | keyof GarmentDraft;
  category?: GarmentDraft["category"];
  constraint?: ConstraintCode;
  message: string;
}

export interface OutfitValidation {
  passed: boolean;
  issues: OutfitIssue[];
  /**
   * Weather gaps on a style the person asked for: shown as advice, never failures, and
   * followed by weather-ready alternatives (BUG-20261128-d915). Empty otherwise.
   */
  advisories: OutfitIssue[];
  /** Core slots (top or dress, bottom, outerwear, footwear) whose garment type differs, per pair. */
  differingCoreSlots: { a: ConceptRole; b: ConceptRole; slots: number }[];
}

// =============================================================================
// Collection
// =============================================================================

export interface Recommendation {
  role: ConceptRole;
  concept: StyleConcept;
  outfit: OutfitSpec;
  /** Phase 4 rubric assessment; absent when curation is off. */
  quality?: QualityAssessment;
  /**
   * Present only on a look the person asked for whose garments do not handle the weather: the gaps
   * as plain advice. The look is still shown first; `weatherAlternatives` follow it.
   */
  weatherAdvice?: WeatherAdvice;
}

export interface WeatherAdvice {
  /** One sentence for the client, e.g. "This look isn't built for today's weather: …". */
  note: string;
  gaps: { constraint: ConstraintCode | null; category: GarmentDraft["category"] | null; message: string }[];
}

export const WEATHER_ALTERNATIVE_KINDS = ["weather_ready", "weather_first"] as const;
export type WeatherAlternativeKind = (typeof WEATHER_ALTERNATIVE_KINDS)[number];

/**
 * An extra suggestion shown after a requested look that does not handle the weather (never instead of it):
 * - weather_ready: the same style, with only the pieces that miss the weather taken from the closest
 *   aesthetic's vocabulary;
 * - weather_first: the aesthetic that best suits today's weather, not already among the three looks.
 * Every alternative passes every outfit check, weather included. Template-built; no model calls.
 */
export interface WeatherAlternative {
  kind: WeatherAlternativeKind;
  /** The role of the requested look this follows. */
  follows: ConceptRole;
  concept: StyleConcept;
  outfit: OutfitSpec;
  /** One sentence for the client: what this option changes and why. */
  note: string;
  /** Garment types taken from other aesthetics' vocabularies (weather_ready). */
  borrowed: string[];
}

/**
 * constraints_unmet: outfits were composed but at least one fails a hard check (usually the weather: a stated
 * aesthetic whose garments cannot cover it). They are returned with the issues in `errors`; never present them as ok.
 */
export type RecommendationStatus = "ok" | "fallback" | "constraints_unmet" | "invalid_request" | "insufficient_knowledge";

export interface RecommendationCollection {
  schemaVersion: typeof RECOMMENDATION_SCHEMA_VERSION;
  engineVersion: typeof RECOMMEND_ENGINE_VERSION;
  /** The concept stage's engine version (src/engine/types.ts). */
  conceptEngineVersion: string;
  status: RecommendationStatus;
  requestId: string | null;
  contextFingerprint: string | null;
  knowledgeVersion: string;
  asOf: string;
  interpreted: InterpretedContext | null;
  selection: Omit<DirectionSelection, "candidates"> | null;
  recommendations: Recommendation[];
  validation: { concepts: CollectionValidation | null; outfits: OutfitValidation | null };
  /** Phase 4 rubric scores and curation decisions; null when curation is off or nothing was composed. */
  quality: CollectionQuality | null;
  /** Weather-appropriate follow-ups to a requested look the weather does not suit; empty otherwise. */
  weatherAlternatives: WeatherAlternative[];
  errors: string[];
  diagnostics: {
    concepts: CollectionDiagnostics;
    outfits: CollectionDiagnostics | null;
    curation: CurationDiagnostics | null;
    totalModelCalls: number;
    latencyMs: number;
    /**
     * Learned taste (Phase 5, taste loop S2): one entry per leaning and pass in the request, as `honored`,
     * `overridden:<constraint or stated preference>`, `not_applicable` or `not_honored`. Absent on a cold request.
     */
    tasteApplied?: TasteApplied[];
  };
}
