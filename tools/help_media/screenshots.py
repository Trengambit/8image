#!/usr/bin/env python
"""Responsive + accessibility smoke screenshots for the /help page.

Usage (from the repo root, with a server running):
    .\\venv\\Scripts\\python.exe tools\\help_media\\screenshots.py --base http://127.0.0.1:5573
    .\\venv\\Scripts\\python.exe tools\\help_media\\screenshots.py --base http://127.0.0.1:5183 --sizes 390,768,1440

Writes full-page screenshots and JSON checks to --out (default
%TEMP%/8image-help-shots). It never touches production: non-loopback bases are
refused.
"""

import argparse
import json
import os
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]


def default_out():
    return os.path.join(os.environ.get("TEMP") or os.environ.get("TMP") or str(ROOT), "8image-help-shots")


def parse_sizes(raw):
    out = []
    for part in raw.split(","):
        part = part.strip().lower()
        if not part:
            continue
        w, h = part.split("x") if "x" in part else (part, "900")
        out.append((int(w), int(h)))
    return out


def main():
    parser = argparse.ArgumentParser(description="Screenshot the /help page at desktop/tablet/phone widths.")
    parser.add_argument("--base", default="http://127.0.0.1:5183")
    parser.add_argument("--out", default=default_out())
    parser.add_argument("--sizes", default="1440x900,768x1024,390x844")
    parser.add_argument("--page", default="/help")
    parser.add_argument("--full", action="store_true", help="Also capture the full page (default: yes for 1440 and 390)")
    args = parser.parse_args()

    base = args.base.rstrip("/")
    host = (urlparse(base).hostname or "").lower()
    if host not in {"127.0.0.1", "localhost", "::1"}:
        raise SystemExit("Refusing to screenshot a non-loopback server. Start a local server first.")
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    sizes = parse_sizes(args.sizes)

    report = {"base": base, "page": args.page, "time": time.strftime("%Y-%m-%d %H:%M:%S"), "views": []}
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        for (width, height) in sizes:
            ctx = browser.new_context(
                viewport={"width": width, "height": height},
                device_scale_factor=1,
                is_mobile=width <= 480,
                has_touch=width <= 480,
                locale="en-US",
            )
            page = ctx.new_page()
            errors = []
            console_errors = []
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.on(
                "console",
                lambda msg: console_errors.append(msg.text) if msg.type == "error" else None,
            )
            page.goto(base + args.page, wait_until="domcontentloaded", timeout=30000)
            page.locator("h1").first.wait_for(timeout=20000)
            page.wait_for_timeout(1200)
            # Nudge the page so every lazy section is laid out before measuring.
            page.evaluate("() => window.scrollTo(0, 0)")
            page.wait_for_timeout(300)
            overflow = page.evaluate(
                """() => ({
                    scrollWidth: document.documentElement.scrollWidth,
                    clientWidth: document.documentElement.clientWidth,
                    innerWidth: window.innerWidth,
                    bodyScrollWidth: document.body.scrollWidth,
                })"""
            )
            h1 = page.locator("h1").first.inner_text()
            full_height = page.evaluate("() => document.documentElement.scrollHeight")
            viewport_path = out / f"help-{width}-viewport.png"
            page.screenshot(path=str(viewport_path), full_page=False)
            full_path = out / f"help-{width}-full.png"
            if args.full or width in (1440, 390):
                page.screenshot(path=str(full_path), full_page=True)
            # Check in-page anchors resolve to real elements (TOC, jump links, demos).
            anchors = page.evaluate(
                """() => {
                    const ids = Array.from(document.querySelectorAll('.help-page a[href^="#"]'))
                      .map((a) => a.getAttribute('href').slice(1))
                      .filter(Boolean);
                    const unique = Array.from(new Set(ids));
                    // Demo anchors are dynamic: only the selected clip is in the DOM.
                    // They are resolved by the playlist's hashchange / demo-event
                    // handler (and by the initial state on a #demo-<id> deep link);
                    // verify_help.py clicks every one of them.
                    const dynamic = unique.filter((id) => id.startsWith('demo-'));
                    const staticIds = unique.filter((id) => !id.startsWith('demo-'));
                    const missing = staticIds.filter((id) => !document.getElementById(id));
                    return {
                        count: ids.length,
                        unique: unique.length,
                        missing,
                        dynamicDemoAnchors: dynamic.length,
                    };
                }"""
            )
            entry = {
                "width": width,
                "height": height,
                "h1": h1,
                "fullHeight": full_height,
                "overflow": overflow,
                "horizontalOverflow": overflow["scrollWidth"] > overflow["clientWidth"] + 1,
                "anchorCount": anchors["count"],
                "missingAnchors": anchors["missing"],
                "dynamicDemoAnchors": anchors["dynamicDemoAnchors"],
                "pageErrors": errors,
                "consoleErrors": console_errors,
                "viewportShot": str(viewport_path),
                "fullShot": str(full_path) if (args.full or width in (1440, 390)) else None,
            }
            report["views"].append(entry)
            print(
                f"{width}x{height}: h1={h1!r} height={full_height}px "
                f"overflow={'YES' if entry['horizontalOverflow'] else 'no'} "
                f"missingAnchors={anchors['missing']} dynamicDemoAnchors={anchors['dynamicDemoAnchors']} "
                f"consoleErrors={len(console_errors)} pageErrors={len(errors)}",
                flush=True,
            )
            ctx.close()
        browser.close()

    report_path = out / "help-screenshots.json"
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"Report: {report_path}")
    bad = [
        v
        for v in report["views"]
        if v["horizontalOverflow"] or v["missingAnchors"] or v["pageErrors"] or v["consoleErrors"]
    ]
    if bad:
        sys.exit(1)


if __name__ == "__main__":
    main()
