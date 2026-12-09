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

-- Submitted time and approved wage snapshots are retained; corrections never rewrite them.
CREATE TABLE IF NOT EXISTS oa_private.fixture_staff_weekly_sheets (
 id uuid PRIMARY KEY,
 staff_id uuid NOT NULL REFERENCES oa_private.fixture_staff_clock_states(staff_id),
 week_start date NOT NULL,
 time_digest text NOT NULL CHECK(time_digest ~ '^[a-f0-9]{64}$'),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','superseded')),
 submitted_at timestamptz NOT NULL,
 time_snapshot jsonb NOT NULL,
 decision_id uuid UNIQUE,
 reviewed_at timestamptz,
 reviewer_id uuid,
 review_note text,
 payroll_digest text CHECK(payroll_digest ~ '^[a-f0-9]{64}$'),
 payroll_snapshot jsonb,
 CHECK(status<>'approved' OR (decision_id IS NOT NULL AND reviewed_at IS NOT NULL AND reviewer_id IS NOT NULL AND payroll_snapshot IS NOT NULL AND payroll_digest IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS fixture_one_current_staff_week ON oa_private.fixture_staff_weekly_sheets(staff_id,week_start) WHERE status IN ('pending','approved');
ALTER TABLE oa_private.fixture_staff_weekly_sheets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_staff_weekly_sheets FROM PUBLIC,anon,authenticated;
