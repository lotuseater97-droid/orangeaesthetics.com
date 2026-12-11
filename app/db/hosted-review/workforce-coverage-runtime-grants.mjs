// Fixed-clinic, disposable-only appointment coverage. No clinical capability inference.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function workforceCoverageGrantPlan({roleName,organizationId,allowSyntheticWorkforceCoverage=false}={}){
 if(allowSyntheticWorkforceCoverage!==true||!/^oa_fixture_runtime_[a-f0-9]{24}$/.test(roleName??'')||!uuid.test(organizationId??''))throw TypeError('Explicit disposable workforce coverage required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid",database='oa_fixture_db_'+roleName.slice(-24);
 return [
 `DO $coverage$ BEGIN
 IF current_database()<>'${database}' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${roleName}' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit)
 OR EXISTS(SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member WHERE r.rolname='${roleName}')
 OR NOT EXISTS(SELECT 1 FROM public.oa_organizations WHERE id=${org})
 OR to_regclass('oa_private.workforce_current_shifts') IS NULL OR to_regclass('oa_private.workforce_current_planning') IS NULL
 OR NOT has_column_privilege('${roleName}','public.oa_resource_reservations','provider_id','UPDATE')
 OR has_any_column_privilege('${roleName}','oa_private.workforce_current_shifts','SELECT,INSERT,UPDATE,REFERENCES')
 OR has_any_column_privilege('${roleName}','oa_private.workforce_current_planning','SELECT,INSERT,UPDATE,REFERENCES')
 THEN RAISE EXCEPTION 'Unsafe disposable workforce coverage configuration'; END IF;
 END $coverage$;`,
 `CREATE FUNCTION oa_private.workforce_appointment_covered(p_org uuid,p_staff uuid,p_start timestamptz,p_end timestamptz)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $coverage$
 SELECT COALESCE(current_database()='${database}' AND p_org=${org} AND p_start IS NOT NULL AND p_end IS NOT NULL
 AND isfinite(p_start) AND isfinite(p_end) AND p_end>p_start AND p_end<=p_start+interval '8 hours'
 AND EXISTS(SELECT 1 FROM oa_private.workforce_calendar_staff m WHERE m.organization_id=${org} AND m.staff_id=p_staff AND m.active AND m.role='clinician')
 AND EXISTS(SELECT 1 FROM oa_private.workforce_current_shifts s WHERE s.organization_id=${org} AND s.staff_id=p_staff AND s.status='scheduled' AND s.starts_at<=p_start AND s.ends_at>=p_end)
 AND oa_private.workforce_interval_compatible(p_staff,p_start,p_end),false)
 $coverage$;`,
 `CREATE FUNCTION oa_private.guard_workforce_appointment_coverage() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $coverage$
 BEGIN
 IF current_database()<>'${database}' OR NEW.organization_id IS DISTINCT FROM ${org} THEN
  RAISE EXCEPTION 'Disposable fixed-clinic workforce coverage required';
 END IF;
 IF NEW.status NOT IN ('confirmed','under_review') THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN
  IF ROW(NEW.organization_id,NEW.appointment_id,NEW.provider_id,NEW.room_id,NEW.starts_at,NEW.ends_at,NEW.status)
  IS NOT DISTINCT FROM ROW(OLD.organization_id,OLD.appointment_id,OLD.provider_id,OLD.room_id,OLD.starts_at,OLD.ends_at,OLD.status) THEN RETURN NEW; END IF;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-hosted-schedule:'||NEW.organization_id::text,0));
 IF NOT oa_private.workforce_appointment_covered(NEW.organization_id,NEW.provider_id,NEW.starts_at,NEW.ends_at) THEN
  RAISE EXCEPTION USING ERRCODE='23P01',CONSTRAINT='oa_workforce_coverage_required',MESSAGE='Canonical reviewed workforce coverage required';
 END IF;
 RETURN NEW;
 END $coverage$;`,
 `REVOKE ALL ON FUNCTION oa_private.workforce_appointment_covered(uuid,uuid,timestamptz,timestamptz),oa_private.guard_workforce_appointment_coverage() FROM PUBLIC,anon,authenticated;`,
 `GRANT EXECUTE ON FUNCTION oa_private.workforce_appointment_covered(uuid,uuid,timestamptz,timestamptz) TO ${role};`,
 `CREATE TRIGGER oa_workforce_coverage_required BEFORE INSERT OR UPDATE ON public.oa_resource_reservations FOR EACH ROW EXECUTE FUNCTION oa_private.guard_workforce_appointment_coverage();`
 ];
}
