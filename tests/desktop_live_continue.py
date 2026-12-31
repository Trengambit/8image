"""Resume the live production walkthrough after the verified payment + receipt.

Run only after tests/desktop_live_checks.py reached the receipt-confirmation
step for a paid purchase. It keeps the existing state/checks, then continues:
Stripe Customer Portal -> admin refund -> Google/GitHub/X OAuth sign-ins.
"""
from __future__ import annotations

import json
import os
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
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import live_ui  # noqa: E402
from live_ui import (  # noqa: E402
    BASE,
    DATA_DIR,
    STATE_FILE,
    StopRequested,
    fetch_admin_credentials,
    log_line,
    public_health,
    redact,
    remote_log_match,
)
from desktop_live_checks import BASE_HOST, RealLiveRun  # noqa: E402
from real_firefox import TAB_MARK, RealFirefox  # noqa: E402


class ContinueRun(RealLiveRun):
    def __init__(self) -> None:
        super().__init__()
        with open(STATE_FILE, "r", encoding="utf-8") as fh:
            self.prior_state = json.load(fh)
        self.state = self.prior_state
        self.shot_index = len(self.state.get("screenshots") or [])
        self.panel.step_label.configure(text="Ready to resume")
        self.panel.detail_label.configure(
            text="Click START to continue from the receipt: portal, admin refund, OAuth."
        )
        self.panel.log("Resuming after payment/receipt confirmation.", "info")

    def update_check(self, name: str, ok: bool, detail: str) -> None:
        changed = False
        for item in self.state.setdefault("checks", []):
            if item.get("name") == name:
                item["ok"] = bool(ok)
                item["detail"] = redact(detail)
                changed = True
        if changed:
            log_line(("CHECK PASS " if ok else "CHECK FAIL ") + name + f" :: {detail}")
            self.panel.log(("PASS  " if ok else "FAIL  ") + name, "ok" if ok else "fail")
            self.save()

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
        self.state["resumed_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        self.save()

        final_error = None
        stopped = False
        completed = False
        try:
            acct = self.state.get("test_account") or {}
            purchase_state = self.state.get("purchase") or {}
            test_email = (acct.get("email") or "").lower()
            pack = {
                "id": purchase_state.get("pack_id"),
                "amount_cents": int(purchase_state.get("amount_cents") or 0),
                "tokens": int(purchase_state.get("tokens") or 0),
            }
            target_id = purchase_state.get("purchase_id")
            if not test_email or not target_id:
                raise RuntimeError("No paid test purchase found in state; run the main script first")
            health = public_health()
            if health.get("status") != "ok":
                raise RuntimeError(f"production health is not ok: {health}")
            log_line(f"RESUME purchase_id={target_id} email={test_email}")

            self.rf = RealFirefox(log_fn=log_line)
            bounds = self.rf.bounds()
            log_line(f"REAL_FIREFOX hwnd={self.rf.hwnd} bounds={bounds}")
            self.rf.activate_tab([TAB_MARK, "8image \u2014 Turn phone photos"])
            self.goto("/account?tab=tokens")
            self.wait_text("Choose a top-up", timeout=45, desc="Tokens & billing tab")
            p = self.probe()
            me = p.get("me") or {}
            if (me.get("email") or "").lower() != test_email:
                raise RuntimeError(f"Tokens & billing tab is signed in as {me.get('email')!r}, expected {test_email!r}")
            if int(me.get("token_balance") or 0) < pack["tokens"]:
                raise RuntimeError(
                    f"Test account balance is {me.get('token_balance')}, expected >= {pack['tokens']}"
                )

            webhook_ok, webhook_line = remote_log_match(
                "Stripe webhook received: checkout.session.completed"
            )
            if webhook_ok:
                self.update_check(
                    "Stripe checkout.session.completed webhook delivered",
                    True,
                    webhook_line + " (production signing secret rotated; event retried to fixed endpoint)",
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
                self.rf.activate_tab([TAB_MARK, "8image \u2014 Turn phone photos"], required=False)
                self.goto("/account?tab=tokens")
                self.wait_text("Choose a top-up", timeout=40, desc="Tokens & billing tab after portal")
            else:
                self.check(
                    "Stripe Customer Portal opens",
                    False,
                    portal_error or "no redirect to Stripe billing portal",
                )
                self.rf.activate_tab([TAB_MARK, "8image \u2014 Turn phone photos"], required=False)
                self.goto("/account?tab=tokens")
                self.wait_text("Choose a top-up", timeout=40, desc="Tokens & billing tab after failed portal")

            # 6. Admin login + refund
            self.panel.set_step("Signing out of the test account", "Using the header Sign out button…")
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
            self.rf.fill_selector(
                "#refund-reason",
                "Live end-to-end verification test — refund unused test tokens",
            )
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
                "Stripe webhook received: charge.refunded", timeout=35
            )
            self.check(
                "Stripe charge.refunded webhook delivered",
                refund_webhook_ok,
                refund_webhook_line or "no charge.refunded webhook event seen in app log within 35s",
            )

            # 7. Live OAuth provider logins
            self.panel.set_step("Signing out of admin before OAuth tests", "Using the header Sign out button…")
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
                if completed:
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
    ContinueRun().run()
