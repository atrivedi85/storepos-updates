# Hotel Desk Card Helper

A small program for the **front-desk Windows PC**. It lets Hotel Desk (in Chrome) take card payments on the PAX A35 card terminal. The terminal is on your own Wi-Fi, so Hotel Desk on the internet cannot reach it. The helper sits in between: it opens ONE connection out to trivedipos.com (nothing connects in, nothing is opened on the router) and talks to the terminal on your network.

It never sees or keeps a full card number. Hotel Desk only gets: approved or not, the amount, card type, last 4 digits, the authorization code and the terminal's transaction number.

## Set it up (about 5 minutes)

1. In Hotel Desk go to **Setup > Money > Card Terminal**. Add the terminal (name, its IP address, port 10009) and press **Save**. (The text on that page says how to turn on the terminal's network port.)
2. On the same page press **Download the Card Helper (Windows)**. Save `HotelDeskCardHelper.exe` on the front-desk PC (for example on the desktop) and double-click it. (If Windows says "protected your PC", press More info, then Run anyway: the program is not signed yet.)
3. Back in Hotel Desk press **Pair a card helper**. A code appears (good for 10 minutes, works once). Type or paste it into the black helper window and press Enter. It says "Paired".
4. In Hotel Desk press **Test connection** next to the terminal. It should say the terminal answered with its model and serial number.
5. Right after pairing it asks **"Start this helper by itself every time this PC starts?"** Type **Y** and press Enter. From then on it opens by itself, small, when Windows starts. (Put the file where it will stay first, for example Documents: if it is moved later, pair or run `--autostart on` again.)
6. Leave the helper window open while the hotel takes cards (you can minimize it).

Next time you start it, it connects by itself; you do not pair again.

## Stop or remove it

- Close the window to stop it. Card payments from the PC then say "The Card Helper is not running".
- To remove a PC: **Setup > Card Terminal > Unpair** (the helper learns it was removed). Or on the PC: run it with `--unpair`.

## If you have Node.js instead of the .exe

Download the zip (`/hotel/cardhelper/node`), unzip it, double-click `HotelDeskCardHelper.cmd` (needs Node.js 18 or newer). Same steps.

## For the next programmer

- `helper.js` (connection, jobs, pairing, local config), `ws-lite.js` (a tiny websocket client, no packages), the driver is `../terminal/poslink.js` (shared with the tests and the Android twin `PaxLink.java`). `bundle.js` makes `dist/helper.bundle.js`, the one file the workflow packages with `@yao-pkg/pkg` (`.github/workflows/hotel-cardhelper.yml`, release `hotel-cardhelper-latest`).
- The token lives in `%APPDATA%\HotelDeskCardHelper\config.json` (or `~/.hotel-desk-card-helper/config.json`; override the folder with `HOTELDESK_CARDHELPER_DIR`). It is never printed. Options: `--pair CODE`, `--unpair`, `--status`, `--autostart on|off`, `--server URL`.
- Tests: `node --test hotel-cardhelper/test/helper.test.js` (fake websocket) and the real relay in `cloud/test/hotel-card.test.mjs`.
- The .exe is built by the workflow (first run Dec 3). It has not been tried on a real hotel PC with a real terminal yet; the same driver passed a live $1 sale, void and refund in Store POS on Dec 10.
