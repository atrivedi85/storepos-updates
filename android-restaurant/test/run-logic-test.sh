#!/bin/sh
# Compiles TabletLogic.java (plain Java, no Android needed) and checks the app's decisions.   sh android-restaurant/test/run-logic-test.sh
set -e
cd "$(dirname "$0")/../.."
OUT=$(mktemp -d)
javac -d "$OUT" android-restaurant/app/src/main/java/com/trivedipos/restaurant/tablet/TabletLogic.java android-restaurant/test/TabletLogicTest.java
java -cp "$OUT" com.trivedipos.restaurant.tablet.TabletLogicTest
