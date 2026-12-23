import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { RecommendationContext } from "../../src/baseline/fixtures";
import type { TasteLeaning, TasteProfile } from "../../src/engine/taste";

/** A valid taste fixture (tests/fixtures/taste/valid): the profile, and the app scenario a conflict fixture pairs with. */
export interface TasteFixture {
  name: string;
  description: string;
  scenario?: string;
  taste: TasteProfile;
}

export const TASTE_FIXTURES = ["cold", "lean", "conflict-seattle-comfort", "conflict-london-work", "conflict-dubai-hot-errands"] as const;
export type TasteFixtureName = (typeof TASTE_FIXTURES)[number];

export const tasteFixture = (name: TasteFixtureName): TasteFixture =>
  JSON.parse(readFileSync(join(__dirname, "../fixtures/taste/valid", `${name}.json`), "utf8")) as TasteFixture;

/** A request with a taste fixture's profile. */
export const withTaste = (context: RecommendationContext, name: TasteFixtureName): RecommendationContext => ({ ...context, taste: tasteFixture(name).taste });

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
