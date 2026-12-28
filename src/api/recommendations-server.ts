/**
 * Local server for POST /v2/recommendations (Phase 5, S5)
 *
 *   export AURA_SIGNING_SECRETS=$(openssl rand -hex 32)
 *   npm run serve            # PORT defaults to 8090
 *   npm run serve:request -- fixtures/app-scenarios/london-work.json
 *
 * It listens on this machine only, and it uses the template writers, so no
 * request can spend model quota. Opening it to a network, or giving it a model,
 * is a separate decision (docs/TASTE_LOOP_DESIGN.md § S5, "Before a deploy").
 */

import { TemplateOutfitWriter } from "../engine/outfit-writer";
import { TemplateConceptWriter } from "../engine/writer";
import { loadKnowledge } from "../knowledge/store";
import { createLogger } from "../utils/logger";
import { createRecommendationsApp } from "./recommendations-app";
import { RECOMMENDATIONS_PATH } from "./routes/recommendations";
import { parseSecrets } from "./signature";

const LOOPBACK = "127.0.0.1";
const DEFAULT_PORT = 8090;
/** A request is a few KB from a server, so one that takes longer than this to arrive has stalled. */
const REQUEST_TIMEOUT_MS = 10_000;
/** How long a stop waits for requests in progress before it drops their connections. */
const SHUTDOWN_GRACE_MS = 5_000;

function main(): void {
  const log = createLogger("recommendations-api");
  const port = Number(process.env.PORT ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("PORT must be a port number");

  const app = createRecommendationsApp({
    store: loadKnowledge(),
    conceptWriter: new TemplateConceptWriter(),
    outfitWriter: new TemplateOutfitWriter(),
    secrets: parseSecrets(process.env.AURA_SIGNING_SECRETS),
    log,
  });
  const server = app.listen(port, LOOPBACK, () => {
    const address = server.address();
    log.info({ url: `http://${LOOPBACK}:${typeof address === "object" && address ? address.port : port}${RECOMMENDATIONS_PATH}` }, "Recommendation route ready");
  });
  server.requestTimeout = REQUEST_TIMEOUT_MS;
  server.on("error", (error: NodeJS.ErrnoException) => {
    log.error({ code: error.code, port }, "Could not start");
    process.exitCode = 1;
  });
  const stop = () => {
    server.close();
    setTimeout(() => server.closeAllConnections(), SHUTDOWN_GRACE_MS).unref();
  };
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, stop);
}

try {
  main();
} catch (error) {
  process.stderr.write(`${(error as Error).message}\n`);
  process.exitCode = 1;
}
