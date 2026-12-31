"""Headed Firefox walkthrough for the 2/3 browser + 1/3 terminal desktop layout.

Runs against tests/e2e_server.py on :5566 and shows real browser interactions
while a persistent ``CURRENT STEP: ...`` banner sits in the right-hand panel.
The browser window is positioned at 0,0,1273x1032 and never fullscreen, so the
taskbar stays visible and the right third of the screen remains usable.
"""

import ctypes
import os
import re
import sys
import time
import tkinter as tk
from ctypes import wintypes
from urllib.parse import urlparse

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import config  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

BASE = os.environ.get("E2E_BASE", "http://127.0.0.1:5566").rstrip("/")
SAMPLE = os.path.join(ROOT, "frontend", "public", "samples", "street-before.webp")
SHOTS = os.path.join(ROOT, "tools", "ui_screenshots")
os.makedirs(SHOTS, exist_ok=True)

SCREEN_W, SCREEN_H = 1920, 1080
TASKBAR_H = 48
PANEL_X = 1273
LEFT_W = PANEL_X
LEFT_H = SCREEN_H - TASKBAR_H


class Banner:
    def __init__(self):
        self.root = tk.Tk()
        self.root.overrideredirect(True)
        self.root.geometry(f"{SCREEN_W - PANEL_X}x88+{PANEL_X}+0")
        self.root.configure(bg="#050505")
        self.root.attributes("-topmost", True)
        frame = tk.Frame(self.root, bg="#050505", highlightbackground="#f97316", highlightthickness=2)
        frame.pack(fill="both", expand=True)
        tk.Label(
            frame,
            text="CURRENT STEP:",
            bg="#050505",
            fg="#f97316",
            font=("Segoe UI", 10, "bold"),
            anchor="w",
        ).pack(fill="x", padx=14, pady=(10, 0))
        self.label = tk.Label(
            frame,
            text="Starting desktop walkthrough...",
            bg="#050505",
            fg="#ffffff",
            font=("Segoe UI", 14, "bold"),
            anchor="w",
            justify="left",
            wraplength=SCREEN_W - PANEL_X - 36,
        )
        self.label.pack(fill="x", padx=14, pady=(2, 10))
        self.root.update()

    def set(self, text):
        self.label.config(text=text)
        self.root.update_idletasks()
        self.root.update()
        print(f"CURRENT STEP: {text}", flush=True)

    def close(self):
        try:
            self.root.destroy()
        except Exception:
            pass


def _windows():
    user32 = ctypes.windll.user32
    result = []
    proc_type = ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)

    def callback(hwnd, _lparam):
        if not user32.IsWindowVisible(hwnd):
            return True
        length = user32.GetWindowTextLengthW(hwnd)
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        pid = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        result.append((int(hwnd), buf.value, int(pid.value)))
        return True

    user32.EnumWindows(proc_type(callback), 0)
    return result


def move_new_firefox_window(existing_handles, timeout=12.0):
    deadline = time.time() + timeout
    target = None
    while time.time() < deadline:
        for hwnd, title, pid in _windows():
            if hwnd in existing_handles:
                continue
            if "8image" in title.lower():
                target = (hwnd, title, pid)
                break
        if target:
            break
        time.sleep(0.25)
    if not target:
        raise RuntimeError("Could not locate the new headed Firefox window")
    hwnd, title, pid = target
    user32 = ctypes.windll.user32
    user32.ShowWindow(hwnd, 9)  # SW_RESTORE
    user32.SetWindowPos(
        hwnd,
        -1,  # HWND_TOP
        0,
        0,
        LEFT_W,
        LEFT_H,
        0x0040,  # SWP_SHOWWINDOW
    )
    user32.SetForegroundWindow(hwnd)
    rect = wintypes.RECT()
    user32.GetWindowRect(hwnd, ctypes.byref(rect))
    bounds = (rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top)
    if bounds[0] < 0 or bounds[1] < 0 or bounds[2] > LEFT_W + 20 or bounds[3] > LEFT_H + 20:
        raise RuntimeError(f"Unexpected window bounds after placement: {bounds}")
    if bounds[3] + bounds[1] > SCREEN_H - TASKBAR_H + 2:
        raise RuntimeError(f"Window would cover the taskbar: {bounds}")
    print(f"WINDOW_PLACED title={title!r} pid={pid} bounds={bounds}", flush=True)
    return bounds


def main():
    banner = Banner()
    errors = []
    existing = {hwnd for hwnd, _title, _pid in _windows()}
    results = []

    def step(text):
        banner.set(text)

    with sync_playwright() as p:
        browser = p.firefox.launch(headless=False)
        try:
            context = browser.new_context(
                viewport={"width": 1230, "height": 920},
                accept_downloads=True,
                locale="en-US",
            )
            page = context.new_page()
            page.on("pageerror", lambda err: errors.append(str(err)))

            step("1/8 Opening the public landing page")
            page.goto(BASE + "/", wait_until="networkidle")
            try:
                bounds = move_new_firefox_window(existing)
                results.append(("browser window positioned left 2/3 without fullscreen", True, str(bounds)))
            except Exception as exc:
                results.append(("browser window positioned left 2/3 without fullscreen", False, str(exc)))
                print("WINDOW_PLACEMENT_ERROR", exc, flush=True)
            page.wait_for_timeout(1600)
            page.screenshot(path=os.path.join(SHOTS, "desktop-01-landing.png"))

            step("2/8 Signing in as the seeded paid customer")
            page.goto(BASE + "/login", wait_until="networkidle")
            page.locator("#auth-email").fill("pwuser@example.com")
            page.locator("#auth-password").fill("TestPass1!")
            page.locator("form").get_by_role("button", name="Sign in", exact=True).click()
            page.wait_for_function("() => location.pathname === '/'", timeout=15000)
            page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=10000)
            page.wait_for_timeout(1200)

            step("3/8 Uploading a phone photo")
            page.locator('input[type="file"]').set_input_files(SAMPLE)
            page.get_by_text("Photo ready ✓").wait_for(timeout=8000)
            page.wait_for_timeout(1300)

            step("4/8 Enhancing the photo (mock Kie response)")
            page.get_by_role("button", name="Enhance to 8K", exact=True).click()
            page.locator('img[alt="Enhanced"]').first.wait_for(state="visible", timeout=30000)
            page.get_by_text("Enhanced at 8K", exact=False).first.wait_for(timeout=10000)
            page.wait_for_timeout(1800)

            step("5/8 Editor: rotating 37° and applying Instagram 1080×1080")
            page.get_by_test_id("open-editor").click()
            page.get_by_role("dialog", name="Edit and crop image").wait_for(state="visible", timeout=5000)
            page.get_by_test_id("editor-rotation").evaluate(
                """(el) => {
                    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
                    setter.call(el, '37');
                    el.dispatchEvent(new Event('input', { bubbles: true }));
                    el.dispatchEvent(new Event('change', { bubbles: true }));
                }"""
            )
            page.get_by_test_id("editor-preset").select_option("instagram-post")
            page.wait_for_timeout(1500)
            page.screenshot(path=os.path.join(SHOTS, "desktop-02-editor.png"))
            page.get_by_test_id("editor-export-platform").click()
            page.wait_for_timeout(400)
            page.get_by_test_id("editor-apply").click()
            page.get_by_role("dialog", name="Edit and crop image").wait_for(state="detached", timeout=5000)
            page.get_by_text("Instagram Post · 1080 × 1080 px · 37°", exact=False).wait_for(timeout=5000)
            page.wait_for_timeout(1400)

            step("6/8 Saving the edit and opening History")
            page.get_by_role("button", name="Save edit to History", exact=True).click()
            page.get_by_text("Saved “Instagram Post”", exact=False).wait_for(timeout=8000)
            page.locator("header").get_by_role("button", name="My photos", exact=True).click()
            page.get_by_role("heading", name="My photos", exact=True).wait_for(timeout=10000)
            page.get_by_text("Saved edits (1)", exact=False).wait_for(timeout=10000)
            page.wait_for_timeout(1600)
            page.screenshot(path=os.path.join(SHOTS, "desktop-03-history.png"))

            step("7/8 Opening the Account hub's Tokens & billing tab")
            page.goto(BASE + "/account?tab=tokens", wait_until="networkidle")
            page.get_by_role("heading", name="Your account", exact=True).wait_for(timeout=8000)
            page.wait_for_timeout(1600)
            page.screenshot(path=os.path.join(SHOTS, "desktop-04-billing.png"))

            step("8/8 Admin dashboard and pending showcase entry")
            page.locator('header [data-testid="account-menu-button"]').click()
            page.locator('[data-testid="account-menu-signout"]').click()
            page.locator("header").get_by_role("button", name="Sign in", exact=True).wait_for(timeout=10000)
            page.goto(BASE + "/login", wait_until="networkidle")
            admin_email, admin_password = config.admin_credentials()
            page.locator("#auth-email").fill(admin_email)
            page.locator("#auth-password").fill(admin_password)
            page.locator("form").get_by_role("button", name="Sign in", exact=True).click()
            page.wait_for_function("() => location.pathname === '/'", timeout=15000)
            page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=10000)
            page.goto(BASE + "/admin", wait_until="networkidle")
            page.get_by_role("button", name="Overview", exact=True).wait_for(timeout=8000)
            page.get_by_text("Total users", exact=True).wait_for(timeout=8000)
            page.wait_for_timeout(1300)
            page.get_by_role("button", name=re.compile("^Community")).first.click()
            page.get_by_text("Community moderation", exact=False).wait_for(timeout=8000)
            page.get_by_text("Jamie", exact=False).first.wait_for(timeout=8000)
            page.wait_for_timeout(1600)
            page.screenshot(path=os.path.join(SHOTS, "desktop-05-admin-showcase.png"))

            results.append(("walkthrough completed without uncaught page errors", not errors, str(errors)))
            context.close()
        finally:
            browser.close()

    banner.set("Walkthrough complete — closing test window")
    time.sleep(1.0)
    banner.close()
    failed = 0
    for name, ok, detail in results:
        print(("PASS " if ok else "FAIL ") + name + (f" :: {detail}" if detail and not ok else ""), flush=True)
        if not ok:
            failed += 1
    print(f"DESKTOP_WALKTHROUGH checks={len(results)} failed={failed}", flush=True)
    if failed or errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
