import { describe, expect, it } from "vitest";

import { probeRecord, runEligibilityChecks, withEvidence } from "../../src/harness/eligibility";
import { regionForScenario } from "../../src/knowledge/coverage";
import { KnowledgeStore, type KnowledgeQuery } from "../../src/knowledge/store";
import { scenarios, store } from "./engine-helpers";

const AS_OF = "2026-12-12";
const failures = (r: Awaited<ReturnType<typeof runEligibilityChecks>>) => r.checks.filter((c) => c.status === "fail");

/** Provisional research records for every benchmark city plus the nation, like an unapproved weekly batch. */
const pendingBatch = () => [
  ...[...new Set(scenarios.map(regionForScenario))].map((region) =>
    probeRecord({ id: `pending-${region}`, region, level: "city", approved: false, validFrom: -10, validUntil: 200 }, AS_OF, store.knowledgeVersion)
  ),
  probeRecord(
    { id: "pending-national-us", region: "us", level: "national", approved: false, validFrom: -10, validUntil: 200, ageBands: [{ label: "gen z", minAge: 13, maxAge: 28 }] },
    AS_OF,
    store.knowledgeVersion
  ),
];

describe("evidence eligibility: generation consumes only approved contemporary and regional evidence", () => {
  it("passes on the released corpus", async () => {
    expect(failures(await runEligibilityChecks(scenarios, store, AS_OF))).toEqual([]);
  });

  it("adding a provisional batch for every benchmark city and the nation changes no benchmark collection", async () => {
    const batch = pendingBatch();
    const corpusAwaiting = (await runEligibilityChecks(scenarios, store, AS_OF)).measurements["eligibility.awaitingApproval"]!;
    const report = await runEligibilityChecks(scenarios, withEvidence(store, batch), AS_OF);
    expect(failures(report)).toEqual([]);
    expect(report.measurements["eligibility.awaitingApproval"]).toBe(corpusAwaiting + batch.length);
    expect(report.checks.filter((c) => c.id === "unchanged-by-pending" && c.status === "pass")).toHaveLength(scenarios.length);
  });

  it("has teeth: a store that ignores the approval gate fails the checks", async () => {
    class LeakyStore extends KnowledgeStore {
      override query(q: KnowledgeQuery = {}) {
        return super.query({ statuses: ["approved", "provisional"], ...q });
      }
    }
    const withBatch = withEvidence(store, pendingBatch());
    const leaky = new LeakyStore(withBatch.snapshot, withBatch.sources, withBatch.evidence);
    const failed = new Set(failures(await runEligibilityChecks(scenarios, leaky, AS_OF)).map((c) => `${c.id}:${c.scenarioId}`));
    expect(failed).toContain("pending-not-consumed:seattle-errands-rain");
    expect(failed).toContain("unchanged-by-pending:seattle-errands-rain");
    expect(failed).toContain("pending-not-consumed:la-dinner-mild");
  });

  it("age and city never change the selected aesthetics, minors included", async () => {
    const report = await runEligibilityChecks(scenarios, store, AS_OF);
    const ageCity = report.checks.filter((c) => c.id === "age-city-not-taste");
    expect(ageCity).toHaveLength(scenarios.length);
    expect(ageCity.every((c) => c.status === "pass")).toBe(true);
    expect(report.measurements["eligibility.ageCityVariants"]).toBe(scenarios.length * 4 * 5);
  });
});
