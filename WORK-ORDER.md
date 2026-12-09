# Orange Aesthetics — consolidated execution and audit queue v3 (2026-12-03)

## Guest retail checkout and customer capture — 2026-12-08

Owner requested a skincare guest option that retains customer contact information for future marketing. Preserve free registered account and paid monthly membership as distinct concepts. Guests may purchase retail only once payment/fulfillment is approved; IV orders and recurring membership require account access and existing clinical/payment gates. Capture minimum order contact and necessary fulfillment data with privacy notice at collection. Customer record is not a registered account, verified identity, marketing authorization, subscription, or clinical record. Offer optional account activation after verified email ownership; never automatically link past orders by an unverified address. Record optional separate unchecked email/SMS choices with disclosure version, source, time and channel, and durable suppression/revocation history. Keep clinical/PHI and clinical purchase context out of retail marketing lists; approved legal/privacy review and appropriate authorizations remain required. Separate transactional receipts from promotions. No real SMS/email delivery, list export, patient targeting or production data capture in this build. Local prototype accepts only invented names and reserved example.invalid addresses, captures retail draft and email preference, and shows owner-only demo records and suppression; all contacts remain unverified and ineligible to send. SMS consent wording, shipping, verified account activation, paid order history, retention/deletion and actual campaign integration remain later gates. This refinements supersedes mandatory account registration for retail checkout only. Reconcile machine registry at later reviewed migration, no canonical queue advancement.

## Owner-approved unified checkout refinement — 2026-12-08

Free account creation belongs inside Memberships, distinct from optional paid Wellness/Performance/Elite subscription. Public visitors browse all services and retail and may retain a temporary skincare cart before sign-up. At checkout, create a minimal free account or sign in and preserve the retail selections; actual individual IV orders require a registered account and clinical review. A single internal member cart handles skincare, individual IV selections and an optional monthly membership, with separate one-time/recurring totals; verify prices, stock, tax, fulfillment and discount eligibility server-side. No mandatory paid plan, no clinical selections in anonymous storage, no real treatment/order/payment merely from account creation. Production registration should request minimum verified identity; clinical history and treatment authorization belong in protected approved workflows. Local preparatory build uses disposable fake credentials and an account-owned draft cart only; one IV visit and one monthly plan per draft pending broader ordering design. Future Stripe hosted payment integration must handle one-time and recurring amounts correctly without sending PHI. Existing review/clinical/merchant gates remain. This dated refinement supersedes prior guest IV ordering or mandatory paid enrollment language; reconcile canonical machine task acceptance and all pins in a separate reviewed migration, no dispatch or task completion here.

## Review candidate reconciliation — 2026-12-08 (not dispatched)

The existing public redesign amendment below is historical planning evidence. For this isolated review candidate the amended machine registry (blob 0a9d8e45b15ec232b10274f1eb15af0b3827ce9a) implements the later owner-approved scope in MASTER-PLAN.md, with all 30 proposed profiles repinned together. The actual canonical branch remains unchanged. All IDs, dependencies, wave order, receipt artifacts, required CI, 315-file historical semantic review scope and six human gates are retained. OA-A01 is still the first task; verify existing commercial canonicals and add unique tests rather than redo correct pages. A03/A04/A05 handle the retired provider redirect and Wellness canonical; A06 and subsequent public checks include Shop, Wellness weight management, local search, footer, images and actual browser evidence. S06 preserves these public routes while enforcing the private boundary. Brand product imagery and clinical/legal approvals remain gated. The integration snapshot is cb940142319897f9c98074a591764a8ff2e14412. No ready order is published on the candidate. Confirm stopped workers, reconcile local session state, independently review exact CI, promote the reviewed candidate and publish the next order separately. Preserve historical logs below; the dated new registry supersedes obsolete requirements only after reviewed promotion.

## Owner-approved public redesign amendment — 2026-12-07

The product scope in [MASTER-PLAN.md — Owner-approved public website redesign](MASTER-PLAN.md#owner-approved-public-website-redesign--2026-12-07) supersedes prior public navigation, homepage and provider-marketing requirements. Owner approved the shorter home, service-specific photography, education-rich treatment detail pages, offering Botox/Dysport/Xeomin together, retirement of the standalone provider page, and restoration of Wellness as a dedicated cross-business landing page for Orange Aesthetics, Pacific Urgent Care & Family Medicine and independent Flourish Longer with Kaja. Public marketing is the next product priority; preserve all backend scope and safeguards.

**Execution status: architect reconciliation required before dispatch of affected tasks.** The existing machine registry/pins and sequence-zero checkpoint remain unchanged, not a second active queue. Do not execute conflicting old scope (including provider canonical/navigation requirements) or claim redesign implementation is complete. Confirm any local active/uncertain execution is stopped/reconciled. Republish a dependency-valid reviewed revision with exact task acceptance, write paths and required regression artifacts; preserve existing IDs, completed evidence, mandatory CI and human gates. Do not start an Auto Continue run against this amendment using stale pins.

| Existing task(s) | Revised design requirement for next approved registry revision |
|---|---|
| OA-A01–A05 | Preserve correct canonicals and sitemap tests; reconcile provider.html retirement across OA-A03/A04/A05: legacy URL redirects to contact, not indexed or treated as an independent content page; no broken links, loops, private routes or stale canonical/sitemap requirements. Keep wellness.html as a distinct indexable self-canonical landing with exactly one sitemap entry; do not consolidate it into IV therapy. Coordinate with A06/A12/A13 and route regression coverage. |
| OA-A06 | Apply Home / Aesthetics / IV Therapy / Wellness / Memberships / Request Appointment on every public header; Wellness is a direct internal link to wellness.html, not an IV submenu entry or external redirect. Remove Providers and biography links, include Botox, Dysport & Xeomin in navigation, keep secondary/footer links and external entity separation. Verify responsive, keyboard and touch. |
| OA-A07 | Rebuild index.html to four main sections (hero, two service paths, compact pricing, contact/appointment close). Update aesthetics and IV landing structure to the approved map. Preserve equal service priority, brand and CTAs; desktop/mobile screenshots and no repeat images on home. |
| OA-A08 | Rebuild botox.html as combined Botox/Dysport/Xeomin page; update fillers and laser educational pages to the shared treatment template. Use current approved product evidence, individualized intervals, material risks and no interchangeable unit claims. |
| OA-A09 | Expand traditional/RF microneedling, PRP, RF-only and separate non-ablative laser skin rejuvenation education (exact-unit indication and availability remain gated; no unverified skin-lightening claims); align aesthetic pricing to include all three neuromodulators, $11/unit Botox only; other rates inquire until confirmed. |
| OA-A10 | Improve IV education/menu and expectations; preserve all catalog and clinical safety constraints, NAD+ separation, separate glutathione push and disabled payment. |
| OA-A11 | Simplify three approved membership comparisons, terms, eligibility and inquiry-only CTA; 90-day expiry remains legally gated. |
| OA-A12 | Replace old provider-marketing requirement with contact, required professional disclosures and entity separation. Implement and test permanent legacy provider redirect, remove biography links and standalone page; preserve private provider/staff functionality. Rebuild existing wellness.html as a dedicated three-business complementary-care landing with short hero, Orange internal treatment links, Pacific medical-clinic/urgent-care pathway and Kaja's independent Flourish Longer nutrition/lifestyle/complementary wellness pathway with verified external CTAs and accurate independent-service/payment disclosures. No duplicate IV pricing or cross-business booking, billing or data integration. Reconcile about and weight-management copy without unnecessary pages. |
| OA-A13 | Acquire original/licensed service-specific assets in approved visual direction, verify provenance, remove misleading/repeated images, optimize asset delivery and accurate alt text, audit SEO including retired provider route, accessibility and all responsive pages. Apply the Master Plan's owner-approved equipment-faithful, unbranded imagery requirement: compare laser, traditional pen, RF microneedling and RF-only handpieces to appropriate references; repair mismatches, exclude unverifiable device depictions where necessary, omit logos/model labels and preserve the owner-approved PRP image. Record reference confidence, image provenance, exact hashes and visual inspection. Add asset paths to approved write scope explicitly. |
| OA-A14–A15, OA-A17 | Concise contact-only appointment experience, no PHI intake or free-text medical data; keep checkout disabled, NEOCUTIS reference catalog and legal/privacy review gates. |
| OA-A16 | Independent public candidate audit: route matrix including retired provider, all-brand name and pricing consistency, four-section homepage, distinct Wellness page with correct top-level internal navigation, self-canonical/sitemap, all three service pathways, verified external links and entity separation, image relevance/uniqueness, provenance, equipment-reference comparison and unbranded full-size/rendered crop inspection (including preserved PRP image and separation of traditional and RF applicators), all treatment education topics and clinical sources, CTA/contact/hours, accessibility and mobile/desktop/zoom screenshots; required static, Worker, dry-run and browser evidence. No release without existing human gates. |

**Owner-approved equipment photography refinement (2026-12-07):** Before final public candidate acceptance, finish the Wellness photograph and inspect the already-integrated laser, microneedling/RF and skin-tightening images against the equipment-faithful visual requirements in [MASTER-PLAN.md](MASTER-PLAN.md#equipment-faithful-unbranded-treatment-photography-owner-clarification-2026-12-07). Replace or edit only inaccurate images; do not put names or logos on generated machine depictions; factual equipment names/features are permitted in relevant public text. Preserve prices, actual equipment, procedures and approved PRP visual. This refines OA-A08/A09/A13/A16, not a new task ID or dispatch. The existing candidate branch may be used for manual review-only preparation; do not activate conflicting pinned tasks or mark them complete until architect reconciliation and exact evidence. The owner has confirmed the MINAS TM50B visual reference; the traditional pen variant remains unresolved. Do not claim an exact pen model from an ambiguous purchase-price recollection.

**Owner-requested laser rejuvenation addition (2026-12-07):** OA-A07/A08/A09/A13/A16 must implement and verify the distinct non-ablative laser skin rejuvenation educational subsection and contextual links defined in MASTER-PLAN.md. SR is a manufacturer-listed mode, not an established US indication; K241860 describes hair removal/reduction, not rejuvenation. Do not add a price, paid product, booking or claim of availability or clearance pending exact unit IFU and clinical/legal review. Distinguish diode laser from RF and ablative resurfacing; retain existing photos/pricing and no extra homepage sections. Existing registry/pins remain unchanged pending architect reconciliation.

**Owner clarification — product imagery versus machine imagery:** OA-A08/A09/A13/A16 must retain authentic, individually identified Botox Cosmetic, Dysport and Xeomin product photographs on their existing treatment cards, sourced from clinic-owned genuine product photos or appropriately authorized manufacturer assets; no AI-fabricated packaging or unsupported claims. Until those sources are verified, show accurate brand text and official product-information links only. Keep generated machine images free of logos and model labels but allow concise verified technology descriptions in the appropriate treatment pages (AresLite DM40 Plus and MINAS TM50B; traditional pen exact model remains unverified). Preserve SR availability gate, existing clinical cautions, prices, approved PRP image and navigation. See Master Plan's product imagery and public equipment descriptions section. Add required visual/source and exact-commit checks in the reconciled registry; no new route or deployment.

Review OA-S06 and other affected route/asset safety tests for the redirect and new local assets, and review changed/new files in final semantic audit. Maintain all dependency and integration prerequisites (including real browser harness OA-B03), no bypass of private or SQL safety work. Reorder only through the authorized registry/profile process. Do not re-create a back-office platform, alter production, or record any task as done solely because this amendment exists.


**Canonical:** AGENTS.md and app/governance/BUILD-REGISTRY.json at pinned blob e7bd33ccc4bdb3cefd6d0f544025807a716aef43. This revision expands the full earlier roadmap with 44 exact-file semantic audit packs, 8 priority safety/remediation tasks and 8 missing deliverables. 157 nonhuman tasks, 6 owner/professional gates, 30 prepared exact-artifact waves. No previously assigned ID reused. Current active order OA-A01, checkpoint zero. Existing historical implementation and previous queue retained below; do not execute obsolete task order or historical scope. Actual browser/SQL foundations precede consumers; existing working code does not require gratuitous changes. Every task has explicit deliverables, permitted write paths and required regression evidence. I07/I09 need no missing prerequisite document. No live deployment or human authorization assumed.

## Active queue (registry owns exact scope and acceptance)
| Task | Wave | Work item | Dependencies | Evidence type |
|---|---|---|---|---|
| OA-A01 | W01 | Canonical tags: commercial information | — | engineering |
| OA-A02 | W01 | Canonical tags: treatment pages | OA-A01 | engineering |
| OA-A03 | W01 | Canonical tags: remaining public pages | OA-A02 | engineering |
| OA-A04 | W01 | Legacy wellness and sitemap reconciliation | OA-A03 | engineering |
| OA-A05 | W01 | Sitemap regression enforcement | OA-A04 | engineering |
| OA-R01 | W02 | Line-by-line review: build-security pack 1 | — | audit |
| OA-R02 | W02 | Line-by-line review: build-security pack 2 | — | audit |
| OA-R03 | W02 | Line-by-line review: governance pack 3 | — | audit |
| OA-R04 | W02 | Line-by-line review: governance pack 4 | — | audit |
| OA-R05 | W02 | Line-by-line review: governance pack 5 | — | audit |
| OA-R06 | W02 | Line-by-line review: governance pack 6 | — | audit |
| OA-R07 | W02 | Line-by-line review: governance pack 7 | — | audit |
| OA-R08 | W02 | Line-by-line review: governance pack 8 | — | audit |
| OA-R09 | W02 | Line-by-line review: specification pack 9 | — | audit |
| OA-R10 | W02 | Line-by-line review: specification pack 10 | — | audit |
| OA-R11 | W02 | Line-by-line review: specification pack 11 | — | audit |
| OA-R12 | W02 | Line-by-line review: specification pack 12 | — | audit |
| OA-R13 | W03 | Line-by-line review: specification pack 13 | — | audit |
| OA-R14 | W03 | Line-by-line review: specification pack 14 | — | audit |
| OA-R15 | W03 | Line-by-line review: public pack 15 | — | audit |
| OA-R16 | W03 | Line-by-line review: public pack 16 | — | audit |
| OA-R17 | W03 | Line-by-line review: public pack 17 | — | audit |
| OA-R18 | W03 | Line-by-line review: public pack 18 | — | audit |
| OA-R19 | W03 | Line-by-line review: database pack 19 | — | audit |
| OA-R20 | W03 | Line-by-line review: database pack 20 | — | audit |
| OA-R21 | W03 | Line-by-line review: backend pack 21 | — | audit |
| OA-R22 | W03 | Line-by-line review: backend pack 22 | — | audit |
| OA-R23 | W03 | Line-by-line review: backend pack 23 | — | audit |
| OA-R24 | W03 | Line-by-line review: backend pack 24 | — | audit |
| OA-R25 | W04 | Line-by-line review: backend pack 25 | — | audit |
| OA-R26 | W04 | Line-by-line review: backend pack 26 | — | audit |
| OA-R27 | W04 | Line-by-line review: backend pack 27 | — | audit |
| OA-R28 | W04 | Line-by-line review: backend pack 28 | — | audit |
| OA-R29 | W04 | Line-by-line review: backend pack 29 | — | audit |
| OA-R30 | W04 | Line-by-line review: prototype pack 30 | — | audit |
| OA-R31 | W04 | Line-by-line review: prototype pack 31 | — | audit |
| OA-R32 | W04 | Line-by-line review: prototype pack 32 | — | audit |
| OA-R33 | W04 | Line-by-line review: test pack 33 | — | audit |
| OA-R34 | W04 | Line-by-line review: test pack 34 | — | audit |
| OA-R35 | W04 | Line-by-line review: test pack 35 | — | audit |
| OA-R36 | W04 | Line-by-line review: test pack 36 | — | audit |
| OA-R37 | W05 | Line-by-line review: test pack 37 | — | audit |
| OA-R38 | W05 | Line-by-line review: test pack 38 | — | audit |
| OA-R39 | W05 | Line-by-line review: test pack 39 | — | audit |
| OA-R40 | W05 | Line-by-line review: test pack 40 | — | audit |
| OA-R41 | W05 | Line-by-line review: test pack 41 | — | audit |
| OA-R42 | W05 | Line-by-line review: test pack 42 | — | audit |
| OA-R43 | W05 | Line-by-line review: test pack 43 | — | audit |
| OA-R44 | W05 | Line-by-line review: public-api pack 44 | — | audit |
| OA-B01 | W06 | Reproducible dependency install | — | engineering |
| OA-B02 | W06 | Reproducible CI installs | OA-B01 | engineering |
| OA-B03 | W06 | Verify exact-commit all-surface acceptance CI | OA-B02 | audit |
| OA-S01 | W06 | Unify membership legal expiry policy: pure calculations | — | engineering |
| OA-S03 | W06 | Eliminate weaker IV authorization path | — | engineering |
| OA-S04 | W06 | Owner catalog MFA and clinical boundary | — | engineering |
| OA-S05 | W06 | Consistent workforce MFA and tenant isolation | OA-S04 | engineering |
| OA-S06 | W06 | Public preview and sensitive asset boundary | — | engineering |
| OA-S07 | W06 | Standalone synthetic development runtime | — | engineering |
| OA-S08 | W06 | Contact-only privacy and abuse default | — | engineering |
| OA-B04 | W07 | Private server and staging architecture | OA-S07, OA-B03 | engineering |
| OA-B05 | W07 | Repeatable synthetic Postgres harness | OA-B04, OA-B02 | engineering |
| OA-B06 | W07 | Migration and tenant-isolation verification | OA-B05 | engineering |
| OA-S02 | W07 | Unify membership legal expiry policy: HTTP and database | OA-S01, OA-B06 | engineering |
| OA-A06 | W07 | Navigation and responsive header | OA-A05, OA-B03 | engineering |
| OA-A07 | W07 | Homepage and main landings | OA-A06 | engineering |
| OA-A08 | W07 | Aesthetic treatment group 1 | OA-A07 | engineering |
| OA-A09 | W07 | Aesthetic treatment group 2 | OA-A07 | engineering |
| OA-A10 | W07 | IV menu and browse flow | OA-A07 | engineering |
| OA-A11 | W08 | Membership marketing | OA-A10 | engineering |
| OA-A12 | W08 | Providers, contact and entity separation | OA-A07 | engineering |
| OA-A13 | W08 | Imagery, accessibility and SEO | OA-A07 | engineering |
| OA-A14 | W08 | Appointment public form | OA-A12, OA-S08 | engineering |
| OA-A15 | W08 | Shop planning bag | OA-A10 | engineering |
| OA-A17 | W08 | Public privacy, accessibility and legal copy package | OA-A12 | audit |
| OA-A16 | W08 | Public website candidate audit | OA-A08, OA-A09, OA-A11, OA-A12, OA-A13, OA-A14, OA-A15, OA-S06, OA-A17 | audit |
| OA-B07 | W09 | Transaction/idempotency integration | OA-B06, OA-S02 | engineering |
| OA-B08 | W09 | Member and owner identity verifier | OA-B04, OA-S04 | engineering |
| OA-B09 | W09 | Staff, manager and clinician roles/MFA | OA-B08, OA-S05 | engineering |
| OA-B10 | W10 | Transport and session protections | OA-B09 | engineering |
| OA-B11 | W10 | Audit trail and secure logging | OA-B10 | engineering |
| OA-B12 | W11 | Protected backend composition | OA-B07, OA-B11, OA-S05, OA-S06, OA-S07 | engineering |
| OA-B13 | W11 | Private portal shell | OA-B12 | engineering |
| OA-B14 | W11 | Browser auth integration | OA-B13, OA-B03 | engineering |
| OA-B15 | W12 | Secure foundation system gate | OA-B14 | audit |
| OA-C01 | W13 | Service and pricing register | OA-B12, OA-B14 | engineering |
| OA-C02 | W13 | Inquiry register | OA-B12, OA-B14 | engineering |
| OA-C03 | W13 | Tasks and exceptions | OA-B12, OA-B14 | engineering |
| OA-C04 | W13 | Scheduling capacity | OA-B07, OA-B12 | engineering |
| OA-C05 | W13 | Reservation lifecycle API | OA-C04 | engineering |
| OA-C06 | W13 | Appointment board | OA-C05, OA-B13, OA-B14 | engineering |
| OA-C07 | W13 | Notification outbox | OA-C02, OA-C05 | engineering |
| OA-C08 | W13 | Invoicing | OA-C01, OA-B12, OA-B14 | engineering |
| OA-C09 | W13 | Manual cash/check and receipts | OA-C08, OA-B14 | engineering |
| OA-C10 | W13 | Refunds and corrections | OA-C09, OA-B14 | engineering |
| OA-C11 | W14 | Deposits and A/R | OA-C09, OA-B14 | engineering |
| OA-C12 | W14 | Operating expenses and receipts | OA-B12, OA-B14 | engineering |
| OA-C13 | W14 | Mileage and reimbursements | OA-C12, OA-B14 | engineering |
| OA-C14 | W14 | Inventory | OA-B12, OA-B14 | engineering |
| OA-C15 | W14 | Vendors and purchasing | OA-C14, OA-B14 | engineering |
| OA-C16 | W14 | Accounts payable | OA-C15, OA-C12, OA-B14 | engineering |
| OA-C17 | W14 | Owner financial overview | OA-C11, OA-C12, OA-C16, OA-B14 | engineering |
| OA-C18 | W14 | Period reports and exports | OA-C17, OA-B14 | engineering |
| OA-C19 | W14 | Service profitability/COGS | OA-C17, OA-C14 | engineering |
| OA-C20 | W15 | Business KPIs and marketing | OA-C19, OA-B14 | engineering |
| OA-C21 | W15 | Administration and communications | OA-B13, OA-C02, OA-C03, OA-B14 | engineering |
| OA-C23 | W15 | Nonclinical contacts, duplicates and record access | OA-C02, OA-B12, OA-B14 | engineering |
| OA-B16 | W15 | Protected attachment and retention foundation | OA-B12 | engineering |
| OA-C24 | W15 | Receipt and business document management | OA-B16, OA-C12, OA-B14 | engineering |
| OA-C22 | W16 | Business workflow system gate | OA-C06, OA-C07, OA-C10, OA-C13, OA-C16, OA-C18, OA-C20, OA-C21, OA-C23, OA-C24 | audit |
| OA-D01 | W17 | Staff roster and roles | OA-B12, OA-B14 | engineering |
| OA-D02 | W17 | Shift calendar persistence | OA-D01, OA-B14 | engineering |
| OA-D03 | W17 | Availability and leave | OA-D02, OA-B14 | engineering |
| OA-D04 | W17 | Time clock and break events | OA-D01, OA-B14 | engineering |
| OA-D05 | W17 | Time corrections | OA-D04, OA-B14 | engineering |
| OA-D06 | W17 | Timesheets and amendments | OA-D05, OA-B14 | engineering |
| OA-D07 | W17 | Pay rates and workday configuration | OA-D06, OA-B14 | engineering |
| OA-D08 | W17 | California overtime and double-time draft | OA-D07 | engineering |
| OA-D09 | W17 | Meal/rest and premium review draft | OA-D08 | engineering |
| OA-D10 | W17 | Gross wage estimates and payroll-prep export | OA-D08, OA-D09 | engineering |
| OA-D11 | W18 | Labor costs in financial dashboard | OA-D10, OA-C17, OA-B14 | engineering |
| OA-D12 | W19 | Staff/payroll browser gate | OA-D03, OA-D11 | audit |
| OA-E01 | W20 | Membership policies and catalog | OA-B12, OA-C01, OA-S01 | engineering |
| OA-E02 | W20 | Payment-backed grants and FIFO | OA-E01, OA-S01 | engineering |
| OA-E03 | W20 | Retained benefit history and legal recovery | OA-E02 | engineering |
| OA-E04 | W20 | Member APIs | OA-E03, OA-S02 | engineering |
| OA-E05 | W20 | Member portal | OA-E04, OA-B13, OA-B14 | engineering |
| OA-E06 | W20 | QR issuance and rotation | OA-E04, OA-B09 | engineering |
| OA-E07 | W20 | Staff QR scan and manual fallback | OA-E06, OA-B14 | engineering |
| OA-G01 | W20 | IV formulation evidence register | OA-A10, OA-B12 | engineering |
| OA-G02 | W20 | Same-bag/same-line safety | OA-G01, OA-S03 | engineering |
| OA-G03 | W20 | Clinical clearance enforcement | OA-G02, OA-B12 | engineering |
| OA-E08 | W20 | Atomic redemption and reversal | OA-E07, OA-E03, OA-S02, OA-G03 | engineering |
| OA-E09 | W20 | Membership owner dashboard | OA-E08, OA-E05, OA-B14 | engineering |
| OA-E10 | W21 | Renewal/cancellation protections | OA-E09, OA-B14 | engineering |
| OA-E11 | W22 | Membership system gate | OA-E10 | audit |
| OA-F01 | W23 | Stripe checkout eligibility | OA-E01, OA-B07 | engineering |
| OA-F02 | W23 | Hosted test sessions | OA-F01 | engineering |
| OA-F03 | W23 | Signed webhook verification | OA-F02 | engineering |
| OA-F04 | W23 | Payment transaction integration | OA-F03 | engineering |
| OA-F05 | W23 | Recurring billing and customer portal sandbox | OA-F04, OA-E10, OA-B14 | engineering |
| OA-F06 | W23 | Payout and fee reconciliation | OA-F04, OA-C11, OA-B14 | engineering |
| OA-F07 | W24 | Payment system gate | OA-F05, OA-F06 | audit |
| OA-G04 | W25 | Practice Fusion boundary | OA-G03 | engineering |
| OA-G05 | W26 | Clinical review package | OA-G04, OA-E08 | audit |
| OA-H01 | W27 | Retail catalog/stock | OA-A15, OA-C14, OA-B14 | engineering |
| OA-H02 | W27 | Retail orders and fulfillment sandbox | OA-H01, OA-C08, OA-B14 | engineering |
| OA-H03 | W28 | Retail workflow gate | OA-H02 | audit |
| OA-I01 | W29 | Business archive classification | OA-B12 | engineering |
| OA-I02 | W29 | Synthetic backup and restore | OA-I01 | engineering |
| OA-I03 | W29 | Backup Center | OA-I02, OA-B14 | engineering |
| OA-I04 | W29 | Monitoring and incident response | OA-B15, OA-I03 | engineering |
| OA-C25 | W29 | Owner settings, staff offboarding and exception ownership | OA-C21, OA-D01, OA-B14 | engineering |
| OA-I07 | W30 | Dependency inventory and vulnerability/license review | OA-B02, OA-B01 | audit |
| OA-I08 | W30 | Data-flow threat model and privacy controls | OA-B12, OA-B16 | audit |
| OA-I05 | W30 | Cross-system integration/security gate | OA-A16, OA-B15, OA-C22, OA-D12, OA-E11, OA-F07, OA-G05, OA-H03, OA-I04, OA-C25, OA-I07, OA-I08, OA-R01, OA-R02, OA-R03, OA-R04, OA-R05, OA-R06, OA-R07, OA-R08, OA-R09, OA-R10, OA-R11, OA-R12, OA-R13, OA-R14, OA-R15, OA-R16, OA-R17, OA-R18, OA-R19, OA-R20, OA-R21, OA-R22, OA-R23, OA-R24, OA-R25, OA-R26, OA-R27, OA-R28, OA-R29, OA-R30, OA-R31, OA-R32, OA-R33, OA-R34, OA-R35, OA-R36, OA-R37, OA-R38, OA-R39, OA-R40, OA-R41, OA-R42, OA-R43, OA-R44 | audit |
| OA-I09 | W30 | Release and rollback rehearsal in synthetic environment | OA-I05, OA-I07, OA-I08, OA-B06 | audit |
| OA-I06 | W30 | Release candidate and owner operating manual | OA-I05, OA-I09 | audit |
| OA-J01 | Human | Legal and clinical approvals | OA-I06 | human_gate |
| OA-J02 | Human | Dedicated hosting, identity, DB and BAAs | OA-I06 | human_gate |
| OA-J03 | Human | Merchant and retail onboarding | OA-I06 | human_gate |
| OA-J04 | Human | Cloudflare, DNS and notification setup | OA-I06 | human_gate |
| OA-J05 | Human | Staging live acceptance and review | OA-J01, OA-J02, OA-J03, OA-J04 | human_gate |
| OA-J06 | Human | Production release approval and rollout | OA-J05 | human_gate |

## Historical work order v1 (preserved)
# Orange Aesthetics — full completion work order (2026-12-03)
 
**Active development branch:** `orange-completion`; baseline `278449515891321a193ecd5d1a309aefb927f84e`. **Authority:** [AGENTS.md](AGENTS.md), [MASTER-PLAN.md](MASTER-PLAN.md) and pinned [machine-readable build registry](app/governance/BUILD-REGISTRY.json). The owner asked for the entire website and business platform to be completed with bounded Auto Continue work. This queue is not production authorization. The historical W01–W15 table and progress records below remain preserved; the OA identifiers are the new permanent active queue.
 
## Source reconciliation
The source tree contains public treatment/menu/membership/retail pages, synthetic member/staff/owner previews, interactive owner prototype, substantial modular business, membership, Stripe and IV-safety helpers, SQL drafts/migrations and automated test sources. These are not a deployed private application. Last recorded broad CI: 670 passed, 0 failed, one opt-in Neon rollback test skipped on 2026-11-26; not rerun during this planning commit. Lockfile generation was blocked by npm registry DNS on Nov 27; last unfinished scope Nov 30 was sitemap/robots review. This read inspected actual route metadata: canonical tags missing from fourteen public pages (four commercial, five treatments, five other), plus legacy wellness. The appointment page and previews have noindex; sitemap contains legacy wellness and no previews. Prioritize concrete A01 first instead of restarting the audit. Existing server remains development-only with payment endpoints disabled; prototype still resets synthetic data. No deployed revision, browser checks or production integration verified here.
 
## Phase overview
| Phase | Capability | Tasks | Boundary |
|---|---|---:|---|
| A | Public website and browser quality | 16 | Development; synthetic data |
| B | Secure foundation, CI and database | 15 | Development; synthetic data |
| C | Business operations and owner dashboard | 22 | Development; synthetic data |
| D | Staff scheduling, time and payroll preparation | 12 | Development; synthetic data |
| E | Member portal, credits and QR | 11 | Development; synthetic data |
| F | Stripe test-mode payments and reconciliation | 7 | Development; synthetic data |
| G | IV safety and clinical/EHR boundaries | 5 | Development; synthetic data |
| H | Retail and fulfillment | 3 | Development; synthetic data |
| I | Backups, security and release candidate | 6 | Development; synthetic data |
| J | Human approval and controlled launch | 6 | Owner/professional approval only |
 
## Active queue — 103 bounded tasks
For each ID, the objective, dependency, scope, acceptance and state are defined below; per-task build records/checkpoint supersede the baseline state. Large entries must be phased by root cause. Never manufacture changes when already satisfied. All production gates in J are human-only. Do not activate a later phase just because tests pass for an unrelated phase.
 
| Task | Dependencies | Objective | Primary surfaces to inspect | Acceptance criteria | Baseline state |
|---|---|---|---|---|---|
| OA-A01 | — | Canonical tags: commercial information | checkout.html; pricing.html; aesthetic-pricing.html; memberships.html | Add one correct HTTPS self-canonical to each confirmed missing page; preserve inquiry-only CTA, approved content and disabled payment; run static audit. | ready |
| OA-A02 | OA-A01 | Canonical tags: treatment pages | botox.html; fillers.html; laser-hair-removal.html; microneedling.html; prp.html | Add one correct self-canonical to each of the five missing pages, preserving treatment copy, links and images; run static audit. | planned |
| OA-A03 | OA-A02 | Canonical tags: remaining public pages | contact.html; provider.html; shop.html; weight-loss.html; iv-combinations.html | Add one correct self-canonical to each missing page; preserve no weight-loss prices, clinical and checkout restrictions; run static audit. | planned |
| OA-A04 | OA-A03 | Legacy wellness and sitemap reconciliation | wellness.html; sitemap.xml; robots.txt | Compare legacy and IV landing content; set appropriate canonical on legacy page; remove duplicate sitemap entry only if duplicate; keep safe links and robots sitemap; no preview or noindex routes listed. | planned |
| OA-A05 | OA-A04 | Sitemap regression enforcement | scripts/audit-static-site.mjs; app/tests/static-audit-unsafe-urls.test.mjs | Add actual audit checks for sitemap duplicate/missing/noncanonical/private URLs and robots mismatch; test positive and negative fixtures; run static audit and targeted regression. | planned |
| OA-A06 | OA-A05 | Navigation and responsive header | index.html; styles.css; public pages | Verify Home, Aesthetics, IV Therapy, Providers, Memberships, More and Pacific links across pages; keyboard/touch/focus, 375/768/1280px and 200% zoom; repair confirmed defects only. | planned |
| OA-A07 | OA-A06 | Homepage and main landings | index.html; aesthetics.html; iv-therapy.html; styles.css | Browser-check equal aesthetics and IV priority, tagline, editorial images, CTAs, layout and console; repair defects with screenshot evidence. | planned |
| OA-A08 | OA-A07 | Aesthetic treatment group 1 | botox.html; fillers.html; laser-hair-removal.html | Check names, device claims, candidate pricing, safety caveats, alt text, CTA and mobile links; no invented claims; verify approved sources. | planned |
| OA-A09 | OA-A07 | Aesthetic treatment group 2 | microneedling.html; prp.html; skin-tightening.html; aesthetic-pricing.html | Reconcile traditional/RF microneedling, PRP, RF-only, skin lightening and device descriptions against owner scope; add missing informational sections only from approved facts; flag unknown prices. | planned |
| OA-A10 | OA-A07 | IV menu and browse flow | iv-therapy.html; pricing.html; checkout.html; app/catalog.json; app/anazao-product-catalog.json | Reconcile PlenishIV/Mini Myers-style terms, exact supplier identity, NAD+ separate, separate glutathione push and no unsafe combination or payment activation. | planned |
| OA-A11 | OA-A10 | Membership marketing | memberships.html; app/catalog.json; IV-MEMBERSHIP-APP-SPEC.md | Match $99/$199/$399 and 15/20/25% eligible Orange-only discounts; distinguish plan entitlements, legal-pending 90-day rule and inquiry-only enrollment; test mobile. | planned |
| OA-A12 | OA-A07 | Providers, contact and entity separation | provider.html; about.html; contact.html; weight-loss.html; wellness.html | Check approved credentials, address/phone/hours, no public weight-loss medication prices, Pacific consultation and separate Flourish Longer link; flag unverified facts. | planned |
| OA-A13 | OA-A07 | Imagery, accessibility and SEO | public HTML; styles.css; assets | Inspect licensing/distinct Orange images, loading, alt text, headings, labels, contrast, keyboard, titles/descriptions/OG/schema and mobile performance; split by page group before edits. | planned |
| OA-A14 | OA-A12 | Appointment public form | appointment-request.html; functions/api/appointment-request.js; app/tests/appointment*.test.mjs | Test contact-only fields, validation, origin/method, size/timeout/honeypot and unavailable/phone fallback using local mock; no actual message or real patient record. | planned |
| OA-A15 | OA-A10 | Shop planning bag | shop.html; shop.js; checkout.html | Test quantities, removal, empty state, accessible responsive layout, reference price/stock wording and no real checkout or clinical storage. | planned |
| OA-A16 | OA-A08, OA-A09, OA-A11, OA-A12, OA-A13, OA-A14, OA-A15 | Public website candidate audit | scripts/audit-static-site.mjs; scripts/test-worker.mjs; scripts/smoke-production.mjs | Complete static/Worker/dry-run/browser route matrix with evidence; no deployment; record independent defects for remediation and keep unverified gates open. | planned |
| OA-B01 | — | Reproducible dependency install | app/package.json; app/server/package.json; package lockfiles | Retry lockfile generation with Node 22 in approved registry-capable environment; record prior EAI_AGAIN; verify npm ci before changing workflow; never fabricate integrity hashes. | planned |
| OA-B02 | OA-B01 | Reproducible CI installs | .github/workflows; lockfiles | Switch only verified manifests to npm ci; retain full suite, negative tests and opt-in DB safeguards; verify clean CI. | planned |
| OA-B03 | — | Exact-commit acceptance CI for all waves | .github/workflows; app/tests; scripts | Create additive nondeploy always-on CI for full Node suite, static audit, private asset checks and Worker tests on all development/publication commits; verify real workflow ID and exact commit runs; no weakened gates. | planned |
| OA-B04 | — | Private server and staging architecture | app/server/README.md; app/.env.example; app/tests/deployment-contract.test.mjs | Define dedicated local/synthetic staging, Worker marketing boundary, Node runtime, Neon isolation and default-off flags; reject unsafe startup. | planned |
| OA-B05 | OA-B04 | Repeatable synthetic Postgres harness | app/schema.sql; app/migrations; app/tests/sql | Create clean local fake DB setup, migration order/reset and rollback checks; never connect to production or unapproved hosted DB. | planned |
| OA-B06 | OA-B05 | Migration and tenant-isolation verification | app/business-schema.staging.sql; app/booking-reservations.staging.sql; app/migrations; SQL tests | Reconcile historical schema and development migrations, enforce scoped FKs, RLS/least privilege, reversible migration and cross-org denial in synthetic DB. | planned |
| OA-B07 | OA-B06 | Transaction/idempotency integration | app/lib/postgres-transaction*.mjs; app/lib/postgres-idempotency.mjs; tests | Verify commit/rollback/release, concurrent transactions and duplicate/conflicting keys with real synthetic DB; retain existing safety guards. | planned |
| OA-B08 | OA-B04 | Member and owner identity verifier | app/lib/oidc-member-verifier.mjs; app/lib/oidc-owner-verifier.mjs; app/lib/portal-access.mjs | Test signed fake tokens, issuer/audience/expiry/revocation, role/account lookup and missing configuration; no real credentials. | planned |
| OA-B09 | OA-B08 | Staff, manager and clinician roles/MFA | app/lib/portal-permissions.mjs; app/lib/portal-access.mjs; private API tests | Enforce server-derived role/org and workforce/owner MFA; test escalation, cross-tenant and missing-MFA denial. | planned |
| OA-B10 | OA-B09 | Transport and session protections | app/server/index.mjs; private HTTP handlers; tests | Verify protected session lifecycle, CSRF/origin/CORS, limits, no-store, redacted errors and logout; no public private-route data. | planned |
| OA-B11 | OA-B10 | Audit trail and secure logging | app/lib/business-service.mjs; transactional adapters; tests | Append actor/scope/action/event ID audit without PHI/secrets; deny unauthorized reads and alteration; safe log tests. | planned |
| OA-B12 | OA-B07, OA-B11 | Protected backend composition | app/server/index.mjs; app/lib/postgres-business-write-stack.mjs; app/lib/owner-read-stack.mjs | Wire existing business read/write stack under local authenticated routes and synthetic DB; preserve production-off flags and denial behavior. | planned |
| OA-B13 | OA-B12 | Private portal shell | app/PORTAL-API-CONTRACT.md; private app assets; tests | Build responsive login/member/staff/owner routes, navigation/loading/empty/error states and strict server authorization; do not promote public previews. | planned |
| OA-B14 | OA-B13 | Browser auth integration | private UI; app/tests; browser tooling | Exercise fake member/MA/clinician/manager/owner, deep links, refresh/logout, isolation, cache and role denial; no real account. | planned |
| OA-B15 | OA-B14 | Secure foundation system gate | app/README.md; staging runbook; tests | Verify clean build, test matrix, synthetic migration rollback, negative authorization and private asset exposure; separate owner credential/BAA gates. | planned |
| OA-C01 | OA-B12 | Service and pricing register | app/lib/owner-catalog-approval.mjs; app/catalog.json; owner UI/API | Wire versioned draft services, retail prices, approval trail and disabled sale flags; unapproved items not purchasable. | planned |
| OA-C02 | OA-B12 | Inquiry register | app/lib/business-service.mjs; app/lib/notification-outbox.mjs; owner/staff UI | Persist nonclinical fake inquiry lifecycle, assignment, followup and access rules; no clinical details. | planned |
| OA-C03 | OA-B12 | Tasks and exceptions | app/lib/workflow-rules.mjs; business operations; private UI | Persist assignment/complete/reopen, overdue, exception queue and audit; verify role limits. | planned |
| OA-C04 | OA-B07, OA-B12 | Scheduling capacity | app/lib/booking-capacity.mjs; app/lib/reservation-store.mjs; app/lib/staff-reservation-service.mjs | Integrate provider/room overlap exclusion, timezone, concurrent requests, cancellation/rebooking; never confirm from a suggestion. | planned |
| OA-C05 | OA-C04 | Reservation lifecycle API | app/lib/staff-reservation-http.mjs; app/lib/reservation-transitions.mjs; server | Wire protected review/confirm/decline/complete/cancel/no-show with compare-and-swap and authorization tests. | planned |
| OA-C06 | OA-C05, OA-B13 | Appointment board | app/prototypes/owner-interactive.html; private UI; API | Connect authorized fake data with day/week view, filters and truthful status/error states; verify refresh persistence. | planned |
| OA-C07 | OA-C02, OA-C05 | Notification outbox | app/lib/notification-outbox.mjs; functions/api/appointment-request.js; tests | Implement synthetic queue/dedupe/retry/dead-letter and approved-destination abstraction; no real email/SMS; verify no false confirmation. | planned |
| OA-C08 | OA-C01, OA-B12 | Invoicing | app/lib/invoice-pricing.mjs; app/lib/postgres-invoice-creates.mjs; owner UI | Wire draft/issued/paid/partial/void, approved discounts, integer cents, tax placeholders and immutable invoice snapshot. | planned |
| OA-C09 | OA-C08 | Manual cash/check and receipts | app/lib/reconciliation.mjs; app/lib/postgres-payment-reconciliation.mjs; UI | Persist synthetic payments, receipts, partial payments, duplicate prevention and roles; no card secrets. | planned |
| OA-C10 | OA-C09 | Refunds and corrections | app/lib/transactional-business-service.mjs; payment reconciliation; UI | Require approval, reason, audit, partial/refund ceilings and separation of void/refund; mock funds only. | planned |
| OA-C11 | OA-C09 | Deposits and A/R | app/lib/owner-read-service.mjs; app/lib/owner-read-sql.mjs; UI | Reconcile cash/check deposits, partial matching, outstanding receivables and orphan differences without fictitious bank sync. | planned |
| OA-C12 | OA-B12 | Operating expenses and receipts | app/lib/owner-expense-report.mjs; business write stack; UI | Persist expense category, vendor, receipt metadata, recurring expense and approval; cents, no double count. | planned |
| OA-C13 | OA-C12 | Mileage and reimbursements | app/lib/staff-operations.mjs; business schema; UI | Persist fake business trip purpose/distance, approval and policy reference; no continuous GPS; restricted export. | planned |
| OA-C14 | OA-B12 | Inventory | app/lib/inventory-control.mjs; business write stack; UI | Persist stock receiving/consumption/corrections, reorder and lot/expiry where applicable; prevent negative stock and cross-tenant leakage. | planned |
| OA-C15 | OA-C14 | Vendors and purchasing | app/lib/purchasing-controls.mjs; app/lib/vendor-purchase-report.mjs; UI | Wire partial receipts, corrections, quantity/amount checks and stock/liability consistency. | planned |
| OA-C16 | OA-C15, OA-C12 | Accounts payable | app/lib/accounts-payable.mjs; business API/UI | Persist vendor liabilities, partial settlements and corrections; reject duplication and reconcile expenses. | planned |
| OA-C17 | OA-C11, OA-C12, OA-C16 | Owner financial overview | app/lib/owner-dashboard-backend.mjs; app/lib/owner-dashboard-report.mjs; app/lib/owner-read-stack.mjs | Replace fake preview metrics with authenticated synthetic server totals; reconcile revenue, fees, expenses, cash vs profit and receivables. | planned |
| OA-C18 | OA-C17 | Period reports and exports | app/lib/owner-period-report.mjs; app/lib/reporting-periods.mjs; app/lib/business-csv.mjs | Wire Pacific day/week/month/quarter/year/custom periods; check totals, incomplete data and CSV formula injection. | planned |
| OA-C19 | OA-C17, OA-C14 | Service profitability/COGS | owner reports; invoice pricing; inventory modules | Link revenue, discounts, refunds, product usage and actual recorded COGS; unknown costs visible; no double count. | planned |
| OA-C20 | OA-C19 | Business KPIs and marketing | app/lib/owner-metrics.mjs; dashboard; reports | Test category revenue, repeat visits, inquiries/conversion, marketing ROI only with actual attribution; membership KPIs from verified data later. | planned |
| OA-C21 | OA-B13, OA-C02, OA-C03 | Administration and communications | app/lib/business-navigation.mjs; protected UI; permissions | Wire grouped Today/Business/Operations/Communication/Admin, settings, approved nonclinical documents/messages and audit search. | planned |
| OA-C22 | OA-C06, OA-C07, OA-C10, OA-C13, OA-C16, OA-C18, OA-C20, OA-C21 | Business workflow system gate | private UI/API; browser tests | Exercise synthetic inquiry to appointment to invoice/payment/expense/stock/report, reload and role denial on mobile/desktop; no imaginary live operation. | planned |
| OA-D01 | OA-B12 | Staff roster and roles | app/lib/staff-operations.mjs; portal permissions; UI | Persist synthetic employee status, scope, role history and offboarding; owner/manager authorization. | planned |
| OA-D02 | OA-D01 | Shift calendar persistence | app/lib/staff-calendar.mjs; app/lib/staff-availability.mjs; UI | Wire shift add/edit/cancel, overlap, Pacific zone, DST and overnight; persistent reload. | planned |
| OA-D03 | OA-D02 | Availability and leave | app/lib/staff-leave.mjs; app/lib/staff-calendar.mjs; UI | Wire weekly/monthly views, employee self-service availability/leave and approval; coverage and unauthorized edit tests. | planned |
| OA-D04 | OA-D01 | Time clock and break events | app/lib/staff-clock.mjs; app/lib/staff-clock-corrections.mjs; UI | Persist clock in/out and actual meal/rest events; immutable originals; prevent overlap and open/duplicate events. | planned |
| OA-D05 | OA-D04 | Time corrections | app/lib/staff-clock-corrections.mjs; app/lib/staff-timesheets.mjs; UI | Wire missed punch/missing or removed break/corrected timestamp with reason and approval; chronology and audit tests. | planned |
| OA-D06 | OA-D05 | Timesheets and amendments | app/lib/staff-timesheets.mjs; app/lib/staff-hours-report.mjs; UI | Persist submit/approve/reject/amend/effective version; deny stale approvals, uncovered hours and duplicates. | planned |
| OA-D07 | OA-D06 | Pay rates and workday configuration | app/lib/staff-pay-rates.mjs; app/lib/staff-labor-cost.mjs; UI | Integrate effective-dated fake rates, classification, configured workday/week; unresolved rate/classification blocks estimates. | planned |
| OA-D08 | OA-D07 | California overtime and double-time draft | focused payroll policy module; staff labor tests | Use current official California guidance to draft configurable rules for daily/weekly/seventh-day nonexempt cases, avoid double count and fail closed for exemptions/alternative schedules; review before use. | planned |
| OA-D09 | OA-D08 | Meal/rest and premium review draft | staff clock/labor modules; tests | Flag break timing, exceptions, waivers and premium review; synthetic boundaries; never auto-deduct or assume waiver; professional approval gate. | planned |
| OA-D10 | OA-D08, OA-D09 | Gross wage estimates and payroll-prep export | app/lib/staff-labor-cost.mjs; app/lib/staff-hours-export.mjs; app/lib/staff-labor-export.mjs | Separate base/OT/DT/unknown premium cents; reconcile approved hours and corrections; block incomplete output; not payroll filing. | planned |
| OA-D11 | OA-D10, OA-C17 | Labor costs in financial dashboard | owner reports; staff labor modules | Integrate scheduled/actual estimates, unresolved totals and variance; payroll tax/benefit liabilities separate; no duplicate expense. | planned |
| OA-D12 | OA-D03, OA-D11 | Staff/payroll browser gate | protected UI; browser tests; export fixtures | Synthetic schedule to clock to correction to approval/export, mobile self-service and owner-only pay; no real pay data or payroll. | planned |
| OA-E01 | OA-B12, OA-C01 | Membership policies and catalog | app/catalog.json; app/lib/membership-operations.mjs; tests | Reconcile plan entitlements and discounts, eligibility and NAD+ separate; no automatic expiry or live payment. | planned |
| OA-E02 | OA-E01 | Payment-backed grants and FIFO | app/lib/grant-selection.mjs; app/lib/ledger.mjs; app/lib/benefit-history.mjs; SQL tests | Issue from verified paid periods only; scoped earliest-expiring eligible grant; duplicate/unpaid/refunded/inactive denial. | planned |
| OA-E03 | OA-E02 | Retained benefit history and legal recovery | app/lib/benefit-history.mjs; app/benefit-history.draft.sql; tests | Persist immutable issue/redeem/reverse/restore and proposed expiry events; no forfeiture; separate protected paid value and retained history. | planned |
| OA-E04 | OA-E03 | Member APIs | app/lib/member-benefits-handler.mjs; app/lib/member-order-history-handler.mjs; server | Local protected own-account benefit/receipt/history status, member scope and IDOR denial; no billing. | planned |
| OA-E05 | OA-E04, OA-B13 | Member portal | member-preview.html reference; private UI; API tests | Show account, membership, balances/history, appointments, receipts and truthful billing placeholders; persistence and access denial. | planned |
| OA-E06 | OA-E04, OA-B09 | QR issuance and rotation | app/lib/qr-token.mjs; app/qr-checkin-schema.draft.sql; tests | Server-only opaque random token, hashed storage, short lifetime, revoke/rotate; no identity/PHI; synthetic concurrency. | planned |
| OA-E07 | OA-E06 | Staff QR scan and manual fallback | staff-preview.html reference; app/lib/checkin-policy.mjs; staff API/UI | Protected scanner/manual path, two-identifier verification only in approved environment; reject replay/expiry/rate abuse. | planned |
| OA-E08 | OA-E07, OA-E03 | Atomic redemption and reversal | app/redemption-integrity.draft.sql; app/lib/staff-membership-sql.mjs; app/lib/membership-operations.mjs | Tenant/member-scoped atomic consumption; idempotency, paid and independently authorized clearance, audited reversal; synthetic concurrency. | planned |
| OA-E09 | OA-E08, OA-E05 | Membership owner dashboard | owner dashboard; membership operations; reports | Wire renewal failures, status, credit liability, exceptions, audited recovery and MRR/churn; no live events. | planned |
| OA-E10 | OA-E09 | Renewal/cancellation protections | membership UI/API; legal draft; tests | Sandbox consent version and acknowledgment, accessible cancel, notices/refund states; no legal claims or live enrollment/expiry. | planned |
| OA-E11 | OA-E10 | Membership system gate | private UI/API/DB tests | Synthetic paid period to grant to QR to check-in to clearance to redemption/reversal; isolation, replay, failure and retained history proof. | planned |
| OA-F01 | OA-E01, OA-B07 | Stripe checkout eligibility | app/lib/checkout-policy.mjs; app/lib/paid-checkout-policy.mjs; app/lib/neon-catalog-loader.mjs | Reconcile currently restricted add-on scope, ceilings and approved SKU/server price; reject unsupported live/clinical/membership transactions. | planned |
| OA-F02 | OA-F01 | Hosted test sessions | app/lib/stripe-test-session.mjs; app/lib/checkout-service.mjs; app/lib/checkout-http-handler.mjs | Mock/sandbox-only keys, amount/currency, return origin, idempotency and no PHI metadata; no merchant credentials. | planned |
| OA-F03 | OA-F02 | Signed webhook verification | app/lib/webhook-signature.mjs; app/lib/stripe-webhook-handler.mjs; app/lib/stripe-events.mjs | Verify raw signature, timestamp, duplicate/distinct event, out-of-order, cross-order/account denial; authoritative success only. | planned |
| OA-F04 | OA-F03 | Payment transaction integration | app/lib/neon-checkout-adapters.mjs; app/migrations/006* through 012*; SQL tests | Synthetic reservation ceilings, failed/expired checkout, refund/dispute and reconciliation; rollback and no duplicate credit. | planned |
| OA-F05 | OA-F04, OA-E10 | Recurring billing and customer portal sandbox | membership/Stripe test adapters; tests | Implement or verify fake renewal/fail/cancel/pause, consent, hosted portal and event reconciliation; live remains disabled. | planned |
| OA-F06 | OA-F04, OA-C11 | Payout and fee reconciliation | owner reports; Stripe event ledger; UI | Synthetic online/Terminal/manual cash/check, fees, refunds/disputes and unmatched deposits; no actual Terminal connection. | planned |
| OA-F07 | OA-F05, OA-F06 | Payment system gate | app/tests/signed-checkout-lifecycle.test.mjs; checkout integration suite | Full synthetic signed checkout and recovery; approved opt-in development DB rollback test separate human gate if not available; never claim real integration from mock. | planned |
| OA-G01 | OA-A10, OA-B12 | IV formulation evidence register | app/iv-evidence-review.json; app/anazao-product-catalog.json; app/iv-combination-policy.json | Reconcile exact formulation/SKU and evidence status; unknown/expired remain blocked; no new clinical approvals or recommendations. | planned |
| OA-G02 | OA-G01 | Same-bag/same-line safety | app/lib/same-bag-engine.mjs; app/lib/formulation-expander.mjs; app/lib/iv-safety.mjs | Verify deny by default, exact source/constraints, policy version, every pair, unknown evidence and separate glutathione push; synthetic tests only. | planned |
| OA-G03 | OA-G02, OA-E08 | Clinical clearance enforcement | staff API; portal permissions; IV evaluator; tests | Require clinician authorization plus approved policy before ordering/administration/redemption; MA/owner cannot override; no real patient data. | planned |
| OA-G04 | OA-G03 | Practice Fusion boundary | PRACTICE-FUSION-CLINICAL-PLAN.md; protected API contract; mock adapter | Keep charts, consent, diagnosis and screening in approved EHR; minimal authorized status adapter, mock deny/failure; no live cross-practice access. | planned |
| OA-G05 | OA-G04 | Clinical review package | clinical register; approval checklist; test evidence | Record formulation-specific evidence gaps, provider scope and EHR questions; clinician/pharmacist review required; no simulated signoff. | planned |
| OA-H01 | OA-A15, OA-C14 | Retail catalog/stock | shop.html; shop.js; app/catalog.json; inventory API/UI | Keep NEOCUTIS reference catalog no-sale; reconcile SKU/stock and imagery rights; no fictitious stock or approved pricing. | planned |
| OA-H02 | OA-H01, OA-C08 | Retail orders and fulfillment sandbox | order/invoice modules; private UI; tests | Synthetic cart/order, stock reservation, pickup/shipping/tax placeholders, cancel/return/inventory correction; no actual sales. | planned |
| OA-H03 | OA-H02 | Retail workflow gate | retail runbook; UI; tests | Verify synthetic fulfillment, returns and stock; document reseller authorization, prices, taxes and shipping owner dependencies. | planned |
| OA-I01 | OA-B12 | Business archive classification | BUSINESS-OPERATIONS-BACKUP-PLAN.md; app/lib/export-manifest.mjs | Define allowlisted business vs clinical records, integrity hash, owner role, encrypted storage and retention; no credentials. | planned |
| OA-I02 | OA-I01 | Synthetic backup and restore | backup module; export manifest; local DB fixtures | Create fake-data encrypted archive, validate manifest, reject tampering, restore to isolated DB; no live data or external bucket. | planned |
| OA-I03 | OA-I02 | Backup Center | owner UI; backup API; tests | Show verified job status/failure, monthly archive, restore evidence and restricted actions; no fictitious backups. | planned |
| OA-I04 | OA-B15, OA-I03 | Monitoring and incident response | server logging; security runbook; tests | Redacted health/audit/failure alerts, rollback/runbook and negative leakage tests; no real PHI or card details. | planned |
| OA-I05 | OA-A16, OA-B15, OA-C22, OA-D12, OA-E11, OA-F07, OA-G05, OA-H03, OA-I04 | Cross-system integration/security gate | all private UI/API/DB; tests | Verify role/tenant, injection, CSRF, replay, payment, clinical gates, asset isolation, browser and recovery; separate remediation tasks for defects; full exact-SHA CI. | planned |
| OA-I06 | OA-I05 | Release candidate and owner operating manual | LAUNCH-CHECKLIST.md; PRODUCTION-DEPLOYMENT-CHECKLIST.md; app/OWNER-OPERATIONS-RUNBOOK.md | Assemble exact SHA, test matrix, synthetic end-to-end walkthrough, rollback and residual risk; independent architect review, no production publish. | planned |
| OA-J01 | OA-I06 | Legal and clinical approvals | LEGAL-COUNSEL-REVIEW.md; MEMBERSHIP-TERMS-ATTORNEY-DRAFT.md | Obtain actual professional entity/scope, contract, renewal/expiry/refund/gift-value, privacy, clinical policy and marketing approvals; owner/counsel/clinician required. | human_approval_required |
| OA-J02 | OA-I06 | Dedicated hosting, identity, DB and BAAs | app/NEON_INTEGRATION_RUNBOOK.md; deployment checklist | Owner verifies dedicated accounts, security/BAAs, backups, MFA, environment secrets and authorized development DB rollback; no production records without approvals. | human_approval_required |
| OA-J03 | OA-I06 | Merchant and retail onboarding | payment and retail checklist | Owner approves Stripe merchant eligibility/sandbox credentials, Neocutis resale/stock/tax/shipping; actual transactions remain disabled. | human_approval_required |
| OA-J04 | OA-I06 | Cloudflare, DNS and notification setup | PRODUCTION-DEPLOYMENT-CHECKLIST.md; wrangler.toml | Owner verifies Worker revision/domain/TLS, DNS/email continuity, IONOS cancellation only after safe transfer, approved notification endpoint and secrets; authorized synthetic receipt only. | human_approval_required |
| OA-J05 | OA-J01, OA-J02, OA-J03, OA-J04 | Staging live acceptance and review | launch checklist; all gate evidence | Authorized staging tests using fake records; independent security review and staff training; fix blockers and verify exact approved SHA. | human_approval_required |
| OA-J06 | OA-J05 | Production release approval and rollout | production checklist; review record | Explicit owner approval and approved SHA, backup and rollback; separate activation decisions for payments, patient data, forfeiture and retail; verify live smoke, no launch claims until proven. | human_approval_required |
 
## Auto Continue execution waves
First wave A01–A05 uses revised exact deliverable/write-path contracts and unique real regression tests, existing Static audit workflow ID 428259083 and revised governance/checkpoint blobs. Load [PROJECT_CONFIG.json](app/governance/auto-continue/PROJECT_CONFIG.json) with project Orange Aesthetics, repo lotuseater97-droid/orangeaesthetics.com, branch orange-completion. Earlier queue text is historical; active dependency/artifact authority is the registry.
 
## History (retained verbatim; not a second active queue)

# Orange Aesthetics — Execution Work Order

**Date:** 2026-11-22  
**Authority:** MASTER-PLAN.md; IV-MEMBERSHIP-APP-SPEC.md; OWNER-DASHBOARD-SPEC.md; LAUNCH-CHECKLIST.md; app/README.md.
**Method:** Read full master plan and relevant specification, inspect source, implement small independently reviewable commits, update status, and test before claiming functionality. This document is a resumable task queue, **not an unattended background job**.

## Ground rules
1. Preserve ivory/sea-glass branding, Orange address/phone and Pacific hours (Mon–Fri 8–5, Sat 8–2, Sun closed).
2. Three distinct experiences: **member**, **staff**, **owner**. Staff QR scanning does not grant financial or clinical privileges. Owner may view operational reports and manage roles but cannot bypass clinical authorization.
3. Separate QR for guest public catalog from private member QR. Member QR is short-lived, opaque, revocable, and contains no identity or medical information.
4. Stripe selected but not configured. No PHI in Stripe or analytics; no weight-loss pricing on public pages. Clinic medical screening is separate from payment.
5. Every work item records acceptance criteria, evidence, tests, blockers and rollback. No production launch until compliance, account connections and verification.

## Ordered queue

| ID | Priority | Work item | Acceptance evidence | State |
|---|---|---|---|---|
| W01 | P0 | Reconcile master plan and specs; create execution ledger | This work order and master-plan link | Complete |
| W02 | P0 | Design roles, permissions and separation of duties | Pure permission matrix + test source committed; server enforcement pending | Scaffold complete; untested |
| W03 | P0 | Define member QR lifecycle, check-in and redemption state machine | Draft schema, state guards and test source committed; transaction design pending | Scaffold complete; untested |
| W04 | P0 | Build auth and session architecture | API contract and pure access guards drafted; dedicated backend, sessions and MFA not deployed | Design complete; implementation blocked |
| W05 | P0 | Build protected membership/credits APIs | Added member-scoped paid subscription checks and approved reversal handling; production must require scope and server-derived inputs | Policy expanded; blocked: W04 |
| W06 | P0 | Implement QR issuance, scan, verify and atomic redemption | Added draft QR uniqueness, idempotency and redemption constraints; protected transaction/API still pending | SQL draft; blocked: W04/W05 |
| W07 | P0 | Connect Stripe sandbox and webhook reconciliation | Signed webhooks, duplicate event tests, refunds, portal and no PHI | Blocked: merchant onboarding/terms |
| W08 | P1 | Build authenticated member UI | Actual credits, appointments, QR and billing from protected APIs | Blocked: W04–W07 |
| W09 | P1 | Build authenticated staff UI | Check-in, benefits, visit queue, safe redemption/reversal | Blocked: W04–W07 |
| W10 | P1 | Build authenticated owner UI | Reports, audit, inventory, membership and role administration | Blocked: W04–W07 |
| W11 | P1 | Secure appointment notifications | HTTPS delivery, rate limits, test receipt, privacy review | Blocked: provider/secrets |
| W12 | P1 | Enforce IV ordering review server-side | Clinical evidence signoff; unverified combinations not auto-orderable | Blocked: clinical approval |
| W13 | P1 | Public website QA | Links, accessibility, mobile, copy, hours, photos, SEO | Open |
| W14 | P2 | NEOCUTIS retail fulfillment | Authorized resale, inventory, tax/shipping/returns | Blocked: retailer approval |
| W15 | P0 | Prelaunch security, compliance and disaster recovery | Independent test, BAAs, backups, monitoring, rollback | Blocked: live infrastructure |

## Execution protocol
- **Inspect:** master plan and specific existing source before edits; preserve decisions.
- **Implement:** commit smallest coherent changes to main only if non-destructive and clearly labeled draft; use staging/feature branches for risky migrations.
- **Verify:** run Node tests in a checked-out repository when available; for remote-only commits mark tests **not run**. Never infer deployed status from GitHub.
- **Document:** append concise progress to MASTER-PLAN.md; update this queue on meaningful milestones.
- **Resume:** choose first unblocked item, then work downward. Do not repeatedly re-research without checking existing source and evidence logs.

## Immediate deliverables
- Draft role permission model for member/staff/owner plus clinician and manager scopes.
- Draft QR token/check-in/visit schema extension (unapplied).
- Unit tests for permission and state transitions.
- Update master plan to reflect current QR demo and three distinct portal previews.

## Progress log — 2026-11-22
- Created pure role/permission model, check-in transition guards, QR credential/check-in schema draft and test source. These are **not** production authorization or an operational database.
- Next unblocked step: inspect checkout/member UI and add more testable static design; live authenticated functions remain gated by dedicated backend, contracts and secure deployment.

## Progress log — 2026-11-22 (continued)
- W04: Created `app/PORTAL-API-CONTRACT.md` detailing member, staff, clinician and owner endpoints; opaque QR lifecycle, MFA, audit and transactional redemption. **Contract only.**
- W04/W05: Added `app/lib/portal-access.mjs` with pure fail-closed action/self-access guards and `app/tests/portal-access.test.mjs` with isolation and MFA test cases. **Not deployed; tests not executed.**
- Remaining immediate work: run the full Node test suite in an actual checkout, design durable transaction migration, select/provision dedicated backend with compliance review, and wire authenticated portals only after gates.

## Progress log — QR credential security (2026-11-22)
- Added `app/lib/qr-token.mjs` using Node cryptographic random generation, SHA-256 hash storage helper, constant-time comparison and strict 60-second validity window. These are pure server-side helpers; **not connected to browser or database**.
- Added `app/tests/qr-token.test.mjs` for uniqueness, matching, malformed input, expiry, revocation and consumption. **Not executed**.
- Next: protected transaction to atomically consume token, verify role and create audited check-in; independent authorization and clinical gates required.

## Progress log — ledger integrity (2026-11-22)
- W05: Added `app/lib/grant-selection.mjs` and `app/tests/grant-selection.test.mjs` for deterministic earliest-expiring, paid, unspent credit selection. Pure helper only; database state is authoritative.
- W06: Added `app/redemption-integrity.draft.sql` with unique QR/check-in constraints, reversal record and idempotency record drafts. This is **unapplied**, requires review of schema evolution and transaction locking, and is not an API.
- No live credit deduction, authenticated login, Stripe integration or real patient QR operation. Tests committed but **not executed**.

## Progress log — member isolation and reversal policy (2026-11-22)
- Strengthened `app/lib/grant-selection.mjs` with optional authenticated-member scoping through server-verified active paid subscription records and separate approved reversal events. Legacy unscoped mode remains for existing tests; **must not be used in production APIs**.
- Added tests for cross-member isolation, unpaid/inactive subscriptions, unapproved reversal flags and missing subscription scope. **Not run**.
- Next: remove legacy unscoped entry point before any API integration, implement transaction-safe SQL and verify test suite in checkout.


## Membership rollover legal gate — 2026-11-22
- Owner preference: **90-day rollover** of unused monthly benefits. **Proposed only; not legally approved.** Do not implement automatic forfeiture, advertise enforceable expiry, or enable billing until California counsel classifies each paid service credit versus truly free promotional benefit.
- California Civil Code 1749.5 gift-certificate restrictions and exceptions require review; April 1, 2026 statutory change must be checked. Source: https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?sectionNum=1749.5.&lawCode=CIV
- California Automatic Renewal Law BPC 17602: express consent, clear terms, retainable acknowledgment, consent record retention, annual reminders, online cancellation and fee-change notices. Source: https://oag.ca.gov/node/608083
- Medical Board corporate-practice and medical-spa ownership/clinical control: https://www.mbc.ca.gov/Licensing/Physicians-and-Surgeons/Practice-Information/default.aspx
- Counsel to review: medical-practice entity and NP/physician supervision/authorization, clinical eligibility and refund when unsuitable, HIPAA/payment separation and BAAs, package vs gift-card treatment, cash-out rights, cancellation and refund policy, advertising, sales tax and consumer privacy.
- **System rule pending legal signoff:** retain original grant issuance/payment/expiry records; support separate non-expiring prepaid-value ledger if legally required; never erase historical grants; provide member-visible terms and audit trail.

## Progress — Wellness discount scope (2026-11-22)
- Owner decided Wellness $99/month should provide 15% off eligible Orange Aesthetics services and retail, rather than IV-only. Updated public membership description, detailed membership specification and master plan.
- Proposed 90-day rollover is visible as pending legal approval; no automatic expiration or live discount processing. Higher-tier discount scope and exclusions remain to be confirmed.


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


### Public website QA — 2026-11-26
W13: Hardened static audit against browser-normalized active URL schemes (d631548); added regression cases (e45e971). Committed to main; CI execution and live deployment not verified. W13 remains open for mobile/browser QA. No production payment or clinical gates changed.


## Progress — 2026-11-26: staff appointment transport
- Added `app/lib/staff-reservation-http.mjs` and `app/tests/staff-reservation-http.test.mjs` in commits `7c959b0` and `f0755f3`. The private HTTP adapter composes existing reservation create/transition transactions with strict request/MFA/origin validation and sanitized responses. **Disabled by default, not routed or deployed.**
- Tests: GitHub Actions run 45898512010 was in progress at documentation time; local clone could not resolve github.com, so do not count as locally tested. Review CI result before declaring tested.
- W09: server-side appointment HTTP foundation added; authenticated staff UI remains blocked by approved identity, role mapping, RLS/migrations, and deployment security gates.
- Next smallest unblocked task: implement and test trusted server-side staff session identity adapter and tenant-scoped appointment read model; do not turn on live endpoints.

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

2026-11-26: Inline purchasing forms and receipt/invoice amount history committed (6038e38). Next: correction records, vendor summaries, browser QA and CI verification. Production gates unchanged.

### Purchasing corrections — 2026-11-26
Synthetic owner dashboard now records reasoned voids separately from original receipts/invoices, excludes voided entries from reconciliation, and rejects duplicate voids (b902419). Regression coverage committed (5fb1d6d); CI and browser QA pending. Next independent task: vendor-level purchasing summaries. No durable database audit or live payment activation.

### Vendor purchasing summaries — 2026-11-26
Implemented organization/vendor grouped commitments, pending approvals, received/invoiced totals, unreceived amounts and ready-for-review amounts (82026ed, 95d2adf), with regression tests. Synthetic dashboard only. Invoice totals are not unpaid balances; actual AP requires vendor payment records. CI/browser verification pending. Next: vendor payment record design and staff scheduling interface. No production activation.

### Accounts payable projection — 2026-11-26
Implemented read-only vendor invoice balances from scoped settled payment records (0b24fa3), five regression tests (2b65412), and synthetic purchasing dashboard balance view. Demo has no payment records yet; next add simulated settlement entry and staff scheduling. No live payment execution, database migration, or verified CI/browser run.

2026-11-26: Vendor settlement demo committed (e6456e0), with payment history and invoice void protection. Next staff scheduling workspace; CI/browser verification pending. No live activation.

2026-11-26: Staff schedule prototype committed (22c3580). Next business timezone, shift edits/cancellation and calendar filtering; CI/browser QA pending.

### Pacific staff scheduling — 2026-11-26
Added America/Los_Angeles wall-clock conversion, UTC storage and local display (8b60ac3, d741cc5). Ambiguous fall-back and nonexistent spring-forward inputs rejected rather than guessed. Regression tests committed; CI/browser QA pending. Next shift editing/cancellation and weekly calendar. Synthetic only.

2026-11-26: Shift editing/cancellation and change history committed (c8e6921). Next weekly calendar and availability. CI/browser QA pending.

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

### Reproducible dependency installation — 2026-11-27
Scope: generate npm lockfile from existing app manifest, verify clean installation and update CI to use npm ci where applicable. No production activation. Status: started; next generate lockfile.

Dependency checkpoint: Node v22.16.0 available; app/package-lock.json absent (404). npm install --package-lock-only --ignore-scripts failed with EAI_AGAIN resolving registry.npmjs.org. No lockfile generated; do not switch CI to npm ci yet. Next independent task: inspect public robots/sitemap consistency without changing production activation gates.

### Public sitemap audit scope — 2026-11-30
Started: inspect sitemap, robots, canonical and indexing directives; correct confirmed inconsistencies and test without enabling production payments or patient data collection. Next: inspect listed public pages and audit tooling.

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

## Reviewed financial close preparation and retained staff offboarding — continuation 2026-12-09 Pacific

Starting checkpoint afa0c6acce2ac9a9bedf5f011193f5f815b9b657: requested portal 48380150413 and public browser 48380150254 passed. Previously verified payroll and operational functionality was preserved.

At 393af05, implemented owner-only retained financial close preparation for completed historical ranges up to 366 days. Reuses dated reporting, recognition movements, cash evidence, expenses, cost coverage and current approved payroll; one repeatable-read snapshot binds the partial report and current-source fingerprints. Explicit exception metrics cover draft/submitted expense review, undated expenses, unsupported manual receipt recognition/refunds, missing settlement links, unresolved refund attribution, membership recognition, physical returns, unknown/unaligned retail and IV costs, supplier and fee coverage, gross payroll matching, intersecting workweeks without current approval, invoice discrepancies and capital/unclassified costs. Current global evidence is deliberately conservative and may invalidate a historical preparation after later unrelated financial changes; no period locking or final profit is claimed. Retained revision snapshots and current stale detection, conflict/replay checks, owner-only review and browser-role denial passed. No additional financial entries or cost deductions. Actual statements, tax/employer costs and accounting-policy approval remain external gates. Foundation 48382884731, checkout 48382884650 (hosted skipped), static 48382884799, public 48382884609 and portal 48382884669 passed.

At 81f2dc9, persisted explicitly owner-reviewed revocation of fixed synthetic staff access using existing oa_team_members.active. Subsequent requests with old fixture tokens are denied by server authorization, including after runtime restart. No automatic termination of in-flight requests, real identity-provider revocation, role elevation, owner revocation, or re-enrollment. Availability remains independent of access. Retain open task/appointment and payroll obligations; new task assignments reject revoked staff, existing open tasks support reviewed reassignment retaining previous assignment evidence. New synthetic schedule slots exclude revoked fixture clinician; confirmation of an existing under-review reservation for that clinician is rejected; no automatic cancellation or reassignment of existing reservations. Foundation 48383529125, checkout 48383528872, static 48383528913 and public 48383528924 passed. Portal 48383528908 found the prior roster test's ambiguous summary locator after adding the second review control; scoped the locator to the operational roster in daa9162.

At daa9162, added owner-reviewed historical correction requests and closed-workweek preparation for revoked staff, never represented as employee attestation. Original clock and approval evidence stays in existing tables, owner attribution and reason retained. Owner cannot prepare on behalf of an active employee; current time digest, closed-week and existing exception requirements apply; separate explicit wage/premium approval still required. No payroll disbursement or final wage compliance claim. Owner audit projects close preparation and actual submission actor metadata from retained records. Foundation 48383799543 passed 738 application/policy, eight additional, 37 mandatory disposable database integration tests (783 passed total, zero failures, one policy skip). Checkout 48383799522 (hosted skipped) and static 48383799523 passed. Portal 48383799493 had passed expanded member browser controls and was running guest retail at recording; public 48383799406 was still running.

At 051ee86, added targeted real Chromium paid-rest insert/replace/remove and unchanged paid-hour checks, close review and stale revision workflow, active browser session revocation, retained task handoff and owner-prepared inactive-staff payroll journey. Latest foundation 48384060592, static 48384060217, public 48384060227 and portal 48384060110 running at recording. Do not claim new targeted browser success until inspected. Previous paid-rest integration remains verified. Targeted scheduling handoff/confirmation denial browser coverage still outstanding.

Next: verify current expanded browser and other requested runs, fix actual functional failures only. Continue remaining supported accounting exception handling, including exact manual receipt recognition evidence, retained paid-expense date corrections where supportable, merchant settlement/deposit evidence and incomplete financial classification; use existing ledgers with no duplicate deductions. Continue supported employee/operational handoff and persistent workspaces without inventing real identity, staff onboarding or payroll policy. Prior Stripe tooling restriction remains unresolved; do not bypass or substitute paid infrastructure. Real identity proof, actual statements, hosted database credentials, real payroll and accounting approval remain separate gates. Keep production payments, real payroll disbursement, actual supplier orders, real customer/employee data, marketing, automatic credit expiration, customer self-scheduling and unapproved clinical treatment disabled. No production deployment.

## Retained manual recognition, expense corrections, synthetic deposits and appointment handoff — continuation 2026-12-09 Pacific

Starting checkpoint bebabe060a3030e6d0959ed0fdacc30f9dfbafb4: requested expanded portal 48384060110, public browser 48384060227 and preceding portal 48383799493 all passed. Paid-rest corrections, retained close revisions, fixture access revocation, task handoff and inactive-employee payroll browser acceptance verified. No redundant implementation of previously verified functions.

At f2ac836, added owner-reviewed manual synthetic receipt recognition with exact receipt and current invoice validation; retained earned/deferred revisions and separate date-cutoff recognition movement. Existing receipts remain the cash ledger. Added reviewed date correction or missing-date evidence for paid expenses, preserving original payment date/record; ordinary classification review for originally other/equipment expenses, excluding inventory, payroll, fee and unsupported capital-policy changes. Current effective reporting view references retained business actions rather than creating duplicate financial entries. Period/cumulative reports and close exceptions reflect current evidence; reviewed expense corrections are not locked-period accounting. Foundation 48385176068, checkout 48385176107, static 48385176324, public 48385175843 and portal 48385176137 passed.

At 3973f4b, added owner-reviewed synthetic net deposit batches linked to existing verified commerce payments, retained refund events and current fee allocations. Whole-payment net-to-date reconciliation only, with exact statement net/date, synthetic reference, unique current claims, retained revisions/release, stale detection after refund or fee changes and no new cash, expense or profit posting. Not a representation of actual provider payout timing, split payouts, negative adjustments, actual merchant fees or bank deposits. Current coverage feeds close exception metrics. Foundation 48385697955, checkout 48385698284, static 48385698007, public 48385698128 and portal 48385698030 all passed.

At 2e9178e, implemented explicit reviewed same-time appointment handoff by owner/manager for a revoked fixture provider. Existing appointment/reservation identity, time and status remain; original provider/room assignment and reason retained in existing reviewed action register. Replacement pair must be available under existing schedule policy and exclusion constraints; no arrived visits, automatic rebooking, treatment clearance or actual communication. Revoked provider excluded from new slots, existing under-review confirmation denied, callback replay returns current existing appointment while respecting original booking identity. Integration verifies blocked conflicting replacement, exact replay, retained history after restart, new slots and confirmation denial. Foundation 48396715646 passed 738 application/policy, eight additional and 40 mandatory disposable integration tests (786 total passed, zero failures, one policy skip); checkout 48396715613 passed with hosted job skipped; static 48396715642 passed. Portal 48396715413 and public 48396715749 running at last inspection.

At eb1e34f, added visible retained deposit revision history and targeted actual Chromium controls for same-time staff handoff, manual receipt recognition revisions, paid expense date correction, ordinary expense classification, synthetic deposit matching/revision/release and unchanged original cash/expense counts. New browser acceptance pending: portal 48396907051. Foundation 48396907037, checkout 48396907019, static 48396907160 and public 48396907213 running at recording. Verify actual results before claiming targeted browser completion.

Next: verify current browser and other outstanding runs and fix observed functional failures only. Finish supported ordinary administrative and accounting exception workflows where still missing, especially retained manual receipt refund/correction evidence and exact recorded cash/check deposit reconciliation without new financial ledgers; distinguish synthetic whole-payment merchant rehearsal from actual payout/fee evidence. Review remaining highest-priority business functionality before adding discretionary features. Preserve original records and all existing approval and treatment restrictions. No actual statement, hosted DB credentials, real identity proof, tax/employer policy, real payroll or final accounting approval inferred. Prior Stripe tooling restriction remains unresolved; do not bypass. Keep production payments, actual payroll disbursement, supplier purchases, real customer/employee data, marketing, automatic credit expiration, customer self-scheduling and unapproved clinical treatment disabled. No production deployment.
