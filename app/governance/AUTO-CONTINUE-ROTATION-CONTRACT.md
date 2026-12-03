# Auto Continue cross-wave rotation — controller engineering dependency

Status: proposed implementation/acceptance contract for the existing Classic controller, not a claim that automatic rotation works. Orange Aesthetics website scope does not authorize modification of another repository. This describes the missing host capability required to execute all 30 approved profiles without routine manual switching. Owner-approved development tasks only; all J tasks remain excluded. The existing 28-artifact and 200-task profile limits, exact pins, independent acceptance verification, session lock and service restrictions remain in force.

## Inputs and invariants
- Project identity, repository, branch and protected governance/registry/bootstrap identity; approved ordered profile manifest in app/governance/auto-continue/waves.
- Durable host independently verified checkpoint with full ordered completed prefix; actual remote committed checkpoint/receipt/order bytes and commit provenance.
- Existing approved current profile, next exact pre-authored profile and its pinned artifact paths/tasks; no generated substitute or change to approved limits.
- Independently verified completion evidence, exact-SHA required CI, independent wave audit, no active or uncertain submission and no unresolved mandatory stop.
- One verified predecessor and one authorized successor. Keep one writer; never force-push or clear recovery state to proceed.

## Host transition procedure
1. At end of profile, reconcile the durable local checkpoint and remote authoritative records/receipts. Verify all completed tasks and exact CI, and close the old session normally. If any validation is unknown, stop with the specific reconciliation reason.
2. Read the current repository head and approved manifest using supported connector/API. Verify next wave matches the exact completed prefix, project/ref/governance and protected profile pins. The existing read-only prepare-auto-continue-wave.mjs utility may be used with actual host checkpoint; its output is a proposal, not proof.
3. Verify proposed ready order and actual predecessor binding. Record a durable transition journal (old/new profile identity, checkpoint digest, old head, intended order, transition stage); avoid real secrets in logs. Publish exactly one next ready order using compare-and-swap/non-force ref update only after predecessor completion and independent review.
4. Independently read back the published exact bytes and verify required CI on publication SHA. Reconcile ambiguous writes by readback, never blindly replay. Do not submit the next task until publication acceptance is verified.
5. Load only the approved matching next profile using the same durable verified checkpoint. Do not re-bootstrap sequence zero or reset counters to conceal work. Respect configured per-conversation handoff bounds and all service/authorization stops. Start the next task only when exact ready order and profile agree. Stop normally after final engineering wave; report human gates separately.
6. Recover safely after each journal stage: if a transition already completed, resume from verified durable state; if uncertain or divergent, block without submissions. No simultaneous sessions or duplicate task execution.

## Acceptance cases for controller project
- Successful W01-to-W02 and a later transition with distinct artifact sets and exact checkpoint continuity; then end-of-program stop.
- Wrong repo/ref/governance, stale or tampered profile/manifest, invalid prefix, checkpoint/order/receipt mismatch, missing required CI, unsuccessful CI, owner-only task and out-of-sequence publication all deny before submission.
- Lost connector, interrupted commit/readback, concurrent head movement, local crash before/after publication and old-session recovery are reconciled with no repeated task or unauthorized write.
- A task whose required artifact is already correct is not artificially edited to satisfy a change test. Existing mandatory reconciliation applies; any verified no-change completion feature requires a separate reviewed controller/contract change and regression tests.
- Actual supervised Windows integration test using approved synthetic repositories, independently observed remote writes/readback and durable restart, then an extended bounded run. Do not claim unattended operation from unit tests alone.

This contract must be implemented and validated in Auto Continue's own governing repository before describing Orange Aesthetics as fully unattended across all waves. Until then, the existing documented profile preparation and verified transition procedure remains the supported boundary. No production deployment, actual medical/financial operations, bypass of limits or automation of human approvals is authorized.
