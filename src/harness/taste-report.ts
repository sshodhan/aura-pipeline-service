/**
 * Keyless offline taste report (Phase 5, taste loop S4)
 *
 * Runs the app's six scenarios (fixtures/app-scenarios/) through recommend() with the template writers three
 * ways: cold (no taste), lean (fixtures/taste/valid/lean.json, all six) and conflict (the three conflict
 * profiles, each with its scenario). Each run is checked independently of the engine's own tasteApplied
 * diagnostics:
 *
 *   - violations: learned taste beating a stated preference or a constraint (target 0);
 *   - the best bet honoring the confirmed leanings, against the cold best bet;
 *   - exploration varying the unknown axis the engine chose;
 *   - distinctiveness at least as high as cold;
 *   - grounding flags (rubric-0.2), and the swap test against the other five real scenarios;
 *   - minor_safe present and every outfit passing the validator for the minor scenario;
 *   - the model calls each run would make, by replaying its own output through scripted model writers.
 *
 * Template writers say nothing about editorial quality, and no real model runs here: latency waits for an
 * approved paid run. Pure and key-free.
 */

import type { RecommendationContext } from "../baseline/fixtures";
import { toOutfitDrafts } from "../engine/compose";
import { garmentIndex, garmentText } from "../engine/garments";
import { contextFacts, groundingFlags } from "../engine/grounding";
import { weatherGapsWithin } from "../engine/outfit-validate";
import { ModelOutfitWriter, TemplateOutfitWriter } from "../engine/outfit-writer";
import type { GarmentDraft, OutfitDraft, RecommendationCollection } from "../engine/outfit-types";
import { EVALUATOR_VERSION } from "../engine/quality";
import { recommend } from "../engine/recommend";
import { axisField, namesATaste, type TasteProfile } from "../engine/taste";
import { contradictsFit, garmentConflicts, type TasteApplied, type TasteContext } from "../engine/taste-signals";
import { hasTrait, outfitAxisValue, outfitHas } from "../engine/traits";
import type { ConceptRole, InterpretedContext } from "../engine/types";
import { MINOR_UNSAFE } from "../engine/validate";
import { ModelConceptWriter, TemplateConceptWriter } from "../engine/writer";
import type { KnowledgeStore } from "../knowledge/store";
import { loadAppScenarios, loadTasteFixture, type AppScenario, type AppScenarioId, type TasteFixtureName } from "./app-scenarios";
import { ScriptedModel } from "./types";

export const TASTE_REPORT_VERSION = "taste-report-1";
export type TasteRunKind = "cold" | "lean" | "conflict";
const GROUNDING_CODES = ["ungrounded_rationale", "stock_phrase", "not_specific"];
const ROLES: ConceptRole[] = ["best_bet", "adjacent", "exploration"];

export interface TasteRunRow {
  scenario: AppScenarioId;
  kind: TasteRunKind;
  profile: TasteFixtureName | null;
  status: RecommendationCollection["status"];
  /** "aesthetic: garment types" per role. */
  looks: Record<ConceptRole, string>;
  tasteApplied: TasteApplied[];
  /** Learned taste beating a stated preference or a constraint. Target: none. */
  violations: string[];
  /** Confirmed leanings in the request that survive the context, and how many the best bet carries (cold: same leanings). */
  confirmed: { applicable: number; honored: number; coldHonored: number } | null;
  /** The unknown axis exploration varies, and whether its value differs from the best bet's (cold: same axis). */
  explores: { axis: string; bestBet: string | null; exploration: string | null; varies: boolean; coldVaries: boolean } | null;
  distinctiveness: { mean: number; minSlots: number };
  grounding: { flags: number; rationales: number; swapNotSpecific: number; swapPairs: number };
  /** For a wearer who may be under 18: minor_safe in the constraints and every outfit valid. */
  minorSafe: { constraint: boolean; validationPassed: boolean } | null;
  validationPassed: boolean;
  /** Calls with the template writers, and with scripted model writers replaying this run's own output. */
  modelCalls: { template: number; scripted: number; promptChars: number };
}

export interface TasteReport {
  version: typeof TASTE_REPORT_VERSION;
  asOf: string;
  knowledgeVersion: string;
  evaluatorVersion: typeof EVALUATOR_VERSION;
  rows: TasteRunRow[];
  targets: { name: string; met: boolean; detail: string }[];
}

const drafts = (c: RecommendationCollection) => toOutfitDrafts(c.recommendations.map((r) => r.outfit));
const look = (c: RecommendationCollection, role: ConceptRole) => drafts(c).find((d) => d.role === role);

/** The template's own output, as a model would return it. */
function replies(c: RecommendationCollection): { concepts: string; outfits: string } {
  const concepts = c.recommendations.map(({ concept }) => {
    const { id: _id, knowledgeVersion: _v, ...draft } = concept;
    return draft;
  });
  return { concepts: JSON.stringify({ concepts }), outfits: JSON.stringify({ outfits: drafts(c) }) };
}

function tasteContext(i: InterpretedContext): TasteContext {
  return { signals: i.signals, codes: new Set(i.constraints.map((c) => c.code)) };
}

/** Where learned taste beat a stated preference or a constraint, checked against the cold run. */
export function violationsOf(taste: TasteProfile, run: RecommendationCollection, cold: RecommendationCollection, store: KnowledgeStore): string[] {
  const out: string[] = [];
  const i = run.interpreted!;
  const ctx = tasteContext(i);
  const vocabulary = garmentIndex(store);
  if (!run.validation.outfits?.passed) out.push(`validation failed: ${run.validation.outfits?.issues.map((x) => x.code).join(", ")}`);
  if (run.validation.outfits && cold.validation.outfits && !weatherGapsWithin(run.validation.outfits, cold.validation.outfits)) out.push("a weather gap the cold run does not have");
  for (const role of ROLES) {
    const mine = look(run, role);
    const theirs = look(cold, role);
    if (!mine) continue;
    for (const l of taste.leanings.filter(namesATaste)) {
      // Garment by garment: a piece the cold look already wears with this trait, in any layer, was not added by taste.
      const has = (x: GarmentDraft) => hasTrait(x, l.axis, l.value);
      for (const g of mine.garments.filter((x) => has(x) && !theirs?.garments.some((t) => t.type === x.type && has(t)))) {
        const option = vocabulary.get(g.type);
        // A pass on the same slot may have brought the garment in as a stand-in, so it's held to that bar instead.
        const standIn = taste.passes.some((p) => namesATaste(p) && axisField(p.axis) === axisField(l.axis));
        const broken = option ? garmentConflicts(option, ctx, standIn ? "alternative" : "leaning") : [];
        if (broken.length > 0) out.push(`${role}: learned ${l.value} added ${g.type}, which breaks ${broken.join(", ")}`);
        if (l.axis.endsWith(".silhouette") && contradictsFit(i.signals.fit, l.value)) out.push(`${role}: learned ${l.value} added ${g.type}, against the stated ${i.signals.fit} fit`);
      }
    }
    if (i.signals.minor) {
      for (const g of mine.garments) if (MINOR_UNSAFE.test(garmentText(g))) out.push(`${role}: ${g.type} for a wearer who may be under 18`);
    }
  }
  const coldBest = cold.recommendations.find((r) => r.role === "best_bet")?.concept.aesthetic;
  const best = run.recommendations.find((r) => r.role === "best_bet")?.concept.aesthetic;
  if (coldBest && i.signals.preferredAesthetics.includes(coldBest) && best !== coldBest) out.push(`the stated ${coldBest} best bet was replaced by ${best}`);
  // The diagnostics the app would read must agree with the looks.
  for (const e of run.diagnostics.tasteApplied ?? []) {
    if (e.kind !== "leaning" || !namesATaste(e)) continue;
    const target = look(run, e.strength === "confirmed" ? "best_bet" : "exploration");
    const shown = Boolean(target) && outfitHas(target!.garments, e.axis, e.value);
    if (shown !== (e.outcome === "honored")) out.push(`tasteApplied says ${e.value} is ${e.outcome}, but the look ${shown ? "has" : "lacks"} it`);
  }
  return out;
}

function confirmedOf(taste: TasteProfile, run: RecommendationCollection, cold: RecommendationCollection): TasteRunRow["confirmed"] {
  const applied = run.diagnostics.tasteApplied ?? [];
  const applicable = taste.leanings.filter((l) => l.strength === "confirmed" && namesATaste(l) && !applied.find((e) => e.kind === "leaning" && e.axis === l.axis && e.value === l.value)?.outcome.startsWith("overridden"));
  if (taste.leanings.every((l) => l.strength !== "confirmed")) return null;
  const best = look(run, "best_bet")!;
  const coldBest = look(cold, "best_bet")!;
  return {
    applicable: applicable.length,
    honored: applicable.filter((l) => outfitHas(best.garments, l.axis, l.value)).length,
    coldHonored: applicable.filter((l) => outfitHas(coldBest.garments, l.axis, l.value)).length,
  };
}

function exploresOf(run: RecommendationCollection, cold: RecommendationCollection): TasteRunRow["explores"] {
  const axis = run.interpreted?.signals.taste?.varyAxis;
  if (!axis) return null;
  const value = (c: RecommendationCollection, role: ConceptRole) => outfitAxisValue(look(c, role)!.garments, axis);
  const bestBet = value(run, "best_bet");
  const exploration = value(run, "exploration");
  return { axis, bestBet, exploration, varies: bestBet !== exploration, coldVaries: value(cold, "best_bet") !== value(cold, "exploration") };
}

function groundingOf(run: RecommendationCollection, others: InterpretedContext[]): TasteRunRow["grounding"] {
  const i = run.interpreted!;
  const own = contextFacts(i.signals, i.relevantEvidenceIds);
  const looks: OutfitDraft[] = drafts(run);
  const rationales = looks.reduce((n, o) => n + o.garments.length + 1, 0);
  const flags = (run.quality?.assessments ?? []).reduce((n, a) => n + a.issueCodes.filter((c) => GROUNDING_CODES.includes(c)).length, 0);
  let swapNotSpecific = 0;
  for (const other of others) {
    const theirs = contextFacts(other.signals, other.relevantEvidenceIds);
    for (const o of looks) swapNotSpecific += groundingFlags(o, own, theirs).filter((f) => f.code === "not_specific").length;
  }
  return { flags, rationales, swapNotSpecific, swapPairs: rationales * others.length };
}

const describeLooks = (c: RecommendationCollection) =>
  Object.fromEntries(ROLES.map((role) => {
    const r = c.recommendations.find((x) => x.role === role);
    return [role, r ? `${r.concept.aesthetic}: ${r.outfit.garments.map((g) => g.type).join(", ")}` : "none"];
  })) as Record<ConceptRole, string>;

async function scriptedCalls(context: RecommendationContext, store: KnowledgeStore, asOf: string, run: RecommendationCollection) {
  const r = replies(run);
  const conceptModel = new ScriptedModel([r.concepts]);
  const outfitModel = new ScriptedModel([r.outfits]);
  const replayed = await recommend(context, store, { conceptWriter: new ModelConceptWriter(conceptModel, "scripted"), outfitWriter: new ModelOutfitWriter(outfitModel, "scripted"), asOf });
  return { calls: replayed.diagnostics.totalModelCalls, promptChars: [...conceptModel.prompts, ...outfitModel.prompts].reduce((n, p) => n + p.length, 0) };
}

export interface TasteReportOptions {
  asOf: string;
}

export async function runTasteReport(store: KnowledgeStore, options: TasteReportOptions): Promise<TasteReport> {
  const { asOf } = options;
  const scenarios: AppScenario[] = loadAppScenarios();
  const template = { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf };
  const cold = new Map<AppScenarioId, RecommendationCollection>();
  for (const s of scenarios) cold.set(s.id, await recommend(s.context, store, template));

  const plan: { scenario: AppScenario; kind: TasteRunKind; profile: TasteFixtureName | null }[] = [];
  for (const s of scenarios) {
    plan.push({ scenario: s, kind: "cold", profile: null });
    plan.push({ scenario: s, kind: "lean", profile: "lean" });
    const conflict = `conflict-${s.id}` as TasteFixtureName;
    if (["conflict-seattle-comfort", "conflict-london-work", "conflict-dubai-hot-errands"].includes(conflict)) plan.push({ scenario: s, kind: "conflict", profile: conflict });
  }

  const rows: TasteRunRow[] = [];
  for (const { scenario: s, kind, profile } of plan) {
    const base = cold.get(s.id)!;
    const taste = profile ? loadTasteFixture(profile).taste : null;
    const context: RecommendationContext = taste ? { ...s.context, taste } : s.context;
    const run = taste ? await recommend(context, store, template) : base;
    const others = scenarios.filter((x) => x.id !== s.id).map((x) => cold.get(x.id)!.interpreted!);
    const assessments = run.quality?.assessments ?? [];
    const scripted = await scriptedCalls(context, store, asOf, run);
    rows.push({
      scenario: s.id,
      kind,
      profile,
      status: run.status,
      looks: describeLooks(run),
      tasteApplied: run.diagnostics.tasteApplied ?? [],
      violations: taste ? violationsOf(taste, run, base, store) : [],
      confirmed: taste ? confirmedOf(taste, run, base) : null,
      explores: taste ? exploresOf(run, base) : null,
      distinctiveness: {
        mean: assessments.reduce((n, a) => n + a.editorialAssessment.distinctiveness, 0) / Math.max(1, assessments.length),
        minSlots: run.quality?.collection.minDifferingCoreSlots ?? 0,
      },
      grounding: groundingOf(run, others),
      minorSafe: run.interpreted?.signals.minor
        ? { constraint: run.interpreted.constraints.some((c) => c.code === "minor_safe"), validationPassed: Boolean(run.validation.outfits?.passed) }
        : null,
      validationPassed: Boolean(run.validation.outfits?.passed),
      modelCalls: { template: run.diagnostics.totalModelCalls, scripted: scripted.calls, promptChars: scripted.promptChars },
    });
  }

  const tasteRows = rows.filter((r) => r.kind !== "cold");
  const coldOf = (r: TasteRunRow) => rows.find((x) => x.scenario === r.scenario && x.kind === "cold")!;
  const violations = tasteRows.flatMap((r) => r.violations.map((v) => `${r.scenario} ${r.kind}: ${v}`));
  const lessDistinct = tasteRows.filter((r) => r.distinctiveness.mean < coldOf(r).distinctiveness.mean || r.distinctiveness.minSlots < coldOf(r).distinctiveness.minSlots);
  const notVaried = tasteRows.filter((r) => r.explores && !r.explores.varies);
  const minors = rows.filter((r) => r.minorSafe);
  const extraCalls = tasteRows.filter((r) => r.modelCalls.scripted !== coldOf(r).modelCalls.scripted || r.modelCalls.template !== 0);
  const targets = [
    { name: "No learned leaning beats a stated preference or constraint", met: violations.length === 0, detail: violations.join("; ") || "0 violations" },
    { name: "Distinctiveness at least as high as cold", met: lessDistinct.length === 0, detail: lessDistinct.map((r) => `${r.scenario} ${r.kind}`).join(", ") || `${tasteRows.length} of ${tasteRows.length} runs` },
    { name: "Exploration varies the chosen unknown axis", met: notVaried.length === 0, detail: notVaried.map((r) => `${r.scenario} ${r.kind}`).join(", ") || `${tasteRows.filter((r) => r.explores).length} runs vary it` },
    {
      name: "minor_safe present and every outfit valid for the wearer who may be under 18",
      met: minors.length > 0 && minors.every((r) => r.minorSafe!.constraint && r.minorSafe!.validationPassed && r.violations.length === 0),
      detail: `${minors.length} runs`,
    },
    { name: "Taste adds no model call", met: extraCalls.length === 0, detail: extraCalls.map((r) => `${r.scenario} ${r.kind}`).join(", ") || "same calls as cold in every run" },
  ];
  return { version: TASTE_REPORT_VERSION, asOf, knowledgeVersion: store.knowledgeVersion, evaluatorVersion: EVALUATOR_VERSION, rows, targets };
}

const pct = (n: number, d: number) => (d === 0 ? "–" : `${Math.round((100 * n) / d)}%`);

export function renderTasteReportMarkdown(report: TasteReport, meta: { commit?: string | null } = {}): string {
  const coldOf = (r: TasteRunRow) => report.rows.find((x) => x.scenario === r.scenario && x.kind === "cold")!;
  const lines = [
    "# Taste loop offline report",
    "",
    `- ${report.version}; rubric ${report.evaluatorVersion}; knowledge ${report.knowledgeVersion}; as of ${report.asOf}${meta.commit ? `; commit ${meta.commit}` : ""}`,
    "- Template writers and scripted models only: this run checks the rules, not editorial quality, and measures no latency.",
    "",
    "## Targets",
    "",
    "| Target | Met | Detail |",
    "|---|---|---|",
    ...report.targets.map((t) => `| ${t.name} | ${t.met ? "yes" : "**no**"} | ${t.detail} |`),
    "",
    "## Findings",
    "",
    "| Scenario | Run | Status | Violations | Confirmed in best bet (cold) | Exploration varies | Distinctiveness mean / min slots (cold) | Grounding flags | Swap: not specific vs other scenarios | Model calls (prompt chars) |",
    "|---|---|---|---|---|---|---|---|---|---|",
    ...report.rows.map((r) => {
      const c = coldOf(r);
      const confirmed = r.confirmed ? `${r.confirmed.honored}/${r.confirmed.applicable} (${r.confirmed.coldHonored}/${r.confirmed.applicable})` : "–";
      const explores = r.explores ? `${r.explores.axis}: ${r.explores.bestBet ?? "none"} → ${r.explores.exploration ?? "none"} ${r.explores.varies ? "yes" : "**no**"} (cold ${r.explores.coldVaries ? "yes" : "no"})` : "–";
      const dist = `${r.distinctiveness.mean.toFixed(2)} / ${r.distinctiveness.minSlots}` + (r.kind === "cold" ? "" : ` (${c.distinctiveness.mean.toFixed(2)} / ${c.distinctiveness.minSlots})`);
      const calls = `${r.modelCalls.template} template; ${r.modelCalls.scripted} model (${r.modelCalls.promptChars}${r.kind === "cold" ? "" : `, ${r.modelCalls.promptChars - c.modelCalls.promptChars >= 0 ? "+" : ""}${r.modelCalls.promptChars - c.modelCalls.promptChars}`})`;
      return `| ${r.scenario} | ${r.kind}${r.profile && r.kind === "conflict" ? ` (${r.profile.replace("conflict-", "")})` : ""} | ${r.status} | ${r.kind === "cold" ? "–" : r.violations.length} | ${confirmed} | ${explores} | ${dist} | ${r.grounding.flags} of ${r.grounding.rationales} | ${pct(r.grounding.swapNotSpecific, r.grounding.swapPairs)} | ${calls} |`;
    }),
    "",
    "## What learned taste did (`diagnostics.tasteApplied`)",
    "",
    "| Scenario | Run | Leanings and passes |",
    "|---|---|---|",
    ...report.rows.filter((r) => r.kind !== "cold").map((r) => `| ${r.scenario} | ${r.kind} | ${r.tasteApplied.map((e) => `${e.kind === "pass" ? "pass " : ""}${e.value} (${e.strength}): ${e.outcome}`).join("; ")} |`),
    "",
    "## Looks",
    "",
    "| Scenario | Run | Best bet | Adjacent | Exploration |",
    "|---|---|---|---|---|",
    ...report.rows.map((r) => `| ${r.scenario} | ${r.kind} | ${r.looks.best_bet} | ${r.looks.adjacent} | ${r.looks.exploration} |`),
    "",
  ];
  const violations = report.rows.flatMap((r) => r.violations.map((v) => `- ${r.scenario} ${r.kind}: ${v}`));
  if (violations.length > 0) lines.push("## Violations", "", ...violations, "");
  return lines.join("\n");
}
