#!/usr/bin/env bash
# Run on vps-main as devuser (no root needed except the restart through vsudo):
#   bash /srv/8image/app/deploy/deploy.sh
# Pulls main, installs Python deps, rebuilds the frontend and restarts the unit.
set -euo pipefail

APP_DIR=/srv/8image/app
VENV=/srv/8image/venv

cd "$APP_DIR"
git pull --ff-only

"$VENV/bin/pip" install --quiet --disable-pip-version-check -r requirements.txt

cd "$APP_DIR/frontend"
npm ci --no-audit --no-fund
npm run build

vsudo systemctl restart 8image.service
for _ in $(seq 1 20); do
  if curl -fsS --max-time 2 http://127.0.0.1:8230/api/health >/dev/null 2>&1; then
    echo "8image is healthy on 127.0.0.1:8230"
    exit 0
  fi
  sleep 1
done
echo "8image did not become healthy; check: vsudo journalctl -u 8image -n 50" >&2
exit 1
