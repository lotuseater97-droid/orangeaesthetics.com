# Orange Aesthetics — private owner review access

**Development is paused at verified feature checkpoint 262178a3b94683f382ce3763adc9f74548499e4b.** This separate access branch does not change the production website or production database. No public preview URL is active. Review records must be entirely fictional.

## Local review on Windows (once launcher CI passes)

Prerequisites: Node.js 22+, Git access to this repository, running Docker Desktop, PowerShell, and Chrome or Edge. Download/clone **build/owner-review-access-20261211** separately from your existing working copy. From the new repository root run:

```powershell
.\scripts\start-owner-review.ps1
```

The launcher starts a dedicated temporary PostgreSQL 16 container mapped only to 127.0.0.1:55432, installs the existing lockfile dependencies, creates a temporary localhost TLS certificate, and asks whether to trust that exact local certificate for the session. Create a unique temporary review password (at least 16 characters; do not reuse a real password). After the readiness message, visit **https://localhost:8790/login**; username **owner**. If the browser reports a certificate warning, stop and verify the local certificate trust; do not bypass it. To test separate synthetic staff roles, run with `-IncludeStaffRoles` and create distinct temporary passwords; use separate private browser profiles.

The real protected application opens with owner, workforce, financial, inventory and medication workspaces. Data is fictional, with a seeded sample medication; after signing in, open **https://localhost:8790/review-samples** to copy its opaque code for the existing medication lookup. No medication is approved for actual use. All changes are in a disposable local database; closing the launcher destroys review data, removes its temporary certificate and stops its container. Do not enter actual patient, employee, payment or supplier records. Do not use real account credentials. No remote listener, tunneling or port forwarding.

## Online access gate

Proposed separate address: preview.orangeaesthetics.com. Reserve portal.orangeaesthetics.com for the eventual operational system. This local-only launcher must not be deployed or exposed remotely. A separate hosted staging adapter with approved identity/access controls (real MFA, no shared password or test tokens), private database and TLS is required. Authorize the host account and any costs, verify separate environment/identity/DNS configuration and restricted access, test unauthenticated denial before owner acceptance. Do not use production Neon, Stripe, public website deployment, live EHR or real patient records. No hosting, DNS or production action has occurred. See app/governance/HUMAN-GATES.md. Existing product development remains paused.

## Owner direction: one shared portal entrance

Owner direction on December 11, 2026: patients/members, staff and owner must enter through one common portal rather than separate role-specific sites. Proposed eventual production URL: https://portal.orangeaesthetics.com, with a single Portal link on the public site and a shared sign-in screen. The separate private preview is a temporary synthetic testing environment of the same experience, not a second permanent staff or owner portal. No DNS or public navigation change authorized by this record.

- Patients/members: same sign-in; eventually an approved create-patient-account and account-recovery flow. Registration establishes only the patient/member identity. Show the authenticated user's own appointment requests, existing membership/benefits, purchases/receipts and permitted account information. Do not enable patient self-scheduling, real patient collection, clinical chart access or live payments by implication.
- Staff: accounts created/invited and activated only by authorized administrators; same sign-in, verified active staff identity and MFA; role-specific scheduling, reception, assigned work, timekeeping and permitted inventory views. Owner and managers use the same entrance with their already-authorized workspaces. No public registration for privileged accounts.
- Owner: same login and server-derived owner permissions, including financial reports, administrative and independent review controls. No role dropdown, public owner registration, shared password or browser-supplied authority; do not collapse the existing member/workforce audiences or role checks. If one person legitimately has multiple identities, account linking/switching needs separate verified authorization; no automatic email-based privilege merge.

Reuse existing hosted portal and authenticated session/workspace contract; it already chooses views according to server-verified role. The new local launcher currently supports only workforce review logins. After its exact CI acceptance, extend that local-only shared entrance with an explicitly seeded fictional patient/member login and current retained synthetic member-session evidence, then test owner, manager, clinician, MA and member sign-in through identical URL, cross-role and cross-member denials, logout, expired/inactive sessions, direct protected-route denial, no browser credentials and no new financial/inventory events from sign-in. Do not publicly deploy the synthetic login or enable real registration. Hosted identity, recovery, approved patient-only registration and actual private staging access remain separate gated work. Owner can verify all roles in the private preview before production authorization. The main feature branch remains paused.
