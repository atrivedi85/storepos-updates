#!/bin/bash
# Used by ios.yml: switches the GitHub Mac to the newest RELEASED Xcode, 27.1 or later (iPhone Duo's open screen is only filled by apps built
# with 27.1+). Apple does not take App Store uploads from a beta, and GitHub gives plain names to unfinished ones (on Dec 31 2026
# "Xcode_27.3.app" was a link to "Xcode_27.3_Release_Candidate.app"), so the real folder behind each name is what counts.
set -euo pipefail
echo "On this Mac:"; ls -ld /Applications/Xcode*.app | awk '{print "  " $9, $10, $11}'
BEST=""; BESTV=""
for X in /Applications/Xcode*.app; do
  R=$(cd "$X" 2>/dev/null && pwd -P) || continue
  V=$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$R/Contents/Info.plist" 2>/dev/null) || continue
  B=$(/usr/libexec/PlistBuddy -c 'Print ProductBuildVersion' "$R/Contents/version.plist" 2>/dev/null) || continue
  L=$(/usr/libexec/PlistBuddy -c 'Print licenseType' "$R/Contents/Resources/LicenseInfo.plist" 2>/dev/null || echo unknown)
  WHY=""
  if basename "$R" | grep -qiE 'beta|candidate|preview|seed|(^|[^a-z])rc([^a-z]|$)'; then WHY="not released yet"; fi
  if echo "$L" | grep -qi beta || echo "$B" | grep -qE '^[0-9]+[A-Z][0-9]{4,}[a-z]$'; then WHY="a beta"; fi
  if [ "$(printf '%s\n27.1\n' "$V" | sort -V | head -1)" != 27.1 ]; then WHY="${WHY:-too old for iPhone Duo}"; fi
  echo "  $V ($B, licence $L) $R ${WHY:+-> left out: $WHY}"
  if [ -z "$WHY" ] && [ "$(printf '%s\n%s\n' "$V" "${BESTV:-0}" | sort -V | tail -1)" = "$V" ]; then BEST="$R"; BESTV="$V"; fi
done
if [ -z "$BEST" ]; then echo "::error::No released Xcode 27.1 or later on this Mac. Apps built with an older one stay a narrow strip on an open iPhone Duo."; exit 1; fi
sudo xcode-select -s "$BEST"
echo "Chosen: $BEST"
xcodebuild -version
xcrun --sdk iphoneos --show-sdk-version
