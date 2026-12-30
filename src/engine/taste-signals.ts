/**
 * Learned taste → engine signals (Phase 5, taste loop S2)
 *
 * Reads an app TasteProfile (src/engine/taste.ts) into what the planner and the
 * writers use. **Learned taste always loses:** stated preferences, weather
 * constraints, the occasion's formality and `minor_safe` beat it every time.
 *
 * - **Confirmed leanings** steer the best bet only.
 * - **Tentative leanings** are hints for the exploration look only.
 * - **Passes** are a soft avoid for every look: a passed garment is used only
 *   when a constraint needs it. They never become constraints.
 * - **Unknown axes** are unknowns, and exploration varies one: the first in
 *   contract order.
 *
 * This module is also the one definition of "this garment conflicts with the
 * request" for taste (`garmentConflicts`). The planner's bonus, the writer's
 * weights, the diagnostics and the taste report all use it, so a leaning can't
 * be refused in one place and followed in another.
 *
 * Pure and key-free.
 */

import type { ClimateBand, GarmentOption } from "../knowledge/schema";
import type { KnowledgeStore } from "../knowledge/store";
import { GARMENT_PATTERNS as P, breathesInHeat, climateDistance, garmentIndex, garmentText, gripsSnow, knitAtBlackTie, outOfPlaceAtWork, protectsAgainst, suitsEvening, trainsInShoes } from "./garments";
import { allowedForm, excludedBy, exclusionsOf } from "./exclusions";
import { compareLeanings, namesATaste, TASTE_AXES, axisField, type TasteAxis, type TasteField, type TasteLeaning, type TasteProfile } from "./taste";
import { consumerSlots, fieldOf, hasPassedTrait, hasTrait, outfitHas, outfitHasPassed, type GarmentLike } from "./traits";
import type { ConceptRole, ConstraintCode, ContextSignals } from "./types";
import { picks } from "./person-claims";
import { MINOR_UNSAFE } from "./validate";

/** What beat a learned leaning or pass: a constraint, or something the person stated. */
export type TasteReason = ConstraintCode | "stated_fit" | "stated_aesthetic";

export interface TasteOverride {
  kind: "leaning" | "pass";
  axis: TasteAxis;
  value: string;
  reason: TasteReason;
}

/** What the engine does with a taste profile. Present on the signals only when the profile has something to act on. */
export interface TasteSignals {
  /** Confirmed leanings that survive the context; they steer the best bet. */
  confirmed: TasteLeaning[];
  /** Tentative leanings that survive the context; hints for the exploration look only. */
  tentative: TasteLeaning[];
  /** Soft avoids for every look: used only when a constraint needs them. */
  passes: TasteLeaning[];
  /** In contract order. */
  unknownAxes: TasteAxis[];
  /** The one unknown axis the exploration look varies, or null. */
  varyAxis: TasteAxis | null;
  /** Leanings and passes set aside, with what beat them. */
  overridden: TasteOverride[];
}

/** `not_honored`: a pass appears in a look although a garment without it would have done. */
export type TasteOutcome = "honored" | `overridden:${TasteReason}` | "not_applicable" | "not_honored";

/** One leaning or pass from the request, and what became of it (RecommendationCollection.diagnostics.tasteApplied). */
export interface TasteApplied {
  kind: "leaning" | "pass";
  axis: TasteAxis;
  value: string;
  strength: TasteLeaning["strength"];
  outcome: TasteOutcome;
}

// =============================================================================
// Conflicts with the request
// =============================================================================

/** The parts of an interpreted request that can rule a garment out. */
export interface TasteContext {
  signals: Pick<ContextSignals, "formalityBand" | "targetFormality" | "evening" | "exercise" | "occasionKind" | "dressCode" | "climate" | "fit" | "minor" | "preferredAesthetics" | "avoidedItems" | "keepCovered">;
  codes: ReadonlySet<ConstraintCode>;
}

/**
 * How closely a garment must suit the request:
 * - "leaning": to be picked *because* of learned taste. It must cover the target formality and suit the exact climate;
 * - "alternative": to stand in for a passed garment. The writer's own bar: the formality band, and at most one climate band away.
 */
export type TasteStrictness = "leaning" | "alternative";

/** The constraint a climate mismatch breaks. */
const CLIMATE_CODE: Record<ClimateBand, ConstraintCode> = { cold: "insulation", cool: "warm_layer", mild: "light_layer", warm: "breathable", hot: "breathable" };

/** Which conflict to report first when a garment has several: what the person ruled out, then what the day needs, then the occasion, then comfort. */
const REPORT_ORDER: ConstraintCode[] = [
  "avoid_items", "keep_covered", "rain_protection", "snow_protection", "insulation", "wind_protection", "performance", "formality", "breathable", "warm_layer", "light_layer",
];

/**
 * Every constraint a vocabulary garment would break in the slot it fills. Empty when it suits the request.
 * It must be at least as strict as the outfit validator, or taste could bring in a garment that fails the request
 * (tests/unit/taste-truth.test.ts swaps every accepted garment into real looks and validates them).
 */
export function garmentConflicts(g: GarmentOption, ctx: TasteContext, strictness: TasteStrictness = "leaning"): ConstraintCode[] {
  const field = fieldOf(g);
  if (!field) return [];
  const out: ConstraintCode[] = [];
  const add = (code: ConstraintCode) => !out.includes(code) && out.push(code);
  const { signals: s, codes } = ctx;
  if (allowedForm(g, exclusionsOf(s)) === null) add(excludedBy(g, exclusionsOf({ keepCovered: s.keepCovered })) ? "keep_covered" : "avoid_items");
  const [lo, hi] = strictness === "leaning" ? [s.targetFormality, s.targetFormality] : s.formalityBand;
  if (g.formality[0] > hi || g.formality[1] < lo || !suitsEvening(g, s) || knitAtBlackTie(g, s) || outOfPlaceAtWork(g, s)) add("formality");
  if (climateDistance(g, s.climate) > (strictness === "leaning" ? 0 : 1)) add(CLIMATE_CODE[s.climate]);

  // The outer layer and the footwear carry the weather protections; the other slots don't have to.
  const outer = g.category === "outerwear" && g.layer === "outer";
  if ((outer || field === "footwear") && codes.has("rain_protection") && !protectsAgainst(g, "rain")) add("rain_protection");
  if (outer && codes.has("snow_protection") && !(protectsAgainst(g, "rain") && protectsAgainst(g, "cold"))) add("snow_protection");
  if (field === "footwear" && codes.has("snow_protection") && !(gripsSnow(g, s) && protectsAgainst(g, "rain"))) add("snow_protection");
  if (outer && codes.has("insulation") && !protectsAgainst(g, "cold")) add("insulation");
  if (outer && codes.has("wind_protection") && !protectsAgainst(g, "wind")) add("wind_protection");

  if (codes.has("performance") && !(field === "footwear" ? P.athleticFootwear : P.technical).test(garmentText(g))) add("performance");
  // The validator accepts trail boots, which suit a hike. Taste never brings boots to an activity. A hike in
  // snow is the exception: it needs them.
  if (codes.has("performance") && field === "footwear" && P.snowFootwear.test(g.type) && (!codes.has("snow_protection") || trainsInShoes(s))) add("performance");
  if (codes.has("breathable") && !breathesInHeat(g)) add("breathable");
  return out;
}

/** The one conflict to report for a garment, or null when it suits the request. */
export function garmentConflict(g: GarmentOption, ctx: TasteContext, strictness: TasteStrictness = "leaning"): ConstraintCode | null {
  const all = garmentConflicts(g, ctx, strictness);
  return REPORT_ORDER.find((c) => all.includes(c)) ?? all[0] ?? null;
}

/**
 * What rules out every candidate, or null when at least one suits the request (or there are none).
 * The reason comes from the closest candidate: the one with the fewest conflicts.
 */
export function ruledOutBy(candidates: GarmentOption[], ctx: TasteContext, strictness: TasteStrictness = "leaning"): ConstraintCode | null {
  let closest: ConstraintCode[] | null = null;
  for (const g of candidates) {
    const all = garmentConflicts(g, ctx, strictness);
    if (all.length === 0) return null;
    if (!closest || all.length < closest.length) closest = all;
  }
  return closest ? (REPORT_ORDER.find((c) => closest.includes(c)) ?? closest[0]!) : null;
}

/** Every vocabulary garment, one per type. */
export const vocabulary = (store: KnowledgeStore): GarmentOption[] => [...garmentIndex(store).values()];

// =============================================================================
// Interpretation
// =============================================================================

/** Stated fit terms (FIT_TERMS in context.ts) grouped by which learned silhouettes they contradict. */
const CLOSE_FIT_TERMS = new Set(["slim", "fitted", "tailored", "structured"]);
const LOOSE_FIT_TERMS = new Set(["relaxed", "oversized", "loose", "wide", "boxy", "flowing"]);
const CLOSE_SILHOUETTES = new Set(["fitted", "tapered"]);
const LOOSE_SILHOUETTES = new Set(["relaxed", "oversized", "wide", "flared"]);
/** The silhouette a stated fit term names, to drop a learned pass on exactly what was asked for. */
const FIT_TERM_SILHOUETTE: Record<string, string> = {
  relaxed: "relaxed", loose: "relaxed", flowing: "relaxed", oversized: "oversized", boxy: "oversized",
  wide: "wide", straight: "straight", slim: "fitted", fitted: "fitted", tailored: "fitted", structured: "fitted",
};

/** Whether a learned silhouette contradicts the stated fit. The interpreter and the taste report share this test. */
export const contradictsFit = (fit: string | null | undefined, silhouette: string): boolean =>
  Boolean(fit) && ((CLOSE_FIT_TERMS.has(fit!) && LOOSE_SILHOUETTES.has(silhouette)) || (LOOSE_FIT_TERMS.has(fit!) && CLOSE_SILHOUETTES.has(silhouette)));

function overrideReason(kind: TasteOverride["kind"], l: TasteLeaning, ctx: TasteContext, garments: GarmentOption[]): TasteReason | null {
  const { fit } = ctx.signals;
  if (fit && l.axis.endsWith(".silhouette")) {
    if (kind === "pass") {
      if (FIT_TERM_SILHOUETTE[fit] === l.value) return "stated_fit";
    } else if (contradictsFit(fit, l.value)) return "stated_fit";
  }
  if (kind === "pass") return null; // a pass yields garment by garment, in the writer
  if (ctx.signals.minor && MINOR_UNSAFE.test(l.value)) return "minor_safe"; // the validators' own list
  // A leaning no garment can follow without breaking a constraint is set aside. One no garment has at all is not applicable.
  return ruledOutBy(garments.filter((g) => hasTrait(g, l.axis, l.value)), ctx);
}

/**
 * The engine's reading of a taste profile, or undefined when there is nothing to act on (a cold start).
 * `garments` is the whole vocabulary: a leaning is judged against what the service could actually pick.
 * An `unspecified` value is not acted on: the classifier could not tell, which is not a taste.
 */
export function interpretTaste(taste: TasteProfile, ctx: TasteContext, garments: GarmentOption[]): TasteSignals | undefined {
  const learned = { leanings: taste.leanings.filter(namesATaste), passes: taste.passes.filter(namesATaste) };
  if (learned.leanings.length === 0 && learned.passes.length === 0 && taste.unknownAxes.length === 0) return undefined;
  const overridden: TasteOverride[] = [];
  // Contract order, so two profiles with the same contents (the same fingerprint) are read the same way.
  const keep = (list: TasteLeaning[], kind: TasteOverride["kind"]) =>
    [...list].sort(compareLeanings).filter((l) => {
      const reason = overrideReason(kind, l, ctx, garments);
      if (reason) overridden.push({ kind, axis: l.axis, value: l.value, reason });
      return !reason;
    });
  const leanings = keep(learned.leanings, "leaning");
  const passes = keep(learned.passes, "pass");
  const unknownAxes = TASTE_AXES.filter((a) => taste.unknownAxes.includes(a));
  return {
    confirmed: leanings.filter((l) => l.strength === "confirmed"),
    tentative: leanings.filter((l) => l.strength === "tentative"),
    passes,
    unknownAxes,
    varyAxis: unknownAxes[0] ?? null,
    overridden,
  };
}

/** Whether a garment is one the person passed on. The writer and the diagnostics share this reading (`hasPassedTrait`). */
export const isPassed = (g: GarmentLike, passes: TasteLeaning[]): boolean => passes.some((p) => hasPassedTrait(g, p.axis, p.value));

const FIELD_LABEL: Record<TasteField, string> = { baseLayer: "base layer", lowerBody: "lower body", outerwear: "outerwear", footwear: "footwear" };

/** A plain label for an axis: "outerwear family", "lower body silhouette". */
export const axisLabel = (axis: TasteAxis): string => `${FIELD_LABEL[axisField(axis)]} ${axis.split(".")[1]}`;

const REASON_TEXT: Record<TasteReason, string> = {
  stated_fit: "the stated fit wins",
  stated_aesthetic: "the stated aesthetic wins",
  minor_safe: "age-appropriate styling wins",
  formality: "the occasion's formality wins",
  rain_protection: "rain protection wins",
  snow_protection: "snow protection wins",
  insulation: "insulation against the cold wins",
  wind_protection: "wind protection wins",
  sun_protection: "sun protection wins",
  warm_layer: "warmth for the cool weather wins",
  light_layer: "the mild weather wins",
  breathable: "breathability in the heat wins",
  performance: "the activity's performance needs win",
  avoid_colors: "the stated avoided colors win",
  avoid_items: "what the person ruled out wins",
  keep_covered: "what the person keeps covered wins",
};

/** Interpretation lines for a profile: opportunities (learned, marked as such) and unknowns. Enum values only, no free text. */
export function describeTaste(t: TasteSignals): { inferredOpportunities: string[]; unknowns: string[] } {
  const inferredOpportunities = [
    ...t.confirmed.map((l) => `Learned taste (confirmed, ${picks(l.evidence)}): ${axisLabel(l.axis)} ${l.value}; the best bet leans this way`),
    ...t.tentative.map((l) => `Learned hint (tentative, ${picks(l.evidence)}): ${axisLabel(l.axis)} ${l.value}; for the exploration look only`),
    ...t.passes.map((l) => `Learned pass (${picks(l.evidence)}): ${axisLabel(l.axis)} ${l.value}; avoided unless a constraint needs it`),
    ...t.overridden.map((o) => `Learned ${o.kind} not used: ${axisLabel(o.axis)} ${o.value}; ${REASON_TEXT[o.reason]}`),
  ];
  const unknowns = t.unknownAxes.map((a) => `No learned taste yet for ${axisLabel(a)}${a === t.varyAxis ? "; the exploration look varies it" : ""}`);
  return { inferredOpportunities, unknowns };
}

// =============================================================================
// Diagnostics
// =============================================================================

/** A finished look, as the diagnostics read it. */
export interface LookForTaste {
  role: ConceptRole;
  aesthetic: string;
  garments: GarmentLike[];
}

/**
 * What became of every leaning and pass in the request, in the request's order. The finished looks are read first:
 * - a leaning is honored when its look carries it (confirmed: the best bet; tentative: exploration);
 * - a pass is honored when no look carries it, nor a garment a person would call the same (BUG-20261224-79c0);
 * - only one that isn't honored gets a reason. The interpreter's `overridden` is a plan, and the look can differ from it:
 *   a style's own garment may bring the trait, or a model may ignore the plan (BUG-20261223-fcf3);
 * - an `unspecified` value was never acted on, so it is not applicable.
 */
export function tasteApplied(taste: TasteProfile, t: TasteSignals | undefined, looks: LookForTaste[], ctx: TasteContext, garments: GarmentOption[]): TasteApplied[] {
  const overriddenOf = (kind: TasteOverride["kind"], l: TasteLeaning) => t?.overridden.find((o) => o.kind === kind && o.axis === l.axis && o.value === l.value);
  const look = (role: string) => looks.find((x) => x.role === role);
  const entries: TasteApplied[] = [];
  for (const l of taste.leanings) {
    const o = overriddenOf("leaning", l);
    const target = look(l.strength === "confirmed" ? "best_bet" : "exploration");
    let outcome: TasteOutcome;
    if (!namesATaste(l)) outcome = "not_applicable";
    else if (target && outfitHas(target.garments, l.axis, l.value)) outcome = "honored";
    else if (o) outcome = `overridden:${o.reason}`;
    else if (l.strength === "confirmed" && target && ctx.signals.preferredAesthetics.includes(target.aesthetic)) outcome = "overridden:stated_aesthetic";
    else outcome = "not_applicable";
    entries.push({ kind: "leaning", axis: l.axis, value: l.value, strength: l.strength, outcome });
  }
  for (const p of taste.passes) {
    const o = overriddenOf("pass", p);
    let outcome: TasteOutcome;
    if (!namesATaste(p)) outcome = "not_applicable";
    else if (!looks.some((x) => outfitHasPassed(x.garments, p.axis, p.value))) outcome = "honored";
    else if (o) outcome = `overridden:${o.reason}`;
    else {
      const field = axisField(p.axis);
      // Only a garment that does the same job is an alternative: a mid layer can't stand in for the outer layer, and
      // neither can one the person also passed on (the writer won't pick it).
      const outer = field === "outerwear" && looks.some((x) => outfitHasPassed(x.garments, p.axis, p.value) && consumerSlots(x.garments).outerwear?.layer === "outer");
      const alternatives = garments.filter((g) => fieldOf(g) === field && !isPassed(g, taste.passes.filter(namesATaste)) && (!outer || g.layer === "outer"));
      const reason = alternatives.length > 0 ? ruledOutBy(alternatives, ctx, "alternative") : null;
      outcome = reason ? `overridden:${reason}` : "not_honored";
    }
    entries.push({ kind: "pass", axis: p.axis, value: p.value, strength: p.strength, outcome });
  }
  return entries;
}
