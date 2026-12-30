# [Unreleased]

The service isn't deployed, so everything below is unreleased. A January 2026
dev deployment of the legacy API ran until 2026-12-12; see
`DEPLOYMENT_GUIDE.md` § Deployment record. Each entry names the guard that
protects it. Newest first.

### Changed: the third look suits the plan

- **The exploration look follows the kind of plan**, as the first look already did. Each plan character lists
  the styles that still suit it as a broader take (BUG-20261229-93ba). The table is Aura's draft, not approved by an editor.
- **Eclectic maximalist** was the third look for 39 of the app's 60 plans at 8°C and 18°C. It is now 9, and never for
  an office day, a meeting or an interview.
- **Off** when the person names a style, or when the weather isn't one the style claims.
- **Guard:** `tests/unit/plan-character.test.ts`, "the third look".

### Fixed: clothes that suit the activity in the cold and the office in the heat

- **Runs and workouts in snow** get rain-proof trail running shoes, not hiking boots, and a sports jacket
  instead of a waxed parka. Hikes keep their boots (BUG-20261229-91ad).
- **Runs** get running tights in the cold, and every workout opens on training clothes instead of
  trail kit. With trousers ruled out, a cold run gets a running skirt or shorts, never a wool skirt.
- **"Marathon", "triathlon" and "parkrun"** are read as exercise. A movie marathon, or watching the
  race, isn't (BUG-20261229-af7a).
- **Hot working days** no longer get sandals, western boots, or a sun hat or cap, unless the person's limits
  leave nothing else. The jacket is now carried outdoors and worn indoors; the advice had it the
  other way round (BUG-20261229-a5e7).
- **Contract:** new optional signal `exercise` (`run`, `hike`, `training`) and a new `workout` value
  for `character`. Sandals at a business plan are an `occasion_mismatch`.
- **Knowledge** (`fashion-2026-12.11`): three workout jackets and a running skirt. Drafts nobody has approved.
- **Guard:** `tests/unit/activity-and-heat.test.ts`.

### Added: nine ready-filled plans on the try-out page

- **One tap fills in the plan and weather** and runs it, keeping the person and tastes in the
  form. "Next" opens the next plan not yet judged on this build
  ([`docs/TRYOUT_PAGE.md`](../docs/TRYOUT_PAGE.md)). The engine is unchanged.
- **Guard:** `tests/unit/tryout.test.ts`.

### Added: what a person keeps covered

- **`preferences.keepCovered`** takes `shoulders`, `arms`, `knees` and `legs`. "Cover my arms", "no
  bare legs" or "nothing sleeveless" in the limits or the plan does the same (BUG-20261228-3da5).
- **The clothes do it, not a layer that comes off:** long sleeves for arms, a hem below the knee
  for knees, trousers or a full-length skirt or dress for legs. Tights don't count.
- **New hard constraint `keep_covered`.** A look that breaks it is reported as `avoided_item`.
- **Knowledge** (`fashion-2026-12.10`): sleeve and hem tags on every base top, bottom and dress,
  and three long-sleeve workout tops for the heat. Drafts nobody has approved.
- **Hair can't be covered yet,** and the response says so.
- **Guard:** `tests/unit/coverage.test.ts`.

### Changed: a skirt or dress can lead, and comes in snow

- **An evening date, an anniversary, a party, a wedding, prom or other eveningwear** opens a
  woman's looks on a skirt or a dress (the owner's decision, 2026-12-29). Every other plan still
  opens without one, and there is still one in at most one look unless she rules out trousers.
- **Snow no longer rules them out.** They come with boots, a warm rain-proof coat and a tip to wear
  tights. Ruling out boots or tights leaves trousers.
- **Nobody else's looks change:** 248 of 248 test requests for men are identical.
- **Guard:** `tests/unit/skirts-and-dresses.test.ts`.

### Added: a skirt or a dress in one of a woman's three looks

- **When the request states a woman,** the second look (or the third, if the second style has
  nothing that suits) is built on a skirt or a dress. Some plans now lead with it (entry above). This is the
  owner's decision (BUG-20261228-26f1); before, men and women got identical looks.
- **Everyone else's looks are unchanged,** including when no gender is stated.
- **What she says wins.** "No dresses" leaves a skirt, "no skirts" leaves a dress, and both leave
  neither. None for exercise or a plan nobody recognized.
- **23 new garment types** (`fashion-2026-12.9`): 20 skirts, dresses and gowns, evening ballet
  flats, a handbag and a clutch. They are drafts nobody has approved.
- **Evening plans:** a gown replaces the jacket and trousers instead of joining them.
- **Guard:** `tests/unit/skirts-and-dresses.test.ts`.

### Changed: the kind of plan now steers the style

- **Unlike plans get unlike first looks.** With a casual lifestyle, 40 of the app's 60 plans led
  with the same field jacket, jeans and work boots; the largest group is now 11 at 8°C and 8 at
  15°C (BUG-20261228-f5d1). A festival leads with bohemian, a class with classic prep, errands
  with sport-luxe, a dinner date with romantic.
- **An evening out is dressed a step up:** a dinner, drinks, a date, a party or the theater aims at
  formality 3 or more, however casual the lifestyle.
- **What the person says still wins:** a stated style, a lifestyle that names a style, a dress
  code, the weather and clothing limits.
- **The table is a draft** (`src/engine/plan-character.ts`). No editor has approved it.
- **Learned taste moves the first look's style less often** (39 of 720 test requests, was 204).
  It still picks pieces within the style.
- **Guard:** `tests/unit/plan-character.test.ts`.


### Added: draft eveningwear for black tie, weddings and prom

- **Black tie, a gala, prom or anything called formal** now gets a dinner jacket, evening
  trousers and a dress shirt in all three looks. Before, it led with a cashmere crewneck and
  a cardigan (BUG-20261216-bdf0). **A wedding, the opera or a cocktail code** gets silk,
  velvet and evening tailoring (BUG-20261228-cc5d).
- **29 new garment types carry an `evening` tag** (`fashion-2026-12.8`). They are drafts nobody
  has approved.
- **No other plan gets eveningwear.** Funerals, daytime and beach weddings, and a wedding with
  a stated casual or business code are unchanged. So are 18 of the 20 benchmarks; the two
  that change are the gala and the evening wedding.
- **New check:** daytime knitwear at black tie is reported as `occasion_mismatch`.
- **Known limit:** black tie or prom in extreme heat with both silk and leather ruled out
  returns `constraints_unmet`: too few pieces are left for three different looks.
- **Gowns:** the template offers one only through the entry above; everyone else gets jackets
  and trousers.
- **Guard:** `tests/unit/eveningwear.test.ts`.

### Fixed: workouts in the heat, rain and snow (`fashion-2026-12.7`)

- **A workout gets three suitable looks in any weather** (BUG-20261228-8150). At 28°C and above it
  got no looks at all. In warm weather, rain or snow, at least one look had the wrong
  shoes or fabric. This includes sport in cool rain (BUG-20261228-b68e).
- **Knowledge:** eight garments, Aura editorial and provisional. Rugged-utility gains a
  trail tee, shorts, rain shell, two trail running shoes, trail boots and a cap.
  Streetwear gains a trail sneaker boot.
- **Selection:** a style that doesn't claim today's weather can still be chosen, as a
  stretch, when it owns the clothes for the occasion in it.
- **Garments tagged for sport only** are no longer used on days that call for more.
- **What else changes:** rugged-utility on "active" errands and days at home wears
  trail shoes instead of work boots. A stated rugged-utility or streetwear look can
  change on the same kind of day, or lose a running top at a rainy dinner.
- **Guard:** `tests/unit/workout-weather.test.ts`, `tests/unit/gaps.test.ts`.
- **Logged, not fixed:** sport-luxe wears running shorts to the office and to dinner on
  hot days (BUG-20261228-3be9).

### Added: a simulation of learning from what people wear

- **`npm run simulate:collective`** tries the method on invented people: only confirmed wear
  counts, one person has one voice, small groups are hidden, and a gain must hold twice.
  `docs/COLLECTIVE_LEARNING.md` has the results and the consent, deletion and creator designs.
- **Nothing is collected,** and the engine never imports `src/simulation/`.
- **Guard:** `tests/unit/collective-simulation.test.ts`.

### Added: a weekly research dry run

- **`npm run research:weekly`** turns gaps into ranked research tasks, checks proposed records,
  lists what is new, changed, due, conflicting, rejected or expiring, and estimates the cost.
  See `docs/WEEKLY_RESEARCH.md`.
- **It can't approve anything.** The furthest a proposal gets is "ready for an editor", and
  proposals live outside the knowledge generation reads.
- **No recommendation or knowledge changes.** Nothing is fetched or scheduled.
- **Guard:** `tests/unit/research.test.ts`.

### Added: the optional guidance-1 export

- **`npm run guidance`** compiles approved, corroborated, dated traits into a small file the
  app may pin later, with a report of what was skipped and why. It can roll back or turn
  every cue off. Today's real export has 0 cues, because nothing dated is approved.
- **Records can name a `trait`, and sources a `publisher`** (`fashion-2026-12.6`), so two
  Google sources count as one voice.
- **No recommendation changes,** and nothing connects to the app.
- **Guard:** `tests/unit/guidance.test.ts`.

### Fixed: a stated dress code now decides how dressed the looks are

- **"Birthday dinner, cocktail attire" gets tailored clothes.** Before, a casual lifestyle
  turned it into a technical tee, joggers and a running cap (BUG-20261228-ca7b).
- **Black tie, cocktail, business formal, business casual and smart casual** in the plan
  replace the formality the occasion and lifestyle would give. Requests that state no code
  are unchanged.
- **Still missing:** real eveningwear (BUG-20261216-bdf0), and dressy pieces first for
  cocktail (BUG-20261228-cc5d).
- **Guard:** `tests/unit/dress-code.test.ts`.

### Added: situational guidance and a gap report

- **20 draft principles for situations** (`fashion-2026-12.5`): dress codes, wedding
  guest, funeral, interview, stadium, concert, theater, travel, long walks and soft
  ground. Each names when it applies, substitutes, exceptions and what would disprove
  it. All provisional.
- **A plan is read as separate facts** (`src/engine/situation.ts`): event, role, dress
  code, venue, movement and light. What isn't stated stays unknown.
- **`npm run knowledge:gaps`** ranks where recommendations and knowledge fail, each with
  a request that reproduces it, and checks that age and city never change the clothes.
- **No recommendation changes.** Nothing in the engine uses the guidance yet, and
  `store.query()` leaves it out unless a situation is named.
- **Filed, not fixed:** BUG-20261228-ca7b (a casual lifestyle lowers a stated dress code)
  and BUG-20261228-b68e (sport in cool rain).
- **Guards:** `tests/unit/situations.test.ts`, `tests/unit/gaps.test.ts`.

### Added: a page for trying the engine by hand

- **`npm run tryout`** builds one HTML file that runs the real engine in a browser:
  enter a plan, person, weather and limits, see the three looks, and record whether
  you would wear the first one. No keys, server or AI model
  (`docs/TRYOUT_PAGE.md`). Recommendations are unchanged.
- **Dev dependency:** `esbuild`, already installed through `tsx`, is now named.
- **Guard:** `tests/unit/tryout.test.ts` compares the page's responses with the
  engine's on every benchmark.

### Added (Phase 5, S5): a route for the new engine, local only

- **`POST /v2/recommendations`** returns what `recommend()` returns, over HTTP.
  Nothing is stored or deployed, and the server listens on this machine only.
- **Only signed requests are answered:** an HMAC over the method, path, timestamp
  and body, with a 5-minute window and room to rotate the secret. The app's server
  can check its own signing against `fixtures/route/signature-vectors.json`.
- **It never reads an identity.** A field such as `userId` is refused.
- **Unreadable learned taste costs the person their learned taste, not their look.**
  `diagnostics.tasteRejected` says why.
- **Logs** hold ids, counts and timings: no request text, garments or leanings.
- **Commands:** `npm run serve` and `npm run serve:request`. Neither needs outside
  keys. The local server uses the template writers, so it makes no model call.
- **The legacy server no longer sends CORS headers,** in any environment. Its two
  placeholder origins are gone, and so is the `cors` package.
- **Filed, not fixed:** BUG-20261228-3975. Colors are matched by name, so an avoided
  color sent as the app's hex code is ignored. What the app must handle is in
  `docs/CONSUMER_INTEGRATION_CONTRACT.md` A8.7.
- **Guard:** `tests/unit/recommendations-route.test.ts`.

### Added: everyday plans the service didn't know

- **All 60 plans the app offers are recognized**, up from 30 (BUG-20261228-5db0).
  Pickleball now gets sportswear, and a graduation is dressed above everyday.
- **Eight new occasion kinds**, each with a name that is true for it: `celebration`,
  `party`, `night_out`, `live_event`, `casual_work`, `travel`, `study` and `outing`. A
  consumer that lists the kinds must accept these.
- **Office and holiday parties** are a celebration, not an office day.
- **Watching a sport is an outing;** playing it is exercise.
- **Limits:** on 200 phrases from someone who hadn't seen the rules, 139 were right at
  the first score, up from 51. With a casual lifestyle, 40 of the 60 plans still share
  one first look (46 before).
- **Filed, not fixed:** BUG-20261228-24e2, plans with no right clothes (prom, funeral,
  swimming).
- **Guard:** `tests/unit/engine-occasion.test.ts`.

### Fixed: a place or an idiom read as the plan

- **The occasion is read from what the person is going to do** (BUG-20261224-9a08).
  "Cocktails at a rooftop lounge" was dressed for a day at home, and "running late to
  brunch" for exercise. Words used in another sense, denied, or saying only when, where
  or with whom no longer count. The reader is its own module, `src/engine/occasion.ts`.
- **More plans say they are unrecognized** instead of getting a wrong kind: "buying
  running shoes" was exercise. The contract is unchanged, and all 20 fixtures return
  the same looks.
- **Limits:** on 160 phrases from someone who hadn't seen the rules, wrong kinds fell
  from 24 to 10, but 72 were still unrecognized (see the entry above).
- **Filed:** BUG-20261228-5db0, everyday plans the rules don't know (fixed above);
  BUG-20261228-bde8, "not oversized" is read as oversized.
- **Guard:** `tests/unit/engine-occasion.test.ts`.

### Added: clothing limits ("no leather", "no boots")

- **What a person rules out is never in a look** (BUG-20261228-2397). "Dinner, no
  leather, no boots" used to get leather work boots with status `ok`, and the request
  had nowhere to put a limit. Limits are now hard constraints, in every look and in the
  weather alternatives.
- **Request:** new optional `preferences.avoidedItems`, a list of phrases. Plain
  refusals in the occasion, lifestyle, fit or comfort text count too.
- **Response:** new constraint code `avoid_items`, issue code `avoided_item`, and
  `signals.avoidedItems`, only when there are limits.
- **Vegan leather** versions of leather garments appear when leather is ruled out.
- **Prompts:** both model prompts get the limits as data and one rule, only when there
  are limits. All 20 fixtures return the same looks.
- **Harness `e2e-0.7`** sends the injection through the new field.
- **Filed, not fixed:** BUG-20261228-3da5, "cover my arms". (BUG-20261228-e54d, the
  catalog's own table, was fixed before the catalog merged.)
- **Guard:** `tests/unit/exclusions.test.ts`.

### Added: inspiration catalog, drafts only (Phase 1)

114 original draft looks from 40 styling ideas, with a review sheet for a stylist and
retrieval that picks references for a request. **No look is approved, and nothing in the
engine, API or app reads the catalog,** so no recommendation changes.

- **No leather or wool:** 12 of the looks use no animal materials, so "no leather",
  "no wool" and "vegan" get references for work, casual and dinner requests.
- **Commands:** `catalog:status`, `catalog:review`, `catalog:import`. No keys needed.
- **Privacy:** decisions are recorded under a code such as `stylist-1`. A reviewer's name
  or comments are refused, because this repository is public.
- **Clothing limits** are the engine's (`src/engine/exclusions.ts`); the catalog adds only
  color shades (BUG-20261228-e54d).
- **Shared code:** `src/knowledge/schema.ts` exports two helpers the catalog reuses.
  `src/engine/garments.ts` gains `statesMan`, beside `statesWoman`; only the catalog calls it.
- **Clothing range:** a stated gender is read by the engine's rule, so "Women's" and
  "femme" get the women's range too. Mixed, denied or missing answers get neither range.
- **Keeping covered** is the engine's `preferences.keepCovered`, with its sleeve and hem tags.
- **An approval covers what the stylist read.** A new engine tag on a garment doesn't void it.
- **Filed, not fixed:** BUG-20261228-3fbc. The engine lets track pants and trail runners through for an
  office day or "smart casual", and the catalog follows its rule.
- **Doc:** `docs/INSPIRATION_CATALOG.md`. **Guard:** `tests/unit/catalog.test.ts`.

### Fixed: a model could invent the person's history

- **A look says about the person only what the request says**
  (BUG-20261223-6f0d). A model writer could claim "the boots you always choose" with
  no taste sent, and nothing noticed. Concepts and outfits now reject it as
  `unsupported_claim`: one revision, then the template. Learned taste has one
  wording, with its own count, on the garment that shows it.
- **Prompts:** both now tell the model not to say what the person has picked, wears
  or loves, with or without learned taste. Template output is unchanged.
- **Limits:** the check reads wording. It caught 84 of 120 invented lines it hadn't
  been tuned on, and no real model has been run (`docs/STYLE_DIRECTIONS.md` §6a).
- **Harness `e2e-0.6`** adds the `invented-history` check.
- **Filed, not fixed:** BUG-20261225-30de, a stated color such as "Parisian blue"
  fails the request, because the city check reads the person's own words.
- **Guard:** `tests/unit/person-claims.test.ts`.

### Fixed: dislikes that slipped through, and brunch called dinner

Found by reading PR #14's results as the people who would get them, then by an
independent review of the first version of these fixes.

- **A pass covers what a person would call that garment** (BUG-20261224-79c0).
  Someone who passed on sneakers could still get trail runners or high-tops,
  reported as `honored`. Also crewneck knits, derby shoes and macs. The service's
  own list, `pass-words-1`, now covers what the app's lists can't name, in any
  spelling. The app's families don't change.
- **Taste never brings boots to a workout** (BUG-20261224-0ac8). A pass on sneakers,
  or a liking for boots, could put insulated trail boots on someone going for a
  run. The activity wins now, unless it's snowing.
- **Two passes on one field are explained correctly** (BUG-20261224-450f):
  `overridden:rain_protection`, not `not_honored`, when the only other garments are
  passed too.
- **Brunch, drinks and a meal out have their own names** (BUG-20261224-c993). They
  were all called dinner. The new occasion kinds `brunch`, `drinks` and `meal_out`
  keep dinner's formality, so no outfit changes. The bug was already on `main`.
- **Filed, not fixed:** BUG-20261224-9a08, "cocktails at a rooftop lounge" is read
  as a day at home; BUG-20261224-36f6, a pass on sneakers can bring out shoes too
  warm for the day.
- **Guards:** `tests/unit/taste-truth.test.ts`,
  `tests/unit/garment-families.test.ts`, `tests/unit/outfit-compose.test.ts`,
  `tests/unit/engine-context.test.ts`, `tests/unit/quality-rubric.test.ts`.

### Fixed (Phase 5, taste loop): a wrong taste report, and bodysuits for under-18s

Found by testing PR #14. No outfit changes with the template writers.

- **The taste report matches the outfit** (BUG-20261223-fcf3).
  `diagnostics.tasteApplied` reads the finished looks before it gives a reason,
  so a leaning the person is wearing is never called overruled, and a pass no
  look carries is `honored`. The taste report checks both directions.
- **No bodysuits for a wearer who may be under 18** (BUG-20261223-6358), by the
  owner's decision. Both validators reject one, with or without learned taste,
  and the prompts for these wearers say so. Learned taste now reads the
  validators' list instead of its own. This also closes the gap on `main`.
- **Filed, and fixed above:** BUG-20261223-6f0d, a model writer can invent the
  person's taste history.
- **Guards:** `tests/unit/taste-truth.test.ts`, `tests/unit/outfit-model.test.ts`,
  `tests/unit/outfit-validate.test.ts`.

### Fixed (Phase 5, taste loop): three learned-taste bugs found in the pre-PR review

None of them reached `main`. Requests without taste are affected only by the
last item.

- **A pass can no longer fail a request** (BUG-20261223-dd0e). In warm rain, it
  could swap a silk shirt for a merino roll-neck. The taste conflict test and the
  weather-ready path now share one rule for the heat, `breathesInHeat`.
- **`unspecified` is not a taste** (BUG-20261223-0c38). The engine ignores it and
  reports `not_applicable`.
- **A look credits only what it shows** (BUG-20261223-999e). "It follows your 4
  picks of trousers" now reads the finished look in the app's slots, as
  `tasteApplied` does. `not_honored` needs another garment that does the same
  job.
- **Template wording:** on a cool day, an insulating outer layer handles "the
  chill", not "the cold", so the rationale ties to the day's weather.
- **Guard:** `tests/unit/taste-truth.test.ts`.

### Added (Phase 5, taste loop S5–S7): route, feedback v2 and re-ranker designs (doc only)

- **Design doc** (`docs/TASTE_LOOP_DESIGN.md`). Nothing is built, deployed,
  applied or trained.
  - **S5:** `POST /v2/recommendations` for the app's server only, behind a
    server-to-server credential. It takes no identity, stores nothing, logs
    only `tasteHash` and counts, and closes CORS.
  - **S6:** feedback contract `feedback-2`:
    - seven event kinds;
    - closed `taste-1` traits, an app-made look id and a consent version;
    - the subject from a verified token;
    - 90-day retention and deletion by subject.
  - **S7:** the re-ranker learns trait affinities offline and proposes a
    `TasteProfile` instead of re-ranking looks, so every safeguard stays in
    `taste-signals.ts`.
- **Draft migration** `ml-service/migrations/002_taste_events.sql`, not
  applied. It raises inside its transaction before any DDL, and
  `docker-compose.yml` mounts only `001`. Checked on PostgreSQL 16: the guard
  rolls back, the unguarded DDL applies, its checks reject bad rows, and
  deleting by subject works. Guard: `tests/unit/draft-migrations.test.ts`.
- **`/feedback` v1 is deprecated**: a note in the route, no behavior change.
  Filed BUG-20261221-8b50: the legacy API takes identity from the body or URL
  with no credential, and nothing deletes stored feedback.

### Added (Phase 5, taste loop S4): keyless taste report on the app's six scenarios

- **Command.** `npm run taste:report` (`src/harness/taste-report.ts`) runs the
  six app scenarios cold, with the lean profile, and with the three conflict
  profiles. It uses the template writers, replays each run through scripted
  models to count calls, and exits 1 if a target is missed.
- **Result** (`docs/TASTE_LOOP_REPORT.md`, as of 2026-12-21): all five targets
  met.
  - 0 violations;
  - distinctiveness equal to cold;
  - exploration varies the unknown base-layer axis;
  - `minor_safe` holds;
  - 2 model calls per run with or without taste. Taste adds about 1.4k–3.2k
    prompt characters to about 42k.
- **The violation check is independent of `tasteApplied`.** It compares each
  taste run with the cold run. A test shows it catches learned sandals forced
  past Seattle's rain, and a learned fitted shape forced past the stated relaxed
  fit.
- **Fixtures moved.** The taste profiles moved from `tests/fixtures/taste/` to
  `fixtures/taste/`, beside `fixtures/app-scenarios/`, with one loader
  (`loadTasteFixture`).
- **Found:** BUG-20261221-7b20. The app's hyphenated persona IDs and its
  `laid_back` vibe are misread. Also, 17 of 161 vocabulary garments get no
  family under the app's classifier (a contract question).
- **Guard:** `tests/unit/taste-report.test.ts`.

### Added (Phase 5, taste loop S3): grounded rationales, `rubric-0.2`

- **Rule** (`src/engine/grounding.ts`). A garment's `why` or the styling
  rationale passes when it names a detail of its garment (color, fabric, cut or
  length) and ties it to the request: temperature, weather, occasion, a stated
  preference, an evidence id, or a learned leaning that is in the request.
- **Flags**, on `contextualRelevance`, −1 in all:
  - `ungrounded_rationale`: either half of the rule fails;
  - `stock_phrase`: a phrase from the new versioned list `phrases-1`
    (`src/engine/data/phrases-1.json`), which this repo keeps and the app
    copies;
  - `not_specific`: the swap test. The rationale fits a different day (the
    opposite weather and the other register) as well as its own.
- **Prose never raises a score.** The rubric reads rationales only to find
  faults. The `GENERIC_*` attribute words moved into `phrases-1` without change.
- **Template writer.** Its mid-layer, bottom and styling rationales now name the
  temperature or the occasion. Outer-layer and footwear reasons name only the
  protections the day needs: a waterproof boot on a dry day no longer "copes
  with wet ground". On the 20 fixtures, garments, scores, decisions and the
  calibration sheets are unchanged; only that prose and `evaluatorVersion`
  moved.
- **Harness `e2e-0.5`.** Praise may lower `contextualRelevance` but never
  raises a score, and a new `stock-phrases` check: 685 pass, 0 fail.
- **Guards:** `tests/unit/quality-rubric.test.ts` (each flag, every `phrases-1`
  phrase, each kind of tie, the swap test against the contrast and against real
  scenarios) and `tests/unit/quality-curate.test.ts` (model revision from the
  grounding codes only).

### Added (Phase 5, taste loop S2): the engine accepts an optional learned `taste` block

- **Request.** `recommendationContextSchema` accepts an optional `taste` field,
  the app's `TasteProfile` v1.
  - **Without it**, the request, its interpretation, its fingerprint, every
    prompt and all 20 benchmark collections are byte-identical to before.
  - **With it**, the fingerprint includes `tasteHash`, a stable hash of the
    profile's sorted contents.
  - **An empty cold-start profile** interprets the same way as none. Only the
    fingerprint differs.
- **Interpretation** (`src/engine/taste-signals.ts`):
  - confirmed leanings become marked opportunities that steer the best bet;
  - tentative leanings are hints for the exploration look only;
  - passes are a soft avoid for every look, never a hard constraint;
  - unknown axes are unknowns, and exploration varies the first in contract
    order.
- **Learned taste always loses.** Stated preferences, the weather, the
  occasion's formality and `minor_safe` win. `garmentConflicts` is the one test
  of whether a garment conflicts with the request; the planner, the template
  writer and the diagnostics share it. For someone who may be under 18, a
  `bodysuit` leaning is set aside. The owner confirmed
  that rule on 2026-12-23 (BUG-20261223-6358, above).
- **Selection.** With no stated aesthetic, the best bet gets a small, capped
  bonus (`TASTE_LEANING_BONUS`) for each confirmed leaning its garments can
  follow. When that moves the best bet, the context's own best becomes the
  adjacent look, so taste never hides it.
- **Template writer.** The best bet favors garments that match confirmed
  leanings. Exploration favors tentative hints and differs from the best bet on
  the varied axis. A passed garment gives way to one that gives the same
  protections, and stays when there is none. A garment chosen for a leaning says
  so in its `why`.
- **Diagnostics.** `diagnostics.tasteApplied` lists each leaning and pass as
  `honored`, `overridden:<constraint or stated preference>`, `not_applicable` or
  `not_honored`, read from the finished looks.
- **Model writers.** The model gets `interpreted.learnedTaste` and one rule,
  only when taste is present. It never sees the raw profile. Taste adds no
  model calls.
- **Measured** on the 20 benchmark scenarios:
  - with the `lean` fixture, the best bet follows 32 of 40 possible confirmed
    leanings, against 19 without taste;
  - with a pass on boots, looks with boots drop from 25 of 60 to the 6 that snow
    requires;
  - no status or validation changes with any of the five taste fixtures.
- **Engine versions are unchanged.** Requests without taste produce identical
  output. Requests with taste are new inputs, which the old engine rejected and
  the fingerprint distinguishes.
- **Guards:** learned-taste tests in `engine-context` (with cold fingerprints
  pinned from before this change), `engine-directions` and `engine-plan`, plus
  `tests/unit/taste-outfits.test.ts`.

### Added (Phase 5, taste loop S1): the `TasteProfile` v1 contract and the garment classifier, mirrored as drafts

- **Phase 5 is approved (2026-12-21) and extended with the taste loop**
  (`docs/TASTE_LOOP_SERVICE_PLAN.md`): S1–S4 as code, S5–S7 as design
  documents. Nothing is deployed, no user data is stored, and taste adds no model
  calls.
- **Contract `taste-1`:** `tasteProfileSchema` (`src/engine/taste.ts`) mirrors
  the app's draft `TasteProfile` v1.
  - Leanings, passes and unknown axes use the app's four garment fields, their
    families and silhouettes. There is no palette axis until the app decides on
    one.
  - Every value is a closed enum of at most 40 characters, every object is
    strict, and the profile is rejected if it contradicts itself. Error messages
    never quote a rejected value.
- **Classifier `garment-families-1`**
  (`src/engine/data/garment-families-1.json`, read by `src/engine/traits.ts`):
  the app's exact word lists as versioned data. The harness adapter now uses it,
  and its numbers are unchanged. 17 of 161 vocabulary garments get no family,
  because the app's lists don't name them (a question for the app).
- **The app's six evaluation scenarios** are service fixtures in
  `fixtures/app-scenarios/`, ready for S4.
- Both are documented in `docs/TASTE_PROFILE_CONTRACT.md` and marked draft until
  the app freezes them.
- **Guards:** `tests/unit/taste-contract.test.ts` (5 valid and 18 invalid
  fixtures, now in `fixtures/taste/`, and the app's value tables pinned) and
  `tests/unit/garment-families.test.ts` (table-driven, every family and
  silhouette).

### Fixed (BUG-20261216-5876): a request that names only its city reaches that city's records

- **What was wrong.** The engine turned a request's city into a knowledge
  region by slugging the name. "Seattle" became `seattle`, but records use
  `seattle-wa`. Once a city record was approved, a real request for Seattle,
  New York or Los Angeles would never have used it.
  - Tests and the harness passed because they handed the engine the right
    region themselves.
  - Found by exploratory testing on 2026-12-16. No output changed: nothing is
    approved yet.
- **Fix.** `regionForCity` (`src/knowledge/regions.ts`) is now the one
  mapping from a city as people write it ("Seattle", "Seattle, WA", "NYC",
  "Portland, ME") to a region slug.
  - The engine's default, coverage and the harness all use it.
  - Runners and harness sections no longer pass a region, so they test what
    a caller gets.
- **Unchanged:** the 20 benchmark collections, calibration sheets and every
  e2e measurement are identical before and after. Engine versions stay
  `concepts-0.1` / `recommend-0.3`.
- **Guards:**
  - `tests/unit/knowledge-regions.test.ts`, where 9 of 16 cases failed before
    the fix;
  - the harness's new `probe-city-name` checks. `evidence-eligibility` now has
    105 checks, and e2e totals 665 pass, 0 fail.
- **Four more bugs from the same testing are logged, not fixed:**
  BUG-20261216-bdf0 (black tie gets day clothes), BUG-20261216-7e52 (an
  unrecognized occasion follows the lifestyle), BUG-20261216-3f6f (the ML
  service's scikit-learn pin doesn't exist), and BUG-20261216-f765 (two test
  scripts find no tests).

### Knowledge (`fashion-2026-12.4`): Los Angeles record

- **Los Angeles searches for ballet flats** (`la-2026-winter-ballet-flat-searches`).
  - Measured from the owner's Google Trends export: Los Angeles CA metro,
    five years, weekly. Weeks beginning in November averaged 22 in 2024, 45
    in 2025 and 76 in 2026. September and October rose by the same amount, so
    it isn't holiday shopping.
  - Winter only, valid to 2027-02-28. Provisional, with one source so far.
  - Flare jeans in the same export are flat, so no record.
  - A second New York export (plaid coats, leopard coats, slim-straight
    jeans) produced no record. Plaid coats are seasonal, and the other two
    rise only at low volume. The data is in `knowledge/research/data/`.
  - Later in the batch, with no knowledge release: the Seattle export
    produced no contemporary record. Rain jackets peak every fall at a steady
    level, which makes them a staple: a regional record once Seattle Met's
    rain-gear page is read. "Plaid" alone is too broad a term. Who What
    Wear's February Los Angeles shopping page was read but is out of season,
    and it names no flats.
  - `docs/FASHION_KNOWLEDGE.md` §6 now says how to read search data: year
    over year, with a comparison term, garment terms chosen from a page
    already read, and the export committed.
  - §6 also sets the bar for a contemporary record from search data: up at
    least 50% on the same months last year in two of the last three, a
    comparison term within 20%, and few zero readings. It was written after
    this batch and reproduces its calls. The research pack ends with a
    retrospective (§7), and LESSON-20261213-012c records the pattern.
  - The 20 benchmark collections are unchanged apart from the version stamp.
  - Guards: `npm run knowledge:status`, and the `evidence-eligibility` section
    of `npm run e2e` (6 records awaiting approval).

### Knowledge (`fashion-2026-12.3`): first city record (New York)

- **New York searches for curved bags** (`nyc-2026-winter-curve-bag-searches`).
  - Measured from the owner's Google Trends export: New York NY metro, five
    years, monthly. "Curve bag" went from 2 in November 2025 to 19 in
    November 2026, on a scale shared with two comparison terms.
  - The export is kept in `knowledge/research/data/`, so anyone can check
    the numbers.
  - New sources: `google-trends` (dataset) and `google-search-reports`
    (Google's own reports, which named the curved bag New York's September
    breakout).
  - Winter only, valid to 2027-02-28. Provisional: both sources are Google,
    so it still needs a second publisher before approval.
  - Silk scarves and wide-leg jeans were in the same export. Both are flat
    year over year (seasonal or established, not rising), so neither got a
    record.
  - The 20 benchmark collections are unchanged apart from the version stamp.
  - Guards: `npm run knowledge:status`, and the `evidence-eligibility` section
    of `npm run e2e` (5 records awaiting approval).

### Knowledge (`fashion-2026-12.2`): age cohorts stay out of rendered text

- **The four Pinterest summaries no longer name generations.**
  - A record's title and summary reach the writers beside the request's age
    range. So "led by Gen Z" there could let a model tie age to taste once the
    record was approved.
  - Pinterest's generations stay in `sourceCohort.ageBands`, which the
    evidence boundary never renders.
  - New schema rule: title and summary may not contain generation or
    age-group wording, or the record's own band labels (`AGE_COHORT_TEXT`).
  - Found in pre-PR review, before merge or approval.
  - Guard: `tests/unit/knowledge-schema.test.ts` ("keeps age cohorts out of
    title and summary").

### Knowledge (`fashion-2026-12.1`)

- **First researched records: four Pinterest Predicts 2027 forecasts** (plaid,
  2010s blogger-style dressing up, preppy trekking layers, purple worn with
  red).
  - Global contemporary records with signal `forecast`.
  - They carry Pinterest's generation bands as `ageBands` and no
    percentages.
  - They were checked against the page, read in full from the owner's saved
    copy.
  - Provisional, so generation doesn't use them. The 20 benchmark
    collections are identical with and without them, apart from the version
    stamp.
  - Research notes: `knowledge/research/2026-w50.md`.
  - Guards: `npm run knowledge:status`, and the `evidence-eligibility` section
    of `npm run e2e` (`pending-not-consumed`, `unchanged-by-pending`).

### Added (knowledge schema `sourceCohort`, harness `e2e-0.4`)

- **Generation uses contemporary and regional evidence only once an editor
  approves it.**
  - `store.query()` without `statuses` now returns only what generation may
    use (`DEFAULT_QUERY_STATUSES`, the single definition). Contemporary
    observations and regional influences need approval. Provisional timeless
    principles and aesthetic references stay usable.
  - Before, a provisional research record would have reached the writers as
    soon as it was released.
  - Editorial tools name `statuses` to see pending records.
  - Doc: `docs/FASHION_KNOWLEDGE.md` §3.
  - Guards: `tests/unit/knowledge-store.test.ts`, and
    `tests/unit/knowledge-eligibility.test.ts`, which shows the checks fail
    against a store that ignores the gate.
- **`sourceCohort` on evidence** (optional; required on sourced contemporary
  and regional records). It records the source's own level and region,
  signal kind (search or shopping interest, editorial observation, street
  style, forecast), observation window, audience age bands (only when the
  source reports them) and limitations.
  - A record's regions must equal its cohort's region, so national age
    evidence can't sit on a city record and a city's record reaches no other
    city.
  - Existing records are unchanged and still valid.
  - Guard: `tests/unit/knowledge-schema.test.ts`.
- **Coverage reports what is waiting.** `knowledge:coverage` counts only what
  generation may use. It lists records awaiting approval per scenario, and
  national or other unattached records separately, with any source age bands.
  Its notes now say "no … evidence approved" rather than "curated".
- **Harness section `evidence-eligibility`** (`e2e-0.4`, 101 checks; 105 with the city-name checks added by BUG-20261216-5876). It
  checks that:
  - pending records are never consumed and change no collection;
  - an approved, current record reaches only its own city (pending, expired,
    other-city and national probes reach none);
  - evidence reaches a model only as quoted data;
  - cited ids resolve to released records;
  - the selected aesthetics are the same across 4 cities × 5 age ranges for
    every scenario.

  Guard: `npm run e2e`.
- **Research pack** `knowledge/research/2026-w50.md`. It covers the first
  weekly batch for Seattle, New York and Los Angeles: method, approval rule,
  candidate sources and gaps.

### Added (engine `recommend-0.3`, knowledge `fashion-2026-11.1`, harness `e2e-0.3`)

- **A stated style comes first, whatever the weather** (BUG-20261128-d915).
  This is the owner's store-attendant rule.
  - A stated aesthetic whose formality suits the occasion is the best bet even
    when the weather doesn't suit it. Before, 9 of 220 such requests dropped
    the style with only a note.
  - Its weather gaps are advice, not failures:
    `validation.outfits.advisories`, and `weatherAdvice` on the look. They
    never cause `constraints_unmet`, which 11 of 220 requests returned before.
- **Weather alternatives** (`weatherAlternatives[]`, new response field). A
  requested look with weather advice is followed by up to two looks, each
  passing every check:
  - `weather_ready`: the same style, with only the weather pieces borrowed;
  - `weather_first`: the style that best suits the weather.

  They are template-built, so there are no extra model calls. They appear only
  on a real weather gap, so the 20 fixtures are unchanged.
  Contract: `docs/CONSUMER_INTEGRATION_CONTRACT.md` A8.6.
  Guard: `tests/unit/weather-alternatives.test.ts`.
- **One definition of weather protection** (BUG-20261128-386c).
  `protectsAgainst` judges a vocabulary garment by its tags, and a
  model-invented one by its wording. The template, the coverage rule, the
  validator and the harness's fixture expectations all use it, so tagged wool, quilted and shearling-lined coats now
  pass the wind check in windy weather. Guard:
  `tests/unit/protection.test.ts`.
- **Harness `preference-sweep`.** Every scenario × stated aesthetic, 220
  requests, checks `shown-first`, `advice-not-failure` and `alternatives`.
  Guard: `npm run e2e` (560 pass, 0 fail, 51 need a person, 1 skipped).
- **Filed:**
  - BUG-20261128-29df: stated styles the occasion's formality rules out (23 of
    220), awaiting a decision;
  - BUG-20261128-684c: four untagged garments the wording rules accept,
    awaiting an editorial review.

### Changed

- **Knowledge release `fashion-2026-11.1`.** The soft wool wrap coat
  (romantic) and the wool blanket coat (bohemian) lose their `wind` tag: open,
  unfastened coats aren't wind-resistant. The blanket coat goes beyond what the
  owner approved and needs their confirmation. Guard:
  `tests/unit/protection.test.ts`.
- **Weather advice can't hide a writer's omission** (BUG-20261128-abfb). A
  model draft whose requested look has advice gets the stage's revision. Neither
  composition nor curation keeps a revision that adds or trades a weather gap;
  gaps are matched by identity, not count. Guard:
  `tests/unit/weather-alternatives.test.ts`.
- **Weather-first ids name the look they follow** (BUG-20261128-5adf):
  `<fingerprint>-<role>-weather-first`, so two alternatives in one response
  never share ids.
- **A hard failure that isn't weather still returns `constraints_unmet`**, for
  example an outfit with no footwear. Guard: `tests/unit/outfit-model.test.ts`.

### Added (institutional memory)

- **Institutional memory**, modeled on the Math Magic app.
  - `BUG_REPORTS.md`: bug tracker with an open-bug index ranked by impact
    (P0 trust-breakers to P3 hygiene) and a filing template.
  - `SESSION_LEARNINGS_AND_REGRESSIONS.md`: general lessons, 15 taken from
    this project's own incidents.
  - `ENGINEERING_GUIDELINES.md`: canonical patterns, and known debt not to
    copy.
  - `.github/claude-review.md`: a pre-PR review with a learning loop.
  - `REGRESSION_TESTING_CHECKLIST.md`: manual-only checks.
  - This changelog.

  Bug and lesson IDs combine the date with a random suffix
  (`npm run bug:id`, `npm run lesson:id`), so parallel PRs never collide.
  Three open bugs are filed: BUG-20261128-a9a4, BUG-20261128-386c and
  BUG-20261128-d915. Guard: `tests/unit/memory-docs.test.ts`.

### Changed (merged 2026-11-27, PRs #5–#10)

Phases 0–4 and the end-to-end harness landed on `main`. Behavior changes made
in review:

- **`recommend()` status.** It returns `constraints_unmet`, with each unmet
  check in `errors`, when the final outfits fail a hard check. It no longer
  reports `ok`.
- **Outfit schema.** Template outfits are held to the outfit schema's length
  limits, and validation checks the schema (`outfit_schema`).
- **Occasions.** The consumer's literal values `active` and `home` are
  recognized.
- **Rubric.** It counts distinct accent colors.
- **Knowledge store.** It refuses to release over an unreadable
  `snapshot.json`, and rejects impossible calendar dates.
- **Harness.** The e2e command saves each scenario's collection beside the
  report.
- **Baseline latency.** Reported per model call and end to end.

Guards: the tests named in each fix's lesson in
`SESSION_LEARNINGS_AND_REGRESSIONS.md`.
