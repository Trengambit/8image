"""Drive the user's real, already-open Google Chrome window with OS input.

No Playwright, no WebDriver, no headless browser. Chrome's existing DevTools
device emulation is used for mobile viewports, clicks/taps are real Windows
mouse/keyboard events, and DOM values are read through Chrome's Console drawer
using `copy(JSON.stringify(...))`.
"""
from __future__ import annotations

import json
import secrets
import time

import pyautogui
import pyperclip
from PIL import ImageGrab

import windows_input as ui

pyautogui.PAUSE = 0.05

# Device picker rows in the DevTools device toolbar (left 2/3 Chrome window).
DEVICE_PICKER_FIELD = (300, 98)
DEVICE_ROWS = {
    "responsive": (300, 125),
    "iphone_se": (285, 168),
    "iphone_16": (285, 192),
    "iphone_16_pro_max": (285, 216),
    "pixel_9": (285, 240),
    "pixel_9_pro": (285, 264),
    "pixel_10": (285, 288),
    "galaxy_a55": (285, 312),
}
DEVICE_NAMES = {
    "iphone_se": "iPhone SE",
    "iphone_16": "iPhone 16",
    "iphone_16_pro_max": "iPhone 16 Pro Max",
    "pixel_9": "Pixel 9",
    "pixel_9_pro": "Pixel 9 Pro",
    "pixel_10": "Pixel 10",
    "galaxy_a55": "Samsung Galaxy A55",
}
# Console drawer controls inside the docked DevTools panel.
# Clearing the console before each evaluation prevents Cloudflare/Turnstile
# warnings from stacking up into an issues popover over the prompt.
CLEAR_CONSOLE = (1075, 871)
CONSOLE_PROMPT = (1090, 990)
DEVTOOLS_FOCUS = (1150, 400)
PAGE_PANE_W = 1028
TASKBAR_TOP = 1039


class RealChrome:
    def __init__(self, log_fn=print) -> None:
        self.log = log_fn
        win = self._find_window()
        self.win = win
        self.hwnd = win["hwnd"]
        self._preview = {}
        self.current_device = None
        self.console_open = True
        try:
            self.original_clipboard = pyperclip.paste()
        except Exception:
            self.original_clipboard = ""

    # ── window basics ────────────────────────────────────────────────
    @staticmethod
    def _find_window() -> dict:
        wins = [
            x
            for x in ui.list_windows("Chrome")
            if x["rect"][2] - x["rect"][0] > 600
        ]
        if not wins:
            raise RuntimeError("No visible Google Chrome window found")
        return wins[0]

    def refresh_window(self) -> dict:
        wins = [
            x
            for x in ui.list_windows("Chrome")
            if x["rect"][2] - x["rect"][0] > 600
        ]
        if wins:
            self.win = wins[0]
            self.hwnd = wins[0]["hwnd"]
        return self.win

    def focus(self) -> None:
        self.refresh_window()
        if not ui.focus_window(self.hwnd):
            raise RuntimeError("Could not bring Google Chrome to the foreground")
        time.sleep(0.12)

    def bounds(self) -> tuple[int, int, int, int]:
        return tuple(self.refresh_window()["rect"])

    # ── DevTools console bridge ──────────────────────────────────────
    @staticmethod
    def _console_drawer_open() -> bool:
        """Detect the active Console drawer tab from DevTools' blue underline."""
        try:
            im = ImageGrab.grab(bbox=(1025, 852, 1279, 862)).convert("RGB")
        except Exception:
            return False
        for y in range(im.height):
            run = 0
            for x in range(im.width):
                r, g, b = im.getpixel((x, y))
                if b > r + 35 and b > 110:
                    run += 1
                    if run >= 35:
                        return True
                else:
                    run = 0
        return False

    def _ensure_console_drawer(self) -> None:
        """Open the DevTools Console drawer (Esc toggles it; never send Esc blindly)."""
        if self._console_drawer_open():
            return
        self.focus()
        pyautogui.click(*DEVTOOLS_FOCUS)
        time.sleep(0.12)
        pyautogui.press("esc")
        time.sleep(0.55)
        if not self._console_drawer_open():
            # Second Esc covers the rare case where the drawer opened to a
            # different tab first, or focus was outside DevTools.
            pyautogui.click(*DEVTOOLS_FOCUS)
            time.sleep(0.12)
            pyautogui.press("esc")
            time.sleep(0.55)

    def _select_top_context(self) -> None:
        """Switch the Console execution context back to the top page."""
        self.focus()
        pyautogui.click(1157, 871)
        time.sleep(0.3)
        pyautogui.press("home")
        time.sleep(0.08)
        pyautogui.press("enter")
        time.sleep(0.25)

    def eval_js(self, body: str, *, timeout: float = 8.0):
        """Run JS in the active tab through the DevTools Console drawer."""
        expr = (
            "copy(JSON.stringify((()=>{try{return (()=>{\n"
            + body
            + "\n})()}catch(e){return {__js_error:String(e&&e.stack||e)}}})()))"
        )
        last = ""
        for attempt in range(4):
            sentinel = "__8IMAGE_SENTINEL_" + secrets.token_hex(8) + "__"
            ui.set_clipboard(sentinel)
            self.focus()
            self._ensure_console_drawer()
            # Clear old output/issues and focus the console prompt input.
            pyautogui.click(*CLEAR_CONSOLE)
            time.sleep(0.12)
            # Click the console prompt inside the open drawer.
            pyautogui.click(*CONSOLE_PROMPT)
            time.sleep(0.15)
            pyautogui.hotkey("ctrl", "a")
            time.sleep(0.05)
            ui.set_clipboard(expr)
            pyautogui.hotkey("ctrl", "v")
            time.sleep(0.22)
            pyautogui.press("enter")
            deadline = time.time() + timeout
            raw = ""
            while time.time() < deadline:
                try:
                    raw = pyperclip.paste()
                except Exception:
                    raw = ""
                if raw and raw not in (sentinel, expr):
                    break
                time.sleep(0.1)
            if raw and raw not in (sentinel, expr):
                try:
                    data = json.loads(raw)
                except Exception as exc:  # noqa: BLE001
                    raise RuntimeError(f"Chrome console returned non-JSON: {raw[:200]!r}") from exc
                if isinstance(data, dict) and "__js_error" in data:
                    msg = str(data["__js_error"])
                    # While a page/iframe is loading, the console focus can
                    # briefly land in a subframe (e.g. Turnstile) where
                    # `document`/`location` are undefined. Retry in top.
                    if attempt < 3 and any(
                        needle in msg
                        for needle in (
                            "document is not defined",
                            "location is not defined",
                            "window is not defined",
                            "innerWidth is not defined",
                        )
                    ):
                        self._select_top_context()
                        time.sleep(0.6)
                        continue
                    raise RuntimeError(f"Console JS error: {msg[:500]}")
                return data
            last = raw
            if attempt == 0:
                # Self-XSS paste protection may be blocking paste. Type the
                # allow phrase with real keystrokes and retry.
                pyautogui.write("allow pasting", interval=0.035)
                time.sleep(0.15)
                pyautogui.press("enter")
                time.sleep(0.4)
            else:
                self._ensure_console_drawer()
                self._select_top_context()
                time.sleep(0.5)
        raise RuntimeError(
            "Chrome console JS returned no value "
            f"(clipboard={last[:160]!r}). Is the DevTools console drawer open?"
        )

    # ── device emulation ─────────────────────────────────────────────
    def set_device(self, key: str) -> dict:
        if key not in DEVICE_ROWS:
            raise RuntimeError(f"Unknown device {key!r}")
        self.focus()
        pyautogui.click(*DEVICE_PICKER_FIELD)
        time.sleep(0.35)
        pyautogui.click(*DEVICE_ROWS[key])
        time.sleep(1.4)
        info = self.viewport()
        name = DEVICE_NAMES.get(key, key)
        self.current_device = key
        self._preview.pop(key, None)
        self.log(
            f"DEVICE {name}: screen={info.get('screen')} inner={info.get('inner')} "
            f"client={info.get('client')} scrollWidth={info.get('scrollWidth')} "
            f"scale={info.get('vscale')} dpr={info.get('dpr')}"
        )
        return info

    def viewport(self) -> dict:
        return self.eval_js(
            """
return {
  inner: [innerWidth, innerHeight],
  client: [document.documentElement.clientWidth, document.documentElement.clientHeight],
  scrollWidth: document.documentElement.scrollWidth,
  scrollHeight: document.documentElement.scrollHeight,
  screen: [screen.width, screen.height],
  dpr: devicePixelRatio,
  vscale: +visualViewport.scale.toFixed(4),
  vw: +visualViewport.width.toFixed(2),
  vh: +visualViewport.height.toFixed(2),
  ua: navigator.userAgent,
  url: location.href,
  title: document.title,
};
"""
        )

    # ── preview geometry (CSS px -> screen px) ───────────────────────
    def _raw_screenshot(self):
        return ImageGrab.grab(bbox=(0, 0, 1280, TASKBAR_TOP)).convert("RGB")

    def _detect_preview(self) -> dict:
        """Find the emulated page rectangle inside Chrome's left pane."""
        im = self._raw_screenshot()
        bg = im.getpixel((10, 520))
        xs, ys = [], []
        # Stop above Chrome's bottom window border / taskbar.
        for y in range(140, 1026):
            for x in range(1, PAGE_PANE_W - 1):
                r, g, b = im.getpixel((x, y))
                if abs(r - bg[0]) + abs(g - bg[1]) + abs(b - bg[2]) > 24:
                    xs.append(x)
                    ys.append(y)
        if not xs:
            raise RuntimeError("Could not locate the device preview inside Chrome")
        # The emulated page has a thin 1px border; CSS viewport maps inside it.
        return {
            "x": min(xs) + 1,
            "y": min(ys) + 1,
            "w": max(xs) - min(xs) - 1,
            "h": max(ys) - min(ys) - 1,
        }

    def preview_rect(self) -> dict:
        key = self.current_device or "unknown"
        if key not in self._preview:
            self._preview[key] = self._detect_preview()
        info = self.viewport()
        inner_w, inner_h = info["inner"]
        rect = self._preview[key]
        return {
            **rect,
            "innerWidth": inner_w,
            "innerHeight": inner_h,
            "clientWidth": info["client"][0],
            "clientHeight": info["client"][1],
            "sx": rect["w"] / inner_w,
            "sy": rect["h"] / inner_h,
            "dpr": info.get("dpr"),
            "screen": info.get("screen"),
            "vscale": info.get("vscale"),
        }

    def to_screen(self, css_x: float, css_y: float) -> tuple[int, int]:
        r = self.preview_rect()
        return (
            int(round(r["x"] + css_x * r["sx"])),
            int(round(r["y"] + css_y * r["sy"])),
        )

    # ── screenshots ──────────────────────────────────────────────────
    def screenshot_page(self, path: str) -> None:
        self.focus()
        time.sleep(0.2)
        im = ImageGrab.grab()
        r = self.preview_rect()
        # Include the 1px border so device edges are visible.
        im.crop((max(0, r["x"] - 1), max(0, r["y"] - 1), min(1920, r["x"] + r["w"] + 1), min(1080, r["y"] + r["h"] + 1))).save(path)

    def screenshot_full(self, path: str) -> None:
        self.focus()
        time.sleep(0.2)
        ImageGrab.grab(bbox=(0, 0, 1280, TASKBAR_TOP)).save(path)

    # ── page actions ─────────────────────────────────────────────────
    def navigate(self, url: str) -> None:
        self.focus()
        # Click the omnibox directly: DevTools may swallow Ctrl+L when focused.
        pyautogui.click(420, 62)
        time.sleep(0.15)
        pyautogui.hotkey("ctrl", "a")
        time.sleep(0.05)
        ui.set_clipboard(url)
        pyautogui.hotkey("ctrl", "v")
        time.sleep(0.16)
        pyautogui.press("enter")
        time.sleep(1.2)

    def page_info(self) -> dict:
        return self.eval_js(
            """
return {
  url: location.href,
  path: location.pathname,
  title: document.title,
  text: document.body ? document.body.innerText : '',
  alerts: [...document.querySelectorAll('[role="alert"]')].map(e=>(e.innerText||'').trim()).filter(Boolean),
  signedIn: !!document.querySelector('header [data-testid="account-menu-button"]'),
  bodyScrollWidth: document.body ? document.body.scrollWidth : 0,
  bodyScrollHeight: document.body ? document.body.scrollHeight : 0,
};
"""
        )

    def wait_probe(self, predicate, *, timeout: float = 30.0, desc: str = "page state", interval: float = 0.8) -> dict:
        deadline = time.time() + timeout
        last = None
        while time.time() < deadline:
            last = self.page_info()
            if predicate(last):
                return last
            time.sleep(interval)
        raise RuntimeError(
            f"Timed out waiting for {desc}; last URL={(last or {}).get('url')!r} "
            f"text={str((last or {}).get('text', ''))[:240]!r}"
        )

    def wait_text(self, text: str, *, timeout: float = 30.0, desc: str | None = None) -> dict:
        needle = text.lower()
        return self.wait_probe(lambda p: needle in (p.get("text") or "").lower(), timeout=timeout, desc=desc or f"text {text!r}")

    def locate(self, js_find: str, *, scroll: bool = True) -> dict | None:
        body = f"""
const el = (() => {{ {js_find} }})();
if (!el) return null;
let r0 = el.getBoundingClientRect();
if (r0.width < 2 || r0.height < 2) return null;
const st = getComputedStyle(el);
if (st.display === 'none' || st.visibility === 'hidden') return null;
if ({'true' if scroll else 'false'}) el.scrollIntoView({{block:'center', inline:'center'}});
const r = el.getBoundingClientRect();
return {{
  x: r.left + r.width/2,
  y: r.top + r.height/2,
  left: r.left, top: r.top, right: r.right, bottom: r.bottom,
  w: r.width, h: r.height,
  scrollY: window.scrollY,
  text: (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim().slice(0,120)
}};
"""
        return self.eval_js(body)

    def scroll_to(self, y: int) -> None:
        self.eval_js(f"window.scrollTo(0, {int(y)}); return {{y: window.scrollY}};")
        time.sleep(0.25)

    def scroll_to_bottom(self) -> None:
        self.eval_js("window.scrollTo(0, document.documentElement.scrollHeight); return {y: window.scrollY};")
        time.sleep(0.25)

    def click_xy(self, css_x: float, css_y: float) -> None:
        sx, sy = self.to_screen(css_x, css_y)
        self.focus()
        pyautogui.click(sx, sy)
        time.sleep(0.25)

    def click_js_el(self, js_find: str, *, scroll: bool = True) -> dict:
        pos = self.locate(js_find, scroll=scroll)
        if not pos:
            raise RuntimeError(f"Click target not found: {js_find[:140]}")
        self.click_xy(pos["x"], pos["y"])
        return pos

    def click_selector(self, selector: str, index: int = 0) -> dict:
        return self.click_js_el(f"return document.querySelectorAll({json.dumps(selector)})[{int(index)}] || null;")

    def click_text(
        self,
        text: str,
        *,
        tags: str = "button,a",
        exact: bool = False,
        index: int = 0,
        within: str | None = None,
    ) -> dict:
        root = (
            f"document.querySelector({json.dumps(within)})"
            if within
            else "document"
        )
        code = f"""
const want = {json.dumps(text)};
const root = {root};
const els = root ? [...root.querySelectorAll({json.dumps(tags)})] : [];
const matches = els.filter(el => {{
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const st = getComputedStyle(el);
  if (st.visibility === 'hidden' || st.display === 'none') return false;
  const t = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || el.value || '').trim();
  return {('t === want' if exact else 't.includes(want)')};
}});
return matches[{int(index)}] || null;
"""
        return self.click_js_el(code)

    def fill_selector(self, selector: str, text: str, *, index: int = 0, clear: bool = True) -> None:
        pos = self.locate(f"return document.querySelectorAll({json.dumps(selector)})[{int(index)}] || null;")
        if not pos:
            raise RuntimeError(f"Input not found: {selector}")
        self.click_xy(pos["x"], pos["y"])
        time.sleep(0.1)
        if clear:
            pyautogui.hotkey("ctrl", "a")
            time.sleep(0.05)
        ui.set_clipboard(text)
        pyautogui.hotkey("ctrl", "v")
        time.sleep(0.18)

    def fill_js(self, js_find: str, text: str) -> None:
        pos = self.locate(js_find)
        if not pos:
            raise RuntimeError("Input target not found")
        self.click_xy(pos["x"], pos["y"])
        time.sleep(0.1)
        pyautogui.hotkey("ctrl", "a")
        time.sleep(0.05)
        ui.set_clipboard(text)
        pyautogui.hotkey("ctrl", "v")
        time.sleep(0.18)

    def tap_xy(self, css_x: float, css_y: float) -> None:
        self.click_xy(css_x, css_y)

    def swipe_page(self, x1: float, y1: float, x2: float, y2: float, *, steps: int = 12) -> None:
        """Mouse drag on the emulated page (touch emulation turns it into touch)."""
        sx1, sy1 = self.to_screen(x1, y1)
        sx2, sy2 = self.to_screen(x2, y2)
        self.focus()
        pyautogui.moveTo(sx1, sy1)
        pyautogui.mouseDown()
        for i in range(1, steps + 1):
            t = i / steps
            pyautogui.moveTo(int(sx1 + (sx2 - sx1) * t), int(sy1 + (sy2 - sy1) * t), duration=0.015)
        pyautogui.mouseUp()
        time.sleep(0.35)

    def cleanup(self, *, restore_device: str | None = "galaxy_a55", restore_clipboard: bool = True) -> None:
        try:
            if restore_device:
                self.set_device(restore_device)
        except Exception:
            pass
        try:
            if restore_clipboard:
                pyperclip.copy(self.original_clipboard or "")
        except Exception:
            pass
