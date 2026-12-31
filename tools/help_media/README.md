# Help media pipeline (`/help`)

Everything behind the real-UI demo library on the public **Help & tutorials** page at `/help`.

| Path | What it is |
| --- | --- |
| `../../frontend/src/pages/HelpPage.jsx` | The tutorial hub (11 chapters, demo playlist, control reference, FAQ). |
| `../../frontend/src/pages/help/helpContent.js` | All written help copy: quick start, 98-control reference (10 groups), 23-question FAQ, chapter intros. |
| `../../frontend/src/pages/help/helpMedia.js` | Demo metadata: titles, steps, transcripts, poster/WebM/GIF names, fallback durations. |
| `../../frontend/src/pages/help/guideText.js` | Builds the plain-text written guide from the same content modules. |
| `../../frontend/public/help/` | Committed deliverables: 7 × WebM + GIF + JPG poster, `media-manifest.json`, `8image-help-guide.txt`. |
| `capture.py` | Re-runnable recorder + encoder (the script that produced the clips). |
| `contact_sheet.py` | QA helper: one contact sheet per clip so you can confirm each beat shows the right UI. |
| `screenshots.py` | Responsive / overflow / anchor smoke screenshots of `/help` (desktop, tablet, phone). |
| `verify_help.py` | Full `/help` acceptance check: HTTP/SEO/sitemap/media, playlist + real WebM/GIF playback, reference, FAQ, SPA nav, signed-in, a11y, reduced motion, Firefox. |
| `export_guide.mjs` | Regenerates `frontend/public/help/8image-help-guide.txt`. |
| `capture_report.json` | Sizes / durations / bytes of the last capture, for handoffs and reviews. |

## Current clips (Phase 2 capture, 2026-12-30 20:18 UTC)

Captured against the five-step editor (Size → Crop → Adjust → Brand → Finalize),
the two-action paid result (`Edit & finalize` + `Compare`), the Finalize gate and the
view-and-download public gallery.

> **Account hub note (2026-12-31):** these clips pre-date the merge of the separate billing page
> into the Account hub. Their recorded header still shows the former top-level **Add tokens** nav
> item, while the written help copy, control reference, FAQ and guide now describe **Account**
> with **Profile & security**, **Tokens & billing**, **Help** and **Sign out**. Re-record the
> affected clips with `capture.py` when the on-screen header needs to match the current UI; the
> media assets are not hand-edited.

| Clip | Platform | Duration | WebM | GIF fallback | Poster |
| --- | --- | --- | --- | --- | --- |
| `enhance-desktop` | desktop | 14.2s | 0.72 MiB | 1.80 MiB | 48 KiB |
| `editor-desktop` | desktop | 35.5s | 1.05 MiB | 4.52 MiB | 64 KiB |
| `branding-logo-edge` | desktop | 27.2s | 0.88 MiB | 3.38 MiB | 65 KiB |
| `download-history` | desktop | 18.2s | 0.60 MiB | 1.99 MiB | 65 KiB |
| `gallery-desktop` | desktop | 26.4s | 0.75 MiB | 3.78 MiB | 60 KiB |
| `mobile-editor` | phone | 44.5s | 0.57 MiB | 3.91 MiB | 45 KiB |
| `submit-gallery` | desktop | 36.8s | 0.78 MiB | 3.99 MiB | 48 KiB |
| **Total** | | | **5.34 MiB** | **23.36 MiB** | **395 KiB** |

Total incl. posters: **29.09 MiB**. Manifest: 14,238 bytes. Every clip ships all three
assets (7 WebM + 7 GIF + 7 poster = 21 media files, plus `media-manifest.json` and the
79,548-byte written guide). Full numbers, captions and per-file names live in
`frontend/public/help/media-manifest.json` (generated; do not hand-edit) and
`capture_report.json`.

### What each clip shows

- **`enhance-desktop`** — signed-in Enhance → upload `samples/valley-before.webp` →
  “Photo ready ✓” → **Enhance to 8K** → result → the two actions (**Edit & finalize**,
  **Compare**; no direct download) → Compare lightbox → Esc.
- **`editor-desktop`** — History → **Edit & finalize** → **Size** (Instagram Post 1:1,
  1080 × 1080) → **Crop** (frame locked to the Size aspect, drag) → **Adjust** (quick rows
  for tilt/rotate/tilt-side-to-side; drag Rotate and Zoom; four sliders) → **Brand**
  (Add branding → Show logo → Quick position bottom-left) → **Finalize** (final preview +
  summary) → **Finalize** → Finalized actions (Download final image, Add to public gallery,
  Original, Raw 8K).
- **`branding-logo-edge`** — History → Edit & finalize → **Brand** → Add branding → Show
  logo → clear text (logo-only) → Size (overlay width) 42% → 24% → Quick position
  bottom-left → drag visible ink to the exact image edge → Background box Black → drag
  again (box stays fully inside) → Finalize → Finalized actions.
- **`download-history`** — History (single **Edit & finalize** action) → Edit & finalize →
  **Finalize** step → press **Finalize** → **Download final image** → Download complete →
  Keep editing → Finalize actions (Original, Raw 8K, Done) → Done.
- **`gallery-desktop`** — signed-out `/showcase`, newest first → hover Before → fullscreen
  viewer → drag slider → Before / After / Both → Side by side → three downloads
  (**Original**, **Raw 8K**, **Final edit**) → Next → Esc. No visitor Editing mode.
- **`mobile-editor`** — 390 × 844 touch: History → Edit & finalize → five bottom tabs
  (Size → pick Instagram Post 1080×1080, Crop, Adjust, Brand, Finalize) → collapse sheet →
  **Adjust**: locked red slider ignores a swipe; first tap shows the corner toast
  “Press one more time to unlock”; press again, drag Zoom (1 → 2.13×), release re-locks;
  Rotation unlocks the same way → 16.9°; Tilt side-to-side +1° quick rows → tap preview for
  fullscreen → tap to exit → Brand (Add branding, Show logo, Quick position, touch-drag to
  edge) → Finalize → Finalize → Download final image → Download complete.
- **`submit-gallery`** — History → Edit & finalize on an already-finalized result →
  Finalize step → **Add to public gallery** → consent, display name “Alex R.”, caption →
  submit → “An admin will review it”. Then owner update: History → Edit & finalize →
  Finalize → **Update public gallery** → edit caption, tick consent → submit → pending
  review (“pending admin review”) message.

All clips are **muted, no audio track**, never autoplay (`preload="none"` + a play button),
loop, `playsinline`, and have a poster. The page shows live captions from the manifest's
`captions[]` and the same text as a full static transcript in `helpMedia.js`.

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
  with `E2E_PORT=5573` and a throwaway `E2E_DATA_DIR` (default
  `%TEMP%\\8image-help-capture\\data`) — the same mocked Kie/Stripe/email server the UI E2E
  suite uses. Nothing touches production or real providers. The sample
  `samples/valley-before.webp` is uploaded; the E2E mock now returns the clean valley result
  (`valley-after`, 1200 × 1600) for UI-generated results. Never point it at a non-loopback
  URL (the script refuses). If another E2E run owns `:5573`, pick `--port 5574`.
- **Signed-in state.** Logs in as the seeded paid user `pwuser@example.com` once; every clip
  gets a fresh browser context with that `storage_state`.
- **Token budget (important).** A freshly seeded server gives `pwuser` **4 usable paid
  renders** (5 admin-granted test tokens minus the one the seed's pending generation spends;
  after that enhancements silently switch to free-trial mode and are read-only). A full run
  uses exactly 4:
  - `enhance-desktop` creates result **A**; `editor-desktop` reuses the newest card (A).
  - `branding-logo-edge`, `download-history`, `mobile-editor` each get a fresh prepared
    result (B, C, D) just before recording (`PREPARE_BEFORE` in `capture.py`).
  - `submit-gallery` reuses D (already finalized) for Add + Update public gallery;
    `gallery-desktop` is signed out.
  Do not insert extra `prepare_result` calls or dry-run clips against a seed you intend to
  record on — start from a fresh data dir. (`--only` dry-runs against a long-lived server can
  be topped up by updating `users.token_balance` in that isolated E2E DB.)
- **Prepare step.** `prepare_result()` resets the branding profile, uploads
  `valley-before.webp` on Enhance and waits for the result; it is not recorded. It expects a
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
- **GIF fallback.** 6 fps / 420 px wide / 48 colours for desktop; 5 fps / 220 px wide / 40
  colours for phone. Deliberately small: the WebM is the primary clip, the GIF is the fallback.
- **Posters.** Extracted from the encoded WebM at the clip's `poster_at` and saved as
  progressive JPEG (960×600 desktop, native 390×844 phone).
- **Captions.** Each scene calls `rec.beat("…")`; `build_captions()` aligns wall-clock beats to
  the video timeline and writes `captions[]` (`start`, `end`, `text`) into the manifest. The
  page overlays the caption while the video plays. `helpMedia.js`'s transcript lines carry the
  **same text** as the manifest captions; sync their `at` labels + fallback `duration` from the
  manifest after a re-record (see next bullet).
- **Durations stay in sync.** The player, chapter chips and hero badges read `durationSec`
  from the manifest; the transcript footer states the recorded length. `helpMedia.js` keeps
  static fallback durations and approximate `m:ss` labels inside the clip. After a re-record,
  update `duration` + transcript `at` from the manifest (the 2026-12-30 run did this with a
  one-off sync script that also asserted transcript text == manifest caption text, 1:1).
- **Poster moments.** See `poster_at` in `DEMO_SPECS`:
  - `enhance-desktop` 12.4s — result page with **Edit & finalize** + **Compare** and the
    before/after cards;
  - `editor-desktop` 35.8s — Finalize step, status Finalized, summary + final actions;
  - `branding-logo-edge` 24.6s — Finalize preview with the logo-only mark in its box at the
    corner + Finalized actions;
  - `download-history` 14.2s — Finalize step after Keep editing (Finalized, Download final
    image, Add to public gallery, Original, Raw 8K);
  - `gallery-desktop` 16.4s — viewer in Both/slider mode showing the final edit, Before /
    After / Both, and the three download buttons;
  - `mobile-editor` 12.2s — Adjust on phone: locked red Zoom slider + “Locked — tap twice to
    adjust” hint, bottom tabs visible;
  - `submit-gallery` 12.4s — the submission modal filled in (consent ticked, Alex R.,
    caption) just before submitting.
  Re-run with `--only` after changing one.

### Re-recording after UI changes

1. Make sure the editor/UI changes are saved in the working tree. `capture.py` runs
   `npm run build` by default; pass `--skip-build` only if `frontend/dist` is already current.
2. Use a fresh data dir / server so the 4-token budget holds and History starts clean.
3. Re-record the affected clips (`--only …` or all), then run `contact_sheet.py` for every
   clip and look at the sheets to confirm the beats still match the UI (especially if copy,
   selectors, tab order or the Finalize panel moved). Inspect posters too.
4. If the flow/timing changed, update `frontend/src/pages/help/helpMedia.js` (`duration`,
   `steps`, `transcript`) — captions must match `rec.beat(...)` text — and re-run
   `node tools/help_media/export_guide.mjs` so the written guide matches.
5. Start the built UI (or an isolated E2E server on :5573) and run `verify_help.py`; it checks
   the current flow copy and Account hub copy, the reference count (98 controls / 10 groups),
   23 FAQ answers, transcript↔manifest equality, all 7 clips, real playback, deep links, SPA meta,
   signed-in, 390 overflow and Firefox playback. Also run `screenshots.py`.
6. For a final built-SPA check: `npm run build` in `frontend/`, then serve with
   `E2E_PORT=5573 E2E_DATA_DIR=<temp> .\\venv\\Scripts\\python.exe tests\\e2e_server.py` and
   confirm `/help` direct load, SPA nav, `/help/media-manifest.json`, `/help/*.webm|gif|jpg`
   and `/help/8image-help-guide.txt` all return 200 from Flask (prefix `/help` is in
   `KNOWN_ROUTES`/`PUBLIC_INDEX_PATHS`/`ROUTE_META`, and `/help` is in `sitemap.xml`).

### Known limits / notes

- The E2E mock returns the valley sample (`valley-after`, 1200 × 1600) for every
  UI-generated result, so all Phase 2 clips use the valley photo consistently (the gallery
  seed still shows its six title photos: Museum facade, Sport sedan, Portrait, Garden
  overlook, Misty valley, Golden Buddha — newest-published first). Real users' photos are
  never involved.
- Clip durations are real-time recordings of the current UI: mock renders finish quickly, so
  the enhance clip shows the progress card only briefly. Help copy states the real 30–90 s /
  1–3 min range.
- Playwright video duration can differ slightly from wall time; captions are aligned using
  the measured drift and then inspected with `contact_sheet.py`. Captions are written as
  instructor lines (they often introduce the action that happens next).
- `media-manifest.json` is generated. Edit `capture.py` for caption/poster changes, and
  `helpMedia.js` for steps/transcript copy.
- Phase 2 clip durations are longer than Phase 1 (editor 35.5s, mobile 44.5s, submit 36.8s)
  because they show the whole five-step flow, the touch lock and the owner update; total
  media is 29.1 MiB (inside the 25–35 MiB target and the E2E <45 MiB budget).
