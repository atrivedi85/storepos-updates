#!/bin/bash
# Test branches: keeps a folder's files as loose git objects too (no branch, no commit), so they can be fetched through the GitHub API alone.
#   GH_TOKEN=... bash ios-ci/keep-pictures.sh <folder>
cd "$1" 2>/dev/null || exit 0
entries='[]'
for f in *; do
  base64 -i "$f" | tr -d '\n' > "$RUNNER_TEMP/b64"
  sha=$(gh api "repos/$GITHUB_REPOSITORY/git/blobs" -f encoding=base64 -F content=@"$RUNNER_TEMP/b64" --jq .sha)
  entries=$(echo "$entries" | jq --arg p "$f" --arg s "$sha" '. + [{path:$p,mode:"100644",type:"blob",sha:$s}]')
done
tree=$(echo "$entries" | jq '{tree:.}' | gh api "repos/$GITHUB_REPOSITORY/git/trees" --input - --jq .sha)
echo "SCREENSHOTS_TREE=$tree"   # read it from this log: gh api repos/OWNER/REPO/git/trees/<it>
