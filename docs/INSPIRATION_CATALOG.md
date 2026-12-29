# Inspiration catalog

- **Status:** Phase 1 of [`INSPIRATION_CATALOG_PLAN.md`](INSPIRATION_CATALOG_PLAN.md),
  built December 25, 2026. **Every look is a draft. None is approved.** Nothing in the
  engine, the API or the consumer app reads the catalog yet.
- **Labels:** what follows is **Verified** in this repo unless marked **Planned** or
  **Assumption**.

The catalog holds complete outfits that Aura wrote, each built on one **styling idea**: a
color idea, a proportion idea, the detail that makes it, and why it works. It is meant for
two uses, both **Planned**: people browse and pick from it (Phase 2), and Gemini gets a few
looks as references (Phase 4, only if Phase 3's test passes).

It holds 114 draft looks from 40 ideas, so a stylist can reject a third and still leave
60–80 looks.

## Commands

No keys, network or model calls.

| Command | What it does |
|---|---|
| `npm run catalog:status` | Checks every look. Reports approvals, coverage of the 18 situations, the 12 pilot requests and the Phase 1 gate. Exits 1 on a content problem; an unmet gate is only reported |
| `npm run catalog:review` | Writes the stylist's sheet and the preview page to `baselines/local/catalog/` (git-ignored) |
| `npm run catalog:import -- --file SHEET.csv --reviewer stylist-1` | Records the stylist's decisions under a code. One bad row refuses the whole sheet |

## Who owns what

| Component | Owns | Leaves to others |
|---|---|---|
| `knowledge/catalog/` | The looks, their garments and reasons, the review decisions | Photos, trends, anything about a person |
| `src/catalog/schema.ts`, `store.ts` | The record, content checks, whether a look is approved | Climates and formality of a garment the knowledge vocabulary already has |
| `src/catalog/retrieve.ts` | Which looks suit a request, in what order | Weather, formality, clothing limits, keeping covered, outfit rules and a stated gender: the engine's `garmentConflicts`, `exclusionsOf`, `outfitIssues`, `statesWoman` and `statesMan` |
| `src/catalog/colors.ts` | The shades of a color: "no blue" covers navy | What "no wool" or "no heels" covers: the engine's `src/engine/exclusions.ts` |
| `src/catalog/situations.ts` | Checking that a look suits what it claims, by running the real filter | — |
| `src/catalog/review.ts`, `preview.ts` | The sheet and the page a reviewer reads | The decision |
| The app | The Inspiration page, photos, the Gemini request (**Planned**) | A second copy of these rules |

`src/catalog/` imports from `src/engine/` and `src/knowledge/`. Nothing imports it back.

**Where it could have overlapped, and doesn't:**

- **Garment vocabulary.** A garment whose type is in the knowledge vocabulary carries no
  tags of its own; the check refuses them. Only types the vocabulary lacks bring tags. When
  the vocabulary gains a type the catalog had tagged, `catalog:status` fails until those tags
  go. If the shared material, fit, sleeve or hem differs, the looks that use the garment go
  back to draft.
- **Weather and formality.** No look states its climates or formality. They are worked out
  from its garments by the filter. The plan had them as fields; they could have drifted.
- **Approval.** No look carries its own status. See [Review](#review).

**One deliberate difference.** Avoided colors are stricter here than in the engine:
avoiding blue also removes navy.

## The record

| Record | Fields |
|---|---|
| Garment | type, silhouette, pattern; tags only for a new type; sleeve or hem only where the knowledge vocabulary gives none (new types, and the sleeves of layers) |
| Piece | garment, color, why it is there |
| Look | title, clothing range (women's, menswear or either), settings (work, everyday, social), what it does differently, pieces, alternatives |
| Alternative | the weather it is for (rain, cold or mild), the reason, the garments that change |
| Styling idea | theme, aesthetic, color idea and kind, proportion idea, detail, why it works, cited principles |
| Catalog | author, source type and rights, once for the whole catalog: all looks are original |

The checks refuse:

- two looks from one idea that differ in fewer than two main pieces;
- a reason that is only praise, or that claims popularity, a trend, a city or an age;
- a setting or alternative the filter says the look doesn't suit.

## Retrieval

`retrieve(request, catalog, knowledge, { asOf })` takes the engine's request plus one
optional field, `presentation`. Clothing limits are the engine's `preferences.avoidedItems`,
and what a person keeps covered is its `preferences.keepCovered`. Either can be said in the
occasion ("dinner, no leather", "keep my arms covered").

1. **Filter.** A look goes if it breaks the weather, occasion, avoided colors, exclusions,
   what the person keeps covered, or clothing range. It also goes if its *text* names something excluded: a look
   with no heels in it must not talk about its heels. An alternative can rescue a look only
   on the kind of day it was written for, and only if the changed outfit passes everything.
2. **Rank.** Stated preferences, then learned taste, then fit to the day. Ties are settled
   by the request itself, so the same request always gets the same answer. Age and city
   change nothing.
3. **Vary.** One look per idea, and no repeat of a lower-half shape with the same kind of
   color idea.

It returns up to 8 references with ids, content hashes and reasons, plus what was dropped
and why. It gives a **fallback** with no references when:

| Reason | When |
|---|---|
| `may_be_under_18` | The stated age range may include under-18s |
| `occasion_not_covered` | Formal events, sport, or an occasion it can't read. `SETTING_OF` lists every engine occasion kind, so a new kind fails the type check until it is placed |
| `too_few_references` | Fewer than 3 ideas fit |

- **Approved looks only,** unless the caller asks for drafts. Today a normal call therefore
  always falls back.
- **No gendered default.** With no stated expression, or a non-binary one, only looks
  marked "either" are used, unless the request names a range.
- **Limits are not allergy advice.** The engine reads garment names and fabrics, not care
  labels ([`STYLE_DIRECTIONS.md`](STYLE_DIRECTIONS.md)). One it doesn't know is matched word
  for word and reported in `exclusionsReadLiterally`.
- **Keeping covered is the engine's rule** (`src/engine/coverage.ts`): long sleeves on the
  top or dress itself, and full length for legs. Tights don't count. Below 5°C the catalog
  also wants warm legs, and there tights or tall boots do count. Hair can't be covered yet
  (BUG-20261229-36e2).
- **A color among the limits** is treated as an avoided color, shades included.

## Review

1. Run `catalog:review`. The stylist fills in two columns: approve, edit or reject, and a
   reason for edit or reject.
2. Run `catalog:import` with a reviewer code. The sheet must be CSV, separated by commas,
   semicolons or tabs. Decisions go to
   `knowledge/catalog/decisions.json`.

**This repository is public,** so it holds each decision, its date and a code such as
`stylist-1`. It never holds the stylist's name or comments: the check refuses both. The
owner keeps the completed sheet, and who each code is, somewhere private. The sheet is the
only copy of the reasons, so never commit it.

A decision covers exactly what the reviewer read: the look, its idea, its garments and its
weather alternatives. If any of them changes, the look goes back to draft. The engine's tags
(climates, formality, weather protection) are not part of that, because the reviewer never
sees them: a routine knowledge release must not void every approval. Approval needs
a real person the owner can name. A model must not fill in the sheet.

The preview page draws flat diagrams of color and shape. They are not photos, and small
differences in cut don't show.

## What was measured

| Check | Result, December 28, 2026, drafts included |
|---|---|
| Filter matrix: 9 occasions, 8 kinds of weather, 3 ranges, 6 limits | 1,296 requests, no rule broken. The test's assertions don't use the filter's code |
| Pilot requests | 12 of 12 get references, from 8 ideas each |
| A stylist rejecting a random third (one-off script, 337 runs) | All 12 requests still served in every run. A real reviewer won't reject at random |
| Phase 1 gate | **Not met.** It counts approved looks, and there are none |
| Practice review of the first 102 looks (made-up decisions in a throwaway copy, never committed) | 97 decisions recorded from commas, semicolons, tabs and Windows text. 4,000 random requests returned only approved looks and broke no rule tested |

**The gate can pass with a gap.** Its 12 requests don't cover every case, so after a real
review also check these two:
- **Women's office days with rain or snow at 4°C or below.** In the practice review the gate
  was met with 70 approvals, but these fell back, because only 4 draft ideas covered them. The
  looks added later raise that to at least 6. A request needs 3.
- **"No leather", "no wool" and "vegan".** With all drafts counted, each gets at least 5
  references for office, casual and dinner requests, women's and menswear, dry at 2°C and 16°C
  and in rain at 3°C and 10°C (a test checks this). With a random third of the looks rejected,
  15 of 116 runs left at least one such request without references, mostly in menswear.

These limits depend on 12 looks from 6 ideas, added December 28. Before them, "no leather" and
"vegan" always fell back on dry days. The other 102 looks nearly all have leather shoes. The 12
use canvas, rubber and vegan leather shoes, cotton knits and padded cotton coats. **Someone who
also rules out faux leather still falls back in most cases.**

## Not built

- **The release bundle for the app** (Phase 2). Nothing is approved to release.
- **Passing references to a model** (Phase 3). When it is built they go in as marked data,
  like `renderEvidenceAsData`.
- **Hot days, formal events and sport.** Few or no looks; requests fall back.
- **Necklines** as something a person can ask to cover.
- **Colors sent as codes.** The app stores colors as hex codes. Like the engine, retrieval matches
  names, so an avoided `#000000` is ignored (BUG-20261228-3975, open). Fix it before the app uses this.
