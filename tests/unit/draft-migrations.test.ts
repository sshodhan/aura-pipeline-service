import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// Phase 5 taste loop S6: ml-service/migrations/002_taste_events.sql is a draft. Storing taste events waits on
// the owner's consent decision, so the file must refuse to run and nothing may mount it.
const ROOT = join(__dirname, "../..");
const MIGRATIONS = join(ROOT, "ml-service/migrations");
const draft = readFileSync(join(MIGRATIONS, "002_taste_events.sql"), "utf8");
const sql = draft.replace(/--.*$/gm, "");

describe("draft migrations", () => {
  it("002 raises inside its transaction before any DDL, so running it changes nothing", () => {
    const begin = sql.indexOf("BEGIN;");
    const raise = sql.indexOf("RAISE EXCEPTION");
    const firstDdl = sql.search(/CREATE (TABLE|INDEX)/);
    expect(draft).toMatch(/DRAFT\. NOT APPLIED\. NOT APPROVED\./);
    expect(begin).toBeGreaterThanOrEqual(0);
    expect(raise).toBeGreaterThan(begin);
    expect(firstDdl).toBeGreaterThan(raise);
    expect(sql.trim()).toMatch(/COMMIT;$/);
  });

  it("only 001 is mounted for initialization", () => {
    const compose = readFileSync(join(ROOT, "docker-compose.yml"), "utf8");
    const mounted = [...compose.matchAll(/ml-service\/migrations\/([\w.-]+\.sql)/g)].map((m) => m[1]);
    expect(mounted).toEqual(["001_init.sql"]);
    expect(readdirSync(MIGRATIONS).sort()).toEqual(["001_init.sql", "002_taste_events.sql"]);
  });

  it("002 stores no names, free text, city or demographics", () => {
    const columns = [...sql.matchAll(/^\s{4}([a-z_]+) [A-Z]/gm)].map((m) => m[1]);
    expect(columns).toEqual(["event_id", "subject_id", "look_id", "kind", "choice", "traits", "occurred_at", "received_at", "consent_version", "schema_version", "contract_id"]);
  });
});
