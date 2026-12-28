# Aura fashion intelligence and learning plan

**Product proposal · December 27, 2026 · Engineering handoff**

The consumer repository maintains the shared plan. Keep the service copy aligned when the product decisions or the example contract change.

**Build the first improvement in the app. Build the shared fashion knowledge in the service alongside it.** The app can fix what it offers, how it orders the choices and how it responds to one correction today. The service can prepare reviewed ideas offline. The first connection between them can be a small, versioned file. Neither team needs to wait for a live API.

| Give this entire prompt to | Immediate deliverable |
| --- | --- |
| [Aura-Service-Agent.md](Aura-Service-Agent.md) in `sshodhan/aura-pipeline-service` | A weekly research queue, review and expiry checks, an offline export and a synthetic test of collective learning. |
| `Aura-Device-Agent.md` in [sshodhan/v0-aura-stylist-agent](https://github.com/sshodhan/v0-aura-stylist-agent) | Better catalog coverage and ordering, a common styling brief, reversible garment feedback and an optional reader for the export. |

Both repositories keep the plan and their own prompt in `docs/plans/fashion-intelligence/`. Each prompt stands alone and includes the same synthetic contract test. The agents can run in parallel. This document proposes product behavior. It does not enable collection, change production ranking or authorize spend.

## What someone should experience

Imagine a first visit. “I'm going to dinner in Seattle. I'll walk 20 minutes. I want my plum knit and dark jeans.” Assume rain at dinner time. Aura already has enough for a useful answer.

| Look | What the person sees | What Aura is testing |
| --- | --- | --- |
| 1. Best prediction | The plum knit, their jeans, flat boots with grip and a short raincoat. The hem stays off wet pavement. | Would they wear the whole outfit as shown? |
| 2. Alternative | Same knit, jeans and boots, with a longer belted raincoat. | Do they prefer a different outerwear proportion? |
| 3. Discovery | Keep the essentials. Try the sculptural bag from a reference they shared, if available and practical. | Is that one new detail worth keeping? |

Offer a distinct, practical alternative if no current idea is supported. Never describe it as trending. Avoid duplicates and respect existing shortage handling. Ask at most one skippable question after the looks, and only when the answer changes the clothes. “Will you carry a laptop?” is useful if the bag options differ. If the person has already tapped the shoes to correct them, use that information and skip the question.

**What one correction teaches.** The wearer switches the boots to waterproof sneakers and says “for the walk.” Keep the rest, recheck the hem and offer Undo. If they accept, Aura learned that this revision worked for this outing. It still does not know whether they dislike boots. A later “I wore it” confirms the revised outfit. Repeated comparable choices can improve the next walking recommendation on that device. With separate consent, enough independent examples could justify testing a different default for another first-time wearer.

## What exists and what is missing

The following references describe specific revisions. Recheck the implementation on the branch being changed.

| Area | Reference behavior | Next step |
| --- | --- | --- |
| [Personal Stylist and Today](https://github.com/sshodhan/v0-aura-stylist-agent/blob/07f616ce2d4209a137947c37ecefc1677a3dfeba/docs/reference/PERSONALIZATION.md) | Personal Stylist at `/` uses Gemini. Today at `/v2` selects written, drawable outfits locally. The reference has 83 templates and 60 plan definitions. | Share facts and priorities. Keep the two rendering and generation paths. |
| [App decisions](https://github.com/sshodhan/v0-aura-stylist-agent/blob/07f616ce2d4209a137947c37ecefc1677a3dfeba/components/v2/useAura.ts) | Users can edit, undo and pass on outfits. A pass demotes that look across plans. Its stated reason steers the current plan. | Record an explicit outcome against the exact version shown. Keep existing feedback, research and reporting channels separate. |
| [Fashion knowledge](https://github.com/sshodhan/aura-pipeline-service/blob/c9f1d5205fd8e603eb4a175311309289c9750fee/docs/FASHION_KNOWLEDGE.md) | The service already has a versioned store, regional queries, review clocks and source checks. At the reference revision six contemporary observations were provisional and there were no regional records. | Add a repeatable research and review process. Allow zero approved ideas. |
| [Service taste work](https://github.com/sshodhan/aura-pipeline-service/blob/c9f1d5205fd8e603eb4a175311309289c9750fee/docs/TASTE_LOOP_SERVICE_PLAN.md) | S1–S4 cover a draft taste contract, engine use, grounding checks and an offline report. S5–S7 describe future endpoints, feedback and learning. | Keep the API and migration dormant. Test the smallest offline exchange first. |

An earlier diagnostic at app revision `c7a7e989` explains the order of work. In **2,458 of 12,096** single-vibe scenarios there was no qualifying match. In **954** there was one lower down. Those need different fixes. In 60 Office comparisons Bold left all three looks unchanged. Game Day accounted for 36 of the 84 no-vibe cases with fewer than three qualifying outfits. The grid weighted scenarios equally. It measured availability and ordering, never customer satisfaction. The device prompt specifies the replay.

## Which context is worth asking for?

Start with what changes the decision most. Setup stays optional. Keep source, scope, date and confidence for each fact. The wearer can correct a guess.

| Priority | Signal and how to obtain it | How to use it |
| --- | --- | --- |
| First | A plan, venue, role, invitation detail, dress code, walking, standing, time and forecast for those hours | Rule out impractical choices. A wedding guest in cocktail attire and a person meeting friends for cocktails need different outfits. |
| First | An owned piece, explicit fit and comfort, coverage, palette, favorite and avoided items | Lock what the person asked to wear. Constrain additions. Use the selected model shape for depiction separately from taste. |
| Next | One outfit they actually wore, an explicit swap or a reason they returned an item | Reuse evidence about the relevant garment and situation. A wrong size tells us very little about aesthetic preference. |
| Optional | A reference image, two contrasting looks, a style creator or a mood the wearer describes through music or film | Find one detail to try. A saved inspiration is weaker evidence than choosing it for an outing. |
| Later | A selected event, reservation, weather window or user-selected wardrobe item from an optional integration | Ask only for the needed context. Do not import an entire calendar, mailbox, photo library or listening history. |

The useful lesson from music recommendations is to learn which choices repeat in which situations and leave room for discovery. Someone can enjoy a performer's style and still want a quiet outfit. Start with a voluntary reference. A Spotify integration has no role in the initial release.

**Conflict handling.** Keep safety, coverage and weather first, preserve requested wardrobe anchors where feasible, then enforce exclusions on additions, the specific adjustment, the plan, stated preferences and finally learned or editorial suggestions. Distinguish a mandatory host rule from a loose convention. Flag an impossible combination and ask what can change. A location, popular trend or cohort never overrides the wearer.

## One knowledge base across cities, ages and occasions

Compose a recommendation from reusable facts. Keep the occasion and garment logic stable while the evidence about a particular place or season changes.

| Layer | Example | Owner and refresh |
| --- | --- | --- |
| Garment and combination | Cut, material, length, layering, weather resistance, movement, formality, substitutes and conflicts | Service owns shared terminology and principles. App owns drawable IDs, supported colors and combinations. Check on catalog changes. |
| Event and activity | Wedding guest, cocktail dress code, outdoor ceremony, indoor reception, walk between venues | Service curates general guidance. App applies the wearer's actual constraints for that outing. |
| Place and time | Seattle evening rain, New York theater walk, LA outdoor market | App uses the selected place and plan hours. Service curates only supported local observations. |
| Age and safety | Distinct teen eligibility and adult comparisons for the same plan | App enforces safeguards. Evaluate across the six bands and an unknown control. Never infer fit, mobility, taste or budget from age. |
| Contemporary ideas | A particular cut, styling detail or proportion with dated evidence and limits | Service reviews weekly, publishes a bounded validity window and keeps the previous release available. |
| Acceptability | Which version was chosen, changed or confirmed worn | Device learns privately. A separate future service process can evaluate consented group outcomes. |

Treat [the cocktail-attire article](https://www.cosmopolitan.com/style-beauty/fashion/a39726192/cocktail-attire-for-women/) as a lead for an editor. Extract a narrow, attributable principle only after checking the source. Store its scope, example, exception, date and review status. A dress-code guide cannot establish what a particular age group in Seattle wore. Keep observation, retail availability, search interest, forecasts and actual wear distinct.

**Example of a proposed knowledge record.** This is an editorial hypothesis for testing, with no approval or source claims.

| Field | Example |
| --- | --- |
| Applies when | A wedding guest confirms cocktail attire, a lawn ceremony and an indoor reception. |
| Practical issue | A narrow heel can sink into the lawn. |
| Styling choice | Try a dressy flat or a broad heel compatible with the outfit. A no-heels request removes the second option. |
| What changes the answer | A paved venue removes the lawn concern. Rain prompts a grip check. A new city or adult age band alone changes neither. |
| What the editor needs | An attributable source, the host's actual guidance where available, a review date and compatible garment IDs. Keep private invitations on the device. |
| How to test it | Hold the outfit fixed and vary the shoe. Compare unchanged acceptance, shoe edits and confirmed wear for outdoor ceremonies. |

### Weekly operating rhythm

1. **Find the gaps.** Review unsupported plans, eligible options that lost, repeated corrections, expiring evidence and disputed guidance. Prioritize an infeasible first look ahead of a new trend.
2. **Research once.** Deduplicate permitted sources. Record provenance, rights, setting, garment change, alternatives, counterexamples and confidence. Start with Seattle, New York and Los Angeles plus a global fallback. Add another city when its coverage gaps justify research.
3. **Review.** A stylist checks sources, corroboration and real combinations. Automation can propose and flag. A human approves time-sensitive or regional guidance. Keep the store's 365/180/90-day routine reviews for durable, regional and contemporary records separate from validity. Expired claims leave selection even on an offline device.
4. **Release and verify.** Compile reviewed, applicable traits into a versioned `guidance-1` file. Compare against the previous release, run the same fixtures in both repositories, then pin it through an app change. Report unsupported mappings. Disable a faulty release or restore a still-valid pin. A weekly service run reaches devices only after an app update in this phase. Short validity windows limit stale content. An urgent withdrawal may require an app update.
5. **Measure.** Compare the same baseline with improved catalog, improved ordering, personal learning and one Discovery cue separately. Keep or retire each change based on outcomes and hard constraints. Consider remote distribution only when release lag is measurable.

## Where the three learning loops live

### 1. Personal taste on the device

Keep a small reversible decision history, separate from declared preferences. Use opaque set, look, revision and event IDs. Record position, displayed alternatives, the committed change, reason, scope and outcome. Rebuild the inferred profile after Undo or deletion. Keep a new guest's history isolated. The proposed preview requires opt-in for durable history. It has a 200-event limit, a retention window and a visible reset. Teen and unconfirmed adult sessions remain outside experimental persistence and sharing.

| Observed decision | Valid interpretation | Do not infer |
| --- | --- | --- |
| Look 2 chosen over Look 1 | One alternative won in that set | Every piece in Look 1 was disliked |
| Shoe hotspot opened, then closed | No committed change | Dislike, preference or wear |
| Shoe swap committed, then hem automatically adjusted | Attribute the requested shoe change only | A preference for shorter trousers |
| Top changed to plum for tonight | Use plum in this revision | A permanent favorite or dislike of the old color |
| Would wear, then wore with different shoes | Positive intent for the first version, modified wear for the second | Confirmed wear of the original |
| Saved, shared, skipped or canceled | Intent, missing evidence or changed circumstances | Actual wear or a rejection |
| Undo or reset | Reverse the associated learning | A new negative example |

### 2. Collective learning in the service, later

Use a separate, optional adult contribution choice. Service delivery and private learning work without it. Use a purpose-limited versioned event contract with explicit retention, withdrawal, authenticated pseudonymous subjects and deletion through derived outputs. No raw text, photos, exact locations, personal identifiers or demographic profiles.

Begin with comparable garment choices, activity and conditions. Limit each contributor's influence. Suppress small groups and weight thin data toward the broader activity baseline. Test the contribution of coarse place and any separately justified age grouping independently on new wearers. No city-specific result is better than an invented one. Account for how often each option was shown and in what position. Keep a held-out group. Release a new default only if it helps that group without weakening a hard requirement.

### 3. Stylists and creators in the editorial system

Invite stylists and enthusiasts to submit a versioned complete look, substitutions, rationale and limits. Obtain rights, attribution and moderation before publication. The app maps it to real garments and records whether the concept survived an edit. The service evaluates eligible exposures, follow-up response, unchanged wear, edited wear and returns separately. Use comparable opportunities, independent wearers and confidence bounds before expanding distribution. A shoe correction can preserve credit for the jacket idea while removing credit for the full outfit. Start with attribution and more tested opportunities. Defer cash rewards until manipulation and low response can be measured.

## The contracts that keep the work independent

| Data | Owner | Boundary |
| --- | --- | --- |
| Shared styling brief | App | Local normalized facts for both experiences. Each adapter receives only what its current permissions support. |
| Decision history | Device | Local and reversible. No upload to the feedback inbox, reviewer rounds or analytics. |
| `taste-1` | App schema, service mirror | Optional compact learned traits. The current mirror covers garment families and silhouettes. Keep raw colors, context and decisions out. Reconcile the app draft and mirror before freezing. |
| `guidance-1` | Service schema, app reader | Proposed offline file of approved, dated traits. Both prompts contain the same positive and negative tests. It cannot carry user data. |
| Future contribution protocol | Service and app jointly | The proposed `feedback-2` omits exposure, wear, revisions, swaps and context. Define and review a new version before transmitting those outcomes. Existing routes remain untouched. |

## Delivery order and release criteria

| Priority | Investment | Evidence to move forward |
| --- | --- | --- |
| P0 | Expand catalog coverage and fix preference ordering | Replay the same grid, distinguish missing vs buried choices and inspect visible differences. No new safety or exclusion violations. |
| P0 | Establish one brief and the three roles across both experiences | Same requirements survive each path. No forced setup, extra paid calls, partner change or loss of saved and edited looks. |
| P1 | Refresh trends and local guidance | Weekly dry run, review ownership, compatible pinned file, stale-file test and rollback. |
| P1 | Learn from garment edits and rejection reasons | One correction changes the right piece. Undo and reset reverse learning. Optional wear follow-up credits the correct version. |
| P2 | Improve cold starts using consented decisions | Suppression, deletion and bias controls pass. A held-out test beats the activity baseline. |
| P2 | Expand reviewed creator contributions | Measured improvement in wear decisions with comparable exposure and enough independent responses. |

### What counts as a win

- **Primary — “Would you wear this first outfit as shown?”** First-time wearers answering Yes before editing Look 1 divided by those answering Yes or No. Choosing another look is a separate outcome.
- **Secondary — “Would you wear it now?”** Yes on the first revision divided by answered first revisions among people who initially said No and made exactly one correction. A single committed swap or answer counts once, including any automatic repairs.
- **Reality check — “What did you actually wear?”** Show unchanged, changed, did not wear, canceled and missing responses separately. Report exposure, response and correction-attempt rates alongside each ratio. Empty denominators mean insufficient evidence.
- **Guardrails.** Review rule violations, meaningful differences, image fidelity, time to a usable outfit, response latency and cost per accepted outfit. A hard violation blocks the affected case. More clicks or higher tag coverage alone cannot establish success.

Start a proposed discovery study with four adults in each of two bands, 18–25 and 25–35, in each of three cities, for 24 people. Count each person once. Hold plan, conditions and wearer constant. Randomize which version is seen first, record the first answer before showing a comparison, and allow either or neither. Repeat across 36–45, 46–55 and 56+ before generalizing. Keep 15–18 in a separately safeguarded study. A small pilot identifies mistakes. Estimate the sample needed for a credible improvement from its response rates before rollout.

### What it could cost

Illustrative monthly budget for a four-week pilot with 100 documents per week. The rates below are hypothetical. Replace them with actual invoices and measured review time before committing a budget. A fixture-only run needs no paid model calls.

| Incremental item | Assumption | Monthly cost |
| --- | --- | ---: |
| Research input | 400 × 8,000 tokens at $1.50 per million | $4.80 |
| Structured output | 400 × 1,000 tokens at $7.50 per million | $3.00 |
| Search | 500 searches at $5 per 1,000 | $2.50 |
| Jobs | 120 minutes at $0.006 per minute | $0.72 |
| **Automation** | **Separate from styling and images** | **$11.02** |
| Human review | 6 hours at $60 per hour | $360.00 |
| **Illustrative total** | **Before licensing, new storage, engineering, recruitment or creator fees** | **$371.02** |

Review time dominates this scenario. Track hours, cost per approved idea, coverage gained and extra accepted first looks. The offline design adds zero research calls per recommendation. Existing model and photo costs remain separate. Measure actual usage for a month before setting a recurring budget or sizing an online service.
