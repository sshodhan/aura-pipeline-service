# Taste loop: route, feedback v2 and re-ranker designs (S5–S7)

**Status:** Planned. Design only, Phase 5 taste loop
([`TASTE_LOOP_SERVICE_PLAN.md`](./TASTE_LOOP_SERVICE_PLAN.md)). Nothing here is
built, deployed, applied or trained.

- **What exists:**
  - this document;
  - one draft migration, `ml-service/migrations/002_taste_events.sql`. It is
    not applied, it refuses to run, and `docker-compose.yml` doesn't mount it;
  - a deprecation note on `/feedback` v1.
- **Blocked on the owner:**
  - redeploying (the deployment came down 2026-12-12; `DEPLOYMENT_GUIDE.md`
    § Deployment record);
  - the consent decision and an opt-in in the app, before any event is stored;
  - a server-to-server credential, before the route is built.

The rule from S2 holds everywhere below: **learned taste always loses**.
Stated preferences, weather, occasion formality and `minor_safe` beat a
leaning, and only `src/engine/taste-signals.ts` decides that. Neither the
route nor the ML service gets a second copy of that rule.

---

## S5. A route for `recommend()` with taste

### Current state (Verified at `af8e3b1`)

- `src/api/server.ts` serves the legacy pipeline: `GET /outfits/:cityId`
  (cache lookup), `/cities`, `/health`, `POST /pipeline/trigger`, `/feedback`
  and `/users/:userId/profile`. `recommend()` has no route.
- **No route checks a credential.**
  - `POST /pipeline/trigger` starts an 894-call run for anyone
    (`docs/PHASE_0_BASELINE.md` defect 9).
  - `/feedback` takes `userId` from the body, and `/users/:userId/profile`
    returns any user's profile (BUG-20261221-8b50).
- **CORS** allows `*` outside production, and two placeholder origins
  (`https://your-frontend-domain.com`, `…vercel.app`) in production.

### Design

**`POST /v2/recommendations`**: one request in, one collection out, nothing
stored.

| | |
|---|---|
| Body | `RecommendationContext` (`src/baseline/fixtures.ts`), including the optional `taste` (`TasteProfile` v1, `taste-1`). Size-limited: `express.json({ limit })` sized to the schema, a few KB |
| Response | `RecommendationCollection` (`src/engine/outfit-types.ts`): the three looks, `quality`, weather advice and alternatives, and `diagnostics` (with `tasteApplied` when taste was sent). Versioned by `engineVersion` |
| Caller | **Only the app's server.** The browser never calls the service |
| Credential | A server-to-server credential checked on every request; see the options below |
| Identity | **None needed, and never from the body.** The route serves the request it gets. Taste arrives inline, so the service doesn't need to know who the person is. A future per-person need, such as rate limits, takes the subject from a signed token (S6), never from a body field |
| Storage | None. No profile, no taste, no look is written |
| Logs | The request id, `tasteHash` (`src/engine/taste.ts`), the counts of leanings, passes and unknown axes, status, calls and latency. Never the leanings, passes, garment names or free text |
| Budget | Unchanged: at most 5 model calls per request (`MAX_REQUEST_CALLS`). Taste adds no call (S4) |
| Cache | None now. If one is added, its key is `contextFingerprint`, which already includes `tasteHash` |

**Credential options** (the owner picks one when the route is built):

| Option | Fits when | Cost |
|---|---|---|
| **Signed request (recommended).** An HMAC over method, path, timestamp and body hash, with a shared secret in Secret Manager and the app's server environment. Reject a timestamp older than a few minutes | The app's server runs outside Google Cloud (Vercel today) | One secret to rotate; replay window bounded by the timestamp |
| Google-signed ID token. Cloud Run IAM with the app's service account as the only invoker | The app's server can mint Google ID tokens (workload identity federation from Vercel) | No shared secret; more setup on the app's side |
| Static API key header | Prototype only | A leaked key works until rotated; no replay protection |

**CORS.** When the route is built:

- set `cors({ origin: false })` for `/v2`, so no browser origin is allowed;
- delete the placeholder origin list in `src/api/server.ts`;
- give the legacy routes the same treatment, or remove them, in the same
  change. No browser has a reason to call this service.

**Invalid taste.** Two options:

- **Recommended:** serve the cold request and add a `tasteRejected`
  diagnostic, with the schema's messages. They never quote values.
- Fail the request with `400`.

Taste is optional, and a person should still get a look. The diagnostic keeps
an app bug visible. This is an owner question.

**The adapter belongs to the app.** The app maps the collection onto its
`OutfitSuggestion` and four garment slots
(`docs/CONSUMER_INTEGRATION_CONTRACT.md`;
`src/harness/adapter.ts` is this repo's contract test of that mapping, not a
client).

### Component contract

| Component | Owns | Delegates |
|---|---|---|
| The route (new, `src/api/routes/recommendations.ts`) | Transport: the credential check, body size, schema validation, serialization, logging the hash and counts | Everything about the recommendation, to `recommend()` |
| `recommend()` (`src/engine/recommend.ts`) | The recommendation, and the rule that learned taste loses | Nothing to the route |
| The app's server | Identity, consent, the taste profile (capture and storage), the adapter, retries and the person-facing timeout | — |

The route adds no recommendation logic, no second taste check and no
identity. Each concern lives with one owner.

---

## S6. Feedback contract v2

### Current state (Verified)

- `POST /feedback` v1 (`src/api/routes/feedback.ts`) takes `userId`,
  `outfitId`, `action` (liked, disliked, saved, shared, skipped), and free
  `context` and `metadata` objects. It proxies them to the ML service, which
  writes `user_feedback` (`ml-service/migrations/001_init.sql`).
- **Problems:**
  - identity comes from the body;
  - the free objects can carry anything (names, text, city);
  - there's no consent field;
  - nothing deletes a row. Reads only look back 90 days.
- **v1 is deprecated** as of this design: a note in the route, no behavior
  change. Nothing new should send to it.

### The event

One event per person action on one look. **Schema `feedback-2`.**

| Field | Type | Notes |
|---|---|---|
| `schemaVersion` | `"feedback-2"` | |
| `eventId` | UUID | Made by the app; the idempotency key |
| `lookId` | string, ≤64 | An opaque id the app generates for the look it showed. Not the service's outfit id, which is stable per request and knowledge version and would join events across people |
| `kind` | `save` · `share` · `try_on` · `aisle_keep` · `compare_choice` · `refine_miss` · `not_for_me` | Closed enum |
| `choice` | `chosen` · `not_chosen` | `compare_choice` only: one event per look in the comparison |
| `traits` | per field: `{ family, silhouettes[] }` for `baseLayer`, `lowerBody`, `outerwear`, `footwear` | Closed enums from `taste-1` (`src/engine/data/garment-families-1.json`). A field the look doesn't fill is absent; `unspecified` is allowed |
| `occurredAt` | RFC 3339 | The app's clock. The service rejects times in the future or more than 7 days old |
| `consentVersion` | string, ≤32 | The consent text the person accepted. No consent means no event |
| `contractId` | `"taste-1"` | The classifier contract the traits use |

**Never in an event:** garment names or types, free text, photos, colors as
hex, city, age, gender or any demographic. Palette waits for the S1 contract
question (a trait, or parsed from names).

**The subject comes from a verified token, never the body.**

- The app's server sends a short-lived token it signs: `sub` is a
  pseudonymous subject id, an HMAC of the app's user id under a key only the
  app holds, so the service never sees the real id. `aud` is the service,
  `exp` is minutes.
- The service verifies signature, audience and expiry, then takes `sub`.
- A body that carries `userId`, `subject` or `sub` is rejected, not ignored.

**Route** (when built, behind the S5 credential):

- `POST /v2/taste-events` takes 1–50 events and returns per-event `accepted` or
  `duplicate`.
- `DELETE /v2/taste-events` deletes every event of the token's subject and
  returns the count.

### Storage: `ml-service/migrations/002_taste_events.sql` (draft, not applied)

- **Table `taste_events`:** event fields plus `subject_id` (from the token) and
  `received_at` (the server's clock).
- **Checks:** a `CHECK` on `kind`, `choice` only with `compare_choice`, and
  `traits` must be a JSON object.
- **Indexes:** `(subject_id, occurred_at)` for deletion and features;
  `received_at` for retention.
- **Retention: 90 days by `received_at`**, the server's clock, so a backdated
  `occurredAt` can't extend it. A daily job runs the purge statement in the
  file.
- **Deletion by subject:**
  - one `DELETE … WHERE subject_id = $1`;
  - derived features are recomputed from events (S7), so nothing outlives a
    deleted event;
  - a trained model is retrained within the retention window.
- **Guard:** the file opens a transaction and raises an exception before any
  DDL. Run by accident, it changes nothing. Applying it is a separate,
  approved change that removes the guard and mounts it.
  `tests/unit/draft-migrations.test.ts` keeps both true.

### Component contract

| Component | Owns | Delegates |
|---|---|---|
| The app | Capture, consent and opt-in, the pseudonymous subject, the token, the look id | — |
| The service route (planned) | Verifying the token, validating events against `taste-1`, the idempotency key, the subject-deletion endpoint | Storage to the ML service |
| The ML service store | `taste_events`, retention and deletion | — |

`taste-1` stays the one definition of trait values. The event schema imports
it and doesn't copy it.

---

## S7. A re-ranker on garment traits (offline plan)

### Current state (Verified)

- `ml-service/src/models/personalization.py` builds a profile from v1
  feedback with these weights: liked 1.0, saved 1.2, shared 1.5, disliked
  −1.0, skipped −0.3, and recency decay. The profile holds:
  - persona and vibe scores;
  - liked and disliked `colorHex` values;
  - an opaque preference vector, the weighted mean of outfit embeddings.
- `rerank_outfits` scores 0.5 similarity + 0.3 quality + 0.2 color bonus,
  then caps repeated dominant colors.
- `POST /ml/personalization/rerank` serves it. `mlClient.rerankOutfits`
  (`src/services/ml-client.ts:271`) has **no caller**.
- **It doesn't fit the engine:**
  - the engine names colors and never emits hex;
  - persona and vibe are the legacy pipeline's taxonomy;
  - the embedding can't explain itself;
  - a free re-rank of the three looks would break their roles. It could put
    exploration first or push the stated-aesthetic best bet down, which is
    exactly what "learned taste always loses" forbids.

### Design: learn trait affinities, emit a `TasteProfile`

**Don't re-rank the looks.** The model's output is a proposed `TasteProfile`
v1: leanings, passes and unknown axes on `taste-1` traits. It goes in through
the same optional `taste` field.

- Every safeguard then applies unchanged, in the one place it lives.
- The model can't add a call, change a role or beat a constraint.

The app's counting rules produce that profile today. The model has to beat
them offline before anything changes.

**Features**, per subject, axis and value:

- weighted event counts by kind, with recency decay;
- exposure: how often a look with that trait was shown. S6 has no impression
  event, so exposure is a gap. Without it, "never shown" and "shown and
  ignored" look the same. Proposed: a `shown` kind, or per-look exposure
  counts from the app (an owner and app question);
- for `compare_choice`, the trait difference between the chosen and the other
  look, the cleanest signal;
- context: occasion kind, climate band and target formality, so a leaning
  can be conditional ("trousers for work"). **Never age, city or
  demographics as features** (AGENTS.md: age and city are context, never
  taste).

**Starting weights** (Assumption, to be fit offline): `save` and `share` +1,
`try_on` and `aisle_keep` +0.7, `compare_choice` chosen +1 against not chosen
−0.5, `not_for_me` −1, `refine_miss` −0.5 on the refined field only.

**Model.** A per-axis Bayesian beta-binomial (or a regularized logistic
regression) over trait values, shrunk toward the population rate.

- Its evidence counts map onto `TasteLeaning.evidence` and its posterior onto
  `confirmed`, `tentative` and `pass`.
- It explains itself in the contract's own terms. Start there before any
  embedding.

**Offline training plan** (nothing runs until consent and data exist):

1. **Synthetic first.** A simulator draws subjects with known trait
   affinities, shows them the engine's looks for the 20 benchmark and 6 app
   scenarios, and emits S6 events. It proves the pipeline, the deletion path
   and the metrics with no user data.
2. **Data needed** before real training: enough consented subjects and
   events per axis to estimate the population rate. The owner sets the
   thresholds.
3. **Splits by time:** train on earlier events and test on later ones, with
   whole subjects held out for cold-start.
4. **Metrics:**
   - **leaning precision:** a confirmed leaning is later acted on;
   - calibration (ECE);
   - AUC for the next positive per axis;
   - coverage;
   - the S4 report's targets re-run with the proposed profiles, where 0
     violations stays a hard gate.
5. **Compare against the app's counting rules** on the same split. Ship
   nothing that doesn't beat them.
6. **Register** each trained version in `model_artifacts`. Retrain within the
   90-day retention window so deletions reach the model.

**Retire with v2:** the hex color bonus, the persona and vibe scores, the
embedding preference vector and the unused `rerank` path. Keep
`/ml/personalization/rerank` unwired until then.

### Component contract

| Component | Owns | Delegates |
|---|---|---|
| ML service (offline) | Features from `taste_events`, the trait-affinity model, its evaluation, proposed `TasteProfile`s | Applying taste, to the engine |
| The engine | Everything a leaning may and may not do (`taste-signals.ts`) | — |
| The app | Which profile it sends: its own counting rules or the model's, after the offline comparison | — |

The model emits the contract the engine already reads, so it adds no second
path into recommendations.

---

## Questions for the owner

- **S5:**
  - which credential;
  - degrade to cold or `400` on invalid taste;
  - remove the legacy routes, or lock them down, when `/v2` is built.
- **S6:**
  - the consent text and its versioning;
  - whether exposure (`shown`) events may be collected;
  - whether `refine_miss` may name the refined field;
  - whether deletion needs an audit record.
- **S7:**
  - the data thresholds before real training;
  - whether the model may ever run online, or only propose profiles the app
    reviews.
