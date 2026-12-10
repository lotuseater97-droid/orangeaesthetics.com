# Local testing setup — synthetic data only

## Which setup applies?

Read the current [MASTER-PLAN.md](MASTER-PLAN.md), [WORK-ORDER.md](WORK-ORDER.md) and [SYSTEM-AUDIT.md](SYSTEM-AUDIT.md) before selecting a mode. **There is not yet an installable own-only conversational AI package.** The instructions below install/run the existing typed preview or optional legacy development voice benchmarks; Vosk, eSpeak, Piper and Whisper are not required components of the intended final product. Own listening/speaking exports and dialogue weights are diagnostic artifacts listed in [MODEL-ARTIFACTS.md](MODEL-ARTIFACTS.md); do not configure them as a working receptionist or assume a compatible full conversation. The combined CPU-only probe used pinned NumPy/ONNX Runtime/psutil, not pretrained external models; its resource measurements exclude the full controller, UI and transport. No real patient data, actual communications, automatic model download or production use. Future own-only Windows setup must provide exact verified model manifests, dependencies, start/stop/status/recovery, uninstall/rollback and offline acceptance.

## Start here: existing portable synthetic package
For supervised evaluation on an actual office computer, follow [OFFICE-TEST.md](OFFICE-TEST.md). The package cannot connect to a real phone or SMS provider.
1. Extract the verified source ZIP into a dedicated local folder. Install Node.js 22.13+ first. For a basic demonstration, no Python or voice models are needed.
2. Run `configure-receptionist.cmd` (Windows) or `sh configure-receptionist.sh` (Linux). Select typed preview; optionally choose an empty dedicated fictional workspace to preserve test records. Confirm save. For actual offline voice use the pinned prerequisites and model paths in sections below.
3. Run `start-receptionist.cmd` or `sh start-receptionist.sh`. Open the printed 127.0.0.1 address. Check the health panel, create a fictional callback using 2025550101, assign it and simulate a notification. Test consent and SMS only with the built-in fictional senders.
4. In offline voice mode only, prepare the engine, listen to the fixed EN/ES prompts, run the two synthetic voice buttons, and check the inbox. Review any failure before repeating. Do not use a microphone, real caller or carrier.
5. Type `stop` and press Enter (or Ctrl+C). Restart using the saved settings and verify fictional request recovery. Use `--preview` for separate memory-only troubleshooting; no real phone/SMS or clinical use. For a supervised office test, record OS/dependency versions, startup success, actual voice results, health/queue status, listening feedback and clean shutdown. Actual office test and 24-hour reliability are not completed by CI.

This is a prototype, not a production receptionist. It will not accept live calls, send real SMS, access the shared backend, or create actual appointments. No model/service is installed automatically. Do not give it real patient data. All scripts are under app/receptionist; no changes to website hosting are needed.

## 1. Basic browser preview (Windows or Linux)
Install Node.js 22.13 or a supported later Node version from https://nodejs.org/. Open a terminal in the checked-out feature/receptionist repository.

```
node app/receptionist/local-doctor.mjs --synthetic --preview-only
node app/receptionist/local-preview.mjs
```

Open http://127.0.0.1:8765. Use the fictional 2025550101 callback number. Ctrl+C stops the local preview. No Python or voice model required for the typed simulation. In-memory demo data resets on exit.

## 2. Legacy offline voice tests (development benchmark only)
Install Python 3.11, eSpeak NG (https://github.com/espeak-ng/espeak-ng/releases), and FFmpeg (https://ffmpeg.org/download.html) from trusted sources. Ensure espeak-ng and ffmpeg can be run from your terminal. Create a dedicated virtual environment (do not modify another project's Python). Windows PowerShell, from repo root:

```powershell
py -3.11 -m venv .oa-receptionist-venv
$env:OA_DEMO_PYTHON = (Resolve-Path .oa-receptionist-venv/Scripts/python.exe).Path
& $env:OA_DEMO_PYTHON -m pip install vosk==0.3.45
```

Linux:
```sh
python3.11 -m venv .oa-receptionist-venv
export OA_DEMO_PYTHON="$PWD/.oa-receptionist-venv/bin/python"
"$OA_DEMO_PYTHON" -m pip install vosk==0.3.45
```

Keep the venv and model files outside version control; prefer a dedicated local directory outside the repository for all downloads. No API keys.

Download official model archives from https://alphacephei.com/vosk/models and compare SHA-256 before extracting (Windows: Get-FileHash -Algorithm SHA256; Linux: sha256sum). These are the hashes observed on prior successful CI downloads, not independent vendor signatures.

| Archive | SHA-256 |
|---|---|
| vosk-model-small-en-us-0.15.zip | 30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498 |
| vosk-model-small-es-0.42.zip | 09b239888f633ef2f0b4e09736e3d9936acfd810bc65d53fad45261762c6511f |

Extract to local directories. Pass their paths to these commands (replace paths with real local folders):
```
node app/receptionist/local-doctor.mjs --synthetic --en-model "<EN_MODEL>" --es-model "<ES_MODEL>"
node app/receptionist/real-call-demo.mjs "<EN_MODEL>" "<ES_MODEL>"
node app/receptionist/real-bridge-demo.mjs "<EN_MODEL>" "<ES_MODEL>"
```

The first check only verifies executable versions and basic model-file readability. The latter two exercise actual offline recognition and synthesized telephone PCM using generated audio and fictional contact details; the localhost bridge is temporary and closes when the test finishes. No network exposure or actual phone line. These are tests, not a service installer or proof of office-hardware readiness.

## 3. Regression tests and troubleshooting

```
node --test app/receptionist/tests/*.test.mjs
python -m unittest discover -s app/receptionist -p "test_*.py"
```

Use the selected Python executable for the Python command. If Python, Vosk, model, eSpeak or FFmpeg is missing, use basic preview mode until the dependency is resolved; never silently switch to a cloud API. If the voice worker times out, stop the fixture, correct the dependency and rerun from a clean session. No automatic service restart or real carrier routing configured yet. Remove the local test venv/model directories when finished if desired; do not remove shared software. A final packaging step must validate a clean actual office OS, licensing and a nonpatient acceptance dataset before use.

## 4. Unified synthetic voice and staff preview
After the offline prerequisites are installed, run:

```
node app/receptionist/local-runtime.mjs --synthetic --en-model "<EN_MODEL>" --es-model "<ES_MODEL>"
```

Open http://127.0.0.1:8765. Use the English or Spanish voice self-test button. The program generates the caller audio itself, confirms a fictional number using simulated keypad events, and puts a verified synthetic request in the same staff inbox. No audio upload or live microphone. Optional `--voice-pack "<DIRECTORY>"` uses verified fixed prompt recordings. No actual phone connection. Ctrl+C shuts down the workspace. If the worker fails, a later independent test may restart it after backoff; at most three starts per runtime. A failed utterance is never replayed. Stop and correct prerequisites if the restart budget is exhausted. This is local synthetic testing, not the final service installer.

## 5. Simple portable launcher and repeated synthetic test

Copy the complete app/receptionist folder to a local test folder or use the branch checkout. No npm install is needed for basic preview. From that folder on Windows run `start-receptionist.cmd`, or on Linux `sh start-receptionist.sh`. Use `--check` to verify dependencies first, and open the printed 127.0.0.1 URL. Ctrl+C shuts down. Optional voice: append `--voice --model-root "<FOLDER>"` (the folder containing both existing named Vosk model directories) and optionally `--python "<EXECUTABLE>"` or `--voice-pack "<DIRECTORY>"`. The launcher never downloads or installs software. If checks fail, correct local dependencies or use default typed preview. No live mode, services, auto-start or background process installed. To remove, delete the copied test folder; shared dependencies are not removed.

Actual generated-audio repeated workflow test (requires voice prerequisites):
```
node runtime-soak.mjs --synthetic --iterations 12 --en-model "<EN_MODEL>" --es-model "<ES_MODEL>"
```
This alternates English/Spanish voice self-tests, one simulated SMS per cycle, staff assignment and simulated notification; checks exact request uniqueness, worker starts/failures, resource measurements and clean shutdown. For a longer authorized local synthetic test use `--interval-ms` between cycles, max 1000 cycles, max interval 120000 ms, under 24 hours total; above 20 iterations requires at least 4 seconds between cycles. It stops on failure, never replays a request, and uses memory-only fictional data. Short CI exercise is not 24-hour acceptance or proof of actual office hardware. No installer or third-party voice package included.

## Optional persistent fictional workspace
Append `--state-dir "<NEW-EMPTY-LOCAL-FOLDER>"` to the portable launcher (the parent folder must exist). The default stays memory-only. A dedicated marked SQLite file stores fictional contact consent, requests, event IDs, receipts and queue across restarts, and the original demo catalog snapshot keeps its original expiry; stale pending catalog messages are canceled on startup. No real data. It refuses unrelated nonempty directories and unmarked databases. There is no cloud sync, live carrier or automatic delivery. A different empty folder starts a new synthetic workspace. Stop the launcher before copying or deleting the dedicated folder. State files are not intended for repository commits. Pending retries stay pending until explicitly simulated; a segment count is an estimate of GSM-7 or Unicode UTF-16 logical message segmentation, not actual carrier billing/delivery. Multipart helper accepts complete ordered synthetic parts only; asynchronous real provider reassembly remains gated.

## Offline synthetic backup and restore
Stop the preview before running these commands. From `app/receptionist`, run `node state-backup.mjs backup --synthetic --source "<STATE_DIR>" --destination "<NEW_BACKUP_DIR>"`. To test recovery, run `node state-backup.mjs restore --synthetic --source "<BACKUP_DIR>" --destination "<NEW_RESTORE_DIR>"`. Both destinations must not exist and their parent directories must exist. The utility checks the synthetic database marker, schema, integrity and foreign keys, takes a consistent SQLite snapshot and verifies a SHA-256 manifest on restore. No overwrite, arbitrary database, automatic sync or actual sends. Restoring is an isolated test copy, not rolling back a live workspace. Only records present at snapshot time are preserved; later activity is not reconciled. Never run original and restored copies as a shared messaging service. An interrupted backup without a valid manifest is unusable; keep the original and use a new destination. SQLite crash recovery is tested with abrupt process termination, not physical disk failure or power loss. No production data.

## Import an already-approved fictional catalog snapshot
For isolated testing only, stop the preview, then run `node catalog-sync.mjs --synthetic --state-dir "<EXISTING_STATE_DIR>" --snapshot "<APPROVED_DEMO_JSON>"`. The JSON must match the existing synthetic ApprovedCatalog contract, be bilingual, currently effective, and have an increasing version; exact same-version file replay is harmless. Import and cancellation of superseded queued content are one transaction. Connections read the current persisted snapshot in their own database transaction, and stale replies are not reissued by an old event replay. This is NOT the real owner approval system or a connection to Orange Aesthetics pricing. No actual rates, services, customer records or backend credentials. No automatic publishing or fetching.

## Portable source-only test package
The branch's Windows synthetic CI builds a ZIP containing only committed `app/receptionist/` files, extracts it into a clean temporary folder, checks the launcher and executes the extracted launch tests before storing a Actions artifact (14-day requested retention for the final synthetic candidate, subject to repository policy). Verify `SHA256SUMS.txt` before extracting; run the extracted `start-receptionist.cmd --check` (or `sh start-receptionist.sh --check` on Linux). Node.js is still required; optional offline voice prerequisites/models remain explicit manual installations. No bundled models, credentials, real databases, paid services or auto-start. This is not a production installer or a clean office-machine voice acceptance test.

Longer persistent test example (new dedicated state directory only): `node runtime-soak.mjs --synthetic --iterations 24 --interval-ms 4000 --restart-every 8 --state-dir "<NEW_TEST_FOLDER>" --en-model "<EN_MODEL>" --es-model "<ES_MODEL>"`. It restarts the local server and speech worker twice, verifies exact request counts and duplicate SMS receipt/event replay after each restart, and measures resources per worker epoch. It intentionally leaves the fictional workspace for inspection; stop before deleting it. This short run is not 24-hour acceptance.

## Optional neural spoken replies (Piper candidate)
Default replies remain eSpeak NG, with optional verified fixed WAV clips. For smoother local dynamic English/Spanish responses, explicitly install `piper-tts==1.9.0` in the same dedicated Python 3.11 test environment and place the two pinned ONNX models and their matching `.onnx.json` files into a separate folder. Use the immutable model links in [OFFICE-TEST.md](OFFICE-TEST.md); `piper-render.mjs` verifies both model and configuration SHA-256 hashes previously observed in CI. Launch with `--voice --model-root "<VOSK_FOLDER>" --piper-root "<PIPER_FOLDER>"` and optional `--python`. No automatic downloads, GPU or paid service. Caller fixture audio continues using eSpeak so voice-generation choice does not change ASR. The optional neural renderer loads a local model per dynamic reply and has a bounded timeout/output; failure is reported instead of silently changing voice or retrying a request. Fixed verified prompt recordings can still take precedence. Voice quality/listening and final distribution approval remain open; Piper and voice files are not bundled.

## Voice operator controls
In voice mode, Prepare starts the local worker before a self-test; Restart closes an idle worker and consumes another of the existing three allowed starts, never resetting the limit. Pause/Resume blocks new voice self-tests while leaving typed simulation, inbox and SMS fixtures available. Controls reject concurrent operations; shutdown waits for bounded in-flight work. The fixed announcement selector generates a local WAV for explicit browser playback (English/Spanish). Only known prompt IDs are accepted, not uploaded audio or free text; it creates no request. Select the voice at launch, listen to the samples and report intelligibility before choosing any final voice. No live phone mode.

## One-time local startup settings
For a copied test package, save the chosen settings once: `start-receptionist.cmd --voice --model-root "<VOSK_FOLDER>" --python "<PYTHON_EXE>" --state-dir "<FICTIONAL_STATE_DIR>" --save-config receptionist.local.json` (include `--piper-root` or `--voice-pack` only if already set up). Omit `--voice` and its dependency flags for typed-only mode. The save operation checks prerequisites, writes a new file only, and never starts a listener. Run the command from the extracted package directory. Subsequent double-clicks of the Windows launcher or `sh start-receptionist.sh` use the saved file beside the launcher; `--check` also uses it. For a different location use `--config "<FILE>"`. Paths are saved absolute, with no secrets or live mode; do not commit this file. To change settings, stop the preview and move the old file aside before saving a new one. No silent installs, service registration or auto-start.

The shortened EN/ES welcome and repeat menus retain numbered options, staff, language switch and emergency guidance. Previously generated prompt packs with changed text hashes must be regenerated; do not bypass pack verification. The extended CI reliability exercise runs 60 cycles at four-second intervals, with three planned restarts. Previous recognition evaluations are now explicitly manual workflow dispatch only, not a repeated comparison on ordinary runtime changes.

## Guided one-time setup and recovery
From the extracted module, double-click `configure-receptionist.cmd` on Windows (Linux: `sh configure-receptionist.sh`). Choose typed or offline voice mode, then only the required local paths, optional persistent fictional workspace and port. The wizard runs readiness checks and explicitly asks before creating `receptionist.local.json`. It never starts a listener, downloads software or overwrites an existing settings file. The same checks now verify optional fixed WAV pack hashes and whether the fictional workspace is empty/new or a valid marked database, without creating it. To recover from invalid saved settings, run `start-receptionist.cmd --preview` (Linux: `sh start-receptionist.sh --preview`): this deliberately ignores saved settings, uses an ephemeral loopback port, and starts a separate memory-only typed simulator. No existing requests are loaded or changed. Move the old settings file aside only while the preview is stopped, then reconfigure. Use absolute local paths; do not use real records.

## Runtime health and maintenance
The local dashboard now displays aggregate request, SMS and simulated notification state, uptime, sampled Node memory, storage mode, voice state and approved catalog status. It refreshes after operator actions, not as an external heartbeat. Use Refresh health for a current snapshot. Check workspace and review queue performs SQLite quick/foreign-key checks and the existing bounded synthetic recovery/retention logic (cancels stale/opted-out pending messages; redacts eligible expired demo text). It creates no messages, deletes no confirmed requests, changes no provider settings, refuses concurrent voice work and reports results. Health does not contain request IDs, contact numbers, file paths or credentials. It is local fixture status, not proof of carrier or actual office availability.

The startup console accepts `stop` followed by Enter as a graceful shutdown alternative to Ctrl+C. The existing branch CI now checks a genuinely extracted package on both Linux and Windows: save verified local settings, run readiness and no-argument startup from another working directory, save a fictional request, stop cleanly, reopen with the same marked state, replay without duplication and check typed-only recovery. This verifies the source package lifecycle, not installation of third-party voice binaries on an actual office computer.

## Optional experimental speech recovery (synthetic only)
The default remains Vosk. For explicitly selected local Small recovery, use Python 3.11 and install the optional `faster-whisper==1.2.1` package in the existing dedicated test environment. Manually download model.bin, config.json, tokenizer.json and vocabulary.txt from https://huggingface.co/Systran/faster-whisper-small/tree/536b0662742c02347bc0e980a01041f333bce120 into a separate local folder. All four known sizes and SHA-256 values are checked by whisper-small.mjs; no automatic model downloads or redistribution. In the setup wizard choose the optional folder, and greedy or contextual candidate; or use `--voice --model-root <vosk-parent> --whisper-small <small-folder>` (optional `--whisper-contextual`). Prepare voice engine before a test. Secondary recovery runs only for exact rejected guided menu/treatment turns, never for contact numbers or confirmations. It uses the same .65 minimum word confidence and existing rejection/confirmation rules; the secondary decode has a 3-second timeout and separate bounded worker-start budget. If unavailable it is shown in staff status, Vosk/keypad remain available. This is an experimental profile, not production approval or guaranteed latency; actual human accuracy and 3-second audible response target remain unverified. Stop and reconfigure without the optional folder to return to Vosk-only. No real audio, patient data or carrier connection.
