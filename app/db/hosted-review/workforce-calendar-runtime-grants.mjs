// Explicit disposable-only canonical planned shifts. Not clock events, payroll or appointment authority.
import {workforcePlanningGrantPlan} from './workforce-planning-runtime-grants.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function workforceCalendarGrantPlan({roleName,organizationId,allowSyntheticWorkforceCalendar=false}={}){
 if(allowSyntheticWorkforceCalendar!==true||!/^oa_fixture_calendar_[a-f0-9]{24}$/.test(roleName??'')||!uuid.test(organizationId??''))throw TypeError('Explicit disposable workforce calendar login and clinic required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid",database='oa_fixture_db_'+roleName.slice(-24);
 return [
 `DO $cal$ BEGIN
 IF current_database()<>'${database}' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${roleName}' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit)
 OR EXISTS(SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member WHERE r.rolname='${roleName}')
 OR NOT EXISTS(SELECT 1 FROM public.oa_organizations WHERE id=${org})
 OR has_any_column_privilege('${roleName}','public.oa_team_members','SELECT,UPDATE')
 OR has_any_column_privilege('${roleName}','public.oa_resource_reservations','SELECT,UPDATE')
 THEN RAISE EXCEPTION 'Unsafe disposable workforce calendar login'; END IF;
 END $cal$;`,
 `CREATE TABLE oa_private.workforce_shift_revisions (
 organization_id uuid NOT NULL CHECK(organization_id=${org}),shift_id uuid NOT NULL,request_id uuid NOT NULL,staff_id uuid NOT NULL,actor_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0),action text NOT NULL CHECK(action IN ('create','edit','cancel')),
 starts_at timestamptz NOT NULL,ends_at timestamptz NOT NULL,status text NOT NULL CHECK(status IN ('scheduled','cancelled')),
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),result jsonb NOT NULL CHECK(jsonb_typeof(result)='object'),recorded_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,shift_id,revision),UNIQUE(organization_id,request_id),
 FOREIGN KEY(organization_id,staff_id) REFERENCES public.oa_team_members(organization_id,user_id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES public.oa_team_members(organization_id,user_id),
 CHECK(isfinite(starts_at) AND isfinite(ends_at) AND ends_at>starts_at AND ends_at<=starts_at+interval '48 hours'),
 CHECK((action='cancel')=(status='cancelled'))
 );`,
 `CREATE VIEW oa_private.workforce_calendar_staff WITH (security_barrier=true) AS
 SELECT m.organization_id,m.user_id AS staff_id,m.role,(m.active AND i.active) AS active
 FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id WHERE m.organization_id=${org};`,
 `CREATE VIEW oa_private.workforce_current_shifts WITH (security_barrier=true) AS
 SELECT DISTINCT ON (organization_id,shift_id) organization_id,shift_id,staff_id,revision,starts_at,ends_at,status
 FROM oa_private.workforce_shift_revisions WHERE organization_id=${org} ORDER BY organization_id,shift_id,revision DESC;`,
 ...workforcePlanningGrantPlan({roleName,organizationId,allowSyntheticWorkforceCalendar}),
 `CREATE FUNCTION oa_private.apply_workforce_shift(p_actor uuid,p_staff uuid,p_shift uuid,p_request uuid,p_expected integer,p_action text,p_start timestamptz,p_end timestamptz,p_note text,p_at timestamptz)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $cal$
 DECLARE clinic constant uuid:=${org}; prior record; target record; replay record; body jsonb; output jsonb; v_start timestamptz; v_end timestamptz; v_status text;
 BEGIN
 IF current_database()<>'${database}' THEN RAISE EXCEPTION 'Disposable workforce calendar required'; END IF;
 IF p_actor IS NULL OR p_staff IS NULL OR p_shift IS NULL OR p_request IS NULL OR p_expected IS NULL OR p_expected<0 OR p_expected>=2147483647
 OR p_action IS NULL OR p_action NOT IN ('create','edit','cancel') OR (p_action='create')<>(p_expected=0)
 OR p_note IS NULL OR length(btrim(p_note)) NOT BETWEEN 1 AND 240 OR length(p_note)>240 OR p_note ~ '[[:cntrl:]]'
 OR p_at IS NULL OR NOT isfinite(p_at) THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 IF p_action='cancel' THEN
  IF p_start IS NOT NULL OR p_end IS NOT NULL THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 ELSE
  IF p_start IS NULL OR p_end IS NULL OR NOT isfinite(p_start) OR NOT isfinite(p_end) OR p_start<>date_trunc('minute',p_start) OR p_end<>date_trunc('minute',p_end) OR p_end<=p_start OR p_end>p_start+interval '48 hours'
  THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 END IF;
 -- Shared with actual appointment scheduling and roster mutation; all current shift changes serialize.
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-hosted-schedule:'||clinic::text,0));
 PERFORM 1 FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id
 WHERE m.organization_id=clinic AND m.user_id=p_actor AND m.role IN ('owner','manager') AND m.active AND i.active FOR SHARE OF m,i;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 body:=jsonb_build_object('staff_id',p_staff,'shift_id',p_shift,'expected_revision',p_expected,'action',p_action,'starts_at',p_start,'ends_at',p_end,'review_note',p_note);
 SELECT r.actor_id,r.payload,r.result INTO replay FROM oa_private.workforce_shift_revisions r WHERE r.organization_id=clinic AND r.request_id=p_request;
 IF FOUND THEN
  IF replay.actor_id<>p_actor OR replay.payload IS DISTINCT FROM body THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  RETURN replay.result;
 END IF;
 SELECT m.role,(m.active AND i.active) AS active INTO target FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id
 WHERE m.organization_id=clinic AND m.user_id=p_staff FOR SHARE OF m,i;
 IF NOT FOUND OR target.role NOT IN ('manager','clinician','ma','receptionist') THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 IF p_action<>'cancel' AND NOT target.active THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 SELECT * INTO prior FROM oa_private.workforce_current_shifts s WHERE s.organization_id=clinic AND s.shift_id=p_shift;
 IF p_action='create' THEN
  IF FOUND THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 ELSE
  IF NOT FOUND OR prior.staff_id<>p_staff OR prior.revision<>p_expected OR prior.status<>'scheduled' OR prior.starts_at<p_at
  THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 END IF;
 IF p_action='cancel' THEN v_start:=prior.starts_at; v_end:=prior.ends_at; v_status:='cancelled';
 ELSE
  v_start:=p_start;v_end:=p_end;v_status:='scheduled';
  IF v_start<p_at THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  IF NOT oa_private.workforce_interval_compatible(p_staff,v_start,v_end) THEN RETURN jsonb_build_object('error','COVERAGE_HOLD'); END IF;
  IF EXISTS(SELECT 1 FROM oa_private.workforce_current_shifts s WHERE s.organization_id=clinic AND s.staff_id=p_staff AND s.shift_id<>p_shift AND s.status='scheduled' AND s.starts_at<v_end AND s.ends_at>v_start)
  THEN RETURN jsonb_build_object('error','OVERLAP'); END IF;
  IF p_action='edit' AND prior.starts_at=v_start AND prior.ends_at=v_end THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 END IF;
 IF p_action<>'create' AND EXISTS(
 SELECT 1 FROM public.oa_resource_reservations r WHERE r.organization_id=clinic AND r.provider_id=p_staff AND r.status IN ('confirmed','under_review') AND r.ends_at>p_at
 AND prior.starts_at<=r.starts_at AND prior.ends_at>=r.ends_at
 AND NOT (v_status='scheduled' AND v_start<=r.starts_at AND v_end>=r.ends_at)
 AND NOT EXISTS(SELECT 1 FROM oa_private.workforce_current_shifts s WHERE s.organization_id=clinic AND s.staff_id=p_staff AND s.shift_id<>p_shift AND s.status='scheduled' AND s.starts_at<=r.starts_at AND s.ends_at>=r.ends_at))
 THEN RETURN jsonb_build_object('error','COVERAGE_HOLD'); END IF;
 output:=jsonb_build_object('id',p_shift,'staff_id',p_staff,'request_id',p_request,'actor_id',p_actor,'revision',p_expected+1,'action',p_action,'status',v_status,
 'clock_in',to_char(v_start AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'clock_out',to_char(v_end AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
 'recorded_at',to_char(p_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'mode','synthetic_test','payroll_execution','disabled');
 INSERT INTO oa_private.workforce_shift_revisions(organization_id,shift_id,request_id,staff_id,actor_id,revision,action,starts_at,ends_at,status,payload,result,recorded_at)
 VALUES(clinic,p_shift,p_request,p_staff,p_actor,p_expected+1,p_action,v_start,v_end,v_status,body,output,p_at);
 RETURN output;
 END $cal$;`,
 `ALTER TABLE oa_private.workforce_shift_revisions ENABLE ROW LEVEL SECURITY;`,
 `REVOKE ALL ON oa_private.workforce_shift_revisions,oa_private.workforce_current_shifts,oa_private.workforce_calendar_staff FROM PUBLIC,anon,authenticated;`,
 `REVOKE ALL ON FUNCTION oa_private.apply_workforce_shift(uuid,uuid,uuid,uuid,integer,text,timestamptz,timestamptz,text,timestamptz) FROM PUBLIC,anon,authenticated;`,
 `CREATE POLICY workforce_calendar_read ON oa_private.workforce_shift_revisions FOR SELECT TO ${role} USING(organization_id=${org});`,
 `GRANT USAGE ON SCHEMA oa_private TO ${role};`,
 `GRANT SELECT ON oa_private.workforce_shift_revisions,oa_private.workforce_current_shifts,oa_private.workforce_calendar_staff TO ${role};`,
 `GRANT EXECUTE ON FUNCTION oa_private.apply_workforce_shift(uuid,uuid,uuid,uuid,integer,text,timestamptz,timestamptz,text,timestamptz) TO ${role};`
 ];
}
