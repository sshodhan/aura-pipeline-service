import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { isShadeOf } from "../../src/catalog/colors";
import { loadPilotRequests, runPilot } from "../../src/catalog/pilot";
import { diagramColors, previewPage } from "../../src/catalog/preview";
import { MIN_REFERENCES, TARGET_REFERENCES, catalogRequestSchema, lowerShape, rangeOf, retrieve, type CatalogRequest, type Retrieval } from "../../src/catalog/retrieve";
import { parseCsv, readReview, reviewSheet } from "../../src/catalog/review";
import { claimIssues, situationCoverage } from "../../src/catalog/situations";
import { DEFAULT_CATALOG_DIR, readCatalog, type Catalog, type ResolvedPiece } from "../../src/catalog/store";
import { readExclusion } from "../../src/engine/exclusions";
import { toCsv } from "../../src/engine/recommend-runner";
import { importGraph, tsFilesIn } from "./import-graph";
import { AS_OF, store } from "./engine-helpers";
import { leaning, profile } from "./taste-helpers";

/** Drafts are read here because nothing is approved until a stylist signs it off. */
const DRAFTS = ["draft", "approved"] as const;
const read = readCatalog(store);
const catalog = read.catalog!;

const ask = (over: Partial<CatalogRequest["context"]> = {}, rest: Omit<CatalogRequest, "context"> = {}): CatalogRequest => ({
  context: { requestId: "t", city: "Seattle", occasion: "dinner", lifestyle: "professional", weather: { temperatureC: 16, condition: "Cloudy" }, ...over },
  ...rest,
});
/** Clothing limits, where the engine's request keeps them. */
const without = (...avoidedItems: string[]) => ({ preferences: { avoidedItems } });
const find = (request: CatalogRequest, options: Partial<Parameters<typeof retrieve>[3]> = {}, from: Catalog = catalog) =>
  retrieve(catalogRequestSchema.parse(request), from, store, { asOf: AS_OF, statuses: DRAFTS, ...options });
const piecesOf = (ref: Retrieval["references"][number]): ResolvedPiece[] => {
  const look = catalog.looks.find((l) => l.id === ref.lookId)!;
  return look.versions.find((v) => v.weather === ref.alternative)!.pieces;
};

/** A copy of the catalog with some files changed. */
function changed(edit: (json: (file: string, change: (data: any) => void) => void) => void) {
  const dir = mkdtempSync(join(tmpdir(), "catalog-"));
  cpSync(DEFAULT_CATALOG_DIR, dir, { recursive: true });
  edit((file, change) => {
    const data = JSON.parse(readFileSync(join(dir, file), "utf8"));
    change(data);
    writeFileSync(join(dir, file), JSON.stringify(data));
  });
  return readCatalog(store, dir);
}

describe("the catalog's content", () => {
  it("passes every check, and every look and alternative suits what it claims", () => {
    expect(read.issues).toEqual([]);
    expect(claimIssues(catalog, store)).toEqual([]);
  });

  it("has enough drafts for the stylist to reject a third", () => {
    expect(catalog.looks.length).toBeGreaterThanOrEqual(100);
    expect(new Set(catalog.looks.map((l) => l.idea.id)).size).toBeGreaterThanOrEqual(34);
  });

  it("gives every pilot situation at least the target number of ideas", () => {
    for (const c of situationCoverage(catalog, store, DRAFTS)) expect(c.ideas, `${c.setting} ${c.climate} ${c.presentation}`).toBeGreaterThanOrEqual(TARGET_REFERENCES);
  });

  it("refuses a new color as a new look", () => {
    const { issues } = changed((json) =>
      json("ideas/classic.json", (ideas) => {
        const copy = structuredClone(ideas[0].looks[0]);
        copy.id = "same-look-other-color";
        for (const p of copy.pieces) p.color = "navy";
        ideas[0].looks.push(copy);
      })
    );
    expect(issues.some((i) => i.includes("same-look-other-color differ in only 0 main piece(s)"))).toBe(true);
  });

  it("refuses second tags for a garment the knowledge vocabulary already has", () => {
    const { issues } = changed((json) =>
      json("garments.json", (garments) => {
        const g = garments.find((x: any) => x.id === "wool-scarf");
        g.tags = { category: "accessory", material: "wool", fit: "regular", climates: ["hot"], formality: [1, 5] };
      })
    );
    expect(issues.some((i) => i.startsWith("wool-scarf:") && i.includes("must come from there"))).toBe(true);
  });

  it.each([
    ["a popularity claim", "This is the most popular pairing with these trousers", "claims popularity"],
    ["a trend claim", "Everybody saw this shape on the runway for years", "makes a trend claim"],
    ["a city claim", "New Yorkers wear this shoe with every grey trouser", "city or regional"],
    ["praise with no reason", "A timeless elegant stylish piece", "relies on generic praise words"],
  ])("refuses %s", (_name, why, message) => {
    const { issues } = changed((json) => json("ideas/classic.json", (ideas) => (ideas[0].looks[0].pieces[0].why = why)));
    expect(issues.some((i) => i.includes(message))).toBe(true);
  });
});

describe("approval", () => {
  const look = catalog.looks[0]!;
  const decision = (over = {}) => ({ lookId: look.id, lookHash: look.hash, decision: "approve", reviewer: "stylist-1", decidedOn: "2026-12-25", ...over });
  const status = (r: ReturnType<typeof readCatalog>) => r.catalog!.looks.find((l) => l.id === look.id)!;

  it("retrieves nothing that is not approved unless drafts are asked for", () => {
    const only = changed((json) => json("decisions.json", (d) => d.push(decision()))).catalog!;
    expect(status({ catalog: only, issues: [] }).status).toBe("approved");
    const r = retrieve(ask(), only, store, { asOf: AS_OF });
    expect(r.outcome).toBe("fallback");
    expect(r.filteredOut.every((f) => f.lookId === look.id)).toBe(true);
  });

  it("is void once the look, its idea or a garment in it changes", () => {
    const theme = `ideas/${look.idea.theme}.json`;
    const editLook = (change: (idea: any, l: any) => void) =>
      changed((json) => {
        json("decisions.json", (d) => d.push(decision()));
        json(theme, (ideas) => ideas.forEach((i: any) => i.looks.forEach((l: any) => l.id === look.id && change(i, l))));
      });
    for (const r of [editLook((_i, l) => (l.note += " Edited.")), editLook((i) => (i.why += " Edited.")), changed((json) => {
      json("decisions.json", (d) => d.push(decision()));
      json("garments.json", (g) => (g.find((x: any) => x.id === look.versions[0]!.pieces[0]!.garmentId).silhouette = "another shape"));
    })]) {
      expect(status(r)).toMatchObject({ status: "draft", changedSinceReview: true });
    }
  });

  it("survives a change to the engine's tags, which the reviewer never reads", () => {
    const own = new Set(JSON.parse(readFileSync(join(DEFAULT_CATALOG_DIR, "garments.json"), "utf8")).filter((g: any) => g.tags).map((g: any) => g.id));
    const l = catalog.looks.find((x) => x.versions[0]!.pieces.some((p) => own.has(p.garmentId)))!;
    const id = l.versions[0]!.pieces.find((p) => own.has(p.garmentId))!.garmentId;
    const retag = (tags: object) =>
      changed((json) => {
        json("decisions.json", (d) => d.push({ ...decision(), lookId: l.id, lookHash: l.hash }));
        json("garments.json", (gs) => Object.assign(gs.find((g: any) => g.id === id).tags, tags));
      }).catalog!.looks.find((x) => x.id === l.id)!.status;
    expect(retag({ formality: [1, 5], protects: ["wind"] })).toBe("approved");
    expect(retag({ material: "another fabric" })).toBe("draft"); // the sheet and the page show it
  });

  it("takes the latest decision", () => {
    const r = changed((json) => json("decisions.json", (d) => d.push(decision(), decision({ decision: "reject" }))));
    expect(status(r).status).toBe("rejected");
    expect(find(ask(), { target: 200 }, r.catalog!).references.some((x) => x.lookId === look.id)).toBe(false);
  });

  it("never stores a person's name or comments, because the repository is public", () => {
    const issues = (over: object) => changed((json) => json("decisions.json", (d) => d.push(decision(over)))).issues.join();
    expect(issues({ reviewer: "Jane Doe" })).toContain("never a name");
    expect(issues({ decision: "reject", reason: "Too plain" })).toContain("reason");
  });
});

/** What a garment is called and made of. "Vegan leather" is not leather, and only that exact phrase is excused. */
const madeOf = (p: ResolvedPiece) => `${p.type} | ${p.material}`.replace(/\bvegan leather\b/g, "");

describe("retrieval", () => {
  // Written from the garments' own fields, not with the filter's code, so a mistake in the filter shows.
  const OCCASIONS: [string, number, number][] = [["office day", 3, 4], ["client meeting", 4, 4], ["weekend errands", 1, 2], ["casual hangout", 2, 3], ["dinner", 2, 4], ["date night", 2, 4], ["graduation", 3, 5], ["concert", 2, 4], ["road trip", 2, 3]];
  const WEATHER = [
    { temperatureC: 10, condition: "Rainy" }, { temperatureC: 3, condition: "Light rain" }, { temperatureC: 2, condition: "Cloudy" }, { temperatureC: -4, condition: "Snow" },
    { temperatureC: 9, condition: "Windy" }, { temperatureC: 16, condition: "Partly cloudy" }, { temperatureC: 24, condition: "Clear" }, { temperatureC: 32, condition: "Sunny" },
  ];
  const LIMITS: { name: string; avoidedColors?: string[]; avoidedItems?: string[]; keepCovered?: ("arms" | "legs")[]; bad?: (p: ResolvedPiece) => boolean; says?: RegExp }[] = [
    { name: "none" },
    { name: "no leather", avoidedItems: ["leather"], bad: (p) => /leather|suede|shearling/.test(madeOf(p)), says: /leather|suede/ },
    { name: "no wool", avoidedItems: ["no wool please"], bad: (p) => /wool|merino|cashmere|tweed|flannel|boucle/.test(p.type + p.material) },
    { name: "no heels, skirts or dresses", avoidedItems: ["heels", "skirts", "dresses"], bad: (p) => /heel|pumps|skirt|dress/.test(p.type), says: /\bheels?\b|\bskirt/ },
    { name: "covered", keepCovered: ["arms", "legs"] },
    { name: "no black or blue", avoidedColors: ["black", "blue"], bad: (p) => /black|blue|navy|indigo|cobalt|\bink\b/.test(p.color), says: /\bblack\b|\bblue\b|\bnavy\b/ },
  ];

  it("breaks no filter in the whole matrix", () => {
    let requests = 0;
    let references = 0;
    const problems: string[] = [];
    for (const [occasion, lo, hi] of OCCASIONS)
      for (const weather of WEATHER)
        for (const gender of ["female", "male", undefined])
          for (const limit of LIMITS) {
            requests++;
            const r = find(ask({ occasion, weather, ...(gender && { demographics: { genderExpression: gender } }), preferences: { avoidedColors: limit.avoidedColors, avoidedItems: limit.avoidedItems, keepCovered: limit.keepCovered } }), { target: 200 });
            for (const ref of r.references) {
              references++;
              const p = piecesOf(ref);
              const no = (what: string) => problems.push(`${occasion}, ${weather.temperatureC} ${weather.condition}, ${gender}, ${limit.name}: ${ref.lookId} ${ref.alternative ?? ""} ${what}`);
              const outer = p.filter((g) => g.category === "outerwear" && g.layer === "outer");
              const shoes = p.filter((g) => g.category === "footwear");
              const resists = (gs: ResolvedPiece[], need: "rain" | "cold" | "wind") => gs.length > 0 && gs.every((g) => g.tags.protects?.includes(need));
              if (/rain|snow/i.test(weather.condition) && !(resists(outer, "rain") && resists(shoes, "rain"))) no("is not dry");
              if (weather.temperatureC < 5 && !resists(outer, "cold")) no("has no warm coat");
              if (weather.condition === "Windy" && !resists(outer, "wind")) no("lets the wind through");
              if (weather.temperatureC >= 13 && outer.some((g) => !g.tags.climates.some((c) => ["mild", "warm", "hot"].includes(c)))) no("has a winter coat on a mild day");
              if (ref.alternative === "rain" && !/rain|snow|wind/i.test(weather.condition)) no("wears its rain version on a dry day");
              if (weather.condition === "Snow" && !/boot/.test(shoes[0]!.type)) no("has no boots");
              if (p.some((g) => g.category !== "accessory" && (g.tags.formality[0] > hi || g.tags.formality[1] < lo))) no("has the wrong formality");
              if (weather.temperatureC >= 21 && p.some((g) => /tweed|cashmere|velvet|cable|chunky/.test(g.type))) no("is too heavy");
              if (limit.bad && p.some(limit.bad)) no("uses something excluded");
              const look = catalog.looks.find((l) => l.id === ref.lookId)!;
              if (limit.says?.test([look.look.title, ...Object.values(look.idea), ...p.map((g) => g.why)].join(" ").toLowerCase())) no("still talks about something excluded");
              const lower = p.find((g) => g.category === "bottom") ?? p.find((g) => g.category === "dress")!;
              if (weather.temperatureC < 5 && lower.hem !== "full" && !p.some((g) => /tights|knee-high/.test(g.type))) no("leaves legs bare in the cold");
              if (limit.keepCovered && lower.hem !== "full") no("doesn't keep the legs covered");
              if (limit.keepCovered && p.some((g) => (g.category === "dress" || (g.category === "top" && g.layer === "base")) && g.sleeve !== "long")) no("doesn't keep the arms covered");
              const range = catalog.looks.find((l) => l.id === ref.lookId)!.look.presentation;
              if (range !== "either" && range !== { female: "womens", male: "menswear" }[gender ?? ""]) no(`is from the ${range} range`);
            }
          }
    expect(problems).toEqual([]);
    expect(requests).toBe(1296);
    expect(references).toBeGreaterThan(1000); // the checks above ran on something
  });

  it("serves all 12 pilot requests from at least three ideas", () => {
    const results = runPilot(catalog, store, DRAFTS, AS_OF);
    expect(results).toHaveLength(12);
    expect(results.filter((r) => !r.passed).map((r) => r.id)).toEqual([]);
    expect(new Set(loadPilotRequests().map((p) => p.request.context.city.replace(" City", "")))).toEqual(new Set(["Seattle", "New York", "Los Angeles"]));
  });

  it("never repeats an idea, or a lower shape with the same kind of color idea", () => {
    for (const { request } of loadPilotRequests()) {
      const { references } = find(request);
      expect(references.length).toBeLessThanOrEqual(TARGET_REFERENCES);
      expect(new Set(references.map((r) => r.ideaId)).size).toBe(references.length);
      const shapes = references.map((r) => `${lowerShape(piecesOf(r))}|${catalog.looks.find((l) => l.id === r.lookId)!.idea.colorKind}`);
      expect(new Set(shapes).size).toBe(shapes.length);
    }
  });

  it("gives the same answer whatever the age or city", () => {
    const base = find(ask());
    expect(find(ask({ city: "New York" }))).toEqual(base);
    expect(find(ask({ demographics: { ageRange: "66+" } }))).toEqual(base);
  });

  it("puts what the person stated above what was learned", () => {
    const taste = profile([leaning("lowerBody.family", "jeans", "confirmed", 5)]);
    const first = (r: Retrieval) => r.references[0]!;
    expect(first(find(ask({ occasion: "casual hangout", taste }))).reasons.join()).toContain("picked before");
    const both = first(find(ask({ occasion: "casual hangout", taste, preferences: { preferredAesthetics: ["artistic-minimal"] } })));
    expect(both.reasons.join()).toContain("Matches the style asked for");
  });

  it("uses an alternative only when the changed outfit passes everything itself", () => {
    const rainy = { weather: { temperatureC: 10, condition: "Rainy" }, demographics: { genderExpression: "female" } };
    const at = (...limits: string[]) => find(ask({ ...rainy, ...without(...limits) }), { target: 200 });
    const rescued = at().references.find((r) => r.alternative === "rain")!;
    const as = catalog.looks.find((l) => l.id === rescued.lookId)!;
    expect(as.versions[0]!.pieces).not.toEqual(piecesOf(rescued));
    // Excluding the piece that made it rainproof takes the look away again.
    const added = piecesOf(rescued).find((p) => !as.versions[0]!.pieces.some((b) => b.garmentId === p.garmentId))!;
    expect(at(added.type).references.some((r) => r.lookId === rescued.lookId && r.alternative === "rain")).toBe(false);
  });

  it("covers the everyday and social plans the app offers", () => {
    for (const occasion of ["Birthday dinner", "Holiday party", "Party", "Dancing", "Concert", "Volunteering", "Travel day", "Studying", "Coffee", "Kids\u2019 game"]) expect(find(ask({ occasion })).outcome, occasion).toBe("references");
  });
  it.each([
    ["someone who may be under 18", ask({ demographics: { ageRange: "15-18" } }), "may_be_under_18"],
    ["a formal event", ask({ occasion: "black-tie gala" }), "occasion_not_covered"],
    ["sport", ask({ occasion: "morning run" }), "occasion_not_covered"],
    ["an occasion it can't read", ask({ occasion: "zzz" }), "occasion_not_covered"],
    ["too few matches", ask(without("leather", "wool", "cotton", "synthetics")), "too_few_references"],
  ])("falls back for %s", (_name, request, reason) => {
    expect(find(request)).toMatchObject({ outcome: "fallback", fallbackReason: reason, references: [] });
  });

  it("makes no gendered choice when none is stated", () => {
    expect(rangeOf(ask())).toBe("either");
    expect(rangeOf(ask({ demographics: { genderExpression: "non-binary" } }))).toBe("either");
    expect(rangeOf(ask({ demographics: { genderExpression: "male" } }, { presentation: "any" }))).toBe("any");
    for (const r of find(ask()).references) expect(catalog.looks.find((l) => l.id === r.lookId)!.look.presentation).toBe("either");
    expect(MIN_REFERENCES).toBe(3);
  });
});

describe("keeping covered", () => {
  const lower = (r: Retrieval) => r.references.map((ref) => piecesOf(ref).find((p) => p.category === "bottom" || p.category === "dress")!);
  it("follows the engine's rule, however it is said", () => {
    const cold = { weather: { temperatureC: 2, condition: "Cloudy" }, demographics: { genderExpression: "female" } };
    const loose = find(ask(cold), { target: 200 });
    expect(lower(loose).some((p) => p.hem === "midi")).toBe(true); // tights are warm enough
    for (const over of [{ ...cold, preferences: { keepCovered: ["legs" as const] } }, { ...cold, occasion: "dinner, keep my legs covered" }, { ...cold, ...without("no bare legs") }]) {
      const r = find(ask(over), { target: 200 });
      expect(r.outcome).toBe("references");
      expect(new Set(lower(r).map((p) => p.hem))).toEqual(new Set(["full"])); // but tights don't cover
    }
  });
  it("takes sleeves and hems from the knowledge vocabulary where it has them", () => {
    const { issues } = changed((json) => json("garments.json", (gs) => { gs.find((g: any) => g.id === "striped-cotton-knit").sleeve = "long"; }));
    expect(issues.join()).toContain("striped-cotton-knit: the knowledge vocabulary gives its sleeve");
  });
});

describe("the clothing range", () => {
  const range = (genderExpression: string) => rangeOf(ask({ demographics: { genderExpression } }));
  it("reads a stated gender the way the engine does, however it is worded", () => {
    for (const g of ["female", "Woman", "Women's", "femme", "a trans woman", "mostly feminine"]) expect(range(g), g).toBe("womens");
    for (const g of ["male", "Man", "Men's", "masc", "a trans man", "mostly masculine"]) expect(range(g), g).toBe("menswear");
  });
  it("takes neither range from a mixed, denied or missing answer", () => {
    for (const g of ["non-binary", "nonbinary", "prefer-not-to-say", "not feminine", "not a man", "feminine and masculine", "androgynous", "zzz"]) expect(range(g), g).toBe("either");
  });
});

describe("exclusions", () => {
  const removes = (phrase: string) => {
    const x = readExclusion(phrase);
    return new Set(catalog.looks.flatMap((l) => l.versions.flatMap((v) => v.pieces)).filter(x.test).map((p) => p.type));
  };
  it("covers what a person means, not only the word", () => {
    for (const t of ["fine merino turtleneck", "boxy tweed jacket", "double-faced wool coat", "wool scarf"]) expect(removes("wool")).toContain(t);
    for (const t of ["suede loafers", "slim leather belt", "shearling-lined canvas chore coat"]) expect(removes("no leather")).toContain(t);
    expect(removes("silk")).toContain("embroidered satin bomber"); // the fabric is not stated, so it may be silk
    expect(removes("heels")).toContain("treated heeled ankle boots");
    expect(removes("cords")).toEqual(new Set(["corduroy blazer", "corduroy midi skirt", "corduroy trousers", "flared corduroy trousers"]));
    expect(removes("wool")).not.toContain("cotton poplin shirt");
  });
  it("keeps vegan leather for someone who avoids leather, unless they rule that out too", () => {
    expect(removes("leather")).not.toContain("vegan leather loafers");
    expect(removes("vegan")).not.toContain("vegan leather loafers");
    expect(removes("faux leather")).toContain("vegan leather loafers");
  });
  it("doesn't mistake a set phrase for the garment inside it", () => {
    expect(removes("dress shoes")).toEqual(new Set());
    expect(removes("button-down shirts")).toEqual(new Set());
    expect(removes("cap sleeves")).toEqual(new Set());
    expect(removes("tie-dye")).toEqual(new Set());
    expect(removes("animal print")).not.toContain("wool peacoat");
    expect(removes("shorts")).toEqual(new Set());
    expect(find(ask(without("dress shoes"))).exclusionsReadLiterally).toEqual(["dress shoes"]);
    // The plain words still work.
    expect(removes("dresses")).toContain("jersey wrap dress");
    expect(removes("no dress")).toContain("jersey wrap dress");
    expect(removes("down")).toContain("bonded technical down coat");
    expect(removes("caps")).toContain("ribbed wool beanie");
    expect(removes("animal products")).toContain("wool peacoat");
    expect(removes("turtle necks")).toContain("fine merino turtleneck");
    expect(removes("hooded jackets")).toContain("water-resistant hooded puffer jacket");
    expect(removes("t-shirts")).toContain("boxy cotton tee");
  });
  it("says when a phrase was read word for word", () => {
    expect(find(ask(without("wool", "toggles"))).exclusionsReadLiterally).toEqual(["toggles"]);
  });
  it("reads every part of a phrase that names several things", () => {
    const rainy = { occasion: "office day", weather: { temperatureC: 10, condition: "Rainy" } };
    for (const exclude of [["no wool or leather"], ["wool, leather"], ["Leather/wool"]]) {
      const r = find(ask({ ...rainy, occasion: "dinner", ...without(...exclude) }, { presentation: "any" }), { target: 200 });
      const kept = r.references.flatMap(piecesOf);
      expect(kept.filter((p) => /wool|merino|cashmere|tweed|leather|suede/.test(madeOf(p))), exclude.join()).toEqual([]);
      expect(r.filteredOut, exclude.join()).toEqual(find(ask({ ...rainy, occasion: "dinner", ...without("wool", "leather") }, { presentation: "any" }), { target: 200 }).filteredOut);
    }
    expect(find(ask(without("wool or toggles"))).exclusionsReadLiterally).toEqual(["toggles"]);
    // A fabric with a garment means that garment in that fabric, as everywhere in the engine.
    expect(removes("leather boots")).toContain("lug-sole leather boots");
    expect(removes("leather boots")).not.toContain("rubber chelsea rain boots");
    expect(removes("leather boots")).not.toContain("slim leather belt");
  });
  it("has enough drafts for people who avoid leather, wool or all animal materials", () => {
    const short: string[] = [];
    for (const limit of ["leather", "wool", "vegan"])
      for (const occasion of ["office day", "casual hangout", "dinner"])
        for (const genderExpression of ["female", "male"])
          for (const weather of [{ temperatureC: 2, condition: "Cloudy" }, { temperatureC: 16, condition: "Cloudy" }, { temperatureC: 10, condition: "Rainy" }, { temperatureC: 3, condition: "Rainy" }]) {
            const n = find(ask({ occasion, weather, demographics: { genderExpression }, ...without(limit) })).references.length;
            if (n < 5) short.push(`${limit}, ${occasion}, ${genderExpression}, ${weather.temperatureC} ${weather.condition}: ${n}`);
          }
    expect(short).toEqual([]);
  });
  it("honors a limit said in the occasion", () => {
    const r = find(ask({ occasion: "dinner, no heels, no boots" }, { presentation: "any" }), { target: 200 });
    expect(r.outcome).toBe("references");
    expect(r.references.flatMap(piecesOf).filter((p) => /heel|pumps|boots/.test(p.type))).toEqual([]);
  });
  it("covers the shades of a color given as an exclusion", () => {
    const listed = find(ask(without("no blue")), { target: 200 });
    expect(listed.references.length).toBeGreaterThan(0);
    expect(listed.references.flatMap(piecesOf).filter((p) => /blue|navy|indigo|cobalt/.test(p.color))).toEqual([]);
    // The same looks go, whichever list the color was in.
    expect(listed.filteredOut.map((x) => x.lookId)).toEqual(find(ask({ preferences: { avoidedColors: ["blue"] } }), { target: 200 }).filteredOut.map((x) => x.lookId));
  });
  it("finds a color in a sentence only as a whole word", () => {
    for (const word of ["measured", "tapered", "textured", "structured"]) expect(isShadeOf(`a ${word} shape`, "red"), word).toBe(false);
    expect(isShadeOf("powder pink", "ink")).toBe(false);
    expect(isShadeOf("it stands apart", "tan")).toBe(false);
    for (const text of ["two reds together", "a reddish brown", "burgundy at the foot"]) expect(isShadeOf(text, "red"), text).toBe(true);
    // Only white, stone and ecru, but its reason says "measured".
    const r = find(ask({ occasion: "office day", preferences: { avoidedColors: ["red"] } }), { target: 200 });
    expect(r.filteredOut.find((f) => f.lookId === "ecru-shirt-stone-jacket")?.codes ?? []).not.toContain("avoided_color");
  });
  it("reads a color family from its name, but a shade as itself", () => {
    expect(isShadeOf("dark navy", "blue")).toBe(true);
    expect(isShadeOf("charcoal", "gray")).toBe(true);
    expect(isShadeOf("mid blue", "navy")).toBe(false);
    expect(isShadeOf("tan", "blue")).toBe(false);
  });
});

describe("the review sheet", () => {
  const rows = parseCsv(reviewSheet(catalog, store));
  const filled = (fill: (row: string[], i: number) => void, reviewer = "stylist-1") => {
    const copy = structuredClone(rows);
    copy.slice(1).forEach(fill);
    return readReview(toCsv(copy[0]!, copy.slice(1)), catalog, reviewer, "2026-12-25");
  };
  it("has one row per look and comes back as decisions", () => {
    expect(rows).toHaveLength(catalog.looks.length + 1);
    const r = filled((row, i) => ([row[0], row[1]] = i === 0 ? ["Approved", ""] : i === 1 ? ["reject", "Shoes, \"too\" heavy\nfor this"] : ["", ""]));
    expect(r.issues).toEqual([]);
    expect(r.decisions.map((d) => d.decision)).toEqual(["approve", "reject"]);
    expect(JSON.stringify(r)).not.toContain("heavy");
    expect(r.undecided).toBe(catalog.looks.length - 2);
  });
  it.each([[";"], ["\t"]])("reads a sheet saved with %j between cells", (separator) => {
    const copy = rows.map((r) => [...r]);
    copy[1]![0] = "approve";
    copy[2]!.splice(0, 2, "reject", 'Too "plain"; and, dull');
    const text = copy.map((r) => r.map((c) => (/["\n;\t]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(separator)).join("\r\n");
    const r = readReview(text, catalog, "stylist-1", "2026-12-25");
    expect([r.issues, r.decisions.map((d) => d.decision), r.undecided]).toEqual([[], ["approve", "reject"], catalog.looks.length - 2]);
  });
  it("says what to do with a spreadsheet file that isn't CSV", () => {
    expect(readReview("PK\u0003\u0004", catalog, "stylist-1", "2026-12-25").issues.join()).toContain("save it as CSV");
  });
  it("refuses a reviewer's name", () => {
    const r = filled((row, i) => i === 0 && (row[0] = "approve"), "Jane Doe");
    expect(r.decisions).toEqual([]);
    expect(r.issues.join()).toContain("never a name");
  });
  it.each([
    ["an out-of-date look", (row: string[]) => ((row[0] = "approve"), (row[row.length - 1] = "0".repeat(16))), "changed after this sheet"],
    ["a rejection without a reason", (row: string[]) => (row[0] = "reject"), "needs a reason"],
    ["a word it doesn't know", (row: string[]) => (row[0] = "maybe"), "Invalid enum value"],
  ])("records nothing when it finds %s", (_name, spoil, message) => {
    const r = filled((row, i) => (i === 0 ? (row[0] = "approve") : i === 1 && spoil(row)));
    expect(r.decisions).toEqual([]);
    expect(r.issues.join()).toContain(message);
  });
});

describe("the preview page", () => {
  it("can draw every color, says the pictures are not photos, and approves nothing", () => {
    const colors = new Set(catalog.looks.flatMap((l) => l.versions.flatMap((v) => v.pieces.map((p) => p.color))));
    expect([...colors].filter((c) => diagramColors(c).length === 0)).toEqual([]);
    const html = previewPage(catalog, store);
    expect(html).toContain("not photos");
    expect(html).not.toContain("/*CATALOG*/");
    expect(html.match(/<\/script>/g)).toHaveLength(1);
    expect(html).not.toMatch(/<img/);
  });
});

it("needs no keys: nothing in src/catalog imports config", () => {
  const src = resolve(__dirname, "../../src");
  for (const file of [...tsFilesIn(join(src, "catalog")), join(src, "scripts/catalog.ts")]) {
    expect([...importGraph(file)].filter((f) => f.endsWith("utils/config.ts")), file).toEqual([]);
  }
});
