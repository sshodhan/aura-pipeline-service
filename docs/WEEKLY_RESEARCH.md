# Weekly research

**Status:** Implemented as a dry run over files. Nothing is scheduled, fetched, paid for or
deployed. No tool can approve a record.

```
npm run research:weekly -- --batch 2026-w54 --as-of 2027-01-04 \
  --previous baselines/local/research-2026-w53/state.json --proposals my-proposals.json
```

It writes to `baselines/local/research-<batch>/`. Keep `state.json`, because next week's
`--previous` needs it. Without one, the run says it has nothing to compare with.

| Component | Owns |
|---|---|
| `src/harness/gaps.ts` | Finding and ranking gaps |
| `src/knowledge/research.ts` | The queue, proposal checks, the diff and the cost estimate |
| `src/knowledge/schema.ts`, `freshness.ts` | What a valid record is, and when it is due or expired |
| `knowledge/research/permitted-sources.json` | Which sources may be cited. A person changes it |
| `knowledge/research/cost-assumptions.json` | Rates and minutes. All hypothetical until measured |
| An editor | Every approval |

## The week

1. **Run it.** Tasks come out worst gap first, ten a week (`--limit`). Gaps that need new clothes,
   an engine change or a decision are handed on, not researched.
2. **Research.** Read each page in full. Only `permitted` sources may be cited. A `candidate`,
   such as the Cosmopolitan cocktail guide, waits until a person has read it and agreed its use.
3. **Propose.** Write a proposals file shaped like `fixtures/research/proposals.json`: the garment
   change, when it suits, substitutes, exceptions, a contrary example, what would disprove it,
   and the record itself. Run again and fix the issues.
4. **Review.** The approval owner works through the checklist in `weekly.md`. To turn one down,
   add a `decision` to the proposal, so that it stays on record.
5. **Release.** Move accepted records into `knowledge/evidence/`, then follow
   `FASHION_KNOWLEDGE.md` §6 and `GUIDANCE_EXPORT.md`.

**If the command can't run,** use the previous `weekly.md` as the checklist, run
`npm run knowledge:status` for due and expired records, and record what you read in
`knowledge/research/<batch>.md`.

## What the checks catch

A proposal is blocked when, for example, it claims an approval, cites a source that isn't
permitted, wasn't read in full, states a number with no dataset, lacks a second publisher in the
same place, rests on forecasts alone, or contradicts live evidence. `PROPOSAL_ISSUES` has the full
list. One page republished under two names counts once.

The number and authority checks match common wording only. They help an editor and don't replace
one. Reports carry ids and codes, never a proposal's own text.

## Cost

The estimate separates recurring from one-time work and uses the hypothetical rates in the plan.
With those, a pilot month comes to $371.02, of which $360 is people's time. Replace the rates and
time the first four weeks before setting a budget.

## Not built

- Submissions from stylists and creators (see the plan's collective learning section).
- Two owners: no source owner or approval owner is named yet.
