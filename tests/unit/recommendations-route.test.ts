import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import pino from "pino";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ZodArray, ZodBoolean, ZodEnum, ZodNumber, ZodObject, ZodOptional, ZodString, type ZodTypeAny } from "zod";

import { createRecommendationsApp } from "../../src/api/recommendations-app";
import { MAX_BODY_BYTES, MAX_REPORTED_ERRORS, RECOMMENDATIONS_PATH, type RecommendationResponse } from "../../src/api/routes/recommendations";
import { MAX_CLOCK_SKEW_SECONDS, parseSecrets, signatureFor, signedHeaders } from "../../src/api/signature";
import { recommendationContextSchema, type RecommendationContext } from "../../src/baseline/fixtures";
import { MAX_LIST_ITEMS, MAX_TEXT_LENGTH, parseContext } from "../../src/engine/context";
import { TemplateOutfitWriter } from "../../src/engine/outfit-writer";
import { recommend } from "../../src/engine/recommend";
import { MAX_LEANINGS, MAX_PASSES, MAX_VALUE_LENGTH } from "../../src/engine/taste";
import { TemplateConceptWriter } from "../../src/engine/writer";
import { loadAppScenarios } from "../../src/harness/app-scenarios";
import { KnowledgeStore } from "../../src/knowledge/store";
import { scenarios, store } from "./engine-helpers";
import { importGraph } from "./import-graph";
import { leaning, profile, tasteFixture } from "./taste-helpers";

const CURRENT = "current-test-secret-0123456789abcdef";
const PREVIOUS = "previous-test-secret-0123456789abcde";

const logged: string[] = [];
const log = pino({ level: "info" }, { write: (line: string) => void logged.push(line) });
const lastLog = () => JSON.parse(logged.at(-1)!) as Record<string, unknown>;

const servers: Server[] = [];
async function serve(over: { store?: KnowledgeStore } = {}): Promise<string> {
  const app = createRecommendationsApp({
    store: over.store ?? store,
    conceptWriter: new TemplateConceptWriter(),
    outfitWriter: new TemplateOutfitWriter(),
    secrets: [CURRENT, PREVIOUS],
    log,
  });
  const server = await new Promise<Server>((resolve) => {
    const s: Server = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  servers.push(server);
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

let base = "";
beforeAll(async () => {
  base = await serve();
});
afterAll(async () => {
  await Promise.all(servers.map((s) => new Promise((resolve) => s.close(resolve))));
});
beforeEach(() => {
  logged.length = 0;
});

interface Send {
  secret?: string;
  target?: string;
  headers?: Record<string, string>;
  nowMs?: number;
  origin?: string;
}

/** Signs and sends a body the way the app's server would. */
function send(body: string, { secret = CURRENT, target = RECOMMENDATIONS_PATH, headers = {}, nowMs, origin = base }: Send = {}) {
  return fetch(origin + target, {
    method: "POST",
    headers: { "content-type": "application/json", ...signedHeaders(secret, { method: "POST", target, body }, nowMs), ...headers },
    body,
  });
}
const post = async (request: unknown, options?: Send) => {
  const response = await send(JSON.stringify(request), options);
  return { http: response.status, body: (await response.json()) as RecommendationResponse };
};

/** Everything but the timings, which differ between two runs of the same request. */
const comparable = (value: unknown) => JSON.parse(JSON.stringify(value, (key, v: unknown) => (/latencyMs$/i.test(key) ? undefined : v))) as unknown;
const direct = async (request: unknown, asOf: string) =>
  comparable(await recommend(request, store, { conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter(), asOf }));

const london = loadAppScenarios().find((s) => s.id === "london-work")!.context;

describe("signature", () => {
  const contract = JSON.parse(readFileSync("fixtures/route/signature-vectors.json", "utf8")) as {
    secret: string;
    vectors: { name: string; method: string; target: string; timestamp: string; body: string; signature: string }[];
  };

  it.each(contract.vectors)("matches the independently computed vector: $name", ({ signature, ...request }) => {
    expect(signatureFor(contract.secret, request)).toBe(signature);
  });

  it("changes when any signed part changes", () => {
    const request = { method: "POST", target: RECOMMENDATIONS_PATH, timestamp: "1798444800", body: "{}" };
    const signed = signatureFor(CURRENT, request);
    for (const change of [{ method: "PUT" }, { target: `${RECOMMENDATIONS_PATH}?a=1` }, { timestamp: "1798444801" }, { body: "{ }" }]) {
      expect(signatureFor(CURRENT, { ...request, ...change }), JSON.stringify(change)).not.toBe(signed);
    }
    expect(signatureFor(PREVIOUS, request)).not.toBe(signed);
  });

  it("reads one or two long secrets and never repeats a bad one", () => {
    expect(parseSecrets(` ${CURRENT} , ${PREVIOUS} `)).toEqual([CURRENT, PREVIOUS]);
    for (const bad of [undefined, "", " , "]) expect(() => parseSecrets(bad)).toThrow(/not set/);
    expect(() => parseSecrets([CURRENT, PREVIOUS, CURRENT].join())).toThrow(/more than two/);
    expect(() => parseSecrets(`${CURRENT},hunter2`)).toThrow(/^(?!.*hunter2).*shorter than 32/);
  });
});

describe("POST /v2/recommendations", () => {
  it("returns exactly what recommend() returns, for every benchmark and app scenario", async () => {
    const requests: RecommendationContext[] = [...scenarios, ...loadAppScenarios()].map((s) => s.context);
    requests.push({ ...london, taste: tasteFixture("lean").taste });
    expect(requests.length).toBe(27);
    for (const request of requests) {
      const { http, body } = await post(request);
      expect(http, request.requestId).toBe(200);
      expect(body.recommendations, request.requestId).toHaveLength(3);
      expect(comparable(body), request.requestId).toEqual(await direct(request, body.asOf));
    }
  }, 30_000);

  it("reports what learned taste did, and makes no model call", async () => {
    const { body } = await post({ ...london, taste: tasteFixture("lean").taste });
    expect(body.diagnostics.tasteApplied?.length).toBeGreaterThan(0);
    expect(body.diagnostics.tasteRejected).toBeUndefined();
    expect(body.diagnostics.totalModelCalls).toBe(0);
  });

  it("answers 200 with no looks when the knowledge can't support any", async () => {
    const empty = new KnowledgeStore(store.snapshot, store.sources, []);
    const { http, body } = await post(london, { origin: await serve({ store: empty }) });
    expect([http, body.status, body.recommendations]).toEqual([200, "insufficient_knowledge", []]);
  });

  it("accepts the previous secret while rotating", async () => {
    expect((await post(london, { secret: PREVIOUS })).http).toBe(200);
  });

  it("answers a request that arrives at the edge of the clock window", async () => {
    const edge = (MAX_CLOCK_SKEW_SECONDS - 5) * 1000;
    for (const drift of [-edge, edge]) expect((await post(london, { nowMs: Date.now() + drift })).http).toBe(200);
  });
});

describe("refused requests", () => {
  const body = JSON.stringify(london);
  const signed = signedHeaders(CURRENT, { method: "POST", target: RECOMMENDATIONS_PATH, body });
  const late = (MAX_CLOCK_SKEW_SECONDS + 5) * 1000;

  it.each<[string, string, () => Promise<Response>]>([
    ["no signature", "missing", () => fetch(base + RECOMMENDATIONS_PATH, { method: "POST", headers: { "content-type": "application/json" }, body })],
    ["no body and no signature", "missing", () => fetch(base + RECOMMENDATIONS_PATH, { method: "POST" })],
    ["no timestamp", "missing", () => fetch(base + RECOMMENDATIONS_PATH, { method: "POST", headers: { "x-aura-signature": signed["x-aura-signature"]! }, body })],
    ["a signature in another format", "malformed", () => send(body, { headers: { "x-aura-signature": "v1=abc" } })],
    ["a timestamp in milliseconds", "malformed", () => send(body, { headers: { "x-aura-timestamp": String(Date.now()) } })],
    ["another secret", "mismatch", () => send(body, { secret: "somebody-elses-secret-0123456789abcd" })],
    ["a changed body", "mismatch", () => send(body.replace("London", "Lisbon"), { headers: signed })],
    ["another path", "mismatch", () => send(body, { target: `${RECOMMENDATIONS_PATH}?debug=1`, headers: signed })],
    ["an old timestamp", "expired", () => send(body, { nowMs: Date.now() - late })],
    ["a future timestamp", "expired", () => send(body, { nowMs: Date.now() + late })],
  ])("%s: 401 that doesn't say which check failed", async (_name, reason, request) => {
    const response = await request();
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: { code: "unauthorized", message: "This request isn't signed correctly." } });
    expect(lastLog()).toMatchObject({ httpStatus: 401, reason });
  });

  it("refuses JSON it can't read without repeating it", async () => {
    const response = await send('{"city": "Atlantis" oops');
    expect(response.status).toBe(400);
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({ error: { code: "malformed_json" } });
    expect(text + logged.join("")).not.toContain("Atlantis");
  });

  it("refuses other content types and compressed bodies", async () => {
    expect((await send(body, { headers: { "content-type": "text/plain" } })).status).toBe(415);
    const response = await fetch(base + RECOMMENDATIONS_PATH, {
      method: "POST",
      headers: { ...signed, "content-type": "application/json", "content-encoding": "gzip" },
      body: gzipSync(body),
    });
    expect([response.status, await response.json()]).toEqual([415, { error: { code: "unsupported_media_type", message: "Send the body uncompressed." } }]);
  });

  it("refuses a body over the limit, and takes the largest request the schema allows", async () => {
    const tooLarge = await send(" ".repeat(MAX_BODY_BYTES + 1));
    expect([tooLarge.status, await tooLarge.json()]).toMatchObject([413, { error: { code: "payload_too_large" } }]);

    // Built from the schema, so a field added later counts toward the limit without anyone remembering to add it here.
    const longest = "服".repeat(MAX_TEXT_LENGTH);
    const fill = (type: ZodTypeAny): unknown => {
      if (type instanceof ZodOptional) return fill(type.unwrap() as ZodTypeAny);
      if (type instanceof ZodObject) return Object.fromEntries(Object.entries(type.shape as Record<string, ZodTypeAny>).filter(([key]) => key !== "taste").map(([key, t]) => [key, fill(t)]));
      if (type instanceof ZodArray) return Array.from({ length: MAX_LIST_ITEMS }, () => fill(type.element as ZodTypeAny));
      if (type instanceof ZodString) return longest;
      if (type instanceof ZodNumber) return 12;
      if (type instanceof ZodEnum) return [...(type.options as string[])].sort((a, b) => b.length - a.length)[0];
      if (type instanceof ZodBoolean) return false;
      throw new Error(`the size test doesn't know ${type.constructor.name}`);
    };
    const largest = fill(recommendationContextSchema);
    expect(parseContext(largest).ok).toBe(true);
    // Learned taste adds at most this much on top. Escaped as \uXXXX, this text takes twice the bytes.
    const tasteBytes = (MAX_LEANINGS + MAX_PASSES) * JSON.stringify(leaning("outerwear.silhouette", "x".repeat(MAX_VALUE_LENGTH))).length + 500;
    const escaped = JSON.stringify(largest).replace(/服/g, "\\u670d");
    expect(escaped.length + tasteBytes).toBeLessThan(MAX_BODY_BYTES);
    expect((await send(escaped)).status).toBe(200);
  });

  it("answers 400 with the reasons for a request it can't use, and never accepts an identity", async () => {
    const cases: [unknown, RegExp][] = [
      [{}, /^requestId: Required$/],
      [null, /^context: Expected object/],
      [[], /^context: Expected object/],
      [{ ...london, weather: { temperatureC: 75, condition: "Clear" } }, /^weather\.temperatureC: /],
      [{ ...london, userId: "someone" }, /^context: Unrecognized key\(s\).*'userId'/],
      [{ ...london, demographics: { email: "someone" } }, /^demographics: Unrecognized key\(s\).*'email'/],
    ];
    for (const [request, reason] of cases) {
      const { http, body: response } = await post(request);
      expect(http, String(reason)).toBe(400);
      expect(response).toMatchObject({ status: "invalid_request", recommendations: [] });
      expect(lastLog()).toMatchObject({ httpStatus: 400, reason: "invalid_request", errorCount: response.errors.length });
      expect(response.errors.some((e) => reason.test(e)), `${reason} in ${response.errors.join(" | ")}`).toBe(true);
    }
  });

  it("limits how many reasons it sends back", async () => {
    const { http, body: response } = await post({ ...london, taste: { ...tasteFixture("lean").taste, leanings: Array.from({ length: 500 }, () => ({})) } });
    expect(http).toBe(200);
    expect(response.diagnostics.tasteRejected).toHaveLength(MAX_REPORTED_ERRORS);
    const { body: invalid } = await post({ ...london, preferences: { avoidedColors: Array.from({ length: 500 }, () => 1) } });
    expect(invalid.errors).toHaveLength(MAX_REPORTED_ERRORS);
  });
});

describe("unreadable learned taste", () => {
  const dir = "fixtures/taste/invalid";
  const invalid = readdirSync(dir).map((name) => [name, (JSON.parse(readFileSync(join(dir, name), "utf8")) as { taste: unknown }).taste] as const);

  it.each([...invalid, ["null", null] as const, ["text", "sneakers"] as const])("%s: the person still gets their look, without it", async (_name, taste) => {
    const { http, body } = await post({ ...london, taste });
    expect(http).toBe(200);
    const { tasteRejected, ...diagnostics } = body.diagnostics;
    expect(tasteRejected?.length).toBeGreaterThan(0);
    expect(tasteRejected!.every((reason) => reason.startsWith("taste"))).toBe(true);
    expect(comparable({ ...body, diagnostics })).toEqual(await direct(london, body.asOf));
    expect(lastLog()).toMatchObject({ status: body.status, tasteRejected: tasteRejected!.length });
  });

  it("covers a profile that only the engine's length limit refuses", async () => {
    const taste = { ...tasteFixture("lean").taste, updatedAt: `2026-12-20T18:00:00.${"0".repeat(MAX_TEXT_LENGTH)}Z` };
    const { http, body } = await post({ ...london, taste });
    expect([http, body.diagnostics.tasteRejected]).toEqual([200, [expect.stringMatching(/^taste\.updatedAt: longer/)]]);
  });

  it("doesn't hide another problem in the request", async () => {
    const { http, body } = await post({ ...london, city: undefined, taste: null });
    expect(http).toBe(400);
    expect(body.errors).toEqual(expect.arrayContaining([expect.stringMatching(/^city: /), expect.stringMatching(/^taste: /)]));
  });
});

describe("what leaves the service", () => {
  it("logs ids, counts and timings, and nothing the person said or was shown", async () => {
    const request = {
      ...london,
      requestId: "req-42",
      city: "Marrakesh",
      occasion: "gallery opening",
      preferences: { preferredColors: ["burgundy"], avoidedColors: ["mustard"], fit: "relaxed" },
      taste: profile([leaning("footwear.family", "boots", "confirmed", 5)], [leaning("lowerBody.silhouette", "wide")], ["outerwear.family"]),
    };
    const { body } = await post(request);
    expect(lastLog()).toMatchObject({ requestId: "req-42", status: body.status, httpStatus: 200, modelCalls: 0, leanings: 1, passes: 1, unknownAxes: 1, tasteHash: expect.stringMatching(/^[0-9a-f]{16}$/) });
    const lines = logged.join("").toLowerCase();
    const garments = body.recommendations.flatMap((r) => r.outfit.garments.flatMap((g) => [g.name, g.type]));
    for (const text of ["marrakesh", "gallery", "burgundy", "mustard", "relaxed", "boots", "wide", "footwear", "46-55", "female", ...garments]) {
      expect(lines, text).not.toContain(text.toLowerCase());
    }
  });

  it("doesn't log a request id that isn't one", async () => {
    await post({ ...london, requestId: "Maya Ortiz <maya@example.com>" });
    expect(lastLog()).toMatchObject({ requestId: null, httpStatus: 200 });
    expect(logged.join("")).not.toMatch(/maya/i);
  });

  it("sends no CORS headers and forbids caching", async () => {
    const response = await send(JSON.stringify(london), { headers: { origin: "https://example.com" } });
    expect(response.headers.get("cache-control")).toBe("no-store");
    const preflight = await fetch(base + RECOMMENDATIONS_PATH, {
      method: "OPTIONS",
      headers: { origin: "https://example.com", "access-control-request-method": "POST" },
    });
    // Express answers OPTIONS by itself. Without these headers a browser drops the request.
    for (const r of [response, preflight]) expect([...r.headers.keys()].filter((h) => h.startsWith("access-control"))).toEqual([]);
  });

  it("answers nothing else", async () => {
    for (const [method, path] of [["GET", RECOMMENDATIONS_PATH], ["GET", "/"], ["POST", "/pipeline/trigger"], ["POST", "/feedback"], ["GET", "/users/someone/profile"]]) {
      expect((await fetch(base + path!, { method })).status, `${method} ${path}`).toBe(404);
    }
  });

  it("hides the cause of an unexpected failure from the caller, and request text from the log", async () => {
    const broken = new Proxy(store, {
      get: () => {
        throw new Error("could not style Marrakesh");
      },
    });
    const { http, body } = await post(london, { origin: await serve({ store: broken }) });
    expect([http, body]).toMatchObject([500, { error: { code: "internal_error" } }]);
    expect(lastLog()).toMatchObject({ level: 50, errorName: "Error", frames: expect.arrayContaining([expect.stringContaining("recommend")]) });
    expect(JSON.stringify(body) + logged.join("")).not.toContain("Marrakesh");
  });
});

describe("the local server", () => {
  const running: ChildProcess[] = [];
  afterAll(() => running.forEach((child) => child.kill()));

  const run = (script: string, args: string[], env: Record<string, string>) => {
    const { AURA_SIGNING_SECRETS: _s, GEMINI_API_KEY: _g, WEATHER_API_KEY: _w, ...inherited } = process.env;
    const child = spawn(process.execPath, ["node_modules/tsx/dist/cli.mjs", script, ...args], { env: { ...inherited, NODE_ENV: "test", LOG_LEVEL: "info", ...env } });
    running.push(child);
    let output = "";
    child.stdout.on("data", (d: Buffer) => (output += d.toString()));
    child.stderr.on("data", (d: Buffer) => (output += d.toString()));
    return { child, output: () => output, exit: new Promise<number | null>((resolve) => child.on("close", resolve)) };
  };
  const SERVER = "src/api/recommendations-server.ts";

  it("won't start without a secret", async () => {
    const server = run(SERVER, [], { PORT: "0", AURA_SIGNING_SECRETS: "" });
    expect(await server.exit).toBe(1);
    expect(server.output()).toMatch(/AURA_SIGNING_SECRETS is not set/);
  }, 20_000);

  it("runs without keys, on this machine only, and answers the local client", async () => {
    const server = run(SERVER, [], { PORT: "0", AURA_SIGNING_SECRETS: CURRENT });
    let url: string | undefined;
    for (let i = 0; i < 150 && !url; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      url = /http:\/\/127\.0\.0\.1:\d+\/v2\/recommendations/.exec(server.output())?.[0];
    }
    expect(url, server.output()).toBeDefined();

    const client = run("src/scripts/request-recommendation.ts", ["fixtures/app-scenarios/london-work.json", "--url", url!], { AURA_SIGNING_SECRETS: CURRENT });
    expect(await client.exit, client.output()).toBe(0);
    expect(client.output()).toMatch(/^HTTP 200, status ok[\s\S]*best_bet: [\s\S]*adjacent: [\s\S]*exploration: /);

    // A look the person asked for that doesn't suit the weather: the client shows the advice and the options it promises.
    const snow = join(mkdtempSync(join(tmpdir(), "route-")), "snow.json");
    writeFileSync(snow, JSON.stringify({ requestId: "snow", city: "Chicago", occasion: "work", lifestyle: "professional", weather: { temperatureC: -8, condition: "Snow" }, preferences: { preferredAesthetics: ["bohemian"] } }));
    const advised = run("src/scripts/request-recommendation.ts", [snow, "--url", url!], { AURA_SIGNING_SECRETS: CURRENT });
    expect(await advised.exit, advised.output()).toBe(0);
    expect(advised.output()).toMatch(/best_bet: Bohemian[^\n]*\n  This is the style you asked for\.[\s\S]*\n  instead, [\s\S]*\nadjacent: /);

    server.child.kill("SIGTERM");
    await server.exit;
    expect(server.output()).not.toContain(CURRENT);
  }, 30_000);

  it("never reaches the config that needs keys, Redis or the old routes", () => {
    for (const entry of [SERVER, "src/scripts/request-recommendation.ts"]) {
      expect([...importGraph(entry)].filter((f) => /src\/utils\/config\.ts$|src\/services\/|src\/pipeline\/(stages|orchestrator)/.test(f)), entry).toEqual([]);
    }
    // Control: the walker does see config from the old server.
    expect([...importGraph("src/api/server.ts")]).toContain("src/utils/config.ts");
  });

  it("leaves the old server closed to browsers too", () => {
    expect(readFileSync("src/api/server.ts", "utf8")).not.toMatch(/from "cors"|access-control-allow/i);
  });
});
