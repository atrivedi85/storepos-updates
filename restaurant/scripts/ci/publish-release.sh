#!/usr/bin/env bash
# Puts one Restaurant Desk download on its own GitHub release. Called only by the last step of the
# workflows, after every check has passed.
# publish-release.sh <release> <title> <file> <info.json> <version> [extra json, e.g. "build":12]
set -euo pipefail
release="$1" title="$2" file="$3" info="$4" version="$5" extra="${6:-}"
[ -s "$file" ] || { echo "::error::$file is missing or empty"; exit 1; }
bytes=$(wc -c < "$file" | tr -d ' ')
sha=$(sha256sum "$file" | cut -c1-64)
printf '{"version":"%s","bytes":%s,"sha256":"%s","commit":"%s"%s}\n' \
  "$version" "$bytes" "$sha" "$GITHUB_SHA" "${extra:+,$extra}" > "$info"
cat "$info"
# --latest=false and --prerelease: the "latest release" link of the other apps must not move.
# No --target: GitHub refuses a release on a commit whose workflow files differ from main.
gh release view "$release" >/dev/null 2>&1 || gh release create "$release" --prerelease --latest=false \
  --title "$title" --notes "Test version for invited restaurants. The .json file has its version and check sum."
# The file first, the .json last: the .json says that everything before it is there.
gh release upload "$release" "$file" --clobber
gh release upload "$release" "$info" --clobber
