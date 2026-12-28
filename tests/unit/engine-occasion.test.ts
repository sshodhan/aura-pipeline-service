import { describe, expect, it } from "vitest";

import { interpretContext } from "../../src/engine/context";
import { AS_OF, scenario, store } from "./engine-helpers";

/** Phrase → the kind a person would say it is. */
const READINGS: Record<string, Record<string, string>> = {
  "a place is not the plan": {
    "Cocktails at a rooftop lounge": "drinks", "drinks at a hotel lounge": "drinks", "interview at a hotel lounge": "business",
    "dinner near the office": "dinner", "brunch near the gym": "brunch", "dinner at the shopping center": "dinner",
    "lunch at the office": "office", "working from the office": "office", "drinks, straight from the office": "drinks", "taco place by the beach": "hangout",
  },
  "lounging is still a day at home": { lounge: "home", lounging: "home", "a lounge day": "home", "working from home": "home" },
  "an idiom is not exercise": {
    "running late to brunch": "brunch", "Running late for work": "office", "running to brunch": "brunch", "running the meeting": "office",
    "pharmacy run": "errands", "buying running shoes": "unrecognized", "school run": "unrecognized",
  },
  "exercise is still exercise": {
    "running late for a run": "athletic", "running a marathon": "athletic", "running my first 5k": "athletic", "running the boston marathon": "athletic",
    "running around the lake": "athletic", "a run to the beach": "athletic", "trail run": "athletic", "running to work": "athletic", "gym": "athletic",
    "running club": "athletic", "yoga group": "athletic", "hiking club": "athletic", "morning running club in the park": "athletic",
  },
  "what came before is not the plan": {
    "drinks after work": "drinks", "after-work drinks": "drinks", "brunch after yoga": "brunch", "dinner after a long day at work": "dinner",
    "go for a run after work": "athletic", "back to work after the gym": "office", "pick up dry cleaning after work": "unrecognized",
  },
  "you are still dressed for an event you came from": { "drinks after the wedding": "formal_event", "dinner after a client meeting": "business" },
  "a word in its other sense": {
    "board game night": "unrecognized", "board meeting": "business", "ball game with friends": "hangout", "charity ball": "formal_event",
    "meeting friends for drinks": "drinks", "meeting my boyfriend's parents for dinner": "dinner", "meeting with my boss": "office", "meeting the new manager": "office",
    "due date celebration dinner": "dinner", "wedding anniversary dinner": "dinner", "a friend's wedding": "formal_event", "trip away from home": "unrecognized",
  },
  "the company is not the plan": { "drinks with work friends": "drinks", "dinner with my running club": "dinner", "drinks with the office crew": "drinks" },
  "a dress code names the event": {
    "wedding dress code: cocktail": "formal_event", "wedding dress code is casual": "formal_event", "wedding dress fitting": "unrecognized",
  },
  "a denied word does not count": {
    "dinner, nothing too formal": "dinner", "dinner at a friend\u2019s, isn\u2019t formal": "dinner", "drinks, not a date": "drinks", "formal dinner": "formal_event",
    "not going to work, brunch instead": "brunch",
  },
};

describe("reading the occasion (BUG-20261224-9a08)", () => {
  const base = scenario("seattle-active-cool").context;
  const read = (occasion: string) => interpretContext({ ...base, lifestyle: "", occasion }, store, { asOf: AS_OF }).signals;

  for (const [rule, phrases] of Object.entries(READINGS)) {
    it(rule, () => {
      const kinds = Object.fromEntries(Object.keys(phrases).map((p) => [p, read(p).occasionKind]));
      expect(kinds).toEqual(phrases);
    });
  }

  it("reads the same text the same way every time", () => {
    expect([1, 2, 3].map(() => read("running late to brunch").occasionKind)).toEqual(["brunch", "brunch", "brunch"]);
  });

  it("dresses a rooftop lounge and a late brunch for going out, not for home or a workout", () => {
    for (const occasion of ["Cocktails at a rooftop lounge", "running late to brunch"]) {
      expect(read(occasion).formalityBand, occasion).toEqual([2, 4]);
      expect(read(occasion).strictFormality, occasion).toBe(false);
    }
  });
});
