# Restaurant Desk: design guide

Written 22 Dec 2026. Research only, no code changed.

This guide says how Restaurant Desk should look and behave on the counter PC, the server tablets and the kitchen screen. It is based on FloCafe's existing screens and style guide, plus what Square and Toast say on their own public pages about how their restaurant screens work.

**The owner's rule, applied throughout:** we follow layout patterns, flow and feel only. Our own colours, wording, icons and names. Nothing below copies either company's text, logos, screenshots or colour values. Every pattern is described in our own words.

**How to read the attributions:** a bullet ending with a URL was learned from that page. Anything marked *(my suggestion)* was not on a page I read and is my own advice. The pages I read describe steps and features well but say little about exact sizes, so nearly all the numbers in this guide (pixels, proportions, minutes) are my suggestions.

---

## What Square does well

1. **One product, three service styles.** The restaurant product is set up differently for quick service, full service and bar, each with its own tools, rather than one screen trying to serve all three. https://squareup.com/us/en/point-of-sale/restaurants
2. **Fast order entry with photos, and a dark display option.** Order screens can be arranged by the restaurant and can show menu photos; a dark display is offered for low-light rooms. https://squareup.com/us/en/point-of-sale/restaurants
3. **Seats live inside the check.** A seat is added with a button in the check itself. Items are moved to a seat from a small "more" menu on the item, and the guest count follows the number of seats without being typed again. https://squareup.com/help/us/en/article/8583-manage-seats-in-your-restaurant
4. **Splitting by seat is one action on the seat.** Each seat has its own menu with a "make this guest their own check" action; shared items are divided for you. The check can also be sorted by seat, and that sort can be made the default. https://squareup.com/help/us/en/article/8583-manage-seats-in-your-restaurant
5. **Three ways to split.** By item, by seat, or into equal payments. https://squareup.com/us/en/point-of-sale/restaurants
6. **Floor plans are organised into named areas, and there can be more than one plan.** For example a lunch plan and a dinner plan, each with areas such as dining room, bar and patio. A table shows as taken the moment a guest count is entered, before any food is rung in. https://squareup.com/help/us/en/article/6427
7. **Tables change colour as the check gets old.** Two time limits are set by the restaurant: a first warning stage and a second, more urgent stage. https://squareup.com/help/us/en/article/8146
8. **Merging tables is select, merge, confirm.** Merged tables show as one linked group and each keeps its own checks and seats. Small devices can see a merged group but cannot create one, so the heavy editing stays on the big screen. https://squareup.com/help/us/en/article/8146
9. **The kitchen screen is adjustable to the room.** The number of ticket columns (4 to 10), the text size, two ageing timers, and a new-ticket sound with its own volume are all settings. Prep stations see only their own items; the expo station sees everything and can finish or bring back a ticket for every screen. An "all day" panel counts how many of each item are needed across open orders, with fired and held counts available separately. https://squareup.com/help/us/en/article/7944-get-started-with-square-kds-android
10. **Bar and stock details that save time.** Running tabs backed by a card held in advance, automatic service charge for large parties, and items that switch themselves off when the count reaches zero. https://squareup.com/us/en/point-of-sale/restaurants

## What Toast does well

1. **The check sits on the left, the menu on the right, and the menu drills down in three steps.** Pick a menu, then a group, then an item. A search box sits above the items, with a button for a one-off item beside it. https://support.toasttab.com/en/article/New-POS-Experience-Ordering-Screens
2. **Tap a line on the check to change it.** Quantity, repeat, remove, course, seat, special request and discount all open from the line itself. Modifier choices appear in a band at the bottom of the screen, and a required choice blocks sending until it is made. https://support.toasttab.com/en/article/New-POS-Experience-Ordering-Screens
3. **Three "send" choices under the check.** Send and leave the table, send and stay on the order, or hold items back for later. Print and pay sit just below, always in the same place. https://support.toasttab.com/en/article/New-POS-Experience-Ordering-Screens
4. **The handheld is the same app, rearranged.** The check stacks above the menu, the header shrinks once items are on the check, and less-used actions (service charge, split, discount) move into a "more" menu, while print and pay stay on screen. https://support.toasttab.com/en/article/New-POS-Experience-Ordering-Screens
5. **Table tiles carry the numbers a server needs.** Guest count, time since the check opened, amount spent, and the server's initials, with the tile outlined in that server's colour. Zoomed out, the tile shows fewer facts in bigger text; zoomed in, it shows all of them. https://support.toasttab.com/en/article/New-POS-Managing-Tables
6. **Areas across the top, a list down the side.** Service areas are a bar at the top of the floor screen. A side pane lists every active table with guests, server, items and subtotal, and it can be hidden to give the map the full width. https://support.toasttab.com/en/article/New-POS-Managing-Tables
7. **Moving a check starts with a long press on the table.** Then choose the check, choose where it goes and confirm; if the target table already has a check, the app asks whether to join them or keep them apart. https://support.toasttab.com/en/article/New-POS-Managing-Tables
8. **The pay screen keeps the bill in view.** The itemised check and totals stay on the left; ways to pay are large buttons on the right; extras (split evenly, rewards, service charge) run along the bottom. https://support.toasttab.com/en/article/New-POS-Managing-Payments
9. **Tip and receipt screens are short and guest-proof.** A few suggested tips, with "custom" and "no tip" underneath, and the tip and final total shown before the guest confirms. The receipt step offers none, print, text or email, and can be skipped by a setting. A tab held on a card shows a banner with the card's last four digits and the guest's name. https://support.toasttab.com/en/article/New-POS-Managing-Payments
10. **Kitchen tickets are built to be read from across the line.** The table or check number is large and bold in the top corner; a border colour tells dine-in from to-go; allergy and size choices can be highlighted; text has four sizes, with the larger ones meant for big or distant screens; identical modifiers under an item are grouped. https://support.toasttab.com/article/Customize-the-Appearance-of-KDS-Tickets
11. **Menu fixes from the floor.** A quick-edit mode lets staff mark an item out of stock from the order screen, and display modes (dark or light, order views) are settings. https://support.toasttab.com/en/article/New-POS-Experience-Ordering-Screens and https://pos.toasttab.com/products/point-of-sale

**Not found on the pages I read** (so treated as my suggestion below): exact button sizes, quick cash amount buttons, how Toast colours a ticket by age, portrait versus landscape rules for either company, and how either lays out split-by-item.

---

## Our look

Dark everywhere: counter, tablet, kitchen, sign-in, settings, dialogs. No light screens. The palette is the navy family already used by Store POS, so the two products look like siblings. All values below are ours.

### Palette (CSS variables)

These go in the `.dark` block of `frontend/src/app/globals.css`, and dark becomes the only theme. The names on the left are the tokens FloCafe already uses, so existing screens pick them up.

```css
.dark {
  /* Surfaces: three steps of navy, darkest at the back */
  --background: #0f1b2d;          /* page */
  --card: #16243a;                /* panels, check, tiles */
  --panel: #16243a;
  --popover: #1f3050;             /* dialogs, sheets, menus */
  --secondary: #1f3050;           /* quiet buttons, chips */
  --muted: #1f3050;
  --accent: #2a3f66;              /* pressed / hover / selected fill */
  --selected-row: #213a66;

  /* Text */
  --foreground: #eef3fa;
  --card-foreground: #eef3fa;
  --popover-foreground: #eef3fa;
  --muted-foreground: #a9b9d1;

  /* Lines */
  --border: #2a3f66;              /* hairlines between panels (decoration only) */
  --input: #5b7bab;               /* outline of fields and tappable tiles */
  --ring: #6ea8ff;                /* focus ring */

  /* Actions */
  --primary: #2563c9;             /* main action: Send, Pay, Save */
  --primary-foreground: #ffffff;
  --rd-blue-text: #6ea8ff;        /* blue used as text or icon on navy */
  --rd-green: #1a7a48;            /* success fill: Paid, Ready, Done */
  --rd-green-text: #5fd39a;
  --rd-red: #c23333;              /* danger fill: Void, Remove, Late */
  --rd-red-text: #ff8f8f;
  --rd-amber: #f2b84b;            /* warning fill and text: Waiting, Held */
  --rd-amber-ink: #0f1b2d;        /* text on an amber fill */
  --destructive: #c23333;

  /* Ticket and table ageing backgrounds (dark tints, text stays light) */
  --rd-age-ok: #12402a;
  --rd-age-warn: #4a2f0c;
  --rd-age-late: #4d1717;
}
```

Point the brand accent (`--flo-accent-solid` and friends, set by `AccentTheme.tsx` and `lib/theme-palette.mjs`) at `#2563c9` and remove the accent picker, so every restaurant gets the same tested colours.

### Contrast rules

Measured ratios for the palette above (WCAG formula):

| Pair | Ratio | Use |
| --- | --- | --- |
| Text `#eef3fa` on page / panel / dialog | 15.5 / 14.0 / 11.8 | All body text |
| Muted `#a9b9d1` on page / panel / dialog / pressed | 8.7 / 7.8 / 6.6 / 5.3 | Secondary labels |
| White on blue / green / red fills | 5.7 / 5.4 / 5.5 | Button labels |
| Navy ink on amber fill | 9.7 | Warning buttons and badges |
| Blue text `#6ea8ff`, green text `#5fd39a`, red text `#ff8f8f`, amber on panel | 6.5 / 8.4 / 7.1 / 8.7 | Coloured words and icons |
| Light text on the three ageing tints | 10.5 to 13.0 | Kitchen tickets, table tiles |

Rules:

- All text is at least 4.5:1 against what is behind it. Every pair in the table passes.
- **Never use the fill colours as text.** Blue `#2563c9`, green `#1a7a48` and red `#c23333` on navy are only about 2.8:1. For coloured words use the `-text` versions.
- `--border` (`#2a3f66`) is too faint to be the only sign that something can be tapped. Tappable tiles and fields use `--input` (`#5b7bab`, 3.6:1 on a panel) or a filled background.
- Colour is never the only signal. Late tickets also show the minutes; a paid table also says "Paid"; a required modifier group also says "Required".
- White on amber is not allowed (too faint). Amber fills always take navy ink.

### Type

Keep FloCafe's Geist font and its `tabular-nums` rule for every price, count and timer.

| Role | Counter PC | Tablet | Kitchen |
| --- | --- | --- | --- |
| Screen title | 24px semibold | 20px semibold | 22px semibold |
| Check total, amount due | 32px bold | 28px bold | n/a |
| Item tile name | 17px semibold | 16px semibold | n/a |
| Check line, list row | 16px | 16px | 20px (item), 17px (modifier) |
| Button label | 17px semibold | 16px semibold | 18px semibold |
| Small label, hint | 14px | 14px | 15px |
| Ticket number / table | n/a | n/a | 30px bold |
| Smallest text anywhere | 14px | 14px | 15px |

No 12px text on any service screen. FloCafe has several `text-xs` labels on tiles, tickets and modifier rows that should move up to 14px.

### Touch targets, spacing, radius

- **Minimum target 48 x 48px** for anything tappable (FloCafe's floor today is 44px in `.touch-target`; raise it).
- **Primary actions 56 to 64px tall**: Send, Pay, Charge, Done, keypad keys, Bump.
- **Menu item tiles** at least 96px tall on the counter, 88px on the tablet.
- **Gap between targets 8px minimum**, 12px around destructive buttons (Void, Remove).
- **Spacing scale**: 4, 8, 12, 16, 24, 32. Panel padding 16px (12px on the tablet in portrait).
- **Radius**: 10px for buttons, fields and chips; 14px for tiles and panels; 20px for dialogs and bottom sheets. Fully round only for count badges and seat dots.
- **Depth without shadows**: on dark, show layers by stepping the surface lighter (page, panel, dialog), not with drop shadows.
- **Pressed state** on every target: fill changes to `--accent` at once, no delay. No hover-only information, since touch screens have no hover.
- **Motion**: sheets and dialogs slide or fade in under 200ms; nothing animates on the kitchen screen except a new ticket's short flash. Respect "reduce motion".
- **Icons**: one icon set (FloCafe already uses Lucide), always with a word next to it on service screens. Icon-only buttons are allowed only for close, back and "more".

---

## PC counter screen

Landscape touch screen, 1366x768 up to 1920x1080. All layout notes here are my suggestion, shaped by the check-plus-menu pattern both companies describe.

**Regions**

```
+------+----------------------------------------------+---------------------+
| Rail | Top bar: order type | table/name | search    |  Check header       |
| 72px +----------------------------------------------+  (table, guests)    |
|      | Category strip (one row, scrolls sideways)   +---------------------+
| nav  +----------------------------------------------+  Check lines        |
| icons|                                              |  (scrolls)          |
| +    |  Item tile grid (scrolls up and down)        |                     |
| words|                                              +---------------------+
|      |                                              |  Totals             |
|      |                                              |  Hold | Send | Pay   |
+------+----------------------------------------------+---------------------+
```

- **Left rail, 72px**: Order, Tables, Orders, Kitchen, Reports, More. Icon above a short word. Replaces FloCafe's wide sidebar on service screens so the menu grid gets the room.
- **Check column on the right**: 30% of the width, never under 360px, never over 460px. (FloCafe's is fixed at 320px, which is tight for modifier lines and seat headers.) The check is on the right because most people tap with the right hand and the big Pay button should be under it; offer a "check on the left" switch in settings for left-handed counters.
- **Menu area**: the rest. Tile grid of 4 columns at 1366px, 5 at 1600px, 6 at 1920px. Tiles never narrower than 150px.
- **Top bar, 56px**: order type as three large segments (Dine in, Takeout, Delivery), the table or guest name, and search.
- **Category strip, 56px**: chips with at least 48px height; the chosen chip is filled blue.

**Always visible**: the rail, the order type, the check total, and the Hold / Send / Pay row. These never scroll away and never move.

**Scrolls**: the tile grid (vertically), the category strip (sideways), the check lines (vertically, inside the check column only). One scroll area per region; the page itself never scrolls.

**At 1366x768** the height is the squeeze: after the title bar, about 700px remain. Keep the top bar and category strip to 56px each and the action row to 64px so at least three rows of tiles and six check lines show. At 1920x1080 do not stretch tiles wider; add a column instead.

**Portrait** is not a target for the counter PC. If a window is ever narrower than 1100px, switch to the tablet layout below rather than squeezing this one.

## Tablet (server handheld)

Android tablets, about 800x1280 in portrait and 1280x800 in landscape. This is FloCafe's `server-standalone` screen. The same app as the counter, rearranged, which is how Toast describes its handheld.

**Portrait (the main way a server holds it)**

```
+--------------------------------+
| Slim header: Table 12 · 4 guests|   48px, shrinks once items exist
+--------------------------------+
| Check summary bar (tap to open) |   64px: "7 items · $84.50"
+--------------------------------+
| Category strip (sideways)       |   56px
+--------------------------------+
|                                 |
| Item tiles, 3 columns           |   scrolls
|                                 |
+--------------------------------+
| More |    Send     |    Pay     |   64px, fixed at the bottom
+--------------------------------+
| Tables | Order | Checks | Me    |   56px bottom tabs
+--------------------------------+
```

- The check is a bar, not a column. Tapping it slides the full check up as a sheet covering about 80% of the screen; a swipe down closes it. A new item makes the bar flash briefly and the count tick up, so the server knows it landed without opening the sheet.
- Main actions at the bottom, in thumb reach. Nothing important in the top corners.
- Less-used actions (discount, service charge, split, transfer, notes) sit behind **More**. Send and Pay never go in a menu.
- Bottom tabs instead of a side rail.
- Modifiers open as a full-screen sheet, not a small centred dialog.

**Landscape (1280x800)**

Use the counter layout, lightened: no left rail (keep the bottom tabs), check column 340 to 360px on the right, tiles in 4 columns. The check is visible all the time, so the summary bar goes away.

**Rotation rule**: turning the tablet must never lose the order, close an open sheet's choices, or change which table is open. The split point between the two layouts is width: under 900px wide use portrait rules, 900px and over use landscape rules.

**Always visible**: which table you are on, the running total, Send and Pay. **Scrolls**: tiles, and check lines inside the sheet.

## Kitchen screen

FloCafe's `kds` and `kds-standalone` screens. Read from a distance, touched with wet or gloved hands, often by someone not looking straight at it.

**Regions**

- **Header, 56px**: station name, how many tickets are open, the oldest ticket's age, a connection dot with a word ("Online" / "Offline"), the clock, and Recall.
- **Ticket area**: a grid of tickets, oldest first, filling left to right. New tickets always join at the end so nothing jumps while a cook is reading.
- **Optional "All day" panel** on the right, 240px: a count of each item needed across open tickets. Off by default; a header button shows it.

**A ticket**

- Top band: table or order number, large and bold, top-left; order type as a word (Dine in / To go) with a coloured left edge; minutes waiting, top-right, in tabular numbers.
- Body: one line per item, quantity first ("2 x"), 20px. Modifiers indented under the item at 17px. Allergy notes get their own amber band with navy text and the word "Allergy".
- Bottom: one full-width **Done** button, 64px tall. Tapping a single item strikes it through without finishing the ticket.
- Ageing by background tint, with the limits as settings: fresh is the normal panel colour, then `--rd-age-warn` after the first limit, then `--rd-age-late` after the second. Start with 8 and 15 minutes. The minutes are always printed, so colour is not the only sign.
- A finished ticket flashes green for a moment and leaves. **Recall** brings back the last ten.
- A ticket too long for its column continues in the next column with "continued" at the top, rather than scrolling inside itself. Nothing on this screen should need scrolling during service.

**Landscape (1280x800 tablet or a wall monitor)**: 4 columns at 1280px, 5 or 6 on a 1920px monitor; make the column count and text size settings. All-day panel on the right.

**Portrait (800x1280)**: 2 columns, taller tickets. The all-day panel becomes a pull-up sheet from a header button instead of a side panel.

**Sound**: one short chime for a new ticket, with its own volume setting. FloCafe already has a sounds settings tab.

---

## Screen by screen

### Order entry
- Do keep the check and the Hold / Send / Pay row in the same place on every order, whatever the order type.
- Do make one tap on a tile add one item. A second tap adds another; the check line shows "2 x".
- Do open line options (quantity, note, seat, course, remove) by tapping the line on the check.
- Do show sold-out items greyed with the words "Sold out", still in their place, so the grid does not reshuffle mid-service.
- Don't put Remove next to Send. Destructive actions sit apart and ask once before acting on sent items.
- Don't hide the search box; put it in the top bar and let it search all categories.

### Tables / floor plan
- Do show an area bar across the top (Dining room, Patio, Bar) with 48px chips.
- Do put four facts on a taken table: table name, guests, minutes open, amount. Free tables show only the name and seat count.
- Do show state three ways at once: tint, a word (Free, Seated, Ordered, Bill printed, Paid), and the timer. Use the same two ageing limits idea as the kitchen.
- Do offer a list view of the same tables for the tablet in portrait, where a map is cramped.
- Do keep layout editing (moving, resizing, merging tables) on the counter PC; the tablet only views and opens tables.
- Don't make the map need pinch-zoom to be usable. At the default zoom every table must be at least 64px across.

### Modifiers
- Do use one sheet per item with every group on it, required groups first, each headed with its rule in words: "Choose 1 · Required", "Choose up to 3".
- Do make each choice a 56px tile in a grid (3 columns on the counter, 2 on the tablet), showing the extra price on the tile.
- Do keep **Add to order** fixed at the bottom of the sheet with the running price; disable it and say what is missing ("Choose a side") until required groups are done.
- Do pre-select the usual choice where the menu defines one, so the common order is one tap.
- Don't use small checkboxes or radio dots; the whole tile is the target and fills blue when chosen.
- Don't stack a second dialog on top of the modifier sheet. Notes are a field on the same sheet.

### Split check
- Do start with three large choices: By seat, By item, Evenly.
- Do show the checks side by side as columns on the counter (up to four across, then scroll sideways); on the tablet in portrait show one check at a time with tabs along the top.
- Do move items by tap-then-tap (tap items, tap the target check). Offer dragging as an extra, never as the only way.
- Do show each check's total live, and a line for anything not yet assigned.
- Don't allow leaving the screen with unassigned items without a clear warning.
- Don't recalculate silently: if an even split leaves a cent over, show which check carries it.

### Pay + tip
- Do keep the itemised bill and total on one side and payment buttons on the other; the amount due is the largest text on the screen.
- Do give cash a keypad with 64px keys plus quick buttons for exact amount and the next round notes (my suggestion).
- Do make the tip step its own full screen that can be turned toward the guest: three suggested amounts as large buttons showing both the percent and the dollar figure, then Custom and No tip as equal-sized quiet buttons beneath, and the new total shown before confirming.
- Do treat "No tip" as a normal choice: same size as Custom, no red, no extra confirmation.
- Do finish with a receipt choice (None, Print, Text, Email) and then one clear "Paid" screen with a **New order** button.
- Don't let Escape or a tap outside close the dialog while a card payment is in progress (FloCafe's `Overlay` already supports this).

### Open tabs
- Do give tabs their own list: name, minutes open, total, who opened it; newest activity first, with a search box.
- Do make "New tab" need only a name (or a tap on a recent name). Everything else can wait.
- Do show a banner on a tab's check when a card is being held for it, with the last four digits.
- Do apply the ageing tint to tabs left open a long time, and list still-open tabs in the end-of-day check.
- Don't mix tabs into the table map; a tab is a name, not a place.

### Takeout
- Do ask for the name first, phone second, and make pickup time a row of chips (Now, 15 min, 30 min, Pick a time).
- Do show takeout orders as a board with three columns: Making, Ready, Picked up.
- Do mark paid and unpaid clearly with a word on every card, since takeout is often paid ahead.
- Do make the name and order number the largest things on a "Ready" card, for calling out.
- Don't send a takeout order to the kitchen without its promised time on the ticket.

### End of day
- Do make it a short guided run of steps, one per screen: open checks and tabs, count the drawer, review totals, print or save, close.
- Do stop at step one if anything is still open, listing each item with a button that jumps straight to it.
- Do show expected cash, counted cash and the difference side by side, with the difference in amber or red text plus the word "Over" or "Short".
- Do make the count screen a list of notes and coins with large plus and minus buttons and a keypad, not typed fields.
- Don't let the final Close button be reachable until every earlier step is done; show progress ("Step 3 of 5").

---

## Top 15 changes to make in FloCafe's screens

Ordered by value. Paths are under `/home/claude/flo/FloCafe/`.

1. **Make dark navy the only theme.** Replace the `.dark` values in `frontend/src/app/globals.css` with our palette, force dark in `frontend/src/components/layout/ThemeSync.tsx`, and remove the light / dark / system choice from `frontend/src/components/settings/AppearanceSettingsTab.tsx`. Lock the accent in `frontend/src/components/layout/AccentTheme.tsx` and `frontend/src/lib/theme-palette.mjs`.
2. **Raise the touch floor from 44px to 48px, and add a 56-64px "primary action" size.** The `.touch-target` rule in `globals.css`, plus a large size in `frontend/src/components/ui/button.tsx`. Update `docs/STYLEGUIDE.md` and `frontend/AGENTS.md` to match.
3. **Add a tip step to payment.** I found no tip screen in `frontend/src/components/pos/`. Add one after the amount is confirmed in `PaymentModal.tsx` / `CheckoutPaymentStation.tsx`; this also needs tip fields in the backend under `main/`, and a line in the reports.
4. **Widen and anchor the check.** The cart column is a fixed 320px (`md:w-80` in `frontend/src/app/(dashboard)/pos/page.tsx`). Make it 30% of the width between 360 and 460px, with totals and the Hold / Send / Pay row pinned at the bottom of `frontend/src/components/pos/CartPanel.tsx`.
5. **Age kitchen tickets by colour.** The kitchen components show an elapsed time (`frontend/src/components/kds/ElapsedTime.tsx`) but I found no ageing stages. Add the two limits to `KdsKanbanBoard.tsx` and `KdsTabsView.tsx`, with the minutes as settings in `frontend/src/components/settings/KdsSettingsTab.tsx`.
6. **Give the tablet its own portrait layout.** In `frontend/src/app/server-standalone/`: check as a tap-to-open bar, Send and Pay fixed at the bottom, bottom tabs, a More menu for the rest.
7. **Rework the modifier sheet.** `frontend/src/components/pos/AddonModal.tsx` uses full-width rows; switch to a tile grid, required groups first with their rule in words, and a fixed **Add to order** bar that says what is missing.
8. **Make table tiles carry guests, minutes, amount and a state word.** In `frontend/src/components/pos/TableFloorView.tsx` and `frontend/src/app/(dashboard)/tables/page.tsx`; reuse `frontend/src/components/tables/TableTurnoverBadge.tsx` for the timer and add the ageing tint.
9. **Replace raw colour classes with tokens on service screens.** There are roughly 350 uses of fixed grey, white, indigo and similar classes across `frontend/src/components/pos`, `kds` and `tables`; these will look wrong on navy. Move them to `bg-card`, `text-muted-foreground` and the new `--rd-*` colours.
10. **Slim rail on service screens.** Swap the wide sidebar (`frontend/src/components/layout/Sidebar.tsx`, used by `frontend/src/app/(dashboard)/layout.tsx`) for a 72px icon-and-word rail on Order, Tables and Kitchen; keep the full sidebar for back-office pages.
11. **Bigger menu tiles and text, more columns only on wide screens.** In `frontend/src/components/pos/ProductGrid.tsx`: tile names at 16-17px, no 12px text, fixed column counts per width (4 / 5 / 6) and a "Sold out" word on unavailable items.
12. **Add split by seat and side-by-side checks.** `frontend/src/components/pos/SplitCheckModal.tsx` has an even split and a per-guest item pick. Add seats to the check (`CartPanel.tsx`), a By seat choice, and the column view on the counter.
13. **A proper open-tabs list.** I did not find a tabs screen. Add a Tabs view beside `frontend/src/app/(dashboard)/orders/` (or a tab inside it) following the Open tabs rules, and a "name only" quick start in `frontend/src/components/pos/PosTopbar.tsx`.
14. **Guided end of day.** Join `frontend/src/components/dashboard/ShiftCloseModal.tsx` and `CashCloseModal.tsx` into one stepped flow that starts by listing open checks and tabs.
15. **Kitchen header and "All day" panel.** Add the open count, oldest ticket age and a worded connection state to `frontend/src/components/kds/KdsHeader.tsx`, and an optional item-count panel in `frontend/src/components/kds/KdsWorkspace.tsx`. Apply the same to `frontend/src/app/kds-standalone/`.

Notes for whoever builds these:

- `frontend/src/app/(dashboard)/pos/page.tsx` is over 5,000 lines and FloCafe's own checks stop grandfathered files from growing. Layout changes there should move code out into `frontend/src/components/pos/` rather than add to the page.
- FloCafe forbids new fixed hex colours outside `globals.css`. Our palette belongs there as variables, which fits that rule.
- Keep FloCafe's logical spacing classes (`ms-`, `me-`, `ps-`, `pe-`) when editing, even though we ship English first.
- New wording goes through FloCafe's translation files (`frontend/src/lib/i18n/`), so our own names and labels are set in one place.

---

## Sources

Pages read on 22 Dec 2026. Each was read through a summarising fetch, so details come from the page text, not from looking at their screenshots.

Square (5 pages):
- https://squareup.com/us/en/point-of-sale/restaurants
- https://squareup.com/help/us/en/article/8583-manage-seats-in-your-restaurant
- https://squareup.com/help/us/en/article/7944-get-started-with-square-kds-android
- https://squareup.com/help/us/en/article/6427 (building a floor plan)
- https://squareup.com/help/us/en/article/8146 (table management settings)

Toast (5 pages):
- https://pos.toasttab.com/products/point-of-sale
- https://support.toasttab.com/en/article/New-POS-Experience-Ordering-Screens
- https://support.toasttab.com/en/article/New-POS-Managing-Tables
- https://support.toasttab.com/en/article/New-POS-Managing-Payments
- https://support.toasttab.com/article/Customize-the-Appearance-of-KDS-Tickets

FloCafe files read or skimmed:
- `docs/STYLEGUIDE.md`, `frontend/AGENTS.md`, `frontend/src/app/globals.css`
- `frontend/src/app/(dashboard)/` (screen list), `frontend/src/app/server-standalone/`, `frontend/src/app/kds-standalone/`
- `frontend/src/components/pos/`, `kds/`, `tables/`, `dashboard/`, `layout/`, `settings/` (file names and targeted searches, not a full read)

Limits of this research:
- Neither company's pages gave pixel sizes or proportions; those are my suggestions.
- I did not read a Square page on tip screens, modifiers or open tickets in detail, nor a Toast page on split-by-item, ticket ageing or the all-day view. Rules on those topics are my suggestion unless a URL is given.
- The FloCafe findings ("no tip step", "no ticket ageing", "no tabs screen") come from searches of the component folders. Confirm in the backend (`main/`) before planning the work.
