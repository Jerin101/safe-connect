# Final checklist: Firebase rules and real-device tests

For the team lead (Firebase owner) and the person holding the phone. Written for the demo. Nothing here is done by Claude: it needs your Firebase account and your phone.
Rules: use only **your own test accounts**, never call 999, never message a real official, delete test data afterwards (`docs/DEVICE_CHECKLIST.md` has the phone-only checks, this file does not repeat them).

Status words: **WAITING FOR MY ACTION** (you must do it) · **NOT VERIFIED** (nobody has seen it work in production).

---

## Part A. Production Firestore rules

Project ID: `safeconnect-67d83`. There is no `.firebaserc`, so every command needs `--project safeconnect-67d83`.
The only recorded deploy is 1 Dec 2026, commit `cadcb94` (`docs/DEPLOYMENT_VERIFICATION.md`). Rules changed after it:

| Issue | Date | What was added to `firestore.rules` | Where to look (rules file on `main`, 651 lines) |
|---|---|---|---|
| #401 | 4 Dec | volunteer tasks: `match /volunteerTasks/{taskId}` | line ~621 |
| #435 | 12 Dec | public volunteer list: `match /volunteers/{uid}` and its audit rules | line ~577 |
| #442 (PR #455, not merged yet) | 13 Dec | `volunteerPauses`, `pauseLimits`, verified-only read | see PR #455 |

### A1. Which rules are published now? (Firebase Console, no command needed)
1. Open https://console.firebase.google.com and choose project **safeconnect-67d83**.
2. Build > Firestore Database > **Rules** tab. Note the "Last published" date.
3. Search the text for `volunteerTasks` and for `match /volunteers/`.
   - Both found: #401 and #435 are published. Go to A2.
   - `volunteerTasks` missing: #401 is **not** published. Missing `/volunteers/`: #435 is **not** published. Both need the deploy in A3.
4. Exact comparison (optional, 2 minutes): copy the whole Console text into a file `console-rules.txt`, then in the repo folder run
   `git diff --no-index --ignore-all-space console-rules.txt firestore.rules`
   (this only compares two files on your PC: it changes nothing). No output = identical.

### A2. Deploy (only you do this; use your own login)
1. `firebase login:list` shows who is logged in. It must be **your** authorised account. If it is someone else, run `firebase logout`, then `firebase login`.
2. Use a clean copy of the commit you want, so your unfinished work is not deployed:
   `git worktree add ../safe-connect-deploy origin/main` (creates a second folder with a clean copy of `main`; it does not touch your current work)
3. In that folder: `npm run test:rules` (must say 0 failed, 268 tests after PR #455 is merged).
4. `firebase deploy --only firestore:rules --project safeconnect-67d83`
   (publishes the rules file only; no data, no indexes, no hosting).
5. Remove the extra folder when done: `git worktree remove ../safe-connect-deploy`.

### A3. Order for PR #455 (security fix #442)
1. Read the PR diff (rules section first).
2. Merge PR #455, wait for the GitHub Pages deploy (the site service worker becomes `v119-2026-12-13`).
3. **Immediately** deploy the rules (A2). Until then, "Report this volunteer" shows "Could not send the report", nothing else breaks.

### A4. Prove production has the intended rules (needs a real verified test account and a real unverified one)
| # | Steps | Expected | Failure looks like | Evidence to send |
|---|---|---|---|---|
| 1 | Console > Rules tab: "Last published" is today; search `volunteerPauses` and `pauseLimits` | Both found | Not found, or old date | Screenshot |
| 2 | Run the A1 step 4 diff again | No output | Any difference | Output |
| 3 | Sign in with a **verified** test account, open an area page that has a shown volunteer | The "volunteers who can help" section shows | Section hidden although an entry is shown | Screenshot |
| 4 | Sign in with an **unverified** test account (new e-mail, link not clicked), open the same page | Section hidden, no error window | Names visible | Screenshot |
| 5 | Verified account taps "Report this volunteer" and confirms | Thank-you message; entry disappears for you; admin sees "Hidden: reported" | "Could not send" | Screenshot |
| 6 | Same account reports a 2nd entry within 30 s | Message about waiting about 30 seconds | The report goes through | Screenshot |
| 7 | After 5 reports in one day, try a 6th | "You can send up to 5 reports a day" | A 6th report goes through | Screenshot |
| 8 | Admin: Firebase Console > Firestore > `volunteerPauses` > the entry | Shows `pausedBy` = the reporter's uid | Missing | Screenshot |
| 9 | Admin resumes the entry in the dashboard | Entry shows again | Error | Screenshot |

Afterwards delete the test entries, the test accounts and the documents in `volunteerPauses` and `pauseLimits` that the test made (Console > Firestore).

---

## Part B. Real phone and signed-in checks

Test on a real Android phone (Chrome) and, if you can, an iPhone (Safari), on the live site: https://jerin101.github.io/safe-connect/
Send back for every row: PASS or FAIL, the phone model and browser, and a screenshot for a FAIL.

| # | Area | Steps | Expected | Failure looks like |
|---|---|---|---|---|
| 1 | Emergency, no login | Fresh browser, no login. Open the site, tap "999" in the header | Phone dialer opens with 999 (do not press call) | Nothing happens, or another number |
| 2 | Numbers, no login | Open Emergency numbers, pick a category, pick an area | Numbers with source link and check date | Empty list, overflow, error |
| 3 | Language | Switch Bangla <-> English on home, numbers, SOS | Every text changes; no English left in Bangla mode | Mixed or missing text |
| 4 | Theme | Switch light/dark on the same pages | Text readable, no white boxes in dark | Unreadable text |
| 5 | Layout and touch | Hold the phone upright, open home, numbers, SOS, area | No sideways scrolling; buttons are easy to hit | Horizontal scroll, tiny buttons, overlapping text |
| 6 | Location, allow | Tap "Find help near me", choose **Allow** | Your area is found and nearby services are listed | Spinner forever, wrong district |
| 7 | Location, deny | Tap it again after choosing **Block** in the browser site settings | A clear message to allow location, 999 still shown | Blank screen, no message |
| 8 | Location, no signal | Turn on airplane mode, tap it | A clear "no position/offline" message, numbers still open | Crash or endless wait |
| 9 | Map | Open a map (nearby, SOS preview) with Wi-Fi on | Map shows, markers visible, zoom buttons easy to tap, credit link present | Grey tiles, no marker |
| 10 | Offline | Open `#/sos` online, wait 10 s, airplane mode, reload | Page, 999 and a category's numbers still show | Browser "no connection" page |
| 11 | Recovery | Turn airplane mode off | The site works again without reinstalling; no stale data banner stuck | Stays broken until you clear data |
| 12 | Install | Browser menu > Add to Home screen | Opens full screen; works offline | Opens as a normal tab only |
| 13 | Login | Sign in with a test account, then sign out | "My activity" appears, then disappears; guest pages unchanged | Stuck signed in |
| 14 | Verified vs unverified | See Part A4 rows 3 and 4 | As written there | As written there |
| 15 | Volunteer list and report | See Part A4 rows 5 to 7 | As written there | As written there |
| 16 | Provider workspace | Test account with provider role: open "Provide a service", Dashboard | One main button; a "Waiting for approval" chip while pending; red message under a wrong field | Error only at the top, two main buttons |
| 17 | Admin dashboard | Test admin account: open Dashboard (phone and laptop) | Summary strip and the lists open; no text cut off | Blank list, overlap |
| 18 | Search by keyboard (laptop) | Home > "Find your area": type 3 letters, Arrow Down, Enter | The area opens | Nothing opens |

Not for the demo: the Firebase rules tests prove the rules **in the emulator**, not in production. Only Part A4 proves production.
