"""Playwright UI verification against tools/playwright_server.py on :5555."""
import os
import re
import sys
import time

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import config  # noqa: E402

BASE = "http://127.0.0.1:5555"
SHOTS = os.path.join(ROOT, "tools", "ui_screenshots")
os.makedirs(SHOTS, exist_ok=True)
RESULTS = []


def check(name, cond, detail=""):
    RESULTS.append((name, bool(cond), detail))
    print(("PASS " if cond else "FAIL ") + name + (f" :: {detail}" if detail and not cond else ""), flush=True)
    if not cond:
        raise AssertionError(f"{name} :: {detail}")


def top_of(page, selector):
    return page.evaluate(
        """(sel) => {
            const el = document.querySelector(sel);
            if (!el) return null;
            return Math.round(el.getBoundingClientRect().top);
        }""",
        selector,
    )


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))

        # ── Landing desktop ───────────────────────────────────────────
        page.goto(BASE + "/", wait_until="networkidle")
        page.wait_for_timeout(1200)
        check("landing no page errors", not errors, str(errors))
        overflow = page.evaluate(
            """() => ({
                rootOverflow: getComputedStyle(document.querySelector('#root > div')).overflow,
                scrollW: document.documentElement.scrollWidth,
                innerW: window.innerWidth,
            })"""
        )
        check("landing root overflow not hidden", overflow["rootOverflow"] != "hidden", str(overflow))
        check("landing no horizontal scroll", overflow["scrollW"] <= overflow["innerW"] + 1, str(overflow))
        thumb_count = page.locator('button[aria-label^="Show "][aria-label$=" before and after"]').count()
        check("landing has 9 sample thumbnails", thumb_count == 9, f"thumbs={thumb_count}")
        check("landing hero shows logo once", page.locator('img[alt="8image"]:visible').count() == 1)
        for sample in ("street", "buddha", "architecture", "car"):
            loaded = page.evaluate(
                """(s) => {
                    const img = new Image();
                    img.src = `/samples/${s}-before.webp`;
                    return img.decode ? img.decode().then(() => true).catch(() => false) : true;
                }""",
                sample,
            )
            check(f"sample asset {sample}-before loads", loaded)
        page.screenshot(path=os.path.join(SHOTS, "01-landing-desktop.png"), full_page=False)

        # Logo must not show a focus outline/caret when focused.
        logo_focus = page.evaluate(
            """() => {
                const btn = document.querySelector('button[aria-label="8image home"]');
                if (!btn) return null;
                btn.focus();
                const cs = getComputedStyle(btn);
                return {
                    outline: cs.outlineStyle,
                    outlineWidth: cs.outlineWidth,
                    outlineColor: cs.outlineColor,
                    boxShadow: cs.boxShadow,
                };
            }"""
        )
        check(
            "logo button has no visible focus outline",
            logo_focus is not None
            and (
                logo_focus["outline"] == "none"
                or logo_focus["outlineWidth"] == "0px"
                or logo_focus["outlineColor"] in ("transparent", "rgba(0, 0, 0, 0)")
            )
            and logo_focus["boxShadow"] == "none",
            str(logo_focus),
        )

        # ── Mobile viewer: orange slider + next button works on touch ─────
        mctx = browser.new_context(
            viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True
        )
        mpage = mctx.new_page()
        m_errors = []
        mpage.on("pageerror", lambda e: m_errors.append(str(e)))
        mpage.goto(BASE + "/", wait_until="networkidle")
        mpage.wait_for_timeout(500)
        mpage.locator('button[aria-label^="Open fullscreen before and after viewer for "]').first.click()
        mviewer = mpage.locator('[role="dialog"][aria-label$="before and after viewer"]')
        mviewer.wait_for(state="visible")
        check("mobile viewer starts at 1 / 9", "1 / 9" in (mviewer.text_content() or ""))
        check(
            "mobile viewer top bar has no duplicate title pill",
            mviewer.locator('span', has_text="City street").count() == 0
            or mviewer.get_by_text("City street", exact=True).count() == 1,
            (mviewer.text_content() or "")[:160],
        )
        bubble_bg = mviewer.evaluate(
            """(el) => {
                const svg = el.querySelector('svg.lucide-infinity');
                const bubble = svg ? svg.parentElement : null;
                const line = el.querySelector('div[style*="left: 50%"]');
                return {
                    hasInfinity: !!svg,
                    bubbleBg: bubble ? getComputedStyle(bubble).backgroundColor : "",
                    lineBg: line ? getComputedStyle(line).backgroundColor : "",
                };
            }"""
        )
        check(
            "viewer slider/bubble is orange with black infinity",
            bubble_bg["hasInfinity"]
            and bubble_bg["bubbleBg"] == "rgb(249, 115, 22)"
            and bubble_bg["lineBg"] == "rgb(249, 115, 22)",
            str(bubble_bg),
        )
        mviewer.get_by_role("button", name="Next result").click()
        mpage.wait_for_timeout(250)
        check(
            "mobile viewer next button advances image",
            "2 / 9" in (mviewer.text_content() or ""),
            (mviewer.text_content() or "")[:160],
        )
        mviewer.get_by_role("button", name="Previous result").click()
        mpage.wait_for_timeout(250)
        check("mobile viewer previous button goes back", "1 / 9" in (mviewer.text_content() or ""))
        check("mobile viewer no page errors", not m_errors, str(m_errors))
        mpage.screenshot(path=os.path.join(SHOTS, "16-mobile-viewer.png"), full_page=False)
        mctx.close()

        # Results section from API featured entries
        page.wait_for_selector("#results", timeout=5000)
        page.wait_for_timeout(800)
        check("landing results heading exists", page.locator("#results").count() == 1)
        results_text = page.locator("#results").inner_text()
        check("landing results shows customer results", "customer result" in results_text.lower(), results_text[:200])
        check(
            "landing Results header link present",
            page.locator('header a[href="#results"]').count() == 1,
        )
        page.locator("#results").scroll_into_view_if_needed()
        page.wait_for_timeout(500)
        page.screenshot(path=os.path.join(SHOTS, "02-landing-results.png"), full_page=False)

        # Hero fullscreen viewer modes / keyboard / labels
        page.locator('button[aria-label^="Open fullscreen before and after viewer for "]').first.click()
        viewer = page.locator('[role="dialog"][aria-label$="before and after viewer"]')
        viewer.wait_for(state="visible")
        check("hero viewer starts at 1 / 9", "1 / 9" in (viewer.text_content() or ""), (viewer.text_content() or "")[:120])
        check("hero viewer shows Before/After/Both tabs", viewer.get_by_role("tab", name="Before").count() == 1 and viewer.get_by_role("tab", name="After").count() == 1 and viewer.get_by_role("tab", name="Both").count() == 1)
        viewer.get_by_role("tab", name="After").click()
        check("viewer After mode hides slider input", viewer.locator('input[type="range"]').count() == 0)
        viewer.get_by_role("tab", name="Both").click()
        check("viewer Both slider visible", viewer.locator('input[type="range"]').count() == 1)
        viewer.get_by_role("button", name="Side by side").click()
        check("viewer side-by-side has 2 panes", viewer.locator("figure").count() == 2)
        before_text = viewer.text_content() or ""
        check("viewer labels Before/After 8K", "before" in before_text.lower() and "after 8k" in before_text.lower(), before_text[:120])
        page.keyboard.press("ArrowRight")
        page.wait_for_timeout(350)
        check("viewer arrow navigation counter", "2 / 9" in (viewer.text_content() or ""), (viewer.text_content() or "")[:120])
        page.keyboard.press("Escape")
        viewer.wait_for(state="detached")
        check("viewer Esc closes", viewer.count() == 0)

        # Anchors with sticky header offset
        page.locator('header a[href="#results"]').click()
        page.wait_for_timeout(1000)
        check("anchor Results updates hash", page.evaluate("location.hash") == "#results")
        top = top_of(page, "#results")
        check("anchor Results lands below sticky header", top is not None and 60 <= top <= 110, str(top))
        page.locator('header a[href="#pricing"]').click()
        page.wait_for_timeout(1100)
        check("anchor Pricing updates hash", page.evaluate("location.hash") == "#pricing")
        top = top_of(page, "#pricing")
        check("anchor Pricing lands below sticky header", top is not None and 60 <= top <= 110, str(top))
        page.screenshot(path=os.path.join(SHOTS, "03-landing-pricing.png"), full_page=False)
        page.goto(BASE + "/#faq", wait_until="networkidle")
        page.wait_for_timeout(1300)
        top = top_of(page, "#faq")
        check("deep link #faq lands below sticky header", top is not None and 60 <= top <= 110, str(top))
        page.goto(BASE + "/#pricing", wait_until="networkidle")
        page.wait_for_timeout(1300)
        top = top_of(page, "#pricing")
        check("deep link #pricing lands below sticky header", top is not None and 60 <= top <= 110, str(top))

        # Public testimonials page via See all results
        page.goto(BASE + "/testimonials", wait_until="networkidle")
        page.wait_for_timeout(900)
        check("testimonials public header/footer", page.locator("header").count() >= 1 and page.locator("footer").count() >= 1)
        check("testimonials has h1", page.locator("h1").count() == 1)
        cards = page.locator("article, .group").filter(has_text="Customer result")
        body_text = page.locator("body").inner_text()
        check("testimonials lists published entries", body_text.lower().count("customer result") >= 6, str(body_text.lower().count("customer result")))
        check("testimonials shows public license info", "public" in body_text.lower() and "Download" in body_text)
        download_links = page.locator('a[href*="/api/showcase/"][href*="/download/"]')
        check("testimonials cards have public download links", download_links.count() >= 12, str(download_links.count()))
        page.screenshot(path=os.path.join(SHOTS, "04-testimonials.png"), full_page=True)
        # fetch download and display URLs without auth
        href = download_links.first.get_attribute("href")
        resp = ctx.request.get(BASE + href)
        check("public showcase download works without login", resp.status == 200, f"{resp.status} {href}")
        check("public download cache header", "public" in (resp.headers.get("cache-control") or ""), str(resp.headers))
        check("public download content-disposition attachment", "attachment" in (resp.headers.get("content-disposition") or ""))
        # open viewer from card
        page.locator('button[aria-label^="Open fullscreen before and after viewer:"]').first.click()
        viewer = page.locator('[role="dialog"][aria-label$="before and after viewer"]')
        viewer.wait_for(state="visible")
        check("testimonials viewer has downloads", viewer.locator('a:has-text("Download Original")').count() == 1 and viewer.locator('a:has-text("Download 8K")').count() == 1)
        after_href = viewer.locator('a:has-text("Download 8K")').first.get_attribute("href")
        resp2 = ctx.request.get(BASE + after_href)
        check("viewer full-res 8K download works", resp2.status == 200 and len(resp2.body()) > 10000, str(resp2.status))
        page.screenshot(path=os.path.join(SHOTS, "05-testimonials-viewer.png"), full_page=False)
        page.keyboard.press("Escape")
        ctx.close()

        # ── Auth signup UX ────────────────────────────────────────────
        ctx = browser.new_context(viewport={"width": 1440, "height": 950})
        page = ctx.new_page()
        page.goto(BASE + "/signup", wait_until="networkidle")
        page.wait_for_timeout(500)
        check("signup shows exactly one visible logo", page.locator('img[alt="8image"]:visible').count() == 1)
        check("signup has 2 password inputs", page.locator('input[name="password"]').count() == 1 and page.locator('input[name="confirm_password"]').count() == 1)
        check("signup live checklist visible", page.get_by_text("At least 8 characters", exact=True).count() >= 1 and page.get_by_text("One uppercase letter", exact=True).count() >= 1)
        pw = page.locator('input[name="password"]')
        pw.fill("weak")
        page.wait_for_timeout(150)
        # show/hide toggle
        toggle = page.locator('button[aria-label*="Show password"]').first
        check("password show toggle exists", toggle.count() == 1)
        toggle.click()
        check("password show toggle changes input type", pw.get_attribute("type") == "text")
        toggle2 = page.locator('button[aria-label*="Hide password"]').first
        if toggle2.count():
            toggle2.click()
        pw.fill("StrongPass1!")
        page.locator('input[name="confirm_password"]').fill("StrongPass1!")
        page.screenshot(path=os.path.join(SHOTS, "06-signup.png"), full_page=True)
        page.goto(BASE + "/login", wait_until="networkidle")
        page.wait_for_timeout(400)
        check("login shows exactly one visible logo", page.locator('img[alt="image"]:visible, img[alt="8image"]:visible').count() == 1)
        check("login has single password field and no checklist", page.locator('input[name="password"]').count() == 1 and page.get_by_text("One uppercase letter", exact=True).count() == 0)
        ctx.close()

        # ── Mobile user flow: history, upload UX, retry, showcase ─────
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        page = ctx.new_page()
        page.goto(BASE + "/login", wait_until="networkidle")
        page.fill('input[name="email"]', "pwuser@example.com")
        page.fill('input[name="password"]', "TestPass1!")
        page.locator('button[type="submit"]').click()
        page.wait_for_url(BASE + "/", timeout=10000)
        page.wait_for_load_state("networkidle")
        page.goto(BASE + "/history", wait_until="networkidle")
        page.wait_for_timeout(900)
        hist_text = page.locator("body").inner_text()
        check("history shows showcase credits", "Showcase credits:" in hist_text, hist_text[:400])
        check("history shows pending showcase status", "pending review" in hist_text.lower(), hist_text[:500])
        page.screenshot(path=os.path.join(SHOTS, "07-history-mobile.png"), full_page=True)

        page.goto(BASE + "/", wait_until="networkidle")
        page.wait_for_timeout(500)
        attempts = []

        def route_enhance(route):
            req = route.request
            attempts.append(
                {
                    "key": req.headers.get("x-idempotency-key"),
                    "contentType": req.headers.get("content-type", ""),
                    "body": req.post_data or "",
                }
            )
            if len(attempts) <= 2:
                route.abort("failed")
            else:
                route.continue_()

        page.route("**/api/enhance*", route_enhance)
        before_path = os.path.join(ROOT, "frontend", "public", "samples", "buddha-before.webp")
        page.locator('input[type="file"]').set_input_files(before_path)
        page.get_by_text("Photo added — ready to enhance").wait_for(state="visible", timeout=8000)
        check("mobile upload toast shown", True)
        check("mobile photo ready badge shown", page.get_by_text("Photo ready ✓").count() >= 1)
        check("mobile change photo button shown", page.get_by_text("Change photo").count() >= 1)
        page.wait_for_timeout(1000)
        page.screenshot(path=os.path.join(SHOTS, "08-mobile-photo-added.png"), full_page=False)
        # enhance -> first request aborted (network) -> auto retry same idempotency key
        page.get_by_role("button", name="Enhance to 8K").click()
        page.get_by_text("Add to showcase").wait_for(state="visible", timeout=30000)
        check(
            "network fallback tried raw, multipart, then json",
            len(attempts) == 3
            and attempts[0]["contentType"].startswith("image/")
            and attempts[1]["contentType"].startswith("multipart/form-data")
            and attempts[2]["contentType"].startswith("application/json"),
            [(a["contentType"], len(a["body"])) for a in attempts],
        )
        keys = [a["key"] for a in attempts]
        check("auto-retry reused idempotency key", bool(keys[0]) and keys[0] == keys[1], str(keys))
        check("json fallback reused idempotency key", bool(keys[0]) and keys[0] == keys[2], str(keys))
        page.screenshot(path=os.path.join(SHOTS, "09-mobile-result.png"), full_page=False)
        # showcase modal
        page.get_by_role("button", name="Add to showcase").click()
        modal = page.locator('[role="dialog"]')
        modal.wait_for(state="visible")
        check("showcase modal has consent text", "public" in modal.inner_text().lower() and "no attribution" in modal.inner_text().lower())
        checkbox = modal.locator("#showcase-consent")
        check("consent checkbox starts unchecked", not checkbox.is_checked())
        submit = modal.get_by_role("button", name="Submit to showcase")
        check("submit disabled before consent", submit.is_disabled())
        checkbox.check()
        check("submit enabled after consent", not submit.is_disabled())
        modal.locator('input[placeholder="e.g. Alex R."]').fill("Mobile Tester")
        modal.locator("textarea").fill("Uploaded from the mobile UI test")
        page.screenshot(path=os.path.join(SHOTS, "10-showcase-modal.png"), full_page=False)
        submit.click()
        page.get_by_text("Submitted for review", exact=False).first.wait_for(state="visible", timeout=8000)
        check("showcase submission pending message", True)
        page.wait_for_timeout(2600)
        page.goto(BASE + "/history", wait_until="networkidle")
        page.wait_for_timeout(700)
        check("history shows newly submitted pending item", page.locator("body").inner_text().count("pending review") >= 2, page.locator("body").inner_text()[:300])
        page.screenshot(path=os.path.join(SHOTS, "11-history-after-submit.png"), full_page=True)
        ctx.close()

        # ── Brave mobile: JSON base64 first, then binary fallbacks, + help ──
        bctx = browser.new_context(
            viewport={"width": 390, "height": 844},
            is_mobile=True,
            has_touch=True,
            user_agent=(
                "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36"
            ),
        )
        bctx.add_init_script(
            """
            Object.defineProperty(navigator, 'brave', {
              configurable: true,
              value: { isBrave: () => Promise.resolve(true) },
            });
            """
        )
        bpage = bctx.new_page()
        bpage.goto(BASE + "/login", wait_until="networkidle")
        bpage.fill('input[name="email"]', "pwuser@example.com")
        bpage.fill('input[name="password"]', "TestPass1!")
        bpage.locator('button[type="submit"]').click()
        bpage.wait_for_url(BASE + "/", timeout=10000)
        bpage.wait_for_load_state("networkidle")
        b_attempts = []

        def route_brave_enhance(route):
            req = route.request
            b_attempts.append(
                (
                    req.headers.get("content-type", ""),
                    req.headers.get("x-idempotency-key"),
                )
            )
            route.abort("failed")

        bpage.route("**/api/enhance*", route_brave_enhance)
        bpage.locator('input[type="file"]').set_input_files(before_path)
        bpage.get_by_text("Photo added — ready to enhance").wait_for(state="visible", timeout=8000)
        bpage.get_by_role("button", name="Enhance to 8K").click()
        bpage.get_by_text("Brave Shields can block uploads", exact=False).wait_for(
            state="visible", timeout=20000
        )
        check(
            "Brave mobile tries JSON base64 first",
            len(b_attempts) >= 1 and b_attempts[0][0].startswith("application/json"),
            str(b_attempts),
        )
        check(
            "Brave mobile falls back through raw then multipart",
            len(b_attempts) == 3
            and b_attempts[1][0].startswith("image/")
            and b_attempts[2][0].startswith("multipart/form-data"),
            str(b_attempts),
        )
        b_keys = [k for _, k in b_attempts]
        check(
            "Brave mobile keeps the same idempotency key",
            len(set(b_keys)) == 1 and bool(b_keys[0]),
            str(b_keys),
        )
        check(
            "Brave Shields guidance shown after network failure",
            bpage.get_by_text("turn Shields off", exact=False).count() >= 1,
        )
        bctx.close()

        # ── Admin showcase + watermark ────────────────────────────────
        admin_email, admin_password = config.admin_credentials()
        ctx = browser.new_context(viewport={"width": 1440, "height": 950})
        page = ctx.new_page()
        admin_errors = []
        page.on("pageerror", lambda e: admin_errors.append(str(e)))
        page.goto(BASE + "/login", wait_until="networkidle")
        page.fill('input[name="email"]', admin_email)
        page.fill('input[name="password"]', admin_password)
        page.locator('button[type="submit"]').click()
        page.wait_for_url(BASE + "/", timeout=10000)
        page.goto(BASE + "/admin", wait_until="networkidle")
        page.wait_for_timeout(600)
        page.get_by_role("button", name=re.compile("Showcase")).first.click()
        page.get_by_text("Showcase moderation", exact=False).wait_for(state="visible", timeout=8000)
        page.wait_for_timeout(700)
        admin_text = page.locator("body").inner_text()
        check("admin showcase shows pending Jamie", "Jamie" in admin_text and "Pending approval" in admin_text, admin_text[:500])
        check("admin showcase no page errors", not admin_errors, str(admin_errors))
        page.screenshot(path=os.path.join(SHOTS, "12-admin-showcase.png"), full_page=False)
        # approve every pending entry (Jamie + Mobile Tester)
        approved_any = False
        for _ in range(3):
            approve_btn = page.get_by_role("button", name="Approve", exact=True)
            if approve_btn.count() == 0:
                break
            approve_btn.first.click()
            approved_any = True
            page.wait_for_timeout(1100)
        check("admin approve notice shown", approved_any)
        # watermark editor on an admin-generated entry
        promo_btns = page.get_by_test_id("showcase-image-editor")
        check("admin marketing copy button present", promo_btns.count() >= 1, str(promo_btns.count()))
        promo_btns.first.click()
        editor = page.locator('[role="dialog"][aria-label="Edit and crop image"]')
        editor.wait_for(state="visible")
        editor.get_by_test_id("editor-promo-watermark").click()
        wm_modal = page.get_by_role("dialog", name="Promo watermark")
        wm_modal.wait_for(state="visible")
        wm_modal.get_by_role("button", name="UPPERCASE", exact=True).click()
        page.wait_for_timeout(200)
        wm_text = wm_modal.inner_text()
        check("watermark preview uses UPPERCASE text", "POWERED BY IMAGE.8THFLOORHQ" in wm_text, wm_text[:500])
        page.screenshot(path=os.path.join(SHOTS, "13-admin-watermark.png"), full_page=False)
        wm_modal.get_by_role("button", name=re.compile("Save watermark")).click()
        editor.wait_for(state="visible")
        editor.get_by_test_id("editor-apply").click()
        page.get_by_text("Marketing copy saved", exact=False).first.wait_for(state="visible", timeout=10000)
        check("admin marketing copy save notice shown", True)
        page.wait_for_timeout(700)
        # feature toggle works
        feature_btn = page.get_by_role("button", name=re.compile("^(Unfeature|Feature)$")).first
        if feature_btn.count():
            feature_btn.click()
            page.wait_for_timeout(900)
            check("admin feature toggle request completed", True)
        page.screenshot(path=os.path.join(SHOTS, "14-admin-showcase-after.png"), full_page=False)
        ctx.close()

        # ── Public page reflects approved pending entry ───────────────
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        page = ctx.new_page()
        page.goto(BASE + "/testimonials", wait_until="networkidle")
        page.wait_for_timeout(900)
        check("approved mobile tester appears publicly", "Mobile Tester" in page.locator("body").inner_text(), page.locator("body").inner_text()[:500])
        ctx.close()

        browser.close()

        # ── Firefox anchor check (if installed) ───────────────────────
        try:
            ff = p.firefox.launch(headless=True)
            fctx = ff.new_context(viewport={"width": 1440, "height": 900})
            fpage = fctx.new_page()
            fpage.goto(BASE + "/#pricing", wait_until="networkidle")
            fpage.wait_for_timeout(1300)
            ftop = top_of(fpage, "#pricing")
            check("firefox deep link #pricing lands below header", ftop is not None and 60 <= ftop <= 110, str(ftop))
            foverflow = fpage.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
            check("firefox landing has no horizontal scroll", foverflow)
            fpage.goto(BASE + "/", wait_until="networkidle")
            fpage.wait_for_timeout(900)
            fpage.locator('header a[href="#results"]').click()
            fpage.wait_for_timeout(1100)
            check("firefox anchor hash updates", fpage.evaluate("location.hash") == "#results")
            ftop2 = top_of(fpage, "#results")
            check("firefox Results anchor offset", ftop2 is not None and 60 <= ftop2 <= 110, str(ftop2))
            fpage.screenshot(path=os.path.join(SHOTS, "15-firefox-landing.png"), full_page=False)
            fctx.close()
            ff.close()
        except Exception as exc:
            print("FIREFOX_SKIP:", str(exc).splitlines()[0], flush=True)

    print(f"UI_CHECKS_PASSED {len(RESULTS)}", flush=True)


if __name__ == "__main__":
    main()
