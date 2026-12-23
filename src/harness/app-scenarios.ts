/**
 * The app's six evaluation scenarios as service requests (Phase 5, taste loop S4)
 *
 * The consumer app evaluates prompts on six cases
 * (docs/evaluation/prompt-comparison-manifest.json in sshodhan/v0-aura-stylist-agent). The taste-loop brief
 * restates them as RecommendationContext fields, and fixtures/app-scenarios/ holds them. They're kept apart
 * from the 20 Phase 0 benchmark scenarios (fixtures/scenarios/), so adding them moves no benchmark result.
 *
 * Pure and key-free.
 */

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { z } from "zod";

import { recommendationContextSchema } from "../baseline/fixtures";
import { tasteProfileSchema } from "../engine/taste";

export const APP_SCENARIO_DIR = resolve(__dirname, "../../fixtures/app-scenarios");

/** The brief's order. */
export const APP_SCENARIO_IDS = ["nyc-unknown-taste", "paris-dinner", "seattle-comfort", "london-work", "dubai-hot-errands", "nyc-minor-party"] as const;
export type AppScenarioId = (typeof APP_SCENARIO_IDS)[number];

export const appScenarioSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: z.enum(APP_SCENARIO_IDS),
    title: z.string().min(1),
    source: z.string().min(1),
    note: z.string().min(1).optional(),
    context: recommendationContextSchema,
  })
  .strict();
export type AppScenario = z.infer<typeof appScenarioSchema>;

export function loadAppScenarios(): AppScenario[] {
  return APP_SCENARIO_IDS.map((id) => appScenarioSchema.parse(JSON.parse(readFileSync(join(APP_SCENARIO_DIR, `${id}.json`), "utf8"))));
}

export const TASTE_FIXTURE_DIR = resolve(__dirname, "../../fixtures/taste");

/** The valid taste fixtures (fixtures/taste/valid): the brief's cold, lean and three conflict profiles. */
export const TASTE_FIXTURE_NAMES = ["cold", "lean", "conflict-seattle-comfort", "conflict-london-work", "conflict-dubai-hot-errands"] as const;
export type TasteFixtureName = (typeof TASTE_FIXTURE_NAMES)[number];

export const tasteFixtureSchema = z
  .object({
    name: z.enum(TASTE_FIXTURE_NAMES),
    description: z.string().min(1),
    /** The app scenario a conflict profile pairs with. */
    scenario: z.enum(APP_SCENARIO_IDS).optional(),
    taste: tasteProfileSchema,
  })
  .strict();
export type TasteFixture = z.infer<typeof tasteFixtureSchema>;

export const loadTasteFixture = (name: TasteFixtureName): TasteFixture =>
  tasteFixtureSchema.parse(JSON.parse(readFileSync(join(TASTE_FIXTURE_DIR, "valid", `${name}.json`), "utf8")));
