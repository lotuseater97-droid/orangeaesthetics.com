# Orange Aesthetics owner operating runbook — development draft
Status: not a live app. Do not use synthetic previews as actual business records.

## Daily
- Review new inquiries and appointment requests; avoid clinical detail in ordinary CRM.
- Review assigned tasks, staff coverage and supply reorder alerts.
- Confirm appointments only in the actual scheduling system; requests are not confirmed bookings.
- Match cash/check collections to physical receipts and prepare deposit records.

## Weekly
- Reconcile issued invoices with succeeded payments, refunds and current balances.
- Resolve orphan payments, cross-organization links, overpayments and missing deposits before exporting financial reports.
- Review vendor bills, expense approvals, reorder thresholds, inventory adjustments and membership redemption exceptions.
- Check failed notifications, access events and backup status.

## Monthly
- Export allowlisted invoice, payment, expense and inventory registers; review CSVs for accuracy.
- Reconcile bank deposits, Stripe payouts and cash/check against accounting statements.
- Review revenue by service, operating expenses, membership liability, aging receivables and refunds.
- Confirm role access for departed staff; retain audit events and restore-test backups.

## Launch prerequisites
A dedicated Orange Aesthetics database, protected authentication, per-record authorization, transaction-safe financial posting, audited server-side API, verified payment integrations, privacy/clinical review and tested backups. The local disposable backend implements persistent synthetic workflows; it is not a hosted, approved business database.


## Synthetic operations rehearsal — 2026-12-09

Use only the approved loopback disposable runtime and invented records. Existing automated browser journeys exercise owner, manager, clinician, medical-assistant and member roles; the standalone member-demo entrypoint currently accepts a configured fixture owner token. Do not treat test tokens or simulated MFA as production staff identity.

Daily workflow:
1. Open Service requests. Use full-queue counts, status filters and literal contact lookup to prioritize new callbacks; mark contacted only after the invented contact is reviewed. Staff arrange an agreed time. Public visitors cannot select times.
2. Open Scheduling. Verify resource availability and review any new appointment. To change a future confirmed callback booking, open its reschedule review, find a replacement time and record explicit customer agreement. Confirm original appointment identity and retained prior-time history. Arrived or treatment-linked records cannot be moved. Do not create duplicate bookings.
3. Open Daily reception. Match the correct confirmed visit with a reviewed member QR scan or guest arrival. A check-in is administrative evidence only, never treatment authorization or credit consumption.
4. Open Skincare pickups as owner or manager. Verify the exact paid order and reserved items before handoff. Escalate held, refunded or inconsistent orders to the owner. No actual payment or shipping is authorized.
5. As owner, use guest contact lookup and registered customer retail history. Preserve distinct account/guest identities, verified order-access boundaries and suppression records. No marketing delivery.
6. Review procurement, staffing, financial and membership workspaces using invented data. Reconcile original evidence rather than creating replacement ledgers. Final profit, actual payroll compliance and lawful credit forfeiture are not established by the rehearsal.

Before authorized staging, obtain the approvals in governance/HUMAN-GATES.md, confirm exact candidate SHA and completed regression results, verify dedicated identity/hosting/database and backup/rollback, and rehearse staff operations with fake records. Actual QR hardware, external notification delivery, merchant test-mode acceptance and clinical/commercial policies need separate approved tests. Do not deploy the disposable fixture or enter actual customer records.

### Standalone workforce rehearsal entrypoint (candidate)

The existing member-demo launcher now supports explicit four-role rehearsal: OA_DEMO_WORKFORCE_REHEARSAL=1 with four distinct generated fixture tokens (owner, manager, clinician and MA) and the existing disposable flags. See [server README](server/README.md#standalone-four-workforce-role-operational-rehearsal) for launch commands. Register the member separately using a fictional demo- username; do not share owner credentials among roles.

In one running session, rehearse member callback -> manager contact and agreed booking -> reception arrival -> assigned clinician review and permitted simulated completion, and separately owner stock receipt -> simulated retail purchase -> manager pickup. Exercise staff clock/break and owner gross-pay preparation if explicitly enabled. Verify owner-only accounting and customer access are denied to other roles, and member self-scheduling remains disabled. Existing browser evidence is not human operational acceptance; record actual observations against the candidate SHA. On stop the generated database is discarded. Never start the fixture with real credentials or records.
