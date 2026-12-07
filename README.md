# Project roadmap

**Start here:** [MASTER-PLAN.md](MASTER-PLAN.md) — authoritative project status, owner decisions, security gates, phases and next tasks.

# Orange Aesthetics & Wellness

Static marketing website with **equal priority for medical aesthetics and IV therapy**. The production Cloudflare project type and deployment of the Pages-style appointment API require verification; see PRODUCTION-DEPLOYMENT-CHECKLIST.md.

Historical sources: https://orangeaesthetics.com/?page_id=968 (IV pricing), https://orangeaesthetics.com/?page_id=975 (memberships), owner recollections (AresLite and MINAS, historical aesthetic services).

Groupon campaigns were reported by owner but original listings and prices have not been verified. No Groupon claims or promotional prices are invented.

The owner-approved public redesign retains equal aesthetics and IV priority and restores a dedicated Wellness landing (wellness.html) connecting Orange Aesthetics, Pacific Urgent Care & Family Medicine and Flourish Longer with Kaja. Flourish Longer is an independent, unpaid referral partner with separate bookings and payments; no shared data or business integration is authorized. See the current MASTER-PLAN.md and WORK-ORDER.md amendments. Registry/profile reconciliation and website implementation remain pending. Verify current services, prices, device models, licensing, booking, hours and legal/privacy text before launch.

Deployment instructions are provisional: verify whether the connected project is Cloudflare Workers or Pages, its GitHub branch and actual static-assets/function configuration before changing settings. Do not cancel IONOS until DNS, email and domain transfer are verified.

## Public redesign candidate (2026-12-07)
The isolated `public-redesign-candidate` branch contains source-level implementation of the approved public design. Base: `efccf5ca1a1af28953d3f0055da3554dd56495ec` on `orange-completion`. This is a manual review candidate, not a new Auto Continue dispatch and not an accepted/released task. The homepage intentionally omits partner-service advertising beyond the Wellness navigation; the dedicated Wellness page contains all three business pathways. Redesigned pages use a temporary photo-free editorial layout instead of misleading stock photography; approved original/licensed images and clinical review remain required. The former provider page is a redirect-only Worker route with a nonindexed compatibility fallback; private staff/provider functionality and all patient data/payment gates remain untouched. No production deploy. Review the candidate against the existing registry and reconcile exact task scope, prerequisites, evidence and all affected pins before integration; do not mark any work order completed from this branch alone. Full browser, accessibility, clinical/legal, image provenance and release validation remain open.
