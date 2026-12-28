/**
 * Inspiration catalog: shades of a color
 *
 * "No blue" has to remove navy. The engine matches avoided colors by name, so this
 * table adds the shades, and the catalog is stricter. What a clothing limit such as
 * "no wool" rules out is the engine's (src/engine/exclusions.ts).
 *
 * Assumption: the families are Aura's editorial judgment and need the stylist's eye.
 *
 * Pure and key-free.
 */

import { escapeRegex } from "../engine/palette";

/** Color words that belong to a broader color name. A shade in two families is removed by either. */
const COLOR_FAMILIES: Record<string, string[]> = {
  blue: ["navy", "indigo", "cobalt", "ink", "slate blue"],
  red: ["burgundy", "oxblood", "wine", "scarlet", "ruby", "brick"],
  green: ["olive", "emerald", "moss", "teal"],
  brown: ["chocolate", "camel", "tan", "tobacco", "chestnut", "taupe", "mushroom"],
  pink: ["fuchsia"],
  purple: ["plum", "violet", "lilac"],
  yellow: ["mustard", "ochre"],
  orange: ["rust"],
  grey: ["charcoal", "gunmetal", "silver"],
  white: ["cream", "ivory", "ecru", "chalk"],
  beige: ["stone", "oatmeal", "taupe", "camel", "mushroom", "ecru"],
};
COLOR_FAMILIES["gray"] = COLOR_FAMILIES["grey"]!;

/**
 * Whether a color, or a text about colors, names this one or a shade of it: "blue" covers navy, and "navy" only navy.
 * Whole words, as in the engine's outfit check, because this also reads sentences:
 * "red" is not in "measured".
 */
export function isShadeOf(color: string, named: string): boolean {
  const names = [named, ...(COLOR_FAMILIES[named] ?? []), ...(named === "gray" ? ["grey"] : named === "grey" ? ["gray"] : [])];
  return names.some((n) => new RegExp(`\\b${escapeRegex(n)}(s|d?ish)?\\b`).test(color));
}
