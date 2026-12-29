"""Automated Playwright UI E2E checks for 8image.

Runs against tests/e2e_server.py (default http://127.0.0.1:5566), which mocks
Kie, email delivery, and Stripe redirects. No real image generation, email,
payment, or external OAuth login happens here.

Usage:
    .\\venv\\Scripts\\python.exe tests\\e2e_server.py   # separate terminal
    .\\venv\\Scripts\\python.exe tests\\ui_e2e.py

Environment switches:
    E2E_BASE=http://127.0.0.1:5566
    E2E_BROWSER=chromium|firefox (default chromium)
    E2E_HEADED=1 (show the browser window)
    E2E_SUFFIX=run1 (emoji-free unique suffix for new test accounts)
"""

import json
import os
import re
import sys
import tempfile
import time
from urllib.parse import parse_qs, urlparse

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

from PIL import Image, ImageChops
from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import TimeoutError as PlaywrightTimeoutError
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import config  # noqa: E402
import two_factor  # noqa: E402

BASE = os.environ.get("E2E_BASE", "http://127.0.0.1:5566").rstrip("/")
BROWSER = os.environ.get("E2E_BROWSER", "chromium").lower()
HEADED = os.environ.get("E2E_HEADED", "0") == "1"
SUFFIX = os.environ.get("E2E_SUFFIX") or str(int(time.time()))[-6:]
OUTBOX = os.path.join(ROOT, "tools", ".e2e-data", "outbox.json")
SCREENSHOTS = os.path.join(ROOT, "tools", "ui_screenshots")
os.makedirs(SCREENSHOTS, exist_ok=True)
SAMPLE_BEFORE = os.path.join(ROOT, "frontend", "public", "samples", "street-before.webp")
SAMPLE_BEFORE_2 = os.path.join(ROOT, "frontend", "public", "samples", "architecture-before.webp")

RESULTS = []
FAILURES = []


class CheckFailure(AssertionError):
    pass


def check(name, cond, detail=""):
    ok = bool(cond)
    RESULTS.append((name, ok, "" if ok else str(detail)))
    print(("PASS " if ok else "FAIL ") + name + (f" :: {detail}" if detail and not ok else ""), flush=True)
    if not ok:
        raise CheckFailure(f"{name} :: {detail}")


def note_detail(cond, detail):
    if not cond:
        return detail
    return ""


def read_outbox():
    for _ in range(20):
        try:
            with open(OUTBOX, "r", encoding="utf-8") as fh:
                data = json.load(fh)
            if isinstance(data, list):
                return data
        except (OSError, ValueError):
            pass
        time.sleep(0.1)
    return []


def latest_email(kind, to_email):
    entries = [
        e
        for e in read_outbox()
        if e.get("kind") == kind and e.get("to") == to_email
    ]
    check(f"captured {kind} email for {to_email}", bool(entries), read_outbox()[-3:])
    return entries[-1]


def token_from_url(url):
    return parse_qs(urlparse(url).query).get("token", [""])[0]


class UI:
    def __init__(self, browser, *, viewport=None, mobile=False, dnt=False, allow_clipboard=False):
        self.browser = browser
        self.ctx = browser.new_context(
            viewport=viewport or ({"width": 1440, "height": 950} if not mobile else {"width": 390, "height": 844}),
            is_mobile=mobile,
            has_touch=mobile,
            accept_downloads=True,
            locale="en-US",
        )
        if dnt:
            self.ctx.add_init_script(
                """
                Object.defineProperty(navigator, 'doNotTrack', { get: () => '1', configurable: true });
                Object.defineProperty(window, 'doNotTrack', { get: () => '1', configurable: true });
                """
            )
        if allow_clipboard:
            try:
                self.ctx.grant_permissions(["clipboard-read", "clipboard-write"])
            except Exception:
                pass
        self.page = self.ctx.new_page()
        self.page_errors = []
        self.console_errors = []
        self.page.on("pageerror", lambda err: self.page_errors.append(str(err)))
        self.page.on(
            "console",
            lambda msg: self.console_errors.append(msg.text) if msg.type == "error" else None,
        )

    def close(self):
        self.ctx.close()

    def goto(self, path, **kwargs):
        self.page.goto(BASE + path, wait_until=kwargs.pop("wait_until", "domcontentloaded"), **kwargs)
        return self.page

    def login(self, email, password, expect_path="/"):
        page = self.page
        self.goto("/login")
        page.locator("#auth-email").fill(email)
        page.locator("#auth-password").fill(password)
        page.locator("form").get_by_role("button", name="Sign in", exact=True).click()
        page.wait_for_function(
            "(expect) => window.location.pathname === expect",
            arg=expect_path,
            timeout=15000,
        )
        return page

    def logout(self):
        page = self.page
        page.get_by_role("button", name="Sign out", exact=True).click()
        page.locator("header").get_by_role("button", name="Sign in", exact=True).wait_for(timeout=10000)
        return page

    def register(self, email, password, name="E2E User", path="/signup", expect_path="/"):
        page = self.page
        self.goto(path)
        if page.locator("#auth-name").count():
            page.locator("#auth-name").fill(name)
        page.locator("#auth-email").fill(email)
        page.locator("#auth-password").fill(password)
        page.locator("#auth-confirm-password").fill(password)
        page.locator("form").get_by_role("button", name="Create account", exact=True).click()
        page.wait_for_function(
            "(expect) => window.location.pathname === expect",
            arg=expect_path,
            timeout=15000,
        )
        if expect_path == "/":
            page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=10000)
        return page

    def check_errors(self, label):
        check(f"{label}: no uncaught page errors", not self.page_errors, self.page_errors)

    def screenshot(self, name):
        try:
            self.page.screenshot(path=os.path.join(SCREENSHOTS, f"e2e-{name}.png"), full_page=False)
        except Exception:
            pass


def section(fn):
    def wrapper(browser):
        print(f"\n=== {fn.__name__} ===", flush=True)
        try:
            fn(browser)
        except (CheckFailure, PlaywrightTimeoutError, PlaywrightError, AssertionError) as exc:
            FAILURES.append((fn.__name__, str(exc).splitlines()[0]))
            print(f"SECTION FAILED {fn.__name__}: {exc}", flush=True)

    wrapper.__name__ = fn.__name__
    return wrapper


@section
def test_public_pages(browser):
    ui = UI(browser, allow_clipboard=True)
    page = ui.page
    page.goto(BASE + "/", wait_until="networkidle")
    check("landing hero heading present", page.locator("h1").count() >= 1)
    check("landing shows pricing section", page.locator("#pricing").count() == 1)
    pack_cards = page.locator("#pricing button", has_text=re.compile(r"^Choose "))
    check("landing shows 6 pricing packs", pack_cards.count() == 6, pack_cards.count())
    check("landing shows FAQ", page.locator("#faq").count() == 1)
    check(
        "landing shows the 3-step visual pipeline",
        page.get_by_test_id("landing-pipeline").locator("[data-step]").count() == 3,
    )
    check(
        "landing shows the 4-stat proof band",
        page.get_by_test_id("landing-proof").locator("[data-stat]").count() == 4,
    )
    check(
        "landing footer links to legal/contact pages",
        page.locator('footer a[href="/terms"]').count() >= 1
        and page.locator('footer a[href="/privacy"]').count() >= 1
        and page.locator('footer a[href="/contact"]').count() >= 1,
    )
    landing_text = page.locator("body").inner_text().lower()
    check(
        "landing calls out that website previews are downscaled",
        "images shown on this website are downscaled previews" in landing_text
        and "full 8k resolution is available via download only" in landing_text,
    )
    ui.screenshot("01-landing")

    # Curated demo order with the old default sample ("street") at position 5
    # must still open on the first image, and the thumbnail strip must advance
    # automatically when the selected image reaches the strip edge.
    demo_order = [
        "mountain",
        "coffee",
        "buddha",
        "valley",
        "street",
        "garden",
        "architecture",
        "portrait",
        "car",
    ]
    demo_labels = {
        "street": "City street",
        "mountain": "Alpine lake",
        "coffee": "Coffee with friends",
        "buddha": "Golden Buddha",
        "valley": "Misty valley",
        "garden": "Garden overlook",
        "architecture": "Museum facade",
        "portrait": "Portrait",
        "car": "Sport sedan",
    }
    mock_demo = {
        "items": [
            {
                "id": sample_id,
                "kind": "builtin",
                "sample_id": sample_id,
                "label": demo_labels[sample_id],
                "note": "",
                "before": f"/samples/{sample_id}-before.webp",
                "after": f"/samples/{sample_id}-after.webp",
            }
            for sample_id in demo_order
        ]
    }
    page.route(
        "**/api/landing/demo",
        lambda route: route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(mock_demo),
        ),
    )
    page.goto(BASE + "/", wait_until="networkidle")
    active_demo = page.locator('[aria-label="Choose a demo sample"] [aria-pressed="true"]')
    check(
        "landing demo opens on the first curated image, not item 5",
        active_demo.count() == 1 and active_demo.get_attribute("title") == "Alpine lake",
        active_demo.get_attribute("title") if active_demo.count() else "none",
    )
    strip = page.locator('[aria-label="Choose a demo sample"]')
    before_scroll = strip.evaluate("el => ({left: el.scrollLeft, scroll: el.scrollWidth, client: el.clientWidth})")
    check(
        "landing demo thumbnails overflow horizontally in the test viewport",
        before_scroll["scroll"] > before_scroll["client"] + 20,
        before_scroll,
    )
    page.locator('[aria-label="Choose a demo sample"] button').nth(5).click()
    page.wait_for_function(
        """() => {
            const strip = document.querySelector('[aria-label="Choose a demo sample"]');
            return strip && strip.scrollLeft > 40;
        }""",
        timeout=4000,
    )
    after_scroll = strip.evaluate("el => el.scrollLeft")
    check(
        "landing demo thumbnail strip autoscrolls near the edge",
        after_scroll > 40,
        after_scroll,
    )
    check(
        "landing demo selects the clicked edge thumbnail",
        active_demo.get_attribute("title") == "Garden overlook",
        active_demo.get_attribute("title"),
    )
    page.unroute("**/api/landing/demo")

    # Landing public showcase: 12 slots, requested with limit=12 and rendered in order.
    showcase_seed = (
        page.request.get(BASE + "/api/showcase?limit=100").json().get("items") or []
    )
    check(
        "showcase seed has entries for landing grid",
        len(showcase_seed) >= 1,
        len(showcase_seed),
    )
    mock_landing_results = []
    for idx in range(12):
        item = json.loads(json.dumps(showcase_seed[idx % len(showcase_seed)]))
        item["id"] = f"landing-showcase-{idx}"
        item["display_name"] = f"Landing result {idx + 1}"
        item["caption"] = f"Order check {idx + 1}"
        mock_landing_results.append(item)
    landing_showcase_requests = []

    def fake_landing_showcase(route):
        landing_showcase_requests.append(route.request.url)
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(
                {
                    "items": mock_landing_results,
                    "total": len(mock_landing_results),
                    "limit": 12,
                    "offset": 0,
                    "has_more": False,
                }
            ),
        )

    page.route("**/api/showcase?limit=12*", fake_landing_showcase)
    page.goto(BASE + "/", wait_until="networkidle")
    page.get_by_text("Landing result 12", exact=True).wait_for(state="visible", timeout=8000)
    landing_showcase_titles = page.locator("#showcase article h3").all_inner_texts()
    check(
        "landing public showcase requests and renders 12 entries",
        any("limit=12" in url for url in landing_showcase_requests)
        and len(landing_showcase_titles) == 12,
        (landing_showcase_requests, len(landing_showcase_titles)),
    )
    check(
        "landing public showcase keeps server order",
        landing_showcase_titles[:3]
        == ["Landing result 1", "Landing result 2", "Landing result 3"],
        landing_showcase_titles[:5],
    )
    page.unroute("**/api/showcase?limit=12*", fake_landing_showcase)

    # Landing section order and raised spotlight cap (all items render).
    spotlights_pub = (
        page.request.get(BASE + "/api/landing/details").json().get("items") or []
    )
    check("landing API exposes at least one detail spotlight", len(spotlights_pub) >= 1, len(spotlights_pub))
    mock_spotlights = []
    for idx in range(8):
        item = dict(spotlights_pub[idx % len(spotlights_pub)])
        item["id"] = f"{item.get('id', 'spot')}-{idx}"
        item["title"] = f"E2E spotlight {idx + 1}"
        mock_spotlights.append(item)
    page.route(
        "**/api/landing/details",
        lambda route: route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps({"items": mock_spotlights, "total": len(mock_spotlights)}),
        ),
    )
    page.goto(BASE + "/", wait_until="networkidle")
    page.get_by_text("E2E spotlight 8", exact=True).wait_for(state="visible", timeout=8000)
    check(
        "public landing shows all 8 detail spotlights (cap raised)",
        page.locator("#details article").count() == 8,
        page.locator("#details article").count(),
    )
    section_tops = page.evaluate(
        """() => {
            const nodes = [
                document.getElementById('samples'),
                document.getElementById('details'),
                document.querySelector('[data-testid="landing-pipeline"]'),
                document.querySelector('[data-testid="landing-proof"]'),
                document.getElementById('showcase'),
                document.getElementById('pricing'),
                document.getElementById('faq'),
            ];
            return nodes.map((el) => el ? Math.round(el.getBoundingClientRect().top + window.scrollY) : null);
        }"""
    )
    check(
        "landing sections follow hero → spotlight → how it works → why 8image → showcase → pricing → FAQ",
        all(v is not None for v in section_tops)
        and all(a < b for a, b in zip(section_tops, section_tops[1:])),
        section_tops,
    )
    page.unroute("**/api/landing/details")

    legal_titles = {
        "/terms": "Terms of Service",
        "/privacy": "Privacy Policy",
        "/refunds": "Refund Policy",
        "/acceptable-use": "Acceptable Use Policy",
    }
    for path, title in legal_titles.items():
        page.goto(BASE + path, wait_until="domcontentloaded")
        page.get_by_role("heading", name=title, level=1).wait_for(timeout=8000)
        check(f"legal page {path} renders title", title in page.locator("body").inner_text())

    page.goto(BASE + "/contact", wait_until="domcontentloaded")
    page.get_by_role("heading", name="Contact 8image").wait_for(timeout=8000)
    check(
        "contact page has support mailto link",
        page.locator('a[href^="mailto:support@8thfloorhq.com"]').count() >= 1,
    )
    page.get_by_role("button", name="Copy email", exact=True).click()
    page.get_by_role("button", name="Copied", exact=True).wait_for(timeout=4000)
    check("contact copy-email button shows Copied", True)

    page.goto(BASE + "/report-abuse", wait_until="domcontentloaded")
    page.get_by_role("heading", name="Report abuse").wait_for(timeout=8000)
    check("report-abuse page has abuse mailto links", page.locator('a[href^="mailto:"]').count() >= 1)

    # Report larger full-resolution dimensions (same aspect ratio) for the first
    # entry while the page still receives the lightweight display preview used
    # for fast interactive crop.
    real_first_after = page.request.get(BASE + "/api/showcase?limit=1").json()["items"][0]["after"]
    mock_full_w = int(real_first_after["width"]) * 4
    mock_full_h = int(real_first_after["height"]) * 4

    def fake_showcase_list(route):
        data = page.request.get(route.request.url).json()
        if data.get("items"):
            data["items"][0]["after"]["width"] = mock_full_w
            data["items"][0]["after"]["height"] = mock_full_h
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(data),
        )

    page.route("**/api/showcase?limit=24*", fake_showcase_list)
    page.goto(BASE + "/showcase", wait_until="networkidle")
    check("testimonials page has h1", page.locator("h1").count() == 1)
    check("testimonials lists public entries", "customer result" in page.locator("body").inner_text().lower())
    showcase_text = page.locator("body").inner_text().lower()
    check(
        "showcase calls out that on-page previews are downscaled",
        "downscaled previews" in showcase_text and "download-only" in showcase_text,
    )
    check(
        "showcase cards expose a Marketing copy button",
        page.get_by_role("button", name="Marketing copy", exact=True).count() >= 1,
        page.get_by_role("button", name="Marketing copy", exact=True).count(),
    )

    # Public marketing-copy editor (no login): crop + watermark, editable text,
    # typeface previews, and paged font catalog (mocked for a deterministic test).
    with open(
        os.path.join(ROOT, "assets", "fonts", "Inter-Variable.ttf"), "rb"
    ) as font_fh:
        ttf_bytes = font_fh.read()
    catalog_offsets = []

    def fake_font_catalog(route):
        qs = parse_qs(urlparse(route.request.url).query)
        try:
            offset = int((qs.get("offset") or ["0"])[0])
        except ValueError:
            offset = 0
        catalog_offsets.append(offset)
        total = 30
        items = []
        for idx in range(offset, min(total, offset + 24)):
            num = idx + 1
            items.append(
                {
                    "id": f"e2e-font-{num:02d}",
                    "family": f"E2E Font {num:02d}",
                    "category": "display",
                    "weights": [400],
                    "variable": False,
                    "license": "OFL-1.1",
                    "builtin": False,
                }
            )
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(
                {
                    "items": items,
                    "total": total,
                    "offset": offset,
                    "limit": 24,
                    "categories": ["display"],
                }
            ),
        )

    font_meta_re = re.compile(r".*/api/watermark/fonts/e2e-font-\d+$")
    font_ttf_re = re.compile(r".*/api/watermark/fonts/e2e-font-\d+/\d+\.ttf$")

    def fake_font_meta(route):
        num = urlparse(route.request.url).path.rsplit("-", 1)[-1]
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(
                {
                    "id": f"e2e-font-{num}",
                    "family": f"E2E Font {num}",
                    "category": "display",
                    "weights": [400],
                    "variable": False,
                    "builtin": False,
                }
            ),
        )

    def fake_font_ttf(route):
        route.fulfill(status=200, content_type="font/ttf", body=ttf_bytes)

    page.route("**/api/watermark/fonts?*", fake_font_catalog)
    page.route(font_meta_re, fake_font_meta)
    page.route(font_ttf_re, fake_font_ttf)
    marketing_requests = []

    def track_marketing_requests(req):
        if "/api/showcase/" in req.url and (
            "/download/after" in req.url or "/media/after/display" in req.url
        ):
            marketing_requests.append(req.url)

    page.on("request", track_marketing_requests)
    page.get_by_role("button", name="Marketing copy", exact=True).first.click()
    marketing_editor = page.get_by_role("dialog", name="Edit and crop image")
    marketing_editor.wait_for(state="visible", timeout=8000)
    page.wait_for_timeout(300)
    editor_dims_text = marketing_editor.inner_text().replace(",", "")
    check(
        "public marketing copy editor shows full 8K dimensions from the fast preview",
        not any("/download/after" in url for url in marketing_requests)
        and f"{mock_full_w} × {mock_full_h}" in editor_dims_text,
        (marketing_requests, editor_dims_text[:300]),
    )
    check(
        "public marketing copy opens crop + watermark editor",
        marketing_editor.get_by_test_id("editor-preset").count() == 1
        and marketing_editor.get_by_test_id("editor-promo-watermark").count() == 1
        and marketing_editor.get_by_text(
            "Crop this image for your marketing copy", exact=False
        ).count()
        >= 1,
    )
    marketing_editor.get_by_test_id("editor-promo-watermark").click()
    watermark_modal = page.get_by_role("dialog", name="Watermark")
    watermark_modal.wait_for(state="visible", timeout=5000)
    check(
        "public marketing copy watermark prefilled and editable",
        watermark_modal.get_by_test_id("watermark-text").input_value()
        == "powered by image.8thfloorhq.com",
        watermark_modal.get_by_test_id("watermark-text").input_value(),
    )
    oswald_family = watermark_modal.get_by_role(
        "button", name="Oswald", exact=True
    ).evaluate("el => getComputedStyle(el).fontFamily")
    check(
        "font buttons preview typefaces before selection",
        "WM Oswald" in oswald_family,
        oswald_family,
    )
    font_catalog = watermark_modal.get_by_test_id("watermark-font-catalog")
    font_catalog.scroll_into_view_if_needed()
    page.wait_for_function(
        """() => {
            const btn = document.querySelector('button[aria-label="Use font E2E Font 01"]');
            return btn && getComputedStyle(btn).fontFamily.includes("WM Font e2e-font-01");
        }""",
        timeout=8000,
    )
    check("dynamic font previews load in their own typeface automatically", True)
    if (
        watermark_modal.get_by_role("button", name="Use font E2E Font 30").count()
        == 0
    ):
        load_more = watermark_modal.get_by_role(
            "button", name=re.compile("Load more fonts")
        )
        if load_more.count():
            load_more.click()
    watermark_modal.get_by_role("button", name="Use font E2E Font 30").wait_for(
        timeout=8000
    )
    dynamic_font_count = watermark_modal.get_by_role(
        "button", name=re.compile("Use font E2E Font ")
    ).count()
    check(
        "font catalog loads additional pages via offset paging",
        24 in catalog_offsets and dynamic_font_count == 30,
        (catalog_offsets, dynamic_font_count),
    )
    watermark_modal.get_by_test_id("watermark-text").fill("E2E public marketing")
    watermark_modal.get_by_test_id("watermark-text").blur()
    watermark_modal.get_by_role("button", name=re.compile("Save watermark")).click()
    marketing_editor.wait_for(state="visible", timeout=5000)
    marketing_editor.get_by_test_id("editor-preset").select_option("instagram-post")
    # Delay only the marketing-copy request so the preparing progress bar stays
    # visible long enough to assert; everything else keeps normal fetch.
    page.evaluate(
        """() => {
            const originalFetch = window.fetch.bind(window);
            window.__e2eRestoreFetch = () => { window.fetch = originalFetch; };
            window.fetch = (...args) => {
                const input = args[0];
                const url = typeof input === "string" ? input : (input && input.url) || "";
                if (url.includes("/api/showcase/") && url.includes("/marketing-copy")) {
                    return new Promise((resolve, reject) => {
                        setTimeout(() => originalFetch(...args).then(resolve, reject), 1200);
                    });
                }
                return originalFetch(...args);
            };
        }"""
    )
    with page.expect_download(timeout=30000) as download_info:
        marketing_editor.get_by_test_id("editor-apply").click()
        progress = marketing_editor.get_by_test_id("editor-progress")
        progress.wait_for(state="visible", timeout=4000)
        check(
            "public marketing copy shows a progress bar while preparing",
            progress.get_by_role("progressbar").count() == 1
            and "Baking full-resolution 8K PNG" in progress.inner_text(),
            progress.inner_text(),
        )
    download = download_info.value
    page.evaluate("() => { if (window.__e2eRestoreFetch) window.__e2eRestoreFetch(); }")
    with Image.open(download.path()) as promo_img:
        promo_fmt, promo_size = promo_img.format, promo_img.size
    check(
        "public marketing copy downloads a cropped PNG",
        promo_fmt == "PNG"
        and promo_size[0] == promo_size[1]
        and promo_size[0] > 0
        and "8image-marketing-" in (download.suggested_filename or ""),
        (promo_fmt, promo_size, download.suggested_filename),
    )
    page.unroute("**/api/watermark/fonts?*", fake_font_catalog)
    page.unroute(font_meta_re, fake_font_meta)
    page.unroute(font_ttf_re, fake_font_ttf)
    page.unroute("**/api/showcase?limit=24*", fake_showcase_list)
    page.remove_listener("request", track_marketing_requests)

    # Logged-out visitor hitting a protected route gets the sign-in form.
    page.goto(BASE + "/history", wait_until="domcontentloaded")
    page.get_by_role("heading", name="Welcome back").wait_for(timeout=8000)
    check("logged-out protected route asks for sign-in", True)

    # Reset-password request form works and accepts unknown emails neutrally.
    page.goto(BASE + "/reset-password", wait_until="domcontentloaded")
    page.get_by_role("heading", name="Reset your password").wait_for(timeout=8000)
    page.locator("#reset-email").fill("not-an-email")
    page.get_by_role("button", name="Send reset link", exact=True).click()
    page.get_by_role("alert").filter(has_text="Enter a valid email address.").wait_for(timeout=4000)
    page.locator("#reset-email").fill("nobody-unknown@example.com")
    page.get_by_role("button", name="Send reset link", exact=True).click()
    page.get_by_text("If that address has an 8image account with a password").wait_for(timeout=8000)
    check("reset request shows generic confirmation", True)

    # Invalid/missing verification links.
    page.goto(BASE + "/verify-email", wait_until="domcontentloaded")
    page.get_by_role("heading", name="Verify your email").wait_for(timeout=8000)
    page.goto(BASE + "/verify-email?token=definitely-invalid", wait_until="domcontentloaded")
    page.get_by_role("heading", name="Link expired or invalid").wait_for(timeout=8000)
    check("invalid verification link is rejected in UI", True)

    # OAuth start buttons are rendered and send the browser to the provider start URL.
    page.goto(BASE + "/login", wait_until="networkidle")
    check(
        "auth page storage copy matches temporary paid/admin media policy",
        page.get_by_text("we never keep a copy", exact=False).count() == 0
        and page.get_by_text("Paid and admin results keep the full-resolution original", exact=False).count() >= 1,
    )
    for provider in ("Google", "GitHub", "X", "TikTok", "Facebook", "Instagram"):
        check(
            f"login renders OAuth button for {provider}",
            page.get_by_title(f"Continue with {provider}").count() == 1,
        )
    start_requests = []

    def fake_start(route):
        start_requests.append(route.request.url)
        route.fulfill(
            status=200,
            content_type="text/html",
            body="<html><body><h1>OAUTH START</h1></body></html>",
        )

    page.route("**/api/auth/oauth/google/start*", fake_start)
    page.get_by_title("Continue with Google").click()
    page.wait_for_url("**/api/auth/oauth/google/start*", timeout=10000)
    check(
        "OAuth Google button navigates to start endpoint",
        any("/api/auth/oauth/google/start?next=" in url for url in start_requests),
        start_requests,
    )
    page.unroute("**/api/auth/oauth/google/start*", fake_start)

    # Public share/download endpoint works without auth.
    resp = page.request.get(BASE + "/api/showcase")
    check("public showcase API responds", resp.ok, resp.status)
    public_entries = resp.json().get("items", [])
    check("public showcase has seeded entries", len(public_entries) >= 3, len(public_entries))
    entry = public_entries[0]
    media = page.request.get(BASE + entry["before"]["display_url"])
    check("public showcase image serves without login", media.ok, media.status)

    # Do Not Track browsers must not send analytics events.
    dnt = UI(browser, dnt=True)
    dnt_events = []
    dnt.page.on(
        "request",
        lambda req: dnt_events.append(req.url) if "/api/analytics/event" in req.url else None,
    )
    dnt.page.goto(BASE + "/", wait_until="networkidle")
    dnt.page.wait_for_timeout(1200)
    dnt.page.goto(BASE + "/terms", wait_until="networkidle")
    dnt.page.wait_for_timeout(700)
    check("Do Not Track suppresses analytics events", dnt_events == [], dnt_events)
    dnt.check_errors("DNT public")
    dnt.close()

    normal = UI(browser)
    normal_events = []
    normal.page.on(
        "request",
        lambda req: normal_events.append(req.url) if "/api/analytics/event" in req.url else None,
    )
    normal.page.goto(BASE + "/", wait_until="networkidle")
    normal.page.wait_for_timeout(1200)
    check("normal browser sends analytics event", len(normal_events) >= 1, normal_events)
    normal.check_errors("normal public")
    normal.close()

    ui.check_errors("public pages")
    ui.close()


@section
def test_signup_verification_and_free_trial(browser):
    ui = UI(browser)
    page = ui.page
    email = f"e2e-verify-{SUFFIX}@example.com"
    password = "StrongPass1!"

    # Client-side validation: weak password and mismatch do not create an account.
    page.goto(BASE + "/signup", wait_until="networkidle")
    page.locator("#auth-email").fill(email)
    page.locator("#auth-password").fill("weak")
    page.locator("#auth-confirm-password").fill("weak")
    page.locator("form").get_by_role("button", name="Create account", exact=True).click()
    page.get_by_text("Password doesn't meet all the requirements below.").wait_for(timeout=4000)
    check("weak password is rejected client-side", True)
    page.locator("#auth-password").fill(password)
    page.locator("#auth-confirm-password").fill("DifferentPass2!")
    page.locator("form").get_by_role("button", name="Create account", exact=True).click()
    page.get_by_text("Passwords do not match.").wait_for(timeout=4000)
    check("mismatched password confirmation is rejected", True)
    check("invalid signup stays on /signup", page.evaluate("location.pathname") == "/signup")

    # Successful signup with email verification enabled.
    page.locator("#auth-name").fill("Verify Tester")
    page.locator("#auth-confirm-password").fill(password)
    page.locator("form").get_by_role("button", name="Create account", exact=True).click()
    page.wait_for_function("() => window.location.pathname === '/'", timeout=15000)
    page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=10000)
    banner = page.get_by_text(f"Verify {email} to unlock your free trial enhancements.")
    banner.wait_for(timeout=8000)
    check("signup shows email verification banner", True)
    first_email = latest_email("verification", email)
    check(
        "verification email has /verify-email token link",
        "/verify-email?token=" in first_email["url"],
        first_email["url"],
    )

    # Unverified user is blocked from spending the free trial.
    page.locator('input[type="file"]').set_input_files(SAMPLE_BEFORE)
    page.get_by_text("Photo ready ✓").wait_for(timeout=8000)
    page.get_by_role("button", name="Enhance to 8K", exact=True).click()
    alert = page.get_by_role("alert").filter(has_text="Verify your email address")
    alert.wait_for(timeout=10000)
    check("unverified free-trial generation is blocked in UI", True)
    me = page.request.get(BASE + "/api/auth/me").json()
    check("unverified account keeps both free credits", me["user"]["free_generations_remaining"] == 2)

    # Resend sends a new link and invalidates the old one.
    page.get_by_role("button", name="Resend email", exact=True).click()
    page.get_by_text("Verification email sent", exact=False).wait_for(timeout=8000)
    second_email = latest_email("verification", email)
    check("resend issues a fresh verification link", second_email["url"] != first_email["url"])

    # Verify via the latest link; banner disappears; free trial unlocks.
    page.goto(second_email["url"], wait_until="domcontentloaded")
    page.get_by_role("heading", name="Email verified").wait_for(timeout=10000)
    check("verification page confirms success", True)
    page.get_by_role("button", name="Continue to 8image", exact=True).click()
    page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=10000)
    check(
        "verification banner disappears after verifying",
        page.get_by_text(f"Verify {email}", exact=False).count() == 0,
    )
    me = page.request.get(BASE + "/api/auth/me").json()
    check("email_verified becomes true", me["user"]["email_verified"] is True)
    check("free credits remain available", me["user"]["free_generations_remaining"] == 2)

    # Free-trial generation: locked watermark, forced watermark, download works.
    page.locator('input[type="file"]').set_input_files(SAMPLE_BEFORE_2)
    page.get_by_text("Photo ready ✓").wait_for(timeout=8000)
    page.get_by_text("Free trial", exact=False).first.wait_for(timeout=5000)
    wm = page.get_by_role("switch", name="Toggle watermark")
    check("free trial watermark toggle is checked", wm.get_attribute("aria-checked") == "true")
    check("free trial watermark toggle is disabled", wm.is_disabled())
    page.get_by_role("button", name="Enhance to 8K", exact=True).click()
    page.locator('img[alt="Enhanced"]').first.wait_for(state="visible", timeout=30000)
    page.get_by_text("Enhanced at 8K", exact=False).first.wait_for(timeout=10000)
    me = page.request.get(BASE + "/api/auth/me").json()
    check("free generation consumes one free credit", me["user"]["free_generations_remaining"] == 1)
    history = page.request.get(BASE + "/api/history").json()
    latest = history["items"][0]
    check("free generation recorded as free", latest["mode"] == "free")
    check("free generation forced watermark", latest["watermark"] is True)
    with page.expect_download(timeout=30000) as dl_info:
        page.get_by_role("button", name="Download PNG", exact=True).click()
    dl = dl_info.value
    target = os.path.join(ROOT, "tools", "ui_screenshots", f"e2e-free-{SUFFIX}.png")
    dl.save_as(target)
    with Image.open(target) as im:
        check("free watermark proxy download is a PNG", im.format == "PNG", im.format)
        check("free watermark download has image dimensions", im.width > 0 and im.height > 0)
    check("free download filename ends with .png", dl.suggested_filename.endswith(".png"), dl.suggested_filename)
    check(
        "free-trial result does not expose the marketing watermark editor",
        page.get_by_test_id("open-promo-watermark").count() == 0,
    )

    ui.screenshot("02-free-result")
    ui.check_errors("signup/verification/free trial")
    ui.logout()
    ui.close()


@section
def test_password_reset_flow(browser):
    ui = UI(browser)
    page = ui.page
    email = f"e2e-reset-{SUFFIX}@example.com"
    old_password = "OldPass1!"
    new_password = "NewPass2!"
    ui.register(email, old_password, name="Reset Tester")
    ui.logout()

    page.goto(BASE + "/reset-password", wait_until="networkidle")
    page.locator("#reset-email").fill(email)
    page.get_by_role("button", name="Send reset link", exact=True).click()
    page.get_by_text("If that address has an 8image account with a password").wait_for(timeout=8000)
    email_entry = latest_email("password_reset", email)
    reset_url = email_entry["url"]
    check("password reset email has token link", "/reset-password?token=" in reset_url, reset_url)

    page.goto(reset_url, wait_until="networkidle")
    page.get_by_role("heading", name="Choose a new password").wait_for(timeout=8000)
    page.locator("#reset-new-password").fill("weak")
    page.locator("#reset-confirm-password").fill("weak")
    page.get_by_role("button", name="Update password", exact=True).click()
    page.get_by_text("Password doesn't meet all the requirements below.").wait_for(timeout=4000)
    check("reset page rejects weak password", True)
    page.locator("#reset-new-password").fill(new_password)
    page.locator("#reset-confirm-password").fill("Mismatch3!")
    page.get_by_role("button", name="Update password", exact=True).click()
    page.get_by_text("The passwords don't match.").wait_for(timeout=4000)
    check("reset page rejects mismatched confirmation", True)
    page.locator("#reset-confirm-password").fill(new_password)
    page.get_by_role("button", name="Update password", exact=True).click()
    page.get_by_text("Your password has been updated. You can sign in now.").wait_for(timeout=10000)
    check("reset page confirms password update", True)

    # The same token is single-use.
    page.goto(reset_url, wait_until="networkidle")
    page.locator("#reset-new-password").fill("ThirdPass3!")
    page.locator("#reset-confirm-password").fill("ThirdPass3!")
    page.get_by_role("button", name="Update password", exact=True).click()
    page.get_by_role("alert").filter(has_text="invalid or has expired").wait_for(timeout=8000)
    check("password reset token is single-use", True)

    # Old password fails; new password succeeds.
    page.goto(BASE + "/login", wait_until="networkidle")
    page.locator("#auth-email").fill(email)
    page.locator("#auth-password").fill(old_password)
    page.locator("form").get_by_role("button", name="Sign in", exact=True).click()
    page.get_by_role("alert").filter(has_text="Invalid email or password.").wait_for(timeout=8000)
    check("old password is rejected after reset", True)
    page.locator("#auth-password").fill(new_password)
    page.locator("form").get_by_role("button", name="Sign in", exact=True).click()
    page.wait_for_function("() => window.location.pathname === '/'", timeout=15000)
    page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=10000)
    check("new password signs in after reset", True)
    ui.check_errors("password reset")
    ui.logout()
    ui.close()


@section
def test_paid_generator_editor_and_history(browser):
    ui = UI(browser)
    page = ui.page
    ui.login("pwuser@example.com", "TestPass1!")
    me = page.request.get(BASE + "/api/auth/me").json()
    before_tokens = me["user"]["token_balance"]
    check("seeded paid user has tokens", before_tokens > 0, before_tokens)

    page.locator('input[type="file"]').set_input_files(SAMPLE_BEFORE)
    page.get_by_text("Photo ready ✓").wait_for(timeout=8000)
    wm = page.get_by_role("switch", name="Toggle watermark")
    check("paid watermark toggle defaults off", wm.get_attribute("aria-checked") == "false")
    check("paid watermark toggle is enabled", not wm.is_disabled())
    wm.click()
    check("paid watermark toggle can switch on", wm.get_attribute("aria-checked") == "true")
    wm.click()
    check("paid watermark toggle can switch off", wm.get_attribute("aria-checked") == "false")

    page.get_by_role("button", name="Enhance to 8K", exact=True).click()
    page.locator('img[alt="Enhanced"]').first.wait_for(state="visible", timeout=30000)
    page.get_by_text("Enhanced at 8K", exact=False).first.wait_for(timeout=10000)
    me2 = page.request.get(BASE + "/api/auth/me").json()
    check(
        "paid generation consumes one token",
        me2["user"]["token_balance"] == before_tokens - 1,
        (before_tokens, me2["user"]["token_balance"]),
    )
    hist = page.request.get(BASE + "/api/history").json()
    gid = hist["items"][0]["id"]
    check("paid generation watermark is off", hist["items"][0]["watermark"] is False)

    # Fullscreen compare lightbox works.
    page.get_by_role("button", name="Maximize Both", exact=True).click()
    page.get_by_role("button", name="Close maximized image").wait_for(state="visible", timeout=5000)
    check("Maximize Both opens compare lightbox", True)
    page.get_by_role("button", name="Close maximized image").click()

    # Editor: arbitrary rotation, preset, custom size validation.
    page.get_by_test_id("open-editor").click()
    dialog = page.get_by_role("dialog", name="Edit and crop image")
    dialog.wait_for(state="visible", timeout=5000)
    check("editor dialog opens", True)
    page.get_by_test_id("editor-rotation").evaluate(
        """(el) => {
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
            setter.call(el, '37');
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        }"""
    )
    page.get_by_text("37°", exact=True).first.wait_for(timeout=3000)
    check("editor rotation readout updates to 37°", True)

    page.get_by_test_id("editor-preset").select_option("instagram-post")
    max_dims_text = page.get_by_test_id("editor-target-dims").inner_text()
    max_nums = [int(n) for n in re.findall(r"\d+", max_dims_text)]
    check(
        "Instagram preset defaults to full-quality max crop (no downscale)",
        page.get_by_test_id("editor-export-max").get_attribute("aria-pressed") == "true"
        and len(max_nums) >= 2
        and max_nums[:2] != [1080, 1080],
        max_dims_text,
    )
    page.get_by_test_id("editor-export-platform").click()
    check(
        "Platform upload mode targets 1080 × 1080",
        "1080 × 1080 px" in page.get_by_test_id("editor-target-dims").inner_text(),
        page.get_by_test_id("editor-target-dims").inner_text(),
    )
    crop_box = page.get_by_test_id("editor-crop").bounding_box()
    stage_box = page.get_by_test_id("editor-stage").bounding_box()
    check(
        "crop frame stays inside the editor stage",
        crop_box
        and stage_box
        and crop_box["x"] >= stage_box["x"] - 2
        and crop_box["y"] >= stage_box["y"] - 2
        and crop_box["x"] + crop_box["width"] <= stage_box["x"] + stage_box["width"] + 2
        and crop_box["y"] + crop_box["height"] <= stage_box["y"] + stage_box["height"] + 2,
        (crop_box, stage_box),
    )

    page.get_by_test_id("editor-preset").select_option("custom")
    page.get_by_test_id("editor-custom-w").fill("10")
    page.get_by_test_id("editor-custom-h").fill("10")
    page.get_by_text("Enter whole numbers between", exact=False).wait_for(timeout=4000)
    check("custom size rejects out-of-range dimensions", page.get_by_test_id("editor-apply").is_disabled())
    page.get_by_test_id("editor-custom-w").fill("640")
    page.get_by_test_id("editor-custom-h").fill("480")
    check(
        "custom size shows target dimensions",
        "640 × 480 px" in page.get_by_test_id("editor-target-dims").inner_text(),
        page.get_by_test_id("editor-target-dims").inner_text(),
    )
    check("custom valid size enables apply", not page.get_by_test_id("editor-apply").is_disabled())
    page.get_by_test_id("editor-preset").select_option("instagram-post")
    page.get_by_test_id("editor-export-platform").click()
    page.get_by_test_id("editor-apply").click()
    page.get_by_role("dialog", name="Edit and crop image").wait_for(state="detached", timeout=5000)
    check("editor apply closes dialog", True)
    page.get_by_text("Instagram Post · 1080 × 1080 px · 37°", exact=False).wait_for(timeout=5000)
    check("generator shows edited dimensions and rotation", True)

    # Export the edited full-resolution PNG and verify dimensions/corners.
    with page.expect_download(timeout=60000) as dl_info:
        page.get_by_role("button", name="Download PNG", exact=True).click()
    dl = dl_info.value
    export_path = os.path.join(ROOT, "tools", "ui_screenshots", f"e2e-editor-{SUFFIX}.png")
    dl.save_as(export_path)
    with Image.open(export_path) as im:
        check("edited export is PNG", im.format == "PNG", im.format)
        check("edited export is 1080×1080", im.size == (1080, 1080), im.size)
        rgb = im.convert("RGB")
        corners = [
            rgb.getpixel((0, 0)),
            rgb.getpixel((1079, 0)),
            rgb.getpixel((0, 1079)),
            rgb.getpixel((1079, 1079)),
        ]
        check(
            "rotated export has no black border corners",
            all(sum(c) > 30 for c in corners),
            corners,
        )
    check(
        "edited export filename includes preset and dimensions",
        "instagram-post-1080x1080" in dl.suggested_filename,
        dl.suggested_filename,
    )

    # Save the edit to History, verify /thumb usage, download and delete it.
    page.get_by_role("button", name="Save edit to History", exact=True).click()
    page.get_by_text("Saved “Instagram Post”", exact=False).wait_for(timeout=8000)
    requests = []
    page.on(
        "request",
        lambda req: requests.append(req.url) if "/api/generations/" in req.url else None,
    )
    page.locator("header").get_by_role("button", name="History", exact=True).click()
    page.get_by_role("heading", name="Your history", exact=True).wait_for(timeout=10000)
    page.get_by_text("Saved edits (1)", exact=False).wait_for(timeout=10000)
    check("history lists the saved edit", page.get_by_text("Instagram Post", exact=True).count() >= 1)
    check(
        "history loaded preview thumbnails",
        any("/thumb" in url for url in requests),
        requests,
    )
    check("history did not request full-res /file on load", not any(url.split("?")[0].endswith("/file") for url in requests), requests)

    with page.expect_download(timeout=30000) as edit_dl_info:
        page.get_by_label("Download Instagram Post", exact=True).click()
    edit_dl = edit_dl_info.value
    edit_path = os.path.join(ROOT, "tools", "ui_screenshots", f"e2e-history-edit-{SUFFIX}.png")
    edit_dl.save_as(edit_path)
    with Image.open(edit_path) as im:
        check("re-downloaded saved edit is 1080×1080 PNG", im.format == "PNG" and im.size == (1080, 1080), (im.format, im.size))
    page.get_by_label("Delete Instagram Post", exact=True).click()
    page.get_by_role("dialog").wait_for(state="visible", timeout=5000)
    page.get_by_role("button", name="Delete saved edit", exact=True).click()
    page.get_by_text("Saved edits (1)", exact=False).wait_for(state="detached", timeout=8000)
    check("saved edit can be deleted from history", True)

    # Non-admin users see Admins only at /admin.
    page.locator("header").get_by_role("button", name="Admin", exact=True).count()
    page.goto(BASE + "/admin", wait_until="domcontentloaded")
    page.get_by_role("heading", name="Admins only").wait_for(timeout=8000)
    check("non-admin sees Admins only on /admin", True)

    # Account page exposes token history.
    page.goto(BASE + "/account", wait_until="networkidle")
    page.get_by_role("heading", name="Token history").wait_for(timeout=8000)
    page.get_by_text("UI test tokens", exact=False).first.wait_for(timeout=8000)
    check("account token history shows admin credit", True)

    ui.screenshot("03-editor-history-account")
    ui.check_errors("paid generator/editor/history")
    ui.logout()
    ui.close()


@section
def test_paid_marketing_watermark(browser):
    ui = UI(browser)
    page = ui.page
    ui.login("pwuser@example.com", "TestPass1!")
    page.locator('input[type="file"]').set_input_files(SAMPLE_BEFORE)
    page.get_by_text("Photo ready ✓").wait_for(timeout=8000)
    page.get_by_role("button", name="Enhance to 8K", exact=True).click()
    page.locator('img[alt="Enhanced"]').first.wait_for(state="visible", timeout=30000)
    page.get_by_text("Enhanced at 8K", exact=False).first.wait_for(timeout=10000)
    page.wait_for_timeout(300)
    promo_button = page.get_by_test_id("open-promo-watermark")
    check(
        "regular paid users see the marketing watermark button",
        promo_button.count() == 1 and "Marketing watermark" in promo_button.inner_text(),
        promo_button.inner_text() if promo_button.count() else "missing",
    )
    with tempfile.TemporaryDirectory() as tmp:
        clean_path = os.path.join(tmp, "clean.png")
        with page.expect_download() as download:
            page.get_by_role("button", name="Download enhanced image").click()
        download.value.save_as(clean_path)
        promo_button.click()
        modal = page.get_by_role("dialog", name="Marketing watermark")
        modal.wait_for(state="visible", timeout=5000)
        page.wait_for_timeout(300)
        check(
            "regular user marketing watermark editor opens with a preview",
            modal.locator("canvas").count() == 1,
        )
        modal.get_by_role("button", name="Apply to image").click()
        page.get_by_text("Marketing watermark applied", exact=False).first.wait_for(
            timeout=5000
        )
        page.wait_for_timeout(300)
        promo_path = os.path.join(tmp, "promo.png")
        with page.expect_download() as download:
            page.get_by_role("button", name="Download enhanced image").click()
        download.value.save_as(promo_path)
        clean = Image.open(clean_path).convert("RGB")
        promo = Image.open(promo_path).convert("RGB")
        check(
            "regular user marketing watermark is baked into Download PNG",
            ImageChops.difference(clean, promo).getbbox() is not None,
        )
        page.get_by_role("button", name="Save edit to History", exact=True).click()
        page.get_by_text("Saved", exact=False).first.wait_for(timeout=8000)
        hist = page.request.get(BASE + "/api/history").json()
        saved_wm = hist["items"][0]["edits"][0]["watermark_config"]
        check(
            "regular user saved edit persists the marketing watermark",
            bool(
                saved_wm
                and saved_wm.get("enabled")
                and saved_wm.get("text") == "powered by image.8thfloorhq.com"
            ),
            saved_wm,
        )
        page.goto(BASE + "/history", wait_until="networkidle")
        page.wait_for_timeout(700)
        page.get_by_role("button", name="Edit", exact=True).first.click()
        history_editor = page.get_by_role("dialog", name="Edit and crop image")
        history_editor.wait_for(state="visible", timeout=8000)
        history_editor.get_by_test_id("editor-promo-watermark").click()
        history_modal = page.get_by_role("dialog", name="Marketing watermark")
        history_modal.wait_for(state="visible", timeout=8000)
        check(
            "history editor exposes the marketing watermark to regular users",
            history_modal.count() == 1,
        )
        history_modal.get_by_role("button", name="Cancel", exact=True).click()
        history_editor.get_by_test_id("editor-cancel").click()
    ui.check_errors("paid marketing watermark")
    ui.logout()
    ui.close()


@section
def test_billing_ui(browser):
    ui = UI(browser)
    page = ui.page
    ui.login("pwuser@example.com", "TestPass1!")
    page.goto(BASE + "/billing", wait_until="networkidle")
    page.get_by_role("heading", name=re.compile("Add tokens|Billing")).first.wait_for(timeout=8000)
    check("billing shows 6 pack cards", page.get_by_test_id("pack-card").count() == 6)
    check(
        "billing does not show payments-unavailable banner",
        page.get_by_text("Payments are temporarily unavailable").count() == 0,
    )
    topup = page.get_by_role("button", name="Top up $5", exact=True)
    check("billing top-up button is enabled with Stripe configured", not topup.is_disabled())

    checkout_seen = []

    def fake_checkout(route):
        checkout_seen.append(route.request.url)
        route.fulfill(
            status=200,
            content_type="text/html",
            body="<html><body><h1>FAKE STRIPE CHECKOUT</h1></body></html>",
        )

    page.route("**/fake-checkout*", fake_checkout)
    topup.click()
    page.wait_for_url("**/fake-checkout*", timeout=10000)
    check("top-up redirects browser to Stripe checkout URL", page.get_by_text("FAKE STRIPE CHECKOUT").count() == 1)
    check("checkout endpoint returned a redirect URL", "/fake-checkout" in page.url, page.url)
    page.unroute("**/fake-checkout*", fake_checkout)

    page.goto(BASE + "/billing", wait_until="networkidle")
    portal_seen = []

    def fake_portal(route):
        portal_seen.append(route.request.url)
        route.fulfill(
            status=200,
            content_type="text/html",
            body="<html><body><h1>FAKE STRIPE PORTAL</h1></body></html>",
        )

    page.route("**/fake-portal*", fake_portal)
    page.get_by_role("button", name="Manage billing & invoices", exact=True).click()
    page.wait_for_url("**/fake-portal*", timeout=10000)
    check("billing portal button redirects to portal URL", page.get_by_text("FAKE STRIPE PORTAL").count() == 1)
    page.unroute("**/fake-portal*", fake_portal)

    # Checkout cancelled notice.
    page.goto(BASE + "/?checkout=cancel", wait_until="networkidle")
    page.get_by_text("Checkout cancelled", exact=False).wait_for(timeout=8000)
    check("checkout cancel notice appears", True)
    ui.check_errors("billing")
    ui.close()


@section
def test_account_flow_and_pack_intent(browser):
    ui = UI(browser)
    page = ui.page
    email = f"e2e-account-{SUFFIX}@example.com"
    password = "AccountPass1!"
    new_password = "FreshPass2!"

    # Pack CTA on landing carries intent into signup and Billing highlight.
    page.goto(BASE + "/", wait_until="networkidle")
    page.get_by_role("button", name="Choose Creator", exact=True).click()
    page.wait_for_url("**/signup?pack=pack_10", timeout=10000)
    check("landing pack CTA opens signup with pack intent", page.url.endswith("/signup?pack=pack_10"), page.url)
    ui.register(email, password, name="Account Tester", path="/signup?pack=pack_10", expect_path="/billing")
    page.get_by_test_id("pack-card").first.wait_for(timeout=8000)
    pack10 = page.locator("#pack-pack_10")
    check("Billing highlights intent pack", "ring-orange-500/60" in (pack10.get_attribute("class") or ""), pack10.get_attribute("class"))
    check("Billing preserved URL pack parameter", "pack=pack_10" in page.url, page.url)

    # Verify the new account from captured email.
    email_entry = latest_email("verification", email)
    page.goto(email_entry["url"], wait_until="domcontentloaded")
    page.get_by_role("heading", name="Email verified").wait_for(timeout=10000)
    page.goto(BASE + "/account", wait_until="networkidle")
    page.get_by_role("heading", name="Account & security", exact=True).wait_for(timeout=8000)
    check("account page loads for signed-in user", True)
    check("account page displays token balance", page.get_by_text("Token balance", exact=True).count() >= 1)

    # JSON export download.
    with page.expect_download(timeout=15000) as dl_info:
        page.get_by_role("button", name="Download my data", exact=True).click()
    dl = dl_info.value
    export_path = os.path.join(ROOT, "tools", "ui_screenshots", f"e2e-export-{SUFFIX}.json")
    dl.save_as(export_path)
    with open(export_path, "r", encoding="utf-8") as fh:
        exported = json.load(fh)
    check("export filename is JSON", dl.suggested_filename.endswith(".json"), dl.suggested_filename)
    check("export contains user email", exported.get("user", {}).get("email") == email)
    check("export contains data sections", all(k in exported for k in ("oauth_accounts", "generations", "purchases", "token_transactions")))

    # Second browser session then "Sign out other devices".
    other = UI(browser)
    other.login(email, password)
    other.page.goto(BASE + "/account", wait_until="networkidle")
    other.page.get_by_role("heading", name="Account & security", exact=True).wait_for(timeout=8000)
    check("second browser session is signed in", other.page.request.get(BASE + "/api/auth/me").json()["user"]["email"] == email)
    page.get_by_role("button", name="Sign out other devices", exact=True).click()
    page.get_by_text("Signed out of every other browser and device.", exact=False).first.wait_for(timeout=8000)
    check("sign out other devices shows confirmation", True)
    other.page.goto(BASE + "/account", wait_until="networkidle")
    other.page.get_by_role("heading", name="Welcome back").wait_for(timeout=10000)
    check("second session is revoked", other.page.request.get(BASE + "/api/auth/me").json()["user"] is None)
    other.check_errors("revoked second session")
    other.close()

    # Change password in UI.
    page.locator("#account-current-password").fill(password)
    page.locator("#account-new-password").fill(new_password)
    page.locator("#account-confirm-password").fill(new_password)
    page.get_by_role("button", name="Change password", exact=True).click()
    page.get_by_text("Password changed. All other browsers have been signed out.", exact=False).wait_for(timeout=8000)
    check("change password succeeds", True)
    ui.logout()

    page.goto(BASE + "/login", wait_until="networkidle")
    page.locator("#auth-email").fill(email)
    page.locator("#auth-password").fill(password)
    page.locator("form").get_by_role("button", name="Sign in", exact=True).click()
    page.get_by_role("alert").filter(has_text="Invalid email or password.").wait_for(timeout=8000)
    check("old password rejected after account password change", True)
    page.locator("#auth-password").fill(new_password)
    page.locator("form").get_by_role("button", name="Sign in", exact=True).click()
    page.wait_for_function("() => window.location.pathname === '/'", timeout=15000)
    page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=10000)
    check("new account password logs in", True)

    # Delete account: cancel, wrong password, then correct password.
    page.goto(BASE + "/account", wait_until="networkidle")
    page.get_by_role("button", name="Delete account", exact=True).click()
    dialog = page.get_by_role("dialog")
    dialog.wait_for(state="visible", timeout=5000)
    check("delete account modal opens", True)
    dialog.get_by_role("button", name="Cancel", exact=True).click()
    dialog.wait_for(state="detached", timeout=4000)
    check("delete account modal can be cancelled", True)
    page.get_by_role("button", name="Delete account", exact=True).click()
    dialog = page.get_by_role("dialog")
    dialog.wait_for(state="visible", timeout=5000)
    dialog.locator("#delete-account-password").fill("WrongPassword9!")
    dialog.get_by_role("button", name="Delete my account permanently").click()
    dialog.get_by_text("Your password is incorrect. Account was not deleted.").wait_for(timeout=8000)
    check("delete account rejects wrong password", True)
    dialog.locator("#delete-account-password").fill(new_password)
    dialog.get_by_role("button", name="Delete my account permanently").click()
    page.wait_for_function("() => location.pathname === '/'", timeout=15000)
    check(
        "deleted account lands logged out",
        page.request.get(BASE + "/api/auth/me").json()["user"] is None,
    )
    page.goto(BASE + "/login", wait_until="networkidle")
    page.locator("#auth-email").fill(email)
    page.locator("#auth-password").fill(new_password)
    page.locator("form").get_by_role("button", name="Sign in", exact=True).click()
    page.get_by_role("alert").filter(has_text="Invalid email or password.").wait_for(timeout=8000)
    check("deleted account cannot sign in", True)
    ui.check_errors("account flow")
    ui.close()


@section
def test_admin_ui(browser):
    ui = UI(browser)
    page = ui.page
    admin_email, admin_password = config.admin_credentials()
    ui.login(admin_email, admin_password)
    page.goto(BASE + "/admin", wait_until="networkidle")
    page.get_by_role("button", name="Overview", exact=True).wait_for(timeout=8000)
    page.get_by_text("Two-factor authentication is not enabled yet.", exact=False).wait_for(timeout=8000)
    page.get_by_text("Total users", exact=True).wait_for(timeout=8000)
    check("admin overview loads stats and 2FA warning", True)

    # Users tab: search, add tokens, ledger.
    page.get_by_role("button", name="Users", exact=True).click()
    page.get_by_placeholder("Search by email or name…").wait_for(timeout=8000)
    page.get_by_placeholder("Search by email or name…").fill("pwuser@example.com")
    page.get_by_role("button", name="Search", exact=True).click()
    page.get_by_text("pwuser@example.com", exact=True).wait_for(timeout=8000)
    check("admin user search finds seeded user", True)
    row = page.locator("tbody tr", has_text="pwuser@example.com")
    row.get_by_role("button", name="Add", exact=True).click()
    modal = page.get_by_role("dialog")
    modal.wait_for(state="visible", timeout=5000)
    modal.locator("#token-amount").fill("1")
    modal.locator("#token-reason").fill("UI E2E bonus")
    modal.get_by_role("button", name="Add 1 token", exact=True).click()
    modal.wait_for(state="detached", timeout=8000)
    users = page.request.get(BASE + "/api/admin/users?limit=25&q=pwuser@example.com").json()
    check("admin add-token modal adjusts balance", users["users"][0]["token_balance"] >= 1, users["users"][0])
    check("admin add-token modal succeeds", True)
    row = page.locator("tbody tr", has_text="pwuser@example.com")
    row.get_by_role("button", name="Ledger", exact=True).click()
    modal = page.get_by_role("dialog")
    modal.get_by_text("Token ledger", exact=False).wait_for(timeout=5000)
    modal.get_by_text("UI E2E bonus", exact=False).wait_for(timeout=8000)
    check("admin ledger modal shows new adjustment", True)
    page.keyboard.press("Escape")
    modal.wait_for(state="detached", timeout=4000)

    # Generations tab with filter.
    page.get_by_role("button", name="Generations", exact=True).click()
    page.get_by_label("Filter by source").wait_for(timeout=8000)
    page.wait_for_timeout(600)
    check("admin generations table loads", page.locator("tbody tr").count() >= 1, page.locator("tbody tr").count())
    page.get_by_label("Filter by source").select_option("paid")
    page.get_by_role("button", name="Apply", exact=True).click()
    page.wait_for_timeout(700)
    check("admin generation source filter shows paid rows", page.locator("tbody tr", has_text="Paid").count() >= 1)

    # Purchases tab shows seed paid + pending fake checkout.
    page.get_by_role("button", name="Purchases", exact=True).click()
    page.get_by_text("Stripe top-up purchases", exact=False).wait_for(timeout=8000)
    page.wait_for_timeout(500)
    check("admin purchases table shows completed seed purchase", page.locator("tbody tr").count() >= 1)
    check(
        "admin purchases shows pending checkout from billing UI test",
        page.locator("tbody tr", has_text="pending").count() >= 1
        or page.locator("tbody tr", has_text="paid").count() >= 1,
    )

    # Analytics tab.
    page.get_by_role("button", name="Analytics", exact=True).click()
    page.get_by_text("Conversion analytics", exact=False).wait_for(timeout=8000)
    page.get_by_text("Visitors", exact=True).first.wait_for(timeout=8000)
    check("admin analytics funnel loads", page.get_by_text("Generated an image", exact=True).count() >= 1)

    # Showcase tab: approve pending seed entry and verify public listing.
    page.locator("main").get_by_role("button", name=re.compile("^Showcase")).first.click()
    page.get_by_text("Showcase moderation", exact=False).wait_for(timeout=8000)
    page.get_by_text("Jamie", exact=False).first.wait_for(timeout=8000)
    check("admin showcase shows pending Jamie", page.get_by_text("Pending approval", exact=False).count() >= 1)
    page.get_by_role("button", name="Approve", exact=True).first.click()
    page.get_by_text("Approved", exact=False).first.wait_for(timeout=10000)
    check("admin approve action shows notice", True)
    page.goto(BASE + "/showcase", wait_until="networkidle")
    page.get_by_text("Jamie", exact=False).first.wait_for(timeout=8000)
    check("approved showcase entry appears publicly", True)
    page.goto(BASE + "/admin", wait_until="networkidle")
    page.locator("main").get_by_role("button", name=re.compile("^Showcase")).first.click()
    page.get_by_text("Showcase moderation", exact=False).wait_for(timeout=8000)
    golden_card = page.locator('[data-testid="showcase-admin-card"]').filter(
        has_text="Golden Buddha"
    ).first
    golden_card.wait_for(state="attached", timeout=10000)
    wm_btn = golden_card.get_by_test_id("showcase-image-editor")
    check("admin marketing copy button exists", wm_btn.count() >= 1)
    jamie_card = page.locator('[data-testid="showcase-admin-card"]').filter(
        has_text="Jamie"
    ).first
    check(
        "admin marketing copy is available on customer showcase entries",
        jamie_card.count() == 1
        and jamie_card.get_by_test_id("showcase-image-editor").count() >= 1,
    )
    check(
        "showcase uses position numbers instead of move arrows",
        page.locator('select[aria-label^="Move "][aria-label$="to position"]').count() >= 1,
    )
    if wm_btn.count():
        wm_btn.first.click()
        editor = page.locator('[role="dialog"][aria-label="Edit and crop image"]')
        editor.wait_for(state="visible", timeout=8000)
        editor.get_by_test_id("editor-promo-watermark").click()
        modal = page.get_by_role("dialog", name="Promo watermark")
        modal.wait_for(state="visible", timeout=5000)
        modal.get_by_role("button", name="Sentence case", exact=True).click()
        modal.get_by_text("POWERED BY IMAGE.8THFLOORHQ.COM", exact=False).first.wait_for(timeout=4000)
        check("promo watermark preview supports sentence case", True)
        check(
            "promo watermark editor exposes deep customization controls",
            modal.get_by_test_id("watermark-font").locator("button").count() >= 7
            and modal.locator("#watermark-weight").count() == 1
            and modal.locator("#watermark-letter-spacing").count() == 1
            and modal.locator("#watermark-opacity").count() == 1
            and modal.locator("#watermark-outline-width").count() == 1
            and modal.locator("#watermark-rotation").count() == 1
            and modal.get_by_role("switch", name="Enable text outline").count() == 1
            and modal.get_by_role("switch", name="Snap to guides").count() == 1
            and modal.get_by_text("guides magnet at center and thirds", exact=False).count() >= 1,
        )
        modal.get_by_test_id("watermark-text").fill("E2E Promo")
        modal.get_by_test_id("watermark-text").blur()
        modal.get_by_text("E2E PROMO", exact=False).first.wait_for(timeout=4000)
        check("promo watermark custom text updates live preview", True)
        modal.get_by_role("button", name=re.compile("Save watermark")).click()
        editor.wait_for(state="visible", timeout=5000)
        editor.get_by_test_id("editor-apply").click()
        page.get_by_text("Marketing copy saved", exact=False).first.wait_for(timeout=10000)
        check("marketing copy save succeeds without changing showcase", True)
        check(
            "marketing copy download button appears",
            page.get_by_role("button", name="Download copy", exact=True).count() >= 1,
        )
        admin_entries = page.request.get(BASE + "/api/admin/showcase").json()["entries"]
        golden = next(e for e in admin_entries if e["display_name"] == "Golden Buddha")
        check(
            "showcase entry stays clean while marketing copy exists",
            golden["after"]["is_modified"] is False
            and golden["marketing"]["available"] is True,
            golden,
        )
        page.wait_for_timeout(500)

    # Landing demo tab: How it works uploads + position numbers.
    page.locator("main").get_by_role("button", name=re.compile("^Landing demo")).first.click()
    page.locator("#pipeline-before-input").wait_for(state="visible", timeout=8000)
    check(
        "landing demo uses position numbers",
        page.locator('select[aria-label^="Move "][aria-label$="to position"]').count() >= 1,
    )
    mountain_select = page.locator('select[aria-label="Move Alpine lake to position"]')
    if mountain_select.count():
        mountain_select.select_option("1")
        page.get_by_text('Moved "Alpine lake" to position 1.', exact=False).wait_for(timeout=8000)
        demo_after_move = page.request.get(BASE + "/api/admin/landing-demo").json()["items"]
        check(
            "landing demo position change moves item to position 1",
            demo_after_move[0]["label"] == "Alpine lake",
            [i["label"] for i in demo_after_move[:3]],
        )
        page.locator('select[aria-label="Move Alpine lake to position"]').select_option("2")
        page.get_by_text('Moved "Alpine lake" to position 2.', exact=False).wait_for(timeout=8000)
        demo_restored = page.request.get(BASE + "/api/admin/landing-demo").json()["items"]
        check(
            "landing demo position change restores original order",
            [i["label"] for i in demo_restored[:2]] == ["City street", "Alpine lake"],
            [i["label"] for i in demo_restored[:2]],
        )
    check(
        "How it works has per-slot showcase pickers",
        page.get_by_role("button", name="From showcase", exact=True).count() == 2,
    )
    page.get_by_role("button", name="Choose from showcase", exact=True).click()
    pipeline_picker = page.get_by_role("dialog")
    pipeline_picker.wait_for(state="visible", timeout=8000)
    pair_buttons = pipeline_picker.get_by_role("button", name="Use pair", exact=True)
    check(
        "How it works showcase picker lists published entries",
        pair_buttons.count() >= 1,
        pipeline_picker.inner_text()[:300],
    )
    if pair_buttons.count():
        pair_buttons.first.click()
        page.get_by_text("How it works images now use", exact=False).first.wait_for(timeout=10000)
        showcase_pipeline = page.request.get(BASE + "/api/landing/how-it-works").json()
        check(
            "How it works images can be chosen from showcase",
            showcase_pipeline["custom"] is True
            and showcase_pipeline["before"]["source"] == "showcase"
            and showcase_pipeline["after"]["source"] == "showcase"
            and "/api/showcase/" in showcase_pipeline["before"]["src"]
            and "/api/showcase/" in showcase_pipeline["after"]["src"],
            showcase_pipeline,
        )
        page.goto(BASE + "/landing", wait_until="networkidle")
        showcase_pipeline_img = page.locator('img[alt="Original photo before enhancement"]').first
        showcase_pipeline_img.wait_for(state="visible", timeout=8000)
        check(
            "public landing pipeline uses showcase image without upload",
            "/api/showcase/" in (showcase_pipeline_img.get_attribute("src") or ""),
            showcase_pipeline_img.get_attribute("src"),
        )
        page.goto(BASE + "/admin", wait_until="networkidle")
        page.locator("main").get_by_role("button", name=re.compile("^Landing demo")).first.click()
        page.locator("#pipeline-before-input").wait_for(state="visible", timeout=8000)
    page.locator("#pipeline-before-input").set_input_files(SAMPLE_BEFORE)
    page.locator("#pipeline-after-input").set_input_files(SAMPLE_BEFORE_2)
    page.get_by_role("button", name="Save How it works images", exact=True).click()
    page.get_by_text("How it works images updated", exact=False).first.wait_for(timeout=10000)
    pipeline_api = page.request.get(BASE + "/api/landing/how-it-works").json()
    check(
        "admin can upload custom How it works images",
        pipeline_api["custom"] is True
        and "/api/landing/how-it-works/media/before" in pipeline_api["before"]["src"]
        and "/api/landing/how-it-works/media/after" in pipeline_api["after"]["src"],
        pipeline_api,
    )
    page.goto(BASE + "/landing", wait_until="networkidle")
    pipeline_img = page.locator('img[alt="Original photo before enhancement"]').first
    pipeline_img.wait_for(state="visible", timeout=8000)
    check(
        "public landing pipeline uses uploaded image",
        "/api/landing/how-it-works/media/before" in (pipeline_img.get_attribute("src") or ""),
        pipeline_img.get_attribute("src"),
    )
    page.goto(BASE + "/admin", wait_until="networkidle")
    page.locator("main").get_by_role("button", name=re.compile("^Landing demo")).first.click()
    page.locator("#pipeline-before-input").wait_for(state="visible", timeout=8000)
    page.get_by_role("button", name="Reset to default sample", exact=True).click()
    page.get_by_text("How it works images reset", exact=False).first.wait_for(timeout=10000)
    check(
        "How it works images can be reset to default",
        page.request.get(BASE + "/api/landing/how-it-works").json()["custom"] is False,
    )

    # Detail spotlights tab: free crop mode + blank copy draft + position numbers.
    page.locator("main").get_by_role("button", name=re.compile("^Detail spotlights")).first.click()
    page.get_by_text("Detail spotlights", exact=False).first.wait_for(timeout=8000)
    page.get_by_role("button", name="Add spotlight", exact=True).first.click()
    spotlight_picker = page.get_by_role("dialog")
    spotlight_picker.wait_for(state="visible", timeout=8000)
    source_btn = spotlight_picker.get_by_role("button", name=re.compile("Golden Buddha"))
    source_btn.first.click()
    spotlight_form = page.get_by_role("dialog")
    spotlight_form.get_by_role("group", name="Crop mode").get_by_role("button", name="Free", exact=True).click()
    check(
        "spotlight editor has Tracking and Free crop modes",
        spotlight_form.get_by_role("button", name="Free", exact=True).get_attribute("aria-pressed") == "true"
        and spotlight_form.get_by_role("button", name="Tracking", exact=True).count() == 1,
    )
    spotlight_form.get_by_role("button", name="Original image", exact=True).click()
    check(
        "spotlight free mode edits original and enhanced boxes separately",
        "Free mode" in spotlight_form.inner_text() and "editing the original box" in spotlight_form.inner_text(),
    )
    # Shrink the original box so free mode saves two different crop rectangles.
    zoom_range = spotlight_form.locator("#detail-crop-size")
    zoom_range.focus()
    for _ in range(6):
        zoom_range.press("ArrowLeft")
    spotlight_form.get_by_role("button", name="Add spotlight", exact=True).click()
    page.get_by_text("Detail spotlight added.", exact=False).first.wait_for(timeout=10000)
    spotlights_admin = page.request.get(BASE + "/api/admin/landing-details").json()["items"]
    draft_item = next(item for item in spotlights_admin if item["title"] == "")
    check(
        "spotlight can be saved blank as a Free crop draft",
        draft_item["crop_mode"] == "free"
        and draft_item["needs_copy"] is True
        and draft_item["after_crop"] != draft_item["before_crop"],
        draft_item,
    )
    spotlights_public = page.request.get(BASE + "/api/landing/details").json()["items"]
    check(
        "blank-copy spotlight stays hidden on the public landing page",
        draft_item["id"] not in [item["id"] for item in spotlights_public],
    )
    draft_card = page.locator("div").filter(
        has=page.get_by_text("Untitled spotlight — needs copy", exact=True)
    ).filter(has=page.get_by_role("button", name="Edit", exact=True)).last
    draft_select = draft_card.locator('select[aria-label="Move spotlight to position"]')
    if draft_select.count():
        draft_select.select_option("1")
        page.get_by_text('Moved "Untitled spotlight" to position 1.', exact=False).wait_for(timeout=8000)
        reordered = page.request.get(BASE + "/api/admin/landing-details").json()["items"]
        check(
            "spotlight position number moves draft to position 1",
            reordered[0]["id"] == draft_item["id"],
            [item["title"] for item in reordered],
        )
    draft_card = page.locator("div").filter(
        has=page.get_by_text("Untitled spotlight — needs copy", exact=True)
    ).filter(has=page.get_by_role("button", name="Edit", exact=True)).last
    draft_card.get_by_role("button", name="Remove", exact=True).click()
    page.get_by_text("Removed", exact=False).first.wait_for(timeout=8000)
    check(
        "spotlight draft removed cleanly",
        draft_item["id"]
        not in [item["id"] for item in page.request.get(BASE + "/api/admin/landing-details").json()["items"]],
    )

    # Security tab: enable 2FA, logout, login with recovery code, disable 2FA.
    page.get_by_role("button", name="Security", exact=True).click()
    page.get_by_role("button", name="Set up two-factor authentication").click()
    secret_locator = page.get_by_test_id("totp-secret")
    secret_locator.wait_for(state="visible", timeout=8000)
    secret = secret_locator.inner_text().strip()
    check("2FA setup displays a TOTP secret", len(secret) >= 16, len(secret))
    code = two_factor.totp_code(secret, two_factor.step_for())
    page.locator("#enable-2fa-code").fill(code)
    page.get_by_role("button", name="Enable 2FA", exact=True).click()
    page.get_by_text("Two-factor authentication is now enabled.", exact=False).wait_for(timeout=10000)
    recovery_codes = page.locator("code").filter(has_text=re.compile(r"^[A-Z0-9]{4}-[A-Z0-9]{4}$"))
    recovery_codes.first.wait_for(timeout=8000)
    codes = [c.strip() for c in recovery_codes.all_inner_texts()]
    check("2FA enable shows 8 recovery codes", len(codes) == 8, codes)
    ui.screenshot("04-admin-2fa-enabled")

    # Log out and sign in again: password leads to the 2FA challenge.
    ui.logout()
    page.goto(BASE + "/login", wait_until="networkidle")
    page.locator("#auth-email").fill(admin_email)
    page.locator("#auth-password").fill(admin_password)
    page.locator("form").get_by_role("button", name="Sign in", exact=True).click()
    page.get_by_role("heading", name="Two-factor verification").wait_for(timeout=10000)
    check("admin login prompts for 2FA", True)
    page.locator("#auth-2fa-code").fill("000000")
    page.locator("form").get_by_role("button", name="Verify & sign in", exact=True).click()
    page.get_by_role("alert").filter(has_text="isn't valid").wait_for(timeout=8000)
    check("wrong 2FA code is rejected", True)
    # A recovery code signs in and consumes one code.
    page.locator("#auth-2fa-code").fill(codes[0])
    page.locator("form").get_by_role("button", name="Verify & sign in", exact=True).click()
    page.wait_for_function("() => location.pathname === '/'", timeout=15000)
    page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=10000)
    check("recovery code completes admin login", True)
    page.goto(BASE + "/admin", wait_until="networkidle")
    page.get_by_role("button", name="Security", exact=True).click()
    page.get_by_text("Disable 2FA", exact=True).wait_for(timeout=8000)
    disable_code = codes[1]
    page.get_by_label("Current admin password").fill(admin_password)
    page.get_by_label("Authenticator or recovery code to disable 2FA").fill(disable_code)
    page.get_by_role("button", name="Disable two-factor authentication", exact=True).click()
    page.get_by_text("Two-factor authentication disabled.", exact=False).wait_for(timeout=10000)
    check("2FA can be disabled from admin UI", True)
    page.get_by_text("Not enabled", exact=True).wait_for(timeout=8000)

    ui.check_errors("admin UI")
    ui.close()


@section
def test_admin_promo_watermark_preview_export_parity(browser):
    ui = UI(browser)
    page = ui.page
    admin_email, admin_password = config.admin_credentials()
    ui.login(admin_email, admin_password)
    page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=10000)
    # Signed-in logo opens the landing page; its Open app CTA returns to the Generator.
    page.get_by_role("button", name="8image home").click()
    page.wait_for_timeout(600)
    check("signed-in logo opens landing page", page.url.endswith("/landing"), page.url)
    landing_open_app = page.locator("header").get_by_role("button", name="Open app", exact=True)
    landing_open_app.wait_for(state="visible", timeout=8000)
    check(
        "signed-in landing shows Open app CTA",
        landing_open_app.count() >= 1,
    )
    landing_open_app.click()
    page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=8000)
    check(
        "signed-in landing Open app returns to generator",
        page.url.rstrip("/") == BASE and page.get_by_role("heading", name="Enhance a photo").count() == 1,
        page.url,
    )
    page.locator('input[type="file"]').set_input_files(SAMPLE_BEFORE)
    page.get_by_text("Photo ready", exact=False).wait_for(timeout=8000)
    page.get_by_role("button", name="Enhance to 8K", exact=True).click()
    page.locator('img[alt="Enhanced"]').first.wait_for(state="visible", timeout=30000)
    page.get_by_text("Enhanced at 8K", exact=False).first.wait_for(timeout=10000)
    page.wait_for_timeout(300)

    with tempfile.TemporaryDirectory() as tmp:
        clean_path = os.path.join(tmp, "clean.png")
        with page.expect_download() as download:
            page.get_by_role("button", name="Download enhanced image").click()
        download.value.save_as(clean_path)

        page.get_by_test_id("open-promo-watermark").click()
        modal = page.get_by_role("dialog")
        modal.wait_for(state="visible", timeout=5000)
        page.wait_for_timeout(400)
        check("promo watermark preview is canvas-rendered", modal.locator("canvas").count() == 1)
        bounds = page.evaluate(
            """() => {
                const c = document.querySelector('[role="dialog"] canvas');
                if (!c) return null;
                const ctx = c.getContext('2d');
                const data = ctx.getImageData(0, 0, c.width, c.height).data;
                let minx=1e9, miny=1e9, maxx=-1, maxy=-1;
                for (let y=0; y<c.height; y++) for (let x=0; x<c.width; x++) {
                    if (data[(y*c.width+x)*4+3] > 8) {
                        if (x<minx) minx=x; if (x>maxx) maxx=x;
                        if (y<miny) miny=y; if (y>maxy) maxy=y;
                    }
                }
                return {cw:c.width, ch:c.height, minx, miny, maxx, maxy};
            }"""
        )
        check(
            "promo watermark preview canvas draws the watermark",
            bounds and bounds["maxx"] > bounds["minx"] and bounds["maxy"] > bounds["miny"],
            bounds,
        )
        modal.get_by_role("button", name="Apply to image").click()
        page.get_by_text("Promo watermark applied", exact=False).first.wait_for(timeout=5000)
        page.wait_for_timeout(300)
        promo_path = os.path.join(tmp, "promo.png")
        with page.expect_download() as download:
            page.get_by_role("button", name="Download enhanced image").click()
        download.value.save_as(promo_path)
        clean = Image.open(clean_path).convert("RGB")
        promo = Image.open(promo_path).convert("RGB")
        diff_bbox = ImageChops.difference(clean, promo).getbbox()
        check("promo watermark export includes the watermark", diff_bbox is not None)
        preview_norm = (
            bounds["minx"] / bounds["cw"],
            bounds["miny"] / bounds["ch"],
            (bounds["maxx"] + 1) / bounds["cw"],
            (bounds["maxy"] + 1) / bounds["ch"],
        )
        export_norm = (
            diff_bbox[0] / promo.width,
            diff_bbox[1] / promo.height,
            diff_bbox[2] / promo.width,
            diff_bbox[3] / promo.height,
        )
        check(
            "promo watermark preview matches the exported watermark",
            all(abs(a - b) < 0.025 for a, b in zip(preview_norm, export_norm)),
            (preview_norm, export_norm),
        )

        # Customize text/font/outline and magnet-snap to the center guides.
        page.get_by_test_id("open-promo-watermark").click()
        modal = page.get_by_role("dialog")
        modal.wait_for(state="visible", timeout=5000)
        page.wait_for_timeout(300)
        modal.get_by_test_id("watermark-text").fill("Parity Promo")
        modal.get_by_test_id("watermark-text").blur()
        modal.get_by_role("button", name="Oswald", exact=True).click()
        modal.get_by_role("switch", name="Enable text outline").click()
        for selector, value in (("#watermark-x", "0.48"), ("#watermark-y", "0.52")):
            page.locator(selector).evaluate(
                """(el, v) => {
                    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
                    setter.call(el, v);
                    el.dispatchEvent(new Event('input', { bubbles: true }));
                    el.dispatchEvent(new Event('change', { bubbles: true }));
                }""",
                value,
            )
        check(
            "watermark position magnet-snaps to center guides",
            page.locator("#watermark-x").input_value() == "0.5"
            and page.locator("#watermark-y").input_value() == "0.5",
            (page.locator("#watermark-x").input_value(), page.locator("#watermark-y").input_value()),
        )
        modal.get_by_role("button", name="Apply to image").click()
        page.get_by_text("Promo watermark applied", exact=False).first.wait_for(timeout=5000)
        page.wait_for_timeout(200)
        page.get_by_role("button", name="Save edit to History", exact=True).click()
        page.get_by_text("Saved", exact=False).first.wait_for(timeout=8000)
        hist = page.request.get(BASE + "/api/history").json()
        saved_wm = hist["items"][0]["edits"][0]["watermark_config"]
        check(
            "saved edit keeps deep promo watermark customization",
            saved_wm
            and saved_wm["text"] == "Parity Promo"
            and saved_wm["font"] == "oswald"
            and saved_wm["outline"] is True
            and abs(saved_wm["x"] - 0.5) < 0.001
            and abs(saved_wm["y"] - 0.5) < 0.001,
            saved_wm,
        )
        # History's Edit & Crop editor also exposes the admin promo watermark.
        page.goto(BASE + "/history", wait_until="networkidle")
        page.wait_for_timeout(900)
        page.get_by_role("button", name="Edit", exact=True).first.click()
        history_editor = page.get_by_role("dialog", name="Edit and crop image")
        history_editor.wait_for(state="visible", timeout=8000)
        history_editor.get_by_test_id("editor-promo-watermark").click()
        history_promo = page.get_by_role("dialog", name="Promo watermark")
        history_promo.wait_for(state="visible", timeout=8000)
        check("history editor includes admin promo watermark", history_promo.count() == 1)
        history_promo.get_by_role("button", name="Cancel", exact=True).click()
        history_editor.get_by_test_id("editor-cancel").click()

    ui.check_errors("admin promo watermark")
    ui.close()


@section
def test_mobile_responsive(browser):
    ui = UI(browser, mobile=True)
    page = ui.page
    ui.login("pwuser@example.com", "TestPass1!")
    pages = [
        ("/", "Enhance a photo"),
        ("/history", "Your history"),
        ("/billing", "Add tokens"),
        ("/account", "Account & security"),
        ("/contact", "Contact 8image"),
        ("/showcase", None),
        ("/terms", "Terms of Service"),
    ]
    for path, heading in pages:
        page.goto(BASE + path, wait_until="networkidle")
        page.wait_for_timeout(350)
        if heading:
            page.get_by_role("heading", name=heading, exact=True).first.wait_for(timeout=8000)
        overflow = page.evaluate(
            "() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })"
        )
        check(
            f"mobile {path} has no horizontal overflow",
            overflow["sw"] <= overflow["iw"] + 1,
            overflow,
        )
        check(f"mobile {path} no page errors", not ui.page_errors, ui.page_errors)
    ui.screenshot("05-mobile-account")
    ui.check_errors("mobile responsive")
    ui.logout()
    ui.close()


@section
def test_accessibility_basics(browser):
    ui = UI(browser)
    page = ui.page
    for path in ("/", "/login", "/signup", "/contact", "/terms", "/showcase"):
        page.goto(BASE + path, wait_until="networkidle")
        imgs_missing_alt = page.evaluate(
            "() => Array.from(document.querySelectorAll('img')).filter(i => !i.hasAttribute('alt')).map(i => i.outerHTML.slice(0, 120))"
        )
        check(f"accessibility: images have alt text on {path}", not imgs_missing_alt, imgs_missing_alt)
        unlabeled = page.evaluate(
            """() => Array.from(document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea'))
                .filter((el) => {
                    const r = el.getBoundingClientRect();
                    if (!r.width || !r.height || el.disabled) return false;
                    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
                        if (el.labels && el.labels.length) return false;
                    }
                    const name = (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') ||
                        el.getAttribute('title') || el.innerText || el.getAttribute('placeholder') || '').trim();
                    return !name;
                })
                .map((el) => el.outerHTML.slice(0, 140))"""
        )
        check(f"accessibility: controls have accessible names on {path}", not unlabeled, unlabeled)
    ui.check_errors("accessibility basics")
    ui.close()


def main():
    print(f"UI E2E against {BASE} with {BROWSER} (headed={HEADED})", flush=True)
    launch_args = {"headless": not HEADED}
    with sync_playwright() as p:
        browser_type = getattr(p, BROWSER)
        browser = browser_type.launch(**launch_args)
        tests = [
            test_public_pages,
            test_signup_verification_and_free_trial,
            test_password_reset_flow,
            test_paid_generator_editor_and_history,
            test_paid_marketing_watermark,
            test_billing_ui,
            test_account_flow_and_pack_intent,
            test_admin_ui,
            test_admin_promo_watermark_preview_export_parity,
            test_mobile_responsive,
            test_accessibility_basics,
        ]
        only = {
            item.strip()
            for item in os.environ.get("E2E_ONLY", "").split(",")
            if item.strip()
        }
        for fn in tests:
            short = fn.__name__.removeprefix("test_")
            if only and fn.__name__ not in only and short not in only:
                continue
            fn(browser)
        browser.close()

    passed = sum(1 for _, ok, _ in RESULTS if ok)
    failed = sum(1 for _, ok, _ in RESULTS if not ok)
    print(f"\nUI_E2E_CHECKS passed={passed} failed={failed}", flush=True)
    if FAILURES:
        print("FAILED_SECTIONS:")
        for name, error in FAILURES:
            print(f"  - {name}: {error}")
    if failed or FAILURES:
        sys.exit(1)


if __name__ == "__main__":
    main()
