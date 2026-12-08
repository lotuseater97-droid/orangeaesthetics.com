# Project roadmap

**Start here:** [MASTER-PLAN.md](MASTER-PLAN.md) — authoritative project status, owner decisions, security gates, phases and next tasks.

# Orange Aesthetics & Wellness

Static marketing website with **equal priority for medical aesthetics and IV therapy**. The production Cloudflare project type and deployment of the Pages-style appointment API require verification; see PRODUCTION-DEPLOYMENT-CHECKLIST.md.

Historical sources: https://orangeaesthetics.com/?page_id=968 (IV pricing), https://orangeaesthetics.com/?page_id=975 (memberships), owner recollections (AresLite and MINAS, historical aesthetic services).

Groupon campaigns were reported by owner but original listings and prices have not been verified. No Groupon claims or promotional prices are invented.

The owner-approved public redesign retains equal aesthetics and IV priority and restores a dedicated Wellness landing (wellness.html) connecting Orange Aesthetics, Pacific Urgent Care & Family Medicine and Flourish Longer with Kaja. Flourish Longer is an independent, unpaid referral partner with separate bookings and payments; no shared data or business integration is authorized. See the current MASTER-PLAN.md and WORK-ORDER.md amendments. Registry/profile reconciliation and website implementation remain pending. Verify current services, prices, device models, licensing, booking, hours and legal/privacy text before launch.

Deployment instructions are provisional: verify whether the connected project is Cloudflare Workers or Pages, its GitHub branch and actual static-assets/function configuration before changing settings. Do not cancel IONOS until DNS, email and domain transfer are verified.

## Public redesign candidate (2026-12-07)
The isolated `public-redesign-candidate` branch contains source-level implementation of the approved public design. Base: `efccf5ca1a1af28953d3f0055da3554dd56495ec` on `orange-completion`. This is a manual review candidate, not a new Auto Continue dispatch and not an accepted/released task. The homepage intentionally omits partner-service advertising beyond the Wellness navigation; the dedicated Wellness page contains all three business pathways. The homepage now uses the owner-selected original generated editorial portrait. The aesthetics landing now has its own distinct generated consultation photograph. The IV therapy landing also has its own original illustrative infusion photograph. The combined Botox, Dysport and Xeomin page now has a distinct original consultation portrait. Remaining redesigned pages retain the temporary photo-free layout until distinct original/licensed treatment-relevant assets are ready. Generated visuals are illustrative, not photographs of clinic patients, staff, premises or treatment outcomes. Clinical review remains required. The former provider page is a redirect-only Worker route with a nonindexed compatibility fallback; private staff/provider functionality and all patient data/payment gates remain untouched. No production deploy. Review the candidate against the existing registry and reconcile exact task scope, prerequisites, evidence and all affected pins before integration; do not mark any work order completed from this branch alone. Full browser, accessibility, clinical/legal, image provenance and release validation remain open.

### Owner-selected homepage asset
- Path: `assets/public/oa-home-portrait.webp`; original ChatGPT-generated second portrait, selected explicitly by owner on 2026-12-07 (generation ID 49472f5f-8b39-4fea-9e36-299b24bc2ea0).
- Optimized without crop or stylistic alteration from 1536 × 1024 to 1200 × 800 WebP; 66,808 bytes; SHA-256 `9992c10ed890d49fa3bad1f6d4c1c8a9cbcbae80350755d1686d7aa377d8b9a3`; exact Git blob `3ae85f3c3719caae70ad6698188681e33d10c299`. No unverified stock, actual-patient claim or endorsement.
- Browser QA: branch-only isolated Chromium workflow and responsive checks; no production URL access, real submissions, or deployment. CI screenshots are review artifacts, not release approval. Actual visual review, approved remaining service imagery, clinical/legal approval and queue reconciliation remain separate.

### Aesthetics landing consultation asset
- Path: `assets/public/oa-aesthetics-consultation.webp`; generated original illustrative medical-aesthetics consultation (generation ID d9211154-fffb-4bdc-8bff-60ad3f304696). It depicts fictional people, not actual Orange staff or patients; no treatment outcome or endorsement is represented.
- Optimized 1200 × 800 WebP, 84,370 bytes; SHA-256 `aba092b3f6949a396707f59eae6634815fa99ae2484fae9b286432b4b78793a7`; Git blob `1eb129a64c24e5175665c344c841eda4d174789a`.
- The first browser workflow stopped before rendering because ubuntu-latest resolved to an OS unsupported by the pinned Playwright release. Pin ubuntu-24.04 for reproducible execution; record actual browser results separately. Other treatment assets remain pending; do not use generated page mockups as photos or as sources for pricing.

### IV therapy landing photograph
- Path: `assets/public/oa-iv-infusion.webp`; generated original editorial infusion scene, generation ID `6f34b6d6-ef8b-4f14-85a8-1c13e58089be`. The fictional scene is illustrative only, not a representation of actual Orange Aesthetics patients, staff, clinic equipment or premises, and not an IV administration guide or treatment result.
- Optimized without cropping from 1536 × 1024 to 1200 × 800 WebP, 69,342 bytes; SHA-256 `445771dab8b6f8621410f5644bd8405b1660fc366ab7c680a89782e3ce34754f`; Git blob `8b13ae8daa5e98813d90e3b21fb66ada21ec3cfd`. Local same-origin image, explicit width and height, alt text and illustration caption.
- Prior exact candidate `df489f7608697817ab8bbade09e9807e45de8f1b` passed Public redesign browser review 47934437051. New revision requires new exact-commit checks. No changes to infusion prices, formulations, compatibility, appointment handling, payments or backend; no production deployment.

### Wrinkle-relaxer treatment page photography
- Path: `assets/public/oa-wrinkle-relaxer-consultation.webp`; original generated illustrative consultation, generation ID `f6edacd7-85d1-494c-a186-864c8932c1ea`. A fictional seated woman and clinician discuss the forehead area with a mirror; no injection, specific treatment result, real staff or clinic representation is implied.
- Optimized 1200 × 800 WebP, 64,886 bytes; SHA-256 `ebc3711e06ed2beca7e2c5b0214a81513f8924ddf3c04c7ecb0f9bad3b8d90c4`; Git blob `c2ef75c4df5f678c274c1e5dc1277c352953c791`. Same-origin file, explicit dimensions, accessible alt text and illustrative caption.
- The prior IV candidate `bc981a7d70ca55ec3db37160609d04fca16c1f45` passed browser review 47938855746; new exact-commit browser and unit validation required. The prior selected homepage photograph, all approved treatment copy and pricing, safety warnings, production gates, and private application remain unchanged. Two unsuitable generated full-page mockups were not incorporated; distinct original photographs for the remaining treatments and Wellness remain open.

### Dermal-filler photography and compact homepage service previews
- New original illustrative photo: `assets/public/oa-filler-consultation.webp`, generation ID `90b57eaf-d06f-435e-a6f6-47db2e5cd899`, 1200 × 800 WebP, 67,584 bytes, SHA-256 `57560a0dcebf7c30a5b04b6838efedab392886fce7c25e24ebc2db6f3f135589`, Git blob `518b8e03e1ca117f477ca6bf4494dd30c797a8b4`. Fictional consultation shows facial contour assessment, not actual staff/patients or treatment results. Full-page mockup generated instead of a microneedling photograph was rejected; microneedling imagery remains open.
- The homepage now has compact photographic previews in its existing two service cards, reusing their respective landing-page images for continuity and avoiding extra assets. All three homepage images are distinct; the selected hero remains unchanged, no partner promotion, exactly four main sections, no added section or price change.
- Prior candidate `55a0a6863718fd9124d822d3287382fe8fbab66b` passed all four workflows: browser review 47939920664, static audit 47939920791, checkout tests 47939921671, business foundation 47939920837. This new candidate needs exact-commit verification. Browser suite now checks five distinct local files and both lazy-loaded homepage previews at all four viewport widths; fallback-font/narrow-width proxy limitations still apply. Actual screenshot review and clinical/legal review remain open.
- Filler educational and safety text, approved prices, membership terms, private system and release gates are not modified. No production deployment or machine work-order completion claimed.
