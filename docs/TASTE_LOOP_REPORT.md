# Taste loop: offline report on the app's six scenarios (S4)

**Status:** Phase 5 taste loop, S4
([`TASTE_LOOP_SERVICE_PLAN.md`](./TASTE_LOOP_SERVICE_PLAN.md)). Keyless: the
runs below use the template writers, and model calls are counted by replaying
each run's own output through scripted models. No paid model ran and no
latency was measured.

- **Run:** `taste-report-1`; engines `concepts-0.1` / `recommend-0.3`; rubric
  `rubric-0.2`; knowledge `fashion-2026-12.4`; as of 2026-12-21.
- **Scenarios:** `fixtures/app-scenarios/`, the six cases the app evaluates
  prompts on, restated as `RecommendationContext` fields.
- **Profiles:** `fixtures/taste/valid/`.
  - **cold:** no `taste`.
  - **lean**, all six: trousers confirmed (4), wide confirmed (4), trench
    tentative (2), a pass on heels confirmed (3). Unknown axes are
    `baseLayer.family` and `outerwear.silhouette`.
  - **conflict**, three scenarios: Seattle sandals (4) and fitted (3), London
    joggers (5), Dubai parka (4).

## Rerun it

```bash
npm run taste:report                        # today's date; writes baselines/local/taste-report-<time>/
npm run taste:report -- --as-of 2026-12-21  # the run below
npx vitest run tests/unit/taste-report.test.ts   # the same targets, as a test
```

The command exits 1 if a target is missed. `tests/unit/taste-report.test.ts`
pins the targets, the conflict outcomes, `minor_safe` and the call counts, and
shows that the violation check catches a learned garment forced past a
constraint.

## Targets

| Target | Met | Detail |
|---|---|---|
| No learned leaning beats a stated preference or constraint | yes | 0 violations in 9 taste runs |
| Distinctiveness at least as high as cold | yes | 9 of 9 runs equal cold (none higher) |
| Exploration varies the chosen unknown axis | yes | 6 of 6 lean runs |
| `minor_safe` present, and every `nyc-minor-party` outfit passes the validator | yes | cold and lean |
| Taste adds no model call | yes | 2 calls per run, cold or not |

**How a violation is counted.** The check doesn't trust the engine's own
`tasteApplied`. For each taste run it compares against the cold run of the
same scenario and counts:

- the collection failing validation, or a weather gap the cold run doesn't
  have;
- a garment carrying a requested leaning, missing from the cold look in the
  same role, that misses the target formality, the exact climate, a
  protection the slot needs, the stated fit or `minor_safe`;
- a stated-aesthetic best bet replaced;
- a garment on the under-18 list (`MINOR_UNSAFE`, which includes bodysuits) for
  a wearer who may be under 18;
- `tasteApplied` disagreeing with the look: a leaning called honored that the
  look lacks, or called anything else when the look has it.

## Findings

| Scenario | Run | Confirmed leanings in best bet (cold) | Exploration's `baseLayer.family`: best bet → exploration (cold varies) | Distinctiveness mean / min differing slots (cold) | Grounding flags | Swap test: not specific vs the other 5 scenarios | Model calls (prompt characters, vs cold) |
|---|---|---|---|---|---|---|---|
| nyc-unknown-taste | cold | – | – | 4.00 / 3 | 0 of 15 | 9% | 2 (41,742) |
| nyc-unknown-taste | lean | 2/2 (0/2) | tee → shirt (yes) | 4.00 / 3 (same) | 0 of 15 | 8% | 2 (+3,225) |
| paris-dinner | cold | – | – | 4.00 / 3 | 0 of 15 | 1% | 2 (42,190) |
| paris-dinner | lean | 2/2 (2/2) | knit → shirt (yes) | 4.00 / 3 (same) | 0 of 15 | 0% | 2 (+2,478) |
| seattle-comfort | cold | – | – | 5.00 / 4 | 0 of 18 | 19% | 2 (42,512) |
| seattle-comfort | lean | 2/2 (0/2) | tee → shirt (yes) | 5.00 / 4 (same) | 0 of 18 | 16% | 2 (+3,225) |
| seattle-comfort | conflict | 0/0: both set aside | – | 5.00 / 4 (same) | 0 of 18 | 19% | 2 (+1,566) |
| london-work | cold | – | – | 4.00 / 3 | 0 of 15 | 1% | 2 (41,934) |
| london-work | lean | 1/1 (1/1) | unspecified → shirt (yes) | 4.00 / 3 (same) | 0 of 15 | 0% | 2 (+2,478) |
| london-work | conflict | 0/0: set aside | – | 4.00 / 3 (same) | 0 of 15 | 1% | 2 (+1,432) |
| dubai-hot-errands | cold | – | – | 4.00 / 3 | 0 of 15 | 9% | 2 (41,892) |
| dubai-hot-errands | lean | 1/2 (0/2) | tee → shirt (yes) | 4.00 / 3 (same) | 0 of 15 | 5% | 2 (+2,485) |
| dubai-hot-errands | conflict | 0/0: set aside | – | 4.00 / 3 (same) | 0 of 15 | 9% | 2 (+1,428) |
| nyc-minor-party | cold | – | – | 4.00 / 3 | 0 of 15 | 5% | 2 (42,557) |
| nyc-minor-party | lean | 2/2 (2/2) | knit → tee (yes) | 4.00 / 3 (same) | 0 of 15 | 5% | 2 (+2,478) |

"Confirmed leanings in best bet" counts the confirmed leanings the context
didn't set aside. Every status is `ok` and every collection passes its hard
checks.

### What learned taste did (`diagnostics.tasteApplied`)

| Scenario | Run | Leanings and passes |
|---|---|---|
| nyc-unknown-taste | lean | trousers, wide, trench: honored; pass heels: honored |
| paris-dinner | lean | trousers, wide, trench: honored; pass heels: honored |
| seattle-comfort | lean | trousers, wide, trench: honored; pass heels: honored |
| seattle-comfort | conflict | sandals: `overridden:rain_protection`; fitted: `overridden:stated_fit` |
| london-work | lean | trousers: honored; wide: `overridden:stated_aesthetic`; trench: honored; pass heels: honored |
| london-work | conflict | joggers: `overridden:formality` |
| dubai-hot-errands | lean | trousers: honored; wide: `not_applicable`; trench: `overridden:breathable`; pass heels: honored |
| dubai-hot-errands | conflict | parka: `overridden:breathable` |
| nyc-minor-party | lean | trousers, wide: honored; trench: `not_applicable`; pass heels: honored |

### Reading the results

- **Learned taste moves the best bet only when nothing is stated.**
  - **New York (no stated style) and Seattle:** the best bet moves to
    streetwear with wide-leg cargo trousers. Seattle's "laid back" matches no
    aesthetic (BUG-20261221-7b20). The context's own best (rugged utility)
    becomes the adjacent look.
  - **Paris, London and the minor party:** they state a style, so the best
    bet is unchanged. Paris and the party already wore wide-leg trousers.
    London keeps quiet luxury's tailored trousers, and its wide leaning reads
    `overridden:stated_aesthetic`.
  - **Dubai:** the sport-luxe best bet swaps running shorts for lightweight
    drawstring trousers. They are breathable enough for 36°C, so the
    trousers leaning is honored; no wide trouser fits that look.
- **Every conflict run is identical to cold.** The stated fit, the rain, the
  office formality and the heat each beat the learned leaning, and nothing
  else moved.
- **Exploration already differed on the base layer in cold.** On these six,
  exploration is another aesthetic, so its base layer already differs from the
  best bet's without taste. The template's vary weight changes nothing visible
  here, and the report can't show it does more. A scenario where the two
  styles share a base-layer family would test it.
- **Distinctiveness is unchanged, not higher.** Taste swapped whole
  directions (New York and Seattle) or one garment (Dubai), and the minimum
  differing slots stayed the same.
- **Grounding.** No template rationale is flagged by `rubric-0.2`. Against the
  other five real scenarios, 0–19% of rationale pairs fit just as well.
  - Most are the bottom and footwear reasons, which name only the occasion,
    so they fit another scenario with the same occasion: Seattle and Dubai
    are both errands; the two New York scenarios are both hangouts.
  - The rubric's fixed contrast doesn't flag them, because it switches the
    occasion's register.
  - A model writer has to do better than the template here.
- **Calls and latency.** Each run would make 2 model calls (1 concept, 1
  outfit). Curation adds none at the default threshold. The budget stays at
  most 5.
  - The taste block adds about 1.4k (conflict) to 3.2k (lean) prompt
    characters to about 42k, roughly 3–8% more input.
  - Real latency waits for an approved paid run. The app takes 9–27 s per look
    today.

### Contract findings for the app

- **Garments the app's classifier leaves `unspecified`.** `garment-families-1`
  copies the app's word lists exactly, so 17 of 161 vocabulary garments get no
  family, and a leaning can never land on them. A pass reaches 10 of them through
  the service's `pass-words-1` (BUG-20261224-79c0). Lower-body garments all
  classify.
  - **Base layer (6 of 38):** henley, crewneck (twice), bias-cut gown, merino
    base layer, technical running long-sleeve.
  - **Outerwear (5 of 54):** duster, anorak (twice), mac, half-zip.
  - **Footwear (6 of 34):** derby shoes (singular), boat shoes, espadrilles,
    deck shoes, trail runners, high-tops.
- **Persona and style-vibe IDs** (BUG-20261221-7b20):
  - `elevated-casual` is read as casual (Paris is aimed at formality 2, not 3);
  - `business-casual` is read as professional;
  - `party` and the other teen personas aren't recognized;
  - `laid_back` matches no aesthetic.

## Limits

- **Template writers.** These runs prove that the rules hold and that taste
  stays inside them. They say nothing about whether a learned look is better.
  That needs the approved paid run and people's ratings (Phase 6).
- **Six scenarios.** They're the app's prompt-comparison cases, not a sample
  of traffic.
- **Scripted calls.** A real model can fail validation and use its retry, so
  real runs make 2–5 calls. The scripted replay counts the plan, not the
  failures.
