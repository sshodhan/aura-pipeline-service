/**
 * Inspiration catalog: record schemas (docs/INSPIRATION_CATALOG.md)
 *
 * A look is a complete outfit built on one **styling idea**: a color idea, a
 * proportion idea, the one detail that makes it, and why it works. The idea is
 * the point. A list of garments without one was tried in the app's lab and read
 * as generic (docs/INSPIRATION_CATALOG_PLAN.md).
 *
 * Garments reuse the knowledge vocabulary: an entry whose type is already in an
 * aesthetic reference carries no tags of its own, so its climates, formality and
 * weather protection have one definition. Only types the vocabulary lacks bring
 * their own, in the same `garmentOptionSchema`.
 *
 * Approval is never written on a look. It lives in decisions.json, tied to the
 * hash of what the reviewer read (src/catalog/store.ts).
 *
 * Pure and key-free.
 */

import { z } from "zod";

import { GARMENT_HEMS, GARMENT_SLEEVES, garmentOptionSchema, isoDate, plainText, slug, term } from "../knowledge/schema";

export const CATALOG_SCHEMA_VERSION = 1 as const;

export const CATALOG_THEMES = ["classic", "minimalist", "contemporary", "expressive"] as const;
export type CatalogTheme = (typeof CATALOG_THEMES)[number];

/** How the clothes are cut, not who may wear them. "either" suits both ranges. */
export const PRESENTATIONS = ["womens", "menswear", "either"] as const;
export type Presentation = (typeof PRESENTATIONS)[number];

/** The kinds of occasion a look is made for. Each covers several engine occasion kinds (src/catalog/retrieve.ts). */
export const SETTINGS = ["work", "everyday", "social"] as const;
export type Setting = (typeof SETTINGS)[number];

export const PATTERNS = ["solid", "stripe", "check", "floral", "print", "texture", "color-block"] as const;

export const COLOR_KINDS = ["tonal", "one-accent", "contrast", "neutral-mix", "analogous", "print-led"] as const;
export type ColorKind = (typeof COLOR_KINDS)[number];

/** Weather an alternative makes the look right for. */
export const ALTERNATIVE_WEATHER = ["rain", "cold", "mild"] as const;
export type AlternativeWeather = (typeof ALTERNATIVE_WEATHER)[number];

/** Two looks from one idea must differ in this many core slots. A new color alone is not a new look. */
export const MIN_IDEA_DIFFERENCE = 2;

export const catalogGarmentSchema = z
  .object({
    id: slug,
    /** Garment type without color, as in the knowledge vocabulary. */
    type: term,
    silhouette: plainText(3, 60),
    pattern: z.enum(PATTERNS),
    /** Tops, dresses and layers. Only when the knowledge vocabulary doesn't say: it has none for layers. */
    sleeve: z.enum(GARMENT_SLEEVES).optional(),
    /** Bottoms and dresses. Only for a type the knowledge vocabulary lacks. */
    hem: z.enum(GARMENT_HEMS).optional(),
    /** Only for a type the knowledge vocabulary lacks. */
    tags: garmentOptionSchema.omit({ type: true, sleeve: true, hem: true }).optional(),
  })
  .strict();
export type CatalogGarment = z.infer<typeof catalogGarmentSchema>;

const color = z.string().min(3).max(40).regex(/^[a-z][a-z ,-]*$/, "lowercase color");

export const pieceSchema = z.object({ garment: slug, color, why: plainText(10, 240) }).strict();
export type CatalogPiece = z.infer<typeof pieceSchema>;

export const alternativeSchema = z
  .object({
    weather: z.enum(ALTERNATIVE_WEATHER),
    reason: plainText(10, 240),
    /** Each change replaces a garment, adds one (no `replace`) or removes one (no `with`). */
    changes: z
      .array(
        z
          .object({ replace: slug.optional(), with: pieceSchema.optional() })
          .strict()
          .refine((c) => c.replace !== undefined || c.with !== undefined, "a change must replace, add or remove a garment")
      )
      .min(1)
      .max(4),
  })
  .strict();
export type CatalogAlternative = z.infer<typeof alternativeSchema>;

export const lookSchema = z
  .object({
    id: slug,
    title: plainText(3, 80),
    presentation: z.enum(PRESENTATIONS),
    settings: z.array(z.enum(SETTINGS)).min(1),
    /** What this look does differently from the idea's others. */
    note: plainText(10, 160),
    pieces: z.array(pieceSchema).min(3).max(7),
    alternatives: z.array(alternativeSchema).max(3),
  })
  .strict();
export type CatalogLook = z.infer<typeof lookSchema>;

export const ideaSchema = z
  .object({
    id: slug,
    title: plainText(3, 80),
    theme: z.enum(CATALOG_THEMES),
    /** An aesthetic the knowledge store defines. */
    aesthetic: slug,
    colorKind: z.enum(COLOR_KINDS),
    colorIdea: plainText(20, 240),
    proportionIdea: plainText(20, 240),
    detail: plainText(10, 240),
    why: plainText(20, 300),
    /** Timeless principles from the knowledge store that the idea rests on. */
    principles: z.array(slug).min(1).max(5),
    looks: z.array(lookSchema).min(1).max(6),
  })
  .strict();
export type CatalogIdea = z.infer<typeof ideaSchema>;

/** Where the looks came from and what may be done with them. Applies to every look. */
export const manifestSchema = z
  .object({
    schemaVersion: z.literal(CATALOG_SCHEMA_VERSION),
    provenance: z
      .object({
        sourceType: z.literal("aura_original"),
        draftedBy: z.string().min(1).max(120),
        draftedOn: isoDate,
        /** Aura's own judgment. A look observed in the world would need a cited source and is not supported yet. */
        basis: z.literal("editorial_judgment"),
        sourcesRead: z.array(z.string().min(1).max(120)),
        rights: z.string().min(1).max(400),
        limits: z.string().min(1).max(400),
      })
      .strict(),
  })
  .strict();
export type CatalogManifest = z.infer<typeof manifestSchema>;

export const DECISIONS = ["approve", "edit", "reject"] as const;

/**
 * One recorded decision. This repository is public, so a decision carries a reviewer
 * code and no reason: the person's name and comments stay in the sheet the owner keeps.
 * The schema is strict, so a name or a `reason` in decisions.json fails the check.
 */
export const decisionSchema = z
  .object({
    lookId: slug,
    /** Hash of the look as the reviewer read it. A later change to the look voids the decision. */
    lookHash: z.string().regex(/^[0-9a-f]{16}$/),
    decision: z.enum(DECISIONS),
    reviewer: z.string().regex(/^stylist-[1-9]\d{0,2}$/, 'the reviewer must be a code such as "stylist-1", never a name'),
    decidedOn: isoDate,
  })
  .strict();
export type CatalogDecision = z.infer<typeof decisionSchema>;
