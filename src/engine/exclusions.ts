/**
 * Clothing limits: what "no leather", "no boots" or "vegan" rules out
 *
 * The one definition of a stated limit. The interpreter reads limits with it, the
 * template writers choose with it, both validators check with it and learned taste
 * yields to it, so a garment can't be allowed in one place and refused in another.
 *
 * - **It errs toward removing.** "No wool" also removes merino and tweed, and a
 *   flannel whose fiber isn't stated.
 * - **A fabric with a garment means that garment in that fabric.** "No leather
 *   boots" keeps rubber boots and leather belts.
 * - **Imitations are allowed.** "No leather" permits vegan leather, as in the app.
 *   Someone who doesn't want that either can say "no faux leather".
 * - **An unknown word is matched literally and reported,** so a caller can tell the
 *   person how it was read.
 *
 * Assumption: the lists are Aura's editorial judgment. They are not allergy advice.
 * The table grew out of the inspiration catalog's (PR #16, src/catalog/exclusions.ts).
 * It takes any garment shape, so the catalog can use this one.
 *
 * Pure and key-free.
 */

import type { BodyPart } from "../baseline/fixtures";
import { leavesBare, undoesCover } from "./coverage";
import { escapeRegex } from "./palette";
import type { ConstraintCode } from "./types";

/** The fields a limit reads: a vocabulary option, an outfit's garment or a catalog piece. */
export interface ExcludableGarment {
  category: string;
  type: string;
  material: string;
  name?: string;
  color?: string;
  silhouette?: string;
  details?: string;
  pattern?: string;
  /** Read only for what a person keeps covered (coverage.ts). */
  layer?: string | null;
  sleeve?: "none" | "short" | "long";
  hem?: "short" | "knee" | "midi" | "full";
}

export interface Exclusion {
  /** How it was read, lowercase: "leather", "leather boots", or the person's own words when `known` is false. */
  phrase: string;
  /** False when no word is in the table, so only garments that use the same words are ruled out. */
  known: boolean;
  test: (g: ExcludableGarment) => boolean;
  /** Whether a text tells the person to wear it. "Instead of leather" and "vegan leather" don't. */
  namedIn: (prose: string) => boolean;
  /** The hard constraint it comes from. */
  constraint: Extract<ConstraintCode, "avoid_items" | "keep_covered">;
}

// =============================================================================
// Reading text
// =============================================================================

const IMITATION = /\b(?:faux|fake|vegan|imitation|synthetic|artificial)[- ](?:patent )?(?:leather|suede|fur|shearling|wool|silk|down|pearls?)\b/g;
/** Before a word: it is being left out, not used. */
const DENIED_BEFORE = /\b(?:no|not|non|never|without|avoid(?:s|ing)?|skip(?:s|ping)?|instead of|rather than|free (?:of|from)|in place of)[- ](?:(?:any|a|an|the|real|heavy)[- ]|[\w-]+(?:,| or| and) ){0,2}$/;
const DENIED_AFTER = /^[- ](?:free|look|like|effect|alternatives?)\b/;

/** Whether a sentence uses a word, other than to leave it out. */
function uses(text: string, pattern: RegExp): boolean {
  for (const m of text.matchAll(new RegExp(pattern.source, "g"))) {
    if (!DENIED_BEFORE.test(text.slice(0, m.index)) && !DENIED_AFTER.test(text.slice(m.index! + m[0].length))) return true;
  }
  return false;
}

const lower = (s: string) => s.toLowerCase().replace(/\u2019/g, "'");
/** What the garment is called and made of. Its color is left out: a "denim blue" shirt isn't denim. */
const label = (g: ExcludableGarment) => {
  const name = lower(g.name ?? "");
  return `${lower(g.type)} | ${lower(g.material)} | ${g.color ? name.replace(lower(g.color), " ") : name}`;
};

// =============================================================================
// The table
// =============================================================================

type Group = "material" | "kind" | "look";
interface Term {
  /** The canonical word, shown back to the person. */
  id: string;
  group: Group;
  /** The words a person may use for it. */
  says: RegExp;
  test: (g: ExcludableGarment) => boolean;
  /** How a sentence would name it. Absent when the word has everyday senses ("tie it together"). */
  prose?: RegExp;
  /** "Shoes" or "jackets": too wide to act on beside a word the table doesn't know ("dress shoes"). */
  broad?: boolean;
}

/** A fabric: in the name or the material, or in the details ("leather trim"). */
const material = (id: string, says: RegExp, fabric: RegExp, prose: RegExp = fabric): Term => ({
  id,
  group: "material",
  says,
  test: (g) => uses(label(g).replace(IMITATION, " "), fabric) || uses(lower(g.details ?? "").replace(IMITATION, " "), prose),
  prose,
});
/** A kind of garment: by what it is called, within the categories it can belong to. */
const kind = (id: string, says: RegExp, categories: string[], called: RegExp, prose?: RegExp, broad?: boolean): Term => ({
  id,
  group: "kind",
  says,
  test: (g) => categories.includes(g.category) && called.test(`${label(g)} | ${lower(g.silhouette ?? "")}`),
  prose,
  broad,
});
const look = (id: string, says: RegExp, words: RegExp, patterns: string[]): Term => ({
  id,
  group: "look",
  says,
  test: (g) => words.test(`${label(g)} | ${lower(g.details ?? "")} | ${lower(g.color ?? "")}`) || patterns.includes(g.pattern ?? ""),
});

const WOOL = /\b(?:wool|woolen|woollen|lambswool|merino|cashmere|mohair|alpaca|angora|shearling|sheepskin)\b|(?<!\bcotton[- ])\b(?:tweed|flannel|boucle|jacquard knit|fine[- ]knit)\b/;
const LEATHER = /\b(?:leather|suede|nubuck|nappa|calfskin|cowhide|snakeskin|shearling|sheepskin)\b/;
const SILK = /\bsilk\b|(?<!\b(?:viscose|cotton|polyester|acetate)[- ])\bsatin\b(?! \| [^|]*\b(?:viscose|cotton|polyester|acetate)\b)/;
const DOWN = /(?<!\b(?:button|turn|fold|pull)(?:ed)?[- ])\bdown\b/;
const DOWN_PROSE = /\b(?:goose|duck|feather|and) down\b|(?<!\bbutton[- ])\bdown[- ](?:coat|jacket|puffer|parka|vest|fill(?:ed)?|lined|lining|insulation)\b/;
const ANIMAL_PROSE = new RegExp([WOOL, LEATHER, /\b(?:silk|fur)\b/, DOWN_PROSE].map((p) => p.source).join("|"));
const NOT_TROUSERS = /\b(?:skirt|shorts|skort)\b/;

const ALL = ["top", "outerwear", "bottom", "dress", "footwear", "accessory"];
const FEET = ["footwear"];
const EXTRA = ["accessory"];
const UPPER = ["top", "outerwear"];

/** Read in order, and each takes its words with it: "mini skirts" is only minis. */
const TERMS: Term[] = [
  {
    id: "imitation leather",
    group: "material",
    says: /\b(?:faux|fake|vegan|imitation|synthetic)[- ](?:leather|suede)\b/,
    test: (g) => /\b(?:faux|fake|vegan|imitation|synthetic)[- ](?:patent )?(?:leather|suede)\b/.test(`${label(g)} | ${lower(g.details ?? "")}`),
  },
  {
    id: "animal materials",
    group: "material",
    says: /\bvegan\b|\banimal(?:s|(?: products?| materials?| fib(?:er|re)s?))?\b(?! prints?)/,
    test: (g) => [WOOL, LEATHER, SILK, DOWN, /\b(?:fur|felt)\b/].some((p) => uses(label(g).replace(IMITATION, " "), p)) || uses(lower(g.details ?? "").replace(IMITATION, " "), ANIMAL_PROSE),
    prose: ANIMAL_PROSE,
  },
  material("fur", /\b(?:fur|shearling)\b/, /\b(?:fur|shearling)\b/),
  material("wool", /\b(?:wool|woolen|woollen|merino|lambswool|cashmere|mohair|tweed)\b/, new RegExp(`${WOOL.source}|\\bfelt\\b`), WOOL),
  material("suede", /\bsuede\b/, /\b(?:suede|nubuck)\b/),
  material("leather", /\bleather\b/, LEATHER),
  material("silk", /\bsilk\b/, SILK, /\bsilk\b/),
  material("satin", /\bsatin\b/, /\bsatin\b/),
  material("down", /(?<!\bbutton[- ])\b(?:down|feathers?)\b/, DOWN, DOWN_PROSE),
  material("linen", /\blinen\b/, /\blinen\b/),
  material("velvet", /\bvelvet\b/, /\bvelvet\b/),
  material("corduroy", /\b(?:corduroy|cords)\b/, /\bcorduroy\b/),
  material("denim", /\bdenim\b/, /\b(?:denim|jeans)\b/),
  material("cotton", /\bcotton\b/, /\b(?:cotton|denim|corduroy|chino|chinos|canvas|chambray|poplin|voile|flannel|gabardine|seersucker)\b/),
  {
    id: "synthetics",
    group: "material",
    says: /\b(?:synthetics?|polyester|nylon|plastic|acrylic)\b/,
    // Read with imitations left in: vegan leather is usually plastic.
    test: (g) => /\b(?:synthetic|technical|polyester|nylon|acetate|acrylic|fleece|ripstop|stretch jersey|faux|vegan)\b/.test(label(g)) || uses(lower(g.details ?? ""), /\b(?:synthetic|polyester|nylon|plastic|acetate|acrylic|fleece|ripstop|faux|vegan)\b/),
  },
  {
    id: "pearls",
    group: "material",
    says: /\bpearls?\b/,
    test: (g) => uses(`${label(g)} | ${lower(g.details ?? "")}`.replace(IMITATION, " "), /\bpearls\b|\bpearl (?:buttons?|beads?|trim|details?|necklace|earrings?|bracelet|studs?|strand)\b/),
    prose: /\bpearls\b|\bpearl (?:necklace|earrings?|bracelet|studs?|strand)\b/,
  },

  kind("heels", /\b(?:(?:high[- ]?)?heel(?:s|ed)?|stilettos?|pumps|wedges)\b/, FEET, /\b(?:heel(?:s|ed)?|stilettos?|pumps|wedges?)\b/, /\b(?:high|block|kitten|stiletto|low) heels?\b|\bheels\b|\bpumps\b|\bstilettos?\b/),
  kind("boots", /\b(?:boots?|booties)\b/, FEET, /\b(?:boots?|booties|bootie)\b/, /\b(?:boots?|booties)\b/),
  kind("sneakers", /\b(?:sneakers?|trainers?|high-tops|(?:running|tennis|gym) shoes)\b/, FEET, /\b(?:sneakers?|trainers?|high-tops|runners?|running shoes|tennis shoes)\b/, /\b(?:sneakers?|trainers|high-tops|running shoes)\b/),
  kind("sandals", /\b(?:sandals?|flip[- ]?flops?|slides)\b/, FEET, /\b(?:sandals?|flip[- ]?flops?|slides)\b/, /\b(?:sandals?|flip[- ]?flops?)\b/),
  kind("loafers", /\bloafers?\b/, FEET, /\bloafers?\b/, /\bloafers?\b/),
  kind("mini skirts", /\b(?:mini|short)[- ]?skirts?\b|\bminis\b/, ["bottom"], /\bmini\b/, /\bmini[- ]?skirts?\b/),
  kind("skirts", /\bskirts?\b/, ["bottom"], /\bsk(?:irt|ort)s?\b/, /\bskirts?\b/),
  { ...kind("dresses", /\b(?:dress(?:es)?|gowns?)\b(?![ -](?:shoes?|shirts?|pants|trousers|boots?|socks|codes?)\b)/, ["dress"], /\bjumpsuit\b/, /\bdresses\b|\b(?:maxi|midi|mini|slip|shirt|wrap|knit|tea) dress\b|\bgowns?\b/), test: (g) => g.category === "dress" && !/\bjumpsuit\b/.test(label(g)) },
  kind("jumpsuits", /\bjumpsuits?\b/, ALL, /\bjumpsuits?\b/, /\bjumpsuits?\b/),
  kind("shorts", /\bshorts\b/, ["bottom"], /\bshorts\b/, /\bshorts\b/),
  kind("jeans", /\bjeans?\b/, ALL, /\bjeans\b/, /\bjeans\b/),
  kind("leggings", /\b(?:leggings|running tights)\b/, ["bottom"], /\b(?:leggings|tights)\b/, /\bleggings\b/),
  kind("sweatpants", /\b(?:sweatpants|joggers|track pants)\b/, ["bottom"], /\b(?:sweatpants|joggers?|track pants)\b/, /\b(?:sweatpants|joggers?|track pants)\b/),
  { ...kind("trousers", /\b(?:trousers|pants|slacks|chinos)\b/, ["bottom"], /./, /\b(?:trousers?|pants|jeans|chinos|leggings|joggers?)\b/), test: (g) => g.category === "bottom" && !NOT_TROUSERS.test(label(g)) },
  kind("t-shirts", /\bt-?shirts?\b|\btees?\b/, ["top"], /\b(?:tee|t-?shirt)\b/, /\b(?:tees?|t-?shirts?)\b/),
  kind("tank tops", /\btank ?tops?\b|\btanks\b/, ["top"], /\btank\b/, /\btank tops?\b/),
  kind("crop tops", /\bcrop(?:ped)?[- ]?tops?\b/, ["top"], /\bcrop(?:ped)?\b/, /\bcrop(?:ped)? tops?\b/),
  kind("turtlenecks", /\b(?:turtle[- ]?necks?|roll[- ]?necks?|high necks?)\b/, UPPER, /\b(?:turtleneck|roll-?neck|mock-neck)\b/, /\b(?:turtlenecks?|roll-?necks?)\b/),
  kind("hoodies", /\b(?:hood(?:ie)?s?|hooded|sweatshirts?)\b/, UPPER, /\b(?:hoodie|hooded|sweatshirt)\b/, /\b(?:hoodies?|sweatshirts?)\b/),
  kind("blazers", /\bblazers?\b/, UPPER, /\bblazer\b/, /\bblazers?\b/),
  kind("cardigans", /\bcardigans?\b/, UPPER, /\bcardigan\b/, /\bcardigans?\b/),
  kind("sweaters", /\b(?:sweaters?|jumpers?|pullovers?)\b/, ["top"], /\b(?:sweater|jumper|pullover|crewneck|turtleneck|roll-neck)\b/, /\b(?:sweaters?|jumpers?|pullovers?)\b/),
  kind("sunglasses", /\bsunglasses\b/, EXTRA, /\bsunglasses\b/, /\bsunglasses\b/),
  kind("hats", /\b(?:hats?|caps?|beanies?)\b(?![ -](?:sleeves?|sleeved|toes?)\b)/, EXTRA, /\b(?:hat|cap|beanie|beret|fedora|visor)\b/, /\b(?:hats?|beanies?|berets?|baseball caps?)\b/),
  kind("scarves", /\bscar(?:f|ves)\b/, EXTRA, /\b(?:scarf|neckerchief)\b/, /\bscar(?:f|ves)\b/),
  kind("belts", /\bbelts?\b/, EXTRA, /\bbelt\b/),
  kind("ties", /\b(?:neck|bow)?ties?\b(?![ -](?:dye|dyed)\b)/, ["accessory", "top"], /\b(?:neck|bow)?tie\b/),
  kind("necklaces", /\bnecklaces?\b/, EXTRA, /\b(?:necklace|pendant)\b/, /\bnecklaces?\b/),
  kind("earrings", /\bear[- ]?rings?\b/, EXTRA, /\bearrings?\b/, /\bearrings?\b/),
  kind("bracelets", /\b(?:bracelets?|bangles?)\b/, EXTRA, /\b(?:bracelet|bangle)\b/, /\bbracelets?\b/),
  kind("jewelry", /\bjewell?e?ry\b/, EXTRA, /\b(?:jewell?e?ry|earrings?|brooch|necklace|pendant|bracelet|bangle|rings?|cuff|chain)\b/, /\b(?:jewell?e?ry|necklaces?|earrings?|bracelets?)\b/),

  look("stripes", /\b(?:stripes?|striped)\b/, /\b(?:stripes?|striped|breton)\b/, ["stripe"]),
  look("checks", /\b(?:checks?|checked|plaid|tartan)\b/, /\b(?:check|checked|plaid|tartan)\b/, ["check"]),
  look("florals", /\b(?:florals?|flowers)\b/, /\bfloral\b/, ["floral"]),
  look("prints", /\b(?:patterns?|patterned|prints?|printed)\b/, /\b(?:print|printed|pattern|patterned|floral|striped|breton|check|checked|plaid|tartan|graphic|color-block)\b/, ["stripe", "check", "floral", "print", "graphic", "abstract"]),

  kind("jackets", /\bjackets?\b/, UPPER, /\b(?:jacket|blazer|bomber|shell)\b/, /\bjackets?\b/, true),
  kind("coats", /\bcoats?\b/, ["outerwear"], /\b(?:\w*coat|parka|trench|mac)\b/, /\b(?:over)?coats?\b/, true),
  kind("shirts", /\bshirts?\b/, UPPER, /\b(?:over)?shirt\b/, /\bshirts?\b/, true),
  { ...kind("shoes", /\b(?:shoes?|footwear)\b/, FEET, /./, /\bshoes?\b/, true), test: (g) => g.category === "footwear" },
  kind("bags", /\b(?:bags?|purses?|handbags?)\b/, EXTRA, /\b(?:(?:hand)?bag|purse|tote|clutch|backpack)\b/, /\b(?:hand)?bags?\b/, true),
];

// =============================================================================
// Reading a limit
// =============================================================================

interface Match {
  terms: Term[];
  /** What the table did not account for. */
  rest: string;
}

function match(phrase: string): Match {
  let rest = phrase;
  const terms: Term[] = [];
  for (const t of TERMS) {
    if (!t.says.test(rest)) continue;
    terms.push(t);
    rest = rest.replace(new RegExp(t.says.source, "g"), " ");
  }
  rest = rest.replace(/\s+/g, " ").trim();
  const narrow = terms.filter((t) => !t.broad);
  // "No dress shoes" is not every shoe; "no leather shoes" and "no shoes" say what they mean.
  return { terms: narrow.length === 0 && rest !== "" ? [] : terms, rest };
}

const LEAD = /^(?:(?:i|i'm|we|please|really|strictly|absolutely|no|not|nothing|never|avoid(?:ing)?|without|skip|hate|dislike|allergic to|(?:can't|cannot|can not|don't|do not|won't|will not)(?: (?:do|wear|like|want|stand))?|wear(?:ing)?|any|a|an|the|my|real|genuine|with|made of|in|of|to)\s+)+/;
const TRAIL = /(?:\s+(?:please|thanks|at all|ever|today|tonight|items?|clothes|clothing|garments?|pieces?|materials?|fabrics?|products?))+$/;
const trimmed = (s: string) => lower(s).replace(/\s+/g, " ").trim().replace(LEAD, "").replace(TRAIL, "").trim();

function build(phrase: string): Exclusion {
  const { terms } = match(phrase);
  if (terms.length > 0) {
    const groups = (["material", "look", "kind"] as const).map((g) => terms.filter((t) => t.group === g)).filter((g) => g.length > 0);
    return {
      phrase: groups.map((g) => g.map((t) => t.id).join(" or ")).join(" "),
      known: true,
      constraint: "avoid_items",
      test: (g) => groups.every((ts) => ts.some((t) => t.test(g))),
      namedIn: (prose) =>
        lower(prose)
          .replace(IMITATION, " ")
          // "Rubber boots and a leather belt" names no leather boots.
          .split(groups.length > 1 ? /[.;:!?\n]|, | (?:and|or|with|over|under) / : /[.;:!?\n]/)
          .some((part) => groups.every((ts) => ts.some((t) => t.prose !== undefined && uses(part, t.prose)))),
    };
  }
  const word = new RegExp(`\\b${escapeRegex(phrase.replace(/s$/, ""))}(?:s|es)?\\b`);
  return {
    phrase,
    known: false,
    constraint: "avoid_items",
    test: (g) => uses(`${label(g)} | ${lower(g.silhouette ?? "")} | ${lower(g.details ?? "")}`, word),
    namedIn: (prose) => uses(lower(prose), word),
  };
}

const READ = new Map<string, Exclusion>();

/** Reads one limit. */
export function readExclusion(input: string): Exclusion {
  const phrase = trimmed(input);
  const known = READ.get(phrase);
  if (known) return known;
  const made = build(phrase);
  if (READ.size > 500) READ.clear(); // literal phrases are the caller's text, so the cache is bounded
  READ.set(phrase, made);
  return made;
}

const WELCOME = /\b(?:is|are) (?:fine|ok|okay|good|great|welcome)$/;

/** Reads a person's list, one limit per entry or several in one: "no wool or boots" is two. */
export function readExclusions(phrases: readonly string[]): Exclusion[] {
  const read = phrases
    .flatMap((x) => lower(x).split(/\b(?:except|but|unless|other than)\b/)[0]!.split(/[,;/&+\n.]|\b(?:and|or|nor)\b/))
    .filter((x) => !WELCOME.test(x.trim()))
    .map(trimmed)
    .filter((x) => x.length >= 3 && x !== "not" && x !== "nothing")
    .map(readExclusion);
  return [...new Map(read.map((x) => [x.phrase, x])).values()];
}

/** The start of a refusal. */
const REFUSAL =
  /(?<![\w'-])(?:no|without|sans|avoid(?:ing)?|skip(?:ping)?|never(?: wear)?|hate|dislike|allergic to|not a (?:big )?fan of|nothing (?:with|in|made of)|(?:not|can't|cannot|don't|do not|won't|will not)(?: (?:really|ever|going to|want(?: to)?|like(?: to)?|love|stand|do|walk in|wear(?:ing)?)){1,4})\s+/g;
/** "Not without heels", "can't go without boots": the opposite of a refusal. */
const UNDONE = /\b(?:not|never|cannot|\w+n't)(?: [\w']+){0,2}\s*$/;
/** Refusals that name the garment first, or name what is worn instead. */
const plainly = (text: string) =>
  text
    .replace(/((?:[\w-]+ )?[\w-]+) (?:(?:are|is) (?:not|never)|aren't|isn't) (?:ok|okay|fine|good|allowed|for me|an option)\b/g, "no $1")
    .replace(/\b(?:only (?:in )?(?:flats|flat shoes)|(?:in )?(?:flats|flat shoes) only)\b/g, "no heels");
/** An item they will wear, after a refusal: "no heels, just sneakers", "sneakers and jeans are fine". */
const WANTED = /^(?:just|only|my|with|in|wearing|i|we|prefer|maybe|yes)\b|\b(?:is|are) (?:fine|ok|okay|good|great|welcome)\b/;
/** What may follow the last item without changing what it is about: "no heels for dinner", not "no boots party". */
const TAIL = /\s+(?:(?:for|at|on|to|because|since|due|as|tonight|today|this|please|thanks|when|if|so|with|in|i|we|my|it)\b.*)$/;

/**
 * Limits inside a sentence about something else ("dinner, no leather, no boots"). Only a plain refusal of something in
 * the table counts, so "no rush" and "no dress code" rule nothing out. A refusal it can't read is returned in `unread`.
 */
export function limitsIn(text: string): { limits: string[]; unread: string[] } {
  const limits: string[] = [];
  const unread: string[] = [];
  for (const clause of plainly(lower(text)).split(/[.;!?\n()]|\b(?:but|however|except)\b/)) {
    const starts = [...clause.matchAll(REFUSAL)];
    starts.forEach((m, i) => {
      if (m[0].trim() === "without" && UNDONE.test(clause.slice(0, m.index))) return;
      const body = clause.slice(m.index! + m[0].length, starts[i + 1]?.index ?? clause.length);
      if (body.trim() === "") return;
      const parts = body.split(/(,|\/|&|\+|\b(?:and|or|nor)\b)/);
      // "No heels, sneakers" may name what they will wear; "no wool, leather or heels" is one list, up to its last
      // "or" or "and", unless something in it is wanted. "No heels, sneakers and a dress" wants the dress.
      let listEnd = -1;
      parts.forEach((p, j) => {
        const items = parts.slice(2, j + 2).map((x) => x.trim());
        const joins = /^(?:or|nor)$/.test(p.trim()) || (p.trim() === "and" && !items.some((x) => /^an? /.test(x)));
        if (joins && !items.some((x) => WANTED.test(x))) listEnd = j;
      });
      for (let p = 0; p < parts.length; p += 2) {
        const separator = parts[p - 1];
        const words = parts[p]!.trim();
        if (words === "") {
          if (separator === "," || p === 0) continue; // ", or": the item comes after the word
          break;
        }
        if (separator === "," && parts[p - 2]!.trim() !== "" && p > listEnd) break;
        const said = trimmed(words.replace(TAIL, ""));
        const { terms, rest } = match(said);
        // The refusal is about its last word: "no skinny jeans" is about jeans, "no boots party" is not.
        const last = said.split(" ").pop()!;
        if (terms.length > 0 && (rest === "" || (rest.split(" ").length <= 2 && !rest.split(" ").includes(last)))) limits.push(readExclusion(said).phrase);
        else {
          if (p === 0) unread.push(`${m[0].trim()} ${words}`);
          break;
        }
        if (TAIL.test(words)) break;
      }
    });
  }
  return { limits: [...new Set(limits)], unread };
}

// =============================================================================
// Acting on limits
// =============================================================================

/** What leaves a part bare that the person keeps covered. */
const bare = (part: BodyPart): Exclusion => ({
  phrase: `bare ${part}`,
  known: true,
  constraint: "keep_covered",
  test: (g) => leavesBare(g, part),
  namedIn: (prose) => undoesCover(prose, part),
});

/** The limits a request states (`signals.avoidedItems` and `signals.keepCovered`); none when it states none. */
export const exclusionsOf = (signals: { avoidedItems?: readonly string[]; keepCovered?: readonly BodyPart[] }): Exclusion[] => [
  ...(signals.avoidedItems ?? []).map(readExclusion),
  ...(signals.keepCovered ?? []).map(bare),
];

/** The first limit a garment breaks, or null. */
export const excludedBy = (g: ExcludableGarment, exclusions: Exclusion[]): Exclusion | null => exclusions.find((x) => x.test(g)) ?? null;

/** The first limit a text breaks by naming it, or null. */
export const namedBy = (prose: string, exclusions: Exclusion[]): Exclusion | null => exclusions.find((x) => x.namedIn(prose)) ?? null;

const REAL_LEATHER = /(?<!\bvegan )\b(patent leather|leather|suede)\b/g;

/** The garment a "vegan leather" one stands in for, by type, so it keeps that garment's tags. */
export const originalType = (type: string) => type.replace(/\bvegan (?=(?:patent leather|leather|suede)\b)/g, "");

/**
 * The form of a vocabulary garment that respects the limits: itself, the same piece in vegan leather when only its
 * leather is ruled out, or null. Almost every shoe in the vocabulary is leather, so without this "no leather" would
 * leave nothing to wear to an office or a formal event.
 */
export function allowedForm<G extends ExcludableGarment>(g: G, exclusions: Exclusion[]): G | null {
  if (!excludedBy(g, exclusions)) return g;
  const vegan = { ...g, type: g.type.replace(REAL_LEATHER, "vegan $1"), material: g.material.replace(REAL_LEATHER, "vegan $1") };
  return vegan.material !== g.material && !excludedBy(vegan, exclusions) ? vegan : null;
}
