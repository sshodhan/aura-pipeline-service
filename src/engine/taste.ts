/**
 * TasteProfile v1, contract `taste-1` (Phase 5, taste loop S1): the service's mirror of the app's draft
 *
 * The app learns a person's taste on the device and owns this contract. The
 * service mirrors it with this schema and JSON fixtures (fixtures/taste/),
 * never by importing app code (docs/TASTE_PROFILE_CONTRACT.md). Every value is a
 * closed enum, so a profile carries no free text: it can't smuggle instructions
 * to a model, and it names garments only by the app's own families and shapes.
 * Those come from the versioned classifier data (data/garment-families-1.json),
 * so the contract and the classifier can't list different values.
 *
 * Status: DRAFT until the app freezes the contract. There is no palette axis yet;
 * it waits on the app's decision.
 *
 * Pure and key-free.
 */

import { createHash } from "node:crypto";

import { z } from "zod";

import GARMENT_FAMILIES from "./data/garment-families-1.json";

export const TASTE_CONTRACT_ID = "taste-1" as const;
export const TASTE_PROFILE_VERSION = 1 as const;
/** "draft" until the app freezes the contract; then the fixtures are updated and this is dropped. */
export const TASTE_CONTRACT_STATUS = "draft" as const;

/** The app's four garment fields (its consumer slots). */
export const TASTE_FIELDS = ["baseLayer", "lowerBody", "outerwear", "footwear"] as const;
export type TasteField = (typeof TASTE_FIELDS)[number];

/** The classifier could not name a field's family or silhouette. The contract accepts it, but it says nothing about taste. */
export const UNSPECIFIED = "unspecified" as const;

/** The app's garment families per field, in classifier order. */
export const FAMILIES = Object.fromEntries(
  TASTE_FIELDS.map((field) => [field, GARMENT_FAMILIES.families[field].map((f) => f.family)])
) as unknown as Record<TasteField, readonly string[]>;

/** The app's silhouettes, shared by every field, in group order (fit, leg, neckline, closure). */
export const SILHOUETTES: readonly string[] = GARMENT_FAMILIES.silhouetteGroups.flatMap((g) => g.values.map((v) => v.value));

/** Contract order. Where order matters (which unknown axis to vary), this one decides, not the request's. */
export const TASTE_AXES = [
  "baseLayer.family",
  "baseLayer.silhouette",
  "lowerBody.family",
  "lowerBody.silhouette",
  "outerwear.family",
  "outerwear.silhouette",
  "footwear.family",
  "footwear.silhouette",
] as const;
export type TasteAxis = (typeof TASTE_AXES)[number];

/** The field an axis describes. */
export const axisField = (axis: TasteAxis): TasteField => axis.split(".")[0] as TasteField;

/** The closed set of values an axis accepts, `unspecified` included. */
export function axisValues(axis: TasteAxis): readonly string[] {
  return [...(axis.endsWith(".family") ? FAMILIES[axisField(axis)] : SILHOUETTES), UNSPECIFIED];
}

export const MAX_LEANINGS = 6;
export const MAX_PASSES = 6;
export const MAX_UNKNOWN_AXES = 4;
export const MAX_VALUE_LENGTH = 40;

// Messages never quote the rejected value: request text is untrusted and errors are returned to the caller.
const axisSchema = z.enum(TASTE_AXES, { errorMap: () => ({ message: "not a known taste axis" }) });
const isoDateTime = z.string().datetime({ offset: true, message: "not an ISO 8601 datetime" });

export const tasteLeaningSchema = z
  .object({
    axis: axisSchema,
    value: z.string().min(1).max(MAX_VALUE_LENGTH),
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

/** Whether a leaning or pass names something a person can like or rule out. The engine never acts on one that doesn't. */
export const namesATaste = (l: Pick<TasteLeaning, "value">): boolean => l.value !== UNSPECIFIED;

const leaningKey = (l: Pick<TasteLeaning, "axis" | "value">) => `${l.axis}=${l.value}`;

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
    const check = (list: TasteLeaning[], name: "leanings" | "passes") => {
      const seen = new Set<string>();
      list.forEach((l, i) => {
        if (seen.has(leaningKey(l))) issue([name, i], "repeats an axis and value already listed");
        seen.add(leaningKey(l));
        if (l.evidence > t.evidenceCount) issue([name, i, "evidence"], "exceeds the profile's evidenceCount");
      });
    };
    check(t.leanings, "leanings");
    check(t.passes, "passes");
    const leaned = new Set(t.leanings.map(leaningKey));
    t.passes.forEach((p, i) => {
      if (leaned.has(leaningKey(p))) issue(["passes", i], "is also a leaning: an axis and value can't be both chosen and ruled out");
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

/** Contract order for leanings and passes: by axis, then value. */
export const compareLeanings = (a: Pick<TasteLeaning, "axis" | "value">, b: Pick<TasteLeaning, "axis" | "value">): number =>
  TASTE_AXES.indexOf(a.axis) - TASTE_AXES.indexOf(b.axis) || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0);

/**
 * Stable identity of a profile's contents: the same leanings, passes and axes in any order hash the same.
 * Everything is covered, timestamps included, so a re-synced profile is a new identity.
 */
export function tasteHash(t: TasteProfile): string {
  const leaning = (l: TasteLeaning) => [l.axis, l.value, l.strength, l.evidence, l.lastSeen];
  const canonical = [
    t.version,
    t.updatedAt,
    [...t.leanings].sort(compareLeanings).map(leaning),
    [...t.passes].sort(compareLeanings).map(leaning),
    [...t.unknownAxes].sort((a, b) => TASTE_AXES.indexOf(a) - TASTE_AXES.indexOf(b)),
    t.evidenceCount,
  ];
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex").slice(0, 16);
}
