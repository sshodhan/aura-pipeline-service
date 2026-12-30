# Try-out page

**Status:** Implemented (`src/tryout/`, `npm run tryout`). A page for a person
to try the engine by hand and say whether they would wear what it returns.
`npm run e2e` checks the rules; this page is for judging the looks.

```bash
npm run tryout                     # writes baselines/local/tryout.html
npm run tryout -- --out <file>
```

Open the file in any browser. It needs no keys, server or network (the font
falls back to the system's when offline).

## What it does

1. Takes a request: plan, person, weather, tastes and limits. It can also load
   one of the app's 60 everyday plans or the 20 benchmark requests.
2. Runs `recommend()` in the browser with the template writers and shows how the
   plan was read, the three looks, any weather alternatives, and problems.
3. Asks "Would you wear the first look as shown?" and keeps the answers.
   - **Right the first time:** "yes" on a request that isn't a correction.
   - **Right after one correction:** "yes" on the first re-run after an answer
     other than "yes", with only the tastes, limits or everyday style changed.
     Another plan, person, city or weather is a new request, not a correction.

Answers stay in the browser, or in the page's own store when it is published as
a private Claude artifact. They never reach the service or its knowledge.

## The plans to judge first

Nine buttons at the top each fill in a plan and its weather and run it
(`evaluation-set.json`). They keep the person, everyday style and tastes already in the
form, so those are set once. After an answer, "Next" opens the next plan without one.

- **"Judged" means judged on this build.** An answer counts only if it was given on the
  commit in the footer. After a rebuild every plan is open again, because its looks may
  have changed. Earlier answers stay in the list.
- **Only the person using the page answers.** Nothing is answered for them, and a
  model's opinion of a look is never saved as an answer.

## Limits

- **No AI model.** Only the template writers run, so the page says nothing about
  a model's wording or variety. `npm run recommend -- --writer gemini` does.
- **It is a snapshot.** The footer names the commit, engine and knowledge
  versions. Rebuild it after a change.
- **Sketches** show garment type and color only, not cut or fabric.
- **No learned taste.** The form doesn't send a `taste` profile.
- **One person's answers are not a study.** They don't calibrate the rubric
  (Phase 6 in `FASHION_INTELLIGENCE_DESIGN.md`).

## Component contract

| Component | Owns | Delegates |
|---|---|---|
| `page.html` | The form, the sketches, the answers | Every styling rule, and whether a request is valid, to the engine |
| `browser.ts` | Starting the engine on embedded knowledge | Everything else to `recommend()` |
| `shims/` | Stand-ins for `node:crypto`, `node:fs`, `node:path` | |
| `build.ts` | Bundling, and embedding released knowledge and examples | Knowledge validation to `loadKnowledge()` |

- The page is a development tool. No route, pipeline or engine code imports it,
  and it is not an integration with the consumer app. `plans.json` holds the
  app's plan titles as example text only.
- If the engine starts to import another Node module, the build fails and names
  it.
- **Guard:** `tests/unit/tryout.test.ts` runs the built page's own scripts and
  compares every benchmark's response with the engine's in Node.
