/**
 * Weekly research: the queue, the proposal checks, the diff and the cost estimate
 *
 * A dry run over files. It turns gaps into research tasks, checks proposals a person or a tool wrote, says what
 * changed since the last run and estimates the effort. Nothing here fetches a page, calls a model, edits the corpus
 * or approves anything: the best a proposal can reach is "ready for an editor".
 *
 * Proposals live outside knowledge/evidence, so generation can't read them. Their text is untrusted: the report
 * carries ids and reason codes only, never a proposal's own words.
 *
 * Pure and key-free. Deterministic for the same inputs and date.
 */

import { createHash } from "node:crypto";

import { z } from "zod";

import { assessFreshness } from "./freshness";
import { regionForCity } from "./regions";
import { GLOBAL_REGION, evidenceSchema, isoDate, situationalSchema, slug, sourceSchema, type FashionEvidence, type KnowledgeSource } from "./schema";
import { awaitsApproval, byCodeUnit, canonical, type KnowledgeStore } from "./store";

const DAY_MS = 86_400_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

// =============================================================================
// Permitted sources
// =============================================================================

export const permittedSourcesSchema = z
  .object({
    schemaVersion: z.literal("permitted-sources-1"),
    listVersion: slug,
    sources: z.array(
      z
        .object({
          sourceId: slug,
          /** "candidate" may be read by a person to decide; no record may cite it yet. */
          status: z.enum(["permitted", "candidate", "refused"]),
          /** A cited URL must sit under one of these. Each ends in "/", so a look-alike host can't match. */
          urlPrefixes: z.array(z.string().url().regex(/^https:\/\/[^/]+\/(.*\/)?$/, "https, ending in /")),
          note: z.string().min(1).max(300),
        })
        .strict()
    ),
  })
  .strict()
  .refine((l) => new Set(l.sources.map((s) => s.sourceId)).size === l.sources.length, "source ids must not repeat");
export type PermittedSources = z.infer<typeof permittedSourcesSchema>;

/** One address per page: no tracking parameters, fragment, "www." or final slash. */
export function canonicalUrl(url: string): string {
  const u = new URL(url);
  u.hash = "";
  for (const k of [...u.searchParams.keys()]) if (/^(utm_.*|fbclid|gclid)$/i.test(k)) u.searchParams.delete(k);
  u.searchParams.sort();
  return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}${u.search}`;
}

// =============================================================================
// Research queue
// =============================================================================

/** The part of a gap (src/harness/gaps.ts) the queue reads. */
export interface ResearchGap {
  id: string;
  tier: number;
  reason: string;
  closes: string;
  caseId: string;
  affected: number;
  slices: { cities: string[] };
  example: unknown;
}

export interface ResearchTask {
  id: string;
  gapId: string;
  tier: number;
  reason: string;
  caseId: string;
  /** The place to research, or "global" for guidance that holds anywhere. */
  region: string;
  /** Requests this gap affected in the gap report. */
  affected: number;
  example: unknown;
}

/** Cities researched in the pilot. Any other place stays an open gap. It never borrows a neighbor's evidence. */
export const PILOT_REGIONS: readonly string[] = ["seattle-wa", "new-york-ny", "los-angeles-ca"];
const PLACE_REASONS: ReadonlySet<string> = new Set(["no_regional_evidence", "no_contemporary_evidence"]);

export interface ResearchQueue {
  tasks: ResearchTask[];
  /** Tasks past the weekly limit, in order. */
  deferred: string[];
  /** Places with a gap that the pilot doesn't cover. */
  unresearchedRegions: string[];
  /** Gaps research can't close, by who can. Worst first: an impossible look comes before any new trend. */
  handoffs: { closes: string; gapIds: string[] }[];
}

export function buildQueue(gaps: readonly ResearchGap[], limit: number): ResearchQueue {
  const ranked = [...gaps].sort((a, b) => a.tier - b.tier || b.affected - a.affected || byCodeUnit(a.id, b.id));
  const outside = new Set<string>();
  const tasks = ranked
    .filter((g) => g.closes === "research")
    .flatMap((g): ResearchTask[] => {
      const base = { gapId: g.id, tier: g.tier, reason: g.reason, caseId: g.caseId, affected: g.affected, example: g.example };
      if (!PLACE_REASONS.has(g.reason)) return [{ id: g.id, ...base, region: GLOBAL_REGION }];
      const regions = [...new Set(g.slices.cities.map(regionForCity))];
      regions.filter((r) => !PILOT_REGIONS.includes(r)).forEach((r) => outside.add(r));
      return regions.filter((r) => PILOT_REGIONS.includes(r)).map((region) => ({ id: `${g.id}:${region}`, ...base, region }));
    });
  const handoffs = new Map<string, string[]>();
  for (const g of ranked) if (g.closes !== "research") handoffs.set(g.closes, [...(handoffs.get(g.closes) ?? []), g.id]);
  return {
    tasks: tasks.slice(0, limit),
    deferred: tasks.slice(limit).map((t) => t.id),
    unresearchedRegions: [...outside].sort(byCodeUnit),
    handoffs: [...handoffs].map(([closes, gapIds]) => ({ closes, gapIds })),
  };
}

// =============================================================================
// Proposals
// =============================================================================

export const PROPOSAL_ISSUES = [
  "invalid_proposal", "duplicate_proposal", "unknown_gap", "source_unknown", "source_changed", "source_not_permitted", "rights_unclear",
  "claims_approval", "not_checked", "not_current", "number_without_dataset", "unsupported_authority", "contradicted",
  "needs_second_publisher", "forecast_only", "shares_a_page", "changes_existing_record",
] as const;
export type ProposalIssue = (typeof PROPOSAL_ISSUES)[number];
/** Things an editor should know that don't stop the proposal from reaching them. */
const NOTES: ReadonlySet<ProposalIssue> = new Set(["shares_a_page", "changes_existing_record"]);

const proposalSchema = z
  .object({
    id: slug,
    /** Gaps it answers, by id in the gap report. */
    gapIds: z.array(z.string().min(1).max(120)).min(1),
    /** The garment change, when it suits, substitutes, exceptions, a contrary example and what would disprove it. */
    idea: situationalSchema,
    /** The record as it would enter the corpus. */
    record: evidenceSchema,
    /** Sources the corpus doesn't have yet. */
    newSources: z.array(sourceSchema).max(4).default([]),
    rights: z.enum(["own_work", "paraphrase_permitted", "licensed", "unclear"]),
    /** A person's decision. It moves nothing into the corpus. */
    decision: z
      .object({ outcome: z.enum(["rejected", "needs_work"]), by: z.string().min(1).max(80), on: isoDate, reason: z.enum(PROPOSAL_ISSUES).or(z.enum(["not_useful", "already_covered", "poor_styling"])) })
      .strict()
      .optional(),
  })
  .strict()
  .refine((p) => !p.record.situational || JSON.stringify(canonical(p.record.situational)) === JSON.stringify(canonical(p.idea)), "record.situational must repeat the idea");
export type Proposal = z.infer<typeof proposalSchema>;

/** Each proposal is parsed on its own later, so one bad entry doesn't hide the rest. */
export const proposalFileSchema = z.object({ schemaVersion: z.literal("research-proposals-1"), batch: slug, proposals: z.array(z.unknown()).max(200) }).strict();
export type ProposalFile = z.infer<typeof proposalFileSchema>;

export interface ProposalReview {
  /** The proposal's id, or its position ("#3") when it has no usable one. */
  id: string;
  status: "blocked" | "ready_for_editor" | "needs_work" | "rejected";
  issues: ProposalIssue[];
  notes: ProposalIssue[];
}

const PLACE_OR_MOMENT: ReadonlySet<string> = new Set(["contemporary_observation", "regional_influence"]);
/** A share, multiple or percentage in prose. Hygiene: it catches the usual wording, not every number. */
const CLAIMED_NUMBER = /\b\d+(\.\d+)?\s?(%|percent\b|x\b|times\b)|\b(one|two|three|\d+) (in|out of) (three|four|five|ten|\d+)\b|\b(half|most|the majority) of\b/i;
const AUTHORITY = /\b(experts?|stylists|designers|studies|research|surveys?|data|everyone|locals|insiders) (all )?(say|says|agree|agrees|show|shows|confirm|confirms|recommend|recommends|prove|proves|wear|wears)\b/i;

const traitKey = (e: FashionEvidence) => (e.trait ? e.regions.map((r) => [r, e.trait!.occasionKind, e.trait!.axis, e.trait!.value].join("|")) : []);

export function reviewProposals(file: ProposalFile, store: KnowledgeStore, permitted: PermittedSources, options: { asOf: string; gapIds: readonly string[] }): ProposalReview[] {
  const parsed = file.proposals.map((raw) => proposalSchema.safeParse(raw));
  const valid = parsed.flatMap((p) => (p.success ? [p.data] : []));
  const open = valid.filter((p) => p.decision?.outcome !== "rejected");
  const list = new Map(permitted.sources.map((s) => [s.sourceId, s]));
  // Other live evidence a proposal can agree with, contradict or share a page with.
  const others = (p: Proposal) => [
    ...store.evidence.filter((e) => e.editorialStatus !== "historical" && e.id !== p.record.id && assessFreshness(e, options.asOf).validity === "current"),
    ...open.map((o) => o.record).filter((o) => o.id !== p.record.id && assessFreshness(o, options.asOf).validity === "current"),
  ];
  const sources = new Map<string, KnowledgeSource>([...open.flatMap((p) => p.newSources), ...store.sources].map((s) => [s.id, s]));

  const isPermitted = (e: FashionEvidence) =>
    e.provenance.every((c) => {
      const s = list.get(c.sourceId);
      return s?.status === "permitted" && (c.sourceUrl === undefined || s.urlPrefixes.some((u) => c.sourceUrl!.startsWith(u)));
    });
  const isRead = (e: FashionEvidence) =>
    e.sourceCheck?.status === "checked_against_source" && e.sourceCheck.method !== "excerpt_only" && e.provenance.every((c) => sources.get(c.sourceId)?.kind === "aura_editorial" || c.sourceUrl !== undefined);
  // store.ts checks this for released records; a proposal hasn't been released yet.
  const hasDataset = (e: FashionEvidence) => !e.measurement || sources.get(e.measurement.sourceId)?.kind === "dataset";
  // A record backs another one up only if it would pass the same source checks itself.
  const counts = (e: FashionEvidence) => isPermitted(e) && isRead(e) && hasDataset(e);

  return parsed.map((result, i): ProposalReview => {
    if (!result.success) {
      const raw = file.proposals[i] as { id?: unknown } | null;
      const id = slug.max(80).safeParse(raw && typeof raw === "object" ? raw.id : undefined);
      return { id: id.success ? id.data : `#${i + 1}`, status: "blocked", issues: ["invalid_proposal"], notes: [] };
    }
    const p = result.data;
    const e = p.record;
    const found = new Set<ProposalIssue>();
    if (valid.filter((o) => o.id === p.id || o.record.id === e.id).length > 1) found.add("duplicate_proposal");
    if (p.gapIds.some((g) => !options.gapIds.includes(g))) found.add("unknown_gap");
    if (e.editorialStatus !== "provisional") found.add("claims_approval");
    if (p.rights === "unclear") found.add("rights_unclear");
    if (store.get(e.id)) found.add("changes_existing_record");
    if (p.newSources.some((s) => { const known = store.source(s.id); return known !== undefined && JSON.stringify(canonical(known)) !== JSON.stringify(canonical(s)); })) found.add("source_changed");

    const cited = [...e.provenance.map((c) => c.sourceId), ...(e.measurement ? [e.measurement.sourceId] : [])];
    if (cited.some((id) => !sources.has(id))) found.add("source_unknown");
    if (!isPermitted(e) || cited.some((id) => list.get(id)?.status !== "permitted")) found.add("source_not_permitted");
    const external = e.basis !== "editorial_judgment";
    if (external && !isRead(e)) found.add("not_checked");
    // Aura's judgment can't lean on someone else's name, and an outside claim can't pose as Aura's judgment.
    if (!external && e.provenance.some((c) => sources.get(c.sourceId)?.kind !== "aura_editorial")) found.add("unsupported_authority");
    const g = p.idea;
    const prose = [e.title, e.summary, g.change, ...g.substitutes, ...g.exceptions, g.contraryExample, g.disprovedBy].join(" . ");
    if (!hasDataset(e) || (e.basis !== "measured" && CLAIMED_NUMBER.test(prose))) found.add("number_without_dataset");
    if (!external && AUTHORITY.test(prose)) found.add("unsupported_authority");
    if (assessFreshness(e, options.asOf).validity !== "current") found.add("not_current");

    const keys = new Set(traitKey(e));
    const same = others(p).filter((o) => traitKey(o).some((k) => keys.has(k)));
    if (same.some((o) => o.trait!.stance !== e.trait!.stance)) found.add("contradicted");
    const pages = new Set(e.provenance.flatMap((c) => (c.sourceUrl ? [canonicalUrl(c.sourceUrl)] : [])));
    if (others(p).some((o) => o.provenance.some((c) => c.sourceUrl && pages.has(canonicalUrl(c.sourceUrl))))) found.add("shares_a_page");
    if (PLACE_OR_MOMENT.has(e.type)) {
      const support = [e, ...same.filter((o) => o.trait!.stance === e.trait!.stance && counts(o))];
      const voices = support.flatMap((r) => r.provenance.map((c) => sources.get(c.sourceId))).filter((s): s is KnowledgeSource => s !== undefined && s.kind !== "aura_editorial");
      // The same page under two names is syndication, so it counts once.
      const pagesSeen = new Set(support.flatMap((r) => r.provenance.flatMap((c) => (c.sourceUrl ? [canonicalUrl(c.sourceUrl)] : []))));
      if (Math.min(new Set(voices.map((s) => s.publisher ?? s.id)).size, pagesSeen.size) < 2) found.add("needs_second_publisher");
      if (support.every((r) => r.sourceCohort?.signal === "forecast")) found.add("forecast_only");
    }

    const all = PROPOSAL_ISSUES.filter((x) => found.has(x));
    const issues = all.filter((x) => !NOTES.has(x));
    return { id: p.id, status: p.decision?.outcome ?? (issues.length > 0 ? "blocked" : "ready_for_editor"), issues, notes: all.filter((x) => NOTES.has(x)) };
  });
}

// =============================================================================
// Weekly diff
// =============================================================================

export const researchStateSchema = z
  .object({ schemaVersion: z.literal("research-state-1"), asOf: isoDate, knowledgeVersion: z.string().min(1), records: z.record(slug, z.string().regex(/^[0-9a-f]{64}$/)) })
  .strict();
export type ResearchState = z.infer<typeof researchStateSchema>;

/** A record's content, without the release label it carries. */
const recordHash = ({ knowledgeVersion: _, ...e }: FashionEvidence) => createHash("sha256").update(JSON.stringify(canonical(e)), "utf8").digest("hex");

export const captureState = (store: KnowledgeStore, asOf: string): ResearchState => ({
  schemaVersion: "research-state-1",
  asOf,
  knowledgeVersion: store.knowledgeVersion,
  records: Object.fromEntries([...store.evidence].sort((a, b) => byCodeUnit(a.id, b.id)).map((e) => [e.id, recordHash(e)])),
});

/** How far ahead to warn, in days: one missed week still leaves time to act. */
export const NOTICE_DAYS = 14;

export interface WeeklyDiff {
  /** Null on a first run: with nothing to compare to, nothing is called new. */
  since: { asOf: string; knowledgeVersion: string } | null;
  added: string[];
  changed: string[];
  removed: string[];
  reviewDue: string[];
  reviewDueSoon: string[];
  expiring: string[];
  expired: string[];
  /** Live records that disagree about one trait in one place. */
  conflicting: string[];
  awaitingApproval: string[];
  /** Durable records in use that no person has approved. */
  usedUnapproved: string[];
  /** Proposals a person rejected. */
  rejected: string[];
}

export function weeklyDiff(store: KnowledgeStore, previous: ResearchState | null, reviews: readonly ProposalReview[], asOf: string): WeeklyDiff {
  if (previous && previous.asOf > asOf) throw new Error(`the previous run (${previous.asOf}) is later than ${asOf}`);
  const now = captureState(store, asOf).records;
  const before = previous?.records ?? {};
  const soon = addDays(asOf, NOTICE_DAYS);
  const live = store.evidence.filter((e) => e.editorialStatus !== "historical").map((e) => ({ e, f: assessFreshness(e, asOf) }));
  const ids = (pick: (x: (typeof live)[number]) => boolean) => live.filter(pick).map((x) => x.e.id).sort(byCodeUnit);
  const current = live.filter((x) => x.f.validity === "current").map((x) => x.e);
  const conflicting = current.filter((e) => current.some((o) => o.trait && e.trait && o.trait.stance !== e.trait.stance && traitKey(o).some((k) => traitKey(e).includes(k))));
  return {
    since: previous && { asOf: previous.asOf, knowledgeVersion: previous.knowledgeVersion },
    added: previous ? Object.keys(now).filter((id) => !(id in before)) : [],
    changed: Object.keys(now).filter((id) => id in before && before[id] !== now[id]),
    removed: Object.keys(before).filter((id) => !(id in now)).sort(byCodeUnit),
    reviewDue: ids(({ f }) => f.review === "review_due" && f.validity !== "expired"),
    reviewDueSoon: ids(({ f }) => f.review === "current" && f.validity !== "expired" && f.reviewDueOn <= soon),
    expiring: ids(({ f }) => f.validity === "current" && f.validUntil !== undefined && f.validUntil <= soon),
    expired: ids(({ f }) => f.validity === "expired"),
    conflicting: conflicting.map((e) => e.id).sort(byCodeUnit),
    awaitingApproval: ids(({ e }) => awaitsApproval(e)),
    usedUnapproved: ids(({ e }) => e.editorialStatus === "provisional" && !awaitsApproval(e)),
    rejected: reviews.filter((r) => r.status === "rejected").map((r) => r.id).sort(byCodeUnit),
  };
}

// =============================================================================
// Cost
// =============================================================================

const amount = z.number().min(0);
export const costAssumptionsSchema = z
  .object({
    schemaVersion: z.literal("research-cost-1"),
    basis: z.string().min(1),
    rates: z.object({ inputPerMillionTokens: amount, outputPerMillionTokens: amount, perThousandSearches: amount, perJobMinute: amount, perStorageGbMonth: amount, perReviewHour: amount }).strict(),
    perDocument: z.object({ inputTokens: amount, outputTokens: amount, searches: amount }).strict(),
    batch: z.object({ documentsPerTask: amount, minutesPerTask: amount, minutesPerRecordReview: amount, jobMinutes: amount, storageGb: amount }).strict(),
    pilotMonth: z.object({ documents: amount, jobMinutes: amount, storageGb: amount, reviewMinutes: amount }).strict(),
    oneTime: z.array(z.string().min(1)),
  })
  .strict();
export type CostAssumptions = z.infer<typeof costAssumptionsSchema>;

export interface CostEstimate { documents: number; reviewMinutes: number; input: number; output: number; search: number; jobs: number; storage: number; review: number; total: number }

export function estimateCost(a: CostAssumptions, use: CostAssumptions["pilotMonth"]): CostEstimate {
  const cents = (n: number) => Math.round(n * 100) / 100;
  const lines = {
    input: cents((use.documents * a.perDocument.inputTokens * a.rates.inputPerMillionTokens) / 1e6),
    output: cents((use.documents * a.perDocument.outputTokens * a.rates.outputPerMillionTokens) / 1e6),
    search: cents((use.documents * a.perDocument.searches * a.rates.perThousandSearches) / 1000),
    jobs: cents(use.jobMinutes * a.rates.perJobMinute),
    storage: cents(use.storageGb * a.rates.perStorageGbMonth),
    review: cents((use.reviewMinutes / 60) * a.rates.perReviewHour),
  };
  return { documents: use.documents, reviewMinutes: use.reviewMinutes, ...lines, total: cents(Object.values(lines).reduce((x, y) => x + y, 0)) };
}

// =============================================================================
// The weekly report
// =============================================================================

export interface WeeklyReport {
  batch: string;
  asOf: string;
  knowledgeVersion: string;
  permittedListVersion: string;
  owners: { sources: string | null; approval: string | null };
  queue: ResearchQueue;
  proposals: ProposalReview[];
  diff: WeeklyDiff;
  cost: { basis: string; thisBatch: CostEstimate; pilotMonth: CostEstimate; oneTime: string[] };
}

export interface WeeklyInputs {
  batch: string;
  asOf: string;
  limit: number;
  gaps: readonly ResearchGap[];
  proposals: ProposalFile | null;
  permitted: PermittedSources;
  previous: ResearchState | null;
  costs: CostAssumptions;
  owners?: { sources?: string; approval?: string };
}

export function buildWeekly(store: KnowledgeStore, input: WeeklyInputs): WeeklyReport {
  const queue = buildQueue(input.gaps, input.limit);
  const proposals = input.proposals ? reviewProposals(input.proposals, store, input.permitted, { asOf: input.asOf, gapIds: input.gaps.map((g) => g.id) }) : [];
  const diff = weeklyDiff(store, input.previous, proposals, input.asOf);
  // Records an editor has to open this week, once each.
  const toReview = new Set([...diff.awaitingApproval, ...diff.reviewDue, ...diff.expiring, ...diff.conflicting]).size + proposals.filter((p) => p.status === "ready_for_editor").length;
  const b = input.costs.batch;
  return {
    batch: input.batch,
    asOf: input.asOf,
    knowledgeVersion: store.knowledgeVersion,
    permittedListVersion: input.permitted.listVersion,
    owners: { sources: input.owners?.sources ?? null, approval: input.owners?.approval ?? null },
    queue,
    proposals,
    diff,
    cost: {
      basis: input.costs.basis,
      thisBatch: estimateCost(input.costs, { documents: queue.tasks.length * b.documentsPerTask, jobMinutes: b.jobMinutes, storageGb: b.storageGb, reviewMinutes: queue.tasks.length * b.minutesPerTask + toReview * b.minutesPerRecordReview }),
      pilotMonth: estimateCost(input.costs, input.costs.pilotMonth),
      oneTime: input.costs.oneTime,
    },
  };
}

export function renderWeekly(r: WeeklyReport): string {
  const list = (label: string, ids: string[]) => `- ${label} (${ids.length})${ids.length > 0 ? `: ${ids.join(", ")}` : ""}`;
  const d = r.diff;
  const money = (n: number) => `$${n.toFixed(2)}`;
  const row = (name: string, c: CostEstimate) => `| ${name} | ${c.documents} | ${money(c.input)} | ${money(c.output)} | ${money(c.search)} | ${money(c.jobs)} | ${money(c.storage)} | ${c.reviewMinutes} min, ${money(c.review)} | ${money(c.total)} |`;
  const table = (head: string, rows: string[]) => (rows.length > 0 ? [head, head.replace(/[^|]+/g, "---"), ...rows] : ["None."]);
  return [
    `# Research week ${r.batch}`,
    ``,
    `Knowledge ${r.knowledgeVersion}, as of ${r.asOf}. Permitted sources: list ${r.permittedListVersion}. A dry run: nothing was fetched, approved or changed.`,
    ``,
    `## Research tasks (${r.queue.tasks.length}, ${r.queue.deferred.length} deferred)`,
    ``,
    ...table("| Task | Why | Place | Requests affected |", r.queue.tasks.map((t) => `| ${t.id} | ${t.reason} | ${t.region} | ${t.affected} |`)),
    ``,
    list("Places outside the pilot, left as gaps", r.queue.unresearchedRegions),
    ``,
    `## Gaps research can't close`,
    ``,
    ...(r.queue.handoffs.length > 0 ? r.queue.handoffs.map((h) => list(h.closes, h.gapIds)) : ["None."]),
    ``,
    `## Proposals (${r.proposals.length})`,
    ``,
    ...table("| Proposal | Status | Issues | Notes |", r.proposals.map((p) => `| ${p.id} | ${p.status} | ${p.issues.join(", ") || "none"} | ${p.notes.join(", ") || "none"} |`)),
    ``,
    `## Changes ${d.since ? `since ${d.since.asOf} (${d.since.knowledgeVersion})` : "(first run, nothing to compare with)"}`,
    ``,
    list("New", d.added), list("Changed", d.changed), list("Removed", d.removed), list("Conflicting", d.conflicting), list("Rejected proposals", d.rejected),
    list("Review due", d.reviewDue), list(`Review due within ${NOTICE_DAYS} days`, d.reviewDueSoon), list(`Expiring within ${NOTICE_DAYS} days`, d.expiring), list("Expired", d.expired),
    list("Awaiting approval, not in use", d.awaitingApproval),
    `- Usable without a person ever approving them (${d.usedUnapproved.length}): listed in weekly.json`,
    ``,
    `## Editor checklist`,
    ``,
    `Source owner: ${r.owners.sources ?? "not assigned"}. Approval owner: ${r.owners.approval ?? "not assigned"}.`,
    ``,
    `- [ ] Source owner: read the full page or export for each task, from the permitted list only`,
    `- [ ] Source owner: write proposals, and fix the issues listed above`,
    `- [ ] Approval owner: settle conflicts first, then expiring and due records`,
    `- [ ] Approval owner: check each ready proposal against real combinations, its exceptions and its contrary example`,
    `- [ ] Approval owner: approve, reject with a reason, or send back. No tool may do this`,
    `- [ ] Either: move accepted records into knowledge/evidence, release, then run the guidance export`,
    ``,
    `## Estimated cost`,
    ``,
    r.cost.basis,
    ``,
    ...table("| Recurring | Documents | Input | Output | Search | Jobs | Storage | Human review | Total |", [row("This week", r.cost.thisBatch), row("Pilot month in the plan", r.cost.pilotMonth)]),
    ``,
    `One-time work, not priced: ${r.cost.oneTime.join("; ")}.`,
  ].join("\n") + "\n";
}
