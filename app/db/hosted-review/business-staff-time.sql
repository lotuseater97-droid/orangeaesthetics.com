-- Additive review candidate: canonical nonexempt hourly workforce time records.
-- No assumed employee classification, rates, roster, bank details, payroll authorization or seeds.
-- The policy must be explicitly configured after review; actual employment decisions are external.
CREATE TABLE oa_private.staff_time_profiles (
 organization_id uuid NOT NULL,
 staff_id uuid NOT NULL,
 workweek_policy text NOT NULL CHECK(workweek_policy='standard_hourly_pacific_monday'),
 PRIMARY KEY(organization_id,staff_id),
 FOREIGN KEY(organization_id,staff_id) REFERENCES public.oa_team_members(organization_id,user_id)
);
CREATE TABLE oa_private.staff_time_states (
 organization_id uuid NOT NULL,
 staff_id uuid NOT NULL,
 revision integer NOT NULL DEFAULT 0 CHECK(revision>=0),
 events jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(events)='array'),
 corrections jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(corrections)='array'),
 rates jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(rates)='array'),
 PRIMARY KEY(organization_id,staff_id),
 FOREIGN KEY(organization_id,staff_id) REFERENCES oa_private.staff_time_profiles(organization_id,staff_id)
);
CREATE TABLE oa_private.staff_time_actions (
 organization_id uuid NOT NULL,
 request_id uuid NOT NULL,
 staff_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0),
 actor_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('clock','correction_request','correction_decision','rate','rate_correction','offboard_correction_request')),
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 evidence jsonb NOT NULL CHECK(jsonb_typeof(evidence)='object'),
 occurred_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,request_id),
 UNIQUE(organization_id,staff_id,revision),
 FOREIGN KEY(organization_id,staff_id) REFERENCES oa_private.staff_time_states(organization_id,staff_id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES public.oa_team_members(organization_id,user_id)
);
DO $review$ DECLARE t text; r text; BEGIN
 FOREACH t IN ARRAY ARRAY['staff_time_profiles','staff_time_states','staff_time_actions'] LOOP
  EXECUTE format('ALTER TABLE oa_private.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON oa_private.%I FROM PUBLIC',t);
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
   EXECUTE format('REVOKE ALL ON oa_private.%I FROM %I',t,r);
  END LOOP;
 END LOOP;
END $review$;
