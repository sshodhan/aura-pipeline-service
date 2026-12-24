# Inspiration catalog: revised plan

- **Status:** Proposal, December 24, 2026. Nothing here is built or approved.
- **Source:** the owner's brief of the same day. This revises its order, gates and
  scope after checking both repositories.
- **Checked against:** this repo at `af8e3b1`; the app
  (`sshodhan/v0-aura-stylist-agent`) at `18386df`, plus its open pull requests 185
  and 186 and its test branch `claude/recommendation-lab`.
- **Labels:** **Verified**, **Planned** and **Assumption**, as in the other docs here.

## Summary

Build 24 looks as words first and have a person approve them. Then test, for a few
dollars, whether they improve Aura's recommendations. Only after that, pay for the
full set of photos and connect the catalog to every recommendation.

The reason for that order is evidence the brief did not have. The app has already
tried giving Gemini whole outfits from a written list, and it lost to a simpler
approach (next section). The catalog can still work, but not by repeating that.

Browsing and picking a look is worth having either way, so it does not wait for the
test result.

## What the review found

| Finding (Verified) | What it changes |
|---|---|
| **Whole outfits were tried and dropped on December 23.** Of 25 people, the stylist reader preferred the outfit-list version to the live prompt for 12, then 14 after corrections. The bar was 18. The note says a written outfit "reads as finished but generic". Handing Gemini only a color idea and a lower-half shape then passed on 25 new people, 21 and 20 of 25. | The core idea needs its own test before money goes into photos. Test *what* Gemini receives, not only whether it receives something. |
| That list was one line per outfit: garments and colors, with no reasoning. Its commit is co-authored by an AI model, and I found no record of a fashion editor approving it. | What this catalog can add is human judgment and a reason for every look. Without a named human editor it repeats the failed test. |
| **The baseline is about to move.** App PR 185 replaces the Stylist prompt with the version that passed. | Compare against PR 185's prompt. Beating today's live prompt would prove little. |
| PR 186 is in the app repo, not this one. It draws 21 pieces and has no dresses, skirts, shorts or accessories. | No dependency, as the brief asks. Its names already use the app's garment families, so a later link is easy. |
| Three garment vocabularies already exist: this repo's garment contract, its 178 tagged garment types, and the app's garment families (mirrored here in open PR 14). | Reuse them. Do not add Fashionpedia's as a fourth. |
| Two taste systems are designed: the app's on-device taste plan, and PR 14's `taste-1` contract here. | Likes and rejections feed that plan. The catalog gets no preference store of its own. |
| This service is not deployed, and `recommend()` has no HTTP route. The live Gemini call is in the app. | Ship the catalog as a versioned file the app pins. No new hosting. |
| This repo's rules say it does not render or store look images. | Photo files and the batch that makes them belong to the app. The catalog holds a reference, a hash and the rights record. |
| The app's guardrails list "a curated inspirations library" as not built, by decision. | The owner is now reversing that. Update the record in the same change. |
| "Aura has no users yet" (owner, December 21, 2026). | Seven-day return and similar metrics can be instrumented but cannot be a gate. |

Sources, all in the app repo:

- `docs/evaluation/personal-stylist-preview-2026-12-23.md` on `claude/personal-stylist-prompt`
- `docs/evaluation/lab/runs/final-2.md` and `final-3.md` on `claude/recommendation-lab`
- `docs/plans/taste-loop-plan-2026-12-21.md` on `claude/personal-stylist-prompt`
- `docs/reference/OUTFIT_FIRST_PHASE_1_GUARDRAILS.md` on `main`

## What changes from the brief

| Brief | Revised | Why |
|---|---|---|
| Up to 120 images in Phase 1, then test the recommendations | 24 looks in words, then the test, then photos | A failed test should cost about $2–4, not the image budget |
| 60–80 approved looks to finish Phase 1 | 24 approved looks. Grow to 60–80 only if the test passes and the gaps show where | The brief's own rule: prove it before scaling |
| Gemini gets 6–10 full references | Retrieve up to 6–10, then give each of the three looks its own 2–3 | The app makes Look 1 first and Looks 2 and 3 only when asked. This adds no model call |
| Gemini builds three directions in one step | Keep the app's one call per look, each with a role | Same reason; it also keeps the first look fast |
| A person's pick and background references treated alike | Two separate paths, judged separately | A pick is an explicit request. The lab's failure was about outfits nobody asked for |
| 60% of 30 people is a pass | 20 of 30 to continue; 18–19 is inconclusive | See [People test](#phase-5-people-test) |
| A quality score on each look | Approved or not, with a checklist | The existing rubric is uncalibrated. A number would look like evidence |
| Fashionpedia as the starting taxonomy | Not used in the first version | It would conflict with the vocabularies above, and its licence page could not be read from this environment |
| Success measured by behavior | Events are defined now; gates use blind review and a panel | No users yet |

Unchanged: original looks only, no scraped or third-party photos, no new
subscriptions, no vector database, adults only, no fixed rules about age, gender or
city, and nothing in production without the owner's approval.

## Design

```mermaid
flowchart LR
  subgraph S["aura-pipeline-service"]
    D["Draft looks"] --> E["Human editor approves"]
    E --> R["Catalog release<br/>looks, rights record, hashes"]
    R --> T["Retrieval<br/>filter, then rank"]
    T --> B["Release bundle<br/>data, retrieval, test cases"]
  end
  subgraph A["v0-aura-stylist-agent"]
    B -->|pinned version| I["Inspiration page"]
    P["Offline photo batch"] --> I
    I -->|picked look| G["Stylist request to Gemini"]
    B -->|2-3 references per look| G
    G --> C["Finished-outfit check"]
    C --> V["Photo"]
  end
```

| Component | Owns | Does not own |
|---|---|---|
| Catalog (`knowledge/catalog/`, Planned) | Looks, garments, reasons, rights, approval, versions | Photos, trends, people |
| Retrieval (`src/catalog/`, Planned) | Hard filters, ranking, variety, the reference ids | Prompt wording, taste rules |
| App | The page, photos, the Gemini request, the finished-outfit check, analytics, on-device taste | The looks, or a second copy of the filter rules |

**How the app gets it.** Each release is one bundle: the data, a self-contained
retrieval file, and test cases with expected answers. The app pins a version and runs
the test cases in its own suite. That avoids a deployment, a network call and two
versions of the same rules. If the service is deployed later, the same function can sit
behind a route.

### Look record

Extends what exists and adds only what is missing.

| Part | Fields | Reused from |
|---|---|---|
| Garment | category, layer, type, name, color, material, fit, silhouette, details, why | `garmentDraftSchema` (`src/engine/outfit-types.ts`) |
| Garment tags | climates, formality range, rain/wind/cold/sun protection | `garmentOptionSchema` (`src/knowledge/schema.ts`) |
| Garment, new | pattern, coverage | — |
| Look | id, version, title, garment ids, occasions, climates, formality, seasons, aesthetic, clothing presentation (women's, menswear or either) | Occasion kinds and aesthetics from the engine |
| **Styling idea, new** | the color idea, the proportion idea, the one detail that makes it, and why it works | This is what the failed list lacked |
| Alternatives, new | swaps that keep the idea, each with its reason | — |
| Provenance | source type, author, sources read, observation date, region, kind of evidence, rights | Source kinds from the knowledge schema |
| Approval | status, editor's name, date | `editorialStatus` in the knowledge schema |
| Photo | reference, hash, model, "synthetic" label | The app owns the file |

Observed facts, Aura's judgment and what a person did stay in three separate places.
A look never claims to be popular or typical of a city.

### Retrieval

1. **Filter.** Remove any look that breaks weather, occasion formality, a stated
   exclusion, coverage or clothing presentation. A swap may rescue a look only if the
   swapped version passes too.
2. **Rank.** Stated preferences first, then a learned leaning, then context fit. Age
   and city never add points.
3. **Vary.** No two references with the same styling idea, or the same lower-half shape
   and color idea.
4. **Return** ids, the reason each was chosen, and what was filtered out.

Fewer than three references means the ordinary Stylist path, recorded as a fallback.
Ages 15–18 always take the ordinary path. References reach Gemini as marked data, never
as instructions (the rule `renderEvidenceAsData` already applies here).

**A limit to plan for.** Three kinds of occasion, three climates and two
presentations make 18 situations. For 24 looks to give each situation six choices, each
look has to suit 4.5 of them on average. One exclusion, such as no wool, cuts that
further. So six is a target, three is the floor, and hot days fall back at first.

### Picking a look

- The picked look becomes a stated choice for that request: above learned taste and
  Aura's guesses, below weather, exclusions and coverage.
- If it conflicts with something the person said, Aura keeps their rule, swaps the
  piece and says so on screen.
- The page opens from Stylist and has its own address. It does not add a navigation
  tab: there are already six, or seven when signed in.
- Likes and rejections stay on the device. Saving to Boards needs sign-in today, so a
  guest's saved looks stay on the device too.

## Phases and gates

Each phase is its own small pull request. Phases 2 to 5 involve the app repo, under its
own rules.

### Phase 1: 24 approved looks, in words

- **Build:** the look record and its checks, about 36 drafts so the editor can reject a
  third, a review sheet, retrieval with test cases, and a preview page without photos.
- **Baseline set:** 12 pilot requests across Seattle, New York and Los Angeles, using
  existing fixtures where they fit.
- **Gate:** 24 looks approved by a named person; every pilot request returns at least
  three references; no filter broken in the full test matrix; no two looks with the same
  styling idea.
- **Cost:** $0.

### Phase 2: does it help?

Run in the app's existing test lab, in words only, with pass marks written first.

| Version | What Gemini receives |
|---|---|
| Baseline | PR 185's prompt |
| Whole looks | The same, plus 2–3 full references |
| **Styling ideas** | The same, plus only the color idea, proportion idea and reason from each reference |

Screen all three on 12 made-up people, two looks each. Take the better catalog version
to a final against the baseline on 25 new people, three looks each: 222 looks in all.

**Gate, on the final:**

- no hard rule broken;
- preferred to the baseline for at least 18 of 25 people, with each of two blind readers;
- no more sameness than the lab allows: the commonest lower-half shape in at most 40% of
  looks on average and 60% in any one setting;
- no look copies all four main pieces of a reference.

**If it fails:** the catalog stays a place to browse and pick from, and Gemini's ordinary
path does not change. That is a real result, not a reason to tune until it passes.

The readers are AI models reading words. They screen; they do not approve a release. In
the owner's own photo picks so far, the version those readers strongly preferred won 4 of
10, against 3 for today's and 3 for a web search.

### Phase 3: photos and the Inspiration page

- About three candidates for each approved look (72 photos). A person keeps the best one.
- Every photo is checked against its garments. **Known risk:** the lab notes that many
  trousers look slim or straight in the photo whatever the words say. A photo that shows a
  different garment is rejected.
- Browse, filter, details, swaps, like, reject, save and pick. Previews only, behind a
  flag.
- **Gate:** all 24 looks have an accurate, approved, labeled photo; browsing makes no AI
  calls; it works at phone width, with a keyboard and signed out.

### Phase 4: grounded recommendations

Only if Phase 2 passes. The picked-look path can ship without it.

- Connect references to the Stylist behind a flag, with ids kept from retrieval to the
  finished look.
- Grow the catalog toward 60–80 looks where the pilot requests came up short, up to the
  brief's total of 120 candidate photos.
- **Gate:** no hard-rule break in 300 generated looks; the ordinary path takes over when
  the catalog is missing or damaged; no added model call; retrieval under 10 ms on the
  app's server (a target, not yet measured).

Zero breaks in 300 looks still only rules out a true rate above about 1%.

### Phase 5: people test

Thirty consenting adults, one vote each between two unlabeled looks for the same
situation, in random order. Words are judged before photos, so a good photo cannot hide
weak styling. Human-curated looks get a separate question, so they don't split the main
vote.

| Votes for the catalog, of 30 | Meaning |
|---|---|
| 20 or more | Continue. By luck alone this happens about 5% of the time |
| 18–19 | Inconclusive |
| 17 or fewer | Stop and study the reasons |

- **Why not 60%.** 18 of 30 happens 18% of the time when people have no preference at all.
- **What 30 can miss.** If people truly prefer the catalog 65% of the time, 30 people
  reach 20 votes only about half the time.
- **Before a wide release,** repeat with 60 new people. 37 of 60 is the equivalent bar.
- Ties and non-answers are reported and do not count as votes for the catalog.
- "At least 80% find one wearable outfit" stays as the brief has it.

## Cost

Each line needs the owner's approval before it runs.

| Item | Amount | Estimate |
|---|---|---|
| Phase 1 | No paid calls | $0 |
| Phase 2 | 222 looks in words | About $1.90, or $3.80 after December 31 |
| Phase 3 | 72 photos | About $4.80 |
| Phase 4 | Up to 48 more photos | About $3.20 |
| Phase 4 | 300 looks in words | About $2.60, or $5.20 after December 31 |
| Phase 5 | Up to 30 photos for the test | About $2.00 |
| **AI total** | | **About $14.50–$19, inside the $10–20 target** |
| Phase 5 | 30 people, 10 minutes, $12 an hour plus a 42.8% fee | About $86 |
| Later | 60 people | About $171 |

- **Looks:** $0.0086 each, from the lab's last final ($2.58 for 300). The app's docs say
  the introductory text price ends December 31, 2026 and then roughly doubles.
- **Photos:** $0.067 each at 1K, from a search summary of Google's pricing page. The lab
  used $0.056. A half-price batch rate may apply. **Not confirmed:** the pricing page can't
  be opened from this environment, so check it before the first paid run.
- **Little room for retries.** At the high end, 15 extra photos would pass $20.

## Measuring

The app's existing anonymous analytics allow fixed ids, true/false values and small
counts only. That fits: `inspiration_opened`, `inspiration_filtered`,
`inspiration_picked`, `inspiration_feedback` and, on the existing `look_shown` event,
whether the look was grounded, picked or a fallback. Reference ids, failed checks,
latency and cost go to internal evaluation records. Test and panel sessions carry a
marker so they never mix with customers.

## Turning it off

- **Page and grounding have separate flags.** Either can be turned off alone.
- **A bad look** is retired in a new release. The app can also return to the previous
  pinned version.
- **No catalog** means the ordinary Stylist path, which stays complete throughout.
- **Nothing to undo in a database.** This plan adds no tables.

## Risks

| Risk | Response |
|---|---|
| Curated looks still read as generic | Phase 2 tests exactly this before the photo budget is spent |
| Everyone gets the same few looks | The sameness limit, and variety inside retrieval |
| Photos don't match the words | A person checks each one; three candidates per look |
| The baseline changes mid-test | Pin PR 185's commit for the test |
| Overlap with PR 14 | Phase 1 doesn't touch the engine files it changes. Linking likes to garment families waits for it |

## Decisions for the owner

| # | Decision | Recommendation |
|---|---|---|
| 1 | Who approves the looks? | You, for the first 24. The approver must be a person. A working stylist would be stronger evidence |
| 2 | Test before paying for photos? | Yes |
| 3 | What does it have to beat? | PR 185's prompt |
| 4 | May Phases 2–4 change the app repo? | Yes, as separate pull requests there. This repo's rules need your explicit approval |
| 5 | If the test fails, keep the Inspiration page? | Yes. Browsing and picking don't depend on it |

Only the first is needed to start Phase 1.
