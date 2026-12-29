/**
 * Outfit Writers (Phase 3)
 *
 * - TemplateOutfitWriter: deterministic, no model. Dresses each concept from
 *   its aesthetic's garment vocabulary (knowledge store, profile.garments),
 *   choosing for climate, formality and the weather each garment handles,
 *   with colors from the same palette logic as the concept template
 *   (src/engine/palette.ts). It makes no claim to editorial quality.
 * - ModelOutfitWriter: one model call per write through TextGenerationModel,
 *   with the request, the concepts and the evidence as data blocks
 *   (src/engine/outfit-prompt.ts). composeOutfits owns the budget.
 */

import { z } from "zod";

import type { RecommendationContext } from "../baseline/fixtures";
import type { TextGenerationModel } from "../pipeline/core/generate-outfits";
import type { GarmentOption, GarmentProtection } from "../knowledge/schema";
import type { KnowledgeHit, KnowledgeStore } from "../knowledge/store";
import { GARMENT_PATTERNS as P, breathesInHeat, climateDistance, dressLevel, garmentIndex, garmentText, isBaseTop, isSkirtOrDress, isSportsKitOutOfPlace, isSportsShoe, outOfPlaceAtWork, protectsAgainst, statesWoman, suitsEvening, templateUsable, trainsInShoes } from "./garments";
import { allowedForm, exclusionsOf, namedBy, type Exclusion } from "./exclusions";
import { CLIMATE_BANDS } from "../knowledge/schema";
import { readSituation, stated } from "./situation";
import { OCCASION_LABEL, capitalize, colorAvoided, composePalette, list } from "./palette";
import { aestheticDistance } from "./directions";
import { garmentConflict, isPassed, type TasteContext } from "./taste-signals";
import { pickSentence } from "./person-claims";
import type { TasteLeaning } from "./taste";
import { garmentAxisValue, garmentShowing, hasTrait, outfitAxisValue, type GarmentLike } from "./traits";
import { buildOutfitPrompt, parseOutfitResponse } from "./outfit-prompt";
import { classifyColor } from "./colors";
import { MIN_GARMENTS, garmentDraftSchema, outfitDraftSchema, type GarmentDraft, type OutfitDraft } from "./outfit-types";
import type { PlanCharacter } from "./plan-character";
import type { ConceptRole, InterpretedContext, StyleConcept, WriterAttempt } from "./types";

/** Steering for a template rewrite during curation (Phase 4); ignored by the model writer. */
export interface TemplateHint {
  /** Garment types to steer away from; the next-best options are used instead. */
  avoidTypes?: string[];
  /** Keep at most this many accent colors; the rest become palette neutrals. */
  maxAccents?: number;
  /** Use neutrals of one temperature only. */
  neutralTemperature?: "warm" | "cool";
  /**
   * Weather-ready rewrite of a requested style (src/engine/weather-alternatives.ts): where this
   * aesthetic's own garments cannot meet the weather, take the piece from another aesthetic's
   * vocabulary (closest aesthetic first) and keep the aesthetic's own garments everywhere else.
   */
  borrowWeatherPieces?: boolean;
}

/** Revision feedback: codes, roles and field or category names only. */
export interface FeedbackIssue {
  code: string;
  role?: ConceptRole;
  field?: string;
  category?: string;
  constraint?: string;
}

export interface OutfitWriteRequest {
  context: RecommendationContext;
  interpreted: InterpretedContext;
  concepts: StyleConcept[];
  evidence: KnowledgeHit[];
  store: KnowledgeStore;
  feedback?: FeedbackIssue[];
  templateHints?: Partial<Record<ConceptRole, TemplateHint>>;
}

export interface OutfitWriteResult {
  drafts: OutfitDraft[] | null;
  outcome: Exclude<WriterAttempt["outcome"], "validation_failed">;
  latencyMs: number;
  error?: string;
  usage?: WriterAttempt["usage"];
  prompt?: string;
}

export interface OutfitWriter {
  readonly mode: "template" | "model";
  readonly modelId: string | null;
  write(request: OutfitWriteRequest): Promise<OutfitWriteResult>;
}

// =============================================================================
// Template writer
// =============================================================================

/** The schema's maximum length for a text field (unwrapping optional fields). */
const maxLength = (field: z.ZodTypeAny): number => {
  const inner = field instanceof z.ZodOptional ? field.unwrap() : field;
  return (inner as z.ZodString).maxLength ?? Number.MAX_SAFE_INTEGER;
};

/** Cuts text to `max` characters at a word boundary, without trailing punctuation. */
function clamp(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:—-]+$/, "");
}

/** `base` plus `suffix` when both fit; otherwise `base` alone, clamped. */
const within = (base: string, suffix: string, max: number) => (base.length + suffix.length <= max ? base + suffix : clamp(base, max));

/**
 * Template text is built from concept text, which a model may have written up to its own schema's limits, so
 * every text field is held to the outfit schema's limits rather than trusted to fit.
 */
function fitToSchema(draft: OutfitDraft): OutfitDraft {
  const fit = <T extends Record<string, unknown>>(obj: T, shape: Record<string, z.ZodTypeAny>): T =>
    Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, typeof v === "string" && shape[k] ? clamp(v, maxLength(shape[k]!)) : v])) as T;
  return { ...fit(draft, outfitDraftSchema.shape), garments: draft.garments.map((g) => fit(g, garmentDraftSchema.shape)) };
}

type Slot = "top" | "mid" | "outer" | "bottom" | "footwear" | "accessory";

/**
 * Learned-taste weights in the template's garment score (a weather need is +3, a repeat across outfits is −5).
 * They only apply to a garment that suits the request on its own (`garmentConflict` is null).
 */
export const TASTE_LEANING_WEIGHT = 3;
export const TASTE_HINT_WEIGHT = 2;
/** Exploration's push to differ from the best bet on the one unknown axis it varies. */
export const TASTE_VARY_WEIGHT = 3;
/** Eveningwear's edge when the plan calls for it. It beats a repeat (−5) and a learned leaning, never a weather need. */
export const EVENING_WEIGHT = 9;

/** Carried across the three outfits of one write: the best bet's garments, for the exploration look to vary from. */
interface TasteState {
  bestGarments?: GarmentLike[];
}

const ROLE_NOTE: Record<ConceptRole, string> = {
  best_bet: "the most direct answer to the day",
  adjacent: "a different but approachable take",
  exploration: "a broader take within the same constraints",
};

/** Neutrals used for footwear, and for any slot when the whole palette is avoided. */
const FOOTWEAR_NEUTRALS = ["black", "brown", "tan", "white", "grey", "navy"];
const FALLBACK_NEUTRALS = ["charcoal", "olive", "burgundy", "taupe", "forest green", "rust", "ink blue"];
/** Evening clothes are dark with a white shirt, in the aesthetic's own dark when it has one. */
const EVENING_DARKS = ["black", "navy", "charcoal"];
const EVENING_SHIRTS = ["white", "ivory", "cream"];
/** From this expressiveness up, the jacket keeps the aesthetic's own color. */
const STATEMENT = 4;
/** Up to this expressiveness, cocktail trousers are dark too. */
const RESTRAINED = 2;
const SHAPE = /\b(wide-leg|wide|straight|cropped|longline|oversized|boxy|tapered|flared|slim|relaxed|belted|wrapped|loose|pleated|close)\b/;
const LIGHT_FABRIC = /\b(linen|voile|gauze|chiffon|raffia|mesh)\b/;

const PROTECTION_PHRASE: Record<GarmentProtection, string> = { rain: "rain", wind: "wind", cold: "cold", sun: "sun" };

interface Choice {
  slot: Slot;
  option: GarmentOption;
  color: string;
}

/** The vocabulary garments a request allows, each in the form that respects its limits. */
const allowedOf = (garments: GarmentOption[], exclusions: Exclusion[]) => garments.flatMap((g) => allowedForm(g, exclusions) ?? []);

/** Garments of every other aesthetic the request allows, with how far that aesthetic is from this one (0–1), for borrowing. */
function borrowable(store: KnowledgeStore, aesthetic: string, exclusions: Exclusion[], usable = templateUsable): { g: GarmentOption; distance: number }[] {
  const records = store.query({ types: ["aesthetic_reference"], includeExpired: true }).map((h) => h.evidence);
  const self = records.find((e) => e.aesthetics[0] === aesthetic);
  const profiled = (e: (typeof records)[number]) => ({ aesthetic: e.aesthetics[0]!, evidenceId: e.id, title: e.title, profile: e.profile!, silhouettes: e.silhouettes, materials: e.materials });
  return records
    .filter((e) => e !== self && e.profile)
    .flatMap((e) => {
      const distance = self?.profile ? aestheticDistance(profiled(self), profiled(e)) : 1;
      return allowedOf((e.profile!.garments ?? []).filter(usable), exclusions).map((g) => ({ g, distance }));
    });
}

/** Cut to follow the body: left out for someone who may be under 18. */
const CLOSE_CUT = /\b(slip|bias-cut)\b/;
const TIGHTS = "opaque tights";
const needsTights = (s: InterpretedContext["signals"]) => s.climate === "cold" || s.climate === "cool" || s.precipitation === "snow";
/** A jacket the plan asks for and the heat doesn't: it is carried, not worn outdoors. */
const carriesJacket = (s: InterpretedContext["signals"], mid: Choice | undefined) =>
  s.climate === "hot" && mid?.option.category === "outerwear" && !mid.option.evening;
const isBag = (g: GarmentOption) => g.category === "accessory" && /\b(handbag|clutch)\b/.test(g.type);
/** Festive prints, left out for a funeral. */
const FESTIVE = /\b(floral|printed|jacquard|tiered)\b/;

/**
 * The skirts and dresses that suit this request in this aesthetic. Empty unless the wearer says she is a woman, and
 * for plans where one would be a guess (exercise, a plan nobody recognized). Unlike other garments they never stretch to the next climate or formality, and one she has passed on is left out.
 */
function skirtsFor(aesthetic: string, request: OutfitWriteRequest): GarmentOption[] {
  const { interpreted, store } = request;
  const s = interpreted.signals;
  if (!statesWoman(s.genderExpression) || s.occasionKind === "athletic" || s.occasionKind === "unrecognized") return [];
  const exclusions = exclusionsOf(s);
  // The cold-weather advice for a bare leg is tights, so without them there is no skirt look.
  if (needsTights(s) && namedBy(TIGHTS, exclusions)) return [];
  // In snow it takes boots too.
  if (s.precipitation === "snow" && !allowedOf([...garmentIndex(store).values()], exclusions).some((g) => g.category === "footwear" && P.snowFootwear.test(g.type))) return [];
  const funeral = readSituation(request.context.occasion).event?.includes("funeral") ?? false;
  // A dress needs a third piece, and only a bag is there whatever the weather. Without one, a skirt and top still work.
  const bagAllowed = allowedOf([...garmentIndex(store).values()].filter(isBag), exclusions).some((g) => suitsEvening(g, s));
  const suits = (g: GarmentOption) =>
    (g.category !== "dress" || bagAllowed) &&
    climateDistance(g, s.climate) === 0 &&
    suitsEvening(g, s) &&
    (s.evening !== "black_tie" || g.evening !== undefined) &&
    g.formality[0] <= s.formalityBand[1] &&
    g.formality[1] >= s.formalityBand[0] &&
    !(funeral && FESTIVE.test(g.type)) &&
    !(s.minor && CLOSE_CUT.test(g.type)) &&
    !(s.taste && isPassed(g, s.taste.passes));
  const record = store.query({ types: ["aesthetic_reference"], aesthetics: [aesthetic], includeExpired: true })[0]?.evidence;
  const own = allowedOf((record?.profile?.garments ?? []).filter(isSkirtOrDress), exclusions).filter(suits);
  if (!s.evening || own.some((g) => g.evening)) return own;
  // Few styles have a gown, so an evening look takes the closest style's, as the other evening pieces do.
  const gowns = borrowable(store, aesthetic, exclusions, isSkirtOrDress).filter((b) => b.g.evening && suits(b.g));
  const nearest = Math.min(...gowns.map((b) => b.distance));
  return [...own, ...gowns.filter((b) => b.distance === nearest).map((b) => b.g)];
}

/** Plans a woman is most expected to wear one to, so the first look has it: an evening date, a party, a wedding, prom and other eveningwear. */
const OPENS_ON_SKIRT: ReadonlySet<PlanCharacter> = new Set<PlanCharacter>(["romance", "party"]);
function skirtLeads(request: OutfitWriteRequest): boolean {
  const s = request.interpreted.signals;
  if (s.evening || (s.character && OPENS_ON_SKIRT.has(s.character)) || (s.occasionKind === "date" && s.character === "drinks")) return true;
  // An anniversary dinner is read as a dinner, and it is one for two.
  const occasion = request.context.occasion.toLowerCase();
  if ((s.occasionKind === "date" || s.occasionKind === "dinner") && stated(occasion, /\banniversary\b/)) return true;
  return readSituation(occasion).event?.includes("wedding") ?? false;
}

/**
 * Which of the three looks wears a skirt or a dress: at most one. It is the best bet for the plans above (the owner's
 * decision of 2026-12-29) and never for any other, so an ordinary day still opens on a look for someone who doesn't
 * wear them. It reads the request and nothing the looks before it chose, so writing the same concepts again
 * (curate.ts) gives it to the same look. A single concept, as the weather alternatives write, gets none: it can't
 * see whether another look has one.
 */
export function skirtLookRole(request: OutfitWriteRequest): ConceptRole | null {
  if (request.concepts.length < 2) return null;
  const roles: ConceptRole[] = [...(skirtLeads(request) ? ["best_bet" as const] : []), "adjacent", "exploration"];
  return roles.find((role) => request.concepts.some((c) => c.role === role && skirtsFor(c.aesthetic, request).length > 0)) ?? null;
}

export class TemplateOutfitWriter implements OutfitWriter {
  readonly mode = "template" as const;
  readonly modelId = null;

  async write(request: OutfitWriteRequest): Promise<OutfitWriteResult> {
    const startedAt = Date.now();
    const used = new Map<string, Set<string>>(); // category → garment types used by earlier outfits
    const taste: TasteState = {};
    const skirtRole = skirtLookRole(request);
    const drafts = request.concepts.map((c) => {
      const draft = fitToSchema(this.outfit(c, request, used, taste, c.role === skirtRole ? skirtsFor(c.aesthetic, request) : []));
      if (c.role === "best_bet") taste.bestGarments = draft.garments;
      return draft;
    });
    return { drafts, outcome: "ok", latencyMs: Date.now() - startedAt };
  }

  private outfit(concept: StyleConcept, request: OutfitWriteRequest, used: Map<string, Set<string>>, taste: TasteState, skirts: GarmentOption[]): OutfitDraft {
    const { interpreted, store } = request;
    const s = interpreted.signals;
    const codes = new Set(interpreted.constraints.map((c) => c.code));
    const record = store.query({ types: ["aesthetic_reference"], aesthetics: [concept.aesthetic], includeExpired: true })[0]!.evidence;
    const profile = record.profile!;
    // What the person ruled out never enters the choice, so no score or weather need can bring it back.
    const exclusions = exclusionsOf(s);
    // A skirt look may take the flats made to go with one, too.
    const usable = skirts.length > 0 ? (g: GarmentOption) => templateUsable(g) || /\bballet flats\b/.test(g.type) : templateUsable;
    const vocabulary = (profile.garments ?? []).filter(usable);
    const options = allowedOf(vocabulary, exclusions);
    const hint = request.templateHints?.[concept.role];
    // A requested style is dressed even in weather it does not claim (BUG-20261128-d915): when every
    // climate it claims is two or more bands away, its own garments are allowed, nearest climate first.
    const band = (c: string) => CLIMATE_BANDS.indexOf(c as (typeof CLIMATE_BANDS)[number]);
    const reach = Math.min(...profile.climates.map((c) => Math.abs(band(c) - band(s.climate))));
    const relaxClimate = s.preferredAesthetics.includes(concept.aesthetic) && reach > 1;

    const rain = codes.has("rain_protection") || codes.has("snow_protection");
    const cold = codes.has("insulation") || codes.has("snow_protection");
    const needOuter = rain || cold || codes.has("wind_protection") || codes.has("warm_layer");
    const outerNeeds: GarmentProtection[] = [...(rain ? ["rain" as const] : []), ...(cold ? ["cold" as const] : []), ...(codes.has("wind_protection") ? ["wind" as const] : [])];

    // Learned taste (Phase 5, taste loop S2) only reorders garments that already qualify and that suit the request on
    // their own. Confirmed leanings steer the best bet; tentative hints and the one varied unknown axis steer
    // exploration; adjacent keeps its lifestyle direction. Passes are handled after the pick (avoidPasses below).
    const learned = s.taste;
    const tasteCtx: TasteContext = { signals: s, codes };
    const varyFrom = concept.role === "exploration" && learned?.varyAxis && taste.bestGarments ? outfitAxisValue(taste.bestGarments, learned.varyAxis) : null;
    const tasteBias = (g: GarmentOption): number => {
      if (!learned || garmentConflict(g, tasteCtx) !== null) return 0;
      let v = 0;
      if (concept.role === "best_bet") for (const l of learned.confirmed) if (hasTrait(g, l.axis, l.value)) v += TASTE_LEANING_WEIGHT;
      if (concept.role === "exploration") {
        for (const l of learned.tentative) if (hasTrait(g, l.axis, l.value)) v += TASTE_HINT_WEIGHT;
        const mine = varyFrom !== null ? garmentAxisValue(g, learned.varyAxis!) : null;
        if (mine !== null && mine !== varyFrom) v += TASTE_VARY_WEIGHT;
      }
      return v;
    };
    const [lo, hi] = s.formalityBand;
    const level = dressLevel(s);
    const worn = (g: GarmentOption) => used.get(g.category)?.has(g.type) ?? false;
    const score = (g: GarmentOption, needs: GarmentProtection[], relax = relaxClimate): number | null => {
      if (!suitsEvening(g, s)) return null;
      const cd = climateDistance(g, s.climate);
      if (cd > 1 && !relax) return null;
      if (isSportsKitOutOfPlace(g, s.targetFormality)) return null;
      const overlaps = g.formality[0] <= hi && g.formality[1] >= lo;
      const gap = overlaps ? 0 : g.formality[1] < lo ? lo - g.formality[1] : g.formality[0] - hi;
      if (gap > (s.strictFormality ? 0 : 1)) return null;
      const t = `${g.type} ${g.material}`;
      let v = (cd === 0 ? 4 : 1 - 2 * (cd - 1)) + (overlaps ? 2 : 0) + (g.formality[0] <= s.targetFormality && s.targetFormality <= g.formality[1] ? 2 : 0);
      for (const n of needs) if (protectsAgainst(g, n)) v += 3;
      if (codes.has("performance")) v += (P.technical.test(t) || P.athleticFootwear.test(t) ? 4 : -2) - (P.heavy.test(t) ? 6 : 0);
      if ((s.climate === "warm" || s.climate === "hot") && g.category !== "footwear" && g.category !== "accessory" && P.heavy.test(t)) v -= 6;
      if (s.climate === "cold" && LIGHT_FABRIC.test(t)) v -= 3;
      // At a wedding a dressy everyday piece beats the same evening piece twice; black tie has no such stand-in.
      if (g.evening && !(s.evening === "cocktail" && worn(g))) v += EVENING_WEIGHT;
      // Over a dinner jacket goes a coat, not an overshirt or a field jacket.
      if (s.evening && g.layer === "outer" && !/\b(coat|overcoat|trench)\b/.test(g.type)) v -= EVENING_WEIGHT;
      // Track pants and a tee will do at the gym; a run is dressed in running clothes.
      if (s.exercise === "run" && !s.minor && g.category !== "footwear" && /\brunning\b/.test(g.type)) v += 2;
      if (outOfPlaceAtWork(g, s)) v -= 8;
      if (worn(g)) v -= 5;
      if (hint?.avoidTypes?.includes(g.type)) v -= 8;
      return v + tasteBias(g);
    };
    // Weather needs are a hard filter whenever some garment meets them all; otherwise the closest scores best.
    const pick = (pool: GarmentOption[], pred: (g: GarmentOption) => boolean, needs: GarmentProtection[], relax: boolean, bias = (_g: GarmentOption) => 0) => {
      const eligible = pool.filter((g) => pred(g) && score(g, needs, relax) !== null);
      const meeting = eligible.filter((g) => needs.every((n) => protectsAgainst(g, n)));
      let top: { g: GarmentOption; v: number } | null = null;
      for (const g of meeting.length > 0 ? meeting : eligible) {
        const v = score(g, needs, relax)! + bias(g);
        if (!top || v > top.v) top = { g, v };
      }
      return top?.g ?? null;
    };
    // What the weather asks of a piece: its protections, and nothing heavy (and something breathable) in the heat.
    const meetsWeather = (g: GarmentOption | null, needs: GarmentProtection[]) => {
      if (!g || !needs.every((n) => protectsAgainst(g, n)) || climateDistance(g, s.climate) > 1) return false;
      return !codes.has("breathable") || breathesInHeat(g);
    };
    const chooseForWeather = (pred: (g: GarmentOption) => boolean, needs: GarmentProtection[]): GarmentOption | null => {
      const own = pick(options, pred, needs, relaxClimate);
      if (s.evening && (!own?.evening || worn(own))) {
        // A style without its own eveningwear for this slot takes the closest style's, and so does one whose only
        // piece an earlier look already wears: limits can leave a slot with one, and the three looks must differ.
        const pool = borrowable(store, concept.aesthetic, exclusions, usable).filter((b) => b.g.evening && !(worn(b.g) && (own?.evening || s.evening === "cocktail")) && meetsWeather(b.g, needs));
        const dressed = pick(pool.map((b) => b.g), pred, needs, false, (g) => -4 * (pool.find((b) => b.g === g)?.distance ?? 1));
        if (dressed) return dressed;
      }
      if (own && outOfPlaceAtWork(own, s)) {
        // A style whose only answer to the heat is sandals or a sun hat takes the closest style's shoes or sunglasses.
        const pool = borrowable(store, concept.aesthetic, exclusions, usable).filter((b) => !outOfPlaceAtWork(b.g, s) && meetsWeather(b.g, needs));
        const fit = pick(pool.map((b) => b.g), pred, needs, false, (g) => -4 * (pool.find((b) => b.g === g)?.distance ?? 1));
        if (fit) return fit;
      }
      if (meetsWeather(own, needs)) return own;
      // A limit that took this style's answer away is met from the closest style, for that piece only.
      const before = exclusions.length > 0 ? pick(vocabulary, pred, needs, relaxClimate) : null;
      const lost = before !== null && (own === null || meetsWeather(before, needs));
      const borrowPool = hint?.borrowWeatherPieces || lost ? borrowable(store, concept.aesthetic, exclusions, usable) : [];
      if (borrowPool.length === 0) return own;
      // Weather-ready: the closest aesthetic's piece that meets the weather (never relaxed).
      const closest = (g: GarmentOption) => -4 * (borrowPool.find((b) => b.g === g)?.distance ?? 1);
      const borrowed = pick(borrowPool.filter((b) => meetsWeather(b.g, needs)).map((b) => b.g), pred, needs, false, closest);
      return borrowed ?? own ?? (lost ? pick(borrowPool.map((b) => b.g), pred, needs, false, closest) : null);
    };
    // A pass is a soft avoid: a passed garment gives way to one that does the same job, from this aesthetic first and
    // then from the closest one. It stays when nothing else gives the protections it gives, because the weather wins.
    const avoidPasses = (g: GarmentOption | null, pred: (g: GarmentOption) => boolean, needs: GarmentProtection[]): GarmentOption | null => {
      if (!g || !learned || !isPassed(g, learned.passes)) return g;
      const standsIn = (x: GarmentOption) =>
        !isPassed(x, learned.passes) && garmentConflict(x, tasteCtx, "alternative") === null && needs.every((n) => protectsAgainst(x, n) || !protectsAgainst(g, n));
      const own = pick(options.filter(standsIn), pred, needs, false);
      if (own) return own;
      const pool = borrowable(store, concept.aesthetic, exclusions, usable).filter((b) => standsIn(b.g));
      return pick(pool.map((b) => b.g), pred, needs, false, (x) => -4 * (pool.find((b) => b.g === x)?.distance ?? 1)) ?? g;
    };
    const best = (pred: (g: GarmentOption) => boolean, needs: GarmentProtection[] = []) => avoidPasses(chooseForWeather(pred, needs), pred, needs);

    // An outfit needs a top, a bottom and footwear. When the limits leave none that suits the day, take the nearest
    // garment they do allow, and let the checks report what it misses. Skirts, which the template otherwise never
    // picks, count here: someone who rules out trousers has said so.
    const menswear = /\b(male|man|men|masculine)\b/i.test(s.genderExpression ?? "");
    const nearest = (pred: (g: GarmentOption) => boolean): GarmentOption | null => {
      if (exclusions.length === 0) return null;
      // Shorts on a cold run miss less than a wool skirt does.
      const outOfActivity = (g: GarmentOption) => codes.has("performance") && !(isFootwear(g) ? P.athleticFootwear : P.technical).test(garmentText(g));
      const misses = (g: GarmentOption) =>
        2 * climateDistance(g, s.climate) + Math.max(0, lo - g.formality[1], g.formality[0] - hi) + (outOfActivity(g) ? 20 : 0) + (templateUsable(g) ? 0 : menswear ? 10 : 1);
      return allowedOf([...garmentIndex(store).values()].filter((g) => pred(g) && suitsEvening(g, s)), exclusions).sort((a, b) => misses(a) - misses(b))[0] ?? null;
    };

    // Slots: base top, bottom and footwear always; layers and accessories as the weather asks.
    const picks: { slot: Slot; option: GarmentOption }[] = [];
    const take = (slot: Slot, g: GarmentOption | null) => g && picks.push({ slot, option: g });
    const isBottom = (g: GarmentOption) => g.category === "bottom";
    const isFootwear = (g: GarmentOption) => g.category === "footwear";
    // One look for a woman is built on a skirt or a dress. The dress takes the top slot and leaves the bottom empty.
    const skirt = skirts.length > 0 ? pick(skirts, () => true, [], false) : null;
    const dress = skirt?.category === "dress" ? skirt : null;
    const evening = dress?.evening !== undefined;
    // Over a dress goes something that opens at the front, and over an evening one no dinner jacket.
    const overDress = (g: GarmentOption) => !dress || (!g.evening && /\b(cardigan|blazer|jacket|overshirt)\b/.test(g.type));
    take("top", dress ?? best(isBaseTop) ?? nearest(isBaseTop));
    if ((s.climate === "cold" || s.climate === "cool") && !evening) take("mid", best((g) => g.layer === "mid" && (g.category === "top" || g.category === "outerwear") && overDress(g)));
    if (needOuter || (s.climate !== "warm" && s.climate !== "hot" && rain)) {
      take("outer", best((g) => g.category === "outerwear" && g.layer === "outer", outerNeeds));
    } else if (codes.has("light_layer") && evening) {
      take("outer", best((g) => g.category === "outerwear" && g.layer === "outer" && !P.heavy.test(`${g.type} ${g.material}`)));
    } else if (codes.has("light_layer")) {
      take("mid", best((g) => (g.layer === "mid" || g.layer === "outer") && (g.category === "top" || g.category === "outerwear") && !P.heavy.test(`${g.type} ${g.material}`)));
    } else if (rain) {
      take("outer", best((g) => g.category === "outerwear" && g.layer === "outer", ["rain"]));
    }
    // Formal and business occasions, and dressy codes, get a tailored layer even when the weather needs none.
    // An evening jacket is worn under a coat too.
    if (level !== null && !evening && !picks.some((p) => p.slot === "mid" || (p.slot === "outer" && !s.evening))) {
      const hot = s.climate === "warm" || s.climate === "hot";
      take("mid", best((g) => g.category === "outerwear" && g.layer === "mid" && overDress(g) && !(hot && P.heavy.test(`${g.type} ${g.material}`))));
    }
    if (!dress) take("bottom", skirt ?? best(isBottom) ?? nearest(isBottom));
    const footNeeds: GarmentProtection[] = [...(rain ? ["rain" as const] : []), ...(codes.has("snow_protection") ? ["cold" as const] : [])];
    const flats = evening && !rain ? best((g) => isFootwear(g) && /\bballet flats\b/.test(g.type)) : null;
    // Through snow to a run or a workout: shoes that can take it, and boots only when the limits leave no others.
    const runners = trainsInShoes(s) && codes.has("snow_protection") ? best((g) => isSportsShoe(g) && protectsAgainst(g, "rain"), ["rain"]) : null;
    take("footwear", flats ?? runners ?? best((g) => isFootwear(g) && (!codes.has("snow_protection") || P.snowFootwear.test(g.type)), footNeeds) ?? best(isFootwear, footNeeds) ?? nearest(isFootwear));
    if (codes.has("sun_protection")) take("accessory", best((g) => g.category === "accessory" && protectsAgainst(g, "sun"), ["sun"]));
    else if (cold) take("accessory", best((g) => g.category === "accessory" && protectsAgainst(g, "cold"), ["cold"]));
    // A dress and shoes alone are two pieces, so in warm weather a bag finishes the look.
    if (dress && picks.length < MIN_GARMENTS) take("accessory", best(isBag));

    for (const p of picks) {
      if (!used.has(p.option.category)) used.set(p.option.category, new Set());
      used.get(p.option.category)!.add(p.option.type);
    }

    // Colors: palette base minus avoided colors; a stated preference becomes the top's color.
    const palette = composePalette(profile, s);
    const notAvoided = (c: string) => !colorAvoided(c, s.avoidedColors);
    let base = palette.base.length > 0 ? palette.base : FALLBACK_NEUTRALS.filter(notAvoided);
    if (hint?.neutralTemperature) {
      const oneTemperature = base.filter((c) => classifyColor(c).role !== "neutral" || classifyColor(c).temperature === hint.neutralTemperature);
      if (oneTemperature.filter((c) => classifyColor(c).role === "neutral").length >= 2) base = oneTemperature;
    }
    const at = (i: number) => base[Math.min(i, base.length - 1)]!;
    const footwearColor = FOOTWEAR_NEUTRALS.find((c) => base.includes(c)) ?? FOOTWEAR_NEUTRALS.find(notAvoided) ?? at(0);
    const colorFor: Record<Slot, string> = {
      bottom: at(0),
      top: palette.accents[0] ?? at(1),
      mid: at(2),
      outer: base.length > 3 ? at(3) : at(2),
      footwear: footwearColor,
      accessory: palette.accents[1] ?? palette.accents[0] ?? at(base.length - 1),
    };
    const dark = EVENING_DARKS.find((c) => base.includes(c)) ?? EVENING_DARKS.find(notAvoided) ?? at(0);
    if (s.evening && (s.evening === "black_tie" || profile.expressiveness <= RESTRAINED)) colorFor.bottom = dark;
    if (s.evening === "black_tie") {
      // A stated color goes on the jacket, and the shirt stays white.
      colorFor.mid = palette.accents[0] ?? (profile.expressiveness >= STATEMENT ? at(2) : dark);
      colorFor.top = EVENING_SHIRTS.find(notAvoided) ?? at(1);
      colorFor.outer = dark;
    }
    if (s.evening) colorFor.footwear = EVENING_DARKS.find(notAvoided) ?? footwearColor;
    if (dress) {
      // A dress is most of the look, so it wears the palette's main color, or the dark an evening asks for, unless a color was asked for.
      colorFor.top = palette.accents[0] ?? (s.evening ? dark : at(0));
      if (evening) colorFor.outer = dark;
    }
    const choices: Choice[] = picks.map((p) => ({ ...p, color: colorFor[p.slot] }));
    if (hint?.maxAccents !== undefined) {
      // Keep at most maxAccents distinct accent colors (the accessory's first, then the top's); recolor the rest to neutrals.
      const neutrals = [...base, ...FALLBACK_NEUTRALS, ...FOOTWEAR_NEUTRALS].filter((c) => notAvoided(c) && classifyColor(c).role === "neutral");
      const priority: Slot[] = ["outer", "mid", "bottom", "footwear", "top", "accessory"];
      const isAccent = (c: Choice) => classifyColor(c.color).role === "accent";
      const kept = new Set<string>();
      for (const slot of [...priority].reverse()) {
        const c = choices.find((x) => x.slot === slot);
        if (c && isAccent(c) && kept.size < hint.maxAccents) kept.add(c.color.toLowerCase());
      }
      for (const slot of priority) {
        const c = choices.find((x) => x.slot === slot);
        if (c && isAccent(c) && !kept.has(c.color.toLowerCase()) && neutrals.length > 0) c.color = neutrals[priority.indexOf(slot) % neutrals.length]!;
      }
    }

    const drafted = choices.map((c) => this.garment(c, concept, request));
    const garments = concept.role === "best_bet" && learned ? this.citeTaste(drafted, learned.confirmed) : drafted;
    const find = (slot: Slot) => choices.find((c) => c.slot === slot);
    return {
      role: concept.role,
      aesthetic: concept.aesthetic,
      title: within(concept.title, ` for ${OCCASION_LABEL[s.occasionKind]}`, maxLength(outfitDraftSchema.shape.title)),
      garments,
      layering: this.layering(find, s),
      proportionStrategy: within(
        concept.proportionDirection,
        dress ? ` Here the ${dress.type} carries it.` : ` Here the ${find("bottom")?.option.type ?? "bottom"} and the ${find("top")?.option.type ?? "top"} carry it.`,
        maxLength(outfitDraftSchema.shape.proportionStrategy)
      ),
      colorStrategy: this.colorStrategy(find),
      textureStrategy: `${capitalize(list([...new Set(choices.map((c) => c.option.material))]))}: different surfaces keep a ${base.length > 0 ? "restrained" : "tonal"} palette from looking flat.`,
      stylingRationale:
        `${concept.title}, ${ROLE_NOTE[concept.role]} for ${OCCASION_LABEL[s.occasionKind]} at ${s.temperatureC}°C: ${dress ? `the ${dress.type}` : `the ${find("top")?.option.type ?? "top"} with ${find("bottom")?.option.type ?? "bottom"}`}` +
        (find("outer") ? ` under the ${find("outer")!.option.type}` : "") +
        `, finished with ${find("footwear")?.option.type ?? "footwear"}. ${concept.aestheticThesis.split(/(?<=\.)\s/)[0]}`,
      weatherNotes: this.weatherNotes(find, interpreted),
      proTip: this.proTip(find, interpreted),
      evidenceIds: this.evidence(concept, request, choices),
    };
  }

  private garment(c: Choice, concept: StyleConcept, request: OutfitWriteRequest): GarmentDraft {
    const s = request.interpreted.signals;
    const g = c.option;
    const fit = s.fit && (c.slot === "top" || c.slot === "bottom" || c.slot === "outer") ? s.fit : g.fit;
    return {
      category: g.category,
      layer: c.slot === "top" ? "base" : c.slot === "mid" ? "mid" : c.slot === "outer" ? "outer" : null,
      type: g.type,
      name: `${c.color} ${g.type}`,
      color: c.color,
      material: g.material,
      fit,
      silhouette: g.type.match(SHAPE)?.[0] ?? fit,
      why: this.why(c, concept, request),
    };
  }

  /**
   * Says which confirmed leaning a garment follows, one per garment. It reads the finished garments in the app's
   * slots, exactly as tasteApplied does: a mid layer under a coat, or a shape the stated fit replaced, is not one
   * the person will see, so it isn't credited.
   */
  private citeTaste(garments: GarmentDraft[], confirmed: TasteLeaning[]): GarmentDraft[] {
    const followed = new Map<GarmentDraft, TasteLeaning>();
    for (const l of confirmed) {
      const g = garmentShowing(garments, l);
      if (g && !followed.has(g)) followed.set(g, l);
    }
    return garments.map((g) => {
      const l = followed.get(g);
      return l ? { ...g, why: within(g.why, ` ${pickSentence(l)}`, maxLength(garmentDraftSchema.shape.why)) } : g;
    });
  }

  private why(c: Choice, concept: StyleConcept, request: OutfitWriteRequest): string {
    const s = request.interpreted.signals;
    const g = c.option;
    // For a vocabulary garment protectsAgainst() is its tags, so phrase them in their authored order.
    const protects = (g.protects ?? []).map((p) => PROTECTION_PHRASE[p]);
    // A rationale names only the protections today's weather needs (rubric-0.2 grounding: a protection the day
    // doesn't call for fits any other day just as well).
    const needed = (g.protects ?? [])
      .filter((p) => (p === "rain" ? s.precipitation !== "none" : p === "wind" ? s.windy : p === "cold" ? s.climate === "cold" || s.climate === "cool" : s.sunny))
      .map((p) => (p === "rain" && s.precipitation === "snow" ? "snow" : p === "cold" && s.climate === "cool" ? "chill" : PROTECTION_PHRASE[p]));
    const verb = /s$/.test(g.type) ? "set" : "sets";
    switch (c.slot) {
      case "top":
        if (g.category === "dress") return `The ${g.type} is the whole outfit in one piece, at the formality ${OCCASION_LABEL[s.occasionKind]} asks for.`;
        return `The ${g.type} is the base layer; ${g.material} stays ${s.climate === "hot" || s.climate === "warm" ? "breathable" : s.climate === "mild" ? "comfortable" : "warm"} at ${s.temperatureC}°C.`;
      case "mid":
        if (g.evening) return `The ${g.type} sets the formality for ${OCCASION_LABEL[s.occasionKind]}, so it stays on indoors.`;
        if (carriesJacket(s, c)) return `The ${g.type} is for indoors: at ${s.temperatureC}°C, carry it there and put it on when you arrive.`;
        return `The ${g.type} is the removable middle layer at ${s.temperatureC}°C: on outdoors, off indoors.`;
      case "outer":
        return needed.length > 0
          ? `The ${g.type} handles the ${list(needed)} while keeping the ${concept.title.toLowerCase()} line.`
          : `The ${g.type} adds the outer layer ${s.climate} weather at ${s.temperatureC}°C calls for.`;
      case "bottom":
        return `The ${g.type} ${verb} the ${g.fit} silhouette the ${concept.title.toLowerCase()} direction is built on, at the formality ${OCCASION_LABEL[s.occasionKind]} asks for.`;
      case "footwear":
        return `The ${g.type} set the register for ${OCCASION_LABEL[s.occasionKind]}${needed.includes("rain") ? " and cope with wet ground" : needed.includes("snow") ? " and grip in the snow" : ""}.`;
      case "accessory":
        if (protects.length === 0) return `The ${g.type} finishes the look for ${OCCASION_LABEL[s.occasionKind]} and holds the essentials.`;
        return protects.includes("sun") ? `The ${g.type} gives shade in the strong sun.` : `The ${g.type} adds warmth and carries the ${c.color} accent.`;
    }
  }

  private layering(find: (slot: Slot) => Choice | undefined, s: InterpretedContext["signals"]): string {
    const [top, mid, outer] = [find("top"), find("mid"), find("outer")];
    const order = [top && `base: ${top.option.type}`, mid && `middle: ${mid.option.type}`, outer && `outer: ${outer.option.type}`].filter(Boolean).join("; ");
    const off = carriesJacket(s, mid)
      ? `Carry the ${mid!.option.type} outdoors and put it on inside; the look works without it.`
      : mid?.option.evening
      ? `${outer ? `The ${outer.option.type} comes off indoors, and the` : "The"} ${mid.option.type} stays on.`
      : outer && mid
      ? `The ${outer.option.type} comes off indoors, and the ${mid.option.type} works on its own.`
      : mid
        ? `The ${mid.option.type} comes off when it warms up.`
        : outer
          ? `The ${outer.option.type} comes off indoors.`
          : "A single layer: nothing needs to come off.";
    return `${capitalize(order)}. ${off}`;
  }

  private colorStrategy(find: (slot: Slot) => Choice | undefined): string {
    const [top, bottom, outer, acc] = [find("top"), find("bottom"), find("outer"), find("accessory")];
    // Limits can leave a slot empty; the checks report it, so the text only has to stay readable.
    const main = (top?.option.category === "dress" ? `${capitalize(top.color)} ${top.option.type}` : `${bottom ? `${capitalize(bottom.color)} ${bottom.option.type}` : "Bottom"} with a ${top ? `${top.color} ${top.option.type}` : "top"}`) + (outer ? `, under a ${outer.color} ${outer.option.type}` : "");
    return `${main}; ${acc ? `${acc.color} on the ${acc.option.type} is the accent` : "footwear stays neutral so the palette reads as one family"}.`;
  }

  private weatherNotes(find: (slot: Slot) => Choice | undefined, interpreted: InterpretedContext): string {
    const s = interpreted.signals;
    const [top, mid, outer, bottom, foot, acc] = [find("top"), find("mid"), find("outer"), find("bottom"), find("footwear"), find("accessory")];
    const notes: string[] = [];
    for (const c of interpreted.constraints) {
      if (c.code === "rain_protection" && outer && foot) notes.push(`the ${outer.option.type} and ${foot.option.type} handle the rain`);
      if (c.code === "snow_protection" && outer && foot) notes.push(`the ${outer.option.type} and ${foot.option.type} handle the snow`);
      if (c.code === "insulation" && outer) notes.push(`the ${outer.option.type} insulates against the cold`);
      if (c.code === "wind_protection" && outer) notes.push(`the ${outer.option.type} blocks the wind`);
      if (c.code === "warm_layer" && (mid ?? outer)) notes.push(`the ${(mid ?? outer)!.option.type} adds warmth`);
      if (c.code === "light_layer" && (mid ?? outer)) notes.push(`the ${(mid ?? outer)!.option.type} covers the cooler part of the day`);
      if (c.code === "breathable" && top?.option.category === "dress") notes.push(`the ${top.option.type} stays breathable`);
      if (c.code === "breathable" && top && bottom) notes.push(`the ${top.option.type} and ${bottom.option.type} stay breathable`);
      if (c.code === "sun_protection" && acc) notes.push(`the ${acc.option.type} gives shade`);
      if (c.code === "performance" && foot) notes.push(`the ${foot.option.type} and technical layers are made for the activity`);
    }
    return notes.length > 0
      ? `${capitalize(notes.join("; "))} at ${s.temperatureC}°C.`
      : `At ${s.temperatureC}°C and ${s.precipitation === "none" ? "dry" : s.precipitation}, no special weather pieces are needed.`;
  }

  private proTip(find: (slot: Slot) => Choice | undefined, interpreted: InterpretedContext): string {
    const codes = new Set(interpreted.constraints.map((c) => c.code));
    const [top, mid, outer] = [find("top"), find("mid"), find("outer")];
    const topName = top?.option.type ?? "top";
    const dress = top?.option.category === "dress";
    if (needsTights(interpreted.signals) && !namedBy(TIGHTS, exclusionsOf(interpreted.signals)) && (dress || /\bskirt\b/.test(find("bottom")?.option.type ?? ""))) return `Wear ${TIGHTS} under the ${dress ? topName : find("bottom")!.option.type}; at ${interpreted.signals.temperatureC}°C they matter as much as the ${(outer ?? mid)?.option.type ?? "layers"}.`;
    if (codes.has("performance")) return `Start slightly cool: the ${(outer ?? mid ?? top)?.option.type ?? "top"} should feel a little light when you set off.`;
    if ((codes.has("rain_protection") || codes.has("snow_protection")) && outer) {
      return `Size the ${outer.option.type} to close over the ${(mid ?? top)?.option.type ?? "top"} without pulling at the shoulders.`;
    }
    if (codes.has("insulation") && outer) return `Layer thin to thick: the ${topName} first, then ${mid ? `the ${mid.option.type}, then ` : ""}the ${outer.option.type}.`;
    const bottom = find("bottom");
    if (mid?.option.evening && bottom) return `Press the ${bottom.option.type} and brush the ${mid.option.type} the day before; evening fabrics show every crease.`;
    if (codes.has("light_layer") && (mid ?? outer)) return `Carry the ${(mid ?? outer)!.option.type} for later; the outfit still works with it off.`;
    if (dress) return `Let the ${topName} lead: keep the shoes and bag plain so nothing competes with it.`;
    if (codes.has("breathable")) return `Leave the ${topName} loosely tucked or untucked so air can move.`;
    return `Keep the ${topName} and ${find("bottom")?.option.type ?? "bottom"} in the same color family and let the footwear set the register.`;
  }

  private evidence(concept: StyleConcept, request: OutfitWriteRequest, choices: Choice[]): string[] {
    const provided = new Set(request.evidence.map((h) => h.evidence.id));
    const layered = choices.filter((c) => c.slot === "top" || c.slot === "mid" || c.slot === "outer").length >= 2;
    const ids = [...concept.evidenceIds, "tp-texture-contrast", ...(layered ? ["tp-layer-light-to-heavy"] : [])];
    return [...new Set(ids)].filter((id) => provided.has(id));
  }
}

// =============================================================================
// Model writer
// =============================================================================

export class ModelOutfitWriter implements OutfitWriter {
  readonly mode = "model" as const;

  constructor(
    private readonly model: TextGenerationModel,
    readonly modelId: string
  ) {}

  async write(request: OutfitWriteRequest): Promise<OutfitWriteResult> {
    const prompt = buildOutfitPrompt(request);
    const startedAt = Date.now();
    let usage: OutfitWriteResult["usage"];
    try {
      const result = await this.model.generateContent(prompt.text);
      const meta = result.response.usageMetadata;
      usage = meta ? { promptTokens: meta.promptTokenCount, outputTokens: meta.candidatesTokenCount, totalTokens: meta.totalTokenCount } : undefined;
      const parsed = parseOutfitResponse(result.response.text()); // text() throws on blocked responses
      const latencyMs = Date.now() - startedAt;
      if (!parsed.ok) return { drafts: null, outcome: parsed.kind, latencyMs, error: parsed.error, usage, prompt: prompt.text };
      return { drafts: parsed.drafts, outcome: "ok", latencyMs, usage, prompt: prompt.text };
    } catch (error) {
      return { drafts: null, outcome: "provider_error", latencyMs: Date.now() - startedAt, error: (error as Error).message, usage, prompt: prompt.text };
    }
  }
}
