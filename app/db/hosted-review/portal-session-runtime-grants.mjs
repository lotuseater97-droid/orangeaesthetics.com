// Fresh installation only. Both auth migrations must be present before this
// plan is applied atomically by a separately authorized migration owner.
// Does not connect, provision credentials, or permit deployment.
import {portalAuthorizationGrantPlan} from './portal-authorization-runtime-grants.mjs';
export function portalSessionGrantPlan(options){
 const base=portalAuthorizationGrantPlan(options);
 // The preceding plan has already validated the exact restricted identifier,
 // database, clinic and clean-role requirements. No other privileges are added.
 const role='"'+options.roleName+'"';
 return [...base,
  'GRANT EXECUTE ON FUNCTION oa_portal_auth.create_portal_session(bytea,bytea,text,text,text,timestamptz,bytea,bytea,integer),oa_portal_auth.resolve_portal_session(bytea,bytea),oa_portal_auth.end_portal_session(bytea,bytea) TO '+role+';'
 ];
}
