#!/bin/sh
# Compiles WidgetData.java (plain Java, no Android needed) and checks the home-screen widget's maths.   sh android-posoffice/test/run-widget-test.sh
set -e
cd "$(dirname "$0")/../.."
OUT=$(mktemp -d)
javac -d "$OUT" android-posoffice/app/src/main/java/com/trivedipos/posoffice/WidgetData.java android-posoffice/test/WidgetDataTest.java
java -cp "$OUT" com.trivedipos.posoffice.WidgetDataTest 2>&1 | grep -v "Picked up"
