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
  credentials, admin passwords, database backups, or screenshots that expose
  them. Use `.env.example` for documentation.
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

Optional integrations are configured through `.env`:

- **Stripe** — test keys (`sk_test_...`, `whsec_...`) work locally; use
  `stripe listen --forward-to http://127.0.0.1:5000/api/stripe/webhook` for
  webhooks.
- **Resend/SMTP** — any SMTP provider works (`SMTP_HOST`, `SMTP_PORT`,
  `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM`).
- **Cloudflare Turnstile** — test keys are documented in `.env.example`.

## Tests

```bash
# Backend integration tests (mocked Kie, Stripe, email and OAuth; isolated temp DATA_DIR)
python tests/test_saas_backend.py
```

The test suite makes **no real network calls** and needs no API keys. It
covers auth/CSRF, admin guards, token accounting, Stripe checkout + webhooks,
watermarking, email verification/reset, Turnstile gating, 2FA, analytics,
SEO endpoints, account deletion, refunds and more.

Live Kie generations cost real money (~$0.09 for an 8K Nano Banana 3 image).
If you add a feature that touches generation, prefer adding mocked coverage to
`tests/test_saas_backend.py` and only run a manual smoke test with your own key
when necessary.

## Project layout

| Path | What lives there |
| --- | --- |
| `app.py` | Flask app factory, Waitress entry point, security headers, SEO routes |
| `auth.py` | Accounts, sessions, CSRF, OAuth, email verification, 2FA login challenge |
| `generation.py` | Kie submission, background polling, token/free-trial charging, watermark proxy |
| `billing.py` | Stripe Checkout, webhooks, Customer Portal, refunds, token packs |
| `admin.py` | Admin API: users, generations, purchases, analytics, margin, 2FA |
| `analytics.py` | First-party, cookie-less funnel events |
| `captcha.py`, `moderation.py`, `email_service.py`, `two_factor.py` | Abuse gates and integrations |
| `config.py`, `db.py` | Environment config, pricing/margin math, SQLite schema + helpers |
| `frontend/` | React 18 + Vite + Tailwind UI (landing, auth, generator/editor, billing, admin) |
| `deploy/` | Reference systemd unit, deploy script, backup script, logrotate config |
| `tools/` | One-off asset generators (logo, OG image, landing samples, README GIFs) |
| `tests/` | Backend integration tests |

## Design invariants to keep

A few behaviours are load-bearing for safety and margin; please preserve them:

- **Charge and refund are server-side.** Prices, pack sizes, token costs and
  free-trial limits come from `config.py`, never from the client. Failed or
  moderated generations are refunded atomically.
- **The watermark is enforced server-side** for free-trial results. Paid and
  admin generations can also opt in to a watermark.
- **No full-resolution image files are written to disk.** 8image stores Kie
  task IDs, metadata, small SQLite preview thumbnails and crop/rotation recipes
  only. Full resolution lives at Kie for 14 days.
- **Admin is a database role**, never a client-supplied flag, and every admin
  route is guarded. Admin accounts cannot be claimed through registration or
  OAuth matching.
- **CSRF protection** applies to state-changing browser requests; cookies are
  `HttpOnly`/`SameSite` and secure in production.
- **Secrets and internal economics never reach the public API.** `/api/auth/me`
  exposes only what the UI needs.

If a change affects one of these, explain the reasoning in your PR and add or
update tests.

## Pull requests

1. Keep changes focused; one topic per PR.
2. Run `python tests/test_saas_backend.py` and `npm run build` inside
   `frontend/` before pushing (the frontend build catches import and syntax
   errors).
3. If you add or rename an environment variable, document it in `.env.example`
   and the README configuration table.
4. If you change the schema, use the additive `_ensure_column(...)` pattern in
   `db.py` so existing SQLite databases upgrade in place.
5. Describe **what** changed and **why**, and include screenshots for UI
   changes when possible.

## Reporting security issues

Please do not open a public issue for security problems — follow
[SECURITY.md](SECURITY.md) instead.
