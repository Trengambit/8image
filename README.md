<p align="center">
  <img src="8image.png" alt="8image logo" width="140" />
</p>

<h1 align="center">8image</h1>

<p align="center">
  <strong>Turn everyday phone photos into 8K, DSLR-quality images — without changing what's in them.</strong>
</p>

<p align="center">
  <img alt="Python" src="https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white" />
  <img alt="Flask" src="https://img.shields.io/badge/Flask-3.x-000000?logo=flask&logoColor=white" />
  <img alt="React" src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black" />
  <img alt="Vite" src="https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white" />
  <img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind-3-06B6D4?logo=tailwindcss&logoColor=white" />
  <img alt="Stripe" src="https://img.shields.io/badge/Stripe-Checkout-635BFF?logo=stripe&logoColor=white" />
  <img alt="SQLite" src="https://img.shields.io/badge/SQLite-3-003B57?logo=sqlite&logoColor=white" />
  <a href="LICENSE"><img alt="License: AGPL-3.0" src="https://img.shields.io/badge/License-AGPL_3.0-blue.svg" /></a>
</p>

<p align="center">
  <picture>
    <source type="image/webp" srcset="assets/readme/hero-before-after.webp" />
    <img src="assets/readme/hero-before-after.gif" alt="Before and after: a phone street photo turned into a richer 8K image by 8image" width="780" />
  </picture>
</p>

<p align="center">
  <a href="https://image.8thfloorhq.com"><strong>Try it live → image.8thfloorhq.com</strong></a>
  &nbsp;·&nbsp; 2 free enhancements &nbsp;·&nbsp; no subscription &nbsp;·&nbsp; AGPL-3.0
</p>

---

## Overview

**8image** is a self-hosted SaaS for photo enhancement powered by
[Kie.ai's Nano Banana 3](https://docs.kie.ai/market/google/nano-banana-3) (`nano-banana-3`)
at **8K PNG**. Users create an account, get **2 free watermarked enhancements**, then buy
prepaid token packs with **Stripe Checkout** and generate clean images at **1 token per image**.

Key product rules:

- **Volume token pricing:** $1 → 2, $5 → 15, $10 → 40, $20 → 90, $50 → 250,
  $200 → 1,200 tokens. Bigger packs are cheaper per image; every tier is profitable
  (see margin table below).
- **Temporary full-resolution media for paid/admin generations; Kie-only for free trials.**
  8image stores the uploaded original (EXIF/GPS stripped, orientation applied) and the generated
  8K PNG for paid/admin generations in `DATA_DIR/media/temp/<generation-id>/` for **14 days**, so
  History viewing and downloads stay fast and survive a slow Kie CDN. Free-trial uploads are
  deleted after Kie accepts them and free results stay only at Kie.ai (watermarked on the fly when
  downloaded). Kie.ai also keeps media for **14 days**; History, viewing and downloads end after
  14 days. SQLite stores only task IDs, metadata, crop/rotation recipes and small preview
  thumbnail BLOBs. Approved showcase entries are copied into permanent showcase storage.
- **Clean results download directly from Kie's Cloudflare CDN** (via a short-lived URL returned only
  to the owner); watermarked results still stream through 8image's on-the-fly watermark proxy.
- **Free trial = watermark required.** Paid/admin generations default to no watermark.
- **Instagram-style editor:** arbitrary-angle rotation with automatic zoom so there are never
  black edges, plus crop presets for Instagram, YouTube, Shorts/TikTok, Facebook, X, LinkedIn,
  Pinterest, wallpapers and custom W × H. Output is exported at the exact target dimensions.
- **Accounts & security:** email/password, optional password reset by email, Google/GitHub/
  X/TikTok/Facebook/Instagram OAuth, change password, sign out other devices, CSRF protection, and an
  admin role that cannot be claimed by registration, request fields or OAuth email matching.
  When SMTP is configured, email/password sign-ups receive a verification link (free-trial
  generations require verification; paid tokens and admin accounts never do).
- **Abuse & moderation:** Cloudflare Turnstile CAPTCHA on sign-up and free-trial generations,
  disposable-email blocking, canonical email matching (Gmail dots/plus-tags and `+tag` aliases),
  browser device fingerprints, persistent lifetime caps of **2 accounts and 2 free-trial images per
  IP** (+ 2 accounts / 2 free-trial images per device, new-account blocks once a device has spent a
  free generation, and rolling 24h per-subnet velocity caps), optional pre-upload OpenAI image
  moderation, and Kie content-policy failure classification with automatic refunds. Paid tokens
  and paid generations are never subject to free-trial limits.
- **Marketing site & growth basics:** a public landing page at `/` for logged-out visitors with
  real before/after samples, live pricing table and FAQ; Open Graph/Twitter tags, a 1200×630 share
  image, canonical URLs, JSON-LD, `robots.txt`, `sitemap.xml` and web manifest; privacy-friendly
  first-party analytics (cookie-less, no raw IPs, Do Not Track respected); and public
  `/contact` + `/report-abuse` pages.
- **Admin panel:** live revenue/Kie cost/margin, per-tier margin table, users (tokens, enable/
  disable, ledger), generations (moderation filter), purchases (Stripe refunds), **Analytics**
  (visitor → signup → generated → paid funnel, sources and daily activity), TOTP **2FA** with
  recovery codes, and capacity/scaling ceiling.
- **Billing:** Stripe Checkout, Customer Portal ("Manage billing & invoices"), optional Stripe Tax,
  admin-initiated full refunds with optional unused-token clawback, and refund webhook sync.
- **Account:** self-service JSON data export and permanent account deletion, password management,
  session revocation, token ledger. Deletion is blocked while a recent pending Stripe Checkout
  exists so a payment cannot land after the account is gone.
- **Editor & History:** saved edits are stored as crop/rotation recipes (not extra image files) and
  can be re-downloaded from History; thumbnails are generated in the browser after generation and
  stored in SQLite.

> **Cost basis (verified 2026-12-25):** Nano Banana 3 @ 8K costs **18 Kie credits**.
> Kie credits are **≈ $0.005 each**, so our cost is **$0.09 per image**. Sources:
> [Kie Nano Banana 3 pricing](https://kie.ai/nano-banana-3),
> [Kie billing rules](https://docs.kie.ai/common-api/billing-and-failed-tasks),
> [Kie media retention](https://docs.kie.ai/getting-started).

---

## Demo

From phone photo to finished 8K PNG:

<p align="center">
  <picture>
    <source type="image/webp" srcset="assets/readme/workflow.webp" />
    <img src="assets/readme/workflow.gif" alt="8image workflow: pick a photo, enhance it at 8K, compare before and after, and download the PNG" width="820" />
  </picture>
</p>

### Before & after

Real 8image outputs. Source photos are from Unsplash; the
[live landing page](https://image.8thfloorhq.com) has an interactive slider for
the same pairs.

| Before | After |
| --- | --- |
| <img src="frontend/public/samples/street-before.jpg" alt="City street photo before enhancement" width="420" /> | <img src="frontend/public/samples/street-after.jpg" alt="City street photo after 8image enhancement" width="420" /> |
| <img src="frontend/public/samples/mountain-before.jpg" alt="Mountain sunrise photo before enhancement" width="420" /> | <img src="frontend/public/samples/mountain-after.jpg" alt="Mountain sunrise photo after 8image enhancement" width="420" /> |
| <img src="frontend/public/samples/coffee-before.jpg" alt="Coffee cups photo before enhancement" width="420" /> | <img src="frontend/public/samples/coffee-after.jpg" alt="Coffee cups photo after 8image enhancement" width="420" /> |

### Screenshots

| Landing page | Result view |
| --- | --- |
| <img src="assets/readme/screenshot-landing.jpg" alt="8image landing page with before/after slider" width="420" /> | <img src="assets/readme/screenshot-result.jpg" alt="8image generator showing the original and enhanced 8K result side by side" width="420" /> |

---

## Pricing & unit economics

| Pack | Price | Tokens | $ / image | Savings vs Trial | Kie cost | Gross margin | Est. Stripe fee* | Net profit | Net margin† |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Trial | $1 | 2 | $0.500 | — | $0.18 | $0.82 (82.0%) | $0.33 | $0.49 | 49.1% |
| Starter | $5 | 15 | $0.333 | 33% | $1.35 | $3.65 (73.0%) | $0.45 | $3.21 | 64.1% |
| Creator | $10 | 40 | $0.250 | 50% | $3.60 | $6.40 (64.0%) | $0.59 | $5.81 | 58.1% |
| Growth | $20 | 90 | $0.222 | 56% | $8.10 | $11.90 (59.5%) | $0.88 | $11.02 | 55.1% |
| Pro | $50 | 250 | $0.200 | 60% | $22.50 | $27.50 (55.0%) | $1.75 | $25.75 | 51.5% |
| Studio | $200 | 1,200 | $0.167 | 67% | $108.00 | $92.00 (46.0%) | $6.10 | $85.90 | 43.0% |

\* Estimated Stripe processing fee for a US domestic card: **2.9% + $0.30 per checkout**
(`STRIPE_FEE_PERCENT`, `STRIPE_FEE_FIXED_CENTS`). Actual fees vary by card, country, currency,
Stripe Billing/Radar fees, disputes and tax.
† Net profit as a share of what the customer pays (the admin panel also reports net margin on
Stripe net revenue: 73.2%, 70.4%, 61.7%, 57.6%, 53.4%, 44.3%). Before hosting, refunds, tax and FX.
**Every tier is profitable.** The thinnest margin is the $200 pack: after Stripe it still keeps about
$85.90 per sale, and our cost could rise to about **$0.162/image** (+79%) before that pack breaks
even. The $1 Trial pack has the smallest per-sale profit ($0.49) because of the fixed Stripe fee,
but still clears ~49% after Stripe. If Kie changes pricing, update `KIE_CREDITS_PER_IMAGE`,
`KIE_CREDIT_USD_VALUE` or `KIE_COST_PER_IMAGE_USD`; the admin table recomputes automatically.

Packs are defined server-side in `config.DEFAULT_TOKEN_PACKS` and can be overridden with
`TOKEN_PACKS="1:2,5:15,10:40,20:90,50:250,200:1200"`. The $50 pack is labelled "Most popular" and
the $200 pack "Lowest per image" in the UI; both are visually highlighted to steer bulk purchases.
Prices and token quantities never come from the browser or from Stripe metadata.

### Token, free trial & watermark policy

- New accounts get **2 free generations** (`FREE_GENERATIONS_PER_USER=2`).
- **Free-trial abuse limits:** free credits require email verification (when SMTP is configured),
  a matching browser device token, and are limited across accounts. By default one IP may create
  at most **2 accounts** and spend at most **2 free-trial images** in total (lifetime); one device
  may create at most **2 accounts** and receive **2 free-trial images** in total; a device that has
  spent a free generation is blocked from opening another account; and `/24` (IPv4) / `/48` (IPv6)
  subnets are capped per rolling 24h (`SIGNUPS_PER_SUBNET_DAILY_LIMIT=6`,
  `FREE_TRIAL_PER_SUBNET_DAILY_LIMIT=4`). Only the first account on an IP/device is granted trial
  credits. Email aliases (`john+1@gmail.com`, `j.o.h.n@gmail.com`) are treated as the same address.
  Counters live in the persistent `abuse_events` table and **survive account deletion**; support can
  clear an IP/device's rows for a legitimate user. Limits are env-configurable and `0` disables one.
  To unblock someone who contacted support, find their `signup_ip`/`signup_device` in Admin → Users
  (or the blocked request warning in the log) and delete the matching `abuse_events` rows.
  **Paid tokens, paid generations and admin generations never hit these gates.**
- **Free trial generations always have the watermark on** — the UI locks the toggle and the
  backend ignores `watermark=off` for free generations.
- **Paid tokens are used before remaining free credits.** Paid generations default to
  **watermark off**; the toggle is enabled if the user wants it.
- If paid tokens reach zero, generation falls back to free trial credits (watermark forced on)
  before returning "out of credits".
- Quota is reserved atomically in SQLite before Kie is called, and **refunded exactly once** on
  upload/createTask failure, Kie failure, timeout or unexpected processing failure.
- **Admins have unlimited tokens** (`∞`) and are never charged.

---

## What's included

### Accounts, auth & security
- **Email + password** (scrypt via Werkzeug), 30-day signed HttpOnly SameSite=Lax session cookie,
  CSRF token required on every state-changing API call (except the Stripe-signed webhook).
- **OAuth 2.0** login for **Google, GitHub, X, TikTok, Facebook and Instagram** (authorization code +
  state, access tokens discarded; X additionally uses PKCE S256). X requests the basic profile
  and `users.email` (confirmed email only) and falls back to `x_<id>@oauth.local` when X does not
  return an email. TikTok uses Login Kit (`user.info.basic`: display name + avatar, no email
  returned → stable `tiktok_<open_id>@oauth.local` placeholder) with PKCE S256 using TikTok's
  hex-encoded challenge, and sends `disable_auto_auth=1` so TikTok always displays the consent
  screen instead of silently reusing an existing browser session. Instagram uses Instagram API
  with Instagram Login
  (`instagram_business_basic`, professional accounts only, no email returned → stable
  `instagram_<id>@oauth.local` placeholder).
- Verified OAuth emails link to an existing **non-admin** account with the same email.
- **Admin protection (defense in depth):**
  - The admin flag lives only in the `users` table; request JSON (`is_admin`, `role`, balance,
    free credits), query parameters, headers and session keys are ignored. Mass assignment is not
    possible.
  - The configured `ADMIN_EMAIL` address and all `@oauth.local` placeholders are reserved and
    cannot be self-registered.
  - OAuth identities can **never** link to or claim an admin account, even if a provider reports
    a verified email equal to `ADMIN_EMAIL` or an existing OAuth link belongs to an admin.
  - `/api/admin/*` has an explicit server guard on every request (blueprint-level `before_request`
    plus per-route checks); non-admins get `403`, anonymous users `401`. The `/admin` SPA route
    itself contains no sensitive data.
  - `users.session_version` invalidates all existing cookies when a password is changed/reset,
    when "sign out other devices" is used, when an admin password is synced from `.env`, and when
    an account is disabled. A disabled user's live session stops working on the next request.
  - Forged/unsigned cookies are ignored; admin API responses are `Cache-Control: no-store`.
- **Password management:** `/account` lets users change or set a password (OAuth-only accounts
  can add one), sign out all other browsers, and browse their token ledger.
- **Email verification:** when SMTP is configured, new email/password accounts get a one-time
  verification link (`email_verifications`, hashed token, 48h TTL) and a persistent in-app banner
  with resend/refresh actions. With the default `EMAIL_VERIFICATION_REQUIRED_FOR_FREE_TRIAL=1`,
  unverified accounts can still sign in and buy tokens, but must verify before spending free-trial
  credits. OAuth accounts are treated as verified; existing accounts created before this feature
  are grandfathered. Without SMTP, verification is inactive and free trials are not gated.
- **Forgot password:** `/reset-password` requests a one-time link (hashed token in
  `password_resets`, 30-minute TTL, single use). Delivery requires SMTP (`SMTP_*` in `.env`);
  without SMTP the page clearly says email isn't configured and disables the form. A successful
  reset revokes all old sessions and never reveals whether an email exists.
- **Optional transactional email:** verification links, password reset links and purchase receipts
  via any SMTP provider. Receipts show subtotal, tax and total paid when Stripe Tax is used.
  Without `SMTP_HOST`/`SMTP_FROM`, no email is sent and the app keeps working.
- Login/sign-up/password-reset rate limiting by IP (and email for resets).
- **CAPTCHA & free-trial abuse controls:** when `TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY` are
  set, sign-up and free-trial generations require a Cloudflare Turnstile token (paid generations
  never do). Built-in disposable-email domains are blocked (`DISPOSABLE_EMAIL_DOMAINS`) and emails
  are canonicalized for duplicate detection. Sign-ups and free-trial usage are tracked in SQLite
  (`abuse_events`) per IP, per device fingerprint (HMAC of a browser-computed canvas/WebGL/UA
  digest) and per subnet, with lifetime caps of **2 accounts / 2 free-trial images per IP** and
  **2 accounts / 2 free-trial images per device**, a sign-up block once a device has spent a free
  generation, and rolling 24h subnet velocity caps. Paid tokens/purchases are never blocked.
  OAuth sign-ups go through the same checks and record `signup_ip` + `signup_device`. Admin →
  Users shows each account's sign-up IP, whether it is shared, and device uniqueness.
- **Admin two-factor authentication:** admins enable TOTP (RFC 6238) from **Admin → Security**.
  Setup shows a QR code and setup key; enabling returns 8 single-use recovery codes (hashed at
  rest). Admin login then requires a TOTP or recovery code; TOTP replay within the same 30s step
  is rejected and challenges are rate-limited (5 attempts / 10 minutes). Disabling requires the
  admin password plus a current TOTP/recovery code and revokes all other sessions. Set
  `RESET_ADMIN_2FA=1` for one restart only if both device and recovery codes are lost.
- **Self-service data controls:** `GET /api/account/export` downloads a JSON copy of profile,
  OAuth links, generation metadata, saved edits, purchases and token ledger; `POST
  /api/account/delete` permanently deletes the account and cascaded rows after password (or
  `DELETE` confirmation for OAuth-only accounts) verification. Admin accounts cannot be
  self-deleted. Deletion returns `409 pending_checkout` while a Stripe Checkout created in the
  last 25 hours is still pending, so a payment cannot be credited to a deleted account.
- **Content moderation:** optional pre-upload OpenAI omni-moderation (`MODERATION_PROVIDER=openai`
  + `OPENAI_API_KEY`) uses a downscaled copy of the upload and rejects severe categories before
  quota is charged or Kie is called. Kie failure messages that look policy-related are classified
  as content rejections (generic message, full refund, `moderation_status=rejected`, visible to
  admins with a filter). Kie's own safety filter remains the second layer.

### Asynchronous generation pipeline (temporary local masters for paid/admin; Kie-only for free)
1. `POST /api/enhance` validates auth, image format/size (JPEG/PNG/WebP/**HEIC/HEIF**, 50 MB
   default) and optional pre-upload moderation, checks CAPTCHA for free-trial use when enabled,
   checks capacity (global + per-user in-flight limits), enforces the device/IP/subnet free-trial
   gates, and atomically reserves quota.
   HEIC/HEIF is converted to PNG server-side (with EXIF orientation applied); the browser also
   converts HEIC via lazily-loaded `heic2any` for preview/upload compatibility.
2. The upload is stored temporarily as `media/temp/<id>/original.<ext>` with EXIF/GPS metadata
   stripped and orientation baked in, then uploaded to Kie. A Nano Banana 3 task is created using
   a paced submission limiter (**18 submissions / 10s**) with jittered retries for Kie
   `429/500/455`. Only the returned **task ID** and local media paths are stored (Kie input/output
   URLs are not persisted). Free-trial uploads are deleted immediately after submission succeeds.
3. A background worker (started with the app) polls `recordInfo` for every processing task. On
   success it marks the row successful and stores Kie's reported credits/cost. For paid/admin
   generations it also streams the full-resolution result into
   `media/temp/<id>/result.png`; free results remain at Kie only. Kie policy refusals are
   classified into a generic content-policy error with a full refund and
   `moderation_status='rejected'`.
4. When an authenticated owner (or admin) opens or downloads an image, `GET
   /api/generations/<id>/file` serves the stored local master when present (applying the watermark
   **on the fly** in memory if needed) and otherwise resolves the task ID through Kie `recordInfo`
   and streams the result from Kie. Clean results can instead use `GET
   /api/generations/<id>/source`, which returns the signed Kie CDN URL to the owner; the browser
   then downloads directly from Kie's Cloudflare CDN (with automatic fallback to `/file`). No
   full-resolution bytes are stored in SQLite or served from URLs persisted in the database.
5. Rows orphaned before a task ID was saved are failed and refunded. Tasks exceeding
   `GENERATION_TIMEOUT_SECONDS` (default 480s) are failed and refunded. Restarts resume polling
   rows that already have a task ID.

### History & retention (14 days = Kie.ai retention)
- **Kie keeps generated media for 14 days** (task logs/metadata for up to 2 months).
- 8image stores paid/admin full-resolution originals and 8K results in `DATA_DIR/media/temp` for
  **14 days** (deleted on failure, expiry, or account deletion), plus the Kie task ID, metadata,
  saved crop/rotation recipes, and a small preview thumbnail (JPEG, ≤`THUMBNAIL_MAX_DIM` = 1,280
  px) in SQLite. Free-trial media is not kept at full resolution by 8image. Approved showcase
  entries are copied into permanent showcase storage. `HISTORY_RETENTION_DAYS` is fixed at **14**,
  matching Kie; it is not configurable to a longer period.
- **Thumbnails:** after a generation finishes, the browser already has the full result loaded for
  editing, so it generates a 1,280 px JPEG preview and uploads it to `POST /api/generations/<id>/thumb`
  (stored as a BLOB in `generation_thumbnails`, no EXIF, no disk files). History cards and the
  lightbox use `/thumb` (`Cache-Control: private, max-age=86400`, ETag/304), so the grid never
  downloads 120 MB PNGs. If a thumbnail is missing (e.g. the tab was closed early), the first
  request with `?generate=1` fetches the result once from Kie, stores the preview, and subsequent
  requests are fast. Thumbnails are deleted on expiry and account deletion.
- **Saved edits:** `POST /api/generations/<id>/edits` stores `{label, preset_id, rotation, crop,
  out_w, out_h}` as a recipe (max 20 per generation). History shows each saved edit with a
  client-rendered preview and its own **Download PNG** (renders the full affine transform from the
  original full result) and delete button; recipes do not contain extra image bytes.
- `/history` lists the last 14 days newest-first: thumbnails, saved edits, status, mode, watermark
  badge, duration, refunds, lightbox and **Download PNG**. Processing items auto-refresh. Expired
  or unavailable images are excluded; a cleanup task marks old success rows `file_expired=1`,
  deletes their thumbnails, and keeps accounting metadata (`cost_usd`, credits) for admin
  reporting.
- Image endpoints return `410 image_expired` after 14 days or when Kie reports the task gone;
  transient Kie CDN errors return `502` and do **not** permanently expire a fresh paid result.
- Files are private: only the owner or an admin may fetch a generation. Image responses use
  `Cache-Control: private, max-age=600`; all other API responses are `no-store`.
- Edited crops/rotations are exported client-side at full target resolution. Clean downloads use
  Kie's CDN directly; watermarked downloads still go through `/file` so the watermark is applied.

### Stripe top-ups
- Hosted **Stripe Checkout** (mode `payment`) with server-defined packs. Browser sends only a
  pack id.
- Fulfilment is **idempotent** from both the signature-verified webhook
  (`POST /api/stripe/webhook`) and the post-checkout confirmation call
  (`POST /api/billing/confirm`).
- Entitlement comes from the server-side `purchases` row created at checkout (or the current pack
  catalog if no row exists) — **never** from Stripe metadata or the browser. A paid session whose
  pre-tax subtotal (`amount_subtotal`, or `amount_total − tax`) does not match the expected pack
  price is refused. Tax is stored separately (`purchases.tax_cents`) and never counted as token
  revenue.
- Handles `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
  `checkout.session.expired`, `checkout.session.async_payment_failed`, and `charge.refunded`
  (idempotent refund sync + token clawback).
- **Stripe Customer:** a Customer is created lazily and stored in `users.stripe_customer_id`;
  Checkout uses it. `POST /api/billing/portal` opens the hosted **Stripe Customer Portal**
  ("Manage billing & invoices" on the Billing page) for invoices/payment methods; activate the
  portal in the Stripe dashboard first. Optional `STRIPE_PORTAL_CONFIGURATION_ID`.
- **Stripe Tax:** `STRIPE_TAX_ENABLED=1` adds `automatic_tax`, address collection and customer
  address updates to Checkout. Activate Stripe Tax in the dashboard first.
- **Refunds:** **Admin → Purchases → Refund** calls `stripe.Refund.create` for the remaining
  amount, records `refunded_cents`/`status=refunded`/reason/refund id, and optionally removes
  unused tokens from the customer's balance (up to tokens purchased; ledgered as `admin_debit`).
  Full refunds are supported; Stripe dashboard refunds are synced by the `charge.refunded`
  webhook. Refunds are idempotent and never issue twice.
- Purchases and every token movement are written to `purchases` / `token_transactions`.
- Optional receipt email is sent once after fulfilment when SMTP is enabled; with Stripe Tax it
  shows subtotal, tax and total paid.
- **To go live:** add `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`, set `PUBLIC_BASE_URL`,
  register the webhook (see [Stripe setup](#stripe-setup)). Until then the billing page shows
  "Payments aren't live yet" and top-up buttons are disabled. Admins cannot top up.

### Admin panel (`/admin`)
Only `is_admin` accounts can load admin APIs; everyone else sees "Admins only".
- **Overview:** users, paid customers, images, revenue, Kie cost, gross margin, active slots,
  unredeemed-token/free-trial liabilities, **Token economics** with the full per-pack margin table
  (Kie cost, gross margin, estimated Stripe fee, net profit, net margin, savings vs Trial,
  best price/image and margin range), usage mix and the live **Capacity & scaling ceiling**.
  It also states image storage: temporary paid/admin full-resolution media, permanent public
  showcase storage, task IDs + preview thumbnails, 14-day retention, plus refund totals and
  moderation-rejected counts.
- **Users:** search/paginate, auth providers, balance, free credits, usage, spend, last
  generation, status. **Add/remove tokens** (with ledger reason), **Ledger** modal showing the
  user's full token history (with pagination), and **disable/enable**. Disabled users cannot sign
  in and their existing sessions are revoked.
- **Generations:** filter by status/source/moderation/user, thumbnails (with on-demand fallback),
  lightbox, download, tokens charged, Kie cost, watermark, duration, errors, refunds, moderation
  rejected badge. Auto-refreshes while processing.
- **Purchases:** audit Stripe checkout amounts, tax, tokens, status, refunds, session/payment IDs;
  **Refund** modal issues a full remaining refund through Stripe with an optional token clawback.
- **Analytics:** first-party, cookie-less funnel (unique visitors, signups, verified emails,
  activated users who generated, paying customers, net revenue), period switch (7/30/90 days),
  daily signup/generation/purchase chart, first-touch source table and top pages. Funnel
  stages come from the database, so they remain accurate when visitors block analytics.
- **Security:** enable/disable TOTP 2FA, QR code + setup key, 8 copyable recovery codes, regenerate
  codes, status/remaining count; a warning banner appears while admin 2FA is off.
- Admin actions are ledgered with the acting admin id and reason.

### Generator & editor
- Drag-and-drop or click upload: JPEG, PNG, WebP, HEIC/HEIF up to 50 MB.
- Before/after cards, single-image lightbox, **Maximize Both** compare view.
- Quick **Rotate Left/Right** and **Reset Edits** in the toolbar.
- **Edit & Crop** modal:
  - **Instagram-style free rotation** from -180° to 180° (slider, numeric readout, ±90° buttons).
    Every angle is auto-zoomed to cover the stage, so black edges/letterboxing never appear; the
    image stays full-frame at 90°, 37°, 180°, etc.
  - **Platform crop presets** with a visible outline and draggable/resizable corners:
    - Social: Instagram Post (1080×1080), Portrait (1080×1350), Landscape (1080×566),
      Story/Reels (1080×1920), Facebook Post (1200×630), Facebook Cover (851×315), X Post
      (1600×900), X Header (1500×500), LinkedIn Post (1200×627), LinkedIn Banner (1584×396),
      Pinterest Pin (1000×1500).
    - Video: YouTube Thumbnail (1280×720), YouTube Banner (2560×1440), YouTube Shorts
      (1080×1920), TikTok (1080×1920).
    - Screens: HD Wallpaper (1920×1080), 4K Wallpaper (3840×2160), Phone Wallpaper (1170×2532).
    - **Custom** width × height (64–8192 px) plus Original.
  - Rule-of-thirds guides, drag-to-move crop, aspect-locked corner resize, live target dimension
    readout, Reset, Cancel and **Apply crop & rotation**.
- Export renders the exact affine transform (rotation + auto-zoom + crop) to a PNG at the target
  dimensions, with high-quality smoothing; downloaded filenames include the preset and dimensions.
- **Save edit to History** stores the current crop/rotation recipe; saved edits can be re-downloaded
  or deleted from History (they expire with the source image at 14 days).
- When Turnstile is configured, the Generator shows a human check for free-trial generations only.
- Watermark toggle with trial/paid rules described above.
- Responsive layouts on desktop and 390px mobile with no horizontal overflow.

### Legal pages & compliance scaffolding
- Public pages: `/terms`, `/privacy`, `/refunds`, `/acceptable-use`, plus `/contact` and
  `/report-abuse`, linked from the footer and landing page. They reflect the real product behavior:
  free-trial results staying Kie-only, temporary 14-day full-resolution storage for paid/admin
  generations, permanent public showcase copies, small preview thumbnails and edit recipes in the
  DB, Kie.ai 14-day media retention, Stripe processing + tax + refunds, token packs,
  Turnstile/moderation providers, 2FA, email verification, first-party cookie-less analytics, and
  self-service export/delete/report abuse.
- `/` is a public landing page for logged-out visitors (before/after slider using real sample
  results, how-it-works, features, live pricing from the server pack catalog, FAQ, final CTA);
  logged-in users see the Generator at `/`. `/login` and `/signup` host the auth screens.
  `/contact` and `/report-abuse` open prefilled mailto drafts to `support@8thfloorhq.com` (no
  server-side message store).
- **These policies are templates drafted for this codebase — have a qualified lawyer review
  them, add your legal entity/address/jurisdiction, and complete Google/Meta app review before
  public launch.**

### Branding
- Logo generated with **Nano Banana 3** via `tools/generate_logo.py` (orange infinity loop +
  aperture + photo frame on black). Candidates are in `assets/logo-candidates/`; `candidate-1`
  was cropped into `assets/logo.png`. `make_icon.py` derives `8image.ico`, `8image.png` and the
  `frontend/public/` favicon/PWA icons.
- Inter for body, **Space Grotesk** for display text and the `8thfloorhq` watermark.

---

## Kie.ai limits, concurrency & scaling

Confirmed from Kie's official docs on 2026-12-25
([rate limits & concurrency](https://docs.kie.ai/common-api/rate-limits-and-concurrency),
[getting started](https://docs.kie.ai/getting-started),
[zero-charge billing](https://docs.kie.ai/common-api/billing-and-failed-tasks)):

| Limit | Kie default | What 8image does |
| --- | --- | --- |
| `createTask` | **20 requests / 10s per account** (~120/min) | Paces at **18 / 10s** (~108/min); retries `429/500/455` with jittered exponential backoff |
| Running tasks | **No hard cap**; Kie says default supports **100+ concurrent** | `MAX_ACTIVE_GENERATIONS=100`, `MAX_ACTIVE_PER_USER=2`; excess gets a clear retry message and is not charged |
| `recordInfo` | **10 req/s per taskId** | Worker polls each task every 2.5s; file lookups use a short in-memory URL cache |
| Large uploads | **30 / 60s per account** | One upload per generation |
| `429` | Rejected, not queued, not charged | We never create a task for a rejected request; quota is refunded if start fails |
| Failed tasks | Zero net credits | User token/free credit is refunded automatically |
| NB3 8K latency | **P50 38s / P90 103s** (7-day) | 480s timeout with refund; frontend polls up to 9 minutes |
| Media retention | **14 days** (logs 2 months) | Images are fetched from Kie on demand; 8image stores only task IDs |

**Practical ceiling:** at ~108 paced submissions/minute and ~103s P90 render time, a single Kie
account sustains roughly **100–180 concurrent renders**. The app's `MAX_ACTIVE_GENERATIONS=100`
is the first ceiling; Kie's 20/10s submission limit is the second.

**When to scale:**
1. Watch the admin Capacity panel (`active/max`, submission limiter, 429 warnings in
   `DATA_DIR/8image-log.txt`).
2. Raise `MAX_ACTIVE_GENERATIONS` (and `WAITRESS_THREADS` if uploads/image streaming are heavy)
   within Kie's ~100+ comfort zone. With on-demand proxying, each image view/download holds a
   Waitress thread while streaming from Kie, so size threads accordingly.
3. If you sustain Kie 429s or need >120 new tasks/min, request a custom rate limit from Kie
   support and raise `KIE_SUBMIT_LIMIT` / `KIE_SUBMIT_WINDOW_SECONDS` as well.
4. Set Kie API-key hourly/daily/total spend caps and low-balance alerts.
5. For multiple app instances, move to Kie `callBackUrl` webhooks, Redis/RQ or similar, Postgres
   and object storage rather than SQLite + in-process polling.

---

## Architecture

```mermaid
flowchart LR
    subgraph Browser["React + Vite SPA"]
      UI[Auth / Generator + Editor / History / Billing / Account / Admin / Legal]
    end
    subgraph Flask["Flask + Waitress"]
      AUTH[auth.py<br/>sessions, CSRF, OAuth, passwords, email hooks]
      GEN[generation.py<br/>quota, async tickets, poller, stream/watermark proxy]
      BILL[billing.py<br/>Stripe Checkout + webhook + ledger]
      ADM[admin.py<br/>stats, economics, users, ledger]
      MAIL[email_service.py<br/>SMTP reset + receipts]
      DB[(SQLite<br/>users, generations, purchases, ledgers)]
    end
    KIE[Kie.ai API + CDN<br/>upload, createTask, recordInfo, media]
    STRIPE[Stripe Checkout + Webhooks]
    OAUTH[Google / GitHub / X / TikTok / Facebook / Instagram]
    SMTP[SMTP provider optional]

    UI --> AUTH
    UI --> GEN
    UI --> BILL
    UI --> ADM
    AUTH --> DB
    AUTH <--> OAUTH
    AUTH --> MAIL
    GEN --> DB
    GEN -->|upload + createTask| KIE
    GEN -->|poll| KIE
    GEN -->|stream result on view/download| KIE
    BILL --> DB
    BILL --> STRIPE
    BILL --> MAIL
    STRIPE -->|signed webhook| BILL
    ADM --> DB
    MAIL --> SMTP
```

`DATA_DIR` contains the SQLite database (plus WAL/SHM files) with metadata, edit recipes and small
preview thumbnail BLOBs, the rotating application log `8image-log.txt`, and a `media/` directory.
`media/temp/<generation-id>/` holds temporary full-resolution originals and 8K results for
paid/admin generations (14-day retention; free-trial uploads are deleted after Kie accepts them);
`media/showcase/<entry-id>/` holds permanent public showcase copies (original, 8K master, WebP
display and thumbnail). Full-resolution files are never stored in SQLite.

### Code layout

```text
8image/
├── app.py                  # Flask app, SEO HTML injection, robots/sitemap, static SPA serving, security headers
├── config.py               # env, token packs + margin economics, retention, SMTP, Stripe/OAuth, analytics, capacity
├── db.py                   # SQLite schema, migrations, transactions, token ledger, thumbnails, edits, 2FA, analytics
├── abuse.py                # free-trial limits: email canonicalization, device/IP hashing, persistent abuse_events
├── auth.py                 # email/password, sessions + session_version, CSRF, email verification, 2FA challenge, OAuth
├── analytics.py            # first-party cookie-less event collection + admin funnel/source/daily aggregation
├── captcha.py              # Cloudflare Turnstile verification (sign-up + free trial)
├── two_factor.py           # TOTP RFC 6238, QR data URL, recovery code helpers
├── moderation.py           # optional OpenAI image moderation + Kie policy-failure classification
├── account.py              # self-service data export + account deletion
├── email_service.py        # optional SMTP: verification, password reset + purchase receipt emails
├── kie_service.py          # Kie upload/createTask/recordInfo/stream; prompt
├── generation.py           # quota/refunds, worker, on-demand stream/watermark, thumbnails, direct CDN, saved edits
├── billing.py              # Checkout, Customers, Tax, Portal, refunds, webhook, fulfilment, transactions
├── admin.py                # stats/economics/analytics/users/tokens/status/generations/purchases/refunds/2FA/ledger
├── tools/generate_logo.py  # Nano Banana 3 logo-candidate generator
├── tools/generate_landing_samples.py  # enhanced real landing samples via Kie (one-off)
├── tools/make_og_image.py  # builds frontend/public/og-image.png (1200×630 share image)
├── make_icon.py            # derives .ico/.png/favicons from assets/logo.png
├── tests/test_saas_backend.py
├── assets/                 # logo.png, logo-candidates/, fonts/SpaceGrotesk + OFL
├── instance/               # SQLite DB + app log (git-ignored); no image writes
├── frontend/
│   ├── public/             # logo/favicon assets, samples/*.jpg, og-image.png, site.webmanifest
│   └── src/
│       ├── App.jsx         # auth state, SPA routing, public landing/auth/legal/contact routes, analytics page views
│       ├── lib/analytics.js      # fire-and-forget first-party event helper (respects Do Not Track)
│       ├── lib/attribution.js    # first-touch UTM/referrer capture + anonymous visitor id in localStorage
│       ├── lib/device.js   # first-party browser device fingerprint hash (sign-up + free-trial checks)
│       ├── lib/api.js      # fetch wrapper, CSRF, routing, formatters, unauthorized event
│       ├── lib/media.js    # direct-CDN/proxy fetch, image blob loading, downloads, edit mapping
│       ├── lib/editor.js   # presets + rotation/crop math (auto-zoom, affine render, fit/resize)
│       ├── components/     # ImageEditor, CaptchaWidget, EmailVerifyBanner, Shell, Modal, Logo, ui primitives
│       └── pages/          # Landing, Auth, VerifyEmail, Contact, Generator, History, Billing, Account, Admin, Legal, ResetPassword
├── .env.example
├── start.bat / start.sh / start.command / launch.vbs / stop.bat
└── README.md
```

---

## Requirements

- Python 3.10+ (tested on 3.13)
- Node.js 18+ and npm (to build the frontend)
- A Kie.ai account with credits and API key — <https://kie.ai/api-key>
- Optional: SMTP provider (email verification, password reset + receipts)
- Optional: Stripe account (test or live keys + webhook secret)
- Optional: OAuth apps for the providers you enable

---

## Quick start

### 1. Install & configure

```bash
cp .env.example .env        # skip if .env already exists
# edit .env: KIE_API_KEY, SECRET_KEY, ADMIN_EMAIL, ADMIN_PASSWORD, SAAS_MODE
pip install -r requirements.txt
cd frontend && npm install && npm run build && cd ..
```

The first launch creates `instance/8image.db`, seeds the admin account from `.env`, and serves
the built SPA from `frontend/dist`.

### 2. Run

```bash
python app.py               # serves http://127.0.0.1:5000 with Waitress
```

or use `start.bat` / `launch.vbs` (Windows), `./start.sh` (Linux), or `start.command` (macOS).
Launchers install missing Python deps, build the frontend if `frontend/dist/index.html` is
missing, and start the server. Set `OPEN_BROWSER=0` to stop local browser auto-open.

Frontend development with hot reload:

```bash
python app.py               # backend on :5000
cd frontend && npm run dev  # Vite on :5173, proxies /api, /heartbeat, /bye, /client-log
```

### 3. Sign in

- **Admin:** seeded from `ADMIN_EMAIL` / `ADMIN_PASSWORD`; **change the password before
  production** and restart. See `ADMIN_PASSWORD` sync behavior in the config table. `/admin` is
  only rendered for admins and every admin API checks the database role.
- **Regular users:** visitors see the public landing page at `/`; register at `/signup` with
  email/password, or use an OAuth provider once its client id/secret are configured. Signed-in
  users see the Generator at `/`.

> `.env` is git-ignored. Never commit real keys or admin passwords. Rotate any leaked key at the
> provider immediately.

---

## Configuration reference

| Variable | Default | Purpose |
| --- | --- | --- |
| `KIE_API_KEY` | _(required)_ | Kie.ai API key. Missing key blocks generation with a clear error. |
| `SECRET_KEY` | dev fallback | Signs Flask session cookies/CSRF tokens. Use a long random value. |
| `PUBLIC_BASE_URL` | request host | Public origin used for OAuth callback URLs, verification/reset links, Stripe redirects, canonical URLs, `robots.txt`, `sitemap.xml` and social share images. **Set this in production** (e.g. `https://8image.example.com`). |
| `SAAS_MODE` | `1` | **1 (on):** SaaS mode — background jobs, polling and Stripe webhooks keep running when no browser tab is open. **0 (off):** local-only mode — the server shuts down ~8s after the last browser tab closes (plus a 15-minute heartbeat fallback). Use `0` only for local desktop use. |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | — | Bootstrap admin. If an admin with `ADMIN_EMAIL` exists, its password and active state are synced from `.env` on restart; when changed, existing admin sessions are revoked. The address is reserved from registration and OAuth. |
| `STRIPE_SECRET_KEY` | — | Stripe secret key. Empty disables Checkout. |
| `STRIPE_WEBHOOK_SECRET` | — | Stripe webhook signing secret; required for production fulfilment. |
| `STRIPE_PORTAL_CONFIGURATION_ID` | — | Optional Customer Portal configuration id (`bpc_...`); otherwise Stripe's default portal config. |
| `STRIPE_TAX_ENABLED` | `0` | Enable Stripe Tax on Checkout (activate Stripe Tax in the dashboard first). |
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | — | Cloudflare Turnstile keys. Both set = CAPTCHA on sign-up + free-trial generations. |
| `FREE_TRIAL_IP_LIMIT` | `2` | Lifetime free-trial generations per IP address (IPv6: per /64). 0 disables. |
| `FREE_TRIAL_DEVICE_LIMIT` | `2` | Lifetime free-trial generations per device fingerprint. 0 disables. |
| `SIGNUPS_PER_IP_LIMIT` | `2` | Lifetime accounts per IP address (IPv6: per /64). 0 disables. |
| `SIGNUPS_PER_DEVICE_LIMIT` | `2` | Lifetime accounts per device fingerprint. 0 disables. |
| `SIGNUPS_PER_SUBNET_DAILY_LIMIT` | `6` | New accounts per /24 (IPv4) or /48 (IPv6) per rolling 24h. 0 disables. |
| `FREE_TRIAL_PER_SUBNET_DAILY_LIMIT` | `4` | Free-trial generations per /24 or /48 per rolling 24h. 0 disables. |
| `DEVICE_TRIAL_BLOCK_SIGNUP` | `1` | Block new accounts from a device that has already spent a free-trial generation. |
| `DISPOSABLE_EMAIL_DOMAINS` | built-in list | Extra disposable domains to block; `off` disables the built-in list. |
| `EMAIL_VERIFICATION_TTL_HOURS` | `48` | Lifetime of one-time email verification links (when SMTP is configured). |
| `EMAIL_VERIFICATION_REQUIRED_FOR_FREE_TRIAL` | `1` | Require a verified email before spending free-trial credits. Paid tokens/admins are never gated; `0` disables the gate. Inactive without SMTP. |
| `ANALYTICS_ENABLED` | `1` | First-party, cookie-less event collection for Admin → Analytics. `0` disables browser/server event rows (database funnel still works). |
| `ANALYTICS_EVENT_IP_LIMIT` | `120` | Max client analytics events per IP per 60 seconds. |
| `MODERATION_PROVIDER` / `OPENAI_API_KEY` | — | Optional `openai` pre-upload image moderation; unset = rely on Kie filters. |
| `OPENAI_MODERATION_MODEL` | `omni-moderation-latest` | OpenAI moderation model used when enabled. |
| `RESET_ADMIN_2FA` | — | Set `1` for one restart to clear admin TOTP/recovery codes if locked out; remove afterwards. |
| `TOTP_ISSUER` | `8image` | Issuer label shown in authenticator apps. |
| `GOOGLE_…`, `GITHUB_…`, `X_…`, `TIKTOK_…`, `FACEBOOK_…`, `INSTAGRAM_…` | — | OAuth client id/secret pairs. TikTok uses `TIKTOK_CLIENT_KEY` / `TIKTOK_CLIENT_SECRET` (the portal's "Client key" and "Client secret"). |
| `OAUTH_DISABLED_PROVIDERS` | — | Comma-separated provider keys to hide and reject while keeping their credentials/code, e.g. `facebook,instagram`. |
| `TOKEN_PACKS` | `1:2,5:15,10:40,20:90,50:250,200:1200` | USD:tokens for each prepaid pack. |
| `KIE_CREDITS_PER_IMAGE` | `18` | Kie credits per 8K Nano Banana 3 image (cost basis). |
| `KIE_CREDIT_USD_VALUE` | `0.005` | USD value of one Kie credit. |
| `KIE_COST_PER_IMAGE_USD` | derived `0.09` | Direct override for cost per image. |
| `STRIPE_FEE_PERCENT` / `STRIPE_FEE_FIXED_CENTS` | `2.9` / `30` | Assumptions used only for the admin after-Stripe margin view. |
| `FREE_GENERATIONS_PER_USER` | `2` | Free trial generations for new accounts. |
| `SMTP_HOST` / `SMTP_PORT` | — / `587` | SMTP server for verification, password resets and receipts. Empty disables all email and email verification. |
| `SMTP_USERNAME` / `SMTP_PASSWORD` | — | SMTP credentials (optional if server allows unauthenticated relay). |
| `SMTP_FROM` | — | From address (e.g. `8image <no-reply@your-domain.com>`); required to enable email. |
| `SMTP_STARTTLS` / `SMTP_SSL` | `1` / `0` | STARTTLS on port 587; set `SMTP_SSL=1` for implicit TLS (usually port 465, `SMTP_STARTTLS=0`). |
| `PASSWORD_RESET_TTL_MINUTES` | `30` | One-time reset link lifetime. |
| `DATA_DIR` | `./instance` | SQLite DB, app log, and default `media/` location (temporary paid/admin full-res media for 14 days plus permanent showcase media). Use an absolute writable path in production and include it in backups. |
| `MEDIA_DIR` | `DATA_DIR/media` | Override for stored original/8K media and permanent showcase files; must be writable. |
| `LOG_FILE` | `DATA_DIR/8image-log.txt` | App log path (rotated at 5 MB, 3 backups). |
| `THUMBNAIL_MAX_DIM` | `1280` | Long-edge limit for stored History preview thumbnails. |
| `MAX_UPLOAD_MB` | `50` | Upload size limit (Kie accepts up to 50 MB per reference image). |
| `MAX_ACTIVE_GENERATIONS` | `100` | Global in-flight generation ceiling. |
| `MAX_ACTIVE_PER_USER` | `2` | Per-user in-flight ceiling (admins bypass per-user, not global). |
| `KIE_SUBMIT_LIMIT` / `KIE_SUBMIT_WINDOW_SECONDS` | `18` / `10` | App-side createTask pacing (Kie limit is 20/10s). |
| `GENERATION_TIMEOUT_SECONDS` | `480` | Task timeout before failing and refunding. |
| `POLL_INTERVAL_SECONDS` / `POLL_WORKERS` | `2.5` / `8` | Background poller cadence and pool size. |
| `COOKIE_SECURE` | auto | `1` forces Secure cookies; auto-on when `PUBLIC_BASE_URL` starts with `https://`. |
| `TRUST_PROXY` | off | Set `1` behind one trusted reverse proxy so client IP/scheme/host are honoured. Behind Cloudflare Tunnel, `CF-Connecting-IP` is preferred for the client IP (strip that header if you use a non-Cloudflare proxy that does not overwrite it). |
| `HOST` / `PORT` | `127.0.0.1` / `5000` | Bind address/port. Use `0.0.0.0` only behind a reverse proxy/firewall. |
| `WAITRESS_THREADS` | `32` | HTTP worker threads. |
| `OPEN_BROWSER` | `1` | Set `0` to stop local browser auto-open. |
| `SESSION_DAYS` | `30` | Session cookie lifetime. |

**Image retention** is fixed at **14 days** to match Kie's media retention; there is no
`HISTORY_RETENTION_DAYS` override.

---

## OAuth setup

Email/password works out of the box. For each provider, create an OAuth/OIDC app and add:

```text
<PUBLIC_BASE_URL>/api/auth/oauth/<provider>/callback
```

Local examples (`PUBLIC_BASE_URL=http://127.0.0.1:5000`):

```text
http://127.0.0.1:5000/api/auth/oauth/google/callback
http://127.0.0.1:5000/api/auth/oauth/github/callback
http://127.0.0.1:5000/api/auth/oauth/x/callback
http://127.0.0.1:5000/api/auth/oauth/tiktok/callback
http://127.0.0.1:5000/api/auth/oauth/facebook/callback
http://127.0.0.1:5000/api/auth/oauth/instagram/callback
```

Then put the client id/secret in `.env` and restart. Buttons are shown only for configured,
enabled providers. To temporarily hide providers without deleting their credentials or code,
set `OAUTH_DISABLED_PROVIDERS=facebook,instagram` (or any comma-separated provider keys).

- **Google** — Google Cloud Console → APIs & Services → Credentials → OAuth client ID (Web
  application). Scopes: `openid email profile`. Only `email_verified: true` addresses are treated
  as verified.
- **GitHub** — Settings → Developer settings → OAuth Apps → New OAuth App. Scopes:
  `read:user user:email`. Only verified addresses from `/user/emails` are trusted; the public
  profile email is never used for account linking (users without a verified email get a
  `github_<id>@oauth.local` placeholder).
- **X (Twitter)** — console.x.com → Apps → User authentication settings. Choose **Read** and
  **Web App, Automated App or Bot** (confidential client), enable **Request email from users**,
  and add the callback URL plus website, terms and privacy URLs. Scopes:
  `tweet.read users.read users.email`. Uses OAuth 2.0 Authorization Code + PKCE S256 and reads
  the profile from `/2/users/me`. If X does not return `confirmed_email`, the account uses
  `x_<id>@oauth.local`.
- **TikTok** — developers.tiktok.com → Manage apps → **Login Kit** → Web. Add the redirect URI
  above (must be HTTPS and match exactly), copy the app's **Client key** to
  `TIKTOK_CLIENT_KEY` and **Client secret** to `TIKTOK_CLIENT_SECRET`. Scope:
  `user.info.basic` (display name + avatar). Login Kit does not return an email or unique
  username, so accounts use `tiktok_<open_id>@oauth.local`. TikTok enforces PKCE S256 with a
  lowercase hex SHA-256 challenge (its S256 variant; X uses the standard base64url form). The
  authorize URL includes `disable_auto_auth=1`, so the consent page is always shown (even for
  already-authorized Sandbox target users) and the requested scope is visible to reviewers.
  Verify website, privacy and terms URLs as URL properties in the portal; this deployment's
  production verification token is kept in
  `frontend/public/tiktokzJkElf6Q4uBWSETzInzccqTszByvJ3d4.txt` so frontend builds keep serving
  it. Test with target users in the app's **Sandbox** before public launch; production requires
  TikTok App Review. Sandbox and production apps mint different `open_id`s, so switching from
  Sandbox to production credentials creates a separate linked 8image account.
- **Facebook** — developers.facebook.com → Create App → Facebook Login → Settings; add the
  redirect URI. Scopes: `email public_profile`. Outside testers, Meta requires App Review/Live
  mode, a Privacy Policy URL, and a Data Deletion callback/instructions.
- **Instagram** — Meta app → add the Instagram product → **Instagram API with Instagram Login**.
  Scope: `instagram_business_basic`. Only Instagram Business/Creator accounts can authorize;
  personal accounts are unsupported by Meta. No email is returned, so these accounts use
  `instagram_<id>@oauth.local`. Complete Meta app review/business verification before public use.

Notes:
- OAuth state is stored in the signed session with a 15-minute expiry and validated on callback.
- Only the provider account link is stored (`oauth_accounts`); access tokens are discarded.
- Verified provider emails link to an existing **non-admin** account with the same email;
  otherwise a new account is created with the 2 free credits.
- **Admin accounts cannot be accessed through OAuth.** The configured `ADMIN_EMAIL` and all
  `@oauth.local` placeholders are rejected for registration and OAuth. To use an admin account,
  sign in with email/password.

---

## Stripe setup

1. In the Stripe Dashboard (test mode first), copy the **Secret key** into `STRIPE_SECRET_KEY`
   and restart. Top-up buttons become enabled.
2. Register a webhook endpoint:
   - URL: `<PUBLIC_BASE_URL>/api/stripe/webhook`
   - Events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
     `checkout.session.expired`, `checkout.session.async_payment_failed`, `charge.refunded`
   - Copy the signing secret into `STRIPE_WEBHOOK_SECRET` and restart.
3. Local development without a public URL:

   ```bash
   stripe listen --forward-to http://127.0.0.1:5000/api/stripe/webhook
   ```

4. Test with card `4242 4242 4242 4242`, any future expiry/CVC. After payment Stripe redirects to
   `/?checkout=success&session_id=...`; the app confirms, credits once, shows a notice and moves
   to the billing page. The webhook uses the same idempotent path.
5. **Customer Portal:** in Stripe Dashboard → Settings → Billing → Customer portal, activate the
   portal and choose what customers can manage (invoices, payment methods, billing history). Optional
   custom configuration id via `STRIPE_PORTAL_CONFIGURATION_ID`.
6. **Stripe Tax:** activate Stripe Tax in the dashboard, then set `STRIPE_TAX_ENABLED=1`.
   Checkout then collects a billing address and adds applicable tax; the app stores tax separately
   and validates the pre-tax subtotal against the pack price.
7. Production: switch to live keys, set `PUBLIC_BASE_URL=https://your-domain.com`, enable
   HTTPS/`COOKIE_SECURE`, and register the live webhook (including `charge.refunded`).

Notes:
- Packs are code-defined in `config.topup_packs()`; no Stripe Products/Prices are required.
- Fulfilment ignores token counts in Stripe metadata and rejects amount mismatches. The amount
  charged is always based on the pack selected at checkout.
- A Stripe Customer is created on first checkout and reused; placeholder `@oauth.local` accounts
  have no email on the Customer (Checkout collects it where needed).
- A receipt email is sent after fulfilment only when SMTP is enabled.
- Refunds are issued from **Admin → Purchases → Refund** (full remaining amount; optional token
  clawback). Refunds initiated in the Stripe dashboard are synced by the `charge.refunded` webhook.
  Partial refunds from Stripe are recorded; the admin UI's refund action always refunds the
  remaining balance.

---

## API reference (summary)

All `/api/*` endpoints except the Stripe webhook are same-origin JSON (multipart for upload).
State-changing calls require `X-CSRF-Token` from `GET /api/auth/me`. Protected requests without a
valid session return `401 auth_required`; non-admin admin calls return `403 forbidden`.

### Auth
| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/auth/me` | Current user, CSRF token, OAuth availability, Turnstile config, email-verification requirement, analytics flag, 2FA-pending flag, public token packs, public config. |
| POST | `/api/auth/register` | `{email, password, name?, device_token?, captcha_token?, attribution?, visitor_id?}` → account + up to 2 free credits, logs in. Sends a verification email when SMTP is configured. Blocks disposable domains, CAPTCHA failures, canonical-email duplicates, and IP/device/subnet abuse limits (generic `signup_blocked` error). Missing/invalid `device_token` is fail-closed for free credits (account gets 0 free credits). |
| POST | `/api/auth/login` | `{email, password}` → auth payload, or `{two_factor_required:true, csrf_token}` for a 2FA admin challenge. |
| POST | `/api/auth/2fa/verify` | `{code}` (TOTP or recovery code) completes the pending admin login challenge. |
| POST | `/api/auth/verify-email` | `{token}` → verifies the email address; single-use token. |
| POST | `/api/auth/verify-email/resend` | Signed-in unverified user → sends a fresh verification email (rate-limited; 400 `email_not_configured` without SMTP). |
| POST | `/api/auth/logout` | Clears the session. |
| POST | `/api/auth/password` | `{current_password?, new_password}` → set/change password, revokes other sessions. |
| POST | `/api/auth/sessions/revoke` | Sign out every other browser; current session remains. |
| POST | `/api/auth/password/forgot` | `{email}` → generic response; emails a one-time reset link if SMTP is configured. |
| POST | `/api/auth/password/reset` | `{token, new_password}` → resets password, revokes all sessions. |
| POST | `/api/auth/oauth/device` | `{device_token}` → stores the hashed browser device fingerprint in the session for the next OAuth sign-in (used for free-trial eligibility). |
| GET | `/api/auth/oauth/<provider>/start?next=/path` | Redirects to provider with state. |
| GET | `/api/auth/oauth/<provider>/callback` | Validates state, exchanges code, links/creates non-admin user. |

### Generations & history
| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/enhance` | Multipart `image` + `watermark=on\|off` + `device_token` (+ `captcha_token` for free trial when configured). Returns `202 {generation, user}`. Supports HEIC/HEIF, moderation pre-check. Free-trial generations require the same device token used at sign-up and are checked against persistent IP/device/subnet caps (`403 free_trial_unavailable` with generic support message); paid generations ignore free-trial gates. |
| GET | `/api/generations/<id>` | Owner/admin status incl. `file_available`, `thumb_url`, `direct_available`, `edits`, `expires_at`, refund, `moderation_status`. |
| GET | `/api/generations/<id>/file` | Owner/admin image proxied from Kie (`?download=1` attachment). `410 image_expired` after 14 days. |
| GET | `/api/generations/<id>/source` | Owner/admin clean (unwatermarked) result: returns Kie CDN URL for direct download; `409 watermark_required` for watermarked results. |
| GET | `/api/generations/<id>/thumb` | Owner/admin preview JPEG from SQLite; `?generate=1` builds and caches it from Kie if missing. |
| POST | `/api/generations/<id>/thumb` | Owner/admin uploads a small JPEG/PNG/WebP preview (≤2 MB); server re-encodes to ≤1,280 px JPEG in SQLite. |
| POST | `/api/generations/<id>/edits` | Save an edit recipe `{label, preset_id, rotation, crop{x,y,w,h}, out_w, out_h}` (max 20/generation). |
| DELETE | `/api/generations/<id>/edits/<edit_id>` | Delete a saved edit recipe. |
| GET | `/api/history?limit=24&offset=0` | Current user's last-14-days generations newest-first, including `edits`. |
| GET | `/api/account/export` | Download a JSON export of the current user's profile, OAuth links, generations, edits, purchases and token ledger. |
| POST | `/api/account/delete` | `{password}` (or `{confirm:"DELETE"}` for OAuth-only users) permanently deletes the account (non-admin). Returns `409 pending_checkout` if a recent Stripe Checkout is still pending. |

### Billing
| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/billing/overview` | Public packs, Stripe/tax/portal availability, purchases (incl. tax/refunds), balance. |
| POST | `/api/billing/checkout` | `{pack_id}` → Stripe Checkout URL + pending purchase. |
| POST | `/api/billing/confirm` | `{session_id}` → retrieves session and fulfils once. |
| POST | `/api/billing/portal` | Opens the Stripe Customer Portal; returns `{url}`. |
| GET | `/api/billing/transactions?limit=50&offset=0` | Current user's token ledger. |
| POST | `/api/stripe/webhook` | Stripe-signed webhook (no CSRF; signature verified). |

### Admin (`is_admin` required; blueprint-level + per-route guard)
| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/admin/stats` | Users, generations, revenue, Kie cost, margin, **per-pack economics**, capacity. |
| GET | `/api/admin/analytics?days=30` | First-party funnel: unique visitors, signups/verified/generated/paid cohort, daily series, sources, top pages, event counts. |
| GET | `/api/admin/users?q=&page=&limit=` | Search/paginate users with usage/spend. |
| POST | `/api/admin/users/<id>/tokens` | `{delta:int, reason?}` → add/remove tokens (ledgered). |
| POST | `/api/admin/users/<id>/status` | `{is_active:bool}` → disable/enable user (revokes sessions). |
| GET | `/api/admin/users/<id>/transactions?page=&limit=` | User's token ledger for admin review. |
| GET | `/api/admin/generations?status=&mode=&moderation=&q=&page=&limit=` | All generations for review/download (moderation filter). |
| GET | `/api/admin/purchases?page=&limit=` | Purchase audit trail incl. tax/refunds/token clawback state. |
| POST | `/api/admin/purchases/<id>/refund` | `{reason?, revoke_tokens:bool}` → Stripe refund of remaining amount + local ledger update. |
| GET | `/api/admin/2fa/status` | `{enabled, recovery_codes_remaining}`. |
| POST | `/api/admin/2fa/setup` | Generates a pending TOTP secret, otpauth URI and QR data URL. |
| POST | `/api/admin/2fa/enable` | `{code}` → enables 2FA and returns 8 recovery codes once. |
| POST | `/api/admin/2fa/disable` | `{password, code}` → disables 2FA; revokes other sessions. |
| POST | `/api/admin/2fa/recovery-codes` | `{code}` → replaces recovery codes and returns the new set once. |

### Utility
| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/robots.txt` | Dynamic crawler rules (private app/API paths disallowed) + sitemap URL. |
| GET | `/sitemap.xml` | Public pages sitemap using `PUBLIC_BASE_URL`. |
| POST | `/api/analytics/event` | Public first-party event beacon (`page_view`, `cta_click`, `pricing_view`, `signup_start`, `login_start`, `checkout_click`, `contact_click`, `faq_open`); CSRF-protected and IP-rate-limited. |
| GET | `/api/health` | Liveness check. |
| POST | `/heartbeat`, `/bye` | Browser heartbeat for local auto-shutdown (`SAAS_MODE=0`). |
| POST | `/client-log` | Forwards browser errors to the server log. |

---

## Database schema

SQLite `instance/8image.db` (WAL, foreign keys on, `BEGIN IMMEDIATE` for writes):

- `users` — email (unique, case-insensitive), optional scrypt password hash, name, avatar,
  `is_admin`, `is_active`, `token_balance`, `free_generations_remaining`, **`session_version`**,
  `signup_ip`, `signup_source`/`signup_medium`/`signup_campaign`/`signup_referrer`,
  `email_verified`/`email_verified_at`, `stripe_customer_id`, `totp_secret`, `totp_enabled`,
  `totp_last_step`, timestamps.
- `oauth_accounts` — `(provider, provider_user_id)` unique → `user_id`; provider email/username.
- `generations` — id (uuid), user, Kie **`task_id`**, status, mode (`free`/`paid`/`admin`),
  `tokens_charged`, `refunded`, watermark, original filename, error, timestamps/duration,
  `credits_consumed`, `cost_usd`, `file_expired`, `ip`, `moderation_status`, `moderation_reason`,
  local media paths (`original_media_path`, `result_media_path`), media expiry timestamps, and
  showcase eligibility/credit fields.
  Legacy `input_url`/`output_url`/`file_name`/`file_size` columns are kept for migration but are
  **never populated** by current code.
- `purchases` — Stripe session id (unique), payment intent, pack, amount cents, tokens, currency,
  status, `tax_cents`, `refunded_cents`, `refunded_at`, `refund_reason`, `stripe_refund_id`,
  `tokens_clawed`, timestamps.
- `token_transactions` — append-only ledger: delta, type (`purchase`, `admin_credit`,
  `admin_debit`, `generation`, `refund`, `free_generation`, `free_refund`), reason, generation,
  purchase, actor admin, Stripe session, balance after, timestamp.
- `password_resets` — user, SHA-256 token hash, expiry, used flag, timestamps.
- `email_verifications` — user, SHA-256 token hash, expiry, used flag, timestamps.
- `analytics_events` — event name, optional user id (set null on account deletion), anonymous
  visitor id, page path, referrer host, UTM source/medium/campaign, small JSON meta, timestamp.
  No IP address, cookie or third-party identifier is stored.
- `generation_thumbnails` — generation id (PK, cascade), mime, JPEG bytes BLOB, timestamps.
  Deleted when the generation expires or the account is deleted.
- `generation_edits` — edit recipe (label, preset, rotation, normalized crop, output dimensions),
  generation/user ids, timestamps; cascade-deleted.
- `admin_recovery_codes` — admin user, SHA-256 hash of each single-use code, used flag/time.
- `app_meta` — reserved key/value metadata.

Existing databases are migrated automatically (all new columns/tables added, legacy
`DATA_DIR/generations` files purged, and legacy rows without a task ID marked expired). Temporary
paid/admin media and permanent showcase media live under the media directory instead.

---

## Testing

```bash
# Backend integration tests (mocked Kie/Stripe/email/OAuth; isolated temp DATA_DIR)
python tests/test_saas_backend.py
# Windows: .\venv\Scripts\python.exe tests\test_saas_backend.py

# Automated browser E2E (mocked Kie/email/Stripe/OAuth, isolated server on :5566)
python tests/e2e_server.py          # terminal 1, leave running
python tests/ui_e2e.py              # terminal 2 (Chromium; E2E_BROWSER=firefox for Firefox)

# Headed desktop walkthrough in the 2/3 browser + 1/3 panel layout (CURRENT STEP banner)
python tests/desktop_walkthrough.py # terminal 2, with e2e_server.py running

# Existing quick UI smoke (mocked Kie server on :5555, 80 checks)
python tools/playwright_server.py   # terminal 1
python tools/ui_check.py            # terminal 2

# Opt-in real Kie smoke test (spends ~$0.09 on one real 8K generation)
$env:LIVE_KIE_SMOKE = "1"; python tests/live_kie_smoke.py  # Windows PowerShell
```

**40 backend tests** cover: config/pack pricing, CSRF, registration/login/logout, public catalog
without internal economics, admin spoofing (reserved admin email, `@oauth.local`,
mass-assignment, session flag injection, forged cookie, all admin endpoints, OAuth admin claim)
and admin guard, per-pack margin math, user management + ledgers, full generation/watermark/
refund/expiry flow (free-trial uploads removed after Kie accepts them; paid/admin full-res
original + 8K master kept temporarily for 14 days; local `/file` serving and 14-day cleanup),
HEIC upload conversion, password change + session revocation, password policy and branded emails,
email password reset (mocked), Google OAuth state + admin-claim block, GitHub OAuth flow +
verified-email selection/placeholder fallback, Facebook OAuth flow/exchange, Instagram OAuth
flow/exchange (including Instagram's nested token response), X/TikTok PKCE and placeholders,
Stripe checkout/confirm/signed webhook idempotency + metadata/amount-mismatch rejection + receipt
once, disposable-domain/canonical-email/IP/device/subnet abuse controls (lifetime account and
free-trial caps, device-trial signup blocks, OAuth signup IP limits, device token mismatch),
failed free-trial counter release + OAuth verified-email auto-link guard + `next` redirect
and non-object JSON rejection, auth login/sign-up/password-reset rate limits, security headers
and API `Cache-Control: no-store`,
Cloudflare `CF-Connecting-IP` real-IP extraction behind the proxy,
Turnstile CAPTCHA on sign-up/free trial (not
paid), admin 2FA setup/enable/login/replay rejection/recovery codes/regenerate/disable/non-admin
denial, thumbnails (upload, ETag/304, Kie fallback), saved edit recipes + ownership + limits,
direct-CDN source URLs for clean images, account JSON export + cascaded self-delete, moderation
pre-check + Kie policy failure classification/filter/stats, and Stripe Customer/Tax/Portal/
admin refund + token clawback + idempotent refund record. New tests cover public landing SEO
meta/JSON-LD/robots/sitemap/OG assets, first-party analytics events + admin funnel/source/daily
aggregation + analytics disable switch, email verification (gate, resend invalidation, single-use
token, unlock), pending-checkout deletion guard, and tax-inclusive receipt formatting.

**Automated Playwright E2E (`tests/ui_e2e.py`)** runs against `tests/e2e_server.py`, which uses an
isolated temp DB, mocked Kie responses, captured email (no real SMTP), fake Stripe checkout/portal
redirects, and fake OAuth credentials. **175 checks** pass in both Chromium and Firefox covering:
public/legal/contact/report-abuse pages, copy-email, generic password-reset request messaging,
invalid verification links, OAuth provider buttons and start redirect, Do Not Track analytics
suppression, public showcase API/media, sign-up validation, email verification banner + resend +
single-use verify link + free-trial unlock and watermark enforcement (including unverified
free-trial blocking and watermarked PNG download), full password reset (weak/mismatch/single-use/
old-password-rejected/new-password-login), paid generation + watermark toggles, compare lightbox,
editor rotation (37°), crop presets, custom-size validation, 1080×1080 export with no black corners,
save-to-History, thumbnail-only History loading, saved-edit re-download/delete, non-admin `/admin`
denial, Billing pack cards/checkout/portal redirects and cancel notice, landing pack-intent
highlight on Billing, account export JSON, sign-out-other-devices session revocation, password
change, account deletion (cancel/wrong-password/success), admin overview/users/add-tokens/ledger/
generations filter/purchases/analytics/showcase approval + promo watermark/2FA enable, challenge,
wrong-code rejection, recovery-code login and disable, 390px mobile overflow checks across app
pages, and basic alt-text/accessible-name checks. `tests/desktop_walkthrough.py` additionally runs
a headed Firefox walkthrough in the 2/3-screen layout with a `CURRENT STEP` banner in the 1/3 panel.

**Existing quick UI smoke (`tools/ui_check.py`)**: **80 checks** passing against
`tools/playwright_server.py` (public landing/viewer/testimonials, auth sign-up/login controls,
mobile upload retry + Brave fallback, showcase submission/admin approval/watermark/feature, Firefox
anchors/no overflow). Earlier editor checks also verified 37°/90°/−27° rotations with zero dark
border pixels, presets, custom dimensions and Cancel.

**Real Kie smoke test** (`tests/live_kie_smoke.py`, opt-in): latest live paid clean generation on
an isolated temp DATA_DIR completed in **152.9s** with a **76,648,546-byte, 9984×6656 PNG**.
All 26 checks passed: token reserved before Kie call, paid/unwatermarked result, EXIF-stripped
original + full-size result stored under `media/temp`, 14-day media expiry, local `/file` serving
matched Content-Length and PNG dimensions, `/source` returned a signed Kie CDN URL that served
PNG bytes, `/history` listed it, and no loose image files sat at the data root. Earlier real smoke
also verified the free watermarked proxy path (93s render; 127 MB 9984×6656 PNG). Live Kie tests
cost ~$0.09 per image.

---

## Privacy & security notes

- **Temporary full-resolution media for paid/admin generations; Kie-only for free trials.** Source
  photos and generated results are processed and hosted by Kie.ai (media 14 days, logs up to 2
  months). For paid/admin generations, 8image also stores the EXIF/GPS-stripped original and the
  raw 8K PNG in `DATA_DIR/media/temp` for 14 days, then deletes them automatically; failed
  generations are deleted immediately and free-trial uploads are deleted once Kie accepts them.
  8image keeps Kie task IDs, metadata, saved crop/rotation recipes, and a small JPEG preview
  thumbnail BLOB in SQLite. Approved showcase entries are copied into permanent showcase storage
  and published under the showcase terms.
- **History ends after 14 days**, matching Kie. Users are told to download anything they want to
  keep. Thumbnails are deleted on expiry; saved edit recipes become unusable with the source.
- Passwords are hashed with scrypt; sessions are signed HttpOnly/SameSite=Lax cookies with
  server-side versioning. OAuth access tokens are never stored.
- CSRF token required on state-changing API calls; Stripe webhook verified by signature.
- Uploads are validated by magic bytes + size and converted safely when HEIC/HEIF; filenames are
  sanitized and only kept as metadata.
- Admin access is DB-role-only, guarded at the blueprint level, and cannot be claimed by
  registration or OAuth. Admin addresses and internal OAuth placeholders are reserved. Admin 2FA
  is TOTP-based; recovery codes are stored as keyed HMAC-SHA256 hashes. (TOTP secret is stored in the local
  SQLite DB — protect DB backups.)
- Free-trial abuse protections: Turnstile on sign-up/free trial, disposable-domain block, canonical
  email dedupe, persistent lifetime caps (**2 accounts and 2 free-trial images per IP**, **2
  accounts and 2 free-trial images per device**), new-account blocks once a device has spent a free
  generation, rolling 24h per-subnet velocity caps, and a browser device fingerprint (canvas/WebGL/
  UA digest hashed in-browser and again with `SECRET_KEY` server-side; client-supplied values are
  never trusted for anything except this counter, and the fingerprint is required for free credits).
  `abuse_events` keeps counters across account deletion so limits cannot be reset by re-registering.
  CAPTCHA tokens are verified server-side with Cloudflare and fail closed. When SMTP is configured,
  email/password accounts must verify their email before spending free-trial credits (verification
  tokens are hashed and single-use). Paid tokens, paid generations and admin generations bypass
  all free-trial gates. Optional OpenAI moderation receives a downscaled copy of uploads; provider
  failures fall through to Kie's safety filter.
- **Analytics privacy:** first-party and cookie-less. The browser stores a random visitor ID and
  first-touch campaign parameters in `localStorage` (no cookies); events store page path,
  event name, referrer host, UTM values and an optional user id — never the IP address or any
  device fingerprint (the device hash used for free-trial limits lives only in the user/abuse
  tables, never in analytics). Do Not Track browsers are not tracked, and `analytics_events.user_id` is set
  to NULL when an account is deleted. There are no third-party scripts, pixels or ad trackers.
- Legal pages are templates; have counsel review them and add your entity details before launch.
- `.env`, `instance/`, `frontend/dist/`, `venv/`, `results/` and logs are git-ignored.
- Admin APIs never expose password hashes or OAuth tokens.

---

## Launch readiness (after this pass)

Implemented in the latest pass:

- **Public landing page** at `/` for logged-out visitors: real before/after slider samples
  (generated with Kie from Unsplash photos), how-it-works, features, live pricing table with pack
  CTAs that carry the chosen pack through sign-up to Billing, FAQ, final CTA and footer links to
  Contact / Report abuse / legal pages.
- **SEO & social basics:** OG/Twitter card metadata, 1200×630 share image (`/og-image.png`),
  route-aware canonical URLs and `noindex` for app routes injected server-side from
  `PUBLIC_BASE_URL`, JSON-LD (`WebSite`, `SoftwareApplication` + pack offers, `FAQPage`),
  `/robots.txt`, `/sitemap.xml` and `/site.webmanifest`.
- **Privacy-friendly analytics:** first-party, cookie-less events with first-touch UTM/referrer
  capture; server-side signup/generation/checkout/purchase events; Admin → Analytics funnel,
  daily chart, sources and top pages; Do Not Track respected.
- **Email verification:** verification emails + `/verify-email` page + resend/refresh banner;
  free trial gated until verified when SMTP is configured (paid tokens/admin never gated).
- **Contact/report abuse:** public `/contact` and `/report-abuse` pages with prefilled mailto
  drafts and a copy-email action; footer links everywhere.
- **Operational edges:** account deletion blocked while a recent Stripe Checkout is pending;
  receipt emails now include subtotal, tax and total paid when Stripe Tax is on.
- Earlier passes: CAPTCHA + disposable-domain + IP free-trial controls, admin TOTP 2FA with
  recovery codes, Stripe Customer Portal + Tax + admin refunds/clawback/webhook sync, self-service
  export/delete, saved edit recipes, OpenAI moderation + Kie policy classification, SQLite
  preview thumbnails and direct Kie CDN download for clean results.

**Still needed before/around launch (keep it small — the goal is the first paid customer):**

1. **Live provider verification (manual/human-input items):** Production already has Stripe,
   SMTP, Turnstile and Google/GitHub/X/TikTok OAuth configured (Facebook/Instagram are disabled).
   Verified so far: live Kie generation on an isolated run, live TikTok production login,
   production read-only health/SEO/asset/security checks, production browser smoke checks
   (landing, auth screens, OAuth buttons, Turnstile widget, mobile layout), and the mocked
   Stripe/SMTP/Google/GitHub/X/Facebook/Instagram paths. Still require human input: a real Stripe
   checkout + webhook + Customer Portal + refund (including `charge.refunded`), real SMTP
   verification/reset/receipt delivery, and real Google/GitHub/X OAuth logins. Configure
   Facebook/Instagram OAuth only if wanted, and enable admin TOTP 2FA on the production account.
2. **Legal/business paperwork (must):** lawyer review of Terms/Privacy/Refunds/Acceptable Use,
   fill in legal entity/address/jurisdiction/contact, confirm refund/tax wording, Stripe account
   business verification, and a monitored support inbox that receives `support@8thfloorhq.com`
   (the contact/abuse pages open mailto drafts to it).
3. **Deployment basics (must):** a real domain + HTTPS host, a process supervisor (systemd /
   Windows service / Docker), automated SQLite DB + media backups (`deploy/8image-backup` snapshots
   the DB, `.env`, temporary paid/admin media and permanent showcase media), uptime/error alerting,
   and a tested restore. A single process on one VPS is enough.
4. **Search & social launch checks (cheap, 10 minutes):** verify the domain in Google Search
   Console and submit `https://your-domain.com/sitemap.xml`; run the live URL through Facebook
   Sharing Debugger / LinkedIn Post Inspector / X card validator; confirm the canonical/OG URLs
   show your production domain (they come from `PUBLIC_BASE_URL`). Share UTM-tagged links
   (`?utm_source=...&utm_medium=...&utm_campaign=...`) so Admin → Analytics shows which channel
   produces signups and payments.
5. **First-customer conversion assets (should, cheap):** once you have real customers, add short
   testimonials and more real before/after examples (the current three samples are genuine Kie
   outputs from Unsplash photos); publish 2–3 short before/after clips or a launch post; consider a
   simple share button on the landing page. Don't fabricate testimonials or usage counts.
6. **Only if the funnel shows demand:** launch promo codes/coupons (Checkout currently
   `allow_promotion_codes=False` because fulfilment validates the pack subtotal), email-capture
   list, referral credits, paid ads. Check Admin → Analytics first to see visitor → signup →
   generated → paid conversion.
7. **Operations polish (should):** reconcile interrupted/pending Stripe purchases from the
   Purchases tab, handle Stripe disputes/chargebacks, and monitor SMTP bounce/complaint rates.
   Admin password still changes via `.env` + restart (which revokes sessions); no admin password UI
   is planned until needed.
8. **Deliberately deferred (only after revenue):** Postgres/Redis/queue/multi-instance,
   Kie `callBackUrl` webhooks, object storage/CDN for originals, saved edited-results as actual
   image files (recipe-based edits are implemented), thumbnails beyond SQLite, full CRM,
   subscriptions, localisation, advanced accessibility audit, admin demotion/multi-admin roles,
   full PWA/offline support.

---

## Production deployment

The live instance runs at **https://image.8thfloorhq.com** behind Cloudflare
(proxied DNS + Cloudflare Tunnel). The Flask/Waitress app binds
`127.0.0.1:8230`; there is no public inbound port on the origin. `deploy/` holds
the reference files used on that box — adapt paths and user names for your
host:

| File | Purpose |
| --- | --- |
| `deploy/8image.service` | systemd unit: dedicated `8image` user, loopback-only port, sandbox (`ProtectSystem=strict`, `ProtectHome=yes`, write access only to the data dir, which holds the DB + log, `MemoryMax=6G`, `UMask=0077`) |
| `deploy/deploy.sh` | pull `main`, install Python deps, `npm ci && npm run build`, restart via `vsudo`/`sudo`, poll `/api/health` |
| `deploy/8image-backup` | daily root-only SQLite online backup, `.env` copy and incremental hardlinked media snapshot (temporary masters + permanent showcase files); keeps the 14 newest of each |
| `deploy/logrotate-8image` | daily app-log rotation, 14 compressed copies |

The reference layout is `/srv/8image/app` (checkout), `/srv/8image/venv`
(Python 3.12), `/srv/8image/instance` (`DATA_DIR`), and
`/srv/8image/app/.env` (`root:8image` `0640`, never committed). On the live box
the backup script runs from `/usr/local/sbin/8image-backup` via
`/etc/cron.d/8image-backup` and writes to `/var/backups/8image/`.

Key production env values behind a single trusted proxy:

```dotenv
PUBLIC_BASE_URL=https://image.8thfloorhq.com
SAAS_MODE=1
HOST=127.0.0.1
PORT=8230
TRUST_PROXY=1
COOKIE_SECURE=1
DATA_DIR=/srv/8image/instance
```

Keep the origin off the public internet (Cloudflare Tunnel, or Nginx/Caddy on
loopback) and forward the original `Host` / `X-Forwarded-*` headers so canonical
URLs, OAuth redirects, Stripe return URLs and email links use the public origin.
Point a proxied DNS name at the tunnel (or reverse proxy) and map it to
`http://127.0.0.1:8230`.

Operational notes:

- The admin account is seeded from `.env` (`ADMIN_EMAIL` / `ADMIN_PASSWORD`);
  change the password, keep `.env` restricted, and enable TOTP 2FA in
  **Admin → Security** immediately after first login.
- **TikTok Login Kit is approved and live** for the production app **8image** (live since
  Dec 28, 2026). The production `TIKTOK_CLIENT_KEY` / `TIKTOK_CLIENT_SECRET` live only in
  `/srv/8image/app/.env` (never commit them). When rotating them, back up `.env`, update both
  values, restart `8image.service`, and verify `/api/auth/oauth/tiktok/start` redirects with the
  production client key and `disable_auto_auth=1`. Keep TikTok's URL-prefix verification file in
  `frontend/public/` so frontend rebuilds preserve it.
- Cloudflare proxies wait up to **100 s** for an origin response. Free-trial
  (watermarked) results are fetched from Kie and watermarked before the first
  byte is returned; a live test took 34.6 s to first byte (67 s render, 65.5 MB
  PNG, 190 s total download). If Kie's CDN is slow this can hit Cloudflare's
  100 s limit — watch the app log for slow fetches. Clean (paid) downloads go
  directly from Kie's CDN and bypass the proxy.
- Configure SMTP, Turnstile and Stripe keys to activate email verification,
  CAPTCHA and payments; until Stripe is configured the Billing page shows
  "Payments aren't live yet". Back up the SQLite DB, `.env` and the media
  directory (the backup script snapshots all three; permanent showcase media
  lives in `instance/media/showcase`). To restore: stop the service, copy the
  chosen DB backup over `instance/8image.db`, restore the matching media
  snapshot into `instance/media` if needed, fix ownership/permissions, start the
  service and check `/api/health`.
- `deploy/deploy.sh` uses `vsudo` when present and falls back to `sudo`;
  override with `SUDO_CMD` if your host needs something else.

---

## Troubleshooting

- **`KIE_API_KEY is not configured`** — set it in `.env` and restart.
- **Kie 402 / 433** — Kie balance or API-key spend cap exhausted; top up/raise the cap. User quota
  is refunded when a generation cannot start.
- **Kie 429** — submission pacing/rate limit; limiter retries with backoff. Sustained 429s mean
  it's time to request a higher Kie rate limit.
- **HEIC upload fails** — ensure `pillow-heif` is installed (`pip install -r requirements.txt`)
  for server-side conversion; the browser fallback uses `heic2any` from the built bundle.
- **"This image has expired" (410)** — images are only available for 14 days (Kie retention).
  Download anything you want to keep before then.
- **"Could not download this image from Kie.ai right now" (502)** — transient Kie CDN issue; retry.
  The generation is not marked expired by this error.
- **Generation timed out** — exceeded `GENERATION_TIMEOUT_SECONDS` (480s); token/free credit is
  refunded automatically. Check Kie logs for the task ID.
- **Payments aren't live yet** — add `STRIPE_SECRET_KEY` (and `STRIPE_WEBHOOK_SECRET`), restart.
  Local webhook: `stripe listen --forward-to http://127.0.0.1:5000/api/stripe/webhook`.
- **Webhook 400 invalid signature** — `STRIPE_WEBHOOK_SECRET` must match the endpoint's signing
  secret exactly.
- **OAuth button disabled / redirect_uri_mismatch** — add the provider keys, restart, set
  `PUBLIC_BASE_URL` to the exact public origin, and register
  `<PUBLIC_BASE_URL>/api/auth/oauth/<provider>/callback`.
- **TikTok says “8image (Sandbox)” / only Sandbox target users can sign in** — the server still
  has Sandbox credentials in `.env`; install the production Client key/secret, restart, and
  confirm `/api/auth/oauth/tiktok/start` redirects with the production `client_key`. Sandbox and
  production `open_id`s differ, so the production login creates a new linked account.
- **TikTok auto-approves without showing the consent screen** — make sure the TikTok authorize
  URL sends `disable_auto_auth=1`; this repo always includes it so the profile-info grant is
  shown explicitly.
- **Forgot-password email not arriving** — SMTP isn't configured or credentials are wrong; the
  reset page says so when email is disabled. Check `DATA_DIR/8image-log.txt` for SMTP errors.
- **"Admins only" / no Admin tab** — the signed-in user is not `is_admin`. Use the seeded admin
  account (email/password only; admins cannot be reached through OAuth).
- **Server stops when browser closes / stays running** — check `SAAS_MODE`: `0` = local-only
  auto-shutdown, `1` = SaaS mode (stays running).
- **Port 5000 already in use** — stop the old process (`stop.bat` or your process manager) or set
  `PORT`.
- **Frontend build not found** — `cd frontend && npm install && npm run build`.
- **SQLite `database is locked`** — usually a long manual transaction; WAL + 15s busy timeout are
  enabled. Don't run two server processes against the same `DATA_DIR`.
- **Upload too large** — default limit is 50 MB (`MAX_UPLOAD_MB`), matching Kie's per-reference
  limit.

---

## License & acknowledgements

- **License:** [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0). You are free to
  use, modify and self-host 8image; if you run a modified version as a network service, the AGPL
  requires you to make the corresponding source available to your users. See [LICENSE](LICENSE)
  for the full terms.
- Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) and
  [SECURITY.md](SECURITY.md).
- Powered by [Kie.ai](https://kie.ai) and Google's **Nano Banana 3** model.
- Space Grotesk font included under the SIL Open Font License (`assets/fonts/OFL.txt`).
- Logo artwork generated with Nano Banana 3 via `tools/generate_logo.py`; see
  `assets/logo-candidates/manifest.json` for prompts and task IDs.
- Landing sample source photos are from Unsplash and were enhanced with 8image; several
  README images are demo recordings of the running app.
- Brand: [8thfloorhq.com](https://8thfloorhq.com).
