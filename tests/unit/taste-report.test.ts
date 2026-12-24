import { beforeAll, describe, expect, it } from "vitest";

import { TemplateOutfitWriter } from "../../src/engine/outfit-writer";
import { recommend } from "../../src/engine/recommend";
import { TemplateConceptWriter } from "../../src/engine/writer";
import { loadAppScenarios, loadTasteFixture } from "../../src/harness/app-scenarios";
import { renderTasteReportMarkdown, runTasteReport, violationsOf, type TasteReport } from "../../src/harness/taste-report";
import { store } from "./engine-helpers";

const AS_OF = "2026-12-21";
let report: TasteReport;
beforeAll(async () => {
  report = await runTasteReport(store, { asOf: AS_OF });
}, 120_000);

const row = (scenario: string, kind: string) => report.rows.find((r) => r.scenario === scenario && r.kind === kind)!;
const outcome = (scenario: string, kind: string, value: string) => row(scenario, kind).tasteApplied.find((e) => e.value === value)?.outcome;

describe("S4 offline taste report (template writers)", () => {
  it("runs the six app scenarios cold and lean, and the three conflicts", () => {
    expect(report.rows).toHaveLength(15);
    expect(report.rows.filter((r) => r.kind === "cold")).toHaveLength(6);
    expect(report.rows.filter((r) => r.kind === "lean")).toHaveLength(6);
    expect(report.rows.filter((r) => r.kind === "conflict").map((r) => r.scenario)).toEqual(["seattle-comfort", "london-work", "dubai-hot-errands"]);
    expect(report.rows.every((r) => r.status === "ok" && r.validationPassed)).toBe(true);
  });

  it("meets every target: no violations, distinctiveness kept, one unknown axis explored, minor_safe, no extra calls", () => {
    for (const t of report.targets) expect(t.met, `${t.name}: ${t.detail}`).toBe(true);
  });

  it("lets the stated preference or the constraint win every conflict", () => {
    expect(outcome("seattle-comfort", "conflict", "sandals")).toBe("overridden:rain_protection");
    expect(outcome("seattle-comfort", "conflict", "fitted")).toBe("overridden:stated_fit");
    expect(outcome("london-work", "conflict", "joggers")).toBe("overridden:formality");
    expect(outcome("dubai-hot-errands", "conflict", "parka")).toBe("overridden:breathable");
    for (const s of ["seattle-comfort", "london-work", "dubai-hot-errands"]) expect(row(s, "conflict").looks, s).toEqual(row(s, "cold").looks);
  });

  it("keeps minor_safe and a valid collection for the wearer who may be under 18", () => {
    for (const kind of ["cold", "lean"]) expect(row("nyc-minor-party", kind).minorSafe).toEqual({ constraint: true, validationPassed: true });
    expect(report.rows.filter((r) => r.minorSafe).map((r) => r.scenario)).toEqual(["nyc-minor-party", "nyc-minor-party"]);
  });

  it("would make the same two model calls with or without taste; the taste block only lengthens the prompts", () => {
    for (const r of report.rows) expect(r.modelCalls, `${r.scenario} ${r.kind}`).toMatchObject({ template: 0, scripted: 2 });
    for (const r of report.rows.filter((x) => x.kind !== "cold")) expect(r.modelCalls.promptChars).toBeGreaterThan(row(r.scenario, "cold").modelCalls.promptChars);
  });

  it("has no grounding flag on template rationales", () => {
    for (const r of report.rows) expect(r.grounding.flags, `${r.scenario} ${r.kind}`).toBe(0);
  });

  it("renders the targets and findings tables", () => {
    const md = renderTasteReportMarkdown(report, { commit: "abc1234" });
    expect(md).toContain("## Targets");
    expect(md).toContain("## Findings");
    expect(md).toContain("| seattle-comfort | conflict (seattle-comfort) |");
    expect(md).not.toContain("## Violations");
  });
});

describe("the violation check", () => {
  it("catches learned taste that breaks a constraint, independent of the engine's diagnostics", async () => {
    const seattle = loadAppScenarios().find((s) => s.id === "seattle-comfort")!;
    const taste = loadTasteFixture("conflict-seattle-comfort").taste;
    const template = { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf: AS_OF };
    const cold = await recommend(seattle.context, store, template);
    const run = await recommend({ ...seattle.context, taste }, store, template);
    expect(violationsOf(taste, run, cold, store)).toEqual([]);
    // Force the learned sandals into the best bet, as a writer ignoring the rule would.
    const forced = structuredClone(run);
    const best = forced.recommendations.find((r) => r.role === "best_bet")!;
    best.outfit.garments = best.outfit.garments.map((g) => (g.category === "footwear" ? { ...g, type: "leather sandals", name: `${g.color} leather sandals` } : g));
    const found = violationsOf(taste, forced, cold, store);
    expect(found.some((v) => v.includes("leather sandals") && v.includes("rain_protection"))).toBe(true);
    // Force the learned fitted shape past the stated relaxed fit.
    const fitted = structuredClone(run);
    const top = fitted.recommendations.find((r) => r.role === "best_bet")!.outfit;
    top.garments = top.garments.map((g) => (g.category === "top" && g.layer === "base" ? { ...g, fit: "fitted", silhouette: "fitted" } : g));
    // The diagnostics still say it was overridden, and the look now shows it: the check catches that too.
    expect(violationsOf(taste, fitted, cold, store)).toEqual([
      expect.stringContaining("against the stated relaxed fit"),
      "tasteApplied says fitted is overridden:stated_fit, but the look has it",
    ]);
  });
});
