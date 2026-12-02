# Cleanup report (2 Dec 2026, branch `feature/cleanup-folder-structure`)

No business logic or UI was changed. Only files were moved, renamed or deleted, and every path that pointed to them was updated.

## Deleted
| File | Reason |
|---|---|
| `index.html`, `preview.html`, `reset.html`, `root-redirect.js`, `demo/index.html` (top level) | Redirect stubs for the time when GitHub Pages served the repo root. Pages now uses "GitHub Actions" and publishes only `src/` (`.github/workflows/pages.yml`), so these were never deployed. `src/preview.html` and `src/reset.html` stay. |
| `mapsLink` in `location/location.js` | Defined but never called in `src/`, `tests/` or `tools/`. |
| `isStale` in `admin/verify.js` | Same: never called. |

Kept on purpose (looked unused, but are not): `location/locate.js` and `src/pilot/polygons.js` (tested and run in CI, wiring planned), `src/demo/` (public demo), `core/phonetic.js` `buildIndex` (input of `search()`).

## Moved into folders (`src/js/`) and renamed
| Old | New | Reason |
|---|---|---|
| `preview.js` | `main.js` | It is the site's entry script, not a preview. |
| `dakun.js` | `ride/ride-request.js` | English name for the "request a service" page. |
| `bipod.js` | `sos/help-message.js` | English name: the help link and SMS text. |
| `prepare.js` | `sos/phone-sos-setup.js` | Says what it is: guide to the phone's own SOS. |
| `tests/dakun-test.mjs`, `tests/bipod-test.mjs` | `tests/ride-request-test.mjs`, `tests/help-message-test.mjs` | Match the modules. |
| all other modules | `core/ location/ sos/ ride/ live/ account/ admin/` | Same file names, grouped by feature (see `docs/CODE_MAP.md`). |

Updated: all imports, `src/index.html`, `src/service-worker.js` (cache list, `VERSION` now `v94-2026-12-02` so phones fetch the new paths), tests, `.github/workflows/validate.yml`, `.gitleaks.toml`, `firestore.rules` comments, README, CLAUDE.md and the living docs. Old reports, journals and `docs/design/*.html` drafts still show old paths on purpose (history).

## Fixed during the check
- `.gitleaks.toml` allowed the public Firebase key only at `js/firebase-config.js`; the file moved to `js/account/`, so the secret scan would have failed. The pattern now allows both paths (the scan reads Git history).
- Removed a stray blank line at the end of `location/location.js`; added one-line comments to 12 Firebase functions in `account/firebase.js`; `main.js` header now says it is the entry script.

## Test report (2 Dec 2026)
| Check | Result |
|---|---|
| 34 Node test files in `tests/` (browser tests included, served with `python -m http.server 8000 -d src`) | **passed** (34/34) |
| `tests/locations`, `tests/design/contrast`, `tests/must-find` | **passed** |
| Python: `places_data`, `master_areas`, `polygons` | **passed** |
| `python tools/validate_data.py src/data` | **passed**, 0 errors (7 warnings, as before) |
| Every import resolves; all 147 service-worker entries exist and are served from the `src/` folder (what Pages publishes) | **passed** |
| `node --check` on `main.js`, the Firebase module and all rules/browser test files | **passed** |
| Firestore rules tests (`npm run test:rules`) | **NOT RUN**: Firestore emulator port 8080 is held by another Java process on this computer (a `demo-safeconnect` emulator started 11:25 today); I was not allowed to stop it |
| Emulator browser tests (`test:dashboards`, `test:signed-in`) | **NOT RUN**: same reason |
| Secret scan (gitleaks), live GitHub Pages deploy, service worker on a real phone | **NOT RUN** here (gitleaks not installed; deploy needs a push) |

Not release-ready until the three emulator suites pass.

## Not verified
- `tests/search-test.html` needs a server started at the project root, not `src/`.
- `docs/design/portal-v*.html` import old paths; they are design drafts, not part of the site.
