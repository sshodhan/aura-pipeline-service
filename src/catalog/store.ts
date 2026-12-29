/**
 * Inspiration catalog: loading, checks and review status
 *
 * Reads knowledge/catalog/, resolves every garment against the knowledge
 * vocabulary, and reports every problem it finds. A look's status comes from
 * decisions.json: only a decision made on the look's current hash counts, so
 * editing an approved look, or a garment or idea it uses, voids the approval. The
 * engine's tags (climates, formality, protection) are not in the hash: the reviewer
 * never reads them, and the filter always uses the current ones.
 *
 * Pure and key-free.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";

import { TEMPLATE_EXCLUDED, garmentIndex, type GarmentIndex } from "../engine/garments";
import type { GarmentDraft, OutfitDraft } from "../engine/outfit-types";
import { differingCoreSlots, genericWhyReason } from "../engine/outfit-validate";
import { LOCAL_CLAIM, TREND_CLAIM } from "../engine/validate";
import { AGE_COHORT_TEXT, type GarmentOption } from "../knowledge/schema";
import { byCodeUnit, canonical, type KnowledgeStore } from "../knowledge/store";
import {
  MIN_IDEA_DIFFERENCE,
  catalogGarmentSchema,
  decisionSchema,
  ideaSchema,
  manifestSchema,
  type AlternativeWeather,
  type CatalogDecision,
  type CatalogGarment,
  type CatalogIdea,
  type CatalogLook,
  type CatalogManifest,
  type CatalogPiece,
} from "./schema";

export const DEFAULT_CATALOG_DIR = resolve(__dirname, "../../knowledge/catalog");

/** A garment in a look, with its tags resolved. Its fields are those of the engine's own garment contract. */
export interface ResolvedPiece extends GarmentDraft {
  garmentId: string;
  pattern: CatalogGarment["pattern"];
  sleeve: CatalogGarment["sleeve"];
  hem: CatalogGarment["hem"];
  tags: GarmentOption;
}

/** One wearable version of a look: as written, or with an alternative's changes made. */
export interface LookVersion {
  /** Null for the look as written. */
  weather: AlternativeWeather | null;
  reason: string | null;
  pieces: ResolvedPiece[];
}

export const LOOK_STATUSES = ["draft", "approved", "needs_edit", "rejected"] as const;
export type LookStatus = (typeof LOOK_STATUSES)[number];

export interface ResolvedLook {
  id: string;
  /** Identity of everything a reviewer reads about this look. */
  hash: string;
  status: LookStatus;
  /** The decision behind the status, when there is one. */
  decision: CatalogDecision | null;
  /** The look was reviewed, then changed. */
  changedSinceReview: boolean;
  idea: Omit<CatalogIdea, "looks">;
  look: CatalogLook;
  /** The look as written, then its alternatives in order. */
  versions: LookVersion[];
}

export interface Catalog {
  manifest: CatalogManifest;
  /** Hash of all looks and their statuses; recorded with every retrieval. */
  version: string;
  looks: ResolvedLook[];
  garments: GarmentIndex;
}

export interface CatalogReadResult {
  catalog: Catalog | null;
  issues: string[];
}

const sha = (value: unknown) => createHash("sha256").update(JSON.stringify(canonical(value)), "utf8").digest("hex").slice(0, 16);

const zodIssues = (where: string, error: z.ZodError) => error.issues.map((i) => `${where}${i.path.length ? `.${i.path.join(".")}` : ""}: ${i.message}`);

/** A look as an engine outfit, so the engine's own checks can judge it. Strategy fields come from the idea. */
export function asOutfit(l: Pick<ResolvedLook, "idea" | "look">, version: LookVersion): OutfitDraft {
  return {
    role: "best_bet",
    aesthetic: l.idea.aesthetic,
    title: l.look.title,
    garments: version.pieces.map(({ garmentId: _g, pattern: _p, sleeve: _s, hem: _h, tags: _t, ...draft }) => draft),
    layering: l.look.note,
    proportionStrategy: l.idea.proportionIdea,
    colorStrategy: l.idea.colorIdea,
    textureStrategy: l.idea.detail,
    stylingRationale: l.idea.why,
    weatherNotes: version.reason ?? l.look.note,
    proTip: l.idea.detail,
    evidenceIds: l.idea.principles,
  };
}

function applyChanges(pieces: CatalogPiece[], changes: CatalogLook["alternatives"][number]["changes"], where: string, issues: string[]): CatalogPiece[] {
  const out = [...pieces];
  for (const c of changes) {
    if (c.replace === undefined) out.push(c.with!);
    else {
      const at = out.findIndex((p) => p.garment === c.replace);
      if (at < 0) issues.push(`${where}: replaces ${c.replace}, which the look does not have`);
      else if (c.with) out[at] = c.with;
      else out.splice(at, 1);
    }
  }
  return out;
}

const CLAIMS: [RegExp, string][] = [
  [TREND_CLAIM, "makes a trend claim"],
  [LOCAL_CLAIM, "makes a city or regional style claim"],
  [AGE_COHORT_TEXT, "names an age group"],
  [/\b(popular|best-?sell\w*|everyone|most people wear)\b/, "claims popularity"],
];

/** Every problem in one look's own content. What it suits is checked by src/catalog/situations.ts. */
function lookIssues(l: ResolvedLook): string[] {
  const issues: string[] = [];
  for (const v of l.versions) {
    const where = `${l.id}${v.weather ? ` (${v.weather})` : ""}`;
    const by = (category: string) => v.pieces.filter((p) => p.category === category);
    if (by("footwear").length !== 1) issues.push(`${where}: needs exactly one pair of footwear`);
    if (by("dress").length === 0 && (by("bottom").length !== 1 || !by("top").some((p) => p.layer !== "mid"))) issues.push(`${where}: needs a dress, or a top and one bottom`);
    if (by("outerwear").filter((p) => p.layer === "outer").length > 1) issues.push(`${where}: has two outer layers`);
    const ids = v.pieces.map((p) => p.garmentId);
    if (new Set(ids).size !== ids.length) issues.push(`${where}: uses a garment twice`);
    for (const p of v.pieces) {
      if (p.name.length > 80) issues.push(`${where}: "${p.name}" is longer than 80 characters`);
      const generic = genericWhyReason(p.why);
      if (generic) issues.push(`${where}: ${p.garmentId} reason ${generic}`);
      if (l.look.presentation !== "womens" && (p.category === "dress" || TEMPLATE_EXCLUDED.test(p.type))) issues.push(`${where}: ${p.type} is not in the ${l.look.presentation} range`);
    }
  }
  const { looks: _l, ...idea } = { looks: null, ...l.idea };
  const prose = [idea.title, idea.colorIdea, idea.proportionIdea, idea.detail, idea.why, l.look.title, l.look.note, ...l.versions.flatMap((v) => [v.reason ?? "", ...v.pieces.map((p) => p.why)])].join("\n").toLowerCase();
  for (const [pattern, message] of CLAIMS) if (pattern.test(prose)) issues.push(`${l.id}: ${message} ("${prose.match(pattern)![0]}")`);
  return issues;
}

/** Looks from one idea that differ too little. */
export function tooSimilar(looks: ResolvedLook[]): string[] {
  const issues: string[] = [];
  looks.forEach((a, i) => {
    for (const b of looks.slice(i + 1)) {
      const slots = differingCoreSlots(asOutfit(a, a.versions[0]!), asOutfit(b, b.versions[0]!));
      if (a.idea.id === b.idea.id && slots < MIN_IDEA_DIFFERENCE) issues.push(`${a.id} and ${b.id} differ in only ${slots} main piece(s)`);
      if (a.idea.id !== b.idea.id && slots === 0) issues.push(`${a.id} and ${b.id} have the same main pieces`);
    }
  });
  return issues;
}

/** The status a look's decisions give it. Later entries win; entries on another hash don't count. */
export function reviewStatus(lookId: string, hash: string, decisions: CatalogDecision[]): Pick<ResolvedLook, "status" | "decision" | "changedSinceReview"> {
  const own = decisions.filter((d) => d.lookId === lookId);
  const decision = own.filter((d) => d.lookHash === hash).at(-1) ?? null;
  const status: LookStatus = !decision ? "draft" : decision.decision === "approve" ? "approved" : decision.decision === "edit" ? "needs_edit" : "rejected";
  return { status, decision, changedSinceReview: !decision && own.length > 0 };
}

export function readCatalog(knowledge: KnowledgeStore, dir: string = DEFAULT_CATALOG_DIR): CatalogReadResult {
  const issues: string[] = [];
  const read = (file: string): unknown => {
    try {
      return JSON.parse(readFileSync(join(dir, file), "utf8"));
    } catch (error) {
      issues.push(`${file}: ${(error as Error).message}`);
      return undefined;
    }
  };
  const list = <T>(file: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>): T[] => {
    const raw = read(file);
    if (raw === undefined) return [];
    if (!Array.isArray(raw)) {
      issues.push(`${file}: expected an array`);
      return [];
    }
    return raw.flatMap((r, i) => {
      const p = schema.safeParse(r);
      if (!p.success) issues.push(...zodIssues(`${file}[${i}]`, p.error));
      return p.success ? [p.data] : [];
    });
  };

  const manifest = manifestSchema.safeParse(read("catalog.json"));
  if (!manifest.success) issues.push(...zodIssues("catalog.json", manifest.error));
  const garments = list("garments.json", catalogGarmentSchema);
  const decisions = list("decisions.json", decisionSchema);
  const ideaFiles = existsSync(join(dir, "ideas")) ? readdirSync(join(dir, "ideas")).filter((f) => f.endsWith(".json")).sort() : [];
  const ideas = ideaFiles.flatMap((f) => list(`ideas/${f}`, ideaSchema));

  const repeated = (kind: string, ids: string[]) => {
    for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) issues.push(`duplicate ${kind}: ${id}`);
  };
  repeated("garment id", garments.map((g) => g.id));
  repeated("garment type", garments.map((g) => g.type));
  repeated("idea id", ideas.map((i) => i.id));
  repeated("look id", ideas.flatMap((i) => i.looks.map((l) => l.id)));

  // Garment tags: the knowledge vocabulary's, or the entry's own when the vocabulary has no such type.
  const vocabulary = garmentIndex(knowledge);
  const byId = new Map<string, { garment: CatalogGarment; tags: GarmentOption }>();
  for (const garment of garments) {
    const known = vocabulary.get(garment.type);
    if (known && garment.tags) issues.push(`${garment.id}: "${garment.type}" is in the knowledge vocabulary, so its tags must come from there`);
    if (known?.sleeve && garment.sleeve) issues.push(`${garment.id}: the knowledge vocabulary gives its sleeve, so it must come from there`);
    if (known?.hem && garment.hem) issues.push(`${garment.id}: the knowledge vocabulary gives its hem, so it must come from there`);
    // The engine reads what a garment covers from its tags (src/engine/coverage.ts), so a new type's lengths go in them.
    const lengths = { ...(garment.sleeve && { sleeve: garment.sleeve }), ...(garment.hem && { hem: garment.hem }) };
    const tags = known ?? (garment.tags && { type: garment.type, ...garment.tags, ...lengths });
    if (!tags) {
      issues.push(`${garment.id}: "${garment.type}" is not in the knowledge vocabulary and has no tags`);
      continue;
    }
    const covers = tags.category === "top" || tags.category === "outerwear" || tags.category === "dress";
    const hems = tags.category === "bottom" || tags.category === "dress";
    const sleeve = known?.sleeve ?? garment.sleeve;
    const hem = known?.hem ?? garment.hem;
    if (covers !== (sleeve !== undefined)) issues.push(`${garment.id}: sleeve is ${covers ? "missing" : "not used on a " + tags.category}`);
    if (hems !== (hem !== undefined)) issues.push(`${garment.id}: hem is ${hems ? "missing" : "not used on a " + tags.category}`);
    byId.set(garment.id, { garment, tags });
  }

  const aesthetics = new Set(knowledge.aesthetics());
  const used = new Set<string>();
  const resolvePieces = (pieces: CatalogPiece[], where: string): ResolvedPiece[] =>
    pieces.flatMap((p) => {
      const g = byId.get(p.garment);
      used.add(p.garment);
      if (!g) {
        issues.push(`${where}: unknown garment ${p.garment}`);
        return [];
      }
      const { garment, tags } = g;
      return [
        {
          garmentId: garment.id, category: tags.category, layer: tags.layer ?? null, type: tags.type, name: `${p.color} ${tags.type}`, color: p.color,
          material: tags.material, fit: tags.fit, silhouette: garment.silhouette, why: p.why, pattern: garment.pattern, sleeve: tags.sleeve ?? garment.sleeve, hem: tags.hem ?? garment.hem, tags,
        },
      ];
    });

  const looks: ResolvedLook[] = [];
  for (const { looks: own, ...idea } of ideas) {
    if (!aesthetics.has(idea.aesthetic)) issues.push(`${idea.id}: unknown aesthetic ${idea.aesthetic}`);
    for (const id of idea.principles) if (knowledge.get(id)?.type !== "timeless_principle") issues.push(`${idea.id}: ${id} is not a timeless principle`);
    for (const look of own) {
      const versions: LookVersion[] = [
        { weather: null, reason: null, pieces: resolvePieces(look.pieces, look.id) },
        ...look.alternatives.map((a) => ({ weather: a.weather, reason: a.reason, pieces: resolvePieces(applyChanges(look.pieces, a.changes, `${look.id} (${a.weather})`, issues), look.id) })),
      ];
      // What the reviewer reads, and not the engine's tags: a new tag in the vocabulary must not void every approval.
      const shown = versions.map((v) => ({ ...v, pieces: v.pieces.map(({ tags: _t, ...piece }) => piece) }));
      const hash = sha({ idea, look, versions: shown });
      looks.push({ id: look.id, hash, ...reviewStatus(look.id, hash, decisions), idea, look, versions });
    }
  }
  for (const id of byId.keys()) if (!used.has(id)) issues.push(`${id}: no look uses this garment`);
  for (const d of decisions) if (!looks.some((l) => l.id === d.lookId)) issues.push(`decisions.json: ${d.lookId} is not a look`);
  issues.push(...looks.flatMap(lookIssues), ...tooSimilar(looks));

  looks.sort((a, b) => byCodeUnit(a.id, b.id));
  if (!manifest.success) return { catalog: null, issues };
  const index: GarmentIndex = new Map([...byId.values()].map(({ tags }) => [tags.type, tags]));
  return { catalog: { manifest: manifest.data, version: sha(looks.map((l) => [l.id, l.hash, l.status])), looks, garments: index }, issues };
}

/** Loads a valid catalog or throws with every problem found. */
export function loadCatalog(knowledge: KnowledgeStore, dir?: string): Catalog {
  const { catalog, issues } = readCatalog(knowledge, dir);
  if (!catalog || issues.length > 0) throw new Error(`The inspiration catalog is invalid:\n- ${issues.join("\n- ")}`);
  return catalog;
}
