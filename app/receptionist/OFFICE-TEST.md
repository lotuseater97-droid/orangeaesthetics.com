# Supervised office-computer test — synthetic only

This is the standalone test candidate, not a production installation. Complete this checklist only when the owner approves testing on the selected computer. Do not enter real customer details, connect a telephone/SMS line, enable notifications or record human speech. No shared database, credentials, paid AI or automatic scheduling. The software does not contain a live carrier mode.

## Acceptance boundary — current own AI direction

These steps verify only the older source-only prototype and optional legacy voice test on an explicitly approved office machine. They do not constitute R06-C5/C6, R07 or R13 custom-only release acceptance. The own model families remain diagnostic; do not install them for live use. The final custom-only office acceptance must additionally verify exact own artifact manifests; no required external pretrained models or runtime downloads; actual English/Spanish full-question and exact brand/price/number routing, negative and handoff behavior; understandable own dynamic responses; explicit keypad-only number/confirmation, safe recovery, staff controls and stale approved content; full process-tree idle/peak memory/CPU, p95 audible response, 24h reliability and ordinary office responsiveness. Target >=95% representative supported routing and zero unsafe outcomes as in master plan. Actual human speech/authorized nonpatient carrier tests, consent/privacy/licensing, backend integration and live pilot require separate approval. See [SYSTEM-AUDIT.md](SYSTEM-AUDIT.md), [WORK-ORDER.md](WORK-ORDER.md) and [MODEL-ARTIFACTS.md](MODEL-ARTIFACTS.md).

## 1. Extract and start the typed preview
- Download the source-only ZIP and SHA256SUMS.txt from the verified Receptionist synthetic tests run in the branch-local WORK-ORDER.md.
- Compare the inner ZIP hash (PowerShell: Get-FileHash -Algorithm SHA256 <ZIP>); extract to a dedicated local folder. Install Node.js 22.13+ (64-bit Windows recommended). A basic preview needs no Python or voice models.
- Double-click configure-receptionist.cmd, choose typed preview and a new empty dedicated fictional state folder, run the checks and confirm save. Double-click start-receptionist.cmd; open the printed 127.0.0.1 address in a browser. Leave the launcher console open.
- Verify the health panel shows local-only simulation and persistent fictional storage. Generate a callback with 2025550101, assign it and simulate notification delivery. Use only the built-in fictional SMS senders to test STOP and START. Review queue/maintenance. Type stop and press Enter, restart, verify one original request remains. Use --preview for isolated typed recovery without the saved configuration.

## 2. Explicit legacy offline voice prerequisites (benchmark only)
Use the manual instructions in SETUP.md in a dedicated local folder, not another project's Python environment. Windows x64: Python 3.11, vosk==0.3.45, eSpeak NG (the 1.52.0 official Windows installer), FFmpeg on PATH; optional piper-tts==1.9.0. The pinned Vosk dependency srt==3.5.3 may install from source; do not force every dependency to be wheel-only. Do not bundle or redistribute third-party binaries/models. Check licensing and support before any actual business deployment.

Official Windows eSpeak installer: https://github.com/espeak-ng/espeak-ng/releases/download/1.52.0/espeak-ng.msi
SHA-256: 7f673c709ea5dd579d3b5ebb98688cc575328a6ab7438d2bc405b88cedaeafb9 (published in the Windows package manifest; also verify the downloaded installer before use). Reopen the terminal after manual installation and ensure espeak-ng --version succeeds; if necessary set ESPEAK_DATA_PATH to the installed espeak-ng-data directory. See https://github.com/espeak-ng/espeak-ng/releases and https://ffmpeg.org/download.html. Record actual FFmpeg version; no new paid service.

Download the two Vosk archives listed in SETUP.md from the official model page, compare the observed SHA-256 values, extract into one local parent folder.

Optional Piper local reply models (download both .onnx and .onnx.json from each immutable folder; verify against piper-render.mjs):
- English: https://huggingface.co/rhasspy/piper-voices/tree/bae641dcb5a608cff81ccaf7ff018baaca1a33e1/en/en_US/ljspeech/medium
- Spanish: https://huggingface.co/rhasspy/piper-voices/tree/4a409e3cbfd0a189930b38f127a38e107677e8ac/es/es_MX/ald/medium
Keep model cards and review their individual conditions; no final voice or distribution approval is implied. Keep files outside version control. All speech processing is local CPU-only after installation.

Stop the typed preview. Move the existing settings file aside before running configure-receptionist.cmd again. Choose offline voice, point at the Vosk parent folder and exact Python executable, optionally the Piper folder; choose a new fictional workspace for this test. Run --check, then launch normally. Check that the local voice worker can prepare. Use the fixed EN/ES announcement sample selector and only the generated-audio self-test buttons. Review the inbox after any failure before retrying. Do not start an actual caller test.

## 3. Operator observations
Record test date, exact package/commit and checksum, computer OS/CPU/RAM, Node/Python/Vosk/eSpeak/FFmpeg versions, optional Piper version, check/launch results, English and Spanish synthetic self-test results and request counts, playback feedback (staff listening to generated announcements only), queue/consent/restart results, resource measurements and clean shutdown. A successful generated-audio test is not representative human speech acceptance or real carrier reliability.

## 4. Stop conditions and later approvals
Stop on unexpected data, duplicate requests, a wrong quoted price, missing acknowledged request, failed shutdown, repeated worker failure or attempted connection outside localhost. Keep test evidence; use typed-only recovery if needed. Do not bypass confidence, confirmation or worker-start limits. Human speech datasets and actual phone audio, 24-hour representative office acceptance, carrier/hardware, privacy/licensing and shared backend integration remain separate approved activities. Existing R06 criteria remain unchanged. No live pilot is authorized.
