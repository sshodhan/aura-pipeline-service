/**
 * Invented people for the collective learning simulation. Their true habits are set here, so each run can be
 * checked against the right answer. That is the point of the simulation, and the one thing real data won't have.
 */

import { creatorLookSchema, rankLooks, type CreatorLook, type LookOutcome, type LookResult } from "./creators";
import { ask, withdraw, worthTesting, type Finding, type Question, type WearEvent } from "./collective";

/** Small seeded generator (mulberry32), so a run repeats exactly. */
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const QUESTION: Question = { activity: "long_walk", condition: "dry", current: "loafers", challenger: "boots" };

export interface World {
  seed: number;
  people: number;
  /** True chance that someone offered the shoe wears it as shown, at position 1. */
  wear: { loafers: number; boots: number };
  answers?: { loafers: number; boots: number };
  /** Chance that boots take the first position. 0.5 is a fair coin. */
  bootsFirst?: number;
  region?: string;
  prefix?: string;
}

/** Each person sees one look, with the shoe chosen by a coin toss. */
export function people(w: World): WearEvent[] {
  const next = random(w.seed);
  return Array.from({ length: w.people }, (_, i): WearEvent => {
    const offered = next() < 0.5 ? "boots" : "loafers";
    const first = next() < (offered === "boots" ? (w.bootsFirst ?? 0.5) : 1 - (w.bootsFirst ?? 0.5));
    const condition = next() < 0.7 ? "dry" : "wet";
    const willWear = next() < w.wear[offered] * (first ? 1 : 0.7);
    const answers = next() < (w.answers?.[offered] ?? 0.6);
    const switches = !willWear && offered === "loafers" && next() < 0.5;
    const subject = `${w.prefix ?? "p"}${w.seed}-${i}`;
    return {
      eventId: `${subject}-1`, subject, adult: true, consented: true, day: 1, activity: "long_walk", condition, region: w.region ?? "seattle-wa",
      position: first ? 1 : 2, offered, switchedTo: switches ? "boots" : null, clicked: next() < 0.8, wouldWear: next() < 0.7,
      wore: !answers ? null : willWear ? "as_shown" : switches ? "changed" : "did_not_wear",
    };
  });
}

/** One invented person who always moves to boots, many times over. */
export const prolific = (events: number): WearEvent[] =>
  Array.from({ length: events }, (_, i) => ({
    eventId: `fan-${i}`, subject: "fan", adult: true, consented: true, day: i, activity: "long_walk", condition: "dry", region: "seattle-wa",
    position: 1, offered: i % 2 ? "boots" : "loafers", switchedTo: i % 2 ? null : "boots", clicked: true, wouldWear: true, wore: i % 2 ? "as_shown" : "changed",
  }));

export interface Case { name: string; shows: string; expected: string; finding: Finding }

const BETTER = { loafers: 0.35, boots: 0.65 };
const SAME = { loafers: 0.5, boots: 0.5 };

export function cases(): Case[] {
  const many = people({ seed: 1, people: 1200, wear: BETTER });
  const row = (name: string, shows: string, expected: string, events: readonly WearEvent[], q: Question = QUESTION): Case => ({ name, shows, expected, finding: ask(events, q) });
  return [
    row("Boots really are better", "Enough people, a real gain, and it holds among those kept aside", "candidate", many),
    row("No difference", "Nothing is suggested", "no_clear_gain", people({ seed: 2, people: 1200, wear: SAME })),
    row("Empty group", "No data gives no answer", "no_data", many, { ...QUESTION, activity: "gala" }),
    row("One prolific person", "400 looks from one person count once", "too_few_people", prolific(400)),
    row("Clicks and good intentions only", "Nobody said what they wore", "too_few_people", many.map((e) => ({ ...e, clicked: true, wouldWear: true, wore: null }))),
    row("Reversal", "People who liked boots later stopped wearing them, and the latest answer counts", "no_clear_gain", [
      ...many,
      ...many.filter((e) => e.offered === "boots" && e.wore === "as_shown").map((e): WearEvent => ({ ...e, eventId: `${e.subject}-2`, day: 2, wore: "did_not_wear" })),
    ]),
    row("Boots mostly shown first", "Position explains it, not the shoe", "no_clear_gain", people({ seed: 3, people: 1600, wear: SAME, bootsFirst: 0.85 })),
    row("Only happy boot wearers reply", "Uneven answer rates block the result", "uneven_response", people({ seed: 4, people: 1600, wear: BETTER, answers: { loafers: 0.6, boots: 0.35 } })),
    row("New city", "Too few people there, so the city has no result of its own", "too_few_people", [...many, ...people({ seed: 5, people: 30, wear: BETTER, region: "los-angeles-ca", prefix: "la" })], { ...QUESTION, region: "los-angeles-ca" }),
    row("No consent, or under 18", "Left out entirely", "no_data", many.map((e, i) => ({ ...e, ...(i % 2 ? { consented: false } : { adult: false }) }))),
  ];
}

/** Withdrawing must give the same answer as never having taken part. */
export function withdrawalLeavesNoTrace(): boolean {
  const all = people({ seed: 1, people: 1200, wear: BETTER });
  const gone = all.find((e) => e.offered === "boots" && e.condition === "dry" && e.wore === "as_shown")!.subject;
  const never = all.filter((e) => e.subject !== gone);
  const same = (x: readonly WearEvent[], y: readonly WearEvent[]) => JSON.stringify([ask(x, QUESTION), worthTesting(x, QUESTION)]) === JSON.stringify([ask(y, QUESTION), worthTesting(y, QUESTION)]);
  return same(withdraw(all, gone), never) && !same(all, never);
}

/** How often a run suggests boots, by group size, when they are better by a set amount. Zero gain is the false alarm rate. */
export function howOften(sizes: readonly number[], gains: readonly number[], runs: number): { people: number; gain: number; suggested: number; naive: number }[] {
  return sizes.flatMap((n) =>
    gains.map((gain) => {
      let suggested = 0;
      let naive = 0;
      for (let r = 0; r < runs; r++) {
        const events = people({ seed: 10_000 + r, people: n, wear: { loafers: 0.45 - gain / 2, boots: 0.45 + gain / 2 } });
        if (ask(events, QUESTION).status === "candidate") suggested++;
        // The tempting shortcut: more people ended up in boots than in loafers.
        const ended = (f: string) => events.filter((e) => (e.wore === "as_shown" && e.offered === f) || (e.wore === "changed" && e.switchedTo === f)).length;
        if (ended("boots") > ended("loafers")) naive++;
      }
      return { people: n, gain, suggested: suggested / runs, naive: naive / runs };
    })
  );
}

const look = (id: string, over: Partial<CreatorLook> = {}): CreatorLook =>
  creatorLookSchema.parse({
    schemaVersion: "creator-look-1", id, revision: 1, contributor: { id: `maker-${id}`, credit: `Invented maker ${id}` }, rights: { basis: "own_work", agreedOn: "2026-12-01" },
    idea: {
      appliesWhen: { event: ["dinner"] }, change: "A longer belted coat over straight jeans, closed at the waist.", substitutes: ["a trench with a tied belt"],
      exceptions: ["The person rules out belts or long coats."], contraryExample: "A crowded standing concert, where a long coat gets in the way.", disprovedBy: "People offered it keep swapping the coat for a shorter one.",
    },
    ideaSlot: "outerwear", look: { baseLayer: "fine knit", lowerBody: "straight jeans", outerwear: "long belted coat", footwear: "ankle boots" }, rationale: "The belt gives a simple outfit a clear shape.",
    expiresOn: "2027-06-30", moderation: { state: "accepted", by: "invented editor", on: "2026-12-05" }, ...over,
  });

export function creatorCase(): { looks: CreatorLook[]; results: LookResult[] } {
  const looks = [look("worn-often"), look("good-idea-wrong-shoe"), look("rarely-worn"), look("popular-clicks"), look("three-lucky-answers"), look("self-promoted"), look("not-reviewed", { moderation: { state: "submitted" } })];
  const next = random(77);
  const make = (lookId: string, n: number, asShown: number, edited: number): LookOutcome[] =>
    Array.from({ length: n }, (_, i) => {
      const r = next();
      const answers = next() < 0.6;
      return { lookId, subject: `${lookId}-${i}`, day: i, position: ((i % 3) + 1) as 1 | 2 | 3, outcome: !answers ? null : r < asShown ? "as_shown" : r < asShown + edited ? "edited" : "did_not_wear", changed: ["footwear"] };
    });
  const own: LookOutcome[] = Array.from({ length: 200 }, (_, i) => ({ lookId: "self-promoted", subject: `alt-${i}`, day: i, position: 1, outcome: "as_shown" }));
  const outcomes = [
    ...make("worn-often", 300, 0.6, 0.1), ...make("good-idea-wrong-shoe", 300, 0.2, 0.6), ...make("rarely-worn", 300, 0.15, 0.1),
    // Opened by many, answered by nobody: no wear, so no place in the ranking.
    ...make("popular-clicks", 900, 0, 0).map((o) => ({ ...o, outcome: null })),
    ...make("three-lucky-answers", 3, 1, 0), ...own, ...make("not-reviewed", 300, 0.9, 0),
  ];
  return { looks, results: rankLooks(looks, outcomes, "2026-12-28", { "maker-self-promoted": own.map((o) => o.subject) }) };
}
