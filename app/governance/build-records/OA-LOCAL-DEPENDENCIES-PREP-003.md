# OA-LOCAL-DEPENDENCIES-PREP-003 — reproducible development dependencies
Status: owner-directed preparatory development; no production activation or canonical queue advancement.
Portal baseline: 6198e0f55ce27ffa44c7457c02d58eb7717f692d. Generation revision e12f28b0898999a40308f1889ec1c3ecdb231538; isolated public npm registry job 147338651633 / run 48025990587 succeeded on Node v22.23.5 and npm 10.9.9. Both generated locks passed actual npm ci with scripts disabled, no credentials or external account connections.
Expected exact artifact SHA-256:
- app/package-lock.json: d8da1b882eb9a6f318911ff1173906cc3967e31b0b1dc8c47705e2fe8233a51e
- app/server/package-lock.json: bda78cbb9c288481714509f1a099c3e73cd20ce8241fa37704946994cf96d332
Lockfile bytes copied directly from indexed base64 output, not fabricated. The app manifest pins Playwright 1.58.2 as a development dependency. The server manifest is unchanged from baseline. New regression verifies manifest consistency, resolved public registry URLs and integrity; logs actual lockfile SHA-256 for comparison. Final branch CI and readback required. Existing mandatory suites and production deployment configuration are preserved. The generation-only workflow remains on a separate review branch and is not part of this commit.
Remaining B01/B02/B03: reconcile this prep work into canonical task scope, use verified npm ci in existing CI, provision actual disposable PostgreSQL and mandatory browser tests; no dispatch, real DB connection, or task completion claimed.
