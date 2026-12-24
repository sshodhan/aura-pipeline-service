import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  FAMILIES,
  MAX_VALUE_LENGTH,
  SILHOUETTES,
  TASTE_AXES,
  TASTE_CONTRACT_ID,
  TASTE_CONTRACT_STATUS,
  TASTE_FIELDS,
  UNSPECIFIED,
  axisValues,
  tasteHash,
  tasteProfileSchema,
} from "../../src/engine/taste";
import { TASTE_FIXTURES, leaning as leaningOf, profile, tasteFixture } from "./taste-helpers";

const DIR = join(__dirname, "../../fixtures/taste");
const load = (kind: "valid" | "invalid") =>
  readdirSync(join(DIR, kind))
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(DIR, kind, f), "utf8")) as { name: string; expectPath?: string; taste: unknown });

const valid = load("valid");
const invalid = load("invalid");

describe("TasteProfile v1 contract, taste-1 (draft mirror of the app's)", () => {
  it("is taste-1, marked draft until the app freezes it", () => {
    expect(TASTE_CONTRACT_ID).toBe("taste-1");
    expect(TASTE_CONTRACT_STATUS).toBe("draft");
  });

  it("has the cold, lean and conflict fixtures the brief names, and the three invalid cases it asks for", () => {
    expect(valid.map((f) => f.name).sort()).toEqual([...TASTE_FIXTURES].sort());
    expect(invalid.map((f) => f.name)).toEqual(expect.arrayContaining(["free-text-value", "unknown-value", "seven-leanings"]));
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
      for (const leaked of ["something comfy", "crocs", "hat.family", "accessory.family", "she loves", "prefers bold", "yesterday", "strong", "navy", "heavyweight"]) {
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

  it("gives every field a family and a silhouette axis, each accepting unspecified, and no palette axis yet", () => {
    expect(TASTE_AXES).toEqual(TASTE_FIELDS.flatMap((f) => [`${f}.family`, `${f}.silhouette`]));
    for (const axis of TASTE_AXES) {
      expect(axisValues(axis)).toContain(UNSPECIFIED);
      for (const v of axisValues(axis)) expect(v.length).toBeLessThanOrEqual(MAX_VALUE_LENGTH);
    }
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

describe("tasteHash: a profile's identity", () => {
  const lean = tasteFixture("lean").taste;

  it("ignores the order of leanings, passes and axes", () => {
    const shuffled = { ...lean, leanings: [...lean.leanings].reverse(), unknownAxes: [...lean.unknownAxes].reverse() };
    expect(tasteHash(shuffled)).toBe(tasteHash(lean));
    expect(tasteHash(lean)).toMatch(/^[0-9a-f]{16}$/);
  });

  it("changes with any content: value, strength, evidence, timestamps, passes, axes and counts", () => {
    const first = lean.leanings[0]!;
    const withFirst = (patch: Partial<typeof first>) => ({ ...lean, leanings: [{ ...first, ...patch }, ...lean.leanings.slice(1)] });
    const variants = [
      withFirst({ value: "jeans" }),
      withFirst({ strength: "tentative" }),
      withFirst({ evidence: 5 }),
      withFirst({ lastSeen: "2026-12-21T18:00:00Z" }),
      { ...lean, updatedAt: "2026-12-21T18:00:00Z" },
      { ...lean, passes: [] },
      { ...lean, unknownAxes: lean.unknownAxes.slice(1) },
      { ...lean, evidenceCount: 14 },
    ];
    const hashes = [lean, ...variants].map(tasteHash);
    expect(new Set(hashes).size).toBe(hashes.length);
    // A leaning and a pass on the same value are different contents.
    const l = leaningOf("footwear.family", "boots");
    expect(tasteHash(profile([l]))).not.toBe(tasteHash(profile([], [l])));
  });
});
