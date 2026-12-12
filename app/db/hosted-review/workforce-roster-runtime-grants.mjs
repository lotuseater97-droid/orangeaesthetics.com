// Explicit disposable workforce roster rehearsal; no real employee/IdP provisioning.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function workforceRosterGrantPlan({roleName,organizationId,allowSyntheticWorkforceRoster=false}={}){
 if(allowSyntheticWorkforceRoster!==true||!/^oa_fixture_roster_[a-f0-9]{24}$/.test(roleName??'')||!uuid.test(organizationId??''))throw TypeError('Explicit disposable workforce roster login and clinic required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid",database='oa_fixture_db_'+roleName.slice(-24);
 return [
 `DO $roster$ BEGIN
 IF current_database()<>'${database}' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${roleName}' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit)
 OR EXISTS(SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member WHERE r.rolname='${roleName}')
 OR NOT EXISTS(SELECT 1 FROM public.oa_organizations WHERE id=${org})
 OR has_any_column_privilege('${roleName}','public.oa_team_members','SELECT,UPDATE')
 OR has_any_column_privilege('${roleName}','oa_private.workforce_identities','SELECT,UPDATE')
 THEN RAISE EXCEPTION 'Unsafe disposable workforce roster login'; END IF;
 END $roster$;`,
 `CREATE TABLE oa_private.workforce_roster_actions (
 organization_id uuid NOT NULL CHECK(organization_id=${org}),request_id uuid NOT NULL,staff_id uuid NOT NULL,actor_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0),payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),result jsonb NOT NULL CHECK(jsonb_typeof(result)='object'),occurred_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,request_id),UNIQUE(organization_id,staff_id,revision),
 FOREIGN KEY(organization_id,staff_id) REFERENCES public.oa_team_members(organization_id,user_id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES public.oa_team_members(organization_id,user_id)
 );`,
 `CREATE VIEW oa_private.workforce_roster_directory WITH (security_barrier=true) AS
 SELECT m.organization_id,m.user_id AS staff_id,m.role,m.active AS roster_active,i.active AS mapping_active,
 (m.active AND i.active) AS access_active,p.workweek_policy,
 COALESCE((SELECT max(h.revision) FROM oa_private.workforce_roster_actions h WHERE h.organization_id=m.organization_id AND h.staff_id=m.user_id),0) AS revision
 FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id
 LEFT JOIN oa_private.staff_time_profiles p ON p.organization_id=m.organization_id AND p.staff_id=m.user_id
 WHERE m.organization_id=${org};`,
 // The only mutation path: one fixed clinic, current owner, existing mapped staff, retained action.
 `CREATE FUNCTION oa_private.apply_workforce_roster_action(p_actor uuid,p_staff uuid,p_request uuid,p_expected_role text,p_expected_active boolean,p_expected_revision integer,p_to_role text,p_to_active boolean,p_note text,p_at timestamptz)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $roster$
 DECLARE clinic constant uuid:=${org}; target record; prior record; ver integer; clock_events jsonb; body jsonb; output jsonb;
 BEGIN
 IF current_database()<>'${database}' THEN RAISE EXCEPTION 'Disposable workforce roster required'; END IF;
 IF p_actor IS NULL OR p_staff IS NULL OR p_request IS NULL OR p_expected_role IS NULL OR p_expected_role NOT IN ('manager','clinician','ma','receptionist')
 OR p_to_role IS NULL OR p_to_role NOT IN ('manager','clinician','ma','receptionist') OR p_expected_active IS DISTINCT FROM true OR p_to_active IS NULL
 OR p_expected_revision IS NULL OR p_expected_revision<0 OR p_expected_revision>=2147483647
 OR p_note IS NULL OR length(btrim(p_note)) NOT BETWEEN 1 AND 240 OR length(p_note)>240 OR p_note ~ '[[:cntrl:]]'
 OR p_at IS NULL OR NOT isfinite(p_at) OR (p_to_active AND p_expected_role=p_to_role) OR (NOT p_to_active AND p_expected_role<>p_to_role)
 THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 -- Share the real scheduling and time writer locks before inspecting or altering access.
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-hosted-schedule:'||clinic::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-hosted-time-clinic:'||clinic::text,0));
 PERFORM 1 FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id
 WHERE m.organization_id=clinic AND m.user_id=p_actor AND m.role='owner' AND m.active AND i.active FOR SHARE OF m,i;
 IF NOT FOUND OR p_actor=p_staff THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 body:=jsonb_build_object('staff_id',p_staff,'expected_role',p_expected_role,'expected_active',p_expected_active,'expected_revision',p_expected_revision,'to_role',p_to_role,'to_active',p_to_active,'review_note',p_note);
 SELECT h.actor_id,h.payload,h.result INTO prior FROM oa_private.workforce_roster_actions h WHERE h.organization_id=clinic AND h.request_id=p_request;
 IF FOUND THEN
  IF prior.actor_id<>p_actor OR prior.payload IS DISTINCT FROM body THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  RETURN prior.result;
 END IF;
 SELECT m.role,m.active,i.active AS mapping_active INTO target FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id
 WHERE m.organization_id=clinic AND m.user_id=p_staff FOR UPDATE OF m FOR SHARE OF i;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 IF target.role='owner' THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 SELECT COALESCE(max(h.revision),0) INTO ver FROM oa_private.workforce_roster_actions h WHERE h.organization_id=clinic AND h.staff_id=p_staff;
 IF target.role<>p_expected_role OR target.active IS DISTINCT FROM p_expected_active OR NOT target.mapping_active OR ver<>p_expected_revision
 THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 IF NOT p_to_active THEN
  SELECT s.events INTO clock_events FROM oa_private.staff_time_states s WHERE s.organization_id=clinic AND s.staff_id=p_staff FOR SHARE;
  -- Canonical clock events are validated and chronologically retained by the existing time service.
  IF FOUND AND (jsonb_typeof(clock_events)<>'array' OR (jsonb_array_length(clock_events)>0 AND (clock_events->-1->>'action') IS DISTINCT FROM 'out'))
  THEN RETURN jsonb_build_object('error','OPEN_CLOCK'); END IF;
  -- Standalone roster fixtures may omit the calendar. When installed, inspect its
  -- current revisions under the shared scheduling lock; never cancel on offboarding.
  IF to_regclass('oa_private.workforce_current_shifts') IS NOT NULL THEN
   IF EXISTS(SELECT 1 FROM oa_private.workforce_current_shifts s WHERE s.organization_id=clinic AND s.staff_id=p_staff AND s.status='scheduled' AND s.ends_at>p_at)
   THEN RETURN jsonb_build_object('error','SHIFT_HOLD'); END IF;
  END IF;
  -- Preserve pending leave that has not reached the end of its inclusive Pacific date.
  -- Independent review, not offboarding, must resolve it. No new raw planning grant.
  IF to_regclass('oa_private.workforce_current_planning') IS NOT NULL THEN
   IF EXISTS(SELECT 1 FROM oa_private.workforce_current_planning l WHERE l.organization_id=clinic AND l.staff_id=p_staff AND l.kind='leave'
   AND l.state->>'status'='pending' AND (l.state->>'end')::date >= (p_at AT TIME ZONE 'America/Los_Angeles')::date)
   THEN RETURN jsonb_build_object('error','LEAVE_HOLD'); END IF;
  END IF;
 END IF;
 IF NOT p_to_active OR (target.role='clinician' AND p_to_role<>'clinician') THEN
  IF EXISTS(SELECT 1 FROM public.oa_resource_reservations r WHERE r.organization_id=clinic AND r.provider_id=p_staff AND r.status IN ('confirmed','under_review') AND r.ends_at>p_at)
  OR EXISTS(SELECT 1 FROM public.oa_appointments a WHERE a.organization_id=clinic AND a.assigned_to=p_staff AND a.status IN ('confirmed','under_review') AND a.requested_at>=p_at)
  THEN RETURN jsonb_build_object('error','SCHEDULE_HOLD'); END IF;
 END IF;
 UPDATE public.oa_team_members m SET role=p_to_role,active=p_to_active WHERE m.organization_id=clinic AND m.user_id=p_staff;
 output:=jsonb_build_object('staff_id',p_staff,'request_id',p_request,'actor_id',p_actor,'previous_role',target.role,'previous_active',target.active,'role',p_to_role,'roster_active',p_to_active,'revision',ver+1,'recorded_at',to_char(p_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'mode','synthetic_test','payroll_execution','disabled','identity_provisioning','disabled');
 INSERT INTO oa_private.workforce_roster_actions(organization_id,request_id,staff_id,actor_id,revision,payload,result,occurred_at)
 VALUES(clinic,p_request,p_staff,p_actor,ver+1,body,output,p_at);
 RETURN output;
 END $roster$;`,
 `ALTER TABLE oa_private.workforce_roster_actions ENABLE ROW LEVEL SECURITY;`,
 `REVOKE ALL ON oa_private.workforce_roster_directory,oa_private.workforce_roster_actions FROM PUBLIC,anon,authenticated;`,
 `REVOKE ALL ON FUNCTION oa_private.apply_workforce_roster_action(uuid,uuid,uuid,text,boolean,integer,text,boolean,text,timestamptz) FROM PUBLIC,anon,authenticated;`,
 `CREATE POLICY workforce_roster_read ON oa_private.workforce_roster_actions FOR SELECT TO ${role} USING(organization_id=${org});`,
 `GRANT USAGE ON SCHEMA oa_private TO ${role};`,
 `GRANT SELECT ON oa_private.workforce_roster_directory,oa_private.workforce_roster_actions TO ${role};`,
 `GRANT EXECUTE ON FUNCTION oa_private.apply_workforce_roster_action(uuid,uuid,uuid,text,boolean,integer,text,boolean,text,timestamptz) TO ${role};`
 ];
}
