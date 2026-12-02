# SOS status: design proposal (not built)

Status: **design only**. No code, no Firestore collection and no rules change come with this file. It needs a separate security review (see §8) before anything is built.

## 1. Why this is not built yet

Today an SOS is only an SMS that the person sends themselves (`js/sos/help-message.js`). Phase 1 adds an optional live link (`live_shares`). Neither gives the app a way to know that someone saw the alert. Any "acknowledged" feature needs a place where a family member can write, and that place is the risk: it is public-by-link and holds the location of someone in danger.

Limits we keep: free Firebase Spark, no Cloud Functions, no push to a closed phone, nothing queued for later, and SMS is never claimed as sent or delivered.

## 2. States

| State | Meaning | Who sets it |
|---|---|---|
| `ACTIVE` | The person started an SOS and the live share exists | the sender |
| `ACKNOWLEDGED` | A family member opened the link and tapped "I saw this" | a family member |
| `HELP_ON_THE_WAY` | A family member tapped "I am coming" or "I called help" | a family member |
| `RESOLVED` | The person says "I am safe" | the sender |
| `CANCELLED` | The sender stopped it on purpose | the sender |
| `FALSE_ALARM` | The sender says it was a mistake | the sender |

Rules for the words on screen: `ACKNOWLEDGED` and `HELP_ON_THE_WAY` are only what a family member **said**. The app cannot know that help really came. `ACTIVE` means only "the share exists", never "someone was told".

## 3. Allowed transitions

```
ACTIVE ─► ACKNOWLEDGED ─► HELP_ON_THE_WAY
  │              │                │
  └──────────────┴────────────────┴─► RESOLVED | CANCELLED | FALSE_ALARM   (final, sender only)
ACTIVE ─► HELP_ON_THE_WAY   (a family member may skip "seen")
```

- Final states cannot change. A new SOS is a new document.
- The sender may go from any open state to a final state. A family member may only move forward: `ACTIVE → ACKNOWLEDGED → HELP_ON_THE_WAY`, never backward, never to a final state.
- A state also expires with the share (at most 8 hours).

## 4. Minimal data

One extra **sub-document** of the existing share, not a new top-level collection:

```
live_shares/{shareId}                 (already exists; owner writes the location)
live_shares/{shareId}/status/current  (new, proposed)
  state:        'ACTIVE' | 'ACKNOWLEDGED' | 'HELP_ON_THE_WAY' | 'RESOLVED' | 'CANCELLED' | 'FALSE_ALARM'
  by:           'sender' | 'family'
  updatedAt:    server timestamp
  expiresAt:    copy of the share's expiresAt
  seenCount:    int, 0..20            (how many family answers; no names)
```

Not stored: names, phone numbers, NID, a message text, an address, or a location (the location stays in the share, rounded or exact exactly as today). A family member writes **no identity**: the link is the only secret. This is why `by` is a word and not a uid.

## 5. Access model

- **Sender** (signed in and verified, owner of the share): create, move to any final state, delete.
- **Family member** (anyone holding the long random link, no sign-in): read the share and the status; write only the forward steps in §3, and only one field changes at a time.
- **Everyone else**: nothing. No listing of shares or statuses.
- **Admins**: no access to a live SOS. Only the existing clean-up of expired shares.

Open question for the reviewer: anyone with the link can write the status. That is acceptable only because the same link already shows the sender's live position. If that is not acceptable, the alternative is family accounts, which collect more personal data and need sign-in on a family phone. We recommend the link-only model with the limits in §7.

## 6. Privacy and retention

- Created only after the sender taps start (same consent as the share). Never automatic.
- Deleted with the share: when the sender stops it, or when `expiresAt` passes (max 8 h). An expired status cannot be read.
- The status document must be deleted in the same batch as the share on "I am safe" / stop.
- No analytics, no export, no copy to a log. Admins cannot read it.
- The page must say plainly: "ACKNOWLEDGED means a family member said they saw it, not that help has arrived."

## 7. Proposed rules (draft, not applied)

```
match /live_shares/{shareId}/status/{doc} {
  function share() { return get(/databases/$(database)/documents/live_shares/$(shareId)).data; }
  function open()  { return share().expiresAt > request.time; }
  allow get: if doc == 'current' && open();
  allow list: if false;
  // sender: create, and move to a final state
  allow create: if signedIn() && doc == 'current' && open() && share().uid == request.auth.uid
    && incoming().keys().hasOnly(['state','by','updatedAt','expiresAt','seenCount'])
    && incoming().state == 'ACTIVE' && incoming().by == 'sender'
    && incoming().updatedAt == request.time && incoming().expiresAt == share().expiresAt && incoming().seenCount == 0;
  allow update: if doc == 'current' && open() && incoming().updatedAt == request.time
    && changed().hasOnly(['state','by','updatedAt','seenCount'])
    && (
      // family, no sign-in: forward only
      (incoming().by == 'family'
        && ((resource.data.state == 'ACTIVE' && incoming().state in ['ACKNOWLEDGED','HELP_ON_THE_WAY'])
         || (resource.data.state == 'ACKNOWLEDGED' && incoming().state == 'HELP_ON_THE_WAY'))
        && incoming().seenCount == resource.data.seenCount + 1 && incoming().seenCount <= 20
        && request.time >= resource.data.updatedAt + duration.value(5, 's'))
      // sender: a final state
      || (signedIn() && share().uid == request.auth.uid && incoming().by == 'sender'
        && !(resource.data.state in ['RESOLVED','CANCELLED','FALSE_ALARM'])
        && incoming().state in ['RESOLVED','CANCELLED','FALSE_ALARM'])
    );
  allow delete: if signedIn() && share().uid == request.auth.uid;
}
```

Needed rules tests before any merge: forward-only; no backward move; no write after final; no write after expiry; no write by a stranger to a final state; the 5-second gap; no extra keys; `seenCount` cap; no list; deleted with the share. They go in `tests/rules/` next to `track.rules.test.mjs`.

## 8. Security review needed before building

1. A link holder can write a status (§5). Confirm this is acceptable.
2. Rate limit for the no-sign-in writer: a rule gap (5 s) and a counter cap (20) only slow a stranger down; they do not stop a determined one. Decide if that is enough.
3. Where the acknowledgement is **seen** by the sender: the SOS page must be open (no push). If the phone is closed, nothing shows. This must be told to the person.
4. Interaction with Phase 1: the SMS must keep working with no status at all.
5. Retention: confirm that deleting with the share is enough (no copy kept).

## 9. Not in scope here

Family accounts, push notifications, an SOS history, a server timer to auto-escalate, and any message delivery receipt. Each one needs a paid or privacy-heavier feature, and none is proposed.
