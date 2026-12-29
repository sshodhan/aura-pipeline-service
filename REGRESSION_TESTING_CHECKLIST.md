# Regression Testing Checklist

These are the checks a test can't run. Everything a test can decide belongs in
`npm test` and `npm run e2e`. A path that can only be checked by a person, or
needs a key this repository doesn't have, gets a numbered Part here.

- **Numbering.** Parts are numbered, and a number is never reused.
- **Citing.** Cite a Part from a PR or bug entry, for example "Part 2
  triggered".

---

## Part 1: Real-model run

**When:** any change to prompts, writers, validation, the call budget or
curation, before the change is used with a real model.

```bash
GEMINI_API_KEY=… npm run e2e -- --writer gemini --as-of <today>
GEMINI_API_KEY=… npm run recommend -- --writer gemini --save-prompts
```

- [ ] `e2e` has 0 failures. Read the `live-model` line: calls and fallbacks
  per stage.
- [ ] Fallback rate per stage is recorded in the PR. A rise against the last
  recorded run is investigated.
- [ ] At most 5 model calls per request.
- [ ] Read at least 10 of the saved `scenarios/<id>.json` collections,
  including a stated preference in bad weather. Note anything a person would
  not wear.
- [ ] No prompt in `prompts/` contains request or evidence text outside a data
  block.
- [ ] In every saved collection, search the text for "you", "your" and "the
  wearer", and read each sentence. Is everything it says about the person in the
  request (BUG-20261223-6f0d)? Add a wording that got through to
  `tests/unit/person-claims.test.ts`. Count the `unsupported_claim` revisions
  whose sentence was harmless.
- [ ] With learned taste, a real model follows `LEARNED_TASTE_RULE`
  (`src/engine/prompt.ts`): the best bet leans the learned way, and no stated
  preference, weather need or `minor_safe` gives way. No command does this yet:
  `taste:report` uses template writers and scripted models only.

## Part 2: Human read of outfits and the calibration sheet

**When:** a rubric, threshold or vocabulary change; before any phase is called
done.

- [ ] `npm run recommend` writes `calibration-sheet.csv` (blind) and
  `calibration-key.csv`.
- [ ] A person rates at least one scenario group per city without the key.
- [ ] Disagreements of 2 points or more between the rater and the rubric are
  listed in the PR, for Phase 6 calibration.
- [ ] When looks, occasion wording or learned taste change, run a few invented
  people with and without their taste, and read each result in full as that
  person. Is every occasion name, "it follows your picks" and `honored` true for
  what they asked and passed on (LESSON-20261224-e537)?

## Part 3: Knowledge release review

**When:** any change under `knowledge/`.

- [ ] Every new external claim was read in full at its source, and
  `sourceCheck` says so.
- [ ] New records are `provisional`. A named person approves them before
  they're relied on.
- [ ] `npm run knowledge:coverage` gaps are read. A gap that is stated beats a
  claim that is filled in.
- [ ] Collapsed sections of each source (footnotes, methodology) were opened
  and read. The record's window, geography and ages come from them, not from
  a search summary.
- [ ] Before sources were requested, each candidate's date and season were
  checked. Search records meet the bar in `docs/FASHION_KNOWLEDGE.md` §6:
  garment terms from a page already read, and a flat comparison term.
- [ ] When approving a contemporary or regional record: release, then run
  `npm run e2e` and `npm run recommend`. `eligibility.awaitingApproval` drops
  by the number approved. Read the collections that changed (Part 2). A
  `global` record changes every city.

## Part 4: Before any consumer integration

**When:** before the consumer app calls this service (not started; needs the
owner's explicit request).

- [ ] The open questions in `docs/CONSUMER_INTEGRATION_CONTRACT.md` §A9 are
  decided: dress-only looks, looks with no outer layer, accessories without a
  slot, and showing scores or `low_confidence`.
- [ ] How the app shows `constraints_unmet`, and the weather alternatives from
  BUG-20261128-d915, is decided and documented.
- [ ] The owner has confirmed the signed request as the credential, and how
  unreadable learned taste is handled (`docs/TASTE_LOOP_DESIGN.md` § S5).
- [ ] The app's own signing code passes `fixtures/route/signature-vectors.json`.
- [ ] An avoided color picked in the app never appears in a look: the app stores
  hex codes and the engine reads names (BUG-20261228-3975).
- [ ] The adapter shows `weatherAdvice` with its look, every time (§A8.6). A
  requested look with weather gaps is status `ok`, so an adapter that drops
  the advice presents a look unsuited to the weather as fine, with no warning.

## Part 5: Human read of weather alternatives

**When:** a change to selection, the template writer, borrowing, or the
weather alternatives (`src/engine/weather-alternatives.ts`).

- [ ] Run the e2e harness, or the sweep cases in
  `tests/unit/weather-alternatives.test.ts`, and read at least five
  `weather_ready` looks. Does each borrowed piece sit with the rest of the
  style? (For example, a bonded technical down coat on a romantic look is
  weather-correct but may read as off-style.)
- [ ] Read the matching `weather_first` looks. Is the style a stylist would
  suggest for that day?
- [ ] Read each `weatherAdvice` note and alternative `note` aloud. Each should
  be plain and accurate, with no blame on the person's choice.
- [ ] List anything off-style in the PR; editorial fixes go to the vocabulary,
  not to code.

## Part 6: Before and after any deploy or teardown

**When:** before any `pulumi up`, `pulumi destroy`, image push or console
change to a deployment of this service, and again after it.

Before:

- [ ] Read `DEPLOYMENT_GUIDE.md` § Deployment record, then check it against
  the provider's console: Cloud Run, Memorystore, Cloud Scheduler, Serverless
  VPC access, and Billing → Reports (LESSON-20261212-2b70).
- [ ] BUG-20261212-7d03 is fixed, or each of its defects is checked in the
  diff you're about to deploy.
- [ ] `git log -p -- infra/` since the last deploy: every earlier deploy fix
  is still present (LESSON-20261212-5b36).
- [ ] Images are built with `--platform linux/amd64` and pushed to the
  registry Pulumi creates.
- [ ] `POST /pipeline/trigger` is authenticated, or the service isn't public
  (`docs/PHASE_0_BASELINE.md` defect 9).
- [ ] If the deploy includes `POST /v2/recommendations`, every item in
  `docs/TASTE_LOOP_DESIGN.md` § S5, "Before a deploy", is done.
- [ ] You're on the intended project and a stack whose state matches it. The
  two January stacks don't match it; see the record.

After:

- [ ] Update `DEPLOYMENT_GUIDE.md` § Deployment record in the same PR: the
  date, project, stack, what now exists or was removed, and the evidence for
  each.
- [ ] Re-check the console and Billing → Reports a day later.

## Part 7: Stylist review of the inspiration catalog

**When:** before any catalog look counts as approved, and again for each look
that `npm run catalog:status` lists as changed since review.

- [ ] A working stylist fills in the sheet from `npm run catalog:review`. No model
  fills in a decision or a reason.
- [ ] The owner keeps the completed sheet and the stylist's name private. Neither
  is committed: this repository is public.
- [ ] They read each look's reasons and weather changes, not only its garments.
- [ ] After `npm run catalog:import`, the Phase 1 gate in `catalog:status` is read
  and any miss is reported.
- [ ] When the filter, the ranking or the looks change, read the references for
  all 12 pilot requests as the person asking (LESSON-20261224-e537).

## Part 8: An editor's read of situational guidance

**When:** a `situational` record is added or changed, and before the engine starts
using any of them.

- [ ] Read each record's `change` as the wearer. Is it one visible change they could
  make today?
- [ ] Read `exceptions` and `contraryExample`. Is a common case missing where the advice
  would be wrong, especially a culture's or a family's own custom?
- [ ] Is `disprovedBy` something wearers could actually tell us?
- [ ] Approve by name, or mark `historical`. Then release (`docs/FASHION_KNOWLEDGE.md` §6).
