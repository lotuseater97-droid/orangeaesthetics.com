# Orange Aesthetics — private Stripe test webhook runtime

This is an **un-deployed development-only** Node.js HTTP server. It does not modify the public Cloudflare assets-only Worker. It accepts signed Stripe **test** events and calls the Neon development branch's `orange_app.confirm_paid_checkout` function.

## Local setup

Use Node 22+. From `app/server`, run `npm install`. Supply `DATABASE_URL` for a dedicated restricted Neon **development** role and `STRIPE_WEBHOOK_SECRET` from a Stripe test webhook endpoint through your secret manager or local environment. Never commit either value. Run `npm start`. Default binding is loopback `127.0.0.1:8788`, not a public listener.

Stripe CLI test forwarding can target `http://127.0.0.1:8788/api/stripe/webhook`; its signing secret must match the environment variable. A Stripe test Checkout Session must have been created and stored on an existing Neon order by a trusted server before this handler can reconcile it. No checkout-session creation endpoint exists yet.

## Before any deployment

Implement authenticated checkout creation and strict server-side order ownership, least-privilege database permissions, Stripe account identity verification, durable webhook retry monitoring, refunds/disputes, subscriptions, and operational alerts. Confirm that the database role cannot modify arbitrary orders or invoke unsafe functions. Do not place this server behind the public site until security/compliance review, BAAs where applicable, and test-mode end-to-end verification.

No PHI or real patient data may be sent to this development environment.

 
## Independent synthetic private backend (Node 22)
The new local-backend.mjs process does not use Stripe, Neon, OIDC or external services. It binds only to 127.0.0.1 and uses fake records, ephemeral server-owned fixture sessions and simulated MFA. Never use it for actual business/customer/clinical information. Run the integration tests from repository root:
 
    node --test app/tests/local-backend.test.mjs
 
For local development only, generate a fresh 32-byte base64url fixture token in the process environment; set OA_SYNTHETIC_BACKEND=1 and OA_SYNTHETIC_OWNER_TOKEN to that token, then run:
 
    node app/server/local-backend.mjs
 
Default loopback port 8789 (OA_SYNTHETIC_PORT overrides). Startup refuses if real database/Stripe credentials are present. Pass the synthetic bearer token to private routes; POST also requires Origin exactly matching the loopback URL and an idempotency-key. Never commit or log the token. All writes are in-memory fake drafts and disappear on restart. No production setup or provider secrets needed. See ../BACKEND-ARCHITECTURE.md for the route matrix and remaining integration work.

## Credential-free synthetic portal
Run `npm run start:synthetic --prefix app/server` with OA_SYNTHETIC_BACKEND=1 and a freshly generated local fixture token as OA_SYNTHETIC_OWNER_TOKEN (never use an actual password or provider secret). No npm install or external service is required for this standalone runtime. Use the printed loopback /portal URL and the fixture token. The browser keeps the token only in process memory; sign out or reload removes it. No query strings, cookies, local/session storage or external resources. Do not use real records. The server exposes only three fixed HTML/CSS/module assets on loopback. Owner views read actual synthetic API totals, appointments, tasks, inventory, invoices, expenses and audit trail. Owner can create, submit, approve or reject fake expense drafts; no paid action, no financial posting, no real account link. Other synthetic sessions in tests expose server-permitted views only. Data reset on runtime restart. Actual OIDC/MFA, durable Postgres, real payroll/payment/clinical integrations remain unimplemented or unverified. The original hosted development entrypoint and production Worker are unchanged.

## Disposable SQL test infrastructure (no hosted account)
The three development CI jobs create an ephemeral PostgreSQL 16 service, expose it on loopback port 55432, install the checked-in lockfiles with npm ci, and run app/tests/local-postgres-integration.mjs explicitly. The local fixture harness refuses provider credentials, PG connection overrides, and missing explicit disposable mode. It creates a uniquely named database and non-superuser owner role and removes both on teardown. Minimal auth.users, anon and authenticated stand-ins exercise the existing reviewed staging SQL, not actual Supabase or Neon. Run the same test only against an independently disposable service configured exactly as the CI service; never point at an existing business database. This covers real transactions and staged constraints, not production RLS policies, final migration approval or clinical/payment activation. The portal currently remains in-memory; durable store/API composition is a separate next step. Historical orange_app Neon migrations need the missing initial migration reconciled before they can be tested as a full chain.

## Demo member sign-up and login
The optional `npm run start:member-demo --prefix app/server` entrypoint requires the same disposable PostgreSQL 16 service and explicit OA_SYNTHETIC_BACKEND=1 / OA_DISPOSABLE_POSTGRES=1 settings. Install from the checked-in app lockfile first. It exposes the existing loopback /portal, now with separate Member sign-up and Member login forms. Use a made-up username beginning demo- and a new invented password; real credentials and email must not be entered. The database stores salted scrypt digests and hashed expiring single-member sessions; logout revokes the token and a subsequent login rotates it. The member's plan interest is not enrollment or an active subscription. No payment, email, identity-provider account, PHI, or credit issuance. The disposable database and roles are removed at shutdown. This is a local behavior fixture, not the production authentication design; actual OIDC registration/login, verification, recovery, production MFA/security review and approved subscription/payment terms remain gates. Public membership pages remain inquiry-only and do not accept credentials.

## Member dashboard
Registered demo members now have separate account, membership, IV benefits, appointment and receipt views. The API uses server-verified own-account scope and one SQL snapshot. It reuses the existing membership catalog prices/discounts, membershipOverview projection and staged invoice/appointment/payment records through an explicit fixture-only contact link. Sample ledger tables are disposable, read-only from HTTP and seeded only by tests; a new member sees empty history, not an active paid plan. No expiry is applied; historical remaining value is shown separately from current-period sample availability. No real payment, booking, QR authorization or benefit issuance. The catalog's old rollover_days field is deliberately not used; reconcile historical inconsistent expiry policy in the existing S01/S02/E01 tasks before production. Actual production authentication and the missing historical Neon migration baseline remain separate gates.
