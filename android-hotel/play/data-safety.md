# Play Console > App content > Data safety: answers for Hotel Desk

Based on what the code does (read `hotel-core.js`, `hotel-ai.js`, `hotel-precheck.js`, `hotel-assist.js`, `MainActivity.java`, the manifest and `build.gradle`).
The app is a thin Android shell around the Hotel Desk website, so everything the website collects counts. Items marked **UNSURE** are judgement calls: please read them before submitting.

## Section 1: Data collection and security

| Question | Answer | Why |
| --- | --- | --- |
| Does your app collect or share any of the required user data types? | **Yes** | Guest and staff details are sent to our servers. |
| Is all of the user data collected by your app encrypted in transit? | **Yes** | Everything goes over HTTPS; the manifest sets `usesCleartextTraffic="false"`. |
| Do you provide a way for users to request that their data is deleted? | **Yes** | Guests ask the hotel (which can delete or export in Hotel Desk) or write to atrivedi2508@gmail.com; stated in the privacy policy section 11. |

## Section 2: Data types (collected = yes unless stated). Not shared, for any of them (see "Sharing" below).

### Personal info

| Type | Collected? | Required/optional | Purposes | Why |
| --- | --- | --- | --- | --- |
| Name | Yes | Required | App functionality, Account management | Guest names on reservations; staff names on logins. |
| Email address | Yes | Required for staff (login); optional for guests | App functionality, Account management | Staff sign in with e-mail; guest e-mail used for confirmations. |
| User IDs | Yes | Required | App functionality, Account management | Staff login identity (e-mail/username) and the session. Declare it. |
| Address | Yes | Optional | App functionality | Guest home address on the reservation / read from the ID. |
| Phone number | Yes | Optional | App functionality | Guest phone on the reservation. |
| Race and ethnicity, Political or religious beliefs, Sexual orientation, Other info | **Other info: Yes** | Optional | App functionality | Date of birth and driver-license / ID number. The code removes sex, height, weight, eye/hair colour, donor, veteran, race and organ fields before anything is used. Others: No. |

### Financial info

| Type | Collected? | Purposes | Why |
| --- | --- | --- | --- |
| User payment info | **Yes (UNSURE, recommended)** | App functionality | Only the card **type and last 4 digits** are kept, never the number, expiry or code. Play's wording ("credit card number, payment method") is broad, so the safe answer is Yes. The form has no free text, so the privacy policy explains "last 4 only". |
| Purchase history | **Yes (UNSURE, recommended)** | App functionality | The guest's folio: room and other charges and payments for each stay. Play lists this under "Other financial info / Purchase history". If you decide it is the hotel's own bookkeeping and not the guest's purchases, you could answer No, but Yes is the cautious answer. |
| Credit score, Other financial info | No | | Not collected. |

### Photos and videos

| Type | Collected? | Required/optional | Purposes | Why |
| --- | --- | --- | --- | --- |
| Photos | **Yes** | Optional | App functionality | ID photos taken with the camera or chosen from the phone and stored with the stay. |
| Videos | No | | Camera is used for still photos only. |

### Other types

| Type | Collected? | Why |
| --- | --- | --- |
| Location (approximate / precise) | No | Not requested; no location permission. |
| Health and fitness | No | |
| Messages (emails, SMS, other in-app messages) | No | The app does not read messages. (The hotel can e-mail guests a confirmation through our server; the app does not read the guest's mail.) |
| Audio files, voice, music | No | The microphone is never used (video only is allowed to the web view). |
| Files and docs | No | Only the ID photo above. |
| Calendar | No | |
| Contacts | No | |
| **App activity** (App interactions, In-app search history, Installed apps, Other user-generated content, Other actions) | **UNSURE: lean Yes, "Other actions"** | There is **no analytics**. But the server keeps a staff audit log (who looked at an ID photo, who changed a setting, reservation history) and Ask Hotel Desk questions are processed (not stored by us as history beyond the running screen). The log is for account security / the hotel's own records. If you want to answer strictly "no analytics, no activity tracking", you could answer No, but declaring "Other actions" (purposes: App functionality, Account management) is the safer, honest answer. "In-app search history": the Find guest search is not stored. |
| Web browsing | No | |
| App info and performance (crash logs, diagnostics, other) | No | No crash or performance library; the only library is Google's code scanner. |
| **Device or other IDs** | **No** | The app reads no advertising ID, Android ID or device ID. |

## Section 3: Sharing (for each type above)

| Question | Answer | Why |
| --- | --- | --- |
| Is any of this data **shared** with third parties? | **No** | Cloudflare hosts the servers and processes data only for us (a "service provider", which Play does not count as sharing). The AI computer that reads ID pictures and questions is the owner's own machine, reached through our server, not a third party. Google's code scanner reads the barcode on the phone and sends nothing to us. We sell nothing and give nothing for advertising. |
| Data processed ephemerally? | Leave "No" | The ID picture is processed by the AI computer and not kept by it, but the picture is kept on purpose in the hotel's record if staff choose to keep it. Do not tick "ephemeral". |
| Collection required or optional | See the tables | Account data is required to use the app; most guest fields are optional. |

**UNSURE about the AI computer.** If the AI computer is ever run by a person or company other than the owner of Hotel Desk, the answer for Photos / Personal info becomes "shared" (purpose: App functionality). Today the owner runs it himself, so it is "not shared". Please confirm.

## Section 4: Security practices (Play shows these as ticks)

- Data is encrypted in transit: **Yes**.
- You can request that data be deleted: **Yes** (by e-mail, or through the hotel).
- Committed to follow the Play Families Policy: **No** (not for children).
- Independent security review: **No**. We have no certification and do not claim one.

## Other points to be aware of

- **Account deletion URL.** Play asks for a "delete your account" web link if the app lets people **create an account in the app**. In Hotel Desk accounts are made by a hotel's owner or manager (and the web system), not by self sign-up in the app, so we believe this section does not apply. If Play asks for one anyway, https://trivedipos.com/delete-account exists for other Trivedi POS products; Hotel Desk logins are removed by the hotel owner (Setup > Logins) or by e-mail to us. UNSURE: tell Play "accounts are created by the hotel, not by users".
- **Who the "users" are.** Guest records belong to hotels. We list them anyway because the app sends them to our servers.
- **Camera permission** is declared (`CAMERA`); `USE_BIOMETRIC` is declared. Neither needs a special Play declaration form.
- **Cookie session.** The app keeps the sign-in cookie (not the password) in its private storage. That is "User IDs / account" data already declared above.
- Re-check this form after any release that adds a library (for example analytics or crash reporting) or a new permission.
