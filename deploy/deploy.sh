#!/usr/bin/env bash
# Run on the server as the checkout owner (no root needed except restarting the unit):
#   bash /srv/8image/app/deploy/deploy.sh
#
# Pulls the current branch (fast-forward only), installs Python dependencies,
# builds a private candidate from tracked files, runs the backend
# test suite against that fresh build (skip with SKIP_TESTS=1), runs the
# Playwright UI deploy gate against a fresh isolated tests/e2e_server.py on
# 127.0.0.1:5566, restarts 8image.service, verifies /api/health and only
# then makes the tested frontend live. If the
# build, backend tests, UI gate or restart fails, the script aborts/rolls back
# and restores the previous frontend build; it does not revert DB data,
# migrations or media.
#
# The UI gate runs the full Chromium suite and the targeted Firefox set. It
# needs Playwright and both browsers installed once in the venv:
#   /srv/8image/venv/bin/pip install -r requirements-dev.txt
#   /srv/8image/venv/bin/python -m playwright install chromium firefox
# If the browsers fail to start because system libraries are missing, install
# them as root:
#   /srv/8image/venv/bin/python -m playwright install-deps chromium firefox
# (prefix with vsudo or sudo as required). The gate fails closed when this
# tooling is missing. SKIP_UI_TESTS=1 is an explicit emergency override only.
#
# If the restart fails, the script attempts to roll back the previous
# application commit/build (not DB data, migrations or media) and reports
# clear manual recovery instructions if that also fails. The failed commit
# remains on origin/main: push a revert/fix before the next deploy.
# SUDO_CMD defaults to `vsudo` when present, otherwise `sudo`.
set -euo pipefail

APP_DIR=/srv/8image/app
VENV=/srv/8image/venv
DIST_DIR="$APP_DIR/frontend/dist"
HEALTH_URL="http://127.0.0.1:8230/api/health"
E2E_PORT=5566
E2E_BASE_URL="http://127.0.0.1:${E2E_PORT}"
E2E_FIREFOX_ONLY="test_public_pages,test_editor_preview_pipeline_and_branding,test_paid_generator_editor_and_history,test_paid_marketing_watermark"
SUDO_CMD="${SUDO_CMD:-}"
BACKUP_DIR=""
CANDIDATE_DIR=""
UI_LOG_DIR=""
UI_SERVER_PID=""
DIST_RESTORE_PENDING=0
UI_GATE_OK=0

# Test-only environment, identical to the CI workflow. The checkout user
# cannot read the production .env, so both gates receive these values
# explicitly; tests use their own DATA_DIR and mock all external providers.
TEST_ENV=(
  "SAAS_MODE=1"
  "DISABLE_WORKER=1"
  "KIE_API_KEY=test-kie-key"
  "ADMIN_EMAIL=admin@8image.app"
  "ADMIN_PASSWORD=DeployTestAdmin1!"
  "ENV_FILE=/dev/null"
)

if [ -z "$SUDO_CMD" ]; then
  if command -v vsudo >/dev/null 2>&1; then
    SUDO_CMD=vsudo
  else
    SUDO_CMD=sudo
  fi
fi

cleanup() {
  if [ -n "$UI_SERVER_PID" ]; then
    kill "$UI_SERVER_PID" 2>/dev/null || true
    wait "$UI_SERVER_PID" 2>/dev/null || true
    UI_SERVER_PID=""
  fi
  if [ "$DIST_RESTORE_PENDING" = "1" ]; then
    restore_previous_dist || true
  fi
  if [ -n "$UI_LOG_DIR" ] && [ -d "$UI_LOG_DIR" ] && [ "$UI_GATE_OK" = "1" ]; then
    rm -rf "$UI_LOG_DIR" || true
  fi
  if [ -n "$BACKUP_DIR" ] && [ -d "$BACKUP_DIR" ]; then
    rm -rf "$BACKUP_DIR" || true
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

restore_previous_dist() {
  if [ -n "$BACKUP_DIR" ] && [ -d "$BACKUP_DIR/dist" ] && [ ! -e "$DIST_DIR" ]; then
    echo "==> Restoring previous frontend build" >&2
    if ! mv "$BACKUP_DIR/dist" "$DIST_DIR"; then
      echo "ERROR: previous build preserved at $BACKUP_DIR/dist" >&2
      BACKUP_DIR=""
      return 1
    fi
  fi
  DIST_RESTORE_PENDING=0
}

publish_frontend() {
  echo "==> Publishing tested frontend"
  DIST_RESTORE_PENDING=1
  if [ -d "$DIST_DIR" ]; then
    mv "$DIST_DIR" "$BACKUP_DIR/dist" || return 1
  fi
  if ! mv "$CANDIDATE_DIR/frontend/dist" "$DIST_DIR"; then
    restore_previous_dist
    return 1
  fi
  DIST_RESTORE_PENDING=0
}

e2e_port_free() {
  "$VENV/bin/python" - "$E2E_PORT" <<'PY'
import socket
import sys

sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
sock.settimeout(0.5)
try:
    sock.connect(("127.0.0.1", int(sys.argv[1])))
except OSError:
    sys.exit(0)
finally:
    sock.close()
sys.exit(1)
PY
}

ui_provisioning_hint() {
  cat >&2 <<'EOF'

Provision the Playwright UI gate once as the checkout user:
  cd /srv/8image/app
  /srv/8image/venv/bin/pip install -r requirements-dev.txt
  /srv/8image/venv/bin/python -m playwright install chromium firefox
If the browsers fail to start because system libraries are missing:
  /srv/8image/venv/bin/python -m playwright install-deps chromium firefox
  (prefix with vsudo or sudo as required).
For an emergency deploy only, set SKIP_UI_TESTS=1 explicitly.
EOF
}

ui_tooling_ready() {
  if ! "$VENV/bin/python" -c 'import playwright' >/dev/null 2>&1; then
    echo "ERROR: Playwright is not installed in $VENV." >&2
    ui_provisioning_hint
    return 1
  fi
  if ! "$VENV/bin/python" - <<'PY'
import sys

from playwright.sync_api import sync_playwright

with sync_playwright() as playwright:
    for name in ("chromium", "firefox"):
        try:
            browser = getattr(playwright, name).launch(headless=True)
        except Exception as exc:
            print(f"ERROR: Playwright {name} failed to launch: {exc}", file=sys.stderr)
            sys.exit(1)
        browser.close()
PY
  then
    echo "ERROR: Playwright Chromium/Firefox are not usable for the UI deploy gate." >&2
    ui_provisioning_hint
    return 1
  fi
  return 0
}

stop_ui_server() {
  if [ -n "$UI_SERVER_PID" ]; then
    kill "$UI_SERVER_PID" 2>/dev/null || true
    wait "$UI_SERVER_PID" 2>/dev/null || true
    UI_SERVER_PID=""
  fi
}

run_ui_suite() {
  local browser="$1"
  local only="$2"
  local label="$3"
  local server_log="$UI_LOG_DIR/e2e-server-$label.log"
  local ui_log="$UI_LOG_DIR/ui-$label.log"
  local ready=0
  local status=0

  if ! e2e_port_free; then
    echo "ERROR: 127.0.0.1:$E2E_PORT is already in use; stop that process before deploying." >&2
    return 1
  fi

  echo "==> [$label] starting fresh isolated e2e_server on 127.0.0.1:$E2E_PORT"
  env "${TEST_ENV[@]}" \
    E2E_PORT="$E2E_PORT" \
    E2E_BASE="$E2E_BASE_URL" \
    "$VENV/bin/python" tests/e2e_server.py >"$server_log" 2>&1 &
  UI_SERVER_PID=$!

  for _ in $(seq 1 120); do
    if ! kill -0 "$UI_SERVER_PID" 2>/dev/null; then
      break
    fi
    if curl -fsS --max-time 2 "$E2E_BASE_URL/api/health" >/dev/null 2>&1; then
      ready=1
      break
    fi
    sleep 1
  done
  if [ "$ready" != "1" ]; then
    echo "ERROR: [$label] e2e_server did not become ready on $E2E_BASE_URL." >&2
    tail -n 80 "$server_log" >&2 || true
    stop_ui_server
    return 1
  fi

  echo "==> [$label] running Playwright UI E2E"
  if ! env "${TEST_ENV[@]}" \
      E2E_BASE="$E2E_BASE_URL" \
      E2E_BROWSER="$browser" \
      E2E_ONLY="$only" \
      E2E_HEADED=0 \
      E2E_ALLOW_REMOTE=0 \
      "$VENV/bin/python" tests/ui_e2e.py 2>&1 | tee "$ui_log"; then
    status=1
  fi
  stop_ui_server

  if [ "$status" -ne 0 ]; then
    echo "ERROR: [$label] UI E2E failed; last lines of e2e_server log:" >&2
    tail -n 80 "$server_log" >&2 || true
    echo "UI logs kept at: $UI_LOG_DIR" >&2
    return 1
  fi
  tail -n 4 "$ui_log"
  return 0
}

run_ui_gate() {
  UI_LOG_DIR="$(mktemp -d "${TMPDIR:-/tmp}/8image-ui-gate.XXXXXX")" || return 1
  echo "==> UI gate logs: $UI_LOG_DIR"
  cd "$CANDIDATE_DIR" || return 1
  if ! run_ui_suite chromium "" "chromium-full"; then
    return 1
  fi
  if ! run_ui_suite firefox "$E2E_FIREFOX_ONLY" "firefox-targeted"; then
    return 1
  fi
  return 0
}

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

if [ "${SKIP_UI_TESTS:-0}" = "1" ]; then
  echo "WARNING: SKIP_UI_TESTS=1 — skipping the Playwright UI deploy gate." >&2
else
  echo "==> Checking UI deploy gate tooling (Playwright + Chromium/Firefox)"
  if ! ui_tooling_ready; then
    echo "ERROR: UI deploy gate prerequisites are missing; deployment aborted before build/restart." >&2
    exit 1
  fi
fi

# The service serves frontend/dist directly. Keep live clients on the
# matching editor and API while the new build and both UI suites run.
# Use the same filesystem for the move and only extract tracked files.
BACKUP_DIR="$(mktemp -d "$APP_DIR/frontend/.8image-release.XXXXXX")"
CANDIDATE_DIR="$BACKUP_DIR/candidate"
mkdir "$CANDIDATE_DIR"
git archive "$NEW_COMMIT" | tar -x -C "$CANDIDATE_DIR"

cd "$CANDIDATE_DIR/frontend"
echo "==> Installing frontend dependencies"
npm ci --no-audit --no-fund
echo "==> Building frontend in isolation"
if ! npm run build || [ ! -s dist/index.html ]; then
  echo "ERROR: frontend build failed. Live frontend unchanged." >&2
  exit 1
fi

if [ "${SKIP_TESTS:-0}" = "1" ]; then
  echo "WARNING: SKIP_TESTS=1 — skipping the backend test gate." >&2
else
  echo "==> Running backend test suite (isolated temp DATA_DIR; against the freshly built frontend)"
  # tests/test_saas_backend.py sets DATA_DIR to its own tempfile before
  # importing the app, and config.py loads .env with override=False, so these
  # tests cannot touch the production data directory from this checkout. The
  # gate runs as the checkout owner, who may not be able to read the
  # root:8image .env, so TEST_ENV supplies test-only admin credentials.
  # The suite exercises the built SPA/help assets, so build first (as CI does).
  cd "$CANDIDATE_DIR"
  TEST_LOG="$(mktemp)"
  if ! env "${TEST_ENV[@]}" "$VENV/bin/python" tests/test_saas_backend.py >"$TEST_LOG" 2>&1; then
    echo "ERROR: backend tests failed. Live frontend unchanged." >&2
    echo "--- last 80 lines of test output ---" >&2
    tail -n 80 "$TEST_LOG" >&2 || true
    rm -f "$TEST_LOG"
    exit 1
  fi
  tail -n 3 "$TEST_LOG"
  rm -f "$TEST_LOG"
fi

if [ "${SKIP_UI_TESTS:-0}" = "1" ]; then
  echo "WARNING: SKIP_UI_TESTS=1 — skipping the Playwright UI deploy gate." >&2
else
  echo "==> Running UI deploy gate (full Chromium + targeted Firefox, fresh e2e_server per suite)"
  if ! run_ui_gate; then
    echo "ERROR: UI deploy gate failed; deployment aborted before restart." >&2
    exit 1
  fi
  UI_GATE_OK=1
fi
cd "$APP_DIR"

echo "==> Restarting 8image.service"
if restart_service && health_ok && publish_frontend; then
  echo "8image is healthy on 127.0.0.1:8230 (commit $NEW_COMMIT)"
  rm -rf "$BACKUP_DIR"
  BACKUP_DIR=""
  exit 0
fi

echo "ERROR: restart, health check or frontend activation failed." >&2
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
  # A failed restart leaves the previous frontend in place. Only rebuild if
  # this checkout had no previous dist, or restoring its directory failed.
  if [ ! -s "$DIST_DIR/index.html" ]; then
    cd "$APP_DIR/frontend" || return 1
    npm ci --no-audit --no-fund || return 1
    npm run build || return 1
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
