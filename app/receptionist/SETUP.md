# Local testing setup — synthetic data only

This is a prototype, not a production receptionist. It will not accept live calls, send real SMS, access the shared backend, or create actual appointments. No model/service is installed automatically. Do not give it real patient data. All scripts are under app/receptionist; no changes to website hosting are needed.

## 1. Basic browser preview (Windows or Linux)
Install Node.js 22.13 or a supported later Node version from https://nodejs.org/. Open a terminal in the checked-out feature/receptionist repository.

```
node app/receptionist/local-doctor.mjs --synthetic --preview-only
node app/receptionist/local-preview.mjs
```

Open http://127.0.0.1:8765. Use the fictional 2025550101 callback number. Ctrl+C stops the local preview. No Python or voice model required for the typed simulation. In-memory demo data resets on exit.

## 2. Offline voice tests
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
