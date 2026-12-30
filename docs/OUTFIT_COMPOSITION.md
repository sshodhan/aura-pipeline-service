# Outfit Composition (Phase 3)

**Status:** Phase 3 of [`FASHION_INTELLIGENCE_DESIGN.md`](./FASHION_INTELLIGENCE_DESIGN.md).

- **Engine version:** `recommend-0.3` (concept stage `concepts-0.1`); reads
  knowledge release `fashion-2026-11.1`. Phase 4 added curation after this
  stage (`recommend-0.2`, [`QUALITY_CURATION.md`](./QUALITY_CURATION.md));
  `recommend-0.3` adds weather advice and weather alternatives (§5a). With
  `curate: false` the outfits below are unchanged, byte for byte, and on the 20
  benchmark fixtures `recommend-0.3` returns the same looks as `recommend-0.2`.
- **What it does:** dresses each of Phase 2's three style concepts as a
  complete outfit. Each garment has a category, layer, type, color, material,
  fit, silhouette and a reason. Each outfit adds layering, proportion, color
  and texture strategies, a styling rationale, weather notes and a pro tip.
- **Entry point:** `recommend(context, store, options)` in
  `src/engine/recommend.ts`. It is pure and key-free, and runs concepts
  (Phase 2) and then outfits.
- **Runtime:** nothing in the existing pipeline, prompts, Redis or API calls
  it. There is no HTTP endpoint (Phase 5). The local runner is
  `npm run recommend`.

> **Labels.** **Implemented** means it is in code and covered by tests;
> **Planned** means later phases; **Assumption** means not yet confirmed.

---

## 1. Flow

```
recommend(context)
  └─ planStyleDirections   Phase 2: interpret → select 3 aesthetics → write concepts → validate (≤2 model calls)
  └─ composeOutfits        Phase 3: dress each concept → validate → one revision → template fallback (≤2 model calls)
  └─ RecommendationCollection   recommendations[3] = {role, concept, outfit} + weatherAlternatives + validation + diagnostics
```

Composition is a **separate stage**. It has its own call budget, its own
revision with issue codes, and its own deterministic fallback, so a failure is
attributed to the stage that caused it. Concepts and outfits make at most
**4 model calls** (2 per stage; set with `maxModelCallsPerStage` or
`--max-calls`). Phase 4's curation can add 1, for at most 5 per request.

---

## 2. Contracts (`src/engine/outfit-types.ts`)

All of these are **Implemented**.

**`GarmentSpec`:**

| Field | Meaning |
|---|---|
| `id` | `<outfit id>-g<n>`, stable for the same request and knowledge |
| `category` | `top` · `bottom` · `dress` · `outerwear` · `footwear` · `accessory` (the pipeline's `OutfitItem` categories) |
| `layer` | `base` · `mid` · `outer` for tops and outerwear; `null` for the rest |
| `type` | Garment type without color ("wool wide-leg trousers") |
| `name` | Short display name: the color word plus the type, no period ("grey wool wide-leg trousers") |
| `color`, `material`, `fit`, `silhouette`, `details?` | Specification |
| `why` | One sentence on what the garment does for this look and weather |

`colorHex` is not produced. **Assumption:** color names are enough for image
prompts, as they are in the consumer app today.

**`OutfitSpec`:**

- `id` (`<concept id>-outfit`), `conceptId`, `role`, `aesthetic`, `title`;
- `garments` (3–7);
- `layering`, `proportionStrategy`, `colorStrategy`, `textureStrategy`;
- `stylingRationale`, `weatherNotes`, `proTip`;
- `evidenceIds`, `knowledgeVersion`.

**`RecommendationCollection`:**

- `schemaVersion`, `engineVersion`, `conceptEngineVersion`,
  `knowledgeVersion`;
- `status`: `ok` | `fallback` | `constraints_unmet` | `invalid_request` |
  `insufficient_knowledge`. `fallback` if either stage fell back.
  `constraints_unmet` if the final outfits still fail a hard check: they are
  returned, with each unmet check in `errors`, and must not be shown as valid.
  A requested look's weather gaps are advice (§5), not hard failures, so they
  never cause this status; before `recommend-0.3` they did, for 11 of 220
  benchmark scenario × preferred-aesthetic pairs;
- `requestId`, `contextFingerprint`, `asOf`, `interpreted`, `selection`;
- `recommendations[3]`, each `{role, concept, outfit, weatherAdvice?}`;
- `weatherAlternatives[]` (§5a), empty unless a requested look has weather
  advice;
- `validation: {concepts, outfits}`, where `outfits` adds `advisories` beside
  `issues`; `errors`;
- `diagnostics: {concepts, outfits, totalModelCalls, latencyMs}`.

---

## 3. Garment vocabularies (knowledge release `fashion-2026-12.11`)

Every aesthetic profile now has `garments[]`: 270 options across the 11
aesthetics, Aura editorial and provisional
([`FASHION_KNOWLEDGE.md`](./FASHION_KNOWLEDGE.md) §2). Each option gives:

- `category`, `type`, `material`, `fit` and `layer`;
- the `climates` and `formality` range it suits;
- what weather it `protects` against: `rain`, `wind`, `cold` or `sun`;
- the `sleeve` (`none`, `short`, `long`) of a base top or dress, and the `hem` (`short`, `knee`,
  `midi`, `full`) of a bottom or dress, for someone who keeps covered (`src/engine/coverage.ts`);
- for eveningwear only, the evenings it is for (`evening`: `black_tie`, `cocktail`).

**Eveningwear** (`fashion-2026-12.8`, 29 new types, drafts). `eveningLevel` (`situation.ts`) says
whether a plan calls for it, and `suitsEvening` (`garments.ts`) is the one rule that keeps a
tagged piece out of every other plan, for the template, learned taste and the options a model
sees. It doesn't count toward the coverage rule.

**One definition of protection** (since 2026-11-28, BUG-20261128-386c).
`protectsAgainst(garment, need, index?)` in `src/engine/garments.ts` is the
only place that decides whether a garment protects against rain, wind, cold or
sun. The template, the coverage rule, the validator and the e2e harness's
fixture expectations all call it.

- **A vocabulary garment** (a `GarmentOption`, or a written garment whose
  `type` is in the vocabulary index, `garmentIndex(store)`) is judged by its
  `protects` tags. The tags are the editorial record, so they are the truth.
- **A garment a model invented** is judged by its wording: water-resistant
  materials and rain footwear for rain, insulating materials for cold,
  wind-resistant shells for wind, a hat or sunglasses for sun.
- Before this, the checker read wording only, and disagreed with the tags on 12
  garments. 8 were coats tagged for wind (wool, quilted, shearling-lined).
  Two of them lost the tag in the review below, and the other 6 now pass in
  windy weather. The remaining 4 pass on wording but have no tag
  (BUG-20261128-684c, an editorial review).
- Release `fashion-2026-11.1` removed `wind` from two open, unfastened coats
  whose tag was wrong: romantic's soft wool wrap coat and bohemian's wool
  blanket coat.

**Coverage rule.** `garmentCoverageGaps` in `src/engine/garments.ts` is
tested for all 11 aesthetics. For every climate and formality level an
aesthetic claims, it must have:

- a base top, a bottom and footwear;
- for cold and cool, an insulating outer layer;
- for cold, an outer layer that is both insulating and rain-capable, and
  boots (for snow and cold rain);
- rain-capable footwear in every claimed climate;
- if it reaches formality 1, where workouts are dressed: rain-capable **sports**
  footwear in every claimed climate, and sports boots for snow in the cold
  (BUG-20261228-8150);
- a shade accessory for warm and hot;
- a rain-capable outer layer somewhere.

**Sports kit stays with sport.** A garment tagged for formality 1 only is for
workouts, errands and days at home dressed at level 1. The template never uses it
when the look aims higher (`isSportsKitOutOfPlace`), even though it lets other
garments step one level down.

**Gender expression.** Left to itself the keyless template never picks
dresses, skirts, blouses, heels or similar (`TEMPLATE_EXCLUDED`), so it makes
no gendered default. The one exception is the owner's decision of 2026-12-28
(BUG-20261228-26f1): when the request states a woman (`statesWoman`), **one of
the three looks is built on a skirt or a dress.**

- **Who.** A stated woman only. Unstated, non-binary, negated and mixed
  answers get the same looks a man gets.
- **Which look.** `skirtLookRole` (`outfit-writer.ts`): the best bet for an evening
  date, an anniversary, a party, a wedding, prom or other eveningwear (the owner's
  decision of 2026-12-29). For any other plan, the adjacent look, or the exploration
  look when the adjacent style has nothing that suits. Never a weather alternative.
- **What suits.** `skirtsFor` asks for the exact climate and an overlapping
  formality, with no stretching. It leaves out what the person ruled out or
  passed on, slips and bias cuts for someone who may be under 18, and festive
  prints at a funeral. Only eveningwear may come from another style.
- **When not.** Exercise, and a plan nobody recognized.
- **Snow** asks for boots and tights as well as the usual coat, so ruling out either
  leaves trousers.
- **A dress** fills the top slot and leaves the bottom empty. Only a layer that
  opens at the front goes over it, and no evening jacket goes over an evening
  dress. A handbag or clutch makes up the third piece in warm weather, so
  ruling out bags leaves skirts only. In cool and cold weather the tip is
  opaque tights, so ruling out tights leaves neither.

The 20 skirts, dresses and gowns added in `fashion-2026-12.9` are drafts no
editor has read. Those options are also data for the model writer. The model is told to use
garments consistent with a stated gender expression, without stereotyped
defaults.

---

## 4. Writers and the trust boundary (`outfit-writer.ts`, `outfit-prompt.ts`)

**`TemplateOutfitWriter`** (deterministic, no model):

- **Slots.** It fills a base top, a bottom and footwear. It adds:
  - a middle layer in cold or cool weather;
  - an outer layer when the context has rain, snow, cold, wind or a cool
    "warm layer" need;
  - a light layer in mild weather;
  - a tailored layer for formal and business occasions, and for black tie, cocktail and business formal codes;
  - a shade accessory in strong sun, or a warm one in the cold.
- **Choice.** For each slot it picks the vocabulary option that best fits the
  climate band, the occasion's formality band and target, and athletic needs.
  Weather needs (`protects`) are a hard filter whenever some option meets
  them. In the heat, heavy fabrics are penalized. A garment type already used
  by an earlier role is penalized, so the three outfits differ.
- **Eveningwear.** When the plan calls for it, tagged pieces come first in every slot that has
  one, and a style without its own borrows from the closest. So does one whose piece an earlier
  look wears; for cocktail a dressy everyday piece also beats a repeat. Weather needs and clothing limits
  still win. The outer layer over it is a coat. For black tie the shirt is white, the trousers
  are dark and a stated color goes on the jacket. Daytime knitwear at black tie is an
  `occasion_mismatch`.
- **Workouts** (`signals.exercise`: `run`, `hike` or `training`). In snow a hike gets boots, and a run or an
  indoor workout gets rain-proof trail running shoes (`gripsSnow`). A run prefers running tights and
  running tops, except for someone who may be under 18. When limits empty a slot, the stand-in is still sports
  clothing (BUG-20261229-91ad).
- **Working days in the heat** (`outOfPlaceAtWork`). For business and office plans, sandals, western
  boots, sun hats and caps give way to other pieces, borrowed from the closest style if need be.
  They stay only when the limits leave nothing else, and the validator reports open shoes at a business
  plan. When it is hot, the tailored jacket is described as carried outdoors and worn indoors
  (BUG-20261229-a5e7).
- **Clothing limits** (`src/engine/exclusions.ts`). What the person ruled out is removed
  before anything is scored, so no weather need or hint can bring it back. Leather
  pieces come back in vegan leather. When a limit takes the style's answer for a slot,
  that piece comes from the closest style. If no style has one that suits the day, the
  nearest allowed garment is used and the checks report what it misses.
- **Colors.** It uses the concept template's palette helper
  (`composePalette`, `src/engine/palette.ts`): avoided colors are removed, a
  stated preferred color becomes the top's color, and footwear stays neutral.
- **Fit.** A requested fit is applied to the top, bottom and outer layer.
- **A requested style in weather it doesn't claim.** When the aesthetic is a
  stated preference and every climate it claims is two or more bands from
  today's, its own garments are still used, nearest climate first
  (`relaxClimate`). The look is the person's; its weather gaps become advice
  (§5).
- **Borrowing** (`TemplateHint.borrowWeatherPieces`, used only for the
  weather-ready alternative in §5a). A slot whose own pick doesn't meet the
  weather takes the closest aesthetic's piece that does (nearest by
  `aestheticDistance`), never relaxed on climate. Every other slot keeps the
  aesthetic's own garment.

It runs in tests and local runs, and is the fallback. **It makes no claim to
editorial quality.**

**`ModelOutfitWriter`** makes one call for all three outfits. The prompt
carries three nonce-tagged data blocks:

- the request (`AURA_REQUEST_DATA`);
- the concepts plus each aesthetic's `garmentOptions` (`AURA_CONCEPT_DATA`).
  Concepts can be model output from stage 1, so they are data too;
- the evidence (`AURA_EVIDENCE_DATA`, via `renderEvidenceAsData`).

Instructions name only roles, aesthetic slugs, evidence ids, issue codes and
field or category names. Revision feedback is issue codes only (for example
`incomplete_outfit · best_bet · footwear`). Tests check that a fake closing
delimiter or an injected instruction inside a concept never escapes its
block.

**Learned taste in the template writer (Phase 5, taste loop S2).** Taste only
reorders garments that already qualify, and only ones that suit the request on
their own (`garmentConflict` in `src/engine/taste-signals.ts` finds nothing).
- **Best bet:** each confirmed leaning a garment matches is +3
  (`TASTE_LEANING_WEIGHT`, about one weather protection).
- **Exploration:** each tentative hint a garment matches is +2
  (`TASTE_HINT_WEIGHT`). A garment that differs from the best bet on the one
  varied unknown axis is +3 (`TASTE_VARY_WEIGHT`).
- **Passes, in every look:** the garment is first chosen as usual. If it is
  passed, a garment that gives the same needed protections replaces it, from the
  same aesthetic first and then from the closest one. With no such garment, the
  passed one stays, because the weather wins.
- **Adjacent:** follows no leanings.
- **Saying so:** a best-bet garment that shows a confirmed leaning says it in its
  own `why` ("It follows your 4 picks of trousers"). It is read from the finished
  garments in the app's slots, exactly as `tasteApplied` reads them, so a layer
  under the coat or a shape the stated fit replaced is not credited
  (BUG-20261223-999e). A model may use only the same sentence, on the same test
  (`garmentShowing`); any other claim about the person's history is
  `unsupported_claim`.
- **Colors:** taste doesn't touch the palette. The contract has no palette axis
  yet.

**Diagnostics.** With taste in the request, `diagnostics.tasteApplied` lists each
leaning and pass with its outcome: `honored`, `overridden:<constraint or stated
preference>`, `not_applicable` or `not_honored`
(`docs/TASTE_PROFILE_CONTRACT.md`). It is read from the finished, curated looks,
not from the writer's intentions, so it also holds for a model writer. A reason
is given only when the look agrees with it: a leaning the engine set aside is
still `honored` when its look shows it anyway (BUG-20261223-fcf3). A cold request
has no such field.

What a garment *is* in the app's terms (its field, family and silhouettes) has
one definition, `src/engine/traits.ts`, on the versioned classifier
`garment-families-1`. The writer, the planner, the harness adapter and the
diagnostics all use it. 17 of the 168 vocabulary garments that fill one of the
app's fields get no family, because the app's word lists don't name them. A
leaning can't land on those. A pass reads further: `hasPassedTrait` adds the
service's `pass-words-1`, so a pass on sneakers also covers trail runners
(`docs/TASTE_PROFILE_CONTRACT.md`, "Known gap").

On the 20 benchmark scenarios with the `lean` fixture, the best bet follows 32 of
the 40 possible confirmed leanings, against 19 without taste. With a pass on
boots alone, looks with boots drop from 25 of 60 to 6: the three looks in each of
the two snow scenarios, reported as `overridden:snow_protection`. No scenario's
status or validation changes with any of the five taste fixtures.

---

## 5. Validation (`src/engine/outfit-validate.ts`)

The checks are deterministic and structural:

| Code | Check |
|---|---|
| `outfit_coverage` / `aesthetic_mismatch` | One outfit per concept, with the concept's role and aesthetic |
| `incomplete_outfit` | One pair of footwear; a dress, or a top and a bottom; 3–7 garments |
| `missing_outer_layer` | An outer layer is present for rain, snow, cold or wind |
| `missing_constraint` | Each weather need is met **on the garment that handles it**: a water-resistant outer layer and rain-capable footwear; boots for snow (for a run or an indoor workout, rain-proof trail running shoes will do); an insulating outer layer for cold; a wind-resistant outer layer; a mid or outer layer for cool or mild; nothing heavy and something breathable in the heat; a hat or sunglasses in strong sun; running footwear and technical fabrics for athletic activity |
| `occasion_mismatch` | Nothing too casual (hoodies, joggers, shorts, graphic tees, trainers, …) for formal or business occasions; no sandals or other open shoes at business ones; no sneakers, tees or denim at formal events |
| `avoided_color` | No avoided color in any garment's color, name or details, or in the color strategy |
| `avoided_item` | No garment is, is made of or is trimmed with something the person ruled out, and no text suggests it. Saying it was left out ("instead of leather") is fine |
| `name_format` | The name contains its color word, has no period and is at most 80 characters (the consumer shows text before the first `.`) |
| `generic_why` | Each garment's reason has at least 5 words and isn't carried by praise words |
| `fit_not_honored` | A requested fit appears on a main garment |
| `not_distinct_garments` | Every pair of outfits differs by garment type in at least **2 core slots** (top or dress, bottom, outer layer, footwear). This is the consumer Aisle gate's rule. |
| `evidence_not_provided` / `unsupported_claim` / `minor_safety` | As in Phase 2: cited ids were provided; no city or trend claims without evidence, and nothing about the person that the request doesn't say ([`STYLE_DIRECTIONS.md`](./STYLE_DIRECTIONS.md) §6a); age-appropriate for minors, which includes no bodysuits (owner's decision, 2026-12-23) |
| `outfit_schema` | Every outfit conforms to the published draft schema (lengths, enums, required fields). Model output is parsed against it already; this also covers template output, whose text is built from concept text and is held to the schema's limits |

**Weather checks on a requested look are advice** (since 2026-11-28,
BUG-20261128-d915). An outfit whose aesthetic is a stated preference is the
person's request:

- its weather issues (`missing_outer_layer`, and `missing_constraint` for rain,
  snow, insulation, wind, warm or light layer, breathable or sun) go to
  `validation.outfits.advisories`, not `issues`;
- they never make the collection `constraints_unmet`;
- each such look carries `weatherAdvice` (§5a).

Every other check still applies to it, and every check, weather included,
still applies to the other looks and to the alternatives.

Advice is for gaps the style can't fill, not for a piece the writer left out
(BUG-20261128-abfb):

- **Model drafts.** A passing model draft whose requested look has advisories
  gets the stage's revision, with their codes. This stays within the stage's 2
  calls.
- **Template drafts** need no revision: the template already picks a
  weather-meeting garment whenever the style has one.
- **Curation** never keeps a revision that adds an advisory.
- **One rule for both.** A revision may remove weather gaps, never trade one
  for another. `weatherGapsWithin(after, before)` matches advisories by
  identity (role, code, constraint, category), not by count. Dropping an
  inadequate coat swaps its protection gaps for a single
  `missing_outer_layer`, so a count check would let it through.

`outfitIssues(outfit, input)` runs every per-outfit check (schema, completeness,
weather, occasion, colors, names, reasons, fit, evidence, safety) on one outfit.
`validateOutfits` uses it for each look, and the alternatives use it too.

**What this does not judge.**

- Whether a garment is well chosen, colors harmonize, proportions flatter or
  the outfit is compelling.
- Keyword checks show a requirement is addressed in words, not well.
- The rubric and curation are Phase 4
  ([`QUALITY_CURATION.md`](./QUALITY_CURATION.md)); human calibration is
  Phase 6.

---

## 5a. Weather alternatives (`src/engine/weather-alternatives.ts`)

**The rule** is the owner's: "just like in a store, the attendee will always
first show you what you asked and then follow up with something that is more
appropriate but they never not listen to the customer."

**What the collection carries.** When a requested look has weather advisories:

- **The look stays first and unchanged.** `recommendations[i].weatherAdvice`
  holds a plain note and the gaps: `{note, gaps: [{constraint, category,
  message}]}`. The note reads "This is the style you asked for. It isn't built
  for today's rain and cold, so weather-ready options follow it."
- **`weatherAlternatives[]` follow it**, up to two per requested look, in
  this order:
  - **`weather_ready`**: the same concept, rewritten by the template with
    borrowing on (§4). Only the pieces that miss the weather come from a close
    style. `borrowed` lists them, and the note says which. Its outfit id is
    `<concept id>-weather-ready`.
  - **`weather_first`**: the aesthetic that best suits today's weather. It must
    be eligible, fully suit the climate (`climateFit` 1) and not already be one
    of the three looks. It gets a template concept (validated like any concept)
    and a template outfit. Its concept id is
    `<fingerprint>-<role it follows>-weather-first`, so two requested looks
    with advice get distinct alternatives.
- Each alternative has `kind`, `follows` (the role of the look it follows),
  `concept`, `outfit`, `note` and `borrowed`.

**Guarantees.**

- **Only on a real gap.** With no weather advisories, `weatherAlternatives` is
  empty and no look has `weatherAdvice`. That covers all 20 benchmark fixtures.
- **Every alternative passes every outfit check**, weather included
  (`outfitIssues`). One that doesn't is dropped, never returned. For
  `weather_first`, up to three candidates are tried in fit order.
- **No model calls.** Both alternatives are template-built, so the 5-call
  budget is unchanged.
- **The rubric does not score them.** Curation (Phase 4) scores and revises
  the three looks only. Alternatives are built after curation, from the final
  looks.

**Measured** (the e2e `preference-sweep`, every scenario × every aesthetic
stated, 220 requests, template writers):

- 197 show the stated style first. The other 23 are formality, not weather,
  and an open decision (BUG-20261128-29df).
- None is `constraints_unmet`; before this change 11 were.
- 14 carry weather advice, and each gets both alternatives (28 in all).

**Not judged.** Whether the borrowed piece suits the look, or whether the
weather-first style is the one a stylist would pick. Template wording makes no
editorial claim.

---

## 6. Results on the 20 benchmark scenarios

These come from `npm run recommend` (template writers, as of 2026-10-18):

- 20/20 collections are valid at both stages.
- Each outfit has 3–6 garments.
- Every pair of outfits differs in 3 or 4 of the 4 core slots.
- No model calls; p50 latency is about 2 ms per request.

Sample (Chicago office, −6 °C snow, avoids white and cream), best bet in
relaxed metropolitan tailoring:

| Layer | Garment |
|---|---|
| base | charcoal fine-gauge merino crewneck |
| mid | navy soft-shouldered wool blazer |
| outer | camel water-resistant quilted car coat |
| bottom | grey wool wide-leg trousers |
| footwear | grey treated leather chelsea boots |
| accessory | camel wool scarf |

**Known limitations:**

- **Exploration repeats.** Phase 2's exploration concentration carries
  through: eclectic-maximalist exploration outfits repeat across scenarios.
- **Skirts and dresses repeat.** Each style has one to four, so a woman sees the
  same few across plans. The first look never has one, even if she asks for it.
- **Color assignment is mechanical.** Palette order sets each garment's
  color, so color harmony is not judged.
- **Real-model results are pending.** This environment has no
  `GEMINI_API_KEY`.

---

## 7. Running it

```bash
npm run recommend                                                       # template writers, all 20 scenarios, no keys
npm run recommend -- fixtures/scenarios/06-chicago-work-snow.json
GEMINI_API_KEY=… npm run recommend -- --writer gemini --save-prompts    # both stages on Gemini
npm run recommend -- --writer gemini --model <id> --max-calls 2         # --max-calls is per stage
```

**Output.** Output goes to `baselines/local/recommend-<writer>-<timestamp>/`
(git-ignored):

- `scenarios/<id>.json`, the full collection;
- `summary.json`;
- `summary.md`, with each role's garment names, modes, distinctness,
  validity, calls and latency, plus the issues seen, including failed model
  attempts;
- with `--save-prompts`, `prompts/<id>-<stage>-call<n>.txt`.

The command exits 1 if any collection is invalid. The default model is
`PIPELINE_TEXT_MODEL`, as in Phase 2.

---

## 8. Consumer mapping

This mapping is **Planned** and owned by the consumer: the service does not
implement the adapter. See
[`CONSUMER_INTEGRATION_CONTRACT.md`](./CONSUMER_INTEGRATION_CONTRACT.md) §A8.5
for the field table, and §A9 for the open questions (dress-only looks, looks
without an outer layer, accessories without a consumer slot).

---

## 9. What Phase 4 can consume

All of the following is **Implemented**:

| Use | API |
|---|---|
| Full recommendations for a context | `recommend(context, store, {conceptWriter, outfitWriter, asOf, region?, maxModelCallsPerStage?})` |
| Hard checks to separate from subjective scoring | `validateCollection` (concepts) and `validateOutfits` (outfits), with typed issue codes; `outfitIssues` for one outfit |
| Weather protection | `protectsAgainst(garment, need, garmentIndex(store))`, the one definition |
| Distinctness signal | `differingCoreSlots(a, b)` and `validation.outfits.differingCoreSlots` |
| Per-stage diagnostics for cost and latency gates | `diagnostics.concepts`, `diagnostics.outfits`, `totalModelCalls` |
| Keyless runs | the template writers, `runRecommendScenarios`, `npm run recommend` |

Phase 4 consumes these as described in
[`QUALITY_CURATION.md`](./QUALITY_CURATION.md).

**Not in Phase 3:**

- quality rubric and curation (Phase 4, now implemented);
- API, storage and byte-identical refetch (Phase 5);
- images;
- the consumer adapter;
- any change to the existing pipeline or the consumer app.
