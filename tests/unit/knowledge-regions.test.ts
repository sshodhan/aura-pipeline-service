import { describe, expect, it } from "vitest";

import { interpretContext } from "../../src/engine/context";
import { recommend } from "../../src/engine/recommend";
import { TemplateOutfitWriter } from "../../src/engine/outfit-writer";
import { TemplateConceptWriter } from "../../src/engine/writer";
import { collectionEvidenceIds, probeRecord, withEvidence } from "../../src/harness/eligibility";
import { scenarios, store } from "./engine-helpers";

const AS_OF = "2026-12-12";
const CITY_REGIONS = ["seattle-wa", "new-york-ny", "los-angeles-ca", "portland-or"];

/** An approved, current city record for every probed region: what an editor's approval produces. */
const approvedStore = () =>
  withEvidence(
    store,
    CITY_REGIONS.map((region) =>
      probeRecord({ id: `approved-${region}`, region, level: "city", approved: true, validFrom: -30, validUntil: 300 }, AS_OF, store.knowledgeVersion)
    )
  );

/** A request as a caller sends it: the city as a person would write it, and no region option. */
const request = (city: string) => ({
  requestId: `region-${city}`,
  city,
  occasion: "weekend errands",
  lifestyle: "casual",
  weather: { temperatureC: 10, condition: "Rainy", precipitationLikely: true },
});

const cityRecordsReached = (city: string) =>
  interpretContext(request(city), approvedStore(), { asOf: AS_OF }).relevantEvidenceIds.filter((id) => id.startsWith("approved-"));

describe("a request that names only its city reaches that city's approved records (BUG-20261216-5876)", () => {
  it.each([
    ["Seattle", "seattle-wa"],
    ["seattle", "seattle-wa"],
    ["Seattle, WA", "seattle-wa"],
    ["New York City", "new-york-ny"],
    ["New York", "new-york-ny"],
    ["NYC", "new-york-ny"],
    ["New York, NY", "new-york-ny"],
    ["Los Angeles", "los-angeles-ca"],
    ["Los Angeles, CA", "los-angeles-ca"],
    ["Portland", "portland-or"],
  ])("%s reaches the %s record and no other city's", (city, region) => {
    expect(cityRecordsReached(city)).toEqual([`approved-${region}`]);
  });

  it.each(["Portland, ME", "Phoenix", "London", "Paris"])("%s reaches no other city's record", (city) => {
    expect(cityRecordsReached(city)).toEqual([]);
  });

  it("recommend() with no region option uses the approved Seattle record", async () => {
    const collection = await recommend(request("Seattle"), approvedStore(), {
      conceptWriter: new TemplateConceptWriter(),
      outfitWriter: new TemplateOutfitWriter(),
      asOf: AS_OF,
    });
    expect([...collectionEvidenceIds(collection)].filter((id) => id.startsWith("approved-"))).toEqual(["approved-seattle-wa"]);
  });

  it("every benchmark city resolves to the region its legacy pipeline id names", () => {
    for (const s of scenarios) {
      const region = interpretContext(s.context, store, { asOf: AS_OF }).signals.region;
      if (s.baselineMapping.cityId) expect(region, s.id).toBe(s.baselineMapping.cityId);
    }
  });
});
