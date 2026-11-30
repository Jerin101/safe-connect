# SafeConnect – Deployment verification (1 Dec 2026)

## Branch and PR mapping
- GitHub PRs #372–#381 already exist and are merged (for example #375 = P0 test timing fix, #376 = P1 regression tests, #378 = P2 family acknowledgement). They are **not** the same as the local branch names `feature/372…376` used in earlier docs.
- The integrated work (activity list, provider job history, admin counts and request list, volunteer application) was built on `feature/372-integration-on-main` from `origin/main` (6f933ed) and **merged as PR #382** (merge commit `a88385e`, 1 Dec 2026 04:49 UTC+6). Checks on the PR: rules, gitleaks and validate all passed.
- My old local `#375` (secret-link SOS confirmation) is **not included**: `origin/main` already has a different family-acknowledgement (#378). Merging both would conflict in 10 files, including `firestore.rules`.
- The old local branches (`feature/372-user-activity`, `…374-admin-center`, `…375-sos-ack`, `…376-volunteer-application`) are untouched.

## Firestore deployment (done, project `safeconnect-67d83`)
| Step | Result | Time (UTC+6) |
|---|---|---|
| Rules tests on the integrated commit | PASS, 205 of 205 (emulator on a scratch port); rerun after adding one phone test: 206 of 206. `firestore.rules` and the indexes did not change between the runs | 1 Dec 2026 |
| `firebase deploy --only firestore:indexes --project safeconnect-67d83` | PASS: "deployed indexes successfully" | 04:37 |
| `firebase deploy --only firestore:rules --project safeconnect-67d83` | PASS: "released rules to cloud.firestore" | 04:37 |
- Deployed from commit `cadcb94` (rules and indexes are the same as in the tested commit).
- The rules differ from `origin/main` only by: `volunteerApplications` and two audit actions (`VOLUNTEER_APPROVED`, `VOLUNTEER_REJECTED`). No access was widened.
- Index build state: NOT CHECKED. Open the Firebase console → Firestore → Indexes and wait until the two `rides` indexes say "Enabled" before testing the admin request filters.
- The CLI was logged in as the account already on this computer.

## Website deployment: DONE (checked 1 Dec 2026)
- The "Deploy to GitHub Pages" run for merge `a88385e` finished with success.
- The live `service-worker.js` serves `VERSION = 'v93-2026-12-01'` (read with curl).
- NOT checked: that the live pages work for a signed-in person (see the list below).

## Test results
- 34 of 34 Node and browser tests PASS. `validate_data.py`: 0 errors (7 warnings, data age).
- Browser tests on the integrated branch (1 Dec 2026, local server and Firebase emulators): signed-in 10 of 10, regression 18 of 18 (includes the service worker cache holding every listed file at v93), Emergency categories 13 of 13. These do NOT open the new dashboards (activity, My jobs, admin centre, Volunteers): that is still NOT TESTED.
- Bangla/English text reviewed for the volunteer texts; wording fixes applied.

## NOT TESTED (needs a human)
- [ ] Signed-in screens at 360 px and on desktop (user "My activity", provider "My jobs", admin counts, requests list, "Volunteers")
- [ ] A real phone
- [x] The live site serves service worker `v93-2026-12-01` (only the version was checked, not the screens)
- [ ] A real test-account flow: apply as a volunteer, admin approves, audit entry appears
- [ ] Test data deleted afterwards
- Phone-number detection (`+880`, spaces/dashes, Bangla digits) in the volunteer note: PASS in the rules test. The form's own message in the browser: NOT TESTED
