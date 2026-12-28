/**
 * Occasion reader (Phase 2)
 *
 * Decides which kind of occasion a request's free text names. The interpreter
 * (context.ts) owns what that kind then means for constraints and formality.
 *
 * A word is evidence only in the sense, and the role, the person used it in.
 * So before the rules are matched, the text loses the phrases where a rule's word
 * - means something else ("running late", "board games", "running shoes");
 * - is denied ("nothing formal");
 * - only says when, where or with whom ("after work", "near the office").
 *
 * Deterministic and key-free. When nothing else is left the occasion stays
 * unrecognized, which the interpreter states: better than a confident wrong one.
 */

import type { OccasionKind } from "./types";

export interface OccasionRule {
  kind: Exclude<OccasionKind, "unrecognized">;
  pattern: RegExp;
  band: [number, number];
  target: number;
  strict: boolean;
}

/** First match wins, so the more specific occasions come first ("running errands" is errands, not athletic). */
const OCCASION_RULES: OccasionRule[] = [
  { kind: "errands", pattern: /\b(errand|errands|groceries|grocery|shopping|(food|snack|supply|store|supermarket|market|pharmacy|costco|target|ikea) run)\b/, band: [1, 2], target: 2, strict: false },
  // "active" and "home" are also the consumer's literal occasion values (CONSUMER_INTEGRATION_CONTRACT.md); matched only as the whole value.
  { kind: "athletic", pattern: /^active$|\b(run|running|jog|jogging|gym|workout|work out|training|hike|hiking|yoga|cycling|climb|climbing)\b/, band: [1, 1], target: 1, strict: true },
  { kind: "formal_event", pattern: /\b(gala|black[- ]tie|wedding|ball|opera|formal|ceremony)\b/, band: [4, 5], target: 5, strict: true },
  { kind: "business", pattern: /\b(client|clients|interview|board|presentation|pitch|conference)\b/, band: [4, 4], target: 4, strict: true },
  // "Lounge" counts only as something you do: a rooftop or hotel lounge is a place to go out to.
  { kind: "home", pattern: /^(home|lounge)$|\b(from home|wfh|at home|lounging|lounge (day|around))\b/, band: [1, 2], target: 2, strict: false },
  { kind: "office", pattern: /\b(office|workday|work day|work|meeting|meetings)\b/, band: [3, 4], target: 3, strict: false },
  { kind: "date", pattern: /\bdate\b/, band: [2, 4], target: 3, strict: false },
  // One formality, but each keeps its own name: the kind is what the person reads back ("for brunch").
  { kind: "dinner", pattern: /\b(dinner|supper)\b/, band: [2, 4], target: 3, strict: false },
  { kind: "brunch", pattern: /\bbrunch\b/, band: [2, 4], target: 3, strict: false },
  { kind: "drinks", pattern: /\b(drinks|cocktails?)\b/, band: [2, 4], target: 3, strict: false },
  // A restaurant alone doesn't say which meal, so it isn't called one.
  { kind: "meal_out", pattern: /\brestaurant\b/, band: [2, 4], target: 3, strict: false },
  { kind: "hangout", pattern: /\b(hang|hanging|hangout|friends|after school|casual|weekend|park|beach)\b/, band: [2, 3], target: 2, strict: false },
];

const ARTICLE = "(?:a|an|the|my|our|some|this|that)";
/** After "running a …", these are exercise. Anything else ("a meeting", "the bake sale") is being in charge of it. */
const RACE = "(?:\\S+ )?(?:\\d+\\s?(?:k|km|miles?)|marathon|half|race|relay|mile|miles|lap|laps|loop|trail|ultra|fun run|turkey trot|sprint)\\b";

/** Phrases in which a rule's word is not about the occasion. */
const OTHER_SENSES: RegExp[] = [
  /\brun(ning)? (super |really |very |a (bit|little) |so )?(late|behind|low|short|out of|on (empty|fumes|no sleep|coffee))\b/g,
  // Hurrying somewhere, unless it is somewhere people run to.
  /\brun(ning)? (into|(over )?to (?!(work|stay|keep|get fit|((the|a) )?(park|beach|river|lake|gym))\b))\b/g,
  /\brunning around (town|all day|after)\b/g,
  new RegExp(`\\brunning ${ARTICLE} (?!${RACE})`, "g"),
  /\b(coffee|beer|donut|school|airport|dump|dry|trial|test) run\b|\bin the long run\b/g,
  // The thing, not the event it is for.
  /\b(wedding|gym|running|yoga|hiking|climbing|cycling|training|work|office) (shoes?|trainers|boots|gear|clothes|kit|bag|mat|supplies|gifts?|presents?|registry|cake|dress(?! code)|invitations?|invites)\b/g,
  /\bpost office\b/g,
  /\b(staff|sales|job|work|compliance|onboarding|new hire|leadership|management|safety|first aid|potty|puppy|dog) training\b/g,
  /\b(social climbing|climbing the (\w+ )?ladder|price hikes?)\b/g,
  /\bball (game|park|pit)s?\b|\b(tennis|golf|crystal|bowling|soccer) ball\b|\b(on the|have a|having a) ball\b/g,
  /\b(soap operas?|wedding anniversary)\b/g,
  /\bboard ?games?\b|\bon board\b|\bboard shorts\b|\b(surf|skate|snow|paddle|cheese) board\b/g,
  /\b(football|soccer|cricket|rugby|hockey) pitch\b|\bpitch(ing)? in\b/g,
  /\b(due|play|up to|out of|save the) date\b/g,
  /\b(away|far) from home\b|\bfeel(ing)? at home\b/g,
  // "Meeting" someone is not a meeting, unless it is someone from work.
  /\bmeeting (up\b|friends\b|someone\b|(a|an|some|my|his|her|their|our|the) (?!(new )?(boss|manager|team|client|clients|director|ceo|colleagues?|coworkers?|co-workers?|supervisor|investors?)\b))/g,
  /\bshopping (mall|cent(er|re)|district|plaza)\b/g,
  /\b(not|nothing|isn't|non|never|without being|anything but)[- ]((too|very|super|that|really|a|an|at all|overly|going to|at) )*(formal|black[- ]tie|date|work|business)\b/g,
];

/** Phrases that say when, where or with whom, not what the person dresses for. */
const BACKGROUND: RegExp[] = [
  // Only what you change out of. After a wedding or a client meeting you are still dressed for it.
  /\b(after|post)[- ]((a|an|the|my|our|long|quick|big|morning|early|hot|day|of|at) )*(work|office|errands|shopping|run|running|jog|jogging|gym|workout|training|hike|hiking|yoga|cycling|climb|climbing)\b/g,
  /\b(near|by|outside|behind|opposite|across from|around the corner from|close to|next to) (the |my |our |a )?(office|work|gym|opera)\b/g,
  /(?<!\bworking )\bfrom (the office|work)\b/g,
  /\b(work|office|gym|yoga|running|climbing|cycling|hiking) (friends?|colleagues?|mates?|buddy|buddies|besties?|pals?)\b/g,
  // A club or group can be the activity itself ("running club"), so only "with" makes it company.
  /\bwith ((a|the|my|our|some) )?(work|office|gym|yoga|running|climbing|cycling|hiking) (crew|people|group|club)\b/g,
];

/** The rule for the occasion the text names, or undefined when it names none. Expects trimmed, lower-case text. */
export function readOccasion(occasion: string): OccasionRule | undefined {
  const plain = occasion.replace(/\u2019/g, "'");
  const doing = [...OTHER_SENSES, ...BACKGROUND].reduce((text, phrase) => text.replace(phrase, " | "), plain);
  return OCCASION_RULES.find((r) => r.pattern.test(doing));
}
