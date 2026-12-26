#!/usr/bin/env bash
# Run on the server as the checkout owner (no root needed except restarting the unit):
#   bash /srv/8image/app/deploy/deploy.sh
# Pulls main, installs Python deps, rebuilds the frontend and restarts the unit.
# SUDO_CMD defaults to `vsudo` when present, otherwise `sudo`.
set -euo pipefail

APP_DIR=/srv/8image/app
VENV=/srv/8image/venv

SUDO_CMD="${SUDO_CMD:-}"
if [ -z "$SUDO_CMD" ]; then
  if command -v vsudo >/dev/null 2>&1; then
    SUDO_CMD=vsudo
  else
    SUDO_CMD=sudo
  fi
fi

cd "$APP_DIR"
git pull --ff-only

"$VENV/bin/pip" install --quiet --disable-pip-version-check -r requirements.txt

cd "$APP_DIR/frontend"
npm ci --no-audit --no-fund
npm run build

# shellcheck disable=SC2086  # SUDO_CMD may contain a wrapper plus arguments
$SUDO_CMD systemctl restart 8image.service
for _ in $(seq 1 20); do
  if curl -fsS --max-time 2 http://127.0.0.1:8230/api/health >/dev/null 2>&1; then
    echo "8image is healthy on 127.0.0.1:8230"
    exit 0
  fi
  sleep 1
done
echo "8image did not become healthy; check: $SUDO_CMD journalctl -u 8image -n 50" >&2
exit 1
