/**
 * Situation reader
 *
 * Reads a request into the independent layers of src/knowledge/situations.ts. It adds the facts that sit beside
 * the occasion ("cocktail attire", "a 20-minute walk", "on the lawn") and never replaces the occasion's kind:
 * `readOccasion` (occasion.ts) alone decides that, and this module asks it.
 *
 * - A dress code counts only when stated as one: "cocktail attire" is a code, "cocktails after work" is a plan.
 * - What isn't stated stays unknown. A wedding without a role is not assumed to be a guest's.
 * - A place someone is only near, or a thing they rule out, is not a fact about the plan.
 *
 * Deterministic and key-free. The text is untrusted data: only closed vocabulary values leave this module.
 */

import type { EveningLevel } from "../knowledge/schema";
import type { Situation, SituationLayer, SituationValue } from "../knowledge/situations";
import { LAYER_NAMES } from "../knowledge/situations";
import { readOccasion } from "./occasion";
import type { ContextSignals, OccasionKind } from "./types";

type Rule<L extends SituationLayer> = [SituationValue<L>, RegExp];

/** Finer than the occasion's kind; checked in order within the kinds they refine. */
const EVENTS: Rule<"event">[] = [
  ["wedding", /\bwedding\b(?! (shower|anniversary|registry|cake|gift))|\b(bridesmaid|groomsman|maid of honou?r|best man)\b/],
  ["funeral", /\b(funeral|memorial service)\b/],
  ["gala", /\b(gala|charity ball|opera ball)\b/],
  ["graduation", /\b(graduation|commencement)\b/],
  ["interview", /\binterview\b/],
  ["festival", /\bfestival\b/],
  ["theater", /\b(theat(er|re)|broadway|musical|ballet|symphony|opera|recital)\b/],
  ["concert", /\b(concert|gigs?)\b/],
  ["game_day", /\b((?<!\b(video|board|card|trivia|mini) )games?(?! night)|match|stadium|tailgat\w*|playoffs?|tournament)\b/],
];
/** Kinds whose text may name one of the finer events above. */
const REFINED: ReadonlySet<OccasionKind> = new Set(["formal_event", "celebration", "business", "live_event", "outing", "unrecognized"]);
const EVENT_OF_KIND: Partial<Record<OccasionKind, SituationValue<"event">>> = {
  athletic: "exercise", business: "client_meeting", office: "office", date: "date", dinner: "dinner", brunch: "brunch",
  drinks: "drinks", celebration: "celebration", party: "party", travel: "travel",
};

const DRESS_CODES: Rule<"dressCode">[] = [
  ["black_tie", /\bblack[- ]tie\b/],
  ["cocktail", /\bcocktail[- ](attire|dress code|wear)\b|\bdress code( is|:)? cocktail\b/],
  ["business_formal", /\bbusiness[- ](formal|professional)\b/],
  ["business_casual", /\bbusiness[- ]casual\b/],
  ["smart_casual", /\b(smart|elevated)[- ]casual\b/],
];
const VENUES: Rule<"venue">[] = [
  ["soft_ground", /\b(lawn|grass|garden|sand|beach|gravel|vineyard|barn|farm|(in|on) (a|the) field)\b/],
  ["stadium", /\b(stadium|bleachers|stands|ballpark)\b/],
  ["outdoor", /\b(outdoors?|outside|open[- ]air|rooftop|patio|terrace|park|lawn|grass|garden|beach|vineyard|bleachers|amphitheat(er|re))\b/],
];
const MOVEMENT: Rule<"movement">[] = [
  ["long_walk", /\b((lots?|plenty|hours) of walking|walk(ing)? (a lot|far|everywhere|all day|\d+ (min(ute)?s?|blocks|miles?|km))|(long|\d+[- ]min(ute)?|\d+[- ]mile|\d+[- ]block) walk|(extensive|much) walking)\b/],
  ["long_standing", /\b(standing( room| only| all| for)?|on my feet|general admission|mosh pit)\b/],
  ["dancing", /\b(dancing|dance floor|clubbing)\b/],
];
const LIGHT: Rule<"light">[] = [
  ["evening", /\b(evening|tonight|night|after dark|sunset|dinner|supper)\b/],
  ["daytime", /\b(morning|afternoon|daytime|midday|noon|lunch|brunch|breakfast)\b/],
];

/** Text before a match that denies it or only places the plan beside it. */
const DENIED = /\b(no|not|nothing|isn't|without|never|non|instead of|don't want|(doesn't|don't|needn't) (need|have) to be|too casual for)[- ]((a|an|any|too|very|really|quite|much|on|as|the|going to be) )*$/;
const BESIDE = /\b(near|by|behind|opposite|across from|around the corner from|close to|next to|after|before|from) ((the|a|an|my|our) )?$/;

export function stated(text: string, pattern: RegExp): boolean {
  const all = new RegExp(pattern.source, "g");
  for (const m of text.matchAll(all)) {
    const before = text.slice(0, m.index);
    if (!DENIED.test(before) && !BESIDE.test(before)) return true;
  }
  return false;
}
const plainText = (occasion: string) => occasion.trim().toLowerCase().replace(/\u2019/g, "'").replace(/\s+/g, " ");
const read = <L extends SituationLayer>(text: string, rules: Rule<L>[]) => rules.filter(([, p]) => stated(text, p)).map(([v]) => v);

/** `Partial` signals keep this usable for a plan with no forecast; without them the weather layer is unknown. */
export function readSituation(occasion: string, signals?: Pick<ContextSignals, "climate" | "precipitation">): Situation {
  const text = plainText(occasion);
  // A dress code is not the plan: "housewarming, cocktail attire" is not a plan for cocktails.
  const plan = DRESS_CODES.reduce((t, [, p]) => t.replace(new RegExp(p.source, "g"), " | "), text);
  const kind: OccasionKind = readOccasion(plan)?.kind ?? "unrecognized";
  const event = (REFINED.has(kind) ? read(plan, EVENTS)[0] : undefined) ?? EVENT_OF_KIND[kind];

  const role: SituationValue<"role">[] = [];
  if (stated(text, /\b(bridesmaid|groomsman|maid of honou?r|best man)\b/)) role.push("wedding_party");
  else if (stated(text, /\bguests?\b/)) role.push("guest");
  // readOccasion already separates watching a sport (an outing) from playing it (athletic).
  if (event === "game_day") role.push("spectator");
  if (kind === "athletic" && stated(text, /\b(play|playing|pickup|practice)\b/)) role.push("player");

  const dressCode = read(text, DRESS_CODES);
  const venue = read(text, VENUES);
  const movement = read(text, MOVEMENT);
  const light = read(text, LIGHT);
  const situation: Situation = {
    ...(event ? { event: [event] } : {}),
    ...(role.length ? { role } : {}),
    ...(dressCode.length ? { dressCode } : {}),
    ...(venue.length ? { venue } : {}),
    ...(movement.length ? { movement } : {}),
    ...(light.length ? { light } : {}),
  };
  if (!signals) return situation;
  const weather: SituationValue<"weather">[] = [];
  if (signals.climate === "cold" || signals.climate === "hot") weather.push(signals.climate);
  if (signals.precipitation !== "none") weather.push(signals.precipitation);
  return { ...situation, weather };
}

/**
 * Whether the plan calls for eveningwear. A stated dress code decides it. Without one, only a formal event can:
 * a gala, prom or anything called formal is dressed as black tie, a wedding or the opera as cocktail. A funeral,
 * a memorial or a plain ceremony never is.
 */
export function eveningLevel(occasion: string, kind: OccasionKind, dressCode?: SituationValue<"dressCode">): EveningLevel | undefined {
  const text = plainText(occasion);
  if (dressCode) return dressCode === "black_tie" || dressCode === "cocktail" ? dressCode : undefined;
  // The event itself, not a word beside it: "gala at Memorial Hall", "not a funeral".
  if (stated(text, /\bfuneral\b|\bmemorial( service| for\b|$)/)) return undefined;
  if (kind !== "formal_event") return undefined;
  if (stated(text, /\b(gala|ball|prom|formal)\b/)) return "black_tie";
  // A daytime wedding, or one on a lawn or a beach, is dressed for the day.
  if (read(text, LIGHT).includes("daytime") || read(text, VENUES).includes("soft_ground")) return undefined;
  return stated(text, /\b(wedding|bridesmaid|groomsman|maid of honou?r|best man|opera)\b/) ? "cocktail" : undefined;
}

/** Layers the request leaves open, in vocabulary order. */
export const unknownLayers = (s: Situation): SituationLayer[] => LAYER_NAMES.filter((l) => s[l] === undefined);
