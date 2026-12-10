# Production deployment and acceptance checks — Orange Aesthetics

## Current release architecture (repository verified)
- Cloudflare Worker service: `orangeaesthetics-com`; production hostname intended: `orangeaesthetics.com`.
- `wrangler.toml` uses `main = "worker.mjs"`, `ASSETS` binding, `[assets] directory = "."`, and `run_worker_first = true`.
- `worker.mjs` handles `POST /api/appointment-request` and imports the contact-only handler from `functions/api/appointment-request.js`. The handler is not deployed automatically as a Pages Function.
- Repository commits do **not** prove Cloudflare deployment. Latest production SHA, connected branch, custom domain and secret configuration remain unverified.
- A **manual-only** GitHub Actions deployment workflow was added in commit `9381d1f` (`.github/workflows/deploy-cloudflare.yml`); its static audit passed. It has **not** been run and does not deploy on push. Verify any separately configured Cloudflare Git integration in the Cloudflare dashboard.
- The API returns HTTP 503 when `APPOINTMENT_NOTIFICATION_ENDPOINT` or `APPOINTMENT_NOTIFICATION_TOKEN` is missing; do not treat the contact form as operational until delivery is confirmed.

## Latest appointment readiness finding (2026-11-23)
- Live smoke run https://github.com/lotuseater97-droid/orangeaesthetics.com/actions/runs/45281401842 reported HTTP 503 for all three invalid POST probes. The handler at that time checked notification configuration before payload validation.
- GitHub commits `8d89ca7` and `362d439` moved payload validation ahead of notification configuration and added regression coverage. Static audit, business foundation and checkout integration tests passed for `362d439`.
- **The fix is not confirmed deployed.** Re-run production smoke only after verifying the updated Worker is deployed; expected invalid POST statuses are 400 (malformed JSON), 415 (unsupported content type) and 403 (wrong origin). If all remain 503, investigate deployed revision/configuration; do not weaken smoke expectations to make the run green.
- Even after these probes pass, a valid contact request must remain unavailable (503) unless the approved notification endpoint and token are configured. End-to-end delivery requires a separate synthetic submission with explicit destination approval.

## Manual deployment workflow setup (not yet executed)
1. In GitHub repository **Settings → Environments**, create `production` and enable required reviewers/branch restrictions as appropriate. The workflow references this environment, but merely naming it does not enforce approval.
2. Add repository or production-environment secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Use a scoped Cloudflare token authorized to deploy this Worker and its assets; do not commit credentials. Do not configure secrets in this chat.
3. Confirm Cloudflare Worker name `orangeaesthetics-com`, custom domain routing and whether Cloudflare's own Git integration also deploys automatically, to avoid competing deployment sources.
4. Open https://github.com/lotuseater97-droid/orangeaesthetics.com/actions/workflows/deploy-cloudflare.yml → **Run workflow**, select `main`, enter `DEPLOY`, and approve the protected environment if prompted. **Only do this after owner authorization and configuration review.**
5. Workflow runs static asset checks and Worker tests, deploys with Wrangler, and then runs the live production smoke test. Record deployed commit and deployment ID from Wrangler logs and verify Cloudflare dashboard revision. A passing smoke run does not prove notification delivery.
6. Configure approved notification destination secrets in Cloudflare separately and complete the controlled synthetic delivery test.

## Deployment verification (required before announcing launch)
1. In Cloudflare Workers & Pages, open `orangeaesthetics-com` and confirm the service is a Worker, the route/custom domain is `orangeaesthetics.com`, and deployment source points to the intended repository and branch.
2. Compare the **actual deployed commit SHA** with the intended GitHub commit. If they differ, inspect the build/deploy pipeline before changing DNS or service type.
3. Confirm deployment uses `worker.mjs`, the `ASSETS` binding and the asset exclusion rules; verify the deployment logs show success.
4. Configure `APPOINTMENT_NOTIFICATION_ENDPOINT` and `APPOINTMENT_NOTIFICATION_TOKEN` as Cloudflare Worker secrets only after approving the destination and privacy handling. Never put values in GitHub, HTML or logs.
5. Review Cloudflare rate-limiting/WAF rules for `POST /api/appointment-request`; input validation and the honeypot do not substitute for edge abuse controls.
6. Run GitHub Actions **Static audit** for the deployment commit. Then manually run **Production smoke test** (`.github/workflows/production-smoke.yml`); it performs read-only GET checks for page identity, security headers and private-file blocking.
7. With the notification provider configured, submit one clearly synthetic contact-only request from the public form. Verify delivery at the approved destination, the success message, and the failure/phone fallback. Do not use real patient data or clinical details.
8. Record tested deployment SHA, CI run URL, smoke run URL, date, and who approved the release. Do not claim launch readiness before these are documented.

## Verified automated checks (2026-11-23)
- Static audit passed for GitHub commit `20ad307`: https://github.com/lotuseater97-droid/orangeaesthetics.com/actions/runs/45280705190
- Live production smoke passed for GitHub commit `20ad307`: https://github.com/lotuseater97-droid/orangeaesthetics.com/actions/runs/45280705292
- The live test exercises 20 public page routes and 10 private/API/encoded-path routes; checks expected statuses, destination, security headers, and page-specific title markers.
- **Important distinction:** the workflow checks the current public hostname using the test script at `20ad307`; it does **not** identify the deployed Cloudflare Worker revision or test POST notification delivery.

## Public smoke-test matrix
- Homepage: hero slogan, equal aesthetics/IV links, six treatment cards, no standalone Flourish Longer promotion.
- Navigation on 375px, 768px, 1280px: Home, Aesthetics, IV Therapy, Providers, Memberships, More, Pacific external, Request Appointment; dropdown keyboard focus and click behavior; no clipped menu.
- Both specialty landing pages: no missing CSS, correct hero images, CTAs and price-menu links.
- Pricing: Botox $11/unit, hydration $50, Mini PlenishIV $99, Full $149, NAD+ 500 mg $500; confirm owner-approved values before public use.
- Memberships: $99/$199/$399 and 15%/20%/25%, enrollment request only; no real checkout or credits.
- Appointment request: if notification service is not configured, form must show unavailable + phone; if configured, test a non-patient synthetic submission and verify receipt and no PHI.
- Inspect browser console, 404s, images, mobile scrolling, HTTPS/canonical domain, SEO metadata, robots and sitemap.

## Release blockers
- Live production GET smoke passed on 2026-11-23 (30 routes checked; later page-title validation also passed). Cloudflare deployment commit SHA and visual/browser tests remain unverified.
- Notification endpoint, payment, member portal, staff and owner portals not production ready.
- Legal/clinical approval of membership rollover and infusion marketing pending.
- No real patient data in testing.

## Remaining work
- Static audit and live read-only production smoke passed for GitHub commit `20ad307` on 2026-11-23; these checks do not establish that Cloudflare serves that exact commit. Cloudflare deployed SHA, notification secrets, and end-to-end delivery remain unverified.
- Responsive/mobile and accessibility QA, pricing/legal/clinical approval, and member/payment portals remain separate launch decisions.
- No real patient data in tests. The public form is contact-only, not a clinical intake or confirmed booking system.


## Credential-independent readiness update — 2026-12-09 Pacific

The isolated build/credential-free-backend-20261208 branch now contains persistent disposable PostgreSQL customer, guest/member checkout, inventory, procurement, staffing, payroll preparation, membership, financial, callback, scheduling, reception and pickup workflows. These are not production migrations or a deployed private backend. Portal/browser runs 48483855509 and 48483855528 passed the prior pickup/customer candidate. Portal 48497381405 and public browser 48497381413 passed the new staff-reschedule candidate; final integration test-only corrections are at dbb496a, with final regression runs listed in the work order.

Use the existing static audit and credential-free browser/database workflows as offline acceptance, not as permission to publish. The production deployment action remains manual-only and main-only. Do not merge or trigger it. No secrets or provider configuration are changed by these tests.

Before hosted staging or release, resolve the historical Neon migration baseline and protected production identity/session composition, verify least-privilege database permissions and backups/rollback, then obtain approved external integration credentials and perform authorized synthetic delivery/merchant/device tests. Actual owner/counsel/clinical approvals and the existing six human gates remain mandatory. Do not point the disposable fixture at a business database. The existing provider tooling restriction remains unresolved. Production charges, real data collection, notifications, payroll disbursement and treatment/credit activation are not authorized.

## Operational rehearsal / hosted migration boundary — 2026-12-09 Pacific

All five requested final candidate workflow runs (foundation 48497817170, checkout 48497817086, static 48497817126, portal 48497817054, public 48497817195) passed their local checks; hosted Neon job was skipped. The standalone multi-role launcher candidate uses the same disposable DB and independently configured role tokens. Verify its new tests before recording acceptance. The historical Neon migration baseline is absent; see app/NEON_INTEGRATION_RUNBOOK.md for the exact separation of the historical chain, staged business SQL and fixture-only schema. Do not run the local fixture on hosted infrastructure or use production deployment as a substitute for private backend composition.

## Hosted schema recovery / initial core candidate — 2026-12-09 Pacific

Standalone workforce integration passed at ffef4fe (foundation 48500138297, checkout 48500138237, static 48500138241); hosted checkout job skipped. Current Neon development schema was recovered read-only, not applied. See app/db/hosted-review and app/NEON_INTEGRATION_RUNBOOK.md. Fresh-only baseline and business core candidate are not upgrades for existing databases; actual staging requires reviewed drift/upgrade path, dedicated runtime role permissions, identity provider configuration, remaining operation integration, backups and explicit approval. The new protected read/internal draft composition is not published or production wired; verify its disposable tests. No actual customer data or payments.

## Hosted callback and canonical member linkage — continuation 2026-12-10 Pacific

Starting checkpoint 804600e55e8df6739bb9ac8977ec8b862a1faad2. Foundation 48500879962, checkout 48500879884 and static 48500879932 passed (742 application tests, nine mandatory business/hosted core integration tests and 44 member integration tests, one intentional policy skip). The hosted Neon checkout job was skipped; portal 48500879907 and public 48500880064 were still running at the first verification. The recovered forward baseline and first hosted core passed disposable creation, authorization and transactional draft tests; no rebuild or historical migration rewrite.

Prepared business-callbacks.sql with explicit organization/member/contact linkage to the existing orange_app.members canonical records, no automatic identity matching, and separate callback/event/appointment linkage records. Reused the tested callback service workflow for local and hosted adapters; local fictitious contact restrictions and disposable brand remain. New unpublished hosted member and staff callback HTTP composition verifies signed OIDC subjects with separate audiences, workforce MFA and current mapped membership, and supports own requests, manager/owner queue/search/counts and reviewed status transitions. Hosted guest intake and booking writes are not exposed. No live provider, clinical, notification, payment or scheduling activation. Existing guest/appointment links can be read, but hosted scheduling/rescheduling and reception write composition remain to be integrated. The first hosted core now explicitly retains the existing owner-only financial boundary rather than allowing manager financial access through older general capabilities.

Added a narrowly scoped single-clinic callback role grant-plan candidate with fixed tenant RLS policies, scoped security-barrier member/staff directory views, column-limited appointment reads and callback insert/status/event privileges; no direct member/identity/order/finance/appointment writes, no role creation on hosted infrastructure. Mandatory integration now exercises a separate unprivileged login on the disposable candidate and verifies actual authorization, callback idempotency, filtering, retained events, guest booking visibility, denied cross-tenant access and no self-scheduling/public intake. New results must be verified before claiming acceptance. Actual least-privilege grants for other hosted workflows, protected hosting, IdP token semantics/session lifecycle and upgrade/backup acceptance remain incomplete. No database migration applied to existing hosted development or production, no new credentials, no Stripe bypass, real data or service activation.

Next: verify actual new CI. Complete the hosted staff scheduling and reception path using the existing capacity/reservation and callback rules, canonical member mapping, explicitly configured roster/room/service schedule (no fixture identifiers or clinical shortcuts), retained reschedule/arrival history and appropriate restricted database grants. Then integrate the remaining canonical member/retail/stock and staff time operations without discretionary accounting expansion. Reconcile protected routes and staging migration/upgrade evidence; separate external activation approvals. Preserve all prior verified synthetic workflows and production restrictions.

## Hosted staff scheduling and reception candidate — 2026-12-10 Pacific

Starting 3c73a4b78d25a934238d6425114726800fb434d1: foundation 48501771458, checkout 48501771286, static 48501771386 and public browser 48501771368 passed; 742 policy/application + 10 PostgreSQL + 44 member tests passed, one intentional skip, zero failures. Hosted Neon job skipped. Portal 48501771375 still running at first verification. Prior hosted callback integration passed under actual restricted disposable role; no rebuild.

Prepared business-scheduling.sql, an explicit dated provider/room/service configuration validator, and a hosted adaptation of the existing staff booking, rescheduling, handoff and reception transaction workflow using existing capacity, reservation and local-time helpers. No default roster or opening hours; only explicitly configured available dated windows and active authorized provider mappings. Members remain callback-only; staff must confirm agreement. Canonical member-contact mapping, retained appointment and callback events, original booking replay and reviewed reschedule history are preserved. Administrative reschedule/handoff reasons are allowlisted codes, not arbitrary clinical text; hosted UI needs corresponding binding. Only future unarrived confirmed callback cancellation is exposed; no completion, clinical clearance, payment, benefit redemption or treatment authorization. The QR provenance and arrival schema is prepared and reception links only consumed, unrevoked same-day scan evidence for the correct canonical member. Actual hosted QR credential issuance/scanning, station integration, provider/session revocation semantics and hardware acceptance remain outstanding. Paid IV fulfillment is not connected; any future fulfillment must require arrival evidence and preserve the no-reschedule-after-arrival rule.

Hosted callback composition exposes scheduling endpoints only with explicitly supplied policy. Added optional scheduling-specific grants and fixed-tenant RLS policies; role cannot read raw credential/scan tables, modify arrival/action evidence, or access payments. Dedicated isolated hosted-schedule-candidate integration exercises actual restricted PostgreSQL login, signed staff/member auth, booking conflict/replay, reschedule/replay, guest/member arrival and forbidden operations; new CI results pending. Prior local scheduling implementation remains unchanged. No hosted mutation, data access or external service activation. Actual production grant/upgrade and security acceptance are not established.

Next: verify new runs, fix genuine failures; finish hosted QR issuer/scan adapter only against independently approved session semantics (retain synthetic-only acceptance), remaining staff scheduling UI contract, then prioritize canonical membership/retail/stock and staff time workflows with restricted permissions, keeping callback-only launch and all payment/clinical gates. No new discretionary features.

## Hosted session-bound QR check-in and schedule interface candidate — 2026-12-10 Pacific

Starting f61131806be5fb94d95fa5151cc316ccca4fc447: foundation 48502721319, checkout 48502721305 and static 48502721300 passed; 742 policy/application, 11 database and 44 member tests passed, one intentional skip and zero failures. Hosted staff booking, rescheduling and reception test passed with restricted PostgreSQL role. Browser runs 48502721332 and 48502721373 were still running at first verification. Hosted provider/payment acceptance is not established.

Added business-checkin.sql and hosted-checkin.mjs: the existing opaque random QR, hash, expiry and matrix primitives now operate on canonical member mappings and independently provisioned hashed authoritative member sessions. A signed unambiguous member sid is required; a signed JWT alone cannot create a session. Issuance requires active mapped member and recorded active session, expires within 60 seconds or earlier JWT/session expiry, revokes previous unconsumed codes and limits issuance; scan requires authenticated MFA workforce, rechecks membership/session, serializes consumption and records a single immutable arrival scan. Session revocation is serialized with QR operations and cannot be reversed; credential/session hashes never return in API responses. No identity/eligibility verification, redemption, clinical clearance or payments. Existing receptionist linkage accepts only consumed matching scan evidence. Separate QR login grant candidate, fixed-tenant RLS and separate disposable test pool; schedule role cannot read raw QR data, QR role cannot provision sessions or mutate appointments. Hosted QR routes remain unpublished and require explicit separate pool and schedule policy. Staff scan/history supports all four MFA workforce roles, arrival linkage remains manager/owner only. Hardware/native station route remains disabled. Real IdP session provisioning/revocation event integration, external request throttling, independently reviewed permissions, upgrade acceptance and hardware are required before activation; synthetic tests create only invented session records.

Connected schedule default-date and administrative reason-code contract to existing prototype controls, retaining original local free-text behavior when no server reason list is supplied. This is interface contract compatibility, not hosted browser acceptance. Added mandatory restricted-role disposable QR -> scan -> reception integration, replay/expiry/revocation, session/role boundaries, no payment/clinical effects and default schedule tests. New regressions pending. No changes to existing hosted database, business records, production deployment, Stripe restrictions or clinical policies. Next: verify new runs, correct genuine failures, then prioritize canonical member dashboard/membership credit and retail/stock/staff time operations; do not expand ancillary features. Complete protected hosted UI/runtime composition, safe migration upgrade, staging and external activation gates.
