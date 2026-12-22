#!/bin/sh
# Tests of the app's rules in plain Java (which apps show, the one-app shortcut, which links stay inside, download names). No Android needed.
set -e
here=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp -d)
javac -encoding UTF-8 -d "$out" "$here/../app/src/main/java/com/trivedipos/suite/SuiteLogic.java" "$here/SuiteLogicTest.java"
java -cp "$out" SuiteLogicTest
rm -rf "$out"
