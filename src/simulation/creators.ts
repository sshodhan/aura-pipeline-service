/**
 * Stylist and creator looks, simulated (P2)
 *
 * A proposed submission shape, and how looks could be compared by what people wore rather than by clicks. Invented
 * people only. A submission is an editorial proposal: nothing here publishes one, pays anyone or feeds the engine.
 */

import { z } from "zod";

import { TASTE_FIELDS } from "../engine/taste";
import { isoDate, situationalSchema, slug } from "../knowledge/schema";
import { MAX_RESPONSE_GAP, MIN_PEOPLE } from "./collective";

const line = z.string().min(3).max(160);
export const creatorLookSchema = z
  .object({
    schemaVersion: z.literal("creator-look-1"),
    id: slug,
    revision: z.number().int().min(1),
    contributor: z.object({ id: slug, credit: z.string().min(1).max(80) }).strict(),
    rights: z.object({ basis: z.enum(["own_work", "licensed"]), agreedOn: isoDate }).strict(),
    /** Setting, the visible idea, substitutes, exceptions, a contrary example and what would disprove it. */
    idea: situationalSchema,
    /** The slot that carries the idea. */
    ideaSlot: z.enum(TASTE_FIELDS),
    look: z.object({ baseLayer: line, lowerBody: line, outerwear: line.optional(), footwear: line }).strict(),
    rationale: line,
    expiresOn: isoDate,
    /** Only a person moves a look past "submitted". */
    moderation: z.discriminatedUnion("state", [
      z.object({ state: z.literal("submitted") }).strict(),
      z.object({ state: z.enum(["accepted", "rejected"]), by: z.string().min(1).max(80), on: isoDate }).strict(),
    ]),
  })
  .strict()
  .refine((s) => s.look[s.ideaSlot] !== undefined, "the idea's slot must be in the look");
export type CreatorLook = z.infer<typeof creatorLookSchema>;

export interface LookOutcome {
  lookId: string;
  subject: string;
  day: number;
  position: 1 | 2 | 3;
  outcome: "as_shown" | "edited" | "did_not_wear" | "canceled" | null;
  /** Slots the person changed, for an edited look. */
  changed?: readonly (typeof TASTE_FIELDS)[number][];
}

export interface LookResult {
  lookId: string;
  status: "ranked" | "too_few_people" | "uneven_response" | "not_accepted" | "expired";
  people?: number;
  answered?: number;
  asShown?: number;
  /** Worn after an edit that left the idea in place. Credit for the idea, not for the whole look. */
  ideaKept?: number;
  /** Lower bound of worn-as-shown, allowing for the positions it was shown in, against the average answer. */
  low?: number;
}

/**
 * How much each position adds to or takes from wear, judged within looks shown in more than one position. One set of
 * numbers serves every look, so their scores compare. Looks that never share a position can't be told apart from it.
 */
function positionEffects(rows: readonly LookOutcome[]): (position: number) => number {
  const cells = new Map<string, { look: string; position: number; n: number; worn: number }>();
  for (const o of rows) {
    const key = `${o.lookId}|${o.position}`;
    const cell = cells.get(key) ?? { look: o.lookId, position: o.position, n: 0, worn: 0 };
    cells.set(key, { ...cell, n: cell.n + 1, worn: cell.worn + Number(o.outcome === "as_shown") });
  }
  const list = [...cells.values()];
  const look = new Map<string, number>();
  const effect = new Map<number, number>();
  const mean = (of: typeof list, minus: (c: (typeof list)[number]) => number) => of.reduce((s, c) => s + c.worn - c.n * minus(c), 0) / of.reduce((s, c) => s + c.n, 0);
  // Least squares for look + position, by fitting each in turn.
  for (let i = 0; i < 200; i++) {
    for (const id of new Set(list.map((c) => c.look))) look.set(id, mean(list.filter((c) => c.look === id), (c) => effect.get(c.position) ?? 0));
    for (const p of new Set(list.map((c) => c.position))) effect.set(p, mean(list.filter((c) => c.position === p), (c) => look.get(c.look)!));
  }
  return (position) => effect.get(position) ?? 0;
}

/** Ranks looks by the cautious end of their wear, so a few lucky answers can't lead. */
export function rankLooks(looks: readonly CreatorLook[], outcomes: readonly LookOutcome[], asOf: string, accounts: Readonly<Record<string, readonly string[]>> = {}): LookResult[] {
  const owner = new Map(looks.map((l) => [l.id, l.contributor.id]));
  const live = new Set(looks.filter((l) => l.moderation.state === "accepted" && l.expiresOn >= asOf).map((l) => l.id));
  // One voice per person per look (their latest), and never the contributor's own accounts.
  const last = new Map<string, LookOutcome>();
  const responded = (o: LookOutcome) => o.outcome !== null && o.outcome !== "canceled";
  for (const o of outcomes) {
    if (!live.has(o.lookId) || accounts[owner.get(o.lookId)!]?.includes(o.subject)) continue;
    const key = `${o.lookId}|${o.subject}`;
    const seen = last.get(key);
    if (!seen || (responded(o) && (!responded(seen) || o.day > seen.day))) last.set(key, o);
  }
  const all = [...last.values()].filter((o) => o.outcome !== "canceled");
  // The middle look's answer rate, so one look nobody answers can't make every other look seem uneven.
  const rates = [...live].map((id) => all.filter((o) => o.lookId === id)).filter((r) => r.filter(responded).length >= MIN_PEOPLE).map((r) => r.filter(responded).length / r.length).sort((a, b) => a - b);
  const typical = rates[Math.floor(rates.length / 2)] ?? 0;
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const answers = all.filter(responded);
  const average = answers.filter((o) => o.outcome === "as_shown").length / answers.length;
  const effect = positionEffects(answers);

  return looks
    .map((l): LookResult => {
      if (l.moderation.state !== "accepted") return { lookId: l.id, status: "not_accepted" };
      if (l.expiresOn < asOf) return { lookId: l.id, status: "expired" };
      const mine = all.filter((o) => o.lookId === l.id);
      const rows = mine.filter(responded);
      const n = rows.length;
      if (n < MIN_PEOPLE) return { lookId: l.id, status: "too_few_people" };
      const worn = rows.filter((o) => o.outcome === "as_shown").length;
      const kept = rows.filter((o) => o.outcome === "edited" && o.changed !== undefined && !o.changed.includes(l.ideaSlot)).length;
      const expected = average + rows.reduce((s, o) => s + effect(o.position), 0) / n;
      const p = (worn + 1) / (n + 2);
      const low = p - 1.96 * Math.sqrt((p * (1 - p)) / n) - expected;
      const uneven = Math.abs(n / mine.length - typical) > MAX_RESPONSE_GAP;
      return { lookId: l.id, status: uneven ? "uneven_response" : "ranked", people: n, answered: round(n / mine.length), asShown: round(worn / n), ideaKept: round(kept / n), low: round(low) };
    })
    .sort((a, b) => Number(b.status === "ranked") - Number(a.status === "ranked") || (b.low ?? -9) - (a.low ?? -9) || (a.lookId < b.lookId ? -1 : 1));
}
