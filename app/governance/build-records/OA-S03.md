# OA-S03 / OA-S01 / OA-S02 / OA-S06 — isolated review candidate safety correction
Baseline 673b4b39a1780db4654f50ea12708be5d5f921ad. Explicit owner continuation on isolated review branch; not canonical ready-order dispatch, no registry promotion or receipt. Related audit P0-A/B/C. Scope: legacy IV helper and exact same-bag engine, policy draft and existing disposable single-base caller; ledger/selection/history/legacy read projection, catalog and additive fail-closed legacy SQL review migration plus disposable fixture integration; Worker and static asset exclusion; focused tests and requested milestone notes. Preserve original clinical policies, historical migrations, paid data and demo-only workflows. No clinical combination approval, forfeiture activation, payment, hosted writes or deployment. Acceptance: old IV helper cannot authorize; exact engine denies conflicting/current-invalid and sequential-only evidence; local synthetic single-base workflow stays functional; expiry default off for all balances and explicitly reviewed simulation cannot forfeit protected/unknown paid value; valid quantities, paid member scope, FIFO; both legacy redemption routines fail closed in disposable candidate and original records unchanged; preview direct/encoded/extensionless/HEAD blocked and public routes unaffected. Run exact-commit foundation/checkout/static/public/portal CI; separate actual hosted database and human gates remain. Rollback via isolated candidate revert to baseline, never restore weaker clinical/expiry path to live service. All new code must be verified, not treated as canonical task completion. User-approved review scope includes related integration/test paths not in older canonical row; no pinned registry changes.

First implementation slice: P0-A and P0-C. Retire legacy authorizer; use exact engine for disposable single-base only; deny conflicting evidence and separate push; explicit preview exclusions and Worker denial. Tests OA-S03/S06 added. Exact CI pending. Source blob evidence:
- app/lib/iv-safety.mjs: 8907de170fda8164bb8e136135436da52bb0e1ae
- app/lib/same-bag-engine.mjs: b37c4282a32829fb9eaf846da060cfc3cea058c0
- app/db/local-paid-iv-fulfillment.mjs: ad4877599f29d0bcba91fefd04bdc7e92323ccf6
- app/iv-combination-policy.json: 85db2d3d529b17bdd0526c5d11285f5b75bb23a8
- app/tests/iv-safety.test.mjs: 94cc45f22ebbc399c0ce05fb99d7c5200c084e05
- worker.mjs: d1d58356550cddbda19f49a9e391ba031e1cb980
- .assetsignore: e2be04376ea2062f74190793dd78d1375af49e66
- scripts/check-assetsignore.mjs: 2e0ae761682027a1d673fea7fe38977f21d87927

Second implementation slice: P0-B. Shared default-off expiry and FIFO policy, protected/unknown paid value, legacy read retained balance, proposed-only catalog, additive review SQL disables unsafe legacy redemption functions (no data updates). Historical migrations and recovered baseline unchanged. Focused tests and actual disposable history preservation/denial assertions added. New CI pending; no replacement redemption authorization claimed.
Baseline blobs:
- app/lib/ledger.mjs: c91ffefc6d14e59873d34ad339e7100e34df765d
- app/lib/grant-selection.mjs: 99ba3410541cbd5d89c91a52235faa474068ca86
- app/lib/benefit-history.mjs: a62e6308c91642fecc790c3c704dad462fad0fd5
- app/lib/membership-operations.mjs: 6e410d1ce25d9358d2522947fddaefc896255886
- app/lib/member-benefits-handler.mjs: 71e80576e359e829dad93d66104a9c46823768fe
- app/catalog.json: 3bbf7c48eb012610077746bf81f0c990e57781c5
- app/db/local-postgres-fixture.mjs: faeae407fc470641af1a5b8e9c853a46e3a14213
- app/tests/business.test.mjs: bcc076f87cb288c5e9d38a10c6400677695e83fb
- app/tests/benefit-history.test.mjs: 141ff759ff386a31d86aa23886f237b5a1f1f517
- app/tests/member-benefits-handler.test.mjs: 900510678f87eb16e2f03804eb4cb72570ad5b7a
- app/tests/local-postgres-integration.mjs: 516fb42146075256dd3f399db6fa045a66b50a59

## Safety remediation verified; next hosted browser acceptance — 2026-12-10 Pacific
Audit P0-A/P0-C implementation aec562565121aa717e49f4f1f8f4a2e91744380f passed foundation 48515594490 (746 unit/policy +16 database +44 member =806 passes, zero failures, one intentional skip). P0-B implementation 9fe4860157417953f01b5197fbb0acf53a093d8a passed foundation 48515764429 (job 149045296902, 751 policy +16 DB +44 member =811 passes, zero failures, one intentional opt-in skip), checkout 48515764443 local and static 48515764451; real Neon skipped, public/portal browser evidence pending at this check. P0-A legacy helper non-authorizing, same-bag exact engine denies conflicting evidence and separate push; disposable single-base rehearsal uses invented abstract exact formulation evidence, not clinical policy. P0-B pure default-off expiry policy, FIFO, protected/unknown value and quantity-aware history; 90-day proposal only, legacy HTTP history retains balances, additive disposable credit-expiry-policy.sql disables both unsafe legacy redemption routines, tested grant/redemption history preserved. Active approved canonical redemption remains gated. P0-C explicit Worker denial and root preview asset exclusions, focused route checks, local previews preserved. No production deployment, clinical/payment/expiry approval or existing-hosted mutation. Source corrections have passed foundation/static; do not claim full final release gate or historical registry completion. No canonical pins or task states changed.
