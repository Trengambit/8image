#!/usr/bin/env python
"""End-to-end verification for the public /help page + its real demo media.

Run against the built SPA served by an isolated E2E server on 5573:

    .\\venv\\Scripts\\python.exe tools\\help_media\\verify_help.py
    .\\venv\\Scripts\\python.exe tools\\help_media\\verify_help.py --base http://127.0.0.1:5573

Checks HTTP route/SEO/sitemap/media, direct load + SPA nav from the landing page,
desktop/tablet/phone overflow, the dynamic demo playlist (all 7 clips, WebM
playback + live captions + GIF fallback + preload=none), deep links, the
collapsible control reference, FAQ, footer/header Help links, signed-in view,
accessibility basics, reduced motion and Firefox playback.

Writes a JSON report to %TEMP%/8image-help-verify.json and exits non-zero on
any failure. It refuses non-loopback bases.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
import time
import traceback
from pathlib import Path
from urllib.parse import urlparse

import requests
from playwright.sync_api import sync_playwright

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT_HELP = ROOT / "frontend" / "public" / "help"
TITLE = "Help & tutorials — How to use 8image"
DESCRIPTION_PREFIX = "Learn 8image step by step: upload a photo, enhance it to 8K, crop, adjust, add branding"
OG_TITLE = "Help & tutorials — How to use 8image"
OG_DESC_PREFIX = "Watch real desktop and phone demos, follow the written steps and look up every button"

DEMOS = [
    ("enhance-desktop", "desktop", "New photo → My photos"),
    ("editor-desktop", "desktop", "Four-tab editor"),
    ("branding-logo-edge", "desktop", "Logo-only & exact edge"),
    ("download-history", "desktop", "Save & download"),
    ("gallery-desktop", "desktop", "Community downloads"),
    ("mobile-editor", "phone", "Phone editor & gestures"),
    ("submit-gallery", "desktop", "Community share & update"),
]
MANIFEST = json.loads((OUT_HELP / "media-manifest.json").read_text(encoding="utf-8"))


def fmt_clock(seconds: float) -> str:
    # Match JavaScript's Math.round (half up), used by helpMedia.formatClock.
    s = max(0, int(math.floor(float(seconds or 0) + 0.5)))
    return f"{s // 60}:{s % 60:02d}"


def parse_clock(text: str) -> int:
    minutes, seconds = text.strip().split(":")
    return int(minutes) * 60 + int(seconds)

RESULTS: list[dict] = []
FAILURES: list[str] = []


def check(name: str, cond, detail="") -> None:
    ok = bool(cond)
    RESULTS.append({"name": name, "ok": ok, "detail": "" if ok else str(detail)[:600]})
    if ok:
        print(f"PASS {name}", flush=True)
    else:
        print(f"FAIL {name} :: {str(detail)[:600]}", flush=True)
        FAILURES.append(name)


def wait_settle(page, ms: int = 900) -> None:
    """Wait for smooth scrolling to finish (or the timeout)."""
    previous = -1
    for _ in range(30):
        page.wait_for_timeout(100)
        y = page.evaluate("() => window.scrollY")
        if abs(y - previous) < 2:
            break
        previous = y
    page.wait_for_timeout(min(ms, 350))


def read_meta(page) -> dict:
    return page.evaluate(
        """() => {
            const content = (sel) => document.querySelector(sel)?.getAttribute('content') || '';
            const canonical = document.querySelector('link[rel="canonical"]');
            return {
                title: document.title,
                description: content('meta[name="description"]'),
                canonical: canonical ? canonical.getAttribute('href') : '',
                ogTitle: content('meta[property="og:title"]'),
                ogDescription: content('meta[property="og:description"]'),
                ogUrl: content('meta[property="og:url"]'),
                twitterTitle: content('meta[name="twitter:title"]'),
                twitterDescription: content('meta[name="twitter:description"]'),
                robots: content('meta[name="robots"]'),
            };
        }"""
    )


def audit_page(page) -> dict:
    return page.evaluate(
        """() => {
            const alt = Array.from(document.querySelectorAll('img')).filter((i) => !i.hasAttribute('alt')).map((i) => i.outerHTML.slice(0, 120));
            const unlabeled = Array.from(document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea'))
                .filter((el) => {
                    const r = el.getBoundingClientRect();
                    if (!r.width || !r.height || el.disabled) return false;
                    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
                        if (el.labels && el.labels.length) return false;
                    }
                    const name = (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title') || el.innerText || el.getAttribute('placeholder') || '').trim();
                    return !name;
                }).map((el) => el.outerHTML.slice(0, 140));
            const ids = Array.from(document.querySelectorAll('[id]')).map((el) => el.id);
            const dupes = Array.from(new Set(ids.filter((id, i) => ids.indexOf(id) !== i)));
            const headings = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6')).map((h) => ({ level: Number(h.tagName[1]), text: (h.innerText || '').trim().slice(0, 60) }));
            const jumps = [];
            for (let i = 1; i < headings.length; i += 1) {
                if (headings[i].level > headings[i - 1].level + 1) jumps.push([headings[i - 1], headings[i]]);
            }
            return {
                missingAlt: alt,
                unlabeled,
                duplicateIds: dupes,
                h1Count: headings.filter((h) => h.level === 1).length,
                headingJumps: jumps,
                headingCount: headings.length,
                overflow: { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, iw: window.innerWidth },
            };
        }"""
    )


def run_http(base: str) -> None:
    print("\n== HTTP: route, SEO, sitemap, media ==", flush=True)
    s = requests.Session()
    r = s.get(base + "/help", timeout=20)
    html = r.text
    check("GET /help → 200 text/html", r.status_code == 200 and "text/html" in r.headers.get("Content-Type", ""))
    check("server title is Help & tutorials — How to use 8image", f"<title>{TITLE.replace('&', '&amp;')}</title>" in html, html[:400])
    check("meta description matches route meta", DESCRIPTION_PREFIX in html or DESCRIPTION_PREFIX.replace("8K", "8K") in html)
    check("canonical is /help", f'rel="canonical" href="{base}/help"' in html)
    check("robots allows indexing /help", 'name="robots" content="index,follow"' in html)
    check("og:url is /help", f'property="og:url" content="{base}/help"' in html)
    check("og:title / twitter:title", f'property="og:title" content="{OG_TITLE.replace("&", "&amp;")}"' in html and 'name="twitter:title"' in html)
    check("og/twitter descriptions", OG_DESC_PREFIX.replace("&", "&amp;") in html and 'name="twitter:description"' in html)
    check("og:image + twitter:card present", 'property="og:image"' in html and 'name="twitter:card" content="summary_large_image"' in html)
    check("no template placeholders left", "{{" not in html)
    ld_match = re.search(r'<script type="application/ld\+json"[^>]*>(.*?)</script>', html, re.S)
    ld = None
    try:
        ld = json.loads(ld_match.group(1)) if ld_match else None
    except Exception:
        ld = None
    check("JSON-LD parses", bool(ld), ld_match.group(1)[:200] if ld_match else "missing")
    ld_urls = json.dumps(ld or {})
    check("JSON-LD is a WebPage for /help", '"@type": "WebPage"' in json.dumps(ld or {}) or '"@type":"WebPage"' in ld_urls, ld_urls[:300])
    check("JSON-LD url is /help", f"{base}/help" in ld_urls, ld_urls[:300])

    # trailing slash + query
    r2 = s.get(base + "/help/", timeout=20)
    check("GET /help/ → 200 canonical /help", r2.status_code == 200 and f'rel="canonical" href="{base}/help"' in r2.text)
    r3 = s.get(base + "/help?utm_source=test", timeout=20)
    check("GET /help?query → 200", r3.status_code == 200)
    # sitemap + robots
    sm = s.get(base + "/sitemap.xml", timeout=20)
    check("sitemap includes /help", sm.status_code == 200 and f"<loc>{base}/help</loc>" in sm.text)
    check("sitemap still includes /, /showcase, legal, not /admin", all(f"<loc>{base}{p}</loc>" in sm.text for p in ["/", "/showcase", "/privacy", "/terms"]) and "/admin" not in sm.text)
    robots = s.get(base + "/robots.txt", timeout=20).text
    check("robots.txt allows /help and keeps the sitemap link", "Disallow: /help" not in robots and f"Sitemap: {base}/sitemap.xml" in robots)

    # manifest + media
    manifest_path = OUT_HELP / "media-manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    check("manifest has all 7 demos", set(manifest["demos"]) == {d[0] for d in DEMOS}, list(manifest["demos"]))
    r = s.get(base + "/help/media-manifest.json", timeout=20)
    check(
        "served demo manifest matches the recorded clips and captions",
        r.status_code == 200
        and "json" in r.headers.get("Content-Type", "")
        and r.json().get("demos") == manifest["demos"],
    )
    mime_expected = {"webm": "video/webm", "gif": "image/gif", "jpg": "image/jpeg"}
    for demo_id, _platform, _label in DEMOS:
        entry = manifest["demos"].get(demo_id) or {}
        for key, ext in (("webm", "webm"), ("gif", "gif"), ("poster", "jpg")):
            rel = entry.get(key)
            ok = False
            detail = ""
            if rel:
                rr = s.get(f"{base}/help/{rel}", timeout=60, stream=True)
                ctype = rr.headers.get("Content-Type", "")
                length = rr.headers.get("Content-Length")
                rr.close()
                ok = rr.status_code == 200 and mime_expected[ext] in ctype and length and int(length) > 2000
                detail = (rr.status_code, ctype, length)
            check(f"{demo_id} {key} served with correct type ({rel})", ok, detail)
        caps = entry.get("captions") or []
        check(f"{demo_id} manifest has captions + duration", len(caps) >= 5 and caps[0]["start"] == 0 and entry.get("durationSec", 0) > 10, (len(caps), entry.get("durationSec")))
    guide = s.get(base + "/help/8image-help-guide.txt", timeout=30)
    check(
        "current written guide served at /help/8image-help-guide.txt",
        guide.status_code == 200
        and "text/plain" in guide.headers.get("Content-Type", "")
        and len(guide.text) > 50000
        and guide.text.splitlines() == (OUT_HELP / "8image-help-guide.txt").read_text(encoding="utf-8").splitlines(),
        (guide.status_code, len(guide.text)),
    )
    guide_copy = " ".join(guide.text.split())
    check(
        "guide covers quick start, demos, controls, FAQ and saved downloads",
        all(
            k in guide_copy
            for k in [
                "QUICK START",
                "WATCH THE DEMOS",
                "EVERY BUTTON, EXPLAINED",
                "TROUBLESHOOTING",
                "Save photo",
                "Save & download",
                "Save & share",
                "Save & update",
                "Other versions",
                "Original photo",
                "Enhanced 8K",
                "Crop → Adjust → Brand → Finish",
                "Aspect ratio",
                "Full resolution",
                "6144 × 7680",
                "6144 × 6144",
                "Saved crop",
                "drag the ruler",
                "Pinch to zoom",
                "Final edit",
                "COMMUNITY & REWARDS",
            ]
        ),
    )
    check(
        "guide documents the Account hub instead of the old separate pages",
        all(
            k in guide_copy
            for k in [
                "Account hub",
                "Profile & security",
                "Tokens & billing",
                "Account → Tokens & billing",
                "Account → Help",
                "Sign out",
            ]
        )
        and not any(
            k in guide_copy
            for k in [
                "Add tokens page",
                "Billing page",
                "billing page",
                "Account & security",
                "Account & data",
                "Account, billing",
                "public gallery",
                "Public gallery",
                "public-gallery",
                "showcase credit",
                "Your history",
                "Open the app",
                "gallery",
            ]
        ),
    )
    check(
        "guide explains Community credit per approval, use notes and receipts",
        all(
            k in guide_copy
            for k in [
                "New photo",
                "My photos",
                "Using this photo?",
                "Copy credit",
                "Downloaded N times",
                "Your Community posts",
                "View receipts",
                "Share with Community",
                "Update Community post",
                "0.25 Community credit",
                "Four approvals reach 1.00 credit and add 1 token automatically",
            ]
        )
        and "4 credits add 1 token" not in guide_copy,
    )


def run_browsers(base: str) -> None:
    print("\n== Chromium: responsive, a11y, content, nav, playlist, reference, FAQ ==", flush=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)

        # ── responsive pass ───────────────────────────────────────────────
        for width, height, mobile in [(1440, 900, False), (768, 1024, False), (390, 844, True)]:
            print(f"\n-- {width}x{height} --", flush=True)
            ctx = browser.new_context(viewport={"width": width, "height": height}, is_mobile=mobile, has_touch=mobile, locale="en-US")
            page = ctx.new_page()
            console_errors, page_errors = [], []
            page.on("pageerror", lambda err: page_errors.append(str(err)))
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.goto(base + "/help", wait_until="domcontentloaded", timeout=30000)
            page.get_by_role("heading", name="The 8image field guide.", level=1).wait_for(timeout=20000)
            page.wait_for_timeout(1600)
            body = page.locator("body").inner_text()
            body_lower = body.lower()
            audit = audit_page(page)
            check(f"{width}: single h1 + no heading-level jumps", audit["h1Count"] == 1 and not audit["headingJumps"], (audit["h1Count"], audit["headingJumps"][:2]))
            check(f"{width}: no horizontal overflow", audit["overflow"]["sw"] <= audit["overflow"]["iw"] + 1, audit["overflow"])
            check(f"{width}: images have alt attributes", not audit["missingAlt"], audit["missingAlt"])
            check(f"{width}: visible controls have accessible names", not audit["unlabeled"], audit["unlabeled"][:4])
            check(f"{width}: no duplicate ids", not audit["duplicateIds"], audit["duplicateIds"])
            check(f"{width}: no console/page errors", not console_errors and not page_errors, (console_errors[:3], page_errors[:2]))
            for phrase in [
                "Free trial vs paid tokens",
                "Watch the demos",
                "Choose a shape and keep the crop at full resolution",
                "Aspect ratio",
                "6144 × 7680",
                "6144 × 6144",
                "Crop → Adjust → Brand → Finish",
                "Branding",
                "Logo-only branding",
                "Drag to the exact image edge",
                "Pinch to zoom",
                "drag the ruler",
                "Vertical or Horizontal",
                "105 controls",
                "26 answers",
                "Community",
                "Community & rewards",
                "Download & My photos",
                "New photo",
                "My photos",
                "Pricing & account",
                "Every button, explained",
                "Troubleshooting & FAQ",
                "Account hub",
                "Tokens & billing",
                "Profile & security",
                "Sign out",
                "Photo by",
                "Using this photo?",
                "Copy credit",
                "Downloaded N times",
                "Your Community posts",
                "View receipts",
                "Share with Community",
                "Update Community post",
                "Community credit",
                "Four approvals reach 1.00 credit and add 1 token automatically",
                "Save & download",
                "Save & share",
                "Save & update",
                "Finish",
                "Save photo",
                "Other versions",
                "Original photo",
                "Enhanced 8K",
                "0.25",
                "14 days",
                "HEIC",
                "50 MB",
            ]:
                if phrase.lower() not in body_lower:
                    check(f"{width}: copy mentions “{phrase}”", False, "missing from body")
            check(
                f"{width}: editor guidance omits fixed-size presets, the Size tab and phone lock",
                not any(
                    term in body_lower
                    for term in [
                        "double-tap",
                        "press one more time to unlock",
                        "tap twice to adjust",
                        "size → crop",
                        "custom size",
                        "1080 × 1080",
                        "five-step editor",
                    ]
                ),
            )
            check(
                f"{width}: old gallery / Add tokens / account wording is gone",
                not any(
                    term in body_lower
                    for term in [
                        "public gallery",
                        "public-gallery",
                        "gallery",
                        "add tokens",
                        "billing page",
                        "account & security",
                        "account & data",
                        "account, billing",
                        "showcase credit",
                        "your history",
                        "open app",
                    ]
                ),
                [
                    term
                    for term in [
                        "public gallery",
                        "public-gallery",
                        "gallery",
                        "add tokens",
                        "billing page",
                        "account & security",
                        "account & data",
                        "account, billing",
                        "showcase credit",
                        "your history",
                        "open app",
                    ]
                    if term in body_lower
                ],
            )
            check(f"{width}: footer Help + AGPL source + legal links", page.locator('footer a[href="/help"]').count() == 1 and page.locator('footer a[href="https://github.com/Trengambit/8image"]').count() == 1 and page.locator('footer a[href="/terms"]').count() == 1)
            footer_community = page.locator('footer a[href="/showcase"]')
            check(
                f"{width}: footer names Community and Help & tutorials",
                footer_community.count() == 1
                and footer_community.inner_text().strip() == "Community"
                and page.locator('footer a[href="/help"]').inner_text().strip() == "Help & tutorials",
                footer_community.inner_text().strip() if footer_community.count() else "",
            )
            if width >= 1024:
                nav_help = page.locator('nav[aria-label="Public navigation"] a[href="/help"]')
                check("1440: PublicHeader Help link is current", nav_help.count() == 1 and nav_help.get_attribute("aria-current") == "page")
                public_nav_text = page.locator('nav[aria-label="Public navigation"]').inner_text()
                check(
                    "1440: PublicHeader shows How it works · Community · Pricing · Help",
                    all(
                        k in public_nav_text
                        for k in ["How it works", "Community", "Pricing", "Help"]
                    ),
                    public_nav_text,
                )
                hero_badge = page.locator('header a[href="#demo-editor-desktop"] span.tabular-nums').first.inner_text().strip()
                hero_phone = page.locator('header a[href="#demo-mobile-editor"]').first.inner_text()
                check(
                    "1440: hero badges use the manifest's real durations",
                    hero_badge == fmt_clock(MANIFEST["demos"]["editor-desktop"]["durationSec"])
                    and fmt_clock(MANIFEST["demos"]["mobile-editor"]["durationSec"]) in hero_phone,
                    (hero_badge, hero_phone[-40:]),
                )
                sticky = page.evaluate("() => { const el = document.querySelector('aside .help-toc-scroll'); return el ? getComputedStyle(el).position : ''; }")
                check("1440: desktop contents rail is sticky", sticky == "sticky", sticky)
                page.locator('nav[aria-label="On this page"]:visible a[href="#branding"]').first.click()
                wait_settle(page)
                top = page.evaluate("() => Math.round(document.getElementById('branding').getBoundingClientRect().top)")
                active = page.locator('nav[aria-label="On this page"]:visible a[href="#branding"]').first.get_attribute("data-active")
                check("1440: TOC jump lands on Branding below the header", 60 <= top <= 180 and active == "true", (top, active))
                check("1440: jump keeps page free of horizontal overflow", page.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1"))
            else:
                # sticky mobile jump bar + hamburger Help
                nav_box = page.evaluate("() => { const n = document.querySelector('.help-no-print nav[aria-label=\"On this page\"]'); if (!n) return null; const s = getComputedStyle(n.parentElement); return { pos: s.position, top: Math.round(n.parentElement.getBoundingClientRect().top), sw: n.scrollWidth, cw: n.clientWidth }; }")
                check(f"{width}: sticky jump bar present with internal scroll", bool(nav_box) and nav_box["pos"] == "sticky" and nav_box["sw"] > nav_box["cw"], nav_box)
                chip = page.locator('nav[aria-label="On this page"]:visible a[href="#pricing"]').first
                chip.scroll_into_view_if_needed()
                chip.click()
                wait_settle(page)
                top = page.evaluate("() => Math.round(document.getElementById('pricing').getBoundingClientRect().top)")
                check(f"{width}: mobile jump chip lands on Pricing below the sticky bar", 95 <= top <= 210, top)
                page.evaluate("() => window.scrollTo(0, 0)")
                page.wait_for_timeout(300)
                page.get_by_role("button", name="Open navigation menu").click()
                dialog = page.get_by_role("dialog")
                dialog.wait_for(state="visible", timeout=5000)
                help_btn = dialog.get_by_role("button", name="Help", exact=True)
                check(f"{width}: mobile menu exposes Help (current)", help_btn.count() == 1 and help_btn.get_attribute("aria-current") == "page")
                page.keyboard.press("Escape")
                dialog.wait_for(state="detached", timeout=4000)
            page.close()
            ctx.close()

        # ── deep link + playlist ─────────────────────────────────────────
        print("\n-- demo playlist / deep link / playback --", flush=True)
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, locale="en-US", accept_downloads=True)
        page = ctx.new_page()
        console_errors, page_errors = [], []
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
        page.goto(base + "/help#demo-mobile-editor", wait_until="domcontentloaded", timeout=30000)
        page.get_by_role("heading", name="The 8image field guide.", level=1).wait_for(timeout=20000)
        page.locator("#demo-mobile-editor").wait_for(state="visible", timeout=15000)
        page.wait_for_timeout(1200)
        check("deep link #demo-mobile-editor selects the phone clip", page.locator("#demo-mobile-editor").get_attribute("data-platform") == "phone")
        check("deep link activates the Phone platform tab", page.get_by_role("group", name="Filter demos by device").get_by_role("button", name=re.compile("^Phone")).get_attribute("aria-pressed") == "true")
        top = page.evaluate("() => Math.round(document.getElementById('demo-player-anchor').getBoundingClientRect().top)")
        check("deep link scrolls the player into view", -20 <= top <= 140, top)
        webm_before = page.evaluate("() => performance.getEntriesByType('resource').filter((r) => r.name.endsWith('.webm')).length")
        check("preload=none: no .webm fetched before pressing play", webm_before == 0, webm_before)

        # Every demo reachable via platform tab + chapter chip; steps + transcript present.
        for demo_id, platform, label in DEMOS:
            group = page.get_by_role("group", name="Filter demos by device")
            group.get_by_role("button", name=re.compile("^Desktop" if platform == "desktop" else "^Phone")).click()
            page.wait_for_timeout(200)
            chip = page.get_by_role("group", name="Choose a demo chapter").get_by_role("button", name=re.compile(re.escape(label)))
            chip.click()
            article = page.locator(f"#demo-{demo_id}")
            article.wait_for(state="visible", timeout=8000)
            page.wait_for_timeout(350)
            info = article.evaluate(
                """(el) => {
                    const v = el.querySelector('video');
                    return {
                        id: el.id,
                        steps: el.querySelectorAll('details ol li').length,
                        transcript: el.querySelectorAll('details ul li').length,
                        pressed: true,
                        src: v ? (v.getAttribute('src') || v.querySelector('source')?.getAttribute('src') || '') : '',
                        poster: v ? v.getAttribute('poster') : '',
                        preload: v ? v.preload : '',
                        muted: v ? v.muted : null,
                        loop: v ? v.loop : null,
                        inline: v ? v.playsInline : null,
                        autoplay: v ? v.autoplay : null,
                        controls: v ? v.controls : null,
                    };
                }"""
            )
            active_chip = page.get_by_role("group", name="Choose a demo chapter").get_by_role("button", name=re.compile(re.escape(label))).get_attribute("aria-pressed")
            check(f"playlist: {demo_id} selected via {platform} tab + chapter chip", info["id"] == f"demo-{demo_id}" and active_chip == "true")
            check(f"playlist: {demo_id} has steps + transcript", info["steps"] >= 5 and info["transcript"] >= 5, (info["steps"], info["transcript"]))
            check(f"playlist: {demo_id} video is muted/loop/playsinline/preload=none/not autoplay", info["muted"] is True and info["loop"] is True and info["inline"] is True and info["preload"] == "none" and info["autoplay"] is False and info["controls"] is False, info)
            check(f"playlist: {demo_id} uses its own webm + poster", info["src"].endswith(f"{demo_id}.webm") and info["poster"].endswith(f"{demo_id}-poster.jpg"), (info["src"], info["poster"]))
            expected_clock = fmt_clock(MANIFEST["demos"][demo_id]["durationSec"])
            chip_text = chip.inner_text()
            check(f"playlist: {demo_id} chapter chip duration matches the manifest ({expected_clock})", expected_clock in chip_text, chip_text)
            stamp_texts = [
                text.strip() for text in article.locator("details ul li > span:first-child").all_text_contents()
            ]
            try:
                stamps = [parse_clock(stamp) for stamp in stamp_texts]
            except Exception:
                stamps = []
            clip_len = MANIFEST["demos"][demo_id]["durationSec"]
            check(
                f"playlist: {demo_id} transcript timestamps stay inside the recorded clip ({clip_len:.1f}s)",
                len(stamps) >= 5 and max(stamps) < clip_len + 0.5 and min(stamps) == 0,
                (stamps, clip_len),
            )
            manifest_captions = [c["text"] for c in MANIFEST["demos"][demo_id]["captions"]]
            transcript_texts = [
                text.strip()
                for text in article.locator("details ul li > span:last-child").all_text_contents()
            ]
            check(
                f"playlist: {demo_id} authored transcript matches the manifest captions",
                transcript_texts == manifest_captions,
                (transcript_texts[:2], manifest_captions[:2]),
            )

        # Playback: pick enhance, press play, check currentTime, captions, pause, GIF, transcript.
        group = page.get_by_role("group", name="Filter demos by device")
        group.get_by_role("button", name=re.compile("^Desktop")).click()
        page.wait_for_timeout(200)
        page.get_by_role("group", name="Choose a demo chapter").get_by_role("button", name=re.compile("New photo → My photos")).click()
        article = page.locator("#demo-enhance-desktop")
        article.wait_for(state="visible", timeout=8000)
        page.wait_for_timeout(400)
        play_btn = article.get_by_role("button", name=re.compile(r"^Play demo:"))
        check("selected clip shows a labelled play button", play_btn.count() == 1)
        media_top = page.evaluate("() => Math.round(document.getElementById('demo-player-anchor').getBoundingClientRect().top)")
        play_btn.click()
        page.wait_for_timeout(1600)
        state = article.evaluate(
            """(el) => {
                const v = el.querySelector('video');
                return { paused: v.paused, t: v.currentTime, ready: v.readyState, controls: v.controls, posterHidden: !el.querySelector('button[aria-label^="Play demo"]'), caption: (el.querySelector('div[aria-live="polite"]')?.innerText || '').trim() };
            }"""
        )
        check("video plays after pressing play (currentTime advances, native controls on)", state["paused"] is False and state["t"] > 0.25 and state["controls"] is True and state["posterHidden"] is True, state)
        check("live caption is shown while playing", len(state["caption"]) > 5, state["caption"])
        webm_after = page.evaluate("() => performance.getEntriesByType('resource').filter((r) => r.name.endsWith('.webm')).map((r) => r.name.split('/').pop())")
        check("webm is fetched on play only", any(name == "enhance-desktop.webm" for name in webm_after), webm_after)
        gif_btn = article.get_by_role("button", name="GIF", exact=True)
        gif_btn.click()
        page.wait_for_timeout(900)
        gif_state = article.evaluate(
            """(el) => {
                const img = el.querySelector('img[alt^="Animated GIF demo"]');
                return { hasImg: !!img, complete: img ? img.complete : false, w: img ? img.naturalWidth : 0, src: img ? img.getAttribute('src') : '', videoPaused: el.querySelector('video')?.paused };
            }"""
        )
        check("GIF fallback loads and IS the animated GIF", gif_state["hasImg"] and gif_state["complete"] and gif_state["w"] > 0 and gif_state["src"].endswith("enhance-desktop.gif"), gif_state)
        article.get_by_role("button", name="Video", exact=True).click()
        page.wait_for_timeout(350)
        summary = article.locator("details summary").filter(has_text="Steps & transcript")
        summary.click()
        page.wait_for_timeout(300)
        transcript_visible = article.locator("details ul li").first.is_visible()
        transcript_text = article.locator("details").inner_text()
        t_lower = transcript_text.lower()
        enhance_clock = fmt_clock(MANIFEST["demos"]["enhance-desktop"]["durationSec"])
        check(
            "steps & transcript expand and show both (with recorded length)",
            transcript_visible
            and "steps" in t_lower
            and "transcript" in t_lower
            and "Enhance a photo" in transcript_text
            and f"Recorded length {enhance_clock}" in transcript_text,
            transcript_text[:240],
        )
        article.evaluate("(el) => el.querySelector('video')?.pause()")
        page.wait_for_timeout(250)
        page.evaluate("() => { const el = document.getElementById('demo-enhance-desktop'); el.scrollIntoView({ block: 'center' }); }")
        page.wait_for_timeout(300)

        # Hero link jumps + selects the phone clip.
        page.evaluate("() => window.scrollTo(0, 0)")
        page.wait_for_timeout(300)
        page.locator('header a[href="#demo-mobile-editor"]').first.click()
        page.locator("#demo-mobile-editor").wait_for(state="visible", timeout=8000)
        wait_settle(page)
        hero_top = page.evaluate("() => Math.round(document.getElementById('demo-player-anchor').getBoundingClientRect().top)")
        check("hero phone card selects the phone clip and scrolls to the player", page.locator("#demo-mobile-editor").count() == 1 and -20 <= hero_top <= 140, hero_top)

        # Demo anchor links (TOC children / “Watch …”) all resolve by selecting the clip.
        page.locator('nav[aria-label="On this page"]:visible a[href="#demos"]').first.click()
        wait_settle(page)
        demo_anchor_ok = True
        demo_anchor_detail = ""
        try:
            page.locator('nav[aria-label="On this page"]:visible a[href="#demo-editor-desktop"]').first.click()
            page.locator("#demo-editor-desktop").wait_for(state="visible", timeout=6000)
        except Exception as exc:
            demo_anchor_ok = False
            demo_anchor_detail = str(exc)[:200]
        check("demo TOC anchor #demo-editor-desktop selects the editor clip", demo_anchor_ok, demo_anchor_detail)

        # ── control reference + FAQ ─────────────────────────────────────
        print("\n-- control reference / FAQ --", flush=True)
        page.locator('nav[aria-label="On this page"]:visible a[href="#reference"]').first.click()
        wait_settle(page)
        ref = page.locator(".help-reference")
        ref_groups = ref.locator("details.help-ref-group")
        open_count = lambda: ref.locator("details.help-ref-group[open]").count()
        check("reference has 10 collapsible groups, all closed initially", ref_groups.count() == 10 and open_count() == 0, (ref_groups.count(), open_count()))
        ref_groups.first.locator("summary").click()
        page.wait_for_timeout(300)
        check("opening a reference group reveals its controls", open_count() == 1 and ref_groups.first.locator("dd").first.is_visible())
        search = page.locator("#help-control-search")
        search.fill("outline")
        page.wait_for_timeout(400)
        search_text = ref.inner_text()
        open_after_search = open_count()
        check("searching 'outline' expands matching groups with outline rows", open_after_search >= 1 and "Text outline" in search_text and "outline" in search_text.lower(), (open_after_search, search_text[:120]))
        search.fill("zzzz-no-such-control")
        page.wait_for_timeout(350)
        check("no-match search shows a helpful empty state", ref.get_by_text("No controls match", exact=False).count() == 1)
        page.get_by_role("button", name="Clear control search").click()
        page.wait_for_timeout(250)
        check("clearing the search restores all groups", ref_groups.count() == 10 and page.locator("#help-control-search").input_value() == "")
        page.get_by_role("button", name="Expand all").click()
        page.wait_for_timeout(350)
        check("Expand all opens every group", open_count() == 10, open_count())
        total_dt = ref.locator("dt").count()
        check("every control row is present (105 rows across 10 groups)", total_dt == 105, total_dt)
        ref_expanded = ref.inner_text()
        check(
            "reference documents the Account hub, its tabs and Sign out",
            "Account hub → Tokens & billing" in ref_expanded
            and "Account → Profile & security" in ref_expanded
            and "Account → Help" in ref_expanded
            and "four items" in ref_expanded.lower()
            and "Sign out" in ref_expanded,
        )
        check(
            "reference documents the new navigation, avatar menu and Community controls",
            all(
                k in ref_expanded
                for k in [
                    "New photo",
                    "My photos",
                    "Avatar menu",
                    "Community",
                    "Token balance chip",
                    "Photo by",
                    "Copy credit",
                    "Downloaded N times",
                    "Using this photo?",
                    "Your Community posts",
                    "View receipts",
                    "Share with Community",
                    "Update Community post",
                    "Other versions (Community)",
                    "? (action help)",
                    "Download (free trial)",
                ]
            ),
        )
        check(
            "reference covers the Crop presets, four Adjust tools, ruler and touch gestures",
            all(
                item in ref_expanded
                for item in [
                    "Visual presets",
                    "Full preset list (Aspect ratio)",
                    "Full resolution",
                    "Saved crop",
                    "Reset crop and adjustments",
                    "Rotate, Vertical or Horizontal",
                    "Zoom",
                    "Angle buttons",
                    "Adjustment ruler",
                    "Swipe across the preview",
                    "Pinch to zoom",
                ]
            ),
        )
        page.get_by_role("button", name="Collapse all").click()
        page.wait_for_timeout(300)
        check("Collapse all closes every group", open_count() == 0, open_count())
        page.get_by_role("group", name="Filter controls by device").get_by_role("button", name="Phone", exact=True).click()
        page.wait_for_timeout(350)
        phone_dt = ref.locator("details.help-ref-group[open] dt").count()
        phone_text = ref.inner_text()
        check(
            "Phone filter narrows the reference to phone-capable rows and keeps matching groups open",
            0 < phone_dt < total_dt and "Pinch to zoom" in phone_text and "Showing" in phone_text,
            (phone_dt, total_dt),
        )
        page.get_by_role("group", name="Filter controls by device").get_by_role("button", name="All devices", exact=True).click()
        page.wait_for_timeout(250)

        faq = page.locator("#troubleshooting")
        faq.scroll_into_view_if_needed()
        page.wait_for_timeout(350)
        faq_groups = faq.locator("details.help-faq-group")
        check("FAQ groups start collapsed (2 groups)", faq_groups.count() == 2 and faq.locator("details.help-faq-group[open]").count() == 0, faq_groups.count())
        faq_groups.first.locator("summary").first.click()
        page.wait_for_timeout(300)
        check("opening a FAQ group reveals its questions", faq_groups.first.locator("details.help-faq-item").count() >= 8)
        first_q = faq_groups.first.locator("details.help-faq-item summary").first
        first_q.click()
        page.wait_for_timeout(300)
        first_answer_text = faq_groups.first.inner_text()
        check(
            "opening the first FAQ explains saving and downloading",
            faq_groups.first.locator("details.help-faq-item p").first.is_visible()
            and "Save photo" in first_answer_text
            and "Download" in first_answer_text
            and "Drafts save automatically" in first_answer_text
            and "Save & download" in first_answer_text
            and "My photos" in first_answer_text,
            first_answer_text[:200],
        )
        faq_groups.first.locator("details.help-faq-item summary").nth(3).click()
        page.wait_for_timeout(350)
        faq_text = faq_groups.first.inner_text()
        check(
            "FAQ explains the adjustment ruler, angle reset and two-finger zoom",
            "drag the ruler" in faq_text
            and "0° to reset" in faq_text
            and "pinch to zoom" in faq_text,
            faq_text[:200],
        )
        basics_group = faq_groups.nth(1)
        basics_group.locator("summary").first.click()
        page.wait_for_timeout(300)
        basics_questions = " ".join(
            basics_group.locator("details.help-faq-item summary").all_text_contents()
        )
        check(
            "FAQ adds the Community use-note, receipts and new-navigation questions",
            "Using this photo?" in basics_questions
            and "downloads and use notes" in basics_questions
            and "New photo, My photos and Community" in basics_questions,
            basics_questions[-300:],
        )
        use_note_item = (
            basics_group.locator("details.help-faq-item")
            .filter(has_text="What is the “Using this photo?” prompt?")
            .first
        )
        use_note_item.locator("summary").click()
        page.wait_for_timeout(300)
        use_note_text = use_note_item.inner_text()
        check(
            "FAQ explains the optional use note, credit and skip path",
            "Send to photographer" in use_note_text
            and "No thanks" in use_note_text
            and "240" in use_note_text
            and "Copy credit" in use_note_text
            and "No account or email" in use_note_text,
            use_note_text[:240],
        )
        check("playlist/reference interactions raised no console or page errors", not console_errors and not page_errors, (console_errors[:3], page_errors[:2]))
        page.close()
        ctx.close()

        # ── SPA navigation: landing footer/nav → /help, metadata, signed in ──
        print("\n-- SPA navigation, metadata, signed-in --", flush=True)
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, locale="en-US")
        page = ctx.new_page()
        errors = []
        meta_errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.on("console", lambda msg: meta_errors.append(msg.text) if msg.type == "error" else None)
        page.goto(base + "/", wait_until="domcontentloaded")
        page.locator("h1").first.wait_for(timeout=15000)
        page.wait_for_timeout(800)
        footer_help = page.locator('footer a[href="/help"]')
        check("landing footer exposes exactly one Help & tutorials link", footer_help.count() == 1)
        footer_help.click()
        page.wait_for_function("() => window.location.pathname === '/help'", timeout=8000)
        page.get_by_role("heading", name="The 8image field guide.", level=1).wait_for(timeout=15000)
        page.wait_for_timeout(500)
        meta = read_meta(page)
        origin = base
        check("SPA nav landing → /help: title", meta["title"] == TITLE, meta["title"])
        check("SPA nav landing → /help: canonical + og:url", meta["canonical"] == origin + "/help" and meta["ogUrl"] == origin + "/help", (meta["canonical"], meta["ogUrl"]))
        check("SPA nav landing → /help: description + og/twitter", meta["description"].startswith(DESCRIPTION_PREFIX) and meta["ogTitle"] == OG_TITLE and meta["twitterTitle"] == OG_TITLE and meta["twitterDescription"].startswith(OG_DESC_PREFIX), meta)
        check("SPA nav landing → /help: robots stays index,follow", meta["robots"] == "index,follow", meta["robots"])
        check("SPA nav landing → /help: PublicHeader Help is current + console clean", page.locator('nav[aria-label="Public navigation"] a[href="/help"]').get_attribute("aria-current") == "page" and not meta_errors and not errors, (meta_errors[:2], errors[:1]))

        # direct /help meta matches SPA meta
        page.goto(base + "/help", wait_until="domcontentloaded")
        page.get_by_role("heading", name="The 8image field guide.", level=1).wait_for(timeout=15000)
        direct_meta = read_meta(page)
        check("direct /help meta matches SPA (title/desc/canonical/og/twitter/robots)", direct_meta == meta, (direct_meta, meta))

        # signed-in view keeps the app shell (Help is in the avatar menu)
        page.goto(base + "/login", wait_until="domcontentloaded")
        page.locator("#auth-email").fill("pwuser@example.com")
        page.locator("#auth-password").fill("TestPass1!")
        page.locator("form").get_by_role("button", name="Sign in", exact=True).click()
        page.wait_for_function("() => window.location.pathname === '/'", timeout=20000)
        page.goto(base + "/help", wait_until="domcontentloaded")
        page.get_by_role("heading", name="The 8image field guide.", level=1).wait_for(timeout=15000)
        page.wait_for_timeout(900)
        signed_text = page.locator("body").inner_text()
        primary_nav = page.locator('nav[aria-label="Primary navigation"]')
        primary_labels = primary_nav.inner_text() if primary_nav.count() else ""
        check(
            "signed-in /help uses the app shell (New photo / My photos / Community) and greets the user",
            "You're signed in" in signed_text
            and primary_nav.count() == 1
            and all(k in primary_labels for k in ["New photo", "My photos", "Community"])
            and page.locator('nav[aria-label="Public navigation"]').count() == 0
            and page.get_by_test_id("account-menu-button").count() == 1,
            primary_labels,
        )
        check(
            "signed-in /help has no top-level Account / Add tokens nav item",
            "Account" not in primary_labels and "Add tokens" not in primary_labels,
            primary_labels,
        )
        page.get_by_test_id("account-menu-button").click()
        account_menu = page.get_by_test_id("account-menu")
        account_menu.wait_for(state="visible", timeout=4000)
        account_menu_text = account_menu.inner_text()
        check(
            "signed-in /help avatar menu offers Account, Tokens & billing, Help & tutorials, Home page and Sign out",
            all(
                k in account_menu_text
                for k in [
                    "Account",
                    "Tokens & billing",
                    "Help & tutorials",
                    "Home page",
                    "Sign out",
                ]
            )
            and "Admin" not in account_menu_text,
            account_menu_text,
        )
        page.keyboard.press("Escape")
        check("signed-in /help loads media + has no console errors", page.locator("#demo-enhance-desktop video").count() == 1 and not meta_errors and not errors, (meta_errors[:2], errors[:1]))
        page.close()
        ctx.close()

        # ── phone-specific overflow with everything expanded ─────────────
        print("\n-- 390: expanded reference/FAQ + phone playback --", flush=True)
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, locale="en-US")
        page = ctx.new_page()
        errs = []
        page.on("pageerror", lambda err: errs.append(str(err)))
        page.goto(base + "/help#reference", wait_until="domcontentloaded")
        page.get_by_role("heading", name="The 8image field guide.", level=1).wait_for(timeout=20000)
        page.wait_for_timeout(1000)
        page.get_by_role("button", name="Expand all").scroll_into_view_if_needed()
        page.get_by_role("button", name="Expand all").tap()
        page.wait_for_timeout(450)
        page.locator("#faq-fixes summary").first.scroll_into_view_if_needed()
        page.locator("#faq-fixes summary").first.tap()
        page.locator("#faq-fixes details summary").first.tap()
        page.wait_for_timeout(600)
        overflow_open = page.evaluate("() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })")
        check("390: no horizontal overflow with all reference groups + FAQ open", overflow_open["sw"] <= overflow_open["iw"] + 1, overflow_open)
        page.locator('nav[aria-label="On this page"]:visible a[href="#demos"]').first.scroll_into_view_if_needed()
        page.locator('nav[aria-label="On this page"]:visible a[href="#demos"]').first.tap()
        wait_settle(page)
        page.get_by_role("group", name="Filter demos by device").get_by_role("button", name=re.compile("^Phone")).tap()
        page.wait_for_timeout(400)
        art = page.locator("#demo-mobile-editor")
        art.wait_for(state="visible", timeout=8000)
        art.get_by_role("button", name=re.compile(r"^Play demo:")).tap()
        page.wait_for_timeout(1500)
        state = art.evaluate("(el) => { const v = el.querySelector('video'); return { paused: v.paused, t: v.currentTime, portrait: v.videoWidth < v.videoHeight, w: v.videoWidth, h: v.videoHeight }; }")
        check("390: phone clip plays (portrait 390×844 source) on touch context", state["paused"] is False and state["t"] > 0.25 and state["portrait"] is True, state)
        page.wait_for_timeout(300)
        overflow_media = page.evaluate("() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })")
        check("390: no horizontal overflow after phone playback", overflow_media["sw"] <= overflow_media["iw"] + 1, overflow_media)
        check("390: phone playback raises no page errors", not errs, errs[:2])
        page.close()
        ctx.close()

        # ── reduced motion ───────────────────────────────────────────────
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, reduced_motion="reduce", locale="en-US")
        page = ctx.new_page()
        page.goto(base + "/help", wait_until="domcontentloaded")
        page.get_by_role("heading", name="The 8image field guide.", level=1).wait_for(timeout=15000)
        page.wait_for_timeout(500)
        rm = page.evaluate(
            """() => {
                const rise = document.querySelector('.help-rise');
                return {
                    scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
                    anim: rise ? getComputedStyle(rise).animationName : '',
                    dur: rise ? getComputedStyle(rise).animationDuration : '',
                    opacity: rise ? getComputedStyle(rise).opacity : '',
                };
            }"""
        )
        check("reduced motion: entry animation disabled, content visible, scroll auto", rm["scrollBehavior"] == "auto" and (rm["anim"] == "none" or rm["dur"] in ("1e-06s", "0.001ms", "0s")) and rm["opacity"] == "1", rm)
        page.close()
        ctx.close()
        browser.close()

    # ── Firefox playback smoke ───────────────────────────────────────────
    print("\n== Firefox: /help + WebM playback ==", flush=True)
    try:
        with sync_playwright() as p:
            firefox = p.firefox.launch(headless=True)
            ctx = firefox.new_context(viewport={"width": 1280, "height": 900}, locale="en-US")
            page = ctx.new_page()
            errs, cons = [], []
            page.on("pageerror", lambda err: errs.append(str(err)))
            page.on("console", lambda msg: cons.append(msg.text) if msg.type == "error" else None)
            page.goto(base + "/help", wait_until="domcontentloaded", timeout=40000)
            page.get_by_role("heading", name="The 8image field guide.", level=1).wait_for(timeout=25000)
            page.wait_for_timeout(1200)
            h1 = page.locator("h1").inner_text()
            article = page.locator("#demo-enhance-desktop")
            play = article.get_by_role("button", name=re.compile(r"^Play demo:"))
            play.click()
            page.wait_for_timeout(2200)
            state = article.evaluate("(el) => { const v = el.querySelector('video'); return { paused: v.paused, t: v.currentTime, ready: v.readyState, w: v.videoWidth, h: v.videoHeight, hasAudio: v.mozHasAudio }; }")
            overflow = page.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1")
            check("Firefox: /help renders, WebM VP9 plays, muted (no audio track)", h1 == "The 8image field guide." and state["paused"] is False and state["t"] > 0.25 and state["w"] == 1280 and state["hasAudio"] is not True and overflow and not errs and not cons, (h1, state, errs[:2], cons[:2]))
            firefox.close()
    except Exception as exc:  # pragma: no cover - environment without Firefox
        check("Firefox: /help renders, WebM VP9 plays, muted (no audio track)", False, traceback.format_exc()[-500:])


def main() -> None:
    parser = argparse.ArgumentParser(description="Verify the /help page and demo media")
    parser.add_argument("--base", default="http://127.0.0.1:5573")
    args = parser.parse_args()
    base = args.base.rstrip("/")
    if (urlparse(base).hostname or "").lower() not in {"127.0.0.1", "localhost", "::1"}:
        raise SystemExit("Refusing to verify a non-loopback server.")
    try:
        run_http(base)
        run_browsers(base)
    except Exception:
        traceback.print_exc()
        FAILURES.append("unexpected exception")
    passed = sum(1 for r in RESULTS if r["ok"])
    failed = len(FAILURES)
    report = {"base": base, "time": time.strftime("%Y-%m-%d %H:%M:%S"), "passed": passed, "failed": failed, "failures": FAILURES, "results": RESULTS}
    out = Path(os.environ.get("TEMP") or os.environ.get("TMP") or ".") / "8image-help-verify.json"
    out.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"\nHELP_VERIFY passed={passed} failed={failed} :: {out}", flush=True)
    if failed:
        print("FAILED: " + ", ".join(FAILURES), flush=True)
        sys.exit(1)


if __name__ == "__main__":
    main()
