import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { RecommendationContext } from "../../src/baseline/fixtures";
import type { TasteLeaning, TasteProfile } from "../../src/engine/taste";

/** A valid taste fixture: the profile, and the request fields it must be sent with (tests/fixtures/taste/valid). */
export interface TasteFixture {
  name: string;
  description: string;
  context?: { demographics?: { ageRange?: string }; preferences?: { avoidedColors?: string[] } };
  taste: TasteProfile;
}

export const TASTE_FIXTURES = ["cold-start", "confirmed", "one-tentative", "palette-avoid-conflict", "teen", "unknown-axes-only"] as const;

export const tasteFixture = (name: (typeof TASTE_FIXTURES)[number]): TasteFixture =>
  JSON.parse(readFileSync(join(__dirname, "../fixtures/taste/valid", `${name}.json`), "utf8")) as TasteFixture;

/** A request with a taste fixture and the request fields that fixture must be sent with. */
export function withTaste(context: RecommendationContext, name: (typeof TASTE_FIXTURES)[number]): RecommendationContext {
  const f = tasteFixture(name);
  return {
    ...context,
    ...(f.context?.demographics && { demographics: { ...context.demographics, ...f.context.demographics } }),
    ...(f.context?.preferences && { preferences: { ...context.preferences, ...f.context.preferences } }),
    taste: f.taste,
  };
}

const T = "2026-12-20T18:00:00Z";

/** A leaning for tests built inline. */
export const leaning = (axis: TasteLeaning["axis"], value: string, strength: TasteLeaning["strength"] = "confirmed", evidence = 3): TasteLeaning => ({
  axis,
  value,
  strength,
  evidence,
  lastSeen: T,
});

/** A profile for tests built inline; evidenceCount covers every leaning and pass. */
export function profile(leanings: TasteLeaning[] = [], passes: TasteLeaning[] = [], unknownAxes: TasteLeaning["axis"][] = []): TasteProfile {
  const evidenceCount = Math.max(1, ...[...leanings, ...passes].map((l) => l.evidence));
  return { version: 1, updatedAt: T, leanings, passes, unknownAxes, evidenceCount };
}
