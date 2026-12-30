# Style Direction Engine (Phase 2)

**Status:** Phase 2 of [`FASHION_INTELLIGENCE_DESIGN.md`](./FASHION_INTELLIGENCE_DESIGN.md).

- **Engine version:** `concepts-0.1`; reads knowledge release `fashion-2026-10.2`.
- **What it does:** turns one `RecommendationContext` into three style
  concepts (Best Bet, Adjacent, Exploration), each with a thesis,
  silhouette, proportion, palette, material and detail directions, a
  rationale, and cited evidence ids.
- **Code:** `src/engine/`. Pure and key-free, like `src/knowledge/`.
- **Runtime:** nothing in the existing pipeline, prompts, Redis or API calls
  it. There is no HTTP endpoint (Phase 5). The local runner is
  `npm run concepts`.

> **Labels.** **Implemented** means it is in code and covered by tests;
> **Planned** means later phases; **Assumption** means not yet confirmed.

---

## 1. Flow

```
RecommendationContext
  └─ parseContext          schema + length caps (untrusted input)
  └─ interpretContext      hard constraints · preferences · opportunities · unknowns · knowledge gaps
  └─ selectDirections      three aesthetics chosen deterministically from the knowledge store
  └─ writer.write          template (no model)  |  model (one call, data-only boundary)
  └─ validateCollection    structural checks; one revision with issue codes; template fallback
  └─ ConceptCollection     concepts + interpretation + selection + validation + diagnostics
```

**Why a hybrid.** Code chooses the three aesthetics. The model, when used,
only writes them. This means:

- the collection's range is guaranteed and testable without a key;
- a model cannot collapse the three roles into three versions of one look;
- the model works only on the part that needs language.

---

## 2. Contracts (`src/engine/types.ts`)

All of these are **Implemented**. They follow the design's
`InterpretedContext` and `StyleConcept`, with these documented additions:

| Contract | Addition | Why |
|---|---|---|
| `InterpretedContext` | `constraints[]` (`{code, text}`) | The validator checks each constraint by code. `hardConstraints[]` keeps the contract's plain strings. |
| | `signals` | The structured values the planner uses: formality band, climate band, precipitation, minor flag, matched aesthetics, and so on. |
| | `knowledgeGaps[]` | What the store cannot support for this context (no regional or contemporary evidence). Stated, never filled in. |
| `StyleConcept` | `aesthetic` | The aesthetic slug. The planned API response has an `aesthetic` field. |
| | `proportionDirection` | The design prose asks for proportions separately from silhouettes. |

`ConceptCollection` contains:

- the versions: `schemaVersion`, `engineVersion` and `knowledgeVersion`;
- `status`: `ok` | `fallback` | `invalid_request` | `insufficient_knowledge`;
- `requestId` and `contextFingerprint` (a sha256 of the context with
  `requestId` excluded);
- `interpreted`, `selection` (assignments, pairwise distances and notes),
  the three `concepts` and `validation`;
- `errors`;
- `diagnostics`: generation mode, model id, calls, revisions, budget, the
  attempts with their outcomes and issue codes, tokens, latency, and the
  evidence ids provided.

Concept ids are `<fingerprint8>-<role>`.

---

## 3. Context interpretation (`src/engine/context.ts`)

**Hard constraints** (each has a code):

| Code | When |
|---|---|
| `formality` | Always: the occasion's band on a 1–5 scale (1 athletic or lounge · 2 casual · 3 smart casual · 4 business or dressy · 5 formal) and a target inside it |
| `rain_protection` / `snow_protection` | Condition mentions rain, drizzle, showers or storms (or `precipitationLikely`) / snow or sleet |
| `insulation` · `warm_layer` · `light_layer` · `breathable` | Climate band: cold below 5°C · cool 5–12 · mild 13–20 · warm 21–27 · hot 28 and above (`breathable` for warm and hot) |
| `wind_protection` | Condition mentions wind or gusts |
| `sun_protection` | Clear or sunny condition and warm or hot |
| `performance` | Athletic occasion |
| `avoid_colors` | Any avoided colors |
| `avoid_items` | Any garment or material the person ruled out (below) |
| `minor_safe` | The age range's lower bound is under 18 |

**Occasion rules.** The occasion maps to a formality band by keyword, first
match wins (an **Assumption**: a small rule set tuned to the benchmark,
listed in `src/engine/occasion.ts`). Before matching, `readOccasion` drops phrases in
which a rule's word means something else ("running late", "board games"), is denied
("nothing formal"), or only says when, where or with whom ("after work", "near the
office"). If nothing is left, the occasion is unrecognized (BUG-20261224-9a08):

| Kind | Band | Strict | Notes |
|---|---|---|---|
| errands | 1–2 | no | Listed first, so "running errands" is not a run. Appointments and chores come late, so "dentist, then a client meeting" is business |
| athletic | 1 | yes | Also the consumer's literal value `active` (whole value only). Playing a sport; watching one is an outing |
| formal_event | 4–5 | yes | Also prom and funerals (clothes gap: BUG-20261228-24e2) |
| business | 4 | yes | |
| home | 1–2 | no | "Lounge" counts only as something you do, not as a place to go. Also the literal value `home` (whole value only), so "dinner at a friend's home" stays dinner |
| celebration | 3–5 | no | Graduations, showers, holiday and office parties. Birthdays and holidays at home are 2–4 |
| casual_work | 2–3 | no | A shift, a part-time job, volunteering |
| office | 3–4 | no | |
| date | 2–4 | no | |
| brunch | 2–4 | no | Dinner's formality under its own name, because the person reads it back |
| dinner | 2–4 | no | Also "supper" |
| drinks | 2–4 | no | Also cocktails; "dinner and drinks" is dinner |
| party | 2–4 | no | Also school dances |
| night_out | 2–4 | no | Dancing, clubs, karaoke |
| live_event | 2–4 | no | Concerts, theater, festivals, recitals |
| meal_out | 2–4 | no | Lunch, or a restaurant with no dinner, brunch or drinks named. It doesn't say which meal, so it isn't called one |
| travel | 2–3 | no | |
| study | 2–3 | no | School, classes, the library |
| outing | 2–3 | no | Coffee, movies, a museum, a market, a walk, a game to watch |
| hangout | 2–3 | no | |
| unrecognized | 2–4 | no | Stated as an unknown |

**Strict** means no formality stretch is allowed (see §4).

**Lifestyle.** The lifestyle sets the target formality, clamped to the band.
The occasion always wins: the Portland gala with a "casual" lifestyle aims at
4, not 2.

**Dress code.** A code stated in the plan ("birthday dinner, cocktail attire") is more
specific than the occasion or the lifestyle, so it replaces both (`DRESS_CODE_FORMALITY`
in `context.ts`; the levels are Aura's reading, not a standard). It is strict. `dressLevel`
(`garments.ts`) decides what counts as too casual and whether a tailored layer is needed.

| Code | Band | Target |
|---|---|---|
| Black tie | 4–5 | 5 |
| Cocktail, business formal | 4–5 | 4 |
| Business casual, smart casual | 3–4 | 3 |

**Eveningwear.** `eveningLevel` (`situation.ts`) sets `signals.evening`. A stated code decides.
Without one, a gala, a ball, prom or a "formal" event is dressed as black tie, and a wedding or
the opera as cocktail. A funeral, a graduation, and a wedding in the daytime or on a lawn or
beach call for none. This is Aura's reading, not a standard.

**Plan character.** Formality alone can't tell a festival from errands. `readCharacter`
(`plan-character.ts`) refines the occasion's kind into `signals.character`, and
`CHARACTER_RULES` lists the styles each one favors, strongest first, and the least formality an
evening out aims at. `selectDirections` adds up to `PLAN_CHARACTER_BONUS` (0.12) to a favored
style when it ranks the best bet and the adjacent look. `fit` is unchanged, so the bonus never
makes a style eligible. It is off when the person stated a style or a lifestyle that names one.
For a lifestyle that is only a dress level ("elevated casual"), it replaces that lifestyle's
style match. For exercise it only orders the sporty styles: a workout opens on sport-luxe, a hike on
rugged utility. Formal events have no character. The table is provisional and unapproved.

Playing a sport keeps sportswear. A denied code is ignored. Semi-formal, white tie, festive
and a bare "wedding, cocktail" aren't read yet.

**What is never used for taste.** Gender expression, age and city never pick
an aesthetic. A test changes them and checks that the selection is identical.

- Gender expression reaches the writer as context. The outfit writer uses it once,
  for garments and not for the style: one of a woman's three looks has a skirt or a
  dress ([`OUTFIT_COMPOSITION.md`](./OUTFIT_COMPOSITION.md) §3).
- Age only triggers `minor_safe`.
- City only selects the knowledge region, through `regionForCity`
  (`src/knowledge/regions.ts`). "Seattle", "Seattle, WA" and "seattle" all
  reach the same records. An unknown city gets its own region and no city
  evidence, and `knowledgeGaps` says so.

**Unknowns** stay unknown: gender expression, age range, colors, fit and
aesthetic preference are listed when absent, never defaulted.

**Preferences.**

- Stated aesthetics ("bold", "minimal", "polished", …) match aesthetics via
  each record's `profile.preferenceTerms`.
- Phrases that match nothing are kept in `unmatchedPreferences`, never
  guessed at.
- A stated fit maps to the first fit term it contains (`FIT_TERMS`:
  relaxed, oversized, loose, regular, slim, fitted, tailored, structured,
  wide, cropped, straight, boxy, flowing). One that names none becomes an
  unknown.
- Only plain color phrases (letters, spaces, hyphens; at most 30 characters)
  become `preferredColors`. Anything else is listed as "not used as color
  names".

  In both cases the original text still reaches a model, inside the request
  data block, but it never becomes a garment attribute. The end-to-end
  harness found this: free text in these fields used to flow straight into
  garment names.

**Clothing limits** (`src/engine/exclusions.ts`, BUG-20261228-2397). "No leather" and
"no boots" are hard constraints, like the weather.

- **Where they come from.** `preferences.avoidedItems`, a list of phrases ("leather",
  "No heels", "vegan"), and plain refusals in the occasion, lifestyle, fit or comfort
  text ("dinner, no leather, no boots"). One entry may hold several limits, so the cap
  of 8 entries isn't a cap of 8 limits.
- **How they are read.** Into `signals.avoidedItems`, absent when there are none. The
  table errs toward removing: wool covers merino and tweed, leather covers suede. A
  fabric with a garment means both, so "no leather boots" keeps rubber boots.
- **Imitations are allowed**, as in the app. Nearly every shoe in the vocabulary is
  leather, so the template offers the same shoe in vegan leather. "No faux leather"
  rules that out too.
- **What isn't understood is said.** An unknown phrase in the list is matched word for
  word, and an unused refusal in a sentence ("no dress code") is left alone. Both are
  listed in `unknowns`. A color in the list counts as an avoided color.
- **A limit always wins**, over the weather, the requested style and learned taste. When
  no garment can satisfy both (no boots, in snow), the status is `constraints_unmet`
  and `errors` says why.

**Keeping covered** (`src/engine/coverage.ts`, BUG-20261228-3da5). `preferences.keepCovered`, or
words such as "cover my arms" in the limits or the plan, become `signals.keepCovered` and the
hard constraint `keep_covered`.

- **One owner each.** `coverage.ts` reads the words and says which garments leave a part bare.
  `exclusionsOf` returns that as a limit, so writers, validators and learned taste need no
  second rule.
- **Tags first, wording second.** A vocabulary garment is judged by its `sleeve` and `hem`. A
  garment a model invented is judged by its words, and an undescribed dress or skirt counts as bare.
- **Hair** isn't supported, and `unknowns` says so (BUG-20261229-36e2).

**Learned taste (Phase 5, taste loop S2).** A request may carry the app's
`TasteProfile` v1 (`docs/TASTE_PROFILE_CONTRACT.md`).
`interpretTaste` (`src/engine/taste-signals.ts`) reads it into
`signals.taste`:

| Profile | Engine |
|---|---|
| Confirmed leanings | `inferredOpportunities`, marked "Learned taste (confirmed, N picks)"; they steer the best bet only |
| Tentative leanings | A hint for the exploration look only |
| Passes | A soft avoid for every look, used only when a constraint needs it. Never `hardConstraints` or a constraint code |
| `unknownAxes` | `unknowns`; exploration varies exactly one, the first in contract order |

- **Learned taste always loses.** Stated preferences, the weather, the
  occasion's formality and `minor_safe` win.
  - **Weather and formality:** a leaning is set aside when every garment that
    could follow it conflicts with the request. Learned sandals lose to
    Seattle's rain, joggers to a professional work day, a parka to Dubai's heat.
  - **Stated fit:** a learned shape yields to a contradicting stated fit. A
    learned pass on the stated fit is dropped.
  - **Under 18:** a `bodysuit` leaning is set aside, by the same list the
    validators apply to every look (`MINOR_UNSAFE` in `src/engine/validate.ts`).
    Blocking bodysuits is the owner's decision (2026-12-23).
- **One definition of a conflict:** `garmentConflicts`
  (`src/engine/taste-signals.ts`). The planner, the template writer and the
  diagnostics share it.
  - To be picked *because of* taste, a garment must cover the target formality
    and the exact climate.
  - To stand in for a passed garment, it needs only the writer's usual bar: the
    formality band, and at most one climate band away.
  - Either way it must be at least as strict as the outfit validator
    (BUG-20261223-dd0e; `tests/unit/taste-truth.test.ts`).
- **Visible in the response.** What was set aside, and why, is in
  `signals.taste.overridden` and in an opportunities line. What the finished
  looks did with each leaning is in `diagnostics.tasteApplied`
  (`docs/OUTFIT_COMPOSITION.md` §4).
- **Cold requests.** A request without taste, or with an empty cold-start
  profile, is interpreted byte-for-byte as before. Only the fingerprint tells
  a cold-start profile apart.
- **Prompts.** The model never sees the raw profile. It gets
  `interpreted.learnedTaste` and one rule (`LEARNED_TASTE_RULE`), and only when
  taste is present, so cold prompts are unchanged.

---

## 4. Direction selection (`src/engine/directions.ts`)

**Knowledge it needs.** Release `fashion-2026-10.2` adds an optional
`profile` to every aesthetic reference. Its values are Aura editorial and
provisional (see [`FASHION_KNOWLEDGE.md`](./FASHION_KNOWLEDGE.md) §2):

- `formality: [min, max]` on the scale above;
- `climates`: the climate bands it suits;
- `expressiveness`: 1 (restrained) to 5 (statement);
- `palette`;
- `preferenceTerms`.

Aesthetics without a profile are skipped and noted.

**Fit** (0–1, a context fit, not a quality score):

| Factor | Score |
|---|---|
| Formality: range meets the band | 1, minus 0.2 per step from the target |
| Formality: one step outside a non-strict band | 0.35 (a stretch) |
| Formality: otherwise | ineligible |
| Climate: band suited | 1 |
| Climate: one band away | 0.45 (needs adapting) |
| Climate: further away, but the style owns a base top, bottom and footwear for this climate at the target formality (`dressesIn`, BUG-20261228-8150) | 0.45 (a stretch) |
| Climate: otherwise | ineligible |

The weights are 0.45 formality, 0.35 climate, 0.1 closeness of the range's
center to the target, and 0.1 lifestyle match.

**Distance** between two aesthetics (0–1) is weighted as follows:

- token overlap of silhouettes: 25%;
- token overlap of materials (texture): 25%;
- formality center: 20%;
- expressiveness: 30%, the clearest signal of a different identity.

**Roles:**

| Role | Rule |
|---|---|
| `best_bet` | The best-fitting stated aesthetic preference whose formality suits the occasion, **even when the weather does not suit it** (see below). Otherwise the strongest fit, with ties going to the more versatile (less expressive) aesthetic. |
| `adjacent` | Fit ≥ 0.6 and distance from the best bet ≥ 0.45. Stated preferences and the lifestyle's aesthetic are favored. Beyond distance 0.6 it is penalized, because it stops being approachable. |
| `exploration` | Fit ≥ 0.4 and distance ≥ 0.55 from both other directions, or ≥ 0.4 for a style on the plan's `broader` list (plan-character.ts) that claims today's weather. Then the best fit, plus up to 0.25 for that list. Otherwise the most different acceptable fit. |

**A stated preference comes first, whatever the weather** (since 2026-11-28,
BUG-20261128-d915).

The rule is the owner's: "just like in a store, the attendee will always first
show you what you asked and then follow up with something that is more
appropriate but they never not listen to the customer."

- **The weather never drops a stated preference.** A preference whose formality
  suits the occasion is the best bet even when its climates are far from
  today's. Before this change it was dropped with only a note: 9 of 220
  scenario × preferred-aesthetic combinations.
- **What happens next.** Its weather gaps become advice on the outfit, and
  weather-ready alternatives follow it (`docs/OUTFIT_COMPOSITION.md` §5a). The
  selection note says "kept as the best bet although …".
- **The occasion still rules a preference out.** A preference whose formality
  doesn't suit the occasion, such as sport-luxe at a formal event, is still not
  chosen (23 of 220). Whether to show it first too is an open decision
  (BUG-20261128-29df).
- **The other two directions** come only from aesthetics eligible on both
  formality and climate.

**Insufficient knowledge.** With fewer than three usable aesthetics, the result
is `insufficient_knowledge`: the best bet plus two eligible others. A third
direction is never invented.

**Results on the 20 benchmark scenarios** (`npm run concepts`, as of
2026-10-14). All 20 get three distinct aesthetics:

- minimum pairwise aesthetic distance per scenario: 0.50–0.60;
- maximum pairwise text overlap: 0.15–0.30 (limit 0.45).

| Role | Aesthetics chosen (count) |
|---|---|
| best_bet | relaxed-metropolitan-tailoring 5, rugged-utility 4, artistic-minimal 3, quiet-luxury 3, sport-luxe 2, streetwear 2, romantic 1 |
| adjacent | sport-luxe 5, quiet-luxury 4, artistic-minimal 3, romantic 3, streetwear 2, eclectic-maximalist 1, relaxed-metropolitan-tailoring 1, rugged-utility 1 |
| exploration | **eclectic-maximalist 16**, romantic 1, rugged-utility 1, sport-luxe 1, streetwear 1 |

**Changed 2026-12-29.** The plan now steers exploration too (`broader` in `CHARACTER_RULES`): over the
app's 60 plans the most common third style fell from 39 plans to 12. This departs from the
advice below, which was to add bold styles rather than code: the plan already steered the first look, and
the look tester showed the repeat bothers a person trying several plans. The rest describes the engine before.

**Known limitation.** Exploration concentrates on `eclectic-maximalist`. It
is the only expressiveness-5 aesthetic and its profile is broad, so it is the
most different acceptable fit almost everywhere.

The rule is working as written: each collection is diverse. Across
collections, though, the wildcard is predictable. The fix is more aesthetic
references with high expressiveness at different formality levels (a
knowledge change), not special cases in code. Phase 4 curation and Phase 6
evaluation should judge whether this matters to people.

**Learned taste in selection (S2).**
- **Best bet.** When no aesthetic is stated, each confirmed leaning that one of
  the aesthetic's garments can follow without conflicting with the request adds
  `TASTE_LEANING_BONUS` (0.03, counting at most three leanings) to the best-bet
  ranking. It settles close calls between suitable directions and never makes an
  unsuitable one eligible. The assignment's reason names the leanings it can
  follow.
- **Adjacent** keeps the context's own direction. When taste moves the best bet,
  the direction the context alone would have chosen becomes the adjacent look, as
  long as it is at least `ADJACENT_MIN_DISTANCE` away. So taste adds a direction
  and never hides the strongest one. With the `lean` fixture this happens in 4 of
  the 20 benchmark scenarios. When the best bet doesn't move, adjacent and
  exploration are chosen as before.
- **Not used here:** tentative leanings, passes and unknown axes don't affect
  selection.

---

## 5. Writers and the trust boundary (`src/engine/writer.ts`, `prompt.ts`)

**`TemplateConceptWriter`** (deterministic, no model):

- composes each concept from the aesthetic record (its definition sentence,
  silhouettes, materials, palette) and the interpreted context;
- removes avoided colors, ruled-out garments and materials, and
  climate-inappropriate fabrics, uses preferred
  colors as the accent, and adds one remedy per weather constraint;
- cites the aesthetic's record and the principles it applied.

It runs in tests and local runs, and is the fallback. **It makes no claim to
editorial quality.**

**`ModelConceptWriter`** makes one call per write through
`TextGenerationModel`, the same interface as the Phase 0 pipeline core.

- **Trusted instructions** come only from code. They name engine values:
  roles, aesthetic slugs and evidence ids (validated slugs), issue codes and
  field names.
- **The request** (all user text plus its interpretation) is JSON inside a
  `<<<AURA_REQUEST_DATA nonce=…>>>` block.
- **Evidence** goes inside a `<<<AURA_EVIDENCE_DATA nonce=…>>>` block via
  `renderEvidenceAsData`.

Each block has its own random nonce, so text inside cannot close it. Tests
put a fake closing delimiter and an injected instruction in `occasion` and
check that neither escapes the block.

**Revision feedback** carries only issue codes, roles and field names (for
example `avoided_color · best_bet · paletteDirection`). It never quotes
request or model text, so a model's own output cannot be replayed as an
instruction.

**What the model is told:**

- one concept per assignment, with a specific thesis (adjectives are not a
  thesis);
- never use an avoided color;
- meet every weather constraint;
- cite only provided ids, including the aesthetic's own record;
- respect a stated gender expression without stereotyped defaults, and stay
  open to any expression when none is stated;
- make no regional or trend claims without regional or contemporary
  evidence;
- never say what this person has picked, worn, bought, always chooses or loves,
  and call something their preference only when the request states it
  (`aboutThePersonRule`);
- keep everything age-appropriate for minors, with no bodysuits.

---

## 6. Validation (`src/engine/validate.ts`)

The checks are deterministic and structural:

| Code | Check |
|---|---|
| `role_coverage` | Exactly one concept per role |
| `aesthetic_mismatch` | Each concept uses its assigned aesthetic |
| `evidence_not_provided` / `evidence_missing_reference` | Cites only ids the writer was given, and always the aesthetic's own record |
| `avoided_color` | No avoided color in any field that describes the look (the rationale may explain the avoidance) |
| `avoided_item` | No garment or material the person ruled out, in the same fields |
| `generic_thesis` | At least 8 words, names a garment, shape or material, and isn't carried by praise words ("stylish", "elegant", "perfect", …) |
| `vague_direction` | Each direction has at least 4 words |
| `missing_constraint` | Each weather or activity constraint is addressed by a remedy term ("water-resistant", "insulating", "linen", "brimmed hat", …). Restating the forecast ("rainy", "windy") does not count. |
| `not_distinct` | Token overlap between any two concepts' identity text is at most 0.45 |
| `unsupported_claim` | Without contemporary evidence: no trend or "this season" claims. Without regional evidence: no "locals" / "Parisian" / "<city> style" claims. In any field: nothing about the person that the request doesn't say (§6a). |
| `minor_safety` | For minors, no bodysuits and no revealing or sexualized styling terms |

### 6a. Claims about the person (`src/engine/person-claims.ts`)

A model can make up a history that reads as personal: "the boots you always
choose". Both stages reject one as `unsupported_claim`, with the field
(BUG-20261223-6f0d). A text may say about the person only:

- **What they kept choosing**, in one wording: "It follows your 4 picks of
  boots." It needs the leaning in the request, with its own count, on the garment
  that shows it, or in the outfit's prose when a garment does. The template
  writes that sentence, the outfit prompt quotes it, and the validator accepts
  nothing else. A concept shows no garment yet, so it can't cite one.
- **What they prefer**, when the request states it and the same sentence names it:
  "the navy you prefer".

How the check reads a sentence:
- What "you" do counts as a claim unless it is plainly about the situation ("you
  can take it off indoors"). There are too many ways to flatter someone to list.
  "The wearer", "she" and "he" are read as "you".
- Any mention of an earlier look ("as always", "like last week's") is a claim. The
  engine never sees one.
- What belongs to the person ("your usual", "your closet is full of") uses lists.
- The person's own stated words are a quote, not a claim, so what they typed as a
  color can't fail their request.

**How well it works.** Two model agents that hadn't seen the check wrote harmless
and invented lines. On the second batch, before tuning on it, the check caught 84 of
120 invented lines (70%) and wrongly rejected 8 of 200 harmless ones (3 of them
quote a preference the test request didn't state). It has since been improved on
those lines, so the true rate for new wordings is not known. No real model's output
has been checked.

**Limits.**
- The prompt rule comes first, and this check second. It reads wording, not meaning,
  so an unusual one gets through, mostly those that name no one ("the jeans already
  hanging in the closet").
- One rejected sentence, harmless or not, sends the whole collection back for a
  revision, and a second one brings the template. The first real-model run should
  count these (`REGRESSION_TESTING_CHECKLIST.md` Part 1).
- Naming a stated color can let a partly false sentence pass.
- A true remark about a pass ("you skipped sneakers") is rejected too. Nothing
  needs to say it: `diagnostics.tasteApplied` reports passes.

**What this does not judge.**

- The keyword checks are heuristics. Passing them shows a concept addresses
  each requirement in words, not that it is good.
- Composition, distinctiveness as people perceive it, and visual potential
  belong to Phase 4's rubric and human calibration.

---

## 7. Budget and fallback (`src/engine/plan.ts`)

- **Budget.** At most **2 model calls** per request: a draft, plus one
  revision. Set it with `maxModelCalls` or `--max-calls`.
- **Revision.** A draft that fails validation is revised once, with issue
  codes.
- **Provider errors.** A provider error waits 1 second, then uses the second
  call.
- **Fallback.** If no valid collection arrives within budget, the engine
  returns the template collection with `status: "fallback"`,
  `generationMode: "template_fallback"` and `budgetExhausted: true`. It
  never loops and never returns an invalid model collection.
- **Diagnostics.** Each attempt records its purpose, latency, outcome
  (`ok`, `provider_error`, `parse_error`, `schema_error` or
  `validation_failed`), issue codes and token usage when reported.

---

## 8. Running it

```bash
npm run concepts                       # template writer, all 20 scenarios, no keys
npm run concepts -- fixtures/scenarios/19-london-work-drizzle.json
GEMINI_API_KEY=… npm run concepts -- --writer gemini --save-prompts   # real model
npm run concepts -- --writer gemini --model <id> --max-calls 2 --as-of 2026-10-14
```

**Output.** Output goes to `baselines/local/concepts-<writer>-<timestamp>/`
(git-ignored):

- `scenarios/<id>.json`, the full collection;
- `summary.json`;
- `summary.md`, with roles, distances, overlap, validity, calls and latency,
  plus the issues seen, including those from failed model attempts;
- with `--save-prompts`, `prompts/<id>-call<n>.txt`.

The command exits 1 if any collection is invalid.

**Model.** The default model is the pipeline's `PIPELINE_TEXT_MODEL`
(`gemini-2.0-flash`), which keeps results comparable with the Phase 0
baseline. **Assumption:** that model id is still served; pass `--model`
otherwise. The Gemini writer requests `responseMimeType: application/json`.
`.env` is loaded, and `src/utils/config.ts` is never imported.

**Real model results: pending.** This environment has no `GEMINI_API_KEY`.
The milestone question ("compelling, diverse concepts from sparse context")
needs a Gemini run and a human read of its 60 concepts.

---

## 9. What Phase 3 can consume

Phase 3 now uses these; see [`OUTFIT_COMPOSITION.md`](./OUTFIT_COMPOSITION.md).

All of the following is **Implemented**:

| Use | API |
|---|---|
| Plan three directions for a context | `planStyleDirections(context, store, {writer, asOf, region?, maxModelCalls?})` → `ConceptCollection`. `region` defaults to `regionForCity(context.city)`; pass it only to override |
| Per-concept direction for garment composition | `concept.silhouetteDirection`, `proportionDirection`, `paletteDirection`, `materialDirection`, `definingDetails`, `aesthetic`, `evidenceIds` |
| Constraints every outfit must meet | `collection.interpreted.constraints` (codes and text), `signals.avoidedColors`, `signals.formalityBand`, `signals.minor` |
| Re-check composed outfits | `validateCollection` patterns are reusable per code (`missing_constraint`, `avoided_color`, `minor_safety`, `unsupported_claim`) |
| Run keyless | `TemplateConceptWriter`, `runConceptScenarios`, `npm run concepts` |

**Not in Phase 2:**

- garment-level outfits (Phase 3);
- the quality rubric, ranking and curation (Phase 4);
- API, storage and caching (Phase 5);
- blind evaluation (Phase 6);
- any change to the existing pipeline or the consumer app.
