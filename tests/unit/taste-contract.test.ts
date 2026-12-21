import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  FAMILIES,
  PALETTE_VALUES,
  SILHOUETTES,
  TASTE_AXES,
  TASTE_CONTRACT_STATUS,
  TASTE_FIELDS,
  UNSPECIFIED,
  axisValues,
  tasteProfileSchema,
} from "../../src/engine/taste";

const DIR = join(__dirname, "../fixtures/taste");
const load = (kind: "valid" | "invalid") =>
  readdirSync(join(DIR, kind))
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(DIR, kind, f), "utf8")) as { name: string; expectPath?: string; taste: unknown });

const valid = load("valid");
const invalid = load("invalid");

describe("TasteProfile v1 contract (draft mirror of the app's)", () => {
  it("is marked draft until the app's phase B freezes it", () => {
    expect(TASTE_CONTRACT_STATUS).toBe("draft");
  });

  it("has the six fixtures the plan names", () => {
    expect(valid.map((f) => f.name).sort()).toEqual(["cold-start", "confirmed", "one-tentative", "palette-avoid-conflict", "teen", "unknown-axes-only"]);
  });

  it.each(valid.map((f) => [f.name, f.taste] as const))("accepts the %s fixture", (_name, taste) => {
    const parsed = tasteProfileSchema.safeParse(taste);
    expect(parsed.success, parsed.success ? "" : JSON.stringify(parsed.error.issues)).toBe(true);
  });

  it.each(invalid.map((f) => [f.name, f.expectPath!, f.taste] as const))("rejects the %s fixture at %s", (_name, path, taste) => {
    const parsed = tasteProfileSchema.safeParse(taste);
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(parsed.error.issues.map((i) => i.path.join("."))).toContain(path);
  });

  it("never quotes a rejected value back in its error messages", () => {
    for (const f of invalid) {
      const parsed = tasteProfileSchema.safeParse(f.taste);
      if (parsed.success) continue;
      const messages = parsed.error.issues.map((i) => i.message).join(" | ");
      for (const leaked of ["something comfy", "crocs", "hat.family", "accessory.family", "she loves", "prefers bold", "yesterday", "strong"]) {
        expect(messages, f.name).not.toContain(leaked);
      }
    }
  });

  it("mirrors the app's field and value tables exactly (a drift here means the app changed its draft)", () => {
    expect(TASTE_FIELDS).toEqual(["baseLayer", "lowerBody", "outerwear", "footwear"]);
    expect(FAMILIES.baseLayer).toEqual(["dress", "bodysuit", "hoodie", "sweatshirt", "polo", "tee", "cardigan", "vest", "shirt", "tank", "knit", "top"]);
    expect(FAMILIES.lowerBody).toEqual(["shorts", "skirt", "leggings", "joggers", "jeans", "chinos", "trousers", "dress", "jumpsuit"]);
    expect(FAMILIES.outerwear).toEqual(["bolero", "blazer", "cardigan", "overshirt", "hoodie", "vest", "bomber", "trench", "parka", "puffer", "coat", "jacket", "knit"]);
    expect(FAMILIES.footwear).toEqual(["slingbacks", "mary-janes", "sneakers", "boots", "loafers", "lace-ups", "flats", "sandals", "mules", "heels"]);
    expect(SILHOUETTES).toEqual(["fitted", "relaxed", "oversized", "wide", "straight", "flared", "tapered", "crew", "vneck", "turtleneck", "single", "double"]);
  });

  it("gives every field a family and a silhouette axis, plus the provisional palette axis, each accepting unspecified", () => {
    expect(TASTE_AXES).toEqual([...TASTE_FIELDS.flatMap((f) => [`${f}.family`, `${f}.silhouette`]), "palette"]);
    for (const axis of TASTE_AXES) expect(axisValues(axis)).toContain(UNSPECIFIED);
    expect(axisValues("palette")).toEqual([...PALETTE_VALUES, UNSPECIFIED]);
  });

  it("accepts every listed value on its own axis and nowhere else it isn't listed", () => {
    const leaning = (axis: string, value: string) => ({
      version: 1,
      updatedAt: "2026-12-20T18:00:00Z",
      leanings: [{ axis, value, strength: "confirmed", evidence: 1, lastSeen: "2026-12-20T18:00:00Z" }],
      passes: [],
      unknownAxes: [],
      evidenceCount: 1,
    });
    for (const axis of TASTE_AXES) {
      for (const value of axisValues(axis)) expect(tasteProfileSchema.safeParse(leaning(axis, value)).success, `${axis}=${value}`).toBe(true);
    }
    expect(tasteProfileSchema.safeParse(leaning("footwear.family", "trench")).success).toBe(false);
    expect(tasteProfileSchema.safeParse(leaning("outerwear.silhouette", "loafers")).success).toBe(false);
  });
});
