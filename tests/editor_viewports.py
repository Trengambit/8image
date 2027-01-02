"""Check the real editor layout on a disposable tests/e2e_server.py (Chromium).

Use the built frontend and the same test-only environment as tests/ui_e2e.py.
Point E2E_BASE at the loopback server and run python tests/editor_viewports.py.
Optional: --size 360x640 --size 844x390 --photo portrait --output tools/.pw-data/views
Use --measure-only to collect initial frame sizes on a previous build.
Use --safe-area to simulate a phone notch and home indicator in both
orientations on Chromium versions with safe area emulation.

This changes drafts and saves photos in the seeded paid user's private history.
"""

import argparse
import json
import os
import traceback
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

os.environ.setdefault("ENV_FILE", os.devnull)
from ui_e2e import (  # noqa: E402
    BASE, ROOT, UI, centre_of, enhance_to_history, history_card, mouse_drag, touch_drag,
)


SIZES = (
    (320, 568), (360, 640), (390, 844), (430, 932),
    (480, 320), (568, 320), (640, 360), (844, 390), (932, 430),
    (768, 1024), (1024, 1366), (1024, 768), (1366, 768), (1440, 900),
)
SAFE_SIZES = ((390, 844), (844, 390), (430, 932), (932, 430))
PHOTOS = {"portrait": "viewport-portrait.webp", "wide": "street-before.webp"}


def fixtures(browser, *, measure_only=False):
    """Reuse the seeded landscape and generate one mock 3:4 result, once per server."""
    ui = UI(browser)
    try:
        page = ui.login("pwuser@example.com", "TestPass1!")

        # A previous test may have uploaded another street-before.webp. The
        # seeded photo is landscape, while new mock enhancements are portrait.
        items = ui.ctx.request.get(BASE + "/api/history").json()["items"]
        photos = {}
        for key, name in PHOTOS.items():
            for item in items:
                w, h = item["result_width"], item["result_height"]
                if (item["original_filename"] == name and item["file_available"]
                        and w and h and (w > h if key == "wide" else h > w)):
                    photos[key] = (item["id"], w, h)
                    break
        assert "wide" in photos, "Missing landscape fixture. Use a fresh tests/e2e_server.py."
        if "portrait" not in photos:
            path = Path(ROOT) / "frontend/public/samples/valley-before.webp"
            page.locator('input[type="file"]').first.set_input_files({
                "name": PHOTOS["portrait"], "mimeType": "image/webp", "buffer": path.read_bytes(),
            })
            page.get_by_text("Photo ready ✓").wait_for()
            if measure_only:
                # The previous build used a separate renderer screen. Keep it
                # measurable without matching a different, seeded history card.
                with page.expect_response(
                    lambda r: r.request.method == "POST" and urlparse(r.url).path == "/api/enhance"
                ) as accepted:
                    page.get_by_role("button", name="Enhance to 8K", exact=True).click()
                gid = accepted.value.json()["generation"]["id"]
                page.wait_for_function("""async id => {
                    const res = await fetch('/api/generations/' + id);
                    return (await res.json()).generation.status !== 'processing';
                }""", arg=gid, polling=500, timeout=45000)
            else:
                _, gid = enhance_to_history(page, "Portrait viewport fixture")
            item = ui.ctx.request.get(BASE + f"/api/generations/{gid}").json()["generation"]
            assert item["file_available"] and item["result_height"] > item["result_width"], item["status"]
            photos["portrait"] = (gid, item["result_width"], item["result_height"])
        return ui.ctx.storage_state(), {key: photos[key] for key in PHOTOS}
    finally:
        ui.close()


def size(value):
    width, height = value.lower().split("x")
    return int(width), int(height)


def desktop(width, height):
    return width >= 1024 and height >= 521 and (width > height or width >= 1280)


def settle(page):
    """Wait for the canvas and stage to resize, including ResizeObserver updates."""
    page.wait_for_function("""() => {
        const c = document.querySelector('[data-testid="editor-preview"]');
        return c && c.style.visibility === "visible" && c.clientWidth && c.clientHeight;
    }""")
    page.evaluate("""async () => {
        await document.fonts.ready;
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
        let last, stable = 0;
        for (let i = 0; i < 50 && stable < 3; i++) {
            await frame();
            const rects = [...document.querySelectorAll(
                '[data-testid="editor-stage"], [data-testid="editor-controls"], [data-testid="editor-crop"]'
            )].map(el => el.getBoundingClientRect());
            const now = JSON.stringify(rects);
            stable = now === last ? stable + 1 : 0;
            last = now;
        }
    }""")


def painted_photo(preview):
    """Sampling a tiny canvas catches both blank frames and solid placeholders."""
    return preview.evaluate("""source => {
        const tiny = document.createElement('canvas');
        tiny.width = tiny.height = 8;
        const ctx = tiny.getContext('2d');
        ctx.drawImage(source, 0, 0, 8, 8);
        const pixels = ctx.getImageData(0, 0, 8, 8).data;
        const red = pixels.filter((_, i) => i % 4 === 0);
        return Math.max(...red) - Math.min(...red) > 15;
    }""")


def hit_test(targets, *, handles=False):
    """Catch off-screen or covered controls before Playwright can scroll them."""
    missed = targets.evaluate_all("""(nodes, handles) => nodes.flatMap(el => {
        const r = el.getBoundingClientRect();
        const x = r.x + r.width / 2, y = r.y + r.height / 2;
        const hit = document.elementFromPoint(x, y);
        const clipped = r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1;
        if (el.contains(hit) && (handles || !clipped)) return [];
        return [{target: el.dataset.testid || el.getAttribute('aria-label'), rect: r,
                 coveredBy: hit?.closest('button')?.outerHTML.slice(0, 140)}];
    })""", handles)
    assert targets.count() and not missed, f"Missing or unreachable controls: {missed}"


def dimensions(label, width, height):
    expected = f"{width} × {height} px"
    text = label.inner_text().replace(",", "")
    assert expected in text, (expected, text)


def check_view(page, photo, fixture, touch, options):
    width, height = page.viewport_size["width"], page.viewport_size["height"]
    generation, *source = fixture
    key = f"{photo}-{width}x{height}"
    editor = page.locator(".photo-editor")
    get = editor.get_by_test_id
    controls, preview = get("editor-controls"), get("editor-preview")
    cdp = page.context.new_cdp_session(page) if options.safe_area and touch else None
    utilities = editor.locator(".edit-header button:visible, .edit-nav button:visible, .edit-sheet-bar button:visible")

    def safe_area(w, h):
        if cdp:
            insets = ({"top": 47, "bottom": 34, "left": 0, "right": 0} if w < h else
                      {"top": 0, "bottom": 21, "left": 47, "right": 47})
            cdp.send("Emulation.setSafeAreaInsetsOverride", {"insets": insets})
            return insets

    def check_rails():
        hit_test(utilities)
        if insets:
            clipped = utilities.evaluate_all("""(buttons, s) => buttons.filter(el => {
                const r = el.getBoundingClientRect();
                return r.left < s.left - 1 || r.right > innerWidth - s.right + 1 ||
                       r.top < s.top - 1 || r.bottom > innerHeight - s.bottom + 1;
            }).map(el => el.dataset.testid || el.getAttribute('aria-label'))""", insets)
            assert not clipped, f"Controls in unsafe area: {clipped}"

    def activate(node):
        if touch:
            node.tap()
        else:
            node.click()

    def snapshot(step):
        if options.output:
            page.screenshot(path=options.output / f"{key}-{step}.png")

    def select(step):
        tab = get("editor-tab-" + step)
        activate(tab)
        expect(tab).to_have_attribute("aria-selected", "true")
        expect(get("editor-panel-" + step)).to_be_visible()
        settle(page)
        assert controls.evaluate("el => el.scrollWidth <= el.clientWidth + 1"), f"{step} overflows horizontally"

    def help_tip(button):
        activate(button)
        tip = page.get_by_role("tooltip")
        expect(tip).to_be_visible()
        expect(button).to_have_attribute("aria-describedby", tip.get_attribute("id"))
        hit_test(tip)
        assert tip.inner_text().strip()
        if touch:
            button.tap()
        else:
            page.keyboard.press("Escape")
            page.mouse.move(0, 0)
        expect(tip).to_be_hidden()
        expect(editor).to_be_visible()

    # The initial rail position depends on the saved crop. Restore the full
    # source before mounting, not by pressing Reset after the layout was chosen.
    csrf = page.request.get(BASE + "/api/auth/me").json()["csrf_token"]
    reset = page.request.post(
        BASE + f"/api/generations/{generation}/edits",
        headers={"X-CSRF-Token": csrf},
        data={"preset_id": "original", "crop": {"x": 0, "y": 0, "w": 1, "h": 1}},
    )
    assert reset.ok, f"Could not reset the test photo ({reset.status})"
    insets = safe_area(width, height)
    page.goto(BASE + "/history", wait_until="domcontentloaded")
    card = history_card(page, generation)
    if options.measure_only:
        # Legacy cards had no generation identifier. Allow only an unambiguous
        # filename match on those builds instead of selecting the first result.
        page.get_by_test_id("history-editing-mode").first.wait_for()
        if not page.get_by_test_id("history-card").count():
            card = page.locator("main .rounded-2xl").filter(has_text=PHOTOS[photo]).filter(
                has=page.get_by_test_id("history-editing-mode")
            )
    expect(card).to_have_count(1)
    activate(card.get_by_test_id("history-editing-mode"))
    get("editor-crop").wait_for()
    settle(page)
    layout = editor.get_attribute("data-layout")
    rect = preview.bounding_box()
    result = {"case": key, "layout": layout, "photo": [round(rect["width"]), round(rect["height"])]}
    print(json.dumps(result), flush=True)
    snapshot("crop")
    if options.measure_only:
        return result

    assert layout in ({"desktop"} if desktop(width, height) else {"sides", "rows"}), result
    if insets and layout != "desktop":
        # A stray tap beside the home indicator must not dismiss the editor.
        page.touchscreen.tap(width // 2, height - 5)
        expect(editor).to_be_visible()
        expect(get("editor-crop")).to_be_visible()
    assert painted_photo(preview), "Blank crop canvas"
    assert abs(rect["width"] / rect["height"] - source[0] / source[1]) < 0.02, result
    assert min(result["photo"]) >= min(width, height) * 0.30, result
    dimensions(get("editor-crop-target-dims"), *source)
    hit_test(get("editor-crop-target-dims"))
    hit_test(get("editor-crop"))
    handles = get("editor-crop").locator("[data-handle]")
    expect(handles).to_have_count(4)
    hit_test(handles, handles=True)
    rail = editor.get_by_role("tablist", name="Editing steps")
    expect(rail.get_by_role("tab")).to_have_count(4)
    expect(rail).to_have_attribute("aria-orientation", "horizontal" if layout == "rows" else "vertical")
    check_rails()
    for label in ("Crop", "Adjust", "Brand", "Finish", "Reset", "Close editor", "Fullscreen preview"):
        help_tip(editor.get_by_role("button", name=f"Help for {label}", exact=True))
    if layout != "desktop":
        help_tip(editor.get_by_role("button", name="Help for Editing controls", exact=True))

    for pos in ("nw", "ne", "sw", "se") if width in (320, 568) else ("se",):
        corner = get("editor-crop").locator(f'[data-handle="{pos}"]')
        dx, dy = (22 if "w" in pos else -22), (22 if "n" in pos else -22)
        if touch:
            touch_drag(page, (*centre_of(corner), dx, dy))
        else:
            mouse_drag(page, corner, dx, dy)
        expect(get("editor-crop-target-dims")).not_to_have_text(f"{source[0]:,} × {source[1]:,} px")
        activate(get("editor-reset-mobile"))
        settle(page)
        dimensions(get("editor-crop-target-dims"), *source)
    activate(get("editor-preset-instagram-post"))
    settle(page)
    side = min(source)
    dimensions(get("editor-crop-target-dims"), side, side)
    frame = get("editor-crop").bounding_box()
    assert abs(frame["width"] - frame["height"]) < 2, frame

    if layout != "desktop":
        activate(get("editor-tab-crop"))
        expect(controls).to_be_hidden()
        expect(get("editor-tab-crop")).to_have_attribute("aria-expanded", "false")
        settle(page)
        snapshot("collapsed")
        check_rails()
        assert get("editor-crop").bounding_box()["width"] >= frame["width"] - 1
        activate(get("editor-tab-crop"))
        expect(controls).to_be_visible()
        expect(get("editor-tab-crop")).to_have_attribute("aria-expanded", "true")
        activate(get("editor-tab-crop"))
        expect(controls).to_be_hidden()
    select("adjust")
    check_rails()
    snapshot("adjust")
    hit_test(controls.locator('[data-testid^="editor-tool-"]'))
    ruler = get("editor-rotation")
    if touch:
        touch_drag(page, (*centre_of(preview), 40, 0))
    else:
        mouse_drag(page, ruler, 40, 0)
    assert float(ruler.input_value()) != 0, "Drag did not adjust the angle"
    activate(get("editor-tool-zoom"))
    expect(get("editor-zoom")).to_be_visible()

    activate(get("editor-fullscreen-toggle"))
    expect(get("editor-fullscreen-exit")).to_be_visible()
    expect(controls).to_be_hidden()
    settle(page)
    hit_test(get("editor-fullscreen-exit"))
    help_tip(editor.get_by_role("button", name="Help for Exit fullscreen", exact=True))
    assert preview.bounding_box()["width"] >= min(width, height) * 0.85
    assert painted_photo(preview), "Blank fullscreen canvas"
    activate(get("editor-fullscreen-exit"))
    expect(controls).to_be_visible()
    if (width, height) in ((320, 568), (390, 844), (768, 1024)):
        # Rotate a live editor with an active zoom ruler, then return to portrait.
        for w, h in ((height, width), (width, height)):
            insets = safe_area(w, h)
            page.set_viewport_size({"width": w, "height": h})
            settle(page)
            check_rails()
            hit_test(get("editor-zoom"))
            assert abs(preview.bounding_box()["width"] - preview.bounding_box()["height"]) < 2
    select("branding")
    if get("branding-add").is_visible():
        activate(get("branding-add"))
    activate(editor.get_by_role("tab", name="Layout", exact=True))
    settle(page)
    check_rails()
    hit_test(editor.get_by_role("tablist", name="Branding tools").locator("button"))
    snapshot("layout")
    if touch:
        slider = editor.locator("#watermark-scale")
        hit_test(slider)
        # A previous case may have changed the account's default branding.
        # Start at its current thumb and move away, never to the same value.
        before = float(slider.input_value())
        fraction = slider.evaluate("el => (el.valueAsNumber - el.min) / (el.max - el.min)")
        x, y = centre_of(slider)
        thumb = x + (fraction - 0.5) * (slider.bounding_box()["width"] - 22)
        dx = 36 if fraction < 0.5 else -36
        touch_drag(page, (thumb, y, dx, 0))
        after = float(slider.input_value())
        assert (after - before) * dx > 0, f"Brand size did not follow one drag ({before} → {after})"
        if controls.evaluate("el => el.scrollHeight - el.clientHeight > 40"):
            chosen = slider.input_value()
            touch_drag(page, (*centre_of(slider), 0, -68))
            assert controls.evaluate("el => el.scrollTop > 0"), "Panel did not scroll"
            assert slider.input_value() == chosen, "Scrolling changed brand size"
    reach = editor.get_by_role("button", name="Help for Reset style", exact=True)
    reach.scroll_into_view_if_needed()
    hit_test(reach)
    help_tip(reach)
    activate(editor.get_by_role("tab", name="Text", exact=True))
    activate(get("branding-remove"))
    select("finalize")
    check_rails()
    dimensions(get("editor-finalize-target"), side, side)
    activate(get("editor-finalize"))
    expect(get("editor-download")).to_be_visible(timeout=15000)
    snapshot("saved")
    activate(editor.get_by_role("button", name="Other versions", exact=True))
    for name in ("editor-download-original", "editor-download-raw", "editor-gallery-submit"):
        button = get(name)
        button.scroll_into_view_if_needed()
        hit_test(button)
    activate(get("editor-cancel"))
    expect(editor).to_be_hidden()
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--size", action="append", type=size)
    parser.add_argument("--photo", choices=(*PHOTOS, "both"), default="both")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--measure-only", action="store_true")
    parser.add_argument("--safe-area", action="store_true")
    options = parser.parse_args()
    if urlparse(BASE).hostname not in ("127.0.0.1", "::1", "localhost"):
        parser.error("Use a disposable local tests/e2e_server.py")
    if options.output:
        options.output.mkdir(parents=True, exist_ok=True)
    results, failures = [], []
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        state, photos = fixtures(browser, measure_only=options.measure_only)
        for width, height in options.size or (SAFE_SIZES if options.safe_area else SIZES):
            for photo, fixture in photos.items():
                if options.photo not in ("both", photo):
                    continue
                touch = width <= 1024 or not desktop(width, height)
                context = browser.new_context(
                    storage_state=state, viewport={"width": width, "height": height},
                    is_mobile=touch, has_touch=touch, locale="en-US",
                )
                page = context.new_page()
                page.set_default_timeout(10000)
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                try:
                    result = check_view(page, photo, fixture, touch, options)
                    assert not errors, errors
                    results.append(result)
                except Exception as exc:
                    case = f"{photo}-{width}x{height}"
                    failures.append(case)
                    if options.output:
                        page.screenshot(path=options.output / f"{case}-failure.png")
                    print(f"FAIL {case}: {exc}", flush=True)
                    traceback.print_exc(limit=2)
                finally:
                    context.close()
        browser.close()
    if options.output:
        (options.output / "results.json").write_text(json.dumps(results, indent=2), encoding="utf-8")
    print(f"{len(results)} passed. {len(failures)} failed.")
    if failures:
        raise SystemExit(", ".join(failures))


if __name__ == "__main__":
    main()
