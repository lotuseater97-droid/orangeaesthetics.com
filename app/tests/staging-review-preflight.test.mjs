import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {inspectStagingReviewProfile} from '../server/staging-review-preflight.mjs';

const example=JSON.parse(await readFile(new URL('../server/staging-review-profile.example.json',import.meta.url),'utf8'));
const filled=()=>{
 const p=structuredClone(example);
 p.origin='https://preview.example.invalid';
 Object.assign(p.hosting,{provider:'fictional-host',projectRef:'fictional-project',serviceRef:'private-portal'});
 Object.assign(p.identity,{issuer:'https://identity.example.invalid/tenant',jwksUrl:'https://identity.example.invalid/tenant/jwks',workforceAudience:'oa-workforce-preview',memberAudience:'oa-member-preview',clientId:'fictional-client'});
 Object.assign(p.database,{projectRef:'fictional-database-project',branchRef:'isolated-preview',name:'oa_staging_review'});
 return p;
};
test('staging template identifies unresolved metadata and never authorizes deployment',()=>{
 const r=inspectStagingReviewProfile(example);
 assert.equal(r.valid,true);assert.equal(r.configurationComplete,false);assert.equal(r.deploymentAllowed,false);
 assert.deepEqual(r.errors,[]);
 assert.ok(r.missing.includes('identity.issuer'));
 assert.ok(r.missing.includes('database.branchRef'));
 assert.ok(r.unresolvedGates.includes('HOSTED_GRANTS'));
 assert.ok(r.unresolvedGates.includes('OIDC_SESSION_ADAPTER'));
 assert.ok(r.unresolvedGates.includes('OA-J02'));
});
test('filled fictional staging planning profile still requires independent approvals and cannot deploy',()=>{
 const r=inspectStagingReviewProfile(filled());
 assert.equal(r.valid,true);assert.equal(r.configurationComplete,true);assert.deepEqual(r.missing,[]);
 assert.equal(r.deploymentAllowed,false);assert.equal(r.unresolvedGates.length,11);
 assert.equal(JSON.stringify(r).includes('identity.example.invalid'),false);
});
const cases=[
 ['deployment switch',p=>p.deploymentEnabled=true,'deploymentEnabled'],
 ['production environment',p=>p.environment='production','environment'],
 ['extra credential field',p=>p.identity.clientSecret='invented-secret','identity'],
 ['public site reuse',p=>p.origin=p.publicOrigin,'origin'],
 ['production portal reuse',p=>p.origin=p.reservedProductionOrigin,'origin'],
 ['HTTP origin',p=>p.origin='http://preview.example.invalid','origin'],
 ['credential-bearing URL',p=>p.identity.issuer='https://user:secret@identity.example.invalid','identity.issuer'],
 ['foreign JWKS',p=>p.identity.jwksUrl='https://another.example.invalid/jwks','identity.jwksOrigin'],
 ['insecure JWKS',p=>p.identity.jwksUrl='http://identity.example.invalid/jwks','identity.jwksUrl'],
 ['shared audiences',p=>p.identity.memberAudience=p.identity.workforceAudience,'identity.distinctAudiences'],
 ['staff MFA disabled',p=>p.identity.staffMfaRequired=false,'identity.staffMfaRequired'],
 ['member session omitted',p=>p.identity.memberSessionRequired=false,'identity.memberSessionRequired'],
 ['weak PKCE',p=>p.identity.pkce='plain','identity.pkce'],
 ['fixture database',p=>p.database.name='oa_fixture_db_example','database.name'],
 ['database TLS disabled',p=>p.database.tlsVerificationRequired=false,'database.tlsVerificationRequired'],
 ['shared database role',p=>p.database.roles.medication.role=p.database.roles.callback.role,'database.roles.medication.role'],
 ['shared database secret reference',p=>p.database.roles.medication.secretEnv=p.database.roles.callback.secretEnv,'database.roles.medication.secretEnv'],
 ['connection URI instead of secret reference',p=>p.database.roles.callback.secretEnv='postgresql://user:secret@db.example.invalid/database','database.roles.callback.secretEnv'],
 ['insecure cookie',p=>p.sessions.secure=false,'sessions.secure'],
 ['readable cookie',p=>p.sessions.httpOnly=false,'sessions.httpOnly'],
 ['weak cookie policy',p=>p.sessions.sameSite='None','sessions.sameSite'],
 ['excessive idle duration',p=>p.sessions.idleMinutes=60,'sessions.idleMinutes'],
 ['excessive absolute duration',p=>p.sessions.absoluteHours=24,'sessions.absoluteHours'],
 ['missing session revocation',p=>p.sessions.authoritativeRevocation=false,'sessions.authoritativeRevocation'],
 ['unencrypted backup',p=>p.backups.encrypted=false,'backups.encrypted'],
 ['infrequent backup',p=>p.backups.dailyIntervalHours=48,'backups.dailyIntervalHours'],
 ['backup shares credentials',p=>p.backups.separateCredentials=false,'backups.separateCredentials'],
 ['real patient data enabled',p=>p.effects.realPatientData=true,'effects.realPatientData'],
 ['live payments enabled',p=>p.effects.livePayments=true,'effects.livePayments'],
 ['synthetic login enabled',p=>p.effects.syntheticLogin=true,'effects.syntheticLogin'],
 ['public registration enabled',p=>p.effects.publicRegistration=true,'effects.publicRegistration'],
 ['approval gates removed',p=>p.gates=[],'gates']
];
for(const [label,mutate,expected] of cases)test('staging preflight rejects '+label,()=>{
 const p=filled();mutate(p);
 const r=inspectStagingReviewProfile(p);
 assert.equal(r.valid,false);assert.equal(r.configurationComplete,false);
 assert.equal(r.deploymentAllowed,false);assert.ok(r.errors.includes(expected));
 assert.ok(!JSON.stringify(r).includes('invented-secret'));
 assert.ok(!JSON.stringify(r).includes('user:secret'));
});
test('staging preflight rejects malformed structures without echoing values',()=>{
 for(const input of [null,[],{},'secret input',42]){
  const r=inspectStagingReviewProfile(input);
  assert.deepEqual(r.errors,['profile']);assert.equal(r.deploymentAllowed,false);
 }
});
