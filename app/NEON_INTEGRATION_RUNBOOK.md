# Neon development checkout verification

This project deliberately keeps checkout and owner-approval endpoints disabled in `app/server/index.mjs`. Do not enable them as part of test setup.

## 1. Ordinary CI
Open [Checkout integration tests](https://github.com/lotuseater97-droid/orangeaesthetics.com/actions/workflows/checkout-integration-tests.yml), select **Run workflow**, and leave **Run rollback-only signed webhook test against Neon development** unchecked. Confirm the `checkout` job succeeds, including syntax verification, dependency installation and the TAP report. A green workflow with a skipped Neon job does **not** establish database integration success.

## 2. Optional real Neon integration
In GitHub repository settings, create an Actions environment named `neon-development` with appropriate reviewer protection. In that environment add the secret `NEON_DEV_DATABASE_URL` using a connection URL for the **development branch only** (`br-nameless-wave-bfsa2x6n`). Do not paste the URL into an issue, commit, workflow input or chat. Use a direct connection, not a pooler. The test pins the known development endpoint `ep-young-rain-bfjamlfd.c-5.us-west-2.aws.neon.tech` and database `neondb`; if Neon rotates the endpoint, verify the new hostname against the Neon API before updating the test.

Manually run the workflow and check the Neon integration option. This launches `neon-development-integration` with `ALLOW_ROLLBACK_DB_TEST=true`. It fails if the secret is missing, the branch marker is incorrect, or the URL does not match the approved development endpoint. It creates only synthetic records inside a transaction, sends HMAC-signed Stripe **test-mode** events through the application handler, checks duplicate-event and cross-order replay protection, and rolls back. No live Stripe API calls are made.

**Evidence required before claiming success:** both GitHub jobs must report success on the same manual workflow run; the Neon integration job must actually execute (not skip); inspect its logs for the Node test result; confirm no test data persisted. Record the workflow run URL and commit SHA.

## 3. Production remains blocked
Do not activate live checkout until a dedicated least-privilege database role, real authenticated member and owner sessions, deployment and secrets review, Stripe test-mode reconciliation, refunds/disputes policy, and security review are complete. The public Cloudflare assets-only site is not a secure payment backend.

## 4. Historical migration baseline and staging preparation — 2026-12-09 Pacific

Repository migration history was enumerated at ab7bc16bd99f5eedadfb5b4c0c1f044b96298892. The tracked chain starts at 002_neon_redemption_safety.sql and continues consecutively through 012_paid_checkout_distinct_event_idempotency.sql; the first migration-directory commit adds 002, not 001. Migration 002 explicitly requires the initial orange_app tables and redeem_credit routine. The root schema.sql is an unqualified historical proposal, not that initial migration. The disposable PostgreSQL fixture exercises a separate public.oa_* staged business schema plus oa_private fixture-specific tables, fake auth.users and browser-role stand-ins; it does not validate the orange_app baseline.

Do not manufacture migration 001 from the draft, apply 002 to an empty database, or run the disposable bootstrap/seed files on a hosted database. Keep 002–012 immutable. The existing authorized hosted dev branch is the only potential source for independently recovering the historical schema, and its current state must be treated as potentially containing applied 002–012 changes; a current schema snapshot is not evidence of the original 001.

Preparation and acceptance order:
1. Recover the exact 001 from the original migration record if available. Otherwise obtain an authorized schema-only snapshot of the verified development branch (no data, credentials, or dumps of business records) and document it as a reviewed forward baseline at its actual migration level, not a fabricated historical 001. Compare definitions, routines, constraints, grants and migration evidence against 002–012; identify drift and baseline provenance.
2. Reconcile the staged business tables and the actually required local business extensions into explicit forward-only hosted migrations. Separate fixture identity/session tables, seeds, test-only checkout/provider/clinical policies and PostgreSQL bootstrap from genuine durable business entities; establish real identity mapping and least-privilege runtime roles. Do not copy the local adapter's simulated authorization into hosted staging.
3. On a fresh disposable PostgreSQL database, verify clean creation from the recovered/reviewed baseline, an upgrade from an inventoried previous schema, invariant constraints, tenant isolation, grants, rollback/error behavior and record-preserving migration. Document exact candidate checksums and results. A green local demo does not pass this gate.
4. Only after dedicated staging approval, backup/restore evidence, verified endpoint and limited role credentials, perform an authorized synthetic-only hosted migration rehearsal and the existing rollback-only verification. No production schema changes, no live provider activity, no real identity or customer data.

The existing Stripe tooling restriction is unchanged: do not retry or circumvent it. The missing baseline, hosted auth/role mapping, fixture-to-hosted migration extraction and private API composition remain actual engineering requirements, not automatically waived by obtaining credentials.
