// Isolated calendar-owned append-only availability/leave rehearsal.
// Only the dedicated disposable calendar role can execute the reviewed mutation routine.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function workforcePlanningGrantPlan({roleName,organizationId,allowSyntheticWorkforceCalendar=false}={}){
 if(allowSyntheticWorkforceCalendar!==true||!/^oa_fixture_calendar_[a-f0-9]{24}$/.test(roleName??'')||!uuid.test(organizationId??''))throw TypeError('Explicit disposable workforce planning required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid",database='oa_fixture_db_'+roleName.slice(-24);
 return [
 `CREATE TABLE oa_private.workforce_planning_revisions (
 organization_id uuid NOT NULL CHECK(organization_id=${org}),kind text NOT NULL CHECK(kind IN ('availability','leave')),
 record_id uuid NOT NULL,staff_id uuid NOT NULL,request_id uuid NOT NULL,actor_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0),action text NOT NULL CHECK(action IN ('availability_replace','leave_request','leave_decide')),
 state jsonb NOT NULL CHECK(jsonb_typeof(state)='object'),payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 result jsonb NOT NULL CHECK(jsonb_typeof(result)='object'),recorded_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,kind,record_id,revision),UNIQUE(organization_id,request_id),
 FOREIGN KEY(organization_id,staff_id) REFERENCES public.oa_team_members(organization_id,user_id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES public.oa_team_members(organization_id,user_id),
 CHECK((kind='availability')=(action='availability_replace')),CHECK(kind<>'availability' OR record_id=staff_id)
 );`,
 `CREATE VIEW oa_private.workforce_current_planning WITH (security_barrier=true) AS
 SELECT DISTINCT ON(organization_id,kind,record_id) organization_id,kind,record_id,staff_id,revision,state
 FROM oa_private.workforce_planning_revisions WHERE organization_id=${org}
 ORDER BY organization_id,kind,record_id,revision DESC;`,
 `CREATE VIEW oa_private.workforce_planning_reservations WITH (security_barrier=true) AS
 SELECT organization_id,id,provider_id AS staff_id,starts_at,ends_at FROM public.oa_resource_reservations
 WHERE organization_id=${org} AND status IN ('confirmed','under_review');`,
 // Database-side defense in depth for the same tested minute/date boundaries:
 // absent recurring rules are unrestricted; only approved inclusive leave days conflict.
 // The application independently uses availabilityConflicts/leaveConflicts.
 `CREATE FUNCTION oa_private.workforce_interval_compatible(p_staff uuid,p_start timestamptz,p_end timestamptz)
 RETURNS boolean LANGUAGE plpgsql STABLE SET search_path=pg_catalog,pg_temp AS $planning$
 DECLARE rules jsonb; first_day date; last_day date;
 BEGIN
 IF p_start IS NULL OR p_end IS NULL OR NOT isfinite(p_start) OR NOT isfinite(p_end) OR p_end<=p_start OR p_end>p_start+interval '48 hours' THEN RETURN false; END IF;
 first_day:=(p_start AT TIME ZONE 'America/Los_Angeles')::date;
 last_day:=((p_end-interval '1 microsecond') AT TIME ZONE 'America/Los_Angeles')::date;
 IF EXISTS(SELECT 1 FROM oa_private.workforce_current_planning l WHERE l.organization_id=${org} AND l.staff_id=p_staff AND l.kind='leave'
 AND l.state->>'status'='approved' AND (l.state->>'start')::date<=last_day AND (l.state->>'end')::date>=first_day) THEN RETURN false; END IF;
 SELECT a.state->'rules' INTO rules FROM oa_private.workforce_current_planning a WHERE a.organization_id=${org} AND a.staff_id=p_staff AND a.kind='availability';
 IF rules IS NULL OR jsonb_array_length(rules)=0 THEN RETURN true; END IF;
 RETURN NOT EXISTS(
  SELECT 1 FROM generate_series(date_trunc('minute',p_start),date_trunc('minute',p_end-interval '1 microsecond'),interval '1 minute') AS tick(t)
  WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(rules) AS rule(r)
   WHERE (r->>'weekday')::int=extract(dow FROM t AT TIME ZONE 'America/Los_Angeles')::int
   AND r->>'start'<=to_char(t AT TIME ZONE 'America/Los_Angeles','HH24:MI')
   AND r->>'end'>to_char(t AT TIME ZONE 'America/Los_Angeles','HH24:MI')));
 END $planning$;`,
 `CREATE FUNCTION oa_private.apply_workforce_planning(p_actor uuid,p_staff uuid,p_record uuid,p_request uuid,p_expected integer,p_action text,p_state jsonb,p_note text,p_at timestamptz)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $planning$
 DECLARE clinic constant uuid:=${org}; actor_role text; target_role text; target_active boolean; prior record; replay record; v_kind text; v_state jsonb; body jsonb; output jsonb; first_day date; last_day date;
 BEGIN
 IF current_database()<>'${database}' THEN RAISE EXCEPTION 'Disposable workforce planning required'; END IF;
 IF p_actor IS NULL OR p_staff IS NULL OR p_record IS NULL OR p_request IS NULL OR p_expected IS NULL OR p_expected<0 OR p_expected>=2147483647
 OR p_action IS NULL OR p_action NOT IN ('availability_replace','leave_request','leave_decide')
 OR jsonb_typeof(p_state) IS DISTINCT FROM 'object' OR p_note IS NULL OR length(btrim(p_note)) NOT BETWEEN 1 AND 240 OR length(p_note)>240 OR p_note ~ '[[:cntrl:]]'
 OR p_at IS NULL OR NOT isfinite(p_at) THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 v_kind:=CASE WHEN p_action='availability_replace' THEN 'availability' ELSE 'leave' END;
 IF v_kind='availability' THEN
  IF p_record<>p_staff OR p_state-ARRAY['rules']<>'{}'::jsonb OR jsonb_typeof(p_state->'rules') IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
  IF jsonb_array_length(p_state->'rules')>100 THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_state->'rules') AS item(r) WHERE jsonb_typeof(r) IS DISTINCT FROM 'object'
    OR r-ARRAY['staff_id','weekday','start','end']<>'{}'::jsonb OR (r->>'staff_id') IS DISTINCT FROM p_staff::text
    OR jsonb_typeof(r->'weekday') IS DISTINCT FROM 'number' OR COALESCE(r->>'weekday','') !~ '^[0-6]$'
    OR jsonb_typeof(r->'start') IS DISTINCT FROM 'string' OR COALESCE(r->>'start','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    OR jsonb_typeof(r->'end') IS DISTINCT FROM 'string' OR COALESCE(r->>'end','') !~ '^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$'
    OR r->>'end'<=r->>'start') THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
  IF (SELECT count(DISTINCT r) FROM jsonb_array_elements(p_state->'rules') AS item(r))<>jsonb_array_length(p_state->'rules') THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 ELSIF p_action='leave_request' THEN
  IF p_expected<>0 OR p_state-ARRAY['start','end']<>'{}'::jsonb OR jsonb_typeof(p_state->'start') IS DISTINCT FROM 'string'
  OR jsonb_typeof(p_state->'end') IS DISTINCT FROM 'string' OR COALESCE(p_state->>'start','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  OR COALESCE(p_state->>'end','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
  BEGIN first_day:=(p_state->>'start')::date;last_day:=(p_state->>'end')::date;
  EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN RETURN jsonb_build_object('error','VALIDATION'); END;
  IF last_day<first_day OR last_day-first_day>365 THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 ELSE
  IF p_expected<1 OR p_state-ARRAY['status']<>'{}'::jsonb OR jsonb_typeof(p_state->'status') IS DISTINCT FROM 'string'
  OR p_state->>'status' NOT IN ('approved','rejected') THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-hosted-schedule:'||clinic::text,0));
 SELECT m.role INTO actor_role FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id
 WHERE m.organization_id=clinic AND m.user_id=p_actor AND m.active AND i.active FOR SHARE OF m,i;
 IF NOT FOUND OR actor_role NOT IN ('owner','manager','clinician','ma','receptionist') THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 IF (p_action='leave_request' AND (p_actor<>p_staff OR actor_role='owner'))
 OR (p_action='leave_decide' AND (actor_role NOT IN ('owner','manager') OR p_actor=p_staff))
 OR (p_action='availability_replace' AND p_actor<>p_staff AND actor_role NOT IN ('owner','manager'))
 THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 body:=jsonb_build_object('staff_id',p_staff,'record_id',p_record,'expected_revision',p_expected,'action',p_action,'state',p_state,'review_note',p_note);
 SELECT r.actor_id,r.payload,r.result INTO replay FROM oa_private.workforce_planning_revisions r WHERE r.organization_id=clinic AND r.request_id=p_request;
 IF FOUND THEN
  IF replay.actor_id<>p_actor OR replay.payload IS DISTINCT FROM body THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  RETURN replay.result;
 END IF;
 SELECT m.role,(m.active AND i.active) INTO target_role,target_active FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id
 WHERE m.organization_id=clinic AND m.user_id=p_staff FOR SHARE OF m,i;
 IF NOT FOUND OR target_role NOT IN ('manager','clinician','ma','receptionist') THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 IF NOT target_active THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 -- Only the owner reviews another manager's leave; no self approval or rejection.
 IF p_action='leave_decide' AND actor_role='manager' AND target_role='manager' THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 SELECT * INTO prior FROM oa_private.workforce_current_planning r WHERE r.organization_id=clinic AND r.kind=v_kind AND r.record_id=p_record;
 IF p_expected=0 THEN
  IF FOUND THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 ELSE
  IF NOT FOUND OR prior.staff_id<>p_staff OR prior.revision<>p_expected THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 END IF;
 IF p_action='availability_replace' THEN
  IF p_expected>0 AND prior.state=p_state THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  v_state:=p_state;
 ELSIF p_action='leave_request' THEN
  IF first_day<(p_at AT TIME ZONE 'America/Los_Angeles')::date THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  v_state:=p_state||jsonb_build_object('status','pending');
 ELSE
  -- Never approve retroactively; allow an independent retained rejection of a still-current
  -- pending request, including one whose first day has elapsed. Fully elapsed leave is immutable.
  IF prior.state->>'status'<>'pending' OR (prior.state->>'end')::date<(p_at AT TIME ZONE 'America/Los_Angeles')::date
  OR (p_state->>'status'='approved' AND (prior.state->>'start')::date<(p_at AT TIME ZONE 'America/Los_Angeles')::date)
  THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  v_state:=prior.state||p_state;
 END IF;
 output:=jsonb_build_object('id',p_record,'staff_id',p_staff,'kind',v_kind,'request_id',p_request,'actor_id',p_actor,
 'revision',p_expected+1,'action',p_action,'state',v_state,'recorded_at',to_char(p_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'mode','synthetic_test','payroll_execution','disabled');
 -- Check the tentative new revision inside a subtransaction. Any coverage loss rolls it back
 -- even if the restricted routine is called directly rather than through the JS adapter.
 BEGIN
  INSERT INTO oa_private.workforce_planning_revisions(organization_id,kind,record_id,staff_id,request_id,actor_id,revision,action,state,payload,result,recorded_at)
  VALUES(clinic,v_kind,p_record,p_staff,p_request,p_actor,p_expected+1,p_action,v_state,body,output,p_at);
  IF (p_action='availability_replace' OR p_action='leave_decide' AND v_state->>'status'='approved') AND EXISTS(
   SELECT 1 FROM (
    SELECT s.starts_at,s.ends_at FROM oa_private.workforce_current_shifts s WHERE s.organization_id=clinic AND s.staff_id=p_staff AND s.status='scheduled' AND s.ends_at>p_at
    UNION ALL SELECT r.starts_at,r.ends_at FROM oa_private.workforce_planning_reservations r WHERE r.organization_id=clinic AND r.staff_id=p_staff AND r.ends_at>p_at
   ) intervals WHERE NOT oa_private.workforce_interval_compatible(p_staff,intervals.starts_at,intervals.ends_at))
  THEN RAISE SQLSTATE 'PZ001' USING MESSAGE='Planned workforce coverage conflict'; END IF;
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN RETURN jsonb_build_object('error','COVERAGE_HOLD');
 END;
 RETURN output;
 END $planning$;`,
 `ALTER TABLE oa_private.workforce_planning_revisions ENABLE ROW LEVEL SECURITY;`,
 `REVOKE ALL ON oa_private.workforce_planning_revisions,oa_private.workforce_current_planning,oa_private.workforce_planning_reservations FROM PUBLIC,anon,authenticated;`,
 `REVOKE ALL ON FUNCTION oa_private.workforce_interval_compatible(uuid,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated;`,
 `REVOKE ALL ON FUNCTION oa_private.apply_workforce_planning(uuid,uuid,uuid,uuid,integer,text,jsonb,text,timestamptz) FROM PUBLIC,anon,authenticated;`,
 `CREATE POLICY workforce_planning_read ON oa_private.workforce_planning_revisions FOR SELECT TO ${role} USING(organization_id=${org});`,
 `GRANT SELECT ON oa_private.workforce_planning_revisions,oa_private.workforce_current_planning,oa_private.workforce_planning_reservations TO ${role};`,
 `GRANT EXECUTE ON FUNCTION oa_private.apply_workforce_planning(uuid,uuid,uuid,uuid,integer,text,jsonb,text,timestamptz) TO ${role};`
 ];
}
