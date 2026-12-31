"""Drive the user's real, already-open Firefox window with pyautogui.

No Playwright, no WebDriver, no automated browser build. Keyboard and mouse
input are real OS input events; DOM information is read through Firefox's own
Web Console using `copy(JSON.stringify(...))` so clicks still land on the real
page with pyautogui.
"""
from __future__ import annotations

import json
import secrets
import time

import pyautogui
import pyperclip
from PIL import ImageGrab

import windows_input as ui

pyautogui.PAUSE = 0.06

TAB_MARK = "\u25cf LIVE TEST \u2014 "


class RealFirefox:
    def __init__(self, log_fn=print) -> None:
        self.log = log_fn
        win = ui.find_firefox_window()
        if not win:
            raise RuntimeError("No visible Firefox window found")
        self.win = win
        self.hwnd = win["hwnd"]
        self.console_enabled = False
        try:
            self.original_clipboard = pyperclip.paste()
        except Exception:
            self.original_clipboard = ""

    # ── window focus and screenshots ─────────────────────────────────
    def refresh_window(self) -> dict:
        win = ui.find_firefox_window()
        if win:
            self.win = win
            self.hwnd = win["hwnd"]
        return self.win

    def focus(self) -> None:
        self.refresh_window()
        if not ui.focus_window(self.hwnd):
            raise RuntimeError("Could not bring real Firefox to the foreground")
        time.sleep(0.12)

    def mark_tab(self) -> str:
        """Prefix the active tab title so we can find our tab after a pause."""
        return str(
            self.eval_js(
                f"const m = {json.dumps(TAB_MARK)};"
                "if (!document.title.startsWith(m)) document.title = m + document.title;"
                "return document.title;"
            )
        )

    def activate_tab(self, patterns, *, max_steps: int = 25, required: bool = True) -> bool:
        """Switch Firefox tabs (Ctrl+Shift+Tab) until the window title matches."""
        if isinstance(patterns, str):
            patterns = [patterns]
        low_patterns = [p.lower() for p in patterns]
        self.focus()
        start_title = ui.get_window_title(self.hwnd)
        for step in range(max_steps + 1):
            title = ui.get_window_title(self.hwnd)
            if any(p in title.lower() for p in low_patterns):
                return True
            if step == max_steps:
                break
            pyautogui.hotkey("ctrl", "shift", "tab")
            time.sleep(0.3)
            if not required and step >= 1 and ui.get_window_title(self.hwnd) == start_title:
                break
        if required:
            raise RuntimeError(
                f"Could not find the live test tab (patterns={patterns!r}, "
                f"current title={ui.get_window_title(self.hwnd)!r})"
            )
        return False

    def bounds(self) -> tuple[int, int, int, int]:
        return tuple(self.refresh_window()["rect"])

    def screenshot(self, path: str, *, draw_grid: bool = False) -> None:
        self.close_console()
        self.focus()
        time.sleep(0.15)
        left, top, right, bottom = self.bounds()
        bbox = (max(0, left), max(0, top), min(1920, right), min(1039, bottom))
        im = ImageGrab.grab(bbox=bbox)
        if draw_grid:
            from PIL import ImageDraw

            d = ImageDraw.Draw(im)
            w, h = im.size
            for x in range(0, w, 50):
                col = (0, 255, 0) if x % 100 == 0 else (0, 110, 0)
                d.line([(x, 0), (x, h)], fill=col, width=1)
                if x % 100 == 0:
                    d.text((x + 3, 140), str(x), fill=(0, 255, 0))
            for y in range(0, h, 50):
                col = (0, 255, 0) if y % 100 == 0 else (0, 110, 0)
                d.line([(0, y), (w, y)], fill=col, width=1)
                if y % 100 == 0:
                    d.text((5, y + 3), str(y), fill=(0, 255, 0))
        im.save(path)

    # ── Firefox developer console bridge ──────────────────────────────
    def _devtools_window(self, timeout: float = 0.0) -> dict | None:
        deadline = time.time() + timeout
        while True:
            wins = [
                w for w in ui.list_windows("Developer Tools")
                if w["rect"][2] > w["rect"][0] + 100 and w["rect"][3] > w["rect"][1] + 50
            ]
            if wins:
                return wins[0]
            if time.time() >= deadline:
                return None
            time.sleep(0.12)

    def open_console(self) -> dict:
        dev = self._devtools_window(timeout=0.0)
        if not dev:
            self.focus()
            pyautogui.hotkey("ctrl", "shift", "k")
            dev = self._devtools_window(timeout=5.0)
            if not dev:
                raise RuntimeError("Firefox Web Console did not open")
        # Ctrl+Shift+K focuses the console prompt automatically. Clicking inside
        # the console output area can steal focus, so keep it keyboard-only.
        ui.focus_window(dev["hwnd"])
        time.sleep(0.2)
        self.console_enabled = True
        return dev

    def close_console(self) -> None:
        if not self.console_enabled:
            return
        for _ in range(3):
            dev = self._devtools_window(timeout=0.05)
            if not dev:
                self.console_enabled = False
                return
            ui.focus_window(dev["hwnd"])
            time.sleep(0.1)
            pyautogui.hotkey("alt", "f4")
            time.sleep(0.4)
        if not self._devtools_window(timeout=0.2):
            self.console_enabled = False

    def eval_js(self, body: str, *, timeout: float = 6.0):
        """Run synchronous JS in the active tab and return its JSON value."""
        expr = "copy(JSON.stringify((() => {\n" + body + "\n})()))"
        last_reason = "no result"
        for attempt in range(2):
            dev = self.open_console()
            sentinel = "__8IMAGE_SENTINEL_" + secrets.token_hex(8) + "__"
            ui.set_clipboard(sentinel)
            ui.focus_window(dev["hwnd"])
            time.sleep(0.15)
            pyautogui.hotkey("ctrl", "a")
            time.sleep(0.08)
            pyperclip.copy(expr)
            pyautogui.hotkey("ctrl", "v")
            time.sleep(0.25)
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
                time.sleep(0.12)
            self.close_console()
            if raw and raw not in (sentinel, expr):
                try:
                    return json.loads(raw)
                except Exception as exc:  # noqa: BLE001
                    raise RuntimeError(f"Console JS result was not JSON: {raw[:200]!r}") from exc
            last_reason = (
                "no pasted expression was executed"
                if raw in (sentinel, expr)
                else "console returned an empty clipboard"
            )
            time.sleep(0.45)
        raise RuntimeError(
            f"Firefox console JS returned no value ({last_reason}; "
            "paste may still need 'allow pasting' or the expression threw)"
        )

    # ── DOM discovery (returns screen coordinates, real layout) ───────
    def locate(self, js_find: str) -> dict | None:
        code = f"""
const el = (() => {{ {js_find} }})();
if (!el) return null;
const r0 = el.getBoundingClientRect();
if (r0.width < 2 || r0.height < 2) return null;
el.scrollIntoView({{block: 'center', inline: 'center'}});
const r = el.getBoundingClientRect();
return {{
  x: Math.round(window.mozInnerScreenX + r.left + r.width / 2),
  y: Math.round(window.mozInnerScreenY + r.top + r.height / 2),
  w: Math.round(r.width), h: Math.round(r.height),
  text: (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().slice(0, 120),
  href: el.href || ''
}};
"""
        return self.eval_js(code)

    def locate_selector(self, selector: str, index: int = 0) -> dict | None:
        return self.locate(f"return document.querySelectorAll({json.dumps(selector)})[{int(index)}] || null;")

    def locate_text(self, text: str, *, tags: str = "button,a", exact: bool = False, index: int = 0) -> dict | None:
        code = f"""
const want = {json.dumps(text)};
const els = [...document.querySelectorAll({json.dumps(tags)})];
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
        return self.locate(code)

    def click_at(self, x: int, y: int, *, button: str = "left") -> None:
        self.focus()
        pyautogui.click(int(x), int(y), button=button)
        time.sleep(0.25)

    def click_selector(self, selector: str, *, index: int = 0) -> None:
        pos = self.locate_selector(selector, index)
        if not pos:
            raise RuntimeError(f"Element not found: {selector}")
        self.click_at(pos["x"], pos["y"])

    def click_text(self, text: str, *, tags: str = "button,a", exact: bool = False, index: int = 0) -> None:
        pos = self.locate_text(text, tags=tags, exact=exact, index=index)
        if not pos:
            raise RuntimeError(f"Clickable text not found: {text}")
        self.click_at(pos["x"], pos["y"])

    def click_js_el(self, js_find: str) -> None:
        pos = self.locate(js_find)
        if not pos:
            raise RuntimeError("JS click target not found")
        self.click_at(pos["x"], pos["y"])

    def fill_selector(self, selector: str, text: str, *, index: int = 0, clear: bool = True) -> None:
        pos = self.locate_selector(selector, index)
        if not pos:
            raise RuntimeError(f"Input not found: {selector}")
        self.focus()
        pyautogui.click(pos["x"], pos["y"])
        time.sleep(0.12)
        if clear:
            pyautogui.hotkey("ctrl", "a")
            time.sleep(0.07)
        pyperclip.copy(text)
        pyautogui.hotkey("ctrl", "v")
        time.sleep(0.18)

    def fill_js(self, js_find: str, text: str, *, clear: bool = True) -> None:
        pos = self.locate(js_find)
        if not pos:
            raise RuntimeError("JS input target not found")
        self.focus()
        pyautogui.click(pos["x"], pos["y"])
        time.sleep(0.12)
        if clear:
            pyautogui.hotkey("ctrl", "a")
            time.sleep(0.07)
        pyperclip.copy(text)
        pyautogui.hotkey("ctrl", "v")
        time.sleep(0.18)

    # ── page helpers ──────────────────────────────────────────────────
    def page_text(self) -> str:
        return str(self.eval_js("return document.body ? document.body.innerText : '';"))

    def page_info(self) -> dict:
        return self.eval_js(
            "return {url: location.href, path: location.pathname, title: document.title, "
            "text: document.body ? document.body.innerText : '', "
            "signedIn: !!document.querySelector('header [data-testid=\"account-menu-button\"]')};"
        )

    def alerts(self) -> list[str]:
        return self.eval_js(
            "return [...document.querySelectorAll('[role=\"alert\"]')]"
            ".map(e => (e.innerText || '').trim()).filter(Boolean);"
        )

    def navigate(self, url: str) -> None:
        self.focus()
        pyautogui.hotkey("ctrl", "l")
        time.sleep(0.15)
        pyperclip.copy(url)
        pyautogui.hotkey("ctrl", "v")
        time.sleep(0.15)
        pyautogui.press("enter")
        time.sleep(1.2)

    def wait_text(self, needles, *, timeout: float = 30.0, absent=None, desc: str = "page text") -> str:
        if isinstance(needles, str):
            needles = [needles]
        need = [n.lower() for n in needles]
        no = [n.lower() for n in (absent or [])]
        deadline = time.time() + timeout
        last = ""
        while time.time() < deadline:
            info = self.page_info()
            last = (info.get("text") or "")
            low = last.lower()
            if all(n in low for n in need) and not any(n in low for n in no):
                return last
            time.sleep(0.7)
        raise RuntimeError(f"Timed out waiting for {desc}; last text: {last[:300]!r}")

    def wait_url(self, *, contains=None, not_contains=None, timeout: float = 25.0, desc: str = "URL") -> dict:
        deadline = time.time() + timeout
        last = {}
        while time.time() < deadline:
            last = self.page_info()
            url = last.get("url", "")
            ok = True
            if contains and contains not in url:
                ok = False
            if not_contains and not_contains in url:
                ok = False
            if ok:
                return last
            time.sleep(0.7)
        raise RuntimeError(f"Timed out waiting for {desc}; last URL: {last.get('url')!r}")

    def wait_signed_in(self, *, timeout: float = 20.0, admin: bool | None = None) -> dict:
        deadline = time.time() + timeout
        last = {}
        while time.time() < deadline:
            info = self.page_info()
            last = info
            if info.get("signedIn"):
                if admin is None:
                    return info
                # sync check via DOM: the Admin nav item only exists for admins
                has_admin = bool(
                    self.eval_js(
                        "const h = document.querySelector('header');"
                        "return !!h && /\\badmin\\b/i.test(h.innerText || '');"
                    )
                )
                if bool(has_admin) == admin:
                    return info
            time.sleep(0.7)
        raise RuntimeError(f"Timed out waiting for signed-in state; last={last.get('url')!r}")

    def open_new_tab(self) -> None:
        self.focus()
        pyautogui.hotkey("ctrl", "t")
        time.sleep(0.9)

    def close_tab(self) -> None:
        self.focus()
        pyautogui.hotkey("ctrl", "w")
        time.sleep(0.8)

    def cleanup(self, *, close_console: bool = True, restore_clipboard: bool = True) -> None:
        try:
            if close_console:
                self.close_console()
        except Exception:
            pass
        try:
            if restore_clipboard:
                pyperclip.copy(self.original_clipboard or "")
        except Exception:
            pass
