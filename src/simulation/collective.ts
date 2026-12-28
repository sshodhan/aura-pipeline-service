/**
 * Collective learning, simulated (P2)
 *
 * How the service could learn a better default from what many people really wore, tried on invented people only.
 * There is no collection, route or storage here, and the engine never imports this folder (tested).
 *
 * Rules:
 * - only wear counts. A click, a save or "I would wear it" is never wear, and a missing answer is not a no;
 * - an option is judged by people it was offered to. Someone who switches to boots chose them, so their wear only
 *   suggests boots are worth testing;
 * - one person has one voice per context: their latest answered look;
 * - options are compared at the same screen position, and thin contexts lean on the wider activity;
 * - small groups are hidden, and a gain must hold again among people kept aside;
 * - results are recomputed from the remaining events, so a withdrawn person leaves every result;
 * - the output is a candidate for a person to review. It never overrides a stated choice.
 *
 * Every threshold is a starting assumption, not calibrated on people.
 */

import { createHash } from "node:crypto";

import { FAMILIES } from "../engine/taste";

export const FOOTWEAR = FAMILIES.footwear;

export interface WearEvent {
  eventId: string;
  /** A random pseudonym. In a real system it comes from a verified token, never from the event. */
  subject: string;
  adult: boolean;
  consented: boolean;
  /** Day number. */
  day: number;
  activity: string;
  condition: string;
  region: string;
  position: 1 | 2 | 3;
  /** Shoe family in the look as first shown. */
  offered: string;
  /** Shoe family after a switch the person kept. An undone switch is null. */
  switchedTo: string | null;
  clicked: boolean;
  wouldWear: boolean | null;
  /** Null when the person never said. "canceled" means the plan fell through. */
  wore: "as_shown" | "changed" | "did_not_wear" | "canceled" | null;
}

/** People needed on each side, in each half, before anything is said. */
export const MIN_PEOPLE = 20;
/** Weight, in people, of the wider activity result in a single context. */
export const SHRINK_PEOPLE = 50;
/** A gap in answer rates this large could fake a gain. */
export const MAX_RESPONSE_GAP = 0.1;
const Z = 1.96;

export type Status = "no_data" | "too_few_people" | "uneven_response" | "no_clear_gain" | "candidate";
export interface Finding {
  activity: string;
  condition: string;
  region: string | null;
  current: string;
  challenger: string;
  status: Status;
  /** Absent when a group is too small to report. */
  people?: { current: number; challenger: number };
  /** Share who wore the challenger as shown, minus the same for the current default. */
  gain?: number;
  low?: number;
  /** The same gain among the people kept aside. */
  heldOutGain?: number;
  heldOutLow?: number;
}
export interface Question { activity: string; condition: string; current: string; challenger: string; region?: string }

const usable = (events: readonly WearEvent[]) => [...new Map(events.filter((e) => e.adult && e.consented).map((e) => [e.eventId, e])).values()];
const answered = (e: WearEvent) => e.wore === "as_shown" || e.wore === "changed" || e.wore === "did_not_wear";
const later = (a: WearEvent, b: WearEvent) => a.day > b.day || (a.day === b.day && a.eventId > b.eventId);

/** Half of all people, chosen by their pseudonym, are kept aside to check a gain found in the other half. */
export const heldOut = (subject: string) => createHash("sha256").update(`held-out:${subject}`).digest()[0]! % 2 === 1;

/** Each person's latest answered look, whatever it offered. */
function voices(events: readonly WearEvent[]): WearEvent[] {
  const latest = new Map<string, WearEvent>();
  for (const e of events) {
    const seen = latest.get(e.subject);
    if (answered(e) && (!seen || later(e, seen))) latest.set(e.subject, e);
  }
  return [...latest.values()];
}

interface Effect { gain: number; se: number; people: { current: number; challenger: number } }

/** Difference in wear between two options, compared within each position and then combined. Null when none overlaps. */
function compare(rows: readonly WearEvent[], q: Question): Effect | null {
  let weight = 0;
  let sum = 0;
  let variance = 0;
  const people = { current: 0, challenger: 0 };
  for (const position of [1, 2, 3]) {
    const side = (family: string) => rows.filter((e) => e.position === position && e.offered === family);
    const [a, b] = [side(q.current), side(q.challenger)];
    people.current += a.length;
    people.challenger += b.length;
    if (a.length === 0 || b.length === 0) continue;
    // One extra yes and no on each side, so a run of identical answers isn't treated as certain.
    const rate = (r: WearEvent[]) => (r.filter((e) => e.wore === "as_shown").length + 1) / (r.length + 2);
    const [pa, pb] = [rate(a), rate(b)];
    const w = (a.length * b.length) / (a.length + b.length);
    weight += w;
    sum += w * (pb - pa);
    variance += w * w * ((pa * (1 - pa)) / a.length + (pb * (1 - pb)) / b.length);
  }
  return weight === 0 ? null : { gain: sum / weight, se: Math.sqrt(variance) / weight, people };
}

function lean(own: Effect, wide: Effect): Effect {
  const n = Math.min(own.people.current, own.people.challenger);
  const w = n / (n + SHRINK_PEOPLE);
  // The two overlap, so their errors are added in full.
  return { ...own, gain: w * own.gain + (1 - w) * wide.gain, se: w * own.se + (1 - w) * wide.se };
}

export function ask(events: readonly WearEvent[], q: Question): Finding {
  const base = { activity: q.activity, condition: q.condition, region: q.region ?? null, current: q.current, challenger: q.challenger };
  const activity = usable(events).filter((e) => e.activity === q.activity && (e.offered === q.current || e.offered === q.challenger));
  const here = activity.filter((e) => e.condition === q.condition && (q.region === undefined || e.region === q.region));
  if (here.length === 0) return { ...base, status: "no_data" };

  const aside = new Set(activity.map((e) => e.subject).filter(heldOut));
  const [ownRows, wideRows] = [voices(here), voices(activity)];
  const half = (kept: boolean) => {
    const own = compare(ownRows.filter((e) => aside.has(e.subject) === kept), q);
    const wide = compare(wideRows.filter((e) => aside.has(e.subject) === kept), q);
    return own && wide && Math.min(own.people.current, own.people.challenger) >= MIN_PEOPLE ? lean(own, wide) : null;
  };
  const [found, check] = [half(false), half(true)];
  if (!found || !check) return { ...base, status: "too_few_people" };

  // Each person's own answer rate, then the average, so one prolific person can't tip this check either.
  const response = (family: string) => {
    const by = new Map<string, { shown: number; answered: number }>();
    for (const e of here) {
      if (e.offered !== family || e.wore === "canceled") continue;
      const own = by.get(e.subject) ?? { shown: 0, answered: 0 };
      by.set(e.subject, { shown: own.shown + 1, answered: own.answered + Number(answered(e)) });
    }
    return [...by.values()].reduce((s, own) => s + own.answered / own.shown, 0) / by.size;
  };
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const low = found.gain - Z * found.se;
  const heldOutLow = check.gain - Z * check.se;
  const people = { current: found.people.current + check.people.current, challenger: found.people.challenger + check.people.challenger };
  const status: Status = Math.abs(response(q.current) - response(q.challenger)) > MAX_RESPONSE_GAP ? "uneven_response" : low > 0 && heldOutLow > 0 ? "candidate" : "no_clear_gain";
  return { ...base, status, people, gain: round(found.gain), low: round(low), heldOutGain: round(check.gain), heldOutLow: round(heldOutLow) };
}

/** People who kept a switch to an option and wore it: a reason to test it, not a result. Hidden when few. */
export function worthTesting(events: readonly WearEvent[], q: Pick<Question, "activity" | "condition">): { family: string; people: number }[] {
  const by = new Map<string, Set<string>>();
  for (const e of usable(events)) {
    if (e.activity !== q.activity || e.condition !== q.condition || e.switchedTo === null || e.wore !== "changed") continue;
    by.set(e.switchedTo, (by.get(e.switchedTo) ?? new Set()).add(e.subject));
  }
  return [...by].map(([family, s]) => ({ family, people: s.size })).filter((x) => x.people >= MIN_PEOPLE).sort((a, b) => b.people - a.people || (a.family < b.family ? -1 : 1));
}

export const withdraw = (events: readonly WearEvent[], subject: string): WearEvent[] => events.filter((e) => e.subject !== subject);

/** The default for one request. What the person said always wins, and only a candidate can move the default. */
export function defaultFor(finding: Finding, said: { wants?: string; rulesOut?: readonly string[] } = {}): string | null {
  if (said.wants) return said.wants;
  const order = finding.status === "candidate" ? [finding.challenger, finding.current] : [finding.current];
  return order.find((f) => !said.rulesOut?.includes(f)) ?? null;
}
