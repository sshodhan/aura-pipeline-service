/**
 * Style Direction Selection (Phase 2)
 *
 * Chooses the three aesthetics before any model runs, so the collection's
 * range is decided by inspectable rules rather than by a model's mood:
 *
 * - best_bet: the stated aesthetic preference that fits the context best, or
 *   else the strongest context fit (ties go to the more versatile aesthetic);
 * - adjacent: a strong fit that is measurably different from the best bet
 *   (stated preferences and the lifestyle's aesthetic are favored);
 * - exploration: the best-fitting aesthetic that is clearly different from both
 *   (falling back to the most different acceptable fit).
 *
 * "Fit" is formality and climate suitability from the aesthetic's editorial
 * profile (knowledge store); it is not a quality or popularity score. Gender
 * expression, age and city never enter the score.
 */

import { CLIMATE_BANDS, type AestheticProfile } from "../knowledge/schema";
import type { KnowledgeStore } from "../knowledge/store";
import { dressesIn } from "./garments";
import { CHARACTER_RULES, broaderMatch, characterMatch } from "./plan-character";
import type { TasteLeaning } from "./taste";
import { garmentConflict, type TasteContext } from "./taste-signals";
import { hasTrait } from "./traits";
import type { AestheticCandidate, ConceptRole, DirectionAssignment, DirectionSelection, InterpretedContext } from "./types";

/** Adjacent must be at least this far (0–1) from the best bet. */
export const ADJACENT_MIN_DISTANCE = 0.45;
/** Past this distance from the best bet a direction is no longer "approachable". */
export const ADJACENT_MAX_DISTANCE = 0.6;
/** Exploration aims to be at least this far from both other directions. */
export const EXPLORATION_MIN_DISTANCE = 0.55;
/** Minimum fit for adjacent ("strong") and exploration ("acceptable"). */
export const STRONG_FIT = 0.6;
export const ACCEPTABLE_FIT = 0.4;
/**
 * Best-bet bonus per confirmed learned leaning an aesthetic's garments can honor (Phase 5, taste loop S2),
 * capped at three. Small on purpose: it settles close calls between suitable directions, never suitability.
 */
export const TASTE_LEANING_BONUS = 0.03;

/** What matching the everyday lifestyle's style adds to `fit`. */
const LIFESTYLE_WEIGHT = 0.1;
/**
 * Bonus for the style a plan's character favors most (plan-character.ts). It only orders styles that already suit the
 * plan, and is small enough for three learned leanings to settle a close call against it.
 */
export const PLAN_CHARACTER_BONUS = 0.12;
/**
 * How much a style that suits the plan as a broader take gains for the exploration look, and how close to the
 * other two it may then be. Distance beyond EXPLORATION_MIN_DISTANCE earns nothing: rewarding it gave the boldest
 * style 39 of the app's 60 plans, interviews included.
 */
export const EXPLORATION_PLAN_BONUS = 0.25;
export const EXPLORATION_PLAN_MIN_DISTANCE = 0.4;

interface Profiled {
  aesthetic: string;
  evidenceId: string;
  title: string;
  profile: AestheticProfile;
  silhouettes: string[];
  materials: string[];
}

const tokens = (terms: string[]) => new Set(terms.flatMap((t) => t.split(/[\s-]+/)).filter(Boolean));

function jaccardDistance(a: Set<string>, b: Set<string>): number {
  const union = new Set([...a, ...b]);
  if (union.size === 0) return 0;
  let shared = 0;
  for (const t of a) if (b.has(t)) shared++;
  return 1 - shared / union.size;
}

const center = (p: AestheticProfile) => (p.formality[0] + p.formality[1]) / 2;

/**
 * Attribute distance between two aesthetics, 0 (same) to 1 (unrelated):
 * silhouette and material vocabulary (texture) 25% each, formality center 20%,
 * expressiveness 30% (the clearest signal of a different aesthetic identity).
 */
export function aestheticDistance(a: Profiled, b: Profiled): number {
  const d =
    0.25 * jaccardDistance(tokens(a.silhouettes), tokens(b.silhouettes)) +
    0.25 * jaccardDistance(tokens(a.materials), tokens(b.materials)) +
    0.2 * (Math.abs(center(a.profile) - center(b.profile)) / 4) +
    0.3 * (Math.abs(a.profile.expressiveness - b.profile.expressiveness) / 4);
  return Math.round(d * 1000) / 1000;
}

const round = (n: number) => Math.round(n * 1000) / 1000;

function scoreCandidate(p: Profiled, interpreted: InterpretedContext): AestheticCandidate {
  const s = interpreted.signals;
  const [lo, hi] = s.formalityBand;
  const [amin, amax] = p.profile.formality;
  const reasons: string[] = [];
  let eligible = true;

  // Formality: the aesthetic's range must meet the occasion's band.
  let formality: number;
  let formalityFits = true;
  const gap = amax < lo ? lo - amax : amin > hi ? amin - hi : 0;
  if (gap === 0) {
    const fromTarget = s.targetFormality < amin ? amin - s.targetFormality : s.targetFormality > amax ? s.targetFormality - amax : 0;
    formality = 1 - 0.2 * fromTarget;
    reasons.push(fromTarget === 0 ? `formality ${amin}–${amax} covers the target ${s.targetFormality}` : `formality ${amin}–${amax} meets the occasion band, ${fromTarget} from the target`);
  } else if (gap === 1 && !s.strictFormality) {
    formality = 0.35;
    reasons.push(`formality ${amin}–${amax} is one step outside the occasion band (stretch)`);
  } else {
    formality = 0;
    eligible = false;
    formalityFits = false;
    reasons.push(`formality ${amin}–${amax} does not suit the occasion band ${lo}–${hi}`);
  }

  // Climate: suited, one band away (needs adaptation), or unsuitable.
  let climate: number;
  const band = CLIMATE_BANDS.indexOf(s.climate);
  const nearest = Math.min(...p.profile.climates.map((c) => Math.abs(CLIMATE_BANDS.indexOf(c) - band)));
  if (nearest === 0) {
    climate = 1;
    reasons.push(`suits ${s.climate} weather`);
  } else if (nearest === 1) {
    climate = 0.45;
    reasons.push(`needs adapting for ${s.climate} weather (stretch)`);
  } else if (dressesIn(p.profile, s.climate, s.targetFormality)) {
    // It doesn't claim this weather, but it owns the clothes for this occasion in it (BUG-20261228-8150).
    climate = 0.45;
    reasons.push(`has the clothes for this occasion in ${s.climate} weather (stretch)`);
  } else {
    climate = 0;
    eligible = false;
    reasons.push(`unsuited to ${s.climate} weather`);
  }

  const centerCloseness = 1 - Math.abs(center(p.profile) - s.targetFormality) / 4;
  const lifestyleMatch = s.lifestyleAesthetics.includes(p.aesthetic);
  const preferred = s.preferredAesthetics.includes(p.aesthetic);
  if (lifestyleMatch) reasons.push("matches the stated lifestyle");
  if (preferred) reasons.push("matches a stated aesthetic preference");

  const fit = eligible ? round(0.45 * formality + 0.35 * climate + 0.1 * centerCloseness + LIFESTYLE_WEIGHT * (lifestyleMatch ? 1 : 0)) : 0;
  return { aesthetic: p.aesthetic, evidenceId: p.evidenceId, title: p.title, eligible, formalityFits, climateFit: climate, fit, preferred, lifestyleMatch, reasons };
}

/** The confirmed leanings ("outerwear.family=trench") an aesthetic can honor with a garment that suits the request. */
function honorableLeanings(p: Profiled, confirmed: TasteLeaning[], ctx: TasteContext): string[] {
  const garments = p.profile.garments ?? [];
  return confirmed.filter((l) => garments.some((g) => hasTrait(g, l.axis, l.value) && garmentConflict(g, ctx) === null)).map((l) => `${l.axis}=${l.value}`);
}

export function selectDirections(interpreted: InterpretedContext, store: KnowledgeStore, asOf: string): DirectionSelection {
  const notes: string[] = [];
  const profiled: Profiled[] = [];
  for (const { evidence: e } of store.query({ types: ["aesthetic_reference"], asOf })) {
    if (!e.profile) {
      notes.push(`${e.id} has no planning profile and cannot be selected`);
      continue;
    }
    profiled.push({ aesthetic: e.aesthetics[0]!, evidenceId: e.id, title: e.title, profile: e.profile, silhouettes: e.silhouettes, materials: e.materials });
  }
  const bySlug = new Map(profiled.map((p) => [p.aesthetic, p]));
  const candidates = profiled.map((p) => scoreCandidate(p, interpreted)).sort((a, b) => b.fit - a.fit || (a.aesthetic < b.aesthetic ? -1 : 1));
  const eligible = candidates.filter((c) => c.eligible);
  const dist = (a: AestheticCandidate, b: AestheticCandidate) => aestheticDistance(bySlug.get(a.aesthetic)!, bySlug.get(b.aesthetic)!);
  const versatility = (c: AestheticCandidate) => (5 - bySlug.get(c.aesthetic)!.profile.expressiveness) / 4;

  // Best bet: a stated preference always wins when its formality suits the occasion, even when the weather
  // does not suit it. Like a good store attendant, the engine shows what was asked for first; the weather gaps
  // become advice and weather-ready alternatives follow it (BUG-20261128-d915, LESSON-20261128-3828).
  // Otherwise the strongest fit, then the most versatile.
  const preferredPool = candidates.filter((c) => c.preferred && c.formalityFits);
  // Learned taste steers the best bet only when nothing was stated: a stated aesthetic always wins.
  const confirmed = preferredPool.length === 0 ? (interpreted.signals.taste?.confirmed ?? []) : [];
  const tasteCtx: TasteContext = { signals: interpreted.signals, codes: new Set(interpreted.constraints.map((c) => c.code)) };
  const honored = new Map(eligible.map((c) => [c.aesthetic, honorableLeanings(bySlug.get(c.aesthetic)!, confirmed, tasteCtx)]));
  const character = interpreted.signals.character;
  // A stated style, or a lifestyle that names one ("streetwear"), says more about the person than the plan does.
  const personNamedStyle = preferredPool.length > 0 || interpreted.signals.lifestyleIsStyle === true;
  const planBonus = (c: AestheticCandidate) => {
    if (personNamedStyle || !character) return 0;
    // A lifestyle that is only a dress level ("elevated casual") already set the formality. Its style match in `fit`
    // would put one style first for every plan, so the plan's character replaces it.
    return PLAN_CHARACTER_BONUS * characterMatch(character, c.aesthetic) - (c.lifestyleMatch ? LIFESTYLE_WEIGHT : 0);
  };
  const rankContext = (c: AestheticCandidate) => c.fit + 0.05 * versatility(c) + planBonus(c);
  const rankBest = (c: AestheticCandidate) => rankContext(c) + TASTE_LEANING_BONUS * Math.min(3, honored.get(c.aesthetic)?.length ?? 0);
  const bestPool = preferredPool.length > 0 ? preferredPool : eligible;
  const best = [...bestPool].sort((a, b) => rankBest(b) - rankBest(a))[0];
  const bestHonors = best ? (honored.get(best.aesthetic) ?? []) : [];
  /** What the best bet would have been without learned taste. */
  const contextBest = [...bestPool].sort((a, b) => rankContext(b) - rankContext(a))[0];

  for (const phrase of interpreted.signals.unmatchedPreferences) notes.push(`stated preference "${phrase}" matches no defined aesthetic`);
  for (const slug of interpreted.signals.preferredAesthetics) {
    const c = candidates.find((x) => x.aesthetic === slug);
    if (!c || c.eligible) continue;
    const why = c.reasons.filter((r) => /does not|unsuited/.test(r)).join("; ");
    notes.push(
      c === best
        ? `stated preference ${slug} is kept as the best bet although ${why}; weather-ready alternatives follow it`
        : `stated preference ${slug} does not suit this context: ${why}`
    );
  }

  const rest = eligible.filter((c) => c !== best);
  if (!best || rest.length < 2) {
    notes.push(`only ${eligible.length} aesthetic(s) suit this context; three distinct directions need at least three`);
    return { status: "insufficient_candidates", assignments: [], distances: [], candidates, notes };
  }

  // Adjacent: strong fit, measurably different, approachable (preferences and lifestyle favored).
  // Beyond ADJACENT_MAX_DISTANCE a direction stops being approachable, so it is penalized (it suits exploration).
  const adjacentScore = (c: AestheticCandidate) =>
    c.fit + (c.preferred ? 0.25 : 0) + (c.lifestyleMatch ? 0.1 : 0) + planBonus(c) - Math.max(0, dist(c, best) - ADJACENT_MAX_DISTANCE);
  // When learned taste moved the best bet, the context's own best stays in the collection as the adjacent look:
  // taste adds a direction, it never hides the strongest one.
  const keepsContext = contextBest !== undefined && contextBest !== best && dist(contextBest, best) >= ADJACENT_MIN_DISTANCE;
  let adjacentPool = keepsContext ? [contextBest] : rest.filter((c) => c.fit >= STRONG_FIT && dist(c, best) >= ADJACENT_MIN_DISTANCE);
  const adjacentRelaxed = adjacentPool.length === 0;
  if (adjacentRelaxed) {
    adjacentPool = rest;
    notes.push("no strong, measurably different fit for adjacent; using the best remaining fit");
  }
  const adjacent = [...adjacentPool].sort((a, b) => adjacentScore(b) - adjacentScore(a))[0]!;

  // Exploration: clearly different from both (EXPLORATION_MIN_DISTANCE), then the best fit;
  // otherwise the most different acceptable fit.
  const remaining = rest.filter((c) => c !== adjacent);
  const minDist = (c: AestheticCandidate) => Math.min(dist(c, best), dist(c, adjacent));
  // Only in weather the style claims: a plan never sends one out without the clothes for the day.
  const suitsPlan = (c: AestheticCandidate) => (personNamedStyle || c.climateFit < 1 ? 0 : EXPLORATION_PLAN_BONUS * broaderMatch(character, c.aesthetic));
  let explorationPool = remaining.filter((c) => c.fit >= ACCEPTABLE_FIT && (minDist(c) >= EXPLORATION_MIN_DISTANCE || (suitsPlan(c) > 0 && minDist(c) >= EXPLORATION_PLAN_MIN_DISTANCE)));
  let explorationScore = (c: AestheticCandidate) => c.fit + 0.3 * Math.min(minDist(c), EXPLORATION_MIN_DISTANCE) + suitsPlan(c);
  if (explorationPool.length === 0) {
    explorationPool = remaining.filter((c) => c.fit >= ACCEPTABLE_FIT);
    explorationScore = (c) => minDist(c) + 0.5 * c.fit;
  }
  if (explorationPool.length === 0) {
    explorationPool = remaining;
    notes.push("no acceptable fit left for exploration; using the most different remaining aesthetic");
  }
  const exploration = [...explorationPool].sort((a, b) => explorationScore(b) - explorationScore(a))[0]!;
  if (minDist(exploration) < EXPLORATION_MIN_DISTANCE && suitsPlan(exploration) === 0) {
    notes.push(`exploration is only ${minDist(exploration)} from the nearest direction (target ${EXPLORATION_MIN_DISTANCE})`);
  }

  const assign = (role: ConceptRole, c: AestheticCandidate, why: string): DirectionAssignment => ({
    role,
    aesthetic: c.aesthetic,
    evidenceId: c.evidenceId,
    title: c.title,
    fit: c.fit,
    reasons: [why, ...c.reasons, ...(character && planBonus(c) > 0 ? [`suits ${CHARACTER_RULES[character].label}`] : [])],
  });
  const bestWhy = best.preferred
    ? "the stated aesthetic preference that best fits the context"
    : best === contextBest
      ? "the strongest fit for the context"
      : "a close fit for the context that learned taste favors";
  const assignments = [
    assign("best_bet", best, bestHonors.length > 0 ? `${bestWhy}; its garments can follow ${bestHonors.length} learned leaning(s): ${bestHonors.join(", ")}` : bestWhy),
    assign(
      "adjacent",
      adjacent,
      keepsContext
        ? `the context's own strongest direction, kept because learned taste moved the best bet (distance ${dist(adjacent, best)})`
        : adjacentRelaxed
          ? `the best remaining fit (distance ${dist(adjacent, best)} from the best bet)`
          : `a strong fit that differs measurably from the best bet (distance ${dist(adjacent, best)})`
    ),
    assign(
      "exploration",
      exploration,
      suitsPlan(exploration) > 0
        ? `a broader take that still suits the plan (distance ${minDist(exploration)} to the nearest)`
        : minDist(exploration) >= EXPLORATION_MIN_DISTANCE
        ? `the best fit that differs clearly from both other directions (distance ${minDist(exploration)} to the nearest)`
        : `the most different remaining fit (distance ${minDist(exploration)} to the nearest)`
    ),
  ];
  return {
    status: "ok",
    assignments,
    distances: [
      { a: "best_bet", b: "adjacent", distance: dist(best, adjacent) },
      { a: "best_bet", b: "exploration", distance: dist(best, exploration) },
      { a: "adjacent", b: "exploration", distance: dist(adjacent, exploration) },
    ],
    candidates,
    notes,
  };
}
