# SOS acknowledgement (P2): how it works and what it cannot promise

**Owner** (signed in, email verified, online): SOS page > More safety tools > "Ask family to confirm". This saves one small record
(`sos_events/{id}`): who started it, the kind of situation, the times. No location, no phone number. A confirm link
(`#/ack/<id>`) is added to the SMS text. Nothing is sent by the site: the owner still presses send in the messages app.

**Family member**: opens the link, signs in (verified account), types a name, taps "I saw it and will help".
This writes `sos_events/{id}/acks/{their uid}` once (the id is their uid, so no duplicate; it cannot be changed or deleted).
The owner sees the name and the server time. The owner cannot confirm their own request.

**Status shown to the owner** (never mixed up):
1. Saved on the server: only after the server accepted the write.
2. Messages app opened: only that. We cannot know whether send was pressed.
3. Delivered / seen: cannot be known. Shown as "cannot be known".
4. Confirmed by NAME at TIME: the only proof that a person saw it.

**Limits (free plan, no server code, no push):**
- No push notification is sent. The family member finds out from the SMS the owner sends.
- "Authorized" means: has the long random link (like live-location links) and a verified account. A person who forwards the link
  can let someone else confirm; the owner sees every name and can close the request ("Stop asking"). Requests expire after 23 hours.
- Family numbers are phone numbers, not accounts, so the site cannot check that a confirmer is "really" that number's owner.
- The owner's page checks for confirmations every 20 seconds while it is open; closed page = no updates until it is opened again.


## Offline queue (P4)
- Made offline (or when the network fails), the confirm request is **kept on this phone** (`sc-sosack`: a random id, the situation, the time it was
  made, a state; no location, no phone number, no name). It is the same single record as before, so there is no second queue.
- States shown: **queued** (offline) · **waiting** (retry coming) · **retrying** · **saved on the server** (only after the server accepted it) ·
  **failed** (will retry) · **needs you** (sign in, verify, or older than 6 hours).
- Retries run on page load, when the phone comes back online, when the page comes to the front, and on "Retry now". The same id is always reused;
  before writing, the retry asks the server whether that id already exists and is ours, so a lost answer never makes a second record.
- Nothing is deleted silently. A damaged record is shown as damaged until the person discards it. If the phone refuses to store it (storage full),
  the page says nothing was kept and does not add the link.
- Browsers do not promise background delivery: **nothing is sent while this page is closed** (no Background Sync is used; it is not reliable on iPhone).
  The SMS itself is never sent by the site; "queued" never means "family was told".
- The confirm link in the SMS only works for the family after the request is saved on the server; the family page says to try again in a minute.
