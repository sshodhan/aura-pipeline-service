# TasteProfile v1: the service's mirror of the app's contract

- **Status:** **DRAFT.** It mirrors the app's 2026-12-21 draft and stays draft
  until the app's phase B freezes the schema. Then the fixtures are updated, this
  label and `TASTE_CONTRACT_STATUS` are dropped, and the contract tests are rerun.
- **Owner:** the app (`sshodhan/v0-aura-stylist-agent`). It learns taste on the
  device and owns this contract. The service mirrors it: it never imports app
  code (`CONSUMER_INTEGRATION_CONTRACT.md`, "Compatibility rules").
- **Code:** `src/engine/taste.ts` (`tasteProfileSchema`).
- **Fixtures:** `tests/fixtures/taste/`.
- **Tests:** `tests/unit/taste-contract.test.ts`.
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
  value: one of the axis's values,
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
garment fields, plus `palette`.

| Field | Families |
|---|---|
| `baseLayer` | dress, bodysuit, hoodie, sweatshirt, polo, tee, cardigan, vest, shirt, tank, knit, top |
| `lowerBody` | shorts, skirt, leggings, joggers, jeans, chinos, trousers, dress, jumpsuit |
| `outerwear` | bolero, blazer, cardigan, overshirt, hoodie, vest, bomber, trench, parka, puffer, coat, jacket, knit |
| `footwear` | slingbacks, mary-janes, sneakers, boots, loafers, lace-ups, flats, sandals, mules, heels |

- **Silhouettes,** shared by every field: fitted, relaxed, oversized, wide,
  straight, flared, tapered, crew, vneck, turtleneck, single, double.
- **`unspecified`:** any axis also accepts it.
- **`palette` (provisional):** the axis waits on the app's decision 4. Until
  then the service accepts a provisional set of basic color words its color
  handling already knows: black, white, grey, charcoal, navy, blue, green, olive,
  brown, camel, beige, cream, red, burgundy, pink, purple, yellow, orange, rust.
  When the app decides, the axis name and values follow the app.

## Integrity rules

The schema rejects a profile that contradicts itself:

- an axis and value listed twice in `leanings`, or twice in `passes`;
- an axis and value that is both a leaning and a pass;
- an axis in `unknownAxes` that has a leaning or a pass, or is listed twice;
- a leaning or pass whose `evidence` exceeds the profile's `evidenceCount`.

Error messages name the field and the rule. They never quote the rejected value:
request text is untrusted, and errors go back to the caller.

These rules are the service's reading of the app's draft. **Assumption,** to
confirm when phase B freezes the contract: the app's ledger never produces such
contradictions, so rejecting them costs the app nothing.

## Fixtures

| Fixture | What it exercises |
|---|---|
| `valid/cold-start.json` | No picks yet. The engine must behave as if no taste were sent, apart from the fingerprint |
| `valid/one-tentative.json` | One tentative leaning (loafers) and one unknown axis |
| `valid/confirmed.json` | Confirmed trench, wide trousers and loafers; a tentative knit; a pass on sneakers |
| `valid/palette-avoid-conflict.json` | A learned black palette sent with a stated avoided color of black: the stated avoid must win |
| `valid/teen.json` | A confirmed bodysuit leaning for someone aged 15–18: `minor_safe` must win |
| `valid/unknown-axes-only.json` | Some picks, no leanings, four unknown axes |
| `invalid/*.json` | Free text, unknown axes and values, too many items, extra fields, a wrong version, zero or excess evidence, contradictions, bad datetimes |

A valid fixture's optional `context` block holds the request fields it must be
sent with, such as a stated avoided color or a teen age range.

## How the engine uses a profile (S2)

A request carries the profile as its optional `taste` field. The engine is
stateless and stores nothing.

- **Confirmed leanings** steer the best bet.
- **Tentative leanings** hint at the exploration look.
- **Passes** are a soft avoid for every look.
- **Unknown axes** are unknowns, and exploration varies the first garment axis
  listed.
- **What wins.** Stated preferences, the weather and `minor_safe` always win.
  What was set aside, and why, is in `interpreted.signals.taste.overridden`.
- **Fingerprint.** The request's `contextFingerprint` covers the whole
  profile, timestamps included. So a re-synced profile is a new request
  identity, which is right for any future cache. A request without taste keeps
  its old fingerprint.
- **Where it's described:** `docs/STYLE_DIRECTIONS.md` §3–4 and
  `docs/OUTFIT_COMPOSITION.md` §4. The translation from a service garment to
  the app's field, family and silhouette is `src/engine/traits.ts`.

## Versioning and sync with the app

| When | What the service does |
|---|---|
| The app's phase B freezes the schema | Update the fixtures, drop "draft", rerun the contract tests |
| The app decides on palette (decision 4) | Replace the provisional `palette` values with the app's |
| The app adds a family or silhouette | Add it here and to the fixtures in the same change. `taste-contract.test.ts` pins the tables, so a drift fails loudly |

A breaking change, such as a renamed field or a removed value, is `version: 2`
and a new schema. Version 1 requests keep validating until the app stops sending
them.
