/**
 * Learned taste → engine signals (Phase 5, taste loop S2)
 *
 * Reads an app TasteProfile (src/engine/taste.ts) into what the planner and the
 * writers use. The order of authority never changes: stated preferences, the
 * weather and `minor_safe` always win over what was learned.
 *
 * - **Confirmed leanings** steer the best bet only.
 * - **Tentative leanings** are hints for the exploration look only.
 * - **Passes** are a soft avoid for every look. A constraint that needs the
 *   garment still gets it, because weather needs stay a hard filter in the
 *   writers. Passes never become hard constraints or constraint codes.
 * - **Unknown axes** are unknowns, and exploration varies the first one listed.
 *
 * A leaning that conflicts with something stated, or with `minor_safe`, is set
 * aside and reported in `overridden`, so the response shows what won and why.
 *
 * Pure and key-free.
 */

import { colorAvoided } from "./palette";
import type { TasteAxis, TasteField, TasteLeaning, TasteProfile } from "./taste";

export type TasteOverrideReason = "stated_avoided_color" | "stated_preferred_color" | "stated_fit" | "minor_safe";

export interface TasteOverride {
  kind: "leaning" | "pass";
  axis: TasteAxis;
  value: string;
  reason: TasteOverrideReason;
}

/** What the engine does with a taste profile. Present on the signals only when the profile has something to act on. */
export interface TasteSignals {
  /** Steer the best bet. */
  confirmed: TasteLeaning[];
  /** Hints for the exploration look only. */
  tentative: TasteLeaning[];
  /** Soft avoids for every look; never hard constraints. */
  passes: TasteLeaning[];
  unknownAxes: TasteAxis[];
  /** The unknown garment axis the exploration look varies (the first listed), or null. */
  varyAxis: TasteAxis | null;
  /** Learned leanings and passes set aside because something stated, or minor_safe, wins. */
  overridden: TasteOverride[];
}

/**
 * Values a learned leaning may not add for a wearer who may be under 18. minor_safe wins.
 * Editorial assumption, to confirm with the owner: only `bodysuit` is listed.
 */
export const MINOR_EXCLUDED_VALUES: Partial<Record<TasteAxis, readonly string[]>> = {
  "baseLayer.family": ["bodysuit"],
};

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

export interface StatedForTaste {
  avoidedColors: string[];
  preferredColors: string[];
  /** The recognized stated fit term (ContextSignals.fit), or null. */
  fit: string | null;
  minor: boolean;
}

const sameColor = (a: string, b: string) => a === b || colorAvoided(a, [b]) || colorAvoided(b, [a]);

function overrideReason(l: TasteLeaning, kind: TasteOverride["kind"], stated: StatedForTaste): TasteOverrideReason | null {
  if (l.axis === "palette") {
    if (kind === "leaning" && colorAvoided(l.value, stated.avoidedColors)) return "stated_avoided_color";
    if (kind === "leaning" && stated.preferredColors.length > 0) return "stated_preferred_color";
    if (kind === "pass" && stated.preferredColors.some((c) => sameColor(c, l.value))) return "stated_preferred_color";
    return null;
  }
  if (l.axis.endsWith(".silhouette") && stated.fit) {
    if (kind === "leaning") {
      if (CLOSE_FIT_TERMS.has(stated.fit) && LOOSE_SILHOUETTES.has(l.value)) return "stated_fit";
      if (LOOSE_FIT_TERMS.has(stated.fit) && CLOSE_SILHOUETTES.has(l.value)) return "stated_fit";
    } else if (FIT_TERM_SILHOUETTE[stated.fit] === l.value) {
      return "stated_fit";
    }
  }
  if (kind === "leaning" && stated.minor && MINOR_EXCLUDED_VALUES[l.axis]?.includes(l.value)) return "minor_safe";
  return null;
}

/** The engine's reading of a taste profile, or undefined when there is nothing to act on (a cold start). */
export function interpretTaste(taste: TasteProfile, stated: StatedForTaste): TasteSignals | undefined {
  if (taste.leanings.length === 0 && taste.passes.length === 0 && taste.unknownAxes.length === 0) return undefined;
  const overridden: TasteOverride[] = [];
  const keep = (list: TasteLeaning[], kind: TasteOverride["kind"]) =>
    list.filter((l) => {
      const reason = overrideReason(l, kind, stated);
      if (reason) overridden.push({ kind, axis: l.axis, value: l.value, reason });
      return !reason;
    });
  const leanings = keep(taste.leanings, "leaning");
  const passes = keep(taste.passes, "pass");
  return {
    confirmed: leanings.filter((l) => l.strength === "confirmed"),
    tentative: leanings.filter((l) => l.strength === "tentative"),
    passes,
    unknownAxes: [...taste.unknownAxes],
    varyAxis: taste.unknownAxes.find((a) => a !== "palette") ?? null,
    overridden,
  };
}

const FIELD_LABEL: Record<TasteField, string> = { baseLayer: "base layer", lowerBody: "lower body", outerwear: "outerwear", footwear: "footwear" };

/** A plain label for an axis: "outerwear family", "lower body silhouette", "palette". */
export function axisLabel(axis: TasteAxis): string {
  if (axis === "palette") return "palette";
  const [field, kind] = axis.split(".") as [TasteField, string];
  return `${FIELD_LABEL[field]} ${kind}`;
}

const REASON_TEXT: Record<TasteOverrideReason, string> = {
  stated_avoided_color: "the stated avoided color wins",
  stated_preferred_color: "the stated preferred colors win",
  stated_fit: "the stated fit wins",
  minor_safe: "age-appropriate styling wins",
};

const picks = (n: number) => `${n} pick${n === 1 ? "" : "s"}`;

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
