/**
 * Request city → knowledge region slug
 *
 * Records name their place with a region slug: `seattle-wa`, `new-york-ny`,
 * `us`, `global`. A request names its city the way a person writes it:
 * "Seattle", "NYC", "Portland, ME". `regionForCity` is the one place that turns
 * the second into the first. The engine's default region, coverage reporting
 * and the harness all use it, so the region a test sees is the region a caller
 * gets (BUG-20261216-5876).
 *
 * - "City, ST" or "City, State" (a US state) → `city-st`.
 * - A known name or short form → its slug (`KNOWN_CITIES`).
 * - "City, Country" → the city part.
 * - Anything else → a slug of the name. That region has no records until an
 *   editor adds some under that exact slug, and the engine says so.
 *
 * A bare name that several places share resolves to the place the benchmark
 * and the legacy pipeline already mean (`Portland` → `portland-or`). A request
 * names the state to mean another one ("Portland, ME").
 *
 * Keyless: imports nothing from the legacy pipeline or `config`.
 */

/** City slugs for names and short forms a request may use. Each value is a region slug records use. */
const KNOWN_CITIES: Readonly<Record<string, string>> = {
  seattle: "seattle-wa",
  "new york": "new-york-ny",
  "new york city": "new-york-ny",
  nyc: "new-york-ny",
  "los angeles": "los-angeles-ca",
  la: "los-angeles-ca",
  "san francisco": "san-francisco-ca",
  sf: "san-francisco-ca",
  chicago: "chicago-il",
  miami: "miami-fl",
  austin: "austin-tx",
  boston: "boston-ma",
  denver: "denver-co",
  nashville: "nashville-tn",
  atlanta: "atlanta-ga",
  portland: "portland-or",
};

/** US state (and DC) names and codes → two-letter code. */
const US_STATES: Readonly<Record<string, string>> = Object.fromEntries(
  (
    [
      ["al", "alabama"], ["ak", "alaska"], ["az", "arizona"], ["ar", "arkansas"], ["ca", "california"],
      ["co", "colorado"], ["ct", "connecticut"], ["de", "delaware"], ["dc", "district of columbia"], ["fl", "florida"],
      ["ga", "georgia"], ["hi", "hawaii"], ["id", "idaho"], ["il", "illinois"], ["in", "indiana"],
      ["ia", "iowa"], ["ks", "kansas"], ["ky", "kentucky"], ["la", "louisiana"], ["me", "maine"],
      ["md", "maryland"], ["ma", "massachusetts"], ["mi", "michigan"], ["mn", "minnesota"], ["ms", "mississippi"],
      ["mo", "missouri"], ["mt", "montana"], ["ne", "nebraska"], ["nv", "nevada"], ["nh", "new hampshire"],
      ["nj", "new jersey"], ["nm", "new mexico"], ["ny", "new york"], ["nc", "north carolina"], ["nd", "north dakota"],
      ["oh", "ohio"], ["ok", "oklahoma"], ["or", "oregon"], ["pa", "pennsylvania"], ["ri", "rhode island"],
      ["sc", "south carolina"], ["sd", "south dakota"], ["tn", "tennessee"], ["tx", "texas"], ["ut", "utah"],
      ["vt", "vermont"], ["va", "virginia"], ["wa", "washington"], ["wv", "west virginia"], ["wi", "wisconsin"],
      ["wy", "wyoming"],
    ] as const
  ).flatMap(([code, name]) => [
    [code, code],
    [name, code],
  ])
);

/** Lowercase, accents and periods removed, single spaces: "L.A." → "la", "São Paulo" → "sao paulo". */
function normalizeCity(city: string): string {
  return city
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\./g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Lowercase-hyphenated slug, the form `evidenceSchema` requires of a region. */
function slug(text: string): string {
  return text.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/** The knowledge region slug for a city as a request names it. */
export function regionForCity(city: string): string {
  const [name = "", ...rest] = normalizeCity(city)
    .split(",")
    .map((part) => part.trim());
  const qualifier = rest.join(" ").trim();
  const known = KNOWN_CITIES[name];
  const state = qualifier ? US_STATES[qualifier] : undefined;

  if (state) {
    // A named state wins over a bare name's default ("Portland, ME" is not portland-or).
    return known && known.endsWith(`-${state}`) ? known : slug(`${name} ${state}`);
  }
  return known ?? slug(name);
}
