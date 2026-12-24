-- AURA ML Service: taste events (feedback contract v2)
-- PostgreSQL 15+
--
-- DRAFT. NOT APPLIED. NOT APPROVED.
-- Phase 5 taste loop S6 (docs/TASTE_LOOP_DESIGN.md). Storing any event is blocked on the owner's consent
-- decision and an opt-in in the app. This file refuses to run: the transaction below raises before any DDL,
-- so running it by accident rolls back and changes nothing. docker-compose.yml mounts only 001_init.sql.
-- Applying it is a separate, approved change that removes the guard and mounts the file.
-- tests/unit/draft-migrations.test.ts keeps the guard in place and the file unmounted.

BEGIN;

DO $$
BEGIN
    RAISE EXCEPTION '002_taste_events.sql is a draft: storing taste events waits on the owner''s consent decision';
END
$$;

-- One row per person action on one look. No garment names, free text, photos, colors as hex, city or
-- demographics: traits are closed taste-1 enums, validated by the service before insert.
CREATE TABLE IF NOT EXISTS taste_events (
    event_id UUID PRIMARY KEY,                          -- made by the app; the idempotency key
    subject_id VARCHAR(64) NOT NULL,                    -- pseudonymous, from the verified token, never the body
    look_id VARCHAR(64) NOT NULL,                       -- opaque id the app generated for the look it showed
    kind VARCHAR(20) NOT NULL CHECK (kind IN ('save', 'share', 'try_on', 'aisle_keep', 'compare_choice', 'refine_miss', 'not_for_me')),
    choice VARCHAR(12) CHECK (choice IN ('chosen', 'not_chosen')),
    traits JSONB NOT NULL CHECK (jsonb_typeof(traits) = 'object'),  -- per field: {family, silhouettes[]}
    occurred_at TIMESTAMP WITH TIME ZONE NOT NULL,      -- the app's clock
    received_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),  -- the server's clock; retention runs on this
    consent_version VARCHAR(32) NOT NULL,
    schema_version VARCHAR(16) NOT NULL CHECK (schema_version = 'feedback-2'),
    contract_id VARCHAR(16) NOT NULL CHECK (contract_id = 'taste-1'),
    CHECK ((kind = 'compare_choice') = (choice IS NOT NULL))
);

-- Deletion by subject and per-subject features.
CREATE INDEX IF NOT EXISTS idx_taste_events_subject ON taste_events(subject_id, occurred_at DESC);
-- Retention.
CREATE INDEX IF NOT EXISTS idx_taste_events_received ON taste_events(received_at);

COMMIT;

-- Retention, run daily by a job (not built):
--   DELETE FROM taste_events WHERE received_at < NOW() - INTERVAL '90 days';
-- Deletion by subject (DELETE /v2/taste-events, subject from the token):
--   DELETE FROM taste_events WHERE subject_id = $1;
