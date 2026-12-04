# Build Record — <OA-task-id>
Status: IN PROGRESS / VALIDATING / REVIEW CANDIDATE / PARTIAL / FAIL / APPROVED (reviewer only)
 
- Task/WO, pinned registry/governance, exact repo/ref, scope, dependency proofs, baseline SHA, rollback SHA, date.
- Acceptance criteria (each with PASS/PARTIAL/FAIL, exact source/test/evidence).
- Current phase and next smallest action; interrupted work and last confirmed write.
- Changed paths and rationale; implementation, integration and compatibility.
- Validation command, environment, exit/result, exact CI URL/SHA; browser screenshots/synthetic DB evidence where required. Distinguish unrun/skipped from pass; record failures and repairs.
- Security/privacy, clinical/payment/expiry gates; no real records, credentials or unsupported activation.
- Known limitations, dependency blockers, remaining tasks and review status.
- Candidate commit (or pending until observed), independent remote readback and artifact hashes; separate receipt/pending checkpoint. Exact SHA verification and publication must be independently observed; new commits require re-verification.
- Architect review decision and accepted SHA (only authorized reviewer); no production publish by builder.

## Required machine-readable execution evidence (v3)
In the scope-only commit include exactly one line: Execution baseline: <actual ready-order publication commit SHA>
Save the scope before changing source. This first commit after the ready order must change only the existing prescribed per-task Build Record. In the final record add one line beginning exactly "Execution evidence: " followed by one compact JSON array. Each item has path, before, after, observation; before/after are "sha256:<64 lowercase hex>" of exact Git file bytes or null for absence. Include every registered deliverable and every changed permitted source/integration path, no extra paths. Unchanged files need specific actual behavior/acceptance observations; changed files need what was fixed and verified. This line is required for engineering; audit tasks use their assigned actual evidence artifact and the same scope/baseline rules. Record actual focused commands and results in the ordinary Build Record text. The scope commit must precede the atomic artifact/receipt/pending-checkpoint completion commit; leave the ready order unchanged until independent host verification. CI checks the scope commit, ready-order predecessor, receipt's actual before/after bytes, full deliverables and allowed paths. Do not insert placeholders or fabricate test output.
