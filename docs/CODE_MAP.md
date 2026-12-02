# Code map: where each feature and function lives

Made from the real source in `src/js/`. Names in `code` are exported functions or constants; open the file and search for the name.
Page flow: `src/index.html` loads `js/main.js`, which imports the feature modules below. `service-worker.js` caches every file for offline use.

## Page entry points: `js/`

The three scripts a page loads directly. Everything else is imported from these.

| File | What it does | Main exports |
|---|---|---|
| `main.js` | Entry script of the site: index.html loads only this file. It sets up the pages (#/ routes), the home page, area search and directory, | (page script, no exports) |
| `old-link.js` | Old address (issue #141): the site moved from preview.html to index.html ("./"). | (page script, no exports) |
| `reset.js` | Password reset page (reset.html, issue #74): the page the link in the Firebase reset email opens. | (page script, no exports) |

## Shared helpers: `js/core/`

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

## Where is the person?: `js/location/`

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

## Emergency help (SOS): `js/sos/`

The Emergency Help page, SOS message text, family confirmation and the offline SOS queue.

| File | What it does | Main exports |
|---|---|---|
| `emergency.js` | জরুরি সাহায্য (R5 of plan v4, #267): what the #/sos page adds around বিপদ বার্তা: a big 999 call, "এখন যা করবেন" | `initEmergency` |
| `help-message.js` | বিপদ বার্তা (issue #134): the help link, the SMS text and its SMS part count. | `inBangladesh`, `helpPath`, `trackLink`, `helpLink`, `parseHelp`, `pickPolice`, `minutesAgo`, `buildSms` … |
| `phone-sos-setup.js` | "আগে থেকে প্রস্তুতি" (issue #161): the phone's own Emergency SOS, brand by brand, from each company's official help | (page script, no exports) |
| `sosack.js` | SOS acknowledgement (P2): the owner asks family to confirm that they saw the SOS, and a family member confirms. | `ackLink`, `parseAck`, `newAckId`, `nameOk`, `statusRows`, `initSosAck` |
| `soscats.js` | The six kinds of emergency help on the Emergency Help page (#/sos). Each kind lists which saved helpline groups, | `catById`, `linesFor` |
| `sosqueue.js` | The offline queue for the SOS confirm request (P4). ONE record, kept on this phone until the server really has it | `loadRecord`, `saveRecord`, `dropRecord`, `newRecord`, `isPending`, `isLive`, `isOld`, `afterFailure` … |

## Services (ডাকুন / দিন): `js/ride/`

Request a service, provide a service, driver alerts and job history.

| File | What it does | Main exports |
|---|---|---|
| `driveralert.js` | New-call alert for an online driver (#365). Free and server-less: while the driver's page is open and "online", a new request | `createCallAlert` |
| `driverwatch.js` | #369: an online driver is told about new calls on EVERY page, not only on "Provide a service". | `initDriverWatch` |
| `jobhistory.js` | "My jobs" for a provider (issue #373): finished jobs from rides the provider already loaded (myRides('provider')). | `buildJobHistory`, `paidTotals` |
| `provide.js` | সেবা দিন (R4 of plan v4, #267): the provider's page on the real site, and, for an admin, approvals and rates. | `initProvide` |
| `ride-request.js` | সেবা ডাকুন on the real site (R3 of plan v4, #267): the rider asks (service, pickup, destination) → nearby approved | `initDakun` |
| `ride.js` | "ডাকুন" (service engine): request → accept → live map on both sides → bill. Pure helpers, no Firebase, so the page, | `typeOf`, `toStored`, `billTotal`, `metres`, `estimateMetres`, `etaMinutes`, `fare`, `fareParts` … |

## Live sharing: `js/live/`

Live location sharing, Safe Commute and the family view.

| File | What it does | Main exports |
|---|---|---|
| `live.js` | লাইভ লোকেশন শেয়ার, Safe Commute and the family view (SRS FR09–FR11, UC-10/11/12; plan PR-2). | `initLive` |
| `track.js` | Live location sharing and Safe Commute (SRS FR09–FR11). Pure helpers, no Firebase: the page, the family view and | `newShareId`, `parseTrack`, `plateOk`, `destinationOk`, `pointFrom`, `lowBattery`, `kmh`, `clockOffset` … |

## Accounts: `js/account/`

Firebase setup, sign-in, the signed-in workspace, "My activity".

| File | What it does | Main exports |
|---|---|---|
| `activity.js` | "My activity" (issue #372): one honest list built only from data that already exists. | `buildActivity`, `countOpen` |
| `auth.js` | Sign-in with three options, account button and sign-out (P45, issue #66). Rules: docs/ROLES.md §1-2. | `errKey`, `initAuth` |
| `firebase-config.js` | Public web config for the Firebase project safeconnect-67d83 (P45). | `firebaseConfig` |
| `firebase.js` | SafeConnect accounts (P45): Firebase App, Auth and Firestore, one pinned version from gstatic. | `setLang`, `watchUser`, `currentUser`, `signInGoogle`, `signInEmail`, `createAccount`, `saveProfile`, `resendVerify` … |
| `owner.js` | Whose numbers are these? The family numbers, saved areas and the open ride or live share kept on a phone belong to the | `switchOwner`, `forgetOwner` |
| `workspace.js` | User workspace behind #/account (P35, issue #78). Rules: docs/ROLES.md §2-3, docs/SYSTEM_DESIGN.md §4. | `syncOn`, `initWorkspace` |

## Admin, trust and reports: `js/admin/`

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
| `volunteer.js` | Volunteer application (issue #376): the application only, no tasks, no volunteer dashboard. | `initVolunteer`, `resetVolunteer`, `loadMyApp`, `loadVolunteerApps`, `volunteerCard`, `volunteersSection`, `volunteerStat` |

## Other places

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
