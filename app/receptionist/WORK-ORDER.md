# Receptionist — executable work order

**Branch:** feature/receptionist only. **Scope:** [MASTER-PLAN.md](MASTER-PLAN.md). **Evidence:** [DEVELOPMENT-LOG.md](DEVELOPMENT-LOG.md). No changes to other Orange Aesthetics branches, root plans or production resources. No real patient info, carrier connection, shared database, merge, purchase, deployment, paid AI or actual notifications. No separate provider project. Use synthetic fixtures and verified exact-commit regression.

| ID | Priority | Work / acceptance | Status |
|---|---|---|---|
| R01 | Complete | Bilingual deterministic IVR/SMS, approved-content fixture, keypad service/number selection, explicit confirmation, bounded fallback and consent | Synthetic verified |
| R02 | Complete | Atomic synthetic requests/outbox, idempotent replay, staff lifecycle and notification retry, loopback browser preview | Synthetic verified |
| R03 | Complete | Actual offline Vosk/TTS with persistent worker and automatic bounded PCM turns; direct English/Spanish synthetic audio and loopback AudioSocket request | Linux CI verified |
| R04 | Complete | Node/Python readiness checker and manual setup guide, Windows + Linux synthetic tests | Verified at ebac12a |
| R05 | **Active** | Paced 20 ms audio output in localhost fixture, one writer, bounded queue, cancellation of obsolete prompt on keypad, half-duplex input during playback, wall-clock inactivity and terminal/disconnect cleanup. Test timing, interruption, no request before confirmation and safe bounded recovery. Keep accelerated fixture tests separate. | Implemented; CI pending |
| R06 | High | Independent held-out bilingual administrative/service/brand/out-of-domain and noisy telephone audio dataset; report supported accuracy, exact service, false accept, confidence and fallback separately. Improve aliases/grammar or compare local alternatives; don't weaken confirmation or tune on holdout and report as independent. | Frozen synthetic benchmark implemented; results pending |
| R07 | High | Staff-friendly bilingual prompt menu / approved voice candidate, offline generation and intelligibility; evaluate prerecorded prompts or properly licensed offline voices. No paid AI. | Ready after R05/R06; independent design possible |
| R08 | High | Synthetic bridge/runtime package: start/stop/status, controlled local self-test, bounded reconnect/restart and cleanup, distinct Windows/Linux dependencies, reproducible installation and removal, no actual carrier. Add sustained synthetic run and measure CPU/RAM/latency; test failure/recovery, not just nominal launch. | Pending |
| R09 | High | Mock SMS transport/inbox and notification delivery: verified event origin model, stable contact consent, ordered/idempotent inbound, outbound delivery status, opt-out cancellation across sessions/queued messages, retry/abuse limits, staff manual response and explicit no-real-send guard. | Ready (independent) |
| R10 | High | Approved catalog/versioning and request integration contract; stale/unavailable content fallback, bilingual prices/units, staff-only visibility, service/callback state. Synthetic contract implementation only; inspect finished main backend before binding. | Ready for synthetic contract |
| R11 | Gate | Confirm supported carrier/gateway/SIP or approved cellular service, same-number SMS, business messaging registration, transfer/overflow/voicemail/fallback, terms and costs. Test actual hardware/authorized nonpatient numbers only with owner approval. | Human/provider-dependent |
| R12 | Gate | Reconcile completed website backend and integrate existing staff/owner request queue, roles, notification outbox, versioned content and unified communications controls. Approved staging, synthetic data, end-to-end security and regression; merge/release only when approved. | Depends on existing build and approval |
| R13 | Gate | Local office computer benchmark, real phone audio/accent/noise/pacing/transfer/fallback, 24h reliability, privacy/consent/vendor reviews, retention/incident response, accessibility, staff acceptance. Proposed ≥95% supported routing on representative approved set and p95 response start ≤3 s; zero wrong price, unauthorized disclosure, lost acknowledged request/duplicate in acceptance suite. Document residual risks. | Hardware/legal/operational dependent |
| R14 | Gate | Owner-approved limited live pilot, monitored manual fallback, rollback and broader activation decision. | Not authorized |

## Execution
1. Read current branch HEAD and active rows, check existing CI before making changes. Fix actual regressions; do not repeat completed work.
2. Implement R05 first, then R06/R07, or R09/R10 if a real prerequisite blocks another independent task. Keep changes small enough to test. Do not treat synthetic demo as live carrier or clinical acceptance.
3. Run existing branch-scoped suites and actual audio checks where relevant. Record exact commit, CI IDs, results and limitations in DEVELOPMENT-LOG.md or Issue #8; update this status table when evidence supports a change. Avoid endless documentation-only commits.
4. Supply next prompt at end of each round, exact checkpoint and highest remaining work. A queued run is not a pass. No forced merging/production or new discretionary governance.

## Last verified pre-plan baseline
`ebac12a26d1f3a07336748f0ea26b01bf1b36c14`: Linux and Windows each 57 tests (47 JS, 10 Python), no skips/failures: [48188706275](https://github.com/lotuseater97-droid/orangeaesthetics.com/actions/runs/48188706275). [Actual audio 48188706323](https://github.com/lotuseater97-droid/orangeaesthetics.com/actions/runs/48188706323), [static audit 48188706234](https://github.com/lotuseater97-droid/orangeaesthetics.com/actions/runs/48188706234) passed.
