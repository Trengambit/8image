# Contributing to 8image

8image is a self-hosted app for enhancing photos to 8K and editing them at the
full resolution of the selected crop. We welcome bug reports, documentation fixes,
interface improvements and well-scoped features.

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

Use Python 3.11 or newer and npm with Node.js 22. CI uses Python 3.12. The
[quick start](README.md#quick-start) includes Bash and PowerShell commands for
installing dependencies, configuring `.env` and building the React app. You only
need a funded Kie.ai key to submit real enhancements.

Run `python app.py` from the repository root with the virtual environment active.
Waitress serves the built app on `http://127.0.0.1:5000` by default. For hot reload,
run `npm --prefix frontend run dev` in another terminal. Vite normally listens on
port 5173 and forwards backend requests to port 5000. Use `VITE_API_TARGET` to
point it at a different local server.

### Environment and integrations

[config.py](config.py) reads `.env` or the path set in `ENV_FILE` with
`override=False`. Variables in the process environment take precedence.
In normal `SAAS_MODE=1` startup, the app rejects missing, known placeholder or
short `SECRET_KEY` values and checks the seeded admin for placeholder passwords.
Use a random secret of at least 32 characters and a strong, unique admin password.

- [Stripe test mode](README.md#stripe-setup) supports local Checkout and webhooks.
- `SMTP_HOST` and `SMTP_FROM` enable email. Support messages go to `CONTACT_EMAIL`,
  then `ADMIN_EMAIL`, then `support@8thfloorhq.com` in order of preference.
- Set both Turnstile keys to enable CAPTCHA. Consult the
  [configuration reference](README.md#configuration-reference) for optional
  moderation and [OAuth setup](README.md#oauth-setup) for social login.

## Tests

Follow [Testing](README.md#testing) for the mock credentials, Playwright setup,
full Chromium suite and targeted Firefox selection. Run commands from the
repository root. The backend checks exercise the built SPA, so build it first.

```bash
npm --prefix frontend ci
npm --prefix frontend run build
python tests/test_saas_backend.py
```

Run `python tests/e2e_server.py` in one terminal and `python tests/ui_e2e.py` in a
second. Start a fresh server before each run. Its default address is
`http://127.0.0.1:5566`. To focus on one workflow, set `E2E_ONLY` to a test name
such as `test_paid_generator_editor_and_history`. Use Chromium for touchscreen
checks. The [Help recording guide](tools/help_media/README.md) covers the separate
media workflow. After changing Help, run `node tools/help_media/export_guide.mjs`
to rebuild the text download. Run `node tools/help_media/export_guide.mjs --check`
to verify the guide and recorded media as CI does.

**Keep the tests isolated.** The backend suite chooses a temporary `DATA_DIR`.
The UI server deletes `E2E_DATA_DIR` on startup, usually `tools/.e2e-data`. For
parallel runs, use a unique disposable directory and port for each server.
Set `E2E_DATA_DIR` in both terminals and point the runner’s `E2E_BASE` at the
matching `E2E_PORT`. Keep `MEDIA_DIR`, `LOG_FILE` and `FONT_CACHE_DIR` unset or
isolated, including in the dotenv file. Never point tests at real application data.

[GitHub Actions](.github/workflows/ci.yml) and the [deployment script](deploy/deploy.sh)
both run the full Chromium and targeted Firefox suites against fresh mock servers.
Use mocked Kie, Stripe and email flows for automated checks. The optional
[real Kie test](tests/live_kie_smoke.py) incurs a provider charge.

## Project layout

| Path | What lives there |
| --- | --- |
| `app.py` | Module-level Flask app (`app` is created at import time), Waitress entry point, security headers, SEO routes |
| `auth.py` | Accounts, sessions, CSRF, OAuth, email verification, 2FA login challenge |
| `generation.py`, `kie_service.py` | Quota, background submission, provider polling, local masters, the trial watermark, edits and rendering |
| `account.py` | Self-service data export and account deletion |
| `rate_limit.py` | Bounded in-process rate limiters, concurrency gates and shared edit-output caps |
| `billing.py` | Stripe Checkout, webhooks, Customer Portal, refunds, token packs |
| `admin.py` | Admin API: users, generations, purchases, analytics, margin, 2FA, Community/landing demo controls |
| `analytics.py` | First-party, cookie-less funnel events |
| `showcase.py` | Community posts, permanent Community media, download counts, use reports/receipts, admin moderation, edited-copy bake, reports |
| `branding.py` | Per-user Branding profile (including `logo_side`) and sanitized SVG logo storage/serving |
| `landing_demo.py`, `landing_details.py`, `landing_pipeline.py` | Landing carousel, shared FAQ, Detail spotlights and How it works images |
| `watermark_fonts.py`, `font_api.py` | Branding font catalog (bundled + Fontsource), static font cache/serving (TTF preferred, WOFF2 fallback) and weight snapping |
| `captcha.py`, `moderation.py`, `email_service.py`, `two_factor.py` | Abuse gates and integrations |
| `config.py`, `db.py` | Environment config, pricing/margin math, SQLite schema + helpers |
| `.github/` | CI workflow; bug-report and feature-request forms; PR template; the 1280×640 repository social preview card (`social-preview.png`) |
| `frontend/` | React 18 + Vite + Tailwind UI (editorial landing, help hub, auth, generator/editor, My photos, account hub, admin, Community, legal) |
| `frontend/public/help/` | Self-hosted WebM demos, GIF fallbacks, posters, `media-manifest.json` and the written guide |
| `frontend/src/components/landing/`, `frontend/src/pages/help/` | Landing sections + Help hub content/player/reference |
| [PhotoActions](frontend/src/components/PhotoActions.jsx), [PrivatePhotoActions](frontend/src/components/PrivatePhotoActions.jsx) | Photo help, result and My photos actions, version chooser and saved PNG downloads |
| [ImageEditor](frontend/src/components/ImageEditor.jsx), [editor components](frontend/src/components/editor), [editor math](frontend/src/lib/editor.js) | Draft and saved state, touch and keyboard input, preview rendering, framing and native dimensions |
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
  guide. Refresh the [recordings and guide](tools/help_media/README.md) when
  editor interactions change.
- **Landing FAQ.** Edit the questions and answers in [landing_demo.py](landing_demo.py).
  The page reads `faqs: [{q, a}]` from `landing-demo-bootstrap` and `GET /api/landing/demo`.
  Verify that the visible answers match the `FAQPage` structured data. The Help page’s
  longer troubleshooting content lives in [pages/help](frontend/src/pages/help).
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
  `frontend/src/lib/editor.js` with `showcase.native_crop_dimensions`,
  `showcase._edit_homography` and `showcase.bake_edit_file`, and `frontend/src/lib/watermark.js` with
  `showcase.normalize_watermark_config` / the Pillow baker. Verify preview and
  exported output in both Chromium and the backend tests. Placement clamps must
  use visible-ink bounds (not invisible padding), keep visible pixels on-canvas,
  and allow logo-only (`text:""` + logo). Crop presets set only an aspect ratio.
  Verify that a 6144 × 8192 master yields a largest 4:5 crop of 6144 × 7680
  and a largest square of 6144 × 6144. A tighter frame should reduce the pixel
  dimensions. Zoom, pan, rotation and perspective should preserve them.
  Check a legacy edit with fixed output dimensions and confirm the renderer uses the
  native crop. Test plain crop pixels and transformed framing separately.
  Exercise Crop presets, pinch zoom,
  photo positioning, preview swipes and the selected Adjust ruler on touch screens.
  Verify that horizontal drags adjust a value, vertical swipes scroll the controls,
  and keyboard and mouse controls still work. Check that framing survives a save,
  reopening the photo and a server-rendered download.
- **Tests and docs:** add a backend test for backend behavior and a Playwright
  check for user-visible flows; update README, `.env.example`, legal copy and
  any affected docs in the same change.

## Design invariants to keep

These behaviors affect customers, data retention and billing.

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
- **My photos owns the result.** After a successful upload, show the matching card
  immediately and poll for readiness. An untouched paid result downloads from the
  full file. Editable cards always show **Edit** and **Download**. Eligible cards
  also show **Share with Community** or **Update Community post**. A draft download
  requires confirmation. Opening or canceling the share form must never save an edit
  or publish a post. After explicit consent, save the reviewed version if needed and
  pass its revision to the submission request. The signed-in app owns progress across
  routes. Keep the tab open and verify confirmation before offering another attempt.
  The editor’s **Finish → Save photo** remains available. Edited downloads use
  `/render` with the confirmed recipe. Test the help controls with mouse, keyboard and touch.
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
- **Trial limits apply to free credits.** A device or network over its allowance
  can still register an account and use paid tokens. Preserve separate checks
  for disposable or duplicate addresses, CAPTCHA and request rate limits.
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

1. Keep each PR focused on one topic. Fill in the
   [template](.github/pull_request_template.md) and link the issue if there is one.
2. Run `npm --prefix frontend run build` followed by `python tests/test_saas_backend.py`
   from the repository root before pushing. Run the relevant Playwright sections
   for UI changes and report the commands and results.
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
