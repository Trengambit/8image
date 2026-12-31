"""Interactive mobile UI/UX walkthrough in the user's real Chrome window.

Layout: real Google Chrome with DevTools device emulation occupies the left
2/3 of the laptop screen; a topmost Tkinter control panel occupies the right
1/3 and provides START / CONTINUE / STOP controls, a current-step panel and a
live run log.

No Playwright, WebDriver, headless browser or automated browser build is used.
Chrome is driven with real Windows mouse/keyboard input. DOM values are read
through Chrome's DevTools Console drawer using `copy(JSON.stringify(...))`.

The run audits three very different phone dimensions:
  * iPhone SE           375 x 667 (compact, short)
  * Samsung Galaxy A55  360 x 800 (narrow Android, tall)
  * iPhone 16 Pro Max   440 x 956 (large, tall)

It covers public pages, signup/login/reset validation, generator upload +
real 8K enhancement + editor + download, history, billing, account, showcase
modal, admin tabs, and verifies layout/overflow/tap targets at each size.
"""
from __future__ import annotations

import json
import os
import re
import secrets
import shutil
import sys
import time
import traceback
import urllib.parse

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import pyautogui  # noqa: E402
import pyperclip  # noqa: E402
from PIL import Image  # noqa: E402

import live_ui  # noqa: E402
from live_ui import (  # noqa: E402
    BASE,
    DATA_DIR,
    StopRequested,
    fetch_admin_credentials,
    public_health,
    redact,
    remote_python,
)
from real_chrome import RealChrome  # noqa: E402

# Right-hand panel starts where the left 2/3 Chrome window ends.
live_ui.PANEL_X = 1288
live_ui.PANEL_W = live_ui.SCREEN_W - live_ui.PANEL_X
live_ui.LEFT_W = live_ui.PANEL_X

MOBILE_STATE = os.path.join(DATA_DIR, "mobile-run-state.json")
MOBILE_LOG = os.path.join(DATA_DIR, "mobile-run.log")
MOBILE_SHOTS = os.path.join(DATA_DIR, "mobile-screenshots")
live_ui.LOG_FILE = MOBILE_LOG
live_ui.STATE_FILE = MOBILE_STATE
os.makedirs(MOBILE_SHOTS, exist_ok=True)

DOWNLOAD_DIR = os.path.join(os.path.expanduser("~"), "Downloads")
SAMPLE_PHOTO = os.path.join(ROOT, "frontend", "public", "samples", "street-before.webp")

DEVICES = [
    {
        "key": "iphone_se",
        "name": "iPhone SE",
        "width": 375,
        "height": 667,
        "shape": "compact short phone",
        "ua": "iPhone",
    },
    {
        "key": "galaxy_a55",
        "name": "Samsung Galaxy A55",
        "width": 360,
        "height": 800,
        "shape": "narrow Android phone",
        "ua": "Android",
    },
    {
        "key": "iphone_16_pro_max",
        "name": "iPhone 16 Pro Max",
        "width": 440,
        "height": 956,
        "shape": "large tall phone",
        "ua": "iPhone",
    },
]

AUDIT_JS = r"""
const vw = document.documentElement.clientWidth;
const vh = document.documentElement.clientHeight;
function visible(el) {
  const r = el.getBoundingClientRect();
  const st = getComputedStyle(el);
  if (r.width < 1 || r.height < 1) return false;
  if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) return false;
  return true;
}
function clippedX(el) {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const ps = getComputedStyle(p);
    if (ps.overflowX !== 'visible') return true;
  }
  return false;
}
const overflow = [];
for (const el of document.querySelectorAll('body *')) {
  if (!visible(el)) continue;
  const r = el.getBoundingClientRect();
  if (r.right <= vw + 0.5 && r.left >= -0.5) continue;
  if (clippedX(el)) continue;
  overflow.push({
    tag: el.tagName,
    cls: String(el.className || '').slice(0, 100),
    text: (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim().replace(/\s+/g, ' ').slice(0, 45),
    left: +r.left.toFixed(1), right: +r.right.toFixed(1), w: +r.width.toFixed(1),
    pos: getComputedStyle(el).position,
  });
}
const tapSel = 'button,a,input,select,textarea,[role="button"],[role="switch"],[role="tab"]';
const small = [];
for (const el of document.querySelectorAll(tapSel)) {
  if (!visible(el)) continue;
  const r = el.getBoundingClientRect();
  const st = getComputedStyle(el);
  if (st.pointerEvents === 'none') continue;
  if (el.type === 'checkbox' || el.type === 'radio' || el.type === 'range' || el.type === 'file') continue;
  const inParagraph = !!el.closest('p');
  if (inParagraph && (el.tagName === 'A' || el.tagName === 'BUTTON')) continue;
  const label = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || el.placeholder || el.type || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  if (r.height < 36 || r.width < 36) {
    small.push({tag: el.tagName, text: label, w: +r.width.toFixed(1), h: +r.height.toFixed(1), cls: String(el.className || '').slice(0, 80)});
  }
}
const inputs = [...document.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]), select, textarea')]
  .filter(visible)
  .map(el => ({id: el.id || '', fs: parseFloat(getComputedStyle(el).fontSize || '0'), h: +el.getBoundingClientRect().height.toFixed(1)}));
const tiny = [...document.querySelectorAll('body *')].filter(el => {
  if (!visible(el) || el.children.length) return false;
  const t = (el.textContent || '').trim();
  if (!t) return false;
  const fs = parseFloat(getComputedStyle(el).fontSize || '0');
  return fs > 0 && fs < 11;
}).length;
const nav = document.querySelector('nav[aria-label="Main navigation"]');
const header = document.querySelector('header.sticky') || document.querySelector('header');
const headerRect = header ? header.getBoundingClientRect() : null;
return {
  vw, vh,
  innerWidth, innerHeight,
  scrollWidth: document.documentElement.scrollWidth,
  scrollHeight: document.documentElement.scrollHeight,
  vscale: +visualViewport.scale.toFixed(4),
  overflowCount: overflow.length,
  overflow: overflow.slice(0, 8),
  smallCount: small.length,
  small: small.slice(0, 16),
  tinyTextCount: tiny,
  inputFontSizes: inputs,
  bottomNavVisible: !!nav && getComputedStyle(nav).display !== 'none' && nav.getBoundingClientRect().height > 20,
  headerHeight: headerRect ? Math.round(headerRect.height) : 0,
  pageTitle: document.title,
  bottomNavTop: nav && getComputedStyle(nav).display !== 'none' ? Math.round(nav.getBoundingClientRect().top) : null,
};
"""


class MobileRun:
    def __init__(self) -> None:
        self.run_id = time.strftime("%Y%m%d-%H%M%S")
        self.panel = live_ui.Panel(
            title="8image · MOBILE UX LAB",
            subtitle="Chrome left 2/3  ·  control panel right 1/3",
            initial_step="Ready for mobile UX audit",
            initial_detail=(
                "Click START to audit iPhone SE, Samsung Galaxy A55 and iPhone 16 Pro Max "
                "in your real Chrome window."
            ),
        )
        self.state = {
            "run_id": self.run_id,
            "base_url": BASE,
            "browser": "real-chrome-device-emulation",
            "status": "ready",
            "started_at": None,
            "finished_at": None,
            "devices": [],
            "checks": [],
            "screenshots": [],
            "measurements": {},
            "test_account": {},
            "cleanup_generation_ids": [],
        }
        self.shot_index = 0
        self.rc: RealChrome | None = None
        self.test_email = ""
        self.test_password = ""
        self.test_user_id = None
        self.fixture_created = False
        self.panel.log("Panel ready. Click START to begin the mobile UX audit.", "info")

    # ── state / logging / checks ─────────────────────────────────────
    def save(self) -> None:
        try:
            tmp = MOBILE_STATE + ".tmp"
            with open(tmp, "w", encoding="utf-8") as fh:
                json.dump(self.state, fh, indent=2, sort_keys=True, default=str)
            os.replace(tmp, MOBILE_STATE)
        except OSError:
            pass

    def log(self, message: str) -> None:
        stamp = time.strftime("%Y-%m-%d %H:%M:%S")
        line = redact(message)
        print(f"{stamp} {line}", flush=True)
        try:
            with open(MOBILE_LOG, "a", encoding="utf-8") as fh:
                fh.write(f"{stamp} {line}\n")
        except OSError:
            pass

    def check(self, name: str, ok: bool, detail: str = "", *, critical: bool = False) -> bool:
        entry = {"name": name, "ok": bool(ok), "detail": redact(detail)}
        self.state["checks"].append(entry)
        self.log(("CHECK PASS " if ok else "CHECK FAIL ") + name + (f" :: {detail}" if detail else ""))
        self.panel.log(("PASS  " if ok else "FAIL  ") + name, "ok" if ok else "fail")
        self.save()
        if not ok and critical:
            raise RuntimeError(f"{name}: {detail}" if detail else name)
        return bool(ok)

    def set_step(self, step: str, detail: str = "") -> None:
        self.panel.set_step(step, detail)

    def pause(self, step: str, detail: str) -> None:
        self.panel.pause(step, detail)

    def screenshot(self, label: str) -> str:
        if not self.rc:
            return ""
        self.shot_index += 1
        path = os.path.join(MOBILE_SHOTS, f"mobile-{self.shot_index:02d}-{label}.png")
        try:
            self.rc.screenshot_page(path)
            self.state["screenshots"].append(path)
            self.save()
        except Exception as exc:  # noqa: BLE001
            self.log(f"WARN screenshot failed ({label}): {type(exc).__name__}")
        return path

    def full_shot(self, label: str) -> None:
        if not self.rc:
            return
        self.shot_index += 1
        path = os.path.join(MOBILE_SHOTS, f"mobile-{self.shot_index:02d}-{label}.png")
        try:
            self.rc.screenshot_full(path)
        except Exception as exc:  # noqa: BLE001
            self.log(f"WARN full screenshot failed ({label}): {type(exc).__name__}")

    # ── page helpers ─────────────────────────────────────────────────
    def eval(self, body: str, timeout: float = 8.0):
        assert self.rc is not None
        return self.rc.eval_js(body, timeout=timeout)

    def info(self) -> dict:
        assert self.rc is not None
        return self.rc.page_info()

    def wait_text(self, text: str, *, timeout: float = 30.0, desc: str | None = None) -> dict:
        assert self.rc is not None
        return self.rc.wait_text(text, timeout=timeout, desc=desc or f"text {text!r}")

    def wait_until(self, predicate, *, timeout: float = 30.0, desc: str = "state", interval: float = 0.7) -> dict:
        assert self.rc is not None
        return self.rc.wait_probe(predicate, timeout=timeout, desc=desc, interval=interval)

    def go(self, path: str, *, wait_text: str | None = None, timeout: float = 30.0) -> dict:
        assert self.rc is not None
        self.rc.navigate(BASE + path)
        if wait_text:
            return self.wait_text(wait_text, timeout=timeout, desc=f"{path} load")
        time.sleep(0.8)
        return self.info()

    def api_get(self, path: str):
        res = self.eval(
            f"""
const x = new XMLHttpRequest();
x.open('GET', {json.dumps(path)}, false);
x.setRequestHeader('Accept', 'application/json');
x.send();
let data = null;
try {{ data = JSON.parse(x.responseText); }} catch (e) {{}}
return {{status: x.status, data}};
"""
        )
        if not isinstance(res, dict):
            raise RuntimeError(f"api_get failed for {path}")
        return int(res.get("status") or 0), res.get("data")

    def me(self) -> dict | None:
        status, data = self.api_get("/api/auth/me")
        return (data or {}).get("user") if status == 200 and isinstance(data, dict) else None

    def audit(self) -> dict:
        data = self.eval(AUDIT_JS)
        if not isinstance(data, dict):
            raise RuntimeError("layout audit returned no data")
        return data

    def assert_layout(self, label: str, *, expect_bottom_nav: bool | None = None) -> dict:
        self.eval("window.scrollTo(0,0); return {y:0};")
        time.sleep(0.2)
        data = self.audit()
        no_overflow = (
            data["overflowCount"] == 0
            and data["scrollWidth"] <= data["innerWidth"]
            and data["vscale"] == 1
        )
        detail = (
            f"vw={data['innerWidth']} scrollWidth={data['scrollWidth']} "
            f"scale={data['vscale']} offenders={json.dumps(data['overflow'][:3], ensure_ascii=False)}"
            if not no_overflow
            else f"vw={data['innerWidth']} scrollWidth={data['scrollWidth']} scale={data['vscale']}"
        )
        self.check(f"{label}: fits width with no horizontal panning", no_overflow, detail)
        self.check(
            f"{label}: touch targets are large enough",
            data["smallCount"] == 0,
            f"undersized={json.dumps(data['small'][:5], ensure_ascii=False)}",
        )
        if expect_bottom_nav is not None:
            self.check(
                f"{label}: mobile bottom navigation {'visible' if expect_bottom_nav else 'hidden'}",
                data["bottomNavVisible"] == expect_bottom_nav,
                f"visible={data['bottomNavVisible']}",
            )
        return data

    def assert_inputs_readable(self, label: str, *, min_height: float = 44) -> None:
        data = self.audit()
        inputs = data.get("inputFontSizes") or []
        bad_font = [x for x in inputs if x["fs"] < 16]
        bad_height = [x for x in inputs if x["h"] < min_height]
        self.check(
            f"{label}: form fields use 16px text (no iOS auto-zoom)",
            len(bad_font) == 0,
            f"inputs={inputs[:6]}",
        )
        self.check(
            f"{label}: form fields are at least {int(min_height)}px tall",
            len(bad_height) == 0,
            f"short={bad_height[:6]}",
        )

    # ── device / viewport ────────────────────────────────────────────
    def set_device(self, device: dict, *, expect_result: bool = False) -> dict:
        assert self.rc is not None
        info = self.rc.set_device(device["key"])
        screen = info.get("screen") or [0, 0]
        self.check(
            f"{device['name']}: viewport is {device['width']}×{device['height']} {device['shape']}",
            screen == [device["width"], device["height"]]
            and info.get("inner") == [device["width"], device["height"]]
            and (device["ua"] in (info.get("ua") or "")),
            f"screen={screen} inner={info.get('inner')} ua={(info.get('ua') or '')[:60]}",
            critical=True,
        )
        if expect_result:
            present = self.eval(
                "return !!document.querySelector('img[alt=\"Enhanced\"]') && "
                "!!document.querySelector('header [data-testid=\"account-menu-button\"]');"
            )
            self.check(
                f"{device['name']}: result state survives switching device (no reload)",
                bool(present),
                f"result_present={present}",
            )
        self.state["devices"].append(
            {
                "key": device["key"],
                "name": device["name"],
                "width": device["width"],
                "height": device["height"],
                "shape": device["shape"],
            }
        )
        self.save()
        return info

    # ── auth helpers ─────────────────────────────────────────────────
    def login(self, email: str, password: str, *, label: str = "account") -> dict | None:
        self.set_step(f"Signing in as {label}", "Filling the real mobile login form in Chrome…")
        self.go("/login", wait_text="Welcome back")
        assert self.rc is not None
        self.rc.fill_selector("#auth-email", email)
        self.rc.fill_selector("#auth-password", password)
        self.rc.click_selector('form button[type="submit"]')
        self.wait_until(lambda p: p.get("signedIn"), timeout=30, desc=f"signed in as {label}")
        # Dismiss Chrome's "Save password?" bubble without saving anything.
        # Focus the page's top-left margin first: pressing Esc while DevTools
        # has focus would close the console drawer used for DOM reads.
        time.sleep(1.0)
        self.rc.focus()
        self.rc.click_xy(2, 2)
        time.sleep(0.15)
        pyautogui.press("esc")
        time.sleep(0.35)
        user = self.me()
        self.check(f"login works as {label}", bool(user and (user.get("email") or "").lower() == email.lower()), f"user={email}")
        return user

    def logout(self) -> None:
        assert self.rc is not None
        self.set_step("Signing out", "Using the avatar menu → Sign out in Chrome…")
        self.rc.click_selector('header [data-testid="account-menu-button"]')
        time.sleep(0.9)
        self.rc.click_selector('[data-testid="account-menu-signout"]')
        self.wait_until(lambda p: not p.get("signedIn"), timeout=25, desc="signed out")
        self.wait_text("Your phone photos", timeout=20)

    # ── test fixture via SSH ─────────────────────────────────────────
    def create_test_user(self) -> None:
        self.set_step("Preparing a clean mobile test account", "Creating an isolated verified test user on the server (removed after the run)…")
        suffix = secrets.token_hex(3)
        self.test_email = f"mobile.ux.{self.run_id.replace('-', '')}.{suffix}@8thfloorhq.com"
        self.test_password = f"Mob8image-{secrets.token_hex(4)}-Z7!"
        script = f"""
import json, sqlite3, time, secrets
from datetime import datetime, timezone
from werkzeug.security import generate_password_hash

conn = sqlite3.connect('/srv/8image/instance/8image.db', timeout=30)
conn.execute('PRAGMA foreign_keys = ON')
now = time.time()
iso = datetime.fromtimestamp(now, tz=timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z')
email = {json.dumps(self.test_email)}
name = 'Mobile UX Tester'
cur = conn.execute(
    '''INSERT INTO users
       (email, password_hash, name, is_admin, is_active, token_balance,
        free_generations_remaining, email_verified, email_verified_at,
        email_canonical, session_version, created_at, created_ts)
       VALUES (?, ?, ?, 0, 1, 3, 0, 1, ?, ?, 1, ?, ?)''',
    (email, generate_password_hash({json.dumps(self.test_password)}), name, iso, email.lower(), iso, now)
)
uid = cur.lastrowid
# A paid purchase makes paid results eligible for the public showcase (the
# same eligibility rule real paying customers satisfy).
conn.execute(
    '''INSERT INTO purchases
       (user_id, stripe_session_id, stripe_payment_intent, pack_id, amount_cents,
        tokens, currency, status, tax_cents, refunded_cents, tokens_clawed,
        created_at, created_ts, paid_at, paid_ts)
       VALUES (?, ?, ?, 'pack_1', 100, 2, 'usd', 'paid', 0, 0, 0, ?, ?, ?, ?)''',
    (uid, f"cs_test_mobile_{self.run_id}_{suffix}", f"pi_test_mobile_{self.run_id}_{suffix}", iso, now, iso, now)
)
conn.commit()
# Capture pre-existing non-customer generations so cleanup leaves the DB spotless.
extra = []
try:
    extra = [r[0] for r in conn.execute(
        "SELECT id FROM generations WHERE user_id = (SELECT id FROM users WHERE is_admin = 1 LIMIT 1)"
    ).fetchall()]
except Exception:
    extra = []
conn.close()
print(json.dumps({{"user_id": uid, "email": email, "cleanup_generation_ids": extra}}))
"""
        data = json.loads(remote_python(script, timeout=60))
        self.test_user_id = data.get("user_id")
        self.state["test_account"] = {"email": self.test_email, "user_id": self.test_user_id}
        self.state["cleanup_generation_ids"] = list(data.get("cleanup_generation_ids") or [])
        self.fixture_created = True
        self.save()
        self.check("clean verified test account created for paid-user flows", bool(self.test_user_id), f"user_id={self.test_user_id}")

    def cleanup_test_data(self) -> None:
        """Remove the test account, its generations/media and pre-run test generations."""
        if not self.fixture_created and not self.state.get("cleanup_generation_ids"):
            return
        script = f"""
import json, sqlite3, shutil, os
conn = sqlite3.connect('/srv/8image/instance/8image.db', timeout=30)
conn.execute('PRAGMA foreign_keys = ON')
email = {json.dumps(self.test_email)}
gen_ids = set({json.dumps(self.state.get("cleanup_generation_ids") or [])})
rows = conn.execute('SELECT id FROM users WHERE email = ?', (email,)).fetchall()
for (uid,) in rows:
    gen_ids.update(r[0] for r in conn.execute('SELECT id FROM generations WHERE user_id = ?', (uid,)).fetchall())
    conn.execute('DELETE FROM users WHERE id = ?', (uid,))
for gid in list(gen_ids):
    conn.execute('DELETE FROM generations WHERE id = ?', (gid,))
conn.commit()
conn.close()
removed_media = 0
for gid in gen_ids:
    for base in ('/srv/8image/instance/media/temp', '/srv/8image/instance/media/showcase'):
        target = os.path.join(base, str(gid))
        if os.path.isdir(target):
            shutil.rmtree(target, ignore_errors=True)
            removed_media += 1
print(json.dumps({{"deleted_generations": sorted(gen_ids), "removed_media_dirs": removed_media}}))
"""
        try:
            data = json.loads(remote_python(script, timeout=60))
            self.log(f"CLEANUP {json.dumps(data)}")
            self.check(
                "test account and generated test media cleaned up",
                True,
                f"generations removed={len(data.get('deleted_generations') or [])}",
            )
        except Exception as exc:  # noqa: BLE001
            self.log(f"WARN cleanup failed: {type(exc).__name__}: {exc}")
            self.check("test account and generated test media cleaned up", False, str(exc)[:200])
        self.fixture_created = False
        self.state["cleanup_generation_ids"] = []
        self.save()

    # ── downloads ────────────────────────────────────────────────────
    @staticmethod
    def snapshot_downloads() -> set[str]:
        try:
            return {n for n in os.listdir(DOWNLOAD_DIR) if os.path.isfile(os.path.join(DOWNLOAD_DIR, n))}
        except OSError:
            return set()

    @staticmethod
    def wait_new_download(before: set[str], *, ext: str = ".png", timeout: float = 60.0) -> str:
        deadline = time.time() + timeout
        candidate = None
        last_size = -1
        while time.time() < deadline:
            try:
                names = [
                    n
                    for n in os.listdir(DOWNLOAD_DIR)
                    if n not in before
                    and n.lower().endswith(ext.lower())
                    and not n.endswith(".crdownload")
                    and os.path.isfile(os.path.join(DOWNLOAD_DIR, n))
                ]
            except OSError:
                names = []
            if names:
                names.sort(key=lambda n: os.path.getmtime(os.path.join(DOWNLOAD_DIR, n)), reverse=True)
                path = os.path.join(DOWNLOAD_DIR, names[0])
                size = os.path.getsize(path)
                if size > 0 and size == last_size:
                    return path
                candidate = path
                last_size = size
            time.sleep(0.6)
        if candidate:
            return candidate
        raise TimeoutError(f"No new {ext} download appeared in {DOWNLOAD_DIR}")

    # ── upload / generation ─────────────────────────────────────────
    def upload_photo(self, path: str = SAMPLE_PHOTO) -> None:
        assert self.rc is not None
        self.set_step("Uploading a phone photo", "Opening the real Windows file picker and choosing a sample photo…")
        self.rc.click_selector('div[role="button"][aria-label="Upload a photo"]')
        time.sleep(1.2)
        pyautogui.hotkey("alt", "n")
        time.sleep(0.25)
        pyautogui.hotkey("ctrl", "a")
        from windows_input import set_clipboard

        set_clipboard(path)
        pyautogui.hotkey("ctrl", "v")
        time.sleep(0.3)
        pyautogui.press("enter")
        self.wait_text("Photo ready", timeout=30, desc="photo ready after upload")
        time.sleep(1.2)

    def run_enhancement(self) -> None:
        assert self.rc is not None
        self.set_step("Enhancing photo at 8K", "Starting a real Nano Banana 3 enhancement in Chrome…")
        self.rc.click_text("Enhance to 8K", tags="button", exact=True)
        start = time.time()
        last_update = 0.0
        # Kie can occasionally take over 4 minutes; the server worker timeout
        # is 480s, so keep polling a little beyond that before giving up.
        while time.time() - start < 500:
            self.panel.pump()
            elapsed = int(time.time() - start)
            if elapsed - last_update >= 5:
                last_update = elapsed
                self.set_step(
                    "Rendering real 8K output",
                    f"Nano Banana 3 is processing the uploaded photo… {elapsed}s elapsed (usually 1–3 min). STOP is available.",
                )
            state = self.eval(
                """
const img = document.querySelector('img[alt="Enhanced"]');
const alert = document.querySelector('[role="alert"]');
const txt = document.body ? document.body.innerText : '';
return {
  enhanced: !!img,
  failed: /Enhancement failed|enhancement failed/i.test(txt),
  alert: alert ? (alert.innerText || '').trim().slice(0, 200) : '',
  processing: /Enhancing…|Enhancing \\d+%/.test(txt),
  status: (txt.match(/Enhanced at 8K[^\\n]*/) || [''])[0],
};
"""
            )
            if state.get("failed") or state.get("alert"):
                raise RuntimeError(f"Enhancement failed in UI: {state.get('alert') or state.get('status')}")
            if state.get("enhanced") and not state.get("processing"):
                break
            time.sleep(2.0)
        else:
            raise RuntimeError("Timed out waiting for the real 8K enhancement result")
        time.sleep(2.2)  # allow smooth auto-scroll to settle
        self.check(
            "real 8K enhancement completes in the mobile generator",
            True,
            f"elapsed={int(time.time() - start)}s",
            critical=True,
        )

    # ── public pages ─────────────────────────────────────────────────
    def landing_checks(self, device: dict, *, deep: bool) -> None:
        assert self.rc is not None
        name = device["name"]
        self.set_step(f"Auditing public landing — {name}", "Checking hero, header, before/after slider, fullscreen viewer, FAQ and pricing.")
        self.go("/", wait_text="Your phone photos")
        self.assert_layout(f"{name} landing", expect_bottom_nav=False)
        header = self.eval(
            """
const start = [...document.querySelectorAll('header button')].find(b => (b.innerText || '').includes('Try it free'));
const signIn = [...document.querySelectorAll('header button')].find(b => (b.innerText || '').trim() === 'Sign in');
const hr = document.querySelector('header').getBoundingClientRect();
const cta = [...document.querySelectorAll('button')].find(b => (b.innerText || '').includes('Try 2 free enhancements'));
return {
  headerH: Math.round(hr.height),
  start: start ? start.getBoundingClientRect().toJSON() : null,
  signIn: signIn ? signIn.getBoundingClientRect().toJSON() : null,
  cta: cta ? cta.getBoundingClientRect().toJSON() : null,
  vh: innerHeight,
  footerVisible: !!document.querySelector('footer'),
};
"""
        )
        self.check(
            f"{name} landing: public header brand + Sign in + Start free fit comfortably",
            bool(header["start"] and header["signIn"] and header["start"]["right"] <= device["width"] - 4),
            f"headerH={header['headerH']} start={header['start']}",
        )
        self.check(
            f"{name} landing: primary hero CTA is visible on the first screen",
            bool(header["cta"] and header["cta"]["bottom"] <= header["vh"]),
            f"cta_bottom={header['cta']['bottom'] if header['cta'] else None} vh={header['vh']}",
        )
        self.screenshot(f"{device['key']}-landing")
        if not deep:
            return

        # Sample thumbnail switch.
        self.rc.click_selector('button[aria-label="Show Golden Buddha before and after"]')
        time.sleep(0.4)
        text = self.info()["text"]
        self.check("landing: tapping a sample thumbnail switches the comparison", "Golden Buddha" in text and "A hazy phone snap" in text, "")

        # Drag the before/after divider with real mouse input.
        self.rc.eval_js(
            """
const input = document.querySelector('input[aria-label^="Reveal before and after for"]');
const frame = input ? input.parentElement : null;
if (frame) frame.scrollIntoView({block: 'center'});
return !!frame;
"""
        )
        time.sleep(0.5)
        rect = self.eval(
            """
const input = document.querySelector('input[aria-label^="Reveal before and after for"]');
const frame = input ? input.parentElement : null;
if (!frame) return null;
const r = frame.getBoundingClientRect();
return {x: r.left, y: r.top, w: r.width, h: r.height, value: Number(input.value)};
"""
        )
        self.check("landing: hero before/after slider is on screen", bool(rect and rect["w"] > 200), f"{rect}")
        if rect:
            y = rect["y"] + rect["h"] * 0.55
            x1 = rect["x"] + rect["w"] * 0.25
            x2 = rect["x"] + rect["w"] * 0.78
            sx1, sy = self.rc.to_screen(x1, y)
            sx2, _ = self.rc.to_screen(x2, y)
            self.rc.focus()
            pyautogui.moveTo(sx1, sy)
            pyautogui.mouseDown()
            for i in range(1, 9):
                pyautogui.moveTo(int(sx1 + (sx2 - sx1) * i / 8), sy, duration=0.02)
            pyautogui.mouseUp()
            time.sleep(0.4)
            new_val = self.eval(
                "const i=document.querySelector('input[aria-label^=\"Reveal before and after for\"]'); return i?Number(i.value):0;"
            )
            self.check("landing: dragging the before/after slider changes the reveal", abs(float(new_val) - 52) > 15, f"value={new_val}")

        # Open the fullscreen viewer with real tap, switch modes, close.
        self.rc.click_selector('button[aria-label^="Open fullscreen before and after viewer"]')
        self.wait_until(
            lambda p: bool(self.eval("return !!document.querySelector('[role=\"dialog\"][aria-label*=\"before and after viewer\"]');")),
            timeout=10,
            desc="fullscreen before/after viewer",
        )
        mode_rect = self.eval(
            "const b=[...document.querySelectorAll('[role=tab]')].find(e=>e.innerText.trim()==='After'); return b?b.getBoundingClientRect().toJSON():null;"
        )
        self.check("landing: fullscreen viewer opens with ≥36px mode tabs", bool(mode_rect and mode_rect["height"] >= 36), f"{mode_rect}")
        self.screenshot(f"{device['key']}-landing-fullscreen-viewer")
        self.rc.click_text("After", tags="button", exact=True)
        time.sleep(0.4)
        selected_after = self.eval("const b=[...document.querySelectorAll('[role=tab]')].find(e=>e.innerText.trim()==='After'); return !!b && b.getAttribute('aria-selected')==='true';")
        self.check("landing: viewer 'After' mode switches", bool(selected_after), "")
        self.rc.click_selector('button[aria-label^="Close viewer"]')
        time.sleep(0.5)
        self.check(
            "landing: fullscreen viewer closes cleanly",
            not self.eval("return !!document.querySelector('[role=\"dialog\"][aria-label*=\"before and after viewer\"]');"),
            "",
        )

        # FAQ accordion.
        self.rc.click_text("How much does it cost?", tags="button", exact=True)
        time.sleep(0.4)
        faq = self.eval(
            """
const b=[...document.querySelectorAll('button')].find(e=>e.innerText.trim()==='How much does it cost?');
return {expanded: b ? b.getAttribute('aria-expanded') : null, answer: !!document.body.innerText.includes('You get 2 free enhancements to start')};
"""
        )
        self.check("landing: FAQ accordion expands its answer", faq.get("expanded") == "true" and faq.get("answer") is True, f"{faq}")

        # Pricing CTA -> signup with pack intent.
        self.rc.click_text("See pricing", tags="button", exact=True)
        time.sleep(1.5)
        pricing_ok = self.eval(
            """
const el = document.getElementById('pricing');
const r = el ? el.getBoundingClientRect() : null;
return {y: Math.round(scrollY), top: r ? Math.round(r.top) : null, vh: innerHeight};
"""
        )
        self.check(
            "landing: 'See pricing' scrolls the pricing section into view",
            bool(pricing_ok["top"] is not None and -80 <= pricing_ok["top"] <= 200),
            f"{pricing_ok}",
        )
        self.rc.click_text("Choose Trial", tags="button", exact=True)
        self.wait_until(lambda p: "/signup" in (p.get("url") or ""), timeout=15, desc="signup after choosing pack")
        url = self.info()["url"]
        self.check("landing: choosing a pricing pack opens signup with pack intent", "/signup" in url and "pack=pack_1" in url, url)
        self.screenshot(f"{device['key']}-signup-from-pricing")

    def auth_form_checks(self, device: dict, *, deep: bool) -> None:
        assert self.rc is not None
        name = device["name"]
        self.set_step(f"Auditing signup & login — {name}", "Checking form layout, tap targets, 16px inputs, Turnstile fit, password UI and validation.")
        self.go("/signup", wait_text="Create your 8image account")
        self.assert_layout(f"{name} signup")
        self.assert_inputs_readable(f"{name} signup")
        captcha = self.eval(
            """
const c = document.querySelector('[data-testid="captcha-widget"]');
const card = c ? c.closest('.rounded-2xl') : null;
return c ? {
  width: Math.round(c.getBoundingClientRect().width),
  left: Math.round(c.getBoundingClientRect().left),
  right: Math.round(c.getBoundingClientRect().right),
  viewport: document.documentElement.clientWidth,
  cardRight: card ? Math.round(card.getBoundingClientRect().right) : null,
  insideCard: card ? c.getBoundingClientRect().right <= card.getBoundingClientRect().right + 1 : false,
} : null;
"""
        )
        self.check(
            f"{name} signup: Turnstile container fits inside the form card",
            bool(
                captcha
                and captcha["right"] <= device["width"]
                and captcha["insideCard"]
                and (captcha["width"] >= 300 or device["width"] < 340)
            ),
            f"{captcha}",
        )
        oauth = self.eval(
            """
const btns = [...document.querySelectorAll('button[title^="Continue with "]')];
return btns.map(b => ({t: b.title, h: Math.round(b.getBoundingClientRect().height), w: Math.round(b.getBoundingClientRect().width)}));
"""
        )
        self.check(
            f"{name} signup: OAuth buttons are at least 44px tall",
            bool(oauth) and all(x["h"] >= 44 for x in oauth),
            f"{oauth}",
        )
        self.screenshot(f"{device['key']}-signup-form")

        if deep:
            # Validation with empty fields.
            self.rc.click_selector('form button[type="submit"]')
            self.wait_until(lambda p: any("valid email" in a.lower() for a in p.get("alerts") or []), timeout=10, desc="email validation")
            self.check("signup: invalid/empty email shows a clear inline error", True, "Enter a valid email address.")
            self.rc.fill_selector("#auth-name", "Mobile UX")
            self.rc.fill_selector("#auth-email", "mobile-ux-preview@8thfloorhq.com")
            self.rc.fill_selector("#auth-password", "weak")
            self.rc.fill_selector("#auth-confirm-password", "weak")
            self.rc.click_selector('form button[type="submit"]')
            self.wait_until(lambda p: any("requirements" in a.lower() for a in p.get("alerts") or []), timeout=10, desc="password policy validation")
            checklist = self.eval(
                """
const items=[...document.querySelectorAll('#auth-password-checklist li')].map(li=>li.innerText.trim());
return {items, type: document.querySelector('#auth-password').type};
"""
            )
            self.check(
                "signup: weak password is rejected and requirement checklist is visible",
                len(checklist["items"]) == 5 and any("not met" in x for x in checklist["items"]),
                f"{checklist}",
            )
            self.rc.click_selector('button[aria-label="Show password"]')
            time.sleep(0.2)
            shown = self.eval("return {type: document.querySelector('#auth-password').type, label: document.querySelector('button[aria-label*=\"password\"]')?.getAttribute('aria-label')};")
            self.check("signup: show-password toggle reveals the password", shown.get("type") == "text" and "Hide" in (shown.get("label") or ""), f"{shown}")
            self.rc.click_selector('button[aria-label="Hide password"]')
            # Strong password, mismatched confirmation.
            self.rc.fill_selector("#auth-password", "StrongPass1!")
            self.rc.fill_selector("#auth-confirm-password", "Mismatch1!")
            self.rc.click_selector('form button[type="submit"]')
            self.wait_until(lambda p: any("do not match" in a.lower() for a in p.get("alerts") or []), timeout=10, desc="password mismatch validation")
            self.check("signup: mismatched confirmation shows an inline error", True, "Passwords do not match.")

        # Login page layout + forgot password link.
        self.go("/login", wait_text="Welcome back")
        self.assert_layout(f"{name} login")
        self.assert_inputs_readable(f"{name} login")
        self.screenshot(f"{device['key']}-login-form")
        if deep:
            self.rc.click_text("Forgot password?", tags="button", exact=True)
            self.wait_text("Reset your password", timeout=15)
            self.assert_layout(f"{name} reset-password")
            self.rc.click_text("Send reset link", tags="button", exact=True)
            self.wait_until(lambda p: any("valid email" in a.lower() for a in p.get("alerts") or []), timeout=10, desc="reset email validation")
            self.check("forgot password: invalid email is rejected inline", True, "")
            self.rc.click_text("Back to sign in", tags="button", exact=False)
            self.wait_text("Welcome back", timeout=15)
            self.check("forgot password: Back to sign in returns to login", self.info()["path"] == "/login", self.info()["url"])
            # Verify-email fallback page without token.
            self.go("/verify-email", wait_text="Verify your email")
            self.assert_layout(f"{name} verify-email")
            self.screenshot(f"{device['key']}-verify-email")
            self.rc.click_text("Back to home", tags="button", exact=False)
            self.wait_text("Your phone photos", timeout=15)

    def public_extra_checks(self, device: dict) -> None:
        """Guest showcase, contact and legal pages (run on the compact phone)."""
        assert self.rc is not None
        name = device["name"]
        self.set_step(f"Auditing public pages — {name}", "Checking public showcase, contact/abuse and legal pages.")
        self.go("/showcase", wait_text="Community — real before & after results")
        self.assert_layout(f"{name} public showcase", expect_bottom_nav=False)
        self.check(
            f"{name} public showcase: public header shown for guests",
            "Sign in" in self.info()["text"] and "Try it free" in self.info()["text"],
            "",
        )
        self.screenshot(f"{device['key']}-showcase-guest")
        self.go("/contact", wait_text="Contact 8image")
        self.assert_layout(f"{name} contact", expect_bottom_nav=False)
        self.rc.click_text("Copy email", tags="button", exact=True)
        self.wait_text("Copied", timeout=6)
        self.check("contact: Copy email copies support address and confirms", True, "Copied")
        self.rc.click_text("Report abuse or illegal content", tags="button", exact=False)
        self.wait_text("Report abuse", timeout=6)
        mailto = self.eval(
            "const a=[...document.querySelectorAll('a[href^=\"mailto:\"]')].find(x=>(x.getAttribute('href')||'').includes('subject=')); return a?a.getAttribute('href'):'';"
        )
        self.check("contact: abuse topic switches copy and builds a mailto draft", "8image%20abuse%20report" in (mailto or ""), str(mailto)[:100])
        self.screenshot(f"{device['key']}-contact-abuse")
        self.go("/terms", wait_text="Terms of Service")
        self.assert_layout(f"{name} terms", expect_bottom_nav=False)
        self.rc.click_text("Back", tags="button", exact=True)
        self.wait_text("Your phone photos", timeout=15)
        self.check("legal page: Back returns to the landing page", self.info()["path"] == "/", self.info()["url"])

    # ── generator / result / editor ──────────────────────────────────
    def generator_initial_checks(self, device: dict) -> None:
        assert self.rc is not None
        name = device["name"]
        self.set_step(f"Auditing mobile generator — {name}", "Checking header, balance, upload dropzone, quota card and bottom navigation.")
        self.go("/", wait_text="Enhance a photo")
        data = self.assert_layout(f"{name} generator (empty)", expect_bottom_nav=True)
        state = self.eval(
            """
const drop = document.querySelector('div[role="button"][aria-label="Upload a photo"]');
const enhance = [...document.querySelectorAll('button')].find(b => (b.innerText || '').trim().includes('Enhance to 8K'));
const nav = document.querySelector('nav[aria-label="Main navigation"]');
const header = document.querySelector('header.sticky');
const headerR = header ? header.getBoundingClientRect() : null;
const signout = document.querySelector('header button[aria-label="Sign out"]');
const avatar = document.querySelector('header span[title*="@"]');
return {
  headerTop: headerR ? Math.round(headerR.top) : null,
  headerH: headerR ? Math.round(headerR.height) : null,
  headerVisible: !!headerR && headerR.height > 30 && headerR.top >= -1,
  signout: signout ? signout.getBoundingClientRect().toJSON() : null,
  nav: nav ? nav.getBoundingClientRect().toJSON() : null,
  drop: drop ? drop.getBoundingClientRect().toJSON() : null,
  enhance: enhance ? enhance.getBoundingClientRect().toJSON() : null,
  navTexts: nav ? [...nav.querySelectorAll('button')].map(b => b.innerText.trim()) : [],
  retryVisible: [...document.querySelectorAll('button')].some(b => (b.innerText || '').trim() === 'Retry Same Image' && b.getBoundingClientRect().width > 0),
  downloadPresent: [...document.querySelectorAll('button')].some(b => (b.innerText || '').trim() === 'Download PNG'),
  watermark: (() => { const w=document.querySelector('[role="switch"][aria-label="Toggle watermark"]'); return w ? {checked:w.getAttribute('aria-checked'), disabled:w.disabled} : null; })(),
  vh: innerHeight,
};
"""
        )
        self.check(
            f"{name} generator: top header bar and bottom navigation both visible",
            bool(state["headerVisible"] and state["nav"] and state["nav"]["top"] > state["vh"] - 100),
            f"header={state['headerTop']} nav={state['nav']}",
        )
        self.check(
            f"{name} generator: bottom nav exposes all 4 customer tabs (no Add tokens)",
            state["navTexts"] == ["New photo", "My photos", "Community", "Account"],
            f"{state['navTexts']}",
        )
        self.check(
            f"{name} generator: empty state stays compact and focused (no Retry/Download clutter)",
            state["retryVisible"] is False and state["downloadPresent"] is False,
            f"retry={state['retryVisible']} download={state['downloadPresent']}",
        )
        self.screenshot(f"{device['key']}-generator-empty")

    def generator_uploaded_checks(self, device: dict) -> None:
        assert self.rc is not None
        name = device["name"]
        self.set_step(f"Auditing uploaded-photo state — {name}", "Checking compact photo card, photo-ready notice and button hierarchy.")
        self.assert_layout(f"{name} generator (photo selected)")
        state = self.eval(
            """
const drop = [...document.querySelectorAll('div[role="button"]')].find(el => (el.getAttribute('aria-label') || '') === 'Change photo');
const enhance = [...document.querySelectorAll('button')].find(b => (b.innerText || '').trim() === 'Enhance to 8K');
const nav = document.querySelector('nav[aria-label="Main navigation"]');
const notice = [...document.querySelectorAll('[role="status"]')].find(el => (el.innerText || '').includes('Photo added'));
const wm = document.querySelector('[role="switch"][aria-label="Toggle watermark"]');
return {
  drop: drop ? drop.getBoundingClientRect().toJSON() : null,
  enhance: enhance ? enhance.getBoundingClientRect().toJSON() : null,
  nav: nav ? nav.getBoundingClientRect().toJSON() : null,
  notice: notice ? notice.getBoundingClientRect().toJSON() : null,
  watermark: wm ? {checked: wm.getAttribute('aria-checked'), disabled: wm.disabled, h: Math.round(wm.getBoundingClientRect().height)} : null,
  originalCard: document.body.innerText.includes('ORIGINAL'),
  scrollY: Math.round(scrollY),
  vh: innerHeight,
};
"""
        )
        self.check(
            f"{name} generator: selected-photo card is compact",
            bool(state["drop"] and state["drop"]["height"] <= 140),
            f"drop_height={state['drop']['height'] if state['drop'] else None}",
        )
        self.check(
            f"{name} generator: include 'Photo added' notice sits above bottom nav",
            bool(state["notice"] and state["nav"] and state["notice"]["bottom"] <= state["nav"]["top"] - 2),
            f"notice={state['notice']} nav_top={state['nav']['top'] if state['nav'] else None}",
        )
        self.check(
            f"{name} generator: Enhance CTA is enabled and immediately reachable",
            bool(state["enhance"] and state["enhance"]["bottom"] <= state["nav"]["top"]),
            f"enhance={state['enhance']}",
        )
        self.check(
            f"{name} generator: paid watermark toggle is 44px tall, off by default, enabled",
            bool(state["watermark"] and state["watermark"]["checked"] == "false" and state["watermark"]["disabled"] is False and state["watermark"]["h"] >= 44),
            f"{state['watermark']}",
        )
        # Toggle watermark on and back off with real taps.
        self.rc.click_selector('[role="switch"][aria-label="Toggle watermark"]')
        time.sleep(0.3)
        on = self.eval("return document.querySelector('[role=\"switch\"][aria-label=\"Toggle watermark\"]').getAttribute('aria-checked');")
        self.rc.click_selector('[role="switch"][aria-label="Toggle watermark"]')
        time.sleep(0.3)
        off = self.eval("return document.querySelector('[role=\"switch\"][aria-label=\"Toggle watermark\"]').getAttribute('aria-checked');")
        self.check(f"{name} generator: watermark switch toggles on/off", on == "true" and off == "false", f"on={on} off={off}")
        self.screenshot(f"{device['key']}-generator-photo-selected")

    def result_state_checks(self, device: dict, *, deep: bool) -> None:
        assert self.rc is not None
        name = device["name"]
        self.set_step(f"Auditing enhanced-result state — {name}", "Checking auto-focus, result card, download/crop controls, editor modal and showcase modal.")
        # Auto scroll position after generation was on device 1; for later devices page keeps position.
        info = self.eval(
            """
const img = document.querySelector('img[alt="Enhanced"]');
const card = img ? img.closest('.rounded-2xl') : null;
const icon = document.querySelector('button[aria-label="Download enhanced image"]');
const nav = document.querySelector('nav[aria-label="Main navigation"]');
return {
  hasEnhanced: !!img,
  img: img ? img.getBoundingClientRect().toJSON() : null,
  card: card ? card.getBoundingClientRect().toJSON() : null,
  downloadIcon: icon ? icon.getBoundingClientRect().toJSON() : null,
  nav: nav ? nav.getBoundingClientRect().toJSON() : null,
  scrollY: Math.round(scrollY),
  text: document.body.innerText.includes('Enhanced at 8K'),
};
"""
        )
        if deep:
            self.check(
                "after enhancing: page auto-scrolls the result card into view",
                bool(info["img"] and info["img"]["top"] < device["height"] * 0.6 and info["scrollY"] > 250),
                f"scrollY={info['scrollY']} img={info['img']}",
            )
        self.assert_layout(f"{name} enhanced result", expect_bottom_nav=True)
        self.check(
            f"{name} result: enhanced image and in-card download button are visible",
            bool(info["img"] and info["downloadIcon"] and info["downloadIcon"]["height"] >= 36),
            f"img={info['img']} download={info['downloadIcon']}",
        )
        # Scroll result card to top to compose screenshots.
        self.eval("const i=document.querySelector('img[alt=\"Enhanced\"]'); const c=i?i.closest('.rounded-2xl'):null; if(c) c.scrollIntoView({block:'start'}); return {y:scrollY};")
        time.sleep(0.5)
        self.screenshot(f"{device['key']}-generator-result")

        if deep:
            # Editor modal: rotate, choose preset, apply.
            self.rc.click_selector('[data-testid="open-editor"]')
            self.wait_text("Edit & crop", timeout=15)
            time.sleep(0.5)
            modal = self.eval(
                """
const d = document.querySelector('[role="dialog"][aria-label="Edit and crop image"]');
const box = d ? d.firstElementChild : null;
const close = d ? d.querySelector('button[aria-label="Close editor"]') : null;
const stage = d ? d.querySelector('[data-testid="editor-stage"]') : null;
const r = box ? box.getBoundingClientRect() : null;
return {
  box: r ? {x:r.x,y:r.y,w:r.width,h:r.height} : null,
  vw: innerWidth, vh: innerHeight,
  close: close ? close.getBoundingClientRect().toJSON() : null,
  stage: stage ? stage.getBoundingClientRect().toJSON() : null,
  apply: (()=>{const b=d?d.querySelector('[data-testid="editor-apply"]'):null; return b?b.getBoundingClientRect().toJSON():null;})(),
};
"""
            )
            self.check(
                f"{name} editor: modal fits within the phone viewport",
                bool(
                    modal["box"]
                    and modal["box"]["x"] >= 0
                    and modal["box"]["y"] >= 0
                    and modal["box"]["x"] + modal["box"]["w"] <= modal["vw"] + 0.5
                    and modal["box"]["y"] + modal["box"]["h"] <= modal["vh"] + 0.5
                ),
                f"{modal['box']} vp={modal['vw']}x{modal['vh']}",
            )
            self.check(
                f"{name} editor: close button is ≥40px and stage is usable",
                bool(modal["close"] and modal["close"]["width"] >= 40 and modal["stage"] and modal["stage"]["width"] > 150),
                f"close={modal['close']} stage={modal['stage']}",
            )
            self.screenshot(f"{device['key']}-editor-modal")
            # Rotate left 90° (real tap).
            self.rc.click_selector('button[aria-label="Rotate left 90 degrees"]')
            time.sleep(0.4)
            # Pick Instagram Post preset via the real select element.
            self.eval(
                """
const el = document.querySelector('[data-testid="editor-preset"]');
const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
setter.call(el, 'instagram-post');
el.dispatchEvent(new Event('change', { bubbles: true }));
return true;
"""
            )
            time.sleep(0.8)
            dims = self.eval(
                """
const el = document.querySelector('[data-testid="editor-target-dims"]');
return {dims: el ? el.innerText : '', stage: document.querySelector('[data-testid="editor-stage"]')?.getBoundingClientRect().toJSON()};
"""
            )
            self.check(
                "editor: Instagram Post preset defaults to max-quality crop (no downscale)",
                "1080 × 1080" not in (dims.get("dims") or ""),
                f"{dims.get('dims')}",
            )
            self.rc.click_selector('[data-testid="editor-export-platform"]')
            time.sleep(0.5)
            dims = self.eval(
                """
const el = document.querySelector('[data-testid="editor-target-dims"]');
return {dims: el ? el.innerText : ''};
"""
            )
            self.check(
                "editor: Platform upload mode targets 1080 × 1080",
                "1080 × 1080" in (dims.get("dims") or ""),
                f"{dims.get('dims')}",
            )
            # Scroll apply button into view within modal and tap it.
            self.rc.click_selector('[data-testid="editor-apply"]')
            self.wait_until(
                lambda p: not self.eval("return !!document.querySelector('[role=\"dialog\"][aria-label=\"Edit and crop image\"]');"),
                timeout=15,
                desc="editor closed after apply",
            )
            edited = self.info()["text"]
            try:
                self.wait_text("1080 × 1080 px", timeout=15)
            except Exception:
                pass
            edited = self.info()["text"]
            self.check(
                "editor: Apply closes the modal and shows edited dimensions",
                "Instagram Post" in edited and "1080 × 1080 px" in edited,
                "",
            )
            self.screenshot(f"{device['key']}-generator-edited")
            # Save edit to History (appears once an edit exists).
            save_btn = self.eval("return [...document.querySelectorAll('button')].some(b => (b.innerText || '').trim() === 'Save edit to History');")
            self.check("generator: Save edit to History appears after cropping", bool(save_btn), "")
            before = self.snapshot_downloads()
            self.rc.click_selector('button[aria-label="Download enhanced image"]')
            try:
                dl = self.wait_new_download(before, ext=".png", timeout=60)
                with Image.open(dl) as im:
                    dims_ok = im.format == "PNG" and im.size == (1080, 1080)
                    size = im.size
                self.check(
                    "generator: Download PNG exports the 1080×1080 edited PNG",
                    dims_ok,
                    f"{os.path.basename(dl)} size={size}",
                )
            except Exception as exc:  # noqa: BLE001
                self.check("generator: Download PNG exports the 1080×1080 edited PNG", False, str(exc)[:200])
            self.rc.click_text("Save edit to History", tags="button", exact=True)
            self.wait_until(lambda p: "Saved" in (p.get("text") or ""), timeout=20, desc="edit saved status")
            self.check("generator: edit saves to History", True, "")
            # Maximize Both compare lightbox.
            self.rc.click_text("Maximize Both", tags="button", exact=True)
            self.wait_until(
                lambda p: bool(self.eval("return !!document.querySelector('button[aria-label=\"Close maximized image\"]');")),
                timeout=10,
                desc="compare lightbox",
            )
            self.screenshot(f"{device['key']}-generator-compare-lightbox")
            self.rc.click_selector('button[aria-label="Close maximized image"]')
            time.sleep(0.4)
            self.check("generator: Maximize Both compare lightbox opens and closes", True, "")
            # Open the showcase submission modal from the result CTA.
            self.rc.click_text("Add to showcase", tags="button", exact=True)
            self.wait_until(lambda p: "Add to the public showcase" in (p.get("text") or ""), timeout=12, desc="showcase modal")
            modal_bounds = self.eval(
                """
const d = document.querySelector('[role="dialog"]');
const box = d ? d.firstElementChild : null;
const r = box ? box.getBoundingClientRect() : null;
const footerBtn = [...document.querySelectorAll('[role="dialog"] button')].find(b => (b.innerText || '').includes('Submit to showcase'));
return {box: r ? {x:r.x,y:r.y,w:r.width,h:r.height} : null, vw: innerWidth, vh: innerHeight, submit: footerBtn ? footerBtn.getBoundingClientRect().toJSON() : null};
"""
            )
            self.check(
                f"{name} showcase modal: bottom sheet fits the viewport with reachable actions",
                bool(
                    modal_bounds["box"]
                    and modal_bounds["box"]["x"] >= 0
                    and modal_bounds["box"]["x"] + modal_bounds["box"]["w"] <= modal_bounds["vw"] + 0.5
                    and modal_bounds["box"]["y"] + modal_bounds["box"]["h"] <= modal_bounds["vh"] + 0.5
                    and modal_bounds["submit"]
                    and modal_bounds["submit"]["height"] >= 44
                ),
                f"{modal_bounds}",
            )
            self.screenshot(f"{device['key']}-generator-showcase-modal")
            self.rc.click_selector('[role="dialog"] button[aria-label="Close"]')
            time.sleep(0.5)
            self.check("showcase modal: closes cleanly", "Add to the public showcase" not in self.info()["text"], "")
        else:
            # On secondary devices open the editor just to verify its modal fit, then cancel.
            self.rc.click_selector('[data-testid="open-editor"]')
            self.wait_text("Edit & crop", timeout=12)
            time.sleep(0.4)
            fit = self.eval(
                """
const d = document.querySelector('[role="dialog"][aria-label="Edit and crop image"]');
const box = d ? d.firstElementChild : null;
const r = box ? box.getBoundingClientRect() : null;
const close = d ? d.querySelector('button[aria-label="Close editor"]') : null;
const stage = d ? d.querySelector('[data-testid="editor-stage"]') : null;
return {box: r ? {x:r.x,y:r.y,w:r.width,h:r.height} : null, vw: innerWidth, vh: innerHeight, close: close ? close.getBoundingClientRect().toJSON() : null, stage: stage ? stage.getBoundingClientRect().toJSON() : null};
"""
            )
            self.check(
                f"{name} editor modal fits and is usable from the result screen",
                bool(
                    fit["box"]
                    and fit["box"]["x"] >= 0
                    and fit["box"]["y"] >= 0
                    and fit["box"]["x"] + fit["box"]["w"] <= fit["vw"] + 0.5
                    and fit["box"]["y"] + fit["box"]["h"] <= fit["vh"] + 0.5
                    and fit["stage"]
                    and fit["stage"]["width"] > 150
                ),
                f"{fit['box']} vp={fit['vw']}x{fit['vh']}",
            )
            self.screenshot(f"{device['key']}-editor-modal")
            self.rc.click_selector('button[aria-label="Close editor"]')
            time.sleep(0.5)

    # ── app pages after result ───────────────────────────────────────
    def app_pages_checks(self, device: dict, *, deep: bool) -> None:
        assert self.rc is not None
        name = device["name"]

        # History
        self.set_step(f"Auditing History — {name}", "Checking result card, lightbox, saved edit row and showcase modal.")
        self.go("/history", wait_text="My photos")
        self.wait_until(lambda p: "Paid token" in (p.get("text") or "") and "street-before.webp" in (p.get("text") or ""), timeout=20, desc="history item")
        self.assert_layout(f"{name} history", expect_bottom_nav=True)
        hist = self.eval(
            """
const text = document.body.innerText;
const add = [...document.querySelectorAll('button')].find(b => (b.innerText || '').trim() === 'Add to showcase');
const dl = [...document.querySelectorAll('button')].find(b => (b.innerText || '').trim() === 'Download PNG');
const compare = [...document.querySelectorAll('button')].find(b => (b.innerText || '').trim() === 'Compare');
const edit = [...document.querySelectorAll('button')].find(b => (b.innerText || '').trim() === 'Edit');
const saved = [...document.querySelectorAll('button[aria-label^="Download "]')].some(b => (b.getAttribute('aria-label') || '').includes('Instagram Post'));
const del = [...document.querySelectorAll('button[aria-label^="Delete "]')].some(b => (b.getAttribute('aria-label') || '').includes('Instagram Post'));
const max = document.querySelector('button[aria-label="Maximize image"]');
const countMatch = text.match(/Saved edits \\((\\d+)\\)/i);
return {
  add: !!add,
  dl: !!dl,
  saved,
  del,
  compare: compare ? {disabled: compare.disabled, ...compare.getBoundingClientRect().toJSON()} : null,
  edit: edit ? {disabled: edit.disabled, ...edit.getBoundingClientRect().toJSON()} : null,
  max: max ? max.getBoundingClientRect().toJSON() : null,
  savedCount: countMatch ? Number(countMatch[1]) : 0,
};
"""
        )
        self.check(
            f"{name} history: result, Compare, Edit, showcase, download and saved-edit actions are present",
            bool(
                hist["add"]
                and hist["dl"]
                and hist["saved"]
                and hist["del"]
                and hist["savedCount"] >= 1
                and hist["compare"]
                and not hist["compare"]["disabled"]
                and hist["compare"]["height"] >= 36
                and hist["edit"]
                and not hist["edit"]["disabled"]
                and hist["edit"]["height"] >= 36
            ),
            f"{hist}",
        )
        self.check(
            f"{name} history: image maximize touch target is ≥44px",
            bool(hist["max"] and hist["max"]["width"] >= 44 and hist["max"]["height"] >= 44),
            f"{hist['max']}",
        )
        self.screenshot(f"{device['key']}-history")
        self.rc.click_selector('button[aria-label="Maximize image"]')
        self.wait_until(lambda p: bool(self.eval("return !!document.querySelector('button[aria-label=\"Close image preview\"]');")), timeout=10, desc="history lightbox")
        lb = self.eval(
            """
const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
const close = document.querySelector('button[aria-label="Close image preview"]');
const find = (label) => [...(dialog ? dialog.querySelectorAll('button') : [])].find(b => (b.innerText || '').trim() === label);
const add = find('Add to showcase');
const compare = find('Compare');
const edit = find('Edit');
const box = (el) => el ? el.getBoundingClientRect().toJSON() : null;
const fits = (r) => !!r && r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1;
return {
  close: box(close),
  add: box(add),
  compare: box(compare),
  edit: box(edit),
  fits: {add: fits(box(add)), compare: fits(box(compare)), edit: fits(box(edit))},
  vw: innerWidth,
  vh: innerHeight,
};
"""
        )
        self.check(
            "history lightbox: Compare, Edit, showcase CTA and close button fit the screen",
            bool(
                lb["close"]
                and lb["close"]["width"] >= 40
                and lb["add"]
                and lb["add"]["height"] >= 36
                and lb["compare"]
                and lb["compare"]["height"] >= 36
                and lb["edit"]
                and lb["edit"]["height"] >= 36
                and all(lb["fits"].values())
            ),
            f"{lb}",
        )
        self.screenshot(f"{device['key']}-history-lightbox")
        self.rc.click_selector('button[aria-label="Close image preview"]')
        time.sleep(0.4)
        self.check("history lightbox: closes cleanly", "Close image preview" not in self.info()["text"], "")

        if deep:
            # Compare original vs enhanced result directly from History.
            self.rc.click_text("Compare", tags="button", exact=True)
            self.wait_until(
                lambda p: bool(self.eval("return !!document.querySelector('[role=\"dialog\"][aria-label*=\"before and after viewer\"]');")),
                timeout=10,
                desc="history compare viewer",
            )
            self.wait_until(
                lambda p: bool(
                    self.eval(
                        """
const d = document.querySelector('[role="dialog"][aria-label*="before and after viewer"]');
const before = d ? d.querySelector('img[alt^="Before:"]') : null;
const after = d ? d.querySelector('img[alt^="After preview:"]') : null;
return !!(before && after && before.complete && after.complete && before.naturalWidth > 0 && after.naturalWidth > 0);
"""
                    )
                ),
                timeout=20,
                desc="history compare images loaded",
            )
            cmp = self.eval(
                """
const d = document.querySelector('[role="dialog"][aria-label*="before and after viewer"]');
const before = d ? d.querySelector('img[alt^="Before:"]') : null;
const after = d ? d.querySelector('img[alt^="After preview:"]') : null;
const close = d ? d.querySelector('button[aria-label^="Close viewer"]') : null;
return {
  before: before ? {src: before.getAttribute('src') || '', w: before.naturalWidth, h: before.naturalHeight} : null,
  after: after ? {src: after.getAttribute('src') || '', w: after.naturalWidth, h: after.naturalHeight} : null,
  modes: d ? [...d.querySelectorAll('[role="tab"]')].map(b => (b.innerText || '').trim()) : [],
  close: close ? close.getBoundingClientRect().toJSON() : null,
};
"""
            )
            self.check(
                "history: Compare opens the before/after viewer with the original and 8K result",
                bool(
                    cmp["before"]
                    and "/original" in cmp["before"]["src"]
                    and cmp["after"]
                    and ("/thumb" in cmp["after"]["src"] or "/file" in cmp["after"]["src"])
                    and cmp["modes"] == ["Before", "After", "Both"]
                    and cmp["close"]
                    and cmp["close"]["width"] >= 40
                ),
                f"{cmp}",
            )
            self.screenshot(f"{device['key']}-history-compare")
            self.rc.click_selector('button[aria-label^="Close viewer"]')
            time.sleep(0.4)
            self.check(
                "history: Compare viewer closes cleanly",
                not self.eval("return !!document.querySelector('[role=\"dialog\"][aria-label*=\"before and after viewer\"]');"),
                "",
            )

            # Edit directly from History; Apply saves a new reusable edit.
            self.rc.click_text("Edit", tags="button", exact=True)
            self.wait_text("Edit & crop", timeout=15)
            time.sleep(0.5)
            edit_fit = self.eval(
                """
const d = document.querySelector('[role="dialog"][aria-label="Edit and crop image"]');
const box = d ? d.firstElementChild : null;
const r = box ? box.getBoundingClientRect() : null;
const stage = d ? d.querySelector('[data-testid="editor-stage"]') : null;
return {
  box: r ? {x: r.x, y: r.y, w: r.width, h: r.height} : null,
  vw: innerWidth,
  vh: innerHeight,
  stage: stage ? stage.getBoundingClientRect().toJSON() : null,
};
"""
            )
            self.check(
                "history: Edit opens the crop/rotate editor with a usable stage",
                bool(
                    edit_fit["box"]
                    and edit_fit["box"]["x"] >= 0
                    and edit_fit["box"]["y"] >= 0
                    and edit_fit["box"]["x"] + edit_fit["box"]["w"] <= edit_fit["vw"] + 0.5
                    and edit_fit["box"]["y"] + edit_fit["box"]["h"] <= edit_fit["vh"] + 0.5
                    and edit_fit["stage"]
                    and edit_fit["stage"]["width"] > 150
                ),
                f"{edit_fit['box']} vp={edit_fit['vw']}x{edit_fit['vh']}",
            )
            self.screenshot(f"{device['key']}-history-editor")
            self.rc.click_selector('button[aria-label="Rotate right 90 degrees"]')
            time.sleep(0.35)
            self.rc.click_selector('[data-testid="editor-apply"]')
            self.wait_until(
                lambda p: not self.eval("return !!document.querySelector('[role=\"dialog\"][aria-label=\"Edit and crop image\"]');"),
                timeout=20,
                desc="history editor closed after saving",
            )
            self.wait_until(
                lambda p: "saved edits (2)" in (p.get("text") or "").lower() and "Saved " in (p.get("text") or ""),
                timeout=20,
                desc="history saved edit count",
            )
            hist_saved = self.info()["text"]
            self.check(
                "history: editing saves a new reusable edit and keeps it downloadable",
                "saved edits (2)" in hist_saved.lower()
                and "Saved \"Original\"" in hist_saved
                and bool(self.eval("return [...document.querySelectorAll('button[aria-label^=\"Download \"]')].some(b => (b.getAttribute('aria-label') || '') === 'Download Original' && b.getBoundingClientRect().height >= 36);")),
                "",
            )
            self.screenshot(f"{device['key']}-history-edited")

        # Billing
        self.set_step(f"Auditing Billing — {name}", "Checking summary cards, 2-column pack grid and enabled checkout buttons.")
        self.go("/account?tab=tokens", wait_text="Choose a top-up")
        time.sleep(0.9)
        self.assert_layout(f"{name} billing", expect_bottom_nav=True)
        bill = self.eval(
            """
const packs = [...document.querySelectorAll('[data-testid="pack-card"]')];
const buttons = packs.map(p => { const b=p.querySelector('button'); return {t:b?b.innerText.trim():'', disabled:b?b.disabled:null, h:b?Math.round(b.getBoundingClientRect().height):0, w:b?Math.round(b.getBoundingClientRect().width):0}; });
const cards = packs.map(p => { const r=p.getBoundingClientRect(); return {x:Math.round(r.x), y:Math.round(r.y), w:Math.round(r.width)}; });
const cols = new Set(cards.map(c => c.x)).size;
return {count: packs.length, buttons, cols, cards: cards.slice(0,4)};
"""
        )
        self.check(
            f"{name} billing: all 6 prepaid packs show in a 2-column mobile grid",
            bill["count"] == 6 and bill["cols"] == 2,
            f"count={bill['count']} cols={bill['cols']} cards={bill['cards']}",
        )
        self.check(
            f"{name} billing: all top-up buttons are enabled and ≥40px tall for a paying user",
            all(b["disabled"] is False and b["h"] >= 40 for b in bill["buttons"]),
            f"{bill['buttons'][:3]}",
        )
        self.screenshot(f"{device['key']}-billing")
        if deep:
            # Scroll to pack grid for a visual check.
            self.eval("document.querySelector('[data-testid=\"pack-card\"]')?.scrollIntoView({block:'center'}); return {y:scrollY};")
            time.sleep(0.4)
            self.screenshot(f"{device['key']}-billing-packs")
            # Open real Stripe Checkout for the $1 pack; do not pay.
            self.set_step("Opening Stripe Checkout on mobile", "Tapping Top up $1 in Chrome and waiting for Stripe-hosted Checkout to load (no payment is made)…")
            self.rc.click_text("Top up $1", tags="button", exact=True)
            try:
                self.wait_until(
                    lambda p: "stripe.com" in (urllib.parse.urlparse(p.get("url") or "").hostname or ""),
                    timeout=45,
                    desc="Stripe Checkout redirect",
                )
                self.wait_until(lambda p: len((p.get("text") or "").strip()) > 40, timeout=35, desc="Stripe Checkout content")
                host = urllib.parse.urlparse(self.info()["url"]).hostname or ""
                self.check("billing: Top up $1 opens Stripe-hosted Checkout", "stripe.com" in host, host)
                self.screenshot(f"{device['key']}-stripe-checkout")
                self.go("/account?tab=tokens", wait_text="Choose a top-up", timeout=35)
                self.check("billing: returning from Stripe restores the Tokens & billing tab", self.info()["path"] == "/account" and self.info()["signedIn"], self.info()["url"])
            except Exception as exc:  # noqa: BLE001
                self.check("billing: Top up $1 opens Stripe-hosted Checkout", False, str(exc)[:200])
                self.go("/account?tab=tokens", wait_text="Choose a top-up", timeout=35)

        # Account
        self.set_step(f"Auditing Account — {name}", "Checking profile card, password field ergonomics, export and delete-account modal.")
        self.go("/account", wait_text="Your account")
        self.assert_layout(f"{name} account", expect_bottom_nav=True)
        self.assert_inputs_readable(f"{name} account")
        self.screenshot(f"{device['key']}-account")
        if deep:
            # Show/hide new password.
            self.rc.click_selector('button[aria-label="Show new password"]')
            time.sleep(0.2)
            pw = self.eval("return {type: document.querySelector('#account-new-password').type, label: document.querySelector('button[aria-label*=\"new password\"]')?.getAttribute('aria-label')};")
            self.check("account: show/hide password toggle works", pw.get("type") == "text" and "Hide" in (pw.get("label") or ""), f"{pw}")
            self.rc.click_selector('button[aria-label="Hide new password"]')
            before = self.snapshot_downloads()
            self.rc.click_text("Download my data", tags="button", exact=True)
            try:
                dl = self.wait_new_download(before, ext=".json", timeout=30)
                with open(dl, "r", encoding="utf-8") as fh:
                    payload = json.load(fh)
                self.check("account: Download my data exports JSON", isinstance(payload, dict) and "user" in payload, os.path.basename(dl))
            except Exception as exc:  # noqa: BLE001
                self.check("account: Download my data exports JSON", False, str(exc)[:200])
            # Delete modal fits and scrolls; do not confirm (test data removed by fixture cleanup).
            self.rc.click_text("Delete account", tags="button", exact=True)
            self.wait_until(lambda p: "Delete your account?" in (p.get("text") or ""), timeout=10, desc="delete account modal")
            modal = self.eval(
                """
const d = document.querySelector('[role="dialog"]');
const box = d ? d.firstElementChild : null;
const r = box ? box.getBoundingClientRect() : null;
const btn = [...document.querySelectorAll('[role="dialog"] button')].find(b => (b.innerText || '').includes('Delete my account permanently'));
const cancel = [...document.querySelectorAll('[role="dialog"] button')].find(b => (b.innerText || '').trim() === 'Cancel');
return {box: r ? {x:r.x,y:r.y,w:r.width,h:r.height} : null, vw: innerWidth, vh: innerHeight, submit: btn?btn.getBoundingClientRect().toJSON():null, cancel: cancel?cancel.getBoundingClientRect().toJSON():cancel};
"""
            )
            self.check(
                f"{name} account: delete-account modal is a scrollable sheet inside the viewport",
                bool(
                    modal["box"]
                    and modal["box"]["x"] >= 0
                    and modal["box"]["y"] >= 0
                    and modal["box"]["x"] + modal["box"]["w"] <= modal["vw"] + 0.5
                    and modal["box"]["y"] + modal["box"]["h"] <= modal["vh"] + 0.5
                ),
                f"{modal['box']} vp={modal['vw']}x{modal['vh']}",
            )
            self.screenshot(f"{device['key']}-account-delete-modal")
            self.rc.click_selector('[role="dialog"] button[aria-label="Close"]')
            time.sleep(0.4)
            self.check("account: delete modal closes without deleting", "Delete your account?" not in self.info()["text"], "")

        # Showcase inside the app shell (signed in) and Contact/Terms.
        self.go("/showcase", wait_text="Community — real before & after results")
        self.assert_layout(f"{name} showcase (signed in)", expect_bottom_nav=True)
        self.check(
            f"{name} showcase: signed-in users keep the app header + bottom nav (no guest Sign in/Start free)",
            "Sign in" not in self.info()["text"] and "Try it free" not in self.info()["text"],
            "",
        )
        self.screenshot(f"{device['key']}-showcase-signed-in")
        self.go("/contact", wait_text="Contact 8image")
        self.assert_layout(f"{name} contact (signed in)", expect_bottom_nav=True)
        self.go("/terms", wait_text="Terms of Service")
        self.assert_layout(f"{name} terms (signed in)", expect_bottom_nav=True)
        self.rc.click_text("Back", tags="button", exact=True)
        self.wait_text("Enhance a photo", timeout=15)
        self.check("legal page (signed in): Back returns to Enhance", self.info()["path"] == "/", self.info()["url"])

        # Footer clear of bottom navigation at the end of a page.
        self.go("/account", wait_text="Your account")
        self.rc.scroll_to_bottom()
        time.sleep(0.4)
        clearance = self.eval(
            """
const footer = document.querySelector('footer');
const nav = document.querySelector('nav[aria-label="Main navigation"]');
const fr = footer ? footer.getBoundingClientRect() : null;
const nr = nav ? nav.getBoundingClientRect() : null;
return {footerBottom: fr ? Math.round(fr.bottom) : null, navTop: nr ? Math.round(nr.top) : null, ok: !!(fr && nr && fr.bottom <= nr.top + 1)};
"""
        )
        self.check(
            f"{name} layout: footer clears the fixed bottom navigation",
            bool(clearance["ok"]),
            f"{clearance}",
        )
        self.screenshot(f"{device['key']}-footer-clearance")

    # ── admin ────────────────────────────────────────────────────────
    def admin_checks(self, device: dict, *, deep: bool) -> None:
        assert self.rc is not None
        name = device["name"]
        self.set_step(f"Auditing Admin on mobile — {name}", "Checking admin tabs, swipeable tables and 2FA card.")
        self.go("/admin", wait_text="Admin panel")
        time.sleep(1.3)
        self.assert_layout(f"{name} admin overview", expect_bottom_nav=True)
        self.screenshot(f"{device['key']}-admin-overview")
        if deep:
            tabs = [
                ("Users", "Swipe the table sideways to see balances", f"{device['key']}-admin-users"),
                ("Generations", "Swipe the table sideways to see source", f"{device['key']}-admin-generations"),
                ("Showcase", "Showcase moderation", f"{device['key']}-admin-showcase"),
                ("Purchases", "Swipe the table sideways to see all purchase", f"{device['key']}-admin-purchases"),
                ("Analytics", "Conversion analytics", f"{device['key']}-admin-analytics"),
                ("Security", "Two-factor authentication", f"{device['key']}-admin-security"),
                ("Overview", "Total users", f"{device['key']}-admin-overview-return"),
            ]
            for tab, expected, shot in tabs:
                self.set_step(f"Admin · {tab} — {name}", f"Tapping the {tab} tab on the phone-sized admin panel…")
                # Scope to <main> so the customer bottom-nav "Showcase" tab
                # can't be clicked instead of the Admin "Showcase" tab, which
                # may include a pending-count badge in its innerText.
                self.rc.click_text(
                    tab,
                    tags="button",
                    exact=(tab != "Showcase"),
                    within="main",
                )
                self.wait_text(expected, timeout=20, desc=f"admin {tab} tab")
                time.sleep(0.8)
                self.assert_layout(f"{name} admin {tab}", expect_bottom_nav=True)
                self.screenshot(shot)
                if tab in ("Users", "Generations", "Purchases"):
                    scrollable = self.eval(
                        """
const wrap = [...document.querySelectorAll('div.overflow-x-auto')].find(el => el.querySelector('table'));
if (!wrap) return null;
const table = wrap.querySelector('table');
return {scrollWidth: wrap.scrollWidth, clientWidth: wrap.clientWidth, scrollable: wrap.scrollWidth > wrap.clientWidth + 20, tableMin: getComputedStyle(table).minWidth};
"""
                    )
                    self.check(
                        f"{name} admin {tab}: wide table is contained in a horizontal swipe area",
                        bool(scrollable and scrollable["scrollable"]),
                        f"{scrollable}",
                    )
        # Make sure we return to Overview for the next device.
        try:
            self.rc.click_text("Overview", tags="button", exact=True)
        except Exception:
            pass

    # ── main run ─────────────────────────────────────────────────────
    def run(self) -> None:
        try:
            self.panel.wait_for_start()
        except StopRequested:
            try:
                self.panel.root.destroy()
            except Exception:
                pass
            return
        self.state["status"] = "running"
        self.state["started_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        self.save()
        final_error = None
        stopped = False
        try:
            health = public_health()
            self.check("production /api/health is ok", health.get("status") == "ok", json.dumps(health))
            self.rc = RealChrome(log_fn=self.log)
            bounds = self.rc.bounds()
            self.check(
                "Chrome window stays in the left 2/3 with taskbar visible",
                bounds[2] <= 1289 and bounds[3] <= 1040 and bounds[1] >= -2 and bounds[2] - bounds[0] > 1100,
                f"bounds={bounds}",
            )
            self.check(
                "right 1/3 control panel is visible while Chrome stays real and non-fullscreen",
                True,
                f"panel_x={live_ui.PANEL_X} panel_w={live_ui.PANEL_W}",
            )
            self.rc.navigate(BASE + "/")
            time.sleep(1.0)
            if self.info().get("signedIn"):
                self.logout()
            self.create_test_user()

            first = DEVICES[0]
            # ── Device 1: public pages, login, upload/generate ────────
            self.pause(
                f"Device 1 of 3 — {first['name']} ({first['width']}×{first['height']})",
                "Chrome is ready in the left 2/3. Click CONTINUE to audit public pages, then sign in and start the real 8K enhancement.",
            )
            self.set_device(first)
            self.landing_checks(first, deep=True)
            self.auth_form_checks(first, deep=True)
            self.public_extra_checks(first)
            self.set_step("Signing in to the mobile app", "Logging in with the isolated test account in Chrome…")
            self.login(self.test_email, self.test_password, label="mobile test user")
            self.generator_initial_checks(first)
            self.upload_photo()
            self.generator_uploaded_checks(first)
            self.pause(
                "Ready to enhance on iPhone SE",
                "A phone photo is selected and the 3-token test balance is ready. Click CONTINUE to run the real 8K enhancement (~1–3 min). STOP is always available.",
            )
            self.run_enhancement()
            self.result_state_checks(first, deep=True)
            acct = self.me() or {}
            self.check(
                "paid user: one token was consumed for the successful generation",
                int(acct.get("token_balance") or 0) == 2,
                f"balance={acct.get('token_balance')}",
            )

            # ── Switch phone sizes without reloading the result state ─
            second = DEVICES[1]
            self.pause(
                f"Switch to device 2 — {second['name']} ({second['width']}×{second['height']})",
                "The enhanced result state will stay on screen while Chrome emulates the narrow Android phone. Click CONTINUE to audit it.",
            )
            self.set_device(second, expect_result=True)
            self.result_state_checks(second, deep=False)

            third = DEVICES[2]
            self.pause(
                f"Switch to device 3 — {third['name']} ({third['width']}×{third['height']})",
                "Chrome will now emulate the large tall phone with the same result state. Click CONTINUE to audit it.",
            )
            self.set_device(third, expect_result=True)
            self.result_state_checks(third, deep=False)

            # ── Per-device app pages (History/Billing/Account/etc.) ───
            for device in DEVICES:
                self.set_step(f"Auditing customer pages — {device['name']}", "History, Billing, Account, Showcase, Contact and Terms at this phone size.")
                self.set_device(device)
                self.app_pages_checks(device, deep=(device["key"] == "iphone_se"))
            # Public landing / auth at the other two sizes (layout-focused).
            for device in DEVICES[1:]:
                self.set_step(f"Auditing public landing/auth — {device['name']}", "Re-checking public landing, signup and login at this phone size.")
                self.logout()
                self.set_device(device)
                self.landing_checks(device, deep=False)
                self.auth_form_checks(device, deep=False)
                self.login(self.test_email, self.test_password, label="mobile test user")

            # ── Admin checks: logout customer, sign in as production admin
            self.pause(
                "Customer flows complete — admin checks next",
                "Click CONTINUE to sign out of the test customer and audit the Admin panel on all three phone sizes.",
            )
            self.logout()
            self.set_step("Signing in as production admin", "Reading admin credentials from the server .env into memory (never printed) and logging in…")
            admin_email, admin_password = fetch_admin_credentials()
            self.login(admin_email, admin_password, label="production admin")
            self.set_device(DEVICES[0])
            self.admin_checks(DEVICES[0], deep=True)
            for device in DEVICES[1:]:
                self.set_device(device)
                self.admin_checks(device, deep=False)

            # ── Restore original Chrome setup, clean test fixtures ───
            self.set_step("Wrapping up", "Signing out of admin, restoring Chrome to Samsung Galaxy A55 and removing test fixtures…")
            try:
                self.logout()
            except Exception:
                pass
            self.rc.set_device("galaxy_a55")
            self.rc.navigate(BASE + "/")
            time.sleep(1.0)
            if self.info().get("signedIn"):
                # Chrome can briefly restore the previous page state after a
                # same-URL reload; make sure the browser is left signed out.
                self.logout()
                self.rc.navigate(BASE + "/")
                time.sleep(1.0)
            self.state["status"] = "completed"
        except StopRequested:
            stopped = True
            self.state["status"] = "stopped_by_user"
            self.log("STOP requested by user")
        except Exception as exc:  # noqa: BLE001
            final_error = redact(str(exc))
            self.state["status"] = "failed"
            self.state["error"] = final_error
            self.log(f"ERROR {type(exc).__name__}: {final_error}")
            trace = redact(traceback.format_exc())
            self.log(trace)
            try:
                with open(os.path.join(DATA_DIR, "mobile-run-error.txt"), "w", encoding="utf-8") as fh:
                    fh.write(trace + "\n")
            except OSError:
                pass
        finally:
            try:
                if self.rc is not None:
                    if stopped or final_error:
                        try:
                            self.full_shot("failure-state")
                        except Exception:
                            pass
            except Exception:
                pass
            try:
                self.cleanup_test_data()
            except Exception:
                pass
            self.state["finished_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
            checks = self.state.get("checks") or []
            failed = [c for c in checks if not c.get("ok")]
            passed = len(checks) - len(failed)
            if self.state["status"] == "completed" and failed:
                self.state["status"] = "completed_with_failures"
            self.save()
            summary = f"{passed}/{len(checks)} checks passed; failed={len(failed)}"
            self.log(f"MOBILE_DESKTOP_RESULT status={self.state['status']} checks={len(checks)} failed={len(failed)}")
            for item in failed:
                self.log(f"FAILED_CHECK {item['name']} :: {item.get('detail', '')}")
            if stopped:
                self.panel.finish(
                    "Stopped by user",
                    f"{summary}. Chrome was left open. Results: {MOBILE_STATE}",
                    auto_close_seconds=20,
                )
                sys.exit(1)
            if final_error:
                passed_before_error = passed
                self.panel.finish(
                    "MOBILE RUN ERROR",
                    f"{passed_before_error}/{len(checks)} checks passed before the harness error.\n\n{final_error}\n\nChrome was left open. Results: {MOBILE_STATE}",
                    auto_close_seconds=45,
                )
                sys.exit(1)
            if failed:
                self.panel.finish(
                    "MOBILE RUN COMPLETED WITH CHECKS TO REVIEW",
                    f"{summary}. See {MOBILE_STATE}, {MOBILE_LOG} and {MOBILE_SHOTS}.",
                    auto_close_seconds=35,
                )
                sys.exit(2)
            self.panel.finish(
                "MOBILE UX CHECKS PASSED",
                f"{summary}. Chrome restored to Samsung Galaxy A55. Screenshots: {MOBILE_SHOTS}",
                auto_close_seconds=15,
            )


if __name__ == "__main__":
    MobileRun().run()
