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
  /** An evening out aims at least here, however casual the everyday lifestyle, within the occasion's range. */
  aimAtLeast?: number;
}

export const CHARACTER_RULES: Record<PlanCharacter, CharacterRule> = {
  easy: { label: "an easy day on the move", styles: ["sport-luxe", "relaxed-metropolitan-tailoring"] },
  campus: { label: "a day of classes", styles: ["classic-prep", "streetwear"] },
  outdoors: { label: "time outdoors", styles: ["rugged-utility", "bohemian"] },
  beach: { label: "a day at the water", styles: ["relaxed-coastal", "bohemian", "sport-luxe"] },
  bookish: { label: "a quiet indoor plan", styles: ["artistic-minimal", "classic-prep"] },
  friends: { label: "hanging out with friends", styles: ["streetwear", "sport-luxe"] },
  daytime_social: { label: "a daytime meal or date", styles: ["relaxed-metropolitan-tailoring", "romantic"] },
  romance: { label: "a romantic evening", styles: ["romantic", "artistic-minimal"], aimAtLeast: 3 },
  dinner: { label: "a dinner out", styles: ["relaxed-metropolitan-tailoring", "quiet-luxury"], aimAtLeast: 3 },
  drinks: { label: "drinks out", styles: ["artistic-minimal", "streetwear"], aimAtLeast: 3 },
  night_out: { label: "a night out", styles: ["streetwear", "artistic-minimal"] },
  festival: { label: "a festival", styles: ["bohemian", "streetwear"] },
  party: { label: "a party", styles: ["eclectic-maximalist", "romantic"], aimAtLeast: 3 },
  theater: { label: "an evening at the theater", styles: ["artistic-minimal", "quiet-luxury"], aimAtLeast: 3 },
  milestone: { label: "a family milestone", styles: ["classic-prep", "romantic"] },
  office: { label: "a working day", styles: ["relaxed-metropolitan-tailoring", "classic-prep"] },
  business: { label: "an important meeting", styles: ["quiet-luxury", "relaxed-metropolitan-tailoring"] },
  workout: { label: "a workout", styles: ["sport-luxe", "streetwear"] },
  on_shift: { label: "a shift on your feet", styles: ["rugged-utility", "classic-prep"] },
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
  if (!character) return 0;
  const i = CHARACTER_RULES[character].styles.indexOf(aesthetic);
  return i < 0 ? 0 : 1 - 0.4 * i;
}
