#!/usr/bin/env bash
# Runs on the server every minute. Fetches the tested release and switches to it in one step.
set -euo pipefail
cd /srv/hawa-guitar
[ -d repo.git ] || git clone --quiet --bare --depth 1 --branch release "$REPO" repo.git
git -C repo.git fetch --quiet --depth 1 origin +release:release
sha=$(git -C repo.git rev-parse release)
[ "$(readlink current || true)" = "releases/$sha" ] && exit 0
new=releases/$sha
rm -rf "$new"; mkdir -p "$new"
git -C repo.git archive release web | tar -x -C "$new" --strip-components=1
test -s "$new/index.html"
echo "$sha" > "$new/version.txt"
find "$new" -type f \( -name '*.js' -o -name '*.css' -o -name '*.wasm' -o -name '*.html' -o -name '*.task' \) -exec gzip -k9 {} +
ln -sfn "$new" next && mv -T next current
ls -1dt releases/* | tail -n +4 | xargs -r rm -rf # keep three for rollback
echo "Now serving $sha"
