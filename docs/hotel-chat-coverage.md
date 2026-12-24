# Hotel Desk: what the chat can do (Dec 24 2026, branch `hotel-chatall`, NOT live)

Words used below. **Chat** = it shows a card and the person presses the button. **Added** = new on this branch.
**Window** = the card opens the right screen and the person finishes there. **Person** = not by chat.
"Already" = worked by chat before this branch. Every Confirm runs the ordinary operation, so logins, rights and hotel rules apply.

## Reservations and the front desk
| Job (operation) | Chat | Note |
|---|---|---|
| New reservation (`resSave`) | Added | asks name, day, nights, room type one at a time |
| Walk-in (`walkIn`) | Added | picks a free room of the type |
| Change dates, room type, rate, one night's rate (`resSave`, `nightRateSet`) | Added | |
| Change name, phone, e-mail, adults, vehicle, notes, requests (`resSave`) | Added | |
| Assign or take off a room (`resSave`) | Added | |
| Check in, check out, extend, move, re-check | Already | several rooms in one sentence: Added |
| Undo check-in / check-out, reinstate (`undoCheckIn`, `undoCheckOut`, `reinstate`) | Added | |
| Cancel, no show | Already | several at once: Added |
| Assign rooms to arrivals (`optimize`) | Added | |
| Reminders (`remindAdd`) | Added | done / delete a reminder: in the reservation |
| AI Check-in from an ID photo (`aiCheckIn`, `idPhotoSave`, `idPrinted`) | Window | existing AI Check-in; needs the picture |
| Online pre-check-in, signatures (`pcSend`, `pcClear`) | Person | in the reservation; not added |
| Kiosk on/off, approve, decline (`kiosk*`) | Person | a person looks at the signature and ID; turning it on needs a PIN |

## Money
| Job | Chat | Note |
|---|---|---|
| Post a charge, take a payment, refund (`post`) | Already | card payments still need the last 4 digits |
| Recurring charge: add | Already | |
| Recurring charge: remove (`recurRemove`) | Added | |
| Void a line, correct a charge (`voidLine`, `lineEdit`) | Added | the card asks why |
| Void a whole folio (`voidFolio`) | Window | opens the folio |
| Charge a card on the terminal (`card*`) | Window | the existing payment page; the chat never charges a card |
| Card terminal setup and pairing | Person | pairing codes are never typed in chat |
| Print folio, registration card, confirmation | Added | |
| E-mail folio, confirmation, payment request (`emailFolio`, `emailConf`, `emailPay`) | Added | the address is shown on the card |
| Cashier shift open / close (`shift*`) | Window | a person counts the money |
| Night audit (`nightAudit`) | Window | with its own question |
| E-mail the night audit (`auditMailSend`) | Added | not Confirm-tested |
| Undo the audit, move the business date, post missed nights (`auditUndo`, `bdateCatchUp`, `postMissedNights`) | Person | large, hard to take back |
| Grocery cash (`grocAdd`) | Added | void an entry: in the grocery drawer |
| **Delete a stay or payment (`deleteStay`)** | **Never** | owner's rule; the protected switch is not offered or touched |

## Rooms and housekeeping
| Job | Chat | Note |
|---|---|---|
| Clean / dirty / ready, out of order for N days (`roomCond`, `blockAdd`) | Already | "all vacant rooms clean": Added |
| Out of order with dates, back in order (`blockAddMany`, `blockRemove`) | Added | |
| Housekeeper, do not disturb, note, being cleaned (`hkSet`, `hkMark`) | Added | |
| Damage photos (`hkDamage*`) | Person | needs the camera |
| Work order add and done (`woAdd`, `woDone`) | Added | |
| Lost and found add, returned/shipped (`lfSave`) | Added | delete (`lfDelete`): manager, in its screen |
| Wake-up calls | None | Hotel Desk has none; the chat offers a reminder |

## Guests, companies, groups, prices, Setup
| Job | Chat | Note |
|---|---|---|
| Do Not Rent add / remove (`dnrAdd`, `dnrRemove`) | Added | |
| Guest files and photos (`guestFile*`, `gphoto`) | Person | pictures |
| Rewards: link, unlink, give or take points (`memberLink`, `memberUnlink`, `memberAdjust`) | Added | new member (`memberSave`): in Rewards |
| Company add, company payment (`companySave`, `arPay`) | Added | changing a company's credit terms: in Companies |
| Group block, end a block (`groupSave`) | Added | rooming lists and group import (`groupImport`): in Groups |
| Front desk price for days (`configSave rateRules`) | Added | needs the Setup right; old and new price on the card |
| Everyday price, rooms, types, tax, address, logins (`setupChat`) | Already | "Set up my hotel by chat" |
| Check in/out time, deposit, fees, pets, minimum stay and age, auto audit (`configSave`, `rulesSave`) | Added | old and new value on the card |
| Early check-in / late check-out fee setting | None | there is no such setting; the chat says how to post the fee |
| Other Setup pages (codes, packages, messages, templates, features) | Window / Person | say "open rates setup"; other pages from the menu |
| Sell-to (`roomSell`) | Added | see the OTA rows below |

## Selling online, messages, reports
| Job | Chat | Note |
|---|---|---|
| Where a room is sold: booking sites (OTA), the hotel's own website, walk-in, any mix (`roomSell`) | Added | "105 OTA only", "107 website only", "take 110 off the website", "all kings everywhere" (`hotel-otachat.js`); Undo on the card |
| OTA and website price, amount added to the walk-in price, minimum stay (`ariBulk`, `otaPrice`) | Added | only a sentence that says OTA, website or online (= both); "make our website 10 percent cheaper than expedia"; a front desk price never changes them and the other way round |
| Stop / start OTA sales, website bookings, or both (`otaStop`, `ariBulk`) | Added | owner or manager |
| Questions: what is sold on the OTAs or the website, why is it sold out | Added | read only |
| Channel settings, mapping, connecting a booking site (`sellSave`, `ch*`) | Person | on the OTA page and in Setup |
| Booking requests, channel connection (`chx*`, feeds, `media*`) | Person | |
| Message to staff (`chatPost`) | Added | the words after the colon are copied, never obeyed |
| Guest messages (`gmReply`) | Window | the person writes to the guest |
| Staff calls (`call*`) | Person | |
| Reports | Already (questions); Added | "show me / print the ... list or report" opens it with the dates |
| Questions, write a reply, translate, how-to | Already | |
| Backup, restore, import (`restore*`, `import*`) | Person | can replace the hotel's data |

## One sentence, two kinds of job
"Check out 101 and make 105 OTA only" gives one card for each, in the order said (`hotel-actboth.js`). A part that cannot be a card
yet is named in the answer. A card that puts a front desk guest in an "OTA only" room says so and names the other free room; the
button then asks "use that room, or use it anyway".

## Said by the guest's name, or plainly
Extend, move, charge, payment, refund and notes also work by first, last or full name (`hotel-actname.js`): in house first, then
reservations; two fits are asked about; a small typing mistake counts only when one guest fits. A refund is never more than was paid.
"Two queens at 89" is a price; zero is refused and a price far from today's is warned about. "Toilet in 107 is leaking", "107 toilet
fixed", "105 needs towels", "night audit" (those who run it), "pets are 15 dollars now", "don't give 106 to Expedia people".

## Never by chat
Passwords, PINs, keys and codes; card numbers; the owner's protected switches and Master key; deleting stays or payments;
giving anyone more rights (`permsSave`, `pinSet`, `pinReset`); a private hotel's locks and the AI consent (`aiConsent`,
`channexConsent`, `mailOwn*`); charging a card without the terminal window.
