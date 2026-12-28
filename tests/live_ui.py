from __future__ import annotations

import base64
import ctypes
import json
import os
import re
import secrets
import subprocess
import sys
import time
import tkinter as tk
import traceback
import urllib.parse
import urllib.request
from ctypes import wintypes

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

BASE = os.environ.get("LIVE_BASE_URL", "https://image.8thfloorhq.com").rstrip("/")
SSH_HOST = os.environ.get("LIVE_SSH_HOST", "vps")
REMOTE_PYTHON = "/srv/8image/venv/bin/python"
DATA_DIR = os.path.join(ROOT, "tools", ".e2e-data")
SHOTS = os.path.join(DATA_DIR, "live-screenshots")
STATE_FILE = os.path.join(DATA_DIR, "live-run-state.json")
LOG_FILE = os.path.join(DATA_DIR, "live-run.log")
os.makedirs(SHOTS, exist_ok=True)

SCREEN_W, SCREEN_H = 1920, 1080
TASKBAR_H = 48
PANEL_X = 1273
LEFT_W = PANEL_X
LEFT_H = SCREEN_H - TASKBAR_H
PANEL_W = SCREEN_W - PANEL_X

FORBIDDEN_CANONICAL_EMAILS = {
    "admin@8thfloorhq.com",
}


class StopRequested(Exception):
    pass


def redact(text: str) -> str:
    value = str(text)
    value = re.sub(
        r"([?&](?:token|session_id|code|state)=)[^&\s\"']+",
        r"\1***",
        value,
        flags=re.IGNORECASE,
    )
    value = re.sub(r"\b(?:sk|rk|re|whsec)_[A-Za-z0-9_\-]+", r"***", value)
    return value


def log_line(message: str) -> None:
    stamp = time.strftime("%Y-%m-%d %H:%M:%S")
    line = redact(message)
    print(line, flush=True)
    try:
        with open(LOG_FILE, "a", encoding="utf-8") as fh:
            fh.write(f"{stamp} {line}\n")
    except OSError:
        pass


def canonical_email(email: str) -> str:
    value = (email or "").strip().lower()
    if "@" not in value:
        return value
    local, domain = value.rsplit("@", 1)
    local = local.split("+", 1)[0]
    if domain in {"gmail.com", "googlemail.com"}:
        local = local.replace(".", "")
    return f"{local}@{domain}"


def valid_email(email: str) -> bool:
    email = (email or "").strip().lower()
    return (
        bool(email)
        and len(email) <= 254
        and bool(re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email))
        and not email.endswith("@oauth.local")
        and canonical_email(email) not in FORBIDDEN_CANONICAL_EMAILS
    )


# ── SSH helpers (root via passwordless vsudo on the VPS) ───────────────
def remote_python(script: str, timeout: int = 90) -> str:
    payload = base64.b64encode(script.encode("utf-8")).decode("ascii")
    command = (
        f"echo {payload} | base64 -d | vsudo {REMOTE_PYTHON} -"
    )
    proc = subprocess.run(
        [
            "ssh",
            "-n",
            "-o",
            "BatchMode=yes",
            "-o",
            "ConnectTimeout=15",
            SSH_HOST,
            command,
        ],
        capture_output=True,
        text=True,
        timeout=timeout,
        encoding="utf-8",
        errors="replace",
    )
    if proc.returncode != 0:
        detail = redact((proc.stderr or "").strip())[-400:]
        raise RuntimeError(f"remote helper failed (exit {proc.returncode}): {detail}")
    return proc.stdout


def fetch_admin_credentials() -> tuple[str, str]:
    script = r"""
import json
vals = {}
with open("/srv/8image/app/.env", "r", encoding="utf-8") as fh:
    for line in fh:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        vals[key.strip()] = value.strip().strip('"').strip("'")
print(json.dumps({"email": vals.get("ADMIN_EMAIL", ""), "password": vals.get("ADMIN_PASSWORD", "")}))
"""
    data = json.loads(remote_python(script, timeout=40))
    if not data.get("email") or not data.get("password"):
        raise RuntimeError("production admin credentials are not available")
    return data["email"], data["password"]



# ── Log / health / windows / panel ─────────────────────────────────
def remote_log_match(fragment: str) -> tuple[bool, str]:
    script = f"""
import json
fragment = {fragment!r}
try:
    with open("/srv/8image/instance/8image-log.txt", "r", encoding="utf-8", errors="replace") as fh:
        lines = fh.readlines()[-600:]
except OSError as exc:
    print(json.dumps({{"ok": False, "line": "log unreadable: " + type(exc).__name__}}))
    raise SystemExit(0)
match = next((line.strip() for line in reversed(lines) if fragment in line), "")
print(json.dumps({{"ok": bool(match), "line": match[-300:]}}))
"""
    try:
        data = json.loads(remote_python(script, timeout=40))
        return bool(data.get("ok")), str(data.get("line") or "")
    except Exception as exc:  # noqa: BLE001
        return False, f"log check error: {type(exc).__name__}"


def public_health() -> dict:
    req = urllib.request.Request(
        BASE + "/api/health", headers={"User-Agent": "8image-live-desktop-check/1.0"}
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8", "replace"))


# ── Windows window placement ───────────────────────────────────────────
def _windows() -> list[tuple[int, str, int]]:
    user32 = ctypes.windll.user32
    result: list[tuple[int, str, int]] = []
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


def _process_name(pid: int) -> str:
    kernel32 = ctypes.windll.kernel32
    PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
    kernel32.OpenProcess.restype = wintypes.HANDLE
    kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel32.QueryFullProcessImageNameW.restype = wintypes.BOOL
    kernel32.QueryFullProcessImageNameW.argtypes = [
        wintypes.HANDLE,
        wintypes.DWORD,
        wintypes.LPWSTR,
        ctypes.POINTER(wintypes.DWORD),
    ]
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
    if not handle:
        return ""
    try:
        buf = ctypes.create_unicode_buffer(1024)
        size = wintypes.DWORD(1024)
        if kernel32.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(size)):
            return os.path.basename(buf.value).lower()
        return ""
    finally:
        kernel32.CloseHandle(handle)


def move_new_firefox_window(existing_handles: set[int], timeout: float = 20.0) -> dict:
    deadline = time.time() + timeout
    target = None
    while time.time() < deadline:
        for hwnd, title, pid in _windows():
            if hwnd in existing_handles:
                continue
            if "8image" not in title.lower():
                continue
            if "firefox" not in _process_name(pid):
                continue
            target = (hwnd, title, pid)
            break
        if target:
            break
        time.sleep(0.25)
    if not target:
        raise RuntimeError("Could not locate the new headed Firefox window for 8image")
    hwnd, title, pid = target
    user32 = ctypes.windll.user32
    user32.ShowWindow(hwnd, 9)  # SW_RESTORE
    user32.SetWindowPos(hwnd, -1, 0, 0, LEFT_W, LEFT_H, 0x0040)
    user32.SetForegroundWindow(hwnd)
    rect = wintypes.RECT()
    user32.GetWindowRect(hwnd, ctypes.byref(rect))
    bounds = (rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top)
    if bounds[0] < 0 or bounds[1] < 0 or bounds[2] > LEFT_W + 25 or bounds[3] > LEFT_H + 25:
        raise RuntimeError(f"Unexpected Firefox bounds after placement: {bounds}")
    if bounds[1] + bounds[3] > SCREEN_H - TASKBAR_H + 3:
        raise RuntimeError(f"Firefox would cover the taskbar: {bounds}")
    log_line(f"WINDOW_PLACED title={title!r} pid={pid} bounds={bounds}")
    return {"title": title, "pid": pid, "bounds": bounds}


# ── Right-hand control panel ───────────────────────────────────────────
class Panel:
    def __init__(
        self,
        *,
        title: str = "8image · LIVE PRODUCTION CHECKS",
        subtitle: str = "Firefox left 2/3  ·  control panel right 1/3",
        initial_step: str = "Ready to start",
        initial_detail: str = "Click START to open Firefox and begin the live checks.",
    ) -> None:
        self.root = tk.Tk()
        self.root.overrideredirect(True)
        self.root.geometry(f"{PANEL_W}x{LEFT_H}+{PANEL_X}+0")
        self.root.configure(bg="#050505")
        self.root.attributes("-topmost", True)
        outer = tk.Frame(
            self.root,
            bg="#050505",
            highlightbackground="#f97316",
            highlightthickness=2,
        )
        outer.pack(fill="both", expand=True)

        tk.Label(
            outer,
            text=title,
            bg="#050505",
            fg="#f97316",
            font=("Segoe UI", 12, "bold"),
            anchor="w",
        ).pack(fill="x", padx=16, pady=(16, 2))
        tk.Label(
            outer,
            text=subtitle,
            bg="#050505",
            fg="#a1a1aa",
            font=("Segoe UI", 9),
            anchor="w",
        ).pack(fill="x", padx=16, pady=(0, 12))

        step_card = tk.Frame(outer, bg="#0b0b0c", highlightbackground="#27272a", highlightthickness=1)
        step_card.pack(fill="x", padx=12, pady=(0, 10))
        tk.Label(
            step_card,
            text="CURRENT STEP",
            bg="#0b0b0c",
            fg="#f97316",
            font=("Segoe UI", 9, "bold"),
            anchor="w",
        ).pack(fill="x", padx=12, pady=(10, 0))
        self.step_label = tk.Label(
            step_card,
            text=initial_step,
            bg="#0b0b0c",
            fg="#ffffff",
            font=("Segoe UI", 15, "bold"),
            anchor="w",
            justify="left",
            wraplength=PANEL_W - 60,
        )
        self.step_label.pack(fill="x", padx=12, pady=(2, 4))
        self.detail_label = tk.Label(
            step_card,
            text=initial_detail,
            bg="#0b0b0c",
            fg="#d4d4d8",
            font=("Segoe UI", 10),
            anchor="w",
            justify="left",
            wraplength=PANEL_W - 60,
        )
        self.detail_label.pack(fill="x", padx=12, pady=(0, 12))

        entry_card = tk.Frame(outer, bg="#0b0b0c", highlightbackground="#27272a", highlightthickness=1)
        entry_card.pack(fill="x", padx=12, pady=(0, 10))
        self.entry_label = tk.Label(
            entry_card,
            text="Input (enabled when asked)",
            bg="#0b0b0c",
            fg="#a1a1aa",
            font=("Segoe UI", 9, "bold"),
            anchor="w",
        )
        self.entry_label.pack(fill="x", padx=12, pady=(8, 2))
        self.entry = tk.Entry(
            entry_card,
            bg="#18181b",
            fg="#ffffff",
            insertbackground="#ffffff",
            disabledbackground="#111113",
            disabledforeground="#52525b",
            relief="flat",
            font=("Segoe UI", 10),
            state="disabled",
        )
        self.entry.pack(fill="x", padx=12, pady=(0, 10), ipady=7)
        self.entry.bind("<Return>", self._on_return)

        buttons = tk.Frame(outer, bg="#050505")
        buttons.pack(fill="x", padx=12, pady=(0, 10))
        self.start_btn = tk.Button(
            buttons,
            text="START",
            command=self._on_start,
            bg="#16a34a",
            fg="#ffffff",
            activebackground="#15803d",
            activeforeground="#ffffff",
            font=("Segoe UI", 12, "bold"),
            relief="flat",
            cursor="hand2",
            pady=10,
        )
        self.start_btn.pack(side="left", fill="x", expand=True, padx=(0, 5))
        self.continue_btn = tk.Button(
            buttons,
            text="CONTINUE",
            command=self._on_continue,
            bg="#f97316",
            fg="#050505",
            activebackground="#ea580c",
            activeforeground="#050505",
            disabledforeground="#52525b",
            font=("Segoe UI", 12, "bold"),
            relief="flat",
            cursor="hand2",
            pady=10,
            state="disabled",
        )
        self.continue_btn.pack(side="left", fill="x", expand=True, padx=5)
        self.stop_btn = tk.Button(
            buttons,
            text="STOP",
            command=self._on_stop,
            bg="#dc2626",
            fg="#ffffff",
            activebackground="#b91c1c",
            activeforeground="#ffffff",
            font=("Segoe UI", 12, "bold"),
            relief="flat",
            cursor="hand2",
            pady=10,
        )
        self.stop_btn.pack(side="left", fill="x", expand=True, padx=(5, 0))

        log_card = tk.Frame(outer, bg="#0b0b0c", highlightbackground="#27272a", highlightthickness=1)
        log_card.pack(fill="both", expand=True, padx=12, pady=(0, 12))
        tk.Label(
            log_card,
            text="RUN LOG",
            bg="#0b0b0c",
            fg="#a1a1aa",
            font=("Segoe UI", 9, "bold"),
            anchor="w",
        ).pack(fill="x", padx=12, pady=(8, 2))
        self.log_widget = tk.Text(
            log_card,
            bg="#0b0b0c",
            fg="#e4e4e7",
            relief="flat",
            wrap="word",
            font=("Consolas", 9),
            state="disabled",
            height=12,
            highlightthickness=0,
        )
        self.log_widget.pack(fill="both", expand=True, padx=10, pady=(0, 10))
        self.log_widget.tag_configure("ok", foreground="#86efac")
        self.log_widget.tag_configure("fail", foreground="#fca5a5")
        self.log_widget.tag_configure("info", foreground="#a1a1aa")
        self.log_widget.tag_configure("step", foreground="#fdba74")

        self._started = False
        self._continue = False
        self._stop = False
        self._closed_at = 0.0
        self._auto_close_seconds = 0
        self._closing = False
        self.root.update()

    def _append_log(self, text: str, tag: str = "") -> None:
        try:
            self.log_widget.configure(state="normal")
            self.log_widget.insert("end", text + "\n", (tag,) if tag else ())
            self.log_widget.see("end")
            self.log_widget.configure(state="disabled")
        except tk.TclError:
            pass

    def log(self, text: str, tag: str = "info") -> None:
        self._append_log(text, tag)
        self.root.update_idletasks()
        self.root.update()

    def pump(self) -> None:
        try:
            self.root.update()
        except tk.TclError:
            raise StopRequested()
        if self._stop:
            raise StopRequested()

    def _on_start(self) -> None:
        if not self._started:
            self._started = True
            self.start_btn.configure(state="disabled")
            self.stop_btn.configure(text="STOP")

    def _on_continue(self) -> None:
        self._continue = True

    def _on_return(self, _event=None) -> None:
        if self.entry.cget("state") == "normal":
            self._continue = True

    def _on_stop(self) -> None:
        self._stop = True
        if self._closing:
            try:
                self.root.destroy()
            except tk.TclError:
                pass
            return
        if self._closed_at and time.time() >= self._closed_at:
            self._closing = True
            try:
                self.root.destroy()
            except tk.TclError:
                pass

    def set_step(
        self,
        step: str,
        detail: str = "",
        *,
        paused: bool = False,
        input_label: str | None = None,
        placeholder: str = "",
        prefill: str = "",
    ) -> None:
        try:
            self.step_label.configure(text=redact(step))
            self.detail_label.configure(text=redact(detail))
            self.root.update()
        except tk.TclError:
            raise StopRequested()
        log_line(("PAUSED: " if paused else "CURRENT STEP: ") + redact(step))
        if detail:
            self._append_log(redact(detail), "step" if paused else "info")
        if paused:
            self.entry.configure(state="normal")
            self.entry.delete(0, "end")
            self.entry.insert(0, prefill)
            self.entry.focus_set()
            if input_label:
                self.entry_label.configure(text=input_label, fg="#fdba74")
                self.entry.configure(disabledbackground="#18181b")
            else:
                self.entry_label.configure(text="No input needed — act in Firefox", fg="#a1a1aa")
            self._continue = False
            self.continue_btn.configure(state="normal")
            self.continue_btn.lift()
        else:
            self.entry.configure(state="disabled")
            self.entry.delete(0, "end")
            self.entry_label.configure(text="Input (enabled when asked)", fg="#a1a1aa")
            self.continue_btn.configure(state="disabled")

    def wait_for_start(self) -> None:
        while not self._started:
            self.pump()
            time.sleep(0.05)
        self._stop = False

    def wait_for_continue(self, *, capture: bool) -> str:
        while not self._continue:
            self.pump()
            time.sleep(0.05)
        self._continue = False
        self.continue_btn.configure(state="disabled")
        value = self.entry.get().strip() if capture else ""
        self.entry.delete(0, "end")
        self.entry.configure(state="disabled")
        self.entry_label.configure(text="Input (enabled when asked)", fg="#a1a1aa")
        return value

    def pause(
        self,
        step: str,
        detail: str,
        *,
        input_label: str | None = None,
        placeholder: str = "",
        prefill: str = "",
    ) -> str:
        self.set_step(
            step,
            detail,
            paused=True,
            input_label=input_label,
            placeholder=placeholder,
            prefill=prefill,
        )
        return self.wait_for_continue(capture=bool(input_label))

    def finish(self, title: str, detail: str, *, auto_close_seconds: int) -> None:
        try:
            self.step_label.configure(text=redact(title))
            self.detail_label.configure(text=redact(detail))
            self.entry.configure(state="disabled")
            self.continue_btn.configure(state="disabled")
            self.start_btn.configure(state="disabled")
            self.stop_btn.configure(text="CLOSE")
            self._closing = True
            self._closed_at = time.time() + auto_close_seconds
            self._auto_close_seconds = auto_close_seconds
            deadline = time.time() + auto_close_seconds
            while time.time() < deadline:
                try:
                    self.root.update()
                except tk.TclError:
                    return
                # Stop button callback destroys the window while closing.
                if self._stop:
                    try:
                        self.root.destroy()
                    except tk.TclError:
                        pass
                    return
                time.sleep(0.05)
            try:
                self.root.destroy()
            except tk.TclError:
                pass
        except tk.TclError:
            pass

