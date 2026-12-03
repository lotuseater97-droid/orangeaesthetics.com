# Human-only approvals — excluded from autonomous development

These are not engineering dispatch items and must never be placed in an Auto Continue config. Developers may prepare drafts, synthetic tests and evidence, but cannot attest on behalf of a human or activate real systems.

## OA-J01 — Legal and clinical approvals
Obtain actual professional entity/scope, contract, renewal/expiry/refund/gift-value, privacy, clinical policy and marketing approvals; owner/counsel/clinician required.
Dependencies: OA-I06. State: awaiting actual owner/professional authorization; evidence must identify approving person, date, exact scope and applicable candidate SHA. No credentials in GitHub.

## OA-J02 — Dedicated hosting, identity, DB and BAAs
Owner verifies dedicated accounts, security/BAAs, backups, MFA, environment secrets and authorized development DB rollback; no production records without approvals.
Dependencies: OA-I06. State: awaiting actual owner/professional authorization; evidence must identify approving person, date, exact scope and applicable candidate SHA. No credentials in GitHub.

## OA-J03 — Merchant and retail onboarding
Owner approves Stripe merchant eligibility/sandbox credentials, Neocutis resale/stock/tax/shipping; actual transactions remain disabled.
Dependencies: OA-I06. State: awaiting actual owner/professional authorization; evidence must identify approving person, date, exact scope and applicable candidate SHA. No credentials in GitHub.

## OA-J04 — Cloudflare, DNS and notification setup
Owner verifies Worker revision/domain/TLS, DNS/email continuity, IONOS cancellation only after safe transfer, approved notification endpoint and secrets; authorized synthetic receipt only.
Dependencies: OA-I06. State: awaiting actual owner/professional authorization; evidence must identify approving person, date, exact scope and applicable candidate SHA. No credentials in GitHub.

## OA-J05 — Staging live acceptance and review
Authorized staging tests using fake records; independent security review and staff training; fix blockers and verify exact approved SHA.
Dependencies: OA-J01, OA-J02, OA-J03, OA-J04. State: awaiting actual owner/professional authorization; evidence must identify approving person, date, exact scope and applicable candidate SHA. No credentials in GitHub.

## OA-J06 — Production release approval and rollout
Explicit owner approval and approved SHA, backup and rollback; separate activation decisions for payments, patient data, forfeiture and retail; verify live smoke, no launch claims until proven.
Dependencies: OA-J05. State: awaiting actual owner/professional authorization; evidence must identify approving person, date, exact scope and applicable candidate SHA. No credentials in GitHub.
