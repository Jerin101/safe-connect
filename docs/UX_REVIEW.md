# SafeConnect: UI/UX and system-design review

Rated as a UI/UX designer. Scale 1 to 10. Date: 2026-12-03.

## Rating

| Area | Before | Now | Why |
|---|---|---|---|
| Speed to help (taps to a number) | 7 | 8 | Category tiles and the national number grid are one tap from Home. No big 999 button, so 999 is one small tile. |
| Reading load | 3 | 7 | Long paragraphs cut to one sentence, helper text hidden. People in danger do not read. |
| Navigation | 5 | 8 | Same-height menu items, icon in a fixed column, one-line labels, Emergency in red. |
| Trust and honesty | 9 | 9 | Only official numbers, each with source and date. Never an invented number. |
| Offline first | 9 | 9 | Works without internet (saved copy, service worker). |
| Language (Bangla / English) | 8 | 8 | Both languages, same keys. Trimmed Bangla needs a native read-through. |
| Interaction and feedback | 5 | 7 | Press feedback, hover lift, soft entrance, reduced-motion respected. |
| Coverage (64 districts) | 4 | 4 | Official area numbers exist for 2 districts. The other 62 show national numbers and the nearest police, fire and hospital. This is the biggest gap. |
| Accessibility | 7 | 7 | Labels on buttons, dark and light themes, easy mode (Aa). |
| Privacy | 9 | 9 | Nothing leaves the phone without login. Privacy notes stay visible. |

Overall: about 6.3 before, about 7.5 now.

## What changed in this round

- Removed the empty "OpenStreetMap details" box: a box that says "nothing here" helps nobody.
- Removed all big red 999 buttons (hidden by one CSS rule in `src/css/ui.css`).
- Cut about 17,000 characters of text in `en.json` and `bn.json`: every long text keeps its first sentence.
- Menu tidy-up and touch feedback.

## Honest weak points (next work)

1. Area numbers for 62 districts (see `tools/README.md`: add the district to `DISTRICTS` in `collect_contacts.py`).
2. A native Bangla speaker should read the shortened Bangla texts (bangla-reviewer agent).
3. Icons and colour should carry more meaning, so that even less text is needed.
4. Real-user test: give the phone to 5 people, ask them to find the nearest hospital, and time it.
