/**
 * Inspiration catalog: the situations a look is claimed to suit, checked
 *
 * No look declares its weather. This module asks the real filter instead, for
 * every setting, climate and clothing range, so a claim can't drift from the
 * garments. It gives the status report its coverage, the preview page its weather
 * labels, and the loader's callers two checks: a look must suit each setting it
 * names, and an alternative must suit the weather it is written for.
 *
 * Pure and key-free.
 */

import type { RecommendationContext } from "../baseline/fixtures";
import type { KnowledgeStore } from "../knowledge/store";
import { breaks, readRequest, usableVersion, type CatalogRequest } from "./retrieve";
import type { AlternativeWeather, Setting } from "./schema";
import type { Catalog, LookStatus, ResolvedLook } from "./store";

export const PILOT_CLIMATES = {
  rain: { label: "Rainy, 10°C", weather: { temperatureC: 10, condition: "Rainy", precipitationLikely: true } },
  cold: { label: "Cold, 2°C", weather: { temperatureC: 2, condition: "Cloudy" } },
  mild: { label: "Mild, 16°C", weather: { temperatureC: 16, condition: "Partly cloudy" } },
} as const satisfies Record<AlternativeWeather, { label: string; weather: RecommendationContext["weather"] }>;
export type PilotClimate = keyof typeof PILOT_CLIMATES;
export const CLIMATES = Object.keys(PILOT_CLIMATES) as PilotClimate[];

/** One occasion per setting that the pilot has to serve. */
export const PILOT_OCCASIONS: Record<Setting, string> = { work: "office day", everyday: "casual hangout", social: "dinner" };

const AS_OF = "2026-12-24"; // the season is not used by the filter

const request = (setting: Setting, climate: PilotClimate, presentation: CatalogRequest["presentation"]): CatalogRequest => ({
  context: { requestId: "situation", city: "Seattle", occasion: PILOT_OCCASIONS[setting], lifestyle: "professional", weather: PILOT_CLIMATES[climate].weather },
  presentation,
});

export interface Suits {
  setting: Setting;
  climate: PilotClimate;
  /** The alternative needed, or null for the look as written. */
  alternative: AlternativeWeather | null;
}

export function suits(l: ResolvedLook, catalog: Catalog, knowledge: KnowledgeStore): Suits[] {
  return l.look.settings.flatMap((setting) =>
    CLIMATES.flatMap((climate) => {
      const v = usableVersion(l, readRequest(request(setting, climate, "any"), knowledge, AS_OF), catalog);
      return v ? [{ setting, climate, alternative: v.weather }] : [];
    })
  );
}

/** Settings a look names but can't serve in any pilot weather, and alternatives that don't do their job. */
export function claimIssues(catalog: Catalog, knowledge: KnowledgeStore): string[] {
  const issues: string[] = [];
  for (const l of catalog.looks) {
    const served = suits(l, catalog, knowledge);
    for (const setting of l.look.settings) {
      if (served.some((s) => s.setting === setting)) continue;
      const why = CLIMATES.map((c) => `${c}: ${breaks(l, l.versions[0]!, readRequest(request(setting, c, "any"), knowledge, AS_OF), catalog).join(", ")}`).join("; ");
      issues.push(`${l.id}: suits no ${setting} situation (${why})`);
    }
    for (const v of l.versions.slice(1)) {
      const results = l.look.settings.map((setting) => breaks(l, v, readRequest(request(setting, v.weather!, "any"), knowledge, AS_OF), catalog));
      if (results.every((codes) => codes.length > 0)) issues.push(`${l.id}: its ${v.weather} alternative does not suit ${v.weather} (${results[0]!.join(", ")})`);
    }
  }
  return issues;
}

export interface SituationCount {
  setting: Setting;
  climate: PilotClimate;
  presentation: "womens" | "menswear";
  looks: number;
  ideas: number;
}

/** Looks and distinct ideas for each of the 18 pilot situations. */
export function situationCoverage(catalog: Catalog, knowledge: KnowledgeStore, statuses: readonly LookStatus[]): SituationCount[] {
  const looks = catalog.looks.filter((l) => statuses.includes(l.status)).map((l) => ({ l, served: suits(l, catalog, knowledge) }));
  return (["work", "everyday", "social"] as const).flatMap((setting) =>
    CLIMATES.flatMap((climate) =>
      (["womens", "menswear"] as const).map((presentation) => {
        const own = looks.filter(({ l, served }) => (l.look.presentation === "either" || l.look.presentation === presentation) && served.some((s) => s.setting === setting && s.climate === climate));
        return { setting, climate, presentation, looks: own.length, ideas: new Set(own.map(({ l }) => l.idea.id)).size };
      })
    )
  );
}
