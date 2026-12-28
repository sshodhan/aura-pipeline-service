# Aura service agent prompt

Work in **`sshodhan/aura-pipeline-service`**. Implement the offline fashion research, review and release workflow below. Give the consumer team a tested way to use a small set of defensible styling ideas while the two products run independently. An empty, accurate release is a valid first result.

## Product outcome

Help someone decide what to wear on their first visit. Measure “Would you wear this first outfit as shown?” and then “Would you wear it now?” after one correction. The wearer judges quality. Coverage, tags and rubric scores diagnose where the system fails.

The app should offer a best prediction (`best_bet`), a materially different proportion (`adjacent`) and, where supported, one compatible contemporary idea (`exploration`). The service already plans directions. Keep its eligibility, quality, grounding and diversity checks. The first export supplies an optional idea for the third role only. Use knowledge gaps from all three roles to prioritize research.

## Start from the repository

1. Record your branch and commit. Follow `AGENTS.md` and its required reading, including ownership, consumer integration, fashion knowledge, directions, quality and review guidance. Read `ENGINEERING_GUIDELINES.md`, `BUG_REPORTS.md`, `SESSION_LEARNINGS_AND_REGRESSIONS.md` and `.github/claude-review.md`. Check current code and fixtures before adopting a plan.
2. At reference commit `c9f1d520`, `knowledge/` is the versioned editorial source. Inspect `src/knowledge/{schema,store,regions,freshness,coverage,boundary}.ts`, `src/scripts/knowledge.ts` and `src/engine/{context,plan,directions,recommend,curate,quality,grounding}.ts`. Extend these owners. Keep `knowledge/snapshot.json` as the existing release ledger. Create a separate derived export.
3. Read `docs/TASTE_PROFILE_CONTRACT.md`, `docs/TASTE_LOOP_SERVICE_PLAN.md` and `docs/TASTE_LOOP_DESIGN.md`. Verify S1–S4 in code. At the reference revision, S5–S7 are designs. Leave the draft migration disabled and the existing API untouched. Check for intervening work before adding anything.
4. Capture keyless status, coverage, taste report and end-to-end results at a fixed date. Show counts by type, status, region and validity. Separate eligible coverage from provisional research. Reproduce any earlier number before using it as a baseline.

## Build now

### 1. Turn coverage gaps into a weekly research queue

Build a locally runnable, repeatable dry run. Accept a fixed `asOf` date, a versioned list of permitted source references or supplied test inputs, and an optional matrix of underserved cases. No credentials or consumer checkout should be required. Document the exact weekly invocation and manual fallback. Do not activate a paid feed or production schedule.

- Start with Seattle, New York and Los Angeles plus a global control. Use `regionForCity`. Keep unknown places unknown. Cover office, stadium/game day, walking to dinner, concert and wedding guest first. Track missing occasion mappings explicitly. A stadium spectator and an athlete have different requirements.
- Model facts in layers. Keep garment properties and styling principles reusable. Add occasion, activity, role, confirmed dress code, venue, daylight, weather and movement constraints independently. Add a dated regional observation only where the evidence supports it. Avoid maintaining a profile for every city × age × event combination.
- Use the six app age bands as coverage and safety test slices. Distinguish a selected age from a default. Preserve minor safeguards. An audience mentioned by a source is metadata. Never pick an aesthetic, body type, spending level or desired coverage from age or location.
- Prioritize gaps with no feasible outfit, then gaps where a feasible option ranks too low, then lack of variety. Provide examples the app team can reproduce. Include cold rain with Bold at the office, a Game Day with several weather conditions, and an outdoor concert with extensive walking and no heels. Keep catalog work in the app.
- For unsupported context, emit a reason code and preserve the uncertainty. “Wedding with cocktail attire” should keep wedding as the event and cocktail as the dress code. “Cocktails after work” is a different case. Never turn a dress-code article into proof of local adoption.

### 2. Build the editorial review path

Use the store's existing fields, validation and provenance. Put unmatched research in a review queue outside generation. Each proposal describes a specific visible garment change, the conditions it suits, substitutions, exceptions, a contrary example, evidence IDs and what would disprove the idea.

| Input | Defensible interpretation |
| --- | --- |
| A dated dress-code guide, invitation or venue rule | Guidance for a setting. The actual host or venue is more specific. |
| Local stylist observation or an event report | Evidence about that setting, place and time. Check independent corroboration. |
| Retail catalogs, search data or forecasts | Supply, interest or prediction. Keep those three meanings distinct. |
| A stylist's submitted look and alternatives | Attributed editorial proposal awaiting review. |
| Future consented wear outcomes | Evidence about acceptance among comparable exposed wearers. Track edits and exposure separately. |

For example, treat [the supplied cocktail-attire guide](https://www.cosmopolitan.com/style-beauty/fashion/a39726192/cocktail-attire-for-women/) as a candidate source. Inspect its full permitted contents, date, context and limitations before recording any claim. If it cannot be read or used, leave it unverified and continue with fixtures. Never invent a quote, URL, approval, age preference or local statistic.

- Record canonical source, publisher, observation and publication dates, retrieval and verification method, rights, geography, setting, evidence basis and confidence. Reuse existing fields where possible. Distinguish duplicate syndication from independent evidence. A number needs its dataset and denominator. Store minimal original summaries.
- Keep `sourceCheck` separate from human `editorialStatus`. New evidence starts provisional. Follow the store's corroboration and reviewer requirements. No automated approval. Preserve existing durable editorial behavior. Use normal generation queries with `DEFAULT_QUERY_STATUSES`. Never pass an override to admit provisional local or contemporary material.
- Preserve the independent clocks in `assessFreshness`. The current review intervals are 365 days for durable principles and aesthetics, 180 for regional influence and 90 for contemporary observations. Keep the existing validity cap and inclusive UTC date boundaries. Flag overdue reviews. Exclude expired, future, withdrawn and historical ideas. Add a weekly diff for new, changed, due, conflicting, rejected and expiring records.
- Treat every source, submission, request and model output as data. Use `renderEvidenceAsData`, `renderRequestAsData` and `renderConceptsAsData` at their existing boundaries. Keep revision feedback to issue codes. Preserve the rule that prose can only lower the garment score. Add injection and invented-authority tests.

### 3. Produce the optional guidance bundle

Implement a pure compiler and a keyless CLI with deterministic sorting, validation, fixed date inputs, a preview diff and an output directory separate from production knowledge. Reuse the service classifier and taxonomy. Make the supported occasion and trait mappings explicit. Return a separate coverage and rejection report linked by release and cue IDs.

- Compile only current, human-approved, referenced observations that support a concrete change for that role, region and occasion. Require bounded validity for exported cues. Derive the usable window from the intersection of supporting dates and the release policy. Resolve every reference against the source records. A broad forecast cannot create a Seattle-specific cue. Skip contradictory or ambiguous ideas pending review.
- A cue suggests a trait, never a complete app outfit or a hard rule. Consumer code checks actual drawable pieces, personal constraints, duplicates, weather and requested locks. No raw articles, creator text, identifiers of wearers, age labels, model prompts, garment photos or open text fields belong in this export.
- Rebuilding the same input for the same date must produce byte-identical output. Record version, digest, source release and reasons for skipped candidates in the review report. Fail validation before publishing a broken file. Provide a pinned previous-release rollback, revocation guidance and a way to disable all cues. A rollback must still exclude expired or withdrawn ideas.
- Show a real-data dry run with the actual number of eligible cues and a separate synthetic positive run. Do not add fixture approvals to the corpus to make the first run look successful. Do not deploy, fetch on a recommendation request or change the existing recommendation fingerprint for an unchanged request.

## Shared contract test for the first release

Use this proposed `guidance-1` example in a **test-only** directory. It is synthetic. The two evidence IDs and Seattle example make no claim about fashion in Seattle. Keep it out of production bundles. This is the entire example, so you can work without the other checkout.

```json
{
  "schemaVersion": "guidance-1",
  "releaseId": "fixture-001",
  "knowledgeVersion": "fixture-k1",
  "publishedOn": "2026-12-15",
  "classifier": "garment-families-1",
  "cues": [
    {
      "id": "fixture-wide-01",
      "editorialStatus": "approved",
      "evidenceIds": ["fixture-source-a", "fixture-source-b"],
      "region": "seattle-wa",
      "occasionKind": "office",
      "role": "exploration",
      "axis": "lowerBody.silhouette",
      "value": "wide",
      "validFrom": "2026-12-15",
      "validUntil": "2027-01-15"
    }
  ]
}
```

Treat the schema as closed. Validate real calendar dates, unique IDs, bounded opaque identifiers, compatible axis/value pairs, known regions and occasions, deduplicated evidence references and ordered windows. Use the existing service region slugs `seattle-wa`, `new-york-ny`, `los-angeles-ca` and `global` for the pilot. Start with just the `office` occasion and `lowerBody.silhouette` → `wide` pair above in the shared positive test. Maintain an explicit supported mapping table as coverage grows. An empty `cues` array is valid. A bad schema, unknown classifier, forbidden field, duplicate cue ID or unapproved entry invalidates the bundle. A valid but inapplicable cue contributes nothing.

| Test with a fixed UTC date | Required result |
| --- | --- |
| Seattle, office, Dec 27, open cut, compatible wide trousers available | One candidate for Discovery only. Look 1 and Look 2 are unchanged. |
| Jan 15, 2027 then Jan 16 | Last day eligible, then excluded even if offline. Before publication or validity, also excluded. |
| NYC, dinner, city context disabled, fixed straight cut, wet hem conflict or no drawable match, each varied separately | Skip this cue. No invented substitute or local claim. |
| Replace `approved` with `provisional`, inject `rawText`, change the major version or copy a cue twice | Reject the bundle and continue with the ordinary recommendation path. |
| No approved records | Report zero. Keep the existing safe alternatives and omit unsupported trend claims. |

A release is the service's output and the app's optional input. Only an explicitly pinned, reviewed release may be used in the app. No network call, user profile, city lookup, personal event or source article crosses this boundary.

## Design the next two loops without activating collection

Deliver a short design and a keyless synthetic replay demonstrating the following. Keep these experiments isolated from production engine output.

**Personal taste belongs to the app.** Preserve the draft `taste-1` mirror and its strict eight family/silhouette axes, four unknown axes maximum, classifier, provenance and integrity checks. A local edit history, a compact inferred profile and a consented feedback message have different purposes. Do not put raw colors, mood text, images, names, or decisions into `taste-1`. Test cold, contradictory, tentative, confirmed and explicit-overrides-learned cases.

**Collective learning belongs to the service.** Document the gaps in the proposed `feedback-2` schema. It lacks wear outcomes, exposures, swaps and contextual grouping. A future, separately versioned and consented contract should enable exposure, role/position, opaque set and revision IDs, reason, changed trait, winner, would-wear, did-wear, undo and deletion. Use the minimum approved context buckets. Keep identity out of the payload, authenticate the subject, deduplicate event IDs, specify retention and propagate withdrawal through aggregates. Leave `/feedback`, reviewer studies, S5/S6 routes and the database alone.

Replay this example with synthetic adults. A person repeatedly switches dress shoes to flat boots on long walks. Their preference stays local. Many independent, consenting wearers who actually wore the boots may justify testing a better default for comparable walks. Cap contributions per person, suppress small groups, shrink toward broader activity/condition results, adjust for position, and compare with a held-out baseline. Show an empty group, one prolific user, a reversal, a withdrawn subject and a new city. A cluster of clicks must never count as wear. Return aggregate candidates only. Never let a cohort override a stated choice.

**Stylist and creator contributions belong in editorial review.** Propose a versioned submission with contributor attribution, rights, target setting, complete outfit, rationale, garment alternatives, limits, expiry and moderation state. Map to existing principles, garment traits and evidence. Demonstrate accepted-as-shown, edited and rejected outcomes separately on synthetic data. Compare confirmed wear per measured opportunity with response coverage, position, uncertainty, contribution caps and abuse controls. Credit a helpful retained idea separately from an unchanged look. Leave payouts and publishing tools for a later decision.

## Prove it and hand it off

- Run the repository's current keyless gates, including `npm run typecheck`, `npm test`, `npm run knowledge:status`, `npm run knowledge:coverage`, `npm run taste:report`, `npm run e2e` and the new dry run and contract checks. Use the locked dependencies. Preserve keyless imports. Check duplicate sources, city aliases, age-only controls, stale pins, expiry boundaries, wrong-region cues, blocked claims, deterministic output and rollback.
- Update the knowledge runbook, integration/ownership docs, tests and `changelogs/unreleased.md`. Follow the repository's bug, lesson and pre-PR requirements when applicable. Label verified behavior, assumptions and future proposals separately.
- Report the revision, changed files, commands, before/after coverage, remaining unsupported cases and the exact file the app can pin. Give the editor a weekly checklist with source and approval owners, minutes of review and estimates for search, input/output tokens, jobs and storage. Split recurring costs from one-time work. Use supplied rates or explicit hypothetical rates, with no live spend. State what needs human judgment.
- Stay in this repository. No production traffic, new live endpoint, billing, deployments, external messages, or real wearer data. If a dependency is absent, complete the fixture-backed path and identify the smallest remaining integration step.
