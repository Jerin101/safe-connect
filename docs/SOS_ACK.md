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
- Offline: the request cannot be saved; the page says so and the normal SOS message still works. (Queued sending is P4.)
