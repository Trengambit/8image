# Help media pipeline (`/help`)

Everything behind the real-UI demo library on the public **Help & tutorials** page at `/help`.

| Path | What it is |
| --- | --- |
| `../../frontend/src/pages/HelpPage.jsx` | The tutorial hub (11 chapters, demo playlist, control reference, FAQ). |
| `../../frontend/src/pages/help/helpContent.js` | All written help copy: quick start, 105-control reference (10 groups), 26-question FAQ, chapter intros. |
| `../../frontend/src/pages/help/helpMedia.js` | Demo metadata: titles, steps, transcripts, poster/WebM/GIF names, fallback durations. |
| `../../frontend/src/pages/help/guideText.js` | Builds the plain-text written guide from the same content modules. |
| `../../frontend/public/help/` | Committed deliverables: 7 × WebM + GIF + JPG poster, `media-manifest.json`, `8image-help-guide.txt`. |
| `capture.py` | Re-runnable recorder + encoder (the script that produced the clips). |
| `contact_sheet.py` | QA helper: one contact sheet per clip so you can confirm each beat shows the right UI. |
| `screenshots.py` | Responsive / overflow / anchor smoke screenshots of `/help` (desktop, tablet, phone). |
| `verify_help.py` | Full `/help` acceptance check: HTTP/SEO/sitemap/media, playlist + real WebM/GIF playback, reference, FAQ, Community copy, SPA nav, signed-in, a11y, reduced motion, Firefox. |
| `export_guide.mjs` | Regenerates `frontend/public/help/8image-help-guide.txt` (only when the guide should change). |
| `capture_report.json` | Sizes / durations / bytes of the last capture, for handoffs and reviews. |

## What each clip shows

The [media manifest](../../frontend/public/help/media-manifest.json) lists the current
durations, byte counts, captions and filenames. Each clip ships with a WebM, GIF and JPEG
poster. See [the capture report](capture_report.json) for the latest run.

| Clip | Interaction |
| --- | --- |
| `enhance-desktop` | Upload the valley sample, choose **Enhance to 8K**, and open **Compare** beside **Edit & download**. |
| `editor-desktop` | Choose **Square** in **Crop**, check **Full resolution**, drag the photo, try all four **Adjust** tools, place a logo and choose **Finish → Save photo**. |
| `branding-logo-edge` | Enable the logo, clear **Text**, size and position the mark in **Layout**, drag it to the edge, try a background box in **Style** and preview the saved photo. |
| `download-history` | Start in **My photos**, skip to **Finish**, choose **Save photo**, hover over **?**, expand **Other versions** and download the saved copy. Choose **Keep editing**, then close with × to show the direct **Download** on the saved card. |
| `gallery-desktop` | Browse Community signed out, compare versions, hover over **?**, open **Other versions**, download the creator’s edit, and send an optional **Using this photo?** note. |
| `mobile-editor` | Pinch to zoom and drag to reframe. Collapse the controls, drag the **Rotate** ruler, swipe the photo with **Horizontal** selected and reposition it with **Zoom**. Try fullscreen, place branding and choose **Save photo → Download**. |
| `submit-gallery` | On a saved photo, choose **Edit → Finish → Share with Community**. Confirm consent, submit, then use **Update Community post** to send a new caption for review. |

All clips are **muted, no audio track**, never autoplay (`preload="none"` + a play button), loop,
`playsinline`, and have a poster. The page shows live captions from the manifest's `captions[]`
and the same text as a full static transcript in `helpMedia.js`.

The built-in capture server sets `E2E_FULL_RES_RESULT=1`. Its mock provider uses a 6144 × 8192
copy of the sample valley image for newly generated results. This exercises the full-size crop,
save and download paths. No provider is called. The normal browser test seed stays at 1200 × 1600.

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

# After syncing helpMedia.js to the recorded captions and times:
.\venv\Scripts\python.exe tools\help_media\contact_sheet.py --id branding-logo-edge
node tools/help_media/export_guide.mjs
npm --prefix frontend run build

# With a fresh E2E server on port 5573 serving the rebuilt frontend:
.\venv\Scripts\python.exe tools\help_media\screenshots.py --base http://127.0.0.1:5573
.\venv\Scripts\python.exe tools\help_media\verify_help.py --base http://127.0.0.1:5573
```

`--no-gif` skips the GIF fallback for a quick iteration; `--raw-dir` changes where the raw
Playwright WebM (and `e2e-server.log`) are kept (default `%TEMP%\\8image-help-capture\\raw` —
raw files are never committed). `--keep-server` leaves a self-started E2E server running for
debugging (normally it is stopped on exit; a fresh server is always started per run, which
also resets the seeded data).

### How recording works

- **Isolated backend only.** Without `--base-url`, `capture.py` starts `tests/e2e_server.py`
  with `E2E_PORT=5573` and a throwaway `E2E_DATA_DIR` (default
  `%TEMP%\\8image-help-capture\\data`) — the same mocked Kie/Stripe/email server the UI E2E
  suite uses. Nothing touches production or real providers. The sample
  `samples/valley-before.webp` is uploaded; the E2E mock returns the clean valley result
  (`valley-after`, 1200 × 1600) for UI-generated results. Never point it at a non-loopback
  URL (the script refuses). If another E2E run owns `:5573`, pick `--port 5574` (avoid :5566
  and the UI teammate's port).
- **Signed-in state.** Logs in as the seeded paid user `pwuser@example.com` once; every clip
  gets a fresh browser context with that `storage_state`.
- **Token budget (important).** A freshly seeded server gives `pwuser` **4 usable paid
  renders** (5 admin-granted test tokens minus the one the seed's pending generation spends;
  after that enhancements silently switch to free-trial mode and are read-only). A full run
  uses exactly 4:
  - `enhance-desktop` creates result **A**; `editor-desktop` reuses the newest card (A).
  - `branding-logo-edge`, `download-history`, `mobile-editor` each get a fresh prepared
    result (B, C, D) just before recording (`PREPARE_BEFORE` in `capture.py`).
  - `submit-gallery` reuses the saved photo D for sharing and updating a Community post.
    `gallery-desktop` runs signed out.
  Do not insert extra `prepare_result` calls or dry-run clips against a seed you intend to
  record on — start from a fresh data dir. (`--only` dry-runs against a long-lived server can
  be topped up by updating `users.token_balance` in that isolated E2E DB.)
- **Prepare step.** `prepare_result()` resets the branding profile, uploads
  `valley-before.webp` on New photo and waits for **Edit & download** on the paid result.
  The preparation happens before the recording starts.
- **Help and file choices.** `_show_download_options()` hovers over **Help for Download** and
  waits for the tooltip. It opens **Other versions**, shows **Original photo** and **Enhanced
  8K**, then closes the choices. Both the editor and Community scenes use these caption beats.
- **Video.** Chromium headless Playwright `record_video_dir`, desktop 1440×900; phone 390×844
  with `is_mobile=True, has_touch=True` and CDP touch events (`touch_drag` and
  `pinch_out`) so the editor receives one or two touch pointers.
  Raw VP9 WebM is re-encoded with `libvpx-vp9` CRF 35 at 1280×800 (desktop; phone stays
  390×844), 24 fps, `-an` (no audio). The phone clip really is narrowed to 390 CSS px — no
  fake phone mockup.
- **Crop dimensions.** The desktop and phone editor scenes call `choose_square()`. It reads
  the initial dimensions in **Full resolution** and checks that the 1:1 crop keeps the entire
  shorter side. The mock 1200 × 1600 photo gives a 1200 × 1200 square. The same check works
  with other master dimensions. Presets change only the aspect ratio.
- **Editor gestures.** Each scene selects an Adjust tool before using its ruler or angle
  buttons. `drag_ruler()` drags from the centre by a relative distance and checks that the
  selected value changed. The phone scene also checks that a swipe changed **Horizontal**
  and that the two-finger gesture in **Crop** increased **Zoom** beyond 1×.
- **Community download prompt.** In `rec_gallery_desktop` a viewer download is clicked inside
  `page.expect_download(...)` (the download itself is accepted by the context). The optional
  prompt is a dialog labelled **“Using this photo?”** (`z-[110]`, above the viewer):
  `community-use-type-personal` → `community-use-note` → `community-use-submit` →
  `community-use-success` → `community-use-close`. `community-use-skip` (“No thanks”) and
  `community-use-close` also close it; the viewer stays open underneath and Next/Esc resume.
  The scene selects **Personal use or wallpaper**, types a short note, sends it, shows the
  thank-you state and closes the prompt.
- **Share / update modal.** Both are `Modal`s with `role="dialog"` named by their title:
  `get_by_role("dialog", name="Share with Community")` and `name="Update Community post"`
  (the editor is a separate dialog named “Edit and crop image”). Testids stay
  `showcase-consent`, `showcase-display-name`, `showcase-caption`, `showcase-submit`; the
  editor action stays `editor-gallery-submit` (“Share with Community” / “Update Community
  post”). The share render is slow (5–15 s: final-edit preview + moderation copy), so the
  scene waits up to 45 s for the success note; the modal auto-closes 2.2 s later (“Closing…”),
  which is why the scene pauses on the success state before waiting for detach.
- **GIF fallback.** 6 fps / 420 px wide / 48 colours for desktop; 5 fps / 220 px wide / 40
  colours for phone. Deliberately small: the WebM is the primary clip, the GIF is the fallback.
- **Posters.** Extracted from the encoded WebM at the clip's `poster_at` and saved as
  progressive JPEG (960×600 desktop, native 390×844 phone).
- **Captions.** Each scene calls `rec.beat("…")`; `build_captions()` aligns wall-clock beats to
  the video timeline and writes `captions[]` (`start`, `end`, `text`) into the manifest. The
  page overlays the caption while the video plays. `helpMedia.js`'s transcript lines carry the
  **same text** as the manifest captions (checked 1:1 after recording); the scene text lives
  beside the `rec.beat(...)` calls so the two can be diffed programmatically.
- **Durations.** The player, chapter chips and hero badges read `durationSec`
  from the manifest. After recording, sync the fallback durations and each transcript’s
  `at` labels in `helpMedia.js` with that manifest.
- **Posters.** Check the frame selected by each `poster_at` in `DEMO_SPECS`. If a frame
  lands mid-transition, adjust the timestamp and repeat that scene with `--only`.

### Re-recording after UI changes

1. Save your changes. The recorder builds the frontend by default. Use `--skip-build`
   only when `frontend/dist` already contains the UI you want to record.
2. Use a fresh data dir / server so the 4-token budget holds and My photos starts clean.
3. Re-record the affected clips (`--only …` or all), then run `contact_sheet.py` for every
   clip and look at the sheets to confirm the beats still match the UI (especially if copy,
   selectors, nav labels, tab order, the Finish panel or the Community modals moved).
   Inspect posters too.
4. Update `frontend/src/pages/help/helpMedia.js`. Match every caption and timestamp in the
   manifest, then update the steps and duration. Regenerate the guide with
   `node tools/help_media/export_guide.mjs` and rebuild so the app serves the new assets.
5. Serve the rebuilt app on an isolated E2E server and run `verify_help.py`. It checks
   the current flow copy (105 controls / 10 groups, 26 answers, Community/New photo/My photos
   wording), transcript↔manifest equality, all 7 clips, real playback, deep links, SPA meta,
   signed-in shell, 390 overflow and Firefox playback. Also run `screenshots.py`.
6. For a final built-SPA check: `npm run build` in `frontend/`, then serve with
   `E2E_PORT=5573 E2E_DATA_DIR=<temp> .\\venv\\Scripts\\python.exe tests\\e2e_server.py` and
   confirm `/help` direct load, SPA nav, `/help/media-manifest.json`, `/help/*.webm|gif|jpg`
   and `/help/8image-help-guide.txt` all return 200 from Flask (prefix `/help` is in
   `KNOWN_ROUTES`/`PUBLIC_INDEX_PATHS`/`ROUTE_META`, and `/help` is in `sitemap.xml`).

### Known limits / notes

- The E2E mock returns the valley sample (`valley-after`, 1200 × 1600) for every
  UI-generated result, so all clips use the valley photo consistently. Community seed entries
  keep their six title photos (newest-published first: Museum facade, Sport sedan, Portrait,
  Garden overlook, Misty valley, Golden Buddha). The new byline reads “Photo by {display_name}”,
  so the seeded titles show as “Photo by Museum facade” etc. in the gallery clip — that is the
  seeded E2E data, not a mockup. Signed-in owners with **published** posts also see “Your
  Community posts” on `/showcase`; the seeded `pwuser` only has pending posts, so the
  signed-out gallery clip shows the public grid/viewer without that panel.
- The first recording can start with a brief blank frame before the app paints. Check the
  first caption and poster against the recording.
- Clip durations are real-time recordings of the current UI: mock renders finish quickly, so
  the enhance clip shows the progress card only briefly; the share/update render is slow
  (5–15 s), so `submit-gallery` includes a real “Submitting…” wait before the success note.
  Help copy states the real 30–90 s / 1–3 min render range.
- Playwright video duration can differ slightly from wall time; captions are aligned using
  the measured drift and then inspected with `contact_sheet.py`. Captions are written as
  instructor lines (they often introduce the action that happens next).
- `media-manifest.json` is generated. Edit `capture.py` for caption/poster changes, and
  `helpMedia.js` for steps/transcript copy.
- Aim for 25–35 MiB of media across the seven clips. The UI suite checks the 45 MiB budget.
