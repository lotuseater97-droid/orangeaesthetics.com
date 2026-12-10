-- Additive hosted candidate for retained weekly time and gross preparation evidence.
-- No actual wage payment, payroll provider, classification decision, taxes or bank data.
ALTER TABLE oa_private.staff_time_states ADD COLUMN overnight_reviews jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(overnight_reviews)='array');
ALTER TABLE oa_private.staff_time_states ADD COLUMN weighted_rate_reviews jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(weighted_rate_reviews)='array');
ALTER TABLE oa_private.staff_time_actions DROP CONSTRAINT staff_time_actions_kind_check;
ALTER TABLE oa_private.staff_time_actions ADD CONSTRAINT staff_time_actions_kind_check CHECK(kind IN ('clock','correction_request','correction_decision','rate','rate_correction','offboard_correction_request','overnight_review','weighted_rate_review'));
CREATE TABLE oa_private.staff_weekly_sheets (
 organization_id uuid NOT NULL,
 id uuid NOT NULL,
 staff_id uuid NOT NULL,
 week_start date NOT NULL CHECK(extract(isodow FROM week_start)=1),
 time_digest text NOT NULL CHECK(time_digest ~ '^[a-f0-9]{64}$'),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','superseded')),
 submitted_at timestamptz NOT NULL,
 time_snapshot jsonb NOT NULL CHECK(jsonb_typeof(time_snapshot)='object'),
 submission_source text NOT NULL CHECK(submission_source IN ('employee','owner_reopened','owner_offboarded_staff')),
 submitted_by uuid NOT NULL,
 submission_note text CHECK(submission_note IS NULL OR length(submission_note) BETWEEN 1 AND 240),
 decision_id uuid,
 reviewed_at timestamptz,
 reviewer_id uuid,
 review_note text CHECK(review_note IS NULL OR length(review_note) BETWEEN 1 AND 240),
 payroll_digest text CHECK(payroll_digest ~ '^[a-f0-9]{64}$'),
 payroll_snapshot jsonb,
 PRIMARY KEY(organization_id,id),
 UNIQUE(organization_id,decision_id),
 UNIQUE(organization_id,id,staff_id,week_start),
 CHECK((decision_id IS NULL)=(reviewed_at IS NULL) AND (decision_id IS NULL)=(reviewer_id IS NULL) AND (decision_id IS NULL)=(review_note IS NULL)),
 CHECK((payroll_digest IS NULL)=(payroll_snapshot IS NULL)),
 CHECK(status<>'approved' OR (decision_id IS NOT NULL AND payroll_snapshot IS NOT NULL)),
 CHECK(status<>'rejected' OR (decision_id IS NOT NULL AND payroll_snapshot IS NULL)),
 CHECK(status<>'pending' OR (decision_id IS NULL AND payroll_snapshot IS NULL)),
 CHECK(payroll_snapshot IS NULL OR (jsonb_typeof(payroll_snapshot)='object' AND payroll_snapshot->'disbursement'='false'::jsonb)),
 CHECK((submission_source='employee' AND submitted_by=staff_id AND submission_note IS NULL) OR (submission_source<>'employee' AND submission_note IS NOT NULL)),
 FOREIGN KEY(organization_id,staff_id) REFERENCES oa_private.staff_time_states(organization_id,staff_id),
 FOREIGN KEY(organization_id,submitted_by) REFERENCES public.oa_team_members(organization_id,user_id),
 FOREIGN KEY(organization_id,reviewer_id) REFERENCES public.oa_team_members(organization_id,user_id)
);
CREATE UNIQUE INDEX oa_one_current_staff_week ON oa_private.staff_weekly_sheets(organization_id,staff_id,week_start) WHERE status IN ('pending','approved');
CREATE TABLE oa_private.staff_sheet_reopens (
 organization_id uuid NOT NULL,
 request_id uuid NOT NULL,
 prior_sheet_id uuid NOT NULL,
 staff_id uuid NOT NULL,
 week_start date NOT NULL,
 actor_id uuid NOT NULL,
 review_note text NOT NULL CHECK(length(review_note) BETWEEN 1 AND 240),
 recorded_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,request_id),
 UNIQUE(organization_id,prior_sheet_id),
 CHECK(request_id<>prior_sheet_id),
 FOREIGN KEY(organization_id,request_id,staff_id,week_start) REFERENCES oa_private.staff_weekly_sheets(organization_id,id,staff_id,week_start),
 FOREIGN KEY(organization_id,prior_sheet_id,staff_id,week_start) REFERENCES oa_private.staff_weekly_sheets(organization_id,id,staff_id,week_start),
 FOREIGN KEY(organization_id,actor_id) REFERENCES public.oa_team_members(organization_id,user_id)
);
-- The trusted roster provisioning path shares the same lock with time mutations and exports.
CREATE FUNCTION oa_private.lock_staff_time_clinic() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $time$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Retain employee policy history'; END IF;
 IF TG_OP='UPDATE' THEN RAISE EXCEPTION 'Policy change requires reviewed migration'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-hosted-time-clinic:'||NEW.organization_id::text,0));
 RETURN NEW;
END
$time$;
CREATE TRIGGER oa_staff_profile_lock BEFORE INSERT OR UPDATE OR DELETE ON oa_private.staff_time_profiles FOR EACH ROW EXECUTE FUNCTION oa_private.lock_staff_time_clinic();
CREATE FUNCTION oa_private.retain_staff_weekly_sheet() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $sheet$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Retain weekly submission and approval'; END IF;
 IF (NEW.organization_id,NEW.id,NEW.staff_id,NEW.week_start,NEW.time_digest,NEW.submitted_at,NEW.time_snapshot,NEW.submission_source,NEW.submitted_by,NEW.submission_note)
 IS DISTINCT FROM (OLD.organization_id,OLD.id,OLD.staff_id,OLD.week_start,OLD.time_digest,OLD.submitted_at,OLD.time_snapshot,OLD.submission_source,OLD.submitted_by,OLD.submission_note)
 THEN RAISE EXCEPTION 'Submitted time evidence is immutable'; END IF;
 IF OLD.status IN ('pending','approved') AND NEW.status='superseded' THEN
  IF (NEW.decision_id,NEW.reviewed_at,NEW.reviewer_id,NEW.review_note,NEW.payroll_digest,NEW.payroll_snapshot)
  IS DISTINCT FROM (OLD.decision_id,OLD.reviewed_at,OLD.reviewer_id,OLD.review_note,OLD.payroll_digest,OLD.payroll_snapshot)
  THEN RAISE EXCEPTION 'Prior approval evidence is immutable'; END IF;
 ELSIF OLD.status='pending' AND NEW.status IN ('approved','rejected') AND NEW.decision_id IS NOT NULL THEN
  NULL;
 ELSE RAISE EXCEPTION 'Invalid retained sheet transition';
 END IF;
 RETURN NEW;
END
$sheet$;
CREATE TRIGGER oa_staff_sheet_retention BEFORE UPDATE OR DELETE ON oa_private.staff_weekly_sheets FOR EACH ROW EXECUTE FUNCTION oa_private.retain_staff_weekly_sheet();
REVOKE ALL ON FUNCTION oa_private.lock_staff_time_clinic(),oa_private.retain_staff_weekly_sheet() FROM PUBLIC;
DO $review$ DECLARE t text; r text; BEGIN
 FOREACH t IN ARRAY ARRAY['staff_weekly_sheets','staff_sheet_reopens'] LOOP
  EXECUTE format('ALTER TABLE oa_private.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON oa_private.%I FROM PUBLIC',t);
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
   EXECUTE format('REVOKE ALL ON oa_private.%I FROM %I',t,r);
  END LOOP;
 END LOOP;
END $review$;
