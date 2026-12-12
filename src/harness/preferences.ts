/**
 * Preference sweep: every benchmark scenario with every aesthetic stated as the
 * preference (20 × 11 = 220 requests), the cross-product the fixtures alone
 * never meet (LESSON-20261128-2ed4). Per scenario, it checks the store-attendant
 * rule (BUG-20261128-d915, LESSON-20261128-3828):
 *
 * - the stated style comes first whenever its formality suits the occasion,
 *   whatever the weather (a style the occasion rules out is an open decision,
 *   BUG-20261128-29df, and reported as needing a person);
 * - a requested look's weather gaps are advice, never `constraints_unmet`;
 * - every look with weather advice is followed by at least one weather-ready
 *   alternative, and every alternative passes every outfit check.
 *
 * Template writers only, so it is deterministic and key-free.
 */

import type { Scenario } from "../baseline/fixtures";
import { toOutfitDrafts } from "../engine/compose";
import { garmentIndex } from "../engine/garments";
import { outfitIssues } from "../engine/outfit-validate";
import { TemplateOutfitWriter } from "../engine/outfit-writer";
import { evidenceForWriter } from "../engine/plan";
import { recommend } from "../engine/recommend";
import { TemplateConceptWriter } from "../engine/writer";
import { regionForScenario } from "../knowledge/coverage";
import type { KnowledgeStore } from "../knowledge/store";
import { contractProblems } from "./contract";
import type { HarnessCheck, HarnessReport } from "./types";

export async function runPreferenceSweep(
  scenarios: Scenario[],
  store: KnowledgeStore,
  asOf: string
): Promise<{ checks: HarnessCheck[]; measurements: HarnessReport["measurements"] }> {
  const checks: HarnessCheck[] = [];
  const add = (id: string, scenarioId: string, ok: boolean, title: string, detail: string) =>
    checks.push({ section: "preference-sweep", id, scenarioId, status: ok ? "pass" : "fail", title, detail: ok ? undefined : detail });
  const garments = garmentIndex(store);
  const aesthetics = store.aesthetics();
  let requests = 0;
  let advised = 0;
  let alternatives = 0;
  let notFirst = 0;

  for (const scenario of scenarios) {
    const id = scenario.id;
    const notShownFirst: string[] = [];
    const occasionRuledOut: string[] = [];
    const unmet: string[] = [];
    const missingAlternative: string[] = [];
    const brokenAlternative: string[] = [];
    for (const aesthetic of aesthetics) {
      requests++;
      const context = { ...scenario.context, preferences: { ...scenario.context.preferences, preferredAesthetics: [aesthetic] } };
      const c = await recommend(context, store, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf, region: regionForScenario(scenario) });
      const first = c.recommendations[0]?.concept.aesthetic === aesthetic;
      if (!first) {
        // The occasion's formality rules it out: today's behavior, pending the owner's decision.
        if ((c.selection?.notes ?? []).some((n) => n.includes(`stated preference ${aesthetic} does not suit this context: formality`))) occasionRuledOut.push(aesthetic);
        else notShownFirst.push(aesthetic);
        notFirst++;
      }
      if (c.status === "constraints_unmet" || contractProblems(c).length > 0) unmet.push(`${aesthetic} (${c.status}: ${[...c.errors, ...contractProblems(c)].join("; ").slice(0, 120)})`);
      const advice = c.recommendations.filter((r) => r.weatherAdvice);
      if (advice.length === 0) continue;
      advised++;
      if (!c.weatherAlternatives.some((a) => a.kind === "weather_ready")) missingAlternative.push(aesthetic);
      for (const alt of c.weatherAlternatives) {
        alternatives++;
        const evidence = evidenceForWriter(store, c.interpreted!, [...c.selection!.assignments.map((a) => a.evidenceId), ...alt.concept.evidenceIds.filter((e) => e.startsWith("ar-"))], asOf);
        const issues = outfitIssues(toOutfitDrafts([alt.outfit])[0]!, {
          interpreted: c.interpreted!,
          concepts: [alt.concept],
          providedEvidenceIds: evidence.map((h) => h.evidence.id),
          hasRegionalEvidence: evidence.some((h) => h.evidence.type === "regional_influence"),
          hasContemporaryEvidence: evidence.some((h) => h.evidence.type === "contemporary_observation"),
          garments,
        });
        if (issues.length > 0) brokenAlternative.push(`${aesthetic} ${alt.kind}: ${issues.map((i) => i.code).join(", ")}`);
      }
    }
    add("shown-first", id, notShownFirst.length === 0, "The stated style comes first whatever the weather", `not first: ${notShownFirst.join(", ")}`);
    add("advice-not-failure", id, unmet.length === 0, "A requested look's weather gaps are advice; every collection keeps its contract", unmet.join(" | "));
    add(
      "alternatives",
      id,
      missingAlternative.length === 0 && brokenAlternative.length === 0,
      "Every look with weather advice is followed by a weather-ready alternative, and every alternative passes every check",
      [...missingAlternative.map((a) => `${a}: no weather-ready alternative`), ...brokenAlternative].join(" | ")
    );
    if (occasionRuledOut.length > 0) {
      checks.push({
        section: "preference-sweep",
        id: "occasion-ruled-out",
        scenarioId: id,
        status: "manual",
        title: "Stated styles the occasion's formality rules out are not shown first (open decision, BUG-20261128-29df)",
        detail: occasionRuledOut.join(", "),
      });
    }
  }
  return {
    checks,
    measurements: {
      "sweep.requests": requests,
      "sweep.withWeatherAdvice": advised,
      "sweep.alternatives": alternatives,
      "sweep.statedStyleNotFirst": notFirst,
    },
  };
}
