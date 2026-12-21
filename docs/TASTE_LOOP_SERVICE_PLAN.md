# Taste loop: parallel service work (Phase 5 extension)

- **Date:** December 21, 2026.
- **Status:** approved by the owner on 2026-12-21 as an extension of Phase 5
  (`docs/FASHION_INTELLIGENCE_DESIGN.md`). It's a parallel track for a future
  integration. The app ships the taste loop on the device first and never waits
  for this work. Nothing here is deployed or wired to the app.
- **Companion:** the app's device-first plan, `taste-loop-plan-2026-12-21.md`, in
  `sshodhan/v0-aura-stylist-agent`. It wasn't on that repository's `main` or its
  recent branches when this plan was copied here (2026-12-21). This file, as the
  owner gave it, is the service's source.
- **Service baseline:** `sshodhan/aura-pipeline-service` `origin/main` `af8e3b13`
  (December 17, 2026).

**Progress** is tracked in [Status](#status) at the end.

## Goal

When the service is ready to own recommendation, it should accept the same taste
profile the app already uses. It should produce looks that are at least as
personal and as grounded as the app's. This track gets the service there without
deploying anything, storing any user data or changing the app.

The two tracks share only three things:

- the `TasteProfile` v1 contract, which the app owns and the service mirrors with
  JSON fixtures;
- the six shared evaluation scenarios;
- the list of generic phrases.

## Ground rules

These come from the service's own docs and from the app plan:

- **No runtime coupling.** Don't import app TypeScript. Mirror the contract with
  JSON fixtures and contract tests (`docs/CONSUMER_INTEGRATION_CONTRACT.md`,
  "Compatibility rules").
- **No deploy.** Don't recreate infrastructure, and don't change secrets or cloud
  resources. The owner took the deployment down on December 12
  (`DEPLOYMENT_GUIDE.md`). Redeploying is a separate owner decision.
- **No user data.** Don't store taste profiles or ingest feedback until the owner
  makes a consent decision. Design the storage, but don't apply it.
- **Capture stays in the app.** Signal capture, the Aisle and the taste UI stay
  consumer-owned (`docs/RECOMMENDATION_OWNERSHIP.md`).
- **The engine stays pure.** Taste adds no model calls. The default budget of at
  most 5 calls per request is unchanged, and `tests/unit/call-volume.test.ts`
  keeps passing.
- **Keyless by default.** Run evaluations with the template writers. Any paid
  model run needs the owner's approval and a stated budget.

## Work items

Do S1 to S4 in order, as code with tests. S5 to S7 are design documents and can
be written at any time.

### S1. Mirror the `TasteProfile` v1 contract (draft)

Add `docs/TASTE_PROFILE_CONTRACT.md` and a zod schema in `src/engine/taste.ts`
that mirror the app's draft:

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

Axes are `<field>.family` and `<field>.silhouette` for `baseLayer`, `lowerBody`,
`outerwear` and `footwear`. A `palette` axis is added once the app decides on it
(app plan, decision 4). The values are closed enums. Today's app values are:

| Field | Families |
| --- | --- |
| baseLayer | dress, bodysuit, hoodie, sweatshirt, polo, tee, cardigan, vest, shirt, tank, knit, top |
| lowerBody | shorts, skirt, leggings, joggers, jeans, chinos, trousers, dress, jumpsuit |
| outerwear | bolero, blazer, cardigan, overshirt, hoodie, vest, bomber, trench, parka, puffer, coat, jacket, knit |
| footwear | slingbacks, mary-janes, sneakers, boots, loafers, lace-ups, flats, sandals, mules, heels |

The silhouettes are fitted, relaxed, oversized, wide, straight, flared, tapered,
crew, vneck, turtleneck, single and double. Any field may also be
`unspecified`.

Add fixtures under `tests/fixtures/taste/`:

- cold start (no leanings);
- one tentative leaning;
- confirmed leanings;
- a learned palette leaning that conflicts with a stated avoided color;
- a teen age range;
- unknown axes only.

The schema rejects unknown axes, unknown values and free text. Mark the
contract as draft until the app's phase B freezes it.

**Done when:** the schema and contract tests pass on every fixture, and invalid
fixtures (free text, an unknown value, too many items) are rejected.

### S2. Accept an optional `taste` block in the engine request

`recommendationContextSchema` (`src/baseline/fixtures.ts`) is strict. Add an
optional, versioned `taste` field. When `taste` is absent, the request, its
interpretation and its `contextFingerprint` stay byte-identical to today.

Map the profile in `interpretContext` (`src/engine/context.ts`):

| Taste profile | Engine |
| --- | --- |
| Confirmed leanings | `inferredOpportunities`, marked as learned |
| Tentative leanings | A hint for the exploration role only |
| Passes | A soft avoid: the planner and writers avoid them unless a constraint needs them. Never `hardConstraints` or `CONSTRAINT_CODES`. |
| `unknownAxes` | `unknowns` |

Stated preferences, weather constraints and `minor_safe` always win over a
learned leaning. For example, a stated avoided color beats a learned palette
leaning.

The three roles (`src/engine/directions.ts`, `src/engine/plan.ts`):

- `best_bet` honors confirmed leanings.
- `adjacent` keeps the lifestyle direction.
- `exploration` varies one unknown axis.

This matches app phase D, so both sides learn from the same kind of pick.

**Done when:**

- [ ] `engine-context`, `engine-directions` and `engine-plan` tests cover each
  mapping and each conflict.
- [ ] Taste never relaxes `minor_safe` or a weather constraint.
- [ ] Cold requests are unchanged.
- [ ] The call-volume test is unchanged.

### S3. Grounded rationales in the rubric

Extend the rubric to `rubric-0.2` in `src/engine/quality.ts` with a grounding
check. Each rationale must:

- name a detail of its own garment (cut, length, fabric or color);
- tie it to a context fact, an evidence id or a taste leaning.

Stock phrases are flagged. Start from the existing `GENERIC_COLOR`,
`GENERIC_MATERIAL` and `GENERIC_FIT` patterns, plus compliments such as
"effortless", "perfect for" and "elevates". Keep the phrase list versioned in
this repo as the source of truth. The app's phase A copies it; nothing imports it.

Add a swap test to the harness: score each rationale against a different
scenario's context. A rationale that fits the other context just as well gets
flagged.

**Done when:** the `quality-rubric` and `quality-curate` tests cover the flags
and the swap test, and the rubric version is bumped and documented in
`docs/QUALITY_CURATION.md`.

### S4. Offline evaluation on the app's scenarios

Add the app's six `/evaluate` scenarios as service scenarios:

1. New York, unknown taste
2. Paris dinner
3. Seattle comfort
4. London work
5. Dubai hot errands
6. New York teen party

The app's exact contexts are in its `docs/evaluation/prompt-comparison-manifest.json`.
Run each one cold and with two taste fixtures: confirmed leanings, and a conflict
with a stated preference.

Report:

- stated-over-learned violations (target 0);
- whether `best_bet` honors confirmed leanings;
- whether `exploration` varies an unknown axis;
- whether distinctiveness stays at least as high as cold;
- grounding flags;
- model calls and time per request. Show p50 and p95 next to the app's 9 to 27
  seconds per look.

This is the evidence toward the ownership doc's trigger for moving garment
recommendation to the service ("recommendation parity and improved quality"),
and toward the service's own Phase 6 blind calibration.

**Done when:** a keyless report is committed under `docs/` with the commands to
rerun it.

### S5. Design: the Phase 5 route with taste (document only)

The route calls `recommend()` with the optional `taste` block on every request.
The service stays stateless and stores no taste.

- **Caller.** Only the app's server calls the route, with a server-to-server
  credential. The browser never calls it directly.
- **Identity.** Never taken from the request body. Replace the placeholder CORS
  origins in `src/api/server.ts` when the route is built.
- **Response.** The response contract is already planned in
  `docs/CONSUMER_INTEGRATION_CONTRACT.md`. The adapter to `OutfitSuggestion`
  belongs to the app.

### S6. Design: feedback contract v2 (document and unapplied migration only)

**Event kinds** match the app's ledger:

- `save`
- `share`
- `try_on`
- `aisle_keep`
- `compare_choice`
- `refine_miss`
- `not_for_me`

**Fields:**

- an event id;
- an app-generated look id;
- per-field garment traits;
- the kind and time;
- a consent version;
- a schema version.

There are no garment names, free text, photos or city.

**Rules:**

- The subject comes from a verified token, never from the request body.
- Draft `ml-service/migrations/002` (next to `001_init.sql`) for a
  `taste_events` table with 90-day retention and deletion by subject, but don't
  apply it.
- Mark `/feedback` v1 (body `userId`, 5-action enum) as deprecated.
- Blocked on the owner's consent decision and an opt-in in the app.

### S7. Design: re-ranker on garment traits (document only)

`ml-service/src/models/personalization.py` learns persona, vibe and hex scores
plus an opaque embedding, and `rerankOutfits` has no live caller. Write the
feature design and an offline training plan based on garment traits and the S6
events. Don't train anything or connect it to a live path. No trait-level events
exist until S6 is approved and the app syncs with consent.

## Sync points with the app

| When | What the service does |
| --- | --- |
| The app's phase B freezes the schema | Update the fixtures, drop "draft", rerun the contract tests |
| The app decides on palette (decision 4) | Add the `palette` axis and its values |
| The app's phase A changes the phrase list | Keep this repo's list the source, and note the version both use |
| The app's phase D lands | Check the `exploration` role still varies the same kind of axis |

## Out of scope

- Deploying anything, cloud resources and secrets.
- Any change in `v0-aura-stylist-agent`.
- Storing or reading real user data.
- Wiring the re-ranker or the ML service into a live path.

## Tracking

Linear was not connected in the session that wrote this brief. File S1 to S7 as
`AUR-###` issues in the Aura-Stylist project when it is, and link them here.

## Status

| Item | State | Where |
|---|---|---|
| S1 | Done (2026-12-21) | `docs/TASTE_PROFILE_CONTRACT.md`, `src/engine/taste.ts`, `tests/fixtures/taste/`, `tests/unit/taste-contract.test.ts` |
| S2 | Done (2026-12-21) | `src/engine/taste-signals.ts`, `src/engine/traits.ts`, `context.ts`, `directions.ts`, `outfit-writer.ts`, prompts; tests in `engine-context`, `engine-directions`, `engine-plan`, `taste-outfits` |
| S3 | Not started | |
| S4 | Not started | |
| S5 | Not started | |
| S6 | Not started | |
| S7 | Not started | |
