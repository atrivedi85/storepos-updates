#!/bin/sh
# Compiles PaxLink.java (plain Java, no Android needed) and runs it against the pretend PAX terminal.   sh android-hotel/test/run-paxlink-test.sh
set -e
cd "$(dirname "$0")/../.."
OUT=$(mktemp -d)
javac -d "$OUT" android-hotel/app/src/main/java/com/trivedipos/hoteldesk/PaxLink.java android-hotel/test/PaxLinkTest.java
P=$((36000 + $$ % 2000))
node -e "const {startMock}=require('./terminal/test/mock-pax-terminal.js'); startMock({port:$P,delayMs:100}).then(()=>startMock({port:$P+1,delayMs:4000})).then(()=>console.log('up'))" > "$OUT/mock.log" 2>&1 &
MOCK=$!
for i in 1 2 3 4 5 6 7 8 9 10; do grep -q up "$OUT/mock.log" && break; sleep 1; done
java -cp "$OUT" com.trivedipos.hoteldesk.PaxLinkTest $P $((P+1)) 2>&1 | grep -v "Picked up" || RC=$?
kill $MOCK 2>/dev/null || true
exit ${RC:-0}
