/**
 * Situation layers
 *
 * What the wearer is dressing for, as independent facts: the event, their role in it, the confirmed dress
 * code, the venue, how they will move, the light and the weather. Guidance is written against these layers
 * and combined, so there is never a profile per city × age × event. Place and age are not layers: a place
 * changes evidence (regions), and age changes safety only.
 *
 * The rules a layer follows:
 * - a layer a request does not state is unknown, never assumed;
 * - a record names the layers it depends on. Any listed value satisfies a layer; every listed layer must hold;
 * - a record whose layer is unknown does not apply. It is an open question instead (`openQuestions`).
 *
 * Pure and key-free. Reading a request's text into a Situation belongs to src/engine/situation.ts.
 */

import { z } from "zod";

export const SITUATION_LAYERS = {
  event: [
    "wedding", "gala", "funeral", "graduation", "celebration", "party", "concert", "theater", "festival", "game_day",
    "dinner", "drinks", "brunch", "date", "office", "interview", "client_meeting", "travel", "exercise",
  ],
  role: ["guest", "wedding_party", "spectator", "player"],
  /** Only a code the host, venue or wearer stated. An event never implies one. */
  dressCode: ["black_tie", "cocktail", "business_formal", "business_casual", "smart_casual"],
  venue: ["outdoor", "soft_ground", "stadium"],
  movement: ["long_walk", "long_standing", "dancing"],
  light: ["daytime", "evening"],
  weather: ["cold", "hot", "rain", "snow"],
} as const;

export type SituationLayer = keyof typeof SITUATION_LAYERS;
export type SituationValue<L extends SituationLayer> = (typeof SITUATION_LAYERS)[L][number];
export const LAYER_NAMES = Object.keys(SITUATION_LAYERS) as SituationLayer[];

/** Known facts per layer. A missing layer is unknown. An empty list means the layer is known and none of its values hold. */
export type Situation = { [L in SituationLayer]?: readonly SituationValue<L>[] };

const layer = <L extends SituationLayer>(name: L) =>
  z.array(z.enum(SITUATION_LAYERS[name] as unknown as [SituationValue<L>, ...SituationValue<L>[]])).min(1)
    .refine((v) => new Set(v).size === v.length, "values must not repeat").optional();

export const appliesWhenSchema = z
  .object({
    event: layer("event"),
    role: layer("role"),
    dressCode: layer("dressCode"),
    venue: layer("venue"),
    movement: layer("movement"),
    light: layer("light"),
    weather: layer("weather"),
  })
  .strict()
  .refine((w) => LAYER_NAMES.some((l) => w[l]), "name at least one layer; guidance that always applies is an ordinary principle");
export type AppliesWhen = z.infer<typeof appliesWhenSchema>;

export interface SituationMatch {
  /** "unknown": nothing stated contradicts the record, but `missing` layers are not known. */
  result: "applies" | "unknown" | "no";
  missing: SituationLayer[];
}

export function matchSituation(when: AppliesWhen, situation: Situation): SituationMatch {
  const missing: SituationLayer[] = [];
  for (const l of LAYER_NAMES) {
    const wanted = when[l] as readonly string[] | undefined;
    if (!wanted) continue;
    const known = situation[l] as readonly string[] | undefined;
    if (!known) missing.push(l);
    else if (!known.some((v) => wanted.includes(v))) return { result: "no", missing: [] };
  }
  return { result: missing.length === 0 ? "applies" : "unknown", missing };
}

export interface OpenQuestion {
  layer: SituationLayer;
  /** Records that would apply, or be ruled out, once this one layer is known. */
  recordIds: string[];
}

/**
 * The facts worth asking for: layers that alone decide whether some guidance applies, most guidance first.
 * A record missing two or more layers is not one answer away, so it raises no question.
 */
export function openQuestions(records: readonly { id: string; when: AppliesWhen }[], situation: Situation): OpenQuestion[] {
  const byLayer = new Map<SituationLayer, string[]>();
  for (const r of records) {
    const { result, missing } = matchSituation(r.when, situation);
    // A record that depends on nothing known here ("any long walk") would raise the same question for every plan.
    // The time of day alone is too little to go on.
    const grounded = LAYER_NAMES.some((l) => l !== "light" && r.when[l] && situation[l]);
    if (result === "unknown" && missing.length === 1 && grounded) byLayer.set(missing[0]!, [...(byLayer.get(missing[0]!) ?? []), r.id]);
  }
  return [...byLayer]
    .map(([l, ids]) => ({ layer: l, recordIds: ids.sort() }))
    .sort((a, b) => b.recordIds.length - a.recordIds.length || LAYER_NAMES.indexOf(a.layer) - LAYER_NAMES.indexOf(b.layer));
}
