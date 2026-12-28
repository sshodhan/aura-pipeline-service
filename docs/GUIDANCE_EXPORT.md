# The guidance-1 export

**Status:** Implemented offline. Nothing is deployed, the engine doesn't read it, and the app
doesn't use it. Today's real export has **0 cues**, because no dated record is approved.

`guidance-1` is a small file of approved, dated traits the app may pin to supply one idea for
its third look (Discovery). A cue is a trait, such as "wide" for office trousers in Seattle. It
is never an outfit or a hard rule.

| Component | Owns |
|---|---|
| `src/knowledge/store.ts` | What is approved and current (`DEFAULT_QUERY_STATUSES`) |
| `src/knowledge/guidance.ts` | The closed schema, supported traits, the compiler, rollback and a reference reader |
| `src/scripts/guidance.ts` | Files and the preview |
| The app | Its own reader, and checks against real pieces, limits, weather and locked items |

## When a record becomes a cue

An editor sets `trait` on a contemporary or regional record: occasion, axis, value, and whether
the record supports or contradicts it. The compiler then needs all of these:

1. every supporting record is approved and current;
2. the occasion, trait and region are in `SUPPORTED_TRAITS` and `GUIDANCE_REGIONS` (only office
   and wide trousers for now);
3. at least two publishers, all about the same region. A source's `publisher` groups outlets
   with one owner, so Google Trends and Google's reports count once;
4. at least one record that isn't a forecast;
5. nothing contradicts it. An unapproved contradiction also holds it back.

The cue lasts only while all of its evidence does, and at most 45 days (uncalibrated).
`report.json` gives a reason for each skipped record and lists what has no cue.

## Weekly use

```
npm run guidance -- --release-id 2026-w53 --as-of 2026-12-28 --previous last/guidance.json
```

Review `report.json` (skipped, review due, and the diff), then hand over `guidance.json` and its
digest. The same records, date and id give the same bytes.

- **Roll back:** `--release-id NEW --rollback OLD.json`. Expired or withdrawn ideas stay out.
- **Turn everything off:** add `--disable-all`.
- **Withdraw an idea:** mark a supporting record `historical`, release the knowledge, then roll
  back or compile again. A copy already in the app lasts until its last valid day or an app
  update, whichever is first.

## Contract test

`fixtures/guidance/shared-contract.json` is the synthetic example both repositories test. It
says nothing about fashion in Seattle. `tests/unit/guidance.test.ts` covers the brief's table:
dates, place, role, conflicts, and files that must be rejected whole.
