/**
 * Browser stand-in for node:fs and node:path. The engine's modules import them
 * for loaders the page never calls: the build embeds the knowledge instead.
 */

const unavailable = (): never => {
  throw new Error("The try-out page has no file system");
};

export const existsSync = unavailable;
export const readFileSync = unavailable;
export const readdirSync = unavailable;
/** Evaluated at import time for default folder constants, so these must not throw. */
export const join = (...parts: string[]) => parts.join("/");
export const resolve = join;
