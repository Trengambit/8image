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
| `enhance-desktop` | Choose the valley sample, check the selected photo, choose **Enhance to 8K** and follow progress in **My photos**. Open the photo and choose **Compare → Side by side**. |
| `editor-desktop` | Choose **Square** in **Crop**, check **Full resolution**, drag the photo, try all four **Adjust** tools, place a logo and choose **Finish → Save photo**. |
| `branding-logo-edge` | Enable the logo, clear **Text**, size and position the mark in **Layout**, drag it to the edge, try a background box in **Style** and preview the saved photo. |
| `download-history` | Choose **Download** directly on the new photo and return with **Done**. Open **Edit → Finish**, choose **Save photo**, hover over **?**, expand **Other versions** and download the saved copy. Choose **Keep editing**, then close with × to show the direct **Download** on the saved card. |
| `gallery-desktop` | Browse Community signed out, compare versions, hover over **?**, open **Other versions**, download the creator’s edit, and send an optional **Using this photo?** note. |
| `mobile-editor` | Pinch to zoom and drag to reframe. Tap the chevron to hide the tools, tap **Adjust** to reopen them and drag the **Rotate** ruler. Swipe with **Horizontal** selected and reposition with **Zoom**. Try fullscreen, place branding and choose **Save photo → Download**. |
| `submit-gallery` | In **My photos**, choose **Share with Community** on the photo. Confirm consent and submit. The form closes and progress appears on the page. After confirmation, use **Update Community post** on the photo to send a new caption for review. |

Each silent clip starts when the visitor presses play and loops inline. The player uses
`preload="none"` and a poster. It overlays captions from `media-manifest.json` on the
WebM. The transcript in `helpMedia.js` is also available with the GIF fallback.

The built-in capture server sets `E2E_FULL_RES_RESULT=1`. Its mock provider uses a 6144 × 8192
copy of the sample valley image for newly generated results. This exercises the full-size crop,
save and download paths. No provider is called. The normal browser test seed stays at 1200 × 1600.

## Requirements

- Install the project’s [development requirements](../../requirements-dev.txt) in a virtual
  environment. The PowerShell examples assume `.\venv\Scripts\python.exe`.
- Install Chromium for recording and Firefox for verification with
  `.\venv\Scripts\python.exe -m playwright install chromium firefox`.
- The recorder looks for Playwright’s ffmpeg with `libvpx-vp9`. Set `HELP_FFMPEG` to the
  executable path to override discovery. It reads durations from the ffmpeg banner and
  uses Pillow for GIFs and posters.
- Install Node.js for `export_guide.mjs`. The frontend build also needs `npm ci --prefix frontend`.

## Updating the text without new video

For Help copy, edit `helpContent.js`. For demo titles, steps or transcripts, edit
`helpMedia.js`. If the wording of a caption changes, use the same text in three places.

1. The `rec.beat(...)` line in `capture.py` for future recordings.
2. The corresponding `captions[].text` in `frontend/public/help/media-manifest.json` for live playback.
3. The `transcript[].text` entry in `helpMedia.js` for the written version.

Keep the times unchanged. Captions are separate from the video. Regenerate the guide
with `node tools/help_media/export_guide.mjs` from the repository root. Re-record a clip
if the action or a visible label in the video changes.

## Recording and verifying the clips

Run the commands below from the repository root. Choose a full run or one of the partial
runs. On a fresh seed, record `enhance-desktop` before `editor-desktop` and
`mobile-editor` before `submit-gallery` so each dependent clip has the right photo.

```powershell
# All 7 clips: builds frontend, starts an isolated E2E server on :5573,
# records, encodes WebM/GIF/posters and updates metadata and transcripts.
.\venv\Scripts\python.exe tools\help_media\capture.py --sync-transcripts

# Alternatively, record only the selected clips in order. Other entries are preserved.
.\venv\Scripts\python.exe tools\help_media\capture.py --only enhance-desktop,editor-desktop --sync-transcripts
.\venv\Scripts\python.exe tools\help_media\capture.py --only mobile-editor,submit-gallery --sync-transcripts

# Other options include listing IDs, skipping a current build and using a local E2E server.
.\venv\Scripts\python.exe tools\help_media\capture.py --list
.\venv\Scripts\python.exe tools\help_media\capture.py --only download-history --skip-build
.\venv\Scripts\python.exe tools\help_media\capture.py --base-url http://127.0.0.1:5573 --only gallery-desktop

# Review the clips and their steps in helpMedia.js, then refresh the written guide.
.\venv\Scripts\python.exe tools\help_media\contact_sheet.py
node tools/help_media/export_guide.mjs
# CI runs this check on the guide, timestamps, captions and media files.
node tools/help_media/export_guide.mjs --check
npm --prefix frontend run build

# Start the rebuilt app in a separate PowerShell terminal. The test server clears
# E2E_DATA_DIR at startup, so give it a dedicated disposable directory.
$env:E2E_PORT = "5573"
$env:E2E_DATA_DIR = Join-Path (Get-Location) "tools\.e2e-data-help"
.\venv\Scripts\python.exe tests\e2e_server.py

# In the first terminal, verify the built app on the same port.
.\venv\Scripts\python.exe tools\help_media\screenshots.py --base http://127.0.0.1:5573
.\venv\Scripts\python.exe tools\help_media\verify_help.py --base http://127.0.0.1:5573
```

Use `--sync-transcripts` to update only the duration and transcript fields in
`helpMedia.js` for successfully recorded clips. The recorder preserves other clips,
titles, descriptions and step lists. Check the step lists against the recording too.

For quick iterations, `--no-gif` skips GIF encoding. Run again without it before publishing.
Use `--raw-dir` to change the location of raw recordings and `e2e-server.log`
from `%TEMP%\8image-help-capture\raw`. Keep raw files out of version control.
The recorder stops its own server when finished unless you pass `--keep-server`.

### How recording works

- **Isolated backend.** The recorder starts `tests/e2e_server.py` on port 5573 using
  `%TEMP%\8image-help-capture\data` as disposable storage. Use `--port 5574` if 5573 is
  busy. `--base-url` connects to an existing local test server and skips the build. Set
  `E2E_FULL_RES_RESULT=1` before launching that server to match the recorded resolution.
- **Signed-in state.** The recorder signs in once as the seeded paid user and reuses the
  stored login in a fresh browser context for each signed-in clip.
- **Token budget.** The seeded account starts with five test tokens. One is reserved for
  a pending generation. A full capture uses the remaining four tokens.
  - `enhance-desktop` creates result **A**. `editor-desktop` reuses it.
  - `branding-logo-edge`, `download-history`, `mobile-editor` each get a fresh prepared
    result (B, C, D) just before recording (`PREPARE_BEFORE` in `capture.py`).
  - `submit-gallery` reuses the saved photo D for sharing and updating a Community post.
    `gallery-desktop` runs signed out.
  After a rehearsal, restart with fresh test data before recording the full sequence.
- **Prepare step.** `prepare_result()` resets the branding profile, uploads
  `valley-before.webp` on New photo and reads the generation ID from the accepted upload. It waits for the matching **My photos** card, its **Edit** button and a decoded thumbnail.
  The preparation happens before the recording starts.
- **Help and file choices.** `_show_download_options()` hovers over **Help for Download** and
  waits for the tooltip. It opens **Other versions**, shows **Original photo** and **Enhanced
  8K**, then closes the choices. Both the editor and Community scenes use these caption beats.
- **Video.** Playwright records Chromium at 1440 × 900 on desktop or 390 × 844 on
  mobile. The phone context uses `is_mobile=True, has_touch=True` and CDP touch events
  for `touch_drag` and `pinch_out`. The default encoder writes a silent VP9 WebM at
  24 fps and CRF 35, downscaling only the desktop video to 1280 × 800.
- **Crop dimensions.** The desktop and phone editor scenes call `choose_square()`. It reads
  the initial dimensions in **Full resolution** and checks that the 1:1 crop keeps the entire
  shorter side. The built-in recorder’s 6144 × 8192 image gives a 6144 × 6144 square.
  A standard test server’s 1200 × 1600 fixture gives a 1200 × 1200 square. Presets
  change only the aspect ratio.
- **Phone layout.** The editor chooses the layout that gives the photo more room. Look
  for **Crop**, **Adjust**, **Brand** and **Finish** on the left with close, fullscreen,
  help and reset on the right, or for a horizontal row of tabs along the bottom.
  The chevron beside the hint hides and shows the tools. Tapping the selected tab
  does the same. The recording uses the chevron, then reopens the tools with **Adjust**.
- **Editor gestures.** Each scene selects an Adjust tool before using its ruler or angle
  buttons. `drag_ruler()` drags from the centre by a relative distance and checks that the
  selected value changed. The phone scene also checks that a swipe changed **Horizontal**
  and that the two-finger gesture in **Crop** increased **Zoom** beyond 1×.
- **Community downloads.** `rec_gallery_desktop` waits for the file with
  `page.expect_download(...)`. In **Using this photo?** it selects **Personal use or
  wallpaper**, enters a note, chooses **Send to photographer** and closes the thank-you
  message. **No thanks** skips the note and leaves the viewer open.
- **Community submission.** On the newest **My photos** card, `history-share` opens
  **Share with Community** or **Update Community post**. The scene confirms consent,
  fills the optional fields and submits. The form closes while the progress bar
  appears on the page. The recorder checks the server response and **Community:
  pending review** on that photo. It waits up to 180 seconds for each request.
- **GIF fallback.** Desktop uses 6 fps, a width of 420 pixels and 48 colours. The phone
  clip uses 5 fps, a width of 220 pixels and 40 colours.
- **Posters.** Extracted from the encoded WebM at `poster_at` and saved as progressive
  JPEGs at 960 × 600 for desktop and 390 × 844 for phone.
- **Captions.** `build_captions()` aligns the wall-clock time of each `rec.beat()` with
  the video timeline and writes `start`, `end` and `text` to the manifest. The verifier
  checks the caption text against the transcript.
- **Durations.** The player, chapter chips and hero badges read `durationSec`
  from the manifest. Use `--sync-transcripts` to keep fallback durations and
  transcript times in `helpMedia.js` in sync with the manifest.
  Check the frame selected by each `poster_at` in `DEMO_SPECS`. If it lands mid-transition,
  adjust the timestamp and repeat that scene with `--only`.

### Re-recording after UI changes

1. Save your changes. The recorder builds the frontend by default. Use `--skip-build`
   only when `frontend/dist` already contains the UI you want to record.
2. Use a fresh data dir / server so the 4-token budget holds and My photos starts clean.
3. Re-record the affected clips (`--only …` or all), then run `contact_sheet.py` for every
   clip and look at the sheets to confirm the beats still match the UI (especially if copy,
   selectors, nav labels, tab order, the Finish panel or the Community modals moved).
   Inspect posters too.
4. Review the steps in `frontend/src/pages/help/helpMedia.js`. If you omitted
   `--sync-transcripts`, update the duration, caption text and timestamps manually.
   Regenerate the guide with `node tools/help_media/export_guide.mjs`, verify with
   `node tools/help_media/export_guide.mjs --check` and rebuild the frontend.
5. Serve the rebuilt app on an isolated E2E server and run `verify_help.py`. It checks
   the current flow copy (105 controls / 10 groups, 26 answers, Community/New photo/My photos
   wording), transcript↔manifest equality, all 7 clips, real playback, deep links, SPA meta,
   signed-in shell, 390 overflow and Firefox playback. Also run `screenshots.py`.
6. Check that Flask serves the rebuilt `/help` page directly and via in-app navigation.
   Confirm that the manifest, WebM videos, GIFs, posters and guide load under `/help/`.

### Known limits / notes

- New enhancements use the valley sample. The Community seed uses a different set of
  six photos. The bylines use sample display names such as “Photo by Museum facade”.
  The signed-out recording shows the public grid and viewer. **Your Community posts**
  appears for signed-in owners with published photos.
- The first recording can start with a brief blank frame before the app paints. Check the
  first caption and poster against the recording.
- These are recorded interactions with a mock backend. Their timing differs from real
  enhancements. The short progress card and the wait for submission are part of the recording.
- Playwright’s video duration can differ slightly from wall time. Check the adjusted
  timestamps against the action in each clip using `contact_sheet.py`.
- Aim for 25–35 MiB of media across the seven clips. The UI suite checks the 45 MiB budget.
