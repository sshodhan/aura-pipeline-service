/**
 * POST /v2/recommendations (Phase 5, S5; docs/TASTE_LOOP_DESIGN.md)
 *
 * One RecommendationContext in, one RecommendationCollection out, nothing
 * stored. This route owns transport only: the signature, body size, JSON,
 * status codes and one log line. What to recommend, and the rule that learned
 * taste loses, belong to `recommend()`.
 *
 * Who may call it: the app's server, with a signed request (src/api/signature.ts).
 * It needs no identity and reads none: a field naming a person is an unknown
 * key, so the request is refused.
 *
 * Key-free: never import src/utils/config here, directly or indirectly.
 */

import express, { Router } from "express";
import type { Logger } from "pino";

import { parseContext } from "../../engine/context";
import type { RecommendationCollection } from "../../engine/outfit-types";
import type { OutfitWriter } from "../../engine/outfit-writer";
import { recommend } from "../../engine/recommend";
import { tasteHash } from "../../engine/taste";
import type { ConceptWriter } from "../../engine/writer";
import type { KnowledgeStore } from "../../knowledge/store";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, signatureProblem } from "../signature";

export const RECOMMENDATIONS_PATH = "/v2/recommendations";
/**
 * The largest request the schema allows is about 26 KB with learned taste. The rest is room for new fields;
 * the size test fails when they no longer fit.
 */
export const MAX_BODY_BYTES = 64 * 1024;
/** Schema messages returned per request. A broken caller can fail thousands of checks in one body. */
export const MAX_REPORTED_ERRORS = 20;

export interface RecommendationRouteOptions {
  store: KnowledgeStore;
  conceptWriter: ConceptWriter;
  outfitWriter: OutfitWriter;
  /** Accepted signing secrets: the current one and, while rotating, the previous one. */
  secrets: readonly string[];
  log: Pick<Logger, "info" | "warn" | "error">;
  now?: () => number;
}

/** The collection, plus why the request's learned taste was set aside, if it was. */
export type RecommendationResponse = RecommendationCollection & {
  diagnostics: { tasteRejected?: string[] };
};

export type RouteErrorCode = "unauthorized" | "unsupported_media_type" | "malformed_json" | "payload_too_large" | "bad_request" | "not_found" | "internal_error";
export const routeError = (code: RouteErrorCode, message: string) => ({ error: { code, message } });

/**
 * Taste is optional, so an unreadable one costs the person their learned taste, not their look. Taste is the
 * problem exactly when the request is valid without it; `parseContext` stays the only judge of both.
 */
function setAsideInvalidTaste(input: unknown): { input: unknown; tasteRejected?: string[] } {
  if (typeof input !== "object" || input === null || !("taste" in input)) return { input };
  const parsed = parseContext(input);
  if (parsed.ok) return { input };
  const { taste: _rejected, ...cold } = input;
  return parseContext(cold).ok ? { input: cold, tasteRejected: parsed.errors.slice(0, MAX_REPORTED_ERRORS) } : { input };
}

/** Counts, ids and timings only: never request text, garments, leanings or passes (.github/claude-review.md §2i). */
function logFields(input: unknown, response: RecommendationResponse) {
  const parsed = parseContext(input);
  const taste = parsed.ok ? parsed.context.taste : undefined;
  return {
    // The id is the caller's own text, so it is logged only when it looks like an id.
    requestId: /^[\w.:-]{1,64}$/.test(response.requestId ?? "") ? response.requestId : null,
    status: response.status,
    engineVersion: response.engineVersion,
    knowledgeVersion: response.knowledgeVersion,
    modelCalls: response.diagnostics.totalModelCalls,
    latencyMs: response.diagnostics.latencyMs,
    errorCount: response.errors.length,
    ...(taste ? { tasteHash: tasteHash(taste), leanings: taste.leanings.length, passes: taste.passes.length, unknownAxes: taste.unknownAxes.length } : {}),
    ...(response.diagnostics.tasteRejected ? { tasteRejected: response.diagnostics.tasteRejected.length } : {}),
  };
}

export function recommendationsRouter({ store, conceptWriter, outfitWriter, secrets, log, now = Date.now }: RecommendationRouteOptions): Router {
  const router = Router();

  // The signature covers the exact bytes sent, so the body stays raw until it has been checked.
  router.post(RECOMMENDATIONS_PATH, express.raw({ type: () => true, limit: MAX_BODY_BYTES, inflate: false }), async (req, res, next) => {
    try {
      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const problem = signatureProblem(
        secrets,
        { method: req.method, target: req.originalUrl, body },
        { timestamp: req.headers[TIMESTAMP_HEADER], signature: req.headers[SIGNATURE_HEADER] },
        now()
      );
      if (problem) {
        log.warn({ httpStatus: 401, reason: problem }, "Recommendation request refused");
        return res.status(401).json(routeError("unauthorized", "This request isn't signed correctly."));
      }
      if (!req.is("application/json")) {
        log.warn({ httpStatus: 415 }, "Recommendation request refused");
        return res.status(415).json(routeError("unsupported_media_type", "Send the request as application/json."));
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(body.toString("utf8"));
      } catch {
        // The parser's message quotes the body, so neither the caller nor the log gets it.
        log.warn({ httpStatus: 400, reason: "malformed_json" }, "Recommendation request refused");
        return res.status(400).json(routeError("malformed_json", "The body isn't valid JSON."));
      }

      const { input, tasteRejected } = setAsideInvalidTaste(parsed);
      const collection = await recommend(input, store, { conceptWriter, outfitWriter });
      const invalid = collection.status === "invalid_request";
      const response: RecommendationResponse = {
        ...collection,
        ...(invalid ? { errors: collection.errors.slice(0, MAX_REPORTED_ERRORS) } : {}),
        diagnostics: { ...collection.diagnostics, ...(tasteRejected ? { tasteRejected } : {}) },
      };
      // `status` in the body says how the recommendation went. The HTTP code only says whether the request could be read.
      const httpStatus = invalid ? 400 : 200;
      const fields = { httpStatus, ...logFields(input, response) };
      if (invalid) log.warn({ ...fields, reason: "invalid_request" }, "Recommendation request refused");
      else log.info(fields, "Recommendation served");
      return res.status(httpStatus).json(response);
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
