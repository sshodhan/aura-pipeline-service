/**
 * Inspiration catalog: what a stated exclusion rules out
 *
 * "No wool" has to remove merino and tweed, and "no blue" has to remove navy.
 * This table says which garments each common request covers. It errs toward
 * removing: a fabric that may contain the excluded fiber counts as containing it.
 * A term that is not in the table is matched word for word and reported back, so
 * a caller can tell the person how it was read.
 *
 * Assumption: the lists are Aura's editorial judgment and need the stylist's eye.
 * They are not allergy advice.
 *
 * Pure and key-free.
 */

import { escapeRegex } from "../engine/palette";
import type { ResolvedPiece } from "./store";

type Test = (p: ResolvedPiece) => boolean;

const text = (p: ResolvedPiece) => `${p.type} ${p.material}`;
const says = (pattern: RegExp): Test => (p) => pattern.test(text(p));
const isCategory = (...categories: string[]): Test => (p) => categories.includes(p.category);
const anyOf = (...tests: Test[]): Test => (p) => tests.some((t) => t(p));

const WOOL = says(/\b(wool|merino|cashmere|tweed|flannel|boucle|felt|jacquard knit|fine knit)\b/);
const LEATHER = says(/\b(leather|suede|shearling)\b/);
/** "Viscose satin" says what it is made of. Any other satin may be silk. */
const SILK: Test = (p) => /\bsilk\b/.test(text(p)) || (/\bsatin\b/.test(p.material) && !/\bviscose\b/.test(p.material));
const DOWN = says(/\bdown\b/);

/**
 * What each word a person may use rules out. Some words mean something else inside a set
 * phrase ("dress shoes", "button-down", "cap sleeves"), so the pattern steps around it.
 */
const TERMS: [RegExp, Test][] = [
  [/\b(vegan|animal(?! prints?))\b/, anyOf(WOOL, LEATHER, SILK, DOWN)],
  [/\b(fur|shearling)\b/, says(/\b(fur|shearling)\b/)],
  [/\b(wool|woolen|woollen|merino|cashmere)\b/, WOOL],
  [/\b(leather|suede)\b/, LEATHER],
  [/\b(silk|satin)\b/, (p) => SILK(p) || /\bsatin\b/.test(text(p))],
  [/(?<!\bbutton[ -])\b(down|feathers?)\b/, DOWN],
  [/\blinen\b/, says(/\blinen\b/)],
  [/\bvelvet\b/, says(/\bvelvet\b/)],
  [/\b(corduroy|cords)\b/, says(/\bcorduroy\b/)],
  [/\bdenim\b/, says(/\b(denim|jeans)\b/)],
  [/\bcotton\b/, says(/\b(cotton|denim|corduroy|chino|canvas|chambray|poplin|voile|flannel)\b/)],
  [/\b(synthetics?|polyester|nylon|plastic)\b/, says(/\b(synthetic|technical|nylon|acetate|acrylic|viscose|satin)\b/)],
  [/\b(heels?|high heels|pumps)\b/, (p) => p.category === "footwear" && /\b(heel(s|ed)?|pumps|block-heel)\b/.test(`${p.type} ${p.silhouette}`)],
  [/\bskirts?\b/, (p) => /\bskirt\b/.test(p.type)],
  [/\bdress(es)?\b(?![ -](shoes?|shirts?|pants|trousers|boots?|socks|codes?)\b)/, isCategory("dress")],
  [/\bshorts\b/, says(/\bshorts\b/)],
  [/\bt-?shirts?\b|\btees?\b/, says(/\btee\b/)],
  [/\bjeans\b/, says(/\bjeans\b/)],
  [/\b(sneakers?|trainers?)\b/, says(/\b(sneakers|high-tops|runners|running shoes)\b/)],
  [/\bboots?\b/, says(/\bboots\b/)],
  [/\bloafers?\b/, says(/\bloafers\b/)],
  [/\b(hats?|caps?|beanies?)\b(?![ -](sleeves?|sleeved|toes?)\b)/, says(/\b(hat|cap|beanie)\b/)],
  [/\bscar(f|ves)\b/, says(/\b(scarf|neckerchief)\b/)],
  [/\bbelts?\b/, says(/\bbelt\b/)],
  [/\bties?\b(?![ -](dye|dyed)\b)/, says(/\b(knit tie|tie-neck)\b/)],
  [/\b(jewel(le)?ry|earrings?|brooch(es)?)\b/, says(/\b(earrings|brooch)\b/)],
  [/\b(turtle[ -]?necks?|roll-?necks?|high necks?)\b/, says(/\b(turtleneck|roll-neck|mock-neck)\b/)],
  [/\bblazers?\b/, says(/\bblazer\b/)],
  [/\b(hood(ie)?s?|hooded)\b/, says(/\b(hoodie|hooded)\b/)],
  [/\b(stripes?|striped)\b/, (p) => p.pattern === "stripe"],
  [/\b(checks?|checked|plaid|tartan)\b/, (p) => p.pattern === "check" || /\bcheck\b/.test(p.color)],
  [/\b(florals?|flowers)\b/, (p) => p.pattern === "floral"],
  [/\b(patterns?|patterned|prints?|printed)\b/, (p) => !["solid", "texture"].includes(p.pattern) || /\bcheck\b/.test(p.color)],
];

export interface Exclusion {
  /** The person's phrase, lowercase. */
  phrase: string;
  /** False when the phrase is not in the table, so only garments that use the same word were removed. */
  known: boolean;
  test: Test;
  /** Whether a text names it. A look can lose its leather shoes and still say "next to smooth leather". */
  namedIn: (prose: string) => boolean;
}

/** Reads one exclusion. Every entry its words match counts, so "leather boots" removes leather and boots. */
export function readExclusion(phrase: string): Exclusion {
  const p = phrase.trim().toLowerCase();
  const entries = TERMS.filter(([pattern]) => pattern.test(p));
  if (entries.length > 0) return { phrase: p, known: true, test: anyOf(...entries.map(([, test]) => test)), namedIn: (prose) => entries.some(([pattern]) => pattern.test(prose.toLowerCase())) };
  const bare = p.replace(/^no /, "").replace(/s$/, "");
  const word = new RegExp(`\\b${escapeRegex(bare)}(s|es)?\\b`);
  return {
    phrase: p,
    known: false,
    test: (g) => word.test(`${text(g)} ${g.silhouette}`.toLowerCase()) || isShadeOf(g.color, bare),
    namedIn: (prose) => word.test(prose.toLowerCase()) || isShadeOf(prose.toLowerCase(), bare),
  };
}

/** Reads a person's list. "No wool or toggles" is two exclusions, so neither can hide the other. */
export function readExclusions(phrases: readonly string[]): Exclusion[] {
  return phrases
    .flatMap((x) => x.split(/[,;/&+\n]|\b(?:and|or|nor)\b/i))
    .map((x) => x.trim())
    .filter((x) => x !== "" && x.toLowerCase() !== "no")
    .map(readExclusion);
}

/** Color words that belong to a broader color name. A shade in two families is removed by either. */
const COLOR_FAMILIES: Record<string, string[]> = {
  blue: ["navy", "indigo", "cobalt", "ink", "slate blue"],
  red: ["burgundy", "oxblood", "wine", "scarlet", "ruby", "brick"],
  green: ["olive", "emerald", "moss", "teal"],
  brown: ["chocolate", "camel", "tan", "tobacco", "chestnut", "taupe", "mushroom"],
  pink: ["fuchsia"],
  purple: ["plum", "violet", "lilac"],
  yellow: ["mustard", "ochre"],
  orange: ["rust"],
  grey: ["charcoal", "gunmetal", "silver"],
  white: ["cream", "ivory", "ecru", "chalk"],
  beige: ["stone", "oatmeal", "taupe", "camel", "mushroom", "ecru"],
};
COLOR_FAMILIES["gray"] = COLOR_FAMILIES["grey"]!;

/**
 * Whether a color, or a text about colors, names this one or a shade of it: "blue" covers navy, and "navy" only navy.
 * Whole words, as in the engine's outfit check, because this also reads sentences:
 * "red" is not in "measured".
 */
export function isShadeOf(color: string, named: string): boolean {
  const names = [named, ...(COLOR_FAMILIES[named] ?? []), ...(named === "gray" ? ["grey"] : named === "grey" ? ["gray"] : [])];
  return names.some((n) => new RegExp(`\\b${escapeRegex(n)}(s|d?ish)?\\b`).test(color));
}
