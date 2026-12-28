/**
 * Grounded rationales (rubric-0.2, Phase 5 taste loop S3)
 *
 * A rationale (a garment's `why`, or the outfit's `stylingRationale`) is grounded when it:
 *   1. names a detail of its own garment (a cut, a length such as cropped, ankle, midi or longline, a fabric, or a
 *      color); for the styling rationale, a detail of any of the outfit's garments;
 *   2. ties that detail to a context fact: the weather, the temperature, the occasion, a stated preference, an
 *      evidence id, or a taste leaning that is in the request.
 *
 * Stock phrases (phrases-1, src/engine/data/phrases-1.json) are flagged. The swap test scores a rationale against
 * a different context: if it fits that one just as well, it's `not_specific`.
 *
 * These checks read prose only to find faults. No word in a rationale can raise a score.
 *
 * Pure and key-free.
 */

import PHRASES from "./data/phrases-1.json";
import type { GarmentDraft, OutfitDraft } from "./outfit-types";
import { escapeRegex } from "./palette";
import type { ContextSignals, OccasionKind } from "./types";

export const PHRASES_ID = PHRASES.id;

const wholeWord = (word: string) => new RegExp(`(?<![a-z0-9])${escapeRegex(word)}(?![a-z0-9])`, "i");
const exactly = (list: string[]) => new RegExp(`^(${list.map(escapeRegex).join("|")})$`);

/** A garment attribute value that is only one of these words is too vague to depict (rubric visualPotential). */
export const GENERIC_COLOR = exactly(PHRASES.genericColor);
export const GENERIC_MATERIAL = exactly(PHRASES.genericMaterial);
export const GENERIC_FIT = exactly(PHRASES.genericFit);
const STOCK = PHRASES.stockPhrases.map((p) => ({ phrase: p, pattern: wholeWord(p) }));

/** The stock phrases (phrases-1) a rationale uses. */
export function stockPhrasesIn(text: string): string[] {
  return STOCK.filter((s) => s.pattern.test(text)).map((s) => s.phrase);
}

/** One thing a rationale can tie a garment detail to. */
export interface GroundingFact {
  id: string;
  terms: RegExp[];
}

const terms = (...patterns: string[]) => patterns.map((p) => new RegExp(`(?<![a-z0-9])(${p})(?![a-z0-9])`, "i"));

const OCCASION_TERMS: Record<OccasionKind, string> = {
  athletic: "activity|run|running|training|workout|hike|hiking|gym|athletic",
  formal_event: "formal|event|gala|wedding|evening|black[- ]tie|ceremony",
  business: "business|meeting|client|clients|interview|presentation",
  home: "home|lounging|indoors",
  office: "office|work|workday|meetings?",
  date: "date",
  dinner: "dinner|restaurant|evening",
  brunch: "brunch|restaurant|daytime",
  drinks: "drinks|cocktails?|evening",
  meal_out: "meal|restaurant",
  celebration: "celebration|celebrating|party|festive|gathering",
  party: "party|festive|evening",
  night_out: "night out|dancing|evening",
  live_event: "event|show|concert|theat(?:er|re)|evening",
  casual_work: "shift|volunteering|on your feet",
  errands: "errands?|running around|shopping",
  travel: "travel|travell?ing|trip|journey|flight",
  study: "school|study|studying|class|classes|campus",
  outing: "outing|coffee|walk|stroll|daytime|weekend",
  hangout: "hangout|hanging out|casual|friends|weekend",
  unrecognized: "occasion",
};

/** Everything in this request a rationale can be tied to. Request strings are only matched against, never rendered. */
export function contextFacts(s: Pick<ContextSignals, "temperatureC" | "climate" | "precipitation" | "windy" | "sunny" | "occasionKind" | "preferredColors" | "fit" | "preferredAesthetics" | "taste">, evidenceIds: string[] = []): GroundingFact[] {
  const t = s.temperatureC;
  const facts: GroundingFact[] = [{ id: "temperature", terms: terms(`${t}\\s?°\\s?c`, `${t} degrees`) }];
  const climate: Record<ContextSignals["climate"], string> = {
    cold: "cold|freezing|chill|chilly|insulat\\w*|warmth|bundle",
    cool: "cool|chill|chilly|crisp|warmth|insulat\\w*",
    mild: "mild|light layer|removable|transitional|in-between",
    warm: "warm|heat|breathab\\w*|airy|lightweight",
    hot: "hot|heat|breathab\\w*|airy|lightweight|sweat",
  };
  facts.push({ id: `climate:${s.climate}`, terms: terms(climate[s.climate]) });
  if (s.precipitation === "rain") facts.push({ id: "rain", terms: terms("rain\\w*|wet|drizzle|showers?|downpour|puddles?|water-?(resistant|repellent|proof)") });
  if (s.precipitation === "snow") facts.push({ id: "snow", terms: terms("snow\\w*|ice|icy|slush|grip") });
  if (s.windy) facts.push({ id: "wind", terms: terms("wind\\w*|gusts?|gusty") });
  if (s.sunny) facts.push({ id: "sun", terms: terms("sun\\w*|shade|glare|uv") });
  facts.push({ id: `occasion:${s.occasionKind}`, terms: terms(OCCASION_TERMS[s.occasionKind]) });
  for (const c of s.preferredColors) facts.push({ id: `preferred-color:${c}`, terms: [wholeWord(c)] });
  if (s.fit) facts.push({ id: `fit:${s.fit}`, terms: [wholeWord(s.fit)] });
  for (const a of s.preferredAesthetics) facts.push({ id: `aesthetic:${a}`, terms: [wholeWord(a), wholeWord(a.replace(/-/g, " "))] });
  for (const id of evidenceIds) facts.push({ id: `evidence:${id}`, terms: [wholeWord(id)] });
  for (const l of [...(s.taste?.confirmed ?? []), ...(s.taste?.tentative ?? [])]) facts.push({ id: `taste:${l.axis}=${l.value}`, terms: [wholeWord(l.value)] });
  return facts;
}

/**
 * The distinct facts a text ties to. Garment names are removed first: "work boots" is not a tie to the office,
 * and "rain shell" alone is not a tie to the rain.
 */
export function ties(text: string, facts: GroundingFact[], garmentNames: string[] = []): number {
  let rest = text;
  for (const name of [...garmentNames].sort((a, b) => b.length - a.length)) rest = rest.replace(new RegExp(escapeRegex(name), "gi"), " ");
  return facts.filter((f) => f.terms.some((p) => p.test(rest))).length;
}

const DRESSED: OccasionKind[] = ["office", "business", "formal_event", "dinner", "brunch", "drinks", "meal_out", "date", "celebration", "party", "night_out", "live_event"];

/**
 * A context unlike this one, for the swap test when no other scenario is at hand: the opposite weather (a hot,
 * sunny day for cool or mild weather, a cold, snowy, windy one for warm weather) and an occasion of the other
 * register (a hangout for a dressed occasion, the office otherwise). No stated preferences, evidence or taste.
 */
export function contrastFacts(s: Pick<ContextSignals, "climate" | "occasionKind">): GroundingFact[] {
  const hotSide = s.climate === "warm" || s.climate === "hot";
  const occasionKind: OccasionKind = DRESSED.includes(s.occasionKind) ? "hangout" : "office";
  const weather = hotSide
    ? { temperatureC: 2, climate: "cold" as const, precipitation: "snow" as const, windy: true, sunny: false }
    : { temperatureC: 31, climate: "hot" as const, precipitation: "none" as const, windy: false, sunny: true };
  return contextFacts({ ...weather, occasionKind, preferredColors: [], fit: null, preferredAesthetics: [] });
}

const NOT_A_DETAIL = /^(regular|standard|normal|garment|piece|item|with|and|the)$/;

/**
 * The details of a garment a rationale can name: its color, its fabric, fit and silhouette words, and the words
 * that qualify its type (the cut, length or fabric in "cropped wide-leg trousers" or "water-resistant quilted car
 * coat"). The type's head noun is not a detail: "the trench" alone names no detail.
 */
export function garmentDetails(g: Pick<GarmentDraft, "color" | "material" | "fit" | "silhouette" | "type">): RegExp[] {
  const words = (s: string) => s.toLowerCase().split(/[^a-z-]+/).filter((w) => w.length >= 3 && !NOT_A_DETAIL.test(w));
  const qualifiers = words(g.type).slice(0, -1);
  const parts = new Set([g.color.toLowerCase().trim(), ...words(g.material), ...words(g.fit), ...words(g.silhouette), ...qualifiers]);
  return [...parts].filter(Boolean).map(wholeWord);
}

export type GroundingCode = "ungrounded_rationale" | "stock_phrase" | "not_specific";

export interface GroundingFlag {
  code: GroundingCode;
  /** "stylingRationale", or "why" with the garment's name. */
  field: string;
  /** What was found, in our own words: a phrases-1 entry, or which half of the rule failed. Never the rationale itself. */
  detail: string;
}

/**
 * Grounding flags for one outfit's rationales. `own` is this request's facts; `other` is a different context's
 * (a real scenario's in the harness, contrastFacts here otherwise).
 */
export function groundingFlags(o: OutfitDraft, own: GroundingFact[], other: GroundingFact[]): GroundingFlag[] {
  const flags: GroundingFlag[] = [];
  const names = o.garments.flatMap((g) => [g.name, g.type]);
  const check = (field: string, text: string, garments: Pick<GarmentDraft, "color" | "material" | "fit" | "silhouette" | "type">[]) => {
    for (const phrase of stockPhrasesIn(text)) flags.push({ code: "stock_phrase", field, detail: `uses the stock phrase "${phrase}" (${PHRASES_ID})` });
    const named = garments.some((g) => garmentDetails(g).some((p) => p.test(text)));
    const tied = ties(text, own, names);
    if (!named || tied === 0) {
      flags.push({ code: "ungrounded_rationale", field, detail: !named ? "names no cut, length, fabric or color of its garment" : "ties nothing to the weather, occasion, a stated preference, evidence or a learned leaning" });
    } else if (ties(text, other, names) >= tied) {
      flags.push({ code: "not_specific", field, detail: "fits a different context just as well (swap test)" });
    }
  };
  for (const g of o.garments) check(`why (${g.name})`, g.why, [g]);
  check("stylingRationale", o.stylingRationale, o.garments);
  return flags;
}
