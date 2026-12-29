/**
 * Garment helpers (Phase 3)
 *
 * Shared by the template outfit writer and the outfit validator, so the
 * template is built to pass exactly the checks the validator applies:
 * weather patterns, the occasion blocklist, and the vocabulary coverage rule.
 */

import type { ContextSignals } from "./types";
import { CLIMATE_BANDS, type AestheticProfile, type ClimateBand, type GarmentOption, type GarmentProtection } from "../knowledge/schema";
import type { KnowledgeStore } from "../knowledge/store";
import { originalType } from "./exclusions";

/** Remedy vocabulary per weather need. Patterns name the remedy, never the weather itself. */
export const GARMENT_PATTERNS = {
  water: /\b(water[- ]?(resistant|repellent|proof)|waterproof|raincoat|rain (jacket|shell|coat)|trench|mac|waxed|oiled|shell|anorak|treated|rubber\w*|gore-tex|bonded)\b/,
  insulating: /\b(insulat\w*|down|padded|quilted|wool|cashmere|shearling|fleece\w*|thermal|puffer|duffle|overcoat|blanket coat|wrap coat)\b/,
  wind: /\b(wind[- ]?(resistant|proof)|windbreaker|shell|nylon|waxed|oiled|anorak|trench|mac|gabardine|leather|suede|bomber|overcoat|duffle|zip\w*)\b/,
  sunShade: /\b(sun ?hats?|sunglasses|hats?|caps?|brim\w*|visor)\b/,
  rainFootwear: /\b(water[- ]?(resistant|proof|repellent)|waterproof|rubber\w*|treated|patent|boots?|lug\w*|gore-tex|duck)\b/,
  snowFootwear: /\bboots?\b/,
  athleticFootwear: /\b(running|trail|trainers?|runners?)\b/,
  technical: /\b(technical|performance|wicking|moisture|stretch|merino|ripstop|running|mesh)\b/,
  /** Too heavy for warm or hot weather (light wool and suede shoes are fine). */
  heavy: /\b(tweed|corduroy|fleece\w*|shearling|down|puffer|quilted|mohair|velvet|cashmere|heavyweight|cable[- ]knit|flannel|boucle|overcoat|duffle|blanket|chunky)\b/,
  breathable: /\b(linen|cotton|breathab\w*|lightweight|airy|open[- ]weave|seersucker|poplin|voile|silk|mesh|gauze|chambray|jersey|crepe|tropical wool|technical)\b/,
} as const;

/**
 * Whether a garment suits warm or hot weather: nothing heavy, and a breathable fabric when it's worn next to the
 * skin (base tops, dresses, bottoms). One definition for the weather-ready pieces and learned taste. The validator
 * asks only for one breathable piece per outfit, so a look built from these always passes it.
 */
export function breathesInHeat(g: { category: string; layer?: string | null; type: string; material: string }): boolean {
  if (g.category === "footwear" || g.category === "accessory") return true;
  const t = garmentText(g);
  const nextToSkin = g.category !== "outerwear" && g.layer !== "mid" && g.layer !== "outer";
  return !GARMENT_PATTERNS.heavy.test(t) && (!nextToSkin || GARMENT_PATTERNS.breathable.test(t));
}

/** Too casual for formal events and business occasions. */
export const TOO_CASUAL = /\b(hoodie|sweatshirt|joggers?|track pants|sweatpants|leggings|cargo|flip[- ]flops?|slides|graphic tee|shorts|running (shoes|tights|shorts)|trainers?|beanie|baseball cap)\b/;
/** Open or beach shoes: fine at a summer wedding, not at an interview or a client meeting, however hot it is. */
const OPEN_SHOE = /\b(sandals?|espadrilles?|huaraches?|slides|mules|flip[- ]flops?)\b/;
/** Also too casual for formal events. */
export const NOT_FORMAL = /\b(sneakers?|high-tops|tee|t-shirt|denim|jeans|canvas|anorak|puffer)\b/;

/**
 * How dressed the clothes must be: "formal" for a formal event, black tie or cocktail, "business" for business or a
 * business formal code, null when nothing asks for tailoring. A stated code replaces the occasion, as it does for
 * formality (context.ts), so a smart casual wedding allows clean sneakers. The writer and the validator both ask here.
 */
export function dressLevel(s: Pick<ContextSignals, "occasionKind" | "dressCode">): "formal" | "business" | null {
  if (s.dressCode) return s.dressCode === "black_tie" || s.dressCode === "cocktail" ? "formal" : s.dressCode === "business_formal" ? "business" : null;
  return s.occasionKind === "formal_event" ? "formal" : s.occasionKind === "business" ? "business" : null;
}

/** Whether a piece is too casual for that level. The writer leaves it out and the validator reports it. */
export function tooCasualFor(level: "formal" | "business" | null, g: { category: string; type: string; material: string; name?: string; details?: string }): boolean {
  if (level === null) return false;
  const t = garmentText(g);
  return TOO_CASUAL.test(t) || (level === "formal" ? NOT_FORMAL.test(t) : g.category === "footwear" && OPEN_SHOE.test(t));
}

/**
 * What the writer keeps off a working day while anything else will do: open shoes, western boots and a sun hat or a cap. The validator
 * holds only business plans to it (tooCasualFor), because some offices do allow sandals.
 */
export const outOfPlaceAtWork = (g: GarmentOption, s: Pick<ContextSignals, "occasionKind" | "dressCode">): boolean =>
  (dressLevel(s) === "business" || (s.occasionKind === "office" && !s.dressCode)) &&
  ((g.category === "footwear" && (OPEN_SHOE.test(garmentText(g)) || /\bwestern boots\b/.test(g.type))) || (g.category === "accessory" && /\b(sun hat|straw hat|cap|visor)\b/.test(g.type)));

/** Exercise done in sports shoes whatever the ground. A hike is the one kind that wants boots in snow. */
export const trainsInShoes = (s: Pick<ContextSignals, "exercise">): boolean => s.exercise === "run" || s.exercise === "training";

/**
 * Whether footwear copes with snow. Boots do. For a run or an indoor workout so do rain-proof trail running shoes:
 * nobody runs in hiking boots (BUG-20261229-91ad).
 */
export const gripsSnow = (g: GarmentLike | GarmentOption, s: Pick<ContextSignals, "exercise">, index?: GarmentIndex): boolean =>
  GARMENT_PATTERNS.snowFootwear.test(garmentText(g)) || (trainsInShoes(s) && isSportsShoe(g) && protectsAgainst(g, "rain", index));

/** Made to run or train in, which a boot isn't, whatever its name says. */
export const isSportsShoe = (g: GarmentLike | GarmentOption): boolean =>
  g.category === "footwear" && GARMENT_PATTERNS.athleticFootwear.test(garmentText(g)) && !GARMENT_PATTERNS.snowFootwear.test(garmentText(g));

/** Eveningwear is only for a plan that calls for that kind of evening: a tuxedo is as wrong at the office as a cardigan at a gala. */
export const suitsEvening = (g: Pick<GarmentOption, "evening">, s: Pick<ContextSignals, "evening">): boolean => !g.evening || (s.evening !== undefined && g.evening.includes(s.evening));

/** Daytime knitwear, which never stands in for a dress shirt or a dinner jacket at black tie. */
const DAYTIME_KNIT = /\b(crewneck|cardigan|sweater|jumper|pullover|turtleneck|roll-?neck|v-neck|mock-neck|(jacquard|cable|chunky|fine|fine-gauge)[- ]knit)\b/;
/** Knitwear on top at black tie. The validator reports it, and learned taste never brings it in. */
export const knitAtBlackTie = (g: { category: string; type: string; material: string; name?: string; details?: string }, s: Pick<ContextSignals, "evening">): boolean =>
  s.evening === "black_tie" && (g.category === "top" || g.category === "outerwear") && DAYTIME_KNIT.test(garmentText(g));

/**
 * The keyless template never picks these on its own, so it makes no gendered default. The one exception is a
 * single look for someone who states she is a woman (skirtLookRole, outfit-writer.ts; the owner's decisions of
 * 2026-12-28 and 2026-12-29). They stay in the vocabulary for the model writer, which uses them only when consistent with a
 * stated gender expression.
 */
export const TEMPLATE_EXCLUDED = /\b(skirt|dress|gown|blouse|slip|heels?|pumps?|ballet flats?|mary janes?|bralette)\b/;

export const garmentText = (g: { type: string; material: string; name?: string; details?: string }) =>
  [g.name ?? "", g.type, g.material, g.details ?? ""].join(" ").toLowerCase();

export const templateUsable = (g: GarmentOption) => g.category !== "dress" && !TEMPLATE_EXCLUDED.test(g.type);

/** What a skirt look is built on: a skirt with a top, or a dress. */
export const isSkirtOrDress = (g: { category: string; type: string }): boolean => g.category === "dress" || (g.category === "bottom" && /\bskirt\b/.test(g.type));

/** Whether the request states the wearer is a woman. Unstated, non-binary, negated or mixed answers are not a yes. */
export const statesWoman = (genderExpression: string | null | undefined): boolean => {
  const t = genderExpression ?? "";
  return /\b(female|wom[ae]n|girl|lady|feminine|femme)\b/i.test(t) && !/\b(male|m[ae]n|boy|masculine|masc|not|non|neither|neutral|androgynous|fluid|genderfluid|enby)\b|nonbinary/i.test(t);
};
/** The same reading for a man. Only the inspiration catalog asks: the engine has no look that depends on it. */
export const statesMan = (genderExpression: string | null | undefined): boolean => {
  const t = genderExpression ?? "";
  return /\b(male|m[ae]n|boy|masculine|masc)\b/i.test(t) && !/\b(female|wom[ae]n|girl|lady|feminine|femme|not|non|neither|neutral|androgynous|fluid|genderfluid|enby)\b|nonbinary/i.test(t);
};

/** Every vocabulary garment by type, across aesthetics (a type carries the same tags wherever it appears). */
export type GarmentIndex = ReadonlyMap<string, GarmentOption>;

export function garmentIndex(store: KnowledgeStore): GarmentIndex {
  const index = new Map<string, GarmentOption>();
  for (const { evidence } of store.query({ types: ["aesthetic_reference"], includeExpired: true })) {
    for (const g of evidence.profile?.garments ?? []) if (!index.has(g.type)) index.set(g.type, g);
  }
  return index;
}

/** A garment type's vocabulary entry. A vegan leather version keeps the tags of the garment it stands in for. */
export const vocabularyOption = (index: GarmentIndex, type: string): GarmentOption | undefined => index.get(type) ?? index.get(originalType(type));

type GarmentLike = { type: string; material: string; category?: string; name?: string; details?: string };
const isOption = (g: GarmentLike | GarmentOption): g is GarmentOption => "climates" in g;

/**
 * The one definition of "this garment protects against that weather", used by the
 * template, the vocabulary coverage rule and the validator (BUG-20261128-386c):
 * - a vocabulary garment (a GarmentOption, or a draft whose type is in the index)
 *   is judged by its editorial `protects` tags;
 * - any other garment (a model wrote it, so it has no tags) is judged by its wording.
 */
export function protectsAgainst(g: GarmentLike | GarmentOption, need: GarmentProtection, index?: GarmentIndex): boolean {
  const option = isOption(g) ? g : index && vocabularyOption(index, g.type);
  if (option) return (option.protects ?? []).includes(need);
  const text = garmentText(g);
  switch (need) {
    case "rain":
      return (g.category === "footwear" ? GARMENT_PATTERNS.rainFootwear : GARMENT_PATTERNS.water).test(text);
    case "cold":
      return GARMENT_PATTERNS.insulating.test(text);
    case "wind":
      return GARMENT_PATTERNS.wind.test(text);
    case "sun":
      return GARMENT_PATTERNS.sunShade.test(text);
  }
}

/** The one level workouts are dressed at (OCCASION_RULES: athletic, strict). */
const WORKOUT_FORMALITY = 1;

/**
 * Whether a garment is sports kit on a day that calls for more: tagged for formality 1 only, while the look aims
 * higher. A step down in formality is fine for a tee, but trail shorts don't belong at a dinner date (BUG-20261228-8150).
 */
export const isSportsKitOutOfPlace = (g: GarmentOption, targetFormality: number) => g.formality[1] === WORKOUT_FORMALITY && targetFormality > WORKOUT_FORMALITY;

const covers = (g: GarmentOption, climate: ClimateBand, formality: number) =>
  g.climates.includes(climate) && g.formality[0] <= formality && formality <= g.formality[1];

/** A top worn next to the skin, not a layer over one. */
export const isBaseTop = (g: GarmentOption) => g.category === "top" && g.layer !== "mid" && g.layer !== "outer";

/** The core pieces a vocabulary lacks for one climate at one formality level. */
function coreGaps(garments: GarmentOption[], climate: ClimateBand, formality: number): string[] {
  const here = garments.filter((g) => covers(g, climate, formality));
  return [
    ...(here.some(isBaseTop) ? [] : ["base top"]),
    ...(here.some((g) => g.category === "bottom") ? [] : ["bottom"]),
    ...(here.some((g) => g.category === "footwear") ? [] : ["footwear"]),
  ];
}

/**
 * Whether an aesthetic owns the clothes for one climate and formality level, even if it doesn't claim that climate
 * at every level: rugged utility has trail kit for a hot run, but not for a hot day at the office.
 */
export const dressesIn = (profile: AestheticProfile, climate: ClimateBand, formality: number): boolean =>
  coreGaps((profile.garments ?? []).filter(templateUsable), climate, formality).length === 0;

/**
 * What the template needs from an aesthetic's vocabulary so it can dress every
 * climate and formality level the profile claims:
 * - a base top, a bottom and footwear for each claimed climate × formality;
 * - an insulating outer layer for cold and cool at each formality;
 * - for cold, an outer layer that is both insulating and rain-capable (snow, cold rain);
 * - a rain-capable outer layer somewhere, and rain-capable footwear in every claimed climate;
 * - for cold, boots that handle rain (snow);
 * - at formality 1, where workouts are dressed, sports footwear for rain, and for snow in the cold;
 * - for warm and hot, a shade accessory.
 * Returns the gaps (empty when covered).
 */
export function garmentCoverageGaps(profile: AestheticProfile): string[] {
  // Eveningwear is left out: it is offered only for some plans, so it can't be what covers the rest.
  const garments = (profile.garments ?? []).filter((g) => templateUsable(g) && !g.evening);
  if (garments.length === 0) return ["no garments"];
  const gaps: string[] = [];
  const [lo, hi] = profile.formality;
  for (const climate of profile.climates) {
    for (let f = lo; f <= hi; f++) {
      const has = (pred: (g: GarmentOption) => boolean) => garments.some((g) => covers(g, climate, f) && pred(g));
      gaps.push(...coreGaps(garments, climate, f).map((gap) => `${climate} f${f}: ${gap}`));
      if ((climate === "cold" || climate === "cool") && !has((g) => g.category === "outerwear" && g.layer === "outer" && protectsAgainst(g, "cold"))) {
        gaps.push(`${climate} f${f}: insulating outer layer`);
      }
    }
    if (climate === "cold" && !garments.some((g) => g.category === "outerwear" && protectsAgainst(g, "rain") && protectsAgainst(g, "cold"))) {
      gaps.push("cold: insulating, rain-capable outer layer");
    }
    if (!garments.some((g) => g.category === "footwear" && g.climates.includes(climate) && protectsAgainst(g, "rain"))) {
      gaps.push(`${climate}: rain-capable footwear`);
    }
    // Exercise is dressed at level 1 exactly and in sports shoes, so a boot for level 2 can't stand in (BUG-20261228-8150).
    if (lo === WORKOUT_FORMALITY) {
      const sports = garments.filter((g) => g.category === "footwear" && covers(g, climate, lo) && protectsAgainst(g, "rain") && GARMENT_PATTERNS.athleticFootwear.test(g.type));
      if (sports.length === 0) gaps.push(`${climate} f${lo}: rain-capable sports footwear`);
      if (climate === "cold" && !sports.some((g) => GARMENT_PATTERNS.snowFootwear.test(g.type))) gaps.push(`cold f${lo}: sports boots for snow`);
    }
    if (climate === "cold" && !garments.some((g) => g.category === "footwear" && GARMENT_PATTERNS.snowFootwear.test(g.type) && protectsAgainst(g, "rain"))) {
      gaps.push("cold: boots for snow");
    }
    if ((climate === "warm" || climate === "hot") && !garments.some((g) => g.category === "accessory" && g.climates.includes(climate) && protectsAgainst(g, "sun"))) {
      gaps.push(`${climate}: shade accessory`);
    }
  }
  if (!garments.some((g) => g.category === "outerwear" && protectsAgainst(g, "rain"))) gaps.push("rain-capable outer layer");
  return gaps;
}

/** Distance in bands between a garment's climates and the current one (0 = suited). */
export function climateDistance(g: GarmentOption, climate: ClimateBand): number {
  const band = CLIMATE_BANDS.indexOf(climate);
  return Math.min(...g.climates.map((c) => Math.abs(CLIMATE_BANDS.indexOf(c) - band)));
}
