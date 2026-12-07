# Project roadmap

**Start here:** [MASTER-PLAN.md](MASTER-PLAN.md) — authoritative project status, owner decisions, security gates, phases and next tasks.

# Orange Aesthetics & Wellness

Static marketing website with **equal priority for medical aesthetics and IV therapy**. The production Cloudflare project type and deployment of the Pages-style appointment API require verification; see PRODUCTION-DEPLOYMENT-CHECKLIST.md.

Historical sources: https://orangeaesthetics.com/?page_id=968 (IV pricing), https://orangeaesthetics.com/?page_id=975 (memberships), owner recollections (AresLite and MINAS, historical aesthetic services).

Groupon campaigns were reported by owner but original listings and prices have not been verified. No Groupon claims or promotional prices are invented.

The owner-approved public redesign retains equal aesthetics and IV priority and restores a dedicated Wellness landing (wellness.html) connecting Orange Aesthetics, Pacific Urgent Care & Family Medicine and Flourish Longer with Kaja. Flourish Longer is an independent, unpaid referral partner with separate bookings and payments; no shared data or business integration is authorized. See the current MASTER-PLAN.md and WORK-ORDER.md amendments. Registry/profile reconciliation and website implementation remain pending. Verify current services, prices, device models, licensing, booking, hours and legal/privacy text before launch.

Deployment instructions are provisional: verify whether the connected project is Cloudflare Workers or Pages, its GitHub branch and actual static-assets/function configuration before changing settings. Do not cancel IONOS until DNS, email and domain transfer are verified.

## Public redesign candidate (2026-12-07)
The isolated `public-redesign-candidate` branch contains source-level implementation of the approved public design. Base: `efccf5ca1a1af28953d3f0055da3554dd56495ec` on `orange-completion`. This is a manual review candidate, not a new Auto Continue dispatch and not an accepted/released task. The homepage intentionally omits partner-service advertising beyond the Wellness navigation; the dedicated Wellness page contains all three business pathways. The homepage now uses the owner-selected original generated editorial portrait. Other redesigned pages retain the temporary photo-free layout until distinct original/licensed treatment-relevant assets are ready. Generated visuals are illustrative, not photographs of clinic patients, staff, premises or treatment outcomes. Clinical review remains required. The former provider page is a redirect-only Worker route with a nonindexed compatibility fallback; private staff/provider functionality and all patient data/payment gates remain untouched. No production deploy. Review the candidate against the existing registry and reconcile exact task scope, prerequisites, evidence and all affected pins before integration; do not mark any work order completed from this branch alone. Full browser, accessibility, clinical/legal, image provenance and release validation remain open.

### Owner-selected homepage asset
- Path: `assets/public/oa-home-portrait.webp`; original ChatGPT-generated second portrait, selected explicitly by owner on 2026-12-07 (generation ID 49472f5f-8b39-4fea-9e36-299b24bc2ea0).
- Optimized without crop or stylistic alteration from 1536 × 1024 to 1200 × 800 WebP; 66,808 bytes; SHA-256 `9992c10ed890d49fa3bad1f6d4c1c8a9cbcbae80350755d1686d7aa377d8b9a3`; exact Git blob `3ae85f3c3719caae70ad6698188681e33d10c299`. No unverified stock, actual-patient claim or endorsement.
- Browser QA: branch-only isolated Chromium workflow and responsive checks; no production URL access, real submissions, or deployment. CI screenshots are review artifacts, not release approval. Actual visual review, approved remaining service imagery, clinical/legal approval and queue reconciliation remain separate.
