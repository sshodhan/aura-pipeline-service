/**
 * Inspiration catalog: choosing references for one request
 *
 * Filter, then rank, then vary (docs/INSPIRATION_CATALOG.md §Retrieval):
 *
 * 1. **Filter.** A look goes when it breaks the weather, the occasion, a stated
 *    exclusion, the coverage asked for or the range of clothing. The rules are the
 *    engine's own (`garmentConflicts`, `outfitIssues`), so a reference is held to the
 *    same bar as a finished outfit. An alternative can rescue a look only if the
 *    changed outfit passes everything itself.
 * 2. **Rank.** What the person stated, then learned taste, then how closely it fits
 *    the day. Age and city never change the result.
 * 3. **Vary.** One look per styling idea, and never the same lower-half shape with
 *    the same kind of color idea twice.
 *
 * Fewer than `MIN_REFERENCES`, an occasion the catalog doesn't cover, or a person
 * who may be under 18 all give a fallback: the ordinary path, with the reason.
 *
 * Pure and key-free.
 */

import { createHash } from "node:crypto";

import { recommendationContextSchema } from "../baseline/fixtures";
import { contextFingerprint, interpretContext } from "../engine/context";
import { climateDistance } from "../engine/garments";
import { exclusionsOf, type Exclusion } from "../engine/exclusions";
import type { OutfitIssueCode } from "../engine/outfit-types";
import { outfitIssues } from "../engine/outfit-validate";
import { contradictsFit, garmentConflicts } from "../engine/taste-signals";
import { classifySilhouettes, consumerSlots, outfitHas, outfitHasPassed, traitText, traitsOf } from "../engine/traits";
import type { ConstraintCode, InterpretedContext, OccasionKind } from "../engine/types";
import type { KnowledgeStore } from "../knowledge/store";
import { z } from "zod";

import { isShadeOf } from "./colors";
import { PRESENTATIONS, type AlternativeWeather, type Presentation, type Setting } from "./schema";
import { asOutfit, type Catalog, type LookStatus, type LookVersion, type ResolvedLook, type ResolvedPiece } from "./store";

export const MIN_REFERENCES = 3;
export const TARGET_REFERENCES = 8;

export const COVERAGE = ["arms", "legs"] as const;

export const catalogRequestSchema = z
  .object({
    context: recommendationContextSchema,
    /** Areas the clothes must cover, indoors as well as out. */
    coverage: z.array(z.enum(COVERAGE)).optional(),
    /** The range to choose from. Without it, the stated gender expression decides, and "either" when none is stated. */
    presentation: z.enum([...PRESENTATIONS, "any"]).optional(),
  })
  .strict();
export type CatalogRequest = z.infer<typeof catalogRequestSchema>;

/**
 * The setting each occasion belongs to; null when the catalog has no looks for it.
 * Every kind is listed, so a new one in the engine fails the type check here until
 * someone decides where it goes.
 */
export const SETTING_OF: Record<OccasionKind, Setting[] | null> = {
  office: ["work"],
  business: ["work"],
  casual_work: ["everyday"],
  errands: ["everyday"],
  travel: ["everyday"],
  study: ["everyday"],
  outing: ["everyday"],
  hangout: ["everyday"],
  home: ["everyday"],
  brunch: ["everyday", "social"],
  date: ["social"],
  dinner: ["social"],
  drinks: ["social"],
  meal_out: ["social"],
  celebration: ["social"],
  party: ["social"],
  night_out: ["social"],
  live_event: ["social"],
  formal_event: null,
  athletic: null,
  unrecognized: null,
};

export type FilterCode =
  | ConstraintCode
  | OutfitIssueCode
  | "occasion_kind"
  | "clothing_range"
  | "coverage"
  | "bare_legs_in_cold"
  | "coat_too_warm"
  | "alternative_for_other_weather";

/** Outfit checks that are preferences or belong to a written outfit, not reasons to drop a reference. */
const NOT_A_FILTER: ReadonlySet<OutfitIssueCode> = new Set<OutfitIssueCode>(["fit_not_honored", "evidence_not_provided"]);

export interface Reference {
  lookId: string;
  lookHash: string;
  ideaId: string;
  /** The alternative used, or null for the look as written. */
  alternative: AlternativeWeather | null;
  /** Why it was chosen, in plain words. */
  reasons: string[];
}

export type FallbackReason = "may_be_under_18" | "occasion_not_covered" | "too_few_references";

export interface Retrieval {
  catalogVersion: string;
  requestFingerprint: string;
  outcome: "references" | "fallback";
  fallbackReason: FallbackReason | null;
  /** Empty on a fallback. */
  references: Reference[];
  /** What each dropped look broke, as written. */
  filteredOut: { lookId: string; codes: FilterCode[] }[];
  /** Exclusions that aren't in the table, so were matched word for word. */
  exclusionsReadLiterally: string[];
}

export interface RetrieveOptions {
  asOf: string;
  /** Default: approved looks only. Review tools and tests also read drafts. */
  statuses?: readonly LookStatus[];
  target?: number;
}

/** The clothing range for a request. No stated expression means no gendered default. */
export function rangeOf(request: CatalogRequest): Presentation | "any" {
  if (request.presentation) return request.presentation;
  const g = request.context.demographics?.genderExpression?.trim().toLowerCase() ?? "";
  if (/^(female|woman|women|feminine)$/.test(g)) return "womens";
  if (/^(male|man|men|masculine)$/.test(g)) return "menswear";
  return "either";
}

const legsCovered = (pieces: ResolvedPiece[]) => {
  const lower = pieces.find((p) => p.category === "bottom") ?? pieces.find((p) => p.category === "dress");
  return lower?.hem === "full" || (lower?.hem === "midi" && pieces.some((p) => /\b(tights|knee-high)\b/.test(p.type)));
};
/** The base layer has to do it, because a jacket comes off. */
const armsCovered = (pieces: ResolvedPiece[]) => pieces.some((p) => p.sleeve === "long" && (p.category === "dress" || (p.category === "top" && p.layer === "base")));

/** An alternative is written for one kind of weather, and its reason says so. A rain layer also stops wind. */
function isForWeather(weather: AlternativeWeather | null, s: InterpretedContext["signals"]): boolean {
  if (weather === "rain") return s.precipitation !== "none" || s.windy;
  if (weather === "cold") return s.climate === "cold" || s.climate === "cool";
  if (weather === "mild") return s.climate === "mild" || s.climate === "warm";
  return true;
}

/** Everything a person or a model would read about this version of a look. */
const proseOf = (l: ResolvedLook, v: LookVersion) =>
  [l.idea.title, l.idea.colorIdea, l.idea.proportionIdea, l.idea.detail, l.idea.why, l.look.title, l.look.note, v.reason ?? "", ...v.pieces.map((p) => p.why)].join("\n").toLowerCase();

interface Reading {
  request: CatalogRequest;
  interpreted: InterpretedContext;
  codes: ReadonlySet<ConstraintCode>;
  range: Presentation | "any";
  exclusions: Exclusion[];
  /** Avoided colors, with any color the person listed among their limits. */
  colors: string[];
}

/** What one version of a look breaks. Empty when it can be used. */
export function breaks(l: ResolvedLook, v: LookVersion, r: Reading, catalog: Catalog): FilterCode[] {
  const out = new Set<FilterCode>();
  const s = r.interpreted.signals;
  if (!(SETTING_OF[s.occasionKind] ?? []).some((x) => l.look.settings.includes(x))) out.add("occasion_kind");
  if (r.range !== "any" && l.look.presentation !== "either" && l.look.presentation !== r.range) out.add("clothing_range");
  if (out.size > 0) return [...out]; // made for another occasion or range: no garment change can help
  for (const p of v.pieces) {
    for (const code of garmentConflicts(p.tags, { signals: s, codes: r.codes }, "alternative")) out.add(code);
    if (r.colors.some((c) => isShadeOf(p.color, c))) out.add("avoided_color");
  }
  const prose = proseOf(l, v);
  if (r.colors.some((c) => isShadeOf(prose, c))) out.add("avoided_color");
  // The engine checks the garments below; this adds the idea's own text, which it never sees.
  if (r.exclusions.some((x) => x.namedIn(prose))) out.add("avoided_item");
  if (!isForWeather(v.weather, s)) out.add("alternative_for_other_weather");
  // The engine lets a garment sit one climate band away. For the coat itself that means wool at 19°C.
  if (s.climate !== "cold" && v.pieces.some((p) => p.category === "outerwear" && p.layer === "outer" && climateDistance(p.tags, s.climate) > 0)) out.add("coat_too_warm");
  const issues = outfitIssues(asOutfit(l, v), {
    interpreted: r.interpreted, concepts: [], providedEvidenceIds: l.idea.principles, hasRegionalEvidence: false, hasContemporaryEvidence: false, garments: catalog.garments,
  });
  for (const i of issues) if (!NOT_A_FILTER.has(i.code)) out.add(i.code === "missing_constraint" && i.constraint ? i.constraint : i.code);
  if (r.request.coverage?.includes("legs") && !legsCovered(v.pieces)) out.add("coverage");
  if (r.request.coverage?.includes("arms") && !armsCovered(v.pieces)) out.add("coverage");
  if (s.climate === "cold" && !legsCovered(v.pieces)) out.add("bare_legs_in_cold");
  return [...out];
}

interface Scored {
  look: ResolvedLook;
  version: LookVersion;
  /** Compared in order: stated, learned, fit to the day. */
  score: [number, number, number];
  tie: string;
  reasons: string[];
}

const distance = (n: number, [lo, hi]: readonly [number, number]) => (n < lo ? lo - n : n > hi ? n - hi : 0);

function score(look: ResolvedLook, version: LookVersion, r: Reading, fingerprint: string): Scored {
  const s = r.interpreted.signals;
  const { pieces } = version;
  const reasons: string[] = [];
  let stated = 0;
  if (s.preferredAesthetics.includes(look.idea.aesthetic)) {
    stated += 2;
    reasons.push(`Matches the style asked for (${look.idea.aesthetic.replace(/-/g, " ")})`);
  }
  const colors = s.preferredColors.filter((c) => pieces.some((p) => isShadeOf(p.color, c)));
  if (colors.length > 0) {
    stated += Math.min(colors.length, 2);
    reasons.push(`Uses a preferred color (${colors.join(", ")})`);
  }
  if (s.fit) {
    const clothes = pieces.filter((p) => p.category !== "accessory" && p.category !== "footwear");
    if (clothes.some((p) => classifySilhouettes(traitText(p)).some((x) => contradictsFit(s.fit, x)))) stated -= 1;
    else if (clothes.some((p) => `${p.fit} ${p.silhouette}`.includes(s.fit!))) {
      stated += 1;
      reasons.push(`Has the fit asked for (${s.fit})`);
    }
  }

  const has = (t: { axis: Parameters<typeof outfitHas>[1]; value: string }) => outfitHas(pieces, t.axis, t.value);
  const leanings = [...(s.taste?.confirmed ?? []).filter(has).map(() => 2), ...(s.taste?.tentative ?? []).filter(has).map(() => 1)];
  const passes = (s.taste?.passes ?? []).filter((t) => outfitHasPassed(pieces, t.axis, t.value)).length;
  const learned = leanings.reduce((a, b) => a + b, 0) - 2 * passes;
  if (leanings.length > 0) reasons.push(`Has ${leanings.length === 1 ? "a trait" : "traits"} this person has picked before`);

  const mean = (f: (p: ResolvedPiece) => number) => pieces.reduce((n, p) => n + f(p), 0) / pieces.length;
  const off = mean((p) => distance(s.targetFormality, p.tags.formality)) + mean((p) => climateDistance(p.tags, s.climate));
  // Half steps, so looks that fit about equally well tie, and the request itself decides between them.
  const fit = -Math.round(off * 2) / 2;
  reasons.push(version.weather ? `Suits the day with its ${version.weather} changes: ${version.reason}` : "Suits the weather and the occasion as written");
  return { look, version, score: [stated, learned, fit], tie: createHash("sha256").update(`${fingerprint}|${look.id}`).digest("hex"), reasons };
}

const compare = (a: Scored, b: Scored) => b.score[0] - a.score[0] || b.score[1] - a.score[1] || b.score[2] - a.score[2] || (a.tie < b.tie ? -1 : 1);

/** The lower half's family and leg shape, as the app names them ("trousers wide", "skirt"). */
export function lowerShape(pieces: ResolvedPiece[]): string {
  const g = consumerSlots(pieces).lowerBody;
  if (!g) return "none";
  const shape = classifySilhouettes(traitText(g)).find((x) => ["wide", "straight", "flared", "tapered", "fitted"].includes(x));
  return [traitsOf(g, "lowerBody").family, shape ?? g.fit].join(" ");
}

/** Reads a request once, for the filter and the ranking. */
export function readRequest(request: CatalogRequest, knowledge: KnowledgeStore, asOf: string): Reading {
  const interpreted = interpretContext(request.context, knowledge, { asOf });
  // The engine reads limits wherever the person states them: in the list, or "dinner, no leather" in the occasion.
  const exclusions = exclusionsOf(interpreted.signals);
  const colors = [...interpreted.signals.avoidedColors, ...exclusions.filter((x) => !x.known).map((x) => x.phrase)];
  return { request, interpreted, codes: new Set(interpreted.constraints.map((c) => c.code)), range: rangeOf(request), exclusions, colors };
}

/** The version of a look to use for a request: as written, or else its first alternative that passes everything. */
export function usableVersion(l: ResolvedLook, r: Reading, catalog: Catalog): LookVersion | null {
  return l.versions.find((v) => breaks(l, v, r, catalog).length === 0) ?? null;
}

export function retrieve(request: CatalogRequest, catalog: Catalog, knowledge: KnowledgeStore, options: RetrieveOptions): Retrieval {
  const { context } = request;
  const r = readRequest(request, knowledge, options.asOf);
  // City and age are left out, so neither can change which references a person gets, even between ties.
  const { ageRange: _age, ...demographics } = context.demographics ?? {};
  const requestFingerprint = createHash("sha256")
    .update([contextFingerprint({ ...context, city: "-", demographics }), r.range, [...(request.coverage ?? [])].sort().join(",")].join("|"))
    .digest("hex")
    .slice(0, 16);
  const base = { catalogVersion: catalog.version, requestFingerprint, exclusionsReadLiterally: r.exclusions.filter((x) => !x.known).map((x) => x.phrase) };
  const fallback = (fallbackReason: FallbackReason, filteredOut: Retrieval["filteredOut"] = []): Retrieval => ({ ...base, outcome: "fallback", fallbackReason, references: [], filteredOut });

  if (r.interpreted.signals.minor) return fallback("may_be_under_18");
  if (!SETTING_OF[r.interpreted.signals.occasionKind]) return fallback("occasion_not_covered");

  const statuses = options.statuses ?? ["approved"];
  const filteredOut: Retrieval["filteredOut"] = [];
  const candidates: Scored[] = [];
  for (const look of catalog.looks.filter((l) => statuses.includes(l.status))) {
    const codes = breaks(look, look.versions[0]!, r, catalog);
    const wrongKind = codes.includes("occasion_kind") || codes.includes("clothing_range");
    const version = codes.length === 0 ? look.versions[0]! : wrongKind ? undefined : look.versions.slice(1).find((v) => breaks(look, v, r, catalog).length === 0);
    if (version) candidates.push(score(look, version, r, requestFingerprint));
    else filteredOut.push({ lookId: look.id, codes });
  }

  const chosen: Scored[] = [];
  const ideas = new Set<string>();
  const shapes = new Set<string>();
  for (const c of candidates.sort(compare)) {
    const shape = `${lowerShape(c.version.pieces)}|${c.look.idea.colorKind}`;
    if (ideas.has(c.look.idea.id) || shapes.has(shape)) continue;
    ideas.add(c.look.idea.id);
    shapes.add(shape);
    chosen.push(c);
    if (chosen.length === (options.target ?? TARGET_REFERENCES)) break;
  }
  if (chosen.length < MIN_REFERENCES) return fallback("too_few_references", filteredOut);
  return {
    ...base,
    outcome: "references",
    fallbackReason: null,
    references: chosen.map((c) => ({ lookId: c.look.id, lookHash: c.look.hash, ideaId: c.look.idea.id, alternative: c.version.weather, reasons: c.reasons })),
    filteredOut,
  };
}
