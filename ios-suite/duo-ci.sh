#!/bin/bash
# Run by ios.yml on test branches after ci.sh: the app on the real iPhone Duo simulator, opened, closed and turned while it is in use, with
# the real website from this branch (demo-server.mjs: this Mac only, made-up books). Checks what the page hears, and takes pictures.
#   bash ios-suite/duo-ci.sh <Trivedi.app, debug simulator build> <output folder>
set -euo pipefail
APP="$1"; OUT="$2"; BID=com.trivedipos.suite; WEB=http://localhost:8787
cd "$(dirname "$0")/.."
. ios-ci/duo.sh
mkdir -p "$OUT"; duo_build
QA_PLAIN_COOKIES=1 node --import ./cloud/test/hooks.mjs ios-suite/demo-server.mjs 8787 > "$OUT/demo-server.log" 2>&1 &
SERVER=$!; trap 'kill $SERVER 2>/dev/null || true' EXIT
for i in $(seq 30); do grep -q '^ready' "$OUT/demo-server.log" && break; sleep 1; done; cat "$OUT/demo-server.log"
# only this copy of the app may open http://localhost (the shipped app may not)
P="$APP/Info.plist"; B=/usr/libexec/PlistBuddy
$B -c 'Add :NSAppTransportSecurity dict' "$P" 2>/dev/null || true; $B -c 'Add :NSAppTransportSecurity:NSAllowsLocalNetworking bool true' "$P" 2>/dev/null || true

DUO=$(new_sim suite-duo '^iPhone Duo$')
xcrun simctl boot "$DUO"; xcrun simctl bootstatus "$DUO" >/dev/null
xcrun simctl status_bar "$DUO" override --time "9:41" --batteryState charged --batteryLevel 100 --wifiBars 3 --cellularBars 4 || true
xcrun simctl install "$DUO" "$APP"
DATA=$(xcrun simctl get_app_container "$DUO" $BID data)/Documents; mkdir -p "$DATA"
now() { tail -1 "$DATA/layout.log" 2>/dev/null || true; }
get() { now | grep -oE "(^| )$1=[^ ]*" | head -1 | cut -d= -f2-; }
FAILED=0
bad() { echo "WRONG: $*"; now; FAILED=1; }
start() { xcrun simctl launch --terminate-running-process "$DUO" $BID -demo "$@" >/dev/null; sleep 6; }
run() { # name, script (true once done): in the open page, up to 40 times
  local i; for i in $(seq 40); do echo "$2" > "$DATA/do.tmp"; mv "$DATA/do.tmp" "$DATA/do.js"; sleep 1.3; grep -qE 'did=(1|true)' <(tail -3 "$DATA/layout.log") && { echo "did: $1"; sleep 1.5; return; }; done
  bad "could not do: $1"
}
open() { sleep 3; duo_pose "$DUO" "$@"; sleep 5; echo "  $(now)"; }
pic() { duo_shot "$DUO" "$OUT/$1.png"; }

# --- the real Ledger Desk with made-up books, in use while the phone is opened and closed
start home; duo_pose "$DUO" closed upright
start real -tool ledger -at "$WEB/signin?next=%2Fbooks%2F"
run "sign in" "(function(){var u=document.getElementById('user'),p=document.getElementById('pw'),g=document.getElementById('go');if(!u||!p||!g||document.readyState!=='complete')return 0;u.value='sam';p.value='made up words 1';g.click();return 1})()"
run "books open" "(function(){var L=window.ledgerDeskApp;if(!L||!L.S)return 0;L.go('dashboard');return 1})()"
run "made-up entries" "(function(){var b=document.querySelector('[data-act=loadSample]');if(!b)return 0;b.click();[].forEach.call(document.querySelectorAll('button'),function(x){if(x.textContent.trim()==='Not now')x.click()});return 1})()"
sleep 6
run "half-typed words" "(function(){document.getElementById('quickQuery').value='rent';return 1})()"
SIZE=$(get page); MARK=$(get mark); echo "mark $MARK"; pic duo-closed-ledger
case "$(get width)" in compact) ;; *) bad "closed should be compact" ;; esac
[ "$(get scale)" = 1.0 ] || bad "closed: normal letters"
same() { [ "$(get mark)" = "$MARK" ] || bad "$1: the page was loaded again"; [ "$(get typed)" = rent ] || bad "$1: the typed words are gone"; }

open open sideways; same "open sideways"; pic duo-open-sideways-ledger
[ "$(get width)" = regular ] || bad "open should be regular"
W=$(get page | cut -dx -f1); [ "$W" -ge 821 ] || bad "open sideways: Ledger Desk gets $W, its computer layout needs 821"
case "$(get menu)" in visible/*) ;; *) bad "open sideways: no side menu" ;; esac
run "transactions" "(function(){ledgerDeskApp.go('register');return 1})()"; pic duo-open-sideways-ledger-transactions
M=$(get money); [ "$M" != none ] && [ "$M" -ge 0 ] || bad "open sideways: the Money in column is not on the screen ($M)"
open open upright; same "open upright"; pic duo-open-upright-ledger-transactions
run "dashboard" "(function(){ledgerDeskApp.go('dashboard');return 1})()"; pic duo-open-upright-ledger
open closed upright; same "closed again"; pic duo-closed-again-ledger
[ "$(get width)" = compact ] || bad "closed again should be compact"
[ "$(get page)" = "$SIZE" ] || bad "closed again: the page is $(get page), it was $SIZE (is the Apps row there?)"
open open sideways; same "open again"
xcrun simctl spawn "$DUO" "$FOLD" angle 120; sleep 5; echo "half folded: $(now)"; pic duo-half-folded-ledger
xcrun simctl spawn "$DUO" "$FOLD" angle 180; sleep 3
cp "$DATA/layout.log" "$OUT/layout-ledger.txt"

# --- the other screens of the app, made-up
for s in home pdf ai; do start "$s"; echo "$s sideways $(now)"; pic "duo-open-sideways-$s"; done
start profile; sleep 3; pic duo-open-sideways-account
open open upright
for s in home pdf ai; do start "$s"; echo "$s upright $(now)"; pic "duo-open-upright-$s"; done
start home; open closed upright
for s in home pdf aitabs profile; do start "$s"; sleep 2; echo "$s closed $(now)"; pic "duo-closed-$s"; done
# the real TrivediAI page (signed in by the cookie from above)
start real -tool ai -at "$WEB/ai/"; sleep 6; echo "ai closed $(now)"; pic duo-closed-ai-real
MARK=$(get mark)
open open sideways; W=$(get page | cut -dx -f1); [ "$W" -ge 861 ] || bad "TrivediAI gets $W, its list of chats stays open from 861"; [ "$(get mark)" = "$MARK" ] || bad "TrivediAI was loaded again"; pic duo-open-sideways-ai-real
open open upright; [ "$(get mark)" = "$MARK" ] || bad "TrivediAI was loaded again"; pic duo-open-upright-ai-real
cp "$DATA/layout.log" "$OUT/layout-ai.txt"
echo "=== everything the pages heard"; cat "$OUT"/layout-*.txt
sips -g pixelWidth -g pixelHeight "$OUT"/duo-*.png | grep -v '^$'
[ $FAILED = 0 ] && echo "IPHONE DUO CHECKS PASSED" || { echo "IPHONE DUO CHECKS FAILED"; exit 1; }
