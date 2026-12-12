# SafeConnect – Design guide

Follow this for every screen, button and sentence on the site. Reference page: `docs/design/portal-v2.html` (the earlier `docs/design/portal.html` is kept only as history).
If a change breaks a rule here, fix the change, not the rule. To change a rule, open an issue first.

## 1. Who it is for
People in Noakhali and Cox's Bazar, often in a hurry or afraid, often on a cheap phone with a weak network,
many not used to websites. Every screen must work for them on the first try.

## 2. Voice: warm, calm, reliable
| Do | Don't |
|---|---|
| Short, plain sentences: "আগে ৯৯৯-এ কল করুন।" | Long or formal sentences |
| Calm and kind: "শান্ত থাকুন। আপনার এলাকার সরকারি নম্বর এখানেই আছে।" | Slogans or drama ("বিপদে সাহায্য!", "জীবন বাঁচান!") |
| Tell people what to do next | Blame, scare or lecture |
| Facts we can prove: "সরকারি ওয়েবসাইট থেকে, প্রতি সপ্তাহে যাচাই" | Promises we can't keep ("সবসময় কাজ করে", "১০০% সঠিক") |
| Say honestly when something isn't ready: "শীঘ্রই" | Claim a feature works before it does (offline!) |
| Bangla first; English is the same meaning, not a word-by-word copy | Mixed Banglish in one sentence |
| Use the person's words: থানা, চেয়ারম্যান, গ্রাম পুলিশ, ইউএনও | Technical words: database, GPS coordinates, API |

Warm touches that are allowed: a time-of-day greeting ("শুভ সকাল!"; at night "রাতেও ৯৯৯ খোলা থাকে, ২৪ ঘণ্টা, বিনা খরচে"),
a one-time welcome for first visitors (3 short steps, closes with "বুঝেছি"), trust badges (শুধু সরকারি নম্বর · লগইন লাগে না · বিনা খরচে ব্যবহার · বাংলা ও English).
Never block the screen with a welcome, pop-up or loading splash: 999 must be one tap away from the first second.

## 3. Page order (portal layout)
1. Two-row header: logo · **999 button (always visible, every page)** · EN/বাংলা · night/day. Second row: menu (scrolls sideways on phones; the active tab is always in view, and the edge fades with an arrow where more tabs are hidden).
   On phones (≤ 430 px) the header shows the **current area (short name, one line)** instead of the logo, and night/day moves to the footer; "হোম" is the first tab (#108).
2. Banner: greeting · "বিপদে আছেন?" · calm line · the 3 big actions: **999** (red), **প্রিয়জনকে লোকেশন পাঠান** (teal), **আমার কাছের সাহায্য** (soft teal). Visible without scrolling on a 360 px phone. On wide screens, the signal ring panel sits beside the text.
3. National numbers row: one bordered row of quiet single-colour tiles (only 999's tile is soft red), numbers from `data/national_hotlines.json` (tap = call), plus "লোকেশন পাঠান" and "কাছের সাহায্য".
4. Search band: "আপনার এলাকা কোথায়?" + one search box (any spelling, Bangla or English).
5. Situation cards: "কী হয়েছে?" (night danger, lost/stolen → GD, storm/flood/fire).
6. Known places + numbers strip.
7. Two side cards: save family numbers · report a wrong number.
8. About (3 points) · How can we help (4 round icons) · weak-network band · FAQ · column footer.

No carousels, no auto-sliding, no autoplay video, no flashing (except the siren page, P30).

## 3b. v3 layout (`docs/design/portal-v3.html`, issue #68)
The reference shows the look; it is not code to copy (it uses outside fonts, a QR library from the web, `innerHTML` and fixed colours).
Build each part from its own issue in milestone v1.0.
- **Header:** logo · area picker ("এলাকা বেছে নিন") · **999 first** · সাইন ইন · EN/বাং · night/day. Second row: tabs with icons and a round search pill.
  On phones the area picker hides and the search pill sits above the tabs.
- **Sidebar (desktop):** a QR card ("ফোনে রাখুন") and filters (district, type of service). On phones the filters go below the feed and the QR card is hidden.
- **Banner:** greeting, "বিপদে আছেন?", one calm line, and the **3 big actions**, side by side on wide screens (999 red, send location teal, help near me soft teal).
- **Rows of cards:** national numbers as big tiles that scroll sideways by hand (with arrows, never by themselves), "আপনার এলাকা কোথায়?" with example searches,
  known places, "কী হয়েছে?" cards, the two side cards.
- **Sign-in:** a two-panel modal over the current page. Left: the red "বিপদে আছেন? সাইন ইন লাগবে না।" box (999, send location, help near me).
  Right: three options, Google, email. Esc and × close it.
- **Not in v1.0:** partner strip and "for organisations" page (revenue plan paused).
- Every rule in §5 "Must always be true" still applies to every v3 part.

## 4. Look (classy, calm, ours: `docs/SYSTEM_DESIGN.md` §7)
- **Background:** off-white by day (`--bg`), deep navy-black by night. Thin 1 px borders; soft shadows only on parts that float (cards over the banner, menus). The page background is flat, with no gradient.
- **Three colours, three jobs** (issue #411, decided Dec 2026; it replaced the teal accent):
  - **Navy = the brand.** `--brand` (day #14305C, night #2F5FA8) is the fill for main buttons and tiles, always with white text (`--brand-ink`). `--accent` (day #14305C, night #8FB0EC) is the colour for text, icons and focus rings on a surface. `--link` is for inline links.
  - **Teal = safe or done only.** `--ok` for text and icons (a tick, "ঠিক করা হয়েছে", "you are safe"); `--ok-fill` for filled "safe" buttons, with white text.
  - **Red = emergency only.** `--danger` (alias `--emergency`, hover `--emergency-hover`) and `--danger-soft` are for 999, SOS and real danger. Nothing else is red.
- **Status colours keep their meaning:**
  - **Amber** (`--warn`, `--warn-bg`) is only for warnings ("পুরোনো তথ্য হতে পারে", the offline notice).
  - **Error** (`--error`, `--error-fill`, `--error-soft`) is for failures and invalid fields. It is not the emergency red.
  - **Info** (`--info`, `--info-soft`) is for neutral notes.
- **No rainbow, no decoration:** no multi-colour icon or category tiles, no decorative gradients. Category icons use `--brand-soft` with `--accent`. The only exception is the About-page sky scene: a calm navy-blue dawn with teal hills and a soft sun, set by the `--sky-*`, `--hill-*` and `--orb-*` tokens (no orange).
- **Focus:** the focus ring is `--accent` (3 px). Easy mode uses `--focus-strong` (4 px; navy by day, yellow by night).
- **Shared helper tokens:** `--on-color` and `--on-color-soft` (text and overlays on coloured fills), `--shade-xs/m/l` (shadows), `--tint` and `--tint-2` (panels). The old names `--grad-1/2` and `--title-2/3` stay as aliases of the navy brand until the old screens are removed. The unused rainbow tokens (`--orange/green/pink/blue/teal/slate-1/2`, `--c-*`, `--violet-1/2`) are gone; do not add new ones.
- **Icons:** single-colour line icons in quiet tiles. No rainbow icon circles. The set is `src/js/core/icons.js` (Lucide line shapes, ISC licence, copied into the file; no CDN): `icon('phone')` returns an `<svg class="sc-ic">` built with DOM calls (never `innerHTML`); sizes `--ic`, `--ic-sm`, `--ic-lg`.
- **Every colour is a CSS variable** in `:root`, with night values in the dark block. No colour is written directly in a component. Map lines and markers (Leaflet) read `--brand` through `themeColor()` in `src/js/location/routemap.js`, so they follow the brand and the night theme. The `theme-color` meta tag and the manifest follow the page background and the navy brand; the app icon is a white pin on navy (`src/icons/`). The only colours still written directly are the About-page sky scene tokens above.
- **Shared components** live in `src/css/components.css` (issue #413), and `docs/design/components.html` is the reference page. Use them before writing new styles:
  - **Buttons:** `.btn` is secondary; add `.primary`, `.emergency` or `.safe`.
  - **Badges:** `.tag` or `.sc-badge` plus `.ok`, `.warn`, `.error`, `.info`, `.emergency` or `.brand`; `.sc-status` for a dot with a label.
  - **Cards:** `.sc-card` plus `.panel`, `.emergency` or `.interactive`.
  - **Forms:** `.field` with `aria-invalid="true"`, `.hint` and `.field-error`.
  - **Dialogs and toasts:** `.sc-dialog` (the old `.confirm` still works); `.toast` plus `.warn`, `.error` or `.info`.
  - **Notes:** `.sc-note`.
  - **Loading, empty and failed states:** `.skeleton`, `.sc-empty`, `.sc-error`.
- **Fonts:** Manrope (English) + Noto Sans Bengali (Bangla), self-hosted (#50). No letter-spacing on Bangla text.
  Headlines can be two-tone: a bright first line and a softer second line ("বিপদে আছেন? / সরকারি নম্বর, এক জায়গায়।").
- **Sizes:** body 16–17 px, buttons at least 44 px tall, phone numbers large and in Bangla digits on screen (`tel:` links keep 0–9).
- **Cards and corners:** one look for all cards. 12 px corners on small parts, slightly rounder cards, as in the reference page.
- **One signature element: the "signal ring"** (a soft location ping) on the home banner and the sign-in page. Nothing else animates.
- **Motion:** turn all motion off when the phone asks for less motion (`prefers-reduced-motion: reduce`).
- **Content-Security-Policy** (issue #121): index.html, preview.html (old address) and reset.html allow only our own files, Firebase (gstatic), the Google sign-in popup and the four Firebase APIs. No inline styles or scripts. Any new outside resource (e.g. a map for বিপদ বার্তা, a font, an image host) must be added to the CSP `<meta>` in both pages, or the browser blocks it.
- No other company's logo, colours, photos or text.
  Exception: sign-in buttons may show the provider's official logo exactly as the provider's
  branding guidelines say (the multicolour Google 'G', not recoloured, not stretched).
- Not allowed: bookings, prices, stock photos, heavy 3D/WebGL, slogans.

## 5. Must always be true
- 999 visible on every page; nothing covers it.
- Every service works without signing in; sign-in pages always show 999 and send location first.
- A search never ends empty: similar names → upazila buttons → "Find help near me" + 999.
- Every number shows its official source link and check date.
- Location is read only after the person taps, or while "Update my area automatically" is on (off by default; turning it on explains first, then the browser asks). Only the area name is saved, never the position; the area changes with a small note and never moves the person away from the page they are on. Family numbers stay on the phone.
- Works at 360 px width, in night and day, in Bangla and English, with keyboard and screen reader.
- Text is at least 4.5:1 and icons and the focus ring at least 3:1, in day and night (tested by `tests/design/contrast-test.mjs`).

## 6. Check before every PR that changes the page
- [ ] Read every new sentence aloud: is it short, calm, true?
- [ ] bangla-reviewer agent checked the Bangla
- [ ] 360 px phone, night and day, Bangla and English
- [ ] `node --test tests/design/contrast-test.mjs` passes (text at least 4.5:1, icons and focus ring at least 3:1, day and night)
- [ ] New parts use the shared components and tokens, with no colour written in the component
- [ ] `tests/search-test.html` says 0 failed
