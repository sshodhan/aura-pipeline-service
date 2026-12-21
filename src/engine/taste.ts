/**
 * TasteProfile v1 (Phase 5, taste loop S1): the service's mirror of the app's draft contract
 *
 * The app learns a person's taste on the device and owns this contract. The
 * service mirrors it with this schema and JSON fixtures (tests/fixtures/taste/),
 * never by importing app code (docs/TASTE_PROFILE_CONTRACT.md). Every value is a
 * closed enum, so a profile carries no free text: it can't smuggle instructions
 * to a model, and it names garments only by the app's own families and shapes.
 *
 * Status: DRAFT until the app's phase B freezes the schema. The `palette` axis is
 * provisional until the app's decision 4.
 *
 * Pure and key-free.
 */

import { z } from "zod";

export const TASTE_PROFILE_VERSION = 1 as const;
/** "draft" until the app's phase B freezes the contract; then the fixtures are updated and this is dropped. */
export const TASTE_CONTRACT_STATUS = "draft" as const;

/** The app's four garment fields (its consumer slots). */
export const TASTE_FIELDS = ["baseLayer", "lowerBody", "outerwear", "footwear"] as const;
export type TasteField = (typeof TASTE_FIELDS)[number];

/** Any field's family or silhouette may be unspecified. */
export const UNSPECIFIED = "unspecified" as const;

/** The app's garment families per field, as of its 2026-12-21 draft. */
export const FAMILIES = {
  baseLayer: ["dress", "bodysuit", "hoodie", "sweatshirt", "polo", "tee", "cardigan", "vest", "shirt", "tank", "knit", "top"],
  lowerBody: ["shorts", "skirt", "leggings", "joggers", "jeans", "chinos", "trousers", "dress", "jumpsuit"],
  outerwear: ["bolero", "blazer", "cardigan", "overshirt", "hoodie", "vest", "bomber", "trench", "parka", "puffer", "coat", "jacket", "knit"],
  footwear: ["slingbacks", "mary-janes", "sneakers", "boots", "loafers", "lace-ups", "flats", "sandals", "mules", "heels"],
} as const satisfies Record<TasteField, readonly string[]>;

/** The app's silhouettes, shared by every field. */
export const SILHOUETTES = ["fitted", "relaxed", "oversized", "wide", "straight", "flared", "tapered", "crew", "vneck", "turtleneck", "single", "double"] as const;

/**
 * PROVISIONAL palette values, until the app's decision 4. Basic color words the
 * engine's color handling already knows (src/engine/colors.ts), so a stated
 * avoided color can be compared with a learned palette leaning.
 */
export const PALETTE_VALUES = [
  "black", "white", "grey", "charcoal", "navy", "blue", "green", "olive", "brown", "camel",
  "beige", "cream", "red", "burgundy", "pink", "purple", "yellow", "orange", "rust",
] as const;

export const TASTE_AXES = [
  "baseLayer.family",
  "baseLayer.silhouette",
  "lowerBody.family",
  "lowerBody.silhouette",
  "outerwear.family",
  "outerwear.silhouette",
  "footwear.family",
  "footwear.silhouette",
  "palette",
] as const;
export type TasteAxis = (typeof TASTE_AXES)[number];

/** Axes whose name or values may still change with the app's decisions. */
export const PROVISIONAL_AXES: readonly TasteAxis[] = ["palette"];

/** The closed set of values an axis accepts, `unspecified` included. */
export function axisValues(axis: TasteAxis): readonly string[] {
  if (axis === "palette") return [...PALETTE_VALUES, UNSPECIFIED];
  const [field, kind] = axis.split(".") as [TasteField, "family" | "silhouette"];
  return [...(kind === "family" ? FAMILIES[field] : SILHOUETTES), UNSPECIFIED];
}

/** The field an axis describes, or null for palette (which spans the outfit). */
export function axisField(axis: TasteAxis): TasteField | null {
  return axis === "palette" ? null : (axis.split(".")[0] as TasteField);
}

export const MAX_LEANINGS = 6;
export const MAX_PASSES = 6;
export const MAX_UNKNOWN_AXES = 4;

// Messages never quote the rejected value: request text is untrusted and errors are returned to the caller.
const axisSchema = z.enum(TASTE_AXES, { errorMap: () => ({ message: "not a known taste axis" }) });
const isoDateTime = z.string().datetime({ offset: true, message: "not an ISO 8601 datetime" });

export const tasteLeaningSchema = z
  .object({
    axis: axisSchema,
    value: z.string().min(1).max(20),
    strength: z.enum(["tentative", "confirmed"], { errorMap: () => ({ message: "must be tentative or confirmed" }) }),
    evidence: z.number().int().min(1),
    lastSeen: isoDateTime,
  })
  .strict()
  .superRefine((l, ctx) => {
    if (!axisValues(l.axis).includes(l.value)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["value"], message: `not a value of ${l.axis}` });
    }
  });
export type TasteLeaning = z.infer<typeof tasteLeaningSchema>;

export const tasteProfileSchema = z
  .object({
    version: z.literal(TASTE_PROFILE_VERSION),
    updatedAt: isoDateTime,
    leanings: z.array(tasteLeaningSchema).max(MAX_LEANINGS),
    passes: z.array(tasteLeaningSchema).max(MAX_PASSES),
    unknownAxes: z.array(axisSchema).max(MAX_UNKNOWN_AXES),
    evidenceCount: z.number().int().min(0),
  })
  .strict()
  .superRefine((t, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });
    const key = (l: TasteLeaning) => `${l.axis}=${l.value}`;
    const check = (list: TasteLeaning[], name: "leanings" | "passes") => {
      const seen = new Set<string>();
      list.forEach((l, i) => {
        if (seen.has(key(l))) issue([name, i], "repeats an axis and value already listed");
        seen.add(key(l));
        if (l.evidence > t.evidenceCount) issue([name, i, "evidence"], "exceeds the profile's evidenceCount");
      });
    };
    check(t.leanings, "leanings");
    check(t.passes, "passes");
    const leaned = new Set(t.leanings.map(key));
    t.passes.forEach((p, i) => {
      if (leaned.has(key(p))) issue(["passes", i], "is also a leaning: an axis and value can't be both chosen and ruled out");
    });
    const withEvidence = new Set([...t.leanings, ...t.passes].map((l) => l.axis));
    const unknown = new Set<string>();
    t.unknownAxes.forEach((a, i) => {
      if (unknown.has(a)) issue(["unknownAxes", i], "repeats an axis");
      unknown.add(a);
      if (withEvidence.has(a)) issue(["unknownAxes", i], "has a leaning or a pass, so it isn't unknown");
    });
  });
export type TasteProfile = z.infer<typeof tasteProfileSchema>;
