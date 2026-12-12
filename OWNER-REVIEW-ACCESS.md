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
