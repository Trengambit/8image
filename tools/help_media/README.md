# Help media pipeline (`/help`)

Everything behind the real-UI demo library on the public **Help & tutorials** page at `/help`.

| Path | What it is |
| --- | --- |
| `../../frontend/src/pages/HelpPage.jsx` | The tutorial hub (chapters, demo playlist, control reference, FAQ). |
| `../../frontend/src/pages/help/helpContent.js` | All written help copy (quick start, control reference, FAQ, chapter intros). |
| `../../frontend/src/pages/help/helpMedia.js` | Demo metadata: titles, steps, transcripts, poster/WebM/GIF names, fallback durations. |
| `../../frontend/src/pages/help/guideText.js` | Builds the plain-text written guide from the same content modules. |
| `../../frontend/public/help/` | Committed deliverables: 7 × WebM + GIF + JPG poster, `media-manifest.json`, `8image-help-guide.txt`. |
| `capture.py` | Re-runnable recorder + encoder (the script that produced the clips). |
| `contact_sheet.py` | QA helper: one contact sheet per clip so you can confirm each beat shows the right UI. |
| `screenshots.py` | Responsive / overflow / anchor smoke screenshots of `/help` (desktop, tablet, phone). |
| `verify_help.py` | Full `/help` acceptance check: HTTP/SEO/sitemap/media, playlist + real WebM/GIF playback, reference, FAQ, SPA nav, signed-in, a11y, reduced motion, Firefox. |
| `export_guide.mjs` | Regenerates `frontend/public/help/8image-help-guide.txt`. |
| `capture_report.json` | Sizes / durations / bytes of the last capture, for handoffs and reviews. |

## Current clips (last capture: 2026-12-30)

| Clip | Platform | Duration | WebM | GIF fallback | Poster |
| --- | --- | --- | --- | --- | --- |
| `enhance-desktop` | desktop | 16.8s | 0.69 MiB | 2.11 MiB | 82 KiB |
| `editor-desktop` | desktop | 28.1s | 1.31 MiB | 4.44 MiB | 76 KiB |
| `branding-logo-edge` | desktop | 22.0s | 0.74 MiB | 3.44 MiB | 78 KiB |
| `download-history` | desktop | 16.2s | 0.60 MiB | 1.62 MiB | 10 KiB |
| `gallery-desktop` | desktop | 21.5s | 0.92 MiB | 2.20 MiB | 40 KiB |
| `mobile-editor` | phone | 29.8s | 0.66 MiB | 3.21 MiB | 41 KiB |
| `submit-gallery` | desktop | 16.6s | 0.53 MiB | 2.27 MiB | 48 KiB |
| **Total** | | | **5.44 MiB** | **19.30 MiB** | **375 KiB** |

Total incl. posters: **25.10 MiB**. Full numbers, captions and per-file names live in
`frontend/public/help/media-manifest.json` (generated; do not hand-edit) and
`capture_report.json`.

### What each clip shows

- **`enhance-desktop`** — signed-in Enhance page → upload `samples/street-before.webp` →
  “Photo ready ✓” → **Enhance to 8K** → result → the four result actions → **Compare** lightbox
  → Esc.
- **`editor-desktop`** — History → **Editing mode** → Export size → Crop & ratio
  (Instagram Post 1:1) → Platform upload 1080×1080 → Adjust (rotation, zoom, lean via mouse
  drags) → Branding (Add branding, Show logo, Quick position bottom-left) → **Save**.
- **`branding-logo-edge`** — Branding → Add branding → Show logo → clear text (logo-only) →
  Size (overlay width) 42% → 24% → Quick position bottom-left → drag visible ink to the exact
  image edge → Background box Black → drag again (box stays fully inside).
- **`download-history`** — History → Download 8K → Download complete → Done → Download original
  → Download complete → Done → Editing mode → Download edited PNG → Download complete → Done.
- **`gallery-desktop`** — signed-out `/showcase` → hover Before → fullscreen viewer → drag
  before/after slider → Before / After / Both → Side by side → Next → Esc → Editing mode opens
  a fresh editor → close.
- **`mobile-editor`** — 390×844 touch: History → Editing mode → bottom tab **Crop** (preset +
  touch drag crop frame) → collapse sheet → **Adjust** → single swipe on Zoom is blocked →
  double-tap Rotation → “Drag to adjust now” → touch drag → re-locks at 17° → double-tap Zoom +
  drag → tap preview for fullscreen → tap again → **Brand** → Add branding → Show logo →
  Quick position → touch-drag branding to the edge → **Save**.
- **`submit-gallery`** — History → Submit to public gallery → consent + display name + caption
  → Submit → “An admin will review it” → pending review pill.

All clips are **muted, no audio track**, never autoplay (`preload="none"` + a play button),
loop, `playsinline`, and have a poster. The page shows live captions from the manifest's
`captions[]` and a full static transcript from `helpMedia.js`.

## Requirements

- Repo virtualenv: `.\\venv\\Scripts\\python.exe` with `playwright` (1.66.1), `Pillow`,
  `requests`. Playwright's Chromium is already installed locally.
- Bundled Playwright ffmpeg with **libvpx-vp9**:
  `C:\\Users\\<you>\\AppData\\Local\\ms-playwright\\ffmpeg-1013\\ffmpeg-win64.exe`
  (auto-discovered; override with `HELP_FFMPEG`). The minimal Playwright build has no ffprobe
  and no GIF encoder, so durations come from ffmpeg's banner, frames are extracted as PNG and
  Pillow writes the GIFs/posters.
- Node + `frontend/node_modules` for the build and `export_guide.mjs`.

## Regenerating

From the repo root:

```powershell
# All 7 clips: builds frontend, starts an isolated E2E server on :5573,
# records, encodes WebM/GIF/posters, rewrites media-manifest.json + capture_report.json.
.\\venv\\Scripts\\python.exe tools\\help_media\\capture.py

# Only some clips (other manifest entries are preserved):
.\\venv\\Scripts\\python.exe tools\\help_media\\capture.py --only mobile-editor,editor-desktop

# See the clip ids; skip the build if dist is already current; attach to a server you started:
.\\venv\\Scripts\\python.exe tools\\help_media\\capture.py --list
.\\venv\\Scripts\\python.exe tools\\help_media\\capture.py --only download-history --skip-build
.\\venv\\Scripts\\python.exe tools\\help_media\\capture.py --base-url http://127.0.0.1:5573 --only gallery-desktop

# QA after recording:
.\\venv\\Scripts\\python.exe tools\\help_media\\contact_sheet.py --id branding-logo-edge
.\\venv\\Scripts\\python.exe tools\\help_media\\export_guide.mjs
.\\venv\\Scripts\\python.exe tools\\help_media\\screenshots.py --base http://127.0.0.1:5573
.\\venv\\Scripts\\python.exe tools\\help_media\\verify_help.py --base http://127.0.0.1:5573
```

`--no-gif` skips the GIF fallback for a quick iteration; `--raw-dir` changes where the raw
Playwright WebM (and `e2e-server.log`) are kept (default `%TEMP%\\8image-help-capture\\raw` —
raw files are never committed). `--keep-server` leaves a self-started E2E server running for
debugging (normally it is stopped on exit; a fresh server is always started per run, which
also resets the seeded data).

### How recording works

- **Isolated backend only.** Without `--base-url`, `capture.py` starts `tests/e2e_server.py`
  with `E2E_PORT=5573` and a throwaway `E2E_DATA_DIR=%TEMP%\\8image-help-capture\\data` — the
  same mocked Kie/Stripe/email server the UI E2E suite uses. Nothing touches production or
  real providers. The sample `street-before.webp` is uploaded; the mock returns the clean
  `street-after` PNG. Never point it at a non-loopback URL (the script refuses).
- **Signed-in state.** Logs in as the seeded paid user `pwuser@example.com` once; every clip
  gets a fresh browser context with that `storage_state`. Clips that need a result prepare one
  **through the real UI** first (not recorded) so the History card has a real thumbnail.
  `branding-logo-edge`, `download-history`, `mobile-editor` and `submit-gallery` share one
  prepared result; `editor-desktop` gets its own.
- **Token budget.** A freshly seeded server gives `pwuser` 4 usable tokens. A full run spends
  3 (one for the enhance clip, one for the editor result, one for the shared result). If you
  re-run `--only` clips against the same long-lived `--base-url` server several times you can
  run out of tokens — let the default fresh server start, or point `--data-dir` at a fresh
  temp folder.
- **Video.** Chromium headless Playwright `record_video_dir`, desktop 1440×900; phone 390×844
  with `is_mobile=True, has_touch=True` and real CDP touch events (`touch_drag`/
  `double_tap_slider`) so the sliders see genuine touch pointers (`pointer: coarse`). Raw VP9
  WebM is re-encoded with `libvpx-vp9` CRF 35 at 1280×800 (desktop; phone stays 390×844), 24 fps,
  `-an` (no audio). The phone clip really is narrowed to 390 CSS px — no fake phone mockup.
- **GIF fallback.** 6 fps / 420 px wide / 48 colours for desktop; 5 fps / 220 px wide / 40
  colours for phone. Deliberately small: the WebM is the primary clip, the GIF is the fallback.
- **Posters.** Extracted from the encoded WebM at the clip's `poster_at` and saved as
  progressive JPEG (960×600 desktop, native 390×844 phone).
- **Captions.** Each scene calls `rec.beat("…")`; `build_captions()` aligns wall-clock beats to
  the video timeline and writes `captions[]` (`start`, `end`, `text`) into the manifest. The
  page overlays the caption while the video plays. Mirror any wording change in
  `helpMedia.js`'s `transcript` (timings there are approximate `m:ss` labels).
- **Poster moments.** See `poster_at` in `DEMO_SPECS` (e.g. `download-history` 12.7s = the
  editor's Download complete screen; `mobile-editor` 10.6s = Adjust with the locked-slider
  hint; `gallery-desktop` 9.0s = slider comparison). Re-run with `--only` after changing one.
- **Durations stay in sync.** `helpMedia.js` carries static fallback durations and
  approximate transcript `m:ss` labels (all inside the real clip length). The player, the
  chapter chips and the hero badges read the manifest's `durationSec` when it is available,
  so a re-record updates the visible lengths automatically; the transcript footer states the
  recorded length. If a re-record changes the flow, update the fallback `duration`, `steps`
  and `transcript` in `helpMedia.js` (and `export_guide.mjs`).

### Re-recording after UI changes

1. Make sure the editor/UI changes are saved in the working tree. `capture.py` runs
   `npm run build` by default; pass `--skip-build` only if `frontend/dist` is already current.
2. Re-record the affected clips (`--only …` or all), then run `contact_sheet.py` and look at
   the sheets to confirm the beats still match the UI (especially if copy or selectors moved).
3. If the flow/timing changed, update `frontend/src/pages/help/helpMedia.js` (`duration`,
   `steps`, `transcript`) and re-run `node tools/help_media/export_guide.mjs` so the written
   guide matches.
4. Start the built UI (or an isolated E2E server) and run `screenshots.py`; check there are no
   console errors (missing media shows up as 404s) and no horizontal overflow at 390/768/1440.
5. For a final built-SPA check: `npm run build` in `frontend/`, then serve with
   `E2E_PORT=5573 E2E_DATA_DIR=<temp> .\\venv\\Scripts\\python.exe tests\\e2e_server.py` and
   confirm `/help` direct load, SPA nav, `/help/media-manifest.json`, `/help/*.webm|gif|jpg`
   and `/help/8image-help-guide.txt` all return 200 from Flask (prefix `/help` is in
   `KNOWN_ROUTES`/`PUBLIC_INDEX_PATHS`/`ROUTE_META`, and `/help` is in `sitemap.xml`).

### Known limits / notes

- The demo backend returns the same clean `street-after` sample for every generated result, so
  all clips use the city-street photo consistently. Real users' photos are never involved.
- Clip durations are real-time recordings of the current UI: mock renders finish quickly, so
  the enhance clip shows the progress card only briefly. Help copy states the real 30–90 s /
  1–3 min range.
- Playwright video duration is slightly longer than wall time on some clips; captions are
  aligned using the measured drift and then inspected with `contact_sheet.py`. Captions are
  written as instructor lines (they often introduce the action that happens next).
- `media-manifest.json` is generated. Edit `capture.py` for caption/poster changes, and
  `helpMedia.js` for steps/transcript copy.
