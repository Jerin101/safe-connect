# SafeConnect – class diagram validation

Files: `docs/CLASS_DIAGRAM.drawio` (source), `.svg`, `.png`. Checked on 2 Dec 2026 against `src/js/account/firebase.js`, `firestore.rules` and `docs/ER_DIAGRAM_DATA_DICTIONARY.md`. No application code was changed.

## 1. Main limitation: the project has no real classes

- `src/js/*.js` has **no `class` declaration**. The site is plain ES modules with exported functions (no framework, by design: CLAUDE.md rule 3).
- `tools/*.py` has no class either. The only `class` keywords are `unittest.TestCase` suites and a fake `Ctx`/`Notif` in `tests/` (test code, not the domain).
- So **all 14 classes in the diagram are conceptual domain classes**, not code classes. Each one stands for a Firestore document type (from `firestore.rules`). Its **operations are the exported functions of `src/js/account/firebase.js`** that read or write that document type.
- Not every collection is drawn (see section 5).

## 2. Notation choices (so nothing is invented)

- **Attributes** = the fields allowed by `firestore.rules` (`keys().hasOnly([...])`). Marked `+` because Firestore fields have no private/protected.
- **Types** are shown only where a rule proves them (`is string`, `is int`, `is number`, `is timestamp`, `is map`, `== true/false`, a regex, a value list, or `serverTimestamp()`). `id`, `uid`, `fields`, `p`, `result`, … have **no type in the source and none was added**.
- **Operations** = exported functions with their real parameter names. Return type `Promise` because the function is `async` or returns a Firestore write/read promise. Only a selection per class is shown (e.g. `watch*` listeners are left out).
- The functions are module functions, not methods. They are placed on the class whose document they change. This is a modelling choice, not something in the code.

## 3. Classes (14) and evidence

| Class | Firestore path | Operations from `firebase.js` |
|---|---|---|
| User | `users/{uid}` | saveProfile, roleOf, setUserRole, listUsers |
| FamilyMember | `family/{uid}/people/{personId}` | readFamily, saveFamily, deleteFamily |
| Report | `reports/{id}` | sendReport, myReports, allReports, setReportStatus |
| VolunteerApplication | `volunteerApplications/{uid}` | applyVolunteer, withdrawVolunteerApp, pendingVolunteerApps, reviewVolunteerApp |
| AuditEntry | `audit/{id}` | listAudit |
| SosEvent | `sos_events/{id}` | createSosEvent, readSosEvent, closeSosEvent |
| SosAck | `sos_events/{id}/acks/{uid}` | ackSosEvent, myAck, listAcks |
| LiveShare | `live_shares/{id}` | startShare, updateShare, endShare |
| Provider | `providers/{uid}` | applyProvider, withdrawProvider, pendingProviders, approveProvider, rejectProvider |
| ProviderPrivate | `providerPrivate/{uid}` | saveProviderPrivate, hasProviderPrivate, readProviderPrivate |
| Ride | `rides/{id}` | requestRide, acceptRide, arrived, startTrip, completeRide, markPaid, cancelRide, rateRide |
| PlacePoint | the `pickup` / `drop` map inside a ride (`placeMap` rule: lat, lon, label) | none |
| RidePosition | `rides/{id}/live/{who}` | sendLive, clearLive |
| FareRate | `fare_rates/{district__type}` | readRates, readRateTable, setRates |

## 4. Relationships (15) and evidence

No inheritance exists in the code, so **0 generalizations**. No artificial parent was added.

| # | Relationship | Multiplicity | Evidence |
|---|---|---|---|
| 1 | User – FamilyMember (composition) | 1 – 0..3 | Subcollection of the user. Person IDs are `p1`–`p3` (data dictionary, `saveFamily`) |
| 2 | User – Report | 1 – 0..* | `reports.uid == auth.uid` |
| 3 | User – VolunteerApplication | 1 – 0..1 | Document ID = uid (one per person) |
| 4 | User – AuditEntry | 1 – 0..* | `audit.actorUid == auth.uid` (admin) |
| 5 | User – SosEvent | 1 – 0..* | `sos_events.uid == auth.uid` |
| 6 | User – LiveShare | 1 – 0..* | `live_shares.uid == auth.uid` |
| 7 | SosEvent – SosAck (composition) | 1 – 0..* | `acks` is a subcollection of the event |
| 8 | User – Provider | 1 – 0..1 | Document ID = uid, created by the signed-in user |
| 9 | Provider – ProviderPrivate (composition) | 1 – 0..1 | Same uid. `withdrawProvider` deletes the private document first, then the provider |
| 10 | User – Ride (rider) | 1 – 0..* | `rides.riderUid == auth.uid` |
| 11 | Provider – Ride | 0..1 – 0..* | `providerUid` is set only when a provider accepts |
| 12 | Ride – PlacePoint `pickup` (composition) | 1 – 1 | `pickup` is required (`placeMap`) |
| 13 | Ride – PlacePoint `drop` (composition) | 1 – 0..1 | `drop` is optional |
| 14 | Ride – RidePosition (composition) | 1 – 0..2 | `live/{who}`, `who` is `rider` or `provider`; `clearLive` removes them |
| 15 | Ride ⇢ FareRate (dependency, dashed) | – | Create rule `hasRate(district, type)` reads the rate document. No field links them |

Totals: **14 classes, 15 relationships** = 8 associations, 6 compositions (rows 1, 7, 9, 12, 13, 14), 1 dependency, **0 inheritance, 0 aggregation**. Compositions are used only where the part is a subcollection or an embedded map that cannot exist without its parent document. Everything else is a plain association.

## 5. Left out, and why

- `admins`, `online`, `placeStatus` (+ `by`), `limits`, `rideLimits`, `shareLimits`, `sosLimits`: no relationship worth drawing beyond "same uid", or bookkeeping only (same choice as the ER diagram). `places/{uid}/saved` is in the rules but never used by the code.
- Static JSON data (`src/data/*.json`) and the other `src/js` modules (UI, offline pack, location): they have no Firestore document model and no classes.
- SosAck → User (via `ackUid`) and AuditEntry → many entity types (polymorphic): not drawn, to avoid unclear links.

## 6. Uncertainties

- **Conceptual, not code:** the grouping of functions under classes is my modelling choice. A reader of the code will see functions, not classes.
- **Untyped parameters** (`id`, `fields`, `point`, …) are shown without a type on purpose. Return type `Promise` was taken from `async` / Firestore calls, not from declared types (there is no TypeScript or JSDoc).
- **Multiplicity `0..3`** for FamilyMember comes from `FAMILY_IDS = ['p1', 'p2', 'p3']` in `firebase.js`, which `saveFamily` and `readFamily` use. `firestore.rules` itself does not cap the count. Re-check if more people are allowed.
- **Destructured parameters:** functions such as `applyProvider({ name, type, vehicle, district })` take one object. The diagram shows the real destructured names, not a made-up parameter name. `sendReport(fields)`, `requestRide(fields)` and `acceptRide(id, p)` show the real parameter names.
- **Why `Promise`:** every listed operation is `async` or returns a Firestore promise, so `Promise` is the only return type the source proves. The type of the resolved value (for example a list of reports) is not declared anywhere, so `Promise<T>` was not used. If a typed model is wanted later, add JSDoc to `firebase.js` first and update the diagram from it.
- **Editing in diagrams.net:** classes are swimlanes, connectors are glued to their classes, and every multiplicity is its own text box. Moving a class keeps the connector attached, but the multiplicity text boxes must be moved by hand.
- **Multiplicity `0..2`** for RidePosition assumes only the two `who` values (`rider`, `provider`) are used.
- **User – Provider `0..1`** is by shared document ID. The rules require the signed-in user to own it, but no field stores the link.
- Attributes that appear only in some states (e.g. `providerUid`, `rating`, `billOk` on Ride) are shown as ordinary attributes. Optional fields such as `rejected` (Provider), `serviceType` (FareRate), `fare`, `itemsCost` and `cancelFee` (Ride) were left out because their type was not proven by a rule.
- The `.drawio` was generated by a script and checked to be well-formed XML (14 class cells, 15 connectors, each with a source and a target). It was **not opened in diagrams.net**: the tool is not available in this session, and uploading the project model to the online viewer was avoided. Please open it once to confirm. The SVG and PNG are the same layout as the `.drawio` (all class, attribute and operation text matches), rendered with Edge and checked by eye for overlaps.
