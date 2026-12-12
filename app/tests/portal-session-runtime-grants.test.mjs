import assert from 'node:assert/strict';
import test from 'node:test';
import {portalAuthorizationGrantPlan} from '../db/hosted-review/portal-authorization-runtime-grants.mjs';
import {portalSessionGrantPlan} from '../db/hosted-review/portal-session-runtime-grants.mjs';
const stage={mode:'staging_design',database:'oa_staging_review',roleName:'oa_staging_sessions',organizationId:'00000000-0000-4000-8000-000000000001'};
test('combined fresh portal session plan preserves clean-login and authorization-attempt guards',()=>{
 const sql=portalSessionGrantPlan(stage);
 assert.deepEqual(sql.slice(0,-1),portalAuthorizationGrantPlan(stage));
 assert.equal(sql.length,5);
 assert.equal(sql[4],'GRANT EXECUTE ON FUNCTION oa_portal_auth.create_portal_session(bytea,bytea,text,text,text,timestamptz,bytea,bytea,integer),oa_portal_auth.resolve_portal_session(bytea,bytea),oa_portal_auth.end_portal_session(bytea,bytea) TO "oa_staging_sessions";');
 assert.ok(sql.every(s=>!/\bGRANT\s+(ALL|SELECT|INSERT|UPDATE|DELETE|CREATE)\b/i.test(s)));
 assert.ok(!sql[4].includes('mapped_principal'));assert.ok(!sql[4].includes('retire_portal_session'));
});
test('combined session grant plan rejects missing or unsafe service role, tenant or database',()=>{
 for(const p of [undefined,{}, {...stage,mode:'production'},{...stage,database:'orange_production'},{...stage,roleName:'oa_staging_callback'},{...stage,roleName:'oa_staging_sessions";--'},{...stage,organizationId:'bad'}])assert.throws(()=>portalSessionGrantPlan(p),TypeError);
});
