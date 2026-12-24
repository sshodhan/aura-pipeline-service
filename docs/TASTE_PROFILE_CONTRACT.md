# TasteProfile v1 (`taste-1`): the service's mirror of the app's contract

- **Status:** **DRAFT.** It mirrors the app's 2026-12-21 draft and stays draft
  until the app freezes the schema. Then the fixtures are updated, this label and
  `TASTE_CONTRACT_STATUS` are dropped, and the contract tests are rerun.
- **Owner:** the app (`sshodhan/v0-aura-stylist-agent`). It learns taste on the
  device and owns this contract. The service mirrors it and never imports app
  code (`CONSUMER_INTEGRATION_CONTRACT.md`, "Compatibility rules").
- **Code:** `src/engine/taste.ts` (`tasteProfileSchema`, `tasteHash`); the
  classifier's data is `src/engine/data/garment-families-1.json`, read by
  `src/engine/traits.ts`.
- **Fixtures:** `fixtures/taste/`.
- **Tests:** `tests/unit/taste-contract.test.ts` and
  `tests/unit/garment-families.test.ts`.
- **Plan:** [`TASTE_LOOP_SERVICE_PLAN.md`](./TASTE_LOOP_SERVICE_PLAN.md), item
  S1. How the engine uses a profile is item S2.

## Shape

```ts
taste = {
  version: 1,
  updatedAt: ISO datetime,
  leanings: Leaning[] (max 6),   // what the person keeps choosing
  passes: Leaning[] (max 6),     // what they keep ruling out
  unknownAxes: Axis[] (max 4),   // what there is no evidence on yet
  evidenceCount: int >= 0,       // events the profile was learned from
}
Leaning = {
  axis: Axis,
  value: one of the axis's values, at most 40 characters,
  strength: "tentative" | "confirmed",
  evidence: int >= 1,            // events behind this leaning
  lastSeen: ISO datetime,
}
```

Every object is strict, and every value is a closed enum. A profile carries no
free text, no garment names, no city and no identity. It can't carry
instructions to a model, and it holds nothing personal beyond what kind of
garments someone keeps picking.

## Axes and values

An axis is `<field>.family` or `<field>.silhouette` for each of the app's four
garment fields: eight axes. There is no palette axis yet; it waits on the app's
decision, and a profile that sends one is rejected.

| Field | Families, in matching order |
|---|---|
| `baseLayer` | dress, bodysuit, hoodie, sweatshirt, polo, tee, cardigan, vest, shirt, tank, knit, top |
| `lowerBody` | shorts, skirt, leggings, joggers, jeans, chinos, trousers, dress, jumpsuit |
| `outerwear` | bolero, blazer, cardigan, overshirt, hoodie, vest, bomber, trench, parka, puffer, coat, jacket, knit |
| `footwear` | slingbacks, mary-janes, sneakers, boots, loafers, lace-ups, flats, sandals, mules, heels |

- **Silhouettes,** shared by every field: fitted, relaxed, oversized, wide,
  straight, flared, tapered, crew, vneck, turtleneck, single, double.
- **`unspecified`:** any axis also accepts it. It means the classifier couldn't
  tell, so the engine never acts on it and reports it as `not_applicable`.

## The classifier: `garment-families-1`

A leaning only means something if both sides sort a garment into the same family.
So the service carries the app's word lists as versioned data, copied from
`lib/aisleInspiration.ts` (`GARMENT_FAMILIES`, `SILHOUETTES`) at the commit named
in the file's `source`.

- **Whole words, any case.** "stopwatch" isn't a top.
- **The first family in order wins.** A "hooded puffer jacket" is a puffer, not a
  jacket. A "dress shirt" is a shirt: `dress` lists it as a phrase it must not
  match.
- **`unspecified`** is everything the lists don't name. The service doesn't
  guess.
- **Silhouettes** come in four groups (fit, leg, neckline, closure). A garment
  gets at most one from each, so "relaxed wide-leg trousers" is relaxed and wide.
- **A word change is a new version,** `garment-families-2`, made when the app
  changes its lists.

**Verified (2026-12-23):** on 46,927 generated and vocabulary strings, the
service's classifier gave the same family and silhouettes as the app's own
regular expressions at `18386df`. That comparison was a one-off, because this
repository can't depend on the app's. The standing guard is the table-driven
test.

**Known gap (a question for the app).** 17 of the 161 garments in the service's
vocabulary that fill one of the four fields are `unspecified`, because the app's
lists don't name them. A leaning can never land on them. A pass can land on 10 of
them (below):

- base layer (6 of 38): a henley, two crewnecks, a bias-cut gown, a merino base
  layer, a technical long-sleeve;
- outerwear (5 of 54): a duster, two anoraks, a mac, a half-zip;
- footwear (6 of 34): "derby shoes" (the lists have only "derbies"), boat shoes,
  espadrilles, deck shoes, trail runners, high-tops.

**What a pass covers.** Someone who passed on sneakers doesn't want trail runners
either. So a pass also reads `pass-words-1`
(`src/engine/data/pass-words-1.json`), this service's own list, for garments the
app's lists leave `unspecified` (BUG-20261224-79c0). Its words match in either
number and any hyphenation, because a model writes its own names:

| Pass | Also covers |
|---|---|
| sneakers | trail runners, high-tops, tennis shoes, and sneaker boots (which the app files under boots) |
| lace-ups | derby, oxford and brogue shoes, and shoes named only as lace-ups |
| knit (base layer) | cashmere, merino and wool crewnecks |
| dress | a gown |
| coat | a duster, a mac, a raincoat, a topcoat |
| jacket | an anorak |
| boots, loafers, sandals, jeans, chinos, trousers | the singular ("a suede chelsea boot") |

The list never changes the family a garment is reported as, and a leaning never
reads it. The other 7 garments (a henley, a half-zip, espadrilles, boat and deck
shoes, a merino base layer, a technical long-sleeve) could be called more than
one thing, so no pass reaches them. If the app adds these words, they move to the
next `garment-families` version.

## Integrity rules

The schema rejects a profile that contradicts itself:

- an axis and value listed twice in `leanings`, or twice in `passes`;
- an axis and value that is both a leaning and a pass;
- an axis in `unknownAxes` that has a leaning or a pass, or is listed twice;
- a leaning or pass whose `evidence` exceeds the profile's `evidenceCount`.

Error messages name the field and the rule. They never quote the rejected value:
request text is untrusted, and errors go back to the caller.

These rules are the service's reading of the app's draft. **Assumption,** to
confirm when the app freezes the contract: its ledger never produces such
contradictions, so rejecting them costs the app nothing.

## Identity: `tasteHash`

The request's `contextFingerprint` includes `tasteHash`, a SHA-256 of the
profile's sorted contents. Two profiles that differ only in the order of their
lists are the same request and are read the same way. Any change in content is a
new request, timestamps included. A request without `taste` keeps the fingerprint
it always had.

**Question for the app:** a re-synced profile whose only change is a timestamp
gets a new fingerprint. That is safe, but it would miss a future cache.

## Fixtures

| Fixture | What it exercises |
|---|---|
| `valid/cold.json` | No picks yet. The engine must behave as if no taste were sent, apart from the fingerprint |
| `valid/lean.json` | Confirmed trousers and wide shapes, a tentative trench, a pass on heels, two unknown axes |
| `valid/conflict-seattle-comfort.json` | Learned sandals and a fitted shape against Seattle's rain and a stated relaxed fit |
| `valid/conflict-london-work.json` | Learned joggers against a professional work day |
| `valid/conflict-dubai-hot-errands.json` | A learned parka against 36°C |
| `invalid/*.json` (18) | Free text, unknown axes and values, a palette axis, a value over 40 characters, seven leanings and other lists that are too long, extra fields, a wrong version, zero or excess evidence, contradictions, bad datetimes |

A conflict fixture's `scenario` names the app scenario it is sent with
(`fixtures/app-scenarios/`).

## How the engine uses a profile (S2)

A request carries the profile as its optional `taste` field. The engine is
stateless and stores nothing.

- **Confirmed leanings** steer the best bet.
- **Tentative leanings** hint at the exploration look.
- **Passes** are a soft avoid for every look.
- **Unknown axes** are unknowns, and exploration varies the first one in contract
  order.
- **What wins.** Stated preferences, the weather, the occasion's formality and
  `minor_safe` always win.
- **What happened** to each leaning and pass is in `diagnostics.tasteApplied`:

| Outcome | Meaning |
|---|---|
| `honored` | Its look carries it: the best bet for a confirmed leaning, exploration for a tentative one. For a pass, no look carries it, nor a garment `pass-words-1` counts as one |
| `overridden:<reason>` | The request won, and the finished look agrees: a leaning's look doesn't show it, or a look carries the pass. A leaning the engine set aside is still `honored` when its look shows it anyway (BUG-20261223-fcf3). The reason is a constraint code (such as `rain_protection`), `formality`, `stated_fit`, `stated_aesthetic` or `minor_safe` |
| `not_applicable` | Nothing beat the leaning, but its look doesn't show it: the chosen style has no such garment, it's under the outer layer, or the stated fit replaced its shape. Also any `unspecified` leaning or pass |
| `not_honored` | Passes only: a look carries the passed garment although another garment, not itself passed on, would have done the same job. The brief's list doesn't have this one; the service adds it so a writer that ignores a pass isn't reported as following it |

- **Where it's described:** `docs/STYLE_DIRECTIONS.md` §3–4 and
  `docs/OUTFIT_COMPOSITION.md` §4.

## Versioning and sync with the app

| When | What the service does |
|---|---|
| The app freezes the schema | Update the fixtures, drop "draft", rerun the contract tests |
| The app decides on palette | Add the `palette` axis and its values |
| The app adds a family, a silhouette or a word | Release the next `garment-families` version and update the fixtures in the same change. `garment-families.test.ts` pins every family, so a drift fails loudly |

A breaking change, such as a renamed field or a removed value, is `version: 2`
(`taste-2`) and a new schema. Version 1 requests keep validating until the app
stops sending them.
