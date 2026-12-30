# Session Learnings and Regressions

This file records the general lessons behind this repository's bugs, so the
same class of mistake doesn't recur in a sibling module. `BUG_REPORTS.md`
records each incident. This file records **the pattern**: what to check next
time, and which files share the risk.

- **IDs.** Lesson IDs are `LESSON-YYYYMMDD-xxxx`: the date the lesson was
  learned (UTC) and four random hex digits. Mint one with
  `npm run lesson:id`. Parallel PRs never collide. Cite a lesson by its ID from
  PRs, bug entries and reviews. Never reuse one.
- **Reinforce, don't duplicate.** If a lesson already covers a new incident,
  add the incident to that lesson.
- **What isn't a lesson.** A pure one-off (a typo, a copy tweak, a version
  bump) doesn't get one.
- **Format.** `tests/unit/memory-docs.test.ts` checks it: every lesson has
  the required parts and a line in Key Takeaways, and every cited ID exists.

---

## Key Takeaways

- **One rule, one definition.** Generator, coverage check and validator must
  share one predicate (LESSON-20261128-135d, BUG-20261128-386c).
- **Check combinations, not dimensions.** A rule checked one dimension at a
  time misses the combination the engine actually meets (LESSON-20261128-2ed4,
  BUG-20261128-a9a4, BUG-20261228-8150).
- **An override keeps the person's choice and still reports the gap.** Offer
  the better option after it, like a good store attendant
  (LESSON-20261128-3828, BUG-20261128-d915).
- **Softening a check changes every caller of "passed".** Find each decision
  that read it (revise, keep, fall back) before moving a check to advice
  (LESSON-20261128-d5f0, BUG-20261128-abfb).
- **Status comes from the final validation**, never from "the code path
  finished" (LESSON-20261128-384d).
- **Text built from upstream text is held to the downstream schema at the
  boundary.** "Validated" must imply "conforms" (LESSON-20261128-4cad).
- **Test the contract's literal vocabulary**, not only realistic phrasings of
  it, and never hand the code under test a value it should derive
  (LESSON-20261128-61fe, BUG-20261216-5876).
- **Validate meaning, not shape.** A well-formed string can still be an
  impossible value (LESSON-20261128-6e2d).
- **Never treat "unreadable" as "absent" before a write**
  (LESSON-20261128-757c).
- **When a rule cites a principle, implement what the principle says**
  (LESSON-20261128-7a38).
- **Free text never flows into structured output.** Recognize it against a
  vocabulary, or leave it in the data block (LESSON-20261128-83fd).
- **Measure per unit, then aggregate.** A sum per scenario is not a per-call
  latency (LESSON-20261128-b3b0).
- **Save what you ask a person to judge, from the run that was checked**
  (LESSON-20261128-b4ac).
- **Stacked PRs merge bottom-up with merge commits**, each retargeted to the
  base before it merges (LESSON-20261128-c5bd).
- **Strip nondeterministic fields before diffing output**, then say exactly
  what was compared (LESSON-20261128-c5be).
- **Import-graph checks skip type-only imports and carry a positive control**
  (LESSON-20261128-e0cd).
- **Deployment state is checked, not read.** Docs and placeholder config said
  "never deployed" while a dev stack billed for eleven months. Check git
  history, image tags and the provider before stating it
  (LESSON-20261212-2b70, BUG-20261212-7d03).
- **A file-copy sync replaces fixes; it doesn't merge them.** Read a sync's
  removed lines against the fix history (LESSON-20261212-5b36,
  BUG-20261212-7d03).
- **A field kept out of the prompt stays out of the prose that goes in.** Ages
  in `ageBands` leaked back through a summary (LESSON-20261213-1c4f).
- **Read the source itself, all of it.** Three search summaries misreported their
  pages, and a saved page hid its method in collapsed footnotes
  (LESSON-20261213-87f5).
- **Set the bar and screen the sources before asking for evidence.** Two
  out-of-season pages, a too-broad query, and a bar chosen after the data
  (LESSON-20261213-012c).
- **Read the result as the person who gets it.** Every check passed while a
  brunch look said "dinner" and a pass on sneakers returned trail runners
  (LESSON-20261224-e537, BUG-20261224-79c0, BUG-20261224-c993).
- **Score a wording check on lines you didn't write.** One that caught every
  example its author thought of caught half of someone else's
  (LESSON-20261225-a713, BUG-20261223-6f0d).
- **A keyword counts only in the sense and role it was used in.** "Lounge" was a
  bar, "running" was late, and "work" was only what came before the drinks
  (LESSON-20261228-6e11, BUG-20261224-9a08).
- **Account for every part of what the person said.** Reading a sentence for one thing
  dropped "no leather, no boots" from the rest of it, and the look was `ok`
  (LESSON-20261228-62bf, BUG-20261228-2397).
- **A table over another module's kinds lists every kind.** A merge added eight
  occasions, and a partial table treated them all as "not covered" (LESSON-20261228-75c9).
- **A strong preference for a small set makes everything alike.** Eveningwear passed every
  test until silk and leather were ruled out; then three looks shared one shirt and one shoe
  (LESSON-20261228-2d15, BUG-20261216-bdf0).
- **Passing every check isn't the same as suiting the plan.** Runners in snow got hiking boots
  because the rule said "snow needs boots", and the look was `ok` (LESSON-20261229-7ea7,
  BUG-20261229-91ad).

---

## LESSON-20261128-135d: One rule, one definition

**Context.** In windy Chicago, three styles failed "outer layer is not
wind-resistant" with coats the garment vocabulary tags as wind-protective.
The template trusts the `protects` tags. The validator reads garment wording
against `GARMENT_PATTERNS.wind`. The two definitions had drifted, and no test
tied them together (BUG-20261128-386c).

**The pattern.** When the code that produces something and the code that
checks it each carry their own copy of a rule, they drift. Every check
passes on its own side until a real case lands between them. The knowledge
coverage rule was a third copy, reading tags.

**What to do.** Put the rule in one predicate and call it from every side:
generation, coverage and validation. Where two sources must legitimately
differ (tagged vocabulary garments versus untagged, model-written
ones), choose between them in that one predicate. Add a test that every
example one side accepts, the other accepts too.

**Reinforced (2026-11-28, the fix).** The rule now lives in
`protectsAgainst(garment, need, index?)`: tags for vocabulary garments, wording
only for garments a model invented. Merging the two copies surfaced 12
disagreements at once. 8 garments were tagged but failed the wording; 4 passed
the wording with no tag (BUG-20261128-684c). Making one source authoritative
also makes its mistakes authoritative: two open coats had a wrong `wind` tag
and needed a knowledge release before the merge. When you collapse two
definitions into one, diff them over every input first and review what the
winning side gets wrong. The pre-PR sibling sweep then found a fourth copy, in
the harness's fixture expectations. Checkers copy rules too, so grep the
harness as well as the engine.

**Reinforced (2026-12-23).** The learned-taste conflict test was a new copy of
the weather rules and missed half of one: heavy fabric, but not breathable
fabric. A pass then failed an Atlanta request (BUG-20261223-dd0e). A new "is
this garment allowed?" test must be at least as strict as the validator. Prove
it by validating what it accepts, in pairs as well as alone.

**Reinforced (2026-12-23, the reverse gap).** The taste code kept its own list of
what a wearer under 18 may not be given, `bodysuit`, and the validator didn't
have it. Taste refused the garment and any model could still ship it
(BUG-20261223-6358). A safety rule that lives only where one input enters guards
that input, not the person. Put it in the check on the finished look, and have
the entry point read the same list.

**Applies to.** `src/engine/garments.ts` (`protectsAgainst`, `GARMENT_PATTERNS`,
`garmentCoverageGaps`), `src/engine/outfit-writer.ts` (template filter and
scoring), `src/engine/outfit-validate.ts`, `src/engine/quality.ts` (rubric
families), `src/engine/taste-signals.ts` (`garmentConflicts`),
`src/harness/expectations.ts`.

**Guard.** `tests/unit/protection.test.ts`. Every vocabulary garment, for every
need, gets its tags' answer as an option and as a written draft, and the
reviewed coats are pinned. `tests/unit/taste-truth.test.ts` validates every
garment the taste rules accept.

## LESSON-20261128-2ed4: A rule checked one dimension at a time misses combinations

**Context.** `garmentCoverageGaps` requires rain footwear once for each
climate, and separately checks formality. Warm rain at a strict business
occasion needs both at once. Classic-prep has no such shoe, so the template
chose loafers in a storm (BUG-20261128-a9a4). The 20 fixtures never stated
classic-prep in a warm storm. The miss surfaced only when every scenario was
run against every preferred aesthetic: 220 combinations.

**The pattern.** Coverage written as nested "for each X: is there something?"
loops proves each axis separately. The engine meets their product: climate ×
formality × weather need × stated preference.

**What to do.** Write coverage over the combinations the selector can
actually produce. Keep a sweep test over scenario × option, not only the
fixture list.

**Reinforced (2026-11-28).** The sweep is now a harness section. Its first
full run found a case no fixture meets: 23 stated styles that the occasion's
formality rules out (BUG-20261128-29df).

**Reinforced (2026-12-23).** Every single learned value on 26 scenarios (7,800
requests) broke nothing. Random full profiles found one that failed the request
in 1,560 (BUG-20261223-dd0e). When an input is a list, sweep lists, not only one
item at a time.

**Reinforced (2026-12-24).** The taste report judged each pass alone. With passes
on trenches and coats together, it called coats an alternative the person had
also ruled out (BUG-20261224-450f).

**Reinforced (2026-12-28).** "Is there a rain shoe, at any formality?" was answered by
work boots, so nobody saw that a run in the rain had none (BUG-20261228-8150). A check that
accepts any level hides the level that needs it. The sweep over stated styles missed it
too, because the fixtures have one workout, on a cool day. Sweep each occasion kind
over every weather.

**Applies to.** `src/engine/garments.ts` (`garmentCoverageGaps`),
`src/harness/index.ts` (`phase1-knowledge` coverage checks), any new
vocabulary or rule table.

**Guard.** `tests/unit/workout-weather.test.ts` (every occasion kind × climate ×
condition). The e2e `preference-sweep` section (`src/harness/preferences.ts`),
which runs every scenario × stated aesthetic, 220 requests, on every
`npm test`.

## LESSON-20261128-3828: An override keeps the person's choice and still reports the gap

**Context.** A stated aesthetic always becomes the best bet, but direction
selection decides that before outfit composition knows whether the
aesthetic's garments can handle the weather (BUG-20261128-d915). The owner's
rule: "just like in a store, the attendee will always first show you what you
asked and then follow up with something that is more appropriate but they
never not listen to the customer."

**The pattern.** There are two wrong answers when a preference meets an
infeasible case:
- silently overriding the person;
- silently serving something that breaks a promise.

The right answer keeps the request, says plainly what doesn't fit, and
offers a better option next to it.

**What to do.** When an explicit preference wins over a constraint, return:
- the preferred result, first and unchanged;
- the gap, as plain advice;
- at least one alternative that meets every constraint.

Never demote the preferred result, and never drop the gap from the response.

**Reinforced (2026-11-28, the fix).** The first sweep showed the first wrong
answer was common, not rare. 32 of 220 requests silently dropped the stated
style: 9 for weather and 23 for formality. Only a line in `selection.notes`
recorded it, and the consumer never shows that field.

- The weather cases now follow the rule: the look comes first, with
  `weatherAdvice`, followed by `weatherAlternatives`.
- The formality cases are still silent, pending the owner
  (BUG-20261128-29df).

A note in a diagnostics field is not telling the person. If the consumer
contract doesn't display it, the override is silent.

**Applies to.** `src/engine/directions.ts` (stated preference → best bet),
`src/engine/recommend.ts`, `src/engine/compose.ts`,
`src/engine/weather-alternatives.ts`, `src/engine/outfit-validate.ts`
(advisories), and any future preference or override path (stated fit, colors,
budget, occasion).

**Guard.** `tests/unit/weather-alternatives.test.ts`, and the e2e
`preference-sweep` checks `shown-first`, `advice-not-failure` and
`alternatives`.

## LESSON-20261128-d5f0: Softening a check changes every caller of "passed"

**Context.** To honor a requested style, its weather gaps moved from hard
`issues` to `advisories` (BUG-20261128-d915). Status read `passed` correctly.
But the model revision loop in `compose.ts` and curation's `adopt` also read
`passed`: one to decide whether to revise, the other whether to keep a
revision. A model draft without a rain coat was no longer revised, and a
higher-scoring revision that dropped one was kept. The pre-PR review caught
it (BUG-20261128-abfb).

**The pattern.** A boolean like `passed` carries several meanings at once:
safe to return, nothing to fix, and better than or equal to before. Changing
what feeds it changes all of them, and callers that relied on a different
meaning break without a type error.

**Reinforced (2026-11-28, Codex review on PR #11).** The first fix compared
advisory counts, and counts can fall while a look gets worse. Dropping an
inadequate coat replaced its protection gaps with a single
`missing_outer_layer`, because without an outer layer its protection checks
don't run. Compare issues by identity (as a multiset), not by number, and use
one helper for every decision (`weatherGapsWithin`).

**What to do.** Before reclassifying a check (hard to advice, error to
warning, issue to note), grep every reader of the result and say, for each,
which meaning it needs. Give a decision that needs "nothing to fix" its own
input (here, `advisories`), rather than letting it read the narrowed
`passed`.

**Applies to.** `src/engine/compose.ts` (revision loop), `src/engine/curate.ts`
(`adopt`, decisions), `src/engine/plan.ts` (concept revision), `recommend.ts`
(status), the harness, and any future severity split. The same goes for any
"is the revision better?" test that counts issues instead of matching them.

**Guard.** `tests/unit/weather-alternatives.test.ts` ("a requested look's
weather gap that its own style can fill").

## LESSON-20261128-384d: Status comes from the final validation

**Context.** When the template could not meet a hard constraint, its
outfits were accepted unconditionally. `recommend()` returned status `ok`
with no errors. Codex found this on PR #8; it was fixed in `ff48bcc` (status
`constraints_unmet`). On Phase 4, the status now reads the post-curation
validation, not the pre-curation one.

**The pattern.** Status was derived from which code path ran ("the fallback
produced something") rather than from whether the final result passed.

**Reinforced (2026-12-23).** The same goes for prose. A garment's `why`
credited a learned taste from the vocabulary garment the writer picked, before
the stated fit replaced its shape and a coat covered it (BUG-20261223-999e).

**Reinforced again (2026-12-23).** `tasteApplied` reported the interpreter's
"overridden" before it looked at the outfit, so it called a leaning overruled
that the person was wearing (BUG-20261223-fcf3). The harness check that compares
the two asked only "honored, but missing?" and never "overruled, but present?".
Check agreement in both directions, and script a writer that ignores the plan:
the template almost never does.

**What to do.** Compute `status` and `errors` from the validation of the
exact outputs being returned, after every transformation. Any claim about a
look ("it follows your picks") reads the finished look too, with the test the
diagnostics use. A fallback is a
way to produce a candidate, not a guarantee that the candidate is valid.

**Applies to.** `src/engine/recommend.ts`, `src/engine/compose.ts`,
`src/engine/plan.ts` (concept status), `src/engine/curate.ts` (outcomes),
`src/baseline/runner.ts` (publishable).

**Guard.** `tests/unit/outfit-model.test.ts`, "are reported as
constraints_unmet with their issues, never as ok".

## LESSON-20261128-4cad: Text built from upstream text is held to the downstream schema

**Context.** The template appended text to concept fields: `${concept.title} for
…`. A model may write a concept title up to that schema's 80-character limit,
so the outfit title overflowed its own 80-character limit. Template output
was never parsed against the outfit schema, so validation passed anyway.
Codex found this on PR #8; it was fixed in `ff48bcc`.

**The pattern.** When stage B's schema has the same limits as stage A's, any
concatenation in B can break B's contract. That holds wherever A's text came
from, a model included. A validator that doesn't check the published schema
lets "validated" and "conforming" mean different things.

**What to do.**
- Build composed fields within the downstream limit: drop the suffix, then cut
  at a word boundary, reading the limit from the schema itself.
- Make the validator check the published schema, so a pass means the output
  conforms.

**Applies to.** `src/engine/outfit-writer.ts` (`fitToSchema`, `within`),
`src/engine/writer.ts` (concept template), `src/engine/curate.ts`
(revisions), and any future stage that composes text.

**Guard.** `tests/unit/outfit-model.test.ts`, "stay within the outfit schema
when concept text is as long as its own schema allows".
`tests/unit/outfit-validate.test.ts`, the `outfit_schema` case.

## LESSON-20261128-61fe: Test the contract's literal vocabulary

**Context.** The consumer app sends occasion values such as `active` and
`home`. The occasion rules matched only phrases ("trail run", "working from
home"), so these became `unrecognized`, and `active` lost its performance
constraint. The fixtures used realistic phrases, so no test saw the literal
values. Codex found this on PR #7; it was fixed in `d204efe`.

**Second incident (BUG-20261216-5876).** A caller sends `city: "Seattle"`;
knowledge records use the region `seattle-wa`. The engine slugged the name to
`seattle` and found nothing. Every runner, test and harness check passed
`region: "seattle-wa"` itself, taken from the fixture's legacy id, so the
derivation a real caller depends on never ran. Exploratory testing with plain
city names found it before any city record was approved.

**Third incident (BUG-20261223-0c38).** The taste contract accepts
`unspecified` on every axis. A test proved that the schema takes it, and none
ran it through the engine, which steered looks toward "unspecified". Accepting a
value isn't handling it: run every accepted value to the end.

**The pattern.** Fixtures written as natural sentences prove the phrasing
works. They don't prove the documented enum values work, and those are what
an integration actually sends.

**What to do.** For every field the consumer contract lists as an enum or a
small set of values, add a test that maps every listed value. Match literal
values as the whole value, so they don't capture longer phrases ("dinner at
a friend's home").

Call the code the way a caller does. If production derives a value (a region
from a city, a season from a date), tests and harnesses must not pass that
value in. And check the derivation against an independent list, not against
the same function the code uses.

**Applies to.** `src/engine/occasion.ts` (`OCCASION_RULES`),
`src/engine/context.ts` (`LIFESTYLE_FORMALITY`, fit and color recognition), `src/knowledge/regions.ts`
(city to region), every runner and harness section that calls the engine, and
any future request field listed in `docs/CONSUMER_INTEGRATION_CONTRACT.md`.

**Guard.** `tests/unit/engine-context.test.ts`, "recognizes every consumer
occasion value…"; `tests/unit/knowledge-regions.test.ts` and the harness's
`probe-city-name` checks.

## LESSON-20261128-6e2d: Validate meaning, not shape

**Context.** `isoDate` checked only `YYYY-MM-DD`. A value like `2026-13-01`
passed, parsed to `NaN`, and slipped past the validity-window and expiry
checks. V8 also rolls `2026-02-30` over to March 2. Codex found this on PR #6;
it was fixed in `9fa9557`.

**The pattern.** A regex proves form. Arithmetic on the value fails silently:
`NaN` makes every comparison false, so a typo can disable a whole safety
rule.

**What to do.** Validate the value the code will actually use:
- parse dates and round-trip them;
- bound numbers;
- check slugs against the registry they refer to.

Treat a comparison involving `NaN` as a bug.

**Applies to.** `src/knowledge/schema.ts` (`isoDate`, windows),
`src/knowledge/freshness.ts`, the `--as-of` parsing in `src/scripts/*`, and
any new date or number field.

**Guard.** `tests/unit/knowledge-schema.test.ts`, "rejects dates that are not
on the calendar…".

## LESSON-20261128-757c: Never treat "unreadable" as "absent" before a write

**Context.** If `snapshot.json` existed but failed to parse or validate,
`readKnowledge` returned `snapshot: null`. `prepareRelease` then treated it
as a first release and would write a new ledger over the old one. Codex found
this on PR #6; it was fixed in `9fa9557` (`snapshotStatus`).

**The pattern.** A read-modify-write that collapses "missing" and "corrupt"
into one `null` destroys history exactly when something has already gone
wrong.

**What to do.** Return distinct states (missing, invalid, valid) from any
loader whose result feeds a write. Refuse to write over an invalid file, and
say how to recover it, for example from git.

**Applies to.** `src/knowledge/store.ts` (`readKnowledge`,
`prepareRelease`), `src/scripts/knowledge.ts`, and any future cache, ledger
or stored-collection writer (Phase 5).

**Guard.** `tests/unit/knowledge-store.test.ts`, "refuses to release over an
existing snapshot it cannot read…".

## LESSON-20261128-7a38: When a rule cites a principle, implement what the principle says

**Context.** The rubric's `too_many_accents` rule cites
`tp-neutral-base-one-accent`, which allows "a single accent color … in one
or two places". The rule counted accent-colored garments, so one rust accent
on two garments counted as two. Codex found this on PR #10; it was fixed in
`c9836bb`.

**The pattern.** A rule that cites knowledge borrows its authority. If the
code measures something different from what the cited text says, the
citation is false.

**What to do.** When writing a rule that cites a knowledge record, re-read
the record and test the boundary case it describes: here, one accent in two
places.

**Applies to.** `src/engine/quality.ts` (every rule tagged with a `tp-`
record), `src/engine/outfit-validate.ts`, and template hints in
`src/engine/outfit-writer.ts`.

**Guard.** `tests/unit/quality-rubric.test.ts`, "counts distinct accent
colors…".

## LESSON-20261128-83fd: Free text never flows into structured output

**Context.** The harness's injection checks found that free text in
`preferences.fit` and `preferences.preferredColors` flowed verbatim into
garment `fit`, `color` and `name`, breaking the response schema. It was fixed
in Phase 2 (`af631bb`): fit must name a known fit term, and colors must be
plain color phrases.

**The pattern.** Anything a person or model typed is data. Copying it into a
structured field turns data into output, and possibly into instructions for a
downstream model, such as an image prompt.

**What to do.** Recognize free text against a vocabulary (fit terms, color
phrases, aesthetic slugs). Keep what doesn't match only inside the data
block (`renderRequestAsData`), and record it as an unused preference.

**Applies to.** `src/engine/context.ts`, `src/engine/palette.ts`,
`src/engine/outfit-writer.ts`, `src/engine/prompt.ts`,
`src/engine/outfit-prompt.ts`.

**Guard.** The `adversarial` section of the harness (`src/harness/adversarial.ts`):
injection into 10 fields, at both model stages.

## LESSON-20261128-b3b0: Measure per unit, then aggregate

**Context.** The Phase 0 baseline reported latency percentiles over each
scenario's summed model time. A retried scenario looked like one slow call,
and fully failed scenarios were left out. Codex found this on PR #5; it was
fixed in `4186dde`, which reports per-call latency and end-to-end latency
separately.

**The pattern.** A percentile over sums answers no question anyone asked.
The unit of a metric must match the claim made with it, such as "first
candidate latency" or "per call".

**What to do.** Flatten to the unit first (attempts, calls), then aggregate.
Report end-to-end time as its own metric, and count failures in it.

**Applies to.** `src/baseline/runner.ts`, `src/engine/recommend-runner.ts`,
`src/engine/runner.ts`, and future Phase 5 or 6 latency and cost gates.

**Guard.** `tests/unit/baseline-runner.test.ts`, which pins the per-call
semantics with known attempt latencies.

## LESSON-20261128-b4ac: Save what you ask a person to judge, from the run that was checked

**Context.** With a live model, the e2e report marked outfits "needs a
person" but threw them away. A second run gives different outfits, so the
manual checks couldn't be done against what was checked. Codex found this on
PR #9; it was fixed in `9558442`.

**The pattern.** A manual check that points at something unsaved can't be
done. Rerunning a nondeterministic system is not reproducing it.

**What to do.** Any command that defers judgment to a person writes the
exact artifacts beside its report: collections, prompts if needed, and the
calibration sheet.

**Applies to.** `src/scripts/e2e.ts`, `src/scripts/run-recommend.ts`,
`src/scripts/run-concepts.ts`, and future Phase 6 evaluation runs.

**Guard.** `tests/unit/e2e-harness.test.ts`, "CLI writes a passing report",
which checks the 20 saved collections.

## LESSON-20261128-c5bd: Stacked PRs merge bottom-up with merge commits

**Context.** Merging the stack of six PRs (#5–#10) on 2026-11-27 was first
simulated on a scratch branch.
- **Merge commits:** every step was clean, and `main` equaled each PR head.
- **Squash merging:** it conflicted in 4–6 files from the second PR on, and
  each later PR would have listed 16–32 commits from below it.
- **Retargeting:** after a base PR merges, the next PR still targets the old
  branch. Merging it without retargeting would land it there, not in `main`.

**The pattern.** Each branch in a stack contains its base's commits.
Rewriting them (squash or rebase) makes the stack disagree with itself.

**What to do.**
- Merge with "Create a merge commit", bottom-up.
- Retarget each PR to `main` right after its base merges.
- Don't delete a merged base branch until the PR above it is retargeted.
- Carry fixes up the stack with merge commits, never force-pushes.
- Before the first merge, simulate the whole sequence on a scratch branch and
  check tree equality at each step.

**Applies to.** Every multi-phase change in this repository.

**Guard.** Process; the pre-PR review (`.github/claude-review.md` §1) asks
for it.

## LESSON-20261128-c5be: Strip nondeterministic fields before diffing output

**Context.** When checking that the occasion fix left the fixtures unchanged
(2026-11-27), a raw `diff` reported 7 of 20 concept files changed. Every
difference was in `latencyMs` and `diagnostics`. Stripped of those, all 20
were identical.

**The pattern.** Raw diffs of outputs that carry timings both raise false
alarms and train people to ignore diffs. A claim like "output unchanged"
needs a stated comparison.

**What to do.** Compare outputs with timing and diagnostics removed. Say in
the PR what was compared and the result, for example "20 of 20 identical
apart from diagnostics".

**Applies to.** Any parity claim: refactors, merges, knowledge releases that
shouldn't change output.

**Guard.** Process. `tests/unit/outfit-compose.test.ts` ("is deterministic
apart from latency") applies the same rule in code.

## LESSON-20261128-e0cd: Import-graph checks skip type-only imports and carry a positive control

**Context.** The keyless-engine check walks imports to prove `src/engine`
never reaches `src/utils/config` (which exits without API keys). It
flagged a type-only import through `trend-defaults` that reached
`services/weather`, but type-only imports are erased at runtime. The walker
now skips `import type`, and a control assertion proves it still finds the
real stage 4 path to `config`.

**The pattern.** A static guard without a positive control can rot into
passing always. A guard that counts erased imports cries wolf.

**What to do.** Model what actually runs (skip `import type`), and pair every
"never reaches X" check with a "does reach X" control.

**Applies to.** `tests/unit/engine-plan.test.ts`,
`tests/unit/e2e-harness.test.ts` (the harness walker), and future
isolation checks.

**Guard.** The control assertion in `tests/unit/engine-plan.test.ts`.

## LESSON-20261212-2b70: Deployment state is checked, not read

**Context.** On 2026-12-12 an agent told the owner the service was "not
deployed anywhere". It cited the changelog header ("The service isn't
deployed yet"), a consumer doc ("Fully built, never deployed") and the
placeholder project ids in `infra/Pulumi.*.yaml`. In fact a dev stack had run
in Google Cloud since 2026-01-13. Redis and a VPC connector alone cost roughly
$50 a month (an estimate, not read from the bill). The evidence was in reach:
- eight `fix:` commits in `infra/` on 2026-01-12 and 01-13, and five more on
  01-15, one of them setting a real project id (`3fca703`);
- the owner's Docker images, tagged for that project's registry;
- the owner's earlier session, "AuraStylist-Service-Repo".

A sync commit had put the placeholder id back (BUG-20261212-7d03).

**The pattern.** A doc that says what *exists* (deployed, running, enabled,
paid for) goes stale silently. Nobody edits it when someone deploys by hand
from a laptop. A placeholder in config reads as "never configured". Prose was
weighed over history.

**What to do.** Treat deployment state as unknown until it's checked against
the world. Before stating it:
- read `DEPLOYMENT_GUIDE.md` § Deployment record;
- run `git log --all -- infra/ Dockerfile`, looking for fix commits and real
  project ids;
- ask the owner, or read their earlier sessions.

Only the provider's console or CLI makes a claim Verified. Otherwise say
"unknown" and how to check. Update the record in the same change as every
deploy or teardown.

**Applies to.** `DEPLOYMENT_GUIDE.md`, `infra/README.md`, the header of
`changelogs/unreleased.md`, the current-state lines in
`docs/CONSUMER_INTEGRATION_CONTRACT.md`, and any doc that says what runs
where.

**Guard.** `REGRESSION_TESTING_CHECKLIST.md` Part 6, before and after any
deploy or teardown. No test can see a cloud project.

## LESSON-20261212-5b36: A file-copy sync replaces fixes; it doesn't merge them

**Context.** On 2026-01-12 and 01-13, deploy fixes landed in `infra/`
(`a1bcdf3`, `bd0a033`, `260a247`, `3fca703`). On 2026-01-14, commit `9cd24a0`
("sync latest infra config from v0 backend-scaffold") copied the scaffold's
older files over them. Git saw an ordinary edit: no conflict, nothing for a
review to flag. The next day's redeploy hit the same errors, and the owner
asked whether the earlier fixes had been saved. The fixes are still missing on
`main` (BUG-20261212-7d03).

**The pattern.** Copying files in from an upstream template or a sibling repo
replaces everything that changed downstream since the last copy. It looks
like a routine update. The lines the diff removes are the fixes.

**What to do.** Never sync by copying files over. Diff upstream against this
repo and port only the upstream changes. When reviewing a sync commit, read
its removed lines and check each against `git log -p` for fix commits since
the last sync. Every fix still needed must survive.

**Applies to.** `infra/` (synced from the v0 backend scaffold),
`Dockerfile`, `docker-compose.yml`, and anything else copied from another
repo. Never copy from the consumer repo; it is read-only reference material.

**Guard.** None in code yet. The fix for BUG-20261212-7d03 should add a unit
test that pins each deploy fix in `infra/`, so a future copy fails
`npm test`. Until then, `REGRESSION_TESTING_CHECKLIST.md` Part 6.

## LESSON-20261213-87f5: Read the source itself, all of it

**Context.** Research batch 2026-W50 (`knowledge/research/2026-w50.md`) first
listed its candidates from web search summaries. Two gaps showed up when the
pages were read:
- **A summary was wrong.** Search said Pinterest's "Royalberry" trend
  appeared on scarves and sneakers. The page mentions neither: it names a
  purple top with a red skirt, a bag, hair, nails and interiors.
- **The saved page was incomplete.** The owner's first saved copy of the
  Pinterest page had its footnotes collapsed. They held the whole method:
  global data, the September 2025–August 2026 window, and the generation age
  ranges. Without them, the record's `sourceCohort` would have been guessed.
- **Two more summaries were wrong** later in the batch. The New York
  street-style page has no band jackets or lace. The Los Angeles shopping page
  names no flat shoes.

**The pattern.** The text in front of you is not the source: a summary, an
excerpt, or a page with sections folded away. Each looks complete, and the
part that is missing is usually the method: the window, the geography, the
sample. Those are exactly what a record's freshness and cohort rest on.

**What to do.** Write a record only from the page itself, read in full, with
collapsed sections opened. Check the window and geography against the
methodology, not the headline. When a field can't be read, leave the record
out and name the gap in the research pack. Never fill it from a summary.

**Applies to.** Every research batch: `knowledge/research/`,
`knowledge/evidence/contemporary.json` and `regional.json`, and
`docs/FASHION_KNOWLEDGE.md` §6.

**Guard.** `REGRESSION_TESTING_CHECKLIST.md` Part 3 (collapsed sections read;
approval re-read). The schema requires `sourceCohort.limitations` and a
`sourceCheck`, but no test can tell whether a page was read in full.

## LESSON-20261213-1c4f: A field kept out of the prompt stays out of the prose that goes in

**Context.** The source-cohort design keeps a source's audience ages in
`sourceCohort.ageBands`. `renderEvidenceAsData` doesn't render that field, so
no model ever sees "Gen Z" beside a record. Then the first four researched
records (`fashion-2026-12.1`) said "led by Gen Z and Baby Boomers" in their
summaries, and summaries *are* rendered. The writer prompt also carries the
request's age range. Once approved, a writer could have read the two together
and steered a concept by the person's age. That breaks "age is context, never
taste". Pre-PR review caught it before merge or approval (fixed in
`fashion-2026-12.2`).

**The pattern.** A boundary that drops a field protects only that field. The
same fact restated in a free-text field the boundary does render walks
straight through. Writing prose from structured data invites restating it.

**What to do.** For every field deliberately kept from a model, find each
rendered free-text field that could restate it, and check that field. The
schema does this for ages (`AGE_COHORT_TEXT` plus the record's own band
labels). Apply the same check before rendering any other withheld fact, such
as a source's city or a person's demographics.

**Applies to.** `src/knowledge/boundary.ts` (what is rendered),
`src/knowledge/schema.ts` (title and summary rules),
`knowledge/evidence/*.json`, and any future field withheld from prompts.

**Guard.** `tests/unit/knowledge-schema.test.ts`, "keeps age cohorts out of
title and summary, which reach the writers". `npm run knowledge:status`
rejects such a record.

## LESSON-20261213-012c: Set the bar and screen the sources before asking for evidence

**Context.** In research batch 2026-W50 the owner fetched every source by
hand, because this session's network blocks the publishers and Google Trends.
Three things were decided too late:
- **Two pages were last winter's.** Who What Wear's February New York
  street-style page and its Los Angeles shopping page were requested, though
  the candidate table already dated the first to February.
- **One query was too broad.** The bare word "plaid" also matches fabric,
  décor and a company name, so its rise couldn't be read as clothing.
- **The bar came after the data.** Which search rises earned a record was
  decided case by case as exports arrived. Curved bags and ballet flats got
  records; leopard coats didn't. Each call was defensible, but a bar chosen
  after seeing the data can bend to fit it.

**The pattern.** When evidence is expensive to get, the free checks must come
before the request: is the source's window current, does the query mean what
we want, and what result would count. Done afterwards, they either waste the
fetch or quietly adjust to whatever came back.

**What to do.** Before asking anyone to fetch:
- check each candidate's date and season against `seasonFor`;
- write each query as a garment taken from a page already read, with an
  established comparison term;
- apply the written bar in `docs/FASHION_KNOWLEDGE.md` §6.

Change the bar only before a batch, with a note in its research pack.

**Applies to.** Every batch's candidate list and export requests
(`knowledge/research/`), `docs/FASHION_KNOWLEDGE.md` §6, and any future
threshold applied to evidence, such as Phase 4 calibration.

**Guard.** `REGRESSION_TESTING_CHECKLIST.md` Part 3 (sources screened and the
§6 bar applied). No test can see what was asked of a person.

## LESSON-20261224-e537: Read the result as the person who gets it

**Context.** PR #14 had 452 passing tests, a clean end-to-end run and a clean
code review. The owner then asked how it looked from the user's point of view.
Reading six invented people's results from start to finish showed two mistakes:
- someone who had passed on sneakers got trail runners, reported as `honored`
  (BUG-20261224-79c0);
- a brunch request came back "for dinner" (BUG-20261224-c993).

**The pattern.** Both were an internal name doing a second job:
- **"Can't name it" was read as "it isn't one".** `unspecified` is a gap in a
  list, not evidence. The checks used the same list, so they agreed with it.
- **A group's name was shown to someone in the group.** Brunch shares dinner's
  formality, so it shared its rule, and then its label.

**It happened again in the fix.** Widening what a pass covers changed 26 looks. The
sweep counted them and checked their status, and nobody read them. One had put
insulated hiking boots on a trail runner (BUG-20261224-0ac8). Taking away an
option promotes the next one, so the new choice needs reading, not only the old
one's absence. An independent reviewer found it.

**What to do.**
- Read the results a sweep says changed, not only how many there are.
- Before calling a change to looks or wording done, print a few whole results
  next to their requests and read every sentence as that person.
- Test a claim about a garment with words written in the test, not with the
  engine's own list.
- When a rule groups several inputs, check that its label is true for each one.
- When a classifier has an "I can't tell" value, decide what each caller does
  with it.

**Applies to.** `src/engine/traits.ts`, `src/engine/taste-signals.ts`,
`src/engine/occasion.ts` (`OCCASION_RULES`, see BUG-20261224-9a08), `src/engine/palette.ts`
(`OCCASION_LABEL`), and any new occasion kind or classifier.

**Guard.** `tests/unit/taste-truth.test.ts`, "a pass covers what a person would
call that garment"; `tests/unit/outfit-compose.test.ts`, "is never called
dinner". `REGRESSION_TESTING_CHECKLIST.md` covers the reading a person must do.

**Reinforced (2026-12-25).** The inspiration catalog's filter passed its matrix of
hundreds of requests. Reading the 12 pilot results found wool overcoats at 19°C, rain
versions on dry days, and "no heels" looks whose text still described heels. The matrix
only asked the questions its author had thought of. Each find is now an assertion in
`tests/unit/catalog.test.ts`.

## LESSON-20261225-a713: Score a wording check on lines you didn't write

**Context.** BUG-20261223-6f0d needed a check for invented history ("the boots you
always choose"). The first version was a list of phrases, and it passed all 20 of
its author's examples:
- the author's next 42 rewordings: 9 caught;
- after a rewrite that caught all 42, a hundred lines from a writer who hadn't seen
  the check: 49 caught;
- after fixing the causes, a second unseen batch: 84 of 120 caught.

**The pattern.** The person who writes a word list also writes its examples, so
both share the same blind spots. A perfect score on them says nothing about a
model's wording. A list of bad phrases also has no end.

**What to do.**
- Turn the check round where you can: list what is safe, and reject the rest.
- Have someone, or an agent, who hasn't seen the check write both the bad lines and
  the harmless ones. Score those once before tuning, and report that number.
- Fix causes ("she" isn't read as "you"), not the missed lines one by one.
- After tuning on a batch, call its score a regression floor, not an accuracy.
- Say in the docs what still gets through.

**Applies to.** `src/engine/person-claims.ts`, `TREND_CLAIM` and `makesLocalClaim`
(`src/engine/validate.ts`), `src/engine/grounding.ts`, and any new check on model
prose. The trend and city checks have never been scored this way.

**Guard.** `tests/unit/person-claims.test.ts`, "doesn't get worse on 320 harmless
and 262 invented lines".

## LESSON-20261228-62bf: Account for every part of what the person said

**Context.** "Dinner, no leather, no boots" got leather boots with status `ok`
(BUG-20261228-2397). The occasion reader found "dinner" and stopped. The rest of the
sentence was dropped without a word, and no check could fail, because no check had been
told. The same happened to "birthday dinner, cocktail attire": read as a dinner, it got joggers
(BUG-20261228-ca7b).

It happened again after the reading was right. The engine knew "festival" from "errands", then
kept only a formality number, so 40 of 60 plans became one request (BUG-20261228-f5d1).

**The pattern.** A reader that looks for one thing in free text throws the rest away. The
status then describes only what was understood, so the worse the reading, the cleaner the
result looks. A schema with no place for something has the same effect.

**What to do.**
- For each free-text field, ask what else people put there, and look at what the consumer
  app accepts in the same box.
- Turn what matters into a constraint that the finished look is checked against.
- Follow each thing that was read to the choice it changes. If two different plans reach the
  chooser with equal signals, they will get the same look.
- List what was noticed and not used in `unknowns`, so "not understood" never looks like
  "satisfied".

**Applies to.** `src/engine/context.ts` (occasion, lifestyle, fit, comfort),
`src/engine/exclusions.ts` (`limitsIn`), and any new free-text field.

**Guard.** `tests/unit/exclusions.test.ts`, "clothing limits are honored" and "reports a
refusal it doesn't use".

## LESSON-20261228-6e11: A keyword counts only in the sense and role it was used in

**Context.** The occasion rules looked for a word anywhere in the text, first match
wins. "Cocktails at a rooftop lounge" was dressed for a day at home, and "running late
to brunch" for exercise (BUG-20261224-9a08). The filed fix was to patch those two
words. Phrases from a writer who hadn't seen the rules showed the same mistake in
"work", "wedding", "meeting", "board" and "formal".

**The pattern.** A word in a list is a guess about meaning. It is wrong when the word:
- has another sense ("board games", "running shoes");
- is denied ("nothing formal");
- is only the setting: when, where or with whom ("after work", "near the office").

Moving rules up or down can't fix this, because each order breaks other phrases.

**What to do.**
- Remove those three uses before matching, in one place, not with an exception inside
  each rule.
- Where the safe uses are few, list those: "running a" is exercise only before a
  marathon, a race or a distance.
- When only the removed words are left, return "unrecognized". A stated unknown is
  better than a confident wrong answer.
- Test the phrases that must keep working beside the ones being fixed.

**Applies to.** `src/engine/occasion.ts`; `recognizeFit` and `LIFESTYLE_FORMALITY` in
`src/engine/context.ts` (BUG-20261228-bde8); any new keyword table over request text.

**Guard.** `tests/unit/engine-occasion.test.ts`.

## LESSON-20261228-75c9: A table over another module's kinds lists every kind

**Context.** The catalog mapped occasion kinds to looks with a `Partial<Record<...>>`.
`main` then added eight kinds. The merge had no code conflict and every test passed, but
birthdays, concerts and coffee were all reported as "not covered".

**The pattern.** A partial table can't tell "we decided no" from "nobody has looked".
When the other module grows, the new values take the "no" path silently.

**What to do.**
- Use a full `Record`, and write `null` where the answer is a deliberate no. A new kind
  then fails the type check until someone places it.
- After merging a change to a shared type, run your feature on its new values.

**Applies to.** `SETTING_OF` in `src/catalog/retrieve.ts`; any table keyed by
`OccasionKind` or another module's union type.

**Reinforced (2026-12-29).** `main` added skirts and `statesWoman`. The merge was clean, but
four skirts now had tags in two places, and the catalog's own reading of a stated gender
differed from the engine's ("Women's" and "femme" got no range). The catalog's check caught
the first. Only reading `main`'s change against the catalog caught the second. After a clean
merge, ask what the other side now defines that this side already did. The next merge added
sleeves, hems and `keepCovered`, which the catalog had too, with a looser rule (tights
counted). It now uses the engine's. That merge also changed the hash of every look, because
the hash included tags no reviewer sees. After a real review it would have voided every
approval. Hash what the approver read, and nothing else.

**Guard.** The type check, and `tests/unit/catalog.test.ts`, "covers the everyday and
social plans the app offers", "passes every check", "the clothing range", "keeping covered" and "survives a change to
the engine's tags".

## LESSON-20261228-2d15: A strong preference for a small set makes everything alike

**Context.** Draft eveningwear (BUG-20261216-bdf0) got a weight that beat everything else,
including the penalty for repeating a piece. All 840 tests, the harness and the gap report
passed. A before-and-after sweep of 1,440 requests, crossing plans with weather, style and
clothing limits, found 61 that used to work and now failed: without silk and leather, one
shirt and one pair of shoes were left, so three looks came out nearly the same.

**The pattern.** A tag that puts a few pieces first shrinks the real vocabulary to those
pieces. It looks fine with nothing ruled out. Limits, weather and the rule that looks must
differ all draw on the same few pieces.

**What to do.**
- After adding a preferred set, compare statuses before and after with common limits applied,
  not only the looks with none.
- Give each slot two pieces that share no commonly avoided material.
- Decide what happens when the set runs out, for each case. A wedding takes a dressy
  everyday piece; black tie has no stand-in.
- Reinforced by BUG-20261228-26f1: one look built on a skirt or a dress reads the request, never
  the looks before it, and gives way when nothing suits. 11,375 pairs of requests (women against
  men, 13 sets of limits, 5 styles, 7 weathers) found no new failure.

**Applies to.** `EVENING_WEIGHT` and `chooseForWeather` in `src/engine/outfit-writer.ts`, and any
later tag that favors pieces, such as swimwear or pieces by plan (BUG-20261228-f5d1).

**Guard.** `tests/unit/eveningwear.test.ts`, "three different looks when limits leave few
evening pieces".

## LESSON-20261229-7ea7: A weather rule and a fallback must both know the plan

**Context.** A style review of the app found a knit dress offered for run club and wool at an
interview in the heat. The service had neither, but the same questions put to it found its
own versions, all with status `ok`: hiking boots and a waxed parka for a snowy run, sandals and a sun
hat at a hot interview, and a wool skirt for a cold run when trousers were ruled out
(BUG-20261229-91ad, BUG-20261229-a5e7).

**The pattern.** A rule about one thing (snow, sun, an empty slot) picks a piece that answers
that thing and nothing else. The checks repeat the same rule, so they agree with it.

**What to do.**
- When the weather asks for a piece, ask who is wearing it and for what: a runner, an
  interviewee.
- A stand-in for an empty slot keeps the plan's own requirement, not only the weather's.
- When a sister product gets a review, ask this one the same questions in the same weather,
  and read the clothes, not the status.

**Applies to.** `gripsSnow`, `outOfPlaceAtWork`, `nearest` and `chooseForWeather`
(`src/engine/garments.ts`, `src/engine/outfit-writer.ts`), and `weather-alternatives.ts`.

**Guard.** `tests/unit/activity-and-heat.test.ts`.
