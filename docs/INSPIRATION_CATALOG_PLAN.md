# Inspiration catalog: revised plan

- **Status:** Phase 1 approved and built as drafts, December 25, 2026; its gate waits for
  the stylist. See [`INSPIRATION_CATALOG.md`](INSPIRATION_CATALOG.md). Phases 2–5 are
  not built.
  The owner has decided the five points under
  [Decided by the owner](#decided-by-the-owner).
- **Source:** the owner's brief of the same day. This revises its order, gates and
  scope after checking both repositories.
- **Checked against:** this repo at `201c814`; the app
  (`sshodhan/v0-aura-stylist-agent`) at `18386df`, plus its open pull requests 185
  and 186 and its test branch `claude/recommendation-lab`.
- **Labels:** **Verified**, **Planned** and **Assumption**, as in the other docs here.

## Summary

Launch an Inspiration page with 60–80 looks, built from 24 styling ideas. A working
stylist approves every look in words before anyone pays for its photo. Photos and the
page come straight after that approval.

Connecting the catalog to every recommendation is a separate step. It has to win a blind
test first, because the app has already tried giving Gemini whole outfits from a written
list, and that missed its bar (next section).

**What this order risks.** About $8 of photos is spent before we know whether the catalog
improves recommendations. If it doesn't, the page still has the photos.

## What the review found

| Finding (Verified) | What it changes |
|---|---|
| **Whole outfits were tried and dropped on December 23.** Of 25 people, the stylist reader preferred the outfit-list version to the live prompt for 12, then 14 after corrections. The bar was 18. The note says a written outfit "reads as finished but generic". Handing Gemini only a color idea and a lower-half shape then passed on 25 new people, 21 and 20 of 25. | Connecting the catalog to every recommendation needs its own test. Test *what* Gemini receives, not only whether it receives something. |
| That list was one line per outfit: garments and colors, with no reasoning. Its commit is co-authored by an AI model, and I found no record of a fashion editor approving it. | What this catalog can add is human judgment and a reason for every look. Without a person's judgment it repeats the failed test. |
| **The baseline is about to move.** App PR 185 replaces the Stylist prompt with the version that passed. | Compare against PR 185's prompt. Beating today's live prompt would prove little. |
| PR 186 is in the app repo, not this one. It draws 21 pieces and has no dresses, skirts, shorts or accessories. | No dependency, as the brief asks. Its names already use the app's garment families, so a later link is easy. |
| Three garment vocabularies already exist: this repo's garment contract, its 178 tagged garment types, and the app's garment families (mirrored here since PR 14). | Reuse them. Do not add Fashionpedia's as a fourth. |
| Two taste systems are designed: the app's on-device taste plan, and the `taste-1` contract here (PR 14, merged December 24). | Likes and rejections feed that plan. The catalog gets no preference store of its own. |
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
| Photos made, then curated | A stylist approves the words first, then photos are made for approved looks only | No photo is paid for a look that was never going to be used |
| Gemini gets 6–10 full references | Retrieve up to 6–10, then give each of the three looks its own 2–3 | The app makes Look 1 first and Looks 2 and 3 only when asked. This adds no model call |
| Gemini builds three directions in one step | Keep the app's one call per look, each with a role | Same reason; it also keeps the first look fast |
| A person's pick and background references treated alike | Two separate paths, judged separately | A pick is an explicit request. The lab's failure was about outfits nobody asked for |
| 30 people, 60% is a pass, then a larger sample | 60 people, 37 votes is a pass | See [People test](#phase-5-people-test) |
| A quality score on each look | Approved or not, with a checklist | The existing rubric is uncalibrated. A number would look like evidence |
| Fashionpedia as the starting taxonomy | Not used in the first version | It would conflict with the vocabularies above, and its licence page could not be read from this environment |
| Success measured by behavior | Events are defined now; gates use blind review and a panel | No users yet |

Unchanged: 24 ideas grown into 60–80 looks from up to 120 candidate photos, original looks only, no scraped or third-party photos, no new
subscriptions, no vector database, adults only, no fixed rules about age, gender or
city, and nothing in production without the owner's approval.

## Design

```mermaid
flowchart LR
  subgraph S["aura-pipeline-service"]
    D["Draft looks"] --> E["Stylist approves"]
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
| Catalog (`knowledge/catalog/`) | Looks, garments, reasons, rights, approval, versions | Photos, trends, people |
| Retrieval (`src/catalog/`) | Hard filters, ranking, variety, the reference ids | Prompt wording, taste rules |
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
| Look | id, version, idea id, title, garment ids, occasions, climates, formality, seasons, aesthetic, clothing presentation (women's, menswear or either) | Occasion kinds and aesthetics from the engine |
| **Styling idea, new** | the color idea, the proportion idea, the one detail that makes it, and why it works | This is what the failed list lacked |
| Alternatives, new | swaps that keep the idea, each with its reason | — |
| Provenance | source type, author, sources read, observation date, region, kind of evidence, rights | Source kinds from the knowledge schema |
| Approval | status, a reviewer code (never a name, because this repository is public), date | `editorialStatus` in the knowledge schema |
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

**A limit to plan for.** Three kinds of occasion, three climates and two presentations
make 18 situations. For 24 ideas to give each situation six different ones, each idea has
to suit 4.5 of them. That is why an idea's variations should reach new weather, occasions
or presentations, not only new colors. One exclusion, such as no wool, still cuts the
choice. So six is a target, three is the floor, and hot days fall back at first.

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

### Phase 1: 60–80 approved looks, in words

- **Build:** the look record and its checks, about 100 draft looks from about 34 ideas so
  the stylist can reject a third, a review sheet, retrieval with test cases, and a preview
  page without photos.
- **Variations:** two looks from one idea must differ in at least two main pieces. A new
  color alone is not a new look.
- **Stylist review:** approve, edit or reject each look, with a reason. Drafting does not
  wait for the stylist. Nothing counts as approved until they have signed it off.
- **Baseline set:** 12 pilot requests across Seattle, New York and Los Angeles, using
  existing fixtures where they fit.
- **Gate:** 60–80 looks from at least 24 ideas approved by the stylist; every pilot request
  returns references from at least three ideas; no filter broken in the full test matrix.
- **Cost:** no AI cost. The stylist's fee needs a quote and the owner's approval.

**Built December 25, 2026** (12 looks without leather or wool added December 28): 114 draft
looks from 40 ideas, the checks, retrieval, the review sheet and the preview page. Four
changes from the design above:

- Climates and formality are worked out from the garments, not written on each look.
- Rights and author are recorded once for the whole catalog, because every look is original.
- "Keep my arms covered" is the engine's `preferences.keepCovered`, not a catalog field.
- The release bundle moves to Phase 2, when there is something approved to release.

### Phase 2: photos and the Inspiration page

- Up to 120 candidate photos, for approved looks only. That is one each, with 40–60 left to
  redo the ones that come out wrong.
- The stylist checks every photo against its garments. **Known risk:** the lab notes that
  many trousers look slim or straight in the photo whatever the words say. A photo that
  shows a different garment is rejected.
- **Start with 12 photos** and count how many are accurate. If fewer than half are, stop and
  fix the photo instructions before making the rest.
- Browse, filter, details, swaps, like, reject, save and pick, with the picked look carried
  into the Stylist. Previews only, behind a flag.
- **Gate:** 60 looks or more have an accurate, approved, labeled photo; browsing makes no
  AI calls; a picked look breaks no stated requirement; the page works at phone width, with
  a keyboard and signed out. If 120 photos don't reach 60 looks, report it and ask before
  spending more.

### Phase 3: does it help recommendations?

Run in the app's existing test lab, in words only, with pass marks written first. It needs
Phase 1's looks but no photos, so it can run alongside Phase 2.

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

### Phase 4: grounded recommendations

Only if Phase 3 passes. The picked-look path ships in Phase 2 and does not need it.

- Connect references to the Stylist behind a flag, with ids kept from retrieval to the
  finished look.
- **Gate:** no hard-rule break in 300 generated looks; the ordinary path takes over when
  the catalog is missing or damaged; no added model call; retrieval under 10 ms on the
  app's server (a target, not yet measured).

Zero breaks in 300 looks still only rules out a true rate above about 1%.

### Phase 5: people test

Sixty consenting adults across the three pilot cities, one vote each between two unlabeled
looks for the same situation, in random order: the catalog version against PR 185's prompt.
Words are judged before photos, so a good photo cannot hide weak styling. Looks curated by a
person get a separate question, so they don't split the main vote. The stylist who approved
the catalog does not vote or score.

| Votes for the catalog, of 60 | Meaning |
|---|---|
| 37 or more | Pass. By luck alone this happens about 5% of the time |
| 31–36 | Inconclusive |
| 30 or fewer | Stop and study the reasons |

- **What 60 can show.** If people truly prefer the catalog 65% of the time, 60 people reach
  37 votes about 75% of the time. At a true 60%, they reach it about 45% of the time.
- **This replaces** the brief's 30-person pilot and its larger repeat.
- Ties and non-answers are reported and do not count as votes for the catalog.
- "At least 80% find one wearable outfit" stays: 48 of 60.
- A pass does not turn anything on. Going live is the owner's separate decision.

## Cost

Each line needs the owner's approval before it runs.

| Item | Amount | Estimate |
|---|---|---|
| Phase 1 | No AI calls | $0 |
| Phase 2 | Up to 120 photos | About $8.00 |
| Phase 3 | 222 looks in words | About $1.90, or $3.80 after December 31 |
| Phase 4 | 300 looks in words | About $2.60, or $5.20 after December 31 |
| Phase 5 | Up to 30 photos for the test | About $2.00 |
| **AI total** | | **About $14.50–$19, inside the $10–20 target** |
| Phase 5 | 60 people, 10 minutes, $12 an hour plus a 42.8% fee | About $171 |
| Phases 1–2 | Stylist, to approve about 100 drafts and up to 120 photos | **Not estimated. Needs a quote** |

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
| Curated looks still read as generic | The stylist reviews the reason for each look, not only the garments. Phase 3 tests it before any recommendation changes |
| No stylist is found, or the fee is too high | Drafting continues, but no look is approved and no photo is bought. The owner chooses another approver |
| Everyone gets the same few looks | The sameness limit, and variety inside retrieval |
| Photos don't match the words | The stylist checks each one; a 12-photo trial comes first |
| The baseline changes mid-test | Pin PR 185's commit for the test |

## Decided by the owner

December 24, 2026:

| Question | Decision |
|---|---|
| When do photos and the page come? | Right after the looks are approved, without waiting for the blind test |
| How many looks at launch? | 60–80 |
| Who approves them? | A working stylist |
| What must the catalog beat? | PR 185's prompt |
| How big is the people test? | 60 people, 37 votes to pass |

## Still open

| Question | Needed before |
|---|---|
| Which stylist, and at what fee? | Any look is approved, and so before any photo |
| May Phases 2–4 change the app repo, as separate pull requests there? This repo's rules need explicit approval | Phase 2 |
| Approval of each paid run in the cost table | That run |
