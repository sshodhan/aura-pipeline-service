/**
 * Outfit Validator (Phase 3)
 *
 * Deterministic, structural checks on three outfit drafts. Each outfit must
 * be complete and wearable for the context: the right garments for the
 * weather on the garment that handles it, nothing too casual for a strict
 * occasion, no avoided colors, names a consumer can display. The three
 * outfits must also differ in at least two core garments, the same rule the
 * consumer's Aisle gate applies (docs/CONSUMER_INTEGRATION_CONTRACT.md §A6).
 *
 * Keyword checks are heuristics: passing them shows each requirement is met
 * in words, not that the outfit is good. Quality is Phase 4.
 *
 * A style the person asked for is shown even when it can't handle the weather
 * (BUG-20261128-d915): weather gaps on such an outfit are returned as
 * `advisories`, not issues, and weather-ready alternatives follow it
 * (src/engine/weather-alternatives.ts). Every other check stays hard.
 */

import { GARMENT_PATTERNS as P, dressLevel, garmentText, gripsSnow, knitAtBlackTie, protectsAgainst, tooCasualFor, trainsInShoes, vocabularyOption, type GarmentIndex } from "./garments";
import { excludedBy, exclusionsOf, namedBy } from "./exclusions";
import { escapeRegex } from "./palette";
import { knownAboutPerson, personClaimIn } from "./person-claims";
import { garmentShowing } from "./traits";
import { HOLLOW, MINOR_UNSAFE, TREND_CLAIM, makesLocalClaim, words } from "./validate";
import { MAX_GARMENTS, MIN_GARMENTS, outfitDraftSchema, type GarmentDraft, type OutfitDraft, type OutfitIssue, type OutfitValidation } from "./outfit-types";
import { ROLES, type ConceptRole, type ConstraintCode, type InterpretedContext, type StyleConcept } from "./types";

export interface OutfitValidationInput {
  interpreted: InterpretedContext;
  concepts: StyleConcept[];
  providedEvidenceIds: string[];
  hasRegionalEvidence: boolean;
  hasContemporaryEvidence: boolean;
  /** The garment vocabulary, so vocabulary garments are judged by their tags; without it, by wording only. */
  garments?: GarmentIndex;
}

/** Constraints about the weather; on a requested style, these become advice rather than failures. */
export const WEATHER_CONSTRAINTS: ReadonlySet<ConstraintCode> = new Set<ConstraintCode>([
  "rain_protection",
  "snow_protection",
  "insulation",
  "wind_protection",
  "warm_layer",
  "light_layer",
  "breathable",
  "sun_protection",
]);

export const isWeatherIssue = (i: OutfitIssue) => i.code === "missing_outer_layer" || (i.code === "missing_constraint" && i.constraint !== undefined && WEATHER_CONSTRAINTS.has(i.constraint));

/**
 * Whether `after`'s weather advisories are among `before`'s, counted by identity (role, code, constraint,
 * category): a revision may remove weather gaps, never trade one for another. Counting alone is not
 * enough: dropping an inadequate coat swaps its protection gaps for a single missing_outer_layer.
 * Compose and curation both use it (BUG-20261128-abfb).
 */
export function weatherGapsWithin(after: OutfitValidation, before: OutfitValidation): boolean {
  const key = (i: OutfitIssue) => [i.role ?? "", i.code, i.constraint ?? "", i.category ?? ""].join("|");
  const left = new Map<string, number>();
  for (const i of before.advisories) left.set(key(i), (left.get(key(i)) ?? 0) + 1);
  for (const i of after.advisories) {
    const n = left.get(key(i)) ?? 0;
    if (n === 0) return false;
    left.set(key(i), n - 1);
  }
  return true;
}

/** Whether a limit rules out every boot, whatever it is made of. */
const SNOW_BOOTS = { category: "footwear", type: "boots", material: "rubber" };

/** The person stated this outfit's aesthetic: their request wins over the weather. */
const requested = (o: OutfitDraft, input: OutfitValidationInput) => input.interpreted.signals.preferredAesthetics.includes(o.aesthetic);

/** Core slots compared for distinctness. A dress fills the top slot. */
const CORE_SLOTS = ["top", "bottom", "outerwear", "footwear"] as const;
export const MIN_DIFFERING_CORE_SLOTS = 2;

const slotType = (o: OutfitDraft, slot: (typeof CORE_SLOTS)[number]) => {
  const pick = (g: GarmentDraft) =>
    slot === "top" ? g.category === "dress" || (g.category === "top" && g.layer !== "mid") : g.category === slot && (slot !== "outerwear" || g.layer === "outer");
  return o.garments
    .filter(pick)
    .map((g) => g.type.toLowerCase().trim())
    .sort()
    .join(" + ");
};

export function differingCoreSlots(a: OutfitDraft, b: OutfitDraft): number {
  return CORE_SLOTS.filter((slot) => slotType(a, slot) !== slotType(b, slot)).length;
}

const outfitText = (o: OutfitDraft) =>
  [o.title, o.layering, o.proportionStrategy, o.colorStrategy, o.textureStrategy, o.stylingRationale, o.weatherNotes, o.proTip, ...o.garments.flatMap((g) => [g.name, g.type, g.material, g.fit, g.silhouette, g.details ?? "", g.why])]
    .join("\n")
    .toLowerCase();

/** The outfit's own prose; each garment's is read with the garment. */
const PROSE_FIELDS = ["title", "layering", "proportionStrategy", "colorStrategy", "textureStrategy", "stylingRationale", "weatherNotes", "proTip"] as const;

/**
 * Fields that say something about the person the request doesn't (person-claims.ts). A leaning may be cited by the
 * garment that shows it, or by the outfit's prose when any garment does: `tasteApplied`'s own test.
 */
function personClaims(o: OutfitDraft, s: InterpretedContext["signals"]): OutfitIssue[] {
  const known = knownAboutPerson(s);
  const shown = [...(s.taste?.confirmed ?? []), ...(s.taste?.tentative ?? [])].map((l) => ({ l, g: garmentShowing(o.garments, l) })).filter((x) => x.g);
  const issue = (field: OutfitIssue["field"], where: string, category?: GarmentDraft["category"]): OutfitIssue =>
    ({ code: "unsupported_claim", role: o.role, field, category, message: `${where} says something about the person that the request doesn't` });
  return [
    ...PROSE_FIELDS.filter((f) => personClaimIn(o[f], known, shown.map((x) => x.l))).map((f) => issue(f, f)),
    ...o.garments
      .filter((g) => personClaimIn([g.name, g.type, g.material, g.fit, g.silhouette, g.details ?? "", g.why].join("\n"), known, shown.filter((x) => x.g === g).map((x) => x.l)))
      .map((g) => issue("why", `the ${g.category}`, g.category)),
  ];
}

export function genericWhyReason(why: string): string | null {
  const w = words(why);
  if (w.length < 5) return "fewer than 5 words";
  if (w.filter((x) => HOLLOW.has(x)).length / w.length > 0.2) return "relies on generic praise words";
  return null;
}

export function validateOutfits(drafts: OutfitDraft[], input: OutfitValidationInput): OutfitValidation {
  const issues: OutfitIssue[] = [];
  const advisories: OutfitIssue[] = [];
  const add = (issue: OutfitIssue) => issues.push(issue);

  for (const role of ROLES) {
    const count = drafts.filter((d) => d.role === role).length;
    if (count !== 1) add({ code: "outfit_coverage", role, message: `expected one ${role} outfit, found ${count}` });
  }

  for (const o of drafts) {
    for (const issue of outfitIssues(o, input)) (requested(o, input) && isWeatherIssue(issue) ? advisories : issues).push(issue);
  }

  // Distinctness across the collection.
  const differing: OutfitValidation["differingCoreSlots"] = [];
  const byRole = (r: ConceptRole) => drafts.find((d) => d.role === r);
  for (const [a, b] of [["best_bet", "adjacent"], ["best_bet", "exploration"], ["adjacent", "exploration"]] as [ConceptRole, ConceptRole][]) {
    const oa = byRole(a);
    const ob = byRole(b);
    if (!oa || !ob) continue;
    const slots = differingCoreSlots(oa, ob);
    differing.push({ a, b, slots });
    if (slots < MIN_DIFFERING_CORE_SLOTS) add({ code: "not_distinct_garments", role: b, message: `${a} and ${b} differ in only ${slots} core garment(s)` });
  }

  return { passed: issues.length === 0, issues, advisories, differingCoreSlots: differing };
}

/**
 * Every check on one outfit on its own (no collection checks, no advice): what a
 * weather alternative must pass. Its concept must be in `input.concepts`.
 */
export function outfitIssues(o: OutfitDraft, input: OutfitValidationInput): OutfitIssue[] {
  const issues: OutfitIssue[] = [];
  const s = input.interpreted.signals;
  const codes = new Set(input.interpreted.constraints.map((c) => c.code));
  const provided = new Set(input.providedEvidenceIds);
  const exclusions = exclusionsOf(s);
  const add = (issue: OutfitIssue) => issues.push(issue);
  const protects = (gs: GarmentDraft[], need: Parameters<typeof protectsAgainst>[1]) => gs.some((g) => protectsAgainst(g, need, input.garments));

  // The published contract: lengths, enums and required fields (template output is not parsed anywhere else).
  const parsed = outfitDraftSchema.safeParse(o);
  if (!parsed.success) {
    for (const i of parsed.error.issues.slice(0, 3)) add({ code: "outfit_schema", role: o.role, message: `${i.path.join(".")}: ${i.message}` });
  }

  {
    const role = o.role;
    const concept = input.concepts.find((c) => c.role === role);
    if (concept && o.aesthetic !== concept.aesthetic) {
      add({ code: "aesthetic_mismatch", role, field: "aesthetic", message: `${role} outfit should be ${concept.aesthetic}, got ${o.aesthetic}` });
    }

    const by = (cat: GarmentDraft["category"]) => o.garments.filter((g) => g.category === cat);
    const outers = by("outerwear").filter((g) => g.layer === "outer");
    const footwear = by("footwear");
    const accessories = by("accessory");
    const hasDress = by("dress").length > 0;
    const baseTops = by("top").filter((g) => g.layer !== "mid");

    // Completeness.
    if (footwear.length !== 1) add({ code: "incomplete_outfit", role, category: "footwear", message: `needs exactly one pair of footwear, found ${footwear.length}` });
    if (!hasDress && (baseTops.length === 0 || by("bottom").length === 0)) {
      add({ code: "incomplete_outfit", role, message: "needs a dress, or a top and a bottom" });
    }
    if (o.garments.length < MIN_GARMENTS || o.garments.length > MAX_GARMENTS) {
      add({ code: "incomplete_outfit", role, field: "garments", message: `has ${o.garments.length} garments (${MIN_GARMENTS}–${MAX_GARMENTS})` });
    }

    // Weather, on the garment that handles it (one definition of protection: src/engine/garments.ts).
    const footText = footwear.map(garmentText).join(" ");
    const needsOuter = codes.has("rain_protection") || codes.has("snow_protection") || codes.has("insulation") || codes.has("wind_protection");
    if (needsOuter && outers.length === 0) add({ code: "missing_outer_layer", role, category: "outerwear", message: "the weather calls for an outer layer" });
    const missing = (constraint: OutfitIssue["constraint"], category: GarmentDraft["category"] | undefined, message: string) =>
      add({ code: "missing_constraint", role, constraint, category, message });
    if (outers.length > 0 || !needsOuter) {
      if ((codes.has("rain_protection") || codes.has("snow_protection")) && !protects(outers, "rain")) missing("rain_protection", "outerwear", "outer layer is not water-resistant");
      if ((codes.has("insulation") || codes.has("snow_protection")) && !protects(outers, "cold")) missing("insulation", "outerwear", "outer layer is not insulating");
      if (codes.has("wind_protection") && !protects(outers, "wind")) missing("wind_protection", "outerwear", "outer layer is not wind-resistant");
    }
    if (codes.has("rain_protection") && !protects(footwear, "rain")) missing("rain_protection", "footwear", "footwear is not suited to rain");
    if (codes.has("snow_protection") && !footwear.some((g) => gripsSnow(g, s, input.garments))) missing("snow_protection", "footwear", exclusions.some((x) => x.test(SNOW_BOOTS)) ? "snow needs boots, which the request rules out" : trainsInShoes(s) ? "snow needs water-resistant trail running shoes or boots" : "snow needs boots");
    if ((codes.has("warm_layer") || codes.has("light_layer")) && !o.garments.some((g) => g.layer === "mid" || g.layer === "outer")) {
      missing(codes.has("warm_layer") ? "warm_layer" : "light_layer", undefined, "needs a removable mid or outer layer");
    }
    if (codes.has("breathable")) {
      const heavy = o.garments.filter((g) => g.category !== "footwear" && g.category !== "accessory" && P.heavy.test(garmentText(g)));
      for (const g of heavy) missing("breathable", g.category, `${g.type} is too heavy for the heat`);
      if (![...baseTops, ...by("dress"), ...by("bottom")].some((g) => P.breathable.test(garmentText(g)))) missing("breathable", "top", "no breathable fabric next to the skin");
    }
    if (codes.has("sun_protection") && !protects(accessories, "sun")) missing("sun_protection", "accessory", "needs a hat or sunglasses for the sun");
    if (codes.has("performance")) {
      if (!P.athleticFootwear.test(footText)) missing("performance", "footwear", "needs running or trail footwear");
      if (![...by("top"), ...by("bottom")].some((g) => P.technical.test(garmentText(g)))) missing("performance", "top", "needs technical fabrics");
    }

    // Occasion.
    const level = dressLevel(s);
    if (level !== null) {
      for (const g of o.garments) {
        if (tooCasualFor(level, g)) {
          add({ code: "occasion_mismatch", role, category: g.category, message: `${g.type} is too casual for the occasion` });
        }
      }
    }

    for (const g of o.garments.filter((x) => knitAtBlackTie(x, s))) {
      add({ code: "occasion_mismatch", role, category: g.category, message: `${g.type} is daytime knitwear, and the plan calls for eveningwear` });
    }

    // Colors and names.
    for (const g of o.garments) {
      for (const color of s.avoidedColors) {
        const pattern = new RegExp(`\\b${escapeRegex(color)}\\b`, "i");
        if (pattern.test(`${g.color} ${g.name} ${g.details ?? ""}`)) add({ code: "avoided_color", role, category: g.category, constraint: "avoid_colors", message: `${g.type} uses avoided color "${color}"` });
      }
      if (!g.name.toLowerCase().includes(g.color.toLowerCase()) || g.name.includes(".") || g.name.length > 80) {
        add({ code: "name_format", role, category: g.category, field: "name", message: `name must contain its color, no period, at most 80 characters` });
      }
      const generic = genericWhyReason(g.why);
      if (generic) add({ code: "generic_why", role, category: g.category, field: "why", message: `${g.type}: ${generic}` });
    }
    for (const color of s.avoidedColors) {
      if (new RegExp(`\\b${escapeRegex(color)}\\b`, "i").test(o.colorStrategy)) add({ code: "avoided_color", role, field: "colorStrategy", constraint: "avoid_colors", message: `color strategy mentions avoided color "${color}"` });
    }

    // Garments and materials the person ruled out: never worn, and never suggested in the text.
    for (const g of o.garments) {
      // A vocabulary garment's sleeve and hem are its tags; anything else is read from its wording.
      const tags = input.garments && vocabularyOption(input.garments, g.type);
      const hit = excludedBy({ ...g, sleeve: tags?.sleeve, hem: tags?.hem }, exclusions) ?? namedBy(g.why, exclusions);
      if (hit) add({ code: "avoided_item", role, category: g.category, constraint: hit.constraint, message: `${g.type} uses or names something the person ruled out: ${hit.phrase}` });
    }
    for (const field of PROSE_FIELDS) {
      const hit = namedBy(o[field], exclusions);
      if (hit) add({ code: "avoided_item", role, field, constraint: hit.constraint, message: `${field} names something the person ruled out: ${hit.phrase}` });
    }

    // Requested fit.
    if (s.fit && ![...by("top"), ...by("bottom"), ...by("outerwear"), ...by("dress")].some((g) => g.fit.toLowerCase().includes(s.fit!))) {
      add({ code: "fit_not_honored", role, field: "fit", message: `no garment is cut to the requested fit` });
    }

    // Evidence and claims.
    for (const id of o.evidenceIds) {
      if (!provided.has(id)) add({ code: "evidence_not_provided", role, field: "evidenceIds", message: `${id} was not in the evidence provided` });
    }
    const all = outfitText(o);
    if (!input.hasContemporaryEvidence && TREND_CLAIM.test(all)) add({ code: "unsupported_claim", role, message: "makes a trend claim without contemporary evidence" });
    if (!input.hasRegionalEvidence && makesLocalClaim(all, s.city)) add({ code: "unsupported_claim", role, message: "makes a city or regional style claim without regional evidence" });
    personClaims(o, s).forEach(add);
    if (s.minor && MINOR_UNSAFE.test(all)) add({ code: "minor_safety", role, constraint: "minor_safe", message: "uses a garment or styling language unsuitable for a minor" });
  }
  return issues;
}
