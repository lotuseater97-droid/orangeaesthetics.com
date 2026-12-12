import assert from 'node:assert/strict';
import test from 'node:test';
import {portalAuthorizationGrantPlan} from '../db/hosted-review/portal-authorization-runtime-grants.mjs';
const organizationId='00000000-0000-4000-8000-000000000001',suffix='a'.repeat(24);
const staging={mode:'staging_design',database:'oa_staging_review',roleName:'oa_staging_sessions',organizationId};
const rehearsal={mode:'disposable_rehearsal',database:'oa_fixture_db_'+suffix,roleName:'oa_fixture_runtime_'+suffix,organizationId};
test('hosted authorization grant draft is fixed to a named clinic and two routines, not table grants',()=>{
 const sql=portalAuthorizationGrantPlan(staging);
 assert.equal(sql.length,4);
 assert.match(sql[0],/current_database\(\)<>'oa_staging_review'/);
 assert.match(sql[0],/NOT rolsuper/);assert.match(sql[0],/pg_auth_members/);
 assert.match(sql[0],/has_any_column_privilege/);assert.match(sql[0],/has_function_privilege/);
 assert.ok(sql[1].includes(organizationId));assert.ok(sql[1].includes(staging.roleName));
 assert.equal(sql[2],'GRANT USAGE ON SCHEMA oa_portal_auth TO "oa_staging_sessions";');
 assert.match(sql[3],/^GRANT EXECUTE ON FUNCTION oa_portal_auth\.issue_authorization_attempt/);
 assert.match(sql[3],/oa_portal_auth\.consume_authorization_attempt/);
 assert.ok(sql.every(s=>!/\bGRANT\s+(?:ALL|SELECT|INSERT|UPDATE|DELETE|CREATE)\b/i.test(s)));
});
test('authorization grant rehearsal binds exact database suffix and dedicated otherwise ungranted login',()=>{
 const sql=portalAuthorizationGrantPlan(rehearsal).join('\n');
 assert.ok(sql.includes(rehearsal.database));assert.ok(sql.includes(rehearsal.roleName));
 assert.throws(()=>portalAuthorizationGrantPlan({...rehearsal,roleName:'oa_fixture_runtime_'+'b'.repeat(24)}),TypeError);
 assert.throws(()=>portalAuthorizationGrantPlan({...rehearsal,roleName:'oa_fixture_checkin_'+suffix}),TypeError);
});
test('authorization grant draft rejects implicit, mixed, unsafe and injection-shaped configuration',()=>{
 for(const bad of [{}, {...staging,mode:undefined},{...staging,mode:'production'},{...staging,database:'orange_production'},
 {...staging,database:rehearsal.database},{...staging,roleName:rehearsal.roleName},{...rehearsal,mode:'staging_design'},
 {...staging,roleName:'oa_staging_sessions";--'},{...staging,database:"oa_staging_review';--"},{...staging,roleName:'postgres'},
 {...staging,organizationId:'not-a-uuid'},{...staging,organizationId:undefined}]){
  assert.throws(()=>portalAuthorizationGrantPlan(bad),TypeError);
 }
});

test('composition rehearsal requires its own exact-suffix authentication login',()=>{
 const plan={...rehearsal,mode:'disposable_composition_rehearsal',roleName:'oa_fixture_portalauth_'+suffix};
 assert.ok(portalAuthorizationGrantPlan(plan).join('\n').includes(plan.roleName));
 for(const roleName of [rehearsal.roleName,'oa_fixture_portalauth_'+'b'.repeat(24),'oa_fixture_checkin_'+suffix])assert.throws(()=>portalAuthorizationGrantPlan({...plan,roleName}),TypeError);
 assert.throws(()=>portalAuthorizationGrantPlan({...plan,mode:'disposable_rehearsal'}),TypeError);
});
