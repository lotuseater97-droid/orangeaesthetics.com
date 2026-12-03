# Architecture decisions — Orange Aesthetics
Record of existing owner decisions and completion setup, not new clinical or legal approval.
 
| ID | Decision | Authority / status |
|---|---|---|
| OA-ADR-001 | Public Cloudflare Worker static site, contact-only request handler; dedicated protected Node/Neon application. Never expose app/ or private records. | Existing MASTER-PLAN.md, PRODUCTION-DEPLOYMENT-CHECKLIST.md, actual worker.mjs and server. Development only; actual deploy unverified. |
| OA-ADR-002 | Orange cash-pay business; Stripe chosen, sandbox/mock only; no PHI/insurance claims; actual EHR only via approved Practice Fusion arrangement. | Existing MASTER-PLAN.md and PRACTICE-FUSION-CLINICAL-PLAN.md. Live integration blocked. |
| OA-ADR-003 | Distinct member, staff/MA, clinician, manager, owner privileges; opaque short-lived QR, atomic credit and clinical clearance independent of payment. | Existing IV-MEMBERSHIP-APP-SPEC.md and PORTAL-API-CONTRACT.md. Synthetic integration only. |
| OA-ADR-004 | $99/15%, $199/20%, $399/25% eligible Orange-only; proposed 90-day entitlement expiration, immutable expired history, FIFO, protected paid value separate. | Latest consolidated repository owner decision; counsel approval pending. Do not activate expiry or billing. |
| OA-ADR-005 | Exact formulation/same-bag/same-line policy defaults deny, glutathione separate push, no unsupported clinical compatibility or product/dose claims. | Existing clinical policy, evidence register, master plan. Clinical/pharmacist signoff pending. |
| OA-ADR-006 | Governance adaptation uses Forge role/precedence, permanent IDs, phased checkpoints, exact-SHA review and nondeploy development branch; current Auto Continue first wave uses real artifact pins and exact CI. | Completion setup requested 2026-12-03; branch isolation chosen to avoid possible main auto-deployment. Not a claim of Forge native conformance. |
 
Open architect decisions: dedicated authenticated hosting/IdP and BAAs; actual payroll policy/classifications; counsel membership classification and terms; actual merchant, retail and EHR integrations; approved imagery/claims; deployment/DNS/email. These remain human gates. New decisions require owner/architect record and updated governing revision; history is preserved.
