#!/bin/sh
# Prepares the data volume, applies database migrations, then starts the app as the "node" user.
set -e

mkdir -p "$DATA_DIR/uploads" "$DATA_DIR/tmp" "$DATA_DIR/backups"

if [ "$(id -u)" = "0" ]; then
  # The mounted volume usually belongs to root; hand it to the app user.
  chown node:node "$DATA_DIR" "$DATA_DIR/uploads" "$DATA_DIR/tmp" "$DATA_DIR/backups"
  [ -f "$DATA_DIR/db.sqlite" ] && chown node:node "$DATA_DIR"/db.sqlite*
  exec setpriv --reuid=node --regid=node --init-groups "$0" "$@"
fi

node_modules/.bin/prisma migrate deploy
# Allow uploads that take longer than five minutes (see scripts/long-uploads.cjs).
export NODE_OPTIONS="--require=/app/scripts/long-uploads.cjs"
exec "$@"
