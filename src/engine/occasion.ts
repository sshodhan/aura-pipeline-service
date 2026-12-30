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

/** Sports people mostly watch, so "soccer game" is a seat in the stands unless they say they are playing. */
const WATCHED = "football|soccer|basketball|baseball|hockey|rugby|cricket|volleyball|lacrosse|little league";
/** Sports named for doing them. */
const PLAYED = "pickleball|tennis|padel|squash|badminton|racquetball|crossfit|bouldering|boxing|kickboxing|pilates|barre|zumba|spin class|karate|judo|martial arts|softball|ultimate frisbee";
/** Everything a person does in sportswear. The rule and the "after yoga" and "yoga friends" phrases share it. */
const EXERCISE = `run|running|jog|jogging|gym|workout|work out|working out|training|hike|hiking|yoga|cycling|climb|climbing|\\d+k|cardio|hiit|leg day|bike ride|biking|swimming laps|swim practice|dance class|tryouts?|marathon|triathlon|parkrun|${PLAYED}`;
const SOMEONES = "(?:kids?'?s?'?|son's|daughter's|child's|grandson's|granddaughter's|grandkids'?|brother's|sister's|boyfriend's|girlfriend's)";

/**
 * First match wins. The order is: what decides the clothes most (exercise, a formal event, clients), then the
 * named social plans, then the looser words that also turn up as detail in the plans above them.
 */
const OCCASION_RULES: OccasionRule[] = [
  { kind: "errands", pattern: /\b(errand|errands|groceries|grocery|shopping|(food|snack|supply|store|supermarket|market|pharmacy|costco|target|ikea|school) run)\b/, band: [1, 2], target: 2, strict: false },
  // Leading with the task makes it the plan: "picking up the cake for Saturday's party" is not the party.
  { kind: "errands", pattern: /^((i |we )?(need|have|got) to |gotta |just )?(buy|buying|pick(ing)? up|return(ing)?|drop(ping)?( off)?|collect(ing)?) (?!to\b|by\b|.*\b(date|shifts?|game)\b)/, band: [1, 2], target: 2, strict: false },
  // Watching a sport is an outing; only playing it is exercise.
  { kind: "outing", pattern: /\b(watch(ing)?|cheer(ing)?|spectat(e|ing)|support(ing)?)\b.*\b(marathon|triathlon|parkrun|race)\b/, band: [2, 3], target: 2, strict: false },
  { kind: "outing", pattern: new RegExp(`\\b(watch(ing)?|tickets?|tailgat(e|ing)|stadium)\\b.*\\b(${WATCHED}|${PLAYED}|game|match)\\b|\\b(tailgat(e|ing)|game day|${SOMEONES} (\\w+ )?(game|match|meet|practice|tournament))\\b|(?<!\\b(play|playing|coaching|pickup) (\\w+ ){0,2})\\b(${WATCHED}) (game|match|final|playoffs?)\\b`), band: [2, 3], target: 2, strict: false },
  // "active" and "home" are also the consumer's literal occasion values (CONSUMER_INTEGRATION_CONTRACT.md); matched only as the whole value.
  { kind: "athletic", pattern: new RegExp(`^(active|practice)$|\\b(${EXERCISE})\\b|\\b(play|playing|coaching|pickup) (\\w+ ){0,2}(${WATCHED})\\b|\\b(team|cheer|track|${WATCHED}) practice\\b`), band: [1, 1], target: 1, strict: true },
  { kind: "formal_event", pattern: /\b(gala|black[- ]tie|wedding|ball|opera|formal|ceremony|prom|funeral|memorial service|bridesmaid|groomsman|maid of honou?r|best man)\b/, band: [4, 5], target: 5, strict: true },
  { kind: "business", pattern: /\b(client|clients|interview|board|presentation|pitch|conference|investors?|networking|career fair|job fair|trade show|keynote|(speaking|speaker) (on|at)|thesis defen[cs]e|defending my (thesis|dissertation)|business (trip|lunch|dinner|meeting|travel))\b/, band: [4, 4], target: 4, strict: true },
  // "Lounge" counts only as something you do: a rooftop or hotel lounge is a place to go out to.
  { kind: "home", pattern: /^(home|lounge)$|\b((?<!away )from home|working from (my |the )?(bed|bedroom|kitchen|living room|coffee table)|wfh|at home|lounging|lounge (day|around)|couch|sofa|cozy night in|(quiet|lazy|chill) (night|day|evening) in|lazy (day|sunday|saturday|morning)|(staying|stay) in(?= (and|with|tonight|today|all|this|for|bed)\b|$)|sick day|in bed|netflix|binge[- ]watching)\b/, band: [1, 2], target: 2, strict: false },
  // Before the office, so an office holiday party is a party's clothes and not a workday's.
  { kind: "celebration", pattern: /\b(graduation|commencement|(baby|bridal|wedding) shower|^shower|engagement party|(bar|bat|bnai) mitzvah|christening|baptism|communion|quincea[nñ]era|retirement|(holiday|christmas|xmas|office|work) party)\b/, band: [3, 5], target: 4, strict: false },
  { kind: "casual_work", pattern: /\b(shifts?(?! dress)|part[- ]time job|volunteer(ing)?|babysitting)\b/, band: [2, 3], target: 2, strict: false },
  { kind: "office", pattern: /(?<!\bpost )\boffice\b|\b(workday|work day|work|working late|meeting|meetings|new job|at my desk|one[- ]on[- ]one|casual friday|first day (at|on) (my|the) (new )?\w* ?job)\b/, band: [3, 4], target: 3, strict: false },
  { kind: "date", pattern: /\b(date|valentine'?s?|tinder|bumble|hinge)\b/, band: [2, 4], target: 3, strict: false },
  // One formality, but each keeps its own name: the kind is what the person reads back ("for brunch").
  { kind: "dinner", pattern: /\b(dinner|supper)\b/, band: [2, 4], target: 3, strict: false },
  { kind: "brunch", pattern: /\b(brunch|mimosas)\b/, band: [2, 4], target: 3, strict: false },
  // Said of a couple more often than not, and "anniversary dinner" is already dinner.
  { kind: "date", pattern: /\banniversary\b/, band: [2, 4], target: 3, strict: false },
  { kind: "celebration", pattern: /\b(birthday|friendsgiving|thanksgiving|hanukkah|diwali|eid|lunar new year|easter|(christmas|xmas)(?! (market|tree|lights|movie)))\b/, band: [2, 4], target: 3, strict: false },
  { kind: "party", pattern: /\b(party|parties|new year'?s eve|nye|school dance|homecoming)\b/, band: [2, 4], target: 3, strict: false },
  { kind: "night_out", pattern: /\b(night out|dancing|karaoke|clubbing|night ?club|the clubs?|^club|bar (crawl|hopping))\b/, band: [2, 4], target: 3, strict: false },
  { kind: "drinks", pattern: /\b(drinks|cocktails?|happy hour|pub|pints?|(wine|whiske?y|beer|gin|cocktail) (bar|tasting)|brewery|speakeasy|(?<!(snack|salad|coffee|juice|sushi) )bar(?! exam))\b/, band: [2, 4], target: 3, strict: false },
  { kind: "live_event", pattern: /\b(concert|(?<!walking )gigs?|festival|theat(er|re)|broadway|musical|ballet|symphony|recital|school event|stand-?up (comedy|show|night)|comedy|gallery opening|((see|seeing|watch|watching|school) (a |the )?play)|(a|the|live|art|fashion|drag|magic|variety) show)\b|^show$/, band: [2, 4], target: 3, strict: false },
  // Lunch or a restaurant alone doesn't say dinner or brunch, so it isn't called one.
  { kind: "meal_out", pattern: /\b(restaurant|lunch|luncheon|bistro|tapas|sushi|ramen|dim sum|tacos?|pizza|food truck|quick bite|eating out|(afternoon|high) tea)\b/, band: [2, 4], target: 3, strict: false },
  // Things to get done. Below the plans above, so "dentist, then a client meeting" is the meeting.
  { kind: "errands", pattern: /\b(chores?|laundry|laundromat|dry clean(ing|ers?)|dentist|doctor'?s?|vet|appointment|pharmacy|post office|bank|hardware store|supermarket|costco|ikea|tailor|haircut|(drop|dropping|pick|picking) (\w+ ){0,3}(up|off))\b/, band: [1, 2], target: 2, strict: false },
  { kind: "travel", pattern: /\b(travel|travell?ing|flight|flying|airport|road trip|day trip|train ride|(long|weekend) (drive|away)|getaway|vacation|sightseeing)\b/, band: [2, 3], target: 2, strict: false },
  { kind: "hangout", pattern: /\b(hang|hanging|hangout|after school)\b/, band: [2, 3], target: 2, strict: false },
  { kind: "study", pattern: /\b(class|classes|school|campus|college|lecture|library|study|studying|homework|exams?|finals)\b/, band: [2, 3], target: 2, strict: false },
  { kind: "outing", pattern: /\b(coffee|cafe|café|breakfast|movies?|cinema|museum|gallery|exhibit|exhibition|zoo|aquarium|playground|picnic|cookout|barbecue|bbq|potluck|mall|market|flea market|book club|bowling|arcade|mini golf|game night|(a|the|long|quick|evening|morning) walk|dog walk|walking the dog|stroll|pool|lake|boat|family day|kids|grandkids|grandchildren)\b/, band: [2, 3], target: 2, strict: false },
  { kind: "hangout", pattern: /\b(friends|casual|weekend|park|beach)\b/, band: [2, 3], target: 2, strict: false },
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
  /\b(coffee|beer|donut|airport|dump|dry|trial|test) run\b|\bin the long run\b/g,
  // The thing, not the event it is for.
  /\b(wedding|gym|running|yoga|hiking|climbing|cycling|training|tennis|soccer|football|basketball|work|office) (shoes?|trainers|boots|gear|clothes|kit|bag|mat|supplies|gifts?|presents?|registry|cake|dress(?! code)|invitations?|invites)\b/g,
  /\b(staff|sales|job|work|compliance|onboarding|new hire|leadership|management|safety|first aid|potty|puppy|dog) training\b/g,
  // Hours of something, not a race.
  /(?<=\b(movies?|films?|tv|shows?|series|netflix|gaming|games?|reading|study|cooking|baking|cleaning|wrapping|meetings?|shopping) )marathon\b|\bmarathon (?=(meetings?|session|party|of (movies|films|shows|meetings|games|episodes))\b)/g,
  /\b(social climbing|climbing the (\w+ )?ladder|price hikes?)\b/g,
  /\bball (game|park|pit)s?\b|\b(tennis|golf|crystal|bowling|soccer) ball\b|\b(on the|have a|having a) ball\b/g,
  /\bsoap operas?\b|\bwedding (?=anniversary)/g,
  /\bboard ?games?\b|\bon board\b|\bboard shorts\b|\b(surf|skate|snow|paddle|cheese) board\b/g,
  /\b(football|soccer|cricket|rugby|hockey) pitch\b|\bpitch(ing)? in\b/g,
  /\b(due|play|up to|out of|save the) date\b/g,
  /\binterview prep\b|\bbar (?=exam)|\bcar ?pool\b|\bparty of (\d+|two|four|six)\b/g,
  /\b(away|far) from home\b|\bfeel(ing)? at home\b/g,
  // "Meeting" someone is not a meeting, unless it is someone from work.
  /\bmeeting (up\b|friends\b|someone\b|(a|an|some|my|his|her|their|our|the) (?!(new )?(boss|manager|team|client|clients|director|ceo|colleagues?|coworkers?|co-workers?|supervisor|investors?)\b))/g,
  /\bshopping (mall|cent(er|re)|district|plaza)\b/g,
  /\b(not|nothing|isn't|non|never|without being|anything but)[- ]((too|very|super|that|really|a|an|at all|overly|going to|at) )*(formal|black[- ]tie|date|work|business)\b/g,
];

/** Phrases that say when, where or with whom, not what the person dresses for. */
const BACKGROUND: RegExp[] = [
  // Only what you change out of. After a wedding or a client meeting you are still dressed for it.
  new RegExp(`\\b(after|post)[- ]((a|an|the|my|our|long|quick|big|morning|early|hot|day|of|at|playing) )*(work|office|errands|shopping|${EXERCISE}|${WATCHED})( (class|practice|match|game|session))?\\b`, "g"),
  /\b(near|by|outside|behind|opposite|across from|around the corner from|close to|next to) (the |my |our |a )?(office|work|gym|opera)\b/g,
  /(?<!\bworking )\bfrom (the office|work)\b/g,
  new RegExp(`\\b(work|office|${EXERCISE}|${WATCHED}) (friends?|colleagues?|mates?|buddy|buddies|besties?|pals?)\\b`, "g"),
  /\b(after|before|at) (lunch|breakfast)\b|\bafter (my |the |our )?(class|classes|finals|exams?)\b/g,
  // A club or group can be the activity itself ("running club"), so only "with" makes it company.
  new RegExp(`\\bwith ((a|the|my|our|some) )?(work|office|${EXERCISE}|${WATCHED}) (crew|people|group|club|team)\\b`, "g"),
];

/** The rule for the occasion the text names, or undefined when it names none. Expects trimmed, lower-case text. */
export function readOccasion(occasion: string): OccasionRule | undefined {
  const plain = occasion.replace(/\u2019/g, "'");
  const doing = [...OTHER_SENSES, ...BACKGROUND].reduce((text, phrase) => text.replace(phrase, " | "), plain);
  return OCCASION_RULES.find((r) => r.pattern.test(doing));
}
