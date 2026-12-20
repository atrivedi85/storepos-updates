#!/bin/sh
# Compiles WidgetData.java (plain Java, no Android needed) and checks the home-screen widget's maths.   sh android-hotel/test/run-widget-test.sh
set -e
cd "$(dirname "$0")/../.."
OUT=$(mktemp -d)
javac -d "$OUT" android-hotel/app/src/main/java/com/trivedipos/hoteldesk/WidgetData.java android-hotel/test/WidgetDataTest.java
java -cp "$OUT" com.trivedipos.hoteldesk.WidgetDataTest 2>&1 | grep -v "Picked up"
