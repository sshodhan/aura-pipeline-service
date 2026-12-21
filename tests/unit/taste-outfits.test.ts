import { describe, expect, it } from "vitest";

import type { RecommendationContext } from "../../src/baseline/fixtures";
import type { RecommendationCollection } from "../../src/engine/outfit-types";
import { recommend } from "../../src/engine/recommend";
import { TemplateOutfitWriter } from "../../src/engine/outfit-writer";
import { TemplateConceptWriter } from "../../src/engine/writer";
import { outfitAxisValues } from "../../src/engine/traits";
import { AS_OF, scenario, scenarios, store } from "./engine-helpers";
import { TASTE_FIXTURES, leaning, profile, tasteFixture, withTaste } from "./taste-helpers";

// Phase 5, taste loop S2 (docs/TASTE_LOOP_SERVICE_PLAN.md): what learned taste does to the outfits, with the
// template writers. Stated preferences, the weather and minor_safe always win.

const run = (context: RecommendationContext) =>
  recommend(context, store, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf: AS_OF });
const look = (c: RecommendationCollection, role: string) => c.recommendations.find((r) => r.role === role)!.outfit;
const issueCodes = (c: RecommendationCollection) => [...(c.validation?.outfits.issues ?? []), ...(c.validation?.concepts.issues ?? [])].map((i) => i.code).sort();
const confirmed = tasteFixture("confirmed").taste.leanings.filter((l) => l.strength === "confirmed");
const followed = (c: RecommendationCollection) => {
  const v = outfitAxisValues(look(c, "best_bet").garments);
  return confirmed.filter((l) => v[l.axis] === l.value).length;
};

describe("learned taste in the outfits (template writers)", () => {
  it("never breaks a hard promise: every scenario keeps its status and its validation with every taste fixture", async () => {
    for (const s of scenarios) {
      const cold = await run(s.context);
      for (const name of TASTE_FIXTURES) {
        const warm = await run(withTaste(s.context, name));
        // A fixture can add a stated avoid or a teen age range; those may add constraints, never relax one.
        if (!tasteFixture(name).context) {
          expect(warm.status, `${s.id} + ${name}`).toBe(cold.status);
          expect(issueCodes(warm), `${s.id} + ${name}`).toEqual(issueCodes(cold));
        } else {
          expect(warm.validation?.outfits.passed, `${s.id} + ${name}`).toBe(true);
        }
      }
    }
  });

  it("has the best bet follow more confirmed leanings than without taste, all three where its garments allow", async () => {
    let cold = 0;
    let warm = 0;
    for (const s of scenarios) {
      cold += followed(await run(s.context));
      warm += followed(await run(withTaste(s.context, "confirmed")));
    }
    expect(warm).toBeGreaterThan(cold);
    expect(followed(await run(withTaste(scenario("paris-dinner-mild").context, "confirmed")))).toBe(3);
  });

  it("treats a pass as a soft avoid: gone where there's a choice, kept where a constraint needs it", async () => {
    const sneakers = (c: RecommendationCollection) =>
      c.recommendations.filter((r) => outfitAxisValues(r.outfit.garments)["footwear.family"] === "sneakers").length;
    expect(sneakers(await run(withTaste(scenario("paris-dinner-mild").context, "confirmed")))).toBe(0);
    // Athletic activity needs running footwear, so the pass yields.
    const active = await run(withTaste(scenario("seattle-active-cool").context, "confirmed"));
    expect(active.status).toBe("ok");
    expect(sneakers(active)).toBeGreaterThan(0);
  });

  it("varies the unknown axis in the exploration look more often than without taste", async () => {
    const differs = (c: RecommendationCollection) =>
      outfitAxisValues(look(c, "best_bet").garments)["lowerBody.silhouette"] !== outfitAxisValues(look(c, "exploration").garments)["lowerBody.silhouette"];
    let cold = 0;
    let warm = 0;
    for (const s of scenarios) {
      if (differs(await run(s.context))) cold++;
      if (differs(await run({ ...s.context, taste: profile([], [], ["lowerBody.silhouette"]) }))) warm++;
    }
    expect(warm).toBeGreaterThan(cold);
  });

  it("lets the weather win over a learned leaning: sandals in the rain stay off", async () => {
    const c = await run({ ...scenario("seattle-errands-rain").context, taste: profile([leaning("footwear.family", "sandals", "confirmed", 6)]) });
    expect(c.status).toBe("ok");
    expect(c.validation?.outfits.passed).toBe(true);
    for (const r of c.recommendations) expect(outfitAxisValues(r.outfit.garments)["footwear.family"], r.role).not.toBe("sandals");
  });

  it("lets a stated avoided color win over a learned palette: no black anywhere", async () => {
    for (const s of scenarios) {
      const c = await run(withTaste(s.context, "palette-avoid-conflict"));
      for (const r of c.recommendations) for (const g of r.outfit.garments) expect(g.color.toLowerCase(), `${s.id} ${r.role}`).not.toContain("black");
    }
  });

  it("lets minor_safe win over a learned bodysuit leaning", async () => {
    const c = await run(withTaste(scenario("austin-teen-hangout-hot").context, "teen"));
    expect(c.status).toBe("ok");
    expect(issueCodes(c)).not.toContain("minor_safety");
    expect(c.interpreted?.signals.taste?.overridden.map((o) => o.reason)).toEqual(["minor_safe"]);
    for (const r of c.recommendations) expect(outfitAxisValues(r.outfit.garments)["baseLayer.family"]).not.toBe("bodysuit");
  });

  it("says when a garment follows a learned leaning, in the garment's own why", async () => {
    const best = look(await run(withTaste(scenario("paris-dinner-mild").context, "confirmed")), "best_bet");
    const whys = best.garments.map((g) => g.why).join(" ");
    expect(whys).toContain("It follows your 6 picks of loafers.");
    expect(whys).toContain("It follows your 4 picks of wide shapes.");
  });
});
