import { describe, expect, it } from "vitest";

import { interpretContext } from "../../src/engine/context";
import { AS_OF, scenario, store } from "./engine-helpers";

/** Phrase → the kind a person would say it is. */
const READINGS: Record<string, Record<string, string>> = {
  "a place is not the plan": {
    "Cocktails at a rooftop lounge": "drinks", "drinks at a hotel lounge": "drinks", "interview at a hotel lounge": "business",
    "dinner near the office": "dinner", "brunch near the gym": "brunch", "dinner at the shopping center": "dinner",
    "lunch at the office": "office", "working from the office": "office", "drinks, straight from the office": "drinks", "taco place by the beach": "meal_out",
  },
  "lounging is still a day at home": { lounge: "home", lounging: "home", "a lounge day": "home", "working from home": "home", "working from bed": "home",
    "working from my office": "office", "working from our office": "office", "working from office": "office", "working from the office": "office",
  },
  "an idiom is not exercise": {
    "running late to brunch": "brunch", "Running late for work": "office", "running to brunch": "brunch", "running the meeting": "office",
    "pharmacy run": "errands", "buying running shoes": "errands", "school run": "errands",
  },
  "exercise is still exercise": {
    "running late for a run": "athletic", "running a marathon": "athletic", "running my first 5k": "athletic", "running the boston marathon": "athletic",
    "running around the lake": "athletic", "a run to the beach": "athletic", "trail run": "athletic", "running to work": "athletic", "gym": "athletic",
    "running club": "athletic", "yoga group": "athletic", "hiking club": "athletic", "morning running club in the park": "athletic",
  },
  "what came before is not the plan": {
    "drinks after work": "drinks", "after-work drinks": "drinks", "brunch after yoga": "brunch", "dinner after pilates": "dinner", "drinks after tennis": "drinks", "brunch after soccer practice": "brunch",
    "back to work after spin class": "office", "drinks with my tennis friends": "drinks", "dinner with my softball team": "dinner", "pilates after work": "athletic", "dinner after a long day at work": "dinner",
    "go for a run after work": "athletic", "back to work after the gym": "office", "pick up dry cleaning after work": "errands",
  },
  "you are still dressed for an event you came from": { "drinks after the wedding": "formal_event", "dinner after a client meeting": "business" },
  "a word in its other sense": {
    "board game night": "unrecognized", "board meeting": "business", "ball game with friends": "hangout", "charity ball": "formal_event",
    "meeting friends for drinks": "drinks", "meeting my boyfriend's parents for dinner": "dinner", "meeting with my boss": "office", "meeting the new manager": "office",
    "due date celebration dinner": "dinner", "wedding anniversary dinner": "dinner", "a friend's wedding": "formal_event", "day trip away from home": "travel",
  },
  "the company is not the plan": { "drinks with work friends": "drinks", "dinner with my running club": "dinner", "drinks with the office crew": "drinks" },
  "a dress code names the event": {
    "wedding dress code: cocktail": "formal_event", "wedding dress code is casual": "formal_event", "wedding dress fitting": "unrecognized",
  },
  "watching is not playing": {
    "watching my son's football match": "outing", "daughter's soccer game": "outing", "football game with friends": "outing", "tickets to the tennis": "outing",
    "playing pickup basketball at the park": "athletic", "tennis with my boss": "athletic", "team practice": "athletic", "spin class before work": "athletic", "swimming laps at lunch": "athletic",
  },
  "the task that leads is the plan": {
    "picking up the cake for Saturday's party": "errands", "returning gym shoes to the store": "errands", "dropping kids at swim practice": "errands",
    "dentist then a client meeting": "business", "returning to work": "office", "picking up my date": "date",
  },
  "an occasion keeps its own name": {
    "office party": "celebration", "engagement party at a rooftop bar": "celebration", "birthday dinner": "dinner", "wedding shower": "formal_event",
    "trade show": "business", "bar exam": "study", "movie night on the couch": "home", "staying in with the flu": "home", "staying in Paris": "unrecognized",
    "hanging out after school": "hangout", "yoga class": "athletic", funeral: "formal_event", "Christmas shopping": "errands", "christmas market": "outing",
  },
  "a denied word does not count": {
    "dinner, nothing too formal": "dinner", "dinner at a friend\u2019s, isn\u2019t formal": "dinner", "drinks, not a date": "drinks", "formal dinner": "formal_event",
    "not going to work, brunch instead": "brunch",
  },
};

/**
 * The 60 plan titles the app offered on 2026-12-28, by the kind each one should be read as. A copied list of plain
 * words, not a link to the app: when the app adds a plan, add it here.
 */
const APP_PLANS: Record<string, string[]> = {
  errands: ["Errands", "School run"],
  study: ["Class", "Studying"],
  hangout: ["Beach day"],
  travel: ["Travel day", "Weekend away"],
  outing: ["Family day", "Weekend market", "Day with the grandkids", "Coffee", "Mall with friends", "Game day", "Movies with friends", "Kids’ game", "Cookout", "Book club", "Long walk"],
  brunch: ["Brunch"],
  meal_out: ["Lunch with friends"],
  date: ["Dinner date", "Movie date", "Drinks date", "Daytime date", "Bowling date"],
  dinner: ["Anniversary dinner", "Dinner with friends", "Birthday dinner"],
  live_event: ["Concert", "Festival", "Theater night", "School event"],
  party: ["Party", "School dance"],
  night_out: ["Dancing"],
  office: ["Office", "Big meeting", "Work dinner", "First day at work"],
  business: ["Interview", "Class presentation", "Conference"],
  casual_work: ["Part-time job", "Volunteering"],
  home: ["Working from home"],
  athletic: ["Gym", "Run", "Yoga or Pilates", "Hike", "Team practice", "Run club", "Pickleball"],
  formal_event: ["Wedding guest", "Prom"],
  celebration: ["Friendsgiving", "Holiday party", "Christmas", "Graduation", "Baby or bridal shower", "Retirement party"],
};

describe("reading the occasion (BUG-20261224-9a08, BUG-20261228-5db0)", () => {
  const base = scenario("seattle-active-cool").context;
  const read = (occasion: string) => interpretContext({ ...base, lifestyle: "", occasion }, store, { asOf: AS_OF }).signals;

  for (const [rule, phrases] of Object.entries(READINGS)) {
    it(rule, () => {
      const kinds = Object.fromEntries(Object.keys(phrases).map((p) => [p, read(p).occasionKind]));
      expect(kinds).toEqual(phrases);
    });
  }

  it("recognizes every plan the app offers", () => {
    const read60 = Object.fromEntries(Object.entries(APP_PLANS).map(([kind, titles]) => [kind, titles.filter((t) => read(t).occasionKind === kind)]));
    expect(read60).toEqual(APP_PLANS);
    expect(Object.values(APP_PLANS).flat()).toHaveLength(60);
  });

  it("dresses exercise in sportswear and a graduation above everyday, whatever the lifestyle", () => {
    const signals = (occasion: string) => interpretContext({ ...base, lifestyle: "casual", occasion }, store, { asOf: AS_OF });
    expect(signals("Pickleball").constraints.map((c) => c.code)).toContain("performance");
    expect(signals("Graduation").signals.targetFormality).toBe(3);
    expect(signals("Prom").signals.targetFormality).toBe(4);
  });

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
