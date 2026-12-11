#!/bin/sh
# Restore the demo app to its seeded state. Run by
# .github/workflows/demo-reset.yml (FLY_API_TOKEN in the environment),
# or by hand: FLY=~/.fly/bin/fly ./demo/reset.sh
#
# The reset happens inside the demo's own machine. We never destroy that
# machine first: when the host that holds the volume is full, Fly can't
# create a new machine there, and the demo would stay down until someone
# fixed it by hand.
set -eu

APP=${APP:-nori-demo}
FLY=${FLY:-flyctl}

MID=$($FLY machines list -a "$APP" -j | jq -r '.[0].id // empty')
if [ -z "$MID" ]; then
  echo "$APP has no machine. Bring it back first: $FLY deploy -a $APP -c demo/fly.toml" >&2
  exit 1
fi

IMAGE=$($FLY releases -a "$APP" -j | jq -r '.[0].ImageRef')

# 1. Start the same machine with a command that copies the seed back,
#    then runs nori as usual.
$FLY machine update "$MID" -a "$APP" --yes \
  --entrypoint /bin/sh \
  --command "-c 'rm -rf /data/nori && cp -a /data/.seed/nori /data/nori && exec /app/nori -data /data/nori -backup-dir /data/backups -backup-every 1h'"

# 2. Put the normal start command back. This updates the same machine,
#    so it stays on the same host and volume.
$FLY deploy -a "$APP" --image "$IMAGE" -c demo/fly.toml >/dev/null
echo "demo reset"
