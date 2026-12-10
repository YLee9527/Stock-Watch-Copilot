#!/bin/sh
set -eu
base=${GUANYAN_URL:-http://127.0.0.1:17680}
: "${GUANYAN_TOKEN:?Set GUANYAN_TOKEN}"
if [ "$#" -eq 0 ]; then
  curl --silent --show-error --fail-with-body -H "Authorization: Bearer $GUANYAN_TOKEN" "$base/api/v1/snapshot"
else
  curl --silent --show-error --fail-with-body --no-buffer \
    -H "Authorization: Bearer $GUANYAN_TOKEN" -H "Last-Event-ID: $1" "$base/api/v1/events"
fi
