/**
 * Inspiration catalog: the preview page, without photos
 *
 * One self-contained HTML page of every look, for the owner and the stylist. Each
 * look gets a flat diagram drawn from its own garment data (color, length, leg
 * shape), so the color and proportion ideas can be judged before any photo is paid
 * for. The diagrams are not images of clothes and say so. The consumer app owns the
 * real page (docs/RECOMMENDATION_OWNERSHIP.md).
 *
 * Pure and key-free.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { KnowledgeStore } from "../knowledge/store";
import { changesText } from "./review";
import { CLIMATES, PILOT_CLIMATES, suits } from "./situations";
import type { Catalog, LookVersion, ResolvedPiece } from "./store";

/** Diagram colors for the catalog's color words. Longest names first when matching. */
const HEX: Record<string, string> = {
  black: "#1c1c1f", white: "#fbfbf8", ivory: "#f4eddc", cream: "#efe4c9", chalk: "#ece9e1", ecru: "#e6dcc3", oatmeal: "#d9cbb0", stone: "#c9c0ae", "pale grey": "#cfd0d2", "light grey": "#c3c5c8",
  grey: "#8f9296", "mid grey": "#85888d", "dark grey": "#54575c", charcoal: "#3b3d42", gunmetal: "#5a6068", silver: "#c2c6cc", ink: "#20293d", navy: "#1f2c4d", "dark navy": "#162038", indigo: "#2b3a63",
  "dark indigo": "#222e50", "slate blue": "#5d708c", cobalt: "#1f4fc0", "pale blue": "#b9cfe6", "mid blue": "#5f83b0", "washed blue": "#8aa6c4", "faded blue": "#9db4cc", blue: "#4d77ad",
  camel: "#c1925a", tan: "#b98a56", "dark tobacco": "#5f4027", tobacco: "#80552f", chestnut: "#7a4326", brown: "#6a4630", "dark brown": "#43302a", chocolate: "#4a3128", taupe: "#9a8a7a", mushroom: "#a89a8c",
  burgundy: "#6d1f33", oxblood: "#5a1a22", wine: "#6a2038", brick: "#a2452f", rust: "#ab4f26", "burnt orange": "#c25a1d", orange: "#ee6a1f", "tomato red": "#d63a28", scarlet: "#cf1f26", ruby: "#a5143b", red: "#c8282c",
  "butter yellow": "#f3dd8c", mustard: "#cb962a", ochre: "#c08429", yellow: "#f2c521", olive: "#66693a", "dark olive": "#4b4e2b", "forest green": "#26503a", "bottle green": "#1c4534", "moss green": "#5f6b38",
  emerald: "#0f7b58", green: "#3b7a52", teal: "#1d6b70", "powder pink": "#eec9c9", fuchsia: "#c81f78", lilac: "#c6b5dc", violet: "#6b41a0", plum: "#5b2a50", brass: "#c79a3e", "faded black": "#3c3b3d",
};
const NAMES = Object.keys(HEX).sort((a, b) => b.length - a.length);

/** The diagram colors a color phrase names, in the order it names them. */
export function diagramColors(color: string): string[] {
  let rest = color;
  const found: { at: number; hex: string }[] = [];
  for (const name of NAMES) {
    const m = new RegExp(`\\b${name}\\b`).exec(rest);
    if (!m) continue;
    found.push({ at: m.index, hex: HEX[name]! });
    rest = rest.slice(0, m.index) + "#".repeat(name.length) + rest.slice(m.index + name.length);
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.hex);
}

/** What the page's drawing code needs about a garment. */
function drawing(p: ResolvedPiece) {
  const t = `${p.type} ${p.fit} ${p.silhouette}`;
  const has = (r: RegExp) => r.test(t);
  const kind =
    p.category !== "accessory" ? p.category
    : has(/scarf|neckerchief/) ? "scarf" : has(/belt/) ? "belt" : has(/\bhat\b/) ? "hat" : has(/beanie/) ? "beanie" : has(/tights/) ? "tights" : has(/socks/) ? "socks" : has(/tote|bag/) ? "bag" : has(/tie/) ? "tie" : "point";
  const length = has(/calf|column|clean|loose$|long and/) ? 150 : has(/knee|column/) ? 140 : has(/mid-thigh/) ? 122 : has(/waist|short|cropped/) ? 88 : 104;
  const leg = has(/wide/) ? "wide" : has(/flared/) ? "flared" : has(/curved/) ? "barrel" : has(/loose|relaxed|full/) ? "loose" : has(/taper|slim|narrowing/) ? "slim" : "straight";
  return {
    kind, layer: p.layer, colors: diagramColors(p.color), pattern: p.pattern, sleeve: p.sleeve ?? null, hem: p.hem ?? null, length, leg,
    skirt: p.category === "dress" || p.type.includes("skirt") ? (has(/column|narrow|bias|straight to/) && !has(/A-line/) ? "narrow" : "full") : null,
    /** A sweater is drawn closed over the shirt; a cardigan, overshirt or jacket is drawn open. */
    closed: p.category === "top" && p.layer === "mid" && !has(/cardigan|zip-up|overshirt/),
    neck: has(/turtleneck|roll-neck|mock-neck/) ? "high" : has(/shirt|polo|blouse/) ? "collar" : "round",
    shoe: has(/knee-high/) ? "tall" : has(/boot|high-tops/) ? "boot" : "low",
  };
}

const version = (v: LookVersion, changes: string | null) => ({
  weather: v.weather, changes,
  pieces: v.pieces.map((p) => ({ name: p.name, why: p.why, material: p.material, fit: p.silhouette, draw: drawing(p) })),
});

export function previewData(catalog: Catalog, knowledge: KnowledgeStore) {
  const themes = ["classic", "minimalist", "contemporary", "expressive"];
  return [...catalog.looks]
    .sort((a, b) => themes.indexOf(a.idea.theme) - themes.indexOf(b.idea.theme) || (a.idea.id < b.idea.id ? -1 : a.idea.id > b.idea.id ? 1 : 0))
    .map((l) => ({
      id: l.id, title: l.look.title, status: l.status, theme: l.idea.theme, range: l.look.presentation, settings: l.look.settings, note: l.look.note,
      suits: suits(l, catalog, knowledge),
      idea: { id: l.idea.id, title: l.idea.title, color: l.idea.colorIdea, proportion: l.idea.proportionIdea, detail: l.idea.detail, why: l.idea.why },
      versions: l.versions.map((v) => version(v, v.weather ? changesText(l, v) : null)),
    }));
}

/** Data for an inline script: no character sequence in it can close the script element. */
const inline = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028|\u2029/g, " ");

export function previewPage(catalog: Catalog, knowledge: KnowledgeStore, templateDir: string = __dirname): string {
  const template = readFileSync(join(templateDir, "preview.html"), "utf8");
  const data = { version: catalog.version, climates: CLIMATES.map((c) => ({ id: c, label: PILOT_CLIMATES[c].label })), looks: previewData(catalog, knowledge) };
  return template.replace("/*CATALOG*/null", () => inline(data));
}
