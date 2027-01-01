# Private hotel: every route and action, and what was decided

Private hotel = the hotel's master record has `private: true`. "Support" = the master login (the seller, who is also the site admin).
A support visit is possible only while the hotel's own owner has let support in (1 or 24 hours).
There is one other, narrow way in: **setup help** (section 2a). It never opens the hotel.
Code: `cloud/src/hotel-private.js` (lists), `hotel-dir.js`, `hotel-core.js`, `hotel.js`. Anything not listed as allowed is **refused**.

## 1. Inside the hotel, during a support visit

### GET
| Route | Support |
|---|---|
| /state /tapehist /folio /find /guest /member /members /company /group /report /rules /setlog /quote /hkstats /weather /budget /ai/plan /import/info /guest/lookup /unifi /unifi/authlog /auditcheck /kiosk/list /kiosk/pic /card/info /card/tx /card/list /ari /ota /sell /conflicts /chlog /breqs /chbookings /voice/status /help/topics (the written how-to guide; no hotel data) | allowed (secret link fields are removed from every answer) |
| /pcfile?kind=sig (signature) | allowed |
| /pcfile with kind id or aiid (guest ID picture) | refused |
| /backup/info /backup/download /backup/nightly /feeds /card/setup /kiosk/info /privacy/info /ailearn /overview/one, anything else | refused |

### POST (not /op)
| Route | Support |
|---|---|
| /repuse /ux (screen counters) | allowed |
| /help/ask (the written how-to guide, matched by our own code; no AI; nothing recorded in a visit) | allowed |
| /help/photo (a picture to the AI PC) | refused (and refused for staff too until the owner turns the AI on) |
| /ai/read /assist/ask /ai/catchup /voice/transcribe /gm/suggest | refused (and refused for staff too until the owner turns the AI on) |
| /assist/vote /unifi/save /unifi/test /unifi/code, anything else | refused |

### POST /op, allowed
An action that carries an e-mail address not already on that record or in the hotel's setup is refused.

| Area | Actions |
|---|---|
| Rooms, housekeeping, maintenance | roomCond hkSet hkMark hkDamageAdd hkDamageList hkDamageGet woAdd woDone lfSave remindAdd remindDone remindDel |
| Reservations and folio | folioPrint folioFuture nightRateSet resSave walkIn aiCheckIn checkIn dnrAdd dnrRemove undoCheckIn checkOut recheck undoCheckOut cancel reinstate noShow lineEdit post voidLine voidFolio history recurAdd recurRemove optimize blockAdd blockAddMany blockRemove |
| Members, companies, groups, shifts | memberSave memberAdjust memberLink memberUnlink companySave arPay groupSave groupImport shiftOpen shiftPeek shiftClose |
| Night audit (on screen) | auditUndo nightAudit auditMailPreview bdateCatchUp postMissedNights auditHistory auditFolios |
| Rooms and rates setup | configSave sellSave mediaSave mediaDelete ariBulk chPreview chParse breqAccept breqDecline resAgent |
| OTA page (who can rent a room, stop all OTA sales today, the OTA price) | roomSell otaStop otaPrice |
| Chat, photos, messages, activity, grocery, ID cards, kiosk | chatHintDone chatCount chatList chatPost chatSeen chatTodo chatDone chatPhoto chatReact guestFileAdd guestFilePick guestFileList guestFileGet gmList gmOpen notifyList notifySeen activityList signedOut grocAdd grocList grocVoid idPhotoSave idPrinted kioskEnd kioskStopAll kioskApprove kioskDecline |
| Booking.com / Expedia (only if the owner allowed it) | chxStatus chxSwitch chxSync chxFull chxRecover |

### POST /op, refused
| Why | Actions |
|---|---|
| Removes records for good | deleteStay lfDelete hkDamageDelete guestFileDelete chatDelete |
| Sends e-mail or messages out | emailPay emailConf emailFolio auditMailSend gmReply |
| Logins, PINs, permissions, rules | pinSet pinReset permsSave rulesSave |
| Takes data away, or brings data in | restorePreview restoreRun importHeaders importPreview importRun importUndo activityCsv pcSend pcClear |
| Lasts after the visit (devices, links, connections, notifications) | chatPushKey chatPushSub chatPushOff callPeople callStart callPoll callAnswer callSignal callEnd alertsGet alertsSave alertsTest kioskStart kioskSet cardTermSave cardPairNew cardUnpair cardStart cardResult cardLookup cardCancel cardDismiss chSave chClear chSync feedSave feedDelete feedSync icalNew |
| The owner's own choices | aiConsent channexConsent mailOwnSave mailOwnTest mailOwnClear |
| The hotel's own set-up guide: percent, steps, "looks right" marks, hide / show, changing the time zone (Dec 30 2026; also refused for setup help) | setupGuide |
| Anything unknown | refused |

The master's DELETE switch and Master key are unchanged; private hotels start with the switch off.

### Help (Dec 23 2026)
The written guide works in a private hotel that has **not** allowed the AI: `/help/topics` and `/help/ask` never call any AI, and in such a hotel the questions are not written into "What staff asked" either (that list can train the AI PC). `/assist/ask`, `/ai/read`, `/ai/catchup`, `/voice/transcribe`, `/gm/suggest` and `/help/photo` still answer 403 there.

## 2a. Setup help until the hotel goes live ("setup visit")
The master may use the set-up chat for a private hotel he has **not** opened: rooms, room types, prices, taxes, address and phone.

- **When.** The hotel is being set up and its owner has setup help on. It is **live**, and the master's way in closes by itself,
  at the first of: the owner presses "My hotel is ready, go live"; the first reservation or check-in saved; 60 days after it was made.
  After that only the hotel's owner can switch setup help on again, for 30 days (date shown).
- **Consent.** New private hotels: on, and the owner is told before he makes the hotel and in the "Your hotel is private" window,
  with the switch there; it counts only after he has seen those words. Private hotels made before this: off until their own owner
  says yes. The master cannot turn it on; no script or migration does.
- **Not the OTA page.** `roomSell`, `otaStop`, `otaPrice` and `GET /ota` are refused for a setup visit (covered by `hotel/test/setuphelp.test.mjs`, which tries every action).
- **Not the set-up AI helpers (Dec 30 2026).** The acts `helpState`, `sheet` (photo of a price list or a tax notice), `sheetRead`, `site` (copy from the hotel's website) and `importHelp` are refused for a setup visit and for a support visit: they are not in the list below, and `hotel-setupread.js` refuses a visit itself (`hotel/test/setupai.test.mjs`). The owner did not see words about these, so they stay with the hotel's own people.
- **Route.** Only `POST /hotel/api/setupvisit/<hotel>/op` with `op: setupChat` and `act` = state, photo, read, apply or undo.
  Master sign-in, private hotel, switch, live state and the 30 days are checked on the server at **every** request
  (`hotel-dir.js` `/master/setupVisit`, then `cloud/src/hotel-setupvisit.js`). Everything else is refused, also what is added later.
- **Answers** hold setup data only. A change the Setup rules will not allow says "Room 102 cannot be changed from here. Ask the hotel."
  No staff logins, no hotel name change, no microphone. The master's own photo is read by the AI computer even when the hotel has
  not allowed the AI; the hotel's data is sent to the AI only if the hotel allowed it.
- **The owner sees it all:** Change History as "Support (setup help)", a line under Support visits, and a bell alert.
- **What can still be learned.** The master's Hotels list says "Live", so he knows the owner pressed the button, or a first
  reservation was saved, or 60 days passed. If the owner switches help on again for a live hotel (or an older hotel that already
  has stays says yes), support can find out **which rooms have a guest or reservation** by trying to change them: the room is
  named in the refusal. No name, date, price paid or balance is shown. The owner is told this in that window.

## 2. Website and directory routes

| Route | Private hotel |
|---|---|
| /master/open | refused without the owner's grant; every open and leave is listed for the owner |
| /master/hotels | listed by name with "private", the end of a grant, and one word for setup help (open, again, live, off); grant details, privacy answers and AI/Channex consent are removed |
| /master/setupVisit | master only; says yes or no for one setup-help request (section 2a) |
| /account/setupHelp /goLive | the hotel's own owner only |
| /internal/private/live /setupchange | only the hotel's own object can ask |
| /master/hotelSave | new hotels are private unless "my own hotel"; editing never changes private or the owner's address |
| /master/ownerInvite, the invite on a new hotel | e-mail only. If e-mail cannot be sent and the owner has never signed in, the first link is shown once (listed for the owner) |
| /master/hotelDelete /binRestore /binErase /trialEnd /status | work as for any hotel; they show no guest data |
| /master/bin /master/setup /master/mail /master/mailTest /master/key /master/close | unchanged; no hotel data |
| /auth/overview (All my hotels, widget), /overview | private hotels left out for the master, even during a visit |
| /auth/switch and the hotel list for the master | private hotels left out |
| /auth/sso | a private hotel's login needs a Trivedi account that proved the address itself, or the account linked before |
| /auth/own | one private hotel of one's own, see hotel/README.md |
| /auth/trial | a trial hotel is private |
| /auth/login /forgot /reset /recover | work; resets and new passwords are listed for the owner |
| /auth/logout /whoami | the master loses the hotel when there is no grant |
| /account/* writes while the master has a private hotel open | all refused |
| /account/users /userSave /accessRole /accessRemove /userPassword /userEmail /userInvite from another hotel | private hotels are not offered; a login that can open a private hotel can only be changed by its own people |
| /account/privacy /privacyAck /supportOpen /supportClose /setupHide | the hotel's own owner only |
| /master/phone | the master only: his own phones and browsers for the "a hotel let you in" alert (`cloud/src/hotel-supportalert.js`). /supportOpen tells him the hotel's name, how long and until when; it opens nothing |
| /internal/access (My account, TrivediAI) | left out for the master; for others TrivediAI needs the AI switch |
| /internal/hotels | marked private; the timer still runs them, Back Office and AI training leave them out |
| /internal/mail (shared mail account) | refused |
| Back Office /money /grocery /hotels /place | refused or left out, also a hotel typed by hand or linked before; no answer from the directory counts as refused |
| AI training export | never, consent or not |
| Public booking page, pre-check-in, kiosk, iCal, Wi-Fi, card helper, Channex webhook | work as before (guests and devices, not support) |
| Do Not Rent list | private hotels of an owner share their own list, apart from open hotels |
| Backup file | the hotel's own e-mail password is not in it |

## 3. What this does NOT protect against
The seller runs the program, the website, the database and the domain. These locks stop the screens and the normal
routes, not somebody who changes the code or reads the database. Also:
- The shared mail account (Hotels > E-mail) and the Trivedi account mail are his. A private hotel without its own
  e-mail account gets sign-in and reset links through them, and he could read a link there. The same happens when its own
  account fails (listed for the owner).
- As site admin he controls Trivedi accounts (for example resetting two-step sign-in, or reading the mail that resets one).
- If e-mail is not working when the hotel is made, he is shown the first sign-in link once.
- The AI computer and the Channex account are his, after the owner allows them.
- Hotels that already exist are not private.
- While setup help is on, he can read and change the hotel's rooms, room types, prices, taxes, address and phone.
- During a visit he sees what is on the screen and can copy or print it. Guest photos from Staff Chat are visible then.
- He can see a private hotel's name, number of logins, whether the owner has signed in, and the e-mail about a new hotel.

## Found by the break-in check (Dec 22) and closed
- `/kiosk/pic` with kind `id` (ID photo of a waiting kiosk check-in): refused in a visit, like `/pcfile`.
- An e-mail address passes in a visit only when it is on the very record being changed; for setup only when it is already in the setup. Before, an address from any booking could be put in as the night report address. The night report address itself can never be changed in a visit.
