# Recovery codes: going live (Ledger Desk)

For the owner. Written Dec 22 2026. **Status: NOT live.** The work is on branch `privacy-keys-dec30` (Dec 30 2026: the older `privacy-keys` brought up to that day's website; do not publish the older one).

## What changes for people

The website stops keeping a copy of anyone's books key. The next time a person with books signs in, they save a
recovery code and type two parts of it back. Only then is the old copy of their key erased.

From then on: **a forgotten password plus a lost recovery code means the books are gone.** Nobody can bring them back.

## Before (a few days ahead)

1. Try the code screen on a real Android phone and a real iPhone: Download, Print, Copy, then type the code back.
   This has only been tried in a desktop browser made to look like a phone.
2. Send the e-mail below to your customers.
3. Pick a time when you can answer the phone.
4. Have a piece of paper or a safe place ready for your own code.

### The e-mail (copy, change the date, send)

> Subject: A change to your Ledger Desk sign-in on [DATE]
>
> Hello,
>
> On [DATE] we are changing how your books are protected. The website will stop keeping a spare copy of the key
> to your books.
>
> The next time you sign in you will see a recovery code. Please have paper, a printer or a safe place ready.
> Write the code down or print it, and type two parts of it back when asked. It takes about two minutes.
>
> Important: if you forget your password AND lose your recovery code, nobody can get your books back, not even us.
> Any recovery code you saved in the past stops working once you save the new one.
>
> Before [DATE], please also save a backup: open Ledger Desk, go to Company & Backup, and press "Save backup file" (once for each company).
> Keep that file somewhere safe. It is not locked, so treat it like your bank papers.
>
> Please choose a password you do not use anywhere else. A few unrelated words is best.
>
> Questions: reply to this e-mail.

## During

1. **Write down the exact date and time just before publishing:** ____________________ (with time zone).
   Cloudflare can put the database back to an earlier moment for about 30 days. That time is the last moment
   at which the old key copies still existed.
2. Publish: merge `privacy-keys-dec30` into `main` and push. The website updates in about a minute, only if the tests pass.

## After

1. **Sign in yourself first, on a computer.** Save your code. If you downloaded it, open the file and check it.
2. Open My account. It shows how many people have not saved a code yet (a number only).
3. Watch for calls. Common ones:
   - "It says a code was already saved on another device": they use that first code.
   - "I reset my password and lost my code": they start with empty books. The old books are kept, locked.
     If they find the old code or remember the old password: Ledger Desk, Company & Backup, "Open set-aside books".
   - "A helper reset their password": the company's owner is asked "Give them access again?". Say yes only
     after checking with the person, for example by phone.
4. **Do not restore the database** from Cloudflare unless there is no other way. A restore brings the old key copies
   back and loses all bookkeeping done since.

## How to switch the step off

If the step goes wrong for people:

1. In `cloud/wrangler.toml` change `BOOKS_CODE_STEP = "on"` to `"off"`.
2. Push to `main`.

With it off, nobody new is asked, saved codes keep working, erased copies stay erased and no copy is taken back.
New accounts have neither a code nor a copy while it is off, so switch it on again as soon as the problem is fixed.

## What NOT to do: never revert

**Never `git revert` this change, and never publish the old `main` over the live database.** The old website quietly
takes a new copy of every person's key when they sign in (tested).

If the old website ever has to come back (last resort, ask an AI to do it):

1. First try the off switch above.
2. Start from `main` as it was just before the go-live, then run `git apply docs/privacy-keys-rollback.patch`.
   The patch was made and tested against commit `ab0bddd3`. If `main` has moved on, it must be re-checked.
3. Test with `ledger/test/rollback-e2e.mjs` before publishing.

With the patch: no key copy is ever taken (the old pages are told no), a new key shows its recovery code on screen,
and starting over still keeps the old locks so set-aside books can be brought back later.
Limits while rolled back: there is no "Open set-aside books" screen; a person who changed their sign-in name and has
not yet saved a new code cannot use their old code.

## What this does not do (be honest with customers)

- **The books key itself is not changed.** A copy or restore of the database from before the go-live, together with
  the website's secret in it, can still open books, including entries made later, if someone has both that old copy
  and today's locked books. People who had a copy are therefore told "A copy existed until <date>", not "only you".
- People who never open Ledger Desk (including store staff without books) keep their old copy on the website, which
  can still open their store keys. The number on My account does not count people without books. Store keys
  themselves are not changed.
- What people send to the AI features is read by your AI computer.
- Whoever runs the website could change the web pages to capture a password. The lock cannot prevent that.
- Passwords: new ones are checked (common ones refused) and the lock is slower to guess (1,500,000 rounds, was
  600,000). Existing passwords keep working and are not checked. A weak one can still be guessed from a stolen
  database. A stronger method (memory-hard) is not built into browsers and would need an added library. Raising the
  rounds further would not help much, because a thief could then guess against the stored sign-in value instead
  (an estimate, not measured).

## Hotel Desk sign-in (found, NOT changed)

The Hotel Desk sign-in box sends the typed password to the Hotel Desk part of the website first
(`hotel/app/app.js`, `signInBoth`). For most people that is the same password as their Trivedi account, so the
server receives, for a moment, a password that could unlock their books. It is not stored in plain words, but the
books promise is weaker for anyone who signs in there.

Proposed fix, as its own change: try the Trivedi sign-in first (the browser sends only a value made from the
password, never the password), then `/auth/sso`. Send the password to Hotel Desk only for logins that have no
Trivedi account. New passwords set inside Hotel Desk should also get the common-password check.

## Later: changing the books key itself (designed, not built)

It was left out on purpose: done badly it loses books.

What it needs, all in the browser:
1. A new personal key, a new sharing key pair and a new key for every company the person owns.
2. Each company's books encrypted again. Every receipt photo has its own key kept inside the books, so each photo
   must be encrypted again with a new one.
3. Every helper's copy of the company key made again for them.
4. Upload everything under new names, then one server step that swaps them all at once, refusing if anyone edited
   in between. An interrupted run is thrown away and started again; the old data stays until the swap.

Risks: a large company on a phone can be interrupted; helpers editing at the same moment; a company shared WITH
a person can only be re-keyed by its owner; store keys cannot be changed from the website at all; backup files
must still restore. And it never protects what an old database copy already holds, only what is written afterwards.

## Hotel Desk files (Dec 30: left exactly as they are, waiting for the owner)

The owner does not want Hotel Desk changed without his yes, so this branch has no Hotel Desk file in it. It works without:
- `hotel/app/app.js` still sends a key copy at sign-in and when it makes a new account. The website throws it away (never stored), but it does arrive.
- `cloud/test/hotel-sso.test.mjs` line 43 expects that copy to be stored (`assert.ok(u.escrow)`). It fails on purpose here, so **publishing is stopped
  by the safety check until the owner says yes to changing that one line.** The older branch `privacy-keys` has both changes ready.

## Small known leftovers

- Receipt photos taken with "Snap receipt" and not yet filed are deleted when a person starts over after losing their code (they are locked with the old key).

- After a sign-in name change, the old name is remembered (so the old code still works) until a new code is saved.
  Someone who types the new name on the sign-in page can learn the old one.
- A person signing in only to reach another app (for example Hotel Desk) is also asked to save a code if they have books.
- If an old stored copy is damaged, the password-reset page does not warn about it beforehand.

## Checklist

- [ ] Tried on a real Android phone and a real iPhone
- [ ] E-mail sent a few days ahead
- [ ] Customers asked to save a backup
- [ ] A time picked when you can answer the phone
- [ ] Date and time written down just before publishing
- [ ] Published by merging `privacy-keys-dec30` into `main`
- [ ] You signed in first and saved your own code
- [ ] You know where the off switch is
- [ ] Nobody reverts, ever
- [ ] My account count checked over the next days
