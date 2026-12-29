/**
 * Inspiration catalog: the stylist's review sheet
 *
 * One row per look, with everything the reviewer needs to judge it and two empty
 * columns to fill in: the decision and the reason. The sheet carries each look's
 * hash, so a decision made on an old sheet is refused rather than applied to a look
 * that has since changed. The reasons are checked for but never recorded, because this
 * repository is public (src/catalog/schema.ts).
 *
 * Pure and key-free.
 */

import { toCsv } from "../engine/recommend-runner";
import type { KnowledgeStore } from "../knowledge/store";
import { DECISIONS, decisionSchema, type CatalogDecision } from "./schema";
import { PILOT_CLIMATES, suits } from "./situations";
import type { Catalog, LookVersion, ResolvedLook } from "./store";

export const REVIEW_COLUMNS = [
  "decision (approve, edit or reject)", "reason (needed for edit and reject)", "look", "idea", "for", "occasions", "works in", "what it does differently",
  "pieces", "color idea", "proportion idea", "the detail that makes it", "why it works", "weather changes", "status", "look id", "look hash",
] as const;

const RANGE_LABEL = { womens: "women's", menswear: "menswear", either: "either" } as const;

const pieceLines = (v: LookVersion) => v.pieces.map((p) => `${p.name}: ${p.why}`).join("\n");

/** What an alternative changes, in words. */
export function changesText(l: ResolvedLook, v: LookVersion): string {
  const before = new Set(l.versions[0]!.pieces.map((p) => p.name));
  const after = new Set(v.pieces.map((p) => p.name));
  const added = v.pieces.filter((p) => !before.has(p.name)).map((p) => p.name);
  const removed = [...before].filter((n) => !after.has(n));
  return [v.reason, added.length > 0 && `Add ${added.join(", ")}.`, removed.length > 0 && `Leave out ${removed.join(", ")}.`].filter(Boolean).join(" ");
}

export function reviewSheet(catalog: Catalog, knowledge: KnowledgeStore): string {
  const looks = [...catalog.looks].sort((a, b) => (a.idea.theme + a.idea.id < b.idea.theme + b.idea.id ? -1 : a.idea.id === b.idea.id ? 0 : 1));
  return toCsv(
    REVIEW_COLUMNS,
    looks.map((l) => [
      "", "", l.look.title, l.idea.title, RANGE_LABEL[l.look.presentation], l.look.settings.join(", "),
      [...new Set(suits(l, catalog, knowledge).map((s) => `${PILOT_CLIMATES[s.climate].label}${s.alternative ? " with changes" : ""}`))].join("; "),
      l.look.note, pieceLines(l.versions[0]!), l.idea.colorIdea, l.idea.proportionIdea, l.idea.detail, l.idea.why,
      l.versions.slice(1).map((v) => `${v.weather}: ${changesText(l, v)}`).join("\n"), l.status, l.id, l.hash,
    ])
  );
}

/** Parses CSV with quoted cells, as spreadsheets export it. */
export function parseCsv(text: string, separator = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') cell += s[++i]!;
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === separator) (row.push(cell), (cell = ""));
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      rows.push([...row, cell]);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length > 0) rows.push([...row, cell]);
  return rows.filter((r) => r.some((x) => x.trim() !== ""));
}

export interface ImportedReview {
  decisions: CatalogDecision[];
  /** Rows left blank. */
  undecided: number;
  issues: string[];
}

/** Excel separates cells with semicolons in many countries, and with tabs in its text format. */
function readSheet(text: string): string[][] {
  const read = [",", ";", "\t"].map((separator) => parseCsv(text, separator));
  return read.find(([header = []]) => header.some((h) => h.trim().toLowerCase() === "look id")) ?? read[0]!;
}

/** Reads a completed sheet. Nothing is applied when any row has a problem. */
export function readReview(csv: string, catalog: Catalog, reviewer: string, decidedOn: string): ImportedReview {
  if (csv.startsWith("PK")) return { decisions: [], undecided: 0, issues: ["this is a spreadsheet file; open it and save it as CSV first"] };
  const [header = [], ...rows] = readSheet(csv);
  const issues: string[] = [];
  const at = (prefix: string) => {
    const i = header.findIndex((h) => h.trim().toLowerCase().startsWith(prefix));
    if (i < 0) issues.push(`the sheet has no "${prefix}" column`);
    return i;
  };
  const [decisionAt, reasonAt, idAt, hashAt] = [at("decision"), at("reason"), at("look id"), at("look hash")];
  if (issues.length > 0) return { decisions: [], undecided: 0, issues };

  const decisions: CatalogDecision[] = [];
  const seen = new Set<string>();
  let undecided = 0;
  for (const row of rows) {
    const cell = (i: number) => (row[i] ?? "").trim();
    const lookId = cell(idAt);
    const word = cell(decisionAt).toLowerCase();
    if (word === "") {
      undecided++;
      continue;
    }
    const look = catalog.looks.find((l) => l.id === lookId);
    if (!look) issues.push(`${lookId || "(no look id)"}: not a look in the catalog`);
    else if (seen.has(lookId)) issues.push(`${lookId}: decided twice in one sheet`);
    else if (look.hash !== cell(hashAt)) issues.push(`${lookId}: the look changed after this sheet was made; review it again`);
    else {
      const parsed = decisionSchema.safeParse({ lookId, lookHash: look.hash, decision: DECISIONS.find((d) => word === d || word === `${d}d` || word === `${d}ed`) ?? word, reviewer, decidedOn });
      if (parsed.success && parsed.data.decision !== "approve" && cell(reasonAt) === "") issues.push(`${lookId}: an edit or a rejection needs a reason`);
      else if (parsed.success) decisions.push(parsed.data);
      else issues.push(`${lookId}: ${parsed.error.issues.map((i) => i.message).join("; ")}`);
    }
    seen.add(lookId);
  }
  return { decisions: issues.length > 0 ? [] : decisions, undecided, issues };
}
