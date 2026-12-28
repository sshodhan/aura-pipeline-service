/**
 * Garment traits in the app's terms (Phase 5, taste loop S1)
 *
 * The service names garments in its own vocabulary ("cotton gabardine trench",
 * "rubber-soled leather derbies"). The app's taste profile speaks in its four
 * garment fields and their families and silhouettes (src/engine/taste.ts). This
 * module is the one translation between the two. The planner, the template
 * writer, the harness adapter and the taste report all use it, so they can't
 * disagree about what a garment is.
 *
 * The rules are versioned data, `garment-families-1`
 * (data/garment-families-1.json), copied from the app's own classifier: whole
 * words, the first family in order wins, at most one silhouette per group, and
 * anything else is `unspecified`. That's a deliberate gap, not a guess.
 *
 * A pass reads further (`hasPassedTrait`). Someone who passed on sneakers
 * doesn't want trail runners either, although the app's lists can't name them.
 * Those words are this service's own data, `pass-words-1`. They never change the
 * family a garment is reported as.
 *
 * Pure and key-free.
 */

import type { GARMENT_CATEGORIES, GARMENT_LAYERS } from "../knowledge/schema";
import GARMENT_FAMILIES from "./data/garment-families-1.json";
import PASS_WORDS from "./data/pass-words-1.json";
import { UNSPECIFIED, axisField, type TasteAxis, type TasteField } from "./taste";

export const GARMENT_FAMILIES_ID = GARMENT_FAMILIES.id;

type GarmentCategory = (typeof GARMENT_CATEGORIES)[number];
type GarmentLayer = (typeof GARMENT_LAYERS)[number];

/** The fields of a garment that classification reads: a vocabulary option or an outfit's garment. */
export interface GarmentLike {
  category: GarmentCategory;
  layer?: GarmentLayer | null;
  type: string;
  name?: string;
  fit?: string;
  silhouette?: string;
}

export interface GarmentTraits {
  family: string;
  /** At most one per group, in group order; empty when nothing matches. */
  silhouettes: string[];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A whole word or phrase: no letter or digit directly before or after it (a hyphen or space is a boundary). */
const wholeWord = (word: string) => new RegExp(`(?<![a-z0-9])${escape(word)}(?![a-z0-9])`);
const anyOf = (words: string[]) => words.map(wholeWord);

const FAMILY_RULES = Object.fromEntries(
  Object.entries(GARMENT_FAMILIES.families).map(([field, list]) => [
    field,
    list.map((f) => ({ family: f.family, words: anyOf(f.words), notWords: anyOf((f as { notWords?: string[] }).notWords ?? []) })),
  ])
) as Record<TasteField, { family: string; words: RegExp[]; notWords: RegExp[] }[]>;

/** A pass word in either number, joined, hyphenated or spaced: a model writes its own garment names. */
const looseWord = (word: string) => new RegExp(`(?<![a-z0-9])${word.split(" ").map(escape).join("[- ]?")}s?(?![a-z0-9])`);
type PassRules = Partial<Record<TasteField, Partial<Record<string, RegExp[]>>>>;
const passRules = (data: Record<string, Record<string, string[]>>): PassRules =>
  Object.fromEntries(Object.entries(data).map(([field, families]) => [field, Object.fromEntries(Object.entries(families).map(([family, words]) => [family, words.map(looseWord)]))]));
/** What else a pass on a family covers, for garments the app's lists leave `unspecified`. */
const PASS_UNNAMED = passRules(PASS_WORDS.families);
/** Garments the app files under one family that a person would call another too: sneaker boots. */
const PASS_ALSO_CALLED = passRules(PASS_WORDS.alsoCalled);

const SILHOUETTE_GROUPS = GARMENT_FAMILIES.silhouetteGroups.map((g) => g.values.map((v) => ({ value: v.value, words: anyOf(v.words) })));

/** The family a garment text names for `field`: the first in classifier order, else `unspecified`. */
export function classifyFamily(text: string, field: TasteField): string {
  const t = text.toLowerCase();
  for (const rule of FAMILY_RULES[field]) {
    const scoped = rule.notWords.reduce((s, p) => s.replace(new RegExp(p.source, "g"), " "), t);
    if (rule.words.some((w) => w.test(scoped))) return rule.family;
  }
  return UNSPECIFIED;
}

/** The silhouettes a garment text names: at most one per group, in group order. */
export function classifySilhouettes(text: string): string[] {
  const t = text.toLowerCase();
  return SILHOUETTE_GROUPS.flatMap((group) => {
    const hit = group.find((v) => v.words.some((w) => w.test(t)));
    return hit ? [hit.value] : [];
  });
}

/** The text a service garment is classified from: its name (or type) with its fit and silhouette fields. */
export function traitText(g: GarmentLike): string {
  return [g.name ?? g.type, g.name ? g.type : "", g.fit ?? "", g.silhouette ?? ""].filter(Boolean).join(" ");
}

/** The app field a garment would fill on its own: base tops and dresses, bottoms, layers, footwear. Accessories fill none. */
export function fieldOf(g: GarmentLike): TasteField | null {
  if (g.category === "dress") return "baseLayer";
  if (g.category === "top") return g.layer === "mid" ? "outerwear" : "baseLayer";
  if (g.category === "bottom") return "lowerBody";
  if (g.category === "outerwear") return "outerwear";
  if (g.category === "footwear") return "footwear";
  return null;
}

/** A garment's family and silhouettes as the app names them for `field`. */
export function traitsOf(g: GarmentLike, field: TasteField): GarmentTraits {
  const text = traitText(g);
  return { family: classifyFamily(text, field), silhouettes: classifySilhouettes(text) };
}

/** Whether a garment can fill the axis's field at all. A dress also fills the lower body. */
const fills = (g: GarmentLike, field: TasteField) => fieldOf(g) === field || (field === "lowerBody" && g.category === "dress");

/** Whether a garment that fills the axis's field has `value` on it. A dress also fills the lower body. */
export function hasTrait(g: GarmentLike, axis: TasteAxis, value: string): boolean {
  const field = axisField(axis);
  if (!fills(g, field)) return false;
  const t = traitsOf(g, field);
  if (axis.endsWith(".family")) return t.family === value;
  return value === UNSPECIFIED ? t.silhouettes.length === 0 : t.silhouettes.includes(value);
}

/**
 * Whether a person who passed on `value` would see it in this garment: the trait itself, or a garment that is
 * plainly one although the app's lists can't name it or file it elsewhere (`pass-words-1`). For passes only: a leaning is credited in the app's own words.
 */
export function hasPassedTrait(g: GarmentLike, axis: TasteAxis, value: string): boolean {
  if (hasTrait(g, axis, value)) return true;
  const field = axisField(axis);
  if (!axis.endsWith(".family") || !fills(g, field)) return false;
  const text = traitText(g).toLowerCase();
  const says = (rules: PassRules) => Boolean(rules[field]?.[value]?.some((w) => w.test(text)));
  return says(PASS_ALSO_CALLED) || (classifyFamily(text, field) === UNSPECIFIED && says(PASS_UNNAMED));
}

/**
 * The garment in each of the app's four slots, as the consumer adapter fills
 * them (CONSUMER_INTEGRATION_CONTRACT.md §A8.5). A dress fills the base layer,
 * and the lower body when there is no bottom. The outer layer, or else a mid
 * layer, fills outerwear.
 */
export function consumerSlots<G extends GarmentLike>(garments: G[]): Partial<Record<TasteField, G>> {
  const dress = garments.find((x) => x.category === "dress");
  const baseLayer = dress ?? garments.find((x) => x.category === "top" && x.layer !== "mid");
  const lowerBody = garments.find((x) => x.category === "bottom") ?? dress;
  const outerwear = garments.find((x) => x.category === "outerwear" && x.layer === "outer") ?? garments.find((x) => x.layer === "mid");
  const footwear = garments.find((x) => x.category === "footwear");
  return { ...(baseLayer && { baseLayer }), ...(lowerBody && { lowerBody }), ...(outerwear && { outerwear }), ...(footwear && { footwear }) };
}

/** The traits of each of an outfit's consumer slots. */
export function outfitTraits(garments: GarmentLike[]): Partial<Record<TasteField, GarmentTraits>> {
  return Object.fromEntries(
    Object.entries(consumerSlots(garments)).map(([field, g]) => [field, traitsOf(g, field as TasteField)])
  ) as Partial<Record<TasteField, GarmentTraits>>;
}

/** Whether the garment in an outfit's slot for `axis` has `value` on it. */
export function outfitHas(garments: GarmentLike[], axis: TasteAxis, value: string): boolean {
  const t = outfitTraits(garments)[axisField(axis)];
  if (!t) return false;
  if (axis.endsWith(".family")) return t.family === value;
  return value === UNSPECIFIED ? t.silhouettes.length === 0 : t.silhouettes.includes(value);
}

/** The garment a leaning shows on: the one in its slot, when that has the trait. What a look may say it follows. */
export function garmentShowing<G extends GarmentLike>(garments: G[], l: { axis: TasteAxis; value: string }): G | undefined {
  return outfitHas(garments, l.axis, l.value) ? consumerSlots(garments)[axisField(l.axis)] : undefined;
}

/** Whether the garment in an outfit's slot for `axis` is one a person who passed on `value` would see it in. */
export function outfitHasPassed(garments: GarmentLike[], axis: TasteAxis, value: string): boolean {
  const g = consumerSlots(garments)[axisField(axis)];
  return Boolean(g) && hasPassedTrait(g!, axis, value);
}

/** One comparable value for traits on an axis: the family, or the silhouettes joined ("relaxed+wide"). */
const axisValue = (t: GarmentTraits, axis: TasteAxis): string => (axis.endsWith(".family") ? t.family : t.silhouettes.join("+") || UNSPECIFIED);

/** A garment's value on an axis, or null when it can't fill that field. */
export function garmentAxisValue(g: GarmentLike, axis: TasteAxis): string | null {
  const field = axisField(axis);
  return fills(g, field) ? axisValue(traitsOf(g, field), axis) : null;
}

/** An outfit's value on an axis, read from its consumer slot, or null when nothing fills it. */
export function outfitAxisValue(garments: GarmentLike[], axis: TasteAxis): string | null {
  const t = outfitTraits(garments)[axisField(axis)];
  return t ? axisValue(t, axis) : null;
}
