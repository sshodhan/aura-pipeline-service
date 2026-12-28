import { describe, expect, it } from "vitest";

import GARMENT_FAMILIES from "../../src/engine/data/garment-families-1.json";
import PASS_WORDS from "../../src/engine/data/pass-words-1.json";
import { FAMILIES, SILHOUETTES, TASTE_CONTRACT_ID, UNSPECIFIED, type TasteField } from "../../src/engine/taste";
import { vocabulary } from "../../src/engine/taste-signals";
import {
  GARMENT_FAMILIES_ID,
  classifyFamily,
  classifySilhouettes,
  consumerSlots,
  fieldOf,
  garmentAxisValue,
  hasPassedTrait,
  hasTrait,
  outfitAxisValue,
  outfitHas,
  outfitHasPassed,
  traitsOf,
  type GarmentLike,
} from "../../src/engine/traits";
import { store } from "./engine-helpers";

// Phase 5, taste loop S1: garment-families-1 mirrors the app's classifier (docs/TASTE_PROFILE_CONTRACT.md).
// The expected families are written out by hand, so a changed word list fails here instead of agreeing with itself.

const FAMILY_CASES: Record<TasteField, [text: string, family: string][]> = {
  baseLayer: [
    ["Black slip dress", "dress"],
    ["White dress shirt", "shirt"],
    ["White dress-shirt", "shirt"],
    ["Black bodysuit", "bodysuit"],
    ["Ribbed body suit", "bodysuit"],
    ["Grey zip hoodie", "hoodie"],
    ["Grey hooded sweatshirt", "hoodie"],
    ["Navy sweatshirt", "sweatshirt"],
    ["Knit polo", "polo"],
    ["White t-shirt", "tee"],
    ["White T shirt", "tee"],
    ["Boxy cotton tee", "tee"],
    ["Merino cardigan", "cardigan"],
    ["Knit vest", "vest"],
    ["Linen waistcoat", "vest"],
    ["Oxford cotton shirt", "shirt"],
    ["Silk blouse", "shirt"],
    ["Chambray button-down", "shirt"],
    ["Poplin button up", "shirt"],
    ["Ribbed tank", "tank"],
    ["Silk camisole", "tank"],
    ["Lace cami", "tank"],
    ["Merino crewneck sweater", "knit"],
    ["Wool jumper", "knit"],
    ["Cashmere pullover", "knit"],
    ["Fine merino turtleneck", "knit"],
    ["Black roll-neck", "knit"],
    ["Fine knit", "knit"],
    ["Satin top", "top"],
  ],
  lowerBody: [
    ["Linen shorts", "shorts"],
    ["Pleated midi skirt", "skirt"],
    ["Black leggings", "leggings"],
    ["Running tights", "leggings"],
    ["Cotton joggers", "joggers"],
    ["Grey sweatpants", "joggers"],
    ["Knit track pants", "joggers"],
    ["Dark straight jeans", "jeans"],
    ["Cotton chinos", "chinos"],
    ["Wide-leg wool trousers", "trousers"],
    ["Cream wide-leg pants", "trousers"],
    ["Wool slacks", "trousers"],
    ["Linen culottes", "trousers"],
    ["Silk palazzos", "trousers"],
    ["Knit dress", "dress"],
    ["Utility jumpsuit", "jumpsuit"],
    ["Denim overalls", "jumpsuit"],
    ["Canvas dungarees", "jumpsuit"],
  ],
  outerwear: [
    ["Cropped bolero", "bolero"],
    ["Linen-silk blazer", "blazer"],
    ["Navy suit jacket", "blazer"],
    ["Chunky cardigan", "cardigan"],
    ["Flannel overshirt", "overshirt"],
    ["Wool shacket", "overshirt"],
    ["Zip hoodie", "hoodie"],
    ["Quilted vest", "vest"],
    ["Down gilet", "vest"],
    ["Nylon bomber jacket", "bomber"],
    ["Cotton gabardine trench coat", "trench"],
    ["Hooded parka", "parka"],
    ["Hooded puffer jacket", "puffer"],
    ["Light down jacket", "puffer"],
    ["Camel wool coat", "coat"],
    ["Wool overcoat", "coat"],
    ["Navy peacoat", "coat"],
    ["Waxed field jacket", "jacket"],
    ["Technical shell", "jacket"],
    ["Nylon windbreaker", "jacket"],
    ["Merino v-neck sweater", "knit"],
  ],
  footwear: [
    ["Leather slingbacks", "slingbacks"],
    ["Black sling-back heels", "slingbacks"],
    ["Patent Mary Janes", "mary-janes"],
    ["Velvet mary-jane flats", "mary-janes"],
    ["Clean leather sneakers", "sneakers"],
    ["White trainers", "sneakers"],
    ["Knit running shoes", "sneakers"],
    ["Athletic shoes", "sneakers"],
    ["Chelsea boots", "boots"],
    ["Suede loafers", "loafers"],
    ["Suede moccasins", "loafers"],
    ["Leather oxfords", "lace-ups"],
    ["Suede derbies", "lace-ups"],
    ["Leather brogues", "lace-ups"],
    ["Black dress shoes", "lace-ups"],
    ["Ballet flats", "flats"],
    ["Satin ballerinas", "flats"],
    ["Leather sandals", "sandals"],
    ["Rubber slides", "sandals"],
    ["Suede mules", "mules"],
    ["Block heels", "heels"],
    ["Kitten heel", "heels"],
    ["Black pumps", "heels"],
    ["Satin stilettos", "heels"],
  ],
};

const SILHOUETTE_CASES: [text: string, silhouettes: string[]][] = [
  ["Slim cotton shirt", ["fitted"]],
  ["Skinny jeans", ["fitted"]],
  ["Fitted tee", ["fitted"]],
  ["Relaxed linen shirt", ["relaxed"]],
  ["Loose knit", ["relaxed"]],
  ["Oversized hoodie", ["oversized"]],
  ["Wide-leg trousers", ["wide"]],
  ["Wide leg pants", ["wide"]],
  ["Silk palazzo pants", ["wide"]],
  ["Straight jeans", ["straight"]],
  ["Straight-leg chinos", ["straight"]],
  ["Flared jeans", ["flared"]],
  ["Bootcut denim jeans", ["flared"]],
  ["Tapered joggers", ["tapered"]],
  ["Crewneck sweater", ["crew"]],
  ["Crew-neck tee", ["crew"]],
  ["Round neck top", ["crew"]],
  ["Merino v-neck sweater", ["vneck"]],
  ["Fine merino turtleneck", ["turtleneck"]],
  ["Black roll neck", ["turtleneck"]],
  ["Single-breasted blazer", ["single"]],
  ["Double breasted coat", ["double"]],
  ["Boxy cotton shirt", []],
  ["Wide belt", []],
];

describe("garment-families-1: families (table-driven, every family)", () => {
  for (const [field, cases] of Object.entries(FAMILY_CASES) as [TasteField, [string, string][]][]) {
    it.each(cases)(`${field}: %s → %s`, (text, family) => expect(classifyFamily(text, field)).toBe(family));
  }

  it("covers every family the contract lists", () => {
    for (const field of Object.keys(FAMILIES) as TasteField[]) {
      expect(new Set(FAMILY_CASES[field].map(([, f]) => f)), field).toEqual(new Set(FAMILIES[field]));
    }
  });

  it("matches whole words only, in any case", () => {
    expect(classifyFamily("SUEDE LOAFERS", "footwear")).toBe("loafers");
    expect(classifyFamily("steel-toe shoe", "footwear")).toBe(UNSPECIFIED);
    expect(classifyFamily("teeth-print", "baseLayer")).toBe(UNSPECIFIED);
    expect(classifyFamily("stopwatch", "baseLayer")).toBe(UNSPECIFIED);
  });

  it("leaves anything the app doesn't name unspecified, instead of guessing", () => {
    for (const [text, field] of [["Canvas high-tops", "footwear"], ["Leather derby shoes", "footwear"], ["Cotton mac", "outerwear"], ["Cotton henley", "baseLayer"], ["", "lowerBody"]] as const) {
      expect(classifyFamily(text, field), text).toBe(UNSPECIFIED);
    }
  });
});

describe("garment-families-1: silhouettes (table-driven, every value)", () => {
  it.each(SILHOUETTE_CASES)("%s → %j", (text, silhouettes) => expect(classifySilhouettes(text)).toEqual(silhouettes));

  it("covers every silhouette the contract lists", () => {
    expect(new Set(SILHOUETTE_CASES.flatMap(([, s]) => s))).toEqual(new Set(SILHOUETTES));
  });

  it("gives at most one value per group, and one from each group that matches", () => {
    expect(classifySilhouettes("Slim relaxed straight tapered crewneck v-neck double-breasted")).toEqual(["fitted", "straight", "crew", "double"]);
  });
});

describe("garment-families-1: the data file", () => {
  it("is versioned, draft and tied to the taste contract", () => {
    expect(GARMENT_FAMILIES_ID).toBe("garment-families-1");
    expect(GARMENT_FAMILIES).toMatchObject({ status: "draft", contract: TASTE_CONTRACT_ID });
  });
});

describe("service garments in the app's terms", () => {
  const g = (category: GarmentLike["category"], type: string, extra: Partial<GarmentLike> = {}): GarmentLike => ({ category, type, ...extra });

  it("maps each category and layer to the app's field; accessories fill none", () => {
    expect(fieldOf(g("top", "tee", { layer: "base" }))).toBe("baseLayer");
    expect(fieldOf(g("top", "sweater", { layer: "mid" }))).toBe("outerwear");
    expect(fieldOf(g("dress", "knit dress"))).toBe("baseLayer");
    expect(fieldOf(g("bottom", "jeans"))).toBe("lowerBody");
    expect(fieldOf(g("outerwear", "coat", { layer: "outer" }))).toBe("outerwear");
    expect(fieldOf(g("footwear", "boots"))).toBe("footwear");
    expect(fieldOf(g("accessory", "wool scarf"))).toBeNull();
  });

  it("reads the fit and silhouette fields along with the type", () => {
    const trousers = g("bottom", "wool trousers", { fit: "relaxed", silhouette: "wide-leg" });
    expect(traitsOf(trousers, "lowerBody")).toEqual({ family: "trousers", silhouettes: ["relaxed", "wide"] });
    expect(garmentAxisValue(trousers, "lowerBody.silhouette")).toBe("relaxed+wide");
    expect(hasTrait(trousers, "lowerBody.silhouette", "wide")).toBe(true);
    expect(hasTrait(trousers, "lowerBody.silhouette", UNSPECIFIED)).toBe(false);
    expect(hasTrait(trousers, "footwear.family", "trousers")).toBe(false);
  });

  it("fills the lower body with a dress when there is no bottom, and outerwear with the mid layer when there is no outer one", () => {
    const dress = [g("dress", "knit dress"), g("outerwear", "cardigan", { layer: "mid" }), g("footwear", "boots")];
    expect(consumerSlots(dress).lowerBody?.type).toBe("knit dress");
    expect(outfitHas(dress, "lowerBody.family", "dress")).toBe(true);
    expect(outfitAxisValue(dress, "outerwear.family")).toBe("cardigan");
    const layered = [...dress, g("outerwear", "wool coat", { layer: "outer" })];
    expect(outfitAxisValue(layered, "outerwear.family")).toBe("coat");
    expect(outfitAxisValue([g("bottom", "jeans")], "footwear.family")).toBeNull();
  });

  it("measures the vocabulary the app's words can't name (a contract question, not a code gap)", () => {
    const unspecified = vocabulary(store)
      .filter((x) => fieldOf(x) && traitsOf(x, fieldOf(x)!).family === UNSPECIFIED)
      .map((x) => x.type);
    expect(unspecified).toHaveLength(20);
    expect(unspecified).toEqual(expect.arrayContaining(["leather derby shoes", "canvas high-tops", "cashmere crewneck", "water-repellent cotton mac"]));
    expect(unspecified.filter((t) => /jeans|trousers|chinos|shorts/.test(t))).toEqual([]);
  });
});

// A pass must cover what a person would call that garment, even when the app's lists can't name it (BUG-20261224-79c0).
describe("pass-words-1: what a pass covers beyond the app's words", () => {
  const nameable = vocabulary(store).filter((x) => fieldOf(x));
  const unnamed = nameable.filter((x) => traitsOf(x, fieldOf(x)!).family === UNSPECIFIED);
  const covers = (x: GarmentLike) => FAMILIES[fieldOf(x)!].filter((f) => hasPassedTrait(x, `${fieldOf(x)!}.family`, f));

  it("covers the vocabulary garments a person would plainly call that, and leaves the ambiguous ones alone", () => {
    expect(Object.fromEntries(unnamed.map((x) => [x.type, covers(x).join("+")]))).toEqual({
      "water-resistant trail runners": "sneakers",
      "canvas high-tops": "sneakers",
      "leather derby shoes": "lace-ups",
      "cashmere crewneck": "knit",
      "fine-gauge merino crewneck": "knit",
      "silk bias-cut gown": "dress",
      "long-sleeve column evening gown": "dress",
      "long-sleeve velvet evening gown": "dress",
      "asymmetric crepe evening gown": "dress",
      "lightweight linen duster": "coat",
      "water-repellent cotton mac": "coat",
      "water-repellent cotton anorak": "jacket",
      "packable nylon anorak": "jacket",
      "brushed cotton henley": "",
      "merino base layer": "",
      "technical running long-sleeve": "",
      "performance half-zip": "",
      "rubber-soled leather boat shoes": "",
      "rubber-soled canvas deck shoes": "",
      "canvas espadrilles": "",
    });
  });

  it("changes nothing the app's lists can name, and never lends a leaning a garment", () => {
    for (const x of nameable) {
      const axis = `${fieldOf(x)!}.family` as const;
      const family = traitsOf(x, fieldOf(x)!).family;
      if (family !== UNSPECIFIED) expect(covers(x), x.type).toEqual(x.type === "water-resistant sneaker boots" ? ["sneakers", "boots"] : [family]);
      else for (const f of FAMILIES[fieldOf(x)!]) expect(hasTrait(x, axis, f), `${x.type} ${f}`).toBe(false);
    }
    for (const type of ["water-resistant sneaker boots", "suede sneaker boot"]) {
      // A person would call these both, so either pass covers them. The app still calls the first one boots.
      expect(hasPassedTrait({ category: "footwear", type }, "footwear.family", "sneakers"), type).toBe(true);
      expect(hasPassedTrait({ category: "footwear", type }, "footwear.family", "boots"), type).toBe(true);
      expect(hasTrait({ category: "footwear", type }, "footwear.family", "sneakers"), type).toBe(false);
    }
    const boots = { category: "footwear", type: "high-top leather boots" } as const;
    expect(hasPassedTrait(boots, "footwear.family", "sneakers")).toBe(false);
    expect(hasPassedTrait(boots, "footwear.family", "boots")).toBe(true);
    // Only the garment's own field, and only its family.
    const runners = { category: "footwear", type: "trail runners" } as const;
    expect(outfitHasPassed([runners], "footwear.family", "sneakers")).toBe(true);
    expect(outfitHas([runners], "footwear.family", "sneakers")).toBe(false);
    expect(hasPassedTrait({ category: "accessory", type: "trail runners" }, "footwear.family", "sneakers")).toBe(false);
    expect(hasPassedTrait(runners, "footwear.silhouette", "wide")).toBe(false);
  });

  // A model writes its own names, so a pass reads either number and any hyphenation of a word.
  it.each([
    ["footwear", "sneakers", ["Canvas High-Top", "canvas high tops", "suede trail runner", "leather tennis shoes", "white leather sneaker", "canvas trainer", "knit running shoe"]],
    ["footwear", "lace-ups", ["leather lace-ups", "leather lace-up shoes", "leather derby", "suede oxford shoes", "brogue shoes"]],
    ["footwear", "boots", ["suede chelsea boot"]],
    ["footwear", "loafers", ["leather penny loafer"]],
    ["footwear", "sandals", ["leather sandal"]],
    ["baseLayer", "knit", ["merino crew-neck", "cashmere crew neck", "fine wool crewneck"]],
    ["baseLayer", "dress", ["silk evening gown"]],
    ["lowerBody", "trousers", ["pleated wool trouser"]],
    ["lowerBody", "jeans", ["straight-leg jean"]],
    ["outerwear", "coat", ["waterproof raincoat", "water-resistant wool topcoat", "rubberized mackintosh", "linen duster"]],
    ["outerwear", "jacket", ["nylon anorak"]],
  ] as const)("a pass on %s %s covers a model's spellings", (field, family, types) => {
    const category = { footwear: "footwear", baseLayer: "top", lowerBody: "bottom", outerwear: "outerwear" } as const;
    for (const type of types) {
      expect(hasPassedTrait({ category: category[field], type }, `${field}.family`, family), type).toBe(true);
      const others = FAMILIES[field].filter((f) => f !== family && hasPassedTrait({ category: category[field], type }, `${field}.family`, f));
      expect(others, type).toEqual([]);
    }
  });

  it("covers a gown on the lower body too, as the app does a dress", () => {
    expect(hasPassedTrait({ category: "dress", type: "silk evening gown" }, "lowerBody.family", "dress")).toBe(true);
  });

  it("does not reach a garment that only shares a word", () => {
    const covered = (category: GarmentLike["category"], type: string, axis: "footwear.family" | "baseLayer.family" | "outerwear.family", family: string) => hasPassedTrait({ category, type }, axis, family);
    expect(covered("top", "cotton crewneck", "baseLayer.family", "knit")).toBe(false);
    expect(covered("top", "merino crewneck tee", "baseLayer.family", "knit")).toBe(false);
    expect(covered("outerwear", "machine-washable poncho", "outerwear.family", "coat")).toBe(false);
    expect(covered("footwear", "leather lace-up work boots", "footwear.family", "lace-ups")).toBe(false);
  });

  it("names only the contract's fields and families", () => {
    for (const [field, families] of [...Object.entries(PASS_WORDS.families), ...Object.entries(PASS_WORDS.alsoCalled)]) {
      for (const family of Object.keys(families)) expect(FAMILIES[field as TasteField], `${field}.${family}`).toContain(family);
    }
  });
});
