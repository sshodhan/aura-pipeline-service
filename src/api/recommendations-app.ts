/**
 * The Express app around POST /v2/recommendations (Phase 5, S5)
 *
 * Separate from the legacy API (src/api/server.ts) on purpose. That server
 * needs Gemini and weather keys and Redis to start, and its routes check no
 * credential (BUG-20261221-8b50). This one has a single signed route, needs no
 * keys and stores nothing.
 *
 * No CORS headers are ever sent, so no browser on another origin can use it.
 */

import express, { type ErrorRequestHandler, type Express } from "express";
import helmet from "helmet";

import { recommendationsRouter, routeError, type RecommendationRouteOptions, type RouteErrorCode } from "./routes/recommendations";

const BODY_ERRORS: Record<number, [RouteErrorCode, string]> = {
  413: ["payload_too_large", "The request is larger than this route accepts."],
  415: ["unsupported_media_type", "Send the body uncompressed."],
};

export function createRecommendationsApp(options: RecommendationRouteOptions): Express {
  const app = express();
  app.set("etag", false);
  app.use(helmet());
  // A response reflects one person's request and taste: nothing between here and the app's server may keep it.
  app.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  app.use(recommendationsRouter(options));

  app.use((_req, res) => {
    res.status(404).json(routeError("not_found", "This service only answers POST /v2/recommendations."));
  });

  const onError: ErrorRequestHandler = (error: unknown, _req, res, next) => {
    const { status, name, stack } = (error ?? {}) as { status?: unknown; name?: unknown; stack?: unknown };
    if (typeof status === "number" && status >= 400 && status < 500) {
      const [code, message] = BODY_ERRORS[status] ?? ["bad_request", "The request couldn't be read."];
      options.log.warn({ httpStatus: status, reason: code }, "Recommendation request refused");
      res.status(status).json(routeError(code, message));
      return;
    }
    // An error's message can quote the request, so only its name and stack frames are logged.
    const frames = typeof stack === "string" ? stack.split("\n").filter((line) => /^\s+at /.test(line)).slice(0, 8) : [];
    options.log.error({ httpStatus: 500, errorName: typeof name === "string" ? name : "unknown", frames }, "Recommendation failed");
    if (res.headersSent) return next(error);
    res.status(500).json(routeError("internal_error", "The recommendation failed. Nothing was stored, so it's safe to retry."));
  };
  app.use(onError);

  return app;
}
