# Help media pipeline (`/help`)

Everything behind the real-UI demo library on the public **Help & tutorials** page at `/help`.

| Path | What it is |
| --- | --- |
| `../../frontend/src/pages/HelpPage.jsx` | The tutorial hub (11 chapters, demo playlist, control reference, FAQ). |
| `../../frontend/src/pages/help/helpContent.js` | All written help copy: quick start, 105-control reference (10 groups), 26-question FAQ, chapter intros. |
| `../../frontend/src/pages/help/helpMedia.js` | Demo metadata: titles, steps, transcripts, poster/WebM/GIF names, fallback durations. |
| `../../frontend/src/pages/help/guideText.js` | Builds the plain-text written guide from the same content modules. |
| `../../frontend/public/help/` | Committed deliverables: 7 × WebM + GIF + JPG poster, `media-manifest.json`, `8image-help-guide.txt` (88,523 B). |
| `capture.py` | Re-runnable recorder + encoder (the script that produced the clips). |
| `contact_sheet.py` | QA helper: one contact sheet per clip so you can confirm each beat shows the right UI. |
| `screenshots.py` | Responsive / overflow / anchor smoke screenshots of `/help` (desktop, tablet, phone). |
| `verify_help.py` | Full `/help` acceptance check: HTTP/SEO/sitemap/media, playlist + real WebM/GIF playback, reference, FAQ, Community copy, SPA nav, signed-in, a11y, reduced motion, Firefox. |
| `export_guide.mjs` | Regenerates `frontend/public/help/8image-help-guide.txt` (only when the guide should change). |
| `capture_report.json` | Sizes / durations / bytes of the last capture, for handoffs and reviews. |

## Current clips (Community + recognition loop capture, 2026-12-31 06:14 UTC)

Captured on the **Community** build: signed-in nav **New photo / My photos / Community** + avatar
menu, `/history` → **My photos**, `/showcase` → **Community**, **Share with Community** /
**Update Community post** from Finalize, the three public downloads, and the optional
**“Using this photo?”** use-note prompt that opens after a Community download.

| Clip | Platform | Duration | WebM | GIF fallback | Poster |
| --- | --- | --- | --- | --- | --- |
| `enhance-desktop` | desktop | 18.2s | 0.78 MiB | 2.12 MiB | 66 KiB |
| `editor-desktop` | desktop | 36.0s | 1.09 MiB | 4.71 MiB | 64 KiB |
| `branding-logo-edge` | desktop | 28.1s | 0.89 MiB | 3.57 MiB | 66 KiB |
| `download-history` | desktop | 17.0s | 0.58 MiB | 1.88 MiB | 65 KiB |
| `gallery-desktop` | desktop | 30.6s | 0.89 MiB | 4.24 MiB | 60 KiB |
| `mobile-editor` | phone | 41.3s | 0.54 MiB | 3.29 MiB | 46 KiB |
| `submit-gallery` | desktop | 35.4s | 0.75 MiB | 4.04 MiB | 48 KiB |
| **Total** | | | **5.51 MiB** | **23.86 MiB** | **414 KiB** |

Total incl. posters: **29.78 MiB** (inside the 25–35 MiB target and the E2E <45 MiB budget).
Manifest: **14,485 bytes**. Every clip ships all three assets (7 WebM + 7 GIF + 7 poster = 21
media files, plus `media-manifest.json` and the 88,523-byte written guide). Full numbers, captions
and per-file names live in `frontend/public/help/media-manifest.json` (generated; do not
hand-edit) and `capture_report.json`.

### What each clip shows

- **`enhance-desktop`** — signed-in **New photo** (`/`) → upload `samples/valley-before.webp` →
  “Photo ready ✓” → **Enhance to 8K** → result → the two actions (**Edit & finalize**,
  **Compare**; no direct download) → Compare lightbox → Esc. Header shows New photo / My photos /
  Community + avatar menu.
- **`editor-desktop`** — **My photos** → **Edit & finalize** → **Size** (Instagram Post 1:1,
  1080 × 1080) → **Crop** (frame locked to the Size aspect) → **Adjust** (quick rows; drag Rotate
  and Zoom; four sliders) → **Brand** (Add branding → Show logo → Quick position bottom-left) →
  **Finalize** → **Finalize** → finalized actions including **Share with Community**.
- **`branding-logo-edge`** — **My photos** → Edit & finalize → **Brand** → Add branding → Show
  logo → clear text (logo-only) → Size (overlay width) 42% → 24% → Quick position bottom-left →
  drag visible ink to the exact image edge → Background box Black → drag again (box stays fully
  inside) → Finalize → finalized actions. Copy notes Original, Raw 8K and the Community post stay
  clean.
- **`download-history`** — **My photos** (single **Edit & finalize** action) → Edit & finalize →
  **Finalize** step → press **Finalize** → **Download final image** → Download complete → Keep
  editing → Finalize actions (Original, Raw 8K, Done) → Done.
- **`gallery-desktop`** — signed-out **Community** (`/showcase`, newest first) → cards show
  “Photo by …”, Copy credit and final edits → hover Before → viewer (no visitor Editing mode) →
  drag slider → Before / After / Both → Side by side → three downloads (**Original**, **Raw 8K**,
  **Final edit**) → click **Final edit** (download fires) → **“Using this photo?”** prompt opens
  above the viewer → pick **Personal use or wallpaper**, add a short note → **Send to
  photographer** → thank-you state → **Close** → **Next result** → Esc. 7 captions, including the
  optional-prompt line.
- **`mobile-editor`** — 390 × 844 touch: **My photos** → Edit & finalize → five bottom tabs
  (Size → Instagram Post 1080×1080, Crop, Adjust, Brand, Finalize) → collapse sheet → **Adjust**:
  locked red slider ignores a swipe; first tap shows the corner toast “Press one more time to
  unlock”; press again, drag Zoom (1 → 2.13×), release re-locks; Rotation unlocks the same way →
  16.9°; Tilt side-to-side +1° quick rows → fullscreen → Brand (Add branding, Show logo, Quick
  position, touch-drag to edge) → Finalize → **Share with Community** in the actions → Download
  final image → Download complete (Done / Keep editing / **Share with Community**).
- **`submit-gallery`** — **My photos** → Edit & finalize on an already-finalized result →
  Finalize step → **Share with Community** → consent, display name “Alex R.”, caption → submit
  → “An admin will review it before it appears in the Community.” Then owner update: Edit &
  finalize → Finalize → **Update Community post** → edit caption, tick consent → submit → “Your
  update is pending admin review — the post will be published again once approved.” → My photos.

All clips are **muted, no audio track**, never autoplay (`preload="none"` + a play button), loop,
`playsinline`, and have a poster. The page shows live captions from the manifest's `captions[]`
and the same text as a full static transcript in `helpMedia.js`.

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
.\\venv\\Scripts\\python.exe tools\\help_media\\export_guide.mjs   # only when the guide should change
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
  - `submit-gallery` reuses D (already finalized) for Share + Update Community post;
    `gallery-desktop` is signed out.
  Do not insert extra `prepare_result` calls or dry-run clips against a seed you intend to
  record on — start from a fresh data dir. (`--only` dry-runs against a long-lived server can
  be topped up by updating `users.token_balance` in that isolated E2E DB.)
- **Prepare step.** `prepare_result()` resets the branding profile, uploads
  `valley-before.webp` on New photo and waits for the result; it is not recorded. It expects a
  paid result (the result row shows Edit & finalize).
- **Video.** Chromium headless Playwright `record_video_dir`, desktop 1440×900; phone 390×844
  with `is_mobile=True, has_touch=True` and real CDP touch events (`touch_drag`,
  `touch_unlock_and_drag`) so the sliders see genuine touch pointers (`pointer: coarse`).
  Raw VP9 WebM is re-encoded with `libvpx-vp9` CRF 35 at 1280×800 (desktop; phone stays
  390×844), 24 fps, `-an` (no audio). The phone clip really is narrowed to 390 CSS px — no
  fake phone mockup.
- **Touch unlock helper.** `touch_unlock_and_drag()` taps a locked slider once (toast only),
  waits, taps again (armed), drags, and prints the `locked → armed → locked` states; the
  scene asserts the value changed only after the second press. The toast text captured is
  `Press one more time to unlock`.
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
- **Durations stay in sync.** The player, chapter chips and hero badges read `durationSec`
  from the manifest; the transcript footer states the recorded length. After the 2026-12-31
  re-record, `helpMedia.js` durations and `at` labels were synced from the manifest
  (enhance 0:18, editor 0:36, branding 0:28, download 0:17, gallery 0:31, mobile 0:41,
  submit 0:35), and the one approved gallery transcript line was added:
  `A download can open an optional “Using this photo?” prompt — pick a use type, add a note, or skip.`
  Per the lead's instruction the written guide was **not** regenerated for that one line
  (guide stays 88,523 B); the guide's `Credit and the “Using this photo?” use note` section
  already documents the prompt. If you later regenerate `export_guide.mjs`, expect ~1 extra
  line.
- **Poster moments.** See `poster_at` in `DEMO_SPECS`:
  - `enhance-desktop` 12.4s — result page with **Edit & finalize** + **Compare** and the
    before/after cards;
  - `editor-desktop` 35.8s — Finalize step, status Finalized, summary + final actions;
  - `branding-logo-edge` 24.6s — Finalize preview with the logo-only mark in its box at the
    corner + Finalized actions;
  - `download-history` 14.2s — Finalize step after Keep editing (Finalized, Download final
    image, Share with Community, Original, Raw 8K);
  - `gallery-desktop` 19.2s — Community viewer in Side-by-side mode: “Photo by …” title,
    Copy credit, Before / After panes and the three download buttons (just before the prompt);
  - `mobile-editor` 12.2s — Adjust on phone: locked red Zoom slider + “Locked — tap twice to
    adjust” hint, bottom tabs visible;
  - `submit-gallery` 12.4s — the **Share with Community** modal filled in (consent ticked,
    Alex R., caption) just before submitting.
  Re-run with `--only` after changing one.

### Re-recording after UI changes

1. Make sure the editor/UI changes are saved in the working tree and the frontend build is
   current **and stable** (other agents may be running E2E on the same `dist`; coordinate with
   the lead before rebuilding). `capture.py` runs `npm run build` by default; pass
   `--skip-build` to record against the existing `frontend/dist`.
2. Use a fresh data dir / server so the 4-token budget holds and My photos starts clean.
3. Re-record the affected clips (`--only …` or all), then run `contact_sheet.py` for every
   clip and look at the sheets to confirm the beats still match the UI (especially if copy,
   selectors, nav labels, tab order, the Finalize panel or the Community modals moved).
   Inspect posters too.
4. Update `frontend/src/pages/help/helpMedia.js` (`duration`, `at`, and any beat wording) — the
   manifest caption text must equal the transcript text 1:1 — and `helpMedia.js`'s steps. Regenerate
   `export_guide.mjs` only if the guide should pick up the change (in this round the lead asked
   to keep the guide at 88,523 B, so it was left as-is for the one added gallery caption line).
5. Start the built UI (or an isolated E2E server on :5573) and run `verify_help.py`; it checks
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
- `enhance-desktop` starts with a brief (~0.3 s) about:blank white frame on the cold first
  recording before the dark app paints; the caption and all actions start after that. No old
  labels appear in any clip (the stale "Add tokens" header is gone; header now reads New photo /
  My photos / Community + avatar menu).
- Clip durations are real-time recordings of the current UI: mock renders finish quickly, so
  the enhance clip shows the progress card only briefly; the share/update render is slow
  (5–15 s), so `submit-gallery` includes a real “Submitting…” wait before the success note.
  Help copy states the real 30–90 s / 1–3 min render range.
- Playwright video duration can differ slightly from wall time; captions are aligned using
  the measured drift and then inspected with `contact_sheet.py`. Captions are written as
  instructor lines (they often introduce the action that happens next).
- `media-manifest.json` is generated. Edit `capture.py` for caption/poster changes, and
  `helpMedia.js` for steps/transcript copy.
- Phase 3 clip durations total ~3:27 and media 29.78 MiB — inside the 25–35 MiB target and the
  E2E <45 MiB budget.
