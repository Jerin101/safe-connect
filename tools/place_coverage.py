"""Place coverage: how complete is the nearby-places data (src/data/places/*.json), per district and upazila?

Usage: python tools/place_coverage.py src/data > docs/PLACE_COVERAGE.md
Standard library only. It reads files only (no internet). Big districts are split over several files, so places are grouped by their
own "district" field, not by file name. It counts what is IN our data; it cannot know what is missing from OpenStreetMap in real life,
so "0" means "we have none", not "there is none". Every OpenStreetMap place is unverified (js/admin/verification.js).
"""
import collections as C, glob, json, os, sys

sys.stdout.reconfigure(encoding="utf-8")
DATA = sys.argv[1] if len(sys.argv) > 1 else "src/data"
KINDS = [("hospital", lambda p: p.get("category") == "health" and p.get("subcategory") in ("hospital", "clinic", "doctors")),
         ("police/fire", lambda p: p.get("subcategory") in ("police", "fire_station")),
         ("shelter", lambda p: p.get("category") == "shelter")]

by_district = C.defaultdict(list)
for path in sorted(glob.glob(os.path.join(DATA, "places", "*.json"))):
    with open(path, encoding="utf-8") as f:
        d = json.load(f)
    for p in d.get("places", []):
        by_district[p.get("district") or "(no district in the data)"].append(p)

rows, total = [], C.Counter()
for name in sorted(by_district):
    places = by_district[name]
    n = {k: sum(1 for p in places if fn(p)) for k, fn in KINDS}
    official = sum(1 for p in places if p.get("source") == "official")
    osm = sum(1 for p in places if p.get("source") == "osm")
    upz = C.defaultdict(C.Counter)
    for p in places:
        for k, fn in KINDS:
            upz[p.get("upazila") or "(no upazila in the data)"][k] += 1 if fn(p) else 0
    weak = sorted(u for u, c in upz.items() if c["hospital"] == 0 and c["police/fire"] == 0)
    rows.append((name, len(places), n, official, osm, len(upz), weak))
    for k in n:
        total[k] += n[k]
    total["places"] += len(places); total["official"] += official; total["osm"] += osm

print("# Place coverage (nearby hospitals, police/fire stations, shelters)\n")
print("Made by `tools/place_coverage.py` from `src/data/places/`. **0 means we have none in our data; it does not prove there is none.**")
print("All OpenStreetMap places are shown to people as **not checked**. Only places from an official list with an official source link are shown as official.\n")
print(f"Totals: {total['places']} places in {len(rows)} districts: {total['osm']} from OpenStreetMap (unverified), {total['official']} from official lists "
      f"(fuel stations). Hospitals/clinics {total['hospital']}, police/fire stations {total['police/fire']}, shelters {total['shelter']}.\n")
print("## Districts with weak data\n")
weak_d = [r for r in rows if r[2]["hospital"] == 0 or r[2]["police/fire"] == 0 or r[2]["shelter"] == 0]
no_shelter = [r for r in rows if r[2]["shelter"] == 0]
print("| District | Places | Hospitals/clinics | Police/fire | Shelters | Missing |\n|---|---|---|---|---|---|")
for name, tot, n, off, osm, nu, weak in weak_d:
    miss = ", ".join(k for k in ("hospital", "police/fire", "shelter") if n[k] == 0)
    print(f"| {name} | {tot} | {n['hospital']} | {n['police/fire']} | {n['shelter']} | {miss} |")
print(f"\n{len(weak_d)} of {len(rows)} districts lack at least one of the three kinds; {len(no_shelter)} have no shelter at all. "
      "Shelters are the thinnest: coastal and flood-prone districts need an official shelter list before this can be called complete.\n")
print("## Upazilas (that have any place) with no hospital and no police/fire station in our data\n")
n_weak = 0
for name, tot, n, off, osm, nu, weak in rows:
    if weak:
        n_weak += len(weak)
        print(f"- **{name}**: " + ", ".join(weak))
print(f"\n{n_weak} upazilas. For these the app shows the district-level official numbers and 999, never an invented place. "
      "Upazilas with no place of any kind in the data do not appear here at all.\n")
print("## All districts\n")
print("| District | Places | Hospitals/clinics | Police/fire | Shelters | Official | OpenStreetMap |\n|---|---|---|---|---|---|---|")
for name, tot, n, off, osm, nu, weak in rows:
    print(f"| {name} | {tot} | {n['hospital']} | {n['police/fire']} | {n['shelter']} | {off} | {osm} |")
