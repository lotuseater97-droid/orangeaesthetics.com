import test from 'node:test';
import assert from 'node:assert/strict';
import {requireDisposableConfig,localSqlPaths} from '../db/local-postgres-fixture.mjs';
test('local PostgreSQL harness fails before any connection with unsafe configuration',()=>{
 assert.throws(()=>requireDisposableConfig({}),/Explicit disposable/);
 for(const key of ['DATABASE_URL','NEON_DEV_DATABASE_URL','STRIPE_SECRET_KEY','OIDC_ISSUER','PGHOST','PGPORT','PGPASSWORD','PGSERVICE','PGSSLMODE','PGOPTIONS'])assert.throws(()=>requireDisposableConfig({OA_DISPOSABLE_POSTGRES:'1',[key]:'not-a-fixture'}),/Remove external/);
 assert.throws(()=>requireDisposableConfig({OA_DISPOSABLE_POSTGRES:'1',STRIPE_LIVEMODE:'true'}),/Remove external/);
 const cfg=requireDisposableConfig({OA_DISPOSABLE_POSTGRES:'1'});
 assert.equal(cfg.host,'127.0.0.1');assert.equal(cfg.port,55432);assert.equal(cfg.database,'oa_fixture_control');assert.equal(cfg.ssl,false);
});
test('local fixture applies only explicit existing staged business schemas',()=>{
 assert.deepEqual(localSqlPaths(),['db/local-postgres-bootstrap.sql','business-schema.staging.sql','idempotency-migration.staging.sql','invoice-pricing-migration.staging.sql','booking-reservations.staging.sql','db/local-member-fixture.sql','db/local-member-dashboard-fixture.sql','db/local-member-cart-fixture.sql','db/local-guest-retail-fixture.sql','db/local-checkin-fixture.sql','db/local-appointment-fixture.sql','db/local-staff-time-fixture.sql']);
 assert.ok(localSqlPaths().every(path=>!path.startsWith('migrations/')));
});
