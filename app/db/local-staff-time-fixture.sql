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

-- Retained correction of an approved premium review, not a rewrite of clock events.
CREATE TABLE IF NOT EXISTS oa_private.fixture_staff_sheet_reopens (
 request_id uuid PRIMARY KEY REFERENCES oa_private.fixture_staff_weekly_sheets(id),
 prior_sheet_id uuid NOT NULL UNIQUE REFERENCES oa_private.fixture_staff_weekly_sheets(id),
 actor_id uuid NOT NULL,
 review_note text NOT NULL CHECK(length(review_note) BETWEEN 1 AND 240),
 recorded_at timestamptz NOT NULL
);
-- Exact gross preparation-to-expense evidence; never initiates wages or changes expense payment state.
CREATE TABLE IF NOT EXISTS oa_private.fixture_payroll_expense_matches (
 id uuid PRIMARY KEY,
 organization_id uuid NOT NULL,
 week_start date NOT NULL,
 revision integer NOT NULL CHECK(revision>0),
 supersedes_id uuid UNIQUE REFERENCES oa_private.fixture_payroll_expense_matches(id),
 expense_id uuid NOT NULL,
 approval_digest text NOT NULL CHECK(approval_digest ~ '^[a-f0-9]{64}$'),
 matched_cents bigint NOT NULL CHECK(matched_cents>0),
 actor_id uuid NOT NULL,
 review_note text NOT NULL CHECK(length(review_note) BETWEEN 1 AND 240),
 recorded_at timestamptz NOT NULL,
 UNIQUE(organization_id,week_start,revision),
 CHECK((revision=1)=(supersedes_id IS NULL)),
 FOREIGN KEY(organization_id,expense_id) REFERENCES public.oa_expenses(organization_id,id)
);
ALTER TABLE oa_private.fixture_staff_sheet_reopens ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_payroll_expense_matches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_staff_sheet_reopens,oa_private.fixture_payroll_expense_matches FROM PUBLIC,anon,authenticated;

-- Reviewed ordinary overnight workday allocation, retaining original punches and prior evidence.
ALTER TABLE oa_private.fixture_staff_clock_states ADD COLUMN IF NOT EXISTS overnight_reviews jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(overnight_reviews)='array');
ALTER TABLE oa_private.fixture_staff_clock_actions DROP CONSTRAINT IF EXISTS fixture_staff_clock_actions_kind_check;
ALTER TABLE oa_private.fixture_staff_clock_actions ADD CONSTRAINT fixture_staff_clock_actions_kind_check CHECK(kind IN ('clock','correction_request','correction_decision','rate','overnight_review'));

-- Retained weighted hourly-only workweek evidence, separate from original rate records.
ALTER TABLE oa_private.fixture_staff_clock_states ADD COLUMN IF NOT EXISTS weighted_rate_reviews jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(weighted_rate_reviews)='array');
ALTER TABLE oa_private.fixture_staff_clock_actions DROP CONSTRAINT IF EXISTS fixture_staff_clock_actions_kind_check;
ALTER TABLE oa_private.fixture_staff_clock_actions ADD CONSTRAINT fixture_staff_clock_actions_kind_check CHECK(kind IN ('clock','correction_request','correction_decision','rate','overnight_review','rate_correction','weighted_rate_review','offboard_correction_request'));

-- Distinguish employee submissions from reviewed owner preparation after access revocation.
ALTER TABLE oa_private.fixture_staff_weekly_sheets ADD COLUMN IF NOT EXISTS submission_source text NOT NULL DEFAULT 'employee' CHECK(submission_source IN ('employee','owner_reopened','owner_offboarded_staff'));
ALTER TABLE oa_private.fixture_staff_weekly_sheets ADD COLUMN IF NOT EXISTS submitted_by uuid;
ALTER TABLE oa_private.fixture_staff_weekly_sheets ADD COLUMN IF NOT EXISTS submission_note text CHECK(submission_note IS NULL OR length(submission_note) BETWEEN 1 AND 240);
