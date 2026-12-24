# Quality and Curation (Phase 4)

**Status:** Phase 4 of [`FASHION_INTELLIGENCE_DESIGN.md`](./FASHION_INTELLIGENCE_DESIGN.md).
The user approved it with two decisions: a **rules-only rubric** (no model
judge) and **keep and flag** an outfit that is still weak after its revision.

- **Versions:** engine `recommend-0.3` (Phase 3 was `recommend-0.1`, Phase 4
  `recommend-0.2`); rubric `rubric-0.2` (Phase 4 shipped `rubric-0.1`;
  `rubric-0.2` adds grounded rationales, §3a, from the Phase 5 taste loop);
  knowledge release `fashion-2026-11.1`.
  `recommend-0.3` adds weather advice and weather alternatives
  ([`OUTFIT_COMPOSITION.md`](./OUTFIT_COMPOSITION.md) §5a). The rubric and
  curation are unchanged, and the scores below are unchanged on the 20
  fixtures.
- **Weather alternatives are not scored.** Curation scores and revises the
  three looks only. Alternatives are built afterwards, from the final looks,
  and must pass every outfit check instead. A requested look's weather gaps
  are `advisories`, not hard checks, so they don't appear in `hardChecks`.
  A revision is kept only if every advisory it has was already there, matched
  by identity rather than count (`weatherGapsWithin`). The rubric doesn't read
  weather protection (BUG-20261128-abfb).
- **What it does:**
  - scores every outfit from 1 to 5 on four editorial dimensions, each score
    with its reasons;
  - reports those scores apart from the hard checks;
  - revises weak outfits once;
  - keeps a revision only if it helps;
  - flags whatever is still weak.
- **Entry point:** `recommend()` runs curation by default, after composition.
  `curate: false` returns exactly the Phase 3 output, with `quality: null`.
- **What it is not:**
  - The scores are rubric readings of garment attributes, not probabilities
    that a person will like the outfit.
  - The thresholds are **uncalibrated** until people rate outfits in Phase 6.

> **Labels.** **Implemented** means it is in code and covered by tests;
> **Planned** means later phases; **Assumption** means not yet confirmed.

---

## 1. Flow

```
recommend(context)
  └─ planStyleDirections   Phase 2 (≤2 model calls)
  └─ composeOutfits        Phase 3 (≤2 model calls)
  └─ curateCollection      Phase 4: score → decide → one revision → keep only improvements → flag (≤1 model call)
  └─ RecommendationCollection   + quality (assessments, initial scores, revised, low confidence, range) + diagnostics.curation
```

A request makes at most **5 model calls**: concepts 2, outfits 2 and
curation 1.

- **Model-written outfits** are revised by the model.
- **Template output**, including a Phase 3 template fallback, is revised by
  the template at no model cost.
- **No mixing.** A model's collection never receives template garments.
  With `maxCurationCalls: 0`, weak model outfits are flagged, not replaced.

---

## 2. Contracts (`src/engine/curate.ts`, `src/engine/outfit-types.ts`)

`QualityAssessment` follows the design appendix, with additions:

| Field | Meaning |
|---|---|
| `candidateId`, `role` | The outfit's id and its role (`best_bet`, `adjacent`, `exploration`) |
| `hardChecks` | `{passed, violations}`: Phase 3's validation issue codes for this outfit, never mixed into the scores |
| `editorialAssessment` | `composition`, `contextualRelevance`, `distinctiveness`, `visualPotential` (integers 1–5) and a `rationale` that lists the rubric's notes |
| `reasons` | **Addition.** The reasons behind each dimension's score |
| `issueCodes` | **Addition.** Rubric issue codes on the final version |
| `decision` | For the first version: `reject` (hard checks fail), `revise` (any dimension below the threshold) or `accept` |
| `revisionInstructions` | Issue codes sent to the revision; set only when `decision` is `revise` |
| `outcome` | **Addition.** Where the outfit ended up: `accepted`, `revised`, `low_confidence` or `rejected` |
| `evaluatorVersion` | `rubric-0.2` |

**Where these appear in the response:**

- `Recommendation.quality` holds each outfit's assessment.
- `RecommendationCollection.quality` (`CollectionQuality`) holds:
  - every assessment;
  - the first-version scores (`initialScores`), so revisions can be
    audited;
  - `revisedRoles` and `lowConfidence`;
  - collection range: the minimum number of differing core garments, and
    the colors and garment types shared between outfits.
- `diagnostics.curation` holds the mode (`none`, `template_repair` or
  `model_revision`), calls, attempts and latency. `totalModelCalls` includes
  curation.

---

## 3. The rubric (`src/engine/quality.ts`, `src/engine/colors.ts`)

**What it scores.** The scores come from garment attributes (color, material,
fit, silhouette, type) and the knowledge store's vocabularies (each garment
type's formality range and climates, and each aesthetic's expressiveness and
silhouettes).

**What it reads only to find faults.** Since `rubric-0.2` the rubric also
reads the rationales: each garment's `why` and the outfit's
`stylingRationale` (§3a). A fault there lowers `contextualRelevance` by at
most 1 in all. It never reads the title, the strategies, the weather notes or
the pro tip.

**Why that matters:** no wording can raise a score, so praise words such as
"perfect" or "elegant" never help, and prose can never outweigh the garments.
A test and a harness check both prove this. In `rubric-0.1`, missing prose
could not lower a score either; in `rubric-0.2` an empty or ungrounded
rationale costs that one point.

Each dimension starts at 5 and loses points per finding, clamped to 1–5.

| Dimension | Rule | Penalty | Principle |
|---|---|---|---|
| `composition` | More distinct accent colors than the aesthetic carries (one accent repeated in a second place, such as a rust knit and a rust bag, counts once). The limit depends on the aesthetic's expressiveness: 1 accent for expressiveness ≤2, 2 for 3, 4 for 4 or more. | −1 per extra accent, at most −2 | `tp-neutral-base-one-accent` |
| | Warm and cool neutrals, at least 2 of each, with neither twice the other | −1 | `tp-color-temperature` |
| | Top and bottom both full (oversized, loose, boxy), unless the aesthetic's silhouettes include "oversized" (streetwear) | −1 | `tp-volume-balance` |
| | Fewer than 2 material families among the clothes (footwear and accessories excluded) | −1 | `tp-texture-contrast` |
| `contextualRelevance` | Garments whose vocabulary formality range excludes the target formality | −1, or −2 when 3 or more | |
| | Garments (not accessories) whose vocabulary climates are at least one band from today's | −1, or −2 when 3 or more | `tp-fabric-for-weather` |
| | A stated preferred color is never used | −1 | |
| | **`rubric-0.2`.** A rationale is ungrounded (`ungrounded_rationale`), uses a `phrases-1` stock phrase (`stock_phrase`) or fits a different day as well (`not_specific`). §3a | −1 in all, however many rationales fail | |
| `distinctiveness` | From the fewest core garments that differ from any other outfit: 4 → 5, 3 → 4, 2 → 3, fewer → 1 | | |
| | Shares at least 60% of its colors (Jaccard) with another outfit | −1 | |
| `visualPotential` | **A specificity proxy only.** A garment is vague when its color is generic ("neutral", "dark"), its material is generic ("fabric"), its fit is generic ("normal"), or its type is a single word ("trousers") | −1 per vague garment, at most −3 | |

**Lookup tables (Assumptions: Aura editorial judgment, uncalibrated,
versioned with the rubric; unchanged from `rubric-0.1` to `rubric-0.2`):**

- **Color families.** `classifyColor` sorts colors into neutral or accent,
  and warm or cool. Names it does not know are "unclassified" and never
  penalized.
- **Material families.** Wool, silk, leather, technical, linen, velvet,
  cotton, knit and other.
- **Garment types outside the vocabulary.** Common in model output. Their
  formality and climate are not checked, and the reasons say so.

**Known limits (to test in calibration):**

- **Classic pairings are flagged.** The temperature rule flags navy with
  camel, which many stylists treat as a classic pairing.
- **Shallow distinctiveness.** It compares garment types per core slot and
  colors, not the overall feel.
- **Visual potential is not appeal.** It measures whether an image model has
  enough to depict the outfit, not whether the outfit looks good.
- **No taste.** Nothing here judges taste, flattery or whether garments suit
  a stated gender expression. Those stay with people (the harness lists them
  as needing a person).

---

## 3a. Grounded rationales (`rubric-0.2`, `src/engine/grounding.ts`)

Added by the Phase 5 taste loop (S3,
[`TASTE_LOOP_SERVICE_PLAN.md`](./TASTE_LOOP_SERVICE_PLAN.md)). The app shows a
look's reasons to the person, so a reason has to be about this garment on
this day.

**A rationale passes when it:**

1. **names a detail of its own garment:** its color, a word of its material,
   fit or silhouette, or a word that qualifies its type (the cut, length or
   fabric in "cropped wide-leg trousers" or "water-resistant quilted car
   coat"). The type's head noun ("trench") is not a detail. The styling
   rationale may name a detail of any of the outfit's garments;
2. **ties that detail to a context fact:** the temperature ("14°C"), the
   climate, rain, snow, wind or sun when the day has them, the occasion, a
   stated color, fit or aesthetic, an evidence id the request was given or
   the outfit cites, or a confirmed or tentative taste leaning that is in the
   request. Garment names are removed first, so "work boots" is not a tie to
   the office and "rain shell" alone is not a tie to the rain.

**Flags** (all on `contextualRelevance`, −1 in all):

| Code | When |
|---|---|
| `ungrounded_rationale` | Half 1 or half 2 fails. The note says which |
| `stock_phrase` | The rationale uses an entry of `phrases-1` (whole words, any case) |
| `not_specific` | **Swap test.** The rationale passes, but ties at least as many facts of a different context as of its own |

**The swap test's other context.** The rubric uses a fixed contrast: the
opposite weather (2°C, snow and wind for a warm or hot day; 31°C and sun
otherwise) and the other register (a casual hangout for an office, business,
formal or date occasion, dinner, brunch, drinks or a meal out; the office
otherwise), with no preferences, evidence or taste. `groundingFlags` also takes any other context's facts. The
S4 report swaps each rationale against the other real scenarios. A rationale
tied only to the occasion fits every scenario with that occasion, so expect
more `not_specific` there than in the rubric.

**`phrases-1`** (`src/engine/data/phrases-1.json`, draft). This repo keeps the
list and the app copies it. It holds:

- the generic attribute words the `visualPotential` rule matches whole values
  against (`genericColor`, `genericMaterial`, `genericFit`), moved from inline
  patterns in `quality.ts` without change;
- the stock phrases: effortless, effortlessly, perfect for, perfectly,
  elevates, make a statement, timeless, versatile, must-have, flattering, adds
  a touch of, pulls the look together, on-trend, chic.

A change to the list is a new id (`phrases-2`) and a rubric version bump.

**How this differs from the checks before it.** These are separate rules
that share some words:

| Check | Where | What it does |
|---|---|---|
| `HOLLOW` | `src/engine/validate.ts` (Phase 2) | A set of praise words. Phase 2 and Phase 3 count their **density** |
| `generic_why` | `src/engine/outfit-validate.ts` (Phase 3) | **Hard check.** A `why` under 5 words, or more than 20% `HOLLOW` words, rejects the draft |
| `TREND_CLAIM` | `src/engine/validate.ts` | **Hard check.** "must-have" or "on-trend" without approved contemporary evidence rejects the draft |
| `stock_phrase` | `src/engine/grounding.ts` (`rubric-0.2`) | **Soft flag.** Any one `phrases-1` phrase, in a draft that passed every hard check |

`HOLLOW` holds single praise words such as "cool" and "nice" that are
ordinary words in a rationale. `phrases-1` is the short list the app copies.
Merging them would change Phase 3's hard check, so they stay apart.

**Revision.** A grounding flag counts like any other rubric note. With a
model writer, curation sends the codes (never the rationale) and keeps a
revision only if it scores higher. Template repair has no hint for wording,
so a template outfit flagged only for its prose is kept as it is.

**The template writer passes its own check.** For `rubric-0.2` the template's
mid-layer and bottom `why` and its styling rationale name the temperature or
the occasion. Outer-layer and footwear reasons now name only the protections
the day needs ("handles the rain" on a dry day was false). On the 20 fixtures
and the 6 app scenarios no template rationale is flagged. Garments, scores,
decisions and the calibration sheets are unchanged; only that prose and the
evaluator version moved.

**Known limits:**

- **Word matching, not meaning.** "Not for the rain" ties to the rain. The
  check catches rationales that never mention the day; it cannot tell a true
  reason from a false one.
- **Naming the garment type usually passes half 1**, because types carry
  their qualifiers. Half 2 and the swap test do most of the work.
- **The fixed contrast is one other day.** A rationale that is generic in
  other ways (a hedge across two occasions of the same register) can pass.
- **Uncalibrated**, like the rest of the rubric.

---

## 4. Decisions and thresholds

| Condition | Decision |
|---|---|
| Hard checks fail | `reject` (cannot happen after Phase 3, which always returns a valid collection; the guard stays) |
| Any dimension below `REVISE_BELOW` (3) | `revise` |
| Otherwise | `accept` |

**Threshold.** `REVISE_BELOW` is set per request with `reviseBelow`. It is
**uncalibrated**: Phase 6 should move it once people's ratings show where
the rubric and readers agree.

---

## 5. Revision

**One revision per request, for the flagged outfits only.**

**Template repair** (template output, no model call). The template rewrites
the flagged roles with hints derived from the issue codes:

| Issue code | Hint |
|---|---|
| `too_many_accents` | Keep 1 accent color (it may repeat); garments in other accent colors become palette neutrals (outer layer first, then mid, bottom, footwear, top, accessory) |
| `neutral_temperature_clash` | Use neutrals of the dominant temperature, if the palette keeps at least 2 |
| `single_texture` | Steer away from the current top and mid-layer types |
| `proportion_unbalanced` | Steer away from the current bottom type |
| `formality_drift`, `climate_drift` | Steer away from the named garment types |
| `low_distinctiveness`, `color_repetition` | Steer away from garment types shared with the other outfits |

The hints change the template's choices only for the roles they name. The
other roles are byte-identical.

**Model revision** (model-written outfits, 1 call):

- **Same boundary as Phase 3.** The request, concepts and evidence are sent
  as data blocks.
- **Codes only.** Feedback is issue code, role and dimension. The model
  never sees its earlier text, so nothing a model wrote is echoed back into
  instructions.
- **No retry.** A provider error, a parse error or a schema error costs the
  one call, and the originals are kept.

**Adoption** is the same for both paths. A flagged outfit's new version is
swapped in only if:

- the whole collection still passes every hard check;
- the revised outfit's total score goes up;
- no other outfit's total goes down. Distinctiveness is relative, so one
  outfit's revision can move the others.

Otherwise the original stays. An outfit still below the threshold is kept
and marked `low_confidence`, so the collection always has three looks. This
is the user's "keep and flag" decision.

---

## 6. Results on the 20 benchmark scenarios (template writers, as of 2026-10-18)

| Dimension | 3 | 4 | 5 | Mean |
|---|---|---|---|---|
| composition | 3 | 21 | 36 | 4.55 |
| contextualRelevance | 2 | 5 | 53 | 4.85 |
| distinctiveness | 5 | 27 | 28 | 4.38 |
| visualPotential | 0 | 0 | 60 | 5.00 |

**At the default threshold (3):**

- No outfit scores below 3, so nothing is revised or flagged.
- Phase 3 output is byte-identical to `recommend-0.1` on all 20 scenarios.

**Rubric notes found (60 outfits):**

- `single_texture` 15;
- `neutral_temperature_clash` 7;
- `climate_drift` 7;
- `too_many_accents` 5;
- `color_repetition` 5.

**At threshold 4** (the harness's strict probe):

- 9 outfits are flagged; template repair keeps 5 revisions and 5 outfits end
  `low_confidence`.
- Every collection stays valid, and no outfit scores lower.
- **Example: the New York cold-rain work best bet.**
  - The repair takes composition from 3 to 5 at the cost of one
    contextual-relevance point.
  - Before: cream cashmere crewneck, grey cashmere cardigan, navy wool coat,
    camel wool trousers, grey boots, chocolate scarf. That is three warm and
    three cool neutrals, and every garment is from the wool family.
  - The template swaps the crewneck for a crisp cotton shirt, which adds
    texture. It moves the cool neutrals to chocolate and black.
  - The rubric then notes the shirt as meant for other weather, although it
    is layered under cashmere and a down-lined coat.
  - The result is also tonal (three chocolate pieces), which the rubric does
    not penalize.
  - This is the kind of case calibration should settle.

**What these numbers mean.** They describe the deterministic template, which
draws from curated vocabularies, so high specificity is expected. The rubric
matters most for model output, which has not been run here (no
`GEMINI_API_KEY` in this environment).

---

## 7. Calibration (input to Phase 6)

`npm run recommend` writes two CSV files next to its summary:

| File | Columns | For |
|---|---|---|
| `calibration-sheet.csv` | `item_id`, `group` (scenario, `S01`…), `context` (what the person told Aura), `garments` (name, material, fit, silhouette), and blank `composition`, `contextual_relevance`, `distinctiveness`, `visual_potential`, `overall` (1–5) and `notes` | Raters. **Blind:** no roles, aesthetics, prose or scores, and roles are shuffled within each scenario. |
| `calibration-key.csv` | `item_id`, `scenario_id`, `role`, `aesthetic`, the four rubric scores, `decision`, `outcome`, `issue_codes`, `evaluator_version`, `engine_version`, `knowledge_version` | Joining ratings back to the rubric |

**Item ids** are a hash of scenario and role, so they are stable across
runs.

**Planned (Phase 6):**

- collect ratings from several people;
- measure agreement between raters, and between raters and the rubric, per
  dimension;
- adjust rules, weights or `REVISE_BELOW`;
- bump `rubric-0.x` with each change.

Until then, treat a score as a structural reading, not a quality verdict.

---

## 8. Running it

```bash
npm run recommend                                    # template writers; writes summary + calibration CSVs
npm run recommend -- --revise-below 4                # exercise template repair
npm run recommend -- --no-curate                     # Phase 3 output only
GEMINI_API_KEY=… npm run recommend -- --writer gemini   # model writers; curation revises with the model (≤5 calls)
npm run e2e                                          # includes the phase4-quality section
```

**Tests:**

- `tests/unit/quality-rubric.test.ts` covers each rule's negative case,
  that hollow words never raise a score, determinism, and (`rubric-0.2`) each
  grounding flag, every `phrases-1` phrase, ties to each kind of context fact,
  and the swap test against the fixed contrast and against real scenarios.
- `tests/unit/quality-curate.test.ts` covers:
  - the default threshold;
  - Phase 3 parity;
  - template repair and its hints;
  - model revision with codes only, including grounding codes;
  - failed, worse and invalid revisions kept out;
  - the zero budget;
  - the 5-call cap;
  - the calibration sheets.

---

## 9. What Phase 5 can consume

All of the following is **Implemented**:

- **Recommendations.** `recommend(context, store, {…, curate?, reviseBelow?, maxCurationCalls?})`
  returns recommendations with `quality` per outfit and per collection.
- **Diagnostics.** `diagnostics.curation` and a `totalModelCalls` that
  includes curation, for cost and latency gates.
- **Versions.** `evaluatorVersion` and `engineVersion`, for cache identity.
  A rubric change must invalidate cached collections.

**Open questions for the consumer** (see
[`CONSUMER_INTEGRATION_CONTRACT.md`](./CONSUMER_INTEGRATION_CONTRACT.md) §A9):

- whether to show `low_confidence`;
- whether to expose scores at all. The current assumption is no: they are
  uncalibrated and meant for evaluation.

**Not in Phase 4:**

- **A model judge.** The user chose rules only. A judge could be added later
  as a separate, labeled evaluator, never merged into the rubric.
- **Re-ranking or replacing directions.** The user chose keep and flag.
- **Human calibration** (Phase 6).
- **The API and storage** (Phase 5).
- **Any change to the existing pipeline or the consumer app.**
