# Contributing to 8image

Thanks for taking a look at 8image! It's an open-source, self-hosted SaaS for
turning everyday phone photos into DSLR-quality 8K PNGs. Bug reports, docs
fixes, UI polish and well-scoped features are welcome.

## Ground rules

- **License:** 8image is released under the [GNU AGPL-3.0](LICENSE). By
  contributing you agree that your contribution is licensed under the same
  terms. If you run a modified version as a network service, the AGPL requires
  you to publish the corresponding source.
- **No secrets, ever.** Never commit `.env`, API keys, Stripe keys, SMTP
  credentials, admin passwords, database backups, contact-form submissions, or
  screenshots that expose them. Use `.env.example` for documentation.
- **Open an issue first** for anything larger than a small fix (new provider,
  schema change, billing change) so we can agree on the approach before you
  write a lot of code.
- Be respectful and constructive. Harassment or abuse is not tolerated.

## Local development

Requirements: Python 3.10+ (tested on 3.12/3.13), Node.js 18+, npm, and a
[Kie.ai](https://kie.ai) API key with credits.

```bash
# 1. Backend
python -m venv .venv
# Windows: .venv\Scripts\activate
source .venv/bin/activate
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

Production (`SAAS_MODE=1`) intentionally fails closed when `SECRET_KEY` or
`ADMIN_PASSWORD` is a placeholder or too weak. Use a long random secret and a
strong admin password in `.env`; keep `.env` restricted (`root:8image` /
`0640` on the reference deployment).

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
# Backend integration tests (mocked Kie, Stripe, email and OAuth; isolated temp DATA_DIR)
python tests/test_saas_backend.py

# Automated browser E2E (mocked Kie/email/Stripe/OAuth, isolated server on :5566)
python tests/e2e_server.py   # terminal 1
python tests/ui_e2e.py       # terminal 2
```

The backend test suite makes **no real network calls** and needs no API keys. It
covers auth/CSRF, admin guards, token accounting, Stripe checkout + webhooks,
watermarking, email verification/reset, Turnstile gating, 2FA, analytics, SEO
endpoints, account deletion, refunds and more.

The production deploy script (`deploy/deploy.sh`) runs the backend test suite as
a gate before building or restarting the service. You can still skip it in an
emergency with `SKIP_TESTS=1`, but do not make that the default.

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
| `billing.py` | Stripe Checkout, webhooks, Customer Portal, refunds, token packs |
| `admin.py` | Admin API: users, generations, purchases, analytics, margin, 2FA, public-gallery/landing demo controls |
| `analytics.py` | First-party, cookie-less funnel events |
| `showcase.py` | Public gallery, permanent public-gallery media, admin moderation, edited-copy bake, reports |
| `branding.py` | Per-user Branding profile (including `logo_side`) and sanitized SVG logo storage/serving |
| `landing_demo.py`, `landing_details.py`, `landing_pipeline.py` | Curated landing hero demo, Detail spotlights and How it works images |
| `watermark_fonts.py`, `font_api.py` | Branding font catalog (bundled + Fontsource), TTF cache/serving and weight snapping |
| `captcha.py`, `moderation.py`, `email_service.py`, `two_factor.py` | Abuse gates and integrations |
| `config.py`, `db.py` | Environment config, pricing/margin math, SQLite schema + helpers |
| `frontend/` | React 18 + Vite + Tailwind UI (landing, auth, generator/editor, history, billing, account, admin, legal) |
| `deploy/` | Reference systemd unit, test-gated deploy script, backup script, monitor, logrotate config |
| `tools/` | One-off asset generators (logo, OG image, landing samples, README GIFs) |
| `tests/` | Backend integration tests and Playwright E2E checks |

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
  baked server-side, never over the clean master. Admins can save a separate
  admin-only Edited copy without changing the public gallery.
- **Paid/admin full-resolution media is temporary.** 8image stores the
  EXIF/GPS-stripped original and the 8K result for paid/admin generations under
  `DATA_DIR/media/temp` for 14 days, then deletes them; free-trial full-resolution
  media stays with Kie.ai, and approved public-gallery copies are stored permanently
  under `DATA_DIR/media/showcase`. SQLite never stores full-resolution image
  bytes — only metadata, edit recipes and small preview thumbnails.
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
- **Production fails closed on placeholder secrets** and sends HSTS/CSP and
  other security headers. Keep tests isolated from production `DATA_DIR`.

If a change affects one of these, explain the reasoning in your PR and add or
update tests. When behavior changes, update the matching legal pages in
`frontend/src/pages/LegalPage.jsx`, the README, and the other GitHub docs
(`CONTRIBUTING.md`, `SECURITY.md`, `.env.example`) so public copy stays accurate.

## Pull requests

1. Keep changes focused; one topic per PR.
2. Run `python tests/test_saas_backend.py` and `npm run build` inside
   `frontend/` before pushing (the frontend build catches import and syntax
   errors). The Playwright E2E suite is also available for UI changes.
3. If you add or rename an environment variable, document it in `.env.example`
   and the README configuration table.
4. If you change the schema, use the additive `_ensure_column(...)` pattern in
   `db.py` so existing SQLite databases upgrade in place.
5. Do not run tests or manual commands against production `DATA_DIR`/backups;
   use an isolated data directory.
6. Describe **what** changed and **why**, and include screenshots for UI
   changes when possible.

## Reporting security issues

Please do not open a public issue for security problems — follow
[SECURITY.md](SECURITY.md) instead.
