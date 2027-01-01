# Contributing to 8image

Thanks for taking a look at 8image! It's an open-source, self-hosted SaaS for
turning everyday phone photos into DSLR-quality 8K PNGs. Bug reports, docs
fixes, UI polish and well-scoped features are welcome.

## Ground rules

- **License:** 8image is released under the [GNU AGPL-3.0](LICENSE). By
  contributing you agree that your contribution is licensed under the same
  terms. If you run a modified version as a network service, the AGPL requires
  you to publish the corresponding source.
- **Code of Conduct:** Participation in this project — issues, pull requests,
  reviews, and other project spaces — is governed by the
  [Code of Conduct](CODE_OF_CONDUCT.md). Report unacceptable behavior privately
  to <support@8thfloorhq.com>.
- **No secrets, ever.** Never commit `.env`, API keys, Stripe keys, SMTP
  credentials, admin passwords, database backups, contact-form submissions, or
  screenshots that expose them. Use `.env.example` for documentation.
- **Open an issue first** for anything larger than a small fix (new provider,
  schema change, billing change) so we can agree on the approach before you
  write a lot of code. Use the bug-report or feature-request form, and fill in
  the pull-request template when you open a PR. For security problems, follow
  [SECURITY.md](SECURITY.md) instead of opening a public issue.
- Be respectful and constructive. Harassment or abuse is not tolerated.

## Local development

Requirements: Python 3.10+ (tested on 3.12/3.13), Node.js 18+, npm, and a
[Kie.ai](https://kie.ai) API key with credits.

```bash
# 1. Backend
python -m venv venv
# Windows PowerShell: .\venv\Scripts\Activate.ps1
source venv/bin/activate
pip install -r requirements.txt

# 2. Configure
cp .env.example .env
# Set at least: KIE_API_KEY, SECRET_KEY, ADMIN_EMAIL, ADMIN_PASSWORD, SAAS_MODE=1

# 3. Frontend (built to frontend/dist and served by Flask)
cd frontend
npm install
npm run build
cd ..

# 4. Run (Waitress on http://127.0.0.1:5000)
python app.py
```

For frontend hot reload, run `python app.py` and, in a second terminal,
`cd frontend && npm run dev` (Vite on `:5173`, proxying `/api` and the other
backend endpoints to `:5000`).

### Environment and test isolation

`config.py` loads `.env` with `override=False`, so variables already set in the
process environment take precedence over `.env`. This is what lets the test
suite run against an isolated temporary `DATA_DIR` even when a developer or
production host has a `.env` that points at a real data directory. Never run
tests against a production database or data directory; the backend suite sets
`DATA_DIR` to a temporary directory before importing the app, and the
`override=False` behavior keeps `.env` from overriding it.

Production (`SAAS_MODE=1`) intentionally fails closed when `SECRET_KEY` is
missing, a known placeholder or shorter than 32 characters, or when the seeded
admin still uses a known placeholder `ADMIN_PASSWORD`; there is no password
complexity check, so still use a long random secret and a strong, unique admin
password in `.env`. Keep `.env` restricted (`root:8image` / `0640` on the
reference deployment).

Optional integrations are configured through `.env`:

- **Stripe** — test keys (`sk_test_...`, `whsec_...`) work locally; use
  `stripe listen --forward-to http://127.0.0.1:5000/api/stripe/webhook` for
  webhooks.
- **Resend/SMTP** — any SMTP provider works (`SMTP_HOST`, `SMTP_PORT`,
  `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM`). When enabled, SMTP also sends
  email verification, password reset, purchase receipts, generation lifecycle
  emails (8K ready / expiry reminder) and contact-form notifications to support.
- **Cloudflare Turnstile** — test keys are documented in `.env.example`.
- **Contact / report abuse** (`CONTACT_EMAIL` if configured, otherwise the
  default support address) — the public contact/report form stores submissions
  in SQLite and forwards/notifies support; configure SMTP so notifications are
  delivered.

## Tests

```bash
# One-time browser-test setup (Playwright is a dev dependency, not runtime)
python -m pip install -r requirements-dev.txt
python -m playwright install chromium firefox

# Backend integration tests (mocked Kie, Stripe, email and OAuth; isolated temp DATA_DIR)
python tests/test_saas_backend.py

# Automated browser E2E (mocked Kie/email/Stripe/OAuth, isolated server on :5566)
python tests/e2e_server.py   # terminal 1; start a fresh instance for every run
python tests/ui_e2e.py       # terminal 2 (Chromium; E2E_BROWSER=firefox for Firefox)
```

`tests/e2e_server.py` wipes `tools/.e2e-data` on startup, so stop the old
instance and restart it before every full or targeted run. Use `E2E_ONLY` for
comma-separated test sections (for example
`test_public_pages,test_editor_preview_pipeline_and_branding`) and `E2E_BASE` to
target another loopback server. The destructive suite refuses a non-loopback
`E2E_BASE` unless `E2E_ALLOW_REMOTE=1` is explicitly set; only use that for a
disposable, non-production target. `tests/desktop_walkthrough.py` is
Windows-only. For isolated parallel runs, start `e2e_server.py` with
`E2E_PORT` + `E2E_DATA_DIR=<disposable workspace dir>` and match it with
`E2E_BASE`; the defaults (`:5566`, `tools/.e2e-data`) are unchanged. See the
README Testing section for the full commands and the targeted Firefox set.

The backend test suite makes **no real network calls** and needs no API keys. It
covers auth/CSRF, admin guards, token accounting, Stripe checkout + webhooks,
watermarking, email verification/reset, Turnstile gating, 2FA, analytics, SEO
endpoints, account deletion, refunds, edit output caps, render/HEIC/font
throttling and concurrency, retention/cleanup safety and migration atomicity,
logo-only branding + visible-ink edge bounds/bakes, and `/help` route
metadata/guide/media-manifest coverage. It also checks successful public
downloads of all three Community versions (each file counts separately), use-report validation
for the six use types with an optional trimmed ≤240-character note and the
30/hour/IP limit, no IP/account/email storage, owner-only `/api/showcase/mine`
receipts (`use_report_count`, newest-first notes capped at 100, published posts
only), cleanup of notes with their post, and the pre-Community schema migration.
Current local counts: **83 backend, 778 Chromium, 361 targeted Firefox** checks.

GitHub Actions (`.github/workflows/ci.yml`) runs the backend suite, the frontend
build, and both UI suites (full Chromium + targeted Firefox, each with a fresh
mocked `e2e_server.py`) on every push, PR and manual dispatch. The production
deploy script (`deploy/deploy.sh`) builds a private candidate and runs the backend
and both UI suites against it. The existing editor stays live until the new backend
passes its health check. The browser gate requires Playwright and both browsers in
the deploy environment. Missing tooling or a failed check stops the release before
the service restarts. `SKIP_TESTS=1` / `SKIP_UI_TESTS=1` are
explicit emergency overrides only — do not make them the default.

Live Kie generations cost real money (~$0.09 for an 8K Nano Banana 3 image).
If you add a feature that touches generation, prefer adding mocked coverage to
`tests/test_saas_backend.py` and only run a manual smoke test with your own key
when necessary.

## Project layout

| Path | What lives there |
| --- | --- |
| `app.py` | Module-level Flask app (`app` is created at import time), Waitress entry point, security headers, SEO routes |
| `auth.py` | Accounts, sessions, CSRF, OAuth, email verification, 2FA login challenge |
| `generation.py` | Kie submission, background polling, token/free-trial charging, local masters, watermark proxy, edits/render, lifecycle hooks |
| `rate_limit.py` | Bounded in-process rate limiters, concurrency gates and shared edit-output caps |
| `billing.py` | Stripe Checkout, webhooks, Customer Portal, refunds, token packs |
| `admin.py` | Admin API: users, generations, purchases, analytics, margin, 2FA, Community/landing demo controls |
| `analytics.py` | First-party, cookie-less funnel events |
| `showcase.py` | Community posts, permanent Community media, download counts, use reports/receipts, admin moderation, edited-copy bake, reports |
| `branding.py` | Per-user Branding profile (including `logo_side`) and sanitized SVG logo storage/serving |
| `landing_demo.py`, `landing_details.py`, `landing_pipeline.py` | Curated landing hero demo, Detail spotlights and How it works images |
| `watermark_fonts.py`, `font_api.py` | Branding font catalog (bundled + Fontsource), static font cache/serving (TTF preferred, WOFF2 fallback) and weight snapping |
| `captcha.py`, `moderation.py`, `email_service.py`, `two_factor.py` | Abuse gates and integrations |
| `config.py`, `db.py` | Environment config, pricing/margin math, SQLite schema + helpers |
| `.github/` | CI workflow; bug-report and feature-request forms; PR template; the 1280×640 repository social preview card (`social-preview.png`) |
| `frontend/` | React 18 + Vite + Tailwind UI (editorial landing, help hub, auth, generator/editor, My photos, account hub, admin, Community, legal) |
| `frontend/public/help/` | Self-hosted help demo media (7× WebM + GIF + poster), `media-manifest.json`, written guide |
| `frontend/src/components/landing/`, `frontend/src/pages/help/` | Landing sections + Help hub content/player/reference |
| `frontend/src/components/PhotoActions.jsx`, `PrivatePhotoActions.jsx` | Shared photo help, version chooser, result and My photos actions, and saved PNG downloads |
| `frontend/src/lib/community.js`, `frontend/src/components/CommunityUsePrompt.jsx` | Community use types/labels, Copy credit line + clipboard helper, post notices, and the optional post-download "Using this photo?" prompt |
| `frontend/src/components/ui/TouchRange.jsx` | Range input with horizontal touch drags, vertical scrolling, mouse and keyboard support |
| `deploy/` | Reference systemd unit, test- and UI-gated deploy script, backup script, monitor, logrotate config |
| `tools/` | Asset builders (logo, OG image, repo social preview, README landing gallery + Detail spotlights, hero GIF/WebP, landing samples) + `help_media/` real-UI recorder/encoder/QA |
| `tests/` | Backend integration tests and Playwright E2E checks |

## Where to wire a new feature

- **API route:** add it to the owning blueprint, or create a module-level
  blueprint and register it in `app.py` (after the DB/admin/worker bootstrap).
  Reuse `auth.get_current_user()` and the owner/admin checks; `/api/admin/*` is
  guarded by `admin_bp.before_request`, while Community admin aliases carry
  their own guard. CSRF and security/cache headers are applied globally.
- **Community copy and routes:** the page/feature is called **Community** in all
  user-facing copy, while the `/showcase` route, `/api/showcase/...` paths,
  `showcase_*` tables/columns/ledger type and other code identifiers are
  intentionally retained. Legal pages define the 8image Community as also
  called the "public gallery" so the rename does not change the licence or
  permanence terms. If you add a use type, update both the backend allow-list
  and `COMMUNITY_USE_TYPES` in `frontend/src/lib/community.js`; keep any new
  public entry field out of `/api/showcase/mine` unless the owner receipts need
  it.
- **SPA page:** add the lazy import and path sets in `frontend/src/App.jsx`, add
  its title/description to `frontend/src/lib/routeMeta.js`, and mirror it in
  `app.py` (`KNOWN_ROUTES`, `PUBLIC_INDEX_PATHS` and `ROUTE_META`). Public pages
  also belong in `sitemap.xml`; app pages stay `noindex`. `/help` is the
  reference implementation, including a self-hosted media manifest and written
  guide; refresh recordings with `tools/help_media/capture.py` when editor/UI
  interactions change (see `tools/help_media/README.md`).
- **Database:** add the table/column to the initial schema in `db.py` and to the
  additive `_migrate`/`_ensure_column` path so existing SQLite databases upgrade
  in place. Add an old-database migration test.
- **Media and cleanup:** keep full-resolution files under `MEDIA_DIR` (never in
  SQLite), reuse the safe path/atomic-write helpers, and hook expiry/account
  deletion into the existing cleanup paths. Never auto-delete **published**
  Community posts because media files are missing; keep the storage-health
  guard, 48 h non-published grace and the single fixed 14-day retention clock.
- **Heavy endpoints and dialogs:** new image/decode/download endpoints should use
  `rate_limit.py` (bounded per-user/per-IP windows + global/per-key concurrency
  leases) and the shared edit-output caps; custom dialogs/lightboxes should use
  `frontend/src/lib/dialogA11y.js` so focus trapping, Escape ordering and scroll
  lock stay consistent.
- **Editor and Branding:** keep the client/server math paired —
  `frontend/src/lib/editor.js` with `showcase._edit_homography` /
  `bake_edit_file`, and `frontend/src/lib/watermark.js` with
  `showcase.normalize_watermark_config` / the Pillow baker. Verify preview and
  exported output in both Chromium and the backend tests. Placement clamps must
  use visible-ink bounds (not invisible padding), keep visible pixels on-canvas,
  and allow logo-only (`text:""` + logo). Crop presets set only an aspect ratio.
  Verify that a 6144 × 8192 master yields a largest 4:5 crop of 6144 × 7680
  and a largest square of 6144 × 6144. A tighter frame should reduce the pixel
  dimensions. Zoom and pan should preserve them. Exercise Crop presets, pinch zoom,
  photo positioning, preview swipes and the selected Adjust ruler on touch screens.
  Verify that horizontal drags adjust a value, vertical swipes scroll the controls,
  and keyboard and mouse controls still work. Check that framing survives a save,
  reopening the photo and a server-rendered download.
- **Tests and docs:** add a backend test for backend behavior and a Playwright
  check for user-visible flows; update README, `.env.example`, legal copy and
  any affected docs in the same change.

## Design invariants to keep

A few behaviours are load-bearing for safety and margin; please preserve them:

- **Charge and refund are server-side.** Prices, pack sizes, token costs and
  free-trial limits come from `config.py`, never from the client. Failed or
  moderated generations are refunded atomically.
- **The free-trial watermark is enforced server-side** and is tiled/repeated so
  cropping cannot trivially remove it; free-trial results cannot be cropped,
  rotated or edited in the app. Paid and admin generations are always clean;
  optional Branding (text + built-in infinity placeholder or sanitized per-user
  SVG logo on the configured left/right side) is stored in the edit recipe and
  baked server-side, never over the clean master. Logo-only branding is valid
  when Show logo is on and text is empty; placement uses visible-ink bounds so
  branding can reach (but never leave) the image edge, and visible background
  boxes stay fully inside. Admins can save a separate
  admin-only Edited copy without changing the Community post.
- **Downloading and saving are separate actions.** Paid/admin drafts open with
  **Edit & download**. In **Finish**, **Save photo** calls `/finalize`. The
  editor, the result and My photos all download the confirmed recipe via
  `/render`. A later edit returns it to draft. Keep **Original photo** and
  **Enhanced 8K** under **Other versions** in Finish and Community. Check the
  adjacent help controls with mouse, keyboard and touch.
- **Community recognition stays owner-facing.** `showcase_entries.download_count`
  counts each served public file separately, including the creator’s unbranded
  edit. Pending or unpublished posts, failed responses and 304 responses never
  increment the counter. `showcase_use_reports` stores only
  `use_type` (`personal|social|blog|education|commercial|other`), an optional
  trimmed note (≤240 chars) and timestamp — never IP, account or email; the
  30/hour/IP limit lives in process memory. Use notes are shown only to the
  photographer (Community page **Your Community posts → View receipts** /
  `GET /api/showcase/mine`), never to admins or in public responses, are
  deleted with the post (unpublishing keeps them), and are not part of the
  account JSON export. The form is optional and requires no login.
- **Paid/admin full-resolution media is temporary.** 8image stores the
  EXIF/GPS-stripped original and the 8K result for paid/admin generations under
  `DATA_DIR/media/temp` for 14 days, then deletes them; free-trial full-resolution
  media stays with Kie.ai, and approved Community copies are stored permanently
  under `DATA_DIR/media/showcase`. SQLite never stores full-resolution image
  bytes — only metadata, edit recipes and small preview thumbnails. Temporary
  media, pending submissions and My photos use that same fixed 14-day clock;
  `MEDIA_RETENTION_DAYS` is an ignored compatibility alias.
- **Heavy work is bounded and media cleanup is fail-safe.** Edit/render outputs
  stay within the shared per-side/total-pixel caps; render, public bake, HEIC and
  font-file routes enforce rate/concurrency limits with `429` + `Retry-After`.
  Maintenance skips destructive cleanup when `MEDIA_DIR` storage looks unhealthy,
  protects published entries and gives non-published broken entries a 48 h grace.
  Keep migrations/backfills/seeding inside the `_migrate` transaction and only set
  one-time repair markers after every entry succeeds.
- **Admin is a database role**, never a client-supplied flag, and every admin
  route is guarded. Admin accounts cannot be claimed through registration or
  OAuth matching.
- **CSRF protection** applies to state-changing browser requests; cookies are
  `HttpOnly`/`SameSite` and secure in production. Public contact/report and
  client-log endpoints are rate-limited.
- **Sign-up is not refused solely for abuse signals**; abuse limits may instead
  grant zero free-trial credits or block free-trial generation. Paid tokens and
  paid generations are never subject to free-trial limits.
- **Secrets and internal economics never reach the public API.** `/api/auth/me`
  exposes only what the UI needs.
- **Production fails closed on a weak/placeholder `SECRET_KEY` or a known
  placeholder admin password** and sends HSTS/CSP and other security headers.
  Keep tests isolated from production `DATA_DIR`.

If a change affects one of these, explain the reasoning in your PR and add or
update tests. When behavior changes, update the matching legal pages in
`frontend/src/pages/LegalPage.jsx`, the README, and the other GitHub docs
(`CONTRIBUTING.md`, `SECURITY.md`, `.env.example`) so public copy stays accurate.

## Pull requests

1. Keep changes focused; one topic per PR. Fill in the PR template and link the
   issue if there is one.
2. Run `python tests/test_saas_backend.py` and `npm run build` inside
   `frontend/` before pushing; run the targeted Playwright checks for UI changes
   (CI runs the full 778 Chromium / 361 Firefox matrix on every push and PR).
   `deploy/deploy.sh` also enforces the UI gate before restarting production.
3. If you add or rename an environment variable, document it in `.env.example`
   and the README configuration table.
4. If you change the schema, use the additive `_ensure_column(...)` pattern in
   `db.py` so existing SQLite databases upgrade in place, inside the existing
   migration transaction; add an old-database upgrade test.
5. Do not run tests or manual commands against production `DATA_DIR`/backups;
   use an isolated data directory.
6. Describe **what** changed and **why**, and include screenshots for UI
   changes when possible.

## Reporting security issues

Please do not open a public issue for security problems — follow
[SECURITY.md](SECURITY.md) instead.
