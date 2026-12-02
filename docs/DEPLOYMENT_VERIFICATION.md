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
- Index build state: **CLEARED** (see "Index verification" below). Both `rides` indexes are Enabled.
- The CLI was logged in as the account already on this computer.

## Website deployment: DONE (checked 1 Dec 2026)
- The "Deploy to GitHub Pages" run for merge `a88385e` finished with success.
- The live `service-worker.js` serves `VERSION = 'v93-2026-12-01'` (read with curl).
- NOT checked: that the live pages work for a signed-in person (see the list below).

## Test results
- Node and browser tests, full run on 1 Dec 2026: **33 of 34 PASS**. The one failure, `provide-test.mjs`, passed in two isolated reruns ("ALL OK" both times), so it is counted as a timeout under load, not a defect. `validate_data.py`: 0 errors (7 warnings, data age).
- Browser tests on the integrated branch (1 Dec 2026, local server and Firebase emulators): signed-in 10 of 10, regression 18 of 18 (includes the service worker cache holding every listed file at v93), Emergency categories 13 of 13. These do NOT open the new dashboards (activity, My jobs, admin centre, Volunteers): that is still NOT TESTED.
- Bangla/English text reviewed for the volunteer texts; wording fixes applied.

## Dashboard verification (1 Dec 2026): `tests/browser/dashboards-test.mjs`
Run with `npm run test:dashboards`. It drives the REAL site code in Chrome against the Firebase Emulator Suite with the REAL `firestore.rules` of this repo (the same file that was deployed), using test accounts and test data only. **It does not touch the production project.** Result: **17 of 17 PASS**, run twice in a row. Each screen was tested at 360 px and at 1280 px (desktop), in English.

| Screen | Evidence | Result |
|---|---|---|
| User: My activity | Shows own requests only; another rider's ride and place do not appear; provider name and bill show for a completed ride; empty state text; no horizontal overflow at 360 px; no script errors | PASS |
| User: My activity, error | With the server blocked, no made-up list appears | PASS (weak check: it only proves no list is invented) |
| Provider: My jobs | Empty state; paid, cancelled ("Cancelled by the rider"), unpaid completed ("Waiting for payment mark") rows; no rider name, e-mail or uid on the page; no overflow | PASS |
| Provider: not approved | A waiting provider does not get My jobs | PASS |
| Admin: counts and Service requests | Count cards load; request rows; Details open; the list and details show no rider name, e-mail, uid or exact position; empty state | PASS |
| Admin: Volunteers | Form validation (missing upazila, missing consent); a note with a phone number is refused and nothing is stored; a clean application is stored with exactly the allowed fields; an admin approves; the audit entry `VOLUNTEER_APPROVED` is written once by that admin; the role stays `user`; the applicant sees "approved" and the text that the role is a separate step | PASS |
| Role restrictions | A normal user and an approved provider see no admin navigation, and the admin queries (ride list, counts, audit list, volunteer list) are refused by the rules. A second user cannot approve or list an application | PASS |

What this does **not** prove:
- **Bangla** screens were not driven (only English).
- **Loading and error states** were checked only as far as listed above. A real slow network or a real server error was not tested.
- **Production data and rules:** the tests ran on emulators. Reads and writes against the deployed project were NOT tested.
- **Indexes with the emulator:** the emulator does not need indexes, so the dashboard test itself cannot prove the filtered admin list works. The build state was checked by hand in the Firebase Console instead (below).
- **Real phone:** NOT TESTED. Nothing here claims it.

One test-data lesson, not a defect: a provider whose service type is unknown to the app (`ride`) sees the generic error page on the provider screen. Real types are the ids in `src/js/ride/ride.js` (`cng`, `bike`, ...), and the test uses a real one.

## Index verification (manual, Firebase Console, 1 Dec 2026): CLEARED
Checked by a person in Firebase Console → Firestore → Indexes for project `safeconnect-67d83`. Claude could not read the build state itself (the CLI shows definitions only and `gcloud` is not logged in), so this is the team's own check, not a tool result.

| # | Collection | Scope | Fields (exact order) | State |
|---|---|---|---|---|
| 1 | `rides` | Collection | `status` ASC, `createdAt` DESC, `__name__` DESC | **Enabled** |
| 2 | `rides` | Collection | `district` ASC, `createdAt` DESC, `__name__` DESC | **Enabled** |

Both match `firestore.indexes.json` (the `__name__` field is added by Firestore itself). **The index blocker is CLEARED.**

This does NOT mean the release is fully verified. These are still **NOT TESTED**: a real phone, a real test account on the live site, the Bangla screens, and reads and writes against the deployed project. The filtered admin request list has not been run against the live indexes.

## NOT TESTED (needs a human)
- [x] The two `rides` indexes show "Enabled" in the Firebase Console (checked by hand, below)
- [ ] The screens on the live site with a real test account
- [ ] A real phone
- [ ] Bangla screens
- [ ] Test data deleted afterwards (the emulator tests leave nothing in production)
