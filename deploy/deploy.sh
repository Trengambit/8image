#!/usr/bin/env bash
# Run on the server as the checkout owner (no root needed except restarting the unit):
#   bash /srv/8image/app/deploy/deploy.sh
#
# Pulls the current branch (fast-forward only), installs Python dependencies,
# runs the backend test suite (skip with SKIP_TESTS=1), rebuilds the frontend
# with a backup of the previous dist, restarts 8image.service and verifies
# /api/health. If the restart fails, the script attempts to roll back the
# previous application commit/build (not DB data, migrations or media) and
# reports clear manual recovery instructions if that also fails. The failed
# commit remains on origin/main: push a revert/fix before the next deploy.
# SUDO_CMD defaults to `vsudo` when present, otherwise `sudo`.
set -euo pipefail

APP_DIR=/srv/8image/app
VENV=/srv/8image/venv
DIST_DIR="$APP_DIR/frontend/dist"
HEALTH_URL="http://127.0.0.1:8230/api/health"
SUDO_CMD="${SUDO_CMD:-}"
BACKUP_DIR=""

if [ -z "$SUDO_CMD" ]; then
  if command -v vsudo >/dev/null 2>&1; then
    SUDO_CMD=vsudo
  else
    SUDO_CMD=sudo
  fi
fi

cleanup() {
  if [ -n "$BACKUP_DIR" ] && [ -d "$BACKUP_DIR" ]; then
    rm -rf "$BACKUP_DIR"
  fi
}
trap cleanup EXIT

health_ok() {
  local body
  for _ in $(seq 1 20); do
    if body="$(curl -fsS --max-time 2 "$HEALTH_URL" 2>/dev/null)" \
      && [[ "$body" =~ \"status\"[[:space:]]*:[[:space:]]*\"ok\" ]]; then
      return 0
    fi
    sleep 1
  done
  return 1
}

restart_service() {
  # shellcheck disable=SC2086  # SUDO_CMD may contain a wrapper plus arguments
  $SUDO_CMD systemctl restart 8image.service
}

show_logs() {
  # shellcheck disable=SC2086
  $SUDO_CMD journalctl -u 8image.service -n 80 --no-pager >&2 || true
}

cd "$APP_DIR"
echo "==> Checking working tree"
if [ -n "$(git status --porcelain)" ]; then
  echo "ERROR: working tree is not clean; refusing to deploy." >&2
  echo "Commit or stash local changes first:" >&2
  git status --short >&2
  exit 1
fi

PREV_COMMIT="$(git rev-parse HEAD)"
echo "==> Pulling main (current commit $PREV_COMMIT)"
git pull --ff-only
NEW_COMMIT="$(git rev-parse HEAD)"
echo "==> Deploying commit $NEW_COMMIT"

echo "==> Installing Python dependencies"
"$VENV/bin/pip" install --quiet --disable-pip-version-check -r requirements.txt

if [ "${SKIP_TESTS:-0}" = "1" ]; then
  echo "WARNING: SKIP_TESTS=1 — skipping the backend test gate." >&2
else
  echo "==> Running backend test suite (isolated temp DATA_DIR)"
  # tests/test_saas_backend.py sets DATA_DIR to its own tempfile before
  # importing the app, and config.py loads .env with override=False, so these
  # tests cannot touch the production data directory from this checkout. The
  # test gate runs as the checkout owner, who may not be able to read the
  # root:8image .env; supply test-only admin credentials explicitly so the
  # suite never depends on the deployed secrets.
  TEST_LOG="$(mktemp)"
  if ! env \
    SAAS_MODE=1 \
    DISABLE_WORKER=1 \
    KIE_API_KEY="test-kie-key" \
    ADMIN_EMAIL="admin@8image.app" \
    ADMIN_PASSWORD="DeployTestAdmin1!" \
    "$VENV/bin/python" tests/test_saas_backend.py >"$TEST_LOG" 2>&1; then
    echo "ERROR: backend tests failed; deployment aborted before frontend build/restart." >&2
    echo "--- last 80 lines of test output ---" >&2
    tail -n 80 "$TEST_LOG" >&2 || true
    rm -f "$TEST_LOG"
    exit 1
  fi
  tail -n 3 "$TEST_LOG"
  rm -f "$TEST_LOG"
fi

cd "$APP_DIR/frontend"
echo "==> Installing frontend dependencies"
npm ci --no-audit --no-fund

BACKUP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/8image-dist-prev.XXXXXX")"
if [ -d "$DIST_DIR" ]; then
  cp -a "$DIST_DIR" "$BACKUP_DIR/dist"
  echo "==> Backed up previous frontend build"
else
  echo "WARNING: no previous $DIST_DIR to back up." >&2
fi

echo "==> Building frontend"
if ! npm run build; then
  echo "ERROR: frontend build failed; deployment aborted before restart." >&2
  if [ -d "$BACKUP_DIR/dist" ]; then
    echo "==> Restoring previous frontend build" >&2
    rm -rf "$DIST_DIR"
    cp -a "$BACKUP_DIR/dist" "$DIST_DIR"
  fi
  exit 1
fi

echo "==> Restarting 8image.service"
if restart_service && health_ok; then
  echo "8image is healthy on 127.0.0.1:8230 (commit $NEW_COMMIT)"
  rm -rf "$BACKUP_DIR"
  BACKUP_DIR=""
  exit 0
fi

echo "ERROR: 8image did not become healthy after restarting." >&2
show_logs

echo "==> Attempting automatic code/frontend rollback to $PREV_COMMIT" >&2
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "ERROR: tracked files changed during deploy; refusing automatic git reset." >&2
  git status --short >&2
  echo "Roll back manually to $PREV_COMMIT after reviewing the changes above." >&2
  exit 1
fi

rollback_deploy() {
  if [ "$PREV_COMMIT" != "$NEW_COMMIT" ]; then
    echo "==> Resetting repository to $PREV_COMMIT" >&2
    if ! git -C "$APP_DIR" reset --hard "$PREV_COMMIT"; then
      return 1
    fi
  fi
  echo "==> Reinstalling Python dependencies for rollback" >&2
  if ! "$VENV/bin/pip" install --quiet --disable-pip-version-check -r "$APP_DIR/requirements.txt"; then
    return 1
  fi
  cd "$APP_DIR/frontend" || return 1
  echo "==> Reinstalling frontend dependencies for rollback" >&2
  if ! npm ci --no-audit --no-fund; then
    return 1
  fi
  echo "==> Rebuilding frontend for rollback" >&2
  if ! npm run build; then
    echo "ERROR: rollback frontend build failed." >&2
    if [ -d "$BACKUP_DIR/dist" ]; then
      echo "==> Restoring saved previous frontend build as a fallback" >&2
      rm -rf "$DIST_DIR"
      cp -a "$BACKUP_DIR/dist" "$DIST_DIR" || return 1
    else
      return 1
    fi
  fi
  echo "==> Restarting 8image.service after rollback" >&2
  if ! restart_service; then
    return 1
  fi
  health_ok
}

if rollback_deploy; then
  echo "Rolled back application code/frontend to $PREV_COMMIT; 8image is healthy on 127.0.0.1:8230. DB/media were not reverted and the failed commit remains on origin/main; investigate and push a revert/fix before retrying." >&2
  rm -rf "$BACKUP_DIR"
  BACKUP_DIR=""
  exit 1
fi

echo "CRITICAL: automatic rollback failed; 8image may be down." >&2
echo "Check logs: $SUDO_CMD journalctl -u 8image.service -n 120 --no-pager" >&2
echo "Previous commit: $PREV_COMMIT (failed commit: $NEW_COMMIT)" >&2
if [ -d "$BACKUP_DIR/dist" ]; then
  echo "Previous frontend build preserved at: $BACKUP_DIR/dist" >&2
  # Preserve the backup for manual recovery; clear the variable so the EXIT trap leaves it.
  BACKUP_DIR=""
fi
echo "To recover manually: restore the previous commit/build, restore DB/media from a backup if the failed version changed data, fix the cause and push it, then re-run this script." >&2
exit 1
