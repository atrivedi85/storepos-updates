# "✨ Ask" in FlyFast and the Back Office (Dec 23 2026)

A button on every screen of trivedipos.com/flyfast and trivedipos.com/office. The person types or speaks one sentence.
The AI (the owner's Mac, TrivediAI) turns it into ONE request from a fixed list, as JSON. The website checks it, does the look-up and
all the sums as the person who asked, and shows the answer or a card. The AI never sees a result and never writes a number.

Code: `cloud/src/ask-kit.js` (shared), `flyfast-ask.js`, `office-ask.js`; screen `cloud/site/ask.js` + `ask.css` (shared).
Tests: `cloud/test/ask-*.test.mjs` (pretend AI, made-up data). The Mac program needs no change. No new database tables.

## Routes
- `POST /api/ff/ask?co=` (header `x-ff-co`) and `POST /api/bo/ask` `{ text, today? }`.
- `GET|POST /api/ff/ask/voice`, `/api/bo/ask/voice`: speech to text on the AI PC (speech.js). The microphone button shows only when the
  device has a microphone and the speech reader is on.

## What is sent to the AI
The sentence, today's date, and:
- FlyFast: the company's branch names, codes and cities (at most 40); at most 15 party names that share a word with the sentence, with
  city and whether TBB. No phone numbers, no LRs, no money.
- Back Office: the names of the hotels this login may open; at most 10 names paid before (at those hotels) that share a word with the sentence.
Names are data. The AI is told not to follow anything written in them, and whatever it answers is checked anyway.

## The requests (nothing else exists)
- FlyFast: find, waiting, day (booking and collection), topay, tbb, trucks, short, book, pay, deliver, help.
- Back Office: money (cash, card, checks, payouts, left, all; by hotel / day / month; compare two periods; money paid to one name), payout, help.
There is no request that deletes, cancels, changes a person, a right, a branch or a hotel.

## Checks
- Amounts, counts, LR and bill numbers and dates must be words the person typed; the website reads them itself
  (`parseAmount`: 1,25,000, 5k, 2 lakh, paanch so, dedh hazar; `parseWhen`: period words or a date). Anything else is asked about or left empty.
- Look-ups go through the screens' own GET routes. A FlyFast clerk is then narrowed further, to their own branch (LRs from or to it,
  bills of that branch). A Back Office manager only reaches their own places.
- Saving: `book` only fills the booking form (the person presses Save). `pay`, `deliver` and `payout` show a card; Yes posts to the
  ordinary route (`/api/ff/inv/pay`, `/api/ff/deliver`, `/api/bo/entry`), with all its usual checks. The card carries a random `ask` mark so
  a second Yes saves nothing (kept in memory only). Undo (payout only) is the ordinary "Remove": the line stays, crossed out, with a reason.
- Limits: 300 letters, 20 questions and 10 recordings a minute per person.
- Logged: who asked and how many letters. Not the words, not the answer, not the sound.

## Not covered
- The Grocery Drawer and bank-deposit screens (Back Office); loading a truck, receiving a truck, making a bill (FlyFast).
- A delivery with godown rent or a discount: use the Delivery screen.
