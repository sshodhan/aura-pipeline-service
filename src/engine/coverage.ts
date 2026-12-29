/**
 * Keeping covered: "keep my arms covered", "no bare legs", "nothing sleeveless"
 *
 * The one definition of what a person keeps covered: how it is read, and which garments leave it bare. It becomes an
 * `Exclusion` (exclusions.ts), so the writers, both validators and learned taste follow it like any other limit.
 *
 * - **The clothes do it, not a layer.** A jacket comes off indoors, so the top or dress itself has long sleeves.
 * - **Arms** need long sleeves, **shoulders** any sleeve, **knees** a hem below the knee, **legs** a full length.
 *   Tights are a tip and not a garment, so they don't count. The app draws the same lines.
 * - **A vocabulary garment is judged by its tags** (`sleeve`, `hem`), and one a model invented by its wording, which
 *   errs toward bare: a dress covers the arms only if it says so.
 * - **Hair isn't supported:** the vocabulary has no headscarf. `readCover` returns it in `unread`, so the response says so.
 *
 * Pure and key-free.
 */

import { BODY_PARTS, type BodyPart } from "../baseline/fixtures";
import type { GarmentHem, GarmentSleeve } from "../knowledge/schema";

export interface CoverableGarment {
  category: string;
  layer?: string | null;
  type: string;
  material: string;
  name?: string;
  silhouette?: string;
  details?: string;
  sleeve?: GarmentSleeve;
  hem?: GarmentHem;
}

const textOf = (g: CoverableGarment) => [g.name ?? "", g.type, g.silhouette ?? "", g.details ?? ""].join(" ").toLowerCase();

/** The sleeve a garment's tag or words give it. An undescribed shirt or knit is taken as long, an undescribed dress as bare. */
function sleeveOf(g: CoverableGarment): GarmentSleeve {
  if (g.sleeve) return g.sleeve;
  const t = textOf(g);
  if (/\b(sleeveless|strapless|halter|one-shoulder|off-the-shoulder|tank|camisole|cami|vest|slip|spaghetti)\b/.test(t)) return "none";
  if (/\blong[- ]sleeve/.test(t)) return "long";
  if (/\b(short|cap|puff|elbow|half|quarter|bracelet|3\/4)([- ]length)?[- ]sleeve|\b(tee|t-shirt|polo|camp)\b/.test(t)) return "short";
  return g.category === "dress" ? "none" : "long";
}

/** Where a garment's hem falls. An undescribed skirt or dress is taken as knee length, and any other bottom as full. */
function hemOf(g: CoverableGarment): GarmentHem {
  if (g.hem) return g.hem;
  const t = textOf(g);
  if (/\b(shorts|mini|skort|short skirt)\b/.test(t)) return "short";
  if (/\b(maxi|floor-length|full-length|ankle-length)\b/.test(t)) return "full";
  if (/\b(midi|capri|cropped|culottes)\b/.test(t)) return "midi";
  return g.category === "dress" || /\bskirt\b/.test(t) ? "knee" : "full";
}

/** Whether a garment would leave the part bare. Layers, shoes and accessories never answer for it. */
export function leavesBare(g: CoverableGarment, part: BodyPart): boolean {
  if (part === "arms" || part === "shoulders") {
    if (g.category !== "dress" && !(g.category === "top" && g.layer !== "mid" && g.layer !== "outer")) return false;
    const sleeve = sleeveOf(g);
    return part === "arms" ? sleeve !== "long" : sleeve === "none";
  }
  if (g.category !== "dress" && g.category !== "bottom") return false;
  const hem = hemOf(g);
  return part === "legs" ? hem !== "full" : hem === "short" || hem === "knee";
}

/** Styling words that would undo it. */
const BARES: Record<BodyPart, RegExp> = {
  shoulders: /\b(bare shoulders?|strapless|off[- ]the[- ]shoulder)\b/,
  arms: /\b(bare arms?|sleeveless|short sleeves|(roll|push)(ed|ing)? (up )?(the |your )?(shirt )?(sleeves?|cuffs?))\b/,
  knees: /\b(bare (knees?|legs?)|mini ?skirts?|above the knee)\b/,
  legs: /\b(bare legs?|mini ?skirts?|above the knee)\b/,
};
export const undoesCover = (prose: string, part: BodyPart): boolean => BARES[part].test(prose.toLowerCase());

// =============================================================================
// Reading text
// =============================================================================

const ONE = "(?:(?:my|the|both) )?(?:bare )?(?:shoulders?|arms?|knees?|legs?|hair|head)";
/** "My arms, shoulders and knees": what is said of the first is said of them all. */
const PARTS = `${ONE}(?:(?:,? (?:and|or|nor|&) |, ?)${ONE})*\\b`;
const NO = "(?:no|not|never|without|avoid(?:ing)?|nothing(?: with)?|hate|(?:don't|do not|won't|can't)(?: (?:like|want|show|wear|do))?)";
const WISHES: RegExp[] = [
  new RegExp(`\\b(?:keep(?:s|ing)? )?cover(?:s|ed|ing)?(?: up)? (${PARTS})`, "g"),
  new RegExp(`\\b(?:keep(?:s|ing)? )?(${PARTS})(?: (?:are|is|be|to be|must be|should be|stay|stays|always|kept|fully))* covered(?: up)?\\b`, "g"),
];
/** Refusals of bareness. Only the words after "no" are taken, so the rest of a list ("no bare arms, leather") still reads as one. */
const REFUSALS: [RegExp, (said: string) => string][] = [
  [new RegExp(`\\b${NO} (?:any )?(?:showing )?(bare ${PARTS})`, "g"), (said) => said],
  [new RegExp(`\\b${NO} (?:show|showing) (${PARTS})`, "g"), (said) => said],
  [new RegExp(`\\b${NO} (?:any )?((?:sleeveless|short[- ]sleeved?)(?: (?:tops?|dress(?:es)?|shirts?|clothes|things?))?|short sleeves)\\b`, "g"), () => "arms"],
  [new RegExp(`\\b${NO} (?:any )?(strapless(?: (?:tops?|dress(?:es)?|gowns?))?)\\b`, "g"), () => "shoulders"],
  [new RegExp(`\\b${NO} (?:any )?(above (?:the|my) knees?)\\b`, "g"), () => "knees"],
];
const PHRASES: [RegExp, string][] = [
  [/\b(?:(?:only|always) )?(?:wear )?long[- ]sleeves(?: only| always| please)?\b/g, "arms"],
  [/\b(?:hems? |skirts? |dress(?:es)? )?(?:below|past) (?:the|my) knees?\b/g, "knees"],
];
const NEGATED = /\b(?:don't|do not|doesn't|never|not|no|needn't)(?: (?:need|have|want|like|mind|required|supposed|wear|like))*(?: to)?(?: (?:keep|be|wear))? ?$/;

/** Stands where words were read, until the text is split into items. */
const READ = "\u0001";
const partsIn = (said: string): BodyPart[] => BODY_PARTS.filter((p) => new RegExp(`\\b${p.replace(/s$/, "")}s?\\b`).test(said));

export interface CoverReading {
  parts: BodyPart[];
  /** The text without the words that were read, so they aren't read again as clothing. */
  rest: string;
  /** The rest as a list's separate items: `beside` shared their words with the wish ("please"), `others` stand alone ("red"). */
  beside: string[];
  others: string[];
  /** What was asked for and can't be done, in plain words. */
  unread: string[];
}

/** What a text asks to keep covered. "I don't need to cover my arms" asks nothing. */
export function readCover(text: string): CoverReading {
  const parts = new Set<BodyPart>();
  const unread = new Set<string>();
  let rest = text.toLowerCase().replace(/\u2019/g, "'").replace(/[^\S\n]+/g, " ");
  const take = (said: string) => {
    partsIn(said).forEach((p) => parts.add(p));
    if (/\b(hair|head)\b/.test(said)) unread.add("cover my hair");
  };
  for (const [pattern, meaning] of REFUSALS) {
    rest = rest.replace(pattern, (all: string, said: string) => {
      take(meaning(said));
      return all.slice(0, all.length - said.length) + READ;
    });
  }
  const wish = (pattern: RegExp, meaning?: string) => {
    rest = rest.replace(pattern, (all: string, ...args: unknown[]) => {
      const offset = args.find((a): a is number => typeof a === "number")!;
      const whole = args[args.indexOf(offset) + 1] as string;
      if (NEGATED.test(whole.slice(0, offset))) return all;
      take(meaning ?? (args[0] as string));
      return ` ${READ} `;
    });
  };
  for (const p of WISHES) wish(p);
  for (const [p, part] of PHRASES) wish(p, part);
  const items = rest.split(/[,;&+\n.]|\b(?:and|or|nor)\b/);
  const plain = (s: string) => s.replaceAll(READ, "").trim();
  return {
    parts: BODY_PARTS.filter((p) => parts.has(p)),
    rest: plain(rest),
    beside: items.filter((x) => x.includes(READ)).map(plain),
    others: items.filter((x) => !x.includes(READ)).map(plain),
    unread: [...unread],
  };
}
