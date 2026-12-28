/**
 * Claims about the person (BUG-20261223-6f0d)
 *
 * A look may say about the person only what the request says:
 * - what they kept choosing, in one wording: `citePicks`, a leaning with its own count. The template writes it, the
 *   outfit prompt quotes it, and the validators accept nothing else. The caller passes only the leanings that may be
 *   cited where the text stands (on the garment that shows one; never in a concept);
 * - what they prefer, when they stated it and the sentence names it.
 *
 * Anything else ("the boots you always choose") is an invention, handled like a trend or city claim without evidence
 * (`unsupported_claim`). A profile counts picks: it doesn't know what someone wears, owns, loves or "always" does.
 *
 * There are too many ways to flatter someone to list, so what "you" do is checked the other way round: it is a claim
 * unless it is plainly about the situation ("you can take it off indoors", "as you walk"). "The wearer", "she" and "he"
 * are read as "you". The engine never sees an earlier look either, so any mention of one is a claim. What belongs to
 * the person ("your usual", "your closet is full of…") relies on lists. So the check can miss a wording, and it can
 * reject a harmless one, which costs one revision. It reads prose only to find faults.
 *
 * Pure and key-free.
 */

import { escapeRegex } from "./palette";
import type { TasteLeaning } from "./taste";
import type { ContextSignals } from "./types";

/** "1 pick", "3 picks". */
export const picks = (n: number) => `${n} pick${n === 1 ? "" : "s"}`;

/** The only words for a learned leaning: "your 4 picks of boots", "your 1 pick of wide shapes". */
export const citePicks = (l: Pick<TasteLeaning, "axis" | "value" | "evidence">): string =>
  `your ${picks(l.evidence)} of ${l.axis.endsWith(".silhouette") ? `${l.value} shapes` : l.value}`;

/** The sentence that says a garment follows a leaning. */
export const pickSentence = (l: Pick<TasteLeaning, "axis" | "value" | "evidence">): string => `It follows ${citePicks(l)}.`;

export type PersonClaim = "history" | "preference";

const pattern = (source: string) => new RegExp(`(?<![a-z0-9'-])(?:${source})(?![a-z0-9-])`);
const set = (words: string) => new Set(words.split(" "));

/** Lowercase with plain quotes and hyphens, and with every way to name the person as "you" / "your". */
const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2010-\u2012]/g, "-")
    .replace(/[^\S\n]+/g, " ")
    .replace(/(?<![a-z0-9'-])(?:(?:the|this|our) (?:wearer|client|person|user|customer)'s|her|his)(?![a-z0-9'-])/g, "your")
    .replace(/(?<![a-z0-9'-])(?:the wearer|(?:the|this|our) (?:client|person|user|customer)(?! (?:meeting|dinner|lunch|breakfast|drinks|call|pitch|presentation|visit|site|office|event|side|room))|she|he)(?![a-z0-9-])/g, "you");

// --- What "you" do --------------------------------------------------------------

const HABITS = set("usually often typically normally regularly frequently consistently repeatedly invariably routinely rarely seldom generally habitually naturally clearly obviously tend tends keep keeps kept seem seems");
/** A habit with most verbs, but plain advice with some ("you can always take it off", "you never overheat"). */
const EVER = set("always never");
const EVER_FINE = /^(?:have|need|feel|look|want|stay|get|lose|overheat|freeze)$/;
const NEUTRAL = set("also just still only really not all already even both simply then actually probably likely");
const AUXILIARY = set("do does did don't doesn't didn't");
const MODAL = set("can could may might will would should must shall cannot can't couldn't won't wouldn't shouldn't");
/** What "you have" may be followed by: "room to layer", "a dry pair", not "worn" or "a soft spot for". */
const HAVING = /^(?:to|no|room|everything|enough|plenty|options?|nothing|time|something|somewhere|both|more|less|one|two|three|on|it|them|the|an?) (?!(?:[a-z-]+ ){0,2}(?:spot|eye|weakness|thing|habit|knack|history|fondness|love|preference|taste|closet|wardrobe|collection))/;
/** What a person does in a day or with a garment. Anything else they are said to do is a claim. */
const SITUATION = set(
  "need want wish get stay move walk sit stand step head go arrive leave travel commute cycle ride drive work meet eat dine drink dance run train stretch climb feel look warm cool overheat freeze sweat shiver " +
    "layer take put pull throw slip add open close button unbutton zip unzip tuck untuck cuff roll carry remove shed peel swap switch change drape tie knot belt let see notice hit reach spend bend lift lose gain " +
    "end start finish begin come cross pass wait queue linger worry think fuss bother risk juggle host greet speak talk present turn make made read"
);
const BEING = set("out outside outdoors inside indoors in on at off up back there here home away between under warm dry cold cool hot chilly ready set covered comfortable done free able seated dressed due bound stuck headed unsure wet better");
/** Something a request can state, so it is a claim only when the sentence doesn't name the stated thing. */
const STATED = /^(?:lik|lov|prefer|favou?r|enjoy|ador|dislik|hat|ask|request|mention|told|tell|stat|said|chos|choos|pick|select|specif|wanted)/;
/** Choosing or wearing, in any form. */
const CHOOSING = /^(?:pick|choos|chos|select|lik|lov|prefer|favou?r|wear|wor[en]|gravitat|lean|buy|sav|own|collect)/;

/** Words that make a following "you" an object ("keeps you dry", "around you"). */
const OBJECT_OF = /(?:^|[^a-z'-])(?:(?:keep|give|let|help|take|carry|carrie|make|leave|see|tell|show|get|suit|cover|shield|protect|warm|cool|allow|serve|follow|move|bring|save|spare|ground|frame|flatter|hug|weigh|slow|stop|prevent|free|remind)(?:s|es|ing)?|for|with|around|behind|to|of|from|on|over|under|between|beside|past) $/;
/** Words that make it advice or a circumstance ("if you like", "as you walk", "whichever belt you prefer"). */
const CIRCUMSTANCE = /(?:^|[^a-z'-])(?:if|when|whenever|whether|while|unless|once|after|until|till|before|than|however|where|wherever|should|would|do|might|may|can|could|(?:whichever|whatever|any|anything)(?: [a-z-]+){0,2}) $/;

/** "As you walk" and "cuff it how you like", but not "as you asked", "as you always do" or "that's how you like it". */
const AS_YOU = /(?:^|[^a-z'-])(?:as|(?<!(?:that's|it's|is|exactly|just) )how) $/;

/** What a sentence says "you" do or are. */
function secondPerson(sentence: string): PersonClaim[] {
  const claims: PersonClaim[] = [];
  for (const m of sentence.matchAll(/(?<![a-z0-9'-])you(?:'(ll|d|re|ve|s))?(?= [a-z])/g)) {
    const before = sentence.slice(Math.max(0, m.index! - 60), m.index);
    const next = (sentence.slice(m.index! + m[0].length, m.index! + 120).match(/^(?: [a-z][a-z'-]*)+/)?.[0] ?? "").trim().split(" ");
    let [habit, ever] = [false, false];
    let [i, modal] = [0, m[1] === "ll" || m[1] === "d"];
    for (; i < next.length; i++) {
      const w = next[i]!;
      if (HABITS.has(w)) habit = true;
      else if (EVER.has(w)) ever = true;
      else if (MODAL.has(w)) modal = true;
      else if (!NEUTRAL.has(w) && !AUXILIARY.has(w) && !/ly$/.test(w)) break;
    }
    const verb = next[i] ?? "";
    const rest = next.slice(i + 1).join(" ");
    const reported = /(?:^|[^a-z'-])as $/.test(before) && /^(?:ask|request|mention|told|said|prefer)/.test(verb);
    if (CIRCUMSTANCE.test(before) || (AS_YOU.test(before) && !reported && !habit && !ever) || (!m[1] && OBJECT_OF.test(before))) continue;
    if (modal && !habit) continue;
    const stem = SITUATION.has(verb) ? verb : verb.replace(/(?<=ch|sh|ss|o)es$|s$/, "").replace(/^ha$/, "have");
    const state = /^(?:are|is)$/.test(verb) ? rest.split(" ").find((w) => !NEUTRAL.has(w)) ?? "" : m[1] === "re" || m[1] === "s" ? verb : null;
    const fits =
      state !== null
        ? BEING.has(state) || (/ing$/.test(state) && !CHOOSING.test(state))
        : stem === "have"
          ? HAVING.test(`${rest} `) && !next.slice(0, i).includes("already")
          : m[1] === undefined && SITUATION.has(stem) && !(/^(?:go|reach|come)$/.test(stem) && /^(?:for|back)(?: |$)/.test(rest));
    if (fits && !habit && (!ever || EVER_FINE.test(stem))) continue;
    const stated = STATED.test(verb) || (/^(?:have|has)$/.test(verb) && STATED.test(rest));
    claims.push(stated && !habit && !ever ? "preference" : "history");
  }
  return claims;
}

// --- Earlier looks, and what is the person's ---------------------------------------

const LEARNED = "learned (?:[a-z-]+ )?(?:tastes?|preferences?|leanings?|hints?|likes)";
const COUNT = "(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:a )?dozens?(?: of)?|several|many|multiple|repeated|countless|numerous)";
const NTH = "(?:second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|\\d+(?:nd|rd|th))";
const CHOICE = "(?:picks|choices?|selections?|likes|saves|favou?rites|preferences|purchases|looks?|outfits?|recommendations?|suggestions?)";
const WARDROBE = "(?:closet|wardrobe|drawers?|collection|rotation|repertoire|uniform|staples)";

/** Nothing in a request supports these. */
const HISTORY = [
  // An earlier look, or a habit no one is named for.
  `(?:past|previous|earlier|prior|recent|last|repeated) (?:[a-z0-9-]+ ){0,2}${CHOICE}|previously`,
  "(?:last|previous) (?:time|week|weekend|month|season|year|winter|summer|fall|autumn|spring|one)(?:'s)?",
  `(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|yesterday)'s (?:[a-z-]+ ){0,2}${CHOICE}`,
  "as (?:always|usual|ever)|true to form|welcome back|old (?:friend|standby|faithful)|familiar (?:favou?rite|territory|ground|friend|formula)|comfort zone",
  "(?:in|heavy|regular|constant|weekly) rotation|on (?:file|record|repeat)|(?:the|a) (?:winning )?streak|daily staple|(?:comes?|came) (?:out|back) again|here (?:it is|they are|we go) again",
  `for the ${NTH} time|the ${NTH} time you've|${NTH} (?:appearance|outing|showing)`,
  `another [a-z -]{1,40}for (?:the|your) ${WARDROBE}`,
  "(?:the|that|those|these) (?:beloved|much-loved|well-loved|trusty|trusted)",
  "(?:as|for) (?:someone|you) who|someone who lives in|devotee|lover|(?:longtime|lifelong|big|true|real) fan",
  // "your 4 picks", "99 boot picks", "has been your pick", but not "your coat picks up the navy" or "take your pick"
  `(?:your (?:[a-z0-9'-]+ ){0,3}|${COUNT} (?:[a-z-]+ )?)picks(?! (?:up|out))|your ${COUNT} (?:[a-z-]+ )?pick`,
  "(?:is|are|was|were|been|become) your (?:[a-z-]+ )?(?:pick|thing|favou?rites?)|(?:been|become) your colou?r",
  "your (?:saved|liked|repeated|consistent|frequent|established)",
  "(?<=^ ?)(?:once again|yet again)|(?<=^ ?)once more,|how (?:often|much) you",
  // "your go-to boots", "your style history", "your closet is full of black", but not "a knit from your closet"
  "your (?:[a-z-]+ )?(?:usual|typical|everyday|existing|regular|habitual|go-to|signature|trademark|default|trusty|trusted|beloved|well-loved|much-loved|best-loved|most-worn|well-worn|tried-and-true)(?! (?:size|sizing|route|commute|routine|schedule|pace))",
  "(?:your (?:[a-z-]+ )?|(?:taste|style|pick|shopping|purchase|outfit) )(?:history|habits?|track record)|(?:taste|style) profile|your (?:profile|data) (?:shows?|says|suggests?|points|leans)",
  `(?<!(?:in|from|into|to|with) )your (?:[a-z-]+ ){0,2}${WARDROBE}`,
  "your (?:[a-z-]+ ){1,2}(?:always|usually|often|typically|normally|rarely|tends?)|of yours",
  "(?:very|totally|utterly|quintessentially|unmistakably|classic|pure) you(?=$|[^a-z0-9' -])",
  `your learned|${LEARNED} (?:for|of|toward|towards|to)`,
  // "chosen 4 times", "worn again and again", "we noticed"
  `(?:picked|chosen|chose|selected|saved|worn|wore|liked|bought|(?:gone|went) for) (?:[a-z-]+ ){0,3}(?:${COUNT} times|twice|again and again|time and again)`,
  "(?:always|often|usually|consistently|repeatedly) (?:picked|chosen|chose|selected|worn|wore|liked|loved|favou?red)",
  "(?:we|aura|i)(?:'ve| have| has)? (?:noticed|noted|remembers?|remembered|learned|learnt)",
].map(pattern);

/** A mention of learned taste that names nothing ("the direction learned taste favors"): false only when none was sent. */
const ANY_LEARNED = pattern(LEARNED);

/** True only of something the request states. */
const PREFERENCE = [
  "love affair with|true to your (?:style|taste)|(?:feels|looks) like you(?=$|[^a-z0-9' -])|your (?:[a-z-]+ )?(?:love|aversion|distaste|dislike|liking|fondness|affinity|affection|appetite|penchant|weakness|passion|preference|soft spot|taste|eye) (?:of|for|in|to|with)",
  "your (?:own |best |power )?(?:favou?rites?|preferred|preferences?|leanings?|instincts?|tendency|minimalism|(?<=best |power )colou?rs?)",
  "(?<!to )(?<!suit )your tastes?",
  "your style (?:leans|tends|runs|is)",
  "(?:a|clear|strong|known|shown|obvious) (?:[a-z-]+ )?(?:preference|fondness|love) for",
].map(pattern);

/** Stands in for the person's own words: what they typed is a quote, never a claim ("with <their color> as the accent"). */
const QUOTE = "statedvalue";

/** A comfort answer that rates instead of naming a wish: "high" would let "you love a high neckline" pass. */
const RATING = /^(?:very )?(?:high|medium|moderate|low|normal|average|balanced)$/;

/** What the request says about the person. */
export interface KnownAboutPerson {
  /** The values they stated, as they appear in a text; null when they stated none. */
  values: RegExp | null;
  /** The kinds of thing they stated a value for ("your preferred colors"). */
  kinds: RegExp | null;
  /** Whether the engine is acting on learned taste. */
  taste: boolean;
}

export function knownAboutPerson(s: Pick<ContextSignals, "preferredColors" | "avoidedColors" | "avoidedItems" | "fit" | "comfortPriority" | "preferredAesthetics" | "unmatchedPreferences" | "taste">): KnownAboutPerson {
  const comfort = s.comfortPriority && !RATING.test(s.comfortPriority) ? s.comfortPriority : "";
  const values = [...s.preferredColors, ...s.avoidedColors, ...(s.avoidedItems ?? []), s.fit ?? "", comfort, ...s.preferredAesthetics.flatMap((a) => [a, a.replace(/-/g, " ")]), ...s.unmatchedPreferences]
    .map((v) => normalize(v).trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  const kinds = [
    ...(s.preferredColors.length > 0 ? ["colou?rs?", "palette", "shades?"] : []),
    ...(s.fit ? ["fit"] : []),
    ...(s.comfortPriority ? ["comfort[a-z]*"] : []),
    ...(s.preferredAesthetics.length + s.unmatchedPreferences.length > 0 ? ["aesthetic"] : []),
  ];
  return {
    values: values.length > 0 ? new RegExp(pattern(values.map(escapeRegex).join("|")).source, "g") : null,
    kinds: kinds.length > 0 ? pattern(kinds.join("|")) : null,
    taste: s.taste !== undefined,
  };
}

/**
 * The unsupported claim a text makes about the person, or null. `citable` is the learned leanings that may be cited
 * where this text stands.
 */
export function personClaimIn(text: string, known: KnownAboutPerson, citable: Pick<TasteLeaning, "axis" | "value" | "evidence">[]): PersonClaim | null {
  let rest = normalize(text);
  // "…boots and loafers" is not the citation: it adds a claim.
  for (const l of citable) rest = rest.replace(new RegExp(`(?<![a-z0-9'-])${escapeRegex(citePicks(l).toLowerCase())}(?![a-z0-9-]|,? (?:and|or|&) )`, "g"), " ");
  if (known.values) rest = rest.replace(known.values, QUOTE);
  let worst: PersonClaim | null = null;
  for (const sentence of rest.split(/[.!?;\n]+/)) {
    const you = secondPerson(sentence);
    if (you.includes("history") || HISTORY.some((p) => p.test(sentence)) || (!known.taste && ANY_LEARNED.test(sentence))) return "history";
    const named = sentence.includes(QUOTE) || known.kinds?.test(sentence);
    if ((you.length > 0 || PREFERENCE.some((p) => p.test(sentence))) && !named) worst = "preference";
  }
  return worst;
}
