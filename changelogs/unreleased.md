# [Unreleased]

The service isn't deployed, so everything below is unreleased. A January 2026
dev deployment of the legacy API ran until 2026-12-12; see
`DEPLOYMENT_GUIDE.md` § Deployment record. Each entry names the guard that
protects it. Newest first.

### Added (engine `recommend-0.3`, knowledge `fashion-2026-11.1`, harness `e2e-0.3`)

- **A stated style comes first, whatever the weather** (BUG-20261128-d915).
  This is the owner's store-attendant rule.
  - A stated aesthetic whose formality suits the occasion is the best bet even
    when the weather doesn't suit it. Before, 9 of 220 such requests dropped
    the style with only a note.
  - Its weather gaps are advice, not failures:
    `validation.outfits.advisories`, and `weatherAdvice` on the look. They
    never cause `constraints_unmet`, which 11 of 220 requests returned before.
- **Weather alternatives** (`weatherAlternatives[]`, new response field). A
  requested look with weather advice is followed by up to two looks, each
  passing every check:
  - `weather_ready`: the same style, with only the weather pieces borrowed;
  - `weather_first`: the style that best suits the weather.

  They are template-built, so there are no extra model calls. They appear only
  on a real weather gap, so the 20 fixtures are unchanged.
  Contract: `docs/CONSUMER_INTEGRATION_CONTRACT.md` A8.6.
  Guard: `tests/unit/weather-alternatives.test.ts`.
- **One definition of weather protection** (BUG-20261128-386c).
  `protectsAgainst` judges a vocabulary garment by its tags, and a
  model-invented one by its wording. The template, the coverage rule, the
  validator and the harness's fixture expectations all use it, so tagged wool, quilted and shearling-lined coats now
  pass the wind check in windy weather. Guard:
  `tests/unit/protection.test.ts`.
- **Harness `preference-sweep`.** Every scenario × stated aesthetic, 220
  requests, checks `shown-first`, `advice-not-failure` and `alternatives`.
  Guard: `npm run e2e` (560 pass, 0 fail, 51 need a person, 1 skipped).
- **Filed:**
  - BUG-20261128-29df: stated styles the occasion's formality rules out (23 of
    220), awaiting a decision;
  - BUG-20261128-684c: four untagged garments the wording rules accept,
    awaiting an editorial review.

### Changed

- **Knowledge release `fashion-2026-11.1`.** The soft wool wrap coat
  (romantic) and the wool blanket coat (bohemian) lose their `wind` tag: open,
  unfastened coats aren't wind-resistant. The blanket coat goes beyond what the
  owner approved and needs their confirmation. Guard:
  `tests/unit/protection.test.ts`.
- **Weather advice can't hide a writer's omission** (BUG-20261128-abfb). A
  model draft whose requested look has advice gets the stage's revision. Neither
  composition nor curation keeps a revision that adds or trades a weather gap;
  gaps are matched by identity, not count. Guard:
  `tests/unit/weather-alternatives.test.ts`.
- **Weather-first ids name the look they follow** (BUG-20261128-5adf):
  `<fingerprint>-<role>-weather-first`, so two alternatives in one response
  never share ids.
- **A hard failure that isn't weather still returns `constraints_unmet`**, for
  example an outfit with no footwear. Guard: `tests/unit/outfit-model.test.ts`.

### Added (institutional memory)

- **Institutional memory**, modeled on the Math Magic app.
  - `BUG_REPORTS.md`: bug tracker with an open-bug index ranked by impact
    (P0 trust-breakers to P3 hygiene) and a filing template.
  - `SESSION_LEARNINGS_AND_REGRESSIONS.md`: general lessons, 15 taken from
    this project's own incidents.
  - `ENGINEERING_GUIDELINES.md`: canonical patterns, and known debt not to
    copy.
  - `.github/claude-review.md`: a pre-PR review with a learning loop.
  - `REGRESSION_TESTING_CHECKLIST.md`: manual-only checks.
  - This changelog.

  Bug and lesson IDs combine the date with a random suffix
  (`npm run bug:id`, `npm run lesson:id`), so parallel PRs never collide.
  Three open bugs are filed: BUG-20261128-a9a4, BUG-20261128-386c and
  BUG-20261128-d915. Guard: `tests/unit/memory-docs.test.ts`.

### Changed (merged 2026-11-27, PRs #5–#10)

Phases 0–4 and the end-to-end harness landed on `main`. Behavior changes made
in review:

- **`recommend()` status.** It returns `constraints_unmet`, with each unmet
  check in `errors`, when the final outfits fail a hard check. It no longer
  reports `ok`.
- **Outfit schema.** Template outfits are held to the outfit schema's length
  limits, and validation checks the schema (`outfit_schema`).
- **Occasions.** The consumer's literal values `active` and `home` are
  recognized.
- **Rubric.** It counts distinct accent colors.
- **Knowledge store.** It refuses to release over an unreadable
  `snapshot.json`, and rejects impossible calendar dates.
- **Harness.** The e2e command saves each scenario's collection beside the
  report.
- **Baseline latency.** Reported per model call and end to end.

Guards: the tests named in each fix's lesson in
`SESSION_LEARNINGS_AND_REGRESSIONS.md`.
