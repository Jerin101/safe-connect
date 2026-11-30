# Official shelter data: research (2026-11-30)

**Result: no official, reusable, per-shelter dataset was found, so NO shelter data was added.** The app still shows no shelters it cannot source.
Shelters stay at 55 places (OpenStreetMap, all shown as "not checked"); 52 of 64 districts have none (see `PLACE_COVERAGE.md`).
For a disaster the page shows the official warning and coast/river helplines and says to call 999 (never an invented shelter).

Checked on 2026-11-30 from this computer, with certificate checking on. "Dates" are the dates printed on the document or file, not guesses.

| # | Candidate (official source name) | URL | Date | Coverage | Fields | Licence / reuse | Verdict |
|---|---|---|---|---|---|---|---|
| 1 | Ministry of Disaster Management and Relief (MoDMR): *Cyclone Shelter Construction, Maintenance and Management Policy 2011* (English; Bangla version on the DDM site) | `https://ddm.gov.bd/pages/static-pages/6922deb9933eb65569e1ce69` (links the PDF on the DDM file store); the old MoDMR portal address `modmr.portal.gov.bd` no longer resolves | 2011 | National policy | Rules for building, using and maintaining shelters. The text (36,861 characters read) names no district list; "Noakhali" and "Cox's Bazar" appear 0 times | None stated. Government publication | **Not a dataset.** It says a list of cyclone shelters must be kept, but does not contain it |
| 2 | Department of Disaster Management (DDM): publications page (*সকল প্রকাশনা*) | `https://ddm.gov.bd/pages/static-pages/6922deb9933eb65569e1ce69` | files dated 2024-12 on the file store | National | Policies, charters, damage and loss assessment of Cyclone Sidr 2007, "জেলা ত্রাণ গুদাম" (district relief warehouses), etc. No shelter register is listed | None stated | **No shelter list found** on the page |
| 3 | DDM: *Emergency Preparedness Plan, Cyclone, 2014* | was on `modmr.portal.gov.bd` (does not resolve now); a search result showed the text as unreadable (font-encoded) Bangla | 2014 | National / coastal | Unknown (could not read) | Unknown | **Not usable**: cannot confirm it holds a shelter table. Worth asking DDM for a readable copy |
| 4 | DDM link to the national open-geodata portal "GeoDASH" | `https://data.gov.bd/` (the DDM site links it) | n/a | National portal | Site search pages redirect (HTTP 301); no shelter layer could be found by address; `geodash.gov.bd` does not resolve | Not stated on the pages read | **No shelter layer found** (a human search in the portal's own menus is still worth doing) |
| 5 | UNOSAT / GeoDRR (UN, NOT a Bangladesh government source): "Cyclone Shelter Locations" map service (fields reported by a search engine: upazila, union) | `https://unosat-geodrr.cern.ch/data/rest/services/NORAD/BGD_Accessibility_to_Cyclone_Shelters/MapServer/0` | unknown | Bangladesh (unknown extent) | Points with upazila and union (from a search summary only) | Unknown; no description or copyright text | **Service answers "Service not found" (HTTP 404) today.** Even if it returned, it is not an official government source and its origin is not stated, so it could not be shown as verified |
| 6 | REACH / IMPACT Initiatives map of Cox's Bazar camp cyclone shelters (humanitarian agency, NOT government) | `https://repository.impact-initiatives.org/document/reach/38baf9c2/REACH_BGD_CoxsBazar_Camp_Cyclone-Shelter_A4_PDF_09MAR2022.pdf` | 2022-03-09 | Rohingya camps in Cox's Bazar only | Map; its own notes say it drew on the 2015 District Disaster Management Plan, a Ukhiya UNO office list and the Cyclone Preparedness Programme | Not stated here | Not official, camps only, a map rather than data. Not used |
| 7 | 2015 District Disaster Management Plans (district offices) | not found online | 2015 | Per district | Said (by REACH) to list cyclone shelters | Unknown | **Best lead.** The Cox's Bazar and Noakhali District Disaster Management Plans, or a written list from the District Relief and Rehabilitation Officer (DRRO) / UNO, would be an official source. They must be requested from the offices |

## What this means
- A trustworthy, citable, machine-readable official shelter register is **not publicly available from the sources I could reach**. Building one from
  news stories, maps of other agencies or OpenStreetMap would break the project rule (CLAUDE.md rule 1) and could send someone to a building that is not a shelter.
- Nothing was added to `src/data`, and `python tools/validate_data.py src/data` was not changed by this work.

## Next step (needs a person)
1. Ask the DRRO / UNO offices of Noakhali and Cox's Bazar, and DDM headquarters, for the current written list of cyclone shelters (name, union, village, capacity, GPS if kept).
2. Ask DDM whether the 2014 Emergency Preparedness Plan or the CDMP shelter database can be shared as a readable file, and under what terms.
3. If a list is given, add it through `src/data/manual_additions.json` with the document's `source_url` (or the office letter reference) and `source_quote_bn`, then run `python tools/validate_data.py src/data`.
