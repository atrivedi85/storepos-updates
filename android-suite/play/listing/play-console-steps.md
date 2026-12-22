# Putting "Trivedi" on Google Play: who does what

## Before anything (blockers)

1. **Report button for AI answers** inside the Android app (Google requires it; not built yet). The iPhone version starts an e-mail, which leaves the app, so copy of that is not enough for Google.
2. Branch `trivedi-suite-store` merged to main, so https://trivedipos.com/trivedi-privacy opens. The app's "Privacy" menu should also link to it (today it links the PdfStudio and TrivediAI pages).
3. The app itself merged and built from main (the signed `.aab` file).
4. The reviewer login made (`reviewer-login.md`).
5. The app's sign-in page offers "Try free for 7 days" for PdfStudio if it ever opens signed out: better hidden inside the app.

## What you (the owner) click

In Play Console, **Create app**: name `Trivedi`, language English (United States), App, Free. Tick the two declarations (program policies, US export laws).

Then **Policy and programs > App content**:

| Section | Pick |
| --- | --- |
| Privacy policy | https://trivedipos.com/trivedi-privacy |
| App access | **All or some functionality is restricted**. Add the reviewer user name and password and the steps from `reviewer-login.md` |
| Ads | **No** |
| Content rating | Answers in `content-rating.md`; accept the IARC terms |
| Target audience | **18 and over** only. "Appeals to children": No |
| News app | **No** |
| Health apps | **My app does not have any health features** |
| Financial features | **My app doesn't provide any financial features** (see note below) |
| Government app | **No** |
| Data safety | Answers in `data-safety.md` |
| Advertising ID | **No** |

**Note on financial features:** Google's list is about money services (loans, banking, payments, trading, insurance, credit, financial advice). Bookkeeping is not on it, and Ledger Desk moves no money, so "none" is the honest suggestion. The one grey spot is the AI tax ideas in Ledger Desk; if Google questions it, choose **Other** and write "bookkeeping records only".
Source: https://support.google.com/googleplay/android-developer/answer/13849271

**Store settings:** category **Business**; contact e-mail atrivedi2508@gmail.com; website https://trivedipos.com.
If Play asks for trader status, account verification or a testing period before production, that is yours to answer; Claude cannot see your account type.

At the end, **you** press "Send for review" (or tell Claude in words that it may).

## What Claude does

- Uploads the `.aab` file (then deletes the temporary upload branch).
- Pastes the name, short and full description and "What's new" from this folder.
- Uploads the icon (`icon-512.png`), the feature graphic (1024x500, **not made yet**) and phone and tablet screenshots with made-up data only (**not put in this folder yet**).
- Sets the country (United States, like the other apps).
- Fills the drafts, shows you, and sends for review when you say so.
