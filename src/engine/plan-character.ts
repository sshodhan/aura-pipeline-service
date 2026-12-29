/**
 * Plan character
 *
 * What a plan is like, beyond how dressy it is: a festival, a book club and a trip to the shops can share a
 * formality and still call for different clothes. Formality alone made 40 of 60 plans the same request
 * (BUG-20261228-f5d1).
 *
 * - `readOccasion` (occasion.ts) decides the kind. This module only refines it, within the kinds a rule names.
 * - A character favors styles and, for an evening out, sets the least dressy level to aim at. It never makes a style
 *   eligible: weather, formality, a dress code, a stated preference and a lifestyle that names a style all come first.
 * - Formal events have none: eveningwear already decides those. For exercise it only orders the sporty styles, so a
 *   run or a yoga class opens on training clothes and a hike on trail kit.
 *
 * The table is Aura's provisional editorial judgment. No editor has approved it.
 */

import { stated } from "./situation";
import type { OccasionKind } from "./types";

export const PLAN_CHARACTERS = [
  "easy", "campus", "outdoors", "beach", "bookish", "friends", "daytime_social", "romance", "dinner",
  "drinks", "night_out", "festival", "party", "theater", "milestone", "office", "business", "on_shift", "workout",
] as const;
export type PlanCharacter = (typeof PLAN_CHARACTERS)[number];

export interface CharacterRule {
  /** Why these styles, in words a reason can use: "suits <label>". */
  label: string;
  /** Favored aesthetics, most suitable first. */
  styles: readonly string[];
  /** Styles that still suit the plan as a broader take, most suitable first. They steer the exploration look. */
  broader: readonly string[];
  /** An evening out aims at least here, however casual the everyday lifestyle, within the occasion's range. */
  aimAtLeast?: number;
}

export const CHARACTER_RULES: Record<PlanCharacter, CharacterRule> = {
  easy: { label: "an easy day on the move", styles: ["sport-luxe", "relaxed-metropolitan-tailoring"], broader: ["rugged-utility", "streetwear", "bohemian"] },
  campus: { label: "a day of classes", styles: ["classic-prep", "streetwear"], broader: ["artistic-minimal", "bohemian", "rugged-utility"] },
  outdoors: { label: "time outdoors", styles: ["rugged-utility", "bohemian"], broader: ["streetwear", "classic-prep", "relaxed-coastal"] },
  beach: { label: "a day at the water", styles: ["relaxed-coastal", "bohemian", "sport-luxe"], broader: ["streetwear", "eclectic-maximalist"] },
  bookish: { label: "a quiet indoor plan", styles: ["artistic-minimal", "classic-prep"], broader: ["bohemian", "romantic", "quiet-luxury"] },
  friends: { label: "hanging out with friends", styles: ["streetwear", "sport-luxe"], broader: ["eclectic-maximalist", "bohemian", "classic-prep"] },
  daytime_social: { label: "a daytime meal or date", styles: ["relaxed-metropolitan-tailoring", "romantic"], broader: ["bohemian", "classic-prep", "eclectic-maximalist"] },
  romance: { label: "a romantic evening", styles: ["romantic", "artistic-minimal"], broader: ["quiet-luxury", "streetwear", "eclectic-maximalist"], aimAtLeast: 3 },
  dinner: { label: "a dinner out", styles: ["relaxed-metropolitan-tailoring", "quiet-luxury"], broader: ["romantic", "artistic-minimal", "eclectic-maximalist"], aimAtLeast: 3 },
  drinks: { label: "drinks out", styles: ["artistic-minimal", "streetwear"], broader: ["romantic", "quiet-luxury", "eclectic-maximalist"], aimAtLeast: 3 },
  night_out: { label: "a night out", styles: ["streetwear", "artistic-minimal"], broader: ["eclectic-maximalist", "romantic", "bohemian"] },
  festival: { label: "a festival", styles: ["bohemian", "streetwear"], broader: ["eclectic-maximalist", "rugged-utility"] },
  party: { label: "a party", styles: ["eclectic-maximalist", "romantic"], broader: ["artistic-minimal", "streetwear", "quiet-luxury"], aimAtLeast: 3 },
  theater: { label: "an evening at the theater", styles: ["artistic-minimal", "quiet-luxury"], broader: ["romantic", "eclectic-maximalist"], aimAtLeast: 3 },
  milestone: { label: "a family milestone", styles: ["classic-prep", "romantic"], broader: ["quiet-luxury", "artistic-minimal"] },
  office: { label: "a working day", styles: ["relaxed-metropolitan-tailoring", "classic-prep"], broader: ["artistic-minimal", "romantic", "quiet-luxury"] },
  business: { label: "an important meeting", styles: ["quiet-luxury", "relaxed-metropolitan-tailoring"], broader: ["artistic-minimal", "romantic", "classic-prep"] },
  workout: { label: "a workout", styles: ["sport-luxe", "streetwear"], broader: ["rugged-utility"] },
  on_shift: { label: "a shift on your feet", styles: ["rugged-utility", "classic-prep"], broader: ["sport-luxe", "streetwear"] },
};

/** Exercise on foot over rough ground. */
export const HIKES = /\b(hik(e|es|ing)|climb(ing)?|trek(king)?|snowshoe(ing)?)\b/;

/** Finer than the kind, checked in order. Each applies only within the kinds it refines. */
const REFINEMENTS: [PlanCharacter, readonly OccasionKind[], RegExp][] = [
  ["festival", ["live_event"], /\bfestival\b/],
  ["theater", ["live_event", "date"], /\b(theat(er|re)|broadway|musical|ballet|symphony|(see|seeing|watch|watching|school) (a |the )?play)\b/],
  ["milestone", ["live_event", "celebration"], /\b(recital|school event|graduation|commencement|retirement|shower|mitzvah|christening|baptism|communion)\b/],
  ["party", ["celebration"], /\b(party|christmas|xmas|new year)/],
  ["friends", ["date", "outing"], /\b(movies?|cinema|bowling|arcade|mini golf|game night|mall|(play|playing|shoot|shooting) pool|pool (hall|table))\b/],
  ["daytime_social", ["date"], /\b(daytime|day date|morning|afternoon|coffee|lunch|brunch)\b/],
  ["drinks", ["date"], /\b(drinks|cocktails?|bar)\b/],
  ["beach", ["outing", "hangout", "travel"], /\b(beach|pool|lake|boat)\b/],
  ["bookish", ["outing"], /\b(coffee|cafe|café|breakfast|book club|museum|gallery|exhibit|exhibition)\b/],
  ["easy", ["outing"], /\b(walk|walking|stroll)\b/],
  ["outdoors", ["athletic"], HIKES],
  ["outdoors", ["hangout", "travel"], /\b(park|picnic|camping|cabin)\b/],
];

const OF_KIND: Partial<Record<OccasionKind, PlanCharacter>> = {
  errands: "easy", travel: "easy", home: "easy", study: "campus", outing: "outdoors", hangout: "friends", brunch: "daytime_social",
  meal_out: "daytime_social", date: "romance", dinner: "dinner", celebration: "dinner", drinks: "drinks", night_out: "night_out",
  live_event: "night_out", party: "party", office: "office", business: "business", casual_work: "on_shift", athletic: "workout",
};

/** The plan's character, or undefined when its kind has none. Expects the text `readOccasion` was given. */
export function readCharacter(occasion: string, kind: OccasionKind): PlanCharacter | undefined {
  return REFINEMENTS.find(([, kinds, p]) => kinds.includes(kind) && stated(occasion, p))?.[0] ?? OF_KIND[kind];
}

/** How much the plan favors a style, 0 to 1: the first choice fully, later ones less. */
export function characterMatch(character: PlanCharacter | undefined, aesthetic: string): number {
  return character ? place(CHARACTER_RULES[character].styles, aesthetic) : 0;
}

/** How well a style suits the plan as a broader take, 0 to 1. A style the plan favors outright counts fully. */
export function broaderMatch(character: PlanCharacter | undefined, aesthetic: string): number {
  if (!character) return 0;
  const { styles, broader } = CHARACTER_RULES[character];
  return styles.includes(aesthetic) ? 1 : place(broader, aesthetic);
}

const place = (styles: readonly string[], aesthetic: string): number => {
  const i = styles.indexOf(aesthetic);
  return i < 0 ? 0 : 1 - 0.4 * i;
};
