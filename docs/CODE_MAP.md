# Code map: where each feature is implemented

Use this page to find the **real code** for a feature and to explain how it is connected. Every path and function name below was checked against the source in `src/js/` (a script compares them, see the end of the page).

## 1. Code versus planning documents

| Kind | Where | Label |
|---|---|---|
| **Implemented code (this is the product)** | `src/` (website), `firestore.rules`, `tools/` (Python data scripts) | **IMPLEMENTED** |
| Tests of that code | `tests/` | IMPLEMENTED (tests) |
| Requirements, plans, diagrams, reports | `docs/` | **PLANNING / DOCUMENTATION, not code** |
| Team journals and generated reports | `journal/`, `project_management/`, `submission_reports/` | Documentation |

Planning documents inside `docs/` (none of them is loaded by the website):

| Document | What it is |
|---|---|
| `docs/srs/SafeConnect_SRS.md` (and `.pdf`) | Requirements (FR01-FR16) |
| `docs/PROJECT_PLAN.md`, `docs/ISSUES.md`, `docs/BUILD_PLAN.md`, `docs/FEATURES.md`, `docs/plans/`, `docs/workstreams/` | Plans and task lists |
| `docs/SYSTEM_DESIGN.md`, `docs/ROLES.md`, `docs/SOS_ACK.md`, `docs/DESIGN.md`, `docs/FIREBASE_SETUP.md` | Design decisions |
| `docs/design/portal*.html` | Early design drafts. **Not** the real site; they still import old file paths |
| `docs/reports/`, `docs/DEPLOYMENT_VERIFICATION.md`, `docs/CLEANUP_REPORT.md` | Results and reports |
| `docs/CLASS_DIAGRAM*`, `docs/ER_DIAGRAM*` (UML class diagram, ER diagram, data dictionary, validation notes) | **Conceptual** diagrams, see section 3. They come with their own commits and may not be in every branch yet |

## 2. Features: file, functions, entry point

How the pieces connect, in one line: `index.html` loads `js/main.js`. `main.js` has a router (`route()`, run on every `hashchange`) and calls the `init...()` functions of the feature modules. Modules receive helpers through a `ctx` object (no globals). Only `js/account/firebase.js` talks to Firebase; it is loaded with `import()` only after a tap, so people without an account send nothing (CLAUDE.md rule 5).

### 2.1 SOS (send a help message to family)
- **Page:** `#/sos` (the router's internal name is `send`).
- **Entry:** `openSos()` and `showSos()` in `js/main.js`; the message text is made by `sosMessage()` in `main.js`.

| File | Main functions | Purpose |
|---|---|---|
| `js/main.js` | `sosMessage`, `setSosPos`, `openSos`, `showSos` | Builds the SOS message, keeps the best GPS position, opens the SOS page |
| `js/sos/help-message.js` | `helpLink`, `parseHelp`, `buildSms`, `smsParts`, `pickPolice`, `inBangladesh` | Makes the help link and the SMS text, counts SMS parts, picks the nearest police record |
| `js/core/geo.js` | `locate`, `locateBest`, `geoCode` | The one way every page asks the phone for its position |
| `js/sos/sosack.js` | `initSosAck`, `ackLink`, `parseAck`, `newAckId`, `statusRows` | Family confirmation: the owner asks, a family member confirms (page `#/ack/<id>`) |
| `js/sos/sosqueue.js` | `newRecord`, `attempt`, `afterFailure`, `loadRecord`, `saveRecord` | Keeps the confirm request on the phone until the server really has it (retry, idempotent) |
| `js/core/siren.js` | `startSiren`, `stopSiren`, `canSiren`, `toneAt` | Loud two-tone siren (max one minute) |
| `js/sos/phone-sos-setup.js` | `BRANDS`, `LIVE`, `CHECKED` (data) | Page `#/prepare`: how to set up the phone's own Emergency SOS, by brand |
| `js/account/firebase.js` | `createSosEvent`, `readSosEvent`, `ackSosEvent`, `myAck`, `listAcks`, `closeSosEvent` | The only server part: a record with no location and no phone number |

Connected to: Emergency Help (2.2) shows on the same page; Live location (2.5) can be started from the SOS page.

### 2.2 Emergency Help (numbers and what to do)
- **Page:** `#/sos` and `#/sos/<kind>`; numbers also under `#/numbers`.
- **Entry:** `initEmergency(ctx)` in `js/sos/emergency.js`, called from `js/main.js`.

| File | Main functions | Purpose |
|---|---|---|
| `js/sos/emergency.js` | `initEmergency` | Draws the big 999 call, short steps for the chosen situation, the area's numbers and the national helplines (with sources) |
| `js/sos/soscats.js` | `CATS`, `CAT_IDS`, `catById`, `linesFor` | The six kinds of emergency help and which helplines belong to each |
| `js/core/offlinepack.js` | `buildPack`, `savePack`, `loadPack`, `clearPack` | Saves 999, national helplines and the area numbers on the phone |
| `js/core/speak.js` | `canSpeak`, `speak`, `stopSpeaking` | Read-aloud (phone's own speech engine) |
| `js/core/data.js` | `loadAll`, `areaContacts`, `findAreas` | Loads the official contact data and answers searches |
| `src/data/` | (JSON files) | Official contacts, each with its `source_url`; changed only by `tools/` scripts |

### 2.3 Volunteer
- **Page:** `#/account` (a section inside the signed-in workspace).
- **Entry:** `initVolunteer(helpers)` in `js/admin/volunteer.js`, called from `initWorkspace` in `js/account/workspace.js`.

| File | Main functions | Purpose |
|---|---|---|
| `js/admin/volunteer.js` | `initVolunteer`, `loadMyApp`, `volunteerCard`, `loadVolunteerApps`, `volunteersSection`, `volunteerStat` | The application form and status card for a user; the review list for an admin |
| `js/account/firebase.js` | `myVolunteerApp`, `applyVolunteer`, `withdrawVolunteerApp`, `pendingVolunteerApps`, `reviewVolunteerApp` | Reads and writes `volunteerApplications` (private; rules in `firestore.rules`) |

### 2.4 Driver and ride ("ডাকুন" request, "দিন" provide)
- **Pages:** `#/dakun` (ask for a service), `#/provide` (provider page).
- **Entry:** `initDakun(ctx)` in `js/ride/ride-request.js`, `initProvide(ctx)` in `js/ride/provide.js`, `initDriverWatch(ctx)` in `js/ride/driverwatch.js`; all started from `js/main.js`.

| File | Main functions | Purpose |
|---|---|---|
| `js/ride/ride-request.js` | `initDakun` | Rider page: choose service, pickup, destination, request, follow the ride |
| `js/ride/provide.js` | `initProvide` | Provider page: apply, go online, accept, trip steps, mark paid |
| `js/ride/ride.js` | `billTotal`, `metres`, `etaMinutes`, `typeOf`, `RIDE_TYPES`, `STATUSES` | Pure helpers (no screen, no Firebase): fare, distance, time, statuses |
| `js/ride/driverwatch.js` | `initDriverWatch` | Tells an online driver about new calls on every page |
| `js/ride/driveralert.js` | `createCallAlert` | Sound, vibration and notification for a new call |
| `js/ride/jobhistory.js` | `buildJobHistory`, `paidTotals` | "My jobs" list and paid totals for a provider |
| `js/location/routemap.js` | (see the module table) | Route drawn on the site's own map |
| `js/account/firebase.js` | `requestRide`, `watchRide`, `watchRequests`, `acceptRide`, `arrived`, `startTrip`, `completeRide`, `markPaid`, `cancelRide`, `rateRide`, `goOnline`, `goOffline`, `applyProvider`, `readRates`, `setRates` | Rides, provider state and fare rates in Firestore |

### 2.5 Live location sharing and Safe Commute
- **Pages:** `#/live` (share), `#/track/<id>` (family view).
- **Entry:** `initLive(ctx)` in `js/live/live.js`, called from `js/main.js`; `js/live/track.js` is loaded with `import()` when needed.

| File | Main functions | Purpose |
|---|---|---|
| `js/live/live.js` | `initLive` | Start/stop a share, send the position every few seconds, the family map view |
| `js/live/track.js` | `newShareId`, `parseTrack`, `pointFrom`, `plateOk`, `destinationOk`, `lowBattery`, `clockOffset` | Pure helpers: share id, link parsing, position and battery data, clock difference |
| `js/account/firebase.js` | `startShare`, `sendLive`, `watchLive`, `watchShare`, `updateShare`, `setCommute`, `endShare`, `clearLive`, `cleanExpiredShares` | Share records in Firestore (limits: 20 a day, 60 s apart) |

### 2.6 Admin
- **Page:** `#/account`, extra sections shown only to an admin.
- **Entry:** `initAdmin`, `initAdminRides` (and `initVolunteer`) are called from `initWorkspace` in `js/account/workspace.js`; `initReports` is called from `initAuth` in `js/account/auth.js`.

| File | Main functions | Purpose |
|---|---|---|
| `js/admin/admin.js` | `initAdmin`, `openAdmin`, `dashCards`, `usersSection`, `auditSection`, `roleAuditFields` | Dashboard cards, users and roles, audit log |
| `js/admin/adminrides.js` | `initAdminRides`, `loadCounts`, `countStats`, `ridesSection` | Read-only list and counts of service requests |
| `js/admin/admincenter.js` | `serverFilter`, `filterRides`, `rideView`, `loadedCounts`, `nextCursor`, `pendingProviders` | Pure helpers for that list (no screen, no Firebase) |
| `js/admin/reports.js` | `initReports`, `reportFields`, `missingFields`, `auditFields`, `flush` | Wrong-number reports and "missing place" requests |
| `js/admin/reportqueue.js` | `enqueue`, `flushQueue`, `listQueue`, `makeItem` | Reports written offline are sent later |
| `js/account/firebase.js` | `listUsers`, `setUserRole`, `listAudit`, `allReports`, `setReportStatus`, `adminCounts`, `adminRides`, `approveProvider`, `rejectProvider` | Admin reads and writes (every change also writes an `audit` record) |

### 2.7 Authentication and accounts
- **Pages:** sign-in window over any page, `#/account`, and `reset.html` (password reset).
- **Entry:** `initAuth(helpers)` in `js/account/auth.js`, called from `js/main.js`; `js/reset.js` for `reset.html`.

| File | Main functions | Purpose |
|---|---|---|
| `js/account/auth.js` | `initAuth`, `errKey` | Sign-in window (three options), account button, sign-out; loads Firebase only after a tap |
| `js/account/firebase.js` | `signInGoogle`, `signInEmail`, `createAccount`, `resendVerify`, `resetPassword`, `confirmReset`, `signOutNow`, `watchUser`, `roleOf` | Firebase App, Auth and Firestore (one pinned version from gstatic) |
| `js/account/firebase-config.js` | `firebaseConfig` | The public web config (the only key allowed in the repo, see `.gitleaks.toml`) |
| `js/account/workspace.js` | `initWorkspace` | The signed-in area behind `#/account` |
| `js/account/owner.js` | `switchOwner`, `forgetOwner` | Keeps one person's data on the phone separate from the next person's |
| `js/account/activity.js` | `buildActivity`, `countOpen` | "My activity" list |
| `js/reset.js` | (page script) | The page the password-reset email link opens |
| `firestore.rules` | (rules file) | Who may read and write each collection (tested by `tests/rules/`) |

### 2.8 Offline support (PWA)
- **Entry:** `navigator.serviceWorker.register('service-worker.js')` at the end of `js/main.js`.

| File | Main functions | Purpose |
|---|---|---|
| `src/service-worker.js` | `install`, `activate`, `fetch` handlers; `VERSION`; `FILES` list | Saves every page, script, data file and icon; own files come from the cache first, a fresh copy is downloaded in the background; old caches are deleted on a new `VERSION` |
| `src/manifest.json` | (settings) | Install to the home screen |
| `js/core/offlinepack.js` | `buildPack`, `savePack`, `loadPack` | The emergency numbers saved on the phone |
| `js/sos/sosqueue.js` | `saveRecord`, `loadRecord`, `attempt` | SOS confirm request kept until it is sent |
| `js/admin/reportqueue.js` | `enqueue`, `flushQueue` | Reports kept until the internet and a sign-in are back |
| `js/core/netstatus.js` | `initNetStatus`, `netState` | The Online / Slow / Offline chip |
| `js/old-link.js` | (page script) | Sends the old `preview.html` address to the site, keeping `?...` and `#/...` |

When a file in `FILES` changes, raise `VERSION` in `service-worker.js` so phones fetch it.

## 3. Conceptual diagrams versus implemented code

- **There are no `class` declarations in `src/js/` or `tools/`.** The site is plain ES modules with exported functions (no framework, CLAUDE.md rule 3). A teacher looking for classes will find functions and modules.
- **UML class diagram (`docs/CLASS_DIAGRAM.*`): conceptual.** Its 14 classes are *domain classes*: each stands for a Firestore document type. Their "operations" are the exported functions of `js/account/firebase.js` that read or write that document. They are not classes in the code.
- **ER diagram (`docs/ER_DIAGRAM*`): conceptual model of the stored data.** Fields come from `firestore.rules` and the code that writes them. The data dictionary lists them.
- **SRS and activity or flow descriptions: requirements.** They say what the site should do (`FR01`-`FR16`); the code above is how it is done.
- The ground truth is always the code and `firestore.rules`. If a diagram and the code differ, the code is right.

## 4. How the code map was checked

`docs/CODE_MAP.md` is generated from the source for the module tables in section 5. Sections 1-3 are written by hand; a check script confirmed that every `js/...` path above exists and every function or constant named in a feature table exists in the file it is listed under (or in `js/account/firebase.js` for the Firestore rows).

## 5. All modules (generated from the source)

Names in `code` are exported functions or constants; open the file and search for the name.

### 5.1 Page entry points: `js/`

The three scripts a page loads directly. Everything else is imported from these.

| File | What it does | Main exports |
|---|---|---|
| `main.js` | Entry script of the site: index.html loads only this file. It sets up the pages (#/ routes), the home page, area search and directory, | (page script, no exports) |
| `old-link.js` | Old address (issue #141): the site moved from preview.html to index.html ("./"). | (page script, no exports) |
| `reset.js` | Password reset page (reset.html, issue #74): the page the link in the Firebase reset email opens. | (page script, no exports) |

### 5.2 Shared helpers: `js/core/`

Used by many features: data loading and search, GPS, icons, offline pack, network chip, speech, siren.

| File | What it does | Main exports |
|---|---|---|
| `category-words.js` | Everyday words for the 12 categories (SRS FR03, LOC-02): "osudher dokan" -> pharmacy, "teler pump" -> fuel. | `matchCategory` |
| `data.js` | SafeConnect data module: loads the data files and answers | `norm`, `loadAll`, `upazilas`, `localAreas`, `areaContacts`, `wordKey`, `soundKey`, `editDistance` … |
| `geo.js` | One way to ask the phone for its position, used by every page (live share, SOS, near me, ডাকুন, my area). | `locate`, `locateBest`, `geoCode` |
| `icons.js` | The site's own line icons (A1, DEMO_TO_REAL_PLAN; the same set as /demo/): 24 x 24, stroke only, one colour | `icon` |
| `netstatus.js` | Network status (plan section 3B): a small chip says Online, Slow connection or Offline, so the person knows whether the | `netState`, `initNetStatus` |
| `offlinepack.js` | Offline emergency pack (plan section 3A): 999, the national helplines and (if the person lets the phone remember the | `buildPack`, `savePack`, `loadPack`, `clearPack` |
| `phonetic.js` | SafeConnect phonetic search key (kit by Claude chat, 9 Nov 2026; wired into js/core/data.js as an extra key). | `soundKey`, `keysOf`, `headsOf`, `buildIndex`, `keyScore`, `search` |
| `siren.js` | Siren (guide: "Siren and silent SOS"). A loud two-tone sound from the phone's own speaker (Web Audio API) to attract | `toneAt`, `canSiren`, `isOn`, `stopSiren`, `startSiren` |
| `speak.js` | Read aloud (plan section 6, accessibility: voice help). Uses the phone's own speech engine (Web Speech API), so nothing is | `canSpeak`, `stopSpeaking`, `speak` |

### 5.3 Where is the person?: `js/location/`

GPS to area: boundaries, nearest union centre, auto location, categories near me, route map.

| File | What it does | Main exports |
|---|---|---|
| `areapoly.js` | M1.2: which UPAZILA boundary is a position inside? Per-district layers made from BBS COD-AB v03 (OCHA HDX, CC BY-IGO, | `decodeRing`, `validDistrict`, `validIndex`, `districtsAt`, `edgeDistanceM`, `createAreaPolygons` |
| `autoloc.js` | Auto location, opt-in (issue #105). Off by default. When the person turns on "Update my area | `createAutoLoc` |
| `locate.js` | M1.3: one answer for "which area is this position in?" with the five rules of workstream D, on top of the official BBS | `inCountryBox`, `locateArea` |
| `location.js` | SafeConnect location module: phone GPS -> nearest union / town / upazila. | `loadLocations`, `loadUpazilaCentres`, `permissionState`, `getPosition`, `getSosPosition`, `distanceKm`, `nearestUpazilaCentre`, `nearestPlace` |
| `near.js` | Categories near the person (R1 of plan v4, #267): 12 categories in all 64 districts, a map inside the page with the | `km`, `sunTimes`, `initNear` |
| `routemap.js` | Directions inside the site (no jump to Google Maps): a road route drawn on our own Leaflet map, and a small live | `roadRoute`, `drawRoad`, `createLiveMap` |
| `unioncentre.js` | M1.2: the NEAREST UNION CENTRE to a position, from the official BBS union centre points of one district file | `distanceM`, `nearestUnionCentre`, `describePosition` |
| `whereami.js` | "Where the map puts you" (M1.2): division, district and upazila from the official BBS boundaries, plus the NEAREST UNION | `whereAmI`, `renderWhere` |

### 5.4 Emergency help (SOS): `js/sos/`

The Emergency Help page, SOS message text, family confirmation and the offline SOS queue.

| File | What it does | Main exports |
|---|---|---|
| `emergency.js` | জরুরি সাহায্য (R5 of plan v4, #267): what the #/sos page adds around বিপদ বার্তা: a big 999 call, "এখন যা করবেন" | `initEmergency` |
| `help-message.js` | বিপদ বার্তা (issue #134): the help link, the SMS text and its SMS part count. | `inBangladesh`, `helpPath`, `trackLink`, `helpLink`, `parseHelp`, `pickPolice`, `minutesAgo`, `buildSms` … |
| `phone-sos-setup.js` | "আগে থেকে প্রস্তুতি" (issue #161): the phone's own Emergency SOS, brand by brand, from each company's official help | (page script, no exports) |
| `sosack.js` | SOS acknowledgement (P2): the owner asks family to confirm that they saw the SOS, and a family member confirms. | `ackLink`, `parseAck`, `newAckId`, `nameOk`, `statusRows`, `initSosAck` |
| `soscats.js` | The six kinds of emergency help on the Emergency Help page (#/sos). Each kind lists which saved helpline groups, | `catById`, `linesFor` |
| `sosqueue.js` | The offline queue for the SOS confirm request (P4). ONE record, kept on this phone until the server really has it | `loadRecord`, `saveRecord`, `dropRecord`, `newRecord`, `isPending`, `isLive`, `isOld`, `afterFailure` … |

### 5.5 Services (ডাকুন / দিন): `js/ride/`

Request a service, provide a service, driver alerts and job history.

| File | What it does | Main exports |
|---|---|---|
| `driveralert.js` | New-call alert for an online driver (#365). Free and server-less: while the driver's page is open and "online", a new request | `createCallAlert` |
| `driverwatch.js` | #369: an online driver is told about new calls on EVERY page, not only on "Provide a service". | `initDriverWatch` |
| `jobhistory.js` | "My jobs" for a provider (issue #373): finished jobs from rides the provider already loaded (myRides('provider')). | `buildJobHistory`, `paidTotals` |
| `provide.js` | সেবা দিন (R4 of plan v4, #267): the provider's page on the real site, and, for an admin, approvals and rates. | `initProvide` |
| `ride-request.js` | সেবা ডাকুন on the real site (R3 of plan v4, #267): the rider asks (service, pickup, destination) → nearby approved | `initDakun` |
| `ride.js` | "ডাকুন" (service engine): request → accept → live map on both sides → bill. Pure helpers, no Firebase, so the page, | `typeOf`, `toStored`, `billTotal`, `metres`, `estimateMetres`, `etaMinutes`, `fare`, `fareParts` … |

### 5.6 Live sharing: `js/live/`

Live location sharing, Safe Commute and the family view.

| File | What it does | Main exports |
|---|---|---|
| `live.js` | লাইভ লোকেশন শেয়ার, Safe Commute and the family view (SRS FR09–FR11, UC-10/11/12; plan PR-2). | `initLive` |
| `track.js` | Live location sharing and Safe Commute (SRS FR09–FR11). Pure helpers, no Firebase: the page, the family view and | `newShareId`, `parseTrack`, `plateOk`, `destinationOk`, `pointFrom`, `lowBattery`, `kmh`, `clockOffset` … |

### 5.7 Accounts: `js/account/`

Firebase setup, sign-in, the signed-in workspace, "My activity".

| File | What it does | Main exports |
|---|---|---|
| `activity.js` | "My activity" (issue #372): one honest list built only from data that already exists. | `buildActivity`, `countOpen` |
| `auth.js` | Sign-in with three options, account button and sign-out (P45, issue #66). Rules: docs/ROLES.md §1-2. | `errKey`, `initAuth` |
| `firebase-config.js` | Public web config for the Firebase project safeconnect-67d83 (P45). | `firebaseConfig` |
| `firebase.js` | SafeConnect accounts (P45): Firebase App, Auth and Firestore, one pinned version from gstatic. | `setLang`, `watchUser`, `currentUser`, `signInGoogle`, `signInEmail`, `createAccount`, `saveProfile`, `resendVerify` … |
| `owner.js` | Whose numbers are these? The family numbers, saved areas and the open ride or live share kept on a phone belong to the | `switchOwner`, `forgetOwner` |
| `workspace.js` | User workspace behind #/account (P35, issue #78). Rules: docs/ROLES.md §2-3, docs/SYSTEM_DESIGN.md §4. | `syncOn`, `initWorkspace` |

### 5.8 Admin, trust and reports: `js/admin/`

Admin pages, wrong-number reports, verification, place status, volunteer form.

| File | What it does | Main exports |
|---|---|---|
| `admin.js` | Admin workspace (P44, issue #65): dashboard cards, users and roles, audit log. Rules: firestore.rules | `roleAuditFields`, `dashCards`, `usersSection`, `auditSection`, `initAdmin`, `openAdmin`, `adminOnline`, `clearAdminMsg` … |
| `admincenter.js` | Admin "Service requests" center (issue #374): pure helpers, no DOM and no Firebase. | `dayStart`, `serverFilter`, `filterRides`, `rideView`, `loadedCounts`, `nextCursor`, `pendingProviders` |
| `adminrides.js` | Admin "Service requests" section and the count cards (issue #374). Read only: an admin looks, nobody changes a ride here. | `initAdminRides`, `resetAdminRides`, `loadCounts`, `countStats`, `ridesSection` |
| `community.js` | Place status ("এখন খোলা? তেল আছে?"): pure helpers, no Firebase. The page and tests/rules/community.rules.test.mjs both | `placeValueBn`, `districtKey`, `nextPlaceStatus`, `isOutdated`, `toMs`, `placeStatusText`, `confidence` |
| `reportqueue.js` | Sync queue for reports made offline (plan section 3C). A wrong-number report or a "missing place" request written with no | `makeItem`, `itemFields`, `listQueue`, `countQueue`, `enqueue`, `removeItem`, `flushQueue` |
| `reports.js` | Wrong-number reports (P18, issue #79). Rules: firestore.rules ("reports", "audit"), docs/SYSTEM_DESIGN.md §6. | `districtOk`, `hasPhone`, `reportFields`, `missingFields`, `auditFields`, `flush`, `initReports` |
| `verification.js` | How sure are we about a place? (P3) One small pure function, so the rule is the same on every page and is tested. | `verificationOf` |
| `verify.js` | Trust and verification (teacher's plan, section 1). Every contact shows WHO checked it, HOW, WHEN and when the next | `reviewDays`, `isEmergency`, `review`, `tasks` |
| `volunteer.js` | Volunteer application (issue #376): the application only. Tasks are in `volunteer-tasks.js`. | `initVolunteer`, `resetVolunteer`, `loadMyApp`, `loadVolunteerApps`, `volunteerCard`, `volunteersSection`, `volunteerStat` |
| `volunteer-tasks.js` | Volunteer tasks (use cases 17 and 18): a volunteer sees and updates the tasks meant for them; an admin creates and cancels tasks (audited). Rules: `volunteerTasks`. | `initTasks`, `resetTasks`, `loadMyTasks`, `loadAdminTasks`, `volunteerTasksCard`, `volunteerTasksAdmin` | `account/workspace.js` |

### 5.9 Other places

| Path | What it is |
|---|---|
| `src/js/lang/bn.json`, `en.json` | All text shown to users (Bangla and English) |
| `src/css/base.css`, `ui.css`, `preview.css` | Colours/sizes (variables), components, page layout |
| `src/service-worker.js` | Offline cache: the list of every file to save. Change `VERSION` when any listed file changes |
| `src/manifest.json` | Install-to-home-screen settings (PWA) |
| `src/data/` | Official contact data (only changed by `tools/` scripts) |
| `src/demo/` | The design demo and the ride simulator (not linked from the site) |
| `src/pilot/polygons.js` | Early upazila-boundary pilot, tested in CI, not used by the pages |
| `firestore.rules` | Who may read and write what in Firestore |
| `tools/` | Python data scripts (standard library only) |
| `tests/` | All tests; `tests/README.md` says how to run them |

