-- Isolated synthetic staff clock, not a production personnel or payroll schema.
CREATE TABLE IF NOT EXISTS oa_private.fixture_staff_clock_states (
 staff_id uuid PRIMARY KEY,
 revision integer NOT NULL DEFAULT 0 CHECK(revision>=0),
 events jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(events)='array'),
 corrections jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(corrections)='array'),
 rates jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(rates)='array')
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_staff_clock_actions (
 request_id uuid PRIMARY KEY,
 staff_id uuid NOT NULL REFERENCES oa_private.fixture_staff_clock_states(staff_id),
 revision integer NOT NULL CHECK(revision>0),
 actor_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('clock','correction_request','correction_decision','rate')),
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 evidence jsonb NOT NULL,
 occurred_at timestamptz NOT NULL,
 UNIQUE(staff_id,revision)
);
ALTER TABLE oa_private.fixture_staff_clock_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_staff_clock_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_staff_clock_states,oa_private.fixture_staff_clock_actions FROM PUBLIC,anon,authenticated;
