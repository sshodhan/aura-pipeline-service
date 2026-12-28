# Collective learning (P2)

**Status:** A design and a simulation on invented people. **No real data is collected**, no
route or table exists, and the engine never imports this code (tested). Building any of it needs
the owner's separate approval.

`npm run simulate:collective` runs it, writes to `baselines/local/collective/`, and exits 1 if a
case comes out wrong.

## Three loops, three owners

| Loop | Owner | What may leave |
|---|---|---|
| Personal taste ("I switch to flat boots on long walks") | The app, on the device | Only `taste-1`, when the person allows it. No history, context, colors or text |
| Collective learning ("most people offered boots for long walks wear them") | The service, later | Reviewed candidates, never a person's events |
| Stylist and creator looks | Editorial review | An accepted look with credit |

The personal loop is already covered by the `taste-1` fixtures and tests: cold, tentative,
confirmed, and stated preferences beating learned ones (`TASTE_PROFILE_CONTRACT.md`). A
contradictory history is the app's to settle before it sends a profile, and the contract
rejects a value that is both liked and passed on.

## What the method does (`src/simulation/collective.ts`)

1. **Only wear counts.** A click, a save or "I would wear it" doesn't. A missing answer isn't a no.
2. **An option is judged by people it was offered to.** Someone who switched to boots chose them,
   so their wear only says that boots are worth testing.
3. **One person, one voice:** their latest answered look in each context.
4. **Same position compared with same position**, and thin contexts lean on the wider activity.
5. **Small groups are hidden:** at least 20 people per option, in each half.
6. **A gain must hold twice**, in one half of people and again in the half kept aside.
7. **Uneven answer rates block a result**, because happy wearers may reply more.
8. **The result is a candidate for a person to review.** What someone states always wins.

All thresholds are uncalibrated.

## What the simulation shows

The ten cases include an empty group, one prolific person, a reversal, clicks only, a position
effect, a new city, and people without consent or under 18. Each gives the expected answer. A
withdrawn person leaves the result exactly as if they had never taken part.

How often a truly better shoe is suggested (200 runs each, about 60% of people answering):

| People shown a look | No true gain | +10 points | +20 points | +30 points |
|---|---|---|---|---|
| 500 | 0% | 3% | 20% | 70% |
| 1,000 | 0% | 9% | 62% | 99% |
| 2,000 | 0% | 25% | 91% | 100% |
| 4,000 | 0% | 59% | 100% | 100% |

**What that means:** the method is careful and slow. One question about one activity needs a
thousand or more people to find a large gain. The planned 24-person study can find mistakes, but
can't choose a default. **What it doesn't mean:** anything about real clothes. The people behave
as the code says, and real ones will differ in ways it doesn't model.

## The event it would need (proposal, not built)

`feedback-2` (`TASTE_LOOP_DESIGN.md` §S6) lacks wear outcomes, exposure, position, swaps and
context. Don't stretch it. A separate `contribution-1` would carry:

| Field | Why |
|---|---|
| `eventId`, opaque `setId`, `lookId` and `revision` | Removes duplicates and credits the right version |
| `kind`: shown, swapped, undone, would wear, wore, didn't wear, canceled | Keeps intent apart from wear |
| `position` and `role` | Separates the look from where it was shown |
| `slot`, `from`, `to` and a closed `reason` | What changed, in `taste-1` values |
| `activity` and `condition` buckets | The fewest that make people comparable |
| `consentVersion` | No consent, no event |

**Never in it:** free text, photos, names, exact places, dates finer than a day, age, gender or
the plan's own words. City would need its own approval and evidence that it helps.

## Consent, privacy and deletion

- **Off by default, adults only, and separate** from using the service or private learning.
  Refusing changes nothing else.
- **Identity comes from a verified token**, never from the event. The service sees a pseudonym.
- **Retention:** 90 days for events, as in S6. Results are recomputed from what remains.
- **Withdrawal** deletes the person's events, then recomputes every unpublished result. A
  published default is recomputed at the next review, and withdrawn if it no longer holds.
- **Small groups stay hidden**, and results are published on a schedule, not on request, so
  that nobody can compare two results to find one person. Hiding alone doesn't rule that out.
- **Pseudonymous data is still personal data.** This needs a privacy review before collection.

## Stylists and creators (`src/simulation/creators.ts`)

A `creator-look-1` submission carries credit, rights, the whole look, the slot that holds the
idea, a rationale, substitutes, limits, an expiry date and a moderation state. Its idea has the
same shape as our own situational guidance, so an editor reviews both in the same way.

- Looks rank by the cautious end of "worn as shown", allowing for position with one
  estimate shared by every look. So each look must be shown in more than one position.
- **Idea credit is separate.** If people change the shoes and keep the jacket, the jacket idea
  gets credit and the whole look doesn't.
- The contributor's known accounts don't count. Unknown ones need abuse controls that this
  doesn't have.
- Payments and publishing tools are left for later.

## Decisions for the owner

1. Whether to collect wear outcomes at all, and the consent text.
2. Which activity and condition buckets to allow, and whether city is ever one.
3. The smallest gain worth changing a default for. It sets how many people are needed.
4. Who reviews candidates and creator looks.
