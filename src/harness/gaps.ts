/**
 * Knowledge and recommendation gaps (P0 diagnostics)
 *
 * Runs a versioned grid of plans (fixtures/situations/cases.json) × weather × city × age through the engine with
 * the template writers, and turns what goes wrong into a ranked list with a request that reproduces each entry.
 * It is the input to the weekly research queue.
 *
 * Ranked by what a person would feel first:
 *   1 infeasible   no look can be right: a broken limit, an unmet constraint, clothes the vocabulary lacks
 *   2 buried       a better answer exists, or was asked for, and isn't first; or a stated fact was lost
 *   3 variety      the same first look for unlike plans
 *   4 knowledge    nothing approved to say about this situation or place
 *
 * Cities and ages are test slices. An age band or a city that changes the clothes is an invariant failure, not a
 * gap to research; under-18 safety is the one permitted difference. This module measures and owns no engine rule.
 * It says where the system fails, never that a look is good: only wearers can say that.
 *
 * Deterministic for a fixed date, and key-free.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { z } from "zod";

import { recommendationContextSchema, type RecommendationContext } from "../baseline/fixtures";
import { includesMinor } from "../engine/context";
import { garmentText, templateUsable } from "../engine/garments";
import type { RecommendationCollection } from "../engine/outfit-types";
import { TemplateOutfitWriter } from "../engine/outfit-writer";
import { totalScore } from "../engine/quality";
import { recommend } from "../engine/recommend";
import { readSituation } from "../engine/situation";
import { TemplateConceptWriter } from "../engine/writer";
import { seasonFor } from "../knowledge/coverage";
import { regionForCity } from "../knowledge/regions";
import type { GarmentOption } from "../knowledge/schema";
import { SITUATION_LAYERS, openQuestions, type Situation, type SituationLayer, type SituationValue } from "../knowledge/situations";
import type { KnowledgeStore } from "../knowledge/store";

export const GAP_CASES_FILE = resolve(__dirname, "../../fixtures/situations/cases.json");

const layerValues = (l: SituationLayer) => z.array(z.enum(SITUATION_LAYERS[l] as unknown as [string, ...string[]])).min(1).optional();
const caseSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
    plan: z.string().min(1).max(120),
    lifestyle: z.string().min(1),
    weather: z.array(z.object({ label: z.string().min(1), temperatureC: z.number(), condition: z.string().min(1) }).strict()).min(1),
    preferences: recommendationContextSchema.shape.preferences,
    /** Layers a careful reader takes from the plan. Weather comes from the forecast and is left out. */
    expect: z
      .object({ event: layerValues("event"), role: layerValues("role"), dressCode: layerValues("dressCode"), venue: layerValues("venue"), movement: layerValues("movement"), light: layerValues("light") })
      .strict(),
    /** Garment words the plan rules out ("no boots"). */
    never: z.array(z.string().regex(/^[a-z]+$/)).optional(),
    note: z.string().optional(),
  })
  .strict();
export const gapCasesSchema = z
  .object({ schemaVersion: z.literal(1), cities: z.array(z.string().min(1)).min(1), ages: z.array(z.string().min(1).nullable()).min(1), cases: z.array(caseSchema).min(1) })
  .strict()
  .refine((f) => new Set(f.cases.map((c) => c.id)).size === f.cases.length, "case ids must be unique")
  .refine((f) => f.ages[0] === null, "the first age is the unstated control");
export type GapCases = z.infer<typeof gapCasesSchema>;
type GapCase = GapCases["cases"][number];

export const loadGapCases = (file: string = GAP_CASES_FILE): GapCases => gapCasesSchema.parse(JSON.parse(readFileSync(file, "utf8")));

export const GAP_TIERS = { 1: "infeasible", 2: "buried", 3: "variety", 4: "knowledge" } as const;
export type GapTier = keyof typeof GAP_TIERS;

/** Every reason code, its tier, and what kind of work closes it. */
export const GAP_REASONS = {
  constraints_unmet: { tier: 1, closes: "vocabulary" },
  stated_limit_broken: { tier: 1, closes: "engine" },
  no_piece_for_dress_code: { tier: 1, closes: "vocabulary" },
  stated_style_not_first: { tier: 2, closes: "engine" },
  stated_style_unknown: { tier: 2, closes: "vocabulary" },
  dressier_piece_not_first: { tier: 2, closes: "engine" },
  higher_scored_look_not_first: { tier: 2, closes: "engine" },
  dress_code_not_used: { tier: 2, closes: "engine" },
  plan_not_recognized: { tier: 2, closes: "engine" },
  stated_fact_missed: { tier: 2, closes: "engine" },
  shared_first_look: { tier: 3, closes: "vocabulary" },
  same_for_every_expression: { tier: 3, closes: "decision" },
  no_situation_guidance: { tier: 4, closes: "research" },
  no_regional_evidence: { tier: 4, closes: "research" },
  no_contemporary_evidence: { tier: 4, closes: "research" },
} as const satisfies Record<string, { tier: GapTier; closes: "engine" | "vocabulary" | "research" | "decision" }>;
export type GapReason = keyof typeof GAP_REASONS;

export interface Gap {
  id: string;
  tier: GapTier;
  reason: GapReason;
  closes: string;
  /** The case, or "all" for a gap that belongs to the place or the grid. */
  caseId: string;
  detail: string;
  /** Requests affected, of those this reason was checked on. */
  affected: number;
  checked: number;
  slices: { weather: string[]; cities: string[]; ages: string[] };
  /** The first request that shows it. Send it to recommend() with the report's date. */
  example: RecommendationContext;
}

export interface GapReport {
  knowledgeVersion: string;
  asOf: string;
  requests: number;
  /** Distinct first looks over distinct plan-and-weather pairs, at the first city with no age stated. */
  firstLooks: { distinct: number; plans: number };
  gaps: Gap[];
  /** Must be empty: an age band or a city changed the clothes, or an under-18 request lost its safety rule. */
  invariantFailures: string[];
  /** Facts worth asking for, per case. */
  questions: { caseId: string; layer: SituationLayer; recordIds: string[] }[];
}

/** Formality a stated code asks for, on the engine's 1–5 scale. A test expectation, not an engine rule. */
const CODE_FORMALITY: Record<SituationValue<"dressCode">, number> = { black_tie: 5, cocktail: 4, business_formal: 4, business_casual: 3, smart_casual: 3 };
/** What would visibly answer a dressy code (sp-black-tie-evening-cloth, sp-cocktail-dressed-piece). */
const DRESSY: Partial<Record<SituationValue<"dressCode">, RegExp>> = {
  black_tie: /\b(tuxedo|dinner (suit|jacket)|gown|evening)\b/,
  cocktail: /\b(tuxedo|dinner (suit|jacket)|gown|evening|satin|velvet|crepe)\b/,
};
/** Another look must beat the first by this much of the rubric's 20 points to count as buried. Uncalibrated. */
const BURIED_BY = 2;
/** Unlike plans sharing a first look in the same weather before it counts as a variety gap. */
const SHARED_BY = 3;
const EXPRESSIONS = ["female", "male"] as const;

const look = (c: RecommendationCollection, i = 0) => (c.recommendations[i]?.outfit.garments ?? []).map((g) => g.type).join(" / ");
const looks = (c: RecommendationCollection) => JSON.stringify([c.status, c.recommendations.map((r) => r.outfit.garments.map((g) => g.name))]);

export async function findGaps(store: KnowledgeStore, file: GapCases, asOf: string): Promise<GapReport> {
  const options = { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf };
  const season = seasonFor(asOf);
  const vocabulary: GarmentOption[] = store.query({ types: ["aesthetic_reference"], asOf }).flatMap((h) => h.evidence.profile?.garments ?? []);
  const guidance = store.query({ types: ["timeless_principle"], situation: "any", asOf }).flatMap((h) => (h.evidence.situational ? [{ id: h.evidence.id, when: h.evidence.situational.appliesWhen }] : []));

  interface Tally extends Omit<Gap, "slices" | "affected" | "checked" | "detail"> { details: Set<string>; hits: number; weather: Set<string>; cities: Set<string>; ages: Set<string> }
  const tallies = new Map<string, Tally>();
  const checked = new Map<string, number>();
  const invariantFailures: string[] = [];
  const questions: GapReport["questions"] = [];
  const firstLookPlans = new Map<string, { caseId: string; context: RecommendationContext }[]>();
  const distinct = new Set<string>();
  let requests = 0;
  let plans = 0;

  interface Where { caseId: string; weather: string; city: string; age: string; context: RecommendationContext }
  /** Counts one check of a reason, and records it as a gap when `detail` says what is wrong. */
  const check = (reason: GapReason, w: Where, detail: string | null) => {
    const id = `${w.caseId}:${reason}`;
    checked.set(id, (checked.get(id) ?? 0) + 1);
    if (detail === null) return;
    const { tier, closes } = GAP_REASONS[reason];
    const t = tallies.get(id) ?? { id, tier, reason, closes, caseId: w.caseId, details: new Set<string>(), example: w.context, hits: 0, weather: new Set<string>(), cities: new Set<string>(), ages: new Set<string>() };
    t.hits++;
    t.details.add(detail);
    t.weather.add(w.weather);
    t.cities.add(w.city);
    t.ages.add(w.age);
    tallies.set(id, t);
  };

  for (const c of file.cases) {
    const text = readSituation(c.plan);
    const missed = missedFacts(c, text);
    for (const weather of c.weather) {
      plans++;
      const make = (city: string, age: string | null, genderExpression?: string): RecommendationContext => ({
        requestId: `gap-${c.id}`,
        city,
        occasion: c.plan,
        lifestyle: c.lifestyle,
        weather: { temperatureC: weather.temperatureC, condition: weather.condition },
        ...(age || genderExpression ? { demographics: { ...(genderExpression ? { genderExpression } : {}), ...(age ? { ageRange: age } : {}) } } : {}),
        ...(c.preferences ? { preferences: c.preferences } : {}),
      });
      let control: string | null = null;
      for (const city of file.cities) {
        for (const age of file.ages) {
          const context = make(city, age);
          const result = await recommend(context, store, options);
          requests++;
          const where: Where = { caseId: c.id, weather: weather.label, city, age: age ?? "unstated", context };
          const minor = includesMinor(age ?? undefined);

          // Invariants: place and age are context, never taste.
          if (minor && !result.interpreted?.constraints.some((x) => x.code === "minor_safe")) invariantFailures.push(`${c.id}, ${weather.label}, ${city}, ${age}: no under-18 safety rule`);
          const fingerprint = looks(result);
          control ??= fingerprint;
          if (!minor && fingerprint !== control) invariantFailures.push(`${c.id}, ${weather.label}: ${city}, ${age ?? "no age"} changed the clothes`);

          checkRequest(c, result, where, vocabulary, missed, check);
          const signals = result.interpreted?.signals;
          const situation = readSituation(c.plan, signals);
          const applies = store.query({ types: ["timeless_principle"], situation, season, asOf }).filter((h) => h.evidence.situational).length;
          check("no_situation_guidance", where, applies === 0 ? "no guidance matches what this plan states" : null);
          if (city === file.cities[0] && age === null) {
            for (const q of openQuestions(guidance, situation)) if (!questions.some((x) => x.caseId === c.id && x.layer === q.layer)) questions.push({ caseId: c.id, ...q });
            const first = look(result);
            distinct.add(first);
            const key = `${weather.label}\n${first}`;
            firstLookPlans.set(key, [...(firstLookPlans.get(key) ?? []), { caseId: c.id, context }]);
          }
        }
      }
      // Stated expression, at the control city and no age.
      const [a, b] = await Promise.all(EXPRESSIONS.map((g) => recommend(make(file.cities[0]!, null, g), store, options)));
      requests += 2;
      const where: Where = { caseId: "all", weather: weather.label, city: file.cities[0]!, age: "unstated", context: make(file.cities[0]!, null, EXPRESSIONS[0]) };
      check("same_for_every_expression", where, looks(a!) === looks(b!) ? "a stated gender expression changes no garment" : null);
    }
  }

  for (const [key, uses] of [...firstLookPlans]) {
    const [weather, first] = key.split("\n") as [string, string];
    const ids = [...new Set(uses.map((u) => u.caseId))];
    for (const u of uses) {
      check("shared_first_look", { caseId: u.caseId, weather, city: file.cities[0]!, age: "unstated", context: u.context },
        ids.length >= SHARED_BY ? `same first look as ${ids.filter((i) => i !== u.caseId).join(", ")}: ${first}` : null);
    }
  }
  for (const city of file.cities) {
    const region = regionForCity(city);
    const context = tallyContext(file.cases[0]!, city);
    const where: Where = { caseId: "all", weather: "any", city, age: "any", context };
    const has = (type: "regional_influence" | "contemporary_observation") => store.query({ types: [type], regions: [region], season, asOf }).length > 0;
    check("no_regional_evidence", where, has("regional_influence") ? null : "no approved local evidence");
    check("no_contemporary_evidence", where, has("contemporary_observation") ? null : `no approved current evidence for ${season}`);
  }

  const gaps = [...tallies.values()]
    .map(({ hits, details, weather, cities, ages, ...t }): Gap => ({ ...t, detail: [...details].slice(0, 2).join("; or "), affected: hits, checked: checked.get(t.id)!, slices: { weather: [...weather], cities: [...cities], ages: [...ages] } }))
    .sort((a, b) => a.tier - b.tier || b.affected - a.affected || (a.id < b.id ? -1 : 1));
  return { knowledgeVersion: store.knowledgeVersion, asOf, requests, firstLooks: { distinct: distinct.size, plans }, gaps, invariantFailures, questions };
}

const tallyContext = (c: GapCase, city: string): RecommendationContext => ({
  requestId: "gap-place", city, occasion: c.plan, lifestyle: c.lifestyle, weather: { temperatureC: c.weather[0]!.temperatureC, condition: c.weather[0]!.condition },
});

/** Layers where the reader's facts differ from what the case expects, either way. */
function missedFacts(c: GapCase, text: Situation): string[] {
  return (Object.keys(SITUATION_LAYERS) as SituationLayer[])
    .filter((l) => l !== "weather" && l !== "light")
    .filter((l) => JSON.stringify([...(text[l] ?? [])].sort()) !== JSON.stringify([...((c.expect as Situation)[l] ?? [])].sort()))
    .map((l) => `${l}: read ${text[l]?.join(", ") ?? "nothing"}, expected ${(c.expect as Situation)[l]?.join(", ") ?? "nothing"}`);
}

function checkRequest(
  c: GapCase,
  r: RecommendationCollection,
  where: { caseId: string; weather: string; city: string; age: string; context: RecommendationContext },
  vocabulary: GarmentOption[],
  missed: string[],
  check: (reason: GapReason, w: typeof where, detail: string | null) => void
): void {
  const signals = r.interpreted?.signals;
  check("constraints_unmet", where, r.status === "ok" ? null : `${r.status}: ${r.errors[0] ?? "no detail"}`);
  check("stated_fact_missed", where, missed.length > 0 ? missed.join("; ") : null);
  // A plan the case itself marks as unlisted is still a gap: a person asked for it and got a generic answer.
  check("plan_not_recognized", where, signals?.occasionKind === "unrecognized" ? "the engine names no occasion, so formality is a guess" : null);

  if (c.never) {
    const banned = new RegExp(`\\b(${c.never.join("|")})\\b`);
    const broken = r.recommendations.flatMap((x) => x.outfit.garments).find((g) => banned.test(garmentText(g)));
    check("stated_limit_broken", where, broken ? `ruled out, but offered: ${broken.name}` : null);
  }
  if (c.preferences?.preferredAesthetics && signals) {
    const first = r.recommendations[0]?.concept.aesthetic;
    check("stated_style_unknown", where, signals.unmatchedPreferences.length > 0 ? `no aesthetic for: ${signals.unmatchedPreferences.join(", ")}` : null);
    const stated = signals.preferredAesthetics;
    check("stated_style_not_first", where, stated.length > 0 && !(first && stated.includes(first)) ? `asked for ${stated.join(" or ")}, first look is ${first ?? "none"}` : null);
  }
  const code = c.expect.dressCode?.[0] as SituationValue<"dressCode"> | undefined;
  if (code && signals) {
    check("dress_code_not_used", where, signals.targetFormality === CODE_FORMALITY[code] ? null : `${code} aims at formality ${CODE_FORMALITY[code]}, the engine aims at ${signals.targetFormality}`);
    const dressy = DRESSY[code];
    if (dressy) {
      const inFirst = r.recommendations[0]?.outfit.garments.some((g) => dressy.test(garmentText(g))) ?? false;
      const fits = vocabulary.filter((g) => dressy.test(garmentText(g)) && g.climates.includes(signals.climate));
      const usable = fits.some(templateUsable);
      check("no_piece_for_dress_code", where, inFirst || usable ? null : fits.length > 0 ? `only pieces the template never picks: ${[...new Set(fits.map((g) => g.type))].join(", ")}` : "the vocabulary has no piece for it in this weather");
      check("dressier_piece_not_first", where, !inFirst && usable ? `available but not in the first look: ${[...new Set(fits.filter(templateUsable).map((g) => g.type))].slice(0, 3).join(", ")}` : null);
    }
  }
  const scores = r.recommendations.map((x) => (x.quality ? totalScore(x.quality.editorialAssessment) : null));
  const [first, ...rest] = scores;
  const better = first == null ? -1 : rest.findIndex((s) => s !== null && s - first >= BURIED_BY);
  check("higher_scored_look_not_first", where, better >= 0 ? `the ${r.recommendations[better + 1]!.role} look scores ${rest[better]} of 20, the first ${first}` : null);
}

export function renderGaps(report: GapReport): string {
  const lines = [
    `# Recommendation and knowledge gaps`,
    ``,
    `Knowledge ${report.knowledgeVersion}, as of ${report.asOf}. ${report.requests} requests. ${report.firstLooks.distinct} different first looks across ${report.firstLooks.plans} plan-and-weather pairs.`,
    ``,
    `These counts show where the system fails. They don't show that anyone would wear the rest.`,
    ``,
    `Invariants (age and city never change the clothes, under-18 rules always present): ${report.invariantFailures.length === 0 ? "hold" : `${report.invariantFailures.length} FAILED`}`,
    ...report.invariantFailures.slice(0, 20).map((f) => `- ${f}`),
  ];
  for (const tier of [1, 2, 3, 4] as const) {
    const rows = report.gaps.filter((g) => g.tier === tier);
    lines.push(``, `## ${tier}. ${GAP_TIERS[tier]} (${rows.length})`, ``);
    if (rows.length === 0) lines.push("None found.");
    else {
      lines.push("| Case | Reason | Requests | Weather | Closed by | Detail |", "|---|---|---|---|---|---|");
      for (const g of rows) lines.push(`| ${g.caseId} | ${g.reason} | ${g.affected}/${g.checked} | ${g.slices.weather.join(", ")} | ${g.closes} | ${g.detail.replace(/\|/g, "/")} |`);
    }
  }
  lines.push(``, `## Facts worth asking for`, ``);
  if (report.questions.length === 0) lines.push("None found.");
  for (const q of report.questions) lines.push(`- ${q.caseId}: ${q.layer} (decides ${q.recordIds.join(", ")})`);
  return lines.join("\n") + "\n";
}
