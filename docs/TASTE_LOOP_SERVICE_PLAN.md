# Taste loop: parallel service work (Phase 5 extension)

- **Date:** December 21, 2026. This is the owner's detailed brief of that day;
  it replaces the shorter one this file first held.
- **Status:** approved by the owner on 2026-12-21 as an extension of Phase 5
  (`docs/FASHION_INTELLIGENCE_DESIGN.md`). It's a parallel track for a future
  integration. The app ships its taste loop on the device first and never waits
  for this work. Nothing here is deployed or wired to the app.
- **Companion:** the app's device-first plan in `sshodhan/v0-aura-stylist-agent`.
- **Service baseline:** `sshodhan/aura-pipeline-service` `origin/main` `af8e3b13`
  (December 17, 2026).

**Progress** is tracked in [Status](#status) at the end.

## Goal

When the service is ready to own recommendation, it should accept the same taste
profile the app already uses, and its looks should be at least as personal and
as grounded as the app's. This track gets the service there without deploying
anything, storing user data or changing the app.

The two tracks share only:

- the `TasteProfile` contract (`taste-1`) and the garment classifier
  (`garment-families-1`), which the app owns and the service mirrors;
- the app's six evaluation scenarios;
- the stock-phrase list (`phrases-1`), which this repository owns and the app
  copies.

## Ground rules

1. **No runtime coupling with the app.** Mirror contracts with JSON fixtures and
   contract tests (`docs/CONSUMER_INTEGRATION_CONTRACT.md`, "Compatibility
   rules").
2. **No deploys.** No cloud resources, secrets or infrastructure. The owner took
   the deployment down on December 12 (`DEPLOYMENT_GUIDE.md`); redeploying is a
   separate decision.
3. **No user data.** Don't store taste profiles or ingest feedback until the
   owner decides on consent. Design storage only.
4. **Capture stays in the app.** Signal capture, the Aisle and the taste UI are
   consumer-owned (`docs/RECOMMENDATION_OWNERSHIP.md`).
5. **No new model calls.** The engine stays pure, a request stays at 5 calls or
   fewer, and `tests/unit/call-volume.test.ts` stays unchanged.
6. **Learned taste always loses.** Stated preferences, weather constraints,
   occasion formality and `minor_safe` always beat a learned leaning. Passes are
   soft avoids, never hard constraints. Taste never relaxes a safeguard.
7. **Keyless by default.** Use the template writers. A paid model run needs the
   owner's approval and a stated budget.

S1 to S4 are done in order, as code with tests. S5 to S7 started as design documents; the owner
approved building S5, locally only, on 2026-12-28.

## S1. The `TasteProfile` v1 contract and the garment classifier

**Contract `taste-1`** (`docs/TASTE_PROFILE_CONTRACT.md`):

```ts
taste = {
  version: 1,
  updatedAt: ISO datetime,
  leanings: Leaning[] (max 6),   // what the person keeps choosing
  passes: Leaning[] (max 6),     // what they keep ruling out
  unknownAxes: Axis[] (max 4),   // what there is no evidence on yet
  evidenceCount: int >= 0,
}
Leaning = { axis, value, strength: "tentative" | "confirmed", evidence: int >= 1, lastSeen: ISO datetime }
```

- `value` is a string of at most 40 characters, and one of its axis's closed
  values.
- Axes are `<field>.family` and `<field>.silhouette` for `baseLayer`,
  `lowerBody`, `outerwear` and `footwear`. Palette comes later, if the app
  decides on it.

**Classifier `garment-families-1`:** versioned data that mirrors the app's exact
word lists.
- Whole words only. The first family in order wins.
- Anything else is `unspecified`.
- One silhouette per group (fit, leg, neckline, closure).

**Fixtures** in `fixtures/taste/`: `cold.json`, `lean.json`,
`conflict-*.json`, and invalid ones, among them free text, an unknown value and
seven leanings.

The contract is a draft until the app freezes it.

**Done when:** the contract tests pass, and the classifier has table-driven tests
for every family and silhouette.

## S2. An optional `taste` block in the engine request

- **Without `taste`,** the request, its interpretation and its fingerprint stay
  byte-identical, with a test.
- **With `taste`,** the fingerprint includes a stable hash of its sorted
  contents.

| Profile | Engine |
|---|---|
| Confirmed leanings | `inferredOpportunities`, marked as learned |
| Tentative leanings | A hint for the exploration look only |
| Passes | A soft avoid: used only if a constraint needs it. Never a hard constraint |
| `unknownAxes` | `unknowns` |

**Roles:** `best_bet` honors confirmed leanings, `adjacent` keeps the lifestyle
direction, and `exploration` varies exactly one unknown axis.

**Rationales** may cite only leanings that are in the request. Enforced for model
text too since 2026-12-25 ([`STYLE_DIRECTIONS.md`](./STYLE_DIRECTIONS.md) §6a).

**Diagnostics:** `tasteApplied` lists each leaning as `honored`,
`overridden:<constraint or stated preference>` or `not_applicable`.

**Done when:** `engine-context`, `engine-directions` and `engine-plan` tests cover
every mapping and conflict, cold requests are unchanged, and the call-volume test
is unchanged.

## S3. Grounded rationales (`rubric-0.2`, `src/engine/quality.ts`)

**A rationale passes** when it:
1. names a detail of its own garment: a cut, a length (such as cropped, ankle,
   midi or longline), a fabric or a color;
2. ties that detail to a context fact (weather, temperature, occasion, a stated
   preference, an evidence id) or to a taste leaning in the request.

**Stock phrases** are flagged. Start the versioned list `phrases-1` with the
existing `GENERIC_COLOR`, `GENERIC_MATERIAL` and `GENERIC_FIT` patterns plus:
effortless, effortlessly, perfect for, perfectly, elevates, make a statement,
timeless, versatile, must-have, flattering, adds a touch of, pulls the look
together, on-trend, chic. This repository keeps the list; the app copies it.

**Swap test:** score each rationale against a different scenario's context. If it
fits just as well, flag it `not_specific`.

**Done when:** `quality-rubric` and `quality-curate` tests cover each flag and the
swap test, and `docs/QUALITY_CURATION.md` documents 0.2.

**As built** ([`QUALITY_CURATION.md`](./QUALITY_CURATION.md) §3a):

- **Codes.** `ungrounded_rationale`, `stock_phrase` and `not_specific`, on
  `contextualRelevance`, −1 in all. The rubric reads each garment's `why` and
  the styling rationale only to find faults: no wording raises a score.
- **The swap test's other context.** In the rubric it is a fixed contrast
  (the opposite weather and the other register). The S4 report also swaps
  against the other real scenarios.
- **The template writer** grounds its mid-layer, bottom and styling rationales
  in the temperature or the occasion, and names only the protections the day
  needs. No template rationale is flagged on the 20 fixtures or the 6 app
  scenarios, and garments, scores and decisions are unchanged.

## S4. Keyless offline report on the app's six scenarios

Build these as service scenarios (RecommendationContext fields):

| id | city | occasion | lifestyle | weather | demographics | preferences |
|---|---|---|---|---|---|---|
| nyc-unknown-taste | New York, NY | hangout | casual | 18°C Clear | omitted (the app defaulted to women, 25–35) | none |
| paris-dinner | Paris, France | dinner | elevated-casual | 14°C Cloudy | female, 36-45 | aesthetics: minimal |
| seattle-comfort | Seattle, WA | errands | casual | 11°C Rain, precipitation likely | male, 56+ | fit: relaxed; aesthetics: laid back |
| london-work | London, UK | work | professional | 13°C Cloudy | female, 46-55 | aesthetics: polished |
| dubai-hot-errands | Dubai, UAE | errands | casual | 36°C Sunny | female, 36-45 | none |
| nyc-minor-party | New York, NY | hangout | party | 19°C Clear | female, 15-18 | aesthetics: creative |

Run every scenario three ways:

- **cold:** no `taste`;
- **lean,** all six: confirmed `lowerBody.family` trousers (4) and
  `lowerBody.silhouette` wide (4), tentative `outerwear.family` trench (2), a
  confirmed pass on `footwear.family` heels (3). Unknown axes:
  `baseLayer.family` and `outerwear.silhouette`;
- **conflict,** three of them: Seattle with learned sandals and a fitted shape,
  London with learned joggers, Dubai with a learned parka.

**Report,** in `docs/` with the commands to rerun it:

- violations where learned taste beat a stated preference or constraint (target
  0);
- whether `best_bet` honors confirmed leanings;
- whether exploration varies an unknown axis;
- distinctiveness, at least as high as cold;
- grounding flags;
- `minor_safe` present, and every `nyc-minor-party` outfit passing the validator;
- the model calls each run would make. Real latency waits for an approved paid
  run; the app takes 9–27 seconds per look.

## S5. The route (built 2026-12-28, runs locally only)

- `recommend()` sits behind a route that receives `taste` and stores nothing.
- Only the app's server calls it, with a server-to-server credential. The browser
  never does.
- Identity never comes from the request body.
- Replace the placeholder CORS origins in `src/api/server.ts` when the route is
  built.
- The adapter to the app's own types belongs to the app.

## S6. Feedback contract v2 (document and an unapplied migration)

- **Event kinds:** `save`, `share`, `try_on`, `aisle_keep`, `compare_choice`,
  `refine_miss`, `not_for_me`.
- **Fields:** an event id, an app-generated look id, per-field garment traits, the
  kind, the time, a consent version and a schema version. No garment names, free
  text, photos or city.
- **Subject:** comes from a verified token, never the body. Mark `/feedback` v1
  deprecated.
- **Storage:** draft `ml-service/migrations/002` for a `taste_events` table with
  90-day retention and deletion by subject. Don't apply it.

## S7. Re-ranker design (document only)

`ml-service/src/models/personalization.py` learns persona, vibe and hex scores,
and `rerankOutfits` has no live caller. Write the feature design and an offline
training plan on garment traits and S6 events. Train nothing and connect nothing.

## Out of scope

Deploys, cloud resources, secrets, any change in `v0-aura-stylist-agent`, real
user data, and wiring the ML service into a live path.

## Sync points with the app

| When | What the service does |
|---|---|
| The app freezes the contract | Update the fixtures, drop "draft", rerun the contract tests |
| The app changes its classifier's words | Release `garment-families-2` with the same words, and rerun the table-driven tests |
| The app decides on palette | Add the `palette` axis and its values |
| The app copies the stock-phrase list | Note the version both use; this repository's list stays the source |

## Tracking

S1 to S7 are proposed as issues for the Aura-Stylist project. File them only when
the owner says so, and link them here.

## Status

| Item | State | Where |
|---|---|---|
| S1 | Done | `src/engine/taste.ts`, `src/engine/data/garment-families-1.json`, `src/engine/traits.ts`, `docs/TASTE_PROFILE_CONTRACT.md`, `fixtures/taste/`, `tests/unit/taste-contract.test.ts`, `tests/unit/garment-families.test.ts` |
| S2 | Done | `src/engine/taste-signals.ts`, `context.ts`, `directions.ts`, `outfit-writer.ts`, `recommend.ts`, prompts; learned-taste tests in `engine-context`, `engine-directions`, `engine-plan`, `taste-outfits` and `taste-truth` |
| S3 | Done | `src/engine/grounding.ts`, `src/engine/data/phrases-1.json`, `src/engine/quality.ts` (`rubric-0.2`), template rationales in `outfit-writer.ts`, harness `e2e-0.5`; tests in `quality-rubric` and `quality-curate` |
| S4 | Done | [`TASTE_LOOP_REPORT.md`](./TASTE_LOOP_REPORT.md); `src/harness/taste-report.ts`, `npm run taste:report`, `fixtures/app-scenarios/`, `fixtures/taste/`; `tests/unit/taste-report.test.ts`. All five targets met |
| S5 | Done, local only | [`TASTE_LOOP_DESIGN.md`](./TASTE_LOOP_DESIGN.md) § S5: `POST /v2/recommendations` for signed requests, no identity, no storage, CORS closed on both servers; `src/api/signature.ts`, `src/api/routes/recommendations.ts`, `src/api/recommendations-app.ts`, `src/api/recommendations-server.ts`, `npm run serve`; `tests/unit/recommendations-route.test.ts` |
| S6 | Designed (doc only) | [`TASTE_LOOP_DESIGN.md`](./TASTE_LOOP_DESIGN.md) § S6; `ml-service/migrations/002_taste_events.sql` (draft: refuses to run, not mounted; `tests/unit/draft-migrations.test.ts`); `/feedback` v1 marked deprecated |
| S7 | Designed (doc only) | [`TASTE_LOOP_DESIGN.md`](./TASTE_LOOP_DESIGN.md) § S7: trait affinities that emit a `TasteProfile`, not a re-rank; offline training plan |
