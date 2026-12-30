# Fashion Knowledge Store (Phase 1)

**Status:** Phase 1 of [`FASHION_INTELLIGENCE_DESIGN.md`](./FASHION_INTELLIGENCE_DESIGN.md).

- **Knowledge version:** `fashion-2026-12.11`, released 2026-12-29. `npm run knowledge:status`
  prints the full ledger. The releases that matter most here are:
  - `fashion-2026-10.1` (2026-10-09) was the initial corpus.
  - `fashion-2026-10.2` adds planning profiles to the aesthetic references
    (§2).
  - `fashion-2026-10.3` adds garment vocabularies to those profiles (§2) for
    Phase 3 outfit composition.
  - `fashion-2026-11.1` is an editorial correction (BUG-20261128-386c): two
    open, unfastened coats lose their `wind` tag (romantic's soft wool wrap
    coat and bohemian's wool blanket coat). Garment tags are now the single
    source of truth for a vocabulary garment's protection, so a wrong tag is a
    wrong check ([`OUTFIT_COMPOSITION.md`](./OUTFIT_COMPOSITION.md) §3).
  - `fashion-2026-12.5` adds situational guidance (§9).
  - `fashion-2026-12.6` names the shared publisher of the two Google sources, for
    [`GUIDANCE_EXPORT.md`](./GUIDANCE_EXPORT.md).
  - `fashion-2026-12.7` adds eight workout garments to rugged-utility and
    streetwear, for heat, rain and snow (BUG-20261228-8150).
  - `fashion-2026-12.8` adds draft eveningwear with an `evening` tag
    ([`OUTFIT_COMPOSITION.md`](./OUTFIT_COMPOSITION.md) §3).
  - `fashion-2026-12.9` adds draft skirts and dresses to every aesthetic
    ([`OUTFIT_COMPOSITION.md`](./OUTFIT_COMPOSITION.md) §3).
  - `fashion-2026-12.10` tags sleeves and hems, and adds three long-sleeve workout
    tops for the heat (BUG-20261228-3da5).
  - `fashion-2026-12.11` adds three insulated, rain-proof workout jackets and an insulated running
    skirt (BUG-20261229-91ad).
- **Corpus:** 33 timeless principles (20 of them situational, §9) and 11 aesthetic references, all
  **provisional** Aura editorial judgment.
- **Contemporary and regional records:** six contemporary observations, all
  provisional, so generation doesn't use them; no regional influences (§1).
- **Eligibility:** generation uses contemporary observations and regional
  influences only once a human editor approves them. Provisional timeless
  principles and aesthetic references stay usable (§3).
- **Runtime:** nothing in the existing pipeline, prompts, Redis or API reads
  the store. The Phase 2 style direction engine
  ([`STYLE_DIRECTIONS.md`](./STYLE_DIRECTIONS.md)) and the Phase 3 outfit
  composer ([`OUTFIT_COMPOSITION.md`](./OUTFIT_COMPOSITION.md)) use it.

> **Labels.** **Implemented** means it is in code and covered by tests;
> **Planned** means later phases; **Assumption** means not yet confirmed.

---

## 1. What is in the corpus, and what is not

| Type | Records | Basis | Editorial status | Source-checked |
|---|---|---|---|---|
| `timeless_principle` | 33 | Aura editorial judgment | provisional | n/a |
| `aesthetic_reference` | 11 | Aura editorial judgment | provisional | n/a |
| `regional_influence` | **0** | – | – | – |
| `contemporary_observation` | 6 | 4 external observation (Pinterest Predicts 2027, global forecasts); 2 measured (Google Trends, New York and Los Angeles) | provisional | 6 |

**Where the researched records come from.** This session's network policy
blocks the publishers. So the owner saves each source page in a browser and
uploads it, and the page is read in full from that copy (§6). The first batch
(`knowledge/research/2026-w50.md`) produced four global Pinterest forecasts
and two city records, measured from the owner's Google Trends exports:
curved-bag searches in New York and ballet-flat searches in Los Angeles. The
exports are kept in `knowledge/research/data/`, so the numbers can be
checked. Seattle has no records yet.

Google's spring and fall 2026 search reports, and Who What Wear's February
New York street-style page, were read but not recorded: their windows had
already passed when they were read. A search summary is never the page, so
nothing is recorded from search alone (the first batch found three misreported
claims).

**Draft status.** Every record was drafted by Claude
(`reviewedBy: "claude (draft for human editorial review)"`) and waits for a
human editor to approve it. Approval is a separate act from source
verification (§2).

---

## 2. Record model

Records follow the design doc's evidence contract, with these documented
deviations (implemented in `src/knowledge/schema.ts`).

**Three separate questions.** The design contract had one
`verified | provisional | historical` status. Here it is split into three
fields:

| Field | Question it answers | Values |
|---|---|---|
| `basis` | Where does the claim come from? | `editorial_judgment` (Aura's own styling judgment) · `external_observation` (reported by a cited publication or brand) · `measured` (quantified by a dataset) |
| `sourceCheck` | Was an external claim confirmed against the content of its cited source? | `checked_against_source` (with `checkedAt` and `method`) · `not_checked`. Required for external and measured claims; forbidden for editorial judgment. |
| `editorialStatus` + `editorialReview` | Has a human editor approved the record for use? | `provisional` → `approved` (needs `approvedBy` and `approvedAt`) → `historical` |

The contract's `verified` maps to `editorialStatus: approved`. External
verification lives only in `sourceCheck`. **Approval never implies the claim
was checked.** The schema also refuses to approve an external claim that
nobody checked against its source.

**Numbers only when measured.** A `measurement` (metric, value, method,
dataset source) is allowed only when `basis` is `measured` and its source has
kind `dataset`. Nothing else may carry popularity or adoption figures. The
legacy `src/data/seasonal-trends.ts` has `popularity: 0–1` values with no
source. Those are not part of this store.

**Other additions to the contract:**

- `title`, a short display name.
- `provenance[].accessedAt`, replacing the contract's per-source `reviewedAt`.
  Editorial review now lives in `editorialReview.lastReviewedAt`.
- A per-record `knowledgeVersion`, meaning the release in which the record was
  added or last changed.
- `profile`, added in `fashion-2026-10.2`. It is allowed on
  `aesthetic_reference` records only, and is what Phase 2 direction planning
  uses. It holds:
  - `formality: [min, max]` on a 1–5 scale (1 athletic or lounge · 2 casual ·
    3 smart casual · 4 business or dressy · 5 formal);
  - `climates`: the bands it suits (`cold`, `cool`, `mild`, `warm`, `hot`);
  - `expressiveness`: 1 (restrained) to 5 (statement);
  - `palette`: core colors;
  - `preferenceTerms`: words people use for the aesthetic.

  - `garments` (added in `fashion-2026-10.3`): the garment types the
    aesthetic draws on, 14–34 per aesthetic. Each entry has `category`,
    `type`, `material`, `fit`, an optional `layer` (`base`, `mid`, `outer`),
    the `climates` and `formality` range it suits, optional `protects`
    (`rain`, `wind`, `cold`, `sun`), and optional `evening` (`black_tie`,
    `cocktail`; `fashion-2026-12.8`), which keeps a piece for those evenings. The coverage rule every aesthetic must
    meet is in [`OUTFIT_COMPOSITION.md`](./OUTFIT_COMPOSITION.md) §3.
    `protects` is what the template, the coverage rule and the validator all
    read for these garments (`protectsAgainst`), so tag only what the garment
    does as worn: an open wrap or blanket coat is warm but not wind-resistant.

  Profiles are Aura editorial judgment, provisional like the records they
  sit on. The field is optional, so older records stay valid; the planner
  skips aesthetics without one.
- `sourceCohort`, added with `fashion-2026-12.1`: whose evidence an external
  record is. It is required on every sourced `contemporary_observation` and
  `regional_influence`, forbidden on editorial judgment and on durable
  records, and absent from every older record. It holds:
  - `level` (`city`, `national`, `global`) and `region`: the population the
    source looked at. National regions are two-letter country codes (`us`).
  - `signal`: what the source reports. One of `search_interest`,
    `shopping_interest`, `editorial_observation`, `street_style` or
    `forecast`. Search or shopping interest is not proof of what people wear,
    and a forecast is not an observation.
  - `observedFrom` / `observedUntil`: the window the source covers, as it
    reports it (for example, a year of searches against the year before).
  - `ageBands`: audience ages **only when the source itself reported them**
    (for example, Pinterest's generations). They describe the source's
    audience. They are not a rule about anyone's taste, and nothing selects an
    aesthetic from them. **Ages stay here, never in `title` or `summary`.**
    Those two reach the writers next to the request's age range;
    `sourceCohort` never does (§5). The schema rejects generation or age-group
    wording in either field (`AGE_COHORT_TEXT`), and also the record's own
    band labels.
  - `limitations`: one to four plain statements of what the source cannot
    show (sample, method, scope).

  **A record's `regions` must be exactly `[sourceCohort.region]`.** A record is
  retrieved only where its source looked, so national age evidence can never
  sit on a city record, and a city record never reaches another city. A
  `regional_influence` must have a city-level cohort. There is no fallback
  from a city to its country yet: national records reach no city query
  (`knowledge:coverage` lists them separately).

  **How a request finds its city's records.** A request names its city as a
  person writes it. `regionForCity` (`src/knowledge/regions.ts`) is the one
  place that turns that into a region slug:
  - "Seattle", "seattle", "Seattle, WA" → `seattle-wa`;
  - "New York", "New York City", "NYC", "New York, NY" → `new-york-ny`;
  - "Los Angeles", "LA" → `los-angeles-ca`;
  - "Portland" → `portland-or` (the benchmark's Portland), while
    "Portland, ME" → `portland-me`;
  - "Paris, France" → `paris`, and an unknown city → a slug of its name, which
    has no records until an editor adds some under that slug.

  A record for a new city uses the slug `regionForCity` gives that city. Add a
  short form to `KNOWN_CITIES` when requests use one. The engine, coverage and
  the harness all derive the region this way, and runners never pass a region
  of their own (BUG-20261216-5876).

**Integrity checks** (`readKnowledge`):

- ids are unique and every source resolves;
- external and measured claims cite a publication, brand or dataset with a
  `sourceUrl`;
- editorial judgment cites only Aura editorial;
- every aesthetic tag is defined by an `aesthetic_reference`; the aesthetic
  vocabulary is the set of those records;
- legacy unsourced records can never be approved.

---

## 3. Freshness: review due is not the same as expired

Freshness has two independent axes (`src/knowledge/freshness.ts`):

| Axis | Applies to | Effect |
|---|---|---|
| **Validity** (`current` / `expired` / `not_yet_valid`) | Time-sensitive records only: every `contemporary_observation`, which must set `validFrom`/`validUntil` within 366 days, and any `regional_influence` that sets `validUntil`. | Expired and not-yet-valid records are **excluded** from queries by default. |
| **Review** (`current` / `review_due`) | All records. Due after 365 days (timeless, aesthetic), 180 (regional) or 90 (contemporary) since `editorialReview.lastReviewedAt`. | Review-due records **stay usable** and are flagged so an editor looks again. |

Timeless principles and aesthetic references are durable. The schema rejects
`validUntil` on them, so they can become due for review but never expire.

**Eligibility for generation.** `store.query()` with no `statuses` returns only
what generation may consume. `DEFAULT_QUERY_STATUSES` in
`src/knowledge/store.ts` is the single definition:

| Type | Returned by default |
|---|---|
| `timeless_principle`, `aesthetic_reference` | approved and provisional (the durable editorial baseline) |
| `contemporary_observation`, `regional_influence` | **approved only** |
| any | never historical, expired or not yet valid |

The engine never filters by status itself; it relies on these defaults.
Editorial tools pass `statuses` explicitly to see pending records, and
`awaitsApproval(record)` names them. A source check is not approval: a record
can be checked against its source and still wait for an editor.
`npm run e2e` (section `evidence-eligibility`) checks this on every scenario.
It also checks that records awaiting approval change no benchmark output, and
that age and city never change the selected aesthetics.

---

## 4. Versioning

**Canonical content hash** (`computeContentHash`):

1. Take every source and every evidence record.
2. Sort sources and records by `id`, in code-unit order (independent of locale
   and ICU version).
3. Sort object keys recursively. Arrays keep their order, because list order
   can carry meaning.
4. Serialize `{"evidence": [...], "sources": [...]}` with `JSON.stringify`
   and no whitespace.
5. Take the sha256 of the UTF-8 bytes.

**`snapshot.json` is never part of the input**, and neither is which file a
record lives in. Moving records between files or editing release notes doesn't
change the hash.

**Version-bump discipline is enforced separately** by the release ledger in
`snapshot.json`:

- The ledger is append-only, oldest first. Each entry is
  `{version, contentHash, releasedAt, notes}`.
- `npm run knowledge:release -- --version fashion-YYYY-MM.N --notes "…"` is
  the only supported way to add a release. It refuses a reused version, an
  unchanged content hash, content with validation problems, and an existing
  `snapshot.json` it cannot read or validate (releasing over it would drop the
  ledger; fix or restore the file first).
- Every date field must be a real calendar date: `2026-13-01` or `2026-02-30`
  fails validation, so a typo cannot silently disable a record's expiry.
- Validation fails when the current content no longer matches the latest
  release ("content changed since release …"), when two consecutive releases
  have the same hash, or when a record cites a version that was never
  released.
- Reviewers check that a PR only **appends** to `releases`.

---

## 5. Untrusted-data boundary

**The boundary.** Evidence text comes from editors and cited publications.
Consumers must pass it to any model as **quoted data**, using
`renderEvidenceAsData(hits)` (`src/knowledge/boundary.ts`). That function:

- serializes the selected fields as JSON, so quotes and newlines are escaped;
- wraps the JSON between `<<<AURA_EVIDENCE_DATA nonce=…>>>` and
  `<<<END_AURA_EVIDENCE_DATA nonce=…>>>`, using a fresh random nonce per
  render;
- states that the contents are reference material, not instructions.

Text inside a record can't predict the nonce, so it can't close the block
early.

**Supplemental hygiene.** The schema also rejects URLs in text and obviously
instruction-like phrases ("ignore previous instructions", "system prompt", …).
That check is **not** a security boundary. It misses paraphrases and other
languages, and a test demonstrates one such miss.

---

## 6. Editorial workflow (the offline refresh)

There is no scraping and no automatic ingestion. Knowledge changes arrive as
reviewed pull requests:

1. **Propose.** Add or edit records in `knowledge/evidence/*.json` with
   `editorialStatus: "provisional"` and `knowledgeVersion` set to the release
   you are about to cut. For an external observation:
   - add the source to `knowledge/sources.json`;
   - fill `provenance` (`sourceUrl`, `publishedAt`, `accessedAt`);
   - summarize **only what the page states**, paraphrased briefly;
   - set `sourceCheck: {status: "checked_against_source", checkedAt, method: "full_page_read"}`
     only after reading the page itself;
   - for contemporary records, set `validFrom` (the publish date) and a
     `validUntil` no more than 12 months later;
   - fill `sourceCohort`: the source's level and region, its signal kind and
     window, any audience ages it reported, and its limitations. Use the
     source's own geography: a national report is a national record, even
     when it mentions a city.

   - **Read the whole page.** Expand collapsed sections (footnotes,
     methodology, "read more") before saving or reading. A forecast's window,
     geography and age definitions often live there. When the session can't
     reach a publisher, the owner saves the page as a PDF with headers and
     footers, and the `sourceCheck.note` says it was read from that copy.
   - **Check the season before writing.** A record must cover the season
     generation is in or entering (`seasonFor`: December–February is winter).
     A source whose window has passed is year-over-year context in the
     research pack, not a record.
   - **Read search data year over year.** For a Google Trends export:
     - compare the same weeks or months a year earlier, so a seasonal peak
       isn't read as a rise;
     - drop the incomplete last week, and treat an all-zero chart as a failed
       load;
     - put an established comparison term in the same export. If it is flat,
       the rise isn't a general lift;
     - query a garment ("plaid coat"), not a bare word ("plaid"), which also
       matches non-clothing searches;
     - take terms from a page already read, rather than trying terms until
       one rises;
     - commit the export under `knowledge/research/data/`, and record one
       measured value with its method.

     **The bar for a contemporary record from search data.** Compare the last
     three complete months with the same months a year earlier. All three
     must hold:
     - the term is up at least 50% in at least two of the months, and not
       lower in the third;
     - the export's comparison term moves less than 20% in each month;
     - the term reads zero in at most 5 of the last 52 weeks (weekly export)
       or in none of the last 12 months (monthly export).

     Below the bar, the export goes in the research pack and is checked again
     next batch. Meeting the bar makes a record possible, not approvable:
     approval still needs a second, independent source. The bar was written
     after batch 2026-W50 and reproduces its calls: curved bags and ballet
     flats in; leopard coats, plaid coats and slim-straight jeans out. It is
     uncalibrated, like the Phase 4 thresholds. Change it only before a batch,
     with a note in that batch's research pack.

     A steady seasonal peak is a staple, not a trend. If a city source says
     people wear it, it may support a `regional_influence` record, not a
     contemporary one.

   Research arrives in weekly batches, each with a research pack in
   `knowledge/research/` that lists every source considered, what was read,
   and what was rejected and why.
2. **Check.** Run `npm run knowledge:status`. Fix every content problem.
3. **Release.** Run
   `npm run knowledge:release -- --version <next> --notes "<what changed>"`,
   then `npm test`.
4. **Approve (human editor).** Set `editorialStatus: "approved"` and
   `editorialReview.approvedBy` / `approvedAt`, then release again.
5. **Retire.** Set `editorialStatus: "historical"` rather than deleting, so
   past references still resolve.

---

## 7. Commands

| Command | What it does |
|---|---|
| `npm run knowledge:status -- [--as-of D] [--json]` | Version and latest release; counts by type, editorial status and source check; expired records; review-due records; content and release validation. Exits 1 on any problem. Local preview of the Planned `GET /v1/knowledge/status`. |
| `npm run knowledge:release -- --version V --notes N` | Appends a release (§4). |
| `npm run knowledge:gaps -- [--as-of D] [--json] [--out DIR]` | Ranks where recommendations and knowledge fail over the situation grid (§9). Exits 1 only when an invariant fails. |
| `npm run knowledge:coverage -- [--as-of D] [--json]` | Knowledge generation may use for each of the 20 benchmark scenarios, by type. No minimums for regional or contemporary evidence; absence is reported as a note. Records awaiting approval are listed per scenario (`awaitingApproval`) but not counted. Records no benchmark city retrieves, such as national evidence, are listed separately with any source age bands. |

**Coverage** (as of 2026-10-14, fall, release `fashion-2026-10.2`):

- Every scenario can draw on 13 timeless principles and 11 aesthetic
  references.
- `relaxed-coastal` is no longer limited to spring/summer. Its `warm`/`hot`
  climate profile now decides where it applies, so a hot October day in
  Miami can use it and a cold one cannot. In `fashion-2026-10.1`, fall
  scenarios had 10 aesthetic references.
- Every scenario gets 0 regional and 0 contemporary records, with notes
  saying so.
- London and Paris map to their own regions (`london`, `paris`) and never
  borrow another city's evidence.

---

## 8. What Phase 2 can consume

Phase 2 now uses these; see [`STYLE_DIRECTIONS.md`](./STYLE_DIRECTIONS.md).

All of the following is **Implemented**, pure, and key-free (no `config`,
network or model calls):

| Use | API |
|---|---|
| Load a validated, released corpus | `loadKnowledge(dir?)` → `KnowledgeStore`. Throws `KnowledgeValidationError` listing every problem. |
| Current version, for recommendation metadata | `store.knowledgeVersion` and `store.snapshot.releases` |
| Retrieve evidence for a context | `store.query({types, aesthetics, regions, includeGlobal, season, garmentCategories, statuses, asOf, includeExpired})` returns `KnowledgeHit[]` (`{evidence, freshness}`). Results are ordered approved → provisional, then by type and id. Without `statuses`, only records generation may use are returned (§3): no unapproved contemporary or regional records, no historical records. Expired records are excluded unless requested. |
| The aesthetic vocabulary, for direction planning | `store.aesthetics()` returns the 11 aesthetic slugs. The full definitions are `store.query({types: ["aesthetic_reference"]})`, each with silhouettes, materials and garment categories. |
| Cite evidence in outputs | `evidence.id` matches the planned `evidenceIds` field on `StyleConcept` and on recommendations. `store.get(id)` and `store.source(id)` resolve it. |
| Pass evidence to a model safely | `renderEvidenceAsData(hits)` returns `{nonce, text, ids}`. Phase 2 prompts should use this, never interpolate evidence text directly. |
| Qualify claims | Each hit carries `editorialStatus`, `basis`, `sourceCheck` and freshness (`validity`, `review`). Phase 2 should say "provisional" or "editorial" where relevant. |
| Region for a request's city | `regionForCity(city)` (`src/knowledge/regions.ts`): the slug the engine retrieves by default |
| Per-scenario context | `regionForScenario(scenario)` (= `regionForCity(scenario.context.city)`), `seasonFor(date)` and `scenarioCoverage(store, scenarios, asOf)` |

**Constraints Phase 2 should respect:**

- Generation gets regional or contemporary grounding only from **approved**
  records. Until an editor approves some, concepts must not claim
  city-specific or trend authority, and the validators enforce that.
- Every record is provisional editorial judgment until approved.
- Season is northern-hemisphere by date (an **Assumption**, fine for the
  current benchmark cities).

**Not in Phase 1:**

- no API endpoint (Phase 5);
- no use by the existing pipeline or prompts;
- no LLM calls;
- no automated ingestion;
- no migration of the unsourced legacy trend data in `src/data/` or the
  stage-1 defaults.

---

## 9. Situations and gaps

**Status:** Implemented in `fashion-2026-12.5`. The engine doesn't use situational
guidance yet; using it is **Planned** as its own change, with before-and-after results.

### Layers, not profiles

A situation is a set of independent facts (`src/knowledge/situations.ts`): event, role,
dress code, venue, movement, light and weather. Guidance is written against the layers
it depends on and combined. Nothing is written per city, age and event.

- **City and age aren't layers.** A city changes which evidence applies. An age changes
  safety only.
- **Unstated means unknown.** "Wedding with cocktail attire" is a wedding with a cocktail
  dress code, and the role stays unknown.
- **A dress code counts only when stated as one.** "Cocktails after work" is a plan for
  drinks.

| Component | Owns | Delegates |
|---|---|---|
| `src/knowledge/situations.ts` | The layer vocabulary, matching, and which single unknown fact would decide some guidance | – |
| `src/engine/situation.ts` | Reading a request's words into layers | The kind of occasion, to `readOccasion`; what a limit rules out, to `exclusions.ts` |
| `src/harness/gaps.ts` | Measuring and ranking failures | Every rule, to the engine |

### Situational records

A `timeless_principle` may carry `situational`: `appliesWhen`, the visible garment
`change`, `substitutes`, `exceptions`, a `contraryExample`, and `disprovedBy`. Any listed
value satisfies a layer, and every listed layer must hold.

`store.query()` returns these records only when it is given a `situation` they apply to.
A query that names none sees what it always saw, so this release changes no
recommendation. `situation: "any"` is for editorial tools.

All 20 are provisional Aura judgment drafted by Claude. None cites a source, because no
page was read for them. An editor should read each `exceptions` and `disprovedBy` first.

### The gap report

`npm run knowledge:gaps` runs 19 plans (`fixtures/situations/cases.json`) in the weather
each one needs, for Seattle, New York, Los Angeles and an unlisted city, with no age and
with each of the app's six age bands.

| Tier | Meaning |
|---|---|
| 1 infeasible | A broken limit, an unmet constraint, or clothes the vocabulary doesn't have |
| 2 buried | Something better exists or was asked for and isn't first, or a stated fact was lost |
| 3 variety | At least three unlike plans share a first look in the same weather |
| 4 knowledge | No guidance matches, or nothing local or current is approved |

Each entry says who can close it (`engine`, `vocabulary`, `research` or a `decision`)
and carries a request that reproduces it.

**Results, 2026-12-28 (template writers, 1,050 requests, `fashion-2026-12.7`):**

| Measure | Result |
|---|---|
| Plans that match some guidance in at least one weather | 15 of 19 (none before this release) |
| Different first looks | 21 across 35 plan-and-weather pairs |
| Plans sharing a first look with at least two others | 10 of 19 |
| Plan-and-weather pairs where stating female or male changes a garment | 0 of 35 |
| Pilot cities with approved local or current evidence | 0 of 3 |
| Age bands or cities that changed the clothes | 0 |

Tier 1 holds one plan: a black tie gala, which the vocabulary can't dress
(BUG-20261216-bdf0). Two others left it when their fixes landed: "no boots" (PR 19) and
playing sport in cool rain (BUG-20261228-b68e).

**What it can't tell you.** Counts weigh plans equally and say nothing about whether
anyone would wear a look. The thresholds (2 rubric points for "buried", three plans for
"shared") are uncalibrated. The dressy-piece check reads garment words.
