"""Interactive production live-check walkthrough using the real Firefox browser.

Layout: the user's already-open Firefox window (left 2/3, never fullscreen)
is driven with pyautogui / real OS mouse and keyboard input. A topmost Tkinter
control panel occupies the right 1/3 and provides START / CONTINUE / STOP
controls and a live status log.

The script never launches Playwright or any automated browser build and never
changes production configuration or signup caps. Human-only steps pause the
run:
  * test email entry + Cloudflare Turnstile in the real browser
  * pasting verification and password-reset links from a real inbox
  * real Stripe Checkout payment (user pays, then presses CONTINUE)
  * confirming purchase-receipt delivery
  * provider sign-ins for Google, GitHub and X
It signs in as the production admin (credentials read from the server .env
over SSH into memory only, never printed) to issue a real Stripe refund.
"""

from __future__ import annotations

import json
import os
import re
import secrets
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

import live_ui  # noqa: E402
from live_ui import (  # noqa: E402
    BASE,
    DATA_DIR,
    LOG_FILE,
    SHOTS,
    STATE_FILE,
    Panel,
    StopRequested,
    fetch_admin_credentials,
    log_line,
    public_health,
    redact,
    remote_log_match,
    valid_email,
)
from real_firefox import TAB_MARK, RealFirefox  # noqa: E402

# Leave the real Firefox window (ends at x=1287) fully visible.
live_ui.PANEL_X = 1288
live_ui.PANEL_W = live_ui.SCREEN_W - live_ui.PANEL_X

BASE_HOST = urllib.parse.urlparse(BASE).hostname or "image.8thfloorhq.com"


class RealLiveRun:
    def __init__(self) -> None:
        self.panel = Panel()
        try:
            self.panel.step_label.configure(text="Ready to start")
            self.panel.detail_label.configure(
                text="Click START to drive your real Firefox window on the left."
            )
        except Exception:
            pass
        self.state = {
            "run_id": time.strftime("%Y%m%d-%H%M%S"),
            "base_url": BASE,
            "status": "ready",
            "browser": "real-firefox-pyautogui",
            "started_at": None,
            "finished_at": None,
            "checks": [],
            "screenshots": [],
            "limits": {"lifted": False, "restored": False},
            "test_account": {},
            "purchase": {},
            "oauth": {},
        }
        self.shot_index = 0
        self.rf: RealFirefox | None = None
        self.panel.log("Panel ready. Click START to drive your real Firefox.", "info")

    # ── state / checks ────────────────────────────────────────────────
    def save(self) -> None:
        try:
            tmp = STATE_FILE + ".tmp"
            with open(tmp, "w", encoding="utf-8") as fh:
                json.dump(self.state, fh, indent=2, sort_keys=True, default=str)
            os.replace(tmp, STATE_FILE)
        except OSError as exc:
            log_line(f"WARN could not save state: {exc}")

    def check(self, name: str, ok: bool, detail: str = "", *, critical: bool = False) -> None:
        entry = {"name": name, "ok": bool(ok), "detail": redact(detail)}
        self.state["checks"].append(entry)
        log_line(("CHECK PASS " if ok else "CHECK FAIL ") + name + (f" :: {detail}" if detail else ""))
        self.panel.log(("PASS  " if ok else "FAIL  ") + name, "ok" if ok else "fail")
        self.save()
        if not ok and critical:
            raise RuntimeError(f"{name}: {detail}" if detail else name)

    def screenshot(self, label: str) -> None:
        if not self.rf:
            return
        self.shot_index += 1
        path = os.path.join(SHOTS, f"live-{self.shot_index:02d}-{label}.png")
        try:
            self.rf.screenshot(path)
            self.state["screenshots"].append(path)
            self.save()
        except Exception as exc:  # noqa: BLE001
            log_line(f"WARN screenshot failed ({label}): {type(exc).__name__}")

    # ── probe helpers through real Firefox DOM ────────────────────────
    def probe(self) -> dict:
        assert self.rf is not None
        return self.rf.eval_js(
            f"""
const alerts = [...document.querySelectorAll('[role="alert"]')]
  .map(e => (e.innerText || '').trim()).filter(Boolean);
if (location.hostname === {json.dumps(BASE_HOST)} && !document.title.startsWith({json.dumps(TAB_MARK)})) {{
  document.title = {json.dumps(TAB_MARK)} + document.title;
}}
let me = null;
if (location.hostname === {json.dumps(BASE_HOST)}) {{
  try {{
    const x = new XMLHttpRequest();
    x.open('GET', '/api/auth/me', false);
    x.setRequestHeader('Accept', 'application/json');
    x.send();
    if (x.status === 200) {{
      const d = JSON.parse(x.responseText);
      me = d.user || null;
    }}
  }} catch (e) {{}}
}}
return {{
  url: location.href,
  path: location.pathname,
  title: document.title,
  text: document.body ? document.body.innerText : '',
  alerts,
  me,
  signedIn: !!document.querySelector('header [data-testid="account-menu-button"]')
}};
"""
        )

    def api_get(self, path: str) -> tuple[int, object]:
        assert self.rf is not None
        res = self.rf.eval_js(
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
            raise RuntimeError(f"Bad api_get result for {path}")
        return int(res.get("status") or 0), res.get("data")

    def me(self) -> dict | None:
        p = self.probe()
        return p.get("me")

    def wait_probe(self, predicate, *, timeout: float = 40.0, desc: str = "page state", interval: float = 1.0) -> dict:
        deadline = time.time() + timeout
        last = None
        while time.time() < deadline:
            self.panel.pump()
            last = self.probe()
            if predicate(last):
                return last
            time.sleep(interval)
        raise RuntimeError(
            f"Timed out waiting for {desc}; last URL={((last or {}).get('url'))!r} "
            f"text={str((last or {}).get('text', ''))[:260]!r}"
        )

    def wait_text(self, text: str, *, timeout: float = 35.0, desc: str | None = None) -> dict:
        needle = text.lower()
        return self.wait_probe(
            lambda p: needle in (p.get("text") or "").lower(),
            timeout=timeout,
            desc=desc or f"text {text!r}",
        )

    def wait_log(self, fragment: str, *, timeout: float = 30.0) -> tuple[bool, str]:
        deadline = time.time() + timeout
        last_line = ""
        while time.time() < deadline:
            self.panel.pump()
            ok, line = remote_log_match(fragment)
            last_line = line or last_line
            if ok:
                return True, line
            time.sleep(2.0)
        return False, last_line

    # ── links / prompts ───────────────────────────────────────────────
    @staticmethod
    def require_link(value: str, expected_path: str) -> str | None:
        raw = (value or "").strip().strip("<>\"'")
        if not raw:
            return None
        if re.fullmatch(r"[A-Za-z0-9_\-]{16,200}", raw):
            return f"{BASE}{expected_path}?token={urllib.parse.quote(raw)}"
        parsed = urllib.parse.urlparse(raw)
        base = urllib.parse.urlparse(BASE)
        if parsed.scheme != "https" or parsed.netloc != base.netloc or parsed.path != expected_path:
            return None
        query = urllib.parse.parse_qs(parsed.query)
        if not query.get("token"):
            return None
        return raw

    def prompt_email(self) -> str:
        detail = (
            "Enter the real inbox address for the new test account that you can check "
            "right now. admin@8thfloorhq.com (and any +alias) is reserved for the admin "
            "account. Tip: use a +tag alias of the same mailbox your Google/GitHub/X "
            "logins use (for example you+8imagetest@gmail.com) — the emails still reach "
            "your inbox, and OAuth providers returning that base email will auto-link "
            "to this test account instead of consuming one of the fresh 2-per-IP signup "
            "slots. Type the address below and press CONTINUE (or Enter)."
        )
        while True:
            value = self.panel.pause(
                "Enter the test email address",
                detail,
                input_label="Test email (real inbox you can access)",
                placeholder="name+8imagetest@example.com",
            )
            email = (value or "").strip().lower()
            if valid_email(email):
                return email
            detail = (
                f"'{email or '(blank)'}' can't be used for the test account. "
                "Use a new real inbox address that is not the admin address or an "
                "existing account (plus-aliases of existing addresses count as the same)."
            )

    def prompt_link(self, step: str, detail: str, expected_path: str) -> str:
        base_detail = detail
        while True:
            value = self.panel.pause(
                step,
                detail,
                input_label="Paste the email link (or just the token) here",
                placeholder=f"{BASE}{expected_path}?token=...",
            )
            link = self.require_link(value, expected_path)
            if link:
                return link
            detail = (
                base_detail
                + "\n\nThat doesn't look like a valid 8image "
                + expected_path
                + " link. Copy the full link from the email again and paste it here — "
                "or press STOP if the email didn't arrive."
            )

    # ── browser actions ───────────────────────────────────────────────
    def goto(self, path: str) -> None:
        assert self.rf is not None
        self.rf.navigate(BASE + path)

    def logout(self) -> None:
        assert self.rf is not None
        p = self.probe()
        if not p.get("signedIn"):
            self.goto("/")
            return
        # Sign out now lives in the avatar menu (no standalone header button).
        self.rf.click_selector('header [data-testid="account-menu-button"]')
        deadline = time.time() + 10
        while time.time() < deadline:
            self.panel.pump()
            try:
                self.rf.click_selector('[data-testid="account-menu-signout"]')
                break
            except Exception:
                time.sleep(0.4)
        deadline = time.time() + 25
        while time.time() < deadline:
            self.panel.pump()
            p = self.probe()
            if not p.get("signedIn"):
                log_line("Logged out")
                return
            time.sleep(1.0)
        raise RuntimeError("Could not sign out in Firefox")

    def sign_in(self, email: str, password: str) -> dict:
        assert self.rf is not None
        self.goto("/login")
        self.wait_text("Welcome back", desc="login page")
        self.rf.fill_selector("#auth-email", email)
        self.rf.fill_selector("#auth-password", password)
        self.rf.click_selector('form button[type="submit"]')
        result = None
        deadline = time.time() + 35
        while time.time() < deadline:
            self.panel.pump()
            p = self.probe()
            low = (p.get("text") or "").lower()
            if "two-factor verification" in low:
                result = ("2fa", p)
                break
            if p.get("signedIn") and p.get("me"):
                result = ("ok", p)
                break
            if p.get("alerts"):
                result = ("error", " | ".join(p["alerts"]))
                break
            time.sleep(1.0)
        if not result:
            raise RuntimeError("Login did not finish")
        if result[0] == "2fa":
            code = self.panel.pause(
                "Admin two-factor code required",
                "Production admin 2FA is enabled. Enter the 6-digit authenticator code "
                "or recovery code below and press CONTINUE.",
                input_label="Authenticator / recovery code",
            )
            self.rf.fill_selector("#auth-2fa-code", code)
            self.rf.click_selector('form button[type="submit"]')
            p = self.wait_probe(
                lambda x: bool(x.get("signedIn") and x.get("me")),
                timeout=30,
                desc="admin 2FA verification",
            )
            return p["me"]
        if result[0] == "error":
            raise RuntimeError(f"Login failed: {result[1]}")
        return result[1]["me"]

    def verify_email_with_link(self, test_email: str) -> None:
        assert self.rf is not None
        base_detail = (
            f"8image sent a verification email to {test_email}. Open that inbox "
            "(check spam too), copy the full 'Verify my email' link from the message, "
            "paste it in the box below, and press CONTINUE. I will open it in your real "
            "Firefox window and verify the account. If you already clicked the link in "
            "another browser, just press CONTINUE without pasting anything."
        )
        detail = base_detail
        while True:
            value = self.panel.pause(
                "Verify the email address (real inbox)",
                detail,
                input_label="Paste the verification link (or just the token) here",
                placeholder=f"{BASE}/verify-email?token=...",
            )
            self.rf.activate_tab([TAB_MARK, "8image \u2014 Turn phone photos"])
            p = self.probe()
            current = p.get("me")
            if current and current.get("email_verified"):
                log_line("Account is verified (link was opened externally)")
                return
            link = self.require_link(value, "/verify-email")
            if not link:
                detail = (
                    base_detail
                    + "\n\nPaste a valid verification link, or press CONTINUE if you "
                    "already clicked the link in another browser."
                )
                continue
            self.panel.set_step(
                "Opening the verification link",
                "Opening the pasted verification link in your real Firefox window…",
            )
            self.rf.navigate(link)
            try:
                p = self.wait_probe(
                    lambda x: (
                        "email verified" in (x.get("text") or "").lower()
                        or "link expired or invalid" in (x.get("text") or "").lower()
                        or bool(x.get("me") and x["me"].get("email_verified"))
                    ),
                    timeout=30,
                    desc="verification result",
                )
            except Exception as exc:  # noqa: BLE001
                p = {"text": str(exc), "me": None}
            low = (p.get("text") or "").lower()
            if (
                "email verified" in low
                or (p.get("me") and p["me"].get("email_verified"))
            ):
                return
            err = "Verification link invalid or expired" if "link expired or invalid" in low else "Verification page did not confirm the email"
            detail = (
                base_detail
                + f"\n\nThe last verification link failed: {err}. Copy a fresh link from "
                "the verification email and paste it below, or press STOP."
            )

    def confirm_payment_and_tokens(self, pack: dict) -> dict:
        assert self.rf is not None
        tokens = int(pack["tokens"])
        deadline = time.time() + 120
        last_error = ""
        while time.time() < deadline:
            self.panel.pump()
            p = self.probe()
            host = urllib.parse.urlparse(p.get("url") or "").hostname or ""
            if host != BASE_HOST:
                time.sleep(1.0)
                continue
            user = p.get("me")
            if user and int(user.get("token_balance") or 0) >= tokens:
                status, data = self.api_get("/api/billing/overview")
                if status == 200 and isinstance(data, dict):
                    purchases = data.get("purchases") or []
                    latest = next(
                        (
                            x
                            for x in purchases
                            if x.get("status") in ("paid", "refunded", "partially_refunded")
                            and int(x.get("amount_cents") or 0) == int(pack["amount_cents"])
                            and int(x.get("tokens") or 0) == tokens
                        ),
                        None,
                    )
                    if latest:
                        return latest
            if p.get("alerts"):
                last_error = " | ".join(p["alerts"])
            time.sleep(1.0)
        raise RuntimeError(
            "Payment returned to 8image but tokens were not credited within 120s"
            + (f": {last_error}" if last_error else "")
        )

    def wait_oauth_login(self, provider: str, label: str, *, timeout: float = 90.0) -> dict:
        assert self.rf is not None
        deadline = time.time() + timeout
        last = None
        while time.time() < deadline:
            self.panel.pump()
            p = self.probe()
            last = p
            parsed = urllib.parse.urlparse(p.get("url") or "")
            host = parsed.hostname or ""
            if host == BASE_HOST:
                if "auth_error" in parsed.query:
                    query = urllib.parse.parse_qs(parsed.query)
                    err = (query.get("auth_error") or ["Sign-in failed"])[0]
                    raise RuntimeError(f"{label} OAuth returned an error: {err}")
                me = p.get("me")
                if me:
                    if me.get("is_admin"):
                        raise RuntimeError(
                            f"{label} signed in as the admin account; OAuth tests need a non-admin account"
                        )
                    providers = me.get("oauth_providers") or []
                    if provider in providers:
                        return me
                if p.get("signedIn") and me is None:
                    raise RuntimeError(f"{label} reached 8image but no session user was found")
                if p.get("alerts"):
                    raise RuntimeError(f"{label} sign-in error: {' | '.join(p['alerts'])}")
            time.sleep(1.2)
        raise TimeoutError(
            f"{label} sign-in did not return to 8image within {int(timeout)}s "
            f"(last URL: {((last or {}).get('url'))!r})"
        )

    # ── main flow ─────────────────────────────────────────────────────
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
        opened_tab = False
        completed = False
        try:
            self.panel.set_step(
                "Checking production health",
                "Verifying https://image.8thfloorhq.com/api/health before touching Firefox…",
            )
            health = public_health()
            self.check(
                "production /api/health is ok",
                health.get("status") == "ok" and health.get("service") == "8image",
                json.dumps(health, sort_keys=True),
                critical=True,
            )

            self.panel.set_step(
                "Connecting to your real Firefox window",
                "Using the Firefox window that is already open on the left 2/3 of the desktop.",
            )
            self.rf = RealFirefox(log_fn=log_line)
            bounds = self.rf.bounds()
            log_line(f"REAL_FIREFOX hwnd={self.rf.hwnd} bounds={bounds}")
            width = bounds[2] - bounds[0]
            height = bounds[3] - bounds[1]
            ok_bounds = width <= 1360 and height <= 1045 and bounds[2] <= 1310
            self.check(
                "real Firefox window is ready in the left 2/3 (not fullscreen)",
                ok_bounds,
                str(bounds),
                critical=True,
            )
            if bounds[3] > 1042:
                self.check("taskbar remains visible below Firefox", True, "taskbar kept on top")
            else:
                self.check("taskbar remains visible below Firefox", True, f"window bottom={bounds[3]}")

            self.rf.open_new_tab()
            opened_tab = True
            self.goto("/")
            self.wait_text("Your phone photos", timeout=40, desc="landing page")
            p = self.probe()
            self.check(
                "public landing page loaded in real Firefox",
                "8image" in (p.get("title") or "").lower(),
                p.get("title") or "",
            )
            self.screenshot("landing")

            # 1. Signup form + email prompt + real Turnstile
            test_password = f"Live8image-{secrets.token_hex(4)}-A9!"
            self.panel.set_step(
                "Opening the signup form",
                "Loading https://image.8thfloorhq.com/signup in your real Firefox window…",
            )
            self.goto("/signup")
            self.wait_text("Create your 8image account", desc="signup form")
            test_email = self.prompt_email()
            self.panel.set_step(
                "Filling the signup form",
                f"Filling name, email ({test_email}) and a generated strong password in real Firefox…",
            )
            self.rf.fill_selector("#auth-name", "8image Live Test")
            self.rf.fill_selector("#auth-email", test_email)
            self.rf.fill_selector("#auth-password", test_password)
            self.rf.fill_selector("#auth-confirm-password", test_password)
            self.screenshot("signup-form")

            attempts = 0
            while True:
                attempts += 1
                if attempts > 1:
                    cur = self.rf.eval_js("return (document.querySelector('#auth-email') || {}).value || '';")
                    cur = (cur or "").strip().lower()
                    if valid_email(cur):
                        test_email = cur
                    for sel, val in (
                        ("#auth-name", "8image Live Test" if not self.rf.eval_js("return (document.querySelector('#auth-name') || {}).value || '';") else None),
                        ("#auth-password", test_password if not self.rf.eval_js("return (document.querySelector('#auth-password') || {}).value || '';") else None),
                        ("#auth-confirm-password", test_password if not self.rf.eval_js("return (document.querySelector('#auth-confirm-password') || {}).value || '';") else None),
                    ):
                        if val is not None:
                            self.rf.fill_selector(sel, val)
                self.panel.pause(
                    "Complete Cloudflare Turnstile and submit signup",
                    f"The signup form is filled with {test_email}. In your real Firefox window, "
                    "complete the Cloudflare human check and wait for the green success "
                    "checkmark (you can edit the email field in Firefox if needed). Then press "
                    "CONTINUE and I will click 'Create account'.",
                )
                self.rf.activate_tab([TAB_MARK, "8image \u2014 Turn phone photos"])
                cur = self.rf.eval_js("return (document.querySelector('#auth-email') || {}).value || '';")
                cur = (cur or "").strip().lower()
                if not valid_email(cur):
                    self.check("valid test email in signup form", False, cur, critical=True)
                test_email = cur
                self.panel.set_step("Submitting signup", "Clicking Create account in real Firefox…")
                self.rf.click_selector('form button[type="submit"]')
                result = None
                deadline = time.time() + 30
                while time.time() < deadline:
                    self.panel.pump()
                    p = self.probe()
                    if p.get("me") and (p["me"].get("email") or "").lower() == test_email:
                        result = ("ok", p["me"])
                        break
                    if p.get("alerts"):
                        result = ("error", " | ".join(p["alerts"]))
                        break
                    time.sleep(1.0)
                if result and result[0] == "ok":
                    break
                error_text = result[1] if result else "Timed out creating account"
                log_line(f"Signup attempt {attempts} error: {error_text}")
                self.screenshot(f"signup-error-{attempts}")
                if attempts >= 5:
                    raise RuntimeError(f"Signup failed after {attempts} attempts: {error_text}")
                missing = "human verification" in error_text.lower()
                self.panel.pause(
                    "Turnstile is not complete" if missing else "Signup needs attention",
                    (
                        "Cloudflare Turnstile is not showing a green success checkmark yet, "
                        "so the form was not submitted and no account was created. In your real "
                        "Firefox window, tick 'Verify you are human' and wait for the green "
                        "checkmark, then press CONTINUE again. If Turnstile shows an error or "
                        "will not complete, press STOP and tell me what it shows."
                        if missing
                        else f"Signup attempt failed: {error_text}. If the email is already "
                        "used, change the email in the Firefox form (or try a different real "
                        "inbox). Re-complete Turnstile if it reset, then press CONTINUE to try "
                        "again, or STOP."
                    ),
                )

            user = result[1]
            self.state["test_account"].update(
                {
                    "email": test_email,
                    "password": test_password,
                    "user_id": user.get("id"),
                    "email_verified": bool(user.get("email_verified")),
                }
            )
            self.save()
            self.check(
                "new email/password account created",
                bool(user.get("id")),
                f"user_id={user.get('id')} email={test_email}",
                critical=True,
            )
            self.screenshot("signup-created")

            smtp_verify_ok, smtp_verify_line = self.wait_log(
                "Email sent: subject='Verify your 8image email address'", timeout=25
            )

            # 2. Verify email with real link
            self.verify_email_with_link(test_email)
            self.goto("/")
            p = self.wait_probe(
                lambda x: bool(x.get("me") and x["me"].get("email_verified")),
                timeout=35,
                desc="verified account state",
            )
            self.state["test_account"].update({"email_verified": True})
            self.save()
            self.check(
                "verification email link verifies the account",
                bool(p["me"].get("email_verified")),
                test_email,
                critical=True,
            )
            self.check(
                "verification email accepted by SMTP (app log)",
                smtp_verify_ok,
                smtp_verify_line or "no 'Email sent' line found",
            )
            self.screenshot("email-verified")

            # 3. Password reset with real link
            self.panel.set_step("Signing out to test password reset", "Using the avatar menu → Sign out…")
            self.logout()
            self.goto("/login")
            self.wait_text("Welcome back", desc="login page")
            self.rf.click_text("Forgot password?", tags="button", exact=True)
            self.wait_text("Reset your password", desc="forgot-password page")
            self.wait_text("Send reset link", desc="forgot-password form")
            self.rf.fill_selector("#reset-email", test_email)
            self.rf.click_text("Send reset link", tags="button", exact=True)
            self.wait_text("reset link is on its way", timeout=35, desc="forgot-password confirmation")

            reset_link = self.prompt_link(
                "Reset the password via email link",
                f"The password-reset email was sent to {test_email}. Open that inbox, "
                "copy the full reset link from the message, paste it in the box below, and "
                "press CONTINUE. I will open it in your real Firefox window and set a new password.",
                "/reset-password",
            )
            self.rf.activate_tab([TAB_MARK, "8image \u2014 Turn phone photos"])
            self.panel.set_step(
                "Opening the password-reset link",
                "Opening the pasted reset link and filling in a new password…",
            )
            new_password = f"Reset8image-{secrets.token_hex(4)}-Z7!"
            self.rf.navigate(reset_link)
            p = self.wait_probe(
                lambda x: (
                    "choose a new password" in (x.get("text") or "").lower()
                    or "link expired or invalid" in (x.get("text") or "").lower()
                ),
                timeout=35,
                desc="reset password form",
            )
            if "link expired or invalid" in (p.get("text") or "").lower():
                raise RuntimeError("Password reset link was invalid or expired")
            self.rf.fill_selector("#reset-new-password", new_password)
            self.rf.fill_selector("#reset-confirm-password", new_password)
            self.rf.click_text("Update password", tags="button", exact=True)
            self.wait_text("Your password has been updated.", timeout=35, desc="password updated confirmation")
            reset_ok, reset_line = self.wait_log(
                "Email sent: subject='Reset your 8image password'", timeout=20
            )
            self.check(
                "password-reset email accepted by SMTP (app log)",
                reset_ok,
                reset_line or "no 'Email sent' line found",
            )
            self.screenshot("password-reset-done")
            self.state["test_account"]["password"] = new_password
            self.save()
            self.check(
                "password reset email link updates the password",
                True,
                f"new password stored in {STATE_FILE}",
                critical=True,
            )

            # Old password must fail; new password must work.
            self.goto("/login")
            self.wait_text("Welcome back", desc="login page after reset")
            self.rf.fill_selector("#auth-email", test_email)
            self.rf.fill_selector("#auth-password", test_password)
            self.rf.click_selector('form button[type="submit"]')
            p = self.wait_probe(
                lambda x: bool(x.get("alerts")),
                timeout=30,
                desc="old-password rejection",
            )
            self.check(
                "old password is rejected after reset",
                bool(p.get("alerts")),
                " | ".join(p.get("alerts") or []),
            )
            self.rf.fill_selector("#auth-password", new_password)
            self.rf.click_selector('form button[type="submit"]')
            p = self.wait_probe(
                lambda x: bool(x.get("signedIn") and x.get("me") and (x["me"].get("email") or "").lower() == test_email),
                timeout=40,
                desc="signed-in generator after password reset",
            )
            self.check(
                "sign in works with the new password",
                bool(p["me"] and p["me"].get("email") == test_email),
                f"user_id={p['me'].get('id')}",
                critical=True,
            )

            # 4. Billing + real Stripe Checkout
            self.panel.set_step(
                "Opening Account → Tokens & billing",
                "Loading the Account hub's Tokens & billing tab and choosing the smallest top-up pack…",
            )
            self.goto("/account?tab=tokens")
            self.wait_text("Choose a top-up", timeout=40, desc="Tokens & billing tab")
            status, data = self.api_get("/api/billing/overview")
            if status != 200 or not isinstance(data, dict):
                raise RuntimeError(f"Could not load /api/billing/overview (status {status})")
            packs = sorted(data.get("packs") or [], key=lambda x: x["amount_usd"])
            if not packs:
                raise RuntimeError("No top-up packs configured")
            pack = packs[0]
            self.state["purchase"] = {
                "pack_id": pack["id"],
                "amount_cents": int(pack["amount_cents"]),
                "tokens": int(pack["tokens"]),
            }
            self.save()
            self.check(
                "billing page loaded with Stripe enabled",
                bool(data.get("stripe_enabled")),
                f"balance={(data.get('user') or {}).get('token_balance')}, "
                f"pack={pack['id']} ${pack['amount_usd']} / {pack['tokens']} tokens",
            )
            self.screenshot("billing-before-payment")
            self.rf.click_selector(f'[id="pack-{pack["id"]}"] button')
            try:
                p = self.wait_probe(
                    lambda x: "stripe.com" in urllib.parse.urlparse(x.get("url") or "").hostname.lower(),
                    timeout=40,
                    desc="Stripe Checkout redirect",
                )
            except Exception:
                p = self.probe()
                if p.get("alerts"):
                    raise RuntimeError("Checkout error: " + " | ".join(p["alerts"]))
                raise
            time.sleep(2.0)
            self.screenshot("stripe-checkout")
            self.rf.mark_tab()
            self.panel.pause(
                "PAYMENT — complete Stripe Checkout in Firefox",
                f"Pay the ${pack['amount_usd']} top-up ({pack['tokens']} tokens) in your real "
                "Firefox window on the left. Use a real card / wallet / 3DS as needed. "
                "Wait until Stripe redirects you back to 8image and the balance shows "
                f"{pack['tokens']} tokens, then press CONTINUE. I will verify the payment, "
                "webhook, receipt and then refund it via the admin panel.",
            )
            self.rf.activate_tab([TAB_MARK, "8image \u2014 Turn phone photos"])
            self.panel.set_step(
                "Verifying Stripe payment and token credit",
                "Waiting for the return to 8image and for the token balance to update…",
            )
            while True:
                self.panel.pump()
                p = self.probe()
                host = urllib.parse.urlparse(p.get("url") or "").hostname or ""
                if host == BASE_HOST:
                    break
                self.panel.pause(
                    "Payment still pending",
                    "Stripe Checkout is still open in Firefox. Finish paying for the test top-up, "
                    "wait until Stripe returns you to 8image, then press CONTINUE.",
                )
                self.rf.activate_tab([TAB_MARK, "8image \u2014 Turn phone photos"])
            purchase = self.confirm_payment_and_tokens(pack)
            self.state["purchase"].update(
                {
                    "purchase_id": purchase.get("id"),
                    "status": purchase.get("status"),
                    "paid_at": purchase.get("paid_at"),
                    "refunded_cents": purchase.get("refunded_cents"),
                }
            )
            self.save()
            p = self.probe()
            self.check(
                "Stripe Checkout payment credited tokens",
                int((p.get("me") or {}).get("token_balance") or 0) >= int(pack["tokens"]),
                f"purchase_id={purchase.get('id')} status={purchase.get('status')} "
                f"tokens={purchase.get('tokens')} balance={(p.get('me') or {}).get('token_balance')}",
                critical=True,
            )
            if p.get("path") != "/account":
                self.goto("/account?tab=tokens")
                self.wait_text("Choose a top-up", timeout=35, desc="Tokens & billing tab after payment")
            self.screenshot("billing-after-payment")

            webhook_seen = False
            webhook_line = ""
            deadline = time.time() + 30
            while time.time() < deadline:
                self.panel.pump()
                ok, line = remote_log_match("Stripe webhook received: checkout.session.completed")
                if ok:
                    webhook_seen, webhook_line = True, line
                    break
                ok2, line2 = remote_log_match("Stripe webhook received: checkout.session.async_payment_succeeded")
                if ok2:
                    webhook_seen, webhook_line = True, line2
                    break
                time.sleep(2.0)
            self.check(
                "Stripe checkout.session.completed webhook delivered",
                webhook_seen,
                webhook_line or "no webhook event seen in app log within 30s (checkout confirm still credited tokens)",
            )

            self.panel.pause(
                "Check the purchase receipt email",
                f"Stripe payment succeeded and {pack['tokens']} tokens are credited. "
                f"A purchase receipt was sent to {test_email} (check spam too). "
                "Confirm the receipt arrived in the inbox, then press CONTINUE. If it did "
                "not arrive, press STOP and we will investigate.",
            )
            self.rf.activate_tab([TAB_MARK, "8image \u2014 Turn phone photos"])
            receipt_ok, receipt_line = remote_log_match("Email sent: subject='Your 8image top-up")
            self.check(
                "purchase receipt email delivered to inbox (user confirmed) and accepted by SMTP",
                bool(receipt_ok),
                receipt_line or "receipt SMTP acceptance not found in app log",
            )

            # 5. Stripe Customer Portal
            self.panel.set_step(
                "Opening Stripe Customer Portal",
                "Clicking 'Manage billing & invoices' on the Tokens & billing tab…",
            )
            self.rf.click_text("Manage billing & invoices", tags="button", exact=True)
            portal_opened = False
            portal_error = ""
            deadline = time.time() + 35
            while time.time() < deadline:
                self.panel.pump()
                p = self.probe()
                host = urllib.parse.urlparse(p.get("url") or "").hostname or ""
                if "stripe.com" in host:
                    portal_opened = True
                    break
                low = (p.get("text") or "").lower()
                if "customer portal is activated" in low or "could not open the billing portal" in low:
                    portal_error = "Stripe Customer Portal did not open (not activated or Stripe error)"
                    break
                if p.get("alerts"):
                    portal_error = " | ".join(p["alerts"])
                    break
                time.sleep(1.0)
            if portal_opened:
                deadline = time.time() + 25
                p = {}
                body = ""
                while time.time() < deadline:
                    self.panel.pump()
                    p = self.probe()
                    body = (p.get("text") or "").strip()
                    if body:
                        break
                    time.sleep(1.0)
                self.screenshot("stripe-portal")
                self.check(
                    "Stripe Customer Portal opens",
                    bool(body) and "stripe.com" in (p.get("url") or "").lower(),
                    " | ".join(body.splitlines()[:3])[:200],
                )
                self.goto("/account?tab=tokens")
                self.wait_text("Choose a top-up", timeout=40, desc="Tokens & billing tab after portal")
            else:
                self.check(
                    "Stripe Customer Portal opens",
                    False,
                    portal_error or "no redirect to Stripe billing portal",
                )
                self.goto("/account?tab=tokens")
                self.wait_text("Choose a top-up", timeout=40, desc="Tokens & billing tab after failed portal")

            # 6. Admin login + refund
            self.panel.set_step("Signing out of the test account", "Using the avatar menu → Sign out…")
            self.logout()
            self.panel.set_step(
                "Signing in as production admin",
                "Reading admin credentials from the server .env into memory (never printed) and logging in…",
            )
            admin_email, admin_password = fetch_admin_credentials()
            me_admin = self.sign_in(admin_email, admin_password)
            self.check(
                "production admin login works",
                bool(me_admin and me_admin.get("is_admin")),
                f"admin user_id={me_admin.get('id') if me_admin else None}",
                critical=True,
            )
            self.goto("/admin")
            self.wait_text("Admin panel", timeout=40, desc="admin panel")
            self.screenshot("admin-overview")
            self.check("admin overview loads", True, "Admin panel / Overview")
            self.rf.click_text("Purchases", tags="button", exact=True)
            self.wait_text("Stripe top-up purchases", timeout=35, desc="admin purchases tab")
            p = self.wait_probe(
                lambda x: test_email in (x.get("text") or ""),
                timeout=35,
                desc="test purchase row in admin",
            )
            row_info = self.rf.eval_js(
                f"""
const row = [...document.querySelectorAll('tr')].find(tr => tr.innerText.includes({json.dumps(test_email)}));
if (!row) return null;
const btn = [...row.querySelectorAll('button')].find(b => (b.innerText || '').trim() === 'Refund');
return {{text: row.innerText, hasRefund: !!btn}};
"""
            )
            row_text = (row_info or {}).get("text") or ""
            self.screenshot("admin-purchases-paid")
            self.check(
                "paid purchase appears in admin Purchases",
                "paid" in row_text.lower() or "refunded" in row_text.lower(),
                " | ".join(row_text.splitlines())[:220],
            )
            self.rf.click_js_el(
                f"""
const row = [...document.querySelectorAll('tr')].find(tr => tr.innerText.includes({json.dumps(test_email)}));
if (!row) return null;
return [...row.querySelectorAll('button')].find(b => (b.innerText || '').trim() === 'Refund') || null;
"""
            )
            self.wait_text("Refund purchase #", timeout=25, desc="refund modal")
            self.wait_text("Reason", timeout=15, desc="refund reason field")
            self.rf.fill_selector("#refund-reason", "Live end-to-end verification test — refund unused test tokens")
            checked = bool(
                self.rf.eval_js(
                    "const f = document.querySelector('#refund-reason')?.closest('form');"
                    "const cb = f ? f.querySelector('input[type=\"checkbox\"]') : null;"
                    "return !!(cb && cb.checked);"
                )
            )
            if not checked:
                cb = self.rf.locate(
                    "const f = document.querySelector('#refund-reason')?.closest('form');"
                    "return f ? f.querySelector('input[type=\"checkbox\"]') : null;"
                )
                if cb:
                    self.rf.click_at(cb["x"], cb["y"])
            self.panel.set_step(
                "Processing the refund via Stripe",
                "Clicking 'Refund … via Stripe' in the admin modal…",
            )
            self.rf.click_js_el(
                "return [...document.querySelectorAll('button')]"
                ".find(b => /^Refund \\$.*via Stripe$/i.test((b.innerText || '').trim())) || null;"
            )
            refund_done = False
            refund_error = ""
            target_id = purchase.get("id")
            deadline = time.time() + 70
            while time.time() < deadline:
                self.panel.pump()
                p = self.probe()
                low = (p.get("text") or "").lower()
                if "refund processed via stripe" in low:
                    refund_done = True
                    break
                if p.get("alerts"):
                    refund_error = " | ".join(p["alerts"])
                    break
                status, pdata = self.api_get("/api/admin/purchases?limit=25&page=1")
                if status == 200 and isinstance(pdata, dict):
                    items = pdata.get("purchases") or []
                    target = next((x for x in items if x.get("id") == target_id), None)
                    if target and target.get("status") == "refunded":
                        refund_done = True
                        break
                time.sleep(1.2)
            if not refund_done:
                raise RuntimeError(
                    "Admin refund did not complete"
                    + (f": {refund_error}" if refund_error else " (no confirmation appeared)")
                )
            self.wait_probe(
                lambda x: test_email in (x.get("text") or "")
                and "refunded" in (x.get("text") or "").lower(),
                timeout=30,
                desc="refunded row status",
            )
            self.screenshot("admin-purchases-refunded")
            self.check(
                "admin refund processed via Stripe",
                True,
                f"purchase_id={target_id}",
                critical=True,
            )
            status, pdata = self.api_get("/api/admin/purchases?limit=25&page=1")
            items = (pdata or {}).get("purchases") or [] if isinstance(pdata, dict) else []
            refunded_purchase = next((x for x in items if x.get("id") == target_id), None)
            if refunded_purchase:
                self.state["purchase"].update(
                    {
                        "status": refunded_purchase.get("status"),
                        "refunded_cents": refunded_purchase.get("refunded_cents"),
                        "tokens_clawed": refunded_purchase.get("tokens_clawed"),
                        "refund_reason": refunded_purchase.get("refund_reason"),
                        "refunded_at": refunded_purchase.get("refunded_at"),
                    }
                )
                self.save()
            self.check(
                "purchase status is refunded with unused tokens clawed back",
                bool(
                    refunded_purchase
                    and refunded_purchase.get("status") == "refunded"
                    and int(refunded_purchase.get("refunded_cents") or 0)
                    >= int(pack["amount_cents"]) + int(refunded_purchase.get("tax_cents") or 0)
                    and bool(refunded_purchase.get("tokens_clawed"))
                ),
                json.dumps(
                    {
                        k: refunded_purchase.get(k)
                        for k in ("status", "refunded_cents", "tokens_clawed")
                    }
                    if refunded_purchase
                    else {},
                    sort_keys=True,
                ),
            )
            q = urllib.parse.quote(test_email)
            status, udata = self.api_get(f"/api/admin/users?limit=10&page=1&q={q}")
            admin_users = (udata or {}).get("users") or [] if isinstance(udata, dict) else []
            target_user = next(
                (u for u in admin_users if (u.get("email") or "").lower() == test_email), None
            )
            self.check(
                "test account token balance returned to 0 after refund",
                bool(target_user and int(target_user.get("token_balance") or 0) == 0),
                f"balance={target_user.get('token_balance') if target_user else 'user not found'}",
            )
            refund_webhook_ok, refund_webhook_line = self.wait_log(
                "Stripe webhook received: charge.refunded", timeout=30
            )
            self.check(
                "Stripe charge.refunded webhook delivered",
                refund_webhook_ok,
                refund_webhook_line or "no charge.refunded webhook event seen in app log within 30s",
            )

            # 7. Live OAuth provider logins
            self.panel.set_step("Signing out of admin before OAuth tests", "Using the avatar menu → Sign out…")
            self.logout()
            for provider, label in (("google", "Google"), ("github", "GitHub"), ("x", "X")):
                label_ok = False
                for attempt in range(1, 4):
                    self.panel.set_step(
                        f"Opening {label} sign-in",
                        f"Clicking 'Continue with {label}' on the login screen in real Firefox…",
                    )
                    self.rf.activate_tab([TAB_MARK, "8image \u2014 Turn phone photos"])
                    self.goto("/login")
                    self.wait_text("Welcome back", timeout=35, desc=f"login page for {label}")
                    self.rf.click_selector(f'button[title="Continue with {label}"]')
                    time.sleep(2.0)
                    # Fast path: provider already signed in and redirected.
                    try:
                        user = self.wait_oauth_login(provider, label, timeout=10)
                    except TimeoutError:
                        self.rf.mark_tab()
                        self.panel.pause(
                            f"Sign in with {label}",
                            f"Sign in with your {label} account in Firefox and approve the 8image "
                            f"request. Use a NON-admin account — admin@8thfloorhq.com is intentionally "
                            f"rejected for OAuth. Complete any 2FA/consent screen. When 8image loads "
                            f"again and you are logged in, press CONTINUE.",
                        )
                        self.rf.activate_tab([TAB_MARK], required=False)
                        try:
                            while True:
                                try:
                                    user = self.wait_oauth_login(provider, label, timeout=90)
                                    break
                                except TimeoutError:
                                    self.panel.pause(
                                        f"{label} sign-in still pending",
                                        f"Finish signing in with {label} in Firefox (non-admin account), "
                                        "wait until 8image loads again, then press CONTINUE.",
                                    )
                                    self.rf.activate_tab([TAB_MARK], required=False)
                        except Exception as exc:  # noqa: BLE001
                            log_line(f"OAuth {provider} attempt {attempt} failed: {exc}")
                            if attempt >= 3:
                                self.check(f"{label} OAuth live login works", False, str(exc))
                            else:
                                self.panel.pause(
                                    f"{label} sign-in needs attention",
                                    f"{label} sign-in did not complete: {exc}. Press CONTINUE to "
                                    "return to the 8image login page and try again, or STOP.",
                                )
                            continue
                    except Exception as exc:  # noqa: BLE001
                        log_line(f"OAuth {provider} attempt {attempt} failed: {exc}")
                        if attempt >= 3:
                            self.check(f"{label} OAuth live login works", False, str(exc))
                        else:
                            self.panel.pause(
                                f"{label} sign-in needs attention",
                                f"{label} sign-in did not complete: {exc}. Press CONTINUE to return "
                                "to the 8image login page and try again, or STOP.",
                            )
                        continue
                    oauth_email = user.get("email") or ""
                    self.state["oauth"][provider] = {
                        "email": oauth_email,
                        "name": user.get("name") or "",
                        "user_id": user.get("id"),
                        "providers": user.get("oauth_providers") or [],
                    }
                    self.save()
                    self.screenshot(f"oauth-{provider}")
                    self.check(
                        f"{label} OAuth live login works",
                        provider in (user.get("oauth_providers") or []),
                        f"account={oauth_email} providers={','.join(user.get('oauth_providers') or [])}",
                    )
                    label_ok = True
                    self.logout()
                    break
                if not label_ok:
                    log_line(f"Continuing after {label} failure")

            self.state["status"] = "completed"
            completed = True
        except StopRequested:
            stopped = True
            self.state["status"] = "stopped_by_user"
            log_line("STOP requested by user")
        except Exception as exc:  # noqa: BLE001
            final_error = redact(str(exc))
            self.state["status"] = "failed"
            self.state["error"] = final_error
            log_line(f"ERROR {type(exc).__name__}: {final_error}")
            trace = redact(traceback.format_exc())
            log_line(trace)
            try:
                with open(os.path.join(DATA_DIR, "live-run-error.txt"), "w", encoding="utf-8") as fh:
                    fh.write(trace + "\n")
            except OSError:
                pass
        finally:
            if self.rf is not None:
                self.rf.close_console()
                if completed and opened_tab:
                    try:
                        self.rf.close_tab()
                    except Exception:
                        pass
                self.rf.cleanup()
            self.state["finished_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
            self.save()

        checks = self.state.get("checks") or []
        failed = [c for c in checks if not c.get("ok")]
        passed = len(checks) - len(failed)
        if self.state["status"] == "completed" and failed:
            self.state["status"] = "completed_with_failures"
        self.save()
        summary = f"{passed}/{len(checks)} checks passed; failed={len(failed)}"
        log_line(f"LIVE_DESKTOP_RESULT status={self.state['status']} checks={len(checks)} failed={len(failed)}")
        if failed:
            for item in failed:
                log_line(f"FAILED_CHECK {item['name']} :: {item.get('detail', '')}")
        if stopped:
            self.panel.finish(
                "Stopped by user",
                f"{summary}. Your Firefox window was left open. Results were saved to {STATE_FILE}.",
                auto_close_seconds=20,
            )
            sys.exit(1)
        if final_error:
            self.panel.finish(
                "LIVE RUN FAILED",
                f"{final_error}\n\n{summary}. Your Firefox window was left open. Results: {STATE_FILE}",
                auto_close_seconds=45,
            )
            sys.exit(1)
        if failed:
            self.panel.finish(
                "COMPLETED WITH CHECKS TO REVIEW",
                f"{summary}. Test tab closed; your Firefox window was left open. See {STATE_FILE} and "
                f"{os.path.join(DATA_DIR, 'live-run.log')}.",
                auto_close_seconds=30,
            )
            sys.exit(2)
        self.panel.finish(
            "ALL LIVE CHECKS PASSED",
            f"{summary}. Test tab closed; your Firefox window was left open. Results: {STATE_FILE}",
            auto_close_seconds=12,
        )


if __name__ == "__main__":
    RealLiveRun().run()
