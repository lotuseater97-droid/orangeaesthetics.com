# Requirements trace and completion index

Status: alignment review, not implementation acceptance. As of 2026-12-03. Reviewed development head: `0f65e41f566f70f3fe2df997dc24e25565857569`. Authoritative requirements remain MASTER-PLAN.md and the detailed approved specifications; execution authority remains AGENTS.md, BUILD-REGISTRY.json, WORK-ORDER.md and the active pinned profile. This index adds no product scope or authorization. Original file-to-review assignment: AUDIT-BASELINE.json. Observations and open defects: AUDIT-FINDINGS.md.

| Requirement domain | Authorized execution and review | Evidence needed before software completion |
|---|---|---|
| Public marketing, service pages, pricing, approved CTAs, privacy, brand and SEO | OA-A01–A17 and relevant OA-R packs | Canonicals, sitemap/robots, route and asset tests, responsive browser screenshots/journeys, inquiry-only commerce and no private assets |
| Secure private platform and database | OA-B01–B16, OA-S04–S08 | Reproducible dependencies, migrations/rollback and tenant isolation; trusted server auth, MFA, least privilege, schema consistency, no secrets/real data, synthetic browser tests |
| Owner dashboard, scheduling, expenses, inventory, revenue and reports | OA-C01–C25, OA-S05, OA-I05 | Mounted protected API, persistent data, reconciled complete totals, access matrix, approvals, audit trail, failure/empty/error paths and synthetic end-to-end tests |
| Staff scheduling, time clock, break policy and payroll preparation | OA-D01–D12 | Actual events, immutable corrections, paid/rest vs unpaid meal/unknown, configurable draft daily/weekly OT/DT and premium review, rate/timezone boundary tests, approved export only; no payroll filing |
| Member portal, membership eligibility, QR and credit lifecycle | OA-E01–E11, OA-S01/S02 | Plan/catalog parity, paid source, FIFO, no unauthorized expiry, immutable history, refund/reversal, QR replay/tenant isolation and member own-account browser flow |
| Checkout and accounting reconciliation | OA-F01–F07 | Test-only payment state, minimal nonclinical labels/metadata, server amounts, idempotent reservation/webhook/grant, rollback, refund/dispute/failed/expired state and financial reconciliation |
| IV and Practice Fusion clinical boundary | OA-G01–G05, OA-S03/S04 | Evidence provenance, exact formulation, fail-closed same-bag/same-line, separate glutathione push, authorized clinical clearance, no real orders/PHI; clinician and legal gate remains separate |
| Retail catalog and operations | OA-H01–H03 | Catalog approval, inventory/order/receipt reconciliation and default-disabled merchant activation |
| Repository-wide semantic review | OA-R01–R44, AUDIT-BASELINE.json | Actual immutable commit, blob hashes, every contiguous line range, specific findings and remediation links; review changed/new files at integration |
| Integration, recovery, threat model and release candidate | OA-I01–I09 | Archive/restore rehearsal, monitoring and incident response, data-flow and threat model, dependencies/license/vulnerability review, exact-SHA CI, full synthetic system/browser tests, rollback and operating manual |
| Human/external approval | OA-J01–J06, HUMAN-GATES.md | Explicit legal/clinical, hosting/identity/DB/BAA, merchant, DNS/notification, live staging and production approvals; never automatically dispatched |

## Closure rule
Every nonhuman task requires the registered acceptance evidence, exact artifacts and verified receipt/checkpoint; no blanket completion for a phase. Every finding must be closed with evidence or explicitly remain open under a reviewed disposition. Do not infer clinical/legal approval, live readiness or successful tests from planning text. All 30 waves are pre-authored but only W01 is active. Controller transition dependency is documented separately. Human gates remain excluded from the autonomous queue.

### Post-baseline and runtime integration coverage

[POST-BASELINE-REVIEW.json](POST-BASELINE-REVIEW.json) lists all 47 additional tracked files at the inspected 362-file development snapshot. Its review-task links point to existing integration/final audit tasks, not additional dispatch authority. Review every subsequently changed/new file at the final candidate too. OA-BACKEND-PREP-001 is a synthetic preparatory foundation: S07/B04 integrate startup and configuration, B12 reuses its route/adapter boundary, C12/C17 extend the expense/read paths, I05/I06 review the complete actual candidate. Do not build a second independent backend or credit existing code as a completed dispatch task without verified acceptance. Controller publication/rotation is a separate engineering dependency; see the rotation contract and execution README.
