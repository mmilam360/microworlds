#!/usr/bin/env bash
# The only way code reaches the wall:  scripts/ship.sh "commit message"
#   1. verify (full battery, visual regression included) - any RED stops here, nothing is committed or deployed
#   2. commit + push (GitHub is a mirror)
#   3. snapshot the live release (hard-link copy, last 6 kept) and rsync the new one
#   4. live smoke test of the deployed site; if it fails, the snapshot is restored on the spot
# SKIP_VERIFY=1 is for an already-verified tree (e.g. you just ran scripts/verify.mjs on exactly this code).
set -uo pipefail
cd "$(dirname "$0")/.."
MSG="${1:-update}"
HOST=ontonite-vps; DEST=/opt/microworlds-demo; LIVE=https://microworlds.159.195.14.37.sslip.io/
export HOME=/home/mm TMPDIR=/home/mm/.cache/tmp; unset MW_URL

if [ -z "${SKIP_VERIFY:-}" ]; then
  node scripts/verify.mjs || { echo "SHIP_ABORTED: verify is red, nothing was committed or deployed"; exit 1; }
fi
git add -A
if ! git diff --cached --quiet; then
  git -c user.name='Cody' -c user.email='cody@ontonite.app' commit -q -m "$MSG" || { echo "SHIP_ABORTED: commit failed"; exit 1; }
fi
git push -q origin master || echo "warning: push failed (mirror only; continuing)"
SNAP=$(date +%s)
ssh $HOST "mkdir -p $DEST/backups && cp -al $DEST/current $DEST/backups/$SNAP && ls -1dt $DEST/backups/* | tail -n +7 | xargs -r rm -rf" || { echo "SHIP_ABORTED: could not snapshot the live release"; exit 1; }
rsync -az --delete --exclude .git --exclude node_modules --exclude qa/out -e ssh ./ $HOST:$DEST/current/ || { echo "SHIP_FAILED: rsync error - restoring"; ssh $HOST "rsync -ac --delete $DEST/backups/$SNAP/ $DEST/current/"; exit 1; }
code=$(curl -s -o /dev/null -w "%{http_code}" "$LIVE")
if [ "$code" != "200" ] || ! node qa/live-check.mjs "$LIVE" > /tmp/live-check.out 2>&1; then
  echo "SHIP_ROLLBACK: the live check failed ($code) - restoring snapshot $SNAP"; tail -5 /tmp/live-check.out
  ssh $HOST "rsync -ac --delete $DEST/backups/$SNAP/ $DEST/current/"
  curl -s -o /dev/null -w "after rollback: %{http_code}\n" "$LIVE"; exit 1
fi
echo "SHIPPED: $(git rev-parse --short HEAD) live=$code snapshot=$SNAP"; tail -1 /tmp/live-check.out
