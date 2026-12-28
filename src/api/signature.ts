/**
 * Signed requests (Phase 5, S5; docs/TASTE_LOOP_DESIGN.md)
 *
 * Only the app's server may call the recommendation route. It proves that with
 * an HMAC over the method, path, timestamp and body, made with a shared secret.
 * This file is the one definition of that signature: the route verifies with
 * it, and the local client and tests sign with it. The app's server implements
 * it from fixtures/route/signature-vectors.json, never by importing this.
 *
 *   X-Aura-Timestamp: <unix seconds>
 *   X-Aura-Signature: v1=<hex HMAC-SHA256 of the lines below, joined by "\n">
 *     v1
 *     POST
 *     /v2/recommendations          (the path as sent, query string included)
 *     <the timestamp>
 *     <hex SHA-256 of the raw body>
 *
 * A captured request can be replayed until its timestamp expires. The route
 * stores nothing and its answer goes to whoever replays it, so the window is
 * kept short; it is not zero.
 *
 * Key-free: secrets are passed in.
 */

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const TIMESTAMP_HEADER = "x-aura-timestamp";
export const SIGNATURE_HEADER = "x-aura-signature";
/** How far a timestamp may be from the service's clock, in either direction. */
export const MAX_CLOCK_SKEW_SECONDS = 300;
export const MIN_SECRET_LENGTH = 32;

export interface SignedParts {
  method: string;
  /** Path and query string, exactly as sent. */
  target: string;
  /** Unix seconds. */
  timestamp: string;
  body: Buffer | string;
}

export function signatureFor(secret: string, { method, target, timestamp, body }: SignedParts): string {
  const bodyHash = createHash("sha256").update(body).digest("hex");
  const lines = ["v1", method.toUpperCase(), target, timestamp, bodyHash];
  return `v1=${createHmac("sha256", secret).update(lines.join("\n")).digest("hex")}`;
}

/** The two headers a caller adds. */
export function signedHeaders(secret: string, request: Omit<SignedParts, "timestamp">, nowMs = Date.now()): Record<string, string> {
  const timestamp = String(Math.floor(nowMs / 1000));
  return { [TIMESTAMP_HEADER]: timestamp, [SIGNATURE_HEADER]: signatureFor(secret, { ...request, timestamp }) };
}

/** Why a request was refused. For the service's log only: the caller is told nothing beyond "unauthorized". */
export type SignatureProblem = "missing" | "malformed" | "expired" | "mismatch";

export function signatureProblem(
  secrets: readonly string[],
  request: Omit<SignedParts, "timestamp">,
  headers: { timestamp: unknown; signature: unknown },
  nowMs: number
): SignatureProblem | null {
  const { timestamp, signature } = headers;
  if (timestamp === undefined || signature === undefined) return "missing";
  if (typeof timestamp !== "string" || !/^\d{10}$/.test(timestamp)) return "malformed";
  if (typeof signature !== "string" || !/^v1=[0-9a-f]{64}$/.test(signature)) return "malformed";
  if (Math.abs(nowMs / 1000 - Number(timestamp)) > MAX_CLOCK_SKEW_SECONDS) return "expired";
  const given = Buffer.from(signature);
  const matches = secrets.some((secret) => timingSafeEqual(given, Buffer.from(signatureFor(secret, { ...request, timestamp }))));
  return matches ? null : "mismatch";
}

/** Reads `AURA_SIGNING_SECRETS`: one secret, or two separated by a comma while rotating (sign with the first). Never echoes the value. */
export function parseSecrets(value: string | undefined): string[] {
  const secrets = (value ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (secrets.length === 0) throw new Error("AURA_SIGNING_SECRETS is not set. For a local run: export AURA_SIGNING_SECRETS=$(openssl rand -hex 32)");
  if (secrets.length > 2) throw new Error("AURA_SIGNING_SECRETS holds more than two secrets; keep the current one and, while rotating, the previous one");
  if (secrets.some((s) => s.length < MIN_SECRET_LENGTH)) throw new Error(`AURA_SIGNING_SECRETS holds a secret shorter than ${MIN_SECRET_LENGTH} characters`);
  return secrets;
}
