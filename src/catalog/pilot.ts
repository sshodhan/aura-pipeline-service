/**
 * Inspiration catalog: the 12 pilot requests
 *
 * The baseline set the catalog has to serve (Phase 1 gate): Seattle, New York and
 * Los Angeles. A pilot request either names a benchmark scenario, so its context
 * stays in one file, or brings its own.
 *
 * Pure and key-free.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";

import { loadScenarios, recommendationContextSchema } from "../baseline/fixtures";
import type { KnowledgeStore } from "../knowledge/store";
import { catalogRequestSchema, retrieve, type CatalogRequest, type Retrieval } from "./retrieve";
import type { Catalog, LookStatus } from "./store";

export const PILOT_FILE = resolve(__dirname, "../../fixtures/catalog/pilot-requests.json");

/** The Phase 1 gate (docs/INSPIRATION_CATALOG_PLAN.md). */
export const GATE = { minLooks: 60, maxLooks: 80, minIdeas: 24, minIdeasPerRequest: 3 } as const;

const pilotSchema = catalogRequestSchema
  .omit({ context: true })
  .extend({ id: z.string().min(1), title: z.string().min(1), scenario: z.string().optional(), context: recommendationContextSchema.optional() })
  .strict()
  .refine((p) => (p.scenario === undefined) !== (p.context === undefined), "name a scenario or give a context, not both");

export interface PilotRequest {
  id: string;
  title: string;
  request: CatalogRequest;
}

export function loadPilotRequests(file: string = PILOT_FILE): PilotRequest[] {
  const scenarios = loadScenarios();
  return z
    .array(pilotSchema)
    .parse(JSON.parse(readFileSync(file, "utf8")))
    .map(({ id, title, scenario, context, ...rest }) => {
      const found = context ?? scenarios.find((s) => s.id === scenario)?.context;
      if (!found) throw new Error(`${id}: no scenario ${scenario}`);
      return { id, title, request: { ...rest, context: found } };
    });
}

export interface PilotResult extends PilotRequest {
  result: Retrieval;
  passed: boolean;
}

export function runPilot(catalog: Catalog, knowledge: KnowledgeStore, statuses: readonly LookStatus[], asOf: string): PilotResult[] {
  return loadPilotRequests().map((p) => {
    const result = retrieve(p.request, catalog, knowledge, { asOf, statuses });
    return { ...p, result, passed: new Set(result.references.map((r) => r.ideaId)).size >= GATE.minIdeasPerRequest };
  });
}
