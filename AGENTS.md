# Working on aura-pipeline-service

This repository is becoming Aura's **fashion intelligence service**: an
independent recommendation engine. The consumer app
([`sshodhan/v0-aura-stylist-agent`](https://github.com/sshodhan/v0-aura-stylist-agent))
renders, visualizes, saves and shares looks.

## Read first

Read these before changing recommendation logic, signals, models, prompts,
caching or API shapes:

1. [`docs/AURA_PRODUCT_CONTEXT.md`](docs/AURA_PRODUCT_CONTEXT.md): product vision,
   what a compelling recommendation is, and the consumer experience today.
2. [`docs/CONSUMER_INTEGRATION_CONTRACT.md`](docs/CONSUMER_INTEGRATION_CONTRACT.md):
   what the consumer app collects and renders, how the two repos' taxonomies and
   data models differ, and what a future service response must contain.
3. [`docs/RECOMMENDATION_OWNERSHIP.md`](docs/RECOMMENDATION_OWNERSHIP.md): which
   system owns each capability, and the dependency rules between them.
4. [`docs/FASHION_INTELLIGENCE_DESIGN.md`](docs/FASHION_INTELLIGENCE_DESIGN.md): the
   proposed phased plan. It is a proposal; confirm a phase is approved before
   building it.
5. [`docs/PHASE_0_BASELINE.md`](docs/PHASE_0_BASELINE.md): what the current
   pipeline actually does (coverage, input loss, call volume, verified defects)
   and how to run the fixture baseline.
6. [`docs/FASHION_KNOWLEDGE.md`](docs/FASHION_KNOWLEDGE.md): the versioned fashion
   knowledge store (Phase 1): record model, freshness, release ledger, editorial
   workflow, and the APIs Phase 2 consumes.
7. [`docs/STYLE_DIRECTIONS.md`](docs/STYLE_DIRECTIONS.md): the style direction
   engine (Phase 2): context interpretation, deterministic direction
   selection, the concept writers and their trust boundary, validation, the
   call budget, and what Phase 3 consumes.
8. [`docs/OUTFIT_COMPOSITION.md`](docs/OUTFIT_COMPOSITION.md): outfit composition
   (Phase 3): garment contracts, garment vocabularies, the template and model
   writers, outfit validation, the `recommend()` entry point and its budget.
9. [`docs/E2E_HARNESS.md`](docs/E2E_HARNESS.md): the end-to-end validation
   harness: what `npm run e2e` checks across Phases 0–4 and how to read a failure.
10. [`docs/QUALITY_CURATION.md`](docs/QUALITY_CURATION.md): quality and curation
    (Phase 4): the deterministic rubric and what it does not judge, decisions and
    thresholds (uncalibrated), bounded revision, the 5-call budget and the
    calibration sheets.
11. [`docs/TASTE_LOOP_SERVICE_PLAN.md`](docs/TASTE_LOOP_SERVICE_PLAN.md) and
    [`docs/TASTE_PROFILE_CONTRACT.md`](docs/TASTE_PROFILE_CONTRACT.md): the taste
    loop (Phase 5, approved 2026-12-21). The app's learned taste profile, how
    the engine accepts it, and the rule that stated preferences, weather and
    `minor_safe` always win over what was learned.
    [`docs/TASTE_LOOP_REPORT.md`](docs/TASTE_LOOP_REPORT.md) is the keyless S4
    report on the app's six scenarios (`npm run taste:report`), and
    [`docs/TASTE_LOOP_DESIGN.md`](docs/TASTE_LOOP_DESIGN.md) holds the S5 route
    (`POST /v2/recommendations`: built, runs locally only) and the S6–S7 designs
    (feedback v2, re-ranker: not built).
12. [`docs/INSPIRATION_CATALOG.md`](docs/INSPIRATION_CATALOG.md): the inspiration
    catalog: draft looks, their review by a stylist, and retrieval. Nothing is
    approved and nothing reads it yet. The plan is
    [`docs/INSPIRATION_CATALOG_PLAN.md`](docs/INSPIRATION_CATALOG_PLAN.md).

Core principle: **Aura should be a compelling stylist before it becomes a
personalized stylist.** Optimize for first-session recommendation quality, not
outfit volume or cache-hit rate.

## Institutional memory: read before, write after

Before changing code, read what this repository already learned. After fixing
a bug or hitting a gotcha, write it back.

| File | What it holds |
|---|---|
| [`BUG_REPORTS.md`](BUG_REPORTS.md) | Every bug: an open-bug index ranked by impact (P0 trust-breakers to P3 hygiene), then a permanent entry per bug |
| [`SESSION_LEARNINGS_AND_REGRESSIONS.md`](SESSION_LEARNINGS_AND_REGRESSIONS.md) | General lessons (the pattern, what to check next time, which files share the risk), with Key Takeaways at the top |
| [`ENGINEERING_GUIDELINES.md`](ENGINEERING_GUIDELINES.md) | Canonical patterns new code must follow, and known debt it must not copy. When code and this file disagree, this file wins |
| [`.github/claude-review.md`](.github/claude-review.md) | The pre-PR secondary review. Run it in full before opening, or marking ready, a PR; its §7 summary is the required output |
| [`changelogs/unreleased.md`](changelogs/unreleased.md) | An entry for every behavior, contract, knowledge or command change |
| [`REGRESSION_TESTING_CHECKLIST.md`](REGRESSION_TESTING_CHECKLIST.md) | Checks only a person, or a real-model key, can run |

- **IDs.** `npm run bug:id` and `npm run lesson:id` mint IDs from the date
  and a random suffix, so parallel PRs never collide.
- **Format test.** `tests/unit/memory-docs.test.ts` fails if an open bug is
  missing from the index, a lesson is missing its parts, or a cited ID doesn't
  exist.
- **Every bug fix leaves three traces:**
  - a `BUG_REPORTS.md` entry;
  - a regression test that fails before the fix;
  - a lesson, if the mistake could recur elsewhere.

**Design decisions: make the component contract explicit.** For each design
decision, say where it lives:

1. **Components.** The components involved, and each one's single
   responsibility.
2. **Boundaries.** What each component owns and what it delegates, and to
   whom. If two components could own the concern, name the owner and why.
3. **Evolution.** How the change extends an existing responsibility rather than
   duplicating one. Prefer the component whose job this already is, at the root
   mechanism or a shared helper.
4. **Overlap.** Any overlap, hidden coupling or second definition of the same
   rule it introduces, and how you avoid it. A change you'd copy into a second
   place should be extracted instead.

**Scope creep on finished PRs.** When asked for an add-on to a PR that has
already met its goals, say it goes beyond the PR's scope and suggest a new
branch and PR. The owner can choose to proceed on the current PR anyway.

## Architectural rules

- **Stay independent of the consumer app.** Never import, copy or vendor React
  components, UI state, browser storage, client auth, image-generation lifecycle
  code or Aisle carousel code. Integrate through versioned API contracts and
  contract tests only.
- **The consumer repo is read-only reference material.** Do not modify it from
  work in this repository.
- **Do not start cross-repository API integration** (deploying for the app,
  adding a client in the app, switching the app's traffic) unless a user asks
  for it explicitly.
- **Deployment state is checked, not read.** `DEPLOYMENT_GUIDE.md`
  § Deployment record says what runs where. Update it in the same change as
  any deploy or teardown. Check it against git history and the provider
  before repeating it (LESSON-20261212-2b70).
- **Image generation belongs to the consumer.** The service returns
  garment-level specifications detailed enough for a downstream image model. It
  does not render or store look images.
- **Evidence is untrusted data.** Pass knowledge-store text to any model only
  through `renderEvidenceAsData` (`src/knowledge/boundary.ts`), never by
  interpolating it into instructions. The schema's instruction-pattern check is
  hygiene, not a boundary.
- **Generation consumes contemporary and regional evidence only once a human
  editor approves it.** The rule lives in `DEFAULT_QUERY_STATUSES`
  (`src/knowledge/store.ts`); engine code queries without `statuses`. A source
  check is not approval. Age and city are context, never taste: nothing
  selects an aesthetic from them or from a source's age bands.
- **Never invent fashion authority.** External or dated claims need a cited
  source that was actually read (`sourceCheck`); numbers need a dataset
  (`basis: measured`). Fewer well-supported records beat more weak ones.
- **Keep the service runnable alone.** Every new capability needs a local
  execution path and mock fixtures that work without Gemini, Redis, the ML
  service or the consumer app.

## Evidence discipline

Docs in this repo label claims as **Verified** (confirmed in code at a cited
commit), **Planned** (not implemented) or **Assumption** (not yet confirmed).
Keep doing this.

- `README.md` (the "V2 Evolution Plan"), `SIGNAL_CONTRACT.md` and
  `SIGNAL_ARCHITECTURE_ROADMAP.md` are partly aspirational and have drifted from
  the code. Check the code before you rely on any of them.
  `docs/CONSUMER_INTEGRATION_CONTRACT.md` lists the known drift.
- The consumer repo has about 100 historical plan and checkpoint docs. Treat
  them as context, not as evidence of current behavior.
- When you change a taxonomy, response shape or ownership boundary, update the
  affected `docs/` file in the same change.

## Local checks

Run these from the repo root. No API keys, Redis or network are needed:

| Command | Status |
|---|---|
| `npm ci && npm run typecheck` | Passes |
| `npm test` | Passes. Unit tests live in `tests/unit/`; the stage-4 prompt is snapshot-guarded, so update the snapshot deliberately |
| `npm run baseline` | Runs the 20 fixtures through the current pipeline with a mock model and writes to `baselines/local/` (git-ignored) |
| `npm run baseline:volume` | Replays the nightly matrix (call volume, cache-key collisions) |
| `npm run knowledge:status` | Validates the fashion knowledge corpus and release ledger; exit 1 on any problem |
| `npm run knowledge:coverage` | Knowledge available to each benchmark scenario (reports gaps; no thresholds) |
| `npm run knowledge:gaps` | Runs a grid of plans × weather × city × age and ranks what goes wrong, each with a request that reproduces it; exits 1 only if age or city changes the clothes ([`docs/FASHION_KNOWLEDGE.md`](docs/FASHION_KNOWLEDGE.md) §9) |
| `npm run guidance -- --release-id ID` | Compiles the optional `guidance-1` file from approved, corroborated records, with a report of what was skipped ([`docs/GUIDANCE_EXPORT.md`](docs/GUIDANCE_EXPORT.md)). Writes to `baselines/local/`; `--rollback FILE` re-issues an earlier one |
| `npm run research:weekly -- --batch ID` | Weekly research dry run: ranked tasks, proposal checks, the diff since last week and a cost estimate ([`docs/WEEKLY_RESEARCH.md`](docs/WEEKLY_RESEARCH.md)). Writes to `baselines/local/`; never approves anything |
| `npm run knowledge:release -- --version V --notes N` | The only way to release a knowledge change (append-only ledger) |
| `npm run concepts` | Runs the 20 fixtures through the style direction engine with the template writer and writes to `baselines/local/`. `--writer gemini` needs `GEMINI_API_KEY`. |
| `npm run recommend` | Runs the 20 fixtures through `recommend()` (concepts, outfits, then curation) with the template writers and writes collections, a summary and the blind calibration CSVs to `baselines/local/`. `--revise-below N` exercises revision; `--no-curate` gives Phase 3 output. `--writer gemini` needs `GEMINI_API_KEY`. |
| `npm run taste:report` | Runs the app's six scenarios cold, with the lean profile and with the three conflict profiles (template writers, scripted models) and writes the S4 taste report to `baselines/local/`; exits 1 if a target is missed ([`docs/TASTE_LOOP_REPORT.md`](docs/TASTE_LOOP_REPORT.md)) |
| `npm run catalog:status` | Checks the inspiration catalog and reports approvals, coverage and the Phase 1 gate; exits 1 on a content problem, not on an unmet gate |
| `npm run catalog:review` / `catalog:import` | Write the stylist's review sheet and preview page to `baselines/local/catalog/`; record a completed sheet. Only a person fills it in |
| `npm run e2e` | End-to-end harness: every phase, fixture expectations, adversarial input and the consumer contract on the 20 fixtures; exits 1 on any failure. Run it before pushing engine changes. `--writer gemini` needs `GEMINI_API_KEY`. |
| `npm run simulate:collective` | Tries learning from wear on invented people only ([`docs/COLLECTIVE_LEARNING.md`](docs/COLLECTIVE_LEARNING.md)); exits 1 if a case comes out wrong. Collects nothing |
| `npm run tryout` | Builds `baselines/local/tryout.html`, a page for trying the engine by hand in a browser and recording "would you wear this?" ([`docs/TRYOUT_PAGE.md`](docs/TRYOUT_PAGE.md)) |
| `npm run serve` | Serves `POST /v2/recommendations` on this machine only, with the template writers. Needs `AURA_SIGNING_SECRETS` (`openssl rand -hex 32`) and nothing else |
| `npm run serve:request -- <request.json>` | Sends one signed request to it and prints the looks (`--json` for the whole response) |
| `npm run bug:id` / `npm run lesson:id` | Print a new collision-free ID for `BUG_REPORTS.md` or `SESSION_LEARNINGS_AND_REGRESSIONS.md` |
| `npm run lint` | Fails: there is no ESLint config in the repo |
| `cd ml-service && pytest` | Python tests for the ML service (`ml-service/tests/`) |

`src/utils/config.ts` exits the process when `GEMINI_API_KEY` or
`WEATHER_API_KEY` is unset. Code meant to run without keys belongs in
`src/pipeline/core/`, `src/baseline/`, `src/knowledge/`, `src/engine/` or `src/catalog/` and must not import
`config`, directly or indirectly (`tests/unit/engine-plan.test.ts` checks this for the engine).
The `/v2` route and its server (`src/api/recommendations-server.ts` and what it imports) follow the same rule.
`src/utils/logger.ts` is safe to import.

User text is untrusted too, and so is anything a model wrote. Pass request fields to a model only
inside a data block (`renderRequestAsData`, `src/engine/prompt.ts`), pass concepts to the outfit
stage only through `renderConceptsAsData` (`src/engine/outfit-prompt.ts`), and keep revision
feedback to issue codes (Phase 3 validation and Phase 4 rubric revisions alike). The Phase 4
rubric (`src/engine/quality.ts`) scores garment attributes. Since `rubric-0.2` it also reads the
rationales, but only to find faults (`src/engine/grounding.ts`): prose can lower a score by at most
1 and never raise one. Keep it that way so praise words cannot raise a score.
