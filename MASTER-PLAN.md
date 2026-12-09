# Orange Aesthetics & Wellness — MASTER PLAN

## Guest retail checkout and customer capture — 2026-12-08

Owner requested a skincare guest option that retains customer contact information for future marketing. Preserve free registered account and paid monthly membership as distinct concepts. Guests may purchase retail only once payment/fulfillment is approved; IV orders and recurring membership require account access and existing clinical/payment gates. Capture minimum order contact and necessary fulfillment data with privacy notice at collection. Customer record is not a registered account, verified identity, marketing authorization, subscription, or clinical record. Offer optional account activation after verified email ownership; never automatically link past orders by an unverified address. Record optional separate unchecked email/SMS choices with disclosure version, source, time and channel, and durable suppression/revocation history. Keep clinical/PHI and clinical purchase context out of retail marketing lists; approved legal/privacy review and appropriate authorizations remain required. Separate transactional receipts from promotions. No real SMS/email delivery, list export, patient targeting or production data capture in this build. Local prototype accepts only invented names and reserved example.invalid addresses, captures retail draft and email preference, and shows owner-only demo records and suppression; all contacts remain unverified and ineligible to send. SMS consent wording, shipping, verified account activation, paid order history, retention/deletion and actual campaign integration remain later gates. This refinements supersedes mandatory account registration for retail checkout only. Reconcile machine registry at later reviewed migration, no canonical queue advancement.

## Owner-approved unified checkout refinement — 2026-12-08

Free account creation belongs inside Memberships, distinct from optional paid Wellness/Performance/Elite subscription. Public visitors browse all services and retail and may retain a temporary skincare cart before sign-up. At checkout, create a minimal free account or sign in and preserve the retail selections; actual individual IV orders require a registered account and clinical review. A single internal member cart handles skincare, individual IV selections and an optional monthly membership, with separate one-time/recurring totals; verify prices, stock, tax, fulfillment and discount eligibility server-side. No mandatory paid plan, no clinical selections in anonymous storage, no real treatment/order/payment merely from account creation. Production registration should request minimum verified identity; clinical history and treatment authorization belong in protected approved workflows. Local preparatory build uses disposable fake credentials and an account-owned draft cart only; one IV visit and one monthly plan per draft pending broader ordering design. Future Stripe hosted payment integration must handle one-time and recurring amounts correctly without sending PHI. Existing review/clinical/merchant gates remain. This dated refinement supersedes prior guest IV ordering or mandatory paid enrollment language; reconcile canonical machine task acceptance and all pins in a separate reviewed migration, no dispatch or task completion here.

## Owner-approved navigation refinement and public release handoff — 2026-12-08

The public design scope below remains authoritative except where superseded by the owner's later navigation refinement: **Home | Aesthetics (dropdown) | IV Therapy (dropdown) | Wellness (dropdown) | Shop | Memberships | Request Appointment**. Wellness contains Wellness overview and Medical weight management; the existing wellness.html page remains a distinct three-business landing with weight management linked within Pacific's pathway. Shop links directly to the NEOCUTIS informational catalog; no live checkout. All 20 public headers include compact local-only treatment/product search and consistent grouped footer navigation. Search uses a fixed index of public pages, no storage, analytics, transmission or medical recommendation. Preserve all existing local images, four homepage sections, clinical/provider/price boundaries, accessibility and independent partner disclosures.

Public source commit: 6e9bdd31aae2d460e70e7d786dd464aba0e8b9f8 (main; static, business, checkout and 80 browser/viewport checks passed). Previous release 7652c5f988c00b9530cce0b31268f409ffd95057 deployed successfully; deployment of the navigation commit not yet verified. This revision merges public assets into an isolated backend review candidate, not the reverse. The remaining priority is the secure private Node/Neon foundation and existing owner/staff/member dashboard integrations, using synthetic data only and the existing dependency order. No production payment, notifications, patient data, legal-expiry, retail or clinical activation approved. Do not duplicate the existing synthetic backend. All 157 engineering/audit tasks and six human gates remain; public release evidence is not proof of task completion.

## Owner-approved public website redesign — 2026-12-07

**Product direction (approved by owner):** Prioritize the public marketing experience before further discretionary back-office feature expansion. Preserve the current coastal medical aesthetics visual identity: existing palette, typography (Playfair Display / DM Sans), wordmark, original tagline "Where beauty meets imagination.", and elegant editorial styling. This is an information architecture, copy, photography and responsive layout refresh, not a rebrand or a backend rebuild. Preserve the existing cash-pay, clinical, privacy, security and production release gates. This decision supersedes earlier public-navigation/provider-page requirements; historical implementation logs remain as evidence.

### Public navigation and routes
- Primary navigation: Home | Aesthetics (dropdown) | IV Therapy (dropdown) | Wellness | Memberships | Request Appointment. No standalone Providers item, biography page, homepage provider feature or provider-profile sales CTA.
- Aesthetics dropdown: All Aesthetics; Botox, Dysport & Xeomin; Dermal Fillers; Microneedling & RF Microneedling; Laser Hair Removal; PRP Treatments; Skin Tightening & Rejuvenation; Aesthetic Pricing. Retain existing treatment URLs, including botox.html, rather than adding redundant brand-specific pages. Reconcile confirmed RF-only and skin lightening services in the relevant existing treatment page; never invent device indications or availability.
- IV dropdown: All IV Therapy, IV Menu/Pricing, and clinically appropriate educational navigation; existing compatibility/combination material must not become a patient self-prescribing or unsafe combination tool. Keep separate NAD+, exact catalog terminology, same-bag/same-line safety and separate glutathione push rules.
- Wellness is a first-class internal landing page at /wellness.html, not an external menu link, an IV submenu item or a duplicate IV treatment landing. It explains the complementary relationship among Orange Aesthetics, Pacific Urgent Care & Family Medicine and Flourish Longer with Kaja; each outside business has a clear contextual CTA on the page. Secondary routes for contact, pricing, skincare catalog and weight management belong in contextual links or the footer. Keep business identities, services, clinical responsibility, booking, billing, privacy and data systems clearly separate.
- Retire provider.html as a standalone marketing page. Preserve old URL via an appropriate permanent same-origin redirect to contact.html; remove provider navigation, internal biography links, provider sitemap listing and obsolete SEO/structured data references. Retain accurate legally required clinician/practice disclosures and a concise clinician-led care statement on contact/appointment or applicable treatment pages. Do not remove actual staff/provider records, credentials required by law, scheduling, roles or any private functionality. Do not create an equivalent replacement biography page.

### Homepage: four main sections (plus header/footer)
1. Compact split hero: Orange, California; original tagline; "Refined aesthetics. Personalized care."; concise explanation of medical aesthetics and IV therapy; primary Explore Treatments and Request Appointment paths; natural-skin editorial photograph. Main actions visible promptly, no clipping or excessive vertical whitespace.
2. Two equal-priority service cards only: Medical Aesthetics and IV Therapy, each with a distinct treatment-relevant photo, concise description and clear link to its landing page.
3. Compact pricing highlights: Botox $11/unit and IV memberships from $99/month (subject to approved terms and clinical evaluation); link to full price list and membership information. No unsupported prices.
4. Short appointment/contact close: clinician-led individualized care, Request Appointment, phone and location. Combine trust and contact rather than adding a separate philosophy/provider section.
Remove redundant intro bands, concerns grid, repeated service tiles, repeated wellness features, lengthy visit steps and homepage FAQs; move useful information to the corresponding detail pages. Target about three to four desktop viewport heights excluding footer; mobile is compact and readable rather than fixed-height. Preserve accessible heading hierarchy and clear calls to action.

### Public page content map
| Page | Required content |
|---|---|
| aesthetics.html | Compact hero, clear treatment directory with brief plain-language indications/links and pricing/appointment action; do not repeat full treatment education. |
| botox.html | One combined neuromodulator page, explicitly offering Botox, Dysport and Xeomin; explain what each is, how targeted muscle activity is reduced, relevant approved indications, choice with clinician, visit expectations, expected onset/full effect, duration, typical retreatment interval, variability, safety, aftercare, pricing and FAQs. |
| fillers.html | What fillers are, product-specific mechanism/areas, consultation, expected onset, duration/maintenance, swelling and bruising, serious vascular risks and urgent symptoms, product-specific pricing when confirmed. |
| microneedling.html | Distinguish traditional and RF microneedling, mechanism, relevant indications, expected visit, downtime, typical series/intervals and maintenance, RF-specific risks and device limitations. |
| laser-hair-removal.html | Explain hair reduction, follicle/hair-cycle mechanism, appropriate skin/hair considerations, treatment areas, series/frequency and maintenance, sensation, preparation and risks; no permanent removal guarantee. |
| prp.html | Explain platelet-rich plasma, blood draw/preparation, skin/hair uses and evidence limitations, expected course, series/maintenance and risks. No guaranteed hair growth or rejuvenation. |
| skin-tightening.html | Explain RF-only/non-needling and non-ablative laser skin rejuvenation separately, device mechanism/indications, expectations, course/frequency, risks, and consultation. Laser rejuvenation remains consultation-only education pending exact-unit indication and clinical/legal verification; no unverified skin-lightening claims. |
| iv-therapy.html, pricing.html, iv-combinations.html | Explain IV delivery, screening, what a visit involves, realistic evidence and risks; maintain approved menu, hydration starting at $50 only if confirmed current, separate NAD+, supplier/catalog parity, clinically determined frequency and safe combination boundaries. Keep full pricing in menu. |
| memberships.html | Clear comparison of approved $99/$199/$399 tiers and 15%/20%/25% eligible Orange-only discounts, approved entitlements, NAD+ exclusion as applicable, and terms/inquiry CTA. 90-day expiry/forfeiture remains legally gated, not unconditional or activated. |
| contact.html, appointment-request.html | Address, phone, hours, directions, brief what-to-expect and required practice disclosures. Contact-only request fields and existing privacy/disabled-intake safeguards; no free-text health history, symptoms or medical details. |
| aesthetic-pricing.html | Transparent verified prices; Botox $11/unit only applies to Botox. Show Dysport and Xeomin pricing as inquire/confirm until verified. Preserve other approved prices and distinguish per-unit, per-area or per-session. |
| shop.html, checkout.html | Relevant NEOCUTIS imagery, reference pricing and planning/inquiry only; no live sales/payments. |
| wellness.html | Dedicated Wellness landing connecting the three businesses; short hero and distinct service pathways for Orange Aesthetics, Pacific Urgent Care & Family Medicine and independent Flourish Longer with Kaja. Use existing route and self-canonical; no duplicate IV catalog, prices or provider biography. See Wellness page requirements below. |
| weight-loss.html, about.html | Consolidate overlapping marketing copy into relevant landing/contact routes where appropriate; preserve unique approved content, entity separation and no public weight-loss medication prices. No unnecessary new pages. |
| provider.html | Retired public route with redirect; no standalone provider page. |

### Wellness page: complementary services and business relationships (owner revision, 2026-12-07)
- Restore Wellness as a primary navigation tab linking internally to /wellness.html across all public headers (desktop and mobile). Retain the approved four-section homepage, original aesthetic brand and equal prominence of Aesthetics and IV Therapy. No standalone Providers page.
- Reuse and redesign the existing wellness.html; replace its duplicate IV-menu presentation with an original, concise cross-business introduction. Proposed hero: "A more complete approach to you." Supporting copy: "Explore medical care, aesthetic treatments, nutrition and lifestyle support, with services suited to your individual needs."
- Three distinct service pathways in a compact, balanced layout:
  1. **Orange Aesthetics & Wellness:** medical aesthetics, skin rejuvenation and IV therapy; links to its existing aesthetics and IV pages. Do not repeat detailed IV menu or imply medical care beyond confirmed scope.
  2. **Pacific Urgent Care & Family Medicine:** the medical clinic and urgent-care pathway, including primary/family medicine and medical evaluation as confirmed by the clinic. Explain shared clinic location and complementary purpose without assuming corporate identity, insurance coverage, guaranteed coordination or a shared record system. CTA to https://pacific-uc.com/; verify the live target and advertised services before release.
  3. **Flourish Longer with Kaja:** independent, optional nutrition, lifestyle, healthy-aging and complementary/holistic wellness education or support, available on its own terms; an adjunct resource, not a substitute for conventional medical care. CTA to https://flourishlonger.com/. Verify exact service descriptions, availability and professional qualifications; do not claim medical credentials, clinical diagnoses, treatments, or outcomes that have not been verified. No automatic enrollment or bundled service.
- Design: compact hero, three service cards/panels and a short relationship/clarity statement; no lengthy repeated slogans or provider biography. Use distinct service-relevant original/licensed images if used, not misleading depictions of the real clinic or Kaja; use actual authorized brand assets if available. Retain Orange visual identity, accurate alt text and mobile accessibility.
- Disclose that Flourish Longer is an independent unpaid referral partner with its own bookings and payments, no referral commission or revenue split. Pacific medical visits follow its own clinical and payment/insurance policies; Orange remains cash-pay. No implied common membership, bundled charge, cross-business account, automatic referral, shared intake, PHI exchange or shared liability. No new integration, patient data collection, actual notification or activation.
- SEO and QA: distinct title/description and self-canonical for Wellness, one public sitemap entry, correct active navigation state, no redirect to IV therapy or external domain. Test internal links, verified external destinations, responsive navigation, keyboard access, and accurate business/clinical boundary copy. Preserve all clinical/legal review and production gates.

### Standard treatment education (all services)
Write for a prospective patient, not a clinician: treatment name and concise introduction; what it is; how it works; what it can address and who may be suitable; what happens before/during/after a visit; when results may appear, how long they may last, recommended spacing or maintenance when supported and individualized; downtime/aftercare; material risks, contraindications and warning symptoms; verified pricing/consultation, short FAQs and appointment action. Group these topics into a small number of visual sections, with accessible accordions for secondary FAQs. Use current product-specific FDA labeling/device clearance and reliable clinical evidence for claims, with source/date in existing task Build Records and clinical review before publication. Do not imply all products have the same approved indications, onset, duration or dosing. Botox, Dysport and Xeomin units are not interchangeable; no unit-conversion claims, unsupported brand superiority or fabricated price comparisons. Include appropriate serious toxin-spread warning and urgent symptoms. Distinguish approved versus off-label uses if discussed; never promise results or blanket safety. All treatment and IV frequency is individualized after assessment.

### Photography and design acceptance
The owner approved the visual direction of the in-chat reference images: natural skin/minimal makeup, upscale neutral medical-aesthetic consultations, credible IV infusion environments and calm clinical interiors. Those reference images were not a verified licensed asset set. Use original generated illustrative photography or properly licensed/owned photos in this style; do not copy unverified search images. Replace unrelated Curology product shots, hot-stone massage, repeated generic towels/flowers and overly glamorous cosmetics imagery. Use a distinct image for each placement on a page, avoid cross-page reuse where practical, and do not reuse Pacific or Flourish assets. Generated/stock imagery is illustrative, never presented as actual staff, patients, clinic interiors or treatment results. Maintain asset source/rights provenance in existing records; use optimized locally served images, meaningful alt text, dimensions and lazy loading where appropriate. No image acquisition/publishing rights assumed. Preserve palette and fonts, tighten whitespace/type scale and ensure 375/768/1280px and 200% zoom usability, keyboard navigation, contrast, SEO, and exact route/CTA testing.

### Equipment-faithful, unbranded treatment photography (owner clarification, 2026-12-07)

The owner confirmed that generated treatment illustrations should resemble the equipment actually used in the clinic without displaying manufacturer names, logos, model numbers, or branded markings. This is a visual-accuracy requirement, not an instruction to change treatment availability, clinical protocols, device settings, pricing, or public-facing product claims. Keep the generated machine depictions, associated illustration captions and alt text unbranded. Verified equipment names and factual features may appear in relevant public page text. Authentic branded prescription-product imagery is expressly allowed and required for Botox Cosmetic, Dysport and Xeomin; see the separate owner clarification below.

| Treatment/image | Visual reference and required action |
|---|---|
| Laser hair removal — laser-hair-removal.html | Owner-referenced AresLite DM40 Plus diode laser. Compare the current illustrative handpiece and any visible cabinet against manufacturer reference imagery and owner equipment photos where available. Use a plausible rectangular treatment head, ergonomic white handpiece and appropriate cord/cabinet silhouette, rather than a generic IPL-style applicator. If the equipment appears in the composition, match its physical form without brand text; both people must have appropriate illustrative eye protection, with no beam or unsafe use depiction. |
| Traditional microneedling — microneedling.html | Owner identifies the traditional device as a Dr. Skin Pen. The exact variant/model and appearance are not independently confirmed. Match the owner-referenced pen-style device silhouette, cartridge and proportions using a reliable image of the exact unit if available. If unavailable, use a conservative unbranded pen-style illustration, mark exact-model visual verification pending, and do not imply that it is a specific cleared commercial device. Do not confuse this pen with the RF microneedling handpiece. |
| RF microneedling — microneedling.html | Owner-confirmed MINAS TM50B visual reference (2026-12-07). The owner confirmed the previously shown TM50B machine is correct. This confirms the appearance reference, not a serial number, regulatory clearance, or clinical protocol. Use the appropriate RF microneedling applicator form from verified reference imagery, distinct from the conventional pen and from the non-needling RF applicator. Show a separate small RF illustration only if needed for clarity; no additional page or repetitive hero required. |
| RF-only skin tightening — skin-tightening.html | Match the MINAS non-needling fractional RF handpiece form, not a generic ultrasound, IPL, laser or microneedle applicator. Verify the specific handpiece against reliable reference imagery; if its identity is uncertain, retain a consultation-only scene or exclude the device pending verification. |
| PRP — prp.html | Owner says the existing illustrated PRP machine looks right. Preserve the current centrifuge-and-capped-tubes image, `assets/public/oa-prp-preparation.webp`, unless a documented safety, provenance, or technical defect requires revision. Visual approval does not verify a specific PRP kit, tube, preparation protocol, clearance, or treatment outcome. |

Use existing owner photos and manufacturer references to inspect overall physical form (cabinet, screen placement, cable, handpiece geometry), not as unlicensed publication assets. Generate or edit original illustrative photographs to resemble the equipment without copying branding or visible model labels; do not invent exact dimensions or settings. Manufacturer reference for MINAS TM50B: https://www.winkonlaser.com/hifu-machine-skin-and-body-treatment-machine/rf-machine/minas-tm50b-rf-microneedle-machine/ ; AresLite DM40 Plus catalog reference: https://www.winkonlaser.com/wp-content/uploads/2023/02/DM40Pluscatalogue.pdf . Verify the relevant visual references before claiming an exact match. Use the owner's description as the authority for the visual direction, not as evidence of specific indications or regulatory clearance.

**Acceptance:** Before final candidate review, inspect the current laser, traditional microneedling, RF microneedling and RF-only imagery against the applicable references; retain only genuinely suitable images, edit/replace inaccurate handpieces or use a device-free consultation alternative when exact form is uncertain. The existing PRP illustration has owner visual approval. Inspect full-size assets and actual rendered desktop/mobile crops for brand names, logos, labels, invented readable settings, wrong treatment modality, misleading real-clinic/endorsement implications, or unsafe technique. Retain the selected homepage portrait, approved palette/photographic style, four-section homepage, Wellness cross-business page, local WebP optimization, source/rights provenance, accessible generic descriptions and illustration captions. Keep any genuine required safety/regulatory disclosures in clinical documentation; do not remove required equipment labels from actual physical devices. Record reference, model confidence, visual review outcome, new file hashes and browser evidence in the existing candidate records. Re-run the affected image integrity, static, Worker and responsive tests; automated tests alone do not prove physical equipment resemblance. Clinical/legal review and all existing release gates remain required. No production publishing or real patient data collection authorized.

### Non-ablative laser skin rejuvenation — owner-requested service addition (2026-12-07)

The owner reports an SR setting on the AresLite DM40 Plus used for skin rejuvenation. The original DM40Plus manufacturer brochure, page 5, lists FHR/HR/SR modes (https://www.winkonlaser.com/wp-content/uploads/2023/02/DM40Pluscatalogue.pdf); the manufacturer's related DL900 MIX brochure defines SR as skin rejuvenation (https://www.winkonlaser.com/wp-content/uploads/2023/02/DL900-MIXcatalog.pdf). A newer DM40P is also marketed for skin rejuvenation (https://www.winkonlaser.com/communication/professional-laser-hair-removal-machine-for-spa-medical-clinic/), but its configuration is not assumed identical to the owner's older DM40 Plus. Manufacturer marketing is not clinical validation or US clearance.

Use the service name **Non-ablative laser skin rejuvenation** (generic public heading; verified equipment names may appear in a factual technology note, with the SR indication review and availability gate preserved). Position this as a potential skin-quality/texture and gradual remodeling option, separate from hair reduction, MINAS non-needling RF skin tightening, RF microneedling and prescription wrinkle relaxers. Do not call it ablative resurfacing, CO2/Er:YAG, fractional resurfacing, a skin-whitening treatment, or a guaranteed wrinkle reducer. General non-ablative light-based treatments can deliver thermal energy without intentionally removing the outer skin surface; actual tissue response and effectiveness depend on the specific device and parameters.

Evidence reviewed 2026-12-07: Jo et al., preliminary 28-woman study, combined 755/810/1064 nm laser; improvement and increased dermal collagen/elastic bundles after serial treatments (PMID 37991524, https://pubmed.ncbi.nlm.nih.gov/37991524/). A small 810 nm diode study found modest texture/wrinkle changes (PMID 15370407); a 30-person 810/940 nm diode study reported facial-laxity improvement on a different platform (PMID 26176349). A review distinguishes non-ablative remodeling from ablative tissue removal (PMID 35165220). None establishes equivalent benefits, treatment intervals, downtime, indications or safety for this specific DM40 Plus SR configuration. No numerical outcomes, fixed regimen, device settings, guaranteed collagen increase, no-downtime claims or unsupported lightening claims in public copy.

Regulatory evidence: FDA establishment/device listing https://www.accessdata.fda.gov/SCRIPTS/cdrh/cfdocs/cfRL/rl.cfm?lid=919293&lpcd=GEX associates DM40 among listed models with K241860. The September 25, 2024 K241860 summary https://www.accessdata.fda.gov/cdrh_docs/pdf24/K241860.pdf (indications form and summary sections 4 and 7) identifies DL1500 and hair removal/permanent hair reduction, not rejuvenation. A listing alone does not establish clearance of the owner's exact unit or SR indication. Obtain the exact unit's labeling/IFU, applicable clearance, SR documentation, clinical evidence and medical/legal review before advertising it as an available treatment, assigning clinical protocols, pricing or enabling scheduling. If the proposed use is off-label, require appropriate clinical and legal review and informed consent; do not represent it as FDA-cleared. Retain consultation-only education with availability subject to verification until resolved. Risks include burns, blistering, pigment changes, scarring and eye injury; assess skin type, photosensitivity, recent sun exposure, medicines and device-specific contraindications; appropriate eye protection is essential. No treatment settings or operating instructions here.

Implement as a distinct compact educational subsection within existing skin-tightening.html, with contextual links from aesthetics.html and laser-hair-removal.html. Keep the current navigation and four-section home. Do not add an unnecessary standalone route, paid treatment, catalog SKU or price. Display generic education and an availability-review statement only on the isolated candidate; retain existing RF copy and pricing. Use an unbranded equipment-faithful rectangular diode handpiece if a future suitable illustration is added, never present the RF photograph as a laser. Test section/link visibility, accurate evidence limitations, availability gating and unchanged pricing. This updates OA-A07/A08/A09/A13/A16 acceptance in the next reviewed registry revision; no automatic dispatch or production authorization.

### Product imagery and public equipment descriptions (owner clarification, 2026-12-07)

The equipment no-logo rule applies to the machines depicted in generated treatment illustrations only. It does not prohibit naming the clinic's verified equipment in factual treatment-page text, and it does not apply to the three prescription neuromodulator brands. Supersedes earlier wording that confined machine model names to internal records or prohibited all brand text. Use generic treatment headings and the existing navigation, with a concise "Technology we use" description in the relevant existing page. No new marketing pages, exaggerated performance claims, fabricated certifications, operating parameters, settings or unsupported safety comparisons.

- On botox.html, retain the consultation hero and the three separate Botox Cosmetic, Dysport and Xeomin information cards. Include one small authentic branded product photograph per card (current US product vial/packaging; identify the exact marketed product and generic ingredient). Prefer clinic-owned photos of genuine products or manufacturer-authorized marketing assets. Preserve actual labels and trademarks; no AI-invented package, misleading vial strength, recreated label, fake brand endorsement, altered regulatory markings, unsupported superiority claims, or implication that products are sold online. Do not copy third-party assets without rights; record source, license/permission, US-market/version check, file hashes and visual approval. If rights/authenticity are pending, use plain text brand identification and official product information links; do not mislabel that as completed photography. Keep balanced brand-specific education, prescription status, warnings, existing prices ($11/unit Botox only), noninterchangeable units and consultation CTA. Use small optimized local images and readable brand names in alt/caption as appropriate. The final asset review must verify all three branded product photographs, not just one combined generic image.
- Laser hair reduction: AresLite DM40 Plus diode laser, with manufacturer-described multiple treatment-head sizes, handpiece display and cooling design. Describe patient-relevant features only, subject to exact-unit/handpiece verification. If discussing wavelengths, distinguish a multi-wavelength diode system from separate alexandrite or Nd:YAG laser devices and confirm configuration. Manufacturer brochure: https://www.winkonlaser.com/wp-content/uploads/2023/02/DM40Pluscatalogue.pdf (pp. 4–5).
- RF microneedling and RF-only skin treatments: owner-confirmed MINAS TM50B appearance reference; manufacturer lists microneedling RF, fractional RF and cooling accessories and monopolar/bipolar capability. Explain the different applicators and technologies, and that the applicable handpiece and clinical suitability require verification. Do not equate the manufacturer's terminology with FDA clearance or guarantee non-needling use, painlessness or results. Manufacturer reference: https://www.winkonlaser.com/hifu-machine-skin-and-body-treatment-machine/rf-machine/minas-tm50b-rf-microneedle-machine/.
- Traditional microneedling: owner calls the unit Dr. Skin Pen. Exact model/manufacturer remains uncertain; retain generic pen-style description until confirmed. No invented specifications or FDA clearance claims. PRP: retain owner-approved illustrative centrifuge; no invented manufacturer/model.
- Non-ablative laser skin rejuvenation: the AresLite model can be identified in a factual equipment note, clearly stating manufacturer-listed SR mode and the unresolved device-specific clinical/labeling review; the service remains not bookable or priced. No claim of device-specific rejuvenation clearance, effectiveness or availability.
- Product photo/reference sources to verify and use only with appropriate rights: FDA authentic Botox Cosmetic product-identification page https://www.fda.gov/drugs/drug-alerts-and-statements/counterfeit-version-botox-found-multiple-states ; Galderma Dysport https://www.galderma.com/dysport and US product information https://www.galderma.com/us-en/united-states ; Merz Xeomin https://www.xeominaesthetic.com/ . Review actual current US prescribing information and manufacturer image rights separately. No commercial product purchase, prescription fulfillment or new payment workflow.

Acceptance: distinguish visible equipment branding (omit in generated photos) from accurate written equipment references (permitted) and authentic branded prescription product imagery (required). Review all new visual assets at full size and rendered desktop/mobile crops; verify source/rights, product identity, device details, balanced safety information and accessibility; rerun affected image-integrity, navigation, pricing and browser tests. This refines existing OA-A08/A09/A13/A16 work, and does not activate a new task, approve production or remove clinical/legal gates.

### Execution control
This is owner-approved product scope, not completed code or a new machine dispatch. The current registry/profile/checkpoint are pinned to the pre-redesign plan. Reconcile the affected existing A-series tasks, dependencies, allowed paths, deliverables, tests, registry and all dependent pins/profiles as one reviewed architect revision before executing conflicting public tasks; do not silently reinterpret their prior scope. Prioritize the public redesign with prerequisites satisfied, then resume remaining backend work without losing history or weakening acceptance. Stop any affected old-scope execution; verify no active/uncertain local attempt before changing machine pins. No live deployment, real intake, payments or production migration authorized.


> **Audit and complete-execution revision (2026-12-03):** The canonical `orange-completion` plan now includes exact per-file audit assignments, priority safety fixes, all prepared execution profiles and separate human release gates. Pre-start v3 reconciles dependency order, actual source deliverables, existing backend integration and test infrastructure before consumers. No additional planning documents are prerequisites. See [audit findings](app/governance/AUDIT-FINDINGS.md), [build registry](app/governance/BUILD-REGISTRY.json), [work order](WORK-ORDER.md) and [profile index](app/governance/auto-continue/README.md). Historical implementation states below are not current proof; code/test/CI/live evidence governs. No production activation or clinical/legal approval is implied.


> **Completion governance update — 2026-12-03:** The active development queue is now on `orange-completion`, governed by [AGENTS.md](AGENTS.md), [WORK-ORDER.md](WORK-ORDER.md), and the pinned [build registry](app/governance/BUILD-REGISTRY.json). Existing owner decisions, source, and history remain unchanged. The new queue begins at OA-A01 (confirmed missing canonicals); first Auto Continue wave A01–A05; all other approved development work is sequenced in the registry. No production changes or live integrations are authorized. See [project manifest](app/governance/PROJECT-MANIFEST.json) and [Auto Continue instructions](app/governance/auto-continue/README.md).


**Updated:** 2026-11-22  
**Repository:** `lotuseater97-droid/orangeaesthetics.com`  
**Status:** Development. **NOT a live payment, member, staff or owner application.**

> This is the product source of truth. Read it before making changes. The pinned registry owns current execution order; update the existing task Build Record after meaningful implementation, and append approved milestone summaries only after reviewed acceptance. Historical progress/next-action text is not a competing queue. Do not describe prototypes as production functionality.

**Engineering progress (2026-11-23):** Added `app/lib/postgres-transaction.mjs` with commit/rollback/release tests for the server-only staff reservation flow. It is not wired to a deployed endpoint or verified against a live PostgreSQL database. Next: connect a trusted PostgreSQL pool and authenticated staff endpoint, apply/review the staged reservation migration, and run concurrent booking integration tests.\n\n**Engineering progress (2026-11-23, reservation lifecycle):** Added server-only `app/lib/reservation-transitions.mjs` and `app/tests/reservation-transitions.test.mjs` for tenant-scoped, compare-and-swap status updates (review → confirmed/declined/cancelled; confirmed → completed/no-show/cancelled). This is not connected to a deployed authenticated endpoint. Next: integrate verified staff authorization and transactional runner into the HTTP API, review/apply scheduling migration, and run live PostgreSQL concurrency tests.\n\n## 1. Vision
One coherent Orange Aesthetics platform: public marketing website, guest service browsing and payment, recurring IV memberships, self-service member area, staff check-in and redemption, NEOCUTIS skincare sales, and a private Silver Iris Farms-style owner command center. Mobile-first, elegant coastal-luxury brand; no unnecessary app installation.

## 2. Fixed owner decisions
- **Payments:** Stripe chosen as primary provider. Stripe account creation/onboarding and connection **pending**. Hosted Checkout/Billing/Customer Portal/Terminal where appropriate; verify merchant eligibility and privacy restrictions first.
- **IV plans:** Wellness $99/mo; Performance $199/mo; Elite $399/mo. Owner selected Wellness 15%, Performance 20%, and Elite 25% discounts across eligible Orange Aesthetics services and retail (not just IV), and proposed 90-day unused IV benefit rollover; both require final lawful exclusions and written contract review before billing. NAD+ separate.
- **Weight management:** initial evaluation at Pacific Urgent Care; lab testing through regular insurance where covered; clinician-authorized injections in clinic. **Never display public weight-loss medication prices**. Keep clinical data in compliant clinical systems.
- **Skincare:** NEOCUTIS product catalog with *advertised reference retail prices*, not verified inventory, acquisition cost, authorized online resale, or final sales price.
- **Partner:** Flourish Longer is independent; link to its separate booking and payment experience. No shared charges or revenue split.
- **Brand:** ivory #FAF8F3, sea glass #435D60, sage #A9C3BB, champagne #D6B68C, bronze #A77B61. Headline: “Where Beauty Meets Imagination” (original Orange Aesthetics tagline); supporting line “Refined aesthetics. Personalized care.” No navy.
- **Location:** 1520 E Lincoln Ave, Orange, CA 92865; phone (714) 921-3870.
- **Hours (owner decision, temporary):** Orange Aesthetics follows Pacific Urgent Care hours: Monday–Friday 8 AM–5 PM, Saturday 8 AM–2 PM, Sunday closed. Keep hours consistent across public pages and local listings; appointment availability remains subject to confirmation.

## 3. Current implementation truth
| Area | State | Verified reality |
|---|---|---|
| Marketing site and treatment pages | Built but untested | Static HTML/CSS in GitHub; live domain/Cloudflare deployment not verified |
| IV menu and membership pricing pages | Built but untested | Informational only |
| NEOCUTIS catalog | Built but untested | Reference prices, browser-only planning bag; no orders |
| Guest IV browsing | Built but untested | No payments |
| Medical weight-management information | Built but untested | No public weight-loss pricing |
| Member area | Prototype | `member-preview.html`; fictional data, no login, credits or billing |
| Staff check-in | Prototype | `staff-preview.html` has a demo-only QR camera scanner; no real login, member lookup, check-ins or redemption |
| Owner dashboard | Prototype | `owner-preview.html`; fictional data, no accounting integration |
| Stripe payments/Billing/Terminal | Scaffold only | Event classification and raw-body HMAC signature verification helpers drafted; no deployed endpoint, Stripe SDK connection, secrets, products or checkout |
| Protected backend/database | Schema draft only | Proposed SQL, pure ledger, checkout guardrails, owner metrics and test source in app/; no database, authentication, deployed API or applied migration |
| Domain/deployment | Unverified | Do not claim site is live until checked |

### Scheduling persistence checkpoint (2026-11-23)
`app/booking-reservations.staging.sql` drafts atomic provider/room overlap exclusion constraints with tenant-scoped references and no direct client grants. **Review only: not applied, tested against a live database, or exposed through an authenticated API.** Next: review PostgreSQL extension permissions, existing appointment schema and RLS, implement a staff-authorized transactional booking endpoint, test concurrent inserts and cancellation/rebooking, then stage migration in a dedicated development database. Do not treat slot suggestions as reservations.

## 4. Product surfaces
**Public:** Home, aesthetics, IV pricing, memberships, skincare catalog, weight-management information, contact, guest checkout when enabled.

**Member:** Sign up/in, subscription status, credits/rollover, opaque QR member card, receipts, Stripe-hosted payment method management, purchases and explicit recurring add-ons, appointments, activity history, cancellation.

**Staff:** MFA, least-privilege role permissions, QR scan and manual fallback, two-identifier identity check, membership verification, separate payment/clinical clearance/administration states, atomic redemption and reversal, refund approvals, inventory and tasks.

**Owner:** Revenue, costs, Stripe reconciliation, MRR/churn, refunds/disputes, inventory and gross margin, vendors, expenses/receipts, mileage, staff time, schedules, reports/exports, audit and exceptions. Separate cash flow from profit.

## 5. Architecture and nonnegotiable security
- Public website may remain on Cloudflare Pages; authenticated application requires secure server/API, protected storage, backups and server-enforced role authorization.
- Select and provision a **dedicated** backend for Orange Aesthetics; do not reuse unrelated projects. Do not introduce PHI before appropriate signed BAAs, HIPAA configurations and security review.
- Stripe secrets server-side only; create sessions from server-owned prices, validate webhook signatures, deduplicate events and use idempotent reconciliation. Stripe is not an EHR. Never send clinical details/PHI into Stripe metadata, products, receipts or logs.
- No patient names, clinical notes, MRNs, dates of birth, medical details, card credentials, or secret keys in GitHub, client code, static pages, analytics or QR tokens.
- Entitlements are issued after authoritative paid status, not browser redirects; QR credentials opaque and revocable; atomic redemption with audit trail; clinician approval is separate from payment.
- No public static dashboard may be mistaken for secure login; current previews contain fictional data and are not suitable for actual operations.

## 6. Build order and acceptance gates
### Phase A — Public-site readiness
- [x] Create informational treatment pages, IV menu and membership descriptions.
- [x] Create NEOCUTIS reference catalog and browser-only planning bag.
- [x] Create member, staff and owner UI previews.
- [ ] Audit mobile layout, navigation, accessibility, copy, broken links and pricing.
- [ ] Verify Cloudflare Pages deployment, custom domain, TLS, DNS and email records.
- [ ] Approve business privacy/terms and membership contract language.

### Phase B — Secure foundation
- [ ] Provision separate backend and deployment environments (development/staging/production).
- [ ] Establish HIPAA applicability, vendor contracts/BAAs, security design and data classification.
- [ ] Implement authenticated roles (member, MA, clinician, manager, owner), MFA for staff/owner, access audit and tested authorization.
- [ ] Build versioned catalog, subscriptions, payment ledger, entitlements, audit and inventory schema with migrations and automated tests.

### Phase C — Stripe and membership workflows
- [ ] Create/verify Stripe account; confirm merchant eligibility for all offered services.
- [ ] Configure sandbox products/prices for approved nonclinical services and membership terms; no secret keys committed.
- [ ] Build server-generated Stripe Checkout sessions, Billing, hosted Customer Portal and signed webhook reconciliation.
- [ ] Implement paid-period credit grants, expiration/rollover, refunds, cancellation, disputes, failure handling, idempotency and concurrent redemption tests.
- [ ] Test guest payment, recurring membership, cancellation, refunds, failure and duplicate webhook paths end-to-end.

### Phase D — Staff and owner operations
- [ ] Real member QR issuance/rotation/revocation, staff lookup and two-identifier verification.
- [ ] Staff workflow for credit use, clinical approval flag and service administration state with EHR boundary.
- [ ] Owner revenue/expense/fee reconciliation, inventory, vendors, receipts, mileage, staff time and reporting.
- [ ] Restrict owner-only financial data and verify role escalation is impossible.

### Phase E — Retail and launch
- [ ] Confirm NEOCUTIS authorized online resale, SKUs, real inventory, imagery permissions, tax, shipping and return rules.
- [ ] Complete legal/compliance review, independent security testing, backup recovery, monitoring and staff training.
- [ ] Deploy production; test domain, transactions, renewals, email and mobile flows; mark live only after observed successful tests.

## 7. Working rules for future AI/developers
1. **Read `MASTER-PLAN.md` first**, then relevant spec and current source before edits.
2. Make actual GitHub commits where possible. Summarize exact changed files and whether tested. No claims of background work.
3. Keep implementation status truthful: Not started / Prototype / Built but untested / Tested / Live.
4. Record every important decision, dependency, blocker and changed assumption here. Link detailed documents instead of duplicating them excessively.
5. Preserve owner decisions unless explicitly changed. Never invent patient data, merchant credentials, inventory, authorized pricing, or legal approval.
6. For risky changes, prioritize security, reversible migrations, tests and rollback plan. Never silently turn a public static page into a place to enter real patient information.
7. Next session should review this plan and resume the highest-value unblocked task, updating the checklist as progress is made.

## 8. Linked detailed references
- [Launch checklist](LAUNCH-CHECKLIST.md)
- [IV membership and app specification](IV-MEMBERSHIP-APP-SPEC.md)
- [Owner dashboard specification](OWNER-DASHBOARD-SPEC.md)
- [Competitive audit](COMPETITIVE-AUDIT-2026.md)
- [README / deployment notes](README.md)

## 9. Current blockers requiring owner action
- Stripe account onboarding and account connection (no passwords, banking details or API secrets in chat).
- Dedicated backend choice and required vendor compliance arrangements.
- Final membership terms and cancellation/refund rules.
- NEOCUTIS authorized resale rights, inventory and fulfillment decisions.
- Live domain/deployment verification and legal text approval.

## 10. Implementation log — 2026-11-21
- Created `app/README.md`, `app/catalog.json`, `app/schema.sql`, `app/.env.example`, `app/lib/ledger.mjs`, `app/lib/stripe-events.mjs`, `app/tests/business.test.mjs`.
- Draft catalog excludes weight-loss medication pricing; schema is unapplied; pure ledger and Stripe event helpers are not a live payment integration.
- Test code was committed but **has not been executed in a verified repository checkout**. Do not mark as tested.
- Next priority: create secure authenticated backend with verified webhook signatures, idempotent database transactions and real automated integration tests after infrastructure and vendor decisions.

- Added `app/lib/webhook-signature.mjs`, `app/lib/checkout-policy.mjs`, `app/lib/owner-metrics.mjs` and `app/tests/integration-policy.test.mjs` for signature verification, fail-closed checkout policy and accounting helpers. **Source committed, tests not executed in a checked-out repository.**

- Visual refresh requested: prior page relied heavily on abstract art and CSS background images. Home now uses explicit editorial photo elements for hero, service cards, interior feature and partner section; image loading remains externally hosted and has **not been browser-verified**. These are illustrative stock photographs, not actual clinic, staff or patient images. Replace with licensed/owned clinic photography before launch where possible.\n\n- Owner identified imagery shared with Pacific Urgent Care. Replaced the duplicated homepage hero/skin/laser photograph source and wellness interior source with different candidate editorial images. **Image URLs and cross-site uniqueness are not yet browser-verified.** Require separate approved photo library for Orange Aesthetics, distinct from Pacific Urgent Care.

- Visual refinement: standardized navigation on key pages, simplified homepage, added editorial photo panels on treatment, membership, shop and contact pages, and new responsive styles. **Browser QA and photo licensing/uniqueness checks are pending**; Pacific Urgent Care images may be referenced stylistically but not reused.

- Added prominent per-tier membership enrollment buttons ($99/$199/$399) on `memberships.html`, currently routed to contact with tier query parameter. These are **inquiry CTAs, not Stripe buy buttons**, because payment onboarding, approved contract terms and backend checkout remain incomplete. Replace with secure Stripe-hosted checkout only after those gates.

- Appointment workflow decision: existing Pacific urgent care manager remains responsible for all appointment requests. Notification destination is private and **must not appear in client code or public GitHub**. Added `/appointment-request.html` with contact-only intake and Cloudflare Pages function `/api/appointment-request`; function is **not operational until a trusted notification endpoint and token are configured as server secrets**. Do not claim email delivery or confirmed bookings. No medical history or clinical notes in email.

- Added conservative IV combination chart at `/iv-combinations.html`, draft policy `app/iv-combination-policy.json`, fail-closed evaluator `app/lib/iv-safety.mjs`, and test source. **No combinations are approved or verified.** The public chart is informational and cannot authorize treatment. The evaluator is not connected to an authenticated ordering/administration workflow; production requires server-side enforcement, versioned approved clinical rules, exact formulation/compatibility sources and patient-specific checks. Tests are not yet executed.

- Same-bag/same-line only: implemented `app/lib/same-bag-engine.mjs` for conservative backend formulation evaluation. It checks approved policy/version, exact ingredient and source SKU, concentrations and cumulative dose, diluent, final volume, infusion/hold times, every ingredient pair, evidence expiry and clinical review flags. Added synthetic tests; **not run in a checkout, not deployed, no actual combinations approved**. The engine cannot determine clinical compatibility from chemistry alone; every allowed rule must be pharmacist-validated against exact formulation and credible compatibility evidence. No medical/patient data in public UI or GitHub.

## 11. Next development focus
Audit existing source for broken navigation and accessibility; prepare real app architecture, migrations and test harness in repository without connecting real patient data or pretending payment flows are active. Keep the current public site safe and operational.


## 12. Website remediation register — 2026-11-22

This register consolidates the 36-item audit. **Source-level corrections are not production verification.** Keep open until tested in the deployed website.

### Corrected in GitHub (deployment and visual QA pending)
- [x] Checkout menu labels now identify Mini/Full **PlenishIV** as the supplier product and Myers-style as the familiar search term; mini is a half-dose subject to actual product directions.
- [x] Checkout Glow description explicitly places glutathione in a **separate post-infusion push**, not the bag.
- [x] Membership Wellness benefit now uses Mini PlenishIV terminology.
- [x] Checkout has an appointment-request CTA; **this is not payment or a confirmed booking**.
- [x] Pricing clarifies that high-dose vitamin C needs individualized clinical/lab screening and that Plaquex product identity and administration are unverified.
- [x] Public compatibility chart clarifies that add-on selection is distinct from combining two complete cocktails; evidence-unknown is not known-incompatible.
- [x] Source-linked `app/iv-evidence-review.json` and historical Dripology reference are available for clinical review; **not clinical approval**.

### P0 — clinical, payment and privacy gates (open)
- [ ] Implement server-enforced patient-order restrictions and versioned, signed-off clinical compatibility policy; current chart and engines are informational/unwired.
- [ ] Obtain exact Anazao product labels/SKUs, diluents, concentrations, route, hold time, sterility data, and pharmacist-reviewed compatibility sources. Verify zinc sourcing and Plaquex identity.
- [ ] Confirm California-specific scope, prescribing, office stock sourcing, and sterile compounding arrangements before elective same-bag mixing.
- [ ] Implement clinician review workflow, secure clinical screening/consent in appropriate compliant systems, and emergency readiness.
- [ ] Configure and test manager appointment notification endpoint/secrets; no PHI in routine email; ensure rate limiting and abuse protection.
- [ ] Complete Stripe onboarding, eligible product configuration, secure checkout, recurring billing, webhook reconciliation, refunds and cancellation; no payment is live.
- [ ] Establish compliant backend, access control/MFA, data minimization, BAAs where applicable, logging and backups before collecting sensitive information.

### P1 — public-site quality (open)
- [ ] Verify Cloudflare branch/deployment, DNS/HTTPS, cache invalidation and live pages after commits.
- [ ] Audit all pages for links, mobile menu, layout, keyboard use, accessibility, contrast, images and loading performance.
- [ ] Audit clinical/marketing benefit claims and California advertising compliance; finalize legal, privacy, cancellation and refund text.
- [ ] Verify pricing and membership inclusions/rollover/exclusions; publish approved contractual terms.
- [ ] Verify SEO metadata, canonical URLs, sitemap, robots, structured data and local listings.
- [ ] Verify photography rights and replace placeholder/duplicated stock imagery with approved assets.

### P2 — secure product workflows (open)
- [ ] Member signup/login, payment portal, credits, rollover, receipts, QR token lifecycle.
- [ ] Staff role-based check-in, redemption, reversal, clinical clearance separation, inventory.
- [ ] Owner financial reporting, Stripe reconciliation, expenses, receipts, vendor and staff workflows.
- [ ] NEOCUTIS authorization, stock, shipping, tax, returns and ecommerce.
- [ ] Automated test execution and end-to-end mobile, email, security and payment verification before launch.

### Verification limitations
Edits in this session were committed through GitHub. No local repository checkout, browser rendering, Cloudflare production inspection, test run, Stripe configuration or email-delivery test was performed. Do not mark these as deployed, tested or live.


## 13. Follow-on hardening — 2026-11-22
- [x] Strengthened the Cloudflare appointment function: HTTPS-only notification destination, reject cross-origin requests and non-JSON bodies, cap payload size even when Content-Length is absent, validate input, reject redirecting notification destinations, and return controlled errors for delivery failures/timeouts. **Not a substitute for provider authentication, rate limiting, HIPAA assessment or a successful delivery test.**
- [x] Corrected the compatibility checker message for a single treatment with no add-on: it is an inquiry, not an unapproved combination.
- [x] Restrict membership preselection query values to the three advertised tiers; the public request continues to transmit only broad service categories.
- [ ] Before enabling appointment intake: configure a trusted HTTPS delivery provider, add durable rate limiting/bot mitigation, verify endpoint response and receipt, and confirm privacy/security arrangements.
- [ ] Browser-test form errors, success state, mobile and accessibility; code commits alone do not establish production behavior.


## 14. Operating-hours decision — 2026-11-22
- [x] Updated contact page to show Pacific Urgent Care hours as the current Orange Aesthetics operating hours: Monday–Friday 8 AM–5 PM; Saturday 8 AM–2 PM; Sunday closed.
- [ ] Verify hours consistently wherever they appear on the public website and external listings, and confirm against any holiday schedule before publishing exceptions.


## 15. Public-page consistency and structured hours — 2026-11-22
- [x] Updated Wellness page to identify Mini/Full PlenishIV as the actual supplier cocktail, retaining Myers-style as a familiar descriptive term.
- [x] Linked the Wellness page to appointment requests and the IV combination review chart; clarified that a published price does not guarantee eligibility or availability.
- [x] Added a direct appointment-request link from the IV pricing page.
- [x] Added current Monday–Saturday Pacific Urgent Care operating hours to homepage MedicalBusiness structured data; Sunday is closed. **Search-engine rendering and actual deployed metadata not verified.**
- [ ] Check all remaining pages, external business listings and holiday exceptions for consistent hours and contact details.
- [ ] Validate structured data with a live structured-data validator and confirm canonical domain/deployment.


## 16. Appointment validation correctness — 2026-11-22
- [x] Fixed a JavaScript regex escaping error in the Cloudflare appointment function that could incorrectly reject valid email addresses. Source-level correction only; delivery still requires provider setup and live testing.
- [x] Disallow non-default ports on configured notification destination to reduce configuration risk.
- [ ] Execute positive/negative tests for valid emails, malformed emails, honeypot, payload size, cross-origin requests and upstream delivery before enabling production form.


## 17. Appointment intake defense and test coverage — 2026-11-22
- [x] Appointment function rejects unexpected JSON keys, preventing accidental forwarding of extra patient/clinical fields; rejects CR/LF in contact fields.
- [x] Added `app/tests/appointment-request.test.mjs` covering accepted contact-only requests, invalid email, extra medical fields, newline injection, cross-origin requests, missing configuration, insecure notification URL and provider failure.
- [ ] Execute test suite in a checked-out repository and resolve any failures; **test source committed, not run**.
- [ ] Add durable rate limiting, abuse monitoring, delivery provider setup and independent verification of notification receipt before accepting public submissions.


## 18. Three portal roles and QR check-in architecture — 2026-11-22

### Member portal (role: member)
- Membership status, plan, earned/used/expiring credits, visits, billing/receipts and secure Stripe portal access.
- Personal rotating QR credential generated by a protected API; no patient name, DOB, medical details, credit balances or email embedded in QR.
- QR token should be opaque, random, short-lived, revocable and scoped to check-in only; rate-limit redemption/lookup.

### Staff portal (role: staff; finer clinical permissions remain separate)
- Mobile-first camera QR scan with manual fallback, two-identifier identity verification, active paid membership, available credit and eligible service review.
- Staff may request check-in and redemption but cannot approve clinical treatment, modify grants or access owner finance dashboards.
- Server must verify auth, role, token expiration/replay, membership standing and credit ledger; redemption must be atomic and idempotent. Record staff ID, visit reference, timestamp and audit event. Reversal requires manager/owner approval.

### Owner portal (role: owner)
- Includes staff operational capabilities plus role administration, plan and price configuration, membership/revenue reports, refunds, inventory, expenses, audit and reconciliation.
- Owner permissions are server enforced; owner cannot silently bypass clinical clearance or change financial ledger history.

### Source implementation status
- [x] Updated `staff-preview.html` with a demo-only camera QR scanner (BarcodeDetector where supported), manual demo code and explicit non-operational steps.
- [x] Updated `owner-preview.html` with staff/member navigation; updated `member-preview.html` with appointment request and QR activation explanation.
- [ ] Dedicated authentication provider, MFA for staff/owner, protected sessions and server-side role enforcement.
- [ ] Dedicated database schema for opaque rotating QR token hashes, check-in events, visit authorization and credit ledger.
- [ ] Real member card QR issuance, secure staff scanner endpoint and transactional redemption/reversal APIs.
- [ ] Integrate Stripe verified payments/subscriptions and establish member entitlement rules.
- [ ] End-to-end test on Android and iOS, including camera permissions, QR expiry, replay, revoked cards, duplicate scans and offline behavior.

**Never use demo QR code OA-DEMO-CARD for real identification, eligibility or billing.** No live patient lookup or credits exist in these preview pages.


## 19. Structured execution work order and QR foundation — 2026-11-22
- [x] Read full master plan and linked membership/app, owner dashboard, launch and app foundation specifications; created [WORK-ORDER.md](WORK-ORDER.md) with priority, dependencies, acceptance criteria and resumption protocol.
- [x] Added `app/lib/portal-permissions.mjs` with fail-closed member/MA/clinician/manager/owner action matrix and member self-access check. **Pure code only, not enforced by deployed API.**
- [x] Added `app/lib/checkin-policy.mjs` with explicit check-in transition and QR/redemption precondition checks. **Pure code only, not transactional or deployed.**
- [x] Added `app/qr-checkin-schema.draft.sql` for hashed, expiring and revocable QR credentials, check-in states and transition history. **Draft, unapplied; not a complete production migration.**
- [x] Added `app/tests/portal-permissions.test.mjs` covering privilege separation, invalid roles, skipped check-in stages, payment/clinical gates and QR replay conditions. **Tests written but not executed in a verified checkout.**
- [ ] Implement and verify authenticated, database-backed member/staff/owner API and transactional check-in before displaying real member data or issuing real QR cards.
- [ ] Review the draft schema and state model with clinical/compliance staff, particularly identity verification, visit recording and audit retention.


## 20. Work-order execution — 2026-11-22
- [x] Created `app/PORTAL-API-CONTRACT.md`: proposed protected member, staff, clinical and owner endpoints; short-lived opaque QR, server role authorization, audit, idempotent redemption and immutable reversal design. **No endpoints deployed.**
- [x] Added `app/lib/portal-access.mjs` pure authorization/self-access checks and `app/tests/portal-access.test.mjs` for cross-member isolation and MFA guards. **Tests not executed; no live identity provider.**
- [ ] Verify all tests locally and implement the database transaction and access controls after backend selection and HIPAA/vendor review.


## 21. QR token security foundation — 2026-11-22
- [x] Added `app/lib/qr-token.mjs` with server-only cryptographically random 256-bit opaque QR credentials, hashed token comparison and a 60-second expiry guard. Never put these tokens in logs or URLs.
- [x] Added `app/tests/qr-token.test.mjs` for malformed, expired, revoked, consumed and mismatched credentials. **Test source committed, not run**.
- [ ] Implement real token issuance and atomic database consumption with authenticated member/staff roles, rate limits and audit; no production QR cards are active.


## 22. Redemption integrity and membership credit selection — 2026-11-22
- [x] Drafted `app/redemption-integrity.draft.sql` with proposed unique QR use, redemption request idempotency, reversal records and transactional locking requirements. **Not applied, not production-ready.**
- [x] Added `app/lib/grant-selection.mjs` for deterministic paid, valid, available grant selection and `app/tests/grant-selection.test.mjs` with boundary tests. **Not executed; helper is not a transactional credit ledger.**
- [ ] Review reversal semantics, concurrency behavior, migrations, role isolation and audit requirements in a dedicated staging database before connecting portals.


## 23. Credit isolation and reversal safeguards — 2026-11-22
- [x] Updated `app/lib/grant-selection.mjs` to support member-scoped, active payment-verified subscription checks and approved compensating reversal records.
- [x] Expanded `app/tests/grant-selection.test.mjs` with member isolation, payment status and reversal tests. **Not executed.**
- [ ] Legacy unscoped helper use is for existing draft tests only; require server-derived member identity and authoritative subscription records before production use. Enforce isolation at the database transaction boundary.


## Membership rollover legal gate — 2026-11-22
- Owner preference: **90-day rollover** of unused monthly benefits. **Proposed only; not legally approved.** Do not implement automatic forfeiture, advertise enforceable expiry, or enable billing until California counsel classifies each paid service credit versus truly free promotional benefit.
- California Civil Code 1749.5 gift-certificate restrictions and exceptions require review; April 1, 2026 statutory change must be checked. Source: https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?sectionNum=1749.5.&lawCode=CIV
- California Automatic Renewal Law BPC 17602: express consent, clear terms, retainable acknowledgment, consent record retention, annual reminders, online cancellation and fee-change notices. Source: https://oag.ca.gov/node/608083
- Medical Board corporate-practice and medical-spa ownership/clinical control: https://www.mbc.ca.gov/Licensing/Physicians-and-Surgeons/Practice-Information/default.aspx
- Counsel to review: medical-practice entity and NP/physician supervision/authorization, clinical eligibility and refund when unsuitable, HIPAA/payment separation and BAAs, package vs gift-card treatment, cash-out rights, cancellation and refund policy, advertising, sales tax and consumer privacy.
- **System rule pending legal signoff:** retain original grant issuance/payment/expiry records; support separate non-expiring prepaid-value ledger if legally required; never erase historical grants; provide member-visible terms and audit trail.


## 24. Wellness membership discount scope — 2026-11-22
- [x] Owner decision: $99 Wellness includes one Mini PlenishIV monthly and **15% off eligible Orange Aesthetics services and skincare retail**, including additional IVs, injectables, laser and skin services. Do not extend to independent partners or Pacific Urgent Care/insurance-billed services by implication.
- [x] Public `memberships.html` revised to reflect broader proposed benefit and pending 90-day rollover legal approval.
- [ ] Finalize exclusions, whether higher-tier 20%/25% discounts share the same scope, discount stacking, minimum prices, resale rights and medical-service fee compliance. No live checkout or automatic expiration.


## California membership legal architecture — 2026-11-22 (reviewed sources; COUNSEL APPROVAL REQUIRED)
**Owner decisions:** Orange Aesthetics is separate from Pacific Urgent Care. All tiers receive their respective discount on **eligible services and retail products actually sold by Orange Aesthetics only**: Wellness 15%, Performance 20%, Elite 25%. No discount on Pacific Urgent Care, insurance-billed care, or independent partner sales. Included IV entitlements should expire 90 days after issuance **only if enforceable after California healthcare counsel reviews the actual consideration, service delivery, and contract**. Do not present the plan as legally cleared or start automatic forfeiture before approval.

**Legal findings and design controls:**
1. Civil Code §§1749.45, 1749.5 as amended by SB22, operative April 1, 2026: covered purchased gift certificates cannot expire; cash redemption threshold is $15; truly free loyalty/promotional exception requires no money or value exchanged, so it is NOT presumed to apply to a paid membership IV. Source: https://legiscan.com/CA/text/SB22/2025 . Structure a time-limited, nontransferable membership service entitlement (no cash denomination, reload, gifting, standalone voucher or cash wallet), but labels alone do not defeat statutory treatment. Counsel must decide whether 90-day forfeiture is enforceable. Purchased packages, gift certificates, stored value and any legally protected paid balance are separate and must not expire under this rule.
2. BPC §§17600–17606 (particularly 17602): pre-purchase conspicuous renewal terms and separate express affirmative consent, retainable acknowledgment, accessible cancellation including online cancellation for online signup, annual reminders, required notices and consent record retention. Source: https://law.justia.com/codes/california/code-bpc/division-7/part-3/chapter-1/article-9/section-17602/ . Do not enable auto-billing before tested controls.
3. BPC §650: no referral inducements, prohibited percentage-based referrals or improper cross-entity rebates. Direct Orange Aesthetics discount only; no Pacific cross-subsidies. Source: https://law.justia.com/codes/california/code-bpc/division-2/chapter-1/article-6/section-650/ . Review professional advertising and undiscounted-price representation.
4. BPC §2400, §2775, §§2837.103–.104 and relevant professional corporation law: separate entity must be legally authorized to deliver medical services. NP-owned professional nursing corporation may be possible under applicable scope/authorization; ordinary LLC cannot simply practice medicine. 103/104 authorization and standardized procedures are materially different. Sources: https://www.rn.ca.gov/practice/ab890.shtml and https://www.mbc.ca.gov/Download/Documents/medical-spas-business.pdf . Verify actual entity and clinicians with counsel.
5. All treatments require independent clinical screening and informed consent. Medical ineligibility, provider unavailability, scheduling barriers, cancellations, refunds, chargebacks and service discontinuation require fair written policies; no forfeiture of protected funds. Clinical records remain separate from payment systems.

**Proposed contract model (NOT approved terms):** Membership grants an ongoing access/discount program and a specified number of monthly *service-use entitlements*, each issued on the paid billing date and usable until the exact timestamp 90 calendar days later; oldest eligible entitlement consumed first. Display issue date, expiration date and advance reminders; never promise a treatment without clinical approval. Do not use the word 'free' to imply the IV was exchanged for no consideration. Clarify whether entitlement survives cancellation, pauses, inability to schedule, and medical ineligibility. Never advertise 90-day expiration as legally enforceable until attorney signoff. A 3-credit maximum conflicts with Elite's two per month and must NOT be hard-coded; any cap must be plan-specific and reviewed.

**Implementation gates:** legal opinion on gift certificate classification; professional entity and scope verification; signed member agreement and checkout copy; refund/cancellation/no-show rules; consent records, accessible cancellation, reminders, separate non-expiring purchased-value ledger, test cases for rollover/refund/reversal, and manual override audit. No live billing, expiration job or patient data yet.


## Expired-benefit backup and legal recovery — 2026-11-22
Owner requested that proposed 90-day IV benefits disappear from *usable* member balances, be redeemed earliest-expiring first, and remain in a protected historical ledger after expiration for future legal remediation. Design recorded in [app/EXPIRED-BENEFIT-RECOVERY.md](app/EXPIRED-BENEFIT-RECOVERY.md). Expiration enforcement is **NOT enabled** pending California legal approval. Preserve immutable grant/payment/redemption/expiration events and use audited restoration/refund adjustments rather than deleting or rewriting records. Implementation and tests pending protected backend.


## Benefit recovery implementation progress — 2026-11-22
- Added `app/lib/benefit-history.mjs` pure projection for oldest-expiring-first selection, retained expired history, approved reversals/restorations, and retrospective impact counts.
- Added `app/tests/benefit-history.test.mjs` with seven test cases and `app/benefit-history.draft.sql` append-only audit event schema proposal. These are **not deployed** and tests have not been verified in repository runtime.
- **Important limitation:** projection is a prototype, not a production credit ledger. It does not enforce member scoping, verify payment, implement legal reinstatement of expired dates, or run atomic concurrent redemptions. Production implementation must address these before enabling anything.
- Expiration remains explicitly gated by legal approval; no live 90-day expiration or real backups are configured. Next: backend, event immutability/RLS, real backup/restore and integration tests.


## Consolidated membership compliance architecture — 2026-11-22
**Authoritative documents:** [LEGAL-COUNSEL-REVIEW.md](LEGAL-COUNSEL-REVIEW.md) (all open legal questions, L01–L10) and [MEMBERSHIP-TERMS-ATTORNEY-DRAFT.md](MEMBERSHIP-TERMS-ATTORNEY-DRAFT.md) (proposed customer terms). Do not treat legal review questions as resolved simply because implementation is designed around them.

**Owner-approved commercial design:** separate Orange Aesthetics entity; Wellness $99/one Mini PlenishIV/15%, Performance $199/one qualifying IV/20%, Elite $399/two qualifying IVs/25%; discounts only for eligible Orange Aesthetics services and retail, never Pacific Urgent Care or external partners. Proposed 90-day grant expiration, earliest-expiring-first redemption, owner-only retained expired history, audited legal recovery.

**Safe-by-default implementation:** issue only from verified payments; do not send PHI to Stripe; member/MA/owner access segregated; never delete credit history; keep gift cards and purchased stored value in a separate non-expiring-policy ledger; disable expiration server-side until attorney signoff; expose no production portal before authenticated HIPAA-ready backend, backups and tested restore. Clinical approval remains independent of payment. No live systems or tests are implied by this specification.

**Next work:** validate pure ledger against all boundary and remediation cases, implement server-side legal approval switch, append-only protected event store and real backup/restore, wire authenticated portals and signed payment webhooks only after infrastructure/legal gates. Remove contradictory historical 30-day wording wherever still present before launch.


## Business management and backup decision — 2026-11-22
Owner wants the authenticated Orange Aesthetics platform to operate the business end-to-end, with independently recoverable data and downloadable owner archives. See [BUSINESS-OPERATIONS-BACKUP-PLAN.md](BUSINESS-OPERATIONS-BACKUP-PLAN.md) for the implementation and security specification.
- Target: daily encrypted full database backups, weekly independent immutable offsite copies, monthly owner-downloadable audited business archives, quarterly actual restore drills, and failure alerts. Continuous PITR preferred if supported.
- Owner dashboard must include Backup Center, last verified successful job, backup history, downloadable monthly archive and restore-test evidence. Owner exports must exclude clinical charts and payment credentials; HIPAA-sensitive records require separate approved workflow.
- Retain expired IV credits, issuance, redemptions, refunds and legal restorations in immutable history. Backups are distinct from historical event logs. No automatic 90-day forfeiture without California counsel signoff.
- Added pure `app/lib/export-manifest.mjs` and five `app/tests/export-manifest.test.mjs` test cases for file hashes/manifest integrity. **No real archive, storage, scheduled job, owner download or restoration is implemented; tests have not been executed.**
- Next dependencies: protected backend, BAA/security decisions, authenticated owner endpoint, real backup provider, independent storage, tested restoration, approved retention policy.


## Cash-pay clinical record architecture — 2026-11-22
Owner confirms **100% cash-pay; no insurance claims** for Orange Aesthetics. Prefer existing Practice Fusion EHR for clinical charts and consents, but verify separate legal entity and account access with vendor and attorney before any cross-practice data access. Keep the Orange Aesthetics portal as the business/credit/payment/stock/owner system; no clinical chart duplication. Practice Fusion offers documented FHIR APIs and EHI export, but neither is confirmed configured or free; do not treat EHI export as a restorable EHR backup. Separate authorized clinical exports from ordinary daily/weekly business backups and monthly owner business ZIPs. Full vendor questions, public pricing and compliance gates: [PRACTICE-FUSION-CLINICAL-PLAN.md](PRACTICE-FUSION-CLINICAL-PLAN.md). Attorney issues L11-L15 in [LEGAL-COUNSEL-REVIEW.md](LEGAL-COUNSEL-REVIEW.md). **No actual EHR integration, records export, vendor account, BAA or clinical backup configured.**


## Brand alignment — original Orange Aesthetics website, 2026-11-22
Original website https://orangeaesthetics.com/ uses the tagline **Where Beauty Meets Imagination** and emphasizes personalized medical aesthetics, IV hydration, skincare, natural-looking enhancement and a luxurious clinical setting. Owner rejected **Feel beautiful. Live well.** because it resembles Flourish Longer branding. Homepage headline restored to **Where beauty meets imagination.** Supporting copy: **Refined aesthetics. Personalized care.** Do not reuse the rejected slogan; keep Orange Aesthetics brand distinct from Flourish Longer and Pacific Urgent Care. Avoid unsubstantiated treatment efficacy claims. Homepage change committed to GitHub; Cloudflare production deployment remains separately unverified and may be stalled.


## Homepage implementation — balanced aesthetics and IV wellness (2026-11-22)
Owner wants both specialties equally prominent. Actual index.html updated with equal primary CTAs and two equal editorial specialty panels; IV pricing FAQ corrected to reference Orange Aesthetics. Responsive styles.css updated and stylesheet cache-busted. Deployment not verified; no live functionality claimed.


## Unified public navigation implemented — 2026-11-22
Owner selected top-level **Home / Aesthetics / IV Therapy / Providers / Memberships**, with secondary **More** menu, external **Pacific Urgent Care** link clearly separate, and **Book Now** CTA. Actual HTML headers updated across 11 core pages; styles.css adds responsive dropdown treatment. Aesthetics currently links to existing aesthetic-pricing.html and IV Therapy to existing pricing.html, not newly built landing pages. Cloudflare publication and mobile/browser testing remain unverified. More menu houses injectables, skin, laser, shop, wellness and contact.


## Dedicated landing pages and internal consistency audit — 2026-11-22
Created aesthetics.html and iv-therapy.html, updated all 20 audited public page headers to consistent simplified navigation, fixed IV pricing business separation copy, and added responsive specialty CSS. See INTERNAL-CONSISTENCY-AUDIT-2026-11-22.md for findings, remaining clinical/legal checks, Cloudflare deployment and visual QA blockers. Changes are in GitHub, not verified live.


## Follow-up source audit — 2026-11-22
- Refined homepage to keep aesthetics and IV therapy equal; removed oversized standalone Flourish Longer homepage feature and independent partner tile. Partner remains available through secondary wellness content, subject to owner approval.
- Preserved four original specialty showcase cards, feature split, pricing highlight, two IV/membership cards, visit steps and FAQs; checked opening/closing section counts.
- Added two-column layout for remaining IV/membership cards and mobile single-column fallback.
- Added canonical URL metadata to aesthetics.html and iv-therapy.html.
- Confirmed source-level section structure and navigation; **still no live Cloudflare deployment, browser screenshot, or production form delivery verification**.


## Full-platform implementation pass — 2026-11-22
- Updated prominent appointment CTAs on homepage, both specialty landing pages, contact and memberships to link to appointment-request.html; label is **Request Appointment**, not guaranteed booking.
- Fixed CSS responsive nav wrapping and More dropdown clipping risk; still requires browser visual QA.
- Added PRODUCTION-DEPLOYMENT-CHECKLIST.md documenting Cloudflare Workers versus Pages incompatibility risk and acceptance checks. GitHub repository root has no package.json/wrangler config; actual Cloudflare project settings must be inspected before choosing a deployment mechanism.
- Appointment API is a Pages Function and uses server secrets for notification endpoint; cannot claim it runs on Workers or is operational. No PHI or payment tests.
- Stripe, auth, membership ledger, staff tools and owner dashboard remain prototypes/scaffolds, not deployed or secure.


## Silver Iris business architecture adaptation — 2026-11-22
- Reviewed **Silver Iris Farms Google Drive** business master plan and completion work order, plus private GitHub `naria-collab/SILVERIRISFARMS` README, implementation decisions, Business/Finances/dashboard code and role-aware application layout. **Silver Iris was read-only and unchanged.**
- Adapted ONLY useful business architecture: one protected owner/staff/member system, grouped workspaces, owner Business/Finances overview, inquiries, scheduling, invoices, cash/check deposit reconciliation, expenses, vendors, inventory, reports, tasks, staff permissions, audit events and backup center. Did NOT copy equestrian entities, voice workflows, styling, themes, assets, credentials or data.
- Created `app/BUSINESS-PLATFORM-STRUCTURE.md`, `app/lib/business-navigation.mjs`, `app/lib/business-operations.mjs`, `app/lib/workflow-rules.mjs`, synthetic tests, and a GitHub Actions test workflow.
- These are real committed business-domain foundations but **not yet a deployed, authenticated, database-backed owner dashboard**. Existing static Worker excludes `app/`; no real customer or financial data is collected. A dedicated secure backend, auth/RLS, payment integration, and regulatory review remain required.
- Public site remains Orange Aesthetics' existing visual identity and navigation.

## Staff reservation transaction safety — 2026-11-23
- Server-only `createStaffReservation` now runs `validateBooking` inside the supplied transaction, passing the same query function used for insertion. Rejected policy checks prevent inserts; tests cover execution order.
- This is **not** a deployed staff endpoint. The transaction provider, trusted role/tenant authorization, service-hours validator, and reviewed staging migration remain integration gates. PostgreSQL exclusion constraints, not preflight availability, must be the final concurrent-booking safeguard.


### Booking transaction safety (2026-11-23)
The server-only PostgreSQL transaction runner now applies a transaction-local, parameterized 15-second statement timeout (configurable 1,000–120,000 ms) before executing reservation callbacks. This limits lock-holding from stalled statements. CI verification is required; this does not make booking endpoints production-ready. Staged reservation schema still requires reviewed deployment, tenant authorization, and live PostgreSQL concurrency tests.

### Transaction query failure tracking (2026-11-23)
The server-only PostgreSQL runner now retains rejected query outcomes even after a pending promise settles, preventing a fire-and-forget failed statement from being missed before COMMIT. The transaction must roll back on any observed query failure. This remains an internal adapter; authenticated staff endpoints, migration review, and live concurrency verification are outstanding.

### Transaction safety checkpoint — 2026-11-25
- Confirmed main commits `0091812431bc9c491cfa2d98e85d17de921460fc`, `2cc0c89a6399cbfdd54118c39d8d9407edbb5050`, and `2d644117c9027173c023cb327f018f424e9fb2b6`: drain pending queries, reject failed queries before commit, and set a parameterized transaction-local statement timeout (15 seconds default, configurable 1–120 seconds).
- Regression tests committed; execution not yet verified. Next: verify CI, connect trusted pool and authenticated staff reservation endpoint in staging only. Production activation remains blocked.


### Public website QA — 2026-11-26
W13: Hardened static audit against browser-normalized active URL schemes (d631548); added regression cases (e45e971). Committed to main; CI execution and live deployment not verified. W13 remains open for mobile/browser QA. No production payment or clinical gates changed.


### Mobile and accessibility development — 2026-11-26
W13: Shared CSS mobile navigation, focus and reduced-motion improvements (32c88a2); homepage skip navigation and cache version (bb21bbb, c484e50). Browser QA and deployment verification pending. Extend skip navigation to remaining public pages after verification.


### Appointment form privacy — 2026-11-26
W11/W13: Explicit POST fallback, disabled submit until script initializes, noscript telephone fallback and keyboard skip link committed (8d8d254). Prevents default GET submission of contact details. Browser tests and notification delivery remain unverified; no live activation.


### Appointment backend resource handling — 2026-11-26
W11: Avoid awaiting oversized body cancellation and cancel unused notification response bodies (9ae7831). Source committed; runtime tests and notification delivery not verified. No live configuration changes.


### Private API transport safeguards — 2026-11-26
Development runtime now sets request/header/keep-alive timeouts and maximum header size, with no-store and connection-close on oversized bodies (be6bb72). Source committed; runtime testing pending. Staff scheduling integration remains unfinished. No production activation.


## Engineering checkpoint — 2026-11-26: gated staff appointment HTTP transport
- Added `app/lib/staff-reservation-http.mjs`: private, disabled-by-default POST adapter supporting reservation creation and lifecycle transitions by composing existing transactional services. Strict origin, JSON body size/shape, UUID, staff active status and MFA gates; verifies current staff permissions through trusted server callbacks; returns nonidentifying success/error messages and no-store headers.
- Added `app/tests/staff-reservation-http.test.mjs`: synthetic coverage for disabled state, both mutation types, MFA failures, malformed requests, authorization errors and sanitized server errors.
- GitHub commits: `7c959b0f9ddad2cd025e8b62dd70e84e03bbb4a7`, `f0755f33ad5bbd7f7fa79eeca071111d204a2065`. GitHub Actions run 45898512010 was in progress when checked; no passing result claimed yet. Local clone blocked by container DNS resolution.
- This adapter is **not wired to a public route**, has no production staff OIDC/MFA implementation and cannot handle real appointments. Before enabling: approved staff identity verification with trusted subject-to-staff UUID mapping; deployment security review, tenant isolation, migration/rehearsed rollback, concurrency tests against development Postgres, and monitoring.
- Next: connect authenticated development-only staff read/write API after verified OIDC and active staff membership integration, preserving disabled-by-default production gates.

- **Verified CI update (2026-11-26):** GitHub Actions Business foundation tests run [45898512010](https://github.com/lotuseater97-droid/orangeaesthetics.com/actions/runs/45898512010) completed successfully for commit `f0755f33ad5bbd7f7fa79eeca071111d204a2065` (unit job success). This confirms automated repository tests at that commit, not live Postgres integration, production authorization or deployment.

## Independent development priority — 2026-11-26
Owner directs developers to defer all tasks requiring human authorization into a separate approval backlog, without blocking independent implementation. Preserve all activation gates; continue synthetic-data dashboard, reporting, inventory, scheduling, accessibility and automated tests. Implemented nested staff shift overlap detection in `app/lib/staff-operations.mjs` (6f1378c) and added regression coverage; CI not yet verified. Next independent task: improve owner reporting and staff scheduling review without live records or payroll activation.

### Independent owner reporting improvement — 2026-11-26
Owner financial and inventory summary arithmetic now rejects unsafe integer totals instead of silently losing precision (8cb604c). Five synthetic regression tests added (444e4a9). CI verification pending; no production or approval-dependent changes. Next independent work: owner reporting date-range summaries and inventory review.

### Owner reporting date ranges — 2026-11-26
Implemented pure inclusive business-local date range financial summaries in `app/lib/owner-period-report.mjs` (1baff1f), with counts and existing safe-cent arithmetic; five regression tests (513be8a). Trusted data adapter must supply pre-scoped business dates; no UI or production integration yet. CI pending. Next independent task: inventory review and low-stock reporting.

### Independent inventory review — 2026-11-26
Improved existing low-stock and reorder engine: grouped movements for efficient review, reject duplicate movement IDs and invalid calendar dates, protect stock and reorder arithmetic from overflow (22fdf53). Four regression tests added (6a853e2). CI pending; no live inventory or clinical use activated. Next independent task: expense category reporting and dashboard integration with synthetic data.

### Owner expense reporting — 2026-11-26
Added paid expense category summaries by inclusive payment date, with category totals, counts, duplicate rejection and existing safe-cent calculations (593be59); five synthetic tests (e5014b5). Cash-basis reporting deliberately excludes approved but unpaid expenses; trusted adapter must map paid_on and status from authoritative records. CI pending; no live data or activation. Next independent task: integrate reporting modules into synthetic owner dashboard.

### Integrated owner reporting — 2026-11-26
Composed financial, paid expense category and current inventory reports in `app/lib/owner-dashboard-report.mjs` (9760513), with three integration tests (5c6bb20). Pure view model only; trusted adapter and UI integration remain pending. Previous Business foundation run 45899723738 passed at e5014b5; static audit and checkout integration failed at that revision and require diagnosis. New tests pending CI. Next independent work: diagnose failing workflows and build synthetic dashboard interface. No production activation.

### Interactive owner finance interface — 2026-11-26
Connected existing app/prototypes/owner-interactive.html finance view to shared reporting engine via ES module import, with date range controls, cash metrics, category breakdown and current inventory alert count (9c55149). Synthetic records only; serve over local HTTP for module imports. Browser QA pending. CI diagnosis: static audit asset/link and private exclusion steps passed, Worker security test failed; checkout integration failed at application library syntax check before full tests. Job logs not available in job metadata; exact causes remain unresolved. Next independent task: resolve syntax and Worker test failures, then browser QA and purchasing interface integration. No live activation.

### Staff reservation syntax repair — 2026-11-26
Corrected double-escaped regex literal in staff-reservation-http.mjs that prevented module parsing (86d1c10); added content-type regression coverage. CI verification pending. Staff endpoint remains disabled by default. Next: verify full checkout suite and diagnose remaining Worker security failures.

### CI regression repair — 2026-11-26
Checkout run 45900140490 confirmed all application and test modules parse after staff regex repair. Detailed job logs identified owner prototype test incorrectly parsing ES module as classic script. Updated test to use Node module-mode syntax check, preserving other assertions. New CI pending; next verify workflows then continue purchasing controls. No live activation.

### Purchasing controls — 2026-11-26
Verified previous repair at 86aceb3: business foundation run 45900244362, checkout run 45900244285 and static audit run 45900244323 all succeeded. Hardened purchase reconciliation with mandatory requester/approver identity, eligible purchase states, over-receipt detection and safe integer totals (63154b9); four regression tests (1376f1f). New CI pending. Next independent task: connect purchasing evaluation to synthetic owner interface. No payment or production activation.

### Interactive purchasing dashboard — 2026-11-26
Connected synthetic owner purchasing view to evaluatePurchase (718e81d), showing approval queue count, received/invoiced amounts, reconciliation issues and readiness. Added static wiring regression test. Existing demo actions simulate full receipt and matching invoice only; partial receipts, independent invoice entry and browser QA remain pending. No real payments, orders or inventory changes. Next independent task: partial receipt and invoice entry in demo.

### Partial purchasing records — 2026-11-26
Implemented independent multiple receipt and invoice amounts in synthetic owner workspace (6bf36d3), validated positive dollar inputs, and added static regression coverage. Uses browser prompts and in-memory arrays; no actual inventory quantity changes or payment execution. CI and browser verification pending. Next: inline entry forms and transaction history with correction controls.

### Verified handover — 2026-11-26
All completed code is committed. At 86ef5b1, business foundation run 45901018467, checkout integration run 45901018490 and static audit run 45901018541 succeeded; latest work-order static audit 45901028809 succeeded. No additional implementation occurred after partial purchasing. Next: replace browser prompts with inline validated receipt/invoice forms, transaction history and correction records; test and commit. Then continue vendor summaries, staff scheduling, appointment management, membership credits and QR check-in within approved scope. Browser QA and production integrations remain pending. Defer approval-dependent tasks; do not activate live payments, clinical workflows or PHI storage. Each continuation must fetch current repository files and latest commits, implement actual code, test, commit and update both plans. If blocked, attempt recovery and report actual failure rather than assume access is unavailable.

### Inline purchasing entry — 2026-11-26
Committed inline receipt/invoice forms and per-order amount history (6038e38). Synthetic only; correction records, browser QA and CI verification remain pending. Next: append-only correction controls and vendor summaries. No live activation.

### Purchasing corrections — 2026-11-26
Synthetic owner dashboard now records reasoned voids separately from original receipts/invoices, excludes voided entries from reconciliation, and rejects duplicate voids (b902419). Regression coverage committed (5fb1d6d); CI and browser QA pending. Next independent task: vendor-level purchasing summaries. No durable database audit or live payment activation.

### Vendor purchasing summaries — 2026-11-26
Implemented organization/vendor grouped commitments, pending approvals, received/invoiced totals, unreceived amounts and ready-for-review amounts (82026ed, 95d2adf), with regression tests. Synthetic dashboard only. Invoice totals are not unpaid balances; actual AP requires vendor payment records. CI/browser verification pending. Next: vendor payment record design and staff scheduling interface. No production activation.

### Accounts payable projection — 2026-11-26
Implemented read-only vendor invoice balances from scoped settled payment records (0b24fa3), five regression tests (2b65412), and synthetic purchasing dashboard balance view. Demo has no payment records yet; next add simulated settlement entry and staff scheduling. No live payment execution, database migration, or verified CI/browser run.

### Vendor settlement interface — 2026-11-26
Synthetic payment entry, partial settlement, balance validation, payment history and paid-invoice void protection committed (e6456e0). No actual payment execution; payment reversals and persistent records remain unimplemented. Next independent task: staff scheduling workspace. CI/browser verification pending.

### Staff scheduling workspace — 2026-11-26
Added synthetic shift entry, shared time review validation, overlap rejection and scheduled hours totals (22c3580). Explicit UTC prototype, not local business calendar or payroll. Regression assertions committed; CI/browser verification pending. Next: business timezone handling, shift edits/cancellation and calendar filtering. No live staff records.

### Pacific staff scheduling — 2026-11-26
Added America/Los_Angeles wall-clock conversion, UTC storage and local display (8b60ac3, d741cc5). Ambiguous fall-back and nonexistent spring-forward inputs rejected rather than guessed. Regression tests committed; CI/browser QA pending. Next shift editing/cancellation and weekly calendar. Synthetic only.

### Shift editing and cancellation — 2026-11-26
Added Pacific-time shift editing, reason-required cancellation, validation against the proposed schedule and in-memory before/after history (c8e6921). Cancelled shifts excluded from planned hours. Regression assertions committed; CI/browser verification pending. Next weekly calendar filtering and availability. No persistent audit or live staff records.

### Weekly staff calendar — 2026-11-26
Added Monday–Sunday Pacific-date grouping, previous/next week and date navigation, overnight shift display and midnight-exclusive end handling (3f38808, 3a7554a). Four regression tests committed. Synthetic only; CI/browser verification pending. Next monthly calendar and employee availability. Weekly display does not change all-schedule hours totals.

### Monthly staff calendar — 2026-11-26
Monthly grouping, week/month toggle, adjacent-month shading and clamped navigation implemented (f86114b, 6a4233c). Added leap-year and rollover tests; execution and browser QA pending. Next employee availability and time-off requests. Synthetic records only.

### Staff availability — 2026-11-26
Recurring Pacific weekday windows, add/remove controls, existing conflict count and new/edit shift checks committed (ea1349f, eddcb95). Missing rules mean unrestricted; configured staff require full coverage. Four regression tests committed; execution/browser QA pending. Next time-off requests and approval. Synthetic only.

### Staff leave — 2026-11-26
Added sample full-day leave requests, approval/rejection, approval blocked by existing shifts, and new/edit shift leave checks (e07ef33, be57d9b). Four tests committed. Next calendar absence display and staff portal integration. Synthetic only; CI/browser QA pending.

### Calendar absence display — 2026-11-26
Approved leave projected onto weekly/monthly calendar dates with duplicate employee suppression and separate visual labels (e7387ac, a6b11be). Pending/rejected requests excluded. Regression assertion committed; CI/browser QA pending. Next staff self-service integration. Synthetic only.

### Employee self-service — 2026-11-26
Added sample identity switching, individual shift and leave views, and employee leave submission into shared owner approval queue (1f376a4). Same in-memory sandbox, explicitly not authentication or access control. Regression assertion committed; execution/browser QA pending. Next clock-in/out prototype and authenticated adapter integration.

### Staff time clock — 2026-11-26
Added sample append-only clock events, clock in/out, unpaid breaks, transition validation and worked-time history (f885625, 093cdde). Tests committed; execution/browser QA pending. Uses browser time and synthetic in-memory records, not payroll or production timekeeping. Next owner actual-hours review and timesheet submission.

### Owner timekeeping oversight — 2026-11-26
Added employee clock status, all-record scheduled/completed hours and variance, and completed session details (4949546, 8ba7ca6). Open sessions excluded from worked totals. Regression tests committed; execution/browser QA pending. Next pay-period filtering and timesheet submission. Synthetic only; not payroll or attendance determination.

### Staff reporting period — 2026-11-26
Added inclusive Pacific start-date filters and all-record reset for scheduled/completed hours and session detail (a261b61, 6a070df). Current status remains unfiltered. Overnight sessions assigned entirely to start date for operational reporting only, not payroll allocation. Regression test committed; CI/browser QA pending. Next timesheet submission and approval.

### Timesheet submission and review — 2026-11-26
Added employee completed-session snapshots, overlap prevention, owner approval/rejection with reason and final decision protection (e173ad8, 0909fc3). Rejected periods may be resubmitted. Tests committed; execution/browser QA pending. Next snapshot detail, correction workflow and reconciliation of late clock entries. Synthetic only; not payroll-ready.

### Timesheet reconciliation — 2026-11-26
Added expandable submitted session details, reconciliation against current completed clock records, added/missing session counts and variance, and stale approval guard in owner demo (4b3f78d, 9179922). Original snapshot preserved; stale pending records must be rejected and resubmitted. Regression test committed; CI/browser QA pending. Next correction request workflow. Synthetic only.

### Clock correction requests — 2026-11-26
Added employee issue/date/explanation submission, personal status, owner acceptance/rejection with note (7f69fe9, fc07295). Acceptance queues correction only; no hours changed. Tests committed; execution/browser QA pending. Next audited application of corrected events and timesheet reconciliation. Synthetic only.

### Missed punch application — 2026-11-26
Accepted missed-in/out requests can insert a linked corrected event using Pacific local time and mandatory audit note; original events retained, full staff chronology validated, duplicate application rejected (dc46dcf, 64cf246). Existing timesheet reconciliation detects changed completed sessions. Break/other corrections and approved-timesheet amendments remain pending. Tests committed; execution/browser QA pending. Synthetic only.

### Missing break correction — 2026-11-26
Added audited missing unpaid break insertion with two linked events, chronology validation, owner Pacific-time inputs and duplicate application protection (4679c03, 7b8cbdc). Existing break replacement/removal and approved-timesheet amendments remain pending. Tests committed; execution/browser QA pending. Synthetic only.

### Existing timestamp correction — 2026-11-26
Added audited replacement of an existing employee clock event with original and replacement snapshots, validated chronology and owner form for accepted other requests (162da6a, 32a236c). Tests committed; execution/browser QA pending. Next approved timesheet amendments and break removal. Synthetic only.

### Erroneous break removal — 2026-11-26
Added removal of completed break pairs from effective clock history with original pair retained in correction audit, required note, request date and chronology checks, and owner controls (363de27, dbaef8e). Tests committed; execution/browser QA pending. Next approved timesheet amendments. Synthetic only.

### Approved timesheet amendments — 2026-11-26
Added versioned amendment proposals for stale approved timesheets, mandatory reason, duplicate prevention, original snapshot preservation and effective approved version selection (7e60ced, 447083f). Pending amendments do not supersede approvals. Tests committed; execution/browser QA pending. Next approved-hours export with reconciliation safeguards. Synthetic only.

### Approved hours export — 2026-11-26
Added operational CSV download of effective approved timesheets with date validation, partial-period, pending-review and stale-snapshot guards (9fac318, 2de8dff). Does not establish completeness of all employee hours or calculate payroll. Tests committed; execution/browser QA pending. Next completeness checks and historical pay rates.

### Approved hours export completeness — 2026-11-26
Export now checks every employee represented in clock history for uncovered completed sessions, duplicate approved session coverage and open clocks (e391402). Open clocks block export conservatively even outside the selected period. Cannot detect unrecorded work. Regression tests committed; execution/browser QA pending. Next historical pay-rate configuration.

### Employee hourly rate history — 2026-11-26
Added sample effective-dated hourly compensation records in integer cents, mandatory reason, duplicate-date prevention and historical lookup, plus owner form (062b9eb, 487fe29). No real pay rates entered. Tests committed; execution/browser QA pending. Next base labor cost estimates, with overnight/rate-boundary and overtime limitations explicit.

### Base labor cost estimates — 2026-11-26
Added scheduled and completed actual base wage estimates, historical rate lookup, variance and unresolved rate guards, with owner reporting period integration (1b381e2, e2d2ad7). Excludes overtime, premiums, taxes and benefits; rate changes spanning a session require review. Tests committed; execution/browser QA pending. Next aggregate reporting and payroll rules validation.

### Business labor expense totals — 2026-11-26
Added business-level scheduled and actual base wage totals, variance, known subtotals and missing employee rate indicators; duplicate employee rows rejected (998f1bc, 8eb0887). Tests committed; execution/browser QA pending. Next labor expense CSV and period presets. Synthetic base wage estimates only.

### Labor expense CSV — 2026-11-26
Added employee and business base wage expense CSV, reporting period, incomplete indicators and known subtotals, plus owner download (a7ae3c7, 6e57450). Not payroll; missing costs remain blank. Tests committed; execution/browser QA pending. Next reporting presets and verification backlog.

### Financial reporting presets — 2026-11-26
Pacific week/month/quarter/year presets implemented (812c8f4), integrated with hours and labor cost reporting and existing labor CSV period (8047322). Calendar boundary regression tests committed. Execution/browser QA pending; prioritize verification backlog before further payroll features.

### CI coverage repair — 2026-11-26
Verified business foundation run 45935352742 passed 288/288, checkout 45935352847 and static audit 45935361608 passed. Logs revealed fixed test allowlist omitted recent modules. Changed workflow to app/tests/*.test.mjs and prototype path triggers (d91c8ea). Expanded run not yet verified. Next inspect failures and repair before payroll expansion.

### Expanded CI dependency repair — 2026-11-26
Run 45935444449: 670 tests, 660 passed, 9 failed, 1 skipped. Authentication module and seven startup rejection failures indicate missing dependencies. Added npm install --prefix app --ignore-scripts and package/server change triggers (4b3fe20). No lockfile currently present; reproducible lockfile and rerun verification pending. No security checks weakened.

### Expanded CI verified — 2026-11-26
GitHub Actions run 45935535061 at 4b3fe20: 671 tests, 670 passed, zero failures, one explicit opt-in Neon rollback test skipped. Dependency repair resolved all nine failures. Static audit 45935548137 passed. Browser interaction QA, dependency lockfile and live integration remain pending.

## Owner-approved reception QR scanner approach — 2026-12-08

Use a manufacturer-independent, hands-free USB 2D presentation scanner connected to the existing Windows front-desk computer. A Tera 9000-class USB-HID keyboard scanner with US keyboard layout and Enter/carriage-return suffix is the initial affordable hardware candidate; commercial Zebra DS9308-class equipment is an alternative. No hardware purchased or tested by this documentation decision. Preserve browser camera and manual entry fallback. Require the selected hardware to read the existing opaque QR payload accurately from phone screens (including "_" and "-"), not just printed 1D codes.

Initial deployment target: attended, dedicated staff check-in screen with clearly labeled, focused scan field, valid bounded token plus Enter submission, no arbitrary barcode navigation, no global keyboard interception, no scan into unrelated applications. Reject malformed, expired, replayed and foreign credentials; use existing protected staff authorization and atomic arrival recording. Clear the input and restore safe focus after results; distinguish hardware decode beep from successful server-verified arrival. Provide an obvious success/retry/assistance state without disclosing private patient details to people in the waiting room. Record arrival only, not verified clinical identity, eligibility, treatment authorization or IV-credit redemption.

A shared desktop only receives keyboard scans when the intended field has focus. Do not promise background scanning from a hidden tab or when another app is active. If unattended check-in is needed, use a separate locked-down patient-facing station (existing spare desktop or inexpensive mini-PC and display) with a restricted revocable station identity and server-enforced arrival-only API, no staff dashboard or patient directory, no real medical information, minimal generic status, automatic clearing and abuse controls. Require separate review of station authentication and appointment matching before implementing this mode; no public unauthenticated scanner endpoint. Appointment-specific or wallet/guest codes remain later separately authorized flows, with short-lived or independently revocable proof rather than indefinite bearer credentials.

Acceptance for next scanner integration slice: actual browser keyboard-wedge simulation of valid payload + Enter, malformed/unrelated scans, input focus and clearing, repeat scans, expired credentials, navigation/focus isolation and staff permission denials; retain existing camera and manual flows. Physical scanner tests on actual Windows/Android/iPhone screens and attended workflow review are necessary before real patient operation. Local synthetic records only; no external services, clinical/payment activation or deployment. Reconcile E06/E07 and appointment acceptance within existing registry before canonical dispatch. No canonical task status or machine pins changed.

## Owner-approved focus-independent desktop scanner — 2026-12-08

USB-COM/virtual serial replaces keyboard-wedge mode as the preferred attended Windows reception setup. An Orange Aesthetics Check-In tray companion reads only an explicitly selected scanner/device identity, independent of browser focus. No keyboard hooks, input injection or Practice Fusion access. Retain camera/manual/attended keyboard fallback. Configure and verify actual scanner serial mode and framing on purchased hardware. Restricted, expiring, revocable station credential separate from staff/member login; generic response and distinct station audit in the existing atomic arrival transaction. Staff check-in view displays same-organization station arrivals. No patient identifiers in companion UI or logs, offline queue, silent retry after ambiguous response, treatment authorization, entitlement or credit consumption. Secure current-user credential storage; explicit optional launch at Windows sign-in; accessible pause/exit. Reconnect only selected device; reject unrelated/oversized frames and clear incomplete data. The current development slice is disposable loopback only, not production provisioning. Actual physical device and Windows acceptance, HTTPS production API/provisioning, signed release, operational authorization, privacy and patient identity/appointment validation remain gates. No live account or deployment. Reconcile existing E06/E07 and scheduling tasks before canonical dispatch.

## Owner decision: callback-only launch — 2026-12-08

Supersedes any earlier customer-facing date/time selection or self-scheduling instruction. At initial launch, both public visitors and registered customers request a service and supply the necessary callback contact; the clinic manager reviews the request and staff call the customer to discuss availability. No patient-facing slots, calendar, provider selection, date/time requests, capacity holds, or booking confirmation; no payment or entitlement implied. Preserve internal scheduling/reservation code and its database conflict protections for staff use after a call and eventual separately owner-approved self-service activation. Customer time-selection API and UI disabled by default; explicit disposable test constructor opt-in retains existing scheduling regression tests, not a deployment toggle. Public contact-only form remains existing gated notification path; member demo creates a separate SQL service-interest callback request and event audit, with sample reserved-range phone only, owner/manager queue, contacted/closed states, own history, no appointment row or resource reservation, no automated calls or marketing consent. Callback-to-internal-appointment handoff is a later staff-only integration; no patient scheduling. Future actual service-specific catalog mapping, approved secure contact capture/manager notification, retention, live clinical/identity and owner release remain gated. No production changes/deployment; preserve canonical task identities and reconcile affected scheduling/appointment work orders before dispatch.

## Public request conversion — 2026-12-08

Keep the launch model callback-only for every visitor. Use consistent Request Service navigation and category-prefilled links from treatment and pricing pages. Public guests and authenticated members feed a single owner/manager callback queue; distinguish unverified guest contact records from registered accounts, paid retail customers, clinical records and marketing permissions. The disposable preview now demonstrates the actual public form -> shared callback queue -> contacted/closed lifecycle using invented details only. Staff-booked appointments remain available for registered demo members; guest appointment conversion and live secure intake/notification transport remain explicit next steps. Do not create accounts automatically or enable public time selection. Scheduling writes use a clinic-scoped transactional serialization lock plus existing exclusion constraints; concurrent conflicting reservations must return a conflict without partially committing. No real submission, hosting/deployment, consent or clinical approval.


## Staff scheduling for public guests — 2026-12-08

Implemented the disposable guest callback-to-appointment path on the existing staff-only scheduling surface. A verified manager/owner must mark the request contacted, select an available sample provider/room and affirm that the guest agreed to the time. One appointment per guest callback; transactional reservation, callback closure and audit; guest rows visible in the staff schedule. Guest administrative contact is not a verified identity or a member account; no automatic account matching, marketing consent, payment, or customer time selection. Actual PostgreSQL and desktop/mobile browser regression cases added; CI pending. No production changes. Next: verify this checkpoint, then internal notification/arrival dashboard integration. Communications/automated receptionist module remains deferred until the core system is finished.


## Manager callback indicators and automatic reception arrival refresh — 2026-12-08

Added a protected owner/manager aggregate endpoint and visible active callback counts across the staff workspace; a direct link opens the current queue. Foreground read-only polling uses a five-second interval, pauses when hidden or busy, cancels on sign-out, marks unavailable data explicitly, and does not replace booking forms or submit mutations. The staff check-in view updates only arrival history tables, preserving scanner/manual input and camera state. Existing station-only authorization and arrival-only meaning are unchanged. Added disposable API authorization/count lifecycle and desktop/mobile tests for new callback visibility and station arrival refresh with focused input retained. Fixed the replay-migration constraint on guest scheduling; new CI results pending. No email/SMS transport, live customer collection, production deployment, or online booking. Next priority: explicit staff-reviewed QR-to-confirmed-appointment matching and daily reception workflow, followed by membership/IV credit integration. The future telephone receptionist remains deferred.


## Daily reception and confirmed appointment arrivals — 2026-12-08

Implemented a manager/owner current Pacific-day reception view with confirmed appointment, recorded arrival and unlinked QR scan summaries. Explicit staff review links an unused same-day scan only to a confirmed reservation belonging to that exact registered member; multiple candidates require manual selection. Public guests use staff-confirmed manual arrival, not member credentials or automatic signup. Same-org/member foreign keys, one arrival per appointment, one use per scan, schedule transaction serialization and replay checks preserve durable administrative evidence separate from appointment status. No matching by name, clinical identity/eligibility/treatment clearance, payments or IV redemption. No production changes. Added disposable PostgreSQL and desktop/mobile end-to-end callback-to-arrival tests; new CI pending. Daily review forms use manual refresh to avoid losing staff selections; existing scanner list and callback counts continue foreground auto-refresh. Next verify regressions then prioritize membership/credit and test checkout integration, with approved notification transport and live rollout gated.


## Owner membership administration — 2026-12-08

Added owner-only MFA-protected read-only membership review using the existing disposable subscription/grant/redemption tables. Distinguishes free account plan interest, draft cart membership, verified current sample subscription, current-period sample credits and retained unused paid credits; exposes payment-review flags and historical grants including proposed expiry without forfeiture. Reuses existing membership projection, no alternate ledger, real customer data, external payment or credit writes. Added API authorization, reconciliation and actual desktop/mobile owner review cases. Earlier reception database/business/checkout regressions verified; latest browser and membership review CI pending. Next: verify browser and membership checkpoint, integrate existing verified-event/test-payment reconciliation into the account checkout and atomic paid-period credit grant lifecycle, keeping legal expiry and clinical redemption gated.


## Disposable membership payment, credit ledger and one-time checkout — 2026-12-08

Resolved the previous invalid Git tree write by using supported sequential file updates on the development branch. Starting checkpoint b2b4605 had five successful regression workflows. Implemented opt-in disposable own-account membership checkout against the existing cart, server-calculated plan price and credit quantity, signed fixture invoice reconciliation, one transaction for subscription activation/paid grant/event record, idempotent same-invoice deliveries, same-plan renewal and retention of earlier grants. Business foundation run 48186914656 at 4534ccb passed, including mandatory disposable PostgreSQL integration.

Implemented serialized FIFO consumption by original issuance time, a separate synthetic clinician-only proof for a unique encounter, administrative test consumption, owner-only idempotent reversal with retained audit events, signed full synthetic refund handling, preserved grants and historical consumption, and no paid-event reactivation of refunded grants. Historical-period refunds do not suspend a separately paid current period; current-period refund requires review and disables eligibility. Mini Plenish is the only test redemption SKU until the full qualifying-drip policy is resolved. Business foundation run 48187186281 at 4b0ad09 passed (mandatory disposable PostgreSQL integration); checkout integration and static audit also passed at that checkpoint.

One-time disposable checkout now uses own-account cart revision, reference catalog snapshots and verified current paid membership for 15/20/25 percent discounts. Membership charges stay separate; test-only discount eligibility includes reference retail and an explicit list of standard IV services, while NAD+ and Plaquex discount eligibility remains unapproved. Reuses the existing signed checkout-session event classifier; binds payment to stored session identity/amount/currency, deduplicates event delivery, never grants treatment or fulfillment authority, and clears only the original unchanged cart. Added all-tier, mixed-cart rejection, one-time payment, cross-order replay and post-refund discount tests at 5d13372; latest CI still requires confirmation. No actual Stripe sandbox merchant API calls, hosted session, recurring subscription transport, production payments, real customer data, expiry enforcement or customer self-scheduling. No live tax, stock, shipping, one-time refunds or portal payment UI. Development only; no production or main branch activation.

Next: confirm latest CI and fix actual failures only; expose an explicitly labeled disposable member checkout UI and owner order/payment/credit audit views using these existing services; integrate actual Stripe test-mode hosted one-time and recurring adapters when available without bypassing approved catalog/clinical gates. Preserve full refund review, add partial/one-time refunds and subscription cancellation/renewal failure handling, then complete fulfillment and business reporting. Do not mark canonical tasks complete or deploy until their actual acceptance criteria are satisfied.


## Account checkout and commerce review — 2026-12-08

Starting checkpoint 5327ed5: all five previous regression workflows succeeded at 5d13372 (business foundation 48187427131, checkout integration 48187427103, static audit 48187427175, public browser 48187427086, synthetic portal 48187427052). No reception/callback/schedule/arrival rebuild.

The local member cart now supports an explicit two-stage payment journey: prepare and confirm an independent simulated membership invoice, preserve the one-time lines, calculate the verified tier discount, and separately confirm a one-time quote. Only own-account saved quote identity and amount can be confirmed; generated fixture signature stays server-side. No card collection or external merchant calls. Pending quotes can be resumed in order history; stale/expired quotes are not debts. Owner-only Orders & payments summarizes simulated gross/refund/net/open quotes, order details, event deliveries, and IV redemption/reversal audit, alongside existing Membership administration. The explicit simulation constructor gate defaults off and the local member-demo process enables it only with OA_DEMO_CHECKOUT_SIMULATION=1 (generated fixture secret, disposable PostgreSQL, loopback). Business foundation 48188609484 at 9db9449 passed. Desktop/mobile Chromium workflow 48188689060 at 90cd971 passed, including the new mixed-cart and owner commerce cases; static 48188689062 and public browser 48188689054 also passed.

Subsequent implementation: signed incremental membership and one-time refund events are recorded individually, deduplicated by refund/event identity, bounded by the paid total and integrated into owner/member accounting. Partial membership refunds hold the affected paid grant for review without forfeiture or proportional credit deletion; matching current period eligibility is held, full cumulative refund marks the grant refunded. Historical paid records remain. Separate signed invoice failure evidence marks a lapsed renewal past_due without issuing credits; verified recovery can activate a new period, and stale failure cannot downgrade a settled period. Own-account cancellation records the effective date, cancels pending renewal quotes and blocks new renewal, while preserving the already paid period and retained IV history. Member cancellation UI and owner failure/cancellation evidence added. New PostgreSQL tests and mobile/desktop cancellation regression committed. Refund/lifecycle CI must still be confirmed.

The existing Stripe test session transport now additionally has a separately constrained monthly membership subscription adapter, server-owned catalog amounts, generic monthly membership product name, approved HTTPS origin, stable order idempotency, test-only key and hosted session validation. Mocked transport tests added; no actual Stripe merchant API call, subscription/session binding or production webhook handling for recurring invoice/refund/cancellation performed. Existing nonclinical one-time approved-catalog transport remains restricted. Do not weaken clinical/payment boundaries to enable clinical services; provider-side correlation, merchant/legal approval, test credentials, final eligible catalog, taxes, shipping, inventory and fulfillment remain outstanding. Current synthetic refund events use fixture-specific correlation, not a claim of actual Stripe event schema compatibility.

No production billing, actual customer data, automatic credit expiry, customer self-scheduling or clinical authorization enabled. No main branch deployment. Next: verify latest CI (including refund/lifecycle integration and browser cancellation) and correct failures only. Finish owner order detail/refund review and verified payment/fulfillment workflow where needed, then implement credential-free provider event normalization and persistent test-mode hosted session/recurring invoice correlation using the existing approved adapters without requiring credentials; defer actual merchant acceptance to authorized sandbox. Maintain separate clinical authorization. Next business priorities after revenue path: inventory/fulfillment, operational revenue and outstanding invoice reconciliation, employee time/payroll reporting. No canonical task acceptance advanced without verification.


### Verified checkout/refund evidence (same development pass)

Business foundation run 48188998606 at f8330fed passed both business policy and mandatory disposable PostgreSQL integration, including the new incremental partial/full refund and owner totals cases. Checkout integration run 48189085201 at 5bf84e4 passed all application tests, parsing and mandatory disposable PostgreSQL integration including the constrained recurring test-session adapter mocks; hosted Neon integration was skipped. No actual Stripe or hosted database credentials used. Failed-renewal/cancellation verification at cb4076d and subsequent final code checkpoint 0ca307d remains pending; browser cancellation cases are at 54ad9c3. Verify the final code's workflows before marking lifecycle acceptance complete.


## Provider-bound membership, owner commerce, stock and financial posting — 2026-12-08 (evening development)

Starting checkpoint 95464b2. Prior pending workflows 48189457272, 48189457127 and 48189542071 completed successfully, including failed renewal recovery and member cancellation. No reception/callback/scheduling/arrival rebuild.

Implemented a server-only, disposable PostgreSQL Stripe membership contract with persistent reserved checkout/session/subscription/invoice and billing-period identity, pinned 2024-10-28.acacia contract, stable test adapter idempotency, raw signature verification, exact fixed-price single subscription invoice validation, duplicate event and period protection, atomic activation and grant posting on paid invoice only, renewal failure/recovery, and provider-deletion cancellation evidence. Provider-bound pending orders cannot be settled or refunded by the local simulator; local cancellation cannot mutate provider-managed subscriptions. New recurring provider rows do not require a customer cart. Mocked transport + signed test-event integration passed business foundation 48212471877 and checkout 48212471818 at ad21fd9 after correcting the SQL quoting syntax and timestamp assertion. Real Stripe test credentials, actual webhook/hosted session acceptance, provider-initiated cancellation/refund transport, provider refund/dispute normalization, delayed/prorated/complex invoice review and the existing restricted nonclinical one-time hosted checkout binding remain unfinished. No actual merchant call.

MFA owner now reviews exact refundable balance, amount and reason before recording a simulated incremental refund. Uses existing refund reconciliation transaction with idempotent request evidence, stale-balance check and retained owner audit. Passed business foundation 48212471877 at ad21fd9. Owner/order history shows refund details.

Added opt-in stock-managed disposable checkout via existing organization inventory items/movements, SKU-level locks, stock reservations, exact pending quote expiry, payment-time revalidation, idempotent receiving and owner/manager skincare handoff. Paid reservations survive quote expiry; full refund releases unfulfilled stock, partial refund holds it for review, post-handoff refund does not invent a return. Stock availability exposed to own-account cart, receiving/fulfillment/refund controls in owner commerce. Mandatory SQL regression 48212756740 and checkout 48212756734 at 123a1ff succeeded including concurrent last-stock, duplicate handoff, expiry and refund cases. Browser journey 48212826165 failed because navigation between owner and member hash routes did not reload; corrected test session signout/reload at c0b2bde. Latest browser re-run 48213458695 pending confirmation.

New verified payment settlements atomically post linked synthetic business invoices and payment records via existing staged schema, including provider-contract paid periods; full refunds retain original amount and mark linked invoice/payment refunded without making new debt. Owner financial snapshot excludes linked payments from other receipts, separates outstanding/overdue issued balances from open quotes, shows paid expenses and recorded cash before other costs using existing summarizeMoney. Business foundation 48213141714 and checkout 48213141770 at 511da13 passed the new finance tests, including tenant isolation, no double counting, full refund and outstanding balance. Profitability deliberately unavailable until recognized revenue/delivered service, cost of goods, processing fees, payroll and other expenses are reconciled; no simulated cash classified as actual business income.

Added independent simulated paid IV completion rehearsal: existing staff-confirmed same-day arrived IV appointment must match account and assigned synthetic clinician; single invented Basic Hydration base only, separate explicit identity/clinical/single-base review then explicit clinician completion, reuse evaluateIvSelection with isolated synthetic fixture policy. Owner/manager read status, only clinician can record review/completion. Real IV combination policy remains draft/blocked; no live authorization, formulation, treatment or clinical records. No appointment lifecycle rebuild. Other IV SKUs, actual treatment/clinical policy, inventory lots, returns/exchanges, tax/shipping/COGS and earned-revenue policy are unfinished. New API/SQL IV end-to-end test at b5d08cd; final business foundation 48213458964, checkout 48213458810, static 48213458755 and portal browser 48213458695 pending confirmation at documentation write. Local test mode is opt-in, no real records or production changes.

Next verify final regression outcomes and fix actual failures only; verify desktop/mobile stock/refund controls and exercise the new IV staff portal UI if needed. Complete narrowly scoped provider refund/cancellation correlation and nonclinical hosted checkout integration if feasible without credentials, and finish simulated returns/inventory cost and financial reconciliation. Then move directly to highest-value remaining employee timekeeping, California payroll preparation and expense reporting using existing staged business structures. Do not enable production payments, real customer collection, automatic credit expiration, customer self-scheduling or real IV authorization. No canonical acceptance or production deployment advanced.

### Regression confirmation — 2026-12-08 continuation

- Corrected desktop/mobile synthetic portal stock receipt, checkout, skincare handoff and partial refund journey passed in 48213197860 at c0b2bde. This resolves the earlier hash-route browser test failure; no additional application fix was necessary for that failure.
- Final code checkpoint b5d08cd98dcc6bc50fd20d33c18e44c7a00f5da5: business foundation 48213458964 and checkout integration 48213458810 passed, including mandatory disposable PostgreSQL tests and the new clinician-only paid IV completion rehearsal. Static audit 48213458755 passed. Hosted Neon integration was skipped, not verified. Latest synthetic portal browser 48213458695: in_progress; public browser 48213458986: success. The new clinician portal view itself still needs a dedicated browser exercise; the IV API/SQL path is verified.
- Financial posting and outstanding-balance tests passed; recognized revenue, complete cost/profitability, actual provider acceptance, returns and payroll remain incomplete. Continue with the narrowly scoped remaining provider/stock/cost workflow and employee timekeeping/payroll preparation; avoid rebuilding verified reception, payment and fulfillment paths. All production/clinical gates remain closed.


## Retail cost, financial recognition and staff payroll preparation — 2026-12-08 continuation

Starting checkpoint 45cc8fc. Portal regression 48213458695 passed, and documentation-head portal/static/public browser runs 48213738963, 48213738847, 48213738816 passed. Existing reception, callback, scheduling, payment, credit and fulfillment workflows retained.

Provider-bound refund/cancellation/hosted one-time integration: attempted repository update was rejected by the tool before any commit; confirmed original branch head unchanged. No new provider-correlation work was saved, no actual provider network call, and no existing payment gates modified. Continue only through supported permitted operations; defer blocked operations and real sandbox credentials. Prior verified membership session, invoice reconciliation and deletion evidence remain intact.

Skincare: existing receipt and movement ledger now accepts optional unit cost, allocates fulfillment cost from oldest receipt layers (FIFO), retains unknown costs as null, records reviewed physical returns separately from refunds, allows resellable return stock movement only with owner review, does not restock damaged/not-resellable units, bounds return quantities and retains idempotent return allocation history. Resellable returns reverse corresponding FIFO cost; damaged returns retain cost. Owner cart/commerce inventory controls include cost input and physical returns. Business foundation 48225302495 and checkout 48225302462 passed the FIFO, partial return, replay, over-return and subsequent resale tests. Static 48225302519 passed.

Financial reconciliation: delivered retail handoff and simulated IV completion identify delivered line amounts. Known net earned and deferred collections plus unresolved mixed-refund allocations reconcile to net collected. Membership collections remain deferred pending recognition policy. Known net FIFO COGS and delivered margin are partial test subtotals, not profit. Unknown unit costs, returned product refund obligation review, mixed refund attribution, IV costs, fees, taxes, employer taxes/benefits and membership revenue recognition remain unresolved. No actual business income asserted. Existing paid expense balances and receivable reporting retained; no actual expense payment enabled.

Browser run 48225441859 at 17780dd passed desktop/mobile cost receipt, physical return and dedicated independent clinician IV review/completion. Owner cannot authorize; assigned clinician must review separately; only existing single-base synthetic scenario, real draft IV safety policy unchanged.

Staff time: explicit OA_DEMO_STAFF_TIMEKEEPING=1 disposable opt-in; existing clock, corrections, pay-rate and clinic-local-time helpers reused. Server-time own punches, paid rest and explicit off-duty unpaid meal, append-only action evidence and current projection, worker correction request and owner-reviewed insert/replace/remove correction, effective hourly rates, closed Monday-Sunday synthetic workweek submission and owner approval snapshots with meal/rest premium review, stale approval prevention, current-approved CSV gross wage preparation. Standard nonexempt hourly calculation applies 8/12-hour daily, 40-hour weekly and seventh consecutive day in workweek thresholds without pyramiding; paid rest not deducted. General sources https://www.dir.ca.gov/dlse/faq_overtime.htm, https://www.dir.ca.gov/dlse/FAQ_MealPeriods.htm, https://www.dir.ca.gov/dlse/FAQ_RestPeriods.htm. Assumed fixture Pacific calendar workday and Monday-Sunday week; not a final employer classification or approved workweek. DST/cross-midnight, multiple rates, alternative workweeks, bonuses/regular rate, waiver/on-duty meal exceptions and legally appropriate premiums require review, no automatic payroll or withholding. Owner explicitly reviews premium days; no real disbursement. Schema guard expected new explicit local file and was updated, with external DB/provider credential refusal retained. At 960c1ea, business foundation 48225990654 passed 733 application tests plus mandatory disposable PostgreSQL including clock/corrections/approval/stale export; checkout 48225990718 passed. New owner financial labor summary includes only current approved gross preparation and paid expense categories, no duplicate subtraction from cash. Payroll export now locks staff states in deterministic order for consistent approval snapshot. Final code b15a6f6 business foundation 48226123712: success; checkout 48226123629: success; static 48226123578: success. New staff/owner desktop/mobile browser test at e2b2e5d, portal 48226210583: in_progress; static 48226210513: in_progress; public browser 48226210625: in_progress.

Next: verify final CI and correct actual failures only, especially the new staff browser journey. Finish permitted provider correlation if supported; no retry that circumvents a tool restriction and no credential-dependent work. Complete persistent reviewed expense entry/reporting, explicit product-return/refund allocation and known IV cost inputs, membership earned-revenue policy and period accounting; integrate employer/payroll costs only after appropriate review, distinguish unpaid preparation and paid expenses. Add remaining actual payroll export acceptance, role-specific policies, paid rest/meal exception handling, payroll classifications and supported corrections as appropriate; retain all snapshots. Profitability is intentionally incomplete until all revenue/cost/fee inputs reconcile. All production payments, real customer/staff data, automatic credit expiry, customer self-scheduling, unapproved clinical use and payroll disbursement remain disabled. No main deployment or canonical acceptance advancement.


## Persistent expenses, reviewed recognition and payroll browser correction — continuation 2026-12-08

Starting checkpoint 97c07a2. Prior business foundation 48226308649, static 48226308805 and public browser 48226308826 passed. Staff browser 48226210583 and 48226308637 failed at weekly submission. Diagnostic 48226645676 identified HTTP 409; 48227030530 isolated a cross-midnight classification in the retained clock evidence. Corrected stale success feedback during repeated clock writes and changed the browser test to await the actual HTTP response, validate each returned server-time punch against the invented clock before advancing, and assert the full week has 540 worked minutes. No change to the cross-midnight/DST exception safeguard. Correction commit 766e4be; business foundation 48227334949 and static 48227334893 passed. Corrected browser run 48227334895: success.

Persistent owner expenses: OA_DEMO_EXPENSE_OPERATIONS=1 is opt-in with disposable backend/database. Existing public.oa_expenses, oa_vendors, transactional create/transition/idempotency and audit adapters reused. Drafts, submit, approval/rejection/reopening, validated categories, separate explicit already-recorded invented payment date/evidence, retained status/audit, same-organization owner access, duplicate prevention. Dated paid expense category report uses paid_on, not incurred_on; undated paid history is separately identified. Existing owner expenses view now uses the persistent register when enabled; legacy in-memory workspace remains for nonpersistent previews. The standalone older overview still uses the legacy store; consolidated current accounting lives in Orders & payments. Business foundation 48226946143 and checkout 48226946148 passed the persistence/restart, approval/payment, date, concurrency, tenant isolation and financial reconciliation regression. New owner browser journey tests the actual controls, including review of paid-date report.

Reviewed financial attribution: retained line-by-line allocations of an already verified one-time refund, exact total and original net line bounds, optional matching physical return identity/quantity/amount, one link per reviewed physical return. Refund allocation never creates payment or inventory movement. Owner-reviewed net earned membership amount per verified paid period, revision history and explicit evidence; any changed refund total invalidates the current recognition review until refreshed. No automatic recognition, credit expiration or live accounting-policy approval. Reviewed aggregate direct cost for completed synthetic IV only; no clinical details or authorization changes. New owner review controls and accounting queries preserve collected/earned/deferred/unresolved reconciliation. Business foundation 48227442005 passed 733 policy/application tests, 8 additional tests and 26 mandatory disposable integration tests with zero failures in these batches, including new mixed refund attribution and membership refund/review lifecycle; checkout 48227442101 passed. Latest code a8ea989 adds completed-IV cost revision/authorization and classified cost assertions.

Known cumulative cost result deducts known FIFO skincare cost, reviewed completed IV direct costs, approved/paid operating/employer/fee costs, and current approved gross wage preparation once. Inventory purchases, gross payroll payment categories and capital-review items are not deducted again as operating costs. Paid expenses remain cash outflows separately. This is a partial test result, not complete net profit or a production accounting policy: unresolved membership delivery/recognition and refund obligations, missing IV/product costs, unmatched gross payroll, unsubmitted time, actual fee/capital/tax/other-income treatment and period cutoffs remain. Explicitly reviewed recognition and cost evidence must be based on invented records. More detailed refund allocation amendments/multiple returns per SKU and actual expense evidence source matching are unfinished.

Staff payroll: CSV preview now provides local download and browser download acceptance assertion, with date-change invalidation; server still requires current approved snapshots. New expense and payroll UI browser journey in a8ea989. Remaining timekeeping exceptions (cross-midnight/DST workday allocation, alternate schedules, multiple regular rates, wage exceptions) require supported reviewed handling, not removing existing blocks. Production payroll provider and actual disbursement remain disabled.

Latest regression at code checkpoint a8ea9899aa8883708e17c9fbc60b03b589fa21f7: foundation 48227542541 success, checkout 48227542572 success, static 48227542472 success, portal browser 48227542446 in_progress, public browser 48227542548 in_progress. Prior finance browser 48227441950 in_progress. These statuses are as observed at documentation write, not claims of pending tests passing.

Provider correlation: prior repository tool rejection remains a genuine blocker to the attempted update. No attempt to bypass the restriction or actual Stripe call in this continuation; existing subscription reconciliation and simulated payment/refund flows retained. Any remaining provider development must use supported permitted operations; actual hosted/test account credentials, live provider, complex refunds/disputes and nonclinical hosted checkout remain deferred.

Next: verify latest CI and correct actual failures only; finish targeted browser exercise of financial review controls and ensure the existing owner overview reads the same persistent aggregates rather than legacy examples. Complete date-scoped earnings/cost/profit reporting and outstanding reconciliation evidence (especially gross payroll matching, inventory invoices and fees, membership recognition policy, refund attribution corrections). Complete safe timekeeping exception review and revalidation before CSV export; no real payroll disbursement. Continue remaining supported credential-independent provider work only if the tooling permits. Keep production payments, real customer/staff data, unapproved clinical use, automatic credit expiration and customer self-scheduling disabled. No production deployment or canonical acceptance advancement.


## Persistent owner overview, dated financial movements and retained corrections — continuation 2026-12-08 Pacific

Starting checkpoint 09462374508622f1c6e3e0d69ed63398aa43e0d3. Expanded portal browser 48227542446 passed. Preserved verified reception, membership, checkout, inventory, expense, staff and IV workflows. No broad discretionary audit or canonical acceptance advancement.

Persistent local owner Overview now derives counts and financial figures from the disposable SQL database, including appointment and callback status, tasks, available stock/reorder threshold, expense reviews, accounts, active verified memberships and paid IV fulfillment pending. Existing cumulative commerce reconciliation is reused when enabled. No fabricated example totals in this persistent overview; nonpersistent previews retain their existing synthetic store. Other legacy owner record screens may still have example data and are not represented as fully reconciled persistent modules.

Financial reports now support daily, Monday-Sunday weekly, monthly, calendar quarterly, annual and custom inclusive Pacific calendar ranges. Future/invalid dates are rejected; current periods are clipped through the server's current Pacific day/instant. Custom ranges are bounded to ten years. Existing settlement posting, refund, delivery, membership review, IV cost review and FIFO cost/return evidence is used to compute opening and closing cumulative recognition and the difference in the requested period. Later refunds and review corrections produce dated adjustments rather than silently rewriting past cash or recognition. Dated paid expense evidence is grouped by payment date, approved/paid expenses by incurred date under current evidence, current valid approved wage preparation by approval date (not daily earned wage allocation). Exclude inventory purchases and gross-payroll payment records from duplicate profit deductions. Other succeeded receipt record dates are explicitly separate from commerce evidence; unlinked settlements, undated paid expense evidence and other refunded payment records without refund dates are separately disclosed. Receivables are current snapshots, not historical balances. Known earnings minus known product/IV costs, reviewed wage preparation and classified operating/employer/fee expenses is only a partial cumulative or period result, not approved full profit, tax accounting or a locked financial close.

Implemented retained versioned refund allocation corrections: new review requires expected latest review identity, exact original verified refund total, line bounds, matching return checks, and review note. History remains immutable; current queries use only latest revision, and period queries choose latest revision at each historical evidence boundary. No duplicate refund, payment, treatment or stock mutation. Owner UI presents current review, latest 20 history records and correction controls. Membership and IV cost revision controls retained. Payroll download now re-fetches server-current approved export; changed or stale approval blocks cached file download, and changed CSV must be prepared/reviewed again. Existing cross-midnight, DST, multiple-rate and other exceptional-workweek restrictions remain; no new employer/legal exception policy assumed.

Implementation checkpoints: b0af058 (persistent report service), 6a2d9e8 (overview UI and date regressions), 45e87cf (corrected extra UI closing brace that caused initial machine syntax failures), 6587f0b (versioned allocation and export revalidation), bd6c7a2 (expanded browser coverage for financial review/correction, membership, IV direct cost and export revalidation). Corrected foundation 48241276165 passed 735 application/policy tests, 8 additional tests and 27 mandatory disposable integration tests, zero failures in those batches. Includes midnight settlement, next-day delivery, subsequent full refund and stock return, all date presets, owner authorization, date-based expenses and stale payroll exclusion. Corrected portal 48241276227 passed desktop/mobile period reports. Revised foundation 48241422471 and checkout 48241422191 passed; static 48241422443 passed. These verify current accounting correction/reconciliation behavior at code checkpoint 6587f0b.

Observed workflow status at documentation write: starting browser 48227542446 success; corrected foundation 48241276165 success, static 48241278055 success, public 48241276200 success, portal 48241276227 success; revision foundation 48241422471 success, checkout 48241422191 success, static 48241422443 success, public 48241422268 success, portal 48241422368 success; latest expanded browser-only checkpoint bd6c7a2: public 48241595516 in_progress, portal 48241595497 in_progress, static 48241595485 in_progress. Pending runs are not evidence of success.

Remaining priorities: verify latest expanded portal browser and fix actual failures only. Connect remaining persistent owner records, invoice/receipt reconciliation and operational task/inventory workspaces to the same database so owners cannot confuse legacy sample lists with actual disposable totals. Finish expense/merchant fee and inventory purchase matching, reviewed payroll cost matching, unknown direct costs, accounting-period close and approved membership recognition policy; ensure incomplete costs never represented as final profit. Finish only supported timekeeping exceptions with reviewed evidence and revalidated exports; do not disable cross-midnight/DST safeguards merely to pass payroll. Previous provider tooling rejection remains unresolved; no bypass or credential-dependent payment attempt. Continue permitted credential-independent work if available. Then prioritize remaining operational work from current scope, guest retail paid fulfillment/verified order linkage and approved privacy/consent workflow where feasible, before production database and deployment readiness. Keep production payments, payroll disbursement, real customer/employee records, automatic credit expiration, customer self-scheduling and unapproved clinical treatment disabled. No actual production deployment or canonical task promotion.


## Persistent business registers, supplier matching and retained payroll expense review — continuation 2026-12-08 Pacific

Starting checkpoint 1e7113d596bb586962b8c966287f81fbc45f6719. Expanded financial review browser 48241595497 failed because its role locator required a hidden control within a closed disclosure. Stable record identifiers introduced at 23acae9. Follow-up 48253561046 exposed stale success feedback during repeated refund review saves; corrected at 62082ba and verified actual HTTP response in browser test. Corrected portal 48253934001 passed, including retained refund attribution, membership recognition, completed IV cost review and payroll export revalidation. No original payment or clinical authorization rule altered.

Persistent registers at a0aede4/9a351df: primary disposable organization now reads SQL appointments, assigned tasks, stock movements/reservations, invoices and payment receipts. Role and assignment checks enforced; no-database preview and other-organization example store remain separate. Owner/manager can create invented Demo-prefixed tasks, assign fixture staff and change status; assigned clinician may update eligible own task. Durable request/action evidence prevents duplicate/stale writes. Owner inventory shows on-hand/reserved/available stock and reuses receipt/cost controls where enabled. Owner-only payment receipts distinguish linked settlement/refund history, including partial refunds. Commerce-linked invoices cannot be manually settled or voided. Nonlinked invoice drafts use existing server-priced creation adapter; reviewed issue/void of unpaid invoices, partial/full already-received invented receipts, current-balance validation and reconciliation adapter are implemented. Fixed $50 administrative line is only a fictional test price, not a clinical bill, approved actual price, public catalog or automatic customer billing. No payment transport or deposit processing. Outstanding balances and other recorded receipt cash enter existing reports; non-commerce receipts not automatically earned revenue.

Supplier evidence: one approved/paid skincare_inventory expense can match one or more known-cost stock receipts totaling its exact value. Each receipt/expense matched once; transaction locks, identity and owner evidence retained. No second stock movement/cost deduction, supplier purchase order, shipment or actual payment. Current matched/unmatched expense and receipt costs and unknown unit counts appear in owner inventory and financial reports, not historical valuation/closed-period accounting. Unknown costs, supplier matching amendments and IV inventory invoice matching unfinished.

Foundation 48254110691 passed 735 application/policy tests, 8 additional tests and 28 mandatory disposable integration tests. Checkout 48254110713 and desktop/mobile portal 48254110673 passed. All five supplier-coverage checkpoint 12b7169 workflows passed: foundation 48254367380, checkout 48254367135, static 48254367315, portal 48254367144, public browser 48254367156. Verified empty persistent lists, task permissions, outstanding invoice partial receipts, replay and overpayment denial, persistence/restart and exact supplier linkage without duplicate cost.

Staff payroll 375842e/1526a00: shared whole-week export preparation and exact approved/paid gross payroll expense matching. Approval digest includes sheet identities, time/payroll digests, premium decisions and gross cents. Download rechecks digest and CSV. Owner can reopen unchanged current approved premium review retaining original snapshot and requiring new approval; changed clock/rate still needs existing resubmission. Current whole-week gross preparation must exactly match expense; no expense attributed to another week. Corrected match revisions retained. Stale approval invalidates match; reapproval and fresh match required. No disbursement or second wage deduction. Current match coverage distinguished from actual cash and earned wage preparation. Cross-midnight, DST, multiple rates and other exceptional policy cases still blocked. Matching supports one exact whole-week expense, not split disbursements or tax/benefit allocation.

At 1526a00, foundation 48254799692 passed 735 application/policy tests, 8 additional tests and 29 mandatory disposable integration tests. Checkout 48254799634 and static 48254799758 passed. New integration verified exact amount, role, replay, retained correction, export blocking pending review, approval digest change, stale and corrected match, and no duplicate cost. 6e60a8f adds mobile browser expense approval, matching, retained premium correction and rematch. Observed statuses at documentation write: {"48254799659":"success","48254799652":"success","48254890459":"in_progress","48254890457":"success","48254890377":"success"}. Pending runs are not verified successes.

Next: verify expanded mobile payroll browser 48254890459 and correct actual failures only. Prioritize paid synthetic guest skincare order, inventory reservation, fulfillment, refund and receipt/customer linkage using the original verified checkout/inventory/invoice evidence; no forced guest account, separate stock counts, email-only identity linkage, real marketing or actual payments. Preserve draft-only guest capture until independently tested. Complete outstanding procurement/reorder, supplier and IV cost/fee reconciliation, accounting corrections and supported timekeeping exceptions, with incomplete profit clearly marked. Persistent expense writes remain opt-in; legacy audit and remaining preview data still require explicit consolidation. Earlier Stripe repository tool rejection remains unresolved; no bypass or actual provider call attempted. Defer credentials, production database integration and real records, disbursement, automatic credit expiry, self-scheduling and clinical/production activation. No canonical promotion or live deployment.


## Shared guest commerce continuation — 2026-12-09 Pacific

Starting checkpoint 817643712c1ca3739bd1876846b9690120018169. Expanded payroll browser 48254890459 completed successfully; no payroll changes required. Added candidate guest ownership to original disposable purchase and commerce invoice link tables, explicit stock-enabled synthetic guest reservation and signed simulation confirmation, unverified draft-to-order-to-invoice history, and an optional guest browser checkout mode. Existing draft-only mode remains default. No member account is created, no unverified email is merged, no marketing delivery, and no live charge or clinical authority. Existing refund, return, stock and recognition ledgers remain authoritative. The new mandatory disposable integration test covers guest idempotency, shared stock, wrong proof and amount rejection, restart, invoice/payment uniqueness, fulfillment, return/refund, member isolation and suppression. New implementation is a candidate pending actual CI; do not mark it verified until results are inspected. Browser paid-flow evidence, verified identity linking, SMS preference/retention policy, procurement/reorder, further costs and payroll exceptions remain open. All prior production and tooling gates preserved.


## Guest retail recovery and order-history access — continuation 2026-12-09 Pacific

Starting checkpoint b9764510bbe34f019eaf10ac7e9fad5e875ae401: verified foundation 48261500499 (735 application/policy passed, one skipped, eight additional and 30 mandatory disposable integration passed; no failures), checkout 48261500536 (hosted Neon skipped), portal 48261500445, public browser 48261500466 and static 48261500786 succeeded. Shared guest commerce database lifecycle verified. At 8ea81d6, introduced explicit private guest order recovery code (order id and 256-bit random proof, hashed at rest by existing purchase ledger), POST only, no URL or browser storage, same-origin only, bounded proof attempts, scoped non-PII order status, refunds, invoice and fulfillment. Paid browser scenarios exercise desktop and mobile reserve, separate browser-context recovery, signed simulated payment, owner handoff, refund, reviewed physical return and recovered history; do not retain screenshots containing recovery codes. Recovery foundation 48262114827, checkout 48262114766 (hosted test skipped) and static 48262114775 passed; portal 48262115130 and public 48262114794 in progress at write. Pending status is not verified success.

New candidate adds explicit authenticated demo-account and private order-code history linkage. One retained link per paid/refunded guest order; replay safe, competing account denied, original guest order ownership, invoice contact, settlement, stock and marketing preferences unchanged. Member receipt and order history may read only the specifically claimed order, invoice and payment; no appointment/clinical/customer-wide access or duplicate receipt. No email verification or identity merge is claimed: real identity proof and approved contact/marketing consent workflows remain unavailable. Added regression assertions for authenticated claim, wrong code, consent, second account denial, restart, history isolation and retained suppression. New linkage requires CI verification, including UI coverage. No account or payment credentials required for the guest purchase itself.

Next: verify paid browser journey and linkage tests, correct actual failures. Add safe browser account-link coverage if not already verified. Continue persistent supplier purchasing, partial deliveries and reorder controls reusing existing stock receipts and supplier matching, then IV/fee cost and supported timekeeping exceptions. Retain all prior restrictions: no production payments, real customer/employee records, live messaging, actual disbursement, automatic expiration, self-scheduling or unauthorized treatment. Genuine provider tooling/credential restrictions unchanged.


## Persistent supplier purchasing and reorder management — continuation 2026-12-09 Pacific

Recovery checkpoint 8ea81d6: all five workflows passed, including expanded portal 48262115130. Paid desktop and mobile guest browser scenarios reserve stock, recover in a separate context, verify synthetic payment, fulfill, refund, separately return stock, and recover final history. Account history linkage checkpoint fd1b28a: foundation 48262474043, checkout 48262474075 (hosted test skipped), portal 48262473937, public 48262473957 and static 48262474146 succeeded. Authenticated order-code history grant integration verified. A new browser assertion now exercises explicit account linkage on both viewports; pending CI. No email or real identity proof, customer merge, campaign activation or real data collection.

At 9dca18d, added persistent multi-line skincare supplier purchase requests, independent role-authorized approval under the existing $500 manager threshold, recorded order placement, cancellation before any receipt, and owner-reviewed partial SKU deliveries. Each delivery posts to the original retail receipt and inventory movement tables within the same transaction, links to its purchase order, uses the ordered unit cost, and rejects stale quantity, excess delivery, duplicates or cross-route receipt reuse. Existing supplier expense matching additionally rejects incorrect vendor for linked PO receipts. Received and matched quantities/value are displayed without a second payable, cost or payment ledger. Persistent reorder threshold is stored on the existing inventory item, target/pack and revision evidence in disposable policy records; suggestions account for available stock and pending/committed quantities. Owner and manager inventory workspace includes supplier order controls, owner-only receipt and reorder settings. No actual vendor order, payment, stock transfer, clinical use or automatic reorder. Existing action register retains reviewed evidence. Integration candidate covers independent approval, multi-line partial delivery, replay, reconciliation, restart, tenant/role boundaries and no duplicate movements or payments; at write CI 48263126862, 48263126859, 48263126844 in progress. New paid-link browser coverage pending; do not report procurement verified until CI inspected.

Remaining: verify procurement integration and browser regression, add targeted purchase/reorder browser journey and correct actual failures only. Add reviewed remainder cancellation/amendments and supplier invoice/cost exception reconciliation, including IV inventory and processing fees, without double counting. Finish supported payroll exceptions and persistent operational workspaces, followed by permitted Stripe work. No production credentials, actual financial transactions, self-scheduling, automatic credit expiry, messaging or treatment activation. Real identity and email verification remains a distinct external/approved workflow gate.


## Purchase remainder amendments, retained cost reconciliation and ordinary overnight payroll — continuation 2026-12-09 Pacific

Starting checkpoint 346d54d95504e6a40ce5c2a44f69fae56bb9eb0f. All requested regressions succeeded: procurement portal 48263126844, expanded guest history browser 48263404395, static 48263404247 and public browser 48263404193. No repairs were needed for prior functionality.

At 212ce4d, retained reviewed quantity reductions extend existing supplier purchase orders. Original order quantities, unit prices and approvals remain immutable. Owner can reduce only undelivered quantities using expected current and received quantities; multiple SKU reductions are atomic, replay safe, and cannot cancel actual receipts. Zero outstanding quantities close a partially received order as received against its revised commitment, or cancel a completely unreceived order. Inventory, FIFO evidence, expenses and payments are unchanged by reductions. Increased quantities, price changes and vendor changes require a separate independently approved request; no automatic spending or vendor transmission. Reorder suggestions and supplier match completion use effective commitments. Foundation 48263885387, checkout 48263885371 (hosted test skipped), static 48263885611, public 48263885585 and expanded portal 48263885384 passed. Desktop/mobile procurement browser covers actual manager request, independent approval, order placement, partial receipt, owner reorder policy, cancellation of outstanding units and resulting stock/reorder projection.

At bbe6a66 and ab40cb4, added explicit supplier discrepancy preview and reviewed release of incorrect current receipt/expense linkage. Previous evidence remains in the retained business action register; expense, payment and stock facts are untouched, and corrected match requires fresh exact amount/vendor checks. Added revisioned allocation of approved or paid IV inventory expenses to current completed-IV direct cost review IDs, and processing fee expenses to existing verified simulated payment IDs. Current allocations cannot exceed recorded expense; IV allocations across expenses cannot exceed current reviewed cost. Correcting IV cost invalidates stale evidence; reallocation or release requires reviewed new revision, prior history retained. Current cost evidence coverage is included in cumulative and period reports; unused/unallocated inventory is not automatically an expense or loss. Allocations do not change the existing profit or cash formula. Fee evidence attribution is not actual provider fee statement verification. Observed integration failure at bbe6a66 was HTTP 405 due to same-path GET/POST registration; ab40cb4 uses separate review path. Corrected foundation 48264679857, checkout 48264679921 (hosted test skipped), static 48264679905, public 48264680183 and portal 48264679901 passed.

At 4c27c77, implemented explicit owner-reviewed ordinary single-midnight allocation under the existing synthetic fixed Pacific calendar-day/Monday-Sunday policy. Original UTC clock punches, paid rest and off-duty meal records are retained. Only non-DST adjacent 24-hour days and breaks wholly inside one segment are supported; multi-day shifts, breaks spanning the split, DST weeks, alternative workday/workweek schedules, multiple rates and other unapproved policies remain blocked. Candidate contains full original session and proposed segments with meal/rest review flags; owner review binds to evidence digest, both workweeks reviewed independently when affected. Later punch change invalidates dependent approvals and export, requiring new review and submission. No legal approval or real payroll disbursement is implied. Foundation 48264945877: 736 application/policy, eight additional and 32 mandatory disposable integration tests passed, zero failures, one policy test skipped. Verified corrected cost and overnight integration including both week boundaries, retained punches, restart, stale approval and export rejection. Static 48264945874, checkout 48264945862 (hosted test skipped) and public 48264945940 passed; portal 48264945928 in progress at recording.

At e47eba7, expanded actual browser test coverage for supplier discrepancy, release/re-match on desktop/mobile, IV inventory/processing fee allocations on desktop/mobile, and ordinary overnight review-to-approved CSV on mobile. Added complete original break evidence display to proposed overnight UI. Latest browser 48265289980, foundation 48265290093, static 48265290009 and public 48265289941 pending at record; do not claim new browser scenarios passed before verifying results. No production deployment.

Next: verify latest expanded browser and actual failures only. Continue supported payroll exceptions and remaining persistent employee/operational workspaces; retain explicit blocks for unapproved employer classification, alternate schedules, multiple-rate/DST and split-break policy. Address approved provider-independent merchant fee and cost exception workflows if feasible, not duplicate expense deductions. Previous Stripe tooling rejection remains unresolved; do not bypass it. Actual provider settlement/fee records and hosted database require permitted tools/credentials; actual identity verification and marketing consent still require approved workflow. Keep production payments, actual payroll disbursement, actual supplier orders, real customer/employee data, actual marketing communications, automatic credit expiry, self-scheduling and unapproved clinical treatment disabled. Prioritize actual implementation; no redundant rebuild or canonical production promotion.

## Retained hourly-rate and paid-rest corrections; persistent staff administration — continuation 2026-12-09 Pacific

Starting checkpoint 47cfa03421f7f4e5c390fc049f4abbfbff02729b. All four requested runs succeeded: expanded browser 48265289980, foundation 48265290093, static 48265290009 and public browser 48265289941. Existing procurement, cost evidence and ordinary overnight payroll workflows did not need rebuilding.

At 5872618, implemented retained same-effective-date hourly rate corrections and explicitly owner-reviewed weighted hourly-only workweeks. Established daily rates determine straight-time earnings; the exact weighted regular rate determines additional overtime/double-time and reviewed break premiums. Candidate is limited to standard synthetic hourly-only compensation, with no other remuneration; retained review binds current time and effective rate evidence. New rate correction does not overwrite old rates and invalidates affected approval, weighted review and export. Employee submission, independent owner approval, export revalidation and exact gross payroll matching remain in the existing workflow. Reference: California DIR DLSE overtime FAQ https://www.dir.ca.gov/dlse/FAQ_Overtime.htm (weighted average of established hourly rates). This is synthetic preparation, not an employment classification or legally approved payroll policy. DST, multi-day shifts, split breaks, alternate schedules, bonuses, commissions, other compensation and unsupported policies remain blocked. Foundation 48379279239, checkout 48379279078 (hosted skipped), static 48379279067 and public 48379279191 passed. Portal 48379278957 found an ambiguous hidden review-note locator in the existing overnight browser journey, not a calculation failure.

At fd4530c, added persistent employee administration using existing oa_team_members identities plus retained operational roster metadata, owner reviewed availability/start dates, task and appointment counts, owner-only clock/correction/timesheet summaries, read-only manager access and retained review history. Operational availability is explicitly not login revocation, automatic scheduling, employment classification or payroll exclusion. Existing authentication roles remain unchanged. Added persistent supplier directory and owner-reviewed creation using existing oa_vendors records, available to existing expense/purchasing workflows. Replaced local member runtime's owner audit preview with read-only metadata projection of existing business audit events, business review actions, staff clock evidence, retained timesheets and payroll matching. Not a complete security/provider audit; no raw sensitive payloads or extra audit ledger. Foundation 48379754489, checkout 48379754482 (hosted skipped), static 48379754518 and public 48379754575 passed. Portal 48379754490 predates the locator repair.

At 82161bb, scoped the observed overnight browser locator to the visible textbox and added desktop/mobile persistent employee/supplier/audit and manager read-only acceptance, plus weighted-rate review/approval/export/correction browser journey. Static 48379925506 and public 48379925515 passed; the expanded member browser step of 48379925434 passed (overall run still executing callback regression when inspected).

At 456e6ef, added reviewed paid-rest correction requests and owner-approved insertion, removal or atomic replacement of completed same-day paid-rest intervals. Original removed and inserted evidence retained; impossible overlaps and changes to worked hours or active clock state rejected; stale payroll approvals cannot export when effective time evidence changes. Foundation 48380150230 passed 738 application/policy tests, eight additional and 35 mandatory disposable integration tests (781 passed total, zero failures, one policy skip). Checkout 48380150246 (hosted skipped) and static 48380150238 passed. Portal 48380150413 had passed expanded member browser coverage and was exercising guest retail at last inspection; public 48380150254 still running. No claim of unverified overall browser success. Paid-rest-specific browser acceptance remains outstanding.

Next: verify latest expanded portal and actual failures only, including retained paid-rest corrections through browser controls. Prioritize outstanding supported financial reconciliation and reviewed financial close preparation over further payroll features that require unapproved policy. Continue persistent employee/operational administration where supported, including distinct staff access/offboarding policy review rather than treating roster status as credential revocation. Real identity verification, approved employment and compensation rules, hosted database/provider reconciliation and prior Stripe tooling restrictions remain separate gates. Do not bypass restrictions, introduce paid alternatives or duplicate ledgers. Keep production payments, actual payroll disbursement, actual supplier orders, real customer/employee data, real marketing, automatic credit expiration, customer self-scheduling and unapproved clinical treatment disabled. No actual production deployment.
