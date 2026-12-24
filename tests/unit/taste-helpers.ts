import type { RecommendationContext } from "../../src/baseline/fixtures";
import type { TasteLeaning, TasteProfile } from "../../src/engine/taste";
import { loadTasteFixture, TASTE_FIXTURE_NAMES, type TasteFixtureName } from "../../src/harness/app-scenarios";

export type { TasteFixture, TasteFixtureName } from "../../src/harness/app-scenarios";
/** The valid taste fixtures (fixtures/taste/valid), loaded and checked by the harness loader. */
export const TASTE_FIXTURES = TASTE_FIXTURE_NAMES;
export const tasteFixture = loadTasteFixture;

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
