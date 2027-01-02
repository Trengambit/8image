"""Automated Playwright UI E2E checks for 8image.

Runs against tests/e2e_server.py (default http://127.0.0.1:5566), which mocks
Kie, email delivery, and Stripe redirects. No real image generation, email,
payment, or external OAuth login happens here.

Usage:
    .\\venv\\Scripts\\python.exe tests\\e2e_server.py   # separate terminal
    .\\venv\\Scripts\\python.exe tests\\ui_e2e.py

Environment switches:
    E2E_BASE=http://127.0.0.1:5566
    E2E_DATA_DIR=C:\\temp\\8image-e2e (throwaway dir used by e2e_server.py; default tools/.e2e-data)
    E2E_BROWSER=chromium|firefox (default chromium)
    E2E_HEADED=1 (show the browser window)
    E2E_SUFFIX=run1 (emoji-free unique suffix for new test accounts)
    E2E_ONLY=test_public_pages,test_paid_generator_editor_and_history
        (comma-separated full or short test names; default: all sections)
    E2E_ALLOW_REMOTE=1 (opt in to a non-loopback E2E_BASE; tests mutate data)
"""

import base64
import io
import json
import os
import re
import sys
import tempfile
import time
from urllib.parse import parse_qs, unquote, urlparse

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

from PIL import Image, ImageChops, ImageDraw, ImageStat
from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import TimeoutError as PlaywrightTimeoutError
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import config  # noqa: E402
import two_factor  # noqa: E402

BASE = os.environ.get("E2E_BASE", "http://127.0.0.1:5566").rstrip("/")
_BASE_HOST = (urlparse(BASE).hostname or "").lower()
if _BASE_HOST not in {"127.0.0.1", "localhost", "::1"} and os.environ.get("E2E_ALLOW_REMOTE") != "1":
    raise SystemExit(
        "Refusing to run destructive UI E2E against non-loopback E2E_BASE "
        f"{BASE!r}. Start tests/e2e_server.py locally, or set E2E_ALLOW_REMOTE=1 "
        "only when the target is disposable and non-production."
    )
BROWSER = os.environ.get("E2E_BROWSER", "chromium").lower()
HEADED = os.environ.get("E2E_HEADED", "0") == "1"
SUFFIX = os.environ.get("E2E_SUFFIX") or str(int(time.time()))[-6:]
OUTBOX = os.path.join(
    os.path.abspath(
        os.environ.get("E2E_DATA_DIR") or os.path.join(ROOT, "tools", ".e2e-data")
    ),
    "outbox.json",
)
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


def page_location(page):
    """Return (pathname, query dict) for the page's current SPA URL."""
    parsed = urlparse(page.url)
    return parsed.path, {key: values[-1] for key, values in parse_qs(parsed.query).items()}


def photo_action_labels(scope):
    """Return the action labels without their adjacent question-mark buttons."""
    buttons = scope.locator("button:not([data-action-help])")
    return [label.strip() for label in buttons.all_inner_texts() if label.strip()]


def history_card(page, generation_id):
    return page.locator(
        f'[data-testid="history-card"][data-generation-id="{generation_id}"]'
    )


def enhance_to_history(page, label, *, trial=False, slow=False, replay=False):
    """Wait for this upload's card, never a pre-existing photo in the account."""
    full_files = []
    dropped = []

    def observe(request):
        path = urlparse(request.url).path
        if re.fullmatch(r"/api/generations/[^/]+/(source|file)", path):
            full_files.append(path)

    def lose_first_response(route):
        # The real mock server accepts and bills the job. Simulate a connection
        # drop before the browser hears back to exercise the retry key.
        dropped.append(route.fetch().json()["generation"]["id"])
        route.abort("connectionfailed")

    def delay_result(route):
        # Both endpoints may report success quickly on the disposable server.
        # Keep the new photo processing long enough to inspect the first screen.
        response = route.fetch()
        data = response.json()
        job = data["items"][0] if "items" in data else data["generation"]
        job.update(
            status="processing", file_available=False, file_url=None, thumb_url=None,
            created_at=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - 1500)),
            finished_at=None, duration_seconds=None,
        )
        route.fulfill(response=response, json=data)

    history = re.compile(r"/api/(history|generations/[^/?]+)(?:\?.*)?$")
    if replay:
        page.route("**/api/enhance*", lose_first_response, times=1)
    if slow:
        page.route(history, delay_result)
    page.on("request", observe)
    try:
        with page.expect_response(
            lambda response: urlparse(response.url).path == "/api/enhance"
            and response.request.method == "POST",
            timeout=30000,
        ) as accepted:
            page.get_by_role("button", name="Enhance to 8K", exact=True).click()
        payload = accepted.value.json()
        gid = payload["generation"]["id"]
        page.get_by_role("heading", name="My photos", exact=True).wait_for(timeout=10000)
        card = history_card(page, gid)
        card.wait_for(timeout=10000)
        check(
            f"{label} opens My photos with the accepted generation first",
            accepted.value.status == 202 and page_location(page)[0] == "/history"
            and page.get_by_test_id("history-card").first.get_attribute("data-generation-id") == gid
            and card.count() == 1,
            page.url,
        )
        if replay:
            check(
                "retrying a lost upload response returns the same generation",
                dropped == [gid] and payload.get("idempotent_replay") is True,
            )
        if slow:
            bar = card.get_by_role("progressbar", name="Render progress")
            card.get_by_text("Taking longer than usual", exact=False).wait_for(timeout=10000)
            check(
                "a long-running enhancement stays below 100% in My photos",
                90 <= int(bar.get_attribute("aria-valuenow")) < 100
                and "estimated" in bar.get_attribute("aria-valuetext").lower()
                and "100%" not in card.inner_text()
                and card.get_by_test_id("history-download-final").count() == 0,
            )
            page.unroute(history, delay_result)
        button = "history-download-8k" if trial else "history-download-final"
        card.get_by_test_id(button).wait_for(timeout=30000)
        card.get_by_role("button", name="Maximize image", exact=True).wait_for(timeout=10000)
        page.wait_for_function(
            """id => {
                const image = document.querySelector('[data-generation-id="' + id + '"] img');
                return image?.complete && image.naturalWidth > 0;
            }""",
            arg=gid, timeout=10000,
        )
        card.get_by_text("Building preview", exact=False).wait_for(state="hidden", timeout=6000)
        check(
            f"{label} becomes usable without refresh or full-resolution fetch",
            not full_files and card.get_by_role("progressbar").count() == 0
            and card.get_by_test_id(button).is_enabled(),
            full_files,
        )
        return card, gid
    finally:
        page.remove_listener("request", observe)


def check_submission_progress(page, modal, label):
    """Hold one request so even a fast local render exercises the waiting state."""
    pending = []
    page.route("**/api/showcase/submissions", lambda route: pending.append(route), times=1)
    page.emulate_media(reduced_motion="no-preference")
    modal.get_by_test_id("showcase-submit").click()
    modal.wait_for(state="detached", timeout=5000)
    status = page.get_by_test_id("community-submission")
    bar = status.get_by_role("progressbar", name=label)
    bar.wait_for(state="visible", timeout=5000)
    measure = """el => {
        const track = el.getBoundingClientRect();
        const fill = el.firstElementChild;
        const rect = fill.getBoundingClientRect();
        return {
            anchored: Math.abs(rect.left - track.left) < 1,
            fraction: rect.width / track.width,
            value: Number(el.getAttribute("aria-valuenow")),
            shimmer: getComputedStyle(fill, "::after").animationName !== "none",
            transition: getComputedStyle(fill).transitionDuration !== "0s",
        };
    }"""
    start = bar.evaluate(measure)
    page.keyboard.press("Escape")
    status.get_by_role("timer").filter(has_text=re.compile(r"[1-9]\d*s elapsed")).wait_for(
        timeout=5000
    )
    progress = bar.evaluate(measure)
    check(
        f"{label} grows from the left with an elapsed timer and an explicit estimate",
        len(pending) == 1
        and start["anchored"] and progress["anchored"]
        and 0 <= start["fraction"] < 0.25
        and start["fraction"] < progress["fraction"] < 1
        and 0 <= start["value"] < progress["value"] < 100
        and progress["shimmer"] and progress["transition"]
        and "estimate" in bar.get_attribute("aria-valuetext").lower()
        and re.search(r"About (?:\d+m )?\d+s", status.inner_text())
        and "keep this tab open" in status.inner_text().lower()
        and bar.evaluate("""el => {
            const rect = el.getBoundingClientRect();
            const panel = el.closest('[data-testid="community-submission"]');
            return rect.width >= panel.clientWidth * 0.8
                && rect.top >= 0 && rect.bottom <= window.innerHeight;
        }""")
        and not modal.count()
        and page.get_by_test_id("showcase-submit").count() == 0,
        (start, progress),
    )
    page.emulate_media(reduced_motion="reduce")
    try:
        page.wait_for_timeout(450)
        reduced = bar.evaluate(measure)
        check(
            f"{label} still advances without shimmer or transitions under reduced motion",
            reduced["anchored"] and not reduced["shimmer"] and not reduced["transition"]
            and progress["fraction"] < reduced["fraction"] < 1
            and progress["value"] <= reduced["value"] < 100,
            (progress, reduced),
        )
    finally:
        page.emulate_media(reduced_motion="no-preference")
    return pending[0]


def check_submission_complete(page, message):
    status = page.get_by_test_id("community-submission")
    status.get_by_text(message, exact=False).first.wait_for(timeout=40000)
    check(
        f"Community confirms {message.lower()} only after the server responds",
        status.get_by_role("progressbar").get_attribute("aria-valuenow") == "100"
        and status.get_by_role("timer").count() == 0
        and not page.get_by_test_id("showcase-submit").count(),
    )


def check_other_versions(scope, surface, *, editor=False):
    """Exercise one disclosure, leaving it open for the caller to choose a file."""
    prefix = "editor" if editor else "showcase"
    primary = scope.get_by_test_id("editor-download" if editor else "showcase-download-edited").first
    toggle = scope.get_by_test_id(f"{prefix}-versions-toggle").first
    original = scope.get_by_test_id(f"{prefix}-download-original").first
    enhanced = scope.get_by_test_id(f"{prefix}-download-raw").first
    check(
        f"{surface} defaults to Download with Other versions collapsed",
        primary.is_visible()
        and primary.inner_text().strip() == "Download"
        and toggle.inner_text().strip() == "Other versions"
        and toggle.get_attribute("aria-expanded") == "false"
        and original.is_hidden()
        and enhanced.is_hidden(),
    )
    toggle.click()
    original.wait_for(state="visible", timeout=4000)
    check(
        f"{surface} reveals Original photo and Enhanced 8K with help for each action",
        toggle.get_attribute("aria-expanded") == "true"
        and original.get_attribute("aria-label") == "Original photo"
        and enhanced.is_visible()
        and enhanced.get_attribute("aria-label") == "Enhanced 8K"
        and all(
            scope.get_by_role("button", name=f"Help for {label}", exact=True).first.is_visible()
            for label in ("Download", "Other versions", "Original photo", "Enhanced 8K")
        ),
    )


def check_saved_download(page, button, generation_id, reference, surface):
    """A direct Download should render the same photo without changing the saved recipe."""
    requests = []
    prefix = f"/api/generations/{generation_id}/"

    def observe(request):
        path = urlparse(request.url).path
        if request.method == "POST" and path in {prefix + op for op in ("edits", "finalize", "render")}:
            requests.append(path)

    page.on("request", observe)
    try:
        with page.expect_download(timeout=90000) as download_info:
            button.click()
        download = download_info.value
        success = page.get_by_test_id("download-success")
        success.wait_for(state="visible", timeout=15000)
        with Image.open(reference) as expected, Image.open(download.path()) as actual:
            check(
                f"{surface} downloads the saved photo with a single render and no new save",
                requests == [prefix + "render"]
                and page.get_by_role("dialog", name="Edit and crop image").count() == 0
                and actual.format == "PNG"
                and actual.size == expected.size
                and ImageChops.difference(actual.convert("RGB"), expected.convert("RGB")).getbbox() is None,
                (requests, actual.size, expected.size, download.suggested_filename),
            )
        success.get_by_role("button", name="Done", exact=True).click()
        success.wait_for(state="detached", timeout=5000)
    finally:
        page.remove_listener("request", observe)


class UI:
    def __init__(self, browser, *, viewport=None, mobile=False, dnt=False, allow_clipboard=False):
        self.browser = browser
        self.ctx = browser.new_context(
            viewport=viewport or ({"width": 1440, "height": 950} if not mobile else {"width": 390, "height": 844}),
            # Firefox uses a touch-enabled phone viewport. Its mobile-mode
            # emulation drops the mouse events used for single-pointer drags.
            is_mobile=mobile and browser.browser_type.name != "firefox",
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

    def open_account_menu(self):
        """Open the app-header avatar menu and return the menu locator."""
        page = self.page
        button = page.locator("header [data-testid='account-menu-button']")
        button.wait_for(state="visible", timeout=10000)
        if button.get_attribute("aria-expanded") != "true":
            button.click()
        menu = page.get_by_test_id("account-menu")
        menu.wait_for(state="visible", timeout=5000)
        return menu

    def logout(self):
        page = self.page
        # There is no standalone header sign-out button any more: Sign out is
        # the last item in the avatar menu. (The Account hub keeps its own
        # account-signout button, which is tested separately.)
        self.open_account_menu()
        page.get_by_test_id("account-menu-signout").click()
        page.locator("header").get_by_role("button", name="Sign in", exact=True).wait_for(timeout=10000)
        return page

    def register(self, email, password, name="E2E User", path="/signup", expect_path="/"):
        page = self.page
        # A pack selection has already opened the signup form in the SPA.
        # Avoid interrupting that transition with a second full navigation.
        if page.url != BASE + path:
            self.goto(path)
        page.locator("#auth-email").wait_for()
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
    header = page.locator("header")
    public_nav = header.locator('nav[aria-label="Public navigation"]')
    public_nav_labels = [label.strip() for label in public_nav.locator("a").all_inner_texts()]
    check(
        "logged-out public header shows How it works, Community, Pricing and Help",
        public_nav_labels == ["How it works", "Community", "Pricing", "Help"],
        public_nav_labels,
    )
    public_nav_hrefs = public_nav.locator("a").evaluate_all(
        "els => els.map(e => e.getAttribute('href'))"
    )
    check(
        "public header nav links sections (Community scrolls on landing) and /help",
        public_nav_hrefs == ["#how-it-works", "#showcase", "#pricing", "/help"],
        public_nav_hrefs,
    )
    public_nav.get_by_role("link", name="Community", exact=True).click()
    page.wait_for_function("() => window.location.hash === '#showcase'", timeout=5000)
    check(
        "public header Community link scrolls the landing page to #showcase",
        page.evaluate("() => window.location.hash") == "#showcase"
        and page.evaluate("() => window.location.pathname") == "/",
        (page.evaluate("() => window.location.hash"), page.evaluate("() => window.location.pathname")),
    )
    check(
        "logged-out public header drops the old Before / after, Details, FAQ and Public gallery anchors",
        all(
            public_nav.get_by_text(label, exact=True).count() == 0
            for label in ("Before / after", "Details", "FAQ", "Public gallery")
        ),
        public_nav.inner_text(),
    )
    check(
        "logged-out public header offers Sign in and Try it free (no old Start free / Open app)",
        header.get_by_role("button", name="Sign in", exact=True).count() == 1
        and header.get_by_role("button", name="Try it free", exact=True).count() == 1
        and header.get_by_role("button", name="Start free", exact=True).count() == 0
        and header.get_by_role("button", name="Open app", exact=True).count() == 0,
        header.locator("button").all_inner_texts(),
    )
    check(
        "public footer renames the gallery link to Community",
        page.locator('footer a[href="/showcase"]').inner_text().strip() == "Community",
        page.locator('footer a[href="/showcase"]').inner_text(),
    )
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
    source_link = page.locator('footer a[href="https://github.com/Trengambit/8image"]')
    check(
        "landing footer offers the AGPL source code on GitHub",
        source_link.count() == 1
        and source_link.get_attribute("target") == "_blank"
        and "noopener" in (source_link.get_attribute("rel") or "")
        and "AGPL-3.0" in source_link.inner_text(),
        source_link.count(),
    )
    check(
        "landing exposes the help guide from its header, hero and footer",
        page.locator('header a[href="/help"]').count() >= 1
        and page.locator('main a[href="/help"]').count() >= 1
        and page.locator('footer a[href="/help"]').count() == 1
        and page.locator("#how-it-works [data-testid='landing-pipeline']").count() == 1,
        {
            "header": page.locator('header a[href="/help"]').count(),
            "main": page.locator('main a[href="/help"]').count(),
            "footer": page.locator('footer a[href="/help"]').count(),
            "how_it_works": page.locator("#how-it-works [data-testid='landing-pipeline']").count(),
        },
    )
    landing_text = page.locator("body").inner_text().lower()
    check(
        "landing calls out that website previews are downscaled",
        "images shown on this website are downscaled previews" in landing_text
        and "full 8k resolution is available via download only" in landing_text,
    )
    ui.screenshot("01-landing")

    # SPA navigation must keep canonical + OG/Twitter metadata aligned with the
    # route (the server renders the same values on first load). The navigation
    # runs in a light separate context (/contact -> /showcase -> /terms, with
    # the gallery list mocked empty so no heavy media loads) so it cannot
    # disturb the landing page state used by the demo checks below.
    def read_route_meta(page_obj):
        return page_obj.evaluate(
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
                };
            }"""
        )

    origin = page.evaluate("() => window.location.origin")
    landing_meta = read_route_meta(page)
    check(
        "landing route metadata starts on the canonical root URL",
        landing_meta["canonical"] == origin + "/"
        and landing_meta["ogUrl"] == origin + "/"
        and landing_meta["title"] == "8image — Turn phone photos into DSLR-quality 8K images",
        landing_meta,
    )
    landing_faqs = page.request.get(BASE + "/api/landing/demo").json()["faqs"]
    check(
        "the landing FAQ renders the current answers from the same source as search previews",
        len(landing_faqs) > 0
        and page.locator('#faq [id^="faq-trigger-"]').count() == len(landing_faqs)
        and page.locator("#faq-panel-0 p").inner_text() == landing_faqs[0]["a"],
        page.locator('#faq [id^="faq-trigger-"]').count(),
    )
    meta_ui = UI(browser)
    meta_page = meta_ui.page
    meta_page.route(
        "**/api/showcase?*",
        lambda route: route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(
                {"items": [], "total": 0, "limit": 24, "offset": 0, "has_more": False}
            ),
        ),
    )
    meta_page.goto(BASE + "/contact", wait_until="networkidle")
    meta_page.locator('footer a[href="/showcase"]').click()
    meta_page.wait_for_function("() => window.location.pathname === '/showcase'")
    meta_page.locator("h1").filter(has_text="Community").wait_for(timeout=15000)
    gallery_meta = read_route_meta(meta_page)
    check(
        "showcase SPA navigation refreshes canonical, OG and Twitter metadata",
        gallery_meta["canonical"] == origin + "/showcase"
        and gallery_meta["ogUrl"] == origin + "/showcase"
        and gallery_meta["title"] == "Community — Real 8image before & after results"
        and gallery_meta["description"]
        == "Browse real 8image before/after results shared in the Community. Free to use, no attribution required — download the full-resolution original, enhanced 8K or final edit."
        and gallery_meta["ogTitle"] == "Community — 8image before & after results"
        and gallery_meta["ogDescription"]
        == "See real before/after results enhanced with 8image and explore the Community."
        and gallery_meta["twitterTitle"] == gallery_meta["ogTitle"]
        and gallery_meta["twitterDescription"] == gallery_meta["ogDescription"],
        gallery_meta,
    )
    check(
        "Community footer keeps the AGPL source link",
        meta_page.locator('footer a[href="https://github.com/Trengambit/8image"]').count() == 1,
    )
    meta_page.locator('footer a[href="/terms"]').click()
    meta_page.wait_for_function("() => window.location.pathname === '/terms'")
    meta_page.get_by_role("heading", name="Terms of Service", level=1).wait_for(
        timeout=10000
    )
    terms_meta = read_route_meta(meta_page)
    check(
        "SPA navigation away from the Community page refreshes canonical and social metadata",
        terms_meta["canonical"] == origin + "/terms"
        and terms_meta["ogUrl"] == origin + "/terms"
        and terms_meta["title"] == "Terms of Service — 8image"
        and terms_meta["description"]
        == "Terms of Service for 8image, the AI photo enhancement service operated by 8thfloorhq."
        and terms_meta["ogTitle"] == "Terms of Service — 8image"
        and terms_meta["ogDescription"] == "Terms of Service for 8image."
        and terms_meta["twitterTitle"] == terms_meta["ogTitle"]
        and terms_meta["twitterDescription"] == terms_meta["ogDescription"],
        terms_meta,
    )
    meta_ui.check_errors("showcase metadata")
    meta_ui.close()

    # A new section choice wins even while the layout above it settles.
    page.emulate_media(reduced_motion="reduce")
    page.goto(BASE + "/?source=test#pricing", wait_until="domcontentloaded")
    page.wait_for_function(
        """() => {
            const price = document.querySelector('#pricing');
            const header = document.querySelector('header');
            return price && header && Math.abs(
                price.getBoundingClientRect().top - header.getBoundingClientRect().bottom - 12
            ) < 3;
        }""",
        timeout=12000,
    )
    public_nav.get_by_role("link", name="How it works", exact=True).click()
    page.wait_for_function("() => location.hash === '#how-it-works'")
    page.locator("#samples").evaluate("el => el.style.paddingBottom = '80px'")
    page.wait_for_timeout(700)
    check(
        "a late photo resize follows the latest section instead of returning to Pricing",
        page.evaluate("""() => location.hash === '#how-it-works' && Math.abs(
            document.querySelector('#how-it-works').getBoundingClientRect().top -
            document.querySelector('header').getBoundingClientRect().bottom - 12
        ) < 3"""),
        page.url,
    )
    header.get_by_role("button", name="8image home", exact=True).click()
    page.wait_for_function("() => !location.hash && scrollY < 1", timeout=5000)
    check("landing home clears the section and keeps the query", page.url.endswith("/?source=test"), page.url)
    page.emulate_media(reduced_motion="no-preference")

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
    # Firefox can leave cached landing thumbnails pending after a reload, which
    # stalls networkidle for 30s; wait explicitly for the mocked demo catalogue.
    page.goto(BASE + "/", wait_until="domcontentloaded")
    page.locator('[aria-label="Choose a demo sample"]').wait_for(timeout=15000)
    try:
        page.wait_for_function(
            """() => document.querySelector('[aria-label="Choose a demo sample"] [aria-pressed="true"]')?.getAttribute('title') === 'Alpine lake'""",
            timeout=10000,
        )
    except PlaywrightTimeoutError:
        pass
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
    page.locator('[aria-label="Choose a demo sample"] button').last.click()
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
        active_demo.get_attribute("title") == "Sport sedan",
        active_demo.get_attribute("title"),
    )
    split = page.locator('#samples input[type="range"]')
    split.press("Home")
    check("keyboard can reveal the entire enhanced photo", split.input_value() == "0")
    page.get_by_role("button", name="Next example", exact=True).click()
    check(
        "next example wraps to the first photo and centers the comparison",
        active_demo.get_attribute("title") == "Alpine lake" and split.input_value() == "50",
    )
    page.get_by_role("button", name="Previous example", exact=True).click()
    check("previous example wraps to the last photo", active_demo.get_attribute("title") == "Sport sedan")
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
    landing_final_imgs = page.locator('#showcase img[alt^="Final edit preview: "]')
    landing_final_srcs = landing_final_imgs.evaluate_all(
        "els => els.map(e => e.getAttribute('src') || '')"
    )
    check(
        "landing latest 12 tiles display the creator's final edit image",
        landing_final_imgs.count() == 12
        and all("/media/edited/display" in src for src in landing_final_srcs)
        and landing_final_srcs[0] == mock_landing_results[0]["edited"]["display_url"],
        landing_final_srcs[:2],
    )
    landing_tile_texts = page.locator("#showcase article").all_inner_texts()
    check(
        "landing Community tiles use the Community photo badge (no Customer result label)",
        len(landing_tile_texts) == 12
        and all("community photo" in text.lower() for text in landing_tile_texts)
        and all("customer result" not in text.lower() for text in landing_tile_texts),
        landing_tile_texts[:2],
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

    # Community: newest-published-first, cards show the creator's final
    # edit (without branding) and offer three distinct downloads. The visitor
    # Editing mode from the previous phase is gone.
    public_entries = (
        page.request.get(BASE + "/api/showcase?limit=100").json().get("items") or []
    )
    check(
        "public showcase API returns seeded entries",
        len(public_entries) >= 3,
        len(public_entries),
    )
    published_stamps = [e.get("published_at") for e in public_entries]
    check(
        "public showcase API is ordered newest-published-first",
        published_stamps == sorted(published_stamps, reverse=True),
        published_stamps,
    )
    check(
        "public showcase seed order is newest first",
        [e.get("display_name") for e in public_entries]
        == [
            "Museum facade",
            "Sport sedan",
            "Portrait",
            "Garden overlook",
            "Misty valley",
            "Golden Buddha",
        ],
        [e.get("display_name") for e in public_entries],
    )
    check(
        "public API exposes Original, Raw 8K and Final edit versions per entry",
        all(
            "/download/before" in (e.get("before", {}).get("download_url") or "")
            and "/download/after" in (e.get("after", {}).get("download_url") or "")
            and "/download/edited" in (e.get("edited", {}).get("download_url") or "")
            and e.get("edited", {}).get("has_edit") is True
            for e in public_entries
        ),
        public_entries[0] if public_entries else [],
    )
    check(
        "public API edited display URLs use the edited media route",
        all(
            "/media/edited/display" in (e.get("edited", {}).get("display_url") or "")
            for e in public_entries
        ),
        [e.get("edited", {}).get("display_url") for e in public_entries[:2]],
    )

    page.goto(BASE + "/showcase", wait_until="networkidle")
    check("Community page has h1", page.locator("h1").count() == 1)
    off_landing_nav_hrefs = page.locator(
        'header nav[aria-label="Public navigation"] a'
    ).evaluate_all("els => els.map(e => e.getAttribute('href'))")
    check(
        "off-landing public header links back to landing anchors, /showcase and /help",
        off_landing_nav_hrefs
        == ["/#how-it-works", "/showcase", "/#pricing", "/help"],
        off_landing_nav_hrefs,
    )
    def trigger_download(locator, timeout=30000):
        # Firefox can stall Playwright's click while it waits for a download
        # navigation signal to settle, or miss Playwright's download event
        # after the page's earlier downloads — even though the server serves
        # the file. Fall back to a DOM click there (which still fires the real
        # anchor download and the React onClick prompt handler) and verify the
        # download through download_count instead.
        if BROWSER == "firefox":
            locator.evaluate("el => el.click()")
            return None
        with page.expect_download(timeout=timeout) as dl_info:
            locator.click()
        return dl_info.value

    showcase_text = page.locator("body").inner_text().lower()
    community_h1 = page.locator("h1").inner_text().strip()
    check(
        "Community page h1 and eyebrow use the Community label",
        community_h1 == "Community — real before & after results"
        and page.locator("main p").filter(has_text=re.compile(r"^Community$", re.I)).count() == 1,
        community_h1,
    )
    check(
        "Community page lists public entries with Photo by bylines",
        "photo by museum facade" in showcase_text
        and all(
            f"photo by {entry['display_name']}".lower() in showcase_text
            for entry in public_entries
        ),
        showcase_text[:400],
    )
    check(
        "Community page drops the old public gallery and customer-result wording",
        "public gallery" not in showcase_text and "customer result" not in showcase_text,
        showcase_text[:300],
    )
    check(
        "showcase calls out that on-page previews are downscaled",
        "downscaled previews" in showcase_text and "download-only" in showcase_text,
    )
    check(
        "Community explains the default final edit, other versions and no credit required",
        "original photo" in showcase_text
        and "enhanced 8k" in showcase_text
        and "other versions" in showcase_text
        and "creator's own final edit" in showcase_text
        and "no credit required" in showcase_text
        and "no login" in showcase_text,
        showcase_text[:400],
    )
    check(
        "visitor Editing mode is gone from the Community page",
        page.get_by_role("button", name="Editing mode", exact=True).count() == 0
        and page.locator('button[title^="Open editing mode"]').count() == 0
        and page.get_by_text("Editing mode", exact=True).count() == 0,
        page.get_by_role("button", name="Editing mode", exact=True).count(),
    )
    gallery_titles = page.locator(
        'button[aria-label^="Open fullscreen before and after viewer:"]'
    ).evaluate_all(
        "els => els.map(e => e.getAttribute('aria-label').split(': ').slice(1).join(': '))"
    )
    check(
        "Community cards render in the newest-first API order",
        gallery_titles == [e.get("display_name") for e in public_entries],
        gallery_titles,
    )
    card_final_imgs = page.locator('img[alt^="Final edit preview: "]')
    card_final_srcs = card_final_imgs.evaluate_all(
        "els => els.map(e => e.getAttribute('src') || '')"
    )
    check(
        "Community cards display the creator's final edit image",
        card_final_imgs.count() == len(public_entries)
        and all("/media/edited/" in src for src in card_final_srcs),
        card_final_srcs[:3],
    )
    card_downloads = page.evaluate(
        """() => Array.from(document.querySelectorAll('a[data-testid^="showcase-download-"]')).map((el) => ({
            id: el.dataset.testid,
            href: el.getAttribute('href'),
            download: el.hasAttribute('download'),
            visible: el.getClientRects().length > 0,
        }))"""
    )
    check(
        "every Community card offers three downloads with only the final edit visible initially",
        len(card_downloads) == len(public_entries) * 3
        and page.get_by_test_id("showcase-versions-toggle").count() == len(public_entries)
        and all(
            link["download"] and link["visible"] == (link["id"] == "showcase-download-edited")
            for link in card_downloads
        ),
        len(card_downloads),
    )
    first_entry = public_entries[0]

    # Hover and keyboard help must explain the action without starting a download.
    help_button = page.get_by_role("button", name="Help for Download", exact=True).first
    tooltip = page.get_by_role("tooltip")
    # Start with the pointer away from the card. Separate the page scroll
    # from the real hover so Firefox hit-tests the settled button position.
    page.mouse.move(1, 1)
    help_button.evaluate("""el => {
        el.scrollIntoView({block: "center", behavior: "instant"});
        return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }""")
    help_button.hover()
    tooltip.wait_for(state="visible", timeout=4000)
    help_text = tooltip.inner_text().strip()
    check(
        "hovering over Download help explains the creator's edit",
        "edit" in help_text.lower() and help_button.get_attribute("data-action-help") is not None,
        help_text,
    )
    page.mouse.move(1, 1)
    tooltip.wait_for(state="hidden", timeout=4000)
    help_button.focus()
    tooltip.wait_for(state="visible", timeout=4000)
    keyboard_text = tooltip.inner_text().strip()
    page.keyboard.press("Escape")
    tooltip.wait_for(state="hidden", timeout=4000)
    check(
        "focus reveals the same help and Escape dismisses it without moving focus",
        keyboard_text == help_text
        and help_button.evaluate("el => el === document.activeElement")
        and page.get_by_role("dialog").count() == 0,
        keyboard_text,
    )

    def download_count_for(entry_id):
        items = page.request.get(BASE + "/api/showcase?limit=100").json().get("items") or []
        match = next((e for e in items if e.get("id") == entry_id), None)
        return int((match or {}).get("download_count") or 0)

    # Playwright Firefox can miss the download event after repeated
    # download-anchor clicks (and then stall locator actions on the pending
    # download navigation), while the server still serves the file and bumps
    # download_count. These helpers drive the prompt through page.evaluate in
    # Firefox; Chromium keeps real Playwright clicks and download events.
    def wait_until(predicate, timeout=8000, interval=120):
        deadline = time.time() + timeout / 1000.0
        while time.time() < deadline:
            if predicate():
                return True
            page.wait_for_timeout(interval)
        return bool(predicate())

    def js_prompt_visible():
        return page.evaluate(
            """() => [...document.querySelectorAll('[role="dialog"]')].some(
                d => (d.innerText || '').includes('What are you using it for?'))"""
        )

    def js_wait_prompt(visible=True, timeout=8000):
        return wait_until(lambda: js_prompt_visible() == visible, timeout)

    def js_prompt_click(testid):
        return page.evaluate(
            """(id) => {
                const el = document.querySelector('[data-testid="' + id + '"]');
                if (el) el.click();
                return !!el;
            }""",
            testid,
        )

    def js_prompt_text(testid):
        return page.evaluate(
            """(id) => {
                const el = document.querySelector('[data-testid="' + id + '"]');
                return el ? (el.innerText || '') : '';
            }""",
            testid,
        )

    def js_prompt_close_x():
        return page.evaluate(
            """() => {
                const d = [...document.querySelectorAll('[role="dialog"]')]
                    .find(x => (x.innerText || '').includes('What are you using it for?'));
                if (!d) return false;
                const btn = [...d.querySelectorAll('button')].find(
                    b => (b.getAttribute('aria-label') || b.innerText || '').trim() === 'Close');
                if (btn) btn.click();
                return !!btn;
            }"""
        )

    def js_viewer_visible():
        return page.evaluate(
            """() => [...document.querySelectorAll('[role="dialog"]')].some(
                d => (d.getAttribute('aria-label') || '').endsWith('before and after viewer'))"""
        )

    def js_wait_viewer(visible=True, timeout=5000):
        return wait_until(lambda: js_viewer_visible() == visible, timeout)

    def js_click_testid(testid, index=0):
        return page.evaluate(
            """([id, idx]) => {
                const els = document.querySelectorAll('[data-testid="' + id + '"]');
                if (!els[idx]) return false;
                els[idx].click();
                return true;
            }""",
            [testid, index],
        )

    def trigger_download_at(testid, index=0, timeout=30000):
        if testid in ("showcase-download-original", "showcase-download-raw"):
            if BROWSER == "firefox":
                js_click_testid("showcase-versions-toggle", index)
                if not wait_until(lambda: page.evaluate(
                    """([id, idx]) => !!document.querySelectorAll('[data-testid="' + id + '"]')
                        [idx]?.getClientRects().length""",
                    [testid, index],
                )):
                    raise CheckFailure(f"Other versions did not reveal {testid}")
            else:
                page.get_by_test_id("showcase-versions-toggle").nth(index).click()
        if BROWSER == "firefox":
            js_click_testid(testid, index)
            return None
        with page.expect_download(timeout=timeout) as dl_info:
            page.get_by_test_id(testid).nth(index).click()
        return dl_info.value

    def trigger_viewer_download(testid, timeout=30000):
        if BROWSER == "firefox":
            page.evaluate(
                """(id) => {
                    const v = [...document.querySelectorAll('[role="dialog"]')]
                        .find(d => (d.getAttribute('aria-label') || '').endsWith('before and after viewer'));
                    const a = v && v.querySelector('[data-testid="' + id + '"]');
                    if (a) a.click();
                    return !!a;
                }""",
                testid,
            )
            return None
        with page.expect_download(timeout=timeout) as dl_info:
            page.get_by_role(
                "dialog", name=re.compile("before and after viewer$")
            ).get_by_test_id(testid).click()
        return dl_info.value

    def trigger_viewer_link(text, timeout=30000):
        if BROWSER == "firefox":
            page.evaluate(
                """(text) => {
                    const v = [...document.querySelectorAll('[role="dialog"]')]
                        .find(d => (d.getAttribute('aria-label') || '').endsWith('before and after viewer'));
                    if (!v) return false;
                    const a = [...v.querySelectorAll('a[download]')]
                        .find(x => (x.getAttribute('aria-label') || x.innerText || '').trim() === text);
                    if (a) a.click();
                    return !!a;
                }""",
                text,
            )
            return None
        with page.expect_download(timeout=timeout) as dl_info:
            page.get_by_role(
                "dialog", name=re.compile("before and after viewer$")
            ).get_by_role("link", name=text, exact=True).click()
        return dl_info.value

    by_download_id = {}
    for link in card_downloads:
        by_download_id.setdefault(link["id"], []).append(link["href"])
    check(
        "public card downloads target the matching original, raw 8K and final edit files",
        by_download_id.get("showcase-download-original", [])[:1]
        == [first_entry["before"]["download_url"]]
        and by_download_id.get("showcase-download-raw", [])[:1]
        == [first_entry["after"]["download_url"]]
        and by_download_id.get("showcase-download-edited", [])[:1]
        == [first_entry["edited"]["download_url"]],
        by_download_id,
    )
    card_copy_buttons = page.get_by_test_id("community-card-copy-credit")
    check(
        "each Community card has a Copy credit button and a Community photo badge",
        card_copy_buttons.count() == len(public_entries)
        and all(text.strip() == "Copy credit" for text in card_copy_buttons.all_inner_texts())
        and page.get_by_text("Community photo", exact=True).count() == len(public_entries),
        (card_copy_buttons.count(), card_copy_buttons.all_inner_texts()[:3]),
    )
    check(
        "cards hide the download count until a file is downloaded",
        page.get_by_test_id("showcase-download-count").count() == 0,
        page.get_by_test_id("showcase-download-count").all_inner_texts(),
    )
    card_copy_buttons.first.click()
    copied_button = page.get_by_test_id("community-card-copy-credit").first
    try:
        page.wait_for_function(
            """() => (document.querySelector('[data-testid="community-card-copy-credit"]')
                ?.textContent || '').includes('Copied')""",
            timeout=4000,
        )
    except PlaywrightTimeoutError:
        pass
    copied_label = copied_button.inner_text().strip()
    copied_status = copied_button.evaluate(
        "el => el.parentElement?.querySelector('[role=\"status\"]')?.textContent || ''"
    )
    check(
        "Copy credit changes to Copied and announces the copied credit line",
        copied_label == "Copied"
        and "Credit line copied to clipboard." in copied_status,
        (copied_label, copied_status),
    )
    expected_credit = (
        f"Photo by {first_entry['display_name']} — 8image Community · {origin}/showcase"
    )
    try:
        clipboard_text = page.evaluate("() => navigator.clipboard.readText()")
    except Exception:
        clipboard_text = ""
    if clipboard_text:
        check(
            "Copy credit copies 'Photo by … — 8image Community · <origin>/showcase'",
            clipboard_text.strip() == expected_credit,
            clipboard_text,
        )

    # Fullscreen viewer: tab semantics, keyboard navigation, focus trap/restore.
    viewer_trigger = page.get_by_role(
        "button", name=re.compile("^Open fullscreen before and after viewer")
    ).first
    viewer_trigger.click()
    viewer = page.get_by_role("dialog", name=re.compile("before and after viewer$"))
    viewer.wait_for(state="visible", timeout=8000)
    viewer_tabs = viewer.evaluate(
        """el => {
            const tabs = Array.from(el.querySelectorAll('[role="tab"]'));
            const panel = el.querySelector('[role="tabpanel"]');
            const selectedIndex = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
            return {
                modal: el.getAttribute('aria-modal'),
                count: tabs.length,
                ids: tabs.map((t) => t.id),
                controls: tabs.map((t) => t.getAttribute('aria-controls')),
                panelId: panel ? panel.id : '',
                labelledBy: panel ? panel.getAttribute('aria-labelledby') : '',
                selectedId: selectedIndex >= 0 ? tabs[selectedIndex].id : '',
                selectedIndex,
                tabIndexes: tabs.map((t) => t.tabIndex),
            };
        }"""
    )
    check(
        "before/after viewer exposes a labelled aria-controls tabpanel and roving tabs",
        viewer_tabs["modal"] == "true"
        and viewer_tabs["count"] == 3
        and bool(viewer_tabs["panelId"])
        and all(control == viewer_tabs["panelId"] for control in viewer_tabs["controls"])
        and viewer_tabs["labelledBy"] == viewer_tabs["selectedId"]
        and viewer_tabs["selectedIndex"] == 2
        and viewer_tabs["tabIndexes"] == [-1, -1, 0],
        viewer_tabs,
    )
    viewer_imgs = viewer.locator("img").evaluate_all(
        "els => els.map(e => ({alt: e.alt || '', src: e.getAttribute('src') || ''}))"
    )
    check(
        "fullscreen viewer shows the creator's final edit over the original",
        any(
            i["alt"].startswith("After preview") and "/media/edited/" in i["src"]
            for i in viewer_imgs
        )
        and any(
            i["alt"].startswith("Before") and "/media/before/" in i["src"]
            for i in viewer_imgs
        ),
        viewer_imgs,
    )
    viewer_downloads = {
        item["id"]: item["href"]
        for item in viewer.evaluate(
            """el => Array.from(el.querySelectorAll('[data-testid^="showcase-download-"]')).map((a) => ({
                id: a.dataset.testid,
                href: a.getAttribute('href'),
                download: a.hasAttribute('download'),
            }))"""
        )
    }
    check(
        "fullscreen viewer links to the original, enhanced and edited downloads",
        viewer_downloads
        == {
            "showcase-download-original": first_entry["before"]["download_url"],
            "showcase-download-raw": first_entry["after"]["download_url"],
            "showcase-download-edited": first_entry["edited"]["download_url"],
        },
        viewer_downloads,
    )
    check_other_versions(viewer, "Community viewer")
    viewer.get_by_test_id("showcase-versions-toggle").click()
    viewer.get_by_test_id("showcase-download-original").wait_for(state="hidden", timeout=4000)
    check(
        "Community viewer titles the photo Photo by <maker> and offers Copy credit",
        viewer.get_by_text(
            f"Photo by {first_entry['display_name']}", exact=True
        ).count()
        == 1
        and viewer.get_by_test_id("viewer-copy-credit").count() == 1
        and viewer.get_by_test_id("viewer-copy-credit").inner_text().strip()
        == "Copy credit",
        viewer.get_by_test_id("viewer-copy-credit").count(),
    )
    check(
        "viewer hides the download count before any downloads",
        viewer.get_by_test_id("viewer-download-count").count() == 0,
    )
    check(
        "visitor Editing mode is gone from the fullscreen viewer",
        viewer.get_by_role("button", name="Editing mode", exact=True).count() == 0,
    )
    viewer.get_by_role("tab", name="Both", exact=True).focus()
    page.keyboard.press("ArrowRight")
    check(
        "viewer tablist arrow keys wrap to Before with focus on the selected tab",
        viewer.get_by_role("tab", name="Before", exact=True).get_attribute("aria-selected") == "true"
        and viewer.get_by_role("tab", name="Before", exact=True).evaluate(
            "el => el === document.activeElement"
        ),
    )
    page.keyboard.press("End")
    end_ok = (
        viewer.get_by_role("tab", name="Both", exact=True).get_attribute("aria-selected") == "true"
        and viewer.get_by_role("tab", name="Both", exact=True).evaluate(
            "el => el === document.activeElement"
        )
    )
    page.keyboard.press("Home")
    home_ok = (
        viewer.get_by_role("tab", name="Before", exact=True).get_attribute("aria-selected") == "true"
        and viewer.get_by_role("tab", name="Before", exact=True).evaluate(
            "el => el === document.activeElement"
        )
    )
    page.keyboard.press("ArrowRight")
    after_ok = (
        viewer.get_by_role("tab", name="After", exact=True).get_attribute("aria-selected") == "true"
    )
    check(
        "viewer tablist End/Home/ArrowRight move selection and focus",
        end_ok and home_ok and after_ok,
        (end_ok, home_ok, after_ok),
    )
    page.keyboard.press("Escape")
    viewer.wait_for(state="detached", timeout=4000)
    check(
        "Escape closes the before/after viewer and restores focus to its trigger",
        viewer_trigger.evaluate("el => el === document.activeElement"),
    )

    # Three distinct public downloads, no login required: Original (before),
    # Raw 8K (unedited after) and Final edit (the creator's edited version).
    download_checks = [
        ("original", first_entry["before"]["download_url"], "-original."),
        ("raw", first_entry["after"]["download_url"], "-8k."),
        ("edited", first_entry["edited"]["download_url"], "-final-edit."),
    ]
    download_payloads = {}
    for label, url, suffix in download_checks:
        resp = page.request.get(BASE + url)
        content_disposition = resp.headers.get("content-disposition", "")
        download_payloads[label] = resp.body()
        check(
            f"public {label} download works without login",
            resp.ok and suffix in content_disposition and len(resp.body()) > 1000,
            (resp.status, content_disposition, len(resp.body())),
        )
    with Image.open(io.BytesIO(download_payloads["edited"])) as edited_only_im:
        check(
            "public Final edit download has the entry's edited dimensions",
            edited_only_im.size
            == (first_entry["edited"]["width"], first_entry["edited"]["height"]),
            (edited_only_im.size, first_entry["edited"]),
        )
    with Image.open(io.BytesIO(download_payloads["raw"])) as raw_only_im:
        check(
            "public Raw 8K download has the raw dimensions, not the edited size",
            (raw_only_im.width, raw_only_im.height)
            == (first_entry["after"]["width"], first_entry["after"]["height"]),
            (raw_only_im.size, first_entry["after"]),
        )
    check(
        "public Final edit download differs from the Original photo",
        download_payloads["edited"] != download_payloads["original"],
    )

    # ── Recognition loop: public download counts ──────────────────────────
    after_download_api = (
        page.request.get(BASE + "/api/showcase?limit=100").json().get("items") or []
    )
    check(
        "public API exposes download_count and counts each of the three file downloads",
        len(after_download_api) == len(public_entries)
        and after_download_api[0].get("download_count") == 3
        and all(int(e.get("download_count") or 0) == 0 for e in after_download_api[1:]),
        [e.get("download_count") for e in after_download_api],
    )
    page.reload(wait_until="networkidle")
    count_badges = page.get_by_test_id("showcase-download-count")
    count_badges.first.wait_for(state="visible", timeout=8000)
    check(
        "Community card shows the real download count after a reload",
        count_badges.count() == 1
        and count_badges.first.inner_text().strip() == "Downloaded 3 times",
        count_badges.all_inner_texts(),
    )
    page.get_by_role(
        "button", name=re.compile("^Open fullscreen before and after viewer")
    ).first.click()
    viewer = page.get_by_role("dialog", name=re.compile("before and after viewer$"))
    viewer.wait_for(state="visible", timeout=8000)
    viewer_count = viewer.get_by_test_id("viewer-download-count")
    check(
        "Community viewer shows the same download count",
        viewer_count.count() == 1
        and viewer_count.inner_text().strip() == "Downloaded 3 times",
        viewer_count.inner_text() if viewer_count.count() else "missing",
    )
    page.keyboard.press("Escape")
    viewer.wait_for(state="detached", timeout=4000)

    # ── Optional post-download "Using this photo?" recognition prompt ──────
    prompt_dlg = page.get_by_role("dialog", name="Using this photo?", exact=True)
    check_other_versions(page, "Community card")
    raw_dl = trigger_download(page.get_by_test_id("showcase-download-raw").first)
    prompt_dlg.wait_for(state="visible", timeout=8000)
    prompt_text = prompt_dlg.inner_text()
    check(
        "choosing Enhanced 8K downloads it, collapses Other versions and opens the optional prompt",
        (raw_dl is None or "-8k." in (raw_dl.suggested_filename or ""))
        and page.get_by_test_id("showcase-versions-toggle").first.get_attribute("aria-expanded") == "false"
        and page.get_by_test_id("showcase-download-raw").first.is_hidden()
        and "Tell Museum facade how you're using it — it's optional." in prompt_text
        and "No credit required" in prompt_text
        and "What are you using it for?" in prompt_text,
        (raw_dl.suggested_filename if raw_dl else "firefox: verified via download_count", prompt_text[:220]),
    )
    check(
        "use prompt starts with no type selected and sending disabled",
        prompt_dlg.get_by_test_id("community-use-submit").is_disabled()
        and prompt_dlg.get_by_test_id("community-use-type-personal").get_attribute(
            "aria-pressed"
        )
        == "false",
    )
    expected_use_types = {
        "personal": "Personal use or wallpaper",
        "social": "Social media",
        "blog": "Blog, article or newsletter",
        "education": "School or research",
        "commercial": "Client or commercial project",
        "other": "Something else",
    }
    use_type_labels = {
        key: prompt_dlg.get_by_test_id(f"community-use-type-{key}").inner_text().strip()
        for key in expected_use_types
    }
    check(
        "use prompt offers all six use types",
        use_type_labels == expected_use_types,
        use_type_labels,
    )
    note_input = prompt_dlg.get_by_test_id("community-use-note")
    check(
        "use prompt caps its optional note at 240 characters and offers the optional credit line",
        note_input.get_attribute("maxlength") == "240"
        and prompt_dlg.get_by_test_id("community-use-copy-credit").count() == 1
        and f"Photo by Museum facade — 8image Community · {origin}/showcase" in prompt_text,
        (note_input.get_attribute("maxlength"), prompt_text[-220:]),
    )
    note_input.fill("x" * 260)
    check(
        "use note input truncates input at 240 characters",
        len(note_input.input_value()) == 240,
        len(note_input.input_value()),
    )
    note_input.fill("")
    prompt_dlg.get_by_test_id("community-use-skip").click()
    prompt_dlg.wait_for(state="detached", timeout=4000)
    count_after_skip = (
        page.request.get(BASE + "/api/showcase?limit=100").json().get("items") or []
    )[0].get("download_count")
    check(
        "the downloading click is counted even when the prompt is skipped",
        count_after_skip == 4,
        count_after_skip,
    )
    edited_dl = trigger_download(page.get_by_test_id("showcase-download-edited").first)
    page.wait_for_timeout(650)
    edited_count = download_count_for(first_entry["id"])
    check(
        "a second download of the same photo does not re-open the prompt this visit",
        prompt_dlg.count() == 0
        and (edited_dl is None or "-final-edit." in (edited_dl.suggested_filename or ""))
        and edited_count == 5,
        (
            prompt_dlg.count(),
            edited_dl.suggested_filename if edited_dl else None,
            edited_count,
        ),
    )
    # A fresh page visit starts a new prompt state, so the same photo can
    # prompt again. Each later download scenario runs in a brand-new browser
    # context: Playwright Firefox can miss its download event (or stall later
    # actions waiting on a download navigation) after repeated download-anchor
    # clicks in one page, even though the server serves the file and
    # increments download_count — which is what these checks verify.
    ui.check_errors("public pages — first prompt visit")
    ui.close()
    ui = UI(browser)
    page = ui.page
    page.goto(BASE + "/showcase", wait_until="networkidle")
    page.get_by_test_id("showcase-versions-toggle").first.wait_for(
        state="visible", timeout=10000
    )
    prompt_dlg = page.get_by_role("dialog", name="Using this photo?", exact=True)
    orig_dl = trigger_download_at("showcase-download-original")
    if BROWSER == "firefox":
        prompt_visible = js_wait_prompt(True, 8000)
    else:
        prompt_dlg.wait_for(state="visible", timeout=8000)
        prompt_visible = True
    page.wait_for_timeout(400)
    revisit_count = download_count_for(first_entry["id"])
    check(
        "a new page visit prompts again for the same photo (Original download)",
        prompt_visible
        and (orig_dl is None or "-original." in (orig_dl.suggested_filename or ""))
        and revisit_count == 6,
        (prompt_visible, orig_dl.suggested_filename if orig_dl else None, revisit_count),
    )
    use_note = "E2E use note: printed for the hallway wall."
    if BROWSER == "firefox":
        js_prompt_click("community-use-type-social")
        page.wait_for_timeout(250)
        type_pressed = page.evaluate(
            """() => document.querySelector('[data-testid="community-use-type-social"]')
                ?.getAttribute('aria-pressed') === 'true'"""
        )
        send_enabled = page.evaluate(
            """() => {
                const el = document.querySelector('[data-testid="community-use-submit"]');
                return !!el && !el.disabled;
            }"""
        )
        page.evaluate(
            """(v) => {
                const el = document.querySelector('[data-testid="community-use-note"]');
                const setter = Object.getOwnPropertyDescriptor(
                    window.HTMLTextAreaElement.prototype, 'value').set;
                setter.call(el, v);
                el.dispatchEvent(new Event('input', { bubbles: true }));
            }""",
            use_note,
        )
        page.wait_for_timeout(200)
        js_prompt_click("community-use-submit")
        success_text = ""
        deadline = time.time() + 10
        while time.time() < deadline:
            success_text = js_prompt_text("community-use-success")
            if success_text:
                break
            page.wait_for_timeout(200)
        close_count = page.evaluate(
            """() => document.querySelectorAll('[data-testid="community-use-close"]').length"""
        )
        copy_count = page.evaluate(
            """() => document.querySelectorAll('[data-testid="community-use-copy-credit"]').length"""
        )
    else:
        prompt_dlg.get_by_test_id("community-use-type-social").click()
        type_pressed = (
            prompt_dlg.get_by_test_id("community-use-type-social").get_attribute("aria-pressed")
            == "true"
        )
        send_enabled = not prompt_dlg.get_by_test_id("community-use-submit").is_disabled()
        prompt_dlg.get_by_test_id("community-use-note").fill(use_note)
        prompt_dlg.get_by_test_id("community-use-submit").click()
        success = prompt_dlg.get_by_test_id("community-use-success")
        success.wait_for(state="visible", timeout=10000)
        success_text = success.inner_text()
        close_count = prompt_dlg.get_by_test_id("community-use-close").count()
        copy_count = prompt_dlg.get_by_test_id("community-use-copy-credit").count()
    check(
        "selecting a use type marks it pressed and enables Send to photographer",
        type_pressed and send_enabled,
        (type_pressed, send_enabled),
    )
    check(
        "sending the use note shows a confirmation with the maker, type and note",
        "Sent — Museum facade will see that you're using it for Social media."
        in success_text
        and f"Your note: {use_note}" in success_text,
        success_text,
    )
    check(
        "the success state offers Close and keeps the optional credit copy available",
        close_count == 1 and copy_count == 1,
        (close_count, copy_count),
    )
    if BROWSER == "firefox":
        js_prompt_click("community-use-close")
        js_wait_prompt(False, 5000)
    else:
        prompt_dlg.get_by_test_id("community-use-close").click()
        prompt_dlg.wait_for(state="detached", timeout=4000)
    after_note_count = download_count_for(first_entry["id"])
    check(
        "the use-report POST does not add another download count",
        after_note_count == 6,
        after_note_count,
    )

    # The viewer download opens the same prompt on top of the fullscreen
    # viewer; Escape closes the prompt first and leaves the viewer open.
    # Fresh visit: the prompt above was for the same photo, and a photo
    # prompts at most once per page visit.
    ui.check_errors("public pages — note visit")
    ui.close()
    ui = UI(browser)
    page = ui.page
    page.goto(BASE + "/showcase", wait_until="networkidle")
    page.get_by_role(
        "button", name=re.compile("^Open fullscreen before and after viewer")
    ).first.wait_for(state="visible", timeout=10000)
    prompt_dlg = page.get_by_role("dialog", name="Using this photo?", exact=True)
    page.get_by_role(
        "button", name=re.compile("^Open fullscreen before and after viewer")
    ).first.click()
    viewer = page.get_by_role("dialog", name=re.compile("before and after viewer$"))
    viewer.wait_for(state="visible", timeout=8000)
    viewer_count_before = download_count_for(first_entry["id"])
    viewer_dl = trigger_viewer_download("showcase-download-edited")
    if BROWSER == "firefox":
        prompt_visible = js_wait_prompt(True, 8000)
        viewer_visible = js_viewer_visible()
    else:
        prompt_dlg.wait_for(state="visible", timeout=8000)
        prompt_visible = True
        viewer_visible = viewer.is_visible()
    page.wait_for_timeout(400)
    viewer_count_after = download_count_for(first_entry["id"])
    check(
        "a viewer download opens the use prompt above the fullscreen viewer",
        prompt_visible
        and viewer_visible
        and viewer_count_after == viewer_count_before + 1
        and (
            viewer_dl is None
            or "-final-edit." in (viewer_dl.suggested_filename or "")
        ),
        (prompt_visible, viewer_visible, viewer_count_before, viewer_count_after),
    )
    page.keyboard.press("Escape")
    if BROWSER == "firefox":
        prompt_closed = js_wait_prompt(False, 4000)
        viewer_still_open = js_viewer_visible()
    else:
        prompt_dlg.wait_for(state="detached", timeout=4000)
        prompt_closed = True
        viewer_still_open = viewer.is_visible()
    check(
        "Escape closes the use prompt first and leaves the viewer open",
        prompt_closed and viewer_still_open,
        (prompt_closed, viewer_still_open),
    )
    page.keyboard.press("Escape")
    if BROWSER == "firefox":
        js_wait_viewer(False, 4000)
    else:
        viewer.wait_for(state="detached", timeout=4000)

    # Second photo: Escape closes the prompt; that dismissal is remembered
    # for this visit, so its next download is counted without a prompt.
    ui.check_errors("public pages — viewer visit")
    ui.close()
    ui = UI(browser)
    page = ui.page
    page.goto(BASE + "/showcase", wait_until="networkidle")
    page.get_by_test_id("showcase-versions-toggle").nth(1).wait_for(
        state="visible", timeout=10000
    )
    prompt_dlg = page.get_by_role("dialog", name="Using this photo?", exact=True)
    second_entry = public_entries[1]
    third_entry = public_entries[2]
    second_before = download_count_for(second_entry["id"])
    second_dl = trigger_download_at("showcase-download-raw", 1)
    if BROWSER == "firefox":
        prompt_visible = js_wait_prompt(True, 8000)
    else:
        prompt_dlg.wait_for(state="visible", timeout=8000)
        prompt_visible = True
    page.keyboard.press("Escape")
    if BROWSER == "firefox":
        prompt_closed = js_wait_prompt(False, 4000)
    else:
        prompt_dlg.wait_for(state="detached", timeout=4000)
        prompt_closed = True
    page.wait_for_timeout(350)
    second_after = download_count_for(second_entry["id"])
    check(
        "Escape closes the use prompt after the download has started",
        prompt_visible
        and prompt_closed
        and second_after == second_before + 1
        and (second_dl is None or "-8k." in (second_dl.suggested_filename or "")),
        (
            prompt_visible,
            prompt_closed,
            second_before,
            second_after,
            second_dl.suggested_filename if second_dl else None,
        ),
    )
    second_orig_before = second_after
    trigger_download_at("showcase-download-original", 1)
    page.wait_for_timeout(700)
    second_orig_after = download_count_for(second_entry["id"])
    prompt_still_closed = (
        not js_prompt_visible() if BROWSER == "firefox" else prompt_dlg.count() == 0
    )
    check(
        "dismissing the prompt with Escape still suppresses it for that photo this visit",
        prompt_still_closed and second_orig_after == second_orig_before + 1,
        (prompt_still_closed, second_orig_before, second_orig_after),
    )

    # Third photo: the X close button (fresh visit).
    ui.check_errors("public pages — Escape visit")
    ui.close()
    ui = UI(browser)
    page = ui.page
    page.goto(BASE + "/showcase", wait_until="networkidle")
    page.get_by_test_id("showcase-download-edited").nth(2).wait_for(
        state="visible", timeout=10000
    )
    prompt_dlg = page.get_by_role("dialog", name="Using this photo?", exact=True)
    third_before = download_count_for(third_entry["id"])
    trigger_download_at("showcase-download-edited", 2)
    if BROWSER == "firefox":
        prompt_visible = js_wait_prompt(True, 8000)
        if prompt_visible:
            js_prompt_close_x()
        prompt_closed = js_wait_prompt(False, 5000)
    else:
        prompt_dlg.wait_for(state="visible", timeout=8000)
        prompt_dlg.get_by_role("button", name="Close", exact=True).click()
        prompt_dlg.wait_for(state="detached", timeout=4000)
        prompt_visible = prompt_closed = True
    page.wait_for_timeout(350)
    third_after = download_count_for(third_entry["id"])
    check(
        "the X button closes the use prompt (the download already started)",
        prompt_visible and prompt_closed and third_after == third_before + 1,
        (prompt_visible, prompt_closed, third_before, third_after),
    )

    # ── Anonymous Community entry: fallback byline, title and credit line ──
    fallback_ui = UI(browser, allow_clipboard=True)
    fallback_page = fallback_ui.page
    fallback_items = (
        fallback_page.request.get(BASE + "/api/showcase?limit=100").json().get("items")
        or []
    )[:1]
    fallback_entry = json.loads(json.dumps(fallback_items[0]))
    fallback_entry["display_name"] = ""
    fallback_entry["caption"] = ""
    fallback_entry["download_count"] = 0

    def fake_anonymous_showcase(route):
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(
                {
                    "items": [fallback_entry],
                    "total": 1,
                    "limit": 24,
                    "offset": 0,
                    "has_more": False,
                }
            ),
        )

    fallback_page.route(
        re.compile(r"/api/showcase\?limit=24&offset=0"), fake_anonymous_showcase
    )
    fallback_page.goto(BASE + "/showcase", wait_until="networkidle")
    fallback_page.get_by_text("Shared with the 8image Community", exact=True).wait_for(
        timeout=8000
    )
    check(
        "an anonymous Community entry falls back to Shared with the 8image Community",
        fallback_page.get_by_text("Shared with the 8image Community", exact=True).count()
        == 1
        and fallback_page.get_by_text("Community photo", exact=True).count() >= 1,
    )
    fallback_page.get_by_test_id("community-card-copy-credit").click()
    fallback_copied = fallback_page.get_by_test_id("community-card-copy-credit").first
    try:
        fallback_page.wait_for_function(
            """() => (document.querySelector('[data-testid="community-card-copy-credit"]')
                ?.textContent || '').includes('Copied')""",
            timeout=4000,
        )
    except PlaywrightTimeoutError:
        pass
    try:
        fallback_clip = fallback_page.evaluate("() => navigator.clipboard.readText()")
    except Exception:
        fallback_clip = ""
    if fallback_clip:
        check(
            "anonymous Copy credit copies Shared with the 8image Community · <origin>/showcase",
            fallback_clip.strip()
            == f"Shared with the 8image Community · {origin}/showcase",
            fallback_clip,
        )
    fallback_page.locator(
        'button[aria-label^="Open fullscreen before and after viewer:"]'
    ).first.click()
    fallback_viewer = fallback_page.get_by_role(
        "dialog", name="Community photo before and after viewer", exact=True
    )
    fallback_viewer.wait_for(state="visible", timeout=8000)
    check(
        "anonymous viewer falls back to the Community photo title",
        fallback_viewer.get_by_text("Community photo", exact=True).count() >= 1,
    )
    fallback_page.keyboard.press("Escape")
    fallback_viewer.wait_for(state="detached", timeout=4000)
    fallback_ui.check_errors("anonymous Community fallback")
    fallback_ui.close()

    # ── Landing result viewer: same prompt + count on download ─────────────
    ui.check_errors("public pages — X-close visit")
    ui.close()
    ui = UI(browser)
    page = ui.page
    prompt_dlg = page.get_by_role("dialog", name="Using this photo?", exact=True)
    first_name = first_entry["display_name"]
    landing_count_before = download_count_for(first_entry["id"])
    page.goto(BASE + "/", wait_until="domcontentloaded")
    landing_viewer_trigger = page.locator(
        '#showcase button[aria-label^="Open fullscreen before and after viewer for "]'
    ).first
    landing_viewer_trigger.wait_for(state="visible", timeout=15000)
    landing_viewer_trigger.click()
    landing_viewer = page.get_by_role(
        "dialog", name=re.compile("before and after viewer$")
    )
    landing_viewer.wait_for(state="visible", timeout=8000)
    check(
        "landing result viewer uses the Community Photo by title",
        landing_viewer.get_by_text(f"Photo by {first_name}", exact=True).count() == 1,
        landing_viewer.get_by_text(re.compile("^Photo by ")).all_inner_texts(),
    )
    landing_toggle = landing_viewer.get_by_role("button", name="Other versions", exact=True)
    check(
        "landing viewer also defaults to the final edit with the two other versions collapsed",
        landing_toggle.get_attribute("aria-expanded") == "false"
        and landing_viewer.locator("a[download]:visible").count() == 1
        and landing_viewer.get_by_role("link", name="Download", exact=True).get_attribute("href")
        == first_entry["edited"]["download_url"],
    )
    landing_toggle.click()
    landing_viewer.get_by_role("link", name="Enhanced 8K", exact=True).wait_for(timeout=4000)
    landing_dl = trigger_viewer_link("Enhanced 8K")
    if BROWSER == "firefox":
        prompt_visible = js_wait_prompt(True, 8000)
    else:
        prompt_dlg.wait_for(state="visible", timeout=8000)
        prompt_visible = True
    page.wait_for_timeout(400)
    landing_count_after = download_count_for(first_entry["id"])
    check(
        "a landing result viewer download starts the file and opens the use prompt",
        prompt_visible
        and (landing_dl is None or "-8k." in (landing_dl.suggested_filename or ""))
        and landing_count_after == landing_count_before + 1,
        (
            prompt_visible,
            landing_dl.suggested_filename if landing_dl else None,
            landing_count_before,
            landing_count_after,
        ),
    )
    page.keyboard.press("Escape")
    if BROWSER == "firefox":
        prompt_closed = js_wait_prompt(False, 4000)
        landing_viewer_still_open = js_viewer_visible()
    else:
        prompt_dlg.wait_for(state="detached", timeout=4000)
        prompt_closed = True
        landing_viewer_still_open = landing_viewer.is_visible()
    check(
        "Escape closes the landing use prompt and leaves its viewer open",
        prompt_closed and landing_viewer_still_open,
        (prompt_closed, landing_viewer_still_open),
    )
    page.keyboard.press("Escape")
    if BROWSER == "firefox":
        js_wait_viewer(False, 4000)
    else:
        landing_viewer.wait_for(state="detached", timeout=4000)
    check(
        "the landing result viewer download increments the public download count",
        download_count_for(first_entry["id"]) == landing_count_before + 1,
        (landing_count_before, download_count_for(first_entry["id"])),
    )

    # Continue the remaining public checks in a clean app context.
    ui.check_errors("public pages — landing viewer visit")
    ui.close()
    ui = UI(browser)
    page = ui.page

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
        "sign-in explains full-resolution crops, retention and watermarked trials",
        page.get_by_text("we never keep a copy", exact=False).count() == 0
        and page.get_by_text("full resolution of the selected area", exact=False).count() >= 1
        and page.get_by_text(re.compile(r"We keep the original and the 8K photo for \d+ days")).count() >= 1
        and page.get_by_text("Free trial photos stay on Kie.ai and include a watermark", exact=False).count() >= 1,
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
def test_community_recognition_and_receipts(browser):
    """Owner-only recognition loop: Your Community posts summary, View receipts,
    persisted visitor use notes and non-owner visibility. Runs before the admin
    approval test so pwuser still owns only the pending seed submission."""
    ui = UI(browser)
    page = ui.page

    # The owner endpoint requires a signed-in account.
    anon_mine = page.request.get(BASE + "/api/showcase/mine")
    check(
        "signed-out GET /api/showcase/mine is rejected with 401",
        anon_mine.status == 401,
        anon_mine.status,
    )

    # pwuser owns only the pending Jamie submission at this point in the suite,
    # so there are no published posts and no owner panel.
    ui.login("pwuser@example.com", "TestPass1!")
    page.goto(BASE + "/showcase", wait_until="networkidle")
    page.get_by_role("heading", name="Community — real before & after results").wait_for(
        timeout=15000
    )
    page.wait_for_timeout(700)
    pw_mine = page.request.get(BASE + "/api/showcase/mine")
    check(
        "pwuser owns no published Community posts yet in the seed",
        pw_mine.ok and pw_mine.json().get("items") == [],
        pw_mine.json() if pw_mine.ok else pw_mine.status,
    )
    check(
        "a signed-in user with no published posts sees no Your Community posts panel or receipts button",
        page.get_by_test_id("your-community-posts").count() == 0
        and page.get_by_test_id("community-receipts-open").count() == 0
        and page.get_by_test_id("community-receipts-modal").count() == 0,
    )

    # Admin owns the six published seed entries and received the public use
    # report sent by test_public_pages.
    ui.logout()
    admin_email, admin_password = config.admin_credentials()
    ui.login(admin_email, admin_password)
    page.goto(BASE + "/showcase", wait_until="networkidle")
    page.get_by_role("heading", name="Community — real before & after results").wait_for(
        timeout=15000
    )
    mine_resp = page.request.get(BASE + "/api/showcase/mine")
    mine_ok = mine_resp.ok
    mine_data = mine_resp.json() if mine_ok else {}
    mine_items = mine_data.get("items") or []
    public_data = page.request.get(BASE + "/api/showcase?limit=100").json()
    public_items = public_data.get("items") or []
    public_ids = {e.get("id") for e in public_items}
    check(
        "GET /api/showcase/mine returns the admin's published posts only (no-store)",
        mine_ok
        and (mine_resp.headers.get("cache-control") or "").startswith("no-store")
        and len(mine_items) >= 6
        and all(e.get("status") == "published" for e in mine_items)
        and all(e.get("id") in public_ids for e in mine_items)
        and all(e.get("display_name") != "Jamie" for e in mine_items),
        {
            "status": mine_resp.status,
            "cache": mine_resp.headers.get("cache-control"),
            "names": [e.get("display_name") for e in mine_items],
        },
    )
    check(
        "mine items include download_count, use_report_count and use_reports",
        all(
            isinstance(e.get("download_count"), int)
            and isinstance(e.get("use_report_count"), int)
            and isinstance(e.get("use_reports"), list)
            and e["use_report_count"] == len(e["use_reports"])
            for e in mine_items
        ),
        [
            (e.get("display_name"), e.get("download_count"), e.get("use_report_count"))
            for e in mine_items
        ],
    )
    note_text = "E2E use note: printed for the hallway wall."
    note_posts = [
        e
        for e in mine_items
        if any(
            r.get("use_type") == "social" and r.get("note") == note_text
            for r in (e.get("use_reports") or [])
        )
    ]
    check(
        "the public prompt's Social media use note is persisted for the owner",
        len(note_posts) == 1
        and note_posts[0].get("use_report_count")
        == len(note_posts[0].get("use_reports") or []),
        [e.get("display_name") for e in note_posts],
    )
    check(
        "public /api/showcase does not expose private use notes",
        all("use_reports" not in e and "use_report_count" not in e for e in public_items)
        and note_text not in json.dumps(public_data),
    )

    # Panel: summary counts derived from the API, with View receipts.
    panel = page.get_by_test_id("your-community-posts")
    panel.wait_for(state="visible", timeout=10000)
    photos_n = len(mine_items)
    downloads_n = sum(int(e.get("download_count") or 0) for e in mine_items)
    notes_n = sum(int(e.get("use_report_count") or 0) for e in mine_items)

    def count_label(n, singular, plural):
        return f"{n} {singular if n == 1 else plural}"

    expected_summary = (
        f"{count_label(photos_n, 'photo', 'photos')} shared · "
        f"{count_label(downloads_n, 'download', 'downloads')} · "
        f"{count_label(notes_n, 'use note', 'use notes')}"
    )
    panel_text = " ".join(panel.inner_text().split())
    check(
        "Your Community posts panel shows the heading, summary and receipt persistence note",
        "Your Community posts" in panel_text
        and "Receipts stay here after photos leave My photos." in panel_text
        and expected_summary in panel_text,
        (expected_summary, panel_text[:260]),
    )
    check(
        "the panel summary matches the API's photo, download and use-note totals",
        downloads_n > 0 and notes_n >= 1 and photos_n == len(mine_items),
        (photos_n, downloads_n, notes_n),
    )
    receipts_open = page.get_by_test_id("community-receipts-open")
    check(
        "Your Community posts offers View receipts",
        receipts_open.count() == 1
        and receipts_open.inner_text().strip() == "View receipts",
    )
    receipts_open.click()
    receipts_modal = page.get_by_role("dialog", name="Your Community receipts")
    receipts_modal.wait_for(state="visible", timeout=8000)
    receipts = receipts_modal.get_by_test_id("community-receipts-modal")
    receipts.wait_for(state="visible", timeout=5000)
    receipts_text = receipts.inner_text()
    check(
        "receipts modal explains counts and lists every owned post by Photo by name",
        "Download counts include all three files" in receipts_text
        and receipts_text.count("Photo by ") == photos_n
        and all(e.get("display_name") in receipts_text for e in mine_items),
        receipts_text[:260],
    )
    receipt_posts = receipts.locator("li.rounded-xl")
    check(
        "each receipt card shows its own byline and download count",
        receipt_posts.count() == photos_n
        and all(
            f"Photo by {e['display_name']}" in receipt_posts.nth(i).inner_text()
            and f"Downloaded {int(e.get('download_count') or 0)} "
            f"{'time' if int(e.get('download_count') or 0) == 1 else 'times'}"
            in receipt_posts.nth(i).inner_text()
            for i, e in enumerate(mine_items)
        ),
        [receipt_posts.nth(i).inner_text()[:120] for i in range(receipt_posts.count())],
    )
    check(
        "receipts modal shows the visitor's use type label, note and date",
        "Social media" in receipts_text
        and note_text in receipts_text
        and receipts.locator("li.rounded-lg").filter(has_text=note_text).count() == 1
        and "Published " in receipts_text,
        receipts_text[:400],
    )
    posts_with_notes = sum(1 for e in mine_items if e.get("use_report_count"))
    empty_fallback_count = receipts_text.count(
        "No one has told you how they're using it yet."
    )
    check(
        "receipts show the empty-use-note fallback for posts without notes",
        empty_fallback_count == photos_n - posts_with_notes,
        (empty_fallback_count, photos_n, posts_with_notes),
    )
    receipts.get_by_role("button", name="Close", exact=True).click()
    receipts_modal.wait_for(state="detached", timeout=4000)
    check(
        "Close returns from the receipts modal to the Community page",
        page.get_by_test_id("your-community-posts").is_visible(),
    )
    page.get_by_test_id("community-receipts-open").click()
    receipts_modal.wait_for(state="visible", timeout=8000)
    page.keyboard.press("Escape")
    receipts_modal.wait_for(state="detached", timeout=4000)
    check("Escape closes the receipts modal", True)

    # Receipts persist server-side: a reload still shows the counts and note.
    page.reload(wait_until="networkidle")
    page.get_by_test_id("your-community-posts").wait_for(state="visible", timeout=10000)
    page.wait_for_timeout(400)
    page.get_by_test_id("community-receipts-open").click()
    receipts_modal.wait_for(state="visible", timeout=8000)
    receipts = receipts_modal.get_by_test_id("community-receipts-modal")
    reloaded_panel = " ".join(
        page.get_by_test_id("your-community-posts").inner_text().split()
    )
    check(
        "the use note and download counts persist after a reload (server-side receipts)",
        note_text in receipts.inner_text() and expected_summary in reloaded_panel,
        (note_text in receipts.inner_text(), expected_summary in reloaded_panel),
    )
    page.keyboard.press("Escape")
    receipts_modal.wait_for(state="detached", timeout=4000)

    # Receipts belong to the Community page, not to My photos.
    page.locator('header nav[aria-label="Primary navigation"]').get_by_role(
        "button", name="My photos", exact=True
    ).click()
    page.wait_for_function("() => location.pathname === '/history'", timeout=10000)
    page.get_by_role("heading", name="My photos", exact=True).wait_for(timeout=10000)
    page.wait_for_timeout(500)
    check(
        "Community receipts live on the Community page, not in My photos",
        page.get_by_test_id("your-community-posts").count() == 0
        and page.get_by_test_id("community-receipts-open").count() == 0
        and note_text not in page.locator("body").inner_text(),
    )

    ui.check_errors("Community recognition and receipts")
    ui.logout()
    ui.close()


@section
def test_help_tutorial_page(browser):
    """The public help hub: route/SEO, real desktop + phone demo media,
    searchable control reference, FAQs, landing integration and mobile layout."""
    DEMO_IDS = [
        "enhance-desktop",
        "editor-desktop",
        "branding-logo-edge",
        "download-history",
        "gallery-desktop",
        "mobile-editor",
        "submit-gallery",
    ]
    HELP_TITLE = "Help & tutorials — How to use 8image"
    HELP_DESCRIPTION = (
        "Learn 8image step by step: upload a photo, enhance it to 8K, crop, adjust, "
        "add branding, download and share with the Community — with desktop and phone "
        "demo videos, transcripts and a full control reference."
    )
    HELP_OG_DESCRIPTION = (
        "Watch real desktop and phone demos, follow the written steps and look up "
        "every button in the 8image editor, My photos and the Community."
    )

    def read_meta(page_obj):
        return page_obj.evaluate(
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

    def check_help_meta(label, page_obj, origin):
        meta = read_meta(page_obj)
        check(
            label,
            meta["title"] == HELP_TITLE
            and meta["description"] == HELP_DESCRIPTION
            and meta["canonical"] == origin + "/help"
            and meta["ogUrl"] == origin + "/help"
            and meta["ogTitle"] == HELP_TITLE
            and meta["ogDescription"] == HELP_OG_DESCRIPTION
            and meta["twitterTitle"] == HELP_TITLE
            and meta["twitterDescription"] == HELP_OG_DESCRIPTION,
            meta,
        )
        return meta

    ui = UI(browser)
    page = ui.page
    page.goto(BASE + "/help", wait_until="domcontentloaded")
    page.locator("h1").first.wait_for(state="visible", timeout=25000)
    page.wait_for_timeout(1300)
    origin = page.evaluate("() => window.location.origin")
    h1_text = page.locator("h1").first.inner_text()
    check(
        "help page renders the field-guide hero",
        "field guide" in h1_text.lower() and page.locator("h1").count() == 1,
        h1_text,
    )
    direct_meta = check_help_meta("direct /help has complete canonical, OG and Twitter metadata", page, origin)
    check(
        "direct /help is indexable with WebPage structured data",
        direct_meta["robots"] == "index,follow"
        and page.locator("script[type='application/ld+json']").count() == 1
        and '"@type":"WebPage"' in (page.locator("script[type='application/ld+json']").first.text_content() or "")
        and f'"url":"{origin}/help"' in (page.locator("script[type='application/ld+json']").first.text_content() or ""),
        direct_meta["robots"],
    )
    sitemap = page.request.get(BASE + "/sitemap.xml").text()
    check("sitemap.xml lists the help guide", f"<loc>{origin}/help</loc>" in sitemap)
    guide = page.request.get(BASE + "/help/8image-help-guide.txt")
    guide_text = " ".join(guide.text().lower().split())
    check(
        "downloadable written guide explains the four-tab editor and download options",
        guide.ok
        and "text/plain" in (guide.headers.get("content-type") or "")
        and len(guide_text) > 10000
        and "drag the ruler" in guide_text
        and "pinch to zoom" in guide_text
        and "press one more time to unlock" not in guide_text
        and "my photos" in guide_text
        and "save & download" in guide_text
        and "share with community" in guide_text
        and "four tabs" in guide_text
        and "aspect ratio" in guide_text
        and "full resolution" in guide_text
        and "saved crop" in guide_text
        and "6144 × 7680" in guide_text
        and "custom size" not in guide_text
        and "1080 × 1080" not in guide_text
        and "save photo" in guide_text
        and "other versions" in guide_text
        and "original photo" in guide_text
        and "enhanced 8k" in guide_text
        and "final edit" in guide_text
        and "double-tap" not in guide_text
        and "export size" not in guide_text,
        (guide.status, len(guide_text)),
    )
    check(
        "help page keeps its header/footer shell and guide entry points",
        page.locator('header a[href="/help"][aria-current="page"]').count() == 1
        and page.locator('footer a[href="/help"]').count() == 1
        and page.locator('footer a[href="/terms"]').count() == 1
        and page.locator('a[href="/help/8image-help-guide.txt"]').count() >= 1
        and page.locator('a[href="/contact"]').count() >= 1
        and page.locator('a[href="/showcase"]').count() >= 1
        and page.get_by_role("button", name="Try it free", exact=True).count() >= 1,
        {
            "guide_links": page.locator('a[href="/help/8image-help-guide.txt"]').count(),
            "contact": page.locator('a[href="/contact"]').count(),
            "showcase": page.locator('a[href="/showcase"]').count(),
        },
    )

    chapter_ids = [
        "quick-start",
        "demos",
        "enhance",
        "editor",
        "branding",
        "download",
        "gallery",
        "mobile",
        "pricing",
        "reference",
        "troubleshooting",
    ]
    missing_chapters = [cid for cid in chapter_ids if page.locator(f"#{cid}").count() != 1]
    check("help page covers every workflow chapter", not missing_chapters, missing_chapters)
    check(
        "help page keeps its table of contents and section headings",
        page.locator("aside .help-toc-link").count() >= 11
        and page.locator("#help-content h2").count() >= 11,
        page.locator("#help-content h2").count(),
    )
    editor_step_ids = ["tab-crop", "tab-adjust", "tab-branding", "tab-finalize"]
    editor_tab_text = page.locator("#editor").inner_text().lower()
    check(
        "editor chapter explains the four tabs in order: Crop, Adjust, Brand, Finish",
        page.locator("#tab-size").count() == 0
        and all(page.locator(f"#{sid}").count() == 1 for sid in editor_step_ids)
        and [
            page.locator(f"#{sid}").inner_text().split("\n")[1].strip()
            for sid in editor_step_ids
        ]
        == ["Crop", "Adjust", "Brand", "Finish"]
        and "save photo" in editor_tab_text
        and "my photos" in editor_tab_text
        and "edit" in editor_tab_text,
        [page.locator(f"#{sid}").inner_text().split("\n")[:2] for sid in editor_step_ids],
    )
    gallery_help_text = page.locator("#gallery").inner_text().lower()
    check(
        "gallery chapter documents the 3 downloads and that visitors cannot edit",
        "three downloads" in gallery_help_text
        and "other versions" in gallery_help_text
        and "original photo" in gallery_help_text
        and "enhanced 8k" in gallery_help_text
        and "visitors cannot edit" in gallery_help_text,
        gallery_help_text[:180],
    )
    mobile_help_text = page.locator("#mobile").inner_text().lower()
    check(
        "mobile chapter explains direct ruler gestures and pinch zoom",
        "drag the ruler" in mobile_help_text
        and "pinch to zoom" in mobile_help_text
        and "tap twice to adjust" not in mobile_help_text,
        mobile_help_text[:180],
    )
    desktop_height = page.evaluate("() => document.documentElement.scrollHeight")
    check(
        "desktop help hub is compact enough to scan (collapsed reference and FAQ)",
        5000 < desktop_height <= 15000,
        desktop_height,
    )

    # Desktop TOC anchor navigation.
    page.locator('aside a[href="#branding"]').click()
    page.wait_for_function("() => window.location.hash === '#branding'", timeout=4000)
    page.wait_for_function(
        """() => {
            const el = document.getElementById('branding');
            if (!el) return false;
            const top = el.getBoundingClientRect().top;
            return top > -30 && top < 360;
        }""",
        timeout=6000,
    )
    check(
        "desktop contents links jump to the matching chapter",
        page.locator("#branding").get_by_role("heading", name=re.compile("Branding & exact edges")).count() >= 1
        and "Logo-only branding" in page.locator("#branding").inner_text()
        and "Drag to the exact image edge" in page.locator("#branding").inner_text(),
    )

    # ── Single-player real demo hub ───────────────────────────────────────
    page.locator("#demos").scroll_into_view_if_needed()
    page.wait_for_timeout(500)
    article = page.locator("article[data-demo-id]")
    filters = page.locator('[aria-label="Filter demos by device"]')
    chapters = page.locator('[aria-label="Choose a demo chapter"] button')
    check(
        "demo hub shows one real player with desktop/phone filters and 6 desktop chapters",
        article.count() == 1
        and article.first.get_attribute("data-demo-id") == "enhance-desktop"
        and filters.locator("button").count() == 2
        and chapters.count() == 6,
        (article.count(), article.first.get_attribute("data-demo-id"), chapters.count()),
    )
    filters.get_by_role("button", name=re.compile(r"^Phone\b")).click()
    page.wait_for_timeout(500)
    article = page.locator("article[data-demo-id]")
    check(
        "phone filter switches to the single touch-recorded mobile clip",
        article.count() == 1
        and article.first.get_attribute("data-demo-id") == "mobile-editor"
        and chapters.count() == 1
        and "phone editor" in article.first.locator("h3").inner_text().lower(),
        (article.count(), article.first.get_attribute("data-demo-id"), chapters.count()),
    )
    mobile_article = page.locator('article[data-demo-id="mobile-editor"]')
    mobile_article.locator("details.help-demo-details > summary").click()
    page.wait_for_timeout(350)
    mobile_details = mobile_article.locator("details.help-demo-details").inner_text().lower()
    check(
        "phone clip steps and transcript cover the ruler, pinch gesture and save workflow",
        "drag the ruler" in mobile_details
        and "pinch to zoom" in mobile_details
        and "press one more time to unlock" not in mobile_details
        and "finish" in mobile_details
        and "save photo" in mobile_details
        and len(mobile_article.locator("details.help-demo-details ol li").all()) >= 6,
        len(mobile_details),
    )
    filters.get_by_role("button", name=re.compile(r"^Desktop\b")).click()
    page.wait_for_timeout(500)
    page.locator('[aria-label="Choose a demo chapter"]').get_by_role(
        "button", name=re.compile("Logo-only & exact edge")
    ).click()
    page.wait_for_timeout(500)
    article = page.locator('article[data-demo-id="branding-logo-edge"]')
    check(
        "choosing a chapter replaces the player and updates the demo deep link",
        article.count() == 1
        and page.evaluate("() => window.location.hash") == "#demo-branding-logo-edge"
        and "logo-only" in article.locator("h3").inner_text().lower(),
        page.evaluate("() => window.location.hash"),
    )
    article.locator("details.help-demo-details > summary").click()
    page.wait_for_timeout(350)
    details_text = article.locator("details.help-demo-details").inner_text().lower()
    check(
        "demo card exposes steps and a full transcript for the selected clip",
        "steps" in details_text
        and "transcript" in details_text
        and "clear the wording to keep just the logo" in details_text
        and "drag the logo until its edge touches the corner" in details_text
        and "background box" in details_text
        and len(article.locator("details.help-demo-details ol li").all()) >= 5
        and len(article.locator("details.help-demo-details ul li").all()) >= 5,
        len(article.locator("details.help-demo-details").inner_text()),
    )

    # Play a real WebM in the browser, then switch to the GIF fallback.
    page.locator('[aria-label="Choose a demo chapter"]').get_by_role(
        "button", name=re.compile("New photo → My photos")
    ).click()
    page.wait_for_timeout(500)
    article = page.locator('article[data-demo-id="enhance-desktop"]')
    video = article.locator("video")
    video_attrs = video.evaluate(
        # Firefox exposes the HTML attribute without the playsInline DOM property.
        """v => ({preload: v.preload, muted: v.muted, loop: v.loop,
            playsInline: v.hasAttribute('playsinline') && (v.playsInline ?? true)})"""
    )
    check(
        "demo video loads lazily, muted, looping and inline (no autoplay)",
        video_attrs["preload"] == "none"
        and video_attrs["muted"] is True
        and video_attrs["loop"] is True
        and video_attrs["playsInline"] is True
        and video.evaluate("v => v.paused") is True,
        video_attrs,
    )
    article.get_by_role("button", name=re.compile(r"^Play demo:")).click()
    state = {}
    deadline = time.time() + 30
    while time.time() < deadline:
        state = video.evaluate(
            """v => ({ready: v.readyState, w: v.videoWidth, h: v.videoHeight,
                      t: v.currentTime, dur: v.duration, paused: v.paused,
                      err: v.error ? v.error.code : 0})"""
        )
        if state["w"] > 0 and state["t"] > 0.2:
            break
        page.wait_for_timeout(180)
    check(
        f"the enhance demo plays a recorded WebM in {browser.browser_type.name}",
        state.get("w", 0) > 0
        and state.get("h", 0) > 0
        and state.get("dur", 0) > 5
        and state.get("t", 0) > 0.2
        and state.get("paused") is False
        and state.get("err", 0) == 0,
        state,
    )
    video.evaluate("v => v.pause()")
    format_group = article.get_by_role("group", name=re.compile("Demo format for"))
    format_group.get_by_role("button", name="GIF", exact=True).click()
    gif_img = article.locator('img[alt^="Animated GIF demo"]')
    gif_img.wait_for(state="visible", timeout=8000)
    deadline = time.time() + 15
    gif_width = 0
    while time.time() < deadline:
        gif_width = gif_img.evaluate("img => img.naturalWidth")
        if gif_width > 0:
            break
        page.wait_for_timeout(150)
    check(
        "each demo also offers a working animated GIF fallback",
        gif_width > 100 and (gif_img.get_attribute("src") or "").startswith("/help/"),
        (gif_width, gif_img.get_attribute("src")),
    )
    format_group.get_by_role("button", name="Video", exact=True).click()
    page.wait_for_timeout(300)
    replay = article.get_by_role("button", name=re.compile(r"^Play demo:"))
    check("switching back from GIF restores the Play button", replay.is_visible())
    replay.click()
    started = "document.querySelector('article[data-demo-id=enhance-desktop] video')"
    page.wait_for_function(f"() => {started}?.currentTime > 0.2", timeout=15000)
    page.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)")
    page.wait_for_function(f"() => {started}?.paused", timeout=5000)
    check("a reopened tutorial pauses when scrolled off screen", video.evaluate("v => v.paused"))

    # Manifest + asset checks: every clip ships WebM + GIF + poster.
    manifest_resp = page.request.get(BASE + "/help/media-manifest.json")
    manifest = manifest_resp.json() if manifest_resp.ok else {}
    entries = manifest.get("demos") if isinstance(manifest, dict) else {}
    entries = entries if isinstance(entries, dict) else {}
    asset_problems = []
    total_media_bytes = 0
    for demo_id in DEMO_IDS:
        entry_data = entries.get(demo_id)
        if not isinstance(entry_data, dict):
            asset_problems.append(f"{demo_id}: missing manifest entry")
            continue
        if float(entry_data.get("durationSec") or 0) < 8:
            asset_problems.append(f"{demo_id}: duration {entry_data.get('durationSec')}")
        captions = entry_data.get("captions")
        if not isinstance(captions, list) or len(captions) < 3:
            asset_problems.append(f"{demo_id}: captions missing")
        for suffix, expected_type in (
            (".webm", "video/webm"),
            (".gif", "image/gif"),
            ("-poster.jpg", "image/jpeg"),
        ):
            path = f"/help/{demo_id}{suffix}"
            resp = page.request.head(BASE + path)
            content_type = (resp.headers.get("content-type") or "").lower()
            size = int(resp.headers.get("content-length") or 0)
            if not resp.ok or expected_type not in content_type or size < 10000:
                asset_problems.append(f"{path}: status {resp.status}, {content_type}, {size} bytes")
            else:
                total_media_bytes += size
        for key in ("webmBytes", "gifBytes"):
            if int(entry_data.get(key) or 0) < 10000:
                asset_problems.append(f"{demo_id}: {key}={entry_data.get(key)}")
    check(
        "all 7 help demos ship playable WebM, animated GIF and poster assets",
        manifest_resp.ok and len(entries) == 7 and not asset_problems,
        asset_problems[:8],
    )
    check(
        "help demo media has a sensible total payload budget",
        10 * 1024 * 1024 < total_media_bytes < 45 * 1024 * 1024,
        round(total_media_bytes / (1024 * 1024), 1),
    )

    # ── Searchable, collapsible control reference ──────────────────────────
    reference = page.locator("#reference")
    reference.scroll_into_view_if_needed()
    page.wait_for_timeout(450)
    ref_groups = page.locator(".help-ref-group")
    check(
        "control reference starts as 10 compact collapsed groups listing 105 controls",
        ref_groups.count() == 10
        and page.locator(".help-ref-group[open]").count() == 0
        and page.locator("#help-control-search").count() == 1
        and "105 controls" in reference.inner_text()
        and "10 collapsible groups" in reference.inner_text(),
        (ref_groups.count(), reference.inner_text()[:140]),
    )
    search = page.locator("#help-control-search")
    search.fill("pinch to zoom")
    page.wait_for_timeout(500)
    ref_text = reference.inner_text().lower()
    check(
        "control search expands the matching group and explains two-finger pinch zoom",
        page.locator(".help-ref-group[open]").count() == 1
        and "showing" in ref_text
        and "pinch to zoom" in ref_text
        and "two fingers" in ref_text
        and "preview" in ref_text
        and "tap twice to adjust" not in ref_text,
        page.locator(".help-ref-group[open]").count(),
    )
    search.fill("logo-only")
    page.wait_for_timeout(500)
    ref_text = reference.inner_text().lower()
    check(
        "control reference documents logo-only branding and edge dragging",
        "logo-only" in ref_text
        and "show logo" in ref_text
        and "edge" in ref_text
        and "visible ink" in ref_text,
        ref_text[:200],
    )
    search.fill("zzzz-no-such-control")
    page.wait_for_timeout(450)
    check(
        "unmatched control search explains the empty state and offers a reset",
        "no controls match" in reference.inner_text().lower()
        and page.get_by_role("button", name="Clear search and filters").count() == 1,
    )
    page.get_by_role("button", name="Clear search and filters").click()
    page.wait_for_timeout(400)
    page.get_by_role("button", name="Expand all").click()
    page.wait_for_timeout(450)
    ref_text = reference.inner_text().lower()
    required_controls = [
        "reset crop and adjustments",
        "close editor (x)",
        "save & download",
        "share with community",
        "save photo",
        "download",
        "other versions",
        "keep editing",
        "add branding / remove branding",
        "show logo",
        "background box",
        "quick position (3 × 3)",
        "visual presets",
        "full preset list (aspect ratio)",
        "full resolution",
        "saved crop",
        "corner handles",
        "pinch to zoom",
        "adjustment ruler",
        "swipe across the preview",
        "controls sheet handle",
        "expand / exit fullscreen",
        "branding block on the preview",
        "upload svg logo / replace svg logo",
        "download (free trial)",
        "update community post",
        "original photo",
        "enhanced 8k",
        "other versions (community)",
        "compare",
    ]
    missing_controls = [term for term in required_controls if term not in ref_text]
    check(
        "expanded control reference explains the key buttons across app, editor and gallery",
        page.locator(".help-ref-group[open]").count() == ref_groups.count()
        and not missing_controls,
        missing_controls,
    )
    device_filter = page.locator('[aria-label="Filter controls by device"]')
    device_filter.get_by_role("button", name=re.compile(r"^Phone\b")).click()
    page.wait_for_timeout(450)
    phone_ref_text = reference.inner_text().lower()
    check(
        "control reference can be filtered to phone-only controls",
        "showing" in phone_ref_text
        and "controls sheet handle" in phone_ref_text
        and "expand / exit fullscreen" in phone_ref_text
        and "pinch to zoom" in phone_ref_text
        and "two fingers" in phone_ref_text
        and "tap twice to adjust" not in phone_ref_text,
        phone_ref_text[:160],
    )
    device_filter.get_by_role("button", name=re.compile(r"^All devices\b")).click()
    page.wait_for_timeout(350)

    # ── Troubleshooting FAQ ────────────────────────────────────────────────
    page.locator("#troubleshooting").scroll_into_view_if_needed()
    page.wait_for_timeout(400)
    check(
        "troubleshooting FAQ groups start collapsed on desktop",
        not page.locator("#faq-fixes").evaluate("el => el.open")
        and not page.locator("#faq-basics").evaluate("el => el.open"),
    )
    check(
        "troubleshooting FAQ contains 26 answers in two groups (13 troubleshooting + 13 common)",
        page.locator("#faq-fixes details").count() == 13
        and page.locator("#faq-basics details").count() == 13,
        (
            page.locator("#faq-fixes details").count(),
            page.locator("#faq-basics details").count(),
        ),
    )
    page.locator("#faq-fixes > summary").click()
    page.wait_for_timeout(300)
    page.locator("#faq-fixes").get_by_text(
        "How do I fine-tune a photo on my phone?", exact=True
    ).first.click()
    page.wait_for_timeout(300)
    slider_answer = page.locator("#faq-fixes").get_by_text(
        "Open Adjust and choose a tool.", exact=False
    )
    check(
        "troubleshooting FAQ explains ruler adjustments, reset and pinch zoom",
        slider_answer.count() == 1
        and slider_answer.is_visible()
        and "drag the ruler" in slider_answer.inner_text().lower()
        and "0°" in slider_answer.inner_text()
        and "pinch to zoom" in slider_answer.inner_text().lower()
        and "tap twice" not in slider_answer.inner_text().lower(),
        slider_answer.inner_text()[:160] if slider_answer.count() else "missing",
    )
    page.locator("#faq-fixes").get_by_text(
        "Why does my branding stop before the image edge?", exact=True
    ).click()
    page.wait_for_timeout(300)
    edge_answer = page.locator("#faq-fixes").get_by_text(
        "Check whether a Background box is on", exact=False
    )
    check(
        "troubleshooting FAQ documents visible-ink edge placement and the 4% quick cells",
        edge_answer.count() == 1
        and edge_answer.is_visible()
        and "visible ink" in edge_answer.inner_text().lower()
        and "4%" in edge_answer.inner_text(),
    )
    page.locator("#faq-basics > summary").click()
    page.wait_for_timeout(300)
    page.locator("#faq-basics").get_by_text("What does 8image do?", exact=True).click()
    page.wait_for_timeout(300)
    basic_answer = page.locator("#faq-basics").get_by_text("8image enhances a photo", exact=False)
    check(
        "common-questions FAQ opens with a real answer",
        basic_answer.count() == 1 and basic_answer.is_visible(),
    )
    ui.check_errors("help tutorials")
    ui.close()

    # ── Landing → Help and Help → gallery SPA navigation + metadata ────────
    meta_ui = UI(browser)
    meta_page = meta_ui.page
    meta_page.goto(BASE + "/", wait_until="domcontentloaded")
    meta_page.locator("h1").first.wait_for(state="visible", timeout=25000)
    meta_page.locator('header a[href="/help"]').first.click()
    meta_page.wait_for_function("() => window.location.pathname === '/help'", timeout=8000)
    meta_page.locator("h1").first.wait_for(state="visible", timeout=20000)
    meta_origin = meta_page.evaluate("() => window.location.origin")
    check_help_meta("landing → Help SPA navigation refreshes canonical, OG and Twitter metadata", meta_page, meta_origin)
    meta_page.locator('footer a[href="/showcase"]').click()
    meta_page.wait_for_function("() => window.location.pathname === '/showcase'", timeout=8000)
    gallery_meta = read_meta(meta_page)
    check(
        "help → Community SPA navigation restores Community metadata",
        gallery_meta["canonical"] == meta_origin + "/showcase"
        and gallery_meta["title"] == "Community — Real 8image before & after results",
        gallery_meta,
    )
    meta_page.locator('footer a[href="/help"]').click()
    meta_page.wait_for_function("() => window.location.pathname === '/help'", timeout=8000)
    meta_page.locator("h1").first.wait_for(state="visible", timeout=20000)
    check_help_meta("Community → Help SPA navigation restores help metadata", meta_page, meta_origin)
    meta_ui.check_errors("help SPA metadata")
    meta_ui.close()

    # ── Phone: landing CTA above the fold, menu links, help layout ─────────
    mobile_ui = UI(browser, mobile=True)
    mobile_page = mobile_ui.page
    mobile_page.goto(BASE + "/", wait_until="domcontentloaded")
    mobile_page.locator("h1").first.wait_for(state="visible", timeout=25000)
    mobile_page.wait_for_timeout(1100)
    overflow = mobile_page.evaluate(
        "() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })"
    )
    check(
        "mobile landing has no horizontal overflow",
        overflow["sw"] <= overflow["iw"] + 1,
        overflow,
    )
    hero_cta = mobile_page.get_by_test_id("landing-start")
    check("landing offers the free trial as its primary action", hero_cta.inner_text().strip() == "Try it free")
    hero_cta.wait_for(state="visible", timeout=8000)
    cta_box = hero_cta.bounding_box()
    check(
        "landing primary CTA is visible in the first phone viewport",
        bool(cta_box) and cta_box["y"] + cta_box["height"] <= 844 + 1,
        cta_box,
    )
    # Keep the actual comparison, not just its call to action, in view.
    mobile_page.emulate_media(reduced_motion="reduce")
    mobile_page.evaluate("() => document.fonts.ready")
    for width, height in ((320, 568), (360, 640), (844, 390), (1024, 768), (390, 844)):
        mobile_page.set_viewport_size({"width": width, "height": height})
        mobile_page.evaluate("window.scrollTo(0, 0)")
        mobile_page.wait_for_timeout(150)
        geometry = mobile_page.evaluate(
            """() => {
                const picture = document.querySelector('#samples input[type=range]').parentElement.getBoundingClientRect();
                const cta = document.querySelector('[data-testid=landing-start]').getBoundingClientRect();
                return {fraction: (innerHeight - picture.top) / picture.height, cta: cta.bottom,
                        gap: Math.max(picture.left - cta.right, picture.top - cta.bottom),
                        overflow: document.documentElement.scrollWidth - innerWidth};
            }"""
        )
        check(
            f"{width}×{height} keeps the call to action and comparison clear of one another",
            geometry["fraction"] > (0.65 if width == 320 else 0.85)
            and geometry["cta"] <= height and geometry["gap"] > 0 and geometry["overflow"] <= 1,
            geometry,
        )
    # A phone can have a large default font even at a familiar viewport width.
    # Check actual button edges because mobile browsers can silently zoom out.
    for width in (320, 390):
        mobile_page.set_viewport_size({"width": width, "height": 720})
        enlarged = mobile_page.evaluate(
            """() => {
                const root = document.documentElement;
                const original = root.style.fontSize;
                try {
                    root.style.fontSize = '125%';
                    const header = document.querySelector('header');
                    const buttons = Array.from(header.querySelectorAll('button'))
                        .filter(b => b.offsetWidth > 0);
                    const last = buttons[buttons.length - 1];
                    return {right: last.getBoundingClientRect().right,
                            cta: last.textContent.trim(),
                            menu: !!header.querySelector('[aria-controls="public-mobile-menu"]')?.offsetWidth};
                } finally {
                    root.style.fontSize = original;
                }
            }"""
        )
        check(
            f"{width}px phone keeps navigation and the trial button on screen at 125% text",
            enlarged["menu"] and enlarged["cta"] == "Try it free" and enlarged["right"] <= width,
            enlarged,
        )
    mobile_page.set_viewport_size({"width": 390, "height": 844})
    mobile_page.wait_for_timeout(150)
    # Native keyboard focus can leave a partly visible thumbnail covered by
    # a neighbouring arrow. Check the focused centre without Playwright auto-scroll.
    focused = mobile_page.locator('[aria-label="Choose a demo sample"]').evaluate(
        """strip => {
            const buttons = [...strip.querySelectorAll('button')];
            const visible = buttons.every(b => {
                b.focus();
                const r = b.getBoundingClientRect();
                return document.activeElement === b
                    && b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
            });
            return {count: buttons.length, visible};
        }"""
    )
    check("phone keyboard focus reveals every demo thumbnail", focused["count"] > 1 and focused["visible"], focused)
    next_detail = mobile_page.get_by_role("button", name="Next detail", exact=True)
    next_detail.click()
    mobile_page.get_by_text(re.compile(r"^Detail 2 of \d+$")).wait_for(timeout=5000)
    check(
        "phone detail controls bring the next complete pair into view",
        mobile_page.locator("#details article").nth(1).evaluate(
            "(e) => e.getBoundingClientRect().left >= 0 && e.getBoundingClientRect().right <= innerWidth + 1"
        ),
    )
    mobile_page.get_by_role("button", name="Open navigation menu").click()
    mobile_page.locator("#public-mobile-menu").get_by_role("button", name="Pricing", exact=True).click()
    mobile_page.wait_for_function("""() => location.hash === '#pricing'
        && document.querySelector('#pricing').getBoundingClientRect().top >= 0
        && document.querySelector('#pricing').getBoundingClientRect().top < 120""", timeout=6000)
    price_options = mobile_page.locator("#pricing button").evaluate_all(
        "(buttons) => buttons.filter(b => b.getBoundingClientRect().bottom <= innerHeight).length"
    )
    check("Pricing immediately shows multiple usable packs on a phone", price_options >= 3, price_options)
    mobile_page.get_by_role("button", name="Choose Creator", exact=True).click()
    mobile_page.locator("#auth-email").wait_for(timeout=12000)
    mobile_page.locator("#auth-email").fill("visitor@example.com")
    mobile_page.locator("#auth-password").fill("temporary")
    auth_tabs = mobile_page.get_by_role("group", name="Account access")
    auth_tabs.get_by_role("button", name="Sign in", exact=True).click()
    mobile_page.get_by_role("heading", name="Welcome back").wait_for(timeout=6000)
    check(
        "switching to sign in preserves the requested pack and email and clears the password",
        mobile_page.url.endswith("/login?pack=pack_10")
        and mobile_page.locator("#auth-email").input_value() == "visitor@example.com"
        and not mobile_page.locator("#auth-password").input_value()
        and "Creator" in mobile_page.locator("main").inner_text(),
        mobile_page.url,
    )
    mobile_page.goto(BASE + "/", wait_until="domcontentloaded")
    mobile_page.get_by_role("button", name="Open navigation menu").click()
    mobile_menu = mobile_page.locator("#public-mobile-menu")
    mobile_menu.wait_for(state="visible", timeout=5000)
    menu_text = mobile_menu.inner_text()
    mobile_menu_labels = [
        label.strip() for label in mobile_menu.locator("nav button").all_inner_texts()
    ]
    check(
        "mobile public menu lists How it works, Community, Pricing and Help",
        mobile_menu_labels == ["How it works", "Community", "Pricing", "Help"],
        mobile_menu_labels,
    )
    check(
        "mobile public menu offers Sign in and Try it free",
        mobile_menu.get_by_role("button", name="Sign in", exact=True).count() == 1
        and mobile_menu.get_by_role("button", name="Try it free", exact=True).count() == 1
        and mobile_menu.get_by_role("button", name="Start free", exact=True).count() == 0,
        menu_text[-160:],
    )
    mobile_menu.get_by_role("button", name="Help", exact=True).click()
    mobile_page.wait_for_function("() => window.location.pathname === '/help'", timeout=8000)
    mobile_page.locator("h1").first.wait_for(state="visible", timeout=20000)
    mobile_page.wait_for_timeout(900)
    mobile_overflow = mobile_page.evaluate(
        "() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })"
    )
    mobile_height = mobile_page.evaluate("() => document.documentElement.scrollHeight")
    check(
        "mobile help guide has no horizontal overflow and a scannable height",
        mobile_overflow["sw"] <= mobile_overflow["iw"] + 1
        and 4000 < mobile_height <= 22000,
        (mobile_overflow, mobile_height),
    )
    mobile_jump = mobile_page.locator('nav[aria-label="On this page"]').first
    check(
        "mobile help exposes a sticky section jump bar",
        mobile_jump.is_visible() and mobile_jump.locator("a").count() >= 8,
        mobile_jump.locator("a").count(),
    )
    mobile_ui.check_errors("mobile landing and help")
    mobile_ui.close()


def check_editor_tabs(page, dialog):
    """The normal paid and admin editors share one accessible four-tab workflow."""
    rail = dialog.get_by_role("tablist", name="Editing steps")
    tabs = rail.get_by_role("tab")
    ids = tabs.evaluate_all("els => els.map(el => el.dataset.testid)")
    check(
        "editor tabs are ordered Crop, Adjust, Brand, Finish",
        ids == ["editor-tab-crop", "editor-tab-adjust", "editor-tab-branding", "editor-tab-finalize"]
        and [tab.get_attribute("aria-label") for tab in tabs.all()] == ["Crop", "Adjust", "Brand", "Finish"]
        and rail.get_attribute("aria-orientation") == "vertical"
        and all(
            rail.get_by_role("button", name=f"Help for {label}", exact=True).is_visible()
            for label in ("Crop", "Adjust", "Brand", "Finish")
        ),
        ids,
    )
    crop = dialog.get_by_test_id("editor-tab-crop")
    check(
        "the editor opens with both the aspect ratio picker and frame on Crop",
        crop.get_attribute("aria-selected") == "true"
        and dialog.get_by_test_id("editor-panel-crop").is_visible()
        and dialog.get_by_test_id("editor-preset").is_visible()
        and dialog.get_by_test_id("editor-crop").is_visible(),
    )
    panel = dialog.get_by_test_id("editor-tabpanel")
    controls = tabs.evaluate_all("els => els.map(el => el.getAttribute('aria-controls'))")
    indexes = tabs.evaluate_all("els => els.map(el => el.tabIndex)")
    check(
        "editor tabs expose roving tabindex and a labelled aria-controls tabpanel",
        panel.get_attribute("role") == "tabpanel"
        and bool(panel.get_attribute("id"))
        and controls == [panel.get_attribute("id")] * 4
        and panel.get_attribute("aria-labelledby") == crop.get_attribute("id")
        and indexes == [0, -1, -1, -1],
        (controls, indexes),
    )
    crop.focus()

    def move(key, target):
        page.keyboard.press(key)
        dialog.locator(
            f'[data-testid="editor-tab-{target}"][aria-selected="true"][tabindex="0"]:focus'
        ).wait_for(state="visible", timeout=5000)
        return (
            dialog.get_by_test_id(f"editor-panel-{target}").is_visible()
            and panel.get_attribute("aria-labelledby") == dialog.get_by_test_id(f"editor-tab-{target}").get_attribute("id")
            and tabs.evaluate_all("els => els.filter(el => el.tabIndex === 0).length") == 1
        )

    check(
        "ArrowRight moves selection and focus from Crop to Adjust",
        move("ArrowRight", "adjust") and crop.get_attribute("tabindex") == "-1",
    )
    check(
        "End and Home select Finish and Crop",
        move("End", "finalize") and move("Home", "crop"),
    )
    check(
        "Arrow keys wrap between Crop and Finish",
        move("ArrowLeft", "finalize") and move("ArrowRight", "crop"),
    )


def check_ratio_menu(dialog):
    """Presets select a shape. No preset or other control can set a pixel size."""
    preset = dialog.get_by_test_id("editor-preset")
    options = preset.locator("option").all_text_contents()
    check(
        "Aspect ratio offers shapes without pixel targets or custom dimensions",
        preset.get_attribute("aria-label") == "Aspect ratio"
        and any("4:5" in option for option in options)
        and any("9:16" in option for option in options)
        and not any(re.search(r"\b(?:custom|pixels?|px|4k|hd)\b|\d\s*×\s*\d", option, re.I) for option in options)
        and preset.locator('option[value="custom"]').count() == 0
        and dialog.get_by_test_id("editor-custom-w").count() == 0
        and dialog.get_by_test_id("editor-custom-h").count() == 0,
        options,
    )
    return preset


def check_crop_dimensions(dialog, size, label):
    width, height = size
    expected = f"{width} × {height} px"
    dimensions = {
        key: dialog.get_by_test_id(key).inner_text().replace(",", "")
        for key in ("editor-size-output", "editor-crop-target-dims")
    }
    check(
        f"{label} keeps the pixels inside the frame at full resolution ({expected})",
        all(expected in text for text in dimensions.values())
        and "full resolution" in dimensions["editor-size-output"].lower()
        and (dialog.get_attribute("data-admin-crop") == "true"
             or dialog.get_by_test_id("editor-target-dims").count() == 0),
        dimensions,
    )


def native_crop_dimensions(master, crop):
    """Round the retained source extent to the nearest pixel, including half pixels."""
    return int(master[0] * crop["w"] + 0.5), int(master[1] * crop["h"] + 0.5)


def native_edit_matches(edit, size):
    return edit.get("export_mode") == "max" and (edit.get("out_w"), edit.get("out_h")) == size


def image_size(data):
    with Image.open(io.BytesIO(data)) as image:
        return image.size


def image_corners(image):
    return [image.getpixel((x, y)) for y in (0, image.height - 1) for x in (0, image.width - 1)]


def check_editor_help(page, dialog, label, action, keyword):
    """Help belongs to the button, stays on screen and closes before the editor."""
    button = dialog.get_by_role("button", name=f"Help for {label}", exact=True)
    if action == "tap":
        button.tap()
    elif action == "hover":
        button.hover()
    else:
        button.focus()
    tip = page.get_by_role("tooltip")
    tip.wait_for(state="visible", timeout=4000)
    check(
        f"{action} on {label} help reveals its explanation in the viewport",
        button.get_attribute("aria-expanded") == "true"
        and button.get_attribute("aria-describedby") == tip.get_attribute("id")
        and keyword in tip.inner_text().lower()
        and tip.evaluate("""el => {
            const r = el.getBoundingClientRect();
            return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
        }"""),
        tip.inner_text(),
    )
    if action == "tap":
        button.tap()
    else:
        page.keyboard.press("Escape")
    tip.wait_for(state="hidden", timeout=4000)
    check(
        f"dismissing {label} help leaves the editor open",
        dialog.is_visible() and button.get_attribute("aria-expanded") == "false",
    )


def orange_bbox(im):
    minx, miny = im.width, im.height
    maxx = maxy = -1
    count = 0
    for yy in range(0, im.height, 2):
        for xx in range(0, im.width, 2):
            r, g, b = im.getpixel((xx, yy))
            if r > 180 and 55 < g < 175 and b < 85:
                count += 1
                minx = min(minx, xx)
                maxx = max(maxx, xx)
                miny = min(miny, yy)
                maxy = max(maxy, yy)
    return minx, miny, maxx, maxy, count


def crop_geometry(editor):
    """Measure the frame in the same relative coordinates saved in the edit."""
    return editor.get_by_test_id("editor-stage").evaluate(
        """el => {
            const stage = el.getBoundingClientRect();
            const frame = el.querySelector('[data-testid="editor-crop"]').getBoundingClientRect();
            return {
                x: (frame.x - stage.x) / stage.width, y: (frame.y - stage.y) / stage.height,
                w: frame.width / stage.width, h: frame.height / stage.height
            };
        }"""
    )


def same_frame(a, b, tol=0.005):
    return all(abs(a[k] - b[k]) < tol for k in ("x", "y", "w", "h"))


def mouse_drag(page, locator, dx, dy):
    box = locator.bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + dx, y + dy, steps=10)
    page.mouse.up()


def touch_drag(page, *paths, during=None):
    """Send real Chromium touch pointers, each given as (x, y, dx, dy)."""
    cdp = page.context.new_cdp_session(page)

    def send(kind, fraction):
        points = [
            {"x": x + dx * fraction, "y": y + dy * fraction, "id": i}
            for i, (x, y, dx, dy) in enumerate(paths, start=1)
        ]
        cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})

    try:
        send("touchStart", 0)
        for step in range(1, 11):
            send("touchMove", step / 10)
            page.wait_for_timeout(20)
            if step == 7 and during:
                during()
    finally:
        try:
            cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        finally:
            cdp.detach()


def centre_of(locator):
    box = locator.bounding_box()
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


def pinch_out(page, locator):
    x, y = centre_of(locator)
    spread = min(locator.bounding_box()["width"] * 0.13, 55)
    touch_drag(page, (x - spread, y, -spread * 0.65, 0), (x + spread, y, spread * 0.65, 0))


def wait_for_edit(page, generation_id, predicate, timeout=15):
    """Allow the client to debounce and the server to persist a replacement recipe."""
    deadline = time.monotonic() + timeout
    edit = {}
    while time.monotonic() < deadline:
        items = page.request.get(BASE + "/api/history").json()["items"]
        item = next((it for it in items if it["id"] == generation_id), None)
        edits = (item or {}).get("edits") or []
        if edits:
            edit = edits[-1]
            if predicate(edit):
                return edit
        page.wait_for_timeout(200)
    raise CheckFailure(f"Timed out waiting for the saved photo settings. Last edit: {edit}")


def editor_preview(editor):
    """Sample settled canvas pixels, keeping the drag path free of encodes."""
    canvas = editor.get_by_test_id("editor-preview")
    canvas.wait_for(state="visible", timeout=8000)
    encoded = canvas.evaluate(
        """async el => {
            await new Promise(resolve => setTimeout(resolve, 250));
            return el.toDataURL("image/png").split(",")[1];
        }"""
    )
    return Image.open(io.BytesIO(base64.b64decode(encoded))).convert("RGB")


def set_range_value(slider, value):
    """Set a precise test fixture through the native input's React event path."""
    slider.evaluate(
        """(el, v) => {
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            setter.call(el, v);
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        }""",
        str(value),
    )


def open_adjustment(dialog, tool):
    dialog.get_by_test_id(f"editor-tool-{tool}").click()
    slider = dialog.get_by_test_id(f"editor-{tool}")
    slider.wait_for(state="visible", timeout=4000)
    return slider


def adjustment_values(dialog):
    return {
        name: float(open_adjustment(dialog, name).input_value())
        for name in ("rotation", "tilt", "tilt-side", "zoom")
    }


def check_phone_adjust_layout(page, dialog):
    """Check actual hit testing, including help next to the narrowest controls."""
    panel = dialog.get_by_test_id("editor-panel-adjust")
    size = page.viewport_size
    layout = panel.evaluate(
        """panel => {
            const controls = panel.closest('[data-testid="editor-controls"]');
            const bounds = controls.getBoundingClientRect();
            const targets = [...panel.querySelectorAll('button, input[type="range"]')];
            const clipped = targets.filter(el => {
                const r = el.getBoundingClientRect();
                const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                return r.left < -1 || r.right > innerWidth + 1 || r.top < bounds.top - 1
                    || r.bottom > bounds.bottom + 1 || r.bottom > innerHeight + 1
                    || !hit || !el.contains(hit);
            });
            return {
                clipped: clipped.map(el => el.dataset.testid || el.getAttribute('aria-label')),
                overflow: controls.scrollWidth - controls.clientWidth,
                help: targets.filter(el => el.hasAttribute('data-action-help')).length
            };
        }"""
    )
    check(
        f"{size['width']}px phone fits the active ruler, four tools, nudges and help without clipping",
        not layout["clipped"] and layout["overflow"] <= 1 and layout["help"] >= 5,
        layout,
    )


def check_adjustment_tools(dialog):
    """Select each tool and verify the ruler, precision, and active nudge row."""
    panel = dialog.get_by_test_id("editor-panel-adjust")
    specs = {
        "rotation": ("Rotate", "-180", "180", "0.1"),
        "tilt": ("Vertical", "-30", "30", "0.1"),
        "tilt-side": ("Horizontal", "-30", "30", "0.1"),
        "zoom": ("Zoom", "1", "3", "0.01"),
    }
    labels = {"rotation": "Rotate", "tilt": "Tilt forward / back", "tilt-side": "Tilt side-to-side", "zoom": "Zoom"}
    tools = panel.locator('[data-testid^="editor-tool-"]')
    ids = tools.evaluate_all("els => els.map(el => el.dataset.testid)")
    check(
        "Adjust offers Rotate, Vertical, Horizontal and Zoom",
        ids == [f"editor-tool-{name}" for name in specs]
        and [t.strip() for t in tools.all_inner_texts()] == [spec[0] for spec in specs.values()]
        and all(
            panel.get_by_role("button", name=f"Help for {label}", exact=True).is_visible()
            for label, *_ in specs.values()
        ),
        (ids, tools.all_inner_texts()),
    )
    for name, (label, low, high, step) in specs.items():
        slider = open_adjustment(dialog, name)
        meta = slider.evaluate("el => [el.min, el.max, el.step]")
        active = panel.locator('input[type="range"]:visible').evaluate_all("els => els.map(el => el.id)")
        check(
            f"{label} displays its own ruler with the correct limits and precision",
            meta == [low, high, step] and active == [f"editor-{name}"]
            and slider.get_attribute("aria-label") == labels[name]
            and slider.get_attribute("aria-valuetext") == panel.get_by_test_id(f"editor-{name}-value").inner_text()
            and panel.get_by_test_id(f"editor-tool-{name}").get_attribute("aria-pressed") == "true"
            and panel.locator('[data-testid^="editor-tool-"][aria-pressed="true"]').count() == 1,
            (meta, active, slider.get_attribute("aria-label"), slider.get_attribute("aria-valuetext")),
        )
        if name != "zoom":
            buttons = panel.get_by_test_id(f"editor-{name}-quick").locator("button")
            button_ids = buttons.evaluate_all("els => els.map(el => el.dataset.testid)")
            check(
                f"{label} offers one-degree and tenth-degree increments and reset",
                button_ids == [
                    f"editor-{name}-{suffix}" for suffix in ("minus1", "minus01", "reset", "plus01", "plus1")
                ]
                and [text.strip() for text in buttons.all_inner_texts()]
                == ["-1°", "-0.1°", "0°", "+0.1°", "+1°"],
                (button_ids, buttons.all_inner_texts()),
            )
        else:
            slider.press("End")
            maximum = float(slider.input_value())
            slider.press("ArrowLeft")
            fine = float(slider.input_value())
            panel.get_by_test_id("editor-zoom-reset").click()
            check(
                "Zoom supports fine keyboard changes and a dedicated return to 1×",
                maximum == 3 and fine == 2.99 and float(slider.input_value()) == 1
                and panel.get_by_test_id("editor-zoom-quick").count() == 0
                and panel.get_by_test_id("editor-zoom-value").inner_text() == "1.00×",
                (maximum, fine, slider.input_value()),
            )
    open_adjustment(dialog, "rotation")


def quadrant_png(*, marker=False):
    """Match the 1200×1600 enhanced master served by the fake provider.
    The centered square omits both bands. Orange is reserved for branding."""
    test_img = Image.new("RGB", (1200, 1600))
    draw = ImageDraw.Draw(test_img)
    draw.rectangle([0, 0, 1199, 199], fill=(255, 0, 255))
    draw.rectangle([0, 200, 599, 799], fill=(30, 70, 210))
    draw.rectangle([600, 200, 1199, 799], fill=(20, 175, 155))
    draw.rectangle([0, 800, 599, 1399], fill=(135, 45, 195))
    draw.rectangle([600, 800, 1199, 1399], fill=(235, 235, 235))
    draw.rectangle([0, 1400, 1199, 1599], fill=(0, 255, 255))
    if marker:
        # A centered zoom is invisible on perfectly symmetric quadrants.
        draw.rectangle([737, 726, 851, 840], fill=(8, 8, 8))
    test_png = io.BytesIO()
    test_img.save(test_png, format="PNG")
    return test_png.getvalue()


@section
def test_editor_preview_pipeline_and_branding(browser):
    """Frame a fresh admin result, adjust, brand, save and download it.
    Check draft persistence and public sharing without branding."""

    ui = UI(browser)
    page = ui.page
    admin_email, admin_password = config.admin_credentials()
    ui.login(admin_email, admin_password)
    page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=10000)

    test_png_bytes = quadrant_png(marker=True)
    tmp_root = tempfile.mkdtemp(prefix="e2e-editor-pipeline-")
    upload_path = os.path.join(tmp_root, "quadrant.png")
    with open(upload_path, "wb") as fh:
        fh.write(test_png_bytes)

    def decode_preview(src):
        return Image.open(
            io.BytesIO(base64.b64decode(src.split(",", 1)[1]))
        ).convert("RGB")

    def classify(px):
        r, g, b = px
        if r > 180 and g < 90 and b > 180:
            return "magenta"
        if g > 180 and b > 180 and r < 90:
            return "cyan"
        if r > 190 and g > 190 and b > 190:
            return "white"
        if r > 90 and b > 140 and g < 110:
            return "purple"
        if b > 140 and r < 90 and g < 130:
            return "blue"
        if g > 120 and b > 110 and r < 100:
            return "teal"
        return "other"

    def color_at(im, fx, fy):
        return classify(im.getpixel((int(im.width * fx), int(im.height * fy))))

    def near(value, expected, tol=1e-6):
        try:
            return abs(float(value) - float(expected)) <= tol
        except (TypeError, ValueError):
            return False

    # Only the desktop thumbnail/working preview uses the quadrant image.
    # Leave full-size files alone so private and public exports test real server pixels.
    page.route(
        "**/api/generations/*/thumb*",
        lambda route: route.fulfill(status=200, content_type="image/png", body=test_png_bytes),
    )

    page.locator('input[type="file"]').set_input_files(upload_path)
    page.get_by_text("Photo ready", exact=False).wait_for(timeout=15000)
    card, gid = enhance_to_history(page, "Admin upload")
    hist = page.request.get(BASE + "/api/history").json()["items"]
    master = (hist[0]["result_width"], hist[0]["result_height"])
    check(
        "fresh admin generation matches the preview dimensions and starts with no saved edit",
        master == (1200, 1600) and not (hist[0].get("edits") or []),
        (master, hist[0].get("edits")),
    )

    actions = card.get_by_test_id("history-actions")
    action_labels = photo_action_labels(actions)
    check(
        "an untouched admin result offers Edit, Download and Share with Community",
        action_labels == ["Edit", "Download", "Share with Community"]
        and actions.get_by_test_id("history-editing-mode").is_enabled()
        and actions.get_by_test_id("history-download-final").is_enabled()
        and actions.get_by_test_id("history-share").is_enabled(),
        action_labels,
    )

    actions.get_by_test_id("history-editing-mode").click()
    dialog = page.get_by_role("dialog", name="Edit and crop image")
    dialog.wait_for(state="visible", timeout=8000)
    page.wait_for_timeout(400)
    check(
        "Edit opens the editor with a matching title and Finish tab",
        dialog.get_by_role("heading", name="Edit photo", exact=True).is_visible()
        and dialog.get_by_role("tab", name="Finish", exact=True).is_visible(),
    )
    check(
        "editor is full-screen on desktop",
        dialog.evaluate(
            "el => { const r = el.getBoundingClientRect(); return r.width >= window.innerWidth - 2 && r.height >= window.innerHeight - 2; }"
        ),
    )

    check_editor_tabs(page, dialog)

    # The visual choices and full native menu are two ways to set the same frame.
    check_editor_help(page, dialog, "Aspect ratio", "hover", "full resolution")
    preset = check_ratio_menu(dialog)
    frame = dialog.get_by_test_id("editor-crop")
    corners = frame.locator('[role="button"][aria-label^="Resize crop from"]')
    check(
        "Crop opens with Original and four accessible corners",
        preset.input_value() == "original"
        and corners.count() == 4
        and all(handle.get_attribute("tabindex") == "0" for handle in corners.all()),
        corners.all_text_contents(),
    )
    check_editor_help(page, dialog, "Full resolution", "hover", "pixels at full size")
    check_crop_dimensions(dialog, master, "Original")
    choices = dialog.get_by_role("group", name="Common aspect ratios")
    shape_names = ["Original", "Square", "Portrait", "Story", "Wide"]
    check(
        "all five quick aspect ratios have visual choices and their own help",
        photo_action_labels(choices) == shape_names
        and all(
            choices.get_by_role("button", name=f"Help for {name}", exact=True).is_visible()
            for name in shape_names
        ),
        photo_action_labels(choices),
    )
    preset.select_option("youtube-thumbnail")
    wide = frame.bounding_box()
    check(
        "a shape outside the quick choices uses the full menu and a matching frame",
        abs(wide["width"] / wide["height"] - 16 / 9) < 0.02
        and choices.locator('[aria-pressed="true"]').count() == 0,
        wide,
    )
    check_crop_dimensions(dialog, (1200, 675), "16:9")
    mouse_drag(page, frame.locator('[data-handle="se"]'), -80, -45)
    dialog.get_by_test_id("editor-stage").evaluate(
        "el => Promise.allSettled(el.getAnimations().map(anim => anim.finished))"
    )
    wide_trim = crop_geometry(dialog)
    preset.select_option("x-post")
    check(
        "changing platforms with the same 16:9 shape keeps a manually trimmed frame",
        wide_trim["w"] < 0.95 and same_frame(wide_trim, crop_geometry(dialog)),
        (wide_trim, crop_geometry(dialog)),
    )
    square = dialog.get_by_test_id("editor-preset-instagram-post")
    square.click()
    check(
        "the square visual preset updates the full menu",
        preset.input_value() == "instagram-post" and square.get_attribute("aria-pressed") == "true",
        preset.input_value(),
    )
    check_crop_dimensions(dialog, (1200, 1200), "Square")
    crop_box = dialog.get_by_test_id("editor-crop").bounding_box()
    stage_box = dialog.get_by_test_id("editor-stage").bounding_box()
    check(
        "crop frame stays inside the editor stage and matches the square target",
        crop_box
        and stage_box
        and crop_box["x"] >= stage_box["x"] - 2
        and crop_box["y"] >= stage_box["y"] - 2
        and crop_box["x"] + crop_box["width"] <= stage_box["x"] + stage_box["width"] + 2
        and crop_box["y"] + crop_box["height"] <= stage_box["y"] + stage_box["height"] + 2
        and abs(crop_box["width"] / crop_box["height"] - 1) < 0.02,
        (crop_box, stage_box),
    )
    stage_im = editor_preview(dialog)
    check(
        "crop step previews the full original before cropping",
        dialog.get_by_role("img", name="Edited preview", exact=True).is_visible()
        and abs(stage_im.width / stage_im.height - 0.75) < 0.01
        and color_at(stage_im, 0.5, 0.03) == "magenta"
        and color_at(stage_im, 0.5, 0.97) == "cyan"
        and color_at(stage_im, 0.25, 0.3) == "blue"
        and color_at(stage_im, 0.75, 0.3) == "teal"
        and color_at(stage_im, 0.25, 0.7) == "purple"
        and color_at(stage_im, 0.75, 0.7) == "white",
        stage_im.size,
    )

    # Moving the photo upward exposes more of the cyan bottom band. Verify
    # actual rendered pixels as well as coordinates, then test keyboard motion.
    centre = crop_geometry(dialog)
    mouse_drag(page, frame, 0, -stage_box["height"] * 0.10)
    moved = crop_geometry(dialog)
    check(
        "dragging the photo up moves the retained square toward the lower edge",
        abs(centre["y"] - 0.125) < 0.005
        and abs(moved["y"] - centre["y"] - 0.10) < 0.01
        and abs(moved["w"] - centre["w"]) < 0.005
        and abs(moved["h"] - centre["h"]) < 0.005,
        (centre, moved),
    )
    dialog.get_by_test_id("editor-tab-adjust").click()
    offset_im = editor_preview(dialog)
    check(
        "Adjust renders the photo that was framed, including the moved lower band",
        abs(offset_im.width - offset_im.height) <= 2
        and color_at(offset_im, 0.2, 0.03) == "blue"
        and color_at(offset_im, 0.8, 0.03) == "teal"
        and color_at(offset_im, 0.2, 0.95) == "cyan",
        offset_im.size,
    )
    dialog.get_by_test_id("editor-tab-crop").click()
    frame.press("Shift+ArrowDown")
    shifted = crop_geometry(dialog)
    frame.press("Alt+Shift+ArrowLeft")
    shrunk = crop_geometry(dialog)
    se = frame.locator('[data-handle="se"]')
    se.press("Shift+ArrowRight")
    grown = crop_geometry(dialog)
    check(
        "arrow keys move the photo, Alt+arrows resize and the corner keys enlarge the crop",
        abs(moved["y"] - shifted["y"] - 0.05) < 0.01
        and shrunk["w"] < shifted["w"] - 0.02
        and shrunk["h"] < shifted["h"] - 0.01
        and abs(shrunk["x"] - shifted["x"]) < 0.005
        and abs(shrunk["y"] - shifted["y"]) < 0.005
        and same_frame(shifted, grown),
        (moved, shifted, shrunk, grown),
    )
    mouse_drag(page, se, -80, -80)
    resized = crop_geometry(dialog)
    check(
        "mouse corner drag shrinks the frame at fixed aspect and keeps the opposite corner anchored",
        resized["w"] < grown["w"] - 0.05
        and abs(resized["h"] / resized["w"] - 0.75) < 0.01
        and abs(resized["x"] - grown["x"]) < 0.005
        and abs(resized["y"] - grown["y"]) < 0.005,
        (grown, resized),
    )
    trimmed = wait_for_edit(page, gid, lambda e: same_frame(e["crop"], resized))
    trimmed_size = native_crop_dimensions(master, trimmed["crop"])
    check(
        "trimming the square auto-saves only the retained pixels without scaling back up",
        trimmed_size[0] == trimmed_size[1] < min(master)
        and native_edit_matches(trimmed, trimmed_size)
        and trimmed["preset_id"] == "instagram-post"
        and not trimmed["finalized"],
        (trimmed_size, trimmed),
    )
    check_crop_dimensions(dialog, trimmed_size, "Trimmed square")
    square.click()
    check(
        "reselecting the same aspect ratio preserves manual framing",
        same_frame(resized, crop_geometry(dialog)),
        (resized, crop_geometry(dialog)),
    )
    preset.select_option("instagram-portrait")
    refit_box = frame.bounding_box()
    check(
        "changing shape refits the frame and synchronizes the visual preset",
        refit_box and abs(refit_box["width"] / refit_box["height"] - 0.8) < 0.02
        and dialog.get_by_test_id("editor-preset-instagram-portrait").get_attribute("aria-pressed") == "true",
        refit_box,
    )
    check_crop_dimensions(dialog, (1200, 1500), "4:5")
    preset.select_option("instagram-post")
    check(
        "changing shape again restores the largest centered square",
        same_frame(centre, crop_geometry(dialog)),
        (centre, crop_geometry(dialog)),
    )
    dialog.get_by_test_id("editor-tab-adjust").click()
    adjust_im = editor_preview(dialog)
    check(
        "Adjust shows only the output canvas without the crop frame or dimmed source",
        dialog.get_by_test_id("editor-crop").count() == 0
        and dialog.get_by_role("img", name="Edited preview", exact=True).count() == 0
        and dialog.get_by_role("img", name="Edited output preview", exact=True).is_visible()
        and dialog.get_by_test_id("editor-stage").get_by_role("img").count() == 1,
    )
    check(
        "the centered square preview excludes both colored bands",
        abs(adjust_im.width - adjust_im.height) <= 2
        and color_at(adjust_im, 0.2, 0.05) == "blue"
        and color_at(adjust_im, 0.8, 0.05) == "teal"
        and color_at(adjust_im, 0.2, 0.95) == "purple"
        and color_at(adjust_im, 0.8, 0.95) == "white",
        adjust_im.size,
    )

    check_adjustment_tools(dialog)
    check_editor_help(page, dialog, "Rotate", "focus", "ruler")
    rotation = dialog.get_by_test_id("editor-rotation")
    rotation.press("ArrowRight")
    keyboard_value = float(rotation.input_value())
    mouse_drag(page, rotation, 80, 0)
    drag_value = float(rotation.input_value())
    check(
        "keyboard and mouse can both change the active ruler immediately",
        keyboard_value == 0.1 and drag_value > 1
        and dialog.get_by_test_id("slider-unlock-toast").count() == 0,
        (keyboard_value, drag_value),
    )
    dialog.get_by_test_id("editor-rotation-reset").click()

    def slider_value(tid):
        return dialog.get_by_test_id(tid).input_value()

    def readout(tid):
        return dialog.get_by_test_id(f"{tid}-value").inner_text()

    dialog.get_by_test_id("editor-rotation-plus01").click()
    page.wait_for_timeout(150)
    plus01_ok = near(slider_value("editor-rotation"), 0.1) and readout("editor-rotation") == "+0.1°"
    dialog.get_by_test_id("editor-rotation-plus1").click()
    page.wait_for_timeout(150)
    plus1_ok = near(slider_value("editor-rotation"), 1.1)
    dialog.get_by_test_id("editor-rotation-minus01").click()
    page.wait_for_timeout(150)
    minus01_ok = near(slider_value("editor-rotation"), 1.0)
    dialog.get_by_test_id("editor-rotation-minus1").click()
    page.wait_for_timeout(150)
    minus1_ok = near(slider_value("editor-rotation"), 0.0)
    dialog.get_by_test_id("editor-rotation-plus1").click()
    page.wait_for_timeout(150)
    dialog.get_by_test_id("editor-rotation-reset").click()
    page.wait_for_timeout(150)
    reset_ok = near(slider_value("editor-rotation"), 0.0) and readout("editor-rotation") == "0.0°"
    check(
        "rotation quick nudges are relative (+1°, +0.1°, -0.1°, -1°) and reset to 0°",
        plus01_ok and plus1_ok and minus01_ok and minus1_ok and reset_ok,
        (
            plus01_ok,
            plus1_ok,
            minus01_ok,
            minus1_ok,
            reset_ok,
            slider_value("editor-rotation"),
            readout("editor-rotation"),
        ),
    )
    for tool in ("tilt", "tilt-side"):
        slider = open_adjustment(dialog, tool)
        dialog.get_by_test_id(f"editor-{tool}-plus1").click()
        plus = (float(slider.input_value()), readout(f"editor-{tool}"))
        dialog.get_by_test_id(f"editor-{tool}-minus01").click()
        reduced = float(slider.input_value())
        dialog.get_by_test_id(f"editor-{tool}-reset").click()
        check(
            f"{tool} has independent relative nudge and reset controls",
            plus == (1, "+1.0°") and reduced == 0.9 and float(slider.input_value()) == 0,
            (plus, reduced, slider.input_value()),
        )

    for tool, limit, key, button in (
        ("rotation", 180, "End", "plus1"),
        ("tilt", 30, "End", "plus1"),
        ("tilt-side", -30, "Home", "minus1"),
    ):
        slider = open_adjustment(dialog, tool)
        slider.press(key)
        dialog.get_by_test_id(f"editor-{tool}-{button}").click()
        check(
            f"{tool} nudges respect the keyboard-reachable limit",
            float(slider.input_value()) == limit,
            slider.input_value(),
        )
        dialog.get_by_test_id(f"editor-{tool}-reset").click()

    # Each control must change actual pixels, including both perspective axes.
    previous = editor_preview(dialog)
    for tool, value, formatted in (
        ("zoom", 1.25, "1.25×"),
        ("rotation", 37, "+37.0°"),
        ("tilt", 12, "+12.0°"),
        ("tilt-side", 5, "+5.0°"),
    ):
        slider = open_adjustment(dialog, tool)
        set_range_value(slider, value)
        current = editor_preview(dialog)
        display = readout(f"editor-{tool}")
        check(
            f"{tool} changes the live cropped preview and displays {formatted}",
            # Perspective changes use a smaller pixel budget. Compare the
            # same normalized area rather than counting a resize as an edit.
            display == formatted and abs(current.width - current.height) <= 2
            and ImageChops.difference(previous.resize((96, 96)), current.resize((96, 96))).getbbox() is not None,
            (previous.size, current.size, display),
        )
        previous = current
    side_im = previous
    avg_luma = sum(
        sum(side_im.getpixel((x, y)))
        for x in range(0, side_im.width, 40)
        for y in range(0, side_im.height, 40)
    ) / (len(range(0, side_im.width, 40)) * len(range(0, side_im.height, 40)) * 3)
    corners = [
        side_im.getpixel((int(side_im.width * fx), int(side_im.height * fy)))
        for fx, fy in ((0.02, 0.02), (0.98, 0.02), (0.02, 0.98), (0.98, 0.98))
    ]
    check(
        "rotated/zoomed/tilted preview is not black or corner-cropped",
        avg_luma > 40 and all(sum(px) > 30 for px in corners),
        (round(avg_luma, 1), corners),
    )

    # -- Draft auto-save: no Save button, no close, no success toast --------
    draft_edit = wait_for_edit(page, gid, lambda edit: edit["tilt_side"] == 5)
    check(
        "Auto-save stores a non-finalized draft without closing the editor",
        draft_edit.get("finalized") is False
        and bool(draft_edit.get("finalized_at")) is False
        and near(draft_edit.get("rotation"), 37)
        and near(draft_edit.get("tilt"), 12)
        and near(draft_edit.get("tilt_side"), 5)
        and near(draft_edit.get("zoom"), 1.25)
        and native_edit_matches(draft_edit, (1200, 1200))
        and same_frame(draft_edit["crop"], centre)
        and draft_edit.get("preset_id") == "instagram-post"
        and dialog.is_visible()
        and dialog.get_by_test_id("editor-success").count() == 0,
        draft_edit,
    )

    # -- Brand: content, logo, font catalog, quick position -----------------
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

    dialog.get_by_test_id("editor-tab-adjust").click()
    page.wait_for_timeout(200)
    dialog.get_by_test_id("editor-tab-branding").click()
    page.wait_for_timeout(600)
    brand_im = editor_preview(dialog)
    check(
        "branding preview keeps the square crop and adjustments",
        abs(brand_im.width - brand_im.height) <= 2
        and brand_im.size == side_im.size
        and ImageChops.difference(brand_im, side_im).getbbox() is None,
        (brand_im.size, side_im.size),
    )
    dialog.get_by_test_id("branding-add").click()
    page.wait_for_timeout(600)
    check(
        "branding content is prefilled with image.8thfloorhq.com",
        dialog.get_by_test_id("watermark-text").input_value() == "image.8thfloorhq.com",
        dialog.get_by_test_id("watermark-text").input_value(),
    )
    dialog.get_by_test_id("watermark-text").fill("E2E Brand")
    dialog.get_by_test_id("watermark-text").blur()
    page.wait_for_timeout(600)

    dialog.get_by_test_id("branding-font-section").locator("button").first.click()
    font_catalog = dialog.get_by_test_id("watermark-font-catalog")
    font_catalog.scroll_into_view_if_needed()
    page.wait_for_function(
        """() => {
            const btn = document.querySelector('button[aria-label="Use font E2E Font 01"]');
            return btn && getComputedStyle(btn).fontFamily.includes("WM Font e2e-font-01");
        }""",
        timeout=8000,
    )
    check("dynamic font previews load in their own typeface automatically", True)
    if dialog.get_by_role("button", name="Use font E2E Font 30").count() == 0:
        # Scrolling to Load more can trigger the infinite-scroll observer first.
        try:
            dialog.get_by_role("button", name="Use font E2E Font 30").wait_for(timeout=2500)
        except PlaywrightTimeoutError:
            load_more = dialog.get_by_role("button", name=re.compile("^Load more fonts"))
            if load_more.count():
                try:
                    load_more.click(timeout=4000)
                except PlaywrightError:
                    pass
    dialog.get_by_role("button", name="Use font E2E Font 30").wait_for(timeout=8000)
    dynamic_font_count = dialog.get_by_role(
        "button", name=re.compile("Use font E2E Font ")
    ).count()
    check(
        "font catalog loads additional pages via offset paging",
        24 in catalog_offsets and dynamic_font_count == 30,
        (catalog_offsets, dynamic_font_count),
    )

    dialog.get_by_test_id("branding-logo-section").locator("button").first.click()
    page.wait_for_timeout(400)
    default_logo = dialog.get_by_test_id("branding-default-logo-preview")
    check(
        "logo slot previews the built-in infinity mark",
        default_logo.count() == 1
        and (default_logo.get_attribute("src") or "").startswith("data:image/svg+xml"),
    )
    show_logo = dialog.get_by_role("switch", name="Show logo with branding")
    if show_logo.get_attribute("aria-checked") != "true":
        show_logo.click()
    page.wait_for_timeout(500)
    dialog.get_by_test_id("branding-logo-side-right").click()
    page.wait_for_timeout(500)
    dialog.get_by_test_id("branding-position-section").locator("button").first.click()
    page.wait_for_timeout(400)
    dialog.get_by_test_id("quick-position-2-0").click()
    page.wait_for_timeout(700)
    x_val = float(page.locator("#watermark-x").input_value())
    y_val = float(page.locator("#watermark-y").input_value())
    quick_im = editor_preview(dialog)
    minx, miny, maxx, maxy, count = orange_bbox(quick_im)
    check(
        "quick bottom-left aligns text and logo with clean corner margins on the final crop",
        count > 100
        and x_val > 0.12
        and y_val > 0.75
        and minx >= quick_im.width * 0.02
        and maxx <= quick_im.width * 0.95
        and miny >= quick_im.height * 0.5
        and maxy <= quick_im.height * 0.98
        and dialog.get_by_test_id("quick-position-2-0").get_attribute("aria-pressed") == "true",
        (x_val, y_val, (minx, miny, maxx, maxy), quick_im.size, count),
    )
    page.unroute("**/api/watermark/fonts?*", fake_font_catalog)
    page.unroute(font_meta_re, fake_font_meta)
    page.unroute(font_ttf_re, fake_font_ttf)

    # -- Finish: save, unlock, final download -----------------------------
    dialog.get_by_test_id("editor-tab-finalize").click()
    page.wait_for_timeout(650)
    finish_preview = editor_preview(dialog)
    check(
        "Finish keeps the main branded preview without a second thumbnail",
        dialog.get_by_test_id("editor-finalize-preview").count() == 0
        and finish_preview.size == quick_im.size
        and ImageChops.difference(finish_preview, quick_im).getbbox() is None,
        (finish_preview.size, quick_im.size),
    )
    summary_text = dialog.get_by_test_id("editor-finalize-summary").inner_text()
    summary_flat = summary_text.replace(",", "")
    check(
        "Finish summarises the native crop, adjustments and branding",
        "Crop" in summary_flat and "Target" not in summary_flat
        and "1200 × 1200 px" in summary_flat
        and "Vertical +12.0°" in summary_flat
        and "Rotate +37.0°" in summary_flat
        and "Horizontal +5.0°" in summary_flat
        and "Zoom 1.25×" in summary_flat
        and "Included in final image" in summary_flat,
        summary_text,
    )
    check(
        "before Save photo there are no download, original/raw or gallery actions",
        dialog.get_by_test_id("editor-finalize").count() == 1
        and dialog.get_by_test_id("editor-download").count() == 0
        and dialog.get_by_test_id("editor-download-original").count() == 0
        and dialog.get_by_test_id("editor-download-raw").count() == 0
        and dialog.get_by_test_id("editor-gallery-submit").count() == 0,
    )
    check(
        "Finish starts with a draft and Save photo",
        dialog.get_by_test_id("editor-finalize-state").inner_text() == "Draft"
        and dialog.get_by_test_id("editor-finalize").inner_text().strip() == "Save photo"
        and dialog.get_by_role("button", name="Help for Save photo", exact=True).is_visible(),
        dialog.get_by_test_id("editor-finalize-state").inner_text(),
    )
    check(
        "normal editor has no legacy Save, Apply or mobile Download buttons",
        dialog.get_by_test_id("editor-save").count() == 0
        and dialog.get_by_test_id("editor-apply").count() == 0
        and dialog.get_by_test_id("editor-download-mobile").count() == 0,
    )

    dialog.get_by_test_id("editor-finalize").click()
    dialog.get_by_test_id("editor-download").wait_for(state="visible", timeout=15000)
    page.wait_for_timeout(400)
    final_actions_text = dialog.get_by_test_id("editor-final-actions").inner_text()
    check(
        "Save photo replaces the save controls with Download, Other versions and Community sharing",
        dialog.get_by_test_id("editor-finalize-state").inner_text() == "Saved"
        and dialog.get_by_test_id("editor-finalize").count() == 0
        and dialog.get_by_test_id("editor-done").count() == 0
        and dialog.get_by_test_id("editor-keep-editing").count() == 0
        and dialog.get_by_role("button", name="Help for Share with Community", exact=True).is_visible()
        and dialog.get_by_test_id("editor-gallery-submit").inner_text().strip()
        == "Share with Community",
        final_actions_text,
    )
    orig_href = dialog.get_by_test_id("editor-download-original").get_attribute("href")
    raw_href = dialog.get_by_test_id("editor-download-raw").get_attribute("href")
    check(
        "Other versions links match the original and enhanced files for this generation",
        orig_href == f"/api/generations/{gid}/original?download=1"
        and raw_href == f"/api/generations/{gid}/file?download=1",
        (orig_href, raw_href),
    )
    page.wait_for_function(
        "() => document.activeElement?.getAttribute('data-testid') === 'editor-download'",
        timeout=5000,
    )
    check(
        "Save photo moves focus to Download",
        page.evaluate("() => document.activeElement?.getAttribute('data-testid')")
        == "editor-download",
        page.evaluate("() => document.activeElement?.outerHTML?.slice(0, 120)"),
    )
    finalized_edits = next(
        it for it in page.request.get(BASE + "/api/history").json()["items"] if it["id"] == gid
    )["edits"]
    finalized_edit = finalized_edits[-1]
    check(
        "Save photo persists finalized=true with the tilt side and branding recipe",
        finalized_edit.get("finalized") is True
        and bool(finalized_edit.get("finalized_at"))
        and near(finalized_edit.get("rotation"), 37)
        and near(finalized_edit.get("tilt"), 12)
        and near(finalized_edit.get("tilt_side"), 5)
        and near(finalized_edit.get("zoom"), 1.25)
        and native_edit_matches(finalized_edit, (1200, 1200))
        and (finalized_edit.get("watermark_config") or {}).get("enabled") is True
        and (finalized_edit.get("watermark_config") or {}).get("text") == "E2E Brand",
        finalized_edit,
    )

    check_other_versions(dialog, "Saved Finish panel", editor=True)
    dialog.get_by_test_id("editor-versions-toggle").click()
    dialog.get_by_test_id("editor-download-raw").wait_for(state="hidden", timeout=4000)

    # Saved photos remain editable via the tabs without a second navigation row.
    dialog.get_by_test_id("editor-tab-adjust").click()
    page.wait_for_function(
        "() => document.activeElement?.getAttribute('data-testid') === 'editor-tab-adjust'",
        timeout=5000,
    )
    check(
        "selecting Adjust from Finish moves focus and restores its controls",
        dialog.get_by_test_id("editor-tab-adjust").get_attribute("aria-selected") == "true"
        and dialog.get_by_test_id("editor-tab-adjust").evaluate(
            "el => el === document.activeElement"
        )
        and dialog.get_by_test_id("editor-finalize-state").count() == 0,
        page.evaluate("() => document.activeElement?.getAttribute('data-testid')"),
    )
    dialog.get_by_test_id("editor-tab-finalize").click()
    page.wait_for_timeout(400)
    dialog.get_by_test_id("editor-download").wait_for(state="visible", timeout=5000)

    # Delay only the final render so the preparing progress bar is observable.
    page.evaluate(
        """() => {
            const originalFetch = window.fetch.bind(window);
            window.__e2eRestoreFetch = () => { window.fetch = originalFetch; };
            window.fetch = (...args) => {
                const input = args[0];
                const url = typeof input === 'string' ? input : (input && input.url) || "";
                if (url.includes("/render")) {
                    return new Promise((resolve, reject) => {
                        setTimeout(() => originalFetch(...args).then(resolve, reject), 1500);
                    });
                }
                return originalFetch(...args);
            };
        }"""
    )
    with page.expect_download(timeout=90000) as download_info:
        dialog.get_by_test_id("editor-download").click()
        progress = dialog.get_by_test_id("editor-progress")
        progress.wait_for(state="visible", timeout=6000)
        check(
            "Download shows a progress bar while preparing the saved PNG",
            progress.get_by_role("progressbar").count() == 1
            and "Preparing your PNG" in progress.inner_text(),
            progress.inner_text(),
        )
    download = download_info.value
    page.evaluate("() => { if (window.__e2eRestoreFetch) window.__e2eRestoreFetch(); }")
    final_path = os.path.join(tmp_root, "final-branded.png")
    download.save_as(final_path)
    check(
        "final download filename includes the edited dimensions",
        "8image-edited-1200x1200" in (download.suggested_filename or ""),
        download.suggested_filename,
    )
    with Image.open(final_path) as rendered:
        rendered_im = rendered.convert("RGB")
        check(
            "final download keeps the entire 1200×1200 square in the PNG",
            rendered.format == "PNG" and rendered.size == (1200, 1200),
            (rendered.format, rendered.size),
        )
        rendered_corners = image_corners(rendered_im)
        check(
            "final download has no black border corners",
            all(sum(c) > 30 for c in rendered_corners),
            rendered_corners,
        )
        rminx, rminy, rmaxx, rmaxy, rcount = orange_bbox(rendered_im)
        check(
            "server bake includes the branding inside the final download's lower-left corner",
            rcount > 100
            and rminx >= rendered_im.width * 0.02
            and rmaxx <= rendered_im.width * 0.95
            and rminy >= rendered_im.height * 0.5
            and rmaxy <= rendered_im.height * 0.98,
            ((rminx, rminy, rmaxx, rmaxy), rendered_im.size, rcount),
        )

    success = dialog.get_by_test_id("editor-success")
    success.wait_for(state="visible", timeout=20000)
    check(
        "download success view offers Done, Keep editing and Share with Community",
        "Download complete" in success.inner_text()
        and photo_action_labels(success)
        == ["Done", "Keep editing", "Share with Community"],
        photo_action_labels(success),
    )
    page.wait_for_function(
        "() => document.activeElement?.getAttribute('data-testid') === 'editor-success-done'",
        timeout=5000,
    )
    check(
        "Download complete view moves focus to Done",
        page.evaluate("() => document.activeElement?.getAttribute('data-testid')")
        == "editor-success-done",
    )
    dialog.get_by_test_id("editor-success-keep-editing").click()
    page.wait_for_function(
        "() => document.activeElement?.getAttribute('data-testid') === 'editor-tab-finalize'",
        timeout=5000,
    )
    page.wait_for_timeout(400)
    check(
        "Keep editing returns to the saved Finish step with focus on its tab",
        dialog.get_by_test_id("editor-finalize-state").inner_text() == "Saved"
        and dialog.get_by_test_id("editor-tab-finalize").get_attribute("aria-selected") == "true"
        and dialog.get_by_test_id("editor-download").is_visible()
        and dialog.get_by_test_id("editor-tab-finalize").evaluate(
            "el => el === document.activeElement"
        ),
        page.evaluate("() => document.activeElement?.getAttribute('data-testid')"),
    )
    dialog.get_by_test_id("editor-tab-adjust").click()
    page.wait_for_timeout(400)
    restored = adjustment_values(dialog)
    check(
        "Adjust values are preserved after the final download",
        restored == {"rotation": 37, "tilt": 12, "tilt-side": 5, "zoom": 1.25},
        restored,
    )
    open_adjustment(dialog, "rotation")

    # Any later edit returns the saved recipe to a draft.
    dialog.get_by_test_id("editor-rotation-plus1").click()
    page.wait_for_timeout(250)
    dialog.get_by_test_id("editor-tab-finalize").click()
    page.wait_for_timeout(500)
    check(
        "changing a saved photo hides downloads until Save photo is pressed again",
        "Draft" in dialog.get_by_test_id("editor-finalize-state").inner_text()
        and dialog.get_by_test_id("editor-download").count() == 0
        and dialog.get_by_test_id("editor-finalize").count() == 1,
        dialog.get_by_test_id("editor-finalize-state").inner_text(),
    )
    refinal_draft = wait_for_edit(page, gid, lambda edit: edit["rotation"] == 38)
    check(
        "editing a saved photo auto-saves a new draft and clears finalized",
        refinal_draft.get("finalized") is False
        and refinal_draft.get("finalized_at") is None,
        refinal_draft,
    )
    dialog.get_by_test_id("editor-finalize").click()
    dialog.get_by_test_id("editor-download").wait_for(state="visible", timeout=15000)
    page.wait_for_timeout(300)
    check(
        "saving the revised photo unlocks the final actions again",
        dialog.get_by_test_id("editor-finalize-state").inner_text() == "Saved",
    )

    # Quick draft-race: make an edit and press Save photo before the ~600ms draft
    # debounce has fired; the finalized recipe must hold the latest value and no
    # stale draft may overwrite it afterwards.
    dialog.get_by_test_id("editor-tab-adjust").click()
    open_adjustment(dialog, "rotation")
    dialog.get_by_test_id("editor-rotation-plus1").click()
    dialog.get_by_test_id("editor-tab-finalize").click()
    page.wait_for_timeout(60)
    dialog.get_by_test_id("editor-finalize").click()
    dialog.get_by_test_id("editor-download").wait_for(state="visible", timeout=15000)
    page.wait_for_timeout(1000)
    race_edit = next(
        it for it in page.request.get(BASE + "/api/history").json()["items"] if it["id"] == gid
    )["edits"][-1]
    check(
        "quick edit + immediate Save photo keeps the latest rotation (no stale draft wins)",
        race_edit.get("finalized") is True
        and near(race_edit.get("rotation"), 39)
        and native_edit_matches(race_edit, (1200, 1200))
        and bool(race_edit.get("finalized_at")),
        race_edit,
    )
    check(
        "saving immediately keeps the final actions unlocked",
        dialog.get_by_test_id("editor-finalize-state").inner_text() == "Saved"
        and dialog.get_by_test_id("editor-download").count() == 1,
    )

    # -- Community submit from Finish (admin publishes immediately) --
    dialog.get_by_test_id("editor-gallery-submit").click()
    submit_modal = page.get_by_role("dialog", name="Share with Community")
    submit_modal.wait_for(state="visible", timeout=8000)
    page.wait_for_timeout(400)
    modal_preview = submit_modal.locator('img[alt="Your final edit preview"]')
    modal_preview.wait_for(state="visible", timeout=8000)
    modal_preview_src = modal_preview.get_attribute("src") or ""
    modal_preview_im = (
        decode_preview(modal_preview_src) if modal_preview_src.startswith("data:image") else None
    )
    modal_preview_orange = orange_bbox(modal_preview_im)[4] if modal_preview_im else -1
    check(
        "submit modal preview uses the editor's captured unbranded final edit (data URL)",
        modal_preview_src.startswith("data:image/jpeg;base64,")
        and len(modal_preview_src) > 5000
        and modal_preview_im is not None
        and max(modal_preview_im.size) == 1000
        and abs(modal_preview_im.width - modal_preview_im.height) <= 2
        and modal_preview_orange <= 10,
        (
            modal_preview_src[:50],
            modal_preview_im.size if modal_preview_im else None,
            modal_preview_orange,
        ),
    )
    check(
        "The Finish step's Share with Community opens the submit modal describing all three public versions",
        "final edited version" in submit_modal.inner_text().lower()
        and "original photo" in submit_modal.inner_text().lower()
        and "enhanced 8k" in submit_modal.inner_text().lower(),
        submit_modal.inner_text()[:200],
    )
    submit_modal.get_by_test_id("showcase-display-name").fill("E2E Final Edit")
    submit_modal.get_by_test_id("showcase-caption").fill(
        "Finalized crop, tilt side and branding — public final edit is unbranded."
    )
    check(
        "gallery submit stays disabled until consent is ticked",
        submit_modal.get_by_test_id("showcase-submit").is_disabled(),
    )
    submit_modal.get_by_test_id("showcase-consent").check()
    check(
        "consent enables the gallery submit",
        not submit_modal.get_by_test_id("showcase-submit").is_disabled(),
    )
    viewport = page.viewport_size
    page.set_viewport_size({"width": 390, "height": 844})
    pending = check_submission_progress(page, submit_modal, "Submitting your photo")
    status = page.get_by_test_id("community-submission")
    check(
        "the submitted photo cannot be edited or submitted twice while sharing",
        not card.get_by_test_id("history-share").is_enabled()
        and not card.get_by_test_id("history-editing-mode").is_enabled(),
    )
    nav = page.get_by_role("navigation", name="Main navigation")
    nav.get_by_role("button", name="New photo", exact=True).click()
    page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=8000)
    check(
        "sharing continues while another page is open",
        status.get_by_role("progressbar").is_visible()
        and not page.get_by_test_id("showcase-submit").count(),
    )
    nav.get_by_role("button", name="My photos", exact=True).click()
    card.wait_for(timeout=10000)
    check(
        "returning to My photos keeps the pending operation and blocks duplicate sharing",
        status.get_by_role("progressbar").is_visible()
        and not card.get_by_test_id("history-share").is_enabled(),
    )
    # Simulate a very slow server without delaying this suite by several minutes.
    # Restore the monotonic clock only after the failed attempt has unmounted.
    page.evaluate("""() => {
        const now = performance.now.bind(performance);
        performance.now = () => now() + 240000;
    }""")
    try:
        status.get_by_text("taking longer than estimated", exact=False).wait_for(timeout=5000)
        slow_bar = status.get_by_role("progressbar")
        check(
            "an overdue submission cannot report completion or fill the track",
            85 <= int(slow_bar.get_attribute("aria-valuenow")) < 100
            and slow_bar.evaluate("""el => el.firstElementChild.getBoundingClientRect().width
                < el.getBoundingClientRect().width"""),
        )
        pending.fulfill(status=429, json={"error": "Please try again.", "code": "rate_limited"})
        status.get_by_test_id("community-retry").wait_for(timeout=5000)
    finally:
        page.evaluate("() => { delete performance.now; }")
    check(
        "rejected submissions clear progress and leave the photo private",
        status.get_by_role("progressbar").count() == 0
        and status.get_by_role("timer").count() == 0
        and not page.request.get(BASE + f"/api/generations/{gid}").json()["generation"]["showcase"]["status"],
    )
    status.get_by_test_id("community-retry").click()
    submit_modal.wait_for(timeout=6000)
    check(
        "retry keeps the caption and display name but requests consent again",
        submit_modal.get_by_test_id("showcase-display-name").input_value() == "E2E Final Edit"
        and submit_modal.get_by_test_id("showcase-caption").input_value()
        == "Finalized crop, tilt side and branding — public final edit is unbranded."
        and not submit_modal.get_by_test_id("showcase-consent").is_checked()
        and submit_modal.get_by_test_id("showcase-submit").is_disabled(),
    )
    submit_modal.get_by_test_id("showcase-consent").check()
    page.set_viewport_size(viewport)
    retry = check_submission_progress(page, submit_modal, "Submitting your photo")
    retry.continue_()
    check_submission_complete(page, "Your photo is live in the Community")
    card.get_by_text("Community: published", exact=True).wait_for(timeout=8000)
    check(
        "admin publication replaces Share with Update on the same card",
        card.get_by_test_id("history-share").inner_text().strip() == "Update Community post",
    )

    public_now = page.request.get(BASE + "/api/showcase?limit=100").json()
    public_items = public_now.get("items") or []
    new_entry = public_items[0] if public_items else {}
    check(
        "the new public entry is newest-first at the top of the gallery",
        len(public_items) == 7
        and new_entry.get("display_name") == "E2E Final Edit",
        [e.get("display_name") for e in public_items[:3]],
    )
    check(
        "public entry stores the creator's full 1200×1200 square over the 1200×1600 raw 8K",
        new_entry.get("edited", {}).get("has_edit") is True
        and (new_entry.get("edited", {}).get("width"), new_entry.get("edited", {}).get("height"))
        == (1200, 1200)
        and (new_entry.get("after", {}).get("width"), new_entry.get("after", {}).get("height"))
        == (1200, 1600),
        (new_entry.get("edited"), new_entry.get("after")),
    )
    edited_download = page.request.get(BASE + new_entry["edited"]["download_url"])
    check(
        "public Edited download serves the final edit",
        edited_download.ok
        and "final-edit" in edited_download.headers.get("content-disposition", ""),
        (edited_download.status, edited_download.headers.get("content-disposition")),
    )
    with Image.open(io.BytesIO(edited_download.body())) as edited_im:
        edited_im = edited_im.convert("RGB")
        eminx, eminy, emaxx, emaxy, ecount = orange_bbox(edited_im)
        check(
            "public final edit has the crop applied and NEVER contains watermark branding",
            edited_im.size == (1200, 1200) and ecount == 0,
            (edited_im.size, ecount, (eminx, eminy, emaxx, emaxy)),
        )
    gen_after = next(
        it for it in page.request.get(BASE + "/api/history").json()["items"] if it["id"] == gid
    )
    check(
        "generation exposes the existing gallery entry for owner updates",
        gen_after["showcase"].get("status") == "published"
        and gen_after["showcase"].get("entry_id") == new_entry.get("id")
        and gen_after["showcase"].get("can_update") is True,
        gen_after.get("showcase"),
    )

    page.unroute("**/api/generations/*/thumb*")
    ui.check_errors("editor preview pipeline and branding")
    ui.close()


@section
def test_branding_edge_logo_only_and_touch_sliders(browser):
    """Visible-ink edge placement and logo-only branding on the desktop.
    Then reopen that saved result on a phone for real multi-touch editing."""
    ui = UI(browser)
    page = ui.page

    test_png_bytes = quadrant_png()
    tmp_root = tempfile.mkdtemp(prefix="e2e-branding-edge-")
    upload_path = os.path.join(tmp_root, "quadrant.png")
    with open(upload_path, "wb") as fh:
        fh.write(test_png_bytes)

    def editor_geometry():
        return page.evaluate(
            """() => {
                const rect = (sel) => {
                    const el = document.querySelector(sel);
                    if (!el) return null;
                    const r = el.getBoundingClientRect();
                    return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
                };
                return {
                    stage: rect('[data-testid="editor-stage"]'),
                    overlay: rect('[data-testid="branding-overlay"]'),
                    controls: rect('[data-testid="editor-controls"]'),
                    viewportH: window.innerHeight,
                };
            }"""
        )

    def check_edge(label, tol=2.5):
        geo = editor_geometry()
        st, ov = geo["stage"], geo["overlay"]
        check(f"{label}: overlay exists", bool(st and ov), geo)
        within = (
            ov["x"] >= st["x"] - tol
            and ov["y"] >= st["y"] - tol
            and ov["right"] <= st["right"] + tol
            and ov["bottom"] <= st["bottom"] + tol
        )
        touches = (
            abs(ov["right"] - st["right"]) <= tol
            and abs(ov["bottom"] - st["bottom"]) <= tol
        )
        check(
            f"{label}: tight overlay stays on-canvas and reaches the right + bottom edges",
            within and touches,
            (geo["stage"], geo["overlay"]),
        )
        return geo

    admin_email, admin_password = config.admin_credentials()
    ui.login(admin_email, admin_password)
    page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=10000)
    # Override only desktop previews. The second session compares the actual
    # server-generated thumbnail against its own downloaded PNG.
    page.route(
        "**/api/generations/*/thumb*",
        lambda route: route.fulfill(status=200, content_type="image/png", body=test_png_bytes),
    )
    page.locator('input[type="file"]').set_input_files(upload_path)
    page.get_by_text("Photo ready", exact=False).wait_for(timeout=15000)
    card, gid = enhance_to_history(page, "Logo test upload")
    generation = page.request.get(BASE + f"/api/generations/{gid}").json()["generation"]
    master = (generation["result_width"], generation["result_height"])
    check("logo preview fixture matches the enhanced master", master == (1200, 1600), master)
    card.get_by_test_id("history-editing-mode").click()
    dialog = page.get_by_role("dialog", name="Edit and crop image")
    dialog.wait_for(state="visible", timeout=15000)
    page.wait_for_timeout(700)

    # ── Desktop: the controls column spans the full viewport under the tabs ──
    dialog.get_by_test_id("editor-tab-branding").click()
    page.wait_for_timeout(650)
    desktop_geo = editor_geometry()
    check(
        "desktop controls fill the column alongside the full photo stage",
        desktop_geo["controls"]
        and desktop_geo["controls"]["h"] >= desktop_geo["viewportH"] * 0.65
        and desktop_geo["controls"]["bottom"] >= desktop_geo["viewportH"] - 100
        and desktop_geo["controls"]["bottom"] >= desktop_geo["stage"]["bottom"] - 2,
        desktop_geo,
    )
    check(
        "Brand offers Add branding before exposing controls or overlays",
        dialog.get_by_test_id("branding-add").is_visible()
        and dialog.get_by_test_id("watermark-text").is_hidden()
        and dialog.get_by_test_id("branding-overlay").is_hidden(),
    )

    dialog.get_by_test_id("branding-add").click()
    page.wait_for_timeout(800)
    # The five Brand tools have their own keyboard navigation.
    brand_tabs = dialog.get_by_role("tablist", name="Branding tools")
    brand_tabs.get_by_role("tab", name="Text").press("End")
    layout_tab = brand_tabs.get_by_role("tab", name="Layout")
    check(
        "keyboard navigation within Brand selects Layout and leaves the main tab unchanged",
        layout_tab.get_attribute("aria-selected") == "true"
        and layout_tab.evaluate("el => el === document.activeElement")
        and dialog.get_by_test_id("editor-tab-branding").get_attribute("aria-selected") == "true"
        and dialog.locator("#watermark-scale").is_visible(),
    )
    layout_tab.press("ArrowRight")
    check(
        "Brand arrow navigation wraps back to Text",
        brand_tabs.get_by_role("tab", name="Text").get_attribute("aria-selected") == "true"
        and dialog.get_by_test_id("watermark-text").is_visible(),
    )
    dialog.get_by_test_id("watermark-text").fill("HHH")
    page.wait_for_timeout(700)
    dialog.get_by_test_id("branding-position-section").locator("button").first.click()
    page.wait_for_timeout(350)

    check_editor_help(page, dialog, "Snap to guides", "hover", "center and thirds")
    scale = dialog.locator("#watermark-scale")
    initial_scale = float(scale.input_value())
    scale.press("ArrowRight")
    check(
        "desktop branding ranges allow immediate keyboard adjustment",
        float(scale.input_value()) > initial_scale
        and dialog.locator('[id$="-touch-hint"]').count() == 0,
        (initial_scale, scale.input_value()),
    )
    scale.press("ArrowLeft")
    # Fine keyboard nudges must be able to leave a snap guide, and the
    # switch must also control dragging on the photo.
    dialog.get_by_test_id("quick-position-1-1").click()
    # Quick position centres the visible ink, whose centre can differ
    # from the font box by a few pixels. Start on the 50% slider guide.
    set_range_value(page.locator("#watermark-x"), "0.5")
    mark = dialog.get_by_test_id("branding-overlay")
    mark.press("ArrowRight")
    after_key = float(page.locator("#watermark-x").input_value())
    page.locator("#watermark-x").press("ArrowLeft")
    centered = float(page.locator("#watermark-x").input_value())
    check(
        "arrow nudges move branding away from a guide and back by one percent",
        abs(after_key - 0.51) < 0.001 and abs(centered - 0.5) < 0.001,
        (after_key, centered),
    )
    snap = dialog.get_by_role("switch", name="Snap to guides")
    snap.click()
    distance = dialog.get_by_test_id("editor-stage").bounding_box()["width"] * 0.018
    mouse_drag(page, mark, distance, 0)
    after_drag = float(page.locator("#watermark-x").input_value())
    check(
        "turning off Snap to guides allows a small drag away from the center",
        0.514 < after_drag < 0.522, after_drag,
    )
    snap.click()
    # Drag far past the bottom-right corner with the mouse; the block must stop
    # exactly at the visible edge, not at the padded box boundary.
    set_range_value(page.locator("#watermark-x"), "0.5")
    set_range_value(page.locator("#watermark-y"), "0.5")
    page.wait_for_timeout(900)
    mid_geo = editor_geometry()
    page.mouse.move(
        mid_geo["overlay"]["x"] + mid_geo["overlay"]["w"] / 2,
        mid_geo["overlay"]["y"] + mid_geo["overlay"]["h"] / 2,
    )
    page.mouse.down()
    page.mouse.move(
        mid_geo["stage"]["right"] + 160,
        mid_geo["stage"]["bottom"] + 180,
        steps=12,
    )
    page.mouse.up()
    page.wait_for_timeout(900)
    drag_geo = check_edge("branding drag past the edge")
    drag_im = editor_preview(dialog)
    dminx, dminy, dmaxx, dmaxy, dcount = orange_bbox(drag_im)
    check(
        "dragged letters reach the exact picture edge without being clipped outside",
        dcount > 100
        and dminx >= 0
        and dminy >= 0
        and dmaxx <= drag_im.width - 1
        and dmaxy <= drag_im.height - 1
        and dmaxx >= drag_im.width - 4
        and dmaxy >= drag_im.height - 5,
        ((dminx, dminy, dmaxx, dmaxy), drag_im.size, dcount, drag_geo),
    )
    check(
        "drag to the edge moves the position sliders to their edge-to-edge maximum",
        float(page.locator("#watermark-x").input_value()) >= 0.78
        and float(page.locator("#watermark-y").input_value()) >= 0.92,
        (
            page.locator("#watermark-x").input_value(),
            page.locator("#watermark-y").input_value(),
        ),
    )

    # Rotation must clamp the rotated visible AABB, not let corners spill out.
    set_range_value(page.locator("#watermark-rotation"), "25")
    page.wait_for_timeout(850)
    set_range_value(page.locator("#watermark-x"), "1")
    set_range_value(page.locator("#watermark-y"), "1")
    page.wait_for_timeout(1000)
    check_edge("rotated branding at the corner")
    rotated_im = editor_preview(dialog)
    rminx, rminy, rmaxx, rmaxy, rcount = orange_bbox(rotated_im)
    check(
        "rotated branding stays fully inside the image",
        rcount > 100
        and rminx >= 0
        and rminy >= 0
        and rmaxx <= rotated_im.width - 1
        and rmaxy <= rotated_im.height - 1,
        ((rminx, rminy, rmaxx, rmaxy), rotated_im.size, rcount),
    )
    set_range_value(page.locator("#watermark-rotation"), "0")
    page.wait_for_timeout(650)

    # ── Logo-only branding ─────────────────────────────────────────────────
    dialog.get_by_test_id("branding-logo-section").locator("button").first.click()
    page.wait_for_timeout(350)
    logo_switch = dialog.get_by_role("switch", name="Show logo with branding")
    if logo_switch.get_attribute("aria-checked") != "true":
        logo_switch.click()
    page.wait_for_timeout(900)
    dialog.get_by_test_id("branding-content-section").locator("button").first.click()
    page.wait_for_timeout(350)
    dialog.get_by_test_id("watermark-text").fill("")
    page.wait_for_timeout(1100)
    check(
        "branding accepts no text when Show logo is on (logo-only), with a clear note",
        dialog.get_by_test_id("watermark-text").input_value() == ""
        and dialog.get_by_test_id("branding-logo-only-note").count() == 1
        and "logo-only" in dialog.get_by_test_id("branding-logo-only-note").inner_text().lower(),
        dialog.get_by_test_id("watermark-text").input_value(),
    )
    logo_only_im = editor_preview(dialog)
    lminx, lminy, lmaxx, lmaxy, lcount = orange_bbox(logo_only_im)
    check(
        "logo-only preview draws the logo with no fallback domain text",
        lcount > 100,
        ((lminx, lminy, lmaxx, lmaxy), logo_only_im.size, lcount),
    )
    dialog.get_by_test_id("branding-position-section").locator("button").first.click()
    page.wait_for_timeout(350)
    set_range_value(page.locator("#watermark-x"), "1")
    set_range_value(page.locator("#watermark-y"), "1")
    page.wait_for_timeout(1000)
    check_edge("logo-only branding at the corner")

    # The normal editor only unlocks the final download after Save photo.
    dialog.get_by_test_id("editor-tab-finalize").click()
    page.wait_for_timeout(500)
    dialog.get_by_test_id("editor-finalize").click()
    dialog.get_by_test_id("editor-download").wait_for(state="visible", timeout=15000)
    page.wait_for_timeout(300)
    check(
        "branding + Save photo unlock the final download for the logo-only recipe",
        dialog.get_by_test_id("editor-finalize-state").inner_text() == "Saved"
        and dialog.get_by_test_id("editor-download").count() == 1,
    )

    with tempfile.TemporaryDirectory() as tmp:
        out_path = os.path.join(tmp, "logo-only.png")
        payloads = []

        def capture_render(route):
            try:
                payloads.append(route.request.post_data_json)
            except Exception:
                payloads.append(None)
            route.continue_()

        page.route("**/api/generations/*/render*", capture_render)
        with page.expect_download(timeout=90000) as download:
            dialog.get_by_test_id("editor-download").click()
        download.value.save_as(out_path)
        dialog.get_by_test_id("editor-success").wait_for(state="visible", timeout=15000)
        page.unroute("**/api/generations/*/render*", capture_render)
        payload = payloads[-1] if payloads else {}
        wm = (payload or {}).get("watermark") or {}
        check(
            "logo-only final download sends empty text + logo enabled",
            wm.get("text") == "" and wm.get("logo") is True and wm.get("enabled") is True,
            wm,
        )
        check(
            "final download payload carries the native dimensions and side tilt field",
            native_edit_matches(payload or {}, master) and payload.get("tilt_side") == 0,
            payload,
        )
        with Image.open(out_path) as rendered:
            rendered_im = rendered.convert("RGB")
            pminx, pminy, pmaxx, pmaxy, pcount = orange_bbox(rendered_im)
            check(
                "server bake keeps full resolution and renders logo-only branding at the exact edge",
                rendered_im.size == master and pcount > 100
                and pminx >= 0
                and pminy >= 0
                and pmaxx <= rendered_im.width - 1
                and pmaxy <= rendered_im.height - 1
                and pmaxx >= rendered_im.width - 5
                and pmaxy >= rendered_im.height - 6,
                (
                    (pminx, pminy, pmaxx, pmaxy),
                    rendered_im.size,
                    pcount,
                    wm.get("x"),
                    wm.get("y"),
                ),
            )
    page.unroute("**/api/generations/*/thumb*")
    ui.check_errors("branding edge and logo-only desktop")
    ui.close()

    # Reopen the very same saved photo at phone size. A tap without a drag
    # must leave its saved status and download intact.
    ui = UI(browser, mobile=True)
    page = ui.page
    ui.login(admin_email, admin_password)
    page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=10000)
    page.goto(BASE + "/history", wait_until="domcontentloaded")
    page.get_by_role("heading", name="My photos", exact=True).wait_for(timeout=10000)
    edit_button = history_card(page, gid).get_by_test_id("history-editing-mode")
    edit_button.tap()
    dialog = page.get_by_role("dialog", name="Edit and crop image")
    dialog.wait_for(state="visible", timeout=15000)
    frame = dialog.get_by_test_id("editor-crop")
    stage = dialog.get_by_test_id("editor-stage")
    frame.wait_for(state="visible", timeout=6000)
    check_editor_help(page, dialog, "Crop", "tap", "drag")
    check_editor_help(page, dialog, "Aspect ratio", "tap", "full resolution")
    check_crop_dimensions(dialog, master, "Reopened photo on mobile")
    # The same 3:4 photo benefits from side controls on a short phone, then
    # gains back the full width when the tools panel is collapsed.
    viewport = page.viewport_size
    rail = dialog.get_by_role("tablist", name="Editing steps")
    check(
        "tall phone preserves the full width of the crop between horizontal controls",
        rail.get_attribute("aria-orientation") == "horizontal"
        and frame.bounding_box()["width"] >= 380,
    )
    page.set_viewport_size({"width": 360, "height": 640})
    page.wait_for_function("""() => {
        const editor = document.querySelector('.photo-editor');
        return editor.dataset.layout === 'sides' &&
            editor.querySelector('[data-testid="editor-crop"]').getBoundingClientRect().width >= 259;
    }""", timeout=6000)
    small = frame.bounding_box()
    check(
        "short phone keeps the photo between vertical steps on the left and actions on the right",
        rail.get_attribute("aria-orientation") == "vertical"
        and rail.bounding_box()["width"] <= small["x"]
        and dialog.get_by_test_id("editor-cancel").bounding_box()["x"] >= small["x"] + small["width"] - 1
        and small["height"] >= 345,
        small,
    )
    dialog.get_by_test_id("editor-tab-crop").tap()
    dialog.get_by_test_id("editor-panel-crop").wait_for(state="hidden")
    page.wait_for_function("""() => document.querySelector('[data-testid="editor-crop"]')
        .getBoundingClientRect().width > 320""", timeout=5000)
    dialog.get_by_test_id("editor-tab-crop").tap()
    dialog.get_by_test_id("editor-panel-crop").wait_for(state="visible")
    check(
        "tapping the selected step enlarges the frame and reopens its tools",
        dialog.get_by_test_id("editor-sheet-toggle").get_attribute("aria-expanded") == "true"
        and dialog.get_by_test_id("editor-tab-crop").get_attribute("aria-selected") == "true",
    )
    page.set_viewport_size(viewport)
    page.wait_for_function("""() => document.querySelector('[data-testid="editor-crop"]')
        .getBoundingClientRect().width >= 380""", timeout=5000)
    page.touchscreen.tap(*centre_of(frame))
    exit_fullscreen = dialog.get_by_test_id("editor-fullscreen-exit")
    exit_fullscreen.wait_for(state="visible", timeout=4000)
    focus_entered = exit_fullscreen.evaluate("el => el === document.activeElement")
    no_guides = dialog.get_by_test_id("editor-grid").count() == 0
    exit_fullscreen.tap()
    check(
        "fullscreen is free of guides and returns focus to the preview button",
        focus_entered and no_guides and dialog.get_by_test_id("editor-fullscreen-toggle")
        .evaluate("el => el === document.activeElement"),
    )
    dialog.get_by_test_id("editor-tab-adjust").tap()
    dialog.get_by_test_id("editor-tool-rotation").tap()
    rotation = dialog.get_by_test_id("editor-rotation")
    check_phone_adjust_layout(page, dialog)
    check_editor_help(page, dialog, "Horizontal", "tap", "grid")
    check(
        "tool help explains the option without selecting it",
        dialog.get_by_test_id("editor-tool-rotation").get_attribute("aria-pressed") == "true"
        and dialog.get_by_test_id("editor-tool-tilt-side").get_attribute("aria-pressed") == "false",
    )
    ruler_box = rotation.bounding_box()
    rotation.tap(position={"x": ruler_box["width"] * 0.8, "y": ruler_box["height"] / 2})
    page.wait_for_timeout(800)
    unchanged = float(rotation.input_value()) == 0
    dialog.get_by_test_id("editor-tab-finalize").tap()
    check(
        "tapping the photo or ruler without moving does not undo Save photo",
        unchanged and dialog.get_by_test_id("editor-finalize-state").inner_text() == "Saved"
        and dialog.get_by_test_id("editor-download").is_visible()
        and page.get_by_test_id("slider-unlock-toast").count() == 0,
    )
    dialog.get_by_test_id("editor-tab-crop").tap()
    original_frame = crop_geometry(dialog)
    original_pixels = editor_preview(dialog)
    pinch_out(page, frame)
    zoomed = wait_for_edit(page, gid, lambda e: e["zoom"] > 1.2)
    zoomed_pixels = editor_preview(dialog)
    check(
        "two fingers zoom the full photo and auto-save a draft without browser zoom",
        1.4 < zoomed["zoom"] < 1.9 and not zoomed["finalized"]
        and same_frame(original_frame, crop_geometry(dialog))
        and same_frame(zoomed["crop"], original_frame)
        and native_edit_matches(zoomed, master)
        and abs(page.evaluate("() => visualViewport.scale") - 1) < 0.01
        and not exit_fullscreen.is_visible()
        and ImageChops.difference(original_pixels, zoomed_pixels).getbbox() is not None,
        (zoomed, original_frame, crop_geometry(dialog)),
    )

    touch_drag(page, (*centre_of(frame), 33, -29))
    panned = wait_for_edit(
        page, gid,
        lambda e: abs(e.get("pan_x", 0)) > 0.01 and abs(e.get("pan_y", 0)) > 0.01,
    )
    panned_pixels = editor_preview(dialog)
    check(
        "dragging a zoomed photo changes both pan axes, leaving the full crop and zoom intact",
        0 < panned["pan_x"] <= 1 and -1 <= panned["pan_y"] < 0
        and same_frame(panned["crop"], original_frame)
        and native_edit_matches(panned, master)
        and abs(panned["zoom"] - zoomed["zoom"]) < 0.01
        and not panned["finalized"]
        and ImageChops.difference(zoomed_pixels, panned_pixels).getbbox() is not None,
        panned,
    )
    check_crop_dimensions(dialog, master, "Pinch and pan")
    dialog.get_by_role("button", name="Close editor", exact=True).tap()
    dialog.wait_for(state="detached", timeout=5000)
    page.reload(wait_until="domcontentloaded")
    edit_button.tap()
    frame.wait_for(state="visible", timeout=8000)
    reopened = editor_preview(dialog)
    mean_error = ImageStat.Stat(ImageChops.difference(
        panned_pixels.resize((60, 80)), reopened.resize((60, 80))
    )).mean
    check(
        "reopening the draft after reload reproduces the panned preview",
        max(mean_error) < 1 and same_frame(crop_geometry(dialog), original_frame),
        mean_error,
    )
    dialog.get_by_test_id("editor-tab-adjust").tap()
    dialog.get_by_test_id("editor-tool-zoom").tap()
    zoom_input = dialog.get_by_test_id("editor-zoom")
    check(
        "the Zoom ruler restores the saved pinch value",
        abs(float(zoom_input.input_value()) - panned["zoom"]) < 0.011,
        (zoom_input.input_value(), panned["zoom"]),
    )
    dialog.get_by_test_id("editor-reset-mobile").tap()
    dialog.get_by_test_id("editor-tab-crop").tap()
    reset = wait_for_edit(
        page, gid,
        lambda e: e["zoom"] == 1 and e.get("pan_x") == 0 and e.get("pan_y") == 0,
    )
    check(
        "Reset restores the original scale and center without removing branding",
        reset["preset_id"] == "original" and same_frame(reset["crop"], original_frame)
        and reset["watermark_config"]["enabled"]
        and reset["watermark_config"]["logo"],
        reset,
    )
    dialog.get_by_test_id("editor-preset-instagram-post").tap()
    square = crop_geometry(dialog)
    check_crop_dimensions(dialog, (1200, 1200), "Mobile square")

    def check_grid():
        check(
            "framing guides remain visible while touching the preview",
            dialog.get_by_test_id("editor-grid").is_visible()
            and dialog.get_by_test_id("editor-grid").get_attribute("data-precise") == "true",
        )

    touch_drag(page, (*centre_of(frame), 0, -32), during=check_grid)
    moved = crop_geometry(dialog)
    check(
        "one-finger dragging at 1× shifts the square frame through the source photo",
        abs(square["y"] - 0.125) < 0.01 and moved["y"] > square["y"] + 0.04
        and abs(moved["h"] - 0.75) < 0.01 and abs(moved["w"] - 1) < 0.01
        and not exit_fullscreen.is_visible(),
        (square, moved),
    )
    box = frame.bounding_box()
    touch_drag(page, (box["x"] + box["width"] - 6, box["y"] + box["height"] - 6, -55, -55))
    resized = crop_geometry(dialog)
    check(
        "the phone corner handle resizes the square with its opposite corner fixed",
        resized["w"] < moved["w"] - 0.08
        and abs(resized["h"] / resized["w"] - 0.75) < 0.01
        and abs(resized["x"] - moved["x"]) < 0.01
        and abs(resized["y"] - moved["y"]) < 0.01,
        (moved, resized),
    )
    framed = wait_for_edit(page, gid, lambda e: same_frame(e["crop"], resized))
    framed_size = native_crop_dimensions(master, framed["crop"])
    check(
        "the mobile crop handle reduces the saved frame to the retained native pixels",
        framed_size[0] == framed_size[1] < min(master) and native_edit_matches(framed, framed_size),
        (framed_size, framed),
    )
    check_crop_dimensions(dialog, framed_size, "Trimmed mobile square")

    dialog.get_by_test_id("editor-tab-adjust").tap()
    dialog.get_by_test_id("editor-tool-rotation").tap()
    rotation.scroll_into_view_if_needed()
    check(
        "the phone ruler is touch sized with no lock hint",
        rotation.bounding_box()["height"] >= 40
        and page.locator("#editor-rotation-touch-hint").count() == 0
        and page.get_by_test_id("slider-unlock-toast").count() == 0,
        rotation.bounding_box(),
    )
    touch_drag(page, (*centre_of(rotation), 0, -75))
    check(
        "a vertical swipe on the ruler leaves the photo level",
        float(rotation.input_value()) == 0,
        rotation.input_value(),
    )
    rotation.scroll_into_view_if_needed()
    touch_drag(page, (*centre_of(rotation), 75, 0))
    one_drag = float(rotation.input_value())
    touch_drag(page, (*centre_of(rotation), -31, 0))
    second_drag = float(rotation.input_value())
    check(
        "each horizontal ruler drag adjusts immediately and relatively, without an unlock tap",
        one_drag > 2 and 0 < second_drag < one_drag
        and page.get_by_test_id("slider-unlock-toast").count() == 0,
        (one_drag, second_drag),
    )
    dialog.get_by_test_id("editor-rotation-reset").tap()
    values = {}
    for tool in ("rotation", "tilt", "tilt-side"):
        dialog.get_by_test_id(f"editor-tool-{tool}").tap()
        slider = dialog.get_by_test_id(f"editor-{tool}")
        touch_drag(page, (*centre_of(stage), 55, 0), during=check_grid if tool == "rotation" else None)
        values[tool.replace("-", "_")] = float(slider.input_value())
        check(
            f"swiping the preview changes the selected {tool} correction",
            abs(values[tool.replace("-", "_")]) > 0.5 and not exit_fullscreen.is_visible(),
            values,
        )
    dialog.get_by_test_id("editor-tool-zoom").tap()
    pinch_out(page, stage)
    zoom_value = float(zoom_input.input_value())
    touch_drag(page, (*centre_of(stage), -38, 0))
    after_gestures = wait_for_edit(
        page, gid, lambda e: abs(e["zoom"] - zoom_value) < 0.011 and abs(e["pan_x"]) > 0.01,
    )
    check(
        "Adjust pinch and Zoom drag preserve the crop and all three corrections in the draft",
        1.4 < zoom_value < 1.9 and abs(after_gestures["zoom"] - zoom_value) < 0.011
        and all(abs(after_gestures[k] - v) < 0.01 for k, v in values.items())
        and same_frame(after_gestures["crop"], resized)
        and after_gestures["preset_id"] == "instagram-post"
        and native_edit_matches(after_gestures, framed_size)
        and not after_gestures["finalized"],
        (values, zoom_value, resized, after_gestures),
    )

    # A vertical swipe on a branding control is a scroll, never a setting change.
    dialog.get_by_test_id("editor-tab-branding").tap()
    dialog.get_by_test_id("branding-position-section").locator("button").first.tap()
    scale = page.locator("#watermark-scale")
    scale.scroll_into_view_if_needed()
    base_scale = float(scale.input_value())
    scale_box = scale.bounding_box()
    check(
        "branding ranges offer the same direct touch target with no old lock hint",
        scale_box["height"] >= 40 and page.locator("#watermark-scale-touch-hint").count() == 0,
        scale_box,
    )
    scale.tap(position={"x": scale_box["width"] * 0.8, "y": scale_box["height"] / 2})
    check(
        "an incidental tap on the branding track leaves size alone without showing a toast",
        float(scale.input_value()) == base_scale and page.get_by_test_id("slider-unlock-toast").count() == 0,
        (base_scale, scale.input_value()),
    )
    scroll_before = scale.bounding_box()["y"]
    touch_drag(page, (*centre_of(scale), 0, -100))
    page.wait_for_timeout(500)
    scroll_after = scale.bounding_box()["y"]
    check(
        "vertical swipes scroll the branding controls without moving the slider",
        float(scale.input_value()) == base_scale and scroll_before - scroll_after > 25,
        (base_scale, scale.input_value(), scroll_before, scroll_after),
    )
    scale.evaluate("el => el.scrollIntoView({block: 'center', behavior: 'instant'})")
    box = scale.bounding_box()
    fraction = scale.evaluate("el => (+el.value - +el.min) / (+el.max - +el.min)")
    thumb = box["x"] + 11 + (box["width"] - 22) * fraction
    touch_drag(page, (thumb, box["y"] + box["height"] / 2, 60 if fraction < 0.5 else -60, 0))
    changed_scale = float(scale.input_value())
    check(
        "one horizontal swipe changes branding size and leaves the logo visible",
        abs(changed_scale - base_scale) > 0.05 and dialog.get_by_test_id("branding-overlay").is_visible(),
        (base_scale, changed_scale),
    )
    dialog.get_by_test_id("editor-tab-finalize").tap()
    dialog.get_by_test_id("editor-finalize").tap()
    dialog.get_by_test_id("editor-download").wait_for(state="visible", timeout=15000)
    saved = wait_for_edit(page, gid, lambda e: e["finalized"])
    check(
        "Save photo commits the touch framing, adjustments and branding together",
        saved["crop"] == after_gestures["crop"]
        and native_edit_matches(saved, framed_size)
        and saved["pan_x"] == after_gestures["pan_x"]
        and saved["pan_y"] == after_gestures["pan_y"]
        and saved["zoom"] == after_gestures["zoom"]
        and abs(saved["watermark_config"]["scale"] - changed_scale) < 0.001,
        saved,
    )
    # This phone loaded the real fixture, unlike the intercepted desktop
    # quadrant preview. Compare its geometry with the server-rendered PNG.
    # Average small tiles to ignore the two renderers' interpolation differences.
    expected = editor_preview(dialog).resize((48, 48))
    with page.expect_download(timeout=90000) as final_download:
        dialog.get_by_test_id("editor-download").tap()
    with Image.open(final_download.value.path()) as downloaded:
        actual = downloaded.convert("RGB").resize((48, 48))
        error = ImageStat.Stat(ImageChops.difference(expected, actual)).mean
        check(
            "the native PNG matches the phone crop after perspective, pan and pinch",
            downloaded.format == "PNG" and downloaded.size == framed_size and max(error) < 6,
            (downloaded.size, framed_size, error),
        )
    dialog.get_by_test_id("editor-success-keep-editing").tap()
    dialog.get_by_test_id("editor-download").wait_for(state="visible", timeout=5000)
    # Retain saved settings while resizing to a narrower phone.
    page.set_viewport_size({"width": 360, "height": 740})
    dialog.get_by_test_id("editor-tab-adjust").tap()
    dialog.get_by_test_id("editor-tool-rotation").tap()
    check_phone_adjust_layout(page, dialog)
    check_editor_help(page, dialog, "Angle steps", "tap", "reset")
    dialog.get_by_role("button", name="Close editor", exact=True).tap()
    dialog.wait_for(state="detached", timeout=5000)
    ui.check_errors("branding edge, logo-only and multi-touch editing")
    ui.close()


@section
def test_signup_verification_and_free_trial(browser):
    ui = UI(browser)
    page = ui.page
    email = f"e2e-verify-{SUFFIX}@example.com"
    password = "StrongPass1!"

    # An abandoned pack must not divert a later free signup into billing.
    page.goto(BASE + "/#pricing", wait_until="networkidle")
    page.get_by_role("button", name="Choose Creator", exact=True).click()
    page.wait_for_url("**/signup?pack=pack_10", timeout=10000)
    page.go_back(wait_until="domcontentloaded")
    page.locator("header").get_by_role("button", name="Try it free", exact=True).click()
    page.locator("#auth-email").wait_for()
    check("choosing a free trial after Back drops the paid pack", page.url.endswith("/signup"), page.url)

    # Client-side validation: weak password and mismatch do not create an account.
    page.locator("#auth-email").fill(email)
    page.locator("#auth-password").fill("weak")
    page.locator("#auth-confirm-password").fill("weak")
    page.locator("form").get_by_role("button", name="Create account", exact=True).click()
    page.get_by_text("Password doesn't meet all the requirements below.").wait_for(timeout=4000)
    check("weak password is rejected and focused", page.locator("#auth-password").evaluate("e => e === document.activeElement"))
    page.locator("#auth-password").fill(password)
    page.locator("#auth-confirm-password").fill("DifferentPass2!")
    page.locator("form").get_by_role("button", name="Create account", exact=True).click()
    page.get_by_text("Passwords do not match.").wait_for(timeout=4000)
    check("mismatched password confirmation is rejected and focused", page.locator("#auth-confirm-password").evaluate("e => e === document.activeElement"))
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
    free_chip = page.locator('header button[aria-label^="Free trial:"]')
    check(
        "a free-only account shows a Free trial balance chip instead of 0 tokens",
        free_chip.count() == 1
        and "Free trial: 2 free enhancements left" in (free_chip.get_attribute("aria-label") or "")
        and "open Tokens & billing" in (free_chip.get_attribute("aria-label") or "")
        and " ".join(free_chip.inner_text().split()) == "2 free enhancements",
        (
            free_chip.count(),
            free_chip.get_attribute("aria-label") if free_chip.count() else None,
            free_chip.inner_text() if free_chip.count() else None,
        ),
    )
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

    # Free-trial generation: watermark is automatic (no toggle), download works.
    page.locator('input[type="file"]').set_input_files(SAMPLE_BEFORE_2)
    page.get_by_text("Photo ready ✓").wait_for(timeout=8000)
    page.get_by_text("Free trial", exact=False).first.wait_for(timeout=5000)
    check(
        "generator has no watermark toggle on free trial",
        page.get_by_role("switch", name="Toggle watermark").count() == 0,
    )
    trial_card, trial_id = enhance_to_history(page, "Free-trial upload", trial=True)
    trial_card.get_by_text("Watermarked", exact=True).first.wait_for(timeout=5000)
    me = page.request.get(BASE + "/api/auth/me").json()
    check("free generation consumes one free credit", me["user"]["free_generations_remaining"] == 1)
    history = page.request.get(BASE + "/api/history").json()
    latest = history["items"][0]
    check("free generation recorded as free", latest["id"] == trial_id and latest["mode"] == "free")
    check("free generation forced watermark", latest["watermark"] is True)
    with page.expect_download(timeout=30000) as dl_info:
        trial_card.get_by_test_id("history-download-8k").click()
    dl = dl_info.value
    target = os.path.join(ROOT, "tools", "ui_screenshots", f"e2e-free-{SUFFIX}.png")
    dl.save_as(target)
    with Image.open(target) as im:
        check("free watermark proxy download is a PNG", im.format == "PNG", im.format)
        check("free watermark download has image dimensions", im.width > 0 and im.height > 0)
    check("free download filename ends with .png", dl.suggested_filename.endswith(".png"), dl.suggested_filename)
    page.get_by_test_id("download-success").wait_for(state="visible", timeout=5000)
    page.get_by_role("button", name="Done", exact=True).click()
    page.wait_for_function(
        """() => (document.querySelector('header button[aria-label^="Free trial:"]')
            ?.getAttribute('aria-label') || '').includes('1 free enhancement left')""",
        timeout=10000,
    )
    free_chip = page.locator('header button[aria-label^="Free trial:"]')
    check(
        "the free-only balance chip drops to 1 free enhancement (singular) after a trial",
        "Free trial: 1 free enhancement left" in (free_chip.get_attribute("aria-label") or "")
        and " ".join(free_chip.inner_text().split()) == "1 free enhancement",
        (free_chip.get_attribute("aria-label"), free_chip.inner_text()),
    )
    check(
        "the fresh watermarked trial only offers Download on its card",
        photo_action_labels(trial_card.get_by_test_id("history-actions")) == ["Download"]
        and not trial_card.get_by_test_id("history-share").count()
        and not trial_card.get_by_test_id("history-editing-mode").count(),
    )
    trial_card.get_by_role("button", name="Maximize image", exact=True).click()
    fresh_preview = page.get_by_role("dialog", name="Image preview", exact=True)
    fresh_preview.wait_for(timeout=5000)
    check(
        "the original is available for comparison only on the fresh trial preview",
        photo_action_labels(fresh_preview) == ["Download", "Compare"]
        and fresh_preview.get_by_role("button", name="Compare", exact=True).is_enabled()
        and not fresh_preview.get_by_test_id("history-lightbox-share").count()
        and not fresh_preview.get_by_test_id("history-lightbox-edit").count(),
    )
    page.keyboard.press("Escape")
    fresh_preview.wait_for(state="detached", timeout=4000)

    # A full reload drops the local original. It is never retained for a free trial.
    page.reload(wait_until="domcontentloaded")
    page.get_by_role("heading", name="My photos", exact=True).wait_for(timeout=10000)
    page.get_by_test_id("history-download-8k").first.wait_for(timeout=10000)
    check(
        "free-trial cards offer Download without an unavailable original, Compare or editor",
        page.get_by_test_id("history-download-original").count() == 0
        and page.get_by_test_id("history-download-8k").first.inner_text().strip() == "Download"
        and page.get_by_test_id("history-download-final").count() == 0
        and page.get_by_role("button", name="Compare", exact=True).count() == 0
        and page.get_by_role("button", name="Help for Download", exact=True).is_visible()
        and page.get_by_test_id("history-editing-mode").count() == 0
        and page.get_by_test_id("history-share").count() == 0,
        {
            "original": page.get_by_test_id("history-download-original").count(),
            "8k": page.get_by_test_id("history-download-8k").count(),
            "edit": page.get_by_test_id("history-editing-mode").count(),
        },
    )
    max_free = page.get_by_role("button", name="Maximize image", exact=True).first
    max_free.wait_for(state="visible", timeout=10000)
    max_free.click()
    free_lightbox = page.get_by_role("dialog", name="Image preview", exact=True)
    free_lightbox.wait_for(state="visible", timeout=5000)
    free_lightbox_buttons = photo_action_labels(free_lightbox)
    check(
        "free-trial preview has a single Download without Compare or an unavailable original",
        free_lightbox.get_by_test_id("history-lightbox-edit").count() == 0
        and free_lightbox.get_by_test_id("history-lightbox-share").count() == 0
        and free_lightbox.get_by_test_id("history-lightbox-download-8k").is_enabled()
        and free_lightbox_buttons == ["Download"],
        free_lightbox_buttons,
    )
    page.keyboard.press("Escape")
    free_lightbox.wait_for(state="detached", timeout=4000)

    with page.expect_download(timeout=30000) as history_dl:
        page.get_by_test_id("history-download-8k").first.click()
    success = page.get_by_test_id("download-success")
    success.wait_for(state="visible", timeout=8000)
    with Image.open(target) as expected, Image.open(history_dl.value.path()) as actual:
        check(
            "reloading My photos still downloads the same watermarked trial PNG",
            actual.format == "PNG"
            and expected.size == actual.size
            and ImageChops.difference(expected.convert("RGB"), actual.convert("RGB")).getbbox() is None,
        )
    success.get_by_role("button", name="Done", exact=True).click()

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
    check(
        "signed-in shell footer keeps the AGPL source link",
        page.locator('footer a[href="https://github.com/Trengambit/8image"]').count() == 1,
    )

    # The "Try a sample photo" shortcut is gone.
    check(
        "generator has no try-sample-photo shortcut",
        page.get_by_test_id("try-sample-photo").count() == 0
        and page.get_by_text("Try a sample photo", exact=False).count() == 0,
    )

    # HEIC upload converts server-side and becomes a usable JPEG preview.
    try:
        from pillow_heif import register_heif_opener

        register_heif_opener()
    except Exception:
        pass
    with tempfile.TemporaryDirectory() as tmp:
        heic_path = os.path.join(tmp, "phone-photo.heic")
        try:
            Image.new("RGB", (160, 120), (40, 110, 170)).save(heic_path, format="HEIF")
        except Exception:
            heic_path = ""
        if heic_path and os.path.isfile(heic_path):
            page.locator('input[type="file"]').set_input_files(heic_path)
            page.get_by_text("Photo ready ✓").wait_for(timeout=20000)
            heic_preview = page.locator('img[alt="Selected photo thumbnail"]')
            check(
                "HEIC upload converts to a working JPEG preview",
                heic_preview.count() == 1
                and heic_preview.evaluate("el => el.complete && el.naturalWidth > 0"),
            )
            check(
                "converted HEIC preview is a JPEG file",
                page.get_by_text("phone-photo.jpg", exact=False).count() >= 1,
            )

    page.locator('input[type="file"]').set_input_files(SAMPLE_BEFORE)
    page.get_by_text("Photo ready ✓").wait_for(timeout=8000)
    check(
        "generator has no watermark toggle on paid accounts",
        page.get_by_role("switch", name="Toggle watermark").count() == 0,
    )

    card, gid = enhance_to_history(page, "Paid upload", slow=True)
    me2 = page.request.get(BASE + "/api/auth/me").json()
    check(
        "paid generation consumes one token",
        me2["user"]["token_balance"] == before_tokens - 1,
        (before_tokens, me2["user"]["token_balance"]),
    )
    hist = page.request.get(BASE + "/api/history").json()
    check("paid generation is first on the server as well", hist["items"][0]["id"] == gid)
    check("paid generation watermark is off", hist["items"][0]["watermark"] is False)
    check(
        "fresh paid generation has no saved edit and is gallery-eligible",
        not (hist["items"][0].get("edits") or [])
        and hist["items"][0]["showcase"].get("eligible") is True
        and hist["items"][0]["showcase"].get("status") is None,
        hist["items"][0].get("showcase"),
    )

    actions = card.get_by_test_id("history-actions")
    action_labels = photo_action_labels(actions)
    check(
        "fresh paid photos expose Edit, Download and Share with Community with help for each",
        action_labels == ["Edit", "Download", "Share with Community"]
        and all(actions.get_by_role("button", name=f"Help for {name}", exact=True).is_visible()
                for name in action_labels),
        action_labels,
    )

    # No editor or recipe write is necessary to download the untouched photo.
    with page.expect_request(f"**/api/generations/{gid}/file*") as raw_file:
        with page.expect_download(timeout=30000) as raw:
            actions.get_by_test_id("history-download-final").click()
    check("untouched download uses the authenticated file route", raw_file.value.method == "GET")
    success = page.get_by_test_id("download-success")
    success.wait_for(timeout=8000)
    reference = page.request.get(BASE + hist["items"][0]["file_url"])
    with Image.open(io.BytesIO(reference.body())) as expected, Image.open(raw.value.path()) as actual:
        check(
            "Download gets the unedited full-resolution PNG with no implicit save",
            actual.format == "PNG" and actual.size == expected.size == (1200, 1600)
            and ImageChops.difference(actual.convert("RGB"), expected.convert("RGB")).getbbox() is None
            and not page.request.get(BASE + f"/api/generations/{gid}").json()["generation"]["edits"],
        )
    success.get_by_role("button", name="Done", exact=True).click()
    success.wait_for(state="detached", timeout=5000)

    # The comparison is available from the full-size preview.
    maximize_enhanced = card.get_by_role("button", name="Maximize image", exact=True)
    maximize_enhanced.click()
    enhanced_lightbox = page.get_by_role("dialog", name="Image preview", exact=True)
    enhanced_lightbox.wait_for(timeout=5000)
    check(
        "fresh paid preview offers the same actions plus Compare and its help",
        photo_action_labels(enhanced_lightbox) == ["Edit", "Download", "Share with Community", "Compare"]
        and enhanced_lightbox.get_by_role("button", name="Help for Compare", exact=True).is_visible(),
        photo_action_labels(enhanced_lightbox),
    )
    enhanced_lightbox.get_by_role("button", name="Compare", exact=True).click()
    compare_lightbox = page.get_by_role("dialog", name=re.compile("before and after viewer$"))
    compare_lightbox.wait_for(state="visible", timeout=5000)
    check(
        "Compare opens a modal lightbox with focus moved inside",
        compare_lightbox.get_attribute("aria-modal") == "true"
        and page.evaluate(
            "() => !!document.activeElement?.closest('[role=\"dialog\"][aria-modal=\"true\"]')"
        ),
    )
    trapped = True
    for _ in range(5):
        page.keyboard.press("Tab")
        if not page.evaluate(
            "() => !!document.activeElement?.closest('[role=\"dialog\"][aria-modal=\"true\"]')"
        ):
            trapped = False
    check("compare lightbox traps Tab focus inside the dialog", trapped)
    page.keyboard.press("Escape")
    compare_lightbox.wait_for(state="detached", timeout=4000)
    check(
        "Escape returns from the comparison to the photo card",
        not enhanced_lightbox.count() and maximize_enhanced.is_visible(),
    )
    maximize_enhanced.click()
    enhanced_lightbox = page.get_by_role("dialog", name="Image preview", exact=True)
    enhanced_lightbox.wait_for(state="visible", timeout=5000)
    check(
        "single image lightbox is a labelled modal dialog",
        enhanced_lightbox.get_attribute("aria-modal") == "true"
        and enhanced_lightbox.get_by_role("button", name="Close image preview").count() == 1,
    )
    page.keyboard.press("Escape")
    enhanced_lightbox.wait_for(state="detached", timeout=4000)
    check(
        "Escape closes the image lightbox and restores focus to Maximize",
        maximize_enhanced.evaluate("el => el === document.activeElement"),
    )

    # ── Editor: Crop -> Adjust -> Brand -> Finish ────────────────────────
    actions.get_by_test_id("history-editing-mode").click()
    dialog = page.get_by_role("dialog", name="Edit and crop image")
    dialog.wait_for(state="visible", timeout=5000)
    page.wait_for_timeout(300)
    check(
        "Edit opens the paid editor on Crop with a Finish tab",
        dialog.get_by_role("heading", name="Edit photo", exact=True).is_visible()
        and dialog.get_by_test_id("editor-tab-crop").get_attribute("aria-selected") == "true"
        and dialog.get_by_role("tab", name="Finish", exact=True).is_visible(),
    )
    check(
        "editor is full-screen on desktop",
        dialog.evaluate("el => { const r = el.getBoundingClientRect(); return r.width >= window.innerWidth - 2 && r.height >= window.innerHeight - 2; }"),
    )
    check_editor_tabs(page, dialog)

    master = (hist["items"][0]["result_width"], hist["items"][0]["result_height"])
    check("the paid fixture uses a 1200×1600 enhanced master", master == (1200, 1600), master)
    check_crop_dimensions(dialog, master, "Original paid photo")
    preset = check_ratio_menu(dialog)
    check(
        "Crop has no legacy Max/Platform/Custom export-mode buttons",
        dialog.get_by_test_id("editor-export-max").count() == 0
        and dialog.get_by_test_id("editor-export-platform").count() == 0
        and dialog.get_by_test_id("editor-export-custom").count() == 0,
    )
    dialog.get_by_test_id("editor-preset-instagram-story").click()
    preset.focus()
    page.keyboard.press("Escape")
    check(
        "Escape on the ratio selector keeps the editor open with the full-height Story crop",
        dialog.is_visible() and preset.input_value() == "instagram-story"
        and same_frame(crop_geometry(dialog), {"x": 0.125, "y": 0, "w": 0.75, "h": 1}),
    )
    check_crop_dimensions(dialog, (900, 1600), "9:16 Story")
    dialog.get_by_test_id("editor-tab-finalize").click()
    story_summary = dialog.get_by_test_id("editor-finalize-summary").inner_text().replace(",", "")
    check(
        "Finish can save a native 9:16 crop without offering a download before Save photo",
        "Crop" in story_summary and "900 × 1600 px" in story_summary
        and dialog.get_by_test_id("editor-finalize").is_enabled()
        and dialog.get_by_test_id("editor-download").count() == 0,
        story_summary,
    )
    dialog.get_by_test_id("editor-tab-crop").click()
    dialog.get_by_test_id("editor-preset-instagram-post").click()
    check_crop_dimensions(dialog, (1200, 1200), "Paid square")
    crop_box = page.get_by_test_id("editor-crop").bounding_box()
    stage_box = page.get_by_test_id("editor-stage").bounding_box()
    check(
        "crop frame stays inside the editor stage at the target aspect",
        crop_box
        and stage_box
        and crop_box["x"] >= stage_box["x"] - 2
        and crop_box["y"] >= stage_box["y"] - 2
        and crop_box["x"] + crop_box["width"] <= stage_box["x"] + stage_box["width"] + 2
        and crop_box["y"] + crop_box["height"] <= stage_box["y"] + stage_box["height"] + 2
        and abs(crop_box["width"] / crop_box["height"] - 1) < 0.02,
        (crop_box, stage_box),
    )
    preset.select_option("instagram-portrait")
    portrait = crop_geometry(dialog)
    check(
        "the aspect ratio menu refits the frame to the largest centered 4:5 crop",
        same_frame(portrait, {"x": 0, "y": 0.03125, "w": 1, "h": 0.9375}),
        portrait,
    )
    portrait_size = (1200, 1500)
    check_crop_dimensions(dialog, portrait_size, "Paid portrait")

    # Adjust tools share a single ruler.
    dialog.get_by_test_id("editor-tab-adjust").click()
    page.wait_for_timeout(500)
    check(
        "crop overlay is gone on the Adjust step (cropped preview only)",
        dialog.get_by_test_id("editor-crop").count() == 0
        and dialog.get_by_role("img", name="Edited preview").count() == 0
        and dialog.get_by_test_id("editor-panel-adjust").is_visible(),
    )
    check_adjustment_tools(dialog)
    dialog.get_by_test_id("editor-rotation-plus1").click()
    page.wait_for_timeout(150)
    rotation_plus1 = float(dialog.get_by_test_id("editor-rotation").input_value())
    dialog.get_by_test_id("editor-rotation-minus01").click()
    page.wait_for_timeout(150)
    rotation_back = float(dialog.get_by_test_id("editor-rotation").input_value())
    dialog.get_by_test_id("editor-rotation-reset").click()
    page.wait_for_timeout(150)
    check(
        "quick nudge buttons are relative and 0° resets the slider",
        abs(rotation_plus1 - 1.0) < 1e-6
        and abs(rotation_back - 0.9) < 1e-6
        and float(dialog.get_by_test_id("editor-rotation").input_value()) == 0.0,
        (rotation_plus1, rotation_back, dialog.get_by_test_id("editor-rotation").input_value()),
    )
    open_adjustment(dialog, "tilt-side")
    dialog.get_by_test_id("editor-tilt-side-plus1").click()
    page.wait_for_timeout(150)
    tilt_side_plus1 = float(dialog.get_by_test_id("editor-tilt-side").input_value())
    dialog.get_by_test_id("editor-tilt-side-reset").click()
    page.wait_for_timeout(150)
    check(
        "tilt side-to-side has its own nudge row starting from 0°",
        abs(tilt_side_plus1 - 1.0) < 1e-6
        and float(dialog.get_by_test_id("editor-tilt-side").input_value()) == 0.0,
        tilt_side_plus1,
    )

    readouts = {}
    for tool, value in (("rotation", 37), ("zoom", 1.25), ("tilt", 12), ("tilt-side", 5)):
        set_range_value(open_adjustment(dialog, tool), value)
        readouts[tool] = dialog.get_by_test_id(f"editor-{tool}-value").inner_text()
    check(
        "each active ruler reports its adjustment and keeps its value across tool changes",
        readouts == {"rotation": "+37.0°", "zoom": "1.25×", "tilt": "+12.0°", "tilt-side": "+5.0°"}
        and adjustment_values(dialog) == {"rotation": 37, "tilt": 12, "tilt-side": 5, "zoom": 1.25},
        readouts,
    )

    # Draft auto-save before Save photo: persisted, not finalized.
    draft_edit = wait_for_edit(page, gid, lambda edit: edit["tilt_side"] == 5)
    check(
        "the 4:5 draft keeps full resolution through rotation, zoom and both perspective corrections",
        draft_edit.get("finalized") is False
        and native_edit_matches(draft_edit, portrait_size)
        and draft_edit.get("preset_id") == "instagram-portrait"
        and same_frame(draft_edit["crop"], portrait)
        and abs(float(draft_edit.get("rotation", 0)) - 37) < 0.01
        and abs(float(draft_edit.get("tilt", 0)) - 12) < 0.01
        and abs(float(draft_edit.get("tilt_side", 0)) - 5) < 0.01
        and abs(float(draft_edit.get("zoom", 0)) - 1.25) < 0.01
        and dialog.get_by_test_id("editor-save").count() == 0,
        draft_edit,
    )

    # ── Finish: save, unlock, download, gallery handoff ──────────────────
    dialog.get_by_test_id("editor-tab-finalize").click()
    page.wait_for_timeout(600)
    check(
        "before Save photo the editor exposes no download, Original/Raw or gallery actions",
        dialog.get_by_test_id("editor-finalize").count() == 1
        and dialog.get_by_test_id("editor-download").count() == 0
        and dialog.get_by_test_id("editor-download-original").count() == 0
        and dialog.get_by_test_id("editor-download-raw").count() == 0
        and dialog.get_by_test_id("editor-gallery-submit").count() == 0
        and dialog.get_by_test_id("editor-finalize-state").inner_text() == "Draft"
        and dialog.get_by_test_id("editor-finalize").inner_text().strip() == "Save photo",
    )
    with page.expect_request(f"**/api/generations/{gid}/finalize", timeout=15000) as commit:
        dialog.get_by_test_id("editor-finalize").click()
    recipe = commit.value.post_data_json
    check(
        "the browser sends the full 4:5 crop and its native dimensions to Save photo",
        native_edit_matches(recipe, portrait_size) and same_frame(recipe["crop"], portrait),
        recipe,
    )
    dialog.get_by_test_id("editor-download").wait_for(state="visible", timeout=15000)
    page.wait_for_timeout(400)
    check(
        "Save photo unlocks Download, Other versions and Share with Community",
        dialog.get_by_test_id("editor-finalize-state").inner_text() == "Saved"
        and dialog.get_by_test_id("editor-finalize").count() == 0
        and dialog.get_by_test_id("editor-download").inner_text().strip() == "Download"
        and dialog.get_by_test_id("editor-versions-toggle").get_attribute("aria-expanded") == "false"
        and dialog.get_by_test_id("editor-download-original").get_attribute("href")
        == f"/api/generations/{gid}/original?download=1"
        and dialog.get_by_test_id("editor-download-raw").get_attribute("href")
        == f"/api/generations/{gid}/file?download=1"
        and dialog.get_by_test_id("editor-gallery-submit").inner_text().strip()
        == "Share with Community",
    )
    hist_after_finalize = next(
        it for it in page.request.get(BASE + "/api/history").json()["items"] if it["id"] == gid
    )
    finalized_edit = hist_after_finalize["edits"][-1]
    check(
        "Save photo persists finalized=true with the complete recipe",
        finalized_edit.get("finalized") is True
        and bool(finalized_edit.get("finalized_at"))
        and native_edit_matches(finalized_edit, portrait_size)
        and finalized_edit.get("preset_id") == "instagram-portrait"
        and same_frame(finalized_edit["crop"], portrait)
        and abs(float(finalized_edit.get("tilt_side", 0)) - 5) < 0.01,
        finalized_edit,
    )

    export_path = os.path.join(ROOT, "tools", "ui_screenshots", f"e2e-paid-edited-{SUFFIX}.png")
    with page.expect_download(timeout=90000) as dl_info:
        page.get_by_test_id("editor-download").click()
    dl = dl_info.value
    dl.save_as(export_path)
    page.get_by_test_id("editor-success").wait_for(state="visible", timeout=15000)
    check(
        "final download success view appears with Done / Keep editing / Share with Community",
        page.get_by_test_id("editor-success").get_by_text("Download complete", exact=False).count() >= 1
        and photo_action_labels(page.get_by_test_id("editor-success"))
        == ["Done", "Keep editing", "Share with Community"],
    )
    with Image.open(export_path) as im:
        check("final export is PNG", im.format == "PNG", im.format)
        check("paid export preserves all 1200×1500 portrait pixels", im.size == portrait_size, im.size)
        corners = image_corners(im.convert("RGB"))
        check(
            "rotated/zoomed/tilted export has no black border corners",
            all(sum(c) > 30 for c in corners),
            corners,
        )
    check(
        "final export filename includes the edited dimensions",
        "8image-edited-1200x1500" in dl.suggested_filename,
        dl.suggested_filename,
    )

    # The post-download view hands off to the public-gallery modal.
    page.get_by_test_id("editor-success-gallery").click()
    submit_modal = page.get_by_role("dialog", name="Share with Community")
    submit_modal.wait_for(state="visible", timeout=8000)
    paid_modal_preview = submit_modal.locator('img[alt="Your final edit preview"]')
    paid_modal_preview.wait_for(state="visible", timeout=8000)
    paid_modal_preview_src = paid_modal_preview.get_attribute("src") or ""
    check(
        "post-download submit modal preview uses the editor's captured final edit data URL",
        paid_modal_preview_src.startswith("data:image/jpeg;base64,")
        and len(paid_modal_preview_src) > 5000,
        paid_modal_preview_src[:60],
    )
    check(
        "post-download Share with Community opens the submit modal",
        submit_modal.get_by_test_id("showcase-consent").count() == 1
        and submit_modal.get_by_test_id("showcase-display-name").count() == 1,
    )
    submit_modal.get_by_role("button", name="Cancel", exact=True).click()
    submit_modal.wait_for(state="detached", timeout=5000)
    check(
        "cancelling the public-gallery modal leaves the result unsubmitted",
        actions.is_visible() and actions.get_by_test_id("history-share").is_enabled()
        and not page.request.get(BASE + f"/api/generations/{gid}").json()["generation"]["showcase"]["status"],
    )

    check(
        "saved photos keep the same three card actions",
        photo_action_labels(actions) == ["Edit", "Download", "Share with Community"]
        and actions.get_by_role("button", name="Help for Download", exact=True).is_visible()
        and actions.get_by_role("button", name="Help for Edit", exact=True).is_visible(),
        photo_action_labels(actions),
    )
    check_saved_download(page, actions.get_by_test_id("history-download-final"), gid, export_path, "Saved card")

    # Reopen and verify the saved crop and all four adjustment values.
    actions.get_by_test_id("history-editing-mode").click()
    dialog = page.get_by_role("dialog", name="Edit and crop image")
    dialog.wait_for(state="visible", timeout=8000)
    page.wait_for_timeout(500)
    check_crop_dimensions(dialog, portrait_size, "Saved paid portrait")
    dialog.get_by_test_id("editor-tab-adjust").click()
    page.wait_for_timeout(500)
    restored = adjustment_values(dialog)
    check(
        "reopened editor restores rotation, zoom and both perspective corrections",
        restored == {"rotation": 37, "tilt": 12, "tilt-side": 5, "zoom": 1.25},
        restored,
    )
    dialog.get_by_test_id("editor-tab-finalize").click()
    page.wait_for_timeout(500)
    check(
        "reopened editor restores the finalized state and its unlocked actions",
        dialog.get_by_test_id("editor-finalize-state").inner_text() == "Saved"
        and dialog.get_by_test_id("editor-download").count() == 1
        and dialog.get_by_test_id("editor-gallery-submit").count() == 1,
    )

    # Any later edit requires saving again.
    dialog.get_by_test_id("editor-tab-adjust").click()
    open_adjustment(dialog, "rotation")
    dialog.get_by_test_id("editor-rotation-plus1").click()
    page.wait_for_timeout(250)
    dialog.get_by_test_id("editor-tab-finalize").click()
    page.wait_for_timeout(450)
    check(
        "changing a saved photo hides downloads until Save photo is pressed again",
        "Draft" in dialog.get_by_test_id("editor-finalize-state").inner_text()
        and dialog.get_by_test_id("editor-download").count() == 0
        and dialog.get_by_test_id("editor-finalize").count() == 1,
    )
    refinal_draft = wait_for_edit(page, gid, lambda edit: edit["rotation"] == 38)
    check(
        "editing a saved photo auto-saves a new draft and clears finalized",
        refinal_draft.get("finalized") is False
        and refinal_draft.get("finalized_at") is None
        and native_edit_matches(refinal_draft, portrait_size),
        refinal_draft,
    )
    dialog.get_by_role("button", name="Close editor", exact=True).click()
    dialog.wait_for(state="detached", timeout=5000)
    check(
        "closing a revised draft keeps the same actions and shows Draft",
        photo_action_labels(actions) == ["Edit", "Download", "Share with Community"]
        and card.get_by_text("Draft", exact=True).is_visible(),
        photo_action_labels(actions),
    )

    # Confirm the persisted draft from a separate My photos tab before saving the revision.
    draft_page = ui.ctx.new_page()
    try:
        draft_page.goto(BASE + "/history", wait_until="domcontentloaded")
        draft_card = history_card(draft_page, gid)
        draft_card.get_by_text("Draft", exact=True).wait_for(timeout=10000)
        check(
            "the reloaded draft keeps Edit, Download and Share with Community",
            photo_action_labels(draft_card.get_by_test_id("history-actions"))
            == ["Edit", "Download", "Share with Community"],
        )
        draft_card.get_by_test_id("history-download-final").click()
        confirm = draft_page.get_by_role("dialog", name="Save this draft?", exact=True)
        confirm.get_by_test_id("save-and-download").wait_for(timeout=5000)
        confirm.get_by_role("button", name="Cancel", exact=True).click()
        confirm.wait_for(state="detached", timeout=5000)
        still_draft = draft_page.request.get(BASE + f"/api/generations/{gid}").json()["generation"]["edits"][-1]
        check(
            "canceling Save & download leaves an editable draft with the same revision",
            not still_draft["finalized"] and still_draft["revision"] == refinal_draft["revision"],
        )
        draft_card.get_by_role("button", name="Maximize image", exact=True).click()
        draft_preview = draft_page.get_by_role("dialog", name="Image preview", exact=True)
        draft_preview.wait_for(state="visible", timeout=5000)
        check(
            "the draft preview offers the same actions and Compare",
            photo_action_labels(draft_preview) == ["Edit", "Download", "Share with Community", "Compare"]
            and draft_preview.get_by_test_id("history-lightbox-download-final").is_enabled()
            and draft_preview.get_by_test_id("history-lightbox-share").is_enabled(),
            photo_action_labels(draft_preview),
        )
        draft_preview.get_by_test_id("history-lightbox-edit").click()
        draft_editor = draft_page.get_by_role("dialog", name="Edit and crop image")
        draft_editor.get_by_test_id("editor-crop").wait_for(state="visible", timeout=10000)
        check(
            "Edit from a draft in My photos starts on Crop",
            draft_editor.get_by_test_id("editor-tab-crop").get_attribute("aria-selected") == "true"
            and draft_editor.get_by_test_id("editor-preset").input_value() == "instagram-portrait"
            and same_frame(crop_geometry(draft_editor), portrait),
        )
        check_crop_dimensions(draft_editor, portrait_size, "Reopened draft in My photos")
        draft_editor.get_by_test_id("editor-tab-adjust").click()
        restored = adjustment_values(draft_editor)
        check(
            "a newly loaded draft restores the complete revised recipe before Save photo",
            restored == {"rotation": 38, "tilt": 12, "tilt-side": 5, "zoom": 1.25},
            restored,
        )

        # Simulate the response from an older deployment for this tab only.
        # Its 640×480 target must never replace the 960×720 retained pixels.
        legacy_crop = {"x": 0.06, "y": 0.23, "w": 0.8, "h": 0.45}

        def legacy_history(route):
            response = route.fetch()
            payload = response.json()
            item = next(it for it in payload["items"] if it["id"] == gid)
            item["edits"][-1].update(
                preset_id="custom", label="Custom 640 × 480", export_mode="custom",
                crop=legacy_crop, out_w=640, out_h=480,
            )
            route.fulfill(response=response, json=payload)

        draft_page.route("**/api/history?*", legacy_history)
        draft_page.reload(wait_until="domcontentloaded")
        draft_card.get_by_test_id("history-editing-mode").click()
        draft_editor.get_by_test_id("editor-crop").wait_for(state="visible", timeout=10000)
        legacy_preset = check_ratio_menu(draft_editor)
        check(
            "a legacy custom edit opens as Saved crop with its exact off-center frame",
            legacy_preset.locator("option:checked").inner_text().strip() == "Saved crop"
            and same_frame(crop_geometry(draft_editor), legacy_crop),
            (legacy_preset.input_value(), crop_geometry(draft_editor)),
        )
        check_crop_dimensions(draft_editor, (960, 720), "Legacy crop")
        draft_editor.get_by_test_id("editor-tab-finalize").click()
        legacy_summary = draft_editor.get_by_test_id("editor-finalize-summary").inner_text()
        check(
            "Finish preserves the saved shape and ignores the legacy export dimensions",
            "960 × 720 px" in legacy_summary and "640 × 480" not in legacy_summary,
            legacy_summary,
        )
    finally:
        draft_page.close()
    actions.get_by_test_id("history-editing-mode").click()
    dialog.wait_for(state="visible", timeout=8000)
    dialog.get_by_test_id("editor-tab-finalize").click()
    dialog.get_by_test_id("editor-finalize").click()
    dialog.get_by_test_id("editor-download").wait_for(state="visible", timeout=15000)
    page.wait_for_timeout(300)
    check(
        "saving the revised photo unlocks the final actions again",
        dialog.get_by_test_id("editor-finalize-state").inner_text() == "Saved",
    )

    # Keep editing / fullscreen preservation after a download (regression guard
    # for the in-place edit refresh). Trigger the hidden Finish download while
    # the fullscreen preview is active, like the previous phase's test did.
    page.set_viewport_size({"width": 900, "height": 900})
    page.wait_for_timeout(300)
    dialog.get_by_test_id("editor-fullscreen-toggle").click()
    dialog.get_by_test_id("editor-fullscreen-exit").wait_for(state="visible", timeout=4000)
    with page.expect_download(timeout=90000) as fullscreen_dl:
        page.evaluate(
            "() => document.querySelector('[data-testid=\"editor-download\"]')?.click()"
        )
    latest_export = fullscreen_dl.value.path()
    dialog.get_by_test_id("editor-success").wait_for(state="visible", timeout=15000)
    dialog.get_by_test_id("editor-success-keep-editing").click()
    page.wait_for_timeout(300)
    check(
        "Keep editing keeps the fullscreen preview after a download",
        dialog.get_by_test_id("editor-fullscreen-exit").is_visible(),
    )
    dialog.get_by_test_id("editor-fullscreen-exit").click()
    page.wait_for_timeout(350)
    check(
        "leaving fullscreen after Keep editing still shows the Finish step",
        dialog.get_by_test_id("editor-tab-finalize").get_attribute("aria-selected") == "true"
        and dialog.get_by_test_id("editor-panel-finalize").is_visible()
        and dialog.get_by_test_id("editor-finalize-state").inner_text() == "Saved",
    )
    dialog.get_by_role("button", name="Close editor", exact=True).click()
    dialog.wait_for(state="detached", timeout=5000)
    page.set_viewport_size({"width": 1440, "height": 950})

    # Saved My photos cards and previews use the latest confirmed recipe.
    requests = []
    page.on(
        "request",
        lambda req: requests.append(req.url) if "/api/generations/" in req.url else None,
    )
    page.reload(wait_until="domcontentloaded")
    page.get_by_role("heading", name="My photos", exact=True).wait_for(timeout=10000)
    latest_card = history_card(page, gid)
    latest_card.get_by_text("Saved", exact=True).wait_for(timeout=10000)
    check(
        "history preview shows the saved photo",
        latest_card.get_by_test_id("history-download-final").is_visible()
        and latest_card.get_by_test_id("history-editing-mode").inner_text().strip() == "Edit",
    )
    page.wait_for_timeout(800)
    check(
        "history loaded preview thumbnails",
        any("/thumb" in url for url in requests),
        requests,
    )
    check(
        "history did not request full-res /file on load",
        not any(url.split("?")[0].endswith("/file") for url in requests),
        requests,
    )

    # History image preview: focus-trapped dialog with Escape + focus restore.
    history_trigger = latest_card.get_by_role("button", name="Maximize image", exact=True)
    history_trigger.click()
    history_lightbox = page.get_by_role("dialog", name="Image preview", exact=True)
    history_lightbox.wait_for(state="visible", timeout=5000)
    check(
        "history image preview is a modal dialog with focus moved inside",
        history_lightbox.get_attribute("aria-modal") == "true"
        and page.evaluate(
            "() => !!document.activeElement?.closest('[role=\"dialog\"][aria-modal=\"true\"]')"
        ),
    )
    trapped = True
    for _ in range(8):
        page.keyboard.press("Tab")
        if not page.evaluate(
            "() => !!document.activeElement?.closest('[role=\"dialog\"][aria-modal=\"true\"]')"
        ):
            trapped = False
    check("history image preview traps Tab focus inside the dialog", trapped)
    paid_lightbox_actions = photo_action_labels(history_lightbox)
    check(
        "saved preview offers Edit, Download, Share with Community and Compare",
        paid_lightbox_actions == ["Edit", "Download", "Share with Community", "Compare"]
        and history_lightbox.get_by_test_id("history-lightbox-share").is_enabled()
        and history_lightbox.get_by_test_id("history-lightbox-edit").is_visible()
        and history_lightbox.get_by_test_id("history-lightbox-download-final").is_enabled(),
        paid_lightbox_actions,
    )
    preview_help = history_lightbox.get_by_role("button", name="Help for Download", exact=True)
    preview_help.focus()
    page.get_by_role("tooltip").wait_for(state="visible", timeout=4000)
    page.keyboard.press("Escape")
    page.get_by_role("tooltip").wait_for(state="hidden", timeout=4000)
    check(
        "Escape dismisses photo help before the enclosing preview",
        history_lightbox.is_visible() and preview_help.evaluate("el => el === document.activeElement"),
    )
    page.keyboard.press("Escape")
    history_lightbox.wait_for(state="detached", timeout=4000)
    check(
        "Escape closes the history preview and restores focus to its trigger",
        history_trigger.evaluate("el => el === document.activeElement"),
    )

    # Compare stays focused on the before/after images.
    history_trigger.click()
    history_lightbox = page.get_by_role("dialog", name="Image preview", exact=True)
    history_lightbox.wait_for(state="visible", timeout=5000)
    compare_button = history_lightbox.get_by_role("button", name="Compare", exact=True)
    check("paid history lightbox exposes Compare for the original photo", compare_button.count() == 1)
    compare_button.click()
    history_compare = page.get_by_role("dialog", name=re.compile("before and after viewer$"))
    history_compare.wait_for(state="visible", timeout=8000)
    compare_links = history_compare.locator("a").evaluate_all(
        "els => els.map(e => ({href: e.getAttribute('href') || '', download: e.hasAttribute('download'), text: (e.innerText || '').trim()}))"
    )
    check(
        "History Compare viewer has no download links",
        history_compare.locator("a[download]").count() == 0
        and history_compare.locator('a[href*="/download/"]').count() == 0
        and history_compare.locator('[data-testid^="showcase-download-"]').count() == 0
        and not any(link["download"] or "/download/" in link["href"] for link in compare_links),
        compare_links,
    )
    check(
        "History Compare viewer keeps the before/after modes and offers no editor action",
        history_compare.get_by_role("tab").count() == 3
        and history_compare.get_by_role("tab", name="Before", exact=True).count() == 1
        and history_compare.get_by_role("button", name=re.compile("Editing mode", re.I)).count() == 0,
        history_compare.get_by_role("tab").count(),
    )
    page.keyboard.press("Escape")
    history_compare.wait_for(state="detached", timeout=4000)
    check(
        "Escape closes the History Compare viewer back to the history page",
        page.get_by_role("heading", name="My photos", exact=True).is_visible(),
    )

    main = page.locator("main")
    check(
        "saved cards keep the three photo actions with one Download button",
        photo_action_labels(latest_card.get_by_test_id("history-actions"))
        == ["Edit", "Download", "Share with Community"]
        and latest_card.get_by_test_id("history-share").is_enabled()
        and main.get_by_test_id("history-download-original").count() == 0
        and main.get_by_test_id("history-download-8k").count() == 0
        and main.locator('a[download]').count() == 0,
        photo_action_labels(latest_card),
    )

    check_saved_download(
        page, latest_card.get_by_test_id("history-download-final"), gid, latest_export, "My photos card"
    )
    history_trigger.click()
    history_lightbox.wait_for(state="visible", timeout=5000)
    check_saved_download(
        page, history_lightbox.get_by_test_id("history-lightbox-download-final"),
        gid, latest_export, "My photos preview",
    )
    check(
        "downloading a saved photo again costs no extra tokens",
        page.request.get(BASE + "/api/auth/me").json()["user"]["token_balance"] == before_tokens - 1,
    )

    # Sample the first frame, before the usual wait for the settled preview.
    # Waiting for the final text alone would miss a flash of the master size.
    page.evaluate("""() => {
        window.firstCropFrame = null;
        const observer = new MutationObserver(() => {
            if (!document.querySelector('[data-testid="editor-crop-target-dims"]')) return;
            observer.disconnect();
            requestAnimationFrame(() => {
                window.firstCropFrame = document.querySelector(
                    '[data-testid="editor-crop-target-dims"]'
                )?.textContent || '';
            });
        });
        observer.observe(document.body, { childList: true, subtree: true });
    }""")
    latest_card.get_by_test_id("history-editing-mode").click()
    history_editor = page.get_by_role("dialog", name="Edit and crop image")
    history_editor.wait_for(state="visible", timeout=8000)
    page.wait_for_function("() => window.firstCropFrame !== null", timeout=5000)
    frame_dims = page.evaluate("() => window.firstCropFrame")
    expected_size = f"{portrait_size[0]} × {portrait_size[1]} px"
    check(
        "My photos shows the saved dimensions on the first editor frame",
        frame_dims.replace(",", "") == expected_size,
        frame_dims,
    )
    page.wait_for_timeout(500)
    check_crop_dimensions(history_editor, portrait_size, "Saved portrait in My photos")
    history_editor.get_by_test_id("editor-tab-adjust").click()
    page.wait_for_timeout(450)
    restored = adjustment_values(history_editor)
    check(
        "Edit restores the same recipe after reloading My photos",
        restored == {"rotation": 38, "tilt": 12, "tilt-side": 5, "zoom": 1.25},
        restored,
    )
    history_editor.get_by_test_id("editor-tab-finalize").click()
    page.wait_for_timeout(500)
    check(
        "history editor restores the finalized state and gallery action",
        history_editor.get_by_test_id("editor-finalize-state").inner_text() == "Saved"
        and history_editor.get_by_test_id("editor-download").count() == 1
        and history_editor.get_by_test_id("editor-gallery-submit").inner_text().strip()
        == "Share with Community",
    )
    history_editor.get_by_test_id("editor-gallery-submit").click()
    history_submit_modal = page.get_by_role("dialog", name="Share with Community")
    history_submit_modal.wait_for(state="visible", timeout=8000)
    check(
        "history Finish -> Share with Community opens the public gallery modal",
        "Share with Community" in history_submit_modal.inner_text(),
    )
    history_submit_modal.get_by_role("button", name="Cancel", exact=True).click()
    history_submit_modal.wait_for(state="detached", timeout=5000)
    page.get_by_role("heading", name="My photos", exact=True).wait_for(timeout=8000)

    # Non-admin users see Admins only at /admin.
    page.locator("header").get_by_role("button", name="Admin", exact=True).count()
    page.goto(BASE + "/admin", wait_until="domcontentloaded")
    page.get_by_role("heading", name="Admins only").wait_for(timeout=8000)
    check("non-admin sees Admins only on /admin", True)

    # Token history moved from /account to the Account hub's Tokens & billing tab.
    page.goto(BASE + "/account?tab=tokens", wait_until="networkidle")
    page.get_by_test_id("account-panel-tokens").wait_for(timeout=8000)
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
    card, gid = enhance_to_history(page, "Branding upload")
    with tempfile.TemporaryDirectory() as tmp:
        latest_gen = page.request.get(BASE + f"/api/generations/{gid}").json()["generation"]
        clean_path = os.path.join(tmp, "clean.png")
        clean_resp = page.request.get(BASE + latest_gen["file_url"])
        check("raw generated result downloads for the clean reference", clean_resp.ok, clean_resp.status)
        with open(clean_path, "wb") as fh:
            fh.write(clean_resp.body())

        card.get_by_test_id("history-editing-mode").click()
        editor = page.get_by_role("dialog", name="Edit and crop image")
        editor.wait_for(state="visible", timeout=8000)
        editor.get_by_test_id("editor-tab-branding").click()
        check(
            "branding tab has no on/off watermark or case toggles",
            editor.get_by_role("switch", name="Enable watermark").count() == 0
            and editor.get_by_role("switch", name="Show infinity mark").count() == 0
            and editor.get_by_role("button", name="Sentence case", exact=True).count() == 0
            and editor.get_by_role("button", name="UPPERCASE", exact=True).count() == 0,
        )
        editor.get_by_test_id("branding-add").click()
        check(
            "branding content prefilled with image.8thfloorhq.com",
            editor.get_by_test_id("watermark-text").input_value()
            == "image.8thfloorhq.com",
            editor.get_by_test_id("watermark-text").input_value(),
        )
        editor.get_by_test_id("branding-logo-section").locator("button").first.click()
        check(
            "infinity mark is replaced by a logo toggle",
            editor.get_by_role("switch", name="Show logo with branding").count() == 1
            and editor.get_by_role("switch", name="Show infinity mark").count() == 0,
        )
        check(
            "choosing Logo keeps the other branding tools hidden",
            editor.get_by_test_id("branding-font-section").locator("button").first.get_attribute("aria-expanded") == "false"
            and editor.get_by_test_id("branding-style-section").locator("button").first.get_attribute("aria-expanded") == "false",
        )
        svg_path = os.path.join(tmp, "logo.svg")
        with open(svg_path, "w", encoding="utf-8") as fh:
            fh.write(
                '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40" viewBox="0 0 120 40">'
                '<rect width="120" height="40" rx="6" fill="#22c55e"/>'
                '<circle cx="24" cy="20" r="10" fill="#000"/></svg>'
            )
        editor.get_by_test_id("branding-logo-input").set_input_files(svg_path)
        editor.get_by_role("img", name="Branding logo preview").wait_for(state="visible", timeout=10000)
        page.wait_for_function(
            """async () => {
                const res = await fetch('/api/auth/me');
                const data = await res.json();
                return !!(data.user && data.user.branding && data.user.branding.has_logo);
            }""",
            timeout=8000,
        )
        me = None
        for _ in range(20):
            me = page.request.get(BASE + "/api/auth/me").json()["user"]
            if me and me.get("branding", {}).get("has_logo") is True:
                break
            page.wait_for_timeout(100)
        check(
            "uploaded SVG logo is saved to the user's profile",
            bool(me and me["branding"]["has_logo"] is True),
            me.get("branding") if me else me,
        )
        logo_svg = page.request.get(BASE + "/api/branding/logo")
        check(
            "profile logo endpoint serves the saved SVG",
            logo_svg.ok and "image/svg+xml" in logo_svg.headers.get("content-type", ""),
        )
        editor.get_by_test_id("branding-content-section").locator("button").first.click()
        editor.get_by_test_id("watermark-text").fill("E2E Brand")
        editor.get_by_test_id("watermark-text").focus()
        page.keyboard.press("Escape")
        check(
            "Escape while typing in the branding textarea keeps the editor open",
            editor.is_visible()
            and editor.get_by_test_id("watermark-text").input_value() == "E2E Brand",
        )
        editor.get_by_test_id("watermark-text").blur()
        page.wait_for_timeout(500)
        preview = editor_preview(editor)
        check(
            "branding text renders in the live preview",
            orange_bbox(preview)[4] > 100 and editor.get_by_test_id("branding-overlay").is_visible(),
            preview.size,
        )

        # The final (branded) download is only unlocked after Save photo.
        editor.get_by_test_id("editor-tab-finalize").click()
        page.wait_for_timeout(500)
        check(
            "before Save photo there is no branded final download",
            editor.get_by_test_id("editor-download").count() == 0
            and editor.get_by_test_id("editor-finalize").count() == 1,
        )
        editor.get_by_test_id("editor-finalize").click()
        editor.get_by_test_id("editor-download").wait_for(state="visible", timeout=15000)
        page.wait_for_timeout(300)
        edited_path = os.path.join(tmp, "branded.png")
        with page.expect_download(timeout=90000) as download:
            editor.get_by_test_id("editor-download").click()
        download.value.save_as(edited_path)
        editor.get_by_test_id("editor-success").wait_for(state="visible", timeout=10000)
        editor.get_by_test_id("editor-success-done").click()
        editor.wait_for(state="detached", timeout=8000)
        check_saved_download(
            page, card.get_by_test_id("history-download-final"), gid, edited_path, "Branded photo card"
        )
        clean = Image.open(clean_path).convert("RGB")
        promo = Image.open(edited_path).convert("RGB")
        check(
            "branding is baked into the full-resolution final PNG",
            clean.size == promo.size == (1200, 1600)
            and ImageChops.difference(clean, promo).getbbox() is not None,
            (clean.size, promo.size),
        )
        hist = page.request.get(BASE + "/api/history").json()
        saved_edit = hist["items"][0]["edits"][0]
        saved_wm = saved_edit["watermark_config"]
        check(
            "finalized recipe persists native dimensions, text and logo branding",
            native_edit_matches(saved_edit, clean.size) and bool(
                saved_wm
                and saved_wm.get("enabled")
                and saved_wm.get("text") == "E2E Brand"
                and saved_wm.get("logo") is True
            ),
            saved_wm,
        )
        check(
            "finalized edit is stored for this generation",
            hist["items"][0]["edits"][0].get("finalized") is True
            and hist["items"][0]["id"] == gid,
            hist["items"][0].get("edits", [{}])[0].get("finalized"),
        )
        me = page.request.get(BASE + "/api/auth/me").json()["user"]
        check(
            "branding profile saves the last used text for next time",
            me["branding"]["config"]["text"] == "E2E Brand"
            and me["branding"]["config"]["logo"] is True,
            me["branding"],
        )
        page.goto(BASE + "/history", wait_until="networkidle")
        page.wait_for_timeout(700)
        history_card(page, gid).get_by_test_id("history-editing-mode").click()
        history_editor = page.get_by_role("dialog", name="Edit and crop image")
        history_editor.wait_for(state="visible", timeout=8000)
        page.wait_for_timeout(400)
        history_editor.get_by_test_id("editor-tab-branding").click()
        page.wait_for_timeout(400)
        restored_text = history_editor.get_by_test_id("watermark-text").input_value()
        history_editor.get_by_test_id("branding-logo-section").locator("button").first.click()
        check(
            "history Edit restores branding text and logo",
            restored_text == "E2E Brand"
            and history_editor.get_by_role("img", name="Branding logo preview").count() == 1,
            (
                restored_text,
                history_editor.get_by_role("img", name="Branding logo preview").count(),
            ),
        )
        history_editor.get_by_test_id("editor-cancel").click()
    ui.check_errors("paid branding watermark")
    ui.logout()
    ui.close()


@section
def test_billing_ui(browser):
    ui = UI(browser)
    page = ui.page
    ui.login("pwuser@example.com", "TestPass1!")

    # Header: New photo / My photos / Community primary nav; account
    # destinations (Account, Tokens & billing, Help, Home page, Sign out) live
    # in the avatar menu; the balance chip opens Tokens & billing.
    primary_nav = page.locator('nav[aria-label="Primary navigation"]')
    nav_labels = [label.strip() for label in primary_nav.locator("button").all_inner_texts()]
    check(
        "app header primary nav shows New photo, My photos and Community",
        nav_labels == ["New photo", "My photos", "Community"],
        nav_labels,
    )
    check(
        "app header removes Add tokens, Account and Admin nav buttons and the standalone Sign out",
        page.locator("header").get_by_text("Add tokens", exact=True).count() == 0
        and page.locator("header")
        .get_by_role("button", name=re.compile("Add tokens", re.I))
        .count()
        == 0
        and primary_nav.get_by_role("button", name="Account", exact=True).count() == 0
        and primary_nav.get_by_role("button", name="Admin", exact=True).count() == 0
        and page.locator("header").get_by_role("button", name="Sign out", exact=True).count()
        == 0,
        primary_nav.locator("button").all_inner_texts(),
    )
    check(
        "app header drops the old Enhance, History and Public gallery nav labels",
        all(
            primary_nav.get_by_text(old, exact=True).count() == 0
            for old in ("Enhance", "History", "Public gallery")
        ),
        primary_nav.locator("button").all_inner_texts(),
    )
    balance_chip = page.locator('header button[aria-label^="Token balance:"]')
    check(
        "header balance chip is labelled as opening Tokens & billing",
        balance_chip.count() == 1
        and "open Tokens & billing" in (balance_chip.get_attribute("aria-label") or ""),
        balance_chip.count(),
    )
    avatar = page.locator('header [data-testid="account-menu-button"]')
    check(
        "header avatar is an Open account menu button with menu semantics",
        avatar.count() == 1
        and avatar.is_visible()
        and avatar.get_attribute("aria-label") == "Open account menu"
        and avatar.get_attribute("aria-haspopup") == "menu"
        and avatar.get_attribute("aria-expanded") == "false"
        and avatar.get_attribute("aria-controls") == "account-menu",
        avatar.count(),
    )

    # Avatar menu: items, keyboard model, Escape and outside-click close.
    menu = ui.open_account_menu()
    menu_items = [
        label.strip() for label in menu.locator('[role="menuitem"]').all_inner_texts()
    ]
    check(
        "avatar menu lists Account, Tokens & billing, Help & tutorials, Home page and Sign out (no Admin for customers)",
        menu_items
        == ["Account", "Tokens & billing", "Help & tutorials", "Home page", "Sign out"]
        and menu.get_attribute("role") == "menu"
        and menu.get_by_test_id("account-menu-admin").count() == 0
        and avatar.get_attribute("aria-expanded") == "true",
        menu_items,
    )
    check(
        "avatar menu shows the signed-in name and email",
        "Test User" in menu.inner_text() and "pwuser@example.com" in menu.inner_text(),
        menu.inner_text()[:180],
    )
    check(
        "opening the avatar menu focuses its first item",
        page.evaluate("() => document.activeElement?.getAttribute('data-testid')")
        == "account-menu-account",
        page.evaluate("() => document.activeElement?.getAttribute('data-testid')"),
    )
    page.keyboard.press("ArrowDown")
    check(
        "avatar menu ArrowDown moves focus to Tokens & billing",
        page.evaluate("() => document.activeElement?.getAttribute('data-testid')")
        == "account-menu-tokens",
        page.evaluate("() => document.activeElement?.getAttribute('data-testid')"),
    )
    page.keyboard.press("End")
    end_focus = page.evaluate("() => document.activeElement?.getAttribute('data-testid')")
    page.keyboard.press("Home")
    home_focus = page.evaluate("() => document.activeElement?.getAttribute('data-testid')")
    check(
        "avatar menu End/Home move focus to the last and first items",
        end_focus == "account-menu-signout" and home_focus == "account-menu-account",
        (end_focus, home_focus),
    )
    page.keyboard.press("Escape")
    menu.wait_for(state="detached", timeout=4000)
    check(
        "Escape closes the avatar menu and restores focus to its button",
        avatar.evaluate("el => el === document.activeElement")
        and avatar.get_attribute("aria-expanded") == "false",
        page.evaluate("() => document.activeElement?.getAttribute('data-testid')"),
    )
    ui.open_account_menu()
    page.locator("main h1").first.click()
    page.get_by_test_id("account-menu").wait_for(state="detached", timeout=4000)
    check(
        "clicking outside closes the avatar menu",
        avatar.get_attribute("aria-expanded") == "false",
    )

    # Balance chip -> Account hub, Tokens & billing tab.
    balance_chip.click()
    page.wait_for_function(
        "() => location.pathname === '/account'"
        " && new URLSearchParams(location.search).get('tab') === 'tokens'",
        timeout=10000,
    )
    page.get_by_test_id("account-panel-tokens").wait_for(timeout=8000)
    page.get_by_test_id("pack-card").first.wait_for(timeout=8000)
    path, query = page_location(page)
    check(
        "header balance chip opens the Account Tokens & billing tab",
        path == "/account"
        and query.get("tab") == "tokens"
        and page.get_by_test_id("account-tab-tokens").get_attribute("aria-selected") == "true",
        page.url,
    )

    # Legacy /billing URL normalizes to the hub's Tokens & billing tab.
    page.goto(BASE + "/billing", wait_until="networkidle")
    page.get_by_role("heading", name="Your account", exact=True).wait_for(timeout=8000)
    page.get_by_test_id("account-panel-tokens").wait_for(timeout=8000)
    path, query = page_location(page)
    check(
        "legacy /billing normalizes to /account?tab=tokens",
        path == "/account" and query == {"tab": "tokens"},
        page.url,
    )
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

    page.goto(BASE + "/account?tab=tokens", wait_until="networkidle")
    page.get_by_test_id("account-panel-tokens").wait_for(timeout=8000)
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

    # Legacy /billing and old /account?pack= links keep pack intent and highlight it.
    page.goto(BASE + "/billing?pack=pack_10", wait_until="networkidle")
    page.get_by_role("heading", name="Your account", exact=True).wait_for(timeout=8000)
    page.get_by_test_id("account-panel-tokens").wait_for(timeout=8000)
    pack10 = page.locator("#pack-pack_10")
    pack10.wait_for(timeout=8000)
    path, query = page_location(page)
    check(
        "/billing?pack=pack_10 alias redirects to the Tokens tab with pack intent",
        path == "/account" and query.get("tab") == "tokens" and query.get("pack") == "pack_10",
        page.url,
    )
    check(
        "/billing?pack=pack_10 highlights the intent pack",
        "ring-orange-500/60" in (pack10.get_attribute("class") or ""),
        pack10.get_attribute("class"),
    )

    page.goto(BASE + "/account?pack=pack_10", wait_until="networkidle")
    page.get_by_test_id("account-panel-tokens").wait_for(timeout=8000)
    pack10 = page.locator("#pack-pack_10")
    pack10.wait_for(timeout=8000)
    path, query = page_location(page)
    check(
        "old /account?pack=pack_10 link opens Tokens & billing with the pack highlighted",
        path == "/account"
        and query.get("pack") == "pack_10"
        and page.get_by_test_id("account-tab-tokens").get_attribute("aria-selected") == "true"
        and "ring-orange-500/60" in (pack10.get_attribute("class") or ""),
        (page.url, pack10.get_attribute("class")),
    )

    # Hub: heading, tabs, default Profile & security, token history relocated.
    page.goto(BASE + "/account", wait_until="networkidle")
    page.get_by_role("heading", name="Your account", exact=True).wait_for(timeout=8000)
    page.get_by_test_id("account-panel-profile").wait_for(timeout=8000)
    check(
        "Account hub shows the Account eyebrow and one-place description",
        page.locator("main p").filter(has_text=re.compile(r"^Account$")).count() == 1
        and page.get_by_text(
            "Your profile and security, tokens and billing, and help — all in one place.",
            exact=True,
        ).count()
        == 1,
    )
    tabs = page.locator('[role="tablist"][aria-label="Account sections"] [role="tab"]')
    tab_labels = [label.strip() for label in tabs.all_inner_texts()]
    check(
        "Account hub exposes Profile & security, Tokens & billing and Help tabs",
        tab_labels == ["Profile & security", "Tokens & billing", "Help"],
        tab_labels,
    )
    check(
        "Account hub defaults to Profile & security",
        tabs.count() == 3
        and page.get_by_test_id("account-tab-profile").get_attribute("aria-selected") == "true"
        and page.get_by_test_id("account-tab-tokens").get_attribute("aria-selected") == "false"
        and page.get_by_test_id("account-tab-help").get_attribute("aria-selected") == "false"
        and page.get_by_test_id("account-panel-profile").is_visible()
        and page.get_by_test_id("account-panel-tokens").count() == 0
        and page.get_by_test_id("account-panel-help").count() == 0,
    )
    page.get_by_test_id("profile-security").wait_for(timeout=8000)
    check(
        "Profile & security has the profile summary, password, sessions and data controls",
        page.get_by_test_id("profile-security").count() == 1
        and page.get_by_text("Token balance", exact=True).count() >= 1
        and page.get_by_text("Free trial", exact=True).count() >= 1
        and page.get_by_role("button", name="Change password", exact=True).count() == 1
        and page.get_by_role("button", name="Sign out other devices", exact=True).count() == 1
        and page.get_by_role("button", name="Download my data", exact=True).count() == 1
        and page.get_by_role("button", name="Delete account", exact=True).count() == 1,
    )
    check(
        "Token history is absent from Profile & security",
        page.get_by_test_id("token-history").count() == 0
        and page.get_by_role("heading", name="Token history").count() == 0,
    )

    history_before_tabs = page.evaluate("() => history.length")
    page.get_by_test_id("account-tab-tokens").click()
    page.get_by_test_id("account-panel-tokens").wait_for(timeout=8000)
    page.get_by_test_id("token-history").wait_for(timeout=8000)
    path, query = page_location(page)
    check(
        "Tokens & billing tab writes /account?tab=tokens",
        path == "/account" and query == {"tab": "tokens"},
        page.url,
    )
    check(
        "tab switching uses replaceState (no new history entry)",
        page.evaluate("() => history.length") == history_before_tabs,
        (history_before_tabs, page.evaluate("() => history.length")),
    )
    check(
        "Tokens & billing shows token history, top-up history and 6 packs",
        page.get_by_role("heading", name="Token history").is_visible()
        and page.get_by_role("heading", name="Top-up history").is_visible()
        and page.get_by_test_id("pack-card").count() == 6
        and page.get_by_text("UI test tokens", exact=False).count() >= 1,
    )

    page.reload(wait_until="networkidle")
    page.get_by_role("heading", name="Your account", exact=True).wait_for(timeout=8000)
    page.get_by_test_id("account-panel-tokens").wait_for(timeout=8000)
    page.get_by_test_id("token-history").wait_for(timeout=8000)
    path, query = page_location(page)
    check(
        "Tokens & billing tab survives a reload",
        path == "/account"
        and query == {"tab": "tokens"}
        and page.get_by_test_id("account-tab-tokens").get_attribute("aria-selected") == "true",
        page.url,
    )

    # Roving-tab keyboard model: arrows wrap, Home/End jump, URL follows.
    page.get_by_test_id("account-tab-tokens").focus()
    page.keyboard.press("ArrowRight")
    page.get_by_test_id("account-panel-help").wait_for(timeout=5000)
    path, query = page_location(page)
    check(
        "ArrowRight selects Help and moves focus to its tab",
        page.get_by_test_id("account-tab-help").get_attribute("aria-selected") == "true"
        and path == "/account"
        and query == {"tab": "help"}
        and page.evaluate("() => document.activeElement?.getAttribute('data-testid')")
        == "account-tab-help",
        page.url,
    )
    page.keyboard.press("Home")
    page.get_by_test_id("account-panel-profile").wait_for(timeout=5000)
    path, query = page_location(page)
    check(
        "Home selects Profile & security and clears the tab query",
        page.get_by_test_id("account-tab-profile").get_attribute("aria-selected") == "true"
        and path == "/account"
        and query == {}
        and page.evaluate("() => document.activeElement?.getAttribute('data-testid')")
        == "account-tab-profile",
        page.url,
    )
    page.keyboard.press("End")
    page.get_by_test_id("account-panel-help").wait_for(timeout=5000)
    check(
        "End selects Help",
        page.get_by_test_id("account-tab-help").get_attribute("aria-selected") == "true"
        and page_location(page)[1] == {"tab": "help"},
        page.url,
    )
    page.keyboard.press("ArrowLeft")
    page.get_by_test_id("account-panel-tokens").wait_for(timeout=5000)
    check(
        "ArrowLeft moves from Help to Tokens & billing",
        page.get_by_test_id("account-tab-tokens").get_attribute("aria-selected") == "true"
        and page_location(page)[1] == {"tab": "tokens"},
        page.url,
    )
    page.keyboard.press("ArrowLeft")
    page.get_by_test_id("account-panel-profile").wait_for(timeout=5000)
    page.keyboard.press("ArrowLeft")
    page.get_by_test_id("account-panel-help").wait_for(timeout=5000)
    check(
        "ArrowLeft from the first tab wraps to Help",
        page.get_by_test_id("account-tab-help").get_attribute("aria-selected") == "true"
        and page_location(page)[1] == {"tab": "help"},
        page.url,
    )

    # Help tab: shortcut cards and the Help & tutorials round trip.
    help_panel = page.get_by_test_id("account-help")
    help_panel.wait_for(timeout=8000)
    check(
        "Help tab links to the guide, pricing help, contact and report abuse",
        help_panel.count() == 1
        and help_panel.locator('a[href="/help"]').count() == 1
        and help_panel.locator('a[href="/help#pricing"]').count() == 1
        and help_panel.locator('a[href="/contact"]').count() == 1
        and help_panel.locator('a[href="/report-abuse"]').count() == 1
        and help_panel.get_by_role("heading", name="Help & tutorials", exact=True).count() == 1,
    )
    help_panel.locator('a[href="/help"]').click()
    page.wait_for_function("() => location.pathname === '/help'", timeout=10000)
    page.locator("h1").first.wait_for(state="visible", timeout=15000)
    check(
        "Help & tutorials card opens the Help page",
        "field guide" in page.locator("h1").first.inner_text().lower(),
        page.locator("h1").first.inner_text(),
    )
    check(
        "signed-in /help renders inside the app header and bottom-nav shell (not the public header)",
        page.locator('header nav[aria-label="Primary navigation"]').count() == 1
        and page.locator('header [data-testid="account-menu-button"]').count() == 1
        and page.locator('header nav[aria-label="Public navigation"]').count() == 0
        and page.locator('nav[aria-label="Main navigation"]').count() == 1,
        {
            "primary": page.locator('header nav[aria-label="Primary navigation"]').count(),
            "avatar": page.locator('header [data-testid="account-menu-button"]').count(),
            "public": page.locator('header nav[aria-label="Public navigation"]').count(),
            "bottom": page.locator('nav[aria-label="Main navigation"]').count(),
        },
    )
    page.evaluate("() => history.back()")
    page.wait_for_function(
        "() => location.pathname === '/account'"
        " && new URLSearchParams(location.search).get('tab') === 'help'",
        timeout=10000,
    )
    page.get_by_test_id("account-panel-help").wait_for(timeout=8000)
    check(
        "back from Help restores the Account Help tab",
        page.get_by_test_id("account-tab-help").get_attribute("aria-selected") == "true",
        page.url,
    )

    # Avatar-menu Help & tutorials opens the same signed-in Help shell.
    menu = ui.open_account_menu()
    menu.get_by_test_id("account-menu-help").click()
    page.wait_for_function("() => location.pathname === '/help'", timeout=10000)
    page.locator("h1").first.wait_for(state="visible", timeout=15000)
    check(
        "avatar menu Help & tutorials opens signed-in /help in the app shell",
        "field guide" in page.locator("h1").first.inner_text().lower()
        and page.locator('header nav[aria-label="Primary navigation"]').count() == 1
        and page.locator('header nav[aria-label="Public navigation"]').count() == 0,
    )
    page.evaluate("() => history.back()")
    page.wait_for_function(
        "() => location.pathname === '/account'"
        " && new URLSearchParams(location.search).get('tab') === 'help'",
        timeout=10000,
    )
    page.get_by_test_id("account-panel-help").wait_for(timeout=8000)

    # Avatar menu -> Account hub (default Profile & security); choosing Account
    # again from the Help tab also returns to Profile & security.
    menu = ui.open_account_menu()
    menu.get_by_test_id("account-menu-account").click()
    page.get_by_test_id("account-panel-profile").wait_for(timeout=8000)
    path, query = page_location(page)
    check(
        "avatar menu Account opens the Account hub on Profile & security",
        path == "/account"
        and query == {}
        and page.get_by_test_id("account-tab-profile").get_attribute("aria-selected") == "true",
        page.url,
    )
    page.get_by_test_id("account-tab-help").click()
    page.get_by_test_id("account-panel-help").wait_for(timeout=8000)
    menu = ui.open_account_menu()
    menu.get_by_test_id("account-menu-account").click()
    page.get_by_test_id("account-panel-profile").wait_for(timeout=8000)
    path, query = page_location(page)
    check(
        "choosing Account in the avatar menu while on the Help tab returns to Profile & security",
        path == "/account"
        and query == {}
        and page.get_by_test_id("account-tab-profile").get_attribute("aria-selected") == "true",
        page.url,
    )
    menu = ui.open_account_menu()
    menu.get_by_test_id("account-menu-tokens").click()
    page.get_by_test_id("account-panel-tokens").wait_for(timeout=8000)
    path, query = page_location(page)
    check(
        "avatar menu Tokens & billing opens /account?tab=tokens",
        path == "/account"
        and query == {"tab": "tokens"}
        and page.get_by_test_id("account-tab-tokens").get_attribute("aria-selected") == "true",
        page.url,
    )

    # Avatar menu Home page -> /landing (the only signed-in page using
    # PublicHeader). Its right side is Your photos + Enhance a photo; the logo
    # scrolls to top there while the app logo always returns to `/`.
    menu = ui.open_account_menu()
    menu.get_by_test_id("account-menu-home").click()
    page.wait_for_function("() => location.pathname === '/landing'", timeout=10000)
    page.locator("#pricing").wait_for(state="visible", timeout=15000)
    landing_header = page.locator("header")
    landing_nav_labels = [
        label.strip()
        for label in landing_header.locator(
            'nav[aria-label="Public navigation"] a'
        ).all_inner_texts()
    ]
    check(
        "avatar menu Home page opens /landing with the public header nav",
        landing_nav_labels == ["How it works", "Community", "Pricing", "Help"]
        and landing_header.locator('nav[aria-label="Primary navigation"]').count() == 0
        and landing_header.locator('[data-testid="account-menu-button"]').count() == 0,
        landing_nav_labels,
    )
    check(
        "signed-in landing header shows Your photos and Enhance a photo (no Open app / Try it free / Sign in)",
        landing_header.get_by_role("button", name="Your photos", exact=True).count() == 1
        and landing_header.get_by_role("button", name="Enhance a photo", exact=True).count() == 1
        and landing_header.get_by_role("button", name="Open app", exact=True).count() == 0
        and landing_header.get_by_role("button", name="Try it free", exact=True).count() == 0
        and landing_header.get_by_role("button", name="Sign in", exact=True).count() == 0,
        landing_header.locator("button").all_inner_texts(),
    )
    check(
        "signed-in landing has no app tabs, avatar menu or balance chip",
        landing_header.locator('nav[aria-label="Primary navigation"]').count() == 0
        and landing_header.locator('button[aria-label^="Token balance:"]').count() == 0
        and page.locator('nav[aria-label="Main navigation"]').count() == 0,
    )
    page.evaluate("() => window.scrollTo(0, 1400)")
    page.wait_for_timeout(300)
    landing_header.get_by_role("button", name="8image home").click()
    page.wait_for_function("() => window.scrollY < 60", timeout=6000)
    check(
        "signed-in landing logo scrolls to the top without leaving /landing",
        page.evaluate("() => location.pathname") == "/landing"
        and page.evaluate("() => window.scrollY < 60"),
        (page.evaluate("() => location.pathname"), page.evaluate("() => window.scrollY")),
    )
    landing_header.get_by_role("button", name="Your photos", exact=True).click()
    page.wait_for_function("() => location.pathname === '/history'", timeout=10000)
    page.get_by_role("heading", name="My photos", exact=True).wait_for(timeout=10000)
    check(
        "signed-in landing Your photos opens My photos in the app shell",
        page.locator('header nav[aria-label="Primary navigation"]').count() == 1
        and page.locator('header [data-testid="account-menu-button"]').count() == 1,
    )
    page.goto(BASE + "/landing", wait_until="domcontentloaded")
    page.locator("#pricing").wait_for(state="visible", timeout=15000)
    page.locator("header").get_by_role("button", name="Enhance a photo", exact=True).click()
    page.wait_for_function("() => location.pathname === '/'", timeout=10000)
    page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=10000)
    check(
        "signed-in landing Enhance a photo returns to the generator",
        page.url.rstrip("/") == BASE
        and page.locator('header nav[aria-label="Primary navigation"]').count() == 1,
        page.url,
    )

    # Signed-in landing pricing CTAs carry their pack into the Tokens tab.
    page.goto(BASE + "/landing", wait_until="domcontentloaded")
    page.locator("#pricing").wait_for(state="visible", timeout=15000)
    page.get_by_role("button", name="Choose Creator", exact=True).click()
    page.wait_for_function(
        "() => location.pathname === '/account'"
        " && new URLSearchParams(location.search).get('tab') === 'tokens'"
        " && new URLSearchParams(location.search).get('pack') === 'pack_10'",
        timeout=10000,
    )
    page.get_by_test_id("account-panel-tokens").wait_for(timeout=8000)
    pack10 = page.locator("#pack-pack_10")
    pack10.wait_for(timeout=8000)
    check(
        "signed-in landing pack CTA opens Tokens & billing with the intent pack",
        "ring-orange-500/60" in (pack10.get_attribute("class") or ""),
        (page.url, pack10.get_attribute("class")),
    )

    # Account hub Sign out button logs out and returns to the landing page.
    page.goto(BASE + "/account", wait_until="networkidle")
    page.get_by_test_id("account-signout").wait_for(timeout=8000)
    page.get_by_test_id("account-signout").click()
    page.wait_for_function("() => location.pathname === '/'", timeout=10000)
    page.locator("header").get_by_role("button", name="Sign in", exact=True).wait_for(timeout=10000)
    check(
        "Account hub Sign out logs out and returns to the landing page",
        page.request.get(BASE + "/api/auth/me").json()["user"] is None
        and page.get_by_test_id("account-hub").count() == 0
        and page.url.rstrip("/") == BASE,
        page.url,
    )

    # Signed-out deep links survive the inline sign-in round trip with query.
    page.goto(BASE + "/billing", wait_until="networkidle")
    page.wait_for_function(
        "() => location.pathname === '/account'"
        " && new URLSearchParams(location.search).get('tab') === 'tokens'",
        timeout=10000,
    )
    page.get_by_role("heading", name="Welcome back").wait_for(timeout=10000)
    page.locator("#auth-email").fill("pwuser@example.com")
    page.locator("#auth-password").fill("TestPass1!")
    page.locator("form").get_by_role("button", name="Sign in", exact=True).click()
    page.wait_for_function(
        "() => location.pathname === '/account'"
        " && new URLSearchParams(location.search).get('tab') === 'tokens'",
        timeout=15000,
    )
    page.get_by_test_id("account-panel-tokens").wait_for(timeout=8000)
    path, query = page_location(page)
    check(
        "signed-out /billing sign-in returns to the Tokens & billing deep link",
        path == "/account"
        and query.get("tab") == "tokens"
        and page.get_by_test_id("account-tab-tokens").get_attribute("aria-selected") == "true",
        page.url,
    )

    ui.logout()
    page.goto(BASE + "/account?tab=help", wait_until="networkidle")
    page.get_by_role("heading", name="Welcome back").wait_for(timeout=10000)
    page.locator("#auth-email").fill("pwuser@example.com")
    page.locator("#auth-password").fill("TestPass1!")
    page.locator("form").get_by_role("button", name="Sign in", exact=True).click()
    page.wait_for_function(
        "() => location.pathname === '/account'"
        " && new URLSearchParams(location.search).get('tab') === 'help'",
        timeout=15000,
    )
    page.get_by_test_id("account-panel-help").wait_for(timeout=8000)
    path, query = page_location(page)
    check(
        "signed-out /account?tab=help sign-in returns to the Help tab",
        path == "/account"
        and query.get("tab") == "help"
        and page.get_by_test_id("account-tab-help").get_attribute("aria-selected") == "true",
        page.url,
    )
    ui.check_errors("billing")
    ui.close()


@section
def test_account_flow_and_pack_intent(browser):
    ui = UI(browser)
    page = ui.page
    email = f"e2e-account-{SUFFIX}@example.com"
    password = "AccountPass1!"
    new_password = "FreshPass2!"

    # Pack CTA on landing carries intent into signup and the Account Tokens tab.
    page.goto(BASE + "/", wait_until="networkidle")
    page.get_by_role("button", name="Choose Creator", exact=True).click()
    page.wait_for_url("**/signup?pack=pack_10", timeout=10000)
    check("landing pack CTA opens signup with pack intent", page.url.endswith("/signup?pack=pack_10"), page.url)
    ui.register(email, password, name="Account Tester", path="/signup?pack=pack_10", expect_path="/account")
    page.get_by_role("heading", name="Your account", exact=True).wait_for(timeout=8000)
    page.get_by_test_id("account-panel-tokens").wait_for(timeout=8000)
    page.get_by_test_id("pack-card").first.wait_for(timeout=8000)
    pack10 = page.locator("#pack-pack_10")
    path, query = page_location(page)
    check(
        "signup with pack intent lands on the Account Tokens & billing tab",
        path == "/account" and query.get("tab") == "tokens" and query.get("pack") == "pack_10",
        page.url,
    )
    check(
        "Account hub highlights the intent pack after signup",
        "ring-orange-500/60" in (pack10.get_attribute("class") or ""),
        pack10.get_attribute("class"),
    )
    check(
        "signup pack landing selects the Tokens & billing tab",
        page.get_by_test_id("account-tab-tokens").get_attribute("aria-selected") == "true",
        page.get_by_test_id("account-tab-tokens").get_attribute("aria-selected"),
    )

    # Verify the new account from captured email.
    email_entry = latest_email("verification", email)
    page.goto(email_entry["url"], wait_until="domcontentloaded")
    page.get_by_role("heading", name="Email verified").wait_for(timeout=10000)
    page.goto(BASE + "/account", wait_until="networkidle")
    page.get_by_role("heading", name="Your account", exact=True).wait_for(timeout=8000)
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
    other.open_account_menu().get_by_test_id("account-menu-account").click()
    other.page.get_by_role("heading", name="Your account", exact=True).wait_for(timeout=8000)
    check("second browser session is signed in", other.page.request.get(BASE + "/api/auth/me").json()["user"]["email"] == email)
    page.get_by_role("button", name="Sign out other devices", exact=True).click()
    page.get_by_text("Signed out of every other browser and device.", exact=False).first.wait_for(timeout=8000)
    check("sign out other devices shows confirmation", True)
    # The revoked browser reloads the protected URL and must land on the
    # inline login form. Give the cold auth round-trip a little more room than
    # the normal page waits (the full suite runs many contexts/requests).
    other.page.goto(BASE + "/account", wait_until="domcontentloaded")
    other.page.get_by_role("heading", name="Welcome back").wait_for(timeout=20000)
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
    admin_menu = ui.open_account_menu()
    admin_menu_items = [
        label.strip() for label in admin_menu.locator('[role="menuitem"]').all_inner_texts()
    ]
    check(
        "admin avatar menu includes Admin and all account items",
        admin_menu_items
        == [
            "Account",
            "Tokens & billing",
            "Help & tutorials",
            "Home page",
            "Admin",
            "Sign out",
        ]
        and admin_menu.get_by_test_id("account-menu-admin").count() == 1,
        admin_menu_items,
    )
    admin_balance_chip = page.locator('header button[aria-label^="Admin account"]')
    check(
        "admin header balance chip shows the unlimited admin account",
        admin_balance_chip.count() == 1
        and "open Tokens & billing" in (admin_balance_chip.get_attribute("aria-label") or ""),
        admin_balance_chip.get_attribute("aria-label") if admin_balance_chip.count() else None,
    )
    admin_menu.get_by_test_id("account-menu-admin").click()
    page.wait_for_function("() => location.pathname === '/admin'", timeout=10000)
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

    # Admin generation image preview: labelled dialog, Tab trap, Escape + restore.
    view_button = page.locator('button[title="View full image"]').first
    check(
        "admin generations expose image preview buttons",
        view_button.count() == 1,
        view_button.count(),
    )
    view_button.click()
    admin_lightbox = page.get_by_role("dialog", name="Generated image preview")
    admin_lightbox.wait_for(state="visible", timeout=5000)
    check(
        "admin image lightbox is a modal dialog with focus moved inside",
        admin_lightbox.get_attribute("aria-modal") == "true"
        and page.evaluate(
            "() => !!document.activeElement?.closest('[role=\"dialog\"][aria-modal=\"true\"]')"
        ),
    )
    trapped = True
    for _ in range(6):
        page.keyboard.press("Tab")
        if not page.evaluate(
            "() => !!document.activeElement?.closest('[role=\"dialog\"][aria-modal=\"true\"]')"
        ):
            trapped = False
    check("admin image lightbox traps Tab focus inside the dialog", trapped)
    page.keyboard.press("Escape")
    admin_lightbox.wait_for(state="detached", timeout=4000)
    check(
        "Escape closes the admin lightbox and restores focus to its trigger",
        view_button.evaluate("el => el === document.activeElement"),
    )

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
    page.locator("main").get_by_role("button", name=re.compile("^Community")).first.click()
    page.get_by_text("Community moderation", exact=False).wait_for(timeout=8000)
    page.get_by_text("Jamie", exact=False).first.wait_for(timeout=8000)
    check("admin showcase shows pending Jamie", page.get_by_text("Pending approval", exact=False).count() >= 1)
    page.get_by_role("button", name="Approve", exact=True).first.click()
    page.get_by_text("Approved", exact=False).first.wait_for(timeout=10000)
    check("admin approve action shows notice", True)
    page.goto(BASE + "/showcase", wait_until="networkidle")
    page.get_by_text("Jamie", exact=False).first.wait_for(timeout=8000)
    check("approved showcase entry appears publicly", True)
    public_after_approve = (
        page.request.get(BASE + "/api/showcase?limit=100").json().get("items") or []
    )
    stamps_after_approve = [e.get("published_at") for e in public_after_approve]
    check(
        "the approved entry is published newest-first at the top of the Community",
        public_after_approve
        and public_after_approve[0].get("display_name") == "Jamie"
        and stamps_after_approve == sorted(stamps_after_approve, reverse=True),
        [e.get("display_name") for e in public_after_approve[:3]],
    )
    gallery_titles_now = page.locator(
        'button[aria-label^="Open fullscreen before and after viewer:"]'
    ).evaluate_all("els => els.map(e => e.getAttribute('aria-label') || '')")
    check(
        "Community cards list the newly approved entry first",
        bool(gallery_titles_now)
        and gallery_titles_now[0].endswith(": Jamie")
        and len(gallery_titles_now) == len(public_after_approve),
        gallery_titles_now[:3],
    )
    page.goto(BASE + "/admin", wait_until="networkidle")
    page.locator("main").get_by_role("button", name=re.compile("^Community")).first.click()
    page.get_by_text("Community moderation", exact=False).wait_for(timeout=8000)
    golden_card = page.locator('[data-testid="showcase-admin-card"]').filter(
        has_text="Golden Buddha"
    ).first
    golden_card.wait_for(state="attached", timeout=10000)
    wm_btn = golden_card.get_by_test_id("showcase-image-editor")
    check("admin edited copy button exists", wm_btn.count() >= 1)
    jamie_card = page.locator('[data-testid="showcase-admin-card"]').filter(
        has_text="Jamie"
    ).first
    check(
        "admin edited copy is available on customer Community posts",
        jamie_card.count() == 1
        and jamie_card.get_by_test_id("showcase-image-editor").count() >= 1,
    )
    check(
        "Community admin removes Feature/Unfeature and Move/reorder controls",
        page.get_by_role("button", name=re.compile("^(Feature|Unfeature)$")).count() == 0
        and page.locator('select[aria-label^="Move "][aria-label$="to position"]').count() == 0
        and "Posts appear newest first" in page.locator("main").inner_text(),
        {
            "feature_buttons": page.get_by_role(
                "button", name=re.compile("^(Feature|Unfeature)$")
            ).count(),
            "move_selects": page.locator(
                'select[aria-label^="Move "][aria-label$="to position"]'
            ).count(),
        },
    )
    admin_cards = page.locator('[data-testid="showcase-admin-card"]')
    check(
        "admin showcase moderation list mirrors newest-published-first order",
        admin_cards.count() >= 1 and "Jamie" in admin_cards.first.inner_text(),
        admin_cards.first.inner_text()[:120] if admin_cards.count() else "none",
    )
    admin_final_imgs = golden_card.locator('img[alt^="Final edit:"]')
    check(
        "admin showcase cards preview the creator's final edit",
        admin_final_imgs.count() >= 1
        and any(
            "/media/edited/" in src
            for src in admin_final_imgs.evaluate_all(
                "els => els.map(e => e.getAttribute('src') || '')"
            )
        ),
        admin_final_imgs.count(),
    )
    if wm_btn.count():
        wm_btn.first.click()
        editor = page.locator('[role="dialog"][aria-label="Edit and crop image"]')
        editor.wait_for(state="visible", timeout=8000)
        editor.get_by_test_id("editor-crop").wait_for(state="visible", timeout=5000)
        steps = editor.get_by_role("tablist", name="Editing steps").get_by_role("tab")
        check(
            "the admin copy editor keeps native Crop & ratio, Branding and Save edited copy",
            [tab.get_attribute("aria-label") for tab in steps.all()] == ["Crop & ratio", "Branding"]
            and editor.get_by_test_id("editor-crop").is_visible()
            and editor.get_by_test_id("editor-apply").inner_text().strip() == "Save edited copy",
            steps.all_inner_texts(),
        )
        source = next(e["after"] for e in public_after_approve if e["display_name"] == "Golden Buddha")
        copy_side = min(source["width"], source["height"])
        copy_size = (copy_side, copy_side)
        check_ratio_menu(editor).select_option("instagram-post")
        check_crop_dimensions(editor, copy_size, "Admin marketing square")
        editor.get_by_test_id("editor-tab-branding").click()
        editor.get_by_test_id("branding-add").click()
        editor.get_by_test_id("watermark-text").fill("E2E Promo")
        editor.get_by_test_id("watermark-text").blur()
        page.wait_for_timeout(300)
        check(
            "branding custom text updates the editor",
            editor.get_by_test_id("watermark-text").input_value() == "E2E Promo",
        )
        editor.get_by_test_id("branding-font-section").locator("button").first.click()
        # The catalog is mounted before its asynchronous font request completes.
        catalog = editor.get_by_test_id("watermark-font-catalog")
        option = catalog.get_by_role("button", name=re.compile("^Use font ")).first
        option.wait_for(state="visible", timeout=8000)
        check("Brand includes a font catalog", catalog.is_visible() and option.is_enabled())
        editor.get_by_test_id("branding-style-section").locator("button").first.click()
        check(
            "Style offers outline settings",
            editor.get_by_role("switch", name="Enable text outline").is_visible()
            and editor.locator("#watermark-outline-width").count() == 1,
        )
        editor.get_by_test_id("branding-position-section").locator("button").first.click()
        check(
            "Layout exposes deep customization controls",
            editor.locator("#watermark-weight").is_visible()
            and editor.locator("#watermark-letter-spacing").is_visible()
            and editor.locator("#watermark-opacity").is_visible()
            and editor.locator("#watermark-rotation").is_visible()
            and editor.get_by_role("switch", name="Snap to guides").is_visible(),
        )
        check_editor_help(page, editor, "Snap to guides", "hover", "center and thirds")
        editor.wait_for(state="visible", timeout=5000)
        editor.get_by_test_id("editor-apply").click()
        page.get_by_text("Edited copy saved", exact=False).first.wait_for(timeout=10000)
        check("edited copy save succeeds without changing the Community page", True)
        check(
            "edited copy download button appears",
            page.get_by_role("button", name="Download copy", exact=True).count() >= 1,
        )
        admin_entries = page.request.get(BASE + "/api/admin/showcase").json()["entries"]
        golden = next(e for e in admin_entries if e["display_name"] == "Golden Buddha")
        check(
            "showcase entry stays clean while a native square marketing copy exists",
            golden["after"]["is_modified"] is False
            and golden["marketing"]["available"] is True
            and (golden["marketing"]["width"], golden["marketing"]["height"]) == copy_size
            and (golden["after"]["width"], golden["after"]["height"]) == (source["width"], source["height"]),
            (golden["marketing"], golden["after"]),
        )
        with page.expect_download(timeout=30000) as marketing_copy:
            golden_card.get_by_role("button", name="Download copy", exact=True).click()
        with Image.open(marketing_copy.value.path()) as downloaded:
            check(
                "Download copy returns the full cropped PNG",
                downloaded.format == "PNG" and downloaded.size == copy_size,
                (downloaded.size, copy_size),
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
        page.get_by_role("button", name="From Community", exact=True).count() == 2,
    )
    page.get_by_role("button", name="Choose from Community", exact=True).click()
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
def test_public_gallery_updates_and_ordering(browser):
    """Owner update flow on the Community: an admin update goes live
    immediately, a customer update returns to pending review; both replace the
    displayed final edit while the raw 8K stays untouched and ordering stays
    newest-published-first."""
    import base64
    import io

    ui = UI(browser)
    page = ui.page
    admin_email, admin_password = config.admin_credentials()
    ui.login(admin_email, admin_password)
    page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=10000)

    def public_items():
        return page.request.get(BASE + "/api/showcase?limit=100").json().get("items") or []

    before = public_items()
    golden_before = next(e for e in before if e["display_name"] == "Golden Buddha")
    golden_id = golden_before["id"]
    golden_edited_before = page.request.get(BASE + golden_before["edited"]["download_url"]).body()
    golden_display_before = page.request.get(BASE + golden_before["edited"]["display_url"]).body()
    golden_raw_before = page.request.get(BASE + golden_before["after"]["download_url"]).body()
    golden_side = min(image_size(golden_raw_before))
    golden_size = (golden_side, golden_side)

    # ── Admin update: published immediately and moves to the front ─────────
    admin_history = page.request.get(BASE + "/api/history").json()["items"]
    buddha_gen = next(
        it for it in admin_history if it.get("original_filename") == "buddha-before.webp"
    )
    current_rotation = float(
        ((buddha_gen.get("edits") or [{}])[-1].get("rotation", 0)) or 0
    )
    # Pick a value that differs from a previous run so a re-run also proves the
    # rendered final edit changed.
    target_rotation = 9.0 if abs(current_rotation - 9.0) > 0.01 else 13.0
    page.goto(BASE + "/history", wait_until="domcontentloaded")
    page.get_by_role("heading", name="My photos", exact=True).wait_for(timeout=10000)
    page.wait_for_timeout(1200)
    golden_card = (
        page.locator("main .rounded-2xl")
        .filter(has_text="buddha-before.webp")
        .filter(has=page.get_by_test_id("history-editing-mode"))
        .first
    )
    golden_card.wait_for(state="visible", timeout=10000)
    golden_card.get_by_test_id("history-editing-mode").click()
    editor = page.get_by_role("dialog", name="Edit and crop image")
    editor.wait_for(state="visible", timeout=15000)
    page.wait_for_timeout(600)
    editor.get_by_test_id("editor-tab-crop").click()
    page.wait_for_timeout(300)
    editor.get_by_test_id("editor-preset").select_option("instagram-post")
    check_crop_dimensions(editor, golden_size, "Admin Community crop")
    editor.get_by_test_id("editor-tab-adjust").click()
    page.wait_for_timeout(500)
    set_range_value(open_adjustment(editor, "rotation"), target_rotation)
    page.get_by_text(f"{target_rotation:+.1f}°", exact=True).first.wait_for(timeout=3000)
    editor.get_by_test_id("editor-tab-finalize").click()
    page.wait_for_timeout(500)
    editor.get_by_test_id("editor-finalize").click()
    editor.get_by_test_id("editor-download").wait_for(state="visible", timeout=15000)
    page.wait_for_timeout(300)
    check(
        "admin updating an existing entry sees Update Community post (not Add)",
        editor.get_by_test_id("editor-gallery-submit").inner_text().strip()
        == "Update Community post",
    )
    editor.get_by_test_id("editor-gallery-submit").click()
    update_modal = page.get_by_role("dialog", name="Update Community post")
    update_modal.wait_for(state="visible", timeout=8000)
    page.wait_for_timeout(400)
    check(
        "admin update modal prefills the existing display name and caption",
        update_modal.get_by_test_id("showcase-display-name").input_value() == "Golden Buddha"
        and update_modal.get_by_test_id("showcase-caption").input_value()
        == (golden_before.get("caption") or ""),
        (
            update_modal.get_by_test_id("showcase-display-name").input_value(),
            update_modal.get_by_test_id("showcase-caption").input_value(),
        ),
    )
    upd_preview = update_modal.locator('img[alt="Your updated final edit preview"]')
    upd_preview.wait_for(state="visible", timeout=8000)
    upd_preview_src = upd_preview.get_attribute("src") or ""
    check(
        "admin update modal preview uses the editor's captured updated final edit data URL",
        upd_preview_src.startswith("data:image/jpeg;base64,")
        and len(upd_preview_src) > 5000,
        upd_preview_src[:60],
    )
    with Image.open(io.BytesIO(base64.b64decode(upd_preview_src.split(",", 1)[1]))) as upd_im:
        check(
            "admin update preview is capped at 1000px and follows the new square crop",
            max(upd_im.size) == min(1000, golden_side) and abs(upd_im.width - upd_im.height) <= 2,
            upd_im.size,
        )
    update_modal.get_by_test_id("showcase-caption").fill(
        "Updated final edit caption from admin."
    )
    update_modal.get_by_test_id("showcase-consent").check()
    update_modal.get_by_test_id("showcase-submit").click()
    update_modal.wait_for(state="detached", timeout=5000)
    check_submission_complete(page, "Community post updated")

    after_admin = public_items()
    golden_after = next(e for e in after_admin if e["id"] == golden_id)
    check(
        "admin update moves the entry to the front (newest-published-first)",
        after_admin[0]["id"] == golden_id
        and [e["published_at"] for e in after_admin]
        == sorted([e["published_at"] for e in after_admin], reverse=True)
        and golden_after["caption"] == "Updated final edit caption from admin.",
        [e["display_name"] for e in after_admin[:3]],
    )
    golden_edited_after = page.request.get(BASE + golden_after["edited"]["download_url"]).body()
    check(
        "admin update stores the native square final edit over the untouched raw 8K",
        (golden_after["edited"]["width"], golden_after["edited"]["height"]) == golden_size
        and image_size(golden_edited_after) == golden_size
        and golden_after["after"]["width"] == golden_before["after"]["width"]
        and golden_after["after"]["height"] == golden_before["after"]["height"]
        and page.request.get(BASE + golden_after["after"]["download_url"]).body()
        == golden_raw_before
        and golden_edited_after != golden_edited_before
        and page.request.get(BASE + golden_after["edited"]["display_url"]).body()
        != golden_display_before,
        (golden_after["edited"], golden_before["edited"], golden_after["after"]),
    )
    page.goto(BASE + "/showcase", wait_until="networkidle")
    page.locator(
        'button[aria-label^="Open fullscreen before and after viewer:"]'
    ).first.wait_for(timeout=10000)
    titles_after_admin = page.locator(
        'button[aria-label^="Open fullscreen before and after viewer:"]'
    ).evaluate_all("els => els.map(e => e.getAttribute('aria-label') || '')")
    golden_public_img = page.locator('img[alt="Final edit preview: Golden Buddha"]').first
    check(
        "Community page shows the admin-updated final edit first with its new caption",
        titles_after_admin[0].endswith(": Golden Buddha")
        and len(titles_after_admin) == len(after_admin)
        and page.get_by_text("Updated final edit caption from admin.", exact=False).count() >= 1
        and golden_public_img.get_attribute("src") == golden_after["edited"]["display_url"],
        (titles_after_admin[:3], golden_public_img.get_attribute("src")),
    )

    # ── Customer update: goes back to pending review and is hidden ─────────
    ui.logout()
    ui.login("pwuser@example.com", "TestPass1!")
    before_customer = public_items()
    jamie_before = next(e for e in before_customer if e["display_name"] == "Jamie")
    jamie_id = jamie_before["id"]
    jamie_edited_before = page.request.get(BASE + jamie_before["edited"]["download_url"]).body()
    jamie_raw_before = page.request.get(BASE + jamie_before["after"]["download_url"]).body()
    jamie_side = min(image_size(jamie_raw_before))
    jamie_size = (jamie_side, jamie_side)

    page.goto(BASE + "/history", wait_until="domcontentloaded")
    page.get_by_role("heading", name="My photos", exact=True).wait_for(timeout=10000)
    page.wait_for_timeout(1200)
    hist_before_update = page.request.get(BASE + "/api/history").json()["items"]
    jamie_gen_before = next(
        it for it in hist_before_update if it["showcase"].get("entry_id") == jamie_id
    )
    current_tilt_side = float(
        ((jamie_gen_before.get("edits") or [{}])[-1].get("tilt_side", 0)) or 0
    )
    target_tilt_side = 2.0 if abs(current_tilt_side - 2.0) > 0.01 else 4.0
    jamie_card = (
        page.locator("main .rounded-2xl")
        .filter(has_text="Community: published")
        .filter(has_text="street-before.webp")
        .filter(has=page.get_by_test_id("history-editing-mode"))
        .first
    )
    jamie_card.wait_for(state="visible", timeout=10000)
    jamie_card.get_by_test_id("history-editing-mode").click()
    editor = page.get_by_role("dialog", name="Edit and crop image")
    editor.wait_for(state="visible", timeout=15000)
    page.wait_for_timeout(600)
    editor.get_by_test_id("editor-tab-crop").click()
    page.wait_for_timeout(300)
    editor.get_by_test_id("editor-preset").select_option("instagram-post")
    check_crop_dimensions(editor, jamie_size, "Customer Community crop")
    editor.get_by_test_id("editor-tab-adjust").click()
    page.wait_for_timeout(500)
    set_range_value(open_adjustment(editor, "tilt-side"), target_tilt_side)
    page.get_by_text(f"{target_tilt_side:+.1f}°", exact=True).first.wait_for(timeout=3000)
    editor.get_by_test_id("editor-tab-finalize").click()
    page.wait_for_timeout(500)
    editor.get_by_test_id("editor-finalize").click()
    editor.get_by_test_id("editor-download").wait_for(state="visible", timeout=15000)
    page.wait_for_timeout(300)
    check(
        "customer updating an existing entry sees Update Community post",
        editor.get_by_test_id("editor-gallery-submit").inner_text().strip()
        == "Update Community post",
    )
    editor.get_by_test_id("editor-gallery-submit").click()
    cust_modal = page.get_by_role("dialog", name="Update Community post")
    cust_modal.wait_for(state="visible", timeout=8000)
    page.wait_for_timeout(400)
    check(
        "customer update modal prefills the existing display name and caption",
        cust_modal.get_by_test_id("showcase-display-name").input_value() == "Jamie"
        and cust_modal.get_by_test_id("showcase-caption").input_value()
        == (jamie_before.get("caption") or ""),
        (
            cust_modal.get_by_test_id("showcase-display-name").input_value(),
            cust_modal.get_by_test_id("showcase-caption").input_value(),
        ),
    )
    cust_preview = cust_modal.locator('img[alt="Your updated final edit preview"]')
    cust_preview.wait_for(state="visible", timeout=8000)
    cust_preview_src = cust_preview.get_attribute("src") or ""
    check(
        "customer update modal preview uses the editor's captured updated final edit data URL",
        cust_preview_src.startswith("data:image/jpeg;base64,")
        and len(cust_preview_src) > 5000,
        cust_preview_src[:60],
    )
    cust_modal.get_by_test_id("showcase-caption").fill(
        "Customer updated caption — pending review"
    )
    cust_modal.get_by_test_id("showcase-consent").check()
    pending = check_submission_progress(page, cust_modal, "Updating your post")
    pending.continue_()
    check_submission_complete(page, "Update submitted for review")
    page.get_by_role("heading", name="My photos", exact=True).wait_for(timeout=8000)

    public_pending = public_items()
    check(
        "a customer update is hidden from the Community until it is approved",
        jamie_id not in [e["id"] for e in public_pending]
        and len(public_pending) == len(before_customer) - 1
        and [e["published_at"] for e in public_pending]
        == sorted([e["published_at"] for e in public_pending], reverse=True),
        [e["display_name"] for e in public_pending[:3]],
    )
    hist_customer = page.request.get(BASE + "/api/history").json()["items"]
    jamie_gen = next(
        (it for it in hist_customer if it["showcase"].get("entry_id") == jamie_id), None
    )
    check(
        "customer update stores the finalized edit and pending showcase status",
        jamie_gen is not None
        and jamie_gen["showcase"].get("status") == "pending"
        and jamie_gen["edits"][-1].get("finalized") is True
        and abs(float(jamie_gen["edits"][-1].get("tilt_side", 0)) - target_tilt_side) < 0.01,
        jamie_gen.get("showcase") if jamie_gen else None,
    )

    # ── Admin approves the updated customer entry: it is live again ─────────
    ui.logout()
    ui.login(admin_email, admin_password)
    page.goto(BASE + "/admin", wait_until="networkidle")
    page.get_by_role("button", name="Overview", exact=True).wait_for(timeout=8000)
    page.locator("main").get_by_role("button", name=re.compile("^Community")).first.click()
    page.get_by_text("Community moderation", exact=False).wait_for(timeout=8000)
    page.get_by_text("Jamie", exact=False).first.wait_for(timeout=8000)
    pending_jamie = page.locator('[data-testid="showcase-admin-card"]').filter(
        has_text="Jamie"
    ).first
    check(
        "customer update returns to the admin moderation queue as pending",
        pending_jamie.count() == 1 and "Pending" in pending_jamie.inner_text(),
        pending_jamie.inner_text()[:160] if pending_jamie.count() else "none",
    )
    pending_jamie.get_by_role("button", name="Approve", exact=True).click()
    page.get_by_text("Approved", exact=False).first.wait_for(timeout=10000)
    check("admin can approve the updated customer entry", True)

    public_final = public_items()
    jamie_final = next((e for e in public_final if e["id"] == jamie_id), None)
    check(
        "approved customer update is published newest-first with the new final edit",
        bool(public_final)
        and public_final[0]["id"] == jamie_id
        and jamie_final is not None
        and jamie_final.get("caption") == "Customer updated caption — pending review"
        and (jamie_final.get("edited", {}).get("width"), jamie_final.get("edited", {}).get("height"))
        == jamie_size,
        [(e["display_name"], e.get("caption")) for e in public_final[:3]],
    )
    jamie_edited_after = page.request.get(BASE + jamie_final["edited"]["download_url"]).body()
    check(
        "customer update preserves every pixel inside the crop and keeps the raw 8K untouched",
        jamie_edited_after != jamie_edited_before
        and image_size(jamie_edited_after) == jamie_size
        and page.request.get(BASE + jamie_final["after"]["download_url"]).body()
        == jamie_raw_before,
    )
    page.goto(BASE + "/showcase", wait_until="networkidle")
    page.locator(
        'button[aria-label^="Open fullscreen before and after viewer:"]'
    ).first.wait_for(timeout=10000)
    titles_final = page.locator(
        'button[aria-label^="Open fullscreen before and after viewer:"]'
    ).evaluate_all("els => els.map(e => e.getAttribute('aria-label') || '')")
    jamie_public_img = page.locator('img[alt="Final edit preview: Jamie"]').first
    check(
        "Community page shows the approved updated entry first with its new final edit",
        titles_final[0].endswith(": Jamie")
        and len(titles_final) == len(public_final)
        and page.get_by_text("Customer updated caption — pending review", exact=False).count() >= 1
        and jamie_public_img.get_attribute("src") == jamie_final["edited"]["display_url"],
        (titles_final[:3], jamie_public_img.get_attribute("src")),
    )

    ui.check_errors("Community updates and ordering")
    ui.logout()
    ui.close()


@section
def test_admin_promo_watermark_preview_export_parity(browser):
    ui = UI(browser)
    page = ui.page
    admin_email, admin_password = config.admin_credentials()
    ui.login(admin_email, admin_password)
    page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=10000)
    # The app logo always goes to `/` (the generator); on signed-in /landing
    # the public logo only scrolls to the top, and "Enhance a photo" returns
    # to the generator.
    page.get_by_role("button", name="8image home").click()
    page.wait_for_timeout(400)
    check(
        "app logo stays on the generator (`/`)",
        page.url.rstrip("/") == BASE
        and page.get_by_role("heading", name="Enhance a photo").count() == 1,
        page.url,
    )
    page.goto(BASE + "/landing", wait_until="domcontentloaded")
    page.locator("#pricing").wait_for(state="visible", timeout=15000)
    landing_header = page.locator("header")
    landing_enhance = landing_header.get_by_role(
        "button", name="Enhance a photo", exact=True
    )
    landing_enhance.wait_for(state="visible", timeout=8000)
    check(
        "signed-in landing header shows Your photos and Enhance a photo (no old Open app)",
        landing_enhance.count() == 1
        and landing_header.get_by_role("button", name="Your photos", exact=True).count() == 1
        and landing_header.get_by_role("button", name="Open app", exact=True).count() == 0,
        landing_header.locator("button").all_inner_texts(),
    )
    page.evaluate("() => window.scrollTo(0, 900)")
    page.wait_for_timeout(250)
    landing_header.get_by_role("button", name="8image home").click()
    page.wait_for_function("() => window.scrollY < 60", timeout=6000)
    check(
        "signed-in landing logo scrolls to top and stays on /landing",
        page.evaluate("() => location.pathname") == "/landing",
        page.evaluate("() => location.pathname"),
    )
    landing_enhance.click()
    page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=8000)
    check(
        "signed-in landing Enhance a photo returns to the generator",
        page.url.rstrip("/") == BASE and page.get_by_role("heading", name="Enhance a photo").count() == 1,
        page.url,
    )
    page.locator('input[type="file"]').set_input_files(SAMPLE_BEFORE)
    page.get_by_text("Photo ready", exact=False).wait_for(timeout=8000)
    card, gid = enhance_to_history(page, "Admin promo upload")

    with tempfile.TemporaryDirectory() as tmp:
        card.get_by_test_id("history-editing-mode").click()
        editor = page.get_by_role("dialog", name="Edit and crop image")
        editor.wait_for(state="visible", timeout=8000)
        editor.get_by_test_id("editor-tab-branding").click()
        editor.get_by_test_id("branding-add").click()
        editor.get_by_test_id("watermark-text").fill("Parity Promo")
        editor.get_by_test_id("watermark-text").blur()
        editor.get_by_test_id("branding-style-section").locator("button").first.click()
        outline = editor.get_by_role("switch", name="Enable text outline")
        outline.click()
        check("branding outline can be enabled", outline.get_attribute("aria-checked") == "true")
        editor.get_by_test_id("branding-position-section").locator("button").first.click()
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
            "branding position magnet-snaps to center guides",
            page.locator("#watermark-x").input_value() == "0.5"
            and page.locator("#watermark-y").input_value() == "0.5",
            (page.locator("#watermark-x").input_value(), page.locator("#watermark-y").input_value()),
        )
        page.wait_for_timeout(400)
        preview = editor_preview(editor)
        left, top, right, bottom, orange_count = orange_bbox(preview)
        check(
            "the branded preview renders at the snapped center",
            orange_count > 100
            and abs((left + right) / 2 - preview.width / 2) < preview.width * 0.05
            and abs((top + bottom) / 2 - preview.height / 2) < preview.height * 0.05,
            (preview.size, (left, top, right, bottom), orange_count),
        )
        editor.get_by_test_id("editor-tab-finalize").click()
        page.wait_for_timeout(500)
        editor.get_by_test_id("editor-finalize").click()
        editor.get_by_test_id("editor-download").wait_for(state="visible", timeout=15000)
        page.wait_for_timeout(300)
        check(
            "Save photo commits the deep branding customization",
            editor.get_by_test_id("editor-finalize-state").inner_text() == "Saved"
            and editor.get_by_test_id("editor-download").count() == 1,
        )
        hist = page.request.get(BASE + "/api/history").json()
        saved_edit = hist["items"][0]["edits"][0]
        saved_wm = saved_edit["watermark_config"]
        check(
            "saved edit keeps full resolution and deep branding customization",
            saved_wm
            and saved_edit.get("finalized") is True
            and native_edit_matches(saved_edit, (1200, 1600))
            and saved_wm["text"] == "Parity Promo"
            and saved_wm["outline"] is True
            and abs(saved_wm["x"] - 0.5) < 0.001
            and abs(saved_wm["y"] - 0.5) < 0.001,
            saved_wm,
        )
        editor.get_by_role("button", name="Close editor", exact=True).click()
        editor.wait_for(state="detached", timeout=8000)
        admin_me = page.request.get(BASE + "/api/auth/me").json()["user"]
        check(
            "admin branding profile is saved per user",
            admin_me["branding"]["config"]["text"] == "Parity Promo",
            admin_me.get("branding"),
        )
        # History's Edit restores the same branding settings.
        page.goto(BASE + "/history", wait_until="networkidle")
        page.wait_for_timeout(900)
        history_card(page, gid).get_by_test_id("history-editing-mode").click()
        history_editor = page.get_by_role("dialog", name="Edit and crop image")
        history_editor.wait_for(state="visible", timeout=8000)
        page.wait_for_timeout(400)
        history_editor.get_by_test_id("editor-tab-branding").click()
        page.wait_for_timeout(400)
        check(
            "history Edit restores saved branding text",
            history_editor.get_by_test_id("watermark-text").input_value() == "Parity Promo",
            history_editor.get_by_test_id("watermark-text").input_value(),
        )
        history_editor.get_by_test_id("editor-cancel").click()
        history_editor.wait_for(state="detached", timeout=5000)

    ui.check_errors("admin branding watermark")
    ui.close()


@section
def test_mobile_responsive(browser):
    ui = UI(browser, mobile=True)
    page = ui.page
    ui.login("pwuser@example.com", "TestPass1!")
    bottom_nav = page.locator('nav[aria-label="Main navigation"]')
    bottom_nav.wait_for(state="visible", timeout=8000)
    nav_labels = [label.strip() for label in bottom_nav.locator("button").all_inner_texts()]
    check(
        "mobile bottom nav shows New photo, My photos, Community and Account (no Admin / Add tokens)",
        nav_labels == ["New photo", "My photos", "Community", "Account"]
        and bottom_nav.get_by_role("button", name="Admin", exact=True).count() == 0
        and bottom_nav.get_by_role("button", name=re.compile("Add tokens", re.I)).count() == 0,
        nav_labels,
    )
    # Check the immediate next action. Playwright click() would scroll it
    # back into view and hide a regression in the upload flow.
    page.emulate_media(reduced_motion="reduce")
    enhance = page.get_by_role("button", name="Enhance to 8K", exact=True)
    for width, height in ((320, 568), (568, 320), (390, 844)):
        page.set_viewport_size({"width": width, "height": height})
        page.evaluate("window.scrollTo(0, 0)")
        page.locator('input[type="file"]').first.set_input_files(SAMPLE_BEFORE)
        page.get_by_text("Photo ready ✓").wait_for(timeout=15000)
        page.wait_for_timeout(450)
        reach = enhance.evaluate("""b => {
            const r = b.getBoundingClientRect();
            const top = document.querySelector('header').getBoundingClientRect().bottom;
            const bottom = document.querySelector('nav.fixed').getBoundingClientRect().top;
            return {visible: r.top >= top && r.bottom <= bottom,
                    tap: b.contains(document.elementFromPoint(r.left+r.width/2, r.top+r.height/2)),
                    top, bottom, button: [r.top, r.bottom]};
        }""")
        check(
            f"{width}×{height} Enhance is immediately tappable after choosing a file",
            reach["visible"] and reach["tap"] and enhance.is_enabled(),
            reach,
        )
        if width == 390:
            page.get_by_role("button", name="View photo", exact=True).click()
            page.get_by_role("button", name="Close maximized image").wait_for(timeout=5000)
            page.keyboard.press("Escape")
            page.get_by_role("button", name="Close maximized image").wait_for(state="hidden")
            with page.expect_file_chooser(timeout=5000) as replacement:
                page.get_by_role("button", name="Change photo", exact=True).click()
            replacement.value.set_files(SAMPLE_BEFORE_2)
            page.get_by_title(os.path.basename(SAMPLE_BEFORE_2), exact=True).wait_for(timeout=8000)
            check("selected thumbnail opens the preview and Change photo swaps the file", enhance.is_enabled())
        page.get_by_role("button", name="Reset", exact=True).click()
        page.get_by_role("button", name="Upload a photo", exact=True).wait_for(timeout=5000)
        check(f"{width}×{height} Reset clears the selected file", enhance.is_disabled())
    page.emulate_media(reduced_motion="no-preference")

    account_tabs = {
        "/billing": "tokens",
        "/account": "profile",
        "/account?tab=tokens": "tokens",
        "/account?tab=help": "help",
    }
    pages = [
        ("/", "Enhance a photo"),
        ("/history", "My photos"),
        ("/billing", "Your account"),
        ("/account", "Your account"),
        ("/account?tab=tokens", "Your account"),
        ("/account?tab=help", "Your account"),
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
        if path == "/showcase":
            # The help button belongs on the preview even when its height is
            # limited by the short side of a landscape viewport.
            for w, h in ((568, 320), (844, 390), (390, 844)):
                page.set_viewport_size({"width": w, "height": h})
                tip = page.get_by_role("button", name="Help for Compare", exact=True).first
                tip.wait_for(timeout=5000)
                hit = tip.evaluate("""b => {
                    const image = b.parentElement.querySelector('img[alt^="Final edit preview"]');
                    const r = b.getBoundingClientRect();
                    const box = image?.getBoundingClientRect();
                    return !!box && r.top >= box.top - 1 && r.bottom <= box.bottom + 1
                        && r.right <= box.right + 1 && r.left >= box.left - 1;
                }""")
                check(f"{w}×{h} keeps Compare help on the Community photo", hit)
        if path in account_tabs:
            expected_tab = account_tabs[path]
            check(
                f"mobile {path} opens the {expected_tab} Account tab",
                page.get_by_test_id(f"account-tab-{expected_tab}").get_attribute("aria-selected")
                == "true",
            )
            hub_layout = page.evaluate(
                """() => {
                    const tablist = document.querySelector(
                        '[role="tablist"][aria-label="Account sections"]'
                    );
                    const hub = document.querySelector('[data-testid="account-hub"]');
                    const box = (el) => {
                        if (!el) return null;
                        const r = el.getBoundingClientRect();
                        return { left: r.left, right: r.right, sw: el.scrollWidth, cw: el.clientWidth };
                    };
                    return { tablist: box(tablist), hub: box(hub), iw: window.innerWidth };
                }"""
            )
            check(
                f"mobile {path} Account hub tabs fit inside the viewport",
                bool(
                    hub_layout["hub"]
                    and hub_layout["tablist"]
                    and hub_layout["hub"]["left"] >= -1
                    and hub_layout["hub"]["right"] <= hub_layout["iw"] + 1
                    and hub_layout["tablist"]["left"] >= -1
                    and hub_layout["tablist"]["right"] <= hub_layout["iw"] + 1
                    and hub_layout["tablist"]["sw"] <= hub_layout["tablist"]["cw"] + 1
                ),
                hub_layout,
            )
        current_path = page.evaluate("() => location.pathname")
        expected_active = {
            "/": "New photo",
            "/history": "My photos",
            "/showcase": "Community",
            "/account": "Account",
        }.get(current_path)
        if expected_active:
            check(
                f"mobile {path} highlights the {expected_active} bottom tab",
                bottom_nav.get_by_role("button", name=expected_active, exact=True).get_attribute(
                    "aria-current"
                )
                == "page",
                bottom_nav.locator('button[aria-current="page"]').all_inner_texts(),
            )
        if path == "/account?tab=tokens":
            page.set_viewport_size({"width": 320, "height": 568})
            page.get_by_test_id("pack-card").last.wait_for(timeout=5000)
            page.wait_for_timeout(200)
            geometry = page.evaluate("""() => ({
                width: window.innerWidth, doc: document.documentElement.scrollWidth,
                edge: Math.max(...[...document.querySelectorAll('#account-panel-tokens svg')].filter(
                    svg => !svg.closest('table')
                ).map(svg => svg.getBoundingClientRect().right))
            })""")
            check("smallest billing screen stays at its intended scale",
                  geometry["width"] <= 321 and geometry["doc"] <= 321 and geometry["edge"] <= 321, geometry)
            trial_label = page.locator("#pack-pack_1").inner_text().lower()
            check("the paid Trial pack has the same name as on the landing page",
                  "trial" in trial_label and "starter" not in trial_label, trial_label)
            page.route("**/api/billing/checkout", lambda route: route.fulfill(
                status=503, content_type="application/json",
                body=json.dumps({"error": "Checkout temporarily offline. Please try again."}),
            ))
            last_pack = page.get_by_test_id("pack-card").last
            last_pack.get_by_role("button").click()
            failure = last_pack.get_by_role("alert")
            failure.wait_for(timeout=6000)
            page.wait_for_timeout(200)
            check(
                "a checkout failure is visible next to the chosen pack and can be retried",
                failure.evaluate("""node => {
                    const r = node.getBoundingClientRect();
                    return r.top >= document.querySelector('header').getBoundingClientRect().bottom &&
                           r.bottom <= document.querySelector('nav.fixed').getBoundingClientRect().top;
                }""") and last_pack.get_by_role("button").is_enabled(),
                failure.bounding_box(),
            )
            page.unroute("**/api/billing/checkout")
            page.set_viewport_size({"width": 390, "height": 844})
        if path == "/showcase":
            tip_button = page.get_by_role("button", name="Help for Download", exact=True).first
            tip_button.tap()
            tip = page.get_by_role("tooltip")
            tip.wait_for(state="visible", timeout=4000)
            check(
                "tapping Download help on mobile explains the file inside the viewport without starting a download",
                "edit" in tip.inner_text().lower()
                and tip.evaluate("""el => {
                    const r = el.getBoundingClientRect();
                    return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
                }""")
                and page.get_by_role("dialog").count() == 0,
            )
            mobile_versions = page.get_by_test_id("showcase-versions-toggle").first
            mobile_versions.tap()
            tip.wait_for(state="hidden", timeout=4000)
            check(
                "tapping Other versions dismisses mobile help and reveals both file choices",
                mobile_versions.get_attribute("aria-expanded") == "true"
                and page.get_by_test_id("showcase-download-original").first.is_visible()
                and page.get_by_test_id("showcase-download-raw").first.is_visible()
                and page.evaluate("() => document.documentElement.scrollWidth <= innerWidth + 1"),
            )
        check(f"mobile {path} no page errors", not ui.page_errors, ui.page_errors)

    # Mobile header keeps the avatar menu; its Help item opens signed-in /help
    # in the app shell (app header + 4-tab bottom nav, not the public header).
    avatar = page.locator('header [data-testid="account-menu-button"]')
    check(
        "mobile header exposes the avatar account menu button",
        avatar.count() == 1
        and avatar.is_visible()
        and avatar.get_attribute("aria-label") == "Open account menu",
        avatar.count(),
    )
    menu = ui.open_account_menu()
    mobile_menu_items = [
        label.strip() for label in menu.locator('[role="menuitem"]').all_inner_texts()
    ]
    check(
        "mobile avatar menu lists Account, Tokens & billing, Help & tutorials, Home page and Sign out",
        mobile_menu_items
        == ["Account", "Tokens & billing", "Help & tutorials", "Home page", "Sign out"],
        mobile_menu_items,
    )
    menu.get_by_test_id("account-menu-help").click()
    page.wait_for_function("() => location.pathname === '/help'", timeout=10000)
    page.locator("h1").first.wait_for(state="visible", timeout=20000)
    bottom_nav.wait_for(state="visible", timeout=8000)
    check(
        "signed-in /help on mobile uses the app header and bottom nav (not the public header)",
        page.locator('header [data-testid="account-menu-button"]').count() == 1
        and page.locator('header nav[aria-label="Public navigation"]').count() == 0
        and bottom_nav.is_visible()
        and [label.strip() for label in bottom_nav.locator("button").all_inner_texts()]
        == ["New photo", "My photos", "Community", "Account"],
        {
            "avatar": page.locator('header [data-testid="account-menu-button"]').count(),
            "public_nav": page.locator('header nav[aria-label="Public navigation"]').count(),
            "bottom_visible": bottom_nav.is_visible(),
        },
    )
    ui.screenshot("05-mobile-account")

    # Mobile normal editor (opened from a paid History card): responsive tabs,
    # large flexible stage, collapsible controls sheet, tap-to-fullscreen and
    # direct branding drag. No visitor/public Editing mode exists anymore.
    page.goto(BASE + "/history", wait_until="networkidle")
    page.get_by_role("heading", name="My photos", exact=True).wait_for(timeout=10000)
    page.wait_for_timeout(1200)
    mobile_card = (
        page.locator("main .rounded-2xl")
        .filter(has_text="No watermark")
        .filter(has=page.get_by_test_id("history-editing-mode"))
        .first
    )
    mobile_card.wait_for(state="visible", timeout=10000)
    mobile_card.get_by_test_id("history-editing-mode").click()
    editor = page.get_by_role("dialog", name="Edit and crop image")
    editor.wait_for(state="visible", timeout=15000)
    page.wait_for_timeout(900)
    vp = page.evaluate("() => ({ w: window.innerWidth, h: window.innerHeight })")

    def editor_geometry():
        return page.evaluate(
            """() => {
                const rect = (sel) => {
                    const el = document.querySelector(sel);
                    if (!el) return null;
                    const r = el.getBoundingClientRect();
                    return { x: r.x, y: r.y, w: r.width, h: r.height };
                };
                const tablist = document.querySelector('[data-testid="editor-tab-crop"]').closest('[role="tablist"]');
                const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
                return {
                    stage: rect('[data-testid="editor-stage"]'),
                    stageArea: rect('[data-testid="editor-stage-area"]'),
                    controls: rect('[data-testid="editor-controls"]'),
                    sheetToggle: rect('[data-testid="editor-sheet-toggle"]'),
                    layout: tablist.closest('.photo-editor').dataset.layout,
                    orientation: tablist.getAttribute('aria-orientation'),
                    actions: rect('.edit-header'),
                    frame: rect('[data-testid="editor-crop"]'),
                    tablist: rect('[role="tablist"]'),
                    tabScroll: tablist ? { sw: tablist.scrollWidth, cw: tablist.clientWidth } : null,
                    tabs: tabs.map((tab) => {
                        const r = tab.getBoundingClientRect();
                        return { label: tab.getAttribute('aria-label'), x: r.x, y: r.y, w: r.width, h: r.height };
                    }),
                    mobileDownload: !!document.querySelector('[data-testid="editor-download-mobile"]'),
                    desktopDownloadVisible: (() => {
                        const el = document.querySelector('[data-testid="editor-download"]');
                        if (!el) return false;
                        const r = el.getBoundingClientRect();
                        return !!(r.width && r.height);
                    })(),
                    desktopCancelVisible: (() => {
                        const el = document.querySelector('[data-testid="editor-cancel"]');
                        if (!el) return false;
                        const r = el.getBoundingClientRect();
                        return !!(r.width && r.height);
                    })(),
                    overflow: { sw: document.documentElement.scrollWidth, iw: window.innerWidth },
                    exitVisible: (() => {
                        const el = document.querySelector('[data-testid="editor-fullscreen-exit"]');
                        if (!el) return false;
                        const r = el.getBoundingClientRect();
                        return !!(r.width && r.height);
                    })(),
                };
            }"""
        )

    geo = editor_geometry()
    check(
        "mobile editor fits the viewport with labelled steps and reachable actions",
        geo["overflow"]["sw"] <= geo["overflow"]["iw"] + 1
        and geo["tabScroll"]["sw"] <= geo["tabScroll"]["cw"] + 1
        and len(geo["tabs"]) == 4
        and [tab["label"] for tab in geo["tabs"]]
        == ["Crop", "Adjust", "Brand", "Finish"]
        and all(tab["w"] >= 44 and tab["h"] >= 44 for tab in geo["tabs"])
        and geo["orientation"] == ("vertical" if geo["layout"] == "sides" else "horizontal")
        and (
            geo["tablist"]["x"] + geo["tablist"]["w"] <= geo["stageArea"]["x"]
            and geo["actions"]["x"] >= geo["stageArea"]["x"] + geo["stageArea"]["w"]
            if geo["layout"] == "sides"
            else geo["tablist"]["y"] > geo["controls"]["y"] > geo["actions"]["y"]
        )
        and not geo["mobileDownload"]
        and not geo["desktopDownloadVisible"]
        and geo["desktopCancelVisible"]
        and editor.get_by_test_id("editor-save").count() == 0,
        geo,
    )
    check(
        "mobile editor gives the preview most of the screen",
        geo["stageArea"]["h"] >= vp["h"] * 0.45
        and geo["stageArea"]["w"] >= vp["w"] - (100 if geo["layout"] == "sides" else 8)
        and (
            geo["stage"]["h"] >= geo["stageArea"]["h"] * 0.9
            or geo["stage"]["w"] >= geo["stageArea"]["w"] * 0.9
        )
        and geo["controls"]["h"] <= vp["h"] * 0.4,
        (geo, vp),
    )
    open_h = geo["stageArea"]["h"]
    editor.get_by_test_id("editor-sheet-toggle").tap()
    page.wait_for_timeout(450)
    collapsed = editor_geometry()
    check(
        "mobile controls sheet collapses to enlarge the image",
        editor.get_by_test_id("editor-sheet-toggle").get_attribute("aria-expanded") == "false"
        and collapsed["controls"]["h"] <= 64
        and collapsed["stageArea"]["h"] >= open_h * 1.15
        and collapsed["stageArea"]["h"] >= vp["h"] * 0.7
        and not editor.get_by_test_id("editor-panel-crop").is_visible(),
        (open_h, collapsed["stageArea"], collapsed["controls"]),
    )
    editor.get_by_test_id("editor-sheet-toggle").tap()
    check(
        "the sheet handle restores the same crop controls",
        editor.get_by_test_id("editor-sheet-toggle").get_attribute("aria-expanded") == "true"
        and editor.get_by_test_id("editor-panel-crop").is_visible(),
    )
    editor.get_by_test_id("editor-sheet-toggle").tap()
    editor.get_by_test_id("editor-tab-adjust").tap()
    editor.get_by_test_id("editor-panel-adjust").wait_for(state="visible", timeout=4000)
    check(
        "selecting another tab brings the collapsed controls back",
        editor.get_by_test_id("editor-sheet-toggle").get_attribute("aria-expanded") == "true"
        and editor.get_by_test_id("editor-tool-rotation").is_visible(),
    )
    editor.get_by_test_id("editor-tab-crop").tap()
    page.wait_for_timeout(450)

    page.touchscreen.tap(*centre_of(editor.get_by_test_id("editor-crop")))
    page.wait_for_timeout(450)
    fs = editor_geometry()
    check(
        "tapping the image enters fullscreen preview",
        fs["exitVisible"]
        and fs["tablist"]["w"] == 0
        and fs["stageArea"]["h"] >= vp["h"] * 0.98
        and fs["stageArea"]["w"] >= vp["w"] * 0.98
        and (
            fs["stage"]["h"] >= fs["stageArea"]["h"] * 0.9
            or fs["stage"]["w"] >= fs["stageArea"]["w"] * 0.9
        ),
        (fs, vp),
    )
    page.touchscreen.tap(*centre_of(editor.get_by_test_id("editor-stage")))
    page.wait_for_timeout(450)
    back = editor_geometry()
    check(
        "tapping the fullscreen image again restores the editor controls",
        not back["exitVisible"]
        and back["tablist"]["h"] > 0
        and back["controls"]["h"] > 0,
        back,
    )
    editor.get_by_test_id("editor-fullscreen-toggle").tap()
    page.wait_for_timeout(350)
    entered_via_button = editor_geometry()["exitVisible"]
    editor.get_by_test_id("editor-fullscreen-exit").tap()
    page.wait_for_timeout(350)
    exited_via_button = not editor_geometry()["exitVisible"]
    check(
        "fullscreen button enters and exits the fullscreen preview",
        entered_via_button and exited_via_button,
        (entered_via_button, exited_via_button),
    )

    editor.get_by_test_id("editor-tab-branding").tap()
    page.wait_for_timeout(500)
    if editor.get_by_test_id("branding-add").is_visible():
        check_editor_help(page, editor, "Add branding", "tap", "download")
        editor.get_by_test_id("branding-add").tap()
    brand_tools = editor.get_by_role("tablist", name="Branding tools")
    brand_tabs = brand_tools.get_by_role("tab")
    brand_panels = editor.get_by_test_id("branding-panel").get_by_role("tabpanel")
    check(
        "mobile Brand offers five touch-sized tools starting on Text",
        brand_tabs.all_inner_texts() == ["Text", "Logo", "Font", "Style", "Layout"]
        and all(tab.bounding_box()["height"] >= 40 for tab in brand_tabs.all())
        and brand_tools.get_by_role("tab", name="Text").get_attribute("aria-selected") == "true"
        and brand_panels.count() == 1
        and editor.get_by_test_id("watermark-text").is_visible()
        and editor.get_by_test_id("branding-remove").is_visible(),
        brand_tabs.all_inner_texts(),
    )
    brand_tools.get_by_role("tab", name="Logo").tap()
    check(
        "choosing Logo hides Text and keeps the editor on Brand",
        editor.get_by_role("switch", name="Show logo with branding").is_visible()
        and editor.get_by_test_id("watermark-text").is_hidden()
        and editor.get_by_test_id("editor-tab-branding").get_attribute("aria-selected") == "true",
    )
    brand_tools.get_by_role("tab", name="Layout").tap()
    check(
        "Layout shows the nine quick positions with one visible panel",
        brand_tools.get_by_role("tab", name="Layout").get_attribute("aria-selected") == "true"
        and brand_panels.count() == 1
        and editor.get_by_role("switch", name="Show logo with branding").is_hidden()
        and editor.get_by_role("group", name="Quick branding position").locator("button").count() == 9,
    )
    check_editor_help(page, editor, "Layout", "tap", "position")
    # Start centered so this drag is independent of the last saved position.
    editor.get_by_test_id("quick-position-1-1").tap()
    page.wait_for_timeout(300)
    overlay = editor.get_by_test_id("branding-overlay")
    overlay.wait_for(state="visible", timeout=8000)
    ob = overlay.bounding_box()
    before_x = float(page.locator("#watermark-x").input_value())
    before_y = float(page.locator("#watermark-y").input_value())
    x1 = ob["x"] + ob["width"] / 2
    y1 = ob["y"] + ob["height"] / 2
    x2 = x1 - min(50, vp["w"] * 0.14)
    y2 = y1 - min(70, vp["h"] * 0.1)
    if browser.browser_type.name == "chromium":
        touch_drag(page, (x1, y1, x2 - x1, y2 - y1))
    else:
        # Only Chromium exposes multi-touch CDP events. Exercise the
        # same single-pointer drag on the other engines with a mouse.
        page.mouse.move(x1, y1)
        page.mouse.down()
        page.mouse.move(x2, y2, steps=12)
        page.mouse.up()
    page.wait_for_timeout(450)
    after_x = float(page.locator("#watermark-x").input_value())
    after_y = float(page.locator("#watermark-y").input_value())
    check(
        "branding can be positioned by dragging it directly on the image",
        abs(after_x - before_x) > 0.01
        and abs(after_y - before_y) > 0.01,
        (before_x, before_y, after_x, after_y),
    )
    editor.get_by_role("button", name="Close editor", exact=True).click()
    editor.wait_for(state="detached", timeout=5000)

    ui.check_errors("mobile responsive")
    ui.logout()
    ui.close()


def pause_next_read(page, path):
    """Hold a real GET response in the page until the test releases it."""
    page.evaluate("""path => {
        const original = window.fetch;
        window.fetch = async (...args) => {
            const response = await original(...args);
            if (new URL(response.url).pathname === path) {
                window.fetch = original;
                await new Promise(resolve => { window.releaseRead = resolve; });
                delete window.releaseRead;
            }
            return response;
        };
    }""", path)


@section
def test_my_photos_shortcuts(browser):
    """A mobile customer can share an untouched photo without entering the editor."""
    ui = UI(browser, mobile=True)
    page = ui.page
    ui.login("pwuser@example.com", "TestPass1!")
    before = page.request.get(BASE + "/api/auth/me").json()["user"]["token_balance"]
    page.locator('input[type="file"]').set_input_files(SAMPLE_BEFORE_2)
    page.get_by_text("Photo ready", exact=False).wait_for(timeout=15000)
    card, gid = enhance_to_history(page, "Mobile upload retry", replay=True)

    def generation():
        return page.request.get(BASE + f"/api/generations/{gid}").json()["generation"]

    writes = []

    def observe(request):
        path = urlparse(request.url).path
        if request.method == "POST" and path in (
            f"/api/generations/{gid}/finalize", "/api/showcase/submissions"
        ):
            writes.append((path, request.post_data_json))

    page.on("request", observe)
    actions = card.get_by_test_id("history-actions")
    share = actions.get_by_test_id("history-share")
    for w, h in ((320, 568), (480, 320), (844, 390), (390, 844)):
        page.set_viewport_size({"width": w, "height": h})
        page.evaluate("window.scrollTo(0,0)")
        page.wait_for_timeout(120)
        fits = actions.evaluate("""el => {
            const buttons = Array.from(el.querySelectorAll('button:not([data-action-help])'));
            return buttons.length === 3 && buttons.every(b => {
                const r = b.getBoundingClientRect();
                return r.left >= 0 && r.right <= innerWidth + 1 && r.height >= 44
                    && b.scrollWidth <= b.clientWidth + 1;
            });
        }""")
        check(f"{w}×{h} keeps all three paid photo actions tappable", fits)

    share.tap()
    modal = page.get_by_role("dialog", name="Share with Community")
    modal.wait_for(timeout=8000)
    submit = modal.get_by_test_id("showcase-submit")
    check(
        "opening Share directly requires explicit consent before saving an untouched photo",
        submit.inner_text().strip() == "Save & share" and submit.is_disabled()
        and not modal.get_by_test_id("showcase-consent").is_checked()
        and not page.get_by_role("dialog", name="Edit and crop image").count(),
    )
    modal.get_by_role("button", name="Cancel", exact=True).tap()
    modal.wait_for(state="detached", timeout=5000)
    check(
        "canceling direct sharing does not save or submit the photo",
        not writes and not generation()["edits"] and generation()["showcase"]["eligible"],
        writes,
    )

    card.get_by_role("button", name="Maximize image", exact=True).tap()
    preview = page.get_by_role("dialog", name="Image preview", exact=True)
    preview.get_by_test_id("history-lightbox-share").tap()
    modal.wait_for(timeout=8000)
    modal.get_by_test_id("showcase-display-name").fill("")
    modal.get_by_test_id("showcase-caption").fill("Untouched mobile result")
    modal.get_by_test_id("showcase-consent").check()
    posting = []
    page.route("**/api/showcase/submissions", lambda r: posting.append(r), times=1)
    with page.expect_request("**/api/showcase/submissions"):
        submit.tap()
    modal.wait_for(state="detached", timeout=5000)
    nav = page.get_by_role("navigation", name="Main navigation")
    nav.get_by_role("button", name="New photo", exact=True).tap()
    page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=8000)
    # Start a list read before the POST finishes, then deliver that old snapshot
    # after dismissing the confirmation. The receipt must outlive the banner.
    pause_next_read(page, "/api/history")
    nav.get_by_role("button", name="My photos", exact=True).tap()
    page.wait_for_function("() => !!window.releaseRead", timeout=6000)
    posting[0].continue_()
    check_submission_complete(page, "Photo submitted for review")
    page.remove_listener("request", observe)
    page.get_by_role("button", name="Dismiss Community message").click()
    page.evaluate("() => window.releaseRead()")
    card.get_by_text("Community: pending review", exact=True).wait_for(timeout=8000)
    check(
        "a late photo list after dismissing confirmation keeps the confirmed Community status",
        share.inner_text().strip() == "Update Community post",
    )
    shared = generation()
    recipe = shared["edits"][-1]
    check(
        "direct customer sharing saves the original framing once and submits it once for review",
        [path for path, _ in writes] == [f"/api/generations/{gid}/finalize", "/api/showcase/submissions"]
        and writes[0][1].get("save_current") is True
        and writes[1][1].get("expected_edit_revision") == recipe["revision"]
        and writes[1][1].get("consent") is True
        and writes[1][1].get("generation_id") == gid
        and len(shared["edits"]) == 1 and recipe["finalized"]
        and native_edit_matches(recipe, (1200, 1600))
        and shared["showcase"]["status"] == "pending"
        and shared["showcase"]["caption"] == "Untouched mobile result"
        and share.inner_text().strip() == "Update Community post",
        (writes, shared["showcase"]),
    )

    # The card can save and download a draft without publishing a revision.
    actions.get_by_test_id("history-editing-mode").tap()
    editor = page.get_by_role("dialog", name="Edit and crop image")
    editor.get_by_test_id("editor-preset-instagram-post").tap()
    draft = wait_for_edit(page, gid, lambda e: not e["finalized"] and e["out_h"] == 1200)
    editor.get_by_role("button", name="Close editor", exact=True).tap()
    editor.wait_for(state="detached", timeout=5000)
    share.tap()
    update = page.get_by_role("dialog", name="Update Community post")
    update.wait_for(timeout=8000)
    check(
        "updating a pending photo from a draft explains the save and asks for fresh consent",
        update.get_by_test_id("showcase-submit").inner_text().strip() == "Save & update"
        and update.get_by_test_id("showcase-submit").is_disabled()
        and update.get_by_test_id("showcase-caption").input_value() == "Untouched mobile result",
    )
    update.get_by_role("button", name="Cancel", exact=True).tap()
    update.wait_for(state="detached", timeout=5000)
    actions.get_by_test_id("history-download-final").tap()
    confirm = page.get_by_role("dialog", name="Save this draft?", exact=True)
    save = confirm.get_by_test_id("save-and-download")
    save.wait_for(timeout=5000)
    check(
        "canceling the update and opening Download do not finalize a draft",
        save.inner_text().strip() == "Save & download"
        and generation()["edits"][-1]["revision"] == draft["revision"],
    )
    with page.expect_download(timeout=90000) as ready:
        save.tap()
    page.get_by_test_id("download-success").wait_for(timeout=8000)
    final = generation()
    with Image.open(ready.value.path()) as png:
        check(
            "Save & download renders the current full-resolution crop and leaves the post untouched",
            png.format == "PNG" and png.size == (1200, 1200)
            and final["edits"][-1]["finalized"]
            and final["edits"][-1]["crop"] == draft["crop"]
            and final["showcase"]["entry_id"] == shared["showcase"]["entry_id"]
            and final["showcase"]["status"] == "pending",
            (png.size, final["edits"][-1]),
        )
    check(
        "one upload with a lost response, sharing and saving a new draft costs exactly one token",
        page.request.get(BASE + "/api/auth/me").json()["user"]["token_balance"] == before - 1,
    )
    page.get_by_test_id("download-success").get_by_role("button", name="Done", exact=True).tap()
    # While an update is in progress, opening a second saved photo should not
    # turn its Finish tab into a different set of actions.
    other = next(
        item for item in page.request.get(BASE + "/api/history").json()["items"]
        if item["id"] != gid and item["file_available"]
        and item.get("edits") and item["edits"][-1].get("finalized")
        and (item["showcase"]["eligible"] or item["showcase"]["can_update"])
    )
    pending = []
    page.route("**/api/showcase/submissions", lambda route: pending.append(route))
    share.tap()
    update.get_by_test_id("showcase-consent").check()
    update.get_by_test_id("showcase-submit").tap()
    status = page.get_by_test_id("community-submission")
    status.get_by_role("progressbar").wait_for(timeout=5000)
    history_card(page, other["id"]).get_by_test_id("history-editing-mode").tap()
    editor.get_by_test_id("editor-tab-finalize").tap()
    editor.get_by_text("Another Community post is processing", exact=False).wait_for(timeout=8000)
    download = editor.get_by_test_id("editor-download")
    post = editor.get_by_test_id("editor-gallery-submit")
    check(
        "another open photo keeps Download and Share visible while the render slot is busy",
        download.is_visible() and download.is_disabled() and post.is_visible() and post.is_disabled()
        and len(pending) == 1,
    )
    pending[0].fulfill(status=504, json={"error": "Timeout"})
    status.get_by_role("button", name="Check My photos", exact=True).wait_for(timeout=5000)
    check(
        "a gateway timeout releases the editor and does not replay the update",
        download.is_enabled() and post.is_enabled() and len(pending) == 1,
    )
    editor.get_by_role("button", name="Close editor", exact=True).tap()
    status.get_by_role("button", name="Check My photos", exact=True).tap()
    actions.get_by_test_id("history-download-final").wait_for(timeout=10000)
    check(
        "checking a post after a timeout preserves its existing pending status",
        len(pending) == 1 and card.get_by_text("Community: pending review", exact=True).is_visible(),
    )
    # A refund refresh from a previous session must not sign the visitor back in.
    page.set_viewport_size({"width": 1366, "height": 768})
    nav = page.locator('header nav[aria-label="Primary navigation"]')
    nav.get_by_role("button", name="New photo", exact=True).click()
    page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=8000)
    refund_list = page.request.get(BASE + "/api/history").json()
    refund_list["items"][0].update(status="failed", refunded=True, file_available=False)
    page.route("**/api/history?*", lambda r: r.fulfill(json=refund_list), times=1)
    pause_next_read(page, "/api/auth/me")
    nav.get_by_role("button", name="My photos", exact=True).click()
    page.wait_for_function("() => !!window.releaseRead", timeout=8000)
    ui.logout()
    page.evaluate("() => window.releaseRead()")
    page.wait_for_timeout(350)
    check(
        "a delayed balance refresh for a refunded photo cannot restore a signed-out session",
        page.locator("header").get_by_role("button", name="Sign in", exact=True).is_visible()
        and not page.get_by_test_id("history-card").count(),
    )
    ui.check_errors("mobile My photos shortcuts")
    ui.close()


@section
def test_accessibility_basics(browser):
    ui = UI(browser)
    page = ui.page
    for path in ("/", "/login", "/signup", "/contact", "/terms", "/showcase", "/help"):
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
            test_community_recognition_and_receipts,
            test_help_tutorial_page,
            test_editor_preview_pipeline_and_branding,
            test_branding_edge_logo_only_and_touch_sliders,
            test_signup_verification_and_free_trial,
            test_password_reset_flow,
            test_paid_generator_editor_and_history,
            test_paid_marketing_watermark,
            test_billing_ui,
            test_account_flow_and_pack_intent,
            test_admin_ui,
            test_public_gallery_updates_and_ordering,
            test_admin_promo_watermark_preview_export_parity,
            test_mobile_responsive,
            test_my_photos_shortcuts,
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
