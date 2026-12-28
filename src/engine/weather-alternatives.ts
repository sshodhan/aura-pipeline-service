/**
 * Weather alternatives (BUG-20261128-d915)
 *
 * A style the person asked for is always shown first, even when it does not
 * handle the weather; like a good store attendant, the engine then follows
 * with something better suited, and never replaces what was asked for
 * (LESSON-20261128-3828). For each requested look with weather advisories:
 *
 * - weather_ready: the same concept, rewritten by the template with only the
 *   pieces that miss the weather taken from the closest aesthetic's vocabulary;
 * - weather_first: the aesthetic that best suits today's weather and is not
 *   already one of the three looks, with a template concept and outfit.
 *
 * Each alternative must pass every outfit check, weather included; one that
 * does not is dropped, not returned. Template writers only, so no model calls.
 * Pure and key-free.
 */

import type { KnowledgeStore } from "../knowledge/store";
import { toOutfitSpecs, toOutfitDrafts, type ComposeInput } from "./compose";
import { selectDirections } from "./directions";
import { originalType } from "./exclusions";
import { garmentIndex } from "./garments";
import { outfitIssues, type OutfitValidationInput } from "./outfit-validate";
import { TemplateOutfitWriter } from "./outfit-writer";
import type { OutfitIssue, OutfitSpec, OutfitValidation, WeatherAdvice, WeatherAlternative } from "./outfit-types";
import { capitalize, list } from "./palette";
import { evidenceForWriter } from "./plan";
import type { ConceptRole, StyleConcept } from "./types";
import { validateCollection } from "./validate";
import { TemplateConceptWriter } from "./writer";

export interface WeatherAlternativesInput extends ComposeInput {
  /** The final three outfits (after curation) and their validation. */
  outfits: OutfitSpec[];
  validation: OutfitValidation;
  asOf: string;
  /** Prefix for alternative concept ids (the request's context fingerprint). */
  idPrefix: string;
}

const NEED_PHRASE: Partial<Record<NonNullable<OutfitIssue["constraint"]>, string>> = {
  rain_protection: "rain",
  snow_protection: "snow",
  insulation: "cold",
  wind_protection: "wind",
  warm_layer: "cold",
  light_layer: "cooler hours",
  breathable: "heat",
  sun_protection: "sun",
};

const needsOf = (gaps: OutfitIssue[]) => [...new Set(gaps.map((g) => (g.constraint ? NEED_PHRASE[g.constraint] : undefined) ?? "weather"))];

/** The advice attached to a requested look, from its validation advisories. */
export function weatherAdvice(role: ConceptRole, validation: OutfitValidation): WeatherAdvice | undefined {
  const gaps = validation.advisories.filter((i) => i.role === role);
  if (gaps.length === 0) return undefined;
  return {
    note: `This is the style you asked for. It isn't built for today's ${list(needsOf(gaps))}, so weather-ready options follow it.`,
    gaps: gaps.map((g) => ({ constraint: g.constraint ?? null, category: g.category ?? null, message: g.message })),
  };
}

export async function buildWeatherAlternatives(input: WeatherAlternativesInput): Promise<WeatherAlternative[]> {
  const garments = garmentIndex(input.store);
  const roles = [...new Set(input.validation.advisories.map((i) => i.role).filter((r): r is ConceptRole => r !== undefined))];
  const alternatives: WeatherAlternative[] = [];
  for (const role of roles) {
    const concept = input.concepts.find((c) => c.role === role);
    if (!concept) continue;
    const gaps = input.validation.advisories.filter((i) => i.role === role);
    const ready = await weatherReady(input, concept, gaps, garments);
    if (ready) alternatives.push(ready);
    const first = await weatherFirst(input, concept, garments, alternatives);
    if (first) alternatives.push(first);
  }
  return alternatives;
}

/** Every outfit check on one outfit, weather included; empty means it may be offered. */
function checks(input: WeatherAlternativesInput, concept: StyleConcept, evidenceIds: string[], garments: ReturnType<typeof garmentIndex>, outfit: OutfitSpec): OutfitIssue[] {
  const validationInput: OutfitValidationInput = {
    interpreted: input.interpreted,
    concepts: [concept],
    providedEvidenceIds: evidenceIds,
    hasRegionalEvidence: input.evidence.some((h) => h.evidence.type === "regional_influence"),
    hasContemporaryEvidence: input.evidence.some((h) => h.evidence.type === "contemporary_observation"),
    garments,
  };
  return outfitIssues(toOutfitDrafts([outfit])[0]!, validationInput);
}

const withId = (outfit: OutfitSpec, id: string): OutfitSpec => ({ ...outfit, id, garments: outfit.garments.map((g, i) => ({ ...g, id: `${id}-g${i + 1}` })) });

async function weatherReady(
  input: WeatherAlternativesInput,
  concept: StyleConcept,
  gaps: OutfitIssue[],
  garments: ReturnType<typeof garmentIndex>
): Promise<WeatherAlternative | null> {
  const written = await new TemplateOutfitWriter().write({ ...input, concepts: [concept], templateHints: { [concept.role]: { borrowWeatherPieces: true } } });
  const spec = toOutfitSpecs(written.drafts!, [concept], input.store.knowledgeVersion)[0]!;
  const outfit = withId(spec, `${concept.id}-weather-ready`);
  if (checks(input, concept, input.evidence.map((h) => h.evidence.id), garments, outfit).length > 0) return null;
  const own = new Set(ownTypes(input.store, concept.aesthetic));
  const borrowed = outfit.garments.filter((g) => !own.has(originalType(g.type))).map((g) => g.type);
  if (borrowed.length === 0) return null;
  const kept = outfit.garments.length - borrowed.length;
  const style = concept.title.toLowerCase();
  const needs = list(needsOf(gaps));
  return {
    kind: "weather_ready",
    follows: concept.role,
    concept,
    outfit,
    note:
      kept === 0
        ? `Your ${style} look, ready for the ${needs}: its own pieces aren't made for this weather, so it keeps the palette and takes every piece from the closest style.`
        : `Your ${style} look, ready for the ${needs}: everything stays yours except ${list(borrowed.map((t) => `the ${t}`))}, taken from a close style.`,
    borrowed,
  };
}

async function weatherFirst(
  input: WeatherAlternativesInput,
  requested: StyleConcept,
  garments: ReturnType<typeof garmentIndex>,
  sofar: WeatherAlternative[]
): Promise<WeatherAlternative | null> {
  const shown = new Set([...input.concepts.map((c) => c.aesthetic), ...sofar.map((a) => a.concept.aesthetic)]);
  const candidates = selectDirections(input.interpreted, input.store, input.asOf)
    .candidates.filter((c) => c.eligible && c.climateFit === 1 && !shown.has(c.aesthetic))
    .sort((a, b) => b.fit - a.fit || (a.aesthetic < b.aesthetic ? -1 : 1));
  for (const c of candidates.slice(0, 3)) {
    const assignment = { role: requested.role, aesthetic: c.aesthetic, evidenceId: c.evidenceId, title: c.title, fit: c.fit, reasons: ["the best fit for today's weather", ...c.reasons] };
    const evidence = evidenceForWriter(input.store, input.interpreted, [c.evidenceId], input.asOf);
    const evidenceIds = evidence.map((h) => h.evidence.id);
    const conceptResult = await new TemplateConceptWriter().write({ context: input.context, interpreted: input.interpreted, assignments: [assignment], evidence, store: input.store });
    const draft = conceptResult.drafts?.[0];
    if (!draft) continue;
    const conceptIssues = validateCollection([draft], {
      interpreted: input.interpreted,
      assignments: [assignment],
      providedEvidenceIds: evidenceIds,
      hasRegionalEvidence: evidence.some((h) => h.evidence.type === "regional_influence"),
      hasContemporaryEvidence: evidence.some((h) => h.evidence.type === "contemporary_observation"),
    }).issues.filter((i) => i.code !== "role_coverage" && (i.role === undefined || i.role === requested.role));
    if (conceptIssues.length > 0) continue;
    // One per requested look with advice, so the id names the look it follows.
    const concept: StyleConcept = { id: `${input.idPrefix}-${requested.role}-weather-first`, ...draft, knowledgeVersion: input.store.knowledgeVersion };
    const written = await new TemplateOutfitWriter().write({ ...input, concepts: [concept], evidence });
    const outfit = toOutfitSpecs(written.drafts!, [concept], input.store.knowledgeVersion)[0]!;
    if (checks(input, concept, evidenceIds, garments, outfit).length > 0) continue;
    return {
      kind: "weather_first",
      follows: requested.role,
      concept,
      outfit,
      note: `${capitalize(c.title)} suits today's weather best: a different style, built for the day.`,
      borrowed: [],
    };
  }
  return null;
}

function ownTypes(store: KnowledgeStore, aesthetic: string): string[] {
  const record = store.query({ types: ["aesthetic_reference"], aesthetics: [aesthetic], includeExpired: true })[0]?.evidence;
  return (record?.profile?.garments ?? []).map((g) => g.type);
}
