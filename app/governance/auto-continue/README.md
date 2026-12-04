# Complete Auto Continue execution pack

All 157 nonhuman tasks are present in 30 exact-schema profiles. Wave 1 starts with OA-A01. Each later wave is already authored, but NOT published ready. Each profile is below Classic's 28 pinned artifacts and 200-task caps. Existing active Static audit CI 428259083 runs all tests on every push; it will run the new repository-wide scanner and profile/evidence validator. Do not weaken those checks. All 6 human-only tasks are excluded from profiles. No secrets in files.

## Required procedure
1. Use branch orange-completion, exact project name Orange Aesthetics, and current PROJECT_CONFIG.json (W01). This revision supersedes earlier sequence-zero pins. If an older session initialized or has an uncertain attempted submission, stop and reconcile locally; do not delete a lock or fabricate a verified checkpoint.
2. Run approved work rounds using actual code/test or explicit audit evidence; preserve all CI, receipt and publication gates. Machine audit is not semantic review; complete each R task with exact line ranges. All future audit findings require tracked remediation or architect decision; never claim production readiness.
3. At wave boundary, stop the finished profile normally; obtain the *actual host independently verified* local checkpoint. Confirm exact remote pending/verified record and completed receipts/CI, independent wave review and no unresolved mandatory stop. In a checked-out exact branch, run node scripts/prepare-auto-continue-wave.mjs <actual host verified checkpoint.json>. The utility is read-only, compares checkpoint identities and full completed prefix and emits next profile/order; it does not independently authenticate a supplied local checkpoint, run CI or publish. The host must provide real independently verified state. Save the emitted ready order to the canonical NEXT_WORK_ORDER.json only after predecessor verification, commit/read back and confirm exact-commit CI, then load corresponding already-authored wave JSON with same local checkpoint and resume. Do not load a later profile before its order has replaced a consumed order from the earlier wave (Classic validates task authorization before treating consumed orders as idle). Never prepublish ready orders or restart from a new fabricated bootstrap.
4. This app version does not have verified automatic wave-profile rotation. The prepared files eliminate manual work-order authoring, not the need for supported profile transitions. A future controller capability must verify existing local state and all approved profile pins, close the old session, then load the next profile and publish only after prior verified acceptance. Do not bypass this by using generic evidence files, disabling validation or increasing limits without a tested controller change.
5. When all nonhuman tasks finish, stop at owner gate; never dispatch J tasks.

| Wave | Tasks | Artifact pins | Profile |
|---|---:|---:|---|
| W01 | 5 | 17 | [W01.json](waves/W01.json) |
| W02 | 12 | 12 | [W02.json](waves/W02.json) |
| W03 | 12 | 12 | [W03.json](waves/W03.json) |
| W04 | 12 | 12 | [W04.json](waves/W04.json) |
| W05 | 8 | 8 | [W05.json](waves/W05.json) |
| W06 | 10 | 27 | [W06.json](waves/W06.json) |
| W07 | 8 | 23 | [W07.json](waves/W07.json) |
| W08 | 2 | 2 | [W08.json](waves/W08.json) |
| W09 | 2 | 7 | [W09.json](waves/W09.json) |
| W10 | 1 | 1 | [W10.json](waves/W10.json) |
| W11 | 11 | 28 | [W11.json](waves/W11.json) |
| W12 | 1 | 1 | [W12.json](waves/W12.json) |
| W13 | 10 | 28 | [W13.json](waves/W13.json) |
| W14 | 9 | 26 | [W14.json](waves/W14.json) |
| W15 | 5 | 15 | [W15.json](waves/W15.json) |
| W16 | 1 | 1 | [W16.json](waves/W16.json) |
| W17 | 10 | 28 | [W17.json](waves/W17.json) |
| W18 | 1 | 3 | [W18.json](waves/W18.json) |
| W19 | 1 | 1 | [W19.json](waves/W19.json) |
| W20 | 9 | 26 | [W20.json](waves/W20.json) |
| W21 | 1 | 3 | [W21.json](waves/W21.json) |
| W22 | 1 | 1 | [W22.json](waves/W22.json) |
| W23 | 6 | 18 | [W23.json](waves/W23.json) |
| W24 | 1 | 1 | [W24.json](waves/W24.json) |
| W25 | 4 | 10 | [W25.json](waves/W25.json) |
| W26 | 1 | 1 | [W26.json](waves/W26.json) |
| W27 | 2 | 6 | [W27.json](waves/W27.json) |
| W28 | 1 | 1 | [W28.json](waves/W28.json) |
| W29 | 5 | 14 | [W29.json](waves/W29.json) |
| W30 | 5 | 6 | [W30.json](waves/W30.json) |

## Evidence template
For OA-R tasks use AUDIT-EVIDENCE-TEMPLATE.json as a shape only; placeholders are never evidence. Include every scoped file and contiguous line spans. Non-R milestone audits use their specified evidence artifacts with exact tests/run IDs and unresolved findings. A machine check verifies coverage shape/bytes for the latest R receipt; final semantic truth still requires actual review. Repository-wide machine scan: node scripts/audit-repository.mjs --syntax. All profiles are tied to the same protected governance and bootstrap; later profiles cannot initialize a fresh computer with an unverified nonzero remote checkpoint.

### Immutable semantic audit evidence
For OA-R audit packs, save scope first, then record the actual pre-task commit SHA containing the bound ready order and predecessor checkpoint. Inspect every scoped file at that immutable SHA and record its exact bytes and line ranges. The validator reads that historical commit (which must be an ancestor of the accepted commit), checks the predecessor and ready order, and verifies reviewed source has not changed. CHECKPOINT.json and NEXT_WORK_ORDER.json alone may advance during completion/publication. CI checks out full Git history for this purpose; local validation requires the relevant history. Never hash the newly proposed checkpoint as though it were the pre-task state.

### Pre-start reconciliation and publisher responsibility

The [post-baseline audit supplement](../POST-BASELINE-REVIEW.json) records the later backend and governance files missing from the original baseline inventory. Review them through their assigned existing integration tasks and final I05/I06; do not modify immutable R-pack scopes. All later tracked changes, including this reconciliation, require a final disposition.

The Classic controller's own governing work order requires a separately authorized successor publisher after independently verified predecessor completion; a worker must not self-approve. Current Classic can wait for a publication and check its binding, but does not itself implement that publisher or automatic profile rotation. If current task evidence is saved and only CI remains in flight, use the supported AWAITING_CI/SAVED state, leave the order consumed/absent/draft, and allow the host to independently accept the actual saved commit. After acceptance, a separately authorized publisher can use the read-only preparation utility with the real locally verified checkpoint to prepare the exact next order, compare the branch head, publish once, read back and confirm exact-publication-commit CI. Do not use a fabricated verified checkpoint or publish during CI. Within a wave the existing profile stays loaded; at a wave boundary follow the transition steps above. If no publisher is available the app should wait, not repeat the previous task. The separate controller work is AC-F02/F09/F10 plus the documented cross-wave contract; this website project does not authorize changes to the controller.

Initial startup requires a successful local Check project diagnostic on the intended Windows instance, no active or uncertain session for this project, and the exact sequence-zero profile/branch. No new bootstrap or reset is authorized. The initial profile pins are unchanged by this supplement. Successful GitHub CI is not evidence that the user's installed app passed its supervised live preflight.
