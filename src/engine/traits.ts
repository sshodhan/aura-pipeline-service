/**
 * Garment traits in the app's terms (Phase 5, taste loop S2)
 *
 * The service names garments in its own vocabulary ("cotton gabardine trench",
 * "rubber-soled leather derbies"). The app's taste profile speaks in its four
 * garment fields and their families and silhouettes (src/engine/taste.ts). This
 * module is the one translation between the two. The planner, the template
 * writer, the harness adapter and the taste evaluation all use it, so they
 * can't disagree about what a garment is.
 *
 * Classification is by ordered word patterns over the garment's type and fit:
 * the first match wins, and a garment no pattern matches is `unspecified`.
 * That's a deliberate gap, not a guess.
 *
 * Pure and key-free.
 */

import type { GARMENT_CATEGORIES, GARMENT_LAYERS } from "../knowledge/schema";
import { SILHOUETTES, UNSPECIFIED, type TasteAxis, type TasteField } from "./taste";

/** The fields of a garment that classification reads: a vocabulary option or an outfit's garment. */
type GarmentCategory = (typeof GARMENT_CATEGORIES)[number];
type GarmentLayer = (typeof GARMENT_LAYERS)[number];

export interface GarmentLike {
  category: GarmentCategory;
  layer?: GarmentLayer | null;
  type: string;
  fit?: string;
}

export interface GarmentTraits {
  family: string;
  silhouette: string;
}

type Pattern = [value: string, pattern: RegExp];

/** First match wins, so the more specific words come first ("bomber jacket" is a bomber, "chino shorts" are shorts). */
const FAMILY_PATTERNS: Record<TasteField, Pattern[]> = {
  baseLayer: [
    ["dress", /\b(dress|gown)\b/],
    ["bodysuit", /\bbodysuit\b/],
    ["hoodie", /\bhoodie\b/],
    ["sweatshirt", /\bsweatshirt\b/],
    ["polo", /\bpolo\b/],
    ["tee", /\b(tee|t-shirt|henley|long-sleeve)\b/],
    ["cardigan", /\bcardigan\b/],
    ["vest", /\b(vest|gilet)\b/],
    ["shirt", /\b(shirt|blouse)\b/],
    ["tank", /\b(tank|camisole|cami)\b/],
    ["knit", /\b(knit|sweater|jumper|crewneck|turtleneck|roll-neck|merino|cashmere)\b/],
    ["top", /\btop\b/],
  ],
  lowerBody: [
    ["dress", /\b(dress|gown)\b/],
    ["jumpsuit", /\b(jumpsuit|boilersuit)\b/],
    ["shorts", /\bshorts\b/],
    ["skirt", /\bskirt\b/],
    ["leggings", /\b(leggings|tights)\b/],
    ["joggers", /\b(joggers|track pants|sweatpants)\b/],
    ["jeans", /\bjeans\b/],
    ["chinos", /\bchinos?\b/],
    ["trousers", /\b(trousers|pants|slacks)\b/],
  ],
  outerwear: [
    ["bolero", /\bbolero\b/],
    ["blazer", /\bblazer\b/],
    ["cardigan", /\bcardigan\b/],
    ["overshirt", /\b(overshirt|shacket)\b/],
    ["hoodie", /\bhoodie\b/],
    ["vest", /\b(vest|gilet)\b/],
    ["bomber", /\bbomber\b/],
    ["trench", /\b(trench|mac)\b/],
    ["parka", /\bparka\b/],
    ["puffer", /\bpuffer\b/],
    ["coat", /\b(coat|overcoat|duster)\b/],
    ["jacket", /\b(jacket|shell|anorak)\b/],
    ["knit", /\b(knit|sweater|jumper|half-zip|zip-up)\b/],
  ],
  footwear: [
    ["slingbacks", /\bslingbacks?\b/],
    ["mary-janes", /\bmary[- ]janes?\b/],
    ["boots", /\bboots?\b/],
    ["sneakers", /\b(sneakers?|trainers|high-tops|running shoes|trail runners)\b/],
    ["loafers", /\b(loafers?|boat shoes|deck shoes)\b/],
    ["lace-ups", /\b(lace-ups?|derby|derbies|oxfords?|brogues?)\b/],
    ["flats", /\b(flats|ballet|espadrilles)\b/],
    ["sandals", /\b(sandals?|slides?)\b/],
    ["mules", /\bmules?\b/],
    ["heels", /\b(heels|pumps)\b/],
  ],
};

/** Shape words in the garment's type first (necklines, closures, leg shapes), then its fit. */
const TYPE_SILHOUETTES: Pattern[] = [
  ["turtleneck", /\b(turtleneck|roll-neck|mock-neck)\b/],
  ["vneck", /\bv-neck\b/],
  ["crew", /\b(crewneck|crew-neck)\b/],
  ["double", /\bdouble-breasted\b/],
  ["single", /\bsingle-breasted\b/],
  ["wide", /\bwide(-leg)?\b/],
  ["flared", /\bflared?\b/],
  ["tapered", /\btapered\b/],
  ["straight", /\bstraight\b/],
  ["oversized", /\b(oversized|boxy)\b/],
];
const FIT_SILHOUETTES: Pattern[] = [
  ["fitted", /\b(fitted|slim|tailored|close)\b/],
  ["relaxed", /\b(relaxed|loose|flowing)\b/],
  ["oversized", /\b(oversized|boxy)\b/],
  ["wide", /\bwide\b/],
  ["straight", /\bstraight\b/],
  ["flared", /\b(flared|a-line)\b/],
  ["tapered", /\btapered\b/],
];

const first = (patterns: Pattern[], text: string): string | null => patterns.find(([, p]) => p.test(text))?.[0] ?? null;

/** The app field a garment would fill on its own: base tops and dresses, bottoms, layers, footwear. Accessories fill none. */
export function fieldOf(g: GarmentLike): TasteField | null {
  if (g.category === "dress") return "baseLayer";
  if (g.category === "top") return g.layer === "mid" ? "outerwear" : "baseLayer";
  if (g.category === "bottom") return "lowerBody";
  if (g.category === "outerwear") return "outerwear";
  if (g.category === "footwear") return "footwear";
  return null;
}

/** A garment's family and silhouette as the app names them for `field`. */
export function traitsOf(g: GarmentLike, field: TasteField): GarmentTraits {
  const type = g.type.toLowerCase();
  const family = first(FAMILY_PATTERNS[field], type) ?? UNSPECIFIED;
  const silhouette = first(TYPE_SILHOUETTES, type) ?? first(FIT_SILHOUETTES, (g.fit ?? "").toLowerCase()) ?? UNSPECIFIED;
  return { family, silhouette: (SILHOUETTES as readonly string[]).includes(silhouette) ? silhouette : UNSPECIFIED };
}

/** The value a garment has on a garment axis (`<field>.family` or `<field>.silhouette`), or null when it doesn't fill that field. */
export function axisValueOf(g: GarmentLike, axis: TasteAxis): string | null {
  if (axis === "palette") return null;
  const [field, kind] = axis.split(".") as [TasteField, "family" | "silhouette"];
  if (fieldOf(g) !== field && !(field === "lowerBody" && g.category === "dress")) return null;
  const t = traitsOf(g, field);
  return kind === "family" ? t.family : t.silhouette;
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

/** An outfit's value on each garment axis, read from its consumer slots. Palette is not a garment axis. */
export function outfitAxisValues(garments: GarmentLike[]): Partial<Record<TasteAxis, string>> {
  const out: Partial<Record<TasteAxis, string>> = {};
  for (const [field, g] of Object.entries(consumerSlots(garments)) as [TasteField, GarmentLike][]) {
    const t = traitsOf(g, field);
    out[`${field}.family` as TasteAxis] = t.family;
    out[`${field}.silhouette` as TasteAxis] = t.silhouette;
  }
  return out;
}
