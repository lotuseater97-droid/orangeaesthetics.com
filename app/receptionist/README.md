# Communications & automated receptionist — isolated synthetic prototype

Owner-authorized parallel development after discussion 2026-12-08; requirements in [issue #8](https://github.com/lotuseater97-droid/orangeaesthetics.com/issues/8). Existing application completion and production activation remain independent. Branch feature/receptionist, forked from main 6e9bdd31aae2d460e70e7d786dd464aba0e8b9f8. All additions under app/receptionist except its branch-scoped test workflow. No changes to shared backend, main, orange-completion, deployment settings, registry, database or existing work orders.

## Run locally (Node 22.13+)
From repository root:
```sh
node --test app/receptionist/tests/*.test.mjs
node app/receptionist/demo.mjs
```
No npm dependencies, API keys, AI service or actual telephone line needed. Node built-in SQLite is used; it may emit an experimental warning. Demo is in memory. The engine only accepts synthetic events, fictional 555-01xx numbers and demo IDs. Never send real calls or texts, connect this to a public endpoint or provide real patient information. SQLite fixture files are not production encrypted storage.

Implemented: deterministic bilingual IVR/SMS state machine, approved-content lookup with demo catalog, explicit contact confirmation, conservative intent/clinical/emergency fallback, opt-out, durable event idempotency, transactionally paired request and simulated outbox, session expiry, replay conflict protection, synthetic CLI and tests. This is not a deployed receptionist. Speech events are supplied transcripts/confidence, not actual speech recognition. No voice or SMS delivery or manager email is sent.

Next: real offline Vosk WAV/streaming recognition evaluation, DTMF/audio protocol adapter, staff inbox workflow and local simulator UI, mock carrier/notification retry and outage tests, approved content versioning, then integration contract with completed backend. Physical gateway/carrier, actual speech latency, privacy, installation, controlled acceptance and live activation require separate approval. No generative AI; no hardware purchased. Existing public prices are not automatically authoritative; fixture values are explicitly fictional.

Rollback: discard this feature branch or revert its module-only commits. Do not merge without explicit review and reconciliation.

## Second slice
Staff assignment, bounded contact status transitions, append-only synthetic status history, and simulated notification retry/failure now have source and tests. No staff login, real notification or customer integration is present. AudioSocket frame encoding/decoding supports UUID, PCM, DTMF and hangup/error fixture streams; no TCP listener or PBX config is enabled. The Vosk adapter accepts only explicitly flagged synthetic WAV files (mono 16-bit 8 or 16 kHz, max 20 seconds), returns conservative minimum word confidence, and uses a supplied local model folder. No model or dependency auto-download. Test Python adapter without Vosk via `python -m unittest discover -s app/receptionist -p 'test_*.py'`. For an optional real ASR bench on approved synthetic audio only, install Vosk in an isolated supported Python environment after reviewing package/model licenses and compatibility; run `python app/receptionist/vosk_adapter.py --synthetic --model /path/to/local-model --wav /path/to/synthetic.wav`. No recognized live speech tested. Official protocol: https://docs.asterisk.org/Configuration/Channel-Drivers/AudioSocket/ ; Vosk install: https://alphacephei.com/vosk/install .
