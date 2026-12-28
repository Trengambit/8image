"""Low-level Windows keyboard/mouse/clipboard helpers for driving a real browser."""
from __future__ import annotations

import ctypes
import ctypes.wintypes as w
import time

user32 = ctypes.windll.user32
kernel32 = ctypes.windll.kernel32

try:
    ctypes.windll.shcore.SetProcessDpiAwareness(2)
except Exception:
    pass

VK = {
    "ctrl": 0x11, "shift": 0x10, "alt": 0x12, "win": 0x5B,
    "enter": 0x0D, "tab": 0x09, "esc": 0x1B, "backspace": 0x08,
    "delete": 0x2E, "home": 0x24, "end": 0x23, "pageup": 0x21,
    "pagedown": 0x22, "left": 0x25, "up": 0x26, "right": 0x27,
    "down": 0x28, "space": 0x20, "f5": 0x74, "f6": 0x75, "f11": 0x7A,
    "f12": 0x7B, "plus": 0xBB, "minus": 0xBD,
}
for _c in range(ord("A"), ord("Z") + 1):
    VK[chr(_c).lower()] = _c
    VK[chr(_c)] = _c
for _d in range(10):
    VK[str(_d)] = 0x30 + _d

EXT_VKS = {0x2E, 0x24, 0x23, 0x21, 0x22, 0x25, 0x26, 0x27, 0x28, 0x5B}


class KEYBDINPUT(ctypes.Structure):
    _fields_ = [
        ("wVk", w.WORD), ("wScan", w.WORD), ("dwFlags", w.DWORD),
        ("time", w.DWORD), ("dwExtraInfo", ctypes.c_size_t),
    ]


class MOUSEINPUT(ctypes.Structure):
    _fields_ = [
        ("dx", w.LONG), ("dy", w.LONG), ("mouseData", w.DWORD),
        ("dwFlags", w.DWORD), ("time", w.DWORD), ("dwExtraInfo", ctypes.c_size_t),
    ]


class _INPUTUNION(ctypes.Union):
    _fields_ = [("ki", KEYBDINPUT), ("mi", MOUSEINPUT)]


class INPUT(ctypes.Structure):
    _fields_ = [("type", w.DWORD), ("u", _INPUTUNION)]


user32.SendInput.argtypes = [w.UINT, ctypes.POINTER(INPUT), ctypes.c_int]
user32.SendInput.restype = w.UINT
user32.MapVirtualKeyW.argtypes = [w.UINT, w.UINT]
user32.MapVirtualKeyW.restype = w.UINT
user32.GetForegroundWindow.restype = w.HWND
user32.SetForegroundWindow.argtypes = [w.HWND]
user32.SwitchToThisWindow.argtypes = [w.HWND, w.BOOL]
user32.ShowWindow.argtypes = [w.HWND, ctypes.c_int]
user32.IsIconic.argtypes = [w.HWND]
user32.GetWindowTextLengthW.argtypes = [w.HWND]
user32.GetWindowTextW.argtypes = [w.HWND, w.LPWSTR, ctypes.c_int]
user32.GetWindowRect.argtypes = [w.HWND, ctypes.POINTER(w.RECT)]
user32.SetCursorPos.argtypes = [ctypes.c_int, ctypes.c_int]
user32.OpenClipboard.argtypes = [w.HWND]
user32.OpenClipboard.restype = w.BOOL
user32.CloseClipboard.restype = w.BOOL
user32.EmptyClipboard.restype = w.BOOL
user32.GetClipboardData.argtypes = [w.UINT]
user32.GetClipboardData.restype = ctypes.c_void_p
user32.SetClipboardData.argtypes = [w.UINT, ctypes.c_void_p]
user32.SetClipboardData.restype = ctypes.c_void_p
user32.IsClipboardFormatAvailable.argtypes = [w.UINT]
user32.IsClipboardFormatAvailable.restype = w.BOOL
kernel32.GlobalAlloc.argtypes = [w.UINT, ctypes.c_size_t]
kernel32.GlobalAlloc.restype = ctypes.c_void_p
kernel32.GlobalLock.argtypes = [ctypes.c_void_p]
kernel32.GlobalLock.restype = ctypes.c_void_p
kernel32.GlobalUnlock.argtypes = [ctypes.c_void_p]
kernel32.GlobalUnlock.restype = w.BOOL
kernel32.GlobalFree.argtypes = [ctypes.c_void_p]
kernel32.GlobalFree.restype = ctypes.c_void_p


def _send(inp: INPUT) -> None:
    if user32.SendInput(1, ctypes.byref(inp), ctypes.sizeof(INPUT)) != 1:
        raise OSError(ctypes.get_last_error(), "SendInput failed")


def key_down(name_or_vk) -> None:
    vk = VK[name_or_vk] if isinstance(name_or_vk, str) else int(name_or_vk)
    inp = INPUT(type=1)
    inp.u.ki.wVk = vk
    inp.u.ki.wScan = user32.MapVirtualKeyW(vk, 0)
    flags = 0
    if vk in EXT_VKS:
        flags |= 0x0001
    inp.u.ki.dwFlags = flags
    _send(inp)


def key_up(name_or_vk) -> None:
    vk = VK[name_or_vk] if isinstance(name_or_vk, str) else int(name_or_vk)
    inp = INPUT(type=1)
    inp.u.ki.wVk = vk
    inp.u.ki.wScan = user32.MapVirtualKeyW(vk, 0)
    flags = 0x0002
    if vk in EXT_VKS:
        flags |= 0x0001
    inp.u.ki.dwFlags = flags
    _send(inp)


def press(name_or_vk, pause: float = 0.04) -> None:
    key_down(name_or_vk)
    time.sleep(pause)
    key_up(name_or_vk)
    time.sleep(pause)


def hotkey(*names, pause: float = 0.04) -> None:
    for n in names:
        key_down(n)
        time.sleep(pause)
    for n in reversed(names):
        key_up(n)
        time.sleep(pause)


def type_unicode(text: str, delay: float = 0.004) -> None:
    for ch in text:
        inp = INPUT(type=1)
        inp.u.ki.wVk = 0
        inp.u.ki.wScan = ord(ch)
        inp.u.ki.dwFlags = 0x0004
        _send(inp)
        inp = INPUT(type=1)
        inp.u.ki.wVk = 0
        inp.u.ki.wScan = ord(ch)
        inp.u.ki.dwFlags = 0x0004 | 0x0002
        _send(inp)
        time.sleep(delay)


def get_clipboard() -> str:
    for _ in range(30):
        if user32.OpenClipboard(None):
            break
        time.sleep(0.03)
    else:
        raise RuntimeError("could not open clipboard")
    try:
        if not user32.IsClipboardFormatAvailable(13):
            return ""
        h = user32.GetClipboardData(13)
        if not h:
            return ""
        ptr = kernel32.GlobalLock(h)
        try:
            return ctypes.wstring_at(ptr) if ptr else ""
        finally:
            kernel32.GlobalUnlock(h)
    finally:
        user32.CloseClipboard()


def set_clipboard(text: str) -> None:
    data = (text + "\0").encode("utf-16-le")
    for _ in range(30):
        if user32.OpenClipboard(None):
            break
        time.sleep(0.03)
    else:
        raise RuntimeError("could not open clipboard")
    try:
        user32.EmptyClipboard()
        h = kernel32.GlobalAlloc(0x0002, len(data))
        if not h:
            raise OSError("GlobalAlloc failed")
        ptr = kernel32.GlobalLock(h)
        if not ptr:
            raise OSError("GlobalLock failed")
        try:
            ctypes.memmove(ptr, data, len(data))
        finally:
            kernel32.GlobalUnlock(h)
        if not user32.SetClipboardData(13, h):
            kernel32.GlobalFree(h)
            raise OSError("SetClipboardData failed")
    finally:
        user32.CloseClipboard()


def move_click(x: int, y: int, button: str = "left") -> None:
    user32.SetCursorPos(int(x), int(y))
    time.sleep(0.05)
    down, up = (0x0002, 0x0004) if button == "left" else (0x0008, 0x0010)
    user32.mouse_event(down, 0, 0, 0, 0)
    time.sleep(0.04)
    user32.mouse_event(up, 0, 0, 0, 0)
    time.sleep(0.08)


def double_click(x: int, y: int) -> None:
    user32.SetCursorPos(int(x), int(y))
    time.sleep(0.05)
    for _ in range(2):
        user32.mouse_event(0x0002, 0, 0, 0, 0)
        time.sleep(0.02)
        user32.mouse_event(0x0004, 0, 0, 0, 0)
        time.sleep(0.05)


def get_window_title(hwnd: int) -> str:
    n = user32.GetWindowTextLengthW(hwnd)
    b = ctypes.create_unicode_buffer(n + 1)
    user32.GetWindowTextW(hwnd, b, n + 1)
    return b.value


def get_window_rect(hwnd: int) -> tuple[int, int, int, int]:
    r = w.RECT()
    user32.GetWindowRect(hwnd, ctypes.byref(r))
    return r.left, r.top, r.right, r.bottom


def list_windows(title_substr: str = "") -> list[dict]:
    out = []

    @ctypes.WINFUNCTYPE(ctypes.c_bool, w.HWND, w.LPARAM)
    def cb(hwnd, lp):
        if user32.IsWindowVisible(hwnd):
            title = get_window_title(hwnd)
            if title and title_substr.lower() in title.lower():
                rect = get_window_rect(hwnd)
                area = max(0, rect[2] - rect[0]) * max(0, rect[3] - rect[1])
                out.append({"hwnd": hwnd, "title": title, "rect": rect, "area": area})
        return True

    user32.EnumWindows(cb, 0)
    out.sort(key=lambda x: x["area"], reverse=True)
    return out


def find_firefox_window() -> dict | None:
    wins = [
        x for x in list_windows("Firefox")
        if x["rect"][2] > x["rect"][0] + 200
    ]
    return wins[0] if wins else None


def focus_window(hwnd: int) -> bool:
    if user32.IsIconic(hwnd):
        user32.ShowWindow(hwnd, 9)
        time.sleep(0.3)
    user32.SetForegroundWindow(hwnd)
    time.sleep(0.25)
    if user32.GetForegroundWindow() != hwnd:
        user32.SwitchToThisWindow(hwnd, True)
        time.sleep(0.35)
    return user32.GetForegroundWindow() == hwnd


if __name__ == "__main__":
    ff = find_firefox_window()
    print("firefox:", ff)
    if ff:
        print("focused:", focus_window(ff["hwnd"]))
