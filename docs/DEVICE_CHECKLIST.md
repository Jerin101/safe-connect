# Real-device checklist (Android Chrome and iPhone Safari)

The automated tests (`tests/browser/*.mjs`, real desktop Chrome with a fake GPS) cannot prove anything about real hardware.
Everything below is **NEEDS HUMAN TESTING**. Use a test account. Never call 999 or send a message to a real official; use your own number as the family number.

## Android Chrome
| # | Check | Status |
|---|---|---|
| 1 | Open the site, wait 10 s, turn on airplane mode, reload `#/sos`: page, 999 button and a category (e.g. Medical) show numbers | NEEDS HUMAN TESTING |
| 2 | "Add to Home screen" / Install: the app opens full screen and offline | NEEDS HUMAN TESTING |
| 3 | Tap Call 999: the dialer opens with 999 (do not press call) | NEEDS HUMAN TESTING |
| 4 | Save your own number as family, tap Send danger message: the SMS app opens with the text ready; **nothing is sent until you press send** | NEEDS HUMAN TESTING |
| 5 | Tap "Get my location" outdoors: permission prompt, then a location with its accuracy; indoors: a weaker fix is shown as approximate | NEEDS HUMAN TESTING |
| 6 | Deny location: a clear message, 999 and the message still work | NEEDS HUMAN TESTING |
| 7 | Live share: sign in, start, open the link in a second phone's browser, move, stop; the link must stop working | NEEDS HUMAN TESTING |
| 8 | Stop with airplane mode on, then turn it off: the stop is retried (PR #372) | NEEDS HUMAN TESTING |
| 9 | Silent SOS: no siren, no read-aloud, screen dimmer, messages app opens. It is **not** invisible: the screen and the SMS are still visible | NEEDS HUMAN TESTING |
| 10 | Siren volume and stopping by itself after 1 minute | NEEDS HUMAN TESTING |
| 11 | After a new release, the app updates on the second open (service worker version in `service-worker.js`) | NEEDS HUMAN TESTING |

## iPhone Safari
| # | Check | Status |
|---|---|---|
| 1 | Same offline test as Android 1 (Safari may clear site data after 7 days without use) | NEEDS HUMAN TESTING |
| 2 | Share > Add to Home Screen, open offline | NEEDS HUMAN TESTING |
| 3 | Send danger message: iPhone opens ONE person at a time (the list below has the others) | NEEDS HUMAN TESTING |
| 4 | Location permission prompt each session; accuracy shown | NEEDS HUMAN TESTING |
| 5 | Siren and read-aloud only start after a tap (iOS blocks sound otherwise) | NEEDS HUMAN TESTING |
| 6 | Live share keeps updating only while the page is open in front; locking the screen may stop it | NEEDS HUMAN TESTING |
| 7 | Google sign-in popup works in Safari | NEEDS HUMAN TESTING |

## What automated tests cannot guarantee
Real GPS accuracy and battery use; the real SMS app and whether a message was sent; the dialer; background behaviour (browsers may stop a page
in the background, so live sharing and queued retries only run while the page is open); push notifications; install prompts; iOS storage limits.
