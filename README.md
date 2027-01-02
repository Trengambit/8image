<p align="center">
  <img src="8image.png" alt="8image logo" width="140" />
</p>

<h1 align="center">8image</h1>

<p align="center">
  <strong>Enhance a phone photo to 8K. Frame it, straighten it and download a full-resolution PNG.</strong>
</p>

<p align="center">
  <img alt="Python" src="https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white" />
  <img alt="Flask" src="https://img.shields.io/badge/Flask-3.x-000000?logo=flask&logoColor=white" />
  <img alt="React" src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black" />
  <img alt="Vite" src="https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white" />
  <img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind-3-06B6D4?logo=tailwindcss&logoColor=white" />
  <img alt="Stripe" src="https://img.shields.io/badge/Stripe-Checkout-635BFF?logo=stripe&logoColor=white" />
  <img alt="SQLite" src="https://img.shields.io/badge/SQLite-3-003B57?logo=sqlite&logoColor=white" />
  <a href="LICENSE"><img alt="License: AGPL-3.0" src="https://img.shields.io/badge/License-AGPL_3.0-blue.svg" /></a>
  <a href="https://github.com/Trengambit/8image/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Trengambit/8image/actions/workflows/ci.yml/badge.svg" /></a>
</p>

<p align="center">
  <picture>
    <source type="image/webp" srcset="assets/readme/hero-before-after.webp" />
    <img src="assets/readme/hero-before-after.gif" alt="Before and after: real Community photos — Towers and storm clouds, The hand, Shores of Limassol, The domed church, Emerald river valley, Fountain spray, Yellow 4×4 and Stadium under glass — original photos and creators' final edits, enhanced by 8image" width="420" />
  </picture>
</p>

<p align="center">
  <a href="https://image.8thfloorhq.com"><strong>Try 8image</strong></a>
  &nbsp;·&nbsp; <a href="https://image.8thfloorhq.com/showcase">Community photos</a>
  &nbsp;·&nbsp; <a href="https://image.8thfloorhq.com/help">Help &amp; tutorials</a>
  &nbsp;·&nbsp; <a href="#quick-start">Run it locally</a>
</p>

---

## Contents

- [Overview](#overview)
- [Demo](#demo)
- [Pricing & unit economics](#pricing--unit-economics)
- [What's included](#whats-included)
- [Kie.ai limits, concurrency & scaling](#kieai-limits-concurrency--scaling)
- [Architecture](#architecture)
- [Requirements](#requirements)
- [Quick start](#quick-start)
- [Configuration reference](#configuration-reference)
- [OAuth setup](#oauth-setup)
- [Stripe setup](#stripe-setup)
- [API reference (summary)](#api-reference-summary)
- [Database schema](#database-schema)
- [Testing](#testing)
- [Privacy & security notes](#privacy--security-notes)
- [Launch readiness](#launch-readiness)
- [Production deployment](#production-deployment)
- [Troubleshooting](#troubleshooting)
- [License & acknowledgements](#license--acknowledgements)

---

## Overview

8image is a self-hosted photo enhancement app for phones and desktops. It sends a photo
to [Kie.ai](https://kie.ai/nano-banana-3) for enhancement with Nano Banana 3, then lets the
photographer crop, straighten and brand the result. The browser previews each change.
The server renders the download from the clean 8K PNG.

- **Try it.** New accounts can get up to two free watermarked enhancements, subject to
  [verification and trial limits](#token-free-trial--watermark-policy). The free result
  has a direct **Download**. Prepaid packs start at $1 for two tokens. One paid enhancement
  costs one token, with no subscription.
- **Find your photo.** Choose **Enhance to 8K**. Once the upload is accepted, **My photos**
  opens automatically. The new photo appears first and updates when it’s ready.
- **Edit a paid or admin photo.** Choose **Edit**. In **Crop**, pick a shape,
  drag the photo under the frame or pinch to zoom. **Full resolution** shows the pixels
  you'll keep. A 6144 × 8192 image gives you a 6144 × 7680 portrait at 4:5. In **Adjust**,
  drag the ruler to straighten the image or correct perspective. **Brand** adds optional
  text or a logo. The [editor guide](#generator--editor) covers gestures and keyboard controls.
- **Download.** Choose **Download** under the photo for the untouched 8K PNG or your
  saved version. If there’s a draft, review it and choose **Save & download**. In the editor,
  **Finish → Save photo** also offers **Other versions** for **Original photo** and
  **Enhanced 8K**. Tap, hover over or focus a **?** for help.
- **Keep or share.** Private photos are available for [14 days](#my-photos--retention).
  Choose **Share with Community** directly on an eligible photo, review the terms and
  confirm only if you want to share. Approved [Community](#community) posts make the original, enhanced 8K
  and unbranded final edit public for reuse. Every four approved customer posts earn one token.
- **Host it.** Flask and Waitress serve a React app and a SQLite-backed API. Stripe Checkout
  handles prepaid packs. SMTP, social sign-in, Turnstile and pre-upload moderation are optional.
  Start with [local setup](#quick-start) or see [production deployment](#production-deployment).

The [Help hub](https://image.8thfloorhq.com/help) includes desktop and mobile walkthroughs,
a searchable control reference and troubleshooting. The [plain-text guide](frontend/public/help/8image-help-guide.txt)
and [recording instructions](tools/help_media/README.md) are in this repository.

---

## Demo

### Crop and straighten on a phone

<p align="center">
  <a href="https://image.8thfloorhq.com/help#demo-mobile-editor"><img src="assets/readme/screenshot-crop.png" alt="Crop on a phone with a 4:5 portrait frame and a full-resolution output of 6144 × 7680 pixels" width="260" /></a>
  &nbsp;
  <a href="https://image.8thfloorhq.com/help#demo-mobile-editor"><img src="assets/readme/screenshot-adjust.png" alt="Adjust on a phone showing the ruler for straightening the photo" width="260" /></a>
</p>

Start with a 6144 × 8192 photo. Choose **Crop → Portrait (4:5)** and drag the photo
under the frame to choose which 6144 × 7680 pixels to keep. Tap **Crop** again to
hide the controls and see more of the photo. Tap **Adjust → Rotate** and drag the
ruler to level the horizon. [Watch the phone walkthrough](https://image.8thfloorhq.com/help#demo-mobile-editor).

### Explore the public site

Drag the divider on the [landing page](https://image.8thfloorhq.com) to compare a photo
before and after enhancement. Use the arrows or tap a thumbnail to change the example.
Open a photo for a full view, or browse the [Community](https://image.8thfloorhq.com/showcase)
to download the creator’s edit.

<p align="center">
  <picture>
    <source type="image/webp" srcset="assets/readme/workflow.webp" />
    <img src="assets/readme/workflow.gif" alt="Browsing 8image from the landing page to a Community photo comparison" width="820" />
  </picture>
</p>

### Before & after

These eight examples are a snapshot of the [Community](https://image.8thfloorhq.com/showcase).
Each row pairs a downscaled original with the creator’s final edit, without personal branding.
Open a post to download the full edit, original or enhanced 8K without signing in.

Admins choose the landing carousel and [detail spotlights](#detail-spotlights) independently
of the newest-first Community feed. The carousel can mix published posts with the nine
[built-in samples](frontend/public/samples). The [admin guide](#admin-panel)
explains how to change the selection.

| Before | After (final edit) |
| --- | --- |
| <img src="assets/readme/showcase-towers-before.webp" alt="Towers and storm clouds — original photo before enhancement (Community post)" width="260" /> | <img src="assets/readme/showcase-towers-after.webp" alt="Towers and storm clouds — creator's final edit after 8image enhancement (Community post)" width="260" /> |
| <img src="assets/readme/showcase-hand-before.webp" alt="The hand, sharp down to the palm lines — original photo before enhancement (Community post)" width="260" /> | <img src="assets/readme/showcase-hand-after.webp" alt="The hand, sharp down to the palm lines — creator's final edit after 8image enhancement (Community post)" width="260" /> |
| <img src="assets/readme/showcase-shores-before.webp" alt="Shores of Limassol — original photo before enhancement (Community post)" width="260" /> | <img src="assets/readme/showcase-shores-after.webp" alt="Shores of Limassol — creator's final edit after 8image enhancement (Community post)" width="260" /> |
| <img src="assets/readme/showcase-church-before.webp" alt="The domed church, clean in the summer sun — original photo before enhancement (Community post)" width="260" /> | <img src="assets/readme/showcase-church-after.webp" alt="The domed church, clean in the summer sun — creator's final edit after 8image enhancement (Community post)" width="260" /> |
| <img src="assets/readme/showcase-emerald-before.webp" alt="Emerald river valley — original photo before enhancement (Community post)" width="260" /> | <img src="assets/readme/showcase-emerald-after.webp" alt="Emerald river valley — creator's final edit after 8image enhancement (Community post)" width="260" /> |
| <img src="assets/readme/showcase-fountain-before.webp" alt="Fountain spray, crisp against the shade — original photo before enhancement (Community post)" width="260" /> | <img src="assets/readme/showcase-fountain-after.webp" alt="Fountain spray, crisp against the shade — creator's final edit after 8image enhancement (Community post)" width="260" /> |
| <img src="assets/readme/showcase-jeep-before.webp" alt="Yellow 4×4, pulled out of the shade — original photo before enhancement (Community post)" width="260" /> | <img src="assets/readme/showcase-jeep-after.webp" alt="Yellow 4×4, pulled out of the shade — creator's final edit after 8image enhancement (Community post)" width="260" /> |
| <img src="assets/readme/showcase-stadium-before.webp" alt="Stadium under glass, from glare to detail — original photo before enhancement (Community post)" width="260" /> | <img src="assets/readme/showcase-stadium-after.webp" alt="Stadium under glass, from glare to detail — creator's final edit after 8image enhancement (Community post)" width="260" /> |

### Detail spotlights

These twelve close-ups show the original on the left and the final edit on the right.
They use downscaled previews like the [landing page](https://image.8thfloorhq.com/#details).
The live selection can change as admins curate new posts.

<table>
<tr>
<td width="50%" valign="top">
<img src="assets/readme/detail-01-car.webp" alt="Detail spotlight 01 — The car, rebuilt in crisp detail: original (left) and enhanced (right) crops" width="420" />
<br /><strong>01 · The car, rebuilt in crisp detail</strong>
<br />A soft, low-resolution street photo becomes a glossy black sedan — clean chrome, crisp headlights and a readable license plate.
<br /><em>Source: Customer result</em>
</td>
<td width="50%" valign="top">
<img src="assets/readme/detail-02-offroad-tire.webp" alt="Detail spotlight 02 — Off-road tire, every tread block sharp: original (left) and enhanced (right) crops" width="420" />
<br /><strong>02 · Off-road tire, every tread block sharp</strong>
<br />A close crop of the yellow off-roader&#x27;s wheel: the chunky tread blocks, sidewall lettering and rim edge were smeared in the original and now stand out cleanly.
<br /><em>Source: VD</em>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="assets/readme/detail-03-street-signs.webp" alt="Detail spotlight 03 — Street signs come into focus: original (left) and enhanced (right) crops" width="420" />
<br /><strong>03 · Street signs come into focus</strong>
<br />A blurry roadside cluster — laundry sign, 40 km/h limit and AH17 route shield — sharpens until each letter and number reads clearly.
<br /><em>Source: H</em>
</td>
<td width="50%" valign="top">
<img src="assets/readme/detail-04-tower-block.webp" alt="Detail spotlight 04 — A dull tower block, rebuilt in color: original (left) and enhanced (right) crops" width="420" />
<br /><strong>04 · A dull tower block, rebuilt in color</strong>
<br />Haze and grain lift off the high-rise: rich facade colors return, windows line up crisply and the overcast sky gains depth.
<br /><em>Source: Vej</em>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="assets/readme/detail-05-wildflowers.webp" alt="Detail spotlight 05 — Tiny wildflowers in the grass: original (left) and enhanced (right) crops" width="420" />
<br /><strong>05 · Tiny wildflowers in the grass</strong>
<br />A soft tangle of grass resolves into individual blades, with a tiny yellow wildflower sharp and easy to spot.
<br /><em>Source: H</em>
</td>
<td width="50%" valign="top">
<img src="assets/readme/detail-06-winter-branches.webp" alt="Detail spotlight 06 — Winter branches in falling snow: original (left) and enhanced (right) crops" width="420" />
<br /><strong>06 · Winter branches in falling snow</strong>
<br />A murky, flat snow scene gains contrast and detail: dark bark, scattered snowflakes and fallen limbs stand out clearly.
<br /><em>Source: Vej</em>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="assets/readme/detail-07-arena-banner.webp" alt="Detail spotlight 07 — Arena banner and crowd, pulled out of the dark: original (left) and enhanced (right) crops" width="420" />
<br /><strong>07 · Arena banner and crowd, pulled out of the dark</strong>
<br />A dim, muddy arena photo opens up: the red PLACE OF POSITIVE ENERGY lettering reads cleanly and thousands of faces emerge from the shadows.
<br /><em>Source: VD</em>
</td>
<td width="50%" valign="top">
<img src="assets/readme/detail-08-arena-performers.webp" alt="Detail spotlight 08 — Arena performers, sharp under the lights: original (left) and enhanced (right) crops" width="420" />
<br /><strong>08 · Arena performers, sharp under the lights</strong>
<br />A close-up from the arena floor: the performers were soft, dark figures in the original; now their costumes, poses and the packed stands behind them read clearly.
<br /><em>Source: VD</em>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="assets/readme/detail-09-buddha.webp" alt="Detail spotlight 09 — The golden Buddha, sharp in the shrine: original (left) and enhanced (right) crops" width="420" />
<br /><strong>09 · The golden Buddha, sharp in the shrine</strong>
<br />Deep in a rock shrine, the gilded Buddha is soft and noisy in the original. Enhanced, its face, robe folds and the rows of small figurines behind it come into focus.
<br /><em>Source: H</em>
</td>
<td width="50%" valign="top">
<img src="assets/readme/detail-10-on-stage.webp" alt="Detail spotlight 10 — On stage, out of the haze and glare: original (left) and enhanced (right) crops" width="420" />
<br /><strong>10 · On stage, out of the haze and glare</strong>
<br />Smoke, stage lights and the crowd separate cleanly: the performer&#x27;s raised arms, faces and phone screens stand out through the haze.
<br /><em>Source: VD</em>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="assets/readme/detail-11-hiker.webp" alt="Detail spotlight 11 — The lone hiker, crisp against the clouds: original (left) and enhanced (right) crops" width="420" />
<br /><strong>11 · The lone hiker, crisp against the clouds</strong>
<br />On the rocky summit, the hiker was a soft dark silhouette in the original; now the cap brim, backpack folds and jacket edges read clearly against the clouds.
<br /><em>Source: VD</em>
</td>
<td width="50%" valign="top">
<img src="assets/readme/detail-12-rooftop-sign.webp" alt="Detail spotlight 12 — The rooftop sign, sharp enough to read: original (left) and enhanced (right) crops" width="420" />
<br /><strong>12 · The rooftop sign, sharp enough to read</strong>
<br />High on the building beside the fountain, a tiny red logo is an unreadable smudge in the original; enhanced, the Bachn lettering and its emblem are crisp.
<br /><em>Source: VD</em>
</td>
</tr>
</table>

### Screenshots

| Landing page | Help & tutorials | Community viewer |
| --- | --- | --- |
| <img src="assets/readme/screenshot-landing.jpg" alt="Landing page with the before-and-after carousel and links to try 8image or open Help" width="420" /> | <img src="assets/readme/screenshot-help.jpg" alt="Help and tutorials with phone and desktop walkthroughs" width="420" /> | <img src="assets/readme/screenshot-showcase.jpg" alt="Community viewer comparing the original and the creator’s unbranded edit" width="420" /> |

---

## Pricing & unit economics

These estimates use the default packs and cost assumptions in [config.py](config.py).
Each image uses an estimated 18 Kie credits at $0.005 each, or $0.09. Check the
[provider’s pricing](https://kie.ai/nano-banana-3) and [billing rules](https://docs.kie.ai/common-api/billing-and-failed-tasks)
for your account before setting prices. The paid Trial pack is separate from the free trial.

| Pack | Price | Tokens | $ / image | Savings vs Trial | Kie cost | Gross margin | Est. Stripe fee* | Net profit | Net margin† |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Trial | $1 | 2 | $0.500 | — | $0.18 | $0.82 (82.0%) | $0.33 | $0.49 | 49.1% |
| Starter | $5 | 15 | $0.333 | 33% | $1.35 | $3.65 (73.0%) | $0.45 | $3.21 | 64.1% |
| Creator | $10 | 40 | $0.250 | 50% | $3.60 | $6.40 (64.0%) | $0.59 | $5.81 | 58.1% |
| Growth | $20 | 90 | $0.222 | 56% | $8.10 | $11.90 (59.5%) | $0.88 | $11.02 | 55.1% |
| Pro | $50 | 250 | $0.200 | 60% | $22.50 | $27.50 (55.0%) | $1.75 | $25.75 | 51.5% |
| Studio | $200 | 1,200 | $0.167 | 67% | $108.00 | $92.00 (46.0%) | $6.10 | $85.90 | 43.0% |

\* The model assumes a processing fee of 2.9% + $0.30 per checkout
(`STRIPE_FEE_PERCENT` and `STRIPE_FEE_FIXED_CENTS`). Actual fees vary. Amounts in
the table are rounded separately.

† The last column divides the estimated amount left after Kie and payment processing
by the pack price. Admin also shows the margin as a share of revenue after payment
processing. These estimates exclude hosting, free enhancements, Community rewards,
refunds, tax and currency conversion.

Override `KIE_CREDITS_PER_IMAGE` and `KIE_CREDIT_USD_VALUE`, or set
`KIE_COST_PER_IMAGE_USD` directly, to update the admin estimates. Change the pack
catalog with `TOKEN_PACKS="1:2,5:15,10:40,20:90,50:250,200:1200"`. The server
determines each pack’s price and token count.

### Token, free-trial & watermark policy

- New accounts can receive **up to two free enhancements** (`FREE_GENERATIONS_PER_USER=2`).
  Email sign-up rejects disposable addresses, duplicate accounts (including Gmail aliases)
  and, when Turnstile is enabled, failed CAPTCHA challenges. With SMTP configured,
  email/password users must verify their address before spending free credits by default.
- **Trial limits** apply when granting and spending credits. A missing device token or
  an exhausted device or network allowance can leave a new account with zero credits.
  The account can still buy and spend paid tokens. The default rolling window is 30 days
  per IP and device, and 24 hours per subnet (/24 IPv4 or /48 IPv6). SQLite keeps the
  counters in `abuse_events` across account deletion and prunes them after 180 days by
  default. See the [configuration reference](#configuration-reference) for individual limits.
- **Free downloads** have a tiled `image.8thfloorhq.com` watermark. The in-app editor
  is unavailable for these photos.
- **Paid tokens are used before remaining free credits.** Paid and admin generations are always
  clean/unwatermarked (the backend ignores any legacy watermark flag); optional branding is added
  after generation inside the editor.
- If paid tokens reach zero, generation falls back to free trial credits (watermark forced on)
  before returning "out of credits".
- Quota is reserved atomically in SQLite before Kie is called, and **refunded exactly once** on
  upload/createTask failure, Kie failure, timeout or unexpected processing failure.
- **Admins have unlimited tokens** (`∞`) and are never charged.

---

## What's included

### Navigation and Help

The public landing page shows the before-and-after carousel, detail spotlights,
**Three steps to 8K**, the newest Community posts, pricing and an FAQ.
Links to `#how-it-works`, `#showcase` and `#pricing` open the corresponding section.
Choosing a pack carries it through sign-up or sign-in to **Tokens & billing**.
If you go back and choose **Try it free**, sign-up opens **New photo** instead.
[landing_demo.py](landing_demo.py) supplies the carousel and FAQ data for both the
initial page and the API. The visible FAQ and the `FAQPage` structured data share the
same questions and answers. [Help & tutorials](https://image.8thfloorhq.com/help)
has its own detailed guides.

| Destination | Where to find it |
| --- | --- |
| New photo | The signed-in app logo and `/` open the generator. Visitors see the landing page there. |
| My photos | `/history` shows the last 14 days of private generations. |
| Community | `/showcase` is public. Signed-in photographers can also view their posts and receipts here. |
| Account | Open the avatar menu or the mobile **Account** tab. `/account` opens **Profile & security**, and `/account?tab=help` links to guides and support. |
| Tokens & billing | The balance at the top opens `/account?tab=tokens`. Legacy `/billing` links open this tab and retain the chosen pack. |
| Home page | The avatar menu opens `/landing` with the public navigation and signed-in actions. |
| Help & tutorials | Visit `/help` for desktop and phone demonstrations with captions, transcripts and GIF fallbacks, a searchable control reference and troubleshooting. |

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
    an account is disabled or re-enabled (disabling and enabling both rotate the version, so an old
    copied cookie cannot come back after re-enable). A disabled user's live session stops working on
    the next request.
  - Forged/unsigned cookies are ignored; admin API responses are `Cache-Control: no-store`.
  - Production (`SAAS_MODE=1`) refuses to start with a missing, placeholder or short `SECRET_KEY`,
    or while the seeded admin still uses a known placeholder `ADMIN_PASSWORD` (choose a strong
    unique admin password regardless). Responses send `HSTS` (when served over HTTPS), `Content-Security-Policy`,
    `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and `Permissions-Policy`.
- **Password management:** `/account` → Profile & security lets users change or set a password
  (OAuth-only accounts can add one) and sign out all other browsers; their token ledger is in
  Account → Tokens & billing.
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
- **Optional transactional email:** verification links, password reset links, purchase receipts,
  and generation lifecycle emails (8K ready and expiry reminders) via any SMTP provider; contact
  and report-abuse form submissions also notify support by email when SMTP is configured. Receipts
  show subtotal, tax and total paid when Stripe Tax is used. Without `SMTP_HOST`/`SMTP_FROM`, no
  email is sent and the app keeps working.
- Login/sign-up/password-reset rate limiting by IP (and email for resets).
- **CAPTCHA and trial limits.** Configure both `TURNSTILE_SITE_KEY` and
  `TURNSTILE_SECRET_KEY` to challenge email sign-up and free generations. Paid
  generations skip the challenge. OAuth and email users share the same
  [trial limits](#token-free-trial--watermark-policy). Admin → Users shows each
  account’s sign-up IP and whether other accounts share its IP or device.
- **Admin two-factor authentication:** admins enable TOTP (RFC 6238) from **Admin → Security**.
  Setup shows a QR code and setup key; enabling returns 8 single-use recovery codes (hashed at
  rest). Admin login then requires a TOTP or recovery code; TOTP replay within the same 30s step
  is rejected and challenges are rate-limited (5 attempts / 10 minutes). Step-up actions (disable
  2FA, regenerate recovery codes) also reject replayed TOTP steps and are rate-limited; disabling
  requires the admin password plus a current TOTP/recovery code and revokes all other sessions.
  Set `RESET_ADMIN_2FA=1` for one restart only if both device and recovery codes are lost.
- **Self-service data controls:** `GET /api/account/export` downloads a JSON copy of profile,
  OAuth links, generation metadata, saved edits, purchases and token ledger; `POST
  /api/account/delete` permanently deletes the account after password (or `DELETE` confirmation
  for OAuth-only accounts) verification: account data, temporary full-resolution media, preview
  thumbnails, saved edits and pending Community submissions are removed. Approved Community posts
  remain public, and anonymized purchase/token-ledger rows (no direct account identifier) are
  retained for legal, accounting and chargeback/refund reconciliation. Admin accounts cannot be
  self-deleted. Deletion returns `409 pending_checkout` while a Stripe Checkout created in the
  last 25 hours is still pending, so a payment cannot be credited to a deleted account.
- **Contact and abuse reports:** public `/contact` and `/report-abuse` pages submit through a
  server-side form (rate-limited, stored in SQLite, forwarded/notified to support when email is
  configured, and confirmed in the UI to the sender). Community cards also have a public
  Report action; admins can review reports and edit post display names/captions.
- **Content moderation:** optional pre-upload OpenAI omni-moderation (`MODERATION_PROVIDER=openai`
  + `OPENAI_API_KEY`) uses a downscaled copy of the upload and rejects severe categories before
  quota is charged or Kie is called. Kie failure messages that look policy-related are classified
  as content rejections (generic message, full refund, `moderation_status=rejected`, visible to
  admins with a filter). Kie's own safety filter remains the second layer.

### Asynchronous generation pipeline

Choose a photo on **New photo**. When **Photo ready ✓** appears, tap the thumbnail
to inspect the photo or choose **Change photo** to replace it. **Enhance to 8K**
starts the job. When the server accepts the upload, **My photos** opens and shows
progress on the new card. You can leave the page while 8image renders. The card updates
automatically, including when you return to the tab or reconnect. A finished render
appears without waiting for the browser to retrieve the full 8K file.

1. `POST /api/enhance` validates auth, image format/size (JPEG/PNG/WebP/**HEIC/HEIF**, 50 MB
   default) and image dimensions from headers before decoding (max 20,000 px per side and 80 MP,
   with decompression-bomb protection), plus optional pre-upload moderation. It checks CAPTCHA
   for free-trial use when enabled, checks capacity (global + per-user in-flight limits), enforces
   the device/IP/subnet free-trial gates, and atomically reserves quota.
   In the browser, HEIC/HEIF uploads are first sent to `POST /api/convert-heic`, which converts them
   to a JPEG preview/upload file server-side with `pillow-heif` (EXIF orientation applied, max edge
   4096 px), so HEIC works identically in Chrome, Firefox, Safari and mobile browsers without a
   client-side WASM decoder. If a HEIC/HEIF file reaches `/api/enhance` directly, the server
   converts it to PNG for Kie as well.
2. The server stores the original in `media/temp/<id>/original.<ext>` with orientation applied
   and EXIF/GPS metadata stripped. It returns `202` with a processing generation. The request
   can finish before the background worker uploads the photo to Kie or obtains a task ID.
3. The worker submits the stored photo, pacing `createTask` calls at 18 per 10 seconds by
   default and retrying certain provider errors. It saves the task ID, discards the free-trial
   original after submission and polls `recordInfo`. On success it records reported credits
   and cost. Paid/admin results are also saved as `media/temp/<id>/result.png`. Free results
   stay with Kie. A policy refusal sets `moderation_status='rejected'` and refunds the quota.
4. When an authenticated owner (or admin) opens or downloads an image, `GET
   /api/generations/<id>/file` serves the stored local master when present (applying the watermark
   **on the fly** in memory if needed, using a tiled/repeated watermark for free-trial results)
   and otherwise resolves the task ID through Kie `recordInfo`
   and streams the result from Kie. Clean results can instead use `GET
   /api/generations/<id>/source`, which returns the signed Kie CDN URL to the owner; the browser
   then downloads directly from Kie's Cloudflare CDN (with automatic fallback to the stored local
   master or `/file`). No full-resolution bytes are stored in SQLite, and Kie input/output URLs are
   never persisted in the database.
   Free-trial results cannot be cropped or rotated in the app.
5. On restart, the worker can submit a processing row that still has its original and no
   task ID. It resumes polling rows that have a task ID. An interrupted submission with no
   original is eligible for failure and refund after a 30-second grace period. Tasks that
   exceed `GENERATION_TIMEOUT_SECONDS` (480 seconds by default) also fail and refund.

### My photos & retention
- The app uses a fixed **14-day** window for private photos. See the
  [Kie.ai documentation](https://docs.kie.ai/getting-started) for provider retention terms.
- 8image stores paid/admin full-resolution originals and 8K results in `DATA_DIR/media/temp` for
  **14 days** (deleted on failure, expiry, or account deletion), plus the Kie task ID, metadata,
  saved crop/rotation recipes, and a small preview thumbnail (JPEG, ≤`THUMBNAIL_MAX_DIM` = 1,280
  px) in SQLite. Free-trial media is not kept at full resolution by 8image. Approved Community
  posts use separate `media/showcase` storage and remain public after the private copies expire.
- **Thumbnails.** My photos uses `GET /api/generations/<id>/thumb?generate=1`. On a cache
  miss the server builds a preview from the local paid or admin master when available.
  For older results and free trials it can fetch the image from Kie. Trial thumbnails
  retain the tiled watermark. SQLite stores the EXIF-free preview, which the browser
  may cache privately for one day. Expiry and account deletion remove the stored thumbnails.
- **Original & compare:** paid/admin generations also keep the EXIF-stripped source original; the
  owner (or an admin) can view/download it at `GET /api/generations/<id>/original` and My photos'
  **Compare** button opens the before/after viewer with the original and the enhanced result.
- **Community status & credits:** paid/admin results show a pending/published/unpublished
  status chip in My photos. The card and **Finish** offer **Update Community post**
  while temporary files remain. My photos also displays
  the owner's quarter-credit progress (`showcase_credit` / `showcase_approved_total`).
- **Current edit recipe.** `POST /api/generations/<id>/edits` auto-saves one draft
  per paid/admin generation with `{label, preset_id, rotation, zoom, pan_x, pan_y, tilt,
  tilt_side, crop, export_mode, out_w, out_h}` and optional branding (`watermark` config with
  text, font, logo toggle, `logo_side`, etc.). The editor uses `export_mode: "max"` and
  derives `out_w` and `out_h` from the normalized crop and the full-resolution enhanced
  image. A preset supplies only the aspect ratio. The server reads the master header on save.
  Legacy output dimensions are optional hints, required only when an older result has no
  local master. The renderer always derives the final dimensions from the actual file.
  The renderer rounds each retained extent to the nearest pixel, rounding half pixels up.
  Rotation, zoom, pan and perspective preserve that pixel count. With no rotation, tilt
  or zoom, the crop copies the retained pixels without resampling.
  Existing Community files remain as published until the creator updates the post.
  Optional `pan_x` and `pan_y` store the position of
  a zoomed photo as a fraction of the available margin on each axis, from −1 to 1. Positive
  values move the photo right or down. Both default to 0 for a centred image and
  return to 0 at 1×. Saving again updates the single current recipe in place and clears any
  previous finalization. **Save photo** calls `POST /api/generations/<id>/finalize` to confirm
  that recipe without storing image bytes. `POST /api/generations/<id>/render` renders the
  **final** PNG from the clean full-resolution master. Adjustments use a single projective
  transform for rotation, zoom, pan and both perspective corrections, followed by Pillow branding
  using the current profile logo or the built-in infinity mark. A download request can choose
  the file format. It cannot change the confirmed recipe. Without a saved photo the endpoint
  returns `409 edit_not_finalized`. My photos renders the recipe over a thumbnail. Free-trial
  results cannot be cropped, rotated or edited and do not expose edit recipes.
- `/history` (**My photos**) lists the last 14 days newest-first with previews, status, mode,
  watermark badge, duration, refunds, Community status and a lightbox. Paid/admin cards and
  previews offer **Edit**, **Download** and, when eligible, **Share with Community** or
  **Update Community post**. A trial card offers **Download** for the watermarked 8K PNG.
  Processing items refresh automatically and the estimated progress stays below 100%. Expired
  or unavailable images are excluded; a cleanup task marks old success rows `file_expired=1`,
  deletes their thumbnails, and keeps accounting metadata (`cost_usd`, credits) for admin
  reporting.
- **Lifecycle emails:** when SMTP is configured, the app can send an "8K ready" email and a
  pre-expiry reminder for paid/admin generations, alongside verification, password-reset, receipt
  and contact-notification emails. The 14-day expiry is also shown in My photos.
- Image endpoints return `410 image_expired` after 14 days or when Kie reports the task gone;
  transient Kie CDN errors return `502` and do **not** permanently expire a fresh paid result.
- Only the owner or an admin can fetch private generation files. Original and enhanced files
  use `Cache-Control: private, max-age=600`. Thumbnails use a one-day private cache and edited
  downloads use `no-store`. Published Community files have a separate cache policy.
- The editor and direct saved-photo **Download** use `/render` with the confirmed settings.
  **Original photo** uses `/original` and **Enhanced 8K** uses `/file?download=1`.
  Free-trial downloads go through `/file` for the tiled watermark. Community downloads of the
  creator’s edit always exclude branding.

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
  ("Manage billing & invoices" in Account → Tokens & billing) for invoices/payment methods;
  activate the portal in the Stripe dashboard first. Optional `STRIPE_PORTAL_CONFIGURATION_ID`.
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
  register the webhook (see [Stripe setup](#stripe-setup)). Until then Account → Tokens & billing
  shows "Payments are temporarily unavailable" and top-up buttons are disabled. Admins cannot top
  up.

### Admin panel

Open **Admin** from the account menu or visit `/admin` with an admin account.

- **Overview:** users, paid customers, images, revenue, Kie cost, gross margin, active slots,
  unredeemed-token/free-trial liabilities, **Token economics** with the full per-pack margin table
  (Kie cost, gross margin, estimated Stripe fee, net profit, net margin, savings vs Trial,
  best price/image and margin range), usage mix and the live **Capacity & scaling ceiling**.
  It also states image storage: temporary paid/admin full-resolution media, permanent Community
  storage, task IDs + preview thumbnails, 14-day retention, plus refund totals and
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
- **Community moderation:** approve (awarding 0.25 Community credit for non-admin
  customer entries), reject, publish/unpublish, and delete entries; edit a post's display
  name/caption; and review/resolve reports. Community order is automatic
  **newest-published-first** — the admin UI no longer exposes feature/pin or position/reorder
  controls (the legacy API routes remain for compatibility). Pending submissions are badged on the
  tab. **Final-edit integrity:** every entry displays the creator's unbranded final edit over the
  original, while the clean 8K master stays untouched for **Enhanced 8K** downloads and admin tools
  (legacy rows without edited files fall back to the raw after image). For any entry, **Edited
  copy** opens the admin crop/branding editor on the clean generated master and saves a separate
  admin-only cropped/watermarked marketing copy (`marketing.png`, downloadable from the card); it
  never replaces the Community final edit. Disabling/clearing the edited copy removes that file.
  Legacy posts whose displayed after image was previously baked can be restored with **Restore
  clean**. The Branding panel has Text, Logo, Font, Style and Layout tools, custom multiline
  text, a built-in vector infinity mark as the default placeholder logo
  (inherits the text color and scales with the text; an uploaded SVG replaces it and can sit left
  or right of the text), font selection from the bundled + Fontsource catalog with extra
  popularity-sorted categories (Headlines, Condensed, Elegant, Modern, Vintage, Tech, Minimal),
  weight/size/spacing/opacity/rotation/colors/outline/background box/alignment/guide snapping and
  3×3 quick positions that align the whole branding block (including the logo) a fixed 4% inside
  the chosen corner. Visible-ink edge placement lets glyphs/logo/outline reach the exact image
  edge when no background box is shown, while a visible background box stays fully inside;
  logo-only branding is allowed by turning Show logo on and clearing the text. Server-side baking
  uses matching Pillow layout and clamps the composed layer's alpha bounds inside the image.
- **Landing demo** controls the ordered hero carousel and the **How it works** section.
  Move an item by choosing its new position. Edit its label or note, remove it from the
  carousel, or add a built-in sample or published Community post. Removing a carousel item
  leaves the source in place. The Community examples use the creator’s unbranded final edit.
  For **Three steps to 8K**, choose a Community pair, replace either side or upload your
  own images (up to 25 MiB each, converted to WebP at up to 1600 px). Reset restores the
  default pair. The steps are **Drop in a photo**, **Nano Banana 3 relights it** and
  **Edit and download**.
- **Detail spotlights:** curate zoomed side-by-side detail crops for the landing page. Pick a
  built-in sample or published Community post, drag/zoom crop boxes (square / 4:3 / 3:2 / 16:9) over
  the original or final-edit image, see a live original-vs-final crop preview, and add a title +
  description of what changed. Two crop modes: **Tracking** uses one normalized box on both images
  1:1; **Free** stores independent boxes for the original and final-edit images (useful when the
  regenerated framing differs, e.g. a wide-lens original vs a flatter result). Title and description
  can be left blank as a draft — blank-title spotlights stay hidden on the public landing page and
  are badged **Needs copy** in admin until copy is added. Spotlights move by position number and
  can be removed; all active (titled) spotlights appear publicly on the landing page in order.
  Unpublished Community posts are hidden automatically and deleted posts remove their spotlights.
- Admin token adjustments and refunds record the acting admin id and reason, and Community
  approvals record `approved_by_user_id`; other admin curation actions are recorded in the
  application log.

### Generator & editor
- Drag-and-drop or click upload: JPEG, PNG, WebP, HEIC/HEIF up to 50 MB and at most 20,000 px
  per side / 80 MP. HEIC/HEIF photos are converted to JPEG by the server
  (`POST /api/convert-heic`) with a time-averaged progress bar; there is no browser/WASM
  conversion dependency.
- **No pre-generation watermark switch:** free-trial generations are always watermarked, while
  paid/admin generations are always clean. Branding is added later inside the editor.
- **My photos** opens after upload. Expand a photo and choose **Compare** to view the
  original and enhancement side by side. For a fresh trial the original is only available
  for comparison during this visit, from the file already selected on your device.
- **Edit** opens a paid or admin photo on Crop, including an existing draft. **Download**
  saves the untouched 8K PNG or the saved edit directly. If you have a draft, choose
  **Save & download** to confirm the changes. You can cancel and continue editing instead.
  Free trials cannot be edited or submitted to Community.
- **Full-screen editor** on phones and computers
  1. **Crop** — choose Original, Square, Portrait, Story or Wide, or open **Aspect ratio**
     for more shapes. Presets set only the aspect ratio. **Full resolution** shows the
     actual pixel dimensions of the crop from the enhanced master. For a 6144 × 8192 photo,
     the largest Instagram Portrait (4:5) is **6144 × 7680 px** and the largest Square
     (1:1) is **6144 × 6144 px**. An older edit with its own proportions can reopen as
     **Saved crop**. Drag the photo under the frame to line up the shot with the grid.
     Pull a corner inward to keep a smaller area with fewer pixels. Pinch to zoom without
     changing the crop dimensions. With the frame focused, arrow keys move the photo and
     Alt + arrows resize the crop.
  2. **Adjust** — select **Rotate** (±180°), **Vertical** or **Horizontal** (±30° each), or
     **Zoom** (1×–3× in 0.01× steps). Drag the active ruler or swipe across the preview to
     change an angle. The buttons nudge it by ±1° or ±0.1°. Choose 0° to reset that angle.
     With Zoom selected, drag the photo to reframe it. **Reset zoom to 1×** keeps the
     crop and angle adjustments. While dragging, the editor transforms a cached image layer.
     After release it renders a detailed preview using the same geometry as the download.
     The grid and alignment guides appear only in the editor.
     The server applies these adjustments in one projective transform with bicubic
     resampling. A simple, unadjusted crop copies the original pixels directly.
  3. **Brand** — choose **Add branding**, then switch between **Text**, **Logo**, **Font**,
     **Style** and **Layout**. Text starts with the user's last branding text or
     `image.8thfloorhq.com` and renders as typed. **Remove branding** is under Text.
     **Logo-only branding** is supported: turn **Show logo** on and clear the text field (no
     fallback domain is drawn); with both text and logo off, the default domain returns so Add
     branding always shows something. The **logo** toggle uses the built-in vector infinity mark
     by default (same color as the text and scaled with the text) and can be placed left or right
     of the text; uploading an SVG logo (max 512 KB, validated and sanitized server-side) replaces
     the placeholder, is saved to the user's profile, and is reusable/replaceable at any time.
     The overlay, position sliders and guide snapping use the **visible branding bounds** (glyphs
     + logo/mark + outline, or the background box when it is visible). With no background box,
     invisible padding no longer blocks placement, so the branding can be dragged/slid flush to
     the exact image edge and nothing can go outside; a background box or outline is kept fully
     inside. The 3×3 quick cells align the visible block about 4% inside the corner, and rotation
     is clamped using the rotated visible bounds. The preview keeps the crop and Adjust settings
     live into Branding. Branding settings (text, style, colors, outline, background box, position,
     size, font, logo side) are saved per user and prefilled next time. Fonts are chosen from the
     searchable, paged catalog of bundled and Fontsource families,
     with curated style categories (Headlines, Condensed, Elegant, Modern, Vintage, Tech, Minimal)
     sorted by popularity within each category.
  4. **Finish** — review the main preview, crop dimensions, adjustments and branding. Choose
     **Save photo** to confirm the settings. When the status reads **Saved**, choose **Download**
     for your edited PNG or **Other versions** for **Original photo** and **Enhanced 8K**.
     **Share with Community** or **Update Community post** is a separate choice.
  - **Drafts and close.** Changes auto-save as a draft. Use the tabs to change any setting,
    then choose **Save photo** again before downloading or sharing. Closing with × or Esc
    flushes pending draft changes. **Download complete** offers **Done**, **Keep editing**
    and a Community action when eligible.
- **Phone editing.** The editor chooses the layout that gives the photo more room.
  When **Crop**, **Adjust**, **Brand** and **Finish** run down the left, the controls
  for closing, fullscreen, help and reset sit on the right. When a horizontal row fits
  better, the tabs sit along the bottom. Tap the selected tab or the chevron above
  the tools to hide them. Tap either again to reopen them, or select a different tab
  to switch tools.
  Pinch to zoom in **Crop** or **Adjust**. Drag the photo with one finger in **Crop**
  or with **Zoom** selected. In **Brand**, drag the mark directly on the preview.
  Drag a slider sideways to adjust it or swipe vertically to scroll. Tap the photo
  or the expand button for fullscreen. Tap the photo again or use the exit button to return.
  On desktop the tabs stay on the left.
- **My photos** cards show the latest edits on the preview and keep the three photo
  actions in place. The Community button changes to **Update Community post** once
  the post exists. The comparison viewer is for checking photos, with downloads on the card.
- **Progress.** The estimated render bar stops at 96% while the server is working.
  A delay does not mean you need to upload again. Only the server can confirm success.
- **Trial verification.** When Turnstile is configured, the generator requests a human
  check for free-trial generations.

### Server-side resource limits & throttling

Heavy image/media endpoints are bounded in-process (suitable for the single-Waitress-process
deployment; counters reset on restart and are not shared across instances):

- **Edit and render limits.** A crop may be at most `EDIT_MAX_OUTPUT_DIMENSION`
  (10,880 px) on either side and `EDIT_MAX_OUTPUT_PIXELS` (67,108,864 pixels) in total
  by default. Both limits apply. A native 10,880 × 6120 landscape and an 8192 × 8192
  square both fit. Saves and renders validate the crop against the enhanced image when
  available. The renderer reads the master header before decoding. A smaller legacy
  output hint cannot reduce the cost of the actual crop. Invalid dimensions return
  `400 invalid_edit`.
- **Signed-in edit renders:** `POST /api/generations/<id>/render` allows **20 requests / 10 minutes
  per user**, and **1 concurrent render per user / 2 globally**; excess gets `429 rate_limited`
  with `Retry-After`.
- **Legacy public `marketing-copy` route:** `POST /api/showcase/<id>/marketing-copy` is no longer
  used by the Community UI (visitors no longer get an editor) but is retained for
  compatibility; it keeps the **40 / hour / IP** request limit, **1 concurrent bake per IP / 2
  globally**, and rejects over-cap edit payloads with `400 invalid_edit`; throttled/busy requests
  get `429 rate_limited` + `Retry-After`.
- **HEIC conversion:** `POST /api/convert-heic` allows **20 conversions / 10 minutes per user** and
  **1 per user / 2 globally**; excess gets `429 rate_limited`. The slot covers upload read +
  decode.
- **Public font files:** `GET /api/watermark/fonts/<id>/<weight>.ttf` allows **300 requests/minute
  per IP** overall and a separate **90 cache misses / 5 minutes / IP** upstream-download budget,
  with **3 concurrent upstream downloads** that may wait up to 8 seconds before returning
  `429 rate_limited` + `Retry-After`. Cached files never consume the cache-miss budget, so normal
  catalog previews/paging are unaffected.
- **Community reports & use notes:** `POST /api/showcase/<id>/report` allows **8 reports/hour/IP**
  and `POST /api/showcase/<id>/use-report` allows **30 notes/hour/IP**. Both are in-memory,
  per-IP limits with separate buckets; over-limit returns `429 rate_limited` (no `Retry-After`
  header). These two constants live in `showcase.py` (not env knobs); no IP is persisted with a
  note.
- **Tuning:** the image/font limits above have env knobs in the configuration table below; a rate
  limit of `0` disables that window and concurrency values clamp to at least 1. Keep the output
  caps at least native 8K and 8192². For multi-instance deployments move these counters and the
  render concurrency gate to a shared store/queue.

### Community
- `/showcase` (legacy `/testimonials` 301-redirects here) is the public **Community** page:
  eyebrow **Community**, heading **Community — real before & after results**, and a **Community
  photos** grid of approved posts **newest-published-first** (`published_ts DESC, created_ts DESC,
  id DESC`) in a two-column grid (`grid-cols-1 md:grid-cols-2 2xl:grid-cols-3`) with pagination
  (`limit`/`offset`, `has_more`) and larger display-resolution WebP previews of each creator's
  **final edit** (geometry only, no branding) with a conditional fade-in/progress loader.
  Choose **Download** on a card or in the viewer for that edit. **Other versions** reveals
  **Original photo** and **Enhanced 8K**. Visitors can download without signing in or report
  a post. Only the owner can submit edits.
- **Recognition loop:** a post's byline reads **Photo by {name}** when the creator set a display
  name and otherwise "Shared with the 8image Community"; cards (and the viewer, when a name is
  set) offer **Copy credit**, which copies `Photo by {name} — 8image Community · <origin>/showcase`
  (or `Shared with the 8image Community · <origin>/showcase` when no name is set).
  Cards and the viewer show **Downloaded N times** once a post has been downloaded. Each
  successful public download of the original, enhanced 8K or final edit increments
  `showcase_entries.download_count` by 1 (no dedupe; pending/unpublished posts and failed or 304
  responses never count). After a public download, an optional **"Using this photo?"** prompt
  asks for a use type — Personal use or wallpaper, Social media, Blog, article or newsletter,
  School or research, Client or commercial project, or Something else — plus an optional note
  (≤240 characters). It requires no login, account or email; `POST
  /api/showcase/<entry_id>/use-report` is rate-limited to 30 notes/hour/IP and stores only the use
  type, optional note and timestamp in `showcase_use_reports` (no IP, user id or email). Notes are
  shown only to the photographer. The prompt appears at most once per post per page visit.
- **Owner receipts:** signed-in owners with published posts see **Your Community posts** on the
  Community page — "N photos shared · X downloads · Y use notes" and **View receipts**, a modal
  listing each published post with its **Downloaded N times** count and its use notes (use type,
  optional note, timestamp; newest first). Receipts come from `GET /api/showcase/mine` and stay on
  the Community page after the photo leaves the 14-day My photos window. Use notes are deleted with
  the post and when the photographer deletes their account (published posts remain public);
  unpublishing hides a post without deleting its notes. They are not part of the account JSON
  export.
- **Final-edit model:** the public "after" image is the creator's saved final edit, rendered
  unbranded from the clean 8K master; the original photo and raw 8K are separate downloads. Legacy
  posts without an edited file fall back to the raw after image at the media/download routes.
  Viewing or downloading never changes the stored files, and the raw 8K master is never
  overwritten. Admin **Edited copy** marketing files are separate and never public. The old
  visitor editing mode is gone; `POST /api/showcase/<id>/marketing-copy` remains only as a legacy
  API.
- **Community posts** use versioned media URLs (`?v=updated_ts`) so browser/CDN caches
  invalidate when metadata, publication state, an owner update or an admin edited copy changes;
  published media does not touch the session, so shared caches can store it (30 days for versioned
  URLs, 1 hour unversioned). Downscaled previews are called out, and full resolution is
  download-only. Deleting a post removes its files, reports and use notes.
- **Submissions and updates.** Owners of successful paid or admin generations can choose
  **Share with Community** directly on the card or large preview while the temporary
  full-resolution files remain available. Review the unbranded preview, confirm your
  rights and optionally add a display name (60 characters) and caption (240 characters).
  **Save & share** or **Save & update** first confirms the exact version you reviewed.
  Closing the form before submitting leaves the photo unchanged. A saved version can
  also be shared in the editor’s **Finish** step.
- **After submitting.** The form closes. Continue using the app, but keep the tab open
  until you see confirmation. The server prepares a full-size public copy. A second
  Community submission and edited PNG exports wait for the current one to finish.
  After a request error you can review the form again. If confirmation is lost, check
  the photo’s Community status before retrying. The progress bar
  approaches 96% while the request is pending and reaches 100% only when the server
  confirms receipt. New posts and updates have separate estimates based on recent
  successful requests. Each starts at 30 seconds and adapts to the 90th percentile of
  the last 15 successful requests of its kind. Only durations are kept in memory.
  The server renders a separate **unbranded final edit**
  from the clean 8K master using only the geometry settings. It preserves the original and
  enhanced 8K. Customer submissions enter `pending`. Admin submissions publish immediately.
  To replace a post while the files remain, choose **Update Community post** on the photo
  (`update: true` + `entry_id`, with a matching generation). Customer updates
  return to `pending` (hidden until re-approved), admin updates publish immediately, existing
  credit is preserved (never awarded twice), and old edited files are replaced only after the DB
  update succeeds. Pending submissions older than the fixed 14-day retention window (or whose temp
  files expired) are cleaned up automatically.
- **Credits & moderation:** the first approval of a non-admin customer submission awards
  **0.25 Community credit** to its owner. Four approved posts add one token to the balance
  (`showcase_reward` ledger entry; the token history labels it **Community credit**). My photos
  shows the credit progress badge (`showcase_credit` / `showcase_approved_total`), and approved
  posts remain public if the account is later deleted. Admin-generated entries are
  not eligible for credit. Admins approve, reject, publish/unpublish, edit display
  name/caption, create separate cropped/branded edited copies for any post (without changing the
  Community), resolve reports and permanently delete posts from **Admin →
  Community**; each Community card has a Report action (`copyright`/`privacy`/`other`,
  rate-limited). The admin **Edited copy** editor previews the clean generated master; saving bakes
  a separate admin-only file server-side from the clean master. Community display/download
  URLs serve the final-edit files (or the legacy raw fallback), never the admin marketing copy.
- The landing page Community grid requests `limit=12` from the Community API, so it shows
  the **latest twelve** published posts in newest-first server order. Phones show two
  square previews per row. Larger screens use two columns, or three from 1280 px.
  Open a tile to see the full image. The hero carousel is curated separately in
  **Admin → Landing demo** (see above) and is inlined into the SPA shell so the first curated image
  can load without waiting for a second request. The admin catalog also includes the
  built-in samples.
- **Detail spotlight** section on the landing page (`#details`) shows admin-curated
  crops of the original and final edit side by side. Swipe between pairs or use the
  previous and next buttons on a phone. Screens from 768 px show a grid.
  Tracking mode uses the same normalized crop on both; Free mode stores separate crops per side
  (the display trims both panes to the final-edit crop’s aspect ratio so they align cleanly). Loaded
  from `GET /api/landing/details` (hidden when no items are available; blank-title drafts are
  omitted). All active spotlights appear in the order chosen in **Admin → Detail spotlights**.
- Reporting/removal: Community reports are stored with the post, resolved by admins, and deleted with
  the post; support can remove a listed post, which stops future listing but cannot recall copies
  already downloaded.

### Public policies and support

[LegalPage.jsx](frontend/src/pages/LegalPage.jsx) supplies `/terms`, `/privacy`,
`/refunds` and `/acceptable-use`. The file header lists the operator details to complete
before a paid launch. Fill in the legal entity, registered address, registration number
and jurisdiction, then have counsel review the drafts. Keep the policies in sync with
the configured providers, retention rules, trial limits and Community permissions.

The footer also links to `/contact` and `/report-abuse`. Submissions go to SQLite and,
when SMTP is configured, trigger a support email. The default support address is
`support@8thfloorhq.com`. Reports on individual Community posts use a separate
[moderation workflow](#community).

### Branding
- Logo generated with **Nano Banana 3** via `tools/generate_logo.py` (orange infinity loop +
  aperture + photo frame on black); the selected crop is `assets/logo.png`. `make_icon.py` derives
  `8image.ico`, `8image.png` and the `frontend/public/` favicon/PWA icons.
- The Branding editor also includes a built-in vector infinity placeholder mark (Lemniscate of
  Bernoulli, drawn identically on the canvas preview and in Pillow baking): enabling **Show logo**
  with no uploaded SVG uses it, it inherits the text color and scales with the text, and
  `logo_side` places it left or right of the text.
- **Logo-only branding:** explicit empty text is valid when Show logo or the legacy `mark` flag is
  on. Both `frontend/src/lib/watermark.js` and `showcase.normalize_watermark_config` preserve
  `text: ""` + `logo: true` for preview, saved recipes, branding profiles and Pillow bakes; the
  logo is centred with no text gap and fills the requested overlay width. Missing text or empty
  text without any logo/mark still falls back to `image.8thfloorhq.com`.
- **Exact-edge placement (visible-ink bounds):** the canvas layout computes tight bounds from
  per-glyph `actualBoundingBox*` extents, the logo/mark stroke, outline and — only when visible —
  the background box. Position limits, snap/quick positions, rotation AABB and the dashed overlay
  use these bounds; invisible padding therefore does not stop short text reaching the edge, while
  visible pixels never leave the canvas. Pillow baking clamps the composed layer's alpha bbox the
  same way, so preview, edited PNG and Community bakes agree.
- Inter for body and **Space Grotesk** for display text; both are self-hosted (no third-party web
  font requests). The Branding font picker bundles seven variable fonts under `assets/fonts/` and
  `frontend/public/fonts/` (Space Grotesk, Inter, Oswald, Playfair Display, Montserrat, Caveat and
  JetBrains Mono) and exposes a searchable, paginated Fontsource catalog through the public
  JSON API. Visible catalog fonts lazily preview in their own
  typeface, infinite scroll loads further pages, chosen font files are downloaded and cached
  server-side under `FONT_CACHE_DIR`, and they are served same-origin for preview/export parity.
  Fontsource metadata commonly lists WOFF2 only: the server derives and tries the matching TTF
  first (most families still publish it) and falls back to the advertised WOFF2 when no TTF exists.
  All seven bundled fonts are SIL OFL 1.1; their license notices sit beside the font files.

---

## Kie.ai limits, concurrency & scaling

8image controls how many photos it accepts, how quickly it submits them and how often
it polls for results. The following defaults come from [config.py](config.py). Check
[Kie’s limits](https://docs.kie.ai/common-api/rate-limits-and-concurrency) and
[billing rules](https://docs.kie.ai/common-api/billing-and-failed-tasks) for your account.

| Operation | Default behavior |
| --- | --- |
| Accept a generation | At most 100 processing requests across the instance and two per regular user. Admins share the global limit. A capacity rejection occurs before quota reservation. |
| Submit to Kie | The worker paces `createTask` at 18 submissions per 10 seconds, with backoff for retryable errors. |
| Fetch results | Eight polling workers check processing tasks at a configured interval of 2.5 seconds. The app briefly caches resolved URLs in memory. |
| Time out | Unfinished tasks time out after 480 seconds by default. Failed generations refund the reserved token or trial credit. |
| Save or download a photo | [Separate limits](#server-side-resource-limits--throttling) apply to image dimensions, downloads and rendering. |

**Admin → Overview** shows capacity and provider costs. Watch the active slot count,
long-running tasks, memory and `429` responses before increasing concurrency. At the
default pacing, at most 108 submissions fit in six full windows. End-to-end throughput
also depends on upload time, provider latency, polling and the number of active slots.
Configure spend limits and low-balance alerts with the provider.

Submission pacing, the worker and several rate limiters run in the application process.
Coordinate task ownership, limits, database writes and media storage before adding
more processes or hosts.

---

## Architecture

```mermaid
flowchart LR
    subgraph Browser["React + Vite SPA"]
      UI[Auth / New photo / My photos + Editor / Account hub / Admin / Community / Legal]
    end
    subgraph Flask["Flask + Waitress"]
      AUTH[auth.py<br/>sessions, CSRF, OAuth, passwords, email hooks]
      GEN[generation.py<br/>quota, async tickets, poller, local masters, stream/watermark proxy]
      BILL[billing.py<br/>Stripe Checkout + webhook + ledger]
      ADM[admin.py<br/>stats, economics, users, ledger]
      SHOW[showcase.py<br/>Community, final-edit render, submissions, download counts + use notes, admin marketing copy]
      BRAND[branding.py<br/>per-user branding profile + SVG logo]
      FONT[font_api.py + watermark_fonts.py<br/>public font catalog + cached font files]
      MAIL[email_service.py<br/>SMTP verification, reset, receipts, lifecycle + contact]
      DB[(SQLite<br/>users, generations, purchases, ledgers, contact/Community reports)]
    end
    KIE[Kie.ai API + CDN<br/>upload, createTask, recordInfo, media]
    STRIPE[Stripe Checkout + Webhooks]
    OAUTH[Google / GitHub / X / TikTok / Facebook / Instagram]
    SMTP[SMTP provider optional]

    UI --> AUTH
    UI --> GEN
    UI --> BILL
    UI --> ADM
    UI --> SHOW
    UI --> BRAND
    UI --> FONT
    AUTH --> DB
    AUTH <--> OAUTH
    AUTH --> MAIL
    GEN --> DB
    GEN -->|upload + createTask| KIE
    GEN -->|poll| KIE
    GEN -->|stream result on view/download| KIE
    SHOW --> DB
    SHOW --> FONT
    BRAND --> DB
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
`media/showcase/<entry-id>/` holds permanent Community copies: the original, the clean raw 8K
master and its WebP display/thumbnail derivatives, the creator's final edit (unbranded full PNG +
WebP display/thumbnail; legacy rows fall back to the raw after files), and an optional admin-only
`marketing.png` edited copy;
`media/landing/how-it-works/` holds the optional custom landing pipeline `before.webp`/`after.webp`
pair. Full-resolution files are never stored in SQLite (only metadata, edit recipes and small
preview thumbnail BLOBs).

### Code layout

```text
8image/
├── app.py                  # Flask app, SEO HTML injection, robots/sitemap, static SPA serving, security headers
├── config.py               # env, token packs + margin economics, retention, SMTP, Stripe/OAuth, analytics, capacity
├── db.py                   # SQLite schema, migrations, transactions, token ledger, thumbnails, edits, 2FA, analytics, contact/reports
├── abuse.py                # free-trial limits: email canonicalization, device/IP hashing, persistent abuse_events + pruning
├── auth.py                 # email/password, sessions + session_version, CSRF, email verification, 2FA challenge, OAuth
├── branding.py             # per-user branding profile: validated config (incl. logo_side) + sanitized SVG logo storage/serving
├── analytics.py            # first-party cookie-less event collection + admin funnel/source/daily aggregation
├── captcha.py              # Cloudflare Turnstile verification (sign-up + free trial)
├── two_factor.py           # TOTP RFC 6238, QR data URL, recovery code helpers
├── moderation.py           # optional OpenAI image moderation + Kie policy-failure classification
├── account.py              # self-service data export + account deletion
├── email_service.py        # optional SMTP helper: verification, reset, receipts, lifecycle (8K ready/expiry) emails
├── kie_service.py          # Kie upload/createTask/recordInfo/stream; prompt
├── generation.py           # quota/refunds, worker, on-demand stream/watermark, thumbnails, local masters, direct CDN, draft/finalized edits, render
├── rate_limit.py           # bounded in-process rate limits, render/download concurrency gates and shared edit-output caps
├── billing.py              # Checkout, Customers, Tax, Portal, refunds, webhook, fulfilment, transactions
├── admin.py                # stats/economics/analytics/users/tokens/status/generations/purchases/refunds/2FA/ledger/showcase/landing-demo/landing-details/landing-pipeline/font-catalog/reports
├── showcase.py             # Community (newest-first, final-edit media + 3 downloads, download counts, use reports/receipts), submissions/owner updates, 0.25-credit rewards, permanent media, reports, admin meta edit, edited-copy/branding bake (incl. built-in infinity mark + logo_side, logo-only, visible-ink edge clamp) + clean restore
├── landing_demo.py         # curated hero carousel, shared landing FAQ and public /api/landing/demo
├── landing_details.py      # curated landing-page zoomed detail spotlights (final-edit after side) + public /api/landing/details
├── landing_pipeline.py     # Community-chosen or admin-uploaded How it works images + public /api/landing/how-it-works
├── watermark_fonts.py      # bundled fonts + Fontsource catalog metadata/cached static font files (TTF, WOFF2 fallback)
├── font_api.py             # public font catalog/metadata/font-file routes for the editor / Branding
├── tools/generate_logo.py  # Nano Banana 3 logo-candidate generator
├── tools/generate_landing_samples.py  # enhanced real landing samples via Kie (one-off)
├── tools/build_readme_gallery.py  # fetches the eight landing-carousel pairs + 12 Detail spotlights from production into assets/readme/
├── tools/build_readme_assets.py  # rebuilds the eight-pair README hero GIF/WebP and stitches workflow GIF/WebP
├── tools/help_media/       # Help recording, encoding, written guide and QA (see its README)
├── tools/make_og_image.py  # builds frontend/public/og-image.png (1200×630 share image)
├── tools/make_repo_social_preview.py  # builds .github/social-preview.png (1280×640 GitHub repo link card)
├── make_icon.py            # derives .ico/.png/favicons from assets/logo.png
├── tests/test_saas_backend.py
├── tests/e2e_server.py + tests/ui_e2e.py  # mocked-server Playwright UI E2E
├── tests/fixtures/         # small binary fixtures (WOFF2 fallback coverage)
├── .github/                # workflows/ci.yml (CI), ISSUE_TEMPLATE/ bug + feature forms, pull_request_template.md, social-preview.png (1280×640 repo link card, uploaded via Settings → Social preview)
├── deploy/                 # systemd unit, test+UI-gated deploy script, backup script, monitor, logrotate
├── assets/                 # logo.png, bundled fonts + OFL, README media (assets/readme/), repo-card source pair (assets/github/)
├── instance/               # SQLite DB, app log, media/ (git-ignored; temporary + Community media)
├── frontend/
│   ├── public/             # logo/favicon assets, samples/*.webp (+ display/ and thumbs/ derivatives), fonts/*.ttf + OFL notices, help/ media (WebM + GIF + posters, manifest, written guide), og-image.png, site.webmanifest
│   └── src/
│       ├── App.jsx         # auth state, SPA routing, public landing/help/auth/legal/contact routes, analytics page views
│       ├── lib/analytics.js      # fire-and-forget first-party event helper (respects Do Not Track)
│       ├── lib/attribution.js    # first-touch UTM/referrer capture + anonymous visitor id in localStorage
│       ├── lib/routeMeta.js      # client-side route title/description/social meta updates for SPA navigation
│       ├── lib/dialogA11y.js     # shared focus-trap/dialog-stack helpers used by Modal and custom lightboxes
│       ├── lib/device.js   # first-party browser device fingerprint hash (sign-up + free-trial checks)
│       ├── lib/api.js      # fetch wrapper, CSRF, routing, formatters, unauthorized event
│       ├── lib/media.js    # direct-CDN/proxy fetch, image blob loading, downloads, edit mapping
│       ├── lib/editor.js   # presets + crop/rotation/zoom/pan/tilt math and live preview transforms
│       ├── lib/branding.js # branding profile defaults, prefill, logo upload + rasterization helpers
│       ├── lib/community.js # Community use types/labels, credit line + clipboard copy, post notices + legacy-message guard
│       ├── lib/showcase.js  # shared Community-entry helpers: final-edit fallback, dimensions, download URLs
│       ├── lib/watermark.js # shared branding/watermark config (incl. logo_side/logo-only), visible-ink bounds/position limits, canvas renderer + built-in infinity mark (preview/export parity)
│       ├── components/     # PhotoActions, PrivatePhotoActions, ImageEditor, editor/{CropControls,AdjustControls,PhotoStage,EditorPreview,FinalizePanel}, account/{ProfileSecurityPanel,TokensBillingPanel,TokenHistoryCard,AccountHelpPanel}, BeforeAfterViewer (+ CopyCreditButton), CommunityUsePrompt, ShowcaseCreditBadge, ShowcaseSubmitModal, BrandingPanel, TouchRange, landing/* (editorial landing sections), DetailSpotlightSection/Admin, ShowcaseAdminPanel, ProgressBar, Shell, Modal, ui primitives, …
│       ├── components/landing/ # HeroSection, CompareFrame, Marquee, PipelineSection, ProofBand, GallerySection, PricingSection, FaqSection, FinalCta, primitives
│       └── pages/          # Landing, Help, pages/help/* (content, media catalog, demo player, control reference, FAQ), Auth, VerifyEmail, Contact, Generator, My photos (HistoryPage.jsx), Account (hub: Profile & security, Tokens & billing, Help; legacy /billing alias), Admin, Legal, ResetPassword, TestimonialsPage (Community page at /showcase)
├── .env.example
├── requirements.txt / requirements-dev.txt  # runtime deps; runtime + Playwright for tests
├── start.bat / start.sh / start.command / launch.vbs / stop.bat
└── README.md
```

---

## Requirements

- Python 3.11 or newer. [CI](.github/workflows/ci.yml) uses Python 3.12. The pinned
  Pillow and pillow-heif releases require at least 3.11.
- Node.js and npm. Use Node.js 22 to match CI. The locked Vite release supports
  18.x, 20.x and 22 or later.
- A [Kie.ai API key](https://kie.ai/api-key) with credits for real enhancements.
  The [mocked tests](#testing) work without provider credentials.
- Optional integrations include [Stripe](#stripe-setup), [social sign-in](#oauth-setup),
  SMTP, Turnstile and pre-upload moderation.

## Quick start

### 1. Install from the repository root

On macOS or Linux, use Bash with Python 3.11+ available as `python3`.

```bash
python3 -m venv venv
source venv/bin/activate
python -m pip install -r requirements.txt
npm --prefix frontend ci
npm --prefix frontend run build
if [ ! -e .env ]; then cp .env.example .env; fi
```

On Windows, use PowerShell. These commands call the virtual environment directly.

```powershell
py -3.12 -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build
if (-not (Test-Path -LiteralPath .env)) { Copy-Item -LiteralPath .env.example -Destination .env }
```

### 2. Configure and run

Edit `.env` using [the example](.env.example). Set `SECRET_KEY` to a fresh random value
of at least 32 characters. Choose `ADMIN_EMAIL` and a strong, unique `ADMIN_PASSWORD`.
Replace the `KIE_API_KEY` placeholder before generating real photos. Keep `SAAS_MODE=1`
to let background tasks finish after you close the browser. Never commit `.env`.

Start the server with `python app.py` in the activated environment or
`.\venv\Scripts\python.exe app.py` in PowerShell. The first launch initializes
`instance/8image.db`, seeds the configured admin and serves the built app at
[127.0.0.1:5000](http://127.0.0.1:5000). Set `OPEN_BROWSER=0` to disable automatic
browser launch. Platform launchers include `start.bat` and `launch.vbs` for Windows,
`start.sh` for Linux and `start.command` for macOS.

### 3. Sign in

Sign in with the configured admin email and password to open **Admin**. For a regular
account, choose **Try it free** or open `/signup`. After sign-in, the app logo opens
**New photo** at `/`. Choose **Home page** from the avatar menu to revisit the public
landing page at `/landing`.

For frontend hot reload, leave the Python server running and run `npm --prefix frontend run dev`
in a second terminal. Vite normally listens on port 5173 and proxies `/api`, `/heartbeat`,
`/bye` and `/client-log` to `http://127.0.0.1:5000`. Override `VITE_API_TARGET` to use
another local backend. Rebuild `frontend/dist` before testing the Flask-served site.

---

## Configuration reference

| Variable | Default | Purpose |
| --- | --- | --- |
| `KIE_API_KEY` | — | Required for real enhancements. The app and mocked tests can start without a live key. |
| `KIE_RESOLUTION` | `8K` | Resolution requested from Kie for Nano Banana 3 generations. |
| `SECRET_KEY` | dev fallback | Signs Flask session cookies/CSRF tokens. Use a long random value (32+ chars); in `SAAS_MODE=1` production fails startup if it is missing, a placeholder, or shorter than 32 characters. |
| `PUBLIC_BASE_URL` | request host | Public origin used for OAuth callback URLs, verification/reset links, Stripe redirects, canonical URLs, `robots.txt`, `sitemap.xml` and social share images. **Set this in production** (e.g. `https://8image.example.com`). |
| `SAAS_MODE` | `1` | **1 (on):** SaaS mode — background jobs, polling and Stripe webhooks keep running when no browser tab is open. **0 (off):** local-only mode — the server shuts down ~8s after the last browser tab closes (plus a 15-minute heartbeat fallback). Use `0` only for local desktop use. |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | — | Bootstrap admin. If an admin with `ADMIN_EMAIL` exists, its password and active state are synced from `.env` on restart; when changed, existing admin sessions are revoked. The address is reserved from registration and OAuth. Production refuses a known placeholder admin password. |
| `STRIPE_SECRET_KEY` | — | Stripe secret key. Empty disables Checkout. |
| `STRIPE_WEBHOOK_SECRET` | — | Stripe webhook signing secret; required for production fulfilment. |
| `STRIPE_PORTAL_CONFIGURATION_ID` | — | Optional Customer Portal configuration id (`bpc_...`); otherwise Stripe's default portal config. |
| `STRIPE_TAX_ENABLED` | `0` | Enable Stripe Tax on Checkout (activate Stripe Tax in the dashboard first). |
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | — | Cloudflare Turnstile keys. Both set = CAPTCHA on sign-up + free-trial generations. |
| `FREE_TRIAL_IP_LIMIT` | `2` | Free-trial generations per IP address (IPv6: per /64) within `ABUSE_ROLLING_WINDOW_DAYS`. 0 disables. |
| `FREE_TRIAL_DEVICE_LIMIT` | `2` | Free-trial generations per device fingerprint within the rolling window. 0 disables. |
| `SIGNUPS_PER_IP_LIMIT` | `2` | Sign-ups per IP address (IPv6: per /64) within the rolling window. Over the limit, sign-up still succeeds but grants 0 free-trial credits. 0 disables. |
| `SIGNUPS_PER_DEVICE_LIMIT` | `2` | Sign-ups per device fingerprint within the rolling window. Over the limit, sign-up still succeeds but grants 0 free-trial credits. 0 disables. |
| `SIGNUPS_PER_SUBNET_DAILY_LIMIT` | `6` | Sign-ups per /24 (IPv4) or /48 (IPv6) per rolling 24h; over the limit, accounts still work but get 0 free-trial credits. 0 disables. |
| `FREE_TRIAL_PER_SUBNET_DAILY_LIMIT` | `4` | Free-trial generations per /24 or /48 per rolling 24h. 0 disables. |
| `ABUSE_ROLLING_WINDOW_DAYS` | `30` | Rolling window (days) for per-IP/per-device sign-up and free-trial caps. |
| `DEVICE_TRIAL_BLOCK_SIGNUP` | `0` | Deprecated compatibility setting; accounts are never refused because a device previously used a free trial (the per-device budget already yields 0 credits). |
| `DISPOSABLE_EMAIL_DOMAINS` | built-in list | Extra disposable domains to block; `off` disables the built-in list. |
| `EMAIL_VERIFICATION_TTL_HOURS` | `48` | Lifetime of one-time email verification links (when SMTP is configured). |
| `EMAIL_VERIFICATION_REQUIRED_FOR_FREE_TRIAL` | `1` | Require a verified email before spending free-trial credits. Paid tokens/admins are never gated; `0` disables the gate. Inactive without SMTP. |
| `ANALYTICS_ENABLED` | `1` | First-party, cookie-less event collection for Admin → Analytics. `0` disables browser/server event rows (database funnel still works). |
| `ANALYTICS_EVENT_IP_LIMIT` | `120` | Max client analytics events per IP per 60 seconds. |
| `ANALYTICS_EVENT_RETENTION_DAYS` | `730` | Retention for `analytics_events` rows before the maintenance task prunes them (`0` disables pruning). |
| `ABUSE_EVENT_RETENTION_DAYS` | `180` | Retention for `abuse_events` rows before the maintenance task prunes them (`0` disables pruning). |
| `CONTACT_EMAIL` | `ADMIN_EMAIL`, else `support@8thfloorhq.com` | Recipient of contact/report-abuse form notifications (when SMTP is configured). |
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
| `FREE_GENERATIONS_PER_USER` | `2` | Maximum free trial generations per new account (subject to email verification, device token and abuse limits; may be 0). |
| `SMTP_HOST` / `SMTP_PORT` | — / `587` | SMTP server for verification, password resets, receipts, generation lifecycle emails (8K ready / expiry reminder) and contact notifications. Empty disables all email and email verification. |
| `SMTP_USERNAME` / `SMTP_PASSWORD` | — | SMTP credentials (optional if server allows unauthenticated relay). |
| `SMTP_FROM` | — | From address (e.g. `8image <no-reply@your-domain.com>`); required to enable email. |
| `SMTP_STARTTLS` / `SMTP_SSL` | `1` / `0` | STARTTLS on port 587; set `SMTP_SSL=1` for implicit TLS (usually port 465, `SMTP_STARTTLS=0`). |
| `PASSWORD_RESET_TTL_MINUTES` | `30` | One-time reset link lifetime. |
| `ENV_FILE` | `<app dir>/.env` | Optional dotenv file path (tests/deploy can point at an alternate env file without touching `.env`). |
| `DATA_DIR` | `./instance` | SQLite DB, app log, default `media/` location (temporary paid/admin full-res media for 14 days plus permanent Community media) and default `fonts/` cache. Use an absolute writable path in production and include it in backups. |
| `MEDIA_DIR` | `DATA_DIR/media` | Override for stored original/8K media and permanent Community files; must be writable. |
| `FONT_CACHE_DIR` | `DATA_DIR/fonts` | Cache for the Fontsource branding font catalog/metadata and downloaded static font files (TTF preferred, WOFF2 fallback where no TTF exists); must be writable. |
| `MEDIA_RETENTION_DAYS` | ignored (14) | Deprecated compatibility alias. Temporary paid/admin full-resolution media and pending Community submissions always use the same fixed **14-day** window as My photos/Kie; a differing value logs a warning and is ignored. |
| `LOG_FILE` | `DATA_DIR/8image-log.txt` | App log path (rotated at 5 MB, 3 backups). |
| `THUMBNAIL_MAX_DIM` | `1280` | Long-edge limit for stored My photos preview thumbnails. |
| `SHOWCASE_DISPLAY_MAX_DIM` | `2560` | Long-edge limit for WebP Community display previews. |
| `SHOWCASE_THUMB_MAX_DIM` | `800` | Long-edge limit for WebP Community card thumbnails. |
| `MAX_UPLOAD_MB` | `50` | Per-image upload limit in MiB. Images are also limited to 20,000 px per side and 80 MP (checked from headers before decoding). |
| `MAX_ACTIVE_GENERATIONS` | `100` | Global in-flight generation ceiling. |
| `MAX_ACTIVE_PER_USER` | `2` | Per-user in-flight ceiling (admins bypass per-user, not global). |
| `KIE_SUBMIT_LIMIT` / `KIE_SUBMIT_WINDOW_SECONDS` | `18` / `10` | Maximum `createTask` submissions per window, in seconds, from a single application process. |
| `GENERATION_TIMEOUT_SECONDS` | `480` | Task timeout before failing and refunding. |
| `POLL_INTERVAL_SECONDS` / `POLL_WORKERS` | `2.5` / `8` | Background poller cadence and pool size. |
| `EDIT_MAX_OUTPUT_DIMENSION` / `EDIT_MAX_OUTPUT_PIXELS` | `10880` / `67108864` | Per-side and total-pixel caps for edit/render outputs. These limits accommodate native 10880×6120, 9984×6656 and 8192×8192 images. Oversized payloads get `400 invalid_edit`. |
| `RENDER_RATE_LIMIT` / `RENDER_RATE_WINDOW_SECONDS` | `20` / `600` | Per-user request window for signed-in edit renders (`0` disables the window). |
| `RENDER_MAX_CONCURRENT` / `RENDER_MAX_CONCURRENT_PER_USER` | `2` / `1` | Global / per-user concurrent edit-render slots; excess gets `429 rate_limited` + `Retry-After`. |
| `MARKETING_RATE_LIMIT` / `MARKETING_RATE_WINDOW_SECONDS` | `40` / `3600` | Per-IP request window for legacy Community `marketing-copy` renders (not used by the Community UI). |
| `MARKETING_MAX_CONCURRENT` / `MARKETING_MAX_CONCURRENT_PER_IP` | `2` / `1` | Global / per-IP concurrent legacy Community bake slots. |
| `HEIC_RATE_LIMIT` / `HEIC_RATE_WINDOW_SECONDS` | `20` / `600` | Per-user request window for server-side HEIC/HEIF conversions. |
| `HEIC_MAX_CONCURRENT` / `HEIC_MAX_CONCURRENT_PER_USER` | `2` / `1` | Global / per-user concurrent HEIC conversion slots. |
| `FONT_FILE_RATE_LIMIT` / `FONT_FILE_RATE_WINDOW_SECONDS` | `300` / `60` | Per-IP request window for public font-file requests (cached hits + cache misses). |
| `FONT_DOWNLOAD_RATE_LIMIT` / `FONT_DOWNLOAD_RATE_WINDOW_SECONDS` | `90` / `300` | Per-IP cache-miss/upstream font-download window; cached hits do not consume it. |
| `FONT_DOWNLOAD_MAX_CONCURRENT` / `FONT_DOWNLOAD_WAIT_SECONDS` | `3` / `8` | Global concurrent upstream font downloads; queued requests wait up to this many seconds before `429 rate_limited`. |
| `COOKIE_SECURE` | auto | `1` forces Secure cookies; auto-on when `PUBLIC_BASE_URL` starts with `https://`. |
| `TRUST_PROXY` | off | Set `1` behind one trusted reverse proxy so client IP/scheme/host are honoured. |
| `TRUST_CLOUDFLARE_IP` | `auto` (on when `TRUST_PROXY=1`) | Prefer Cloudflare's `CF-Connecting-IP` for the client IP used by rate limits/abuse counters. Correct behind Cloudflare Tunnel; set `0` behind Nginx/Caddy or any non-Cloudflare proxy that does not overwrite that header. |
| `HOST` / `PORT` | `127.0.0.1` / `5000` | Bind address/port. Use `0.0.0.0` only behind a reverse proxy/firewall. |
| `WAITRESS_THREADS` | `32` | HTTP worker threads. |
| `OPEN_BROWSER` | `1` | Set `0` to stop local browser auto-open. |
| `SESSION_DAYS` | `30` | Session cookie lifetime. |

**Private media retention is fixed at 14 days.** My photos, temporary paid/admin media
and pending Community submissions share that window. `HISTORY_RETENTION_DAYS` has no
environment override. The deprecated `MEDIA_RETENTION_DAYS` setting logs a warning
and ignores values other than 14.

The [media rate and concurrency limits](#server-side-resource-limits--throttling) reset
when the process restarts. A rate limit of `0` disables its window. Concurrency has a minimum
of one. The separate trial limits use persistent SQLite counters.

---

## OAuth setup

Email/password works out of the box. For each provider, create an OAuth/OIDC app and add:

```text
<PUBLIC_BASE_URL>/api/auth/oauth/<provider>/callback
```

The local routes below use `PUBLIC_BASE_URL=http://127.0.0.1:5000`. Use an HTTPS
development origin for providers that require one.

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
  If the provider uses a URL verification file, keep your own file in `frontend/public/`
  so frontend rebuilds preserve it. Test with the app's **Sandbox** before public launch. Sandbox and production apps mint different `open_id`s, so switching from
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
  otherwise a new account is created with up to 2 free credits (subject to the same
  verification/device/network limits, so it may receive 0).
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
   to Account → Tokens & billing (`/account?tab=tokens`). The webhook uses the same idempotent
   path.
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

`/api/*` endpoints are same-origin. Most return JSON; uploads accept `multipart/form-data` (and
raw/JSON bodies for `/api/enhance`), while media, download, render and font endpoints return
images or attachments. State-changing calls require `X-CSRF-Token` from `GET /api/auth/me` (the
Stripe-signed webhook is the exception). Protected requests without a valid session return
`401 auth_required`; non-admin admin calls return `403 forbidden`. Heavy image/media/font routes
enforce the output caps and rate/concurrency limits described above: throttled or busy requests
return `429 {"error": "...", "code": "rate_limited"}` with an integer `Retry-After` header.

### Auth
| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/auth/me` | Current user (including token/free-trial balances, Community credit progress and saved `branding` config/logo state), CSRF token, OAuth availability, Turnstile config, email-verification requirement, analytics flag, SaaS/auto-shutdown flags, 2FA-pending flag, public token packs, public config. |
| POST | `/api/auth/register` | `{email, password, name?, device_token?, captcha_token?, attribution?, visitor_id?}` → account + up to 2 free credits, logs in. Sends a verification email when SMTP is configured. Blocks disposable domains, CAPTCHA failures, canonical-email duplicates and rate limits, but **never refuses account creation because of free-trial abuse signals**: accounts over a rolling IP/device/subnet cap are still created with 0 free-trial credits. Missing/invalid `device_token` also grants 0 free credits. |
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

### Generations & My photos

A crop uses normalized `x`, `y`, `w` and `h`. The renderer computes
`round(master_width × w)` by `round(master_height × h)`, rounding half pixels up.
The editor sends `export_mode: "max"`. Existing clients may include `out_w` and `out_h`
as a pair. The server validates these hints, derives the saved dimensions from the local
master when available, and always renders at the native crop dimensions. Old results
without a local master need dimension hints when saving. The API accepts zoom from 1× to
4× and perspective from −45° to +45° for compatibility. The editor offers up to 3× and
±30° respectively.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/convert-heic` | Authenticated raw/multipart HEIC/HEIF upload (max upload size) → `image/jpeg` (EXIF orientation applied, max edge 4096 px) for the generator preview and upload. Rejects non-HEIC with `400 not_heic`. Throttled per user (20/10 min, 1 concurrent/user, 2 global; `429 rate_limited` + `Retry-After`). |
| POST | `/api/enhance` | Accepts multipart `image`, a raw binary body, or JSON `{image_base64, filename?, ...}`, plus `device_token` (+ `captcha_token` for free trial when configured; the legacy `watermark` flag is ignored because mode determines it). Returns `202 {generation, user}`. Supports HEIC/HEIF up to 50 MB, max 20,000 px per side / 80 MP, and optional moderation pre-check. Free-trial results are always tiled-watermarked and cannot be edited; paid/admin results are always clean. Paid generations ignore free-trial gates. |
| GET | `/api/generations/<id>` | Owner/admin status incl. `file_available`, `thumb_url`, `direct_available`, `original_url`, `original_download_url`, `compare_available`, `edits` (with `pan_x`, `pan_y`, `tilt_side`, `finalized`, `finalized_at`), `expires_at`, refund, `moderation_status`, `showcase` eligibility/status (existing entry: `status`, `entry_id`, `can_update`, owner `display_name`/`caption`). Eligible photos include `showcase.submission_estimate_seconds` with separate `create` and `update` estimates. |
| GET | `/api/generations/<id>/file` | Owner/admin image: serves the stored local master when present (applying the tiled watermark on the fly for free trials) or streams from Kie (`?download=1` attachment). `410 image_expired` after 14 days. |
| GET | `/api/generations/<id>/original` | Owner/admin stored source original (paid/admin only; `?download=1` attachment). Free-trial originals return `404 original_unavailable`. |
| GET | `/api/generations/<id>/source` | Owner/admin clean (unwatermarked) result: returns Kie CDN URL for direct download; `409 watermark_required` for watermarked results. |
| GET | `/api/generations/<id>/thumb` | Owner/admin preview JPEG from SQLite. `?generate=1` fills a cache miss from the local master or Kie. |
| POST | `/api/generations/<id>/thumb` | Owner/admin uploads a small JPEG/PNG/WebP preview (≤2 MB); server re-encodes to ≤1,280 px JPEG in SQLite. |
| POST | `/api/generations/<id>/edits` | Save/update the single current non-destructive **draft** edit recipe `{label, preset_id, rotation, zoom, pan_x, pan_y, tilt, tilt_side, crop{x,y,w,h}, export_mode, out_w, out_h, watermark}` (paid/admin only; branding `watermark` config includes text/font/logo/`logo_side`/etc.). Output dimensions must fit the shared caps (≤10,880 px/side and ≤67,108,864 px total); oversized recipes get `400 invalid_edit`. Saves in place on repeat calls, deletes older legacy rows, and clears any previous finalization. Free-trial results return `403 free_trial_no_edit`. |
| POST | `/api/generations/<id>/finalize` | **Save photo** in **Finish** validates the recipe and marks the edit finalized (`200 {edit, finalized: true}`, with `finalized_at`). Alternatively, `{save_current:true, expected_edit_revision}` confirms the existing draft or creates the full-frame edit if the revision is `null` and there is no edit. A stale revision gets `409 edit_changed`. Ownership and trial guards still apply. |
| POST | `/api/generations/<id>/render` | **Download** renders the **finalized** current recipe from the enhanced master. Accepts `format` (`png`, `jpg` or `webp`) and an optional `expected_edit_revision` guard. Stale versions return `409 edit_changed`. A plain crop copies pixels directly. Adjustments use a single projective transform followed by any branding. The result is an attachment with `Cache-Control: no-store`. Rejects a missing/unfinalized edit with `409 edit_not_finalized`. Uses the user's saved profile logo when `watermark.logo` is on, or the built-in infinity mark when no logo is uploaded, on `logo_side`. Same output caps (`400 invalid_edit`); throttled per user (20/10 min, 1 concurrent/user, 2 global; `429 rate_limited` + `Retry-After`). |
| DELETE | `/api/generations/<id>/edits/<edit_id>` | Delete a saved edit recipe (compatibility helper). |
| GET | `/api/history?limit=24&offset=0` | Current user's last-14-days generations newest-first, including `edits`, original/compare URLs and Community eligibility/status. |
| GET | `/api/account/export` | Download a JSON export of the current user's profile, OAuth links, Community posts (`showcase_entries`), generations, edits, purchases and token ledger. Community use notes are not included — they live with the post and appear in the owner's Community receipts. |
| POST | `/api/account/delete` | `{password}` (or `{confirm:"DELETE"}` for OAuth-only users) permanently deletes the account (non-admin), including temp media, thumbnails, edits, pending Community submissions and use notes on the user's Community posts; buys/ledger rows are detached (`user_id = NULL`) and retained anonymously for accounting/refund reconciliation, and approved Community posts remain public (without their use notes). Returns `409 pending_checkout` if a recent Stripe Checkout is still pending. |

### Community, branding, contact & reports
| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/landing/demo` | Returns `{items, total, how_it_works, faqs}`. Carousel items use built-in samples or published Community pairs with the creator’s final edit. `faqs` is a list of `{q, a}` objects. The page embeds the same payload in `landing-demo-bootstrap` and uses the same FAQ for `FAQPage` JSON-LD. The endpoint sends `Cache-Control: no-store`. |
| GET | `/api/landing/how-it-works` | Public current “How it works” pipeline image pair: `{before, after, custom}` with `src`, dimensions, `source` (`showcase`/`upload`/`default`) and URL versioning; Community sources point at the published entry’s display media and fall back to the built-in sample if the entry is unpublished/deleted (`showcase_unavailable: true`). `Cache-Control: no-store`. |
| GET | `/api/landing/how-it-works/media/<before\|after>` | Serves the uploaded optimized WebP pipeline image (public, long-lived cache with `?v=`, 404 when not custom). |
| GET | `/api/landing/details` | Public admin-curated detail spotlights: `{items, total}` with title, description, `kind`, `source_label`, `crop_mode` (`tracking`/`free`), normalized `crop`/`before_crop` and `after_crop` rectangles `{x,y,w,h}`, source dimensions and display URLs for the original/final-edit pair (`after` points at the final-edit display, with legacy raw fallback). `Cache-Control: no-store`; items whose Community source is unpublished/deleted or whose title is blank are omitted. |
| GET | `/api/showcase?featured=&limit=&offset=` | Published posts paginated (default limit 100, max 200), **newest-published-first** (`published_ts DESC, created_ts DESC, id DESC`); returns `items`, `total`, `offset`, `limit`, `has_more` and `published_count`. `featured=1` is still accepted as a filter for compatibility, but featured flags no longer affect ordering. Each item keeps `before` (original), `after` (raw 8K) and `edited` (the creator's final edit: display/thumb/download URLs, dimensions, bytes, `has_edit`; legacy rows fall back to after), plus public `download_count`. Use notes are never returned here. Media/download URLs are versioned with `updated_ts`. The landing page requests `limit=12` for the latest twelve posts. |
| GET | `/api/showcase/<id>/media/<side>/<display\|thumb>` | Public derivative media for `side` = `before`, `after` (raw 8K) or `edited` (creator's final edit, falling back to after derivatives for legacy rows); does not touch the session so shared caches/CDNs can cache it (30 days with `?v=`, 1 hour without; unpublished entries admin-only). |
| GET | `/api/showcase/<id>/download/<side>` | Public full-resolution download for `side` = `before` (**Original photo**), `after` (**Enhanced 8K**) or `edited` (**Download**, the creator’s unbranded final edit with the raw after file as a fallback for legacy rows). Filenames end `-original`, `-8k` or `-final-edit`; the admin marketing copy is never served here. Each successful public `GET` serving a full file (`200`/`206`) increments `showcase_entries.download_count` by 1 — every file counts, with no dedupe; pending/unpublished entries, `HEAD`/conditional responses and failures never count. The increment is best-effort and does not change `updated_ts`/media URLs. |
| POST | `/api/showcase/<entry_id>/use-report` | Public, optional post-download note for a published post: `{use_type, note?}` where `use_type` is one of `personal` (Personal use or wallpaper), `social` (Social media), `blog` (Blog, article or newsletter), `education` (School or research), `commercial` (Client or commercial project) or `other` (Something else); `note` is optional text, trimmed and capped at 240 chars. No login, account or email is required. Stores only `entry_id`, `use_type`, `note` (NULL when empty) and timestamp in `showcase_use_reports` — no IP or user id; rate-limited in memory to 30 notes/hour/IP (separate from reports). Returns `200 {ok:true, message}`; `404 not_found` for missing/unpublished posts, `400 invalid_use_type`, `429 rate_limited`. Notes are shown only to the photographer. |
| GET | `/api/showcase/mine` | Signed-in owner receipts (`401 auth_required` otherwise): `{items, total}` for the current user's **published** posts only, newest-published first (`published_ts DESC, created_ts DESC, id DESC`). Each item is the public entry payload (including `download_count`) plus `status:"published"`, `use_report_count` (all notes) and `use_reports` (newest first, capped at 100, each `{use_type, note, created_at}`; empty note is `""`). No email, account or other-user data; `Cache-Control: no-store`. Notes are deleted with the post; unpublishing hides the post without deleting them. |
| POST | `/api/showcase/<id>/marketing-copy` | Legacy public Editing-mode render (no longer used by the Community UI; retained for compatibility): `{config:{...watermark/branding...}, edit?:{crop, rotation, zoom, pan_x, pan_y, tilt, tilt_side, out_w, out_h, preset_id, export_mode}, format?: png\|jpg\|webp, logo_png_base64?}`. Always starts from the published entry's clean 8K master, applies projective crop/rotation/zoom/lean/both tilts + branding (uploaded/profile logo, or the built-in infinity mark with `logo:true` and no upload, on the configured `logo_side`), returns an `8image-edited-<id8>.<ext>` attachment with `Cache-Control: no-store`, and never changes stored files. Output dimensions must fit the shared edit/output caps (`400 invalid_edit`); rate-limited to 40/hour/IP with 1 concurrent bake/IP and 2 global (`429 rate_limited` + `Retry-After`). A legacy `{config:{...crop}}` body without `edit` still bakes a cropped/watermarked copy and returns `8image-marketing-*`. |
| GET | `/api/branding` | Signed-in user's saved branding profile: `{branding: {config, has_logo, logo_version}}`. |
| PUT | `/api/branding` | Save the normalized Branding config (text, style, font, logo toggle, `logo_side` `left`/`right`, etc.) as the user's profile; returns `{ok, branding, user}`. `POST /api/branding/config` is an alias. A `logo` toggle with no uploaded logo renders the built-in infinity mark on the configured side. |
| POST | `/api/branding/logo` | `{svg, png_base64}` upload/replace the user's SVG logo (sanitized, max 512 KB; PNG rasterization stored for server-side baking) and save it to their profile. |
| DELETE | `/api/branding/logo` | Remove the user's saved logo. |
| GET | `/api/branding/logo` | Serve the signed-in user's saved SVG logo (`image/svg+xml`). |
| POST | `/api/showcase/<id>/report` | Public `{reason: copyright\|privacy\|other, details?}` report; stored in `showcase_reports`, rate-limited (8/hour/IP). Admins resolve reports via the admin endpoint. |
| POST | `/api/showcase/submissions` | Signed-in owner submits a successful `paid` (or admin-generated) result with available temporary files and a **finalized** current edit: `{generation_id, display_name?, caption?, consent:true, expected_edit_revision?}` (display name ≤60 chars, caption ≤240 chars) → `201 {entry, user, message}`. Eligibility is based on generation mode/files, no active-purchase gate; free-trial results are not eligible. The server renders the unbranded geometry-only final edit into new files and keeps the original and raw 8K untouched. Customer submissions are `pending`; admin submissions publish immediately. **Owner update:** send `update: true` plus `entry_id` (or just `generation_id`) to replace an existing entry's final edit and metadata: customer updates go back to `pending`, admin updates publish immediately, no credit is awarded again; returns `200 {entry, user, message}`. Both paths require a finalized edit (`409 edit_not_finalized`), reject a stale `expected_edit_revision` with `409 edit_changed` and check consent and temporary files. |
| POST | `/api/contact` | Public contact / report-abuse form `{name, email, topic, message}`; validated, rate-limited (5/hour/IP), stored in `contact_messages` with IP/timestamp, and emailed to `CONTACT_EMAIL` when SMTP is configured. Returns `{ok, email_sent}` (the UI confirms receipt and shows a direct-email fallback). |

### Billing
| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/billing/overview` | Signed-in user's pack catalog, Stripe/Tax/Portal availability, purchases (incl. tax/refunds) and balance. The public pack catalog is also returned by `/api/auth/me`. |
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
| GET | `/api/admin/showcase` | List Community posts (incl. final-edit `edited` media, clean-master fields, `download_count`, branding config and report summaries/counts) for moderation. Use notes/receipts are owner-only and are not exposed to admins. |
| GET | `/api/admin/showcase/<id>/media/clean` | Clean raw generated 8K master for the admin **Edited copy** editor preview. |
| GET | `/api/admin/showcase/<id>/marketing` | Serve the admin-only edited copy (`marketing.png`; `?download=1` forces download; 404 when absent). |
| POST | `/api/admin/showcase/<id>/meta` | Edit a post's `display_name` and/or `caption`. |
| POST | `/api/admin/showcase/<id>/approve` | Approve a pending entry, publish it and award 0.25 Community credit to the owner (non-admin customer entries only; four credits add 1 token as `showcase_reward`). |
| POST | `/api/admin/showcase/<id>/reject` | Reject a submission and delete its files. |
| POST | `/api/admin/showcase/<id>/publish` | `{published:bool}` publish/unpublish. |
| POST | `/api/admin/showcase/<id>/feature` | `{featured:bool}` toggle the featured flag (API retained; the admin UI no longer exposes it and Community ordering ignores it for compatibility). |
| POST | `/api/admin/showcase/reorder` | `{ids:[...]}` set Community sort order (API retained; the admin UI no longer exposes it; Community order is newest-published-first). |
| POST | `/api/admin/showcase/reports/<report_id>/resolve` | `{resolved:bool}` mark a Community report resolved. |
| DELETE | `/api/admin/showcase/<id>` | Delete an entry and its files permanently. |
| POST | `/api/admin/showcase/<id>/marketing` | `{config:{...}}` bake a separate admin-only edited copy (branding watermark and/or normalized `crop:{x,y,w,h}`) from the clean master on any Community post (customer or admin-generated). Never changes the Community final edit/raw media; `enabled:false` with no crop deletes the edited-copy file. `/watermark` remains a compatibility alias. |
| POST | `/api/admin/showcase/<id>/restore-clean` | Restore a legacy modified Community post's raw after image to the clean generated master (preserves any old baked file as `marketing.png`; rebuilds raw derivatives). |
| GET | `/api/admin/landing-demo` | Landing hero demo items, built-in catalog, published Community catalog, counts, and current `how_it_works` pipeline images. |
| POST | `/api/admin/landing-demo/reorder` | `{ids:[...]}` reorder landing demo items. |
| POST | `/api/admin/landing-demo/from-showcase` | `{showcase_entry_id}` append a published Community post to the landing demo. |
| POST | `/api/admin/landing-demo/builtin` | `{sample_id}` append a removed built-in sample to the landing demo. |
| POST | `/api/admin/landing-demo/<item_id>` | `{label, note}` edit a landing demo item's label/note. |
| DELETE | `/api/admin/landing-demo/<item_id>` | Remove an item from the landing demo (the built-in sample or Community post is untouched). |
| GET | `/api/admin/landing-pipeline` | Current How it works pipeline images plus `defaults`, per-side `source`/`custom` flags and chosen Community metadata. |
| POST | `/api/admin/landing-pipeline` | Multipart `before` and/or `after` image upload (JPEG/PNG/WebP/HEIC, ≤25 MB each; re-encoded to ≤1600 px WebP), or JSON `{showcase_entry_id}` (pair) / `{before_showcase_entry_id}` / `{after_showcase_entry_id}` to reference a published Community post directly (no file copy; validation rejects missing/unpublished entries). |
| DELETE | `/api/admin/landing-pipeline` | Reset the How it works pipeline to the built-in default sample and delete uploaded files. |
| GET | `/api/admin/landing-details` | Detail spotlight items, available sources (built-in samples + published Community posts) and counts. |
| POST | `/api/admin/landing-details` | Create a spotlight: `{kind: builtin\|showcase, sample_id?/showcase_entry_id?, title?, description?, crop_mode?: tracking\|free, crop:{x,y,w,h}, after_crop?:{x,y,w,h}}`. Blank title/description is allowed as a draft (hidden publicly until titled). |
| POST | `/api/admin/landing-details/reorder` | `{ids:[...]}` reorder detail spotlights. |
| POST | `/api/admin/landing-details/<item_id>` | Update a spotlight's source/title/description/crop mode/crops; switching to `tracking` syncs `after_crop` to the before crop. |
| DELETE | `/api/admin/landing-details/<item_id>` | Remove a detail spotlight. |
| GET | `/api/admin/watermark/fonts?q=&category=&limit=&offset=` | Admin alias for searching the bundled fonts + Fontsource catalog. Public categories are `sans-serif`, `serif`, `display`, `handwriting`, `monospace` plus curated style categories `bold-headline`, `condensed`, `elegant`, `modern`, `vintage`, `tech`, `minimal`; each font exposes `categories` and results are sorted by popularity within the selected category. |
| GET | `/api/admin/2fa/status` | `{enabled, recovery_codes_remaining}`. |
| POST | `/api/admin/2fa/setup` | Generates a pending TOTP secret, otpauth URI and QR data URL. |
| POST | `/api/admin/2fa/enable` | `{code}` → enables 2FA, returns 8 recovery codes once and revokes other sessions (current browser stays signed in). |
| POST | `/api/admin/2fa/disable` | `{password, code}` → disables 2FA; replay-protected, rate-limited; revokes other sessions. |
| POST | `/api/admin/2fa/recovery-codes` | `{code}` → replaces recovery codes (replay-protected, rate-limited) and returns the new set once. |

The Community admin helper routes (`GET media/clean`, `GET marketing`, `POST meta`,
`POST reports/<report_id>/resolve`) are also reachable under `/api/showcase/admin/...` as
compatibility aliases.

### Branding font catalog (public; `/api/watermark/fonts` path retained)
| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/watermark/fonts?q=&category=&limit=&offset=` | Public searchable/paginated Fontsource + bundled font catalog (`limit` ≤100, `offset` paging; returns `items` with `categories`, `total`, `offset`, `limit`, and the category list including the extra style categories) used by the shared Branding panel in Generator/History and the admin Edited-copy editor. |
| GET | `/api/watermark/fonts/<font_id>` | Compact metadata for a bundled or Fontsource font (`family`, `category`, `weights`, `variable`, `builtin`). |
| GET | `/api/watermark/fonts/<font_id>/<weight>.ttf` | Cached static font file for the resolved weight (downloaded from Fontsource on demand and stored under `FONT_CACHE_DIR`). Fontsource metadata often advertises only WOFF2, so the server derives and tries the matching TTF first, then falls back to WOFF2; the legacy `.ttf` URL serves either with the matching `font/ttf` or `font/woff2` Content-Type. The one cached file is used by both browser preview/export and Pillow baking. Throttled per IP: 300 requests/minute overall, 90 cache misses/5 minutes, 3 concurrent upstream downloads (wait up to 8 s, then `429 rate_limited` + `Retry-After`); cached hits never consume the miss budget. |

### Utility
| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/robots.txt` | Dynamic crawler rules (private app/API paths disallowed) + sitemap URL. |
| GET | `/sitemap.xml` | Public pages sitemap using `PUBLIC_BASE_URL`. |
| GET | `/testimonials` | 301 legacy redirect to `/showcase` (query string preserved). |
| POST | `/api/analytics/event` | Public first-party event beacon (`page_view`, `cta_click`, `pricing_view`, `signup_start`, `login_start`, `checkout_click`, `contact_click`, `faq_open`); CSRF-protected and IP-rate-limited. |
| GET | `/api/health` | Liveness check. |
| POST | `/heartbeat`, `/bye` | Browser heartbeat for local auto-shutdown (`SAAS_MODE=0`); no-op 204 in SaaS mode. |
| POST | `/client-log` | Forwards browser messages to the server log; rate-limited per IP (60/min) and logged as warnings, never error-alert triggers. |

---

## Database schema

SQLite `instance/8image.db` (WAL, foreign keys on, `BEGIN IMMEDIATE` for writes):

- `users` — email (unique, case-insensitive), optional scrypt password hash, name, avatar,
  `is_admin`, `is_active`, `token_balance`, `free_generations_remaining`,
  `showcase_quarters`/`showcase_approved_total` (0.25-credit progress toward 1 token),
  **`session_version`**, `signup_ip`/`signup_subnet`/`signup_device`, `email_canonical`,
  `signup_source`/`signup_medium`/`signup_campaign`/`signup_referrer`,
  `email_verified`/`email_verified_at`, `stripe_customer_id`, `totp_secret`, `totp_enabled`,
  `totp_last_step`, `branding_config` (last used branding text/style/logo-side JSON),
  `branding_logo_svg`/`branding_logo_png`/`branding_logo_ts` (per-user uploaded SVG logo and its
  rasterized PNG for server-side baking), timestamps.
- `oauth_accounts` — `(provider, provider_user_id)` unique → `user_id`; provider email/username.
- `generations` — id (uuid), user, Kie **`task_id`**, status, mode (`free`/`paid`/`admin`),
  `tokens_charged`, `refunded`, watermark, original filename, error, timestamps/duration,
  `credits_consumed`, `cost_usd`, `file_expired`, `ip`, `device_hash`, `idempotency_key`,
  `moderation_status`, `moderation_reason`, local media paths (`original_media_path`,
  `result_media_path`), `media_expires_ts`/`media_deleted`, `expiry_reminder_sent`, and
  Community eligibility/credit fields.
  Legacy `input_url`/`output_url`/`file_name`/`file_size` columns are kept for migration but are
  **never populated** by current code.
- `purchases` — Stripe session id (unique), payment intent, pack, amount cents, tokens, currency,
  status, `tax_cents`, `refunded_cents`, `refunded_at`, `refund_reason`, `stripe_refund_id`,
  `tokens_clawed`, timestamps. `user_id` is nullable with `ON DELETE SET NULL`, so financial rows
  survive account deletion for accounting/refund reconciliation.
- `token_transactions` — append-only ledger: delta, type (`purchase`, `admin_credit`,
  `admin_debit`, `generation`, `refund`, `free_generation`, `free_refund`, `showcase_reward`),
  reason, generation, purchase, actor admin, Stripe session, balance after, timestamp. `user_id`
  is nullable with `ON DELETE SET NULL` for the same reason.
- `password_resets` — user, SHA-256 token hash, expiry, used flag, timestamps.
- `email_verifications` — user, SHA-256 token hash, expiry, used flag, timestamps.
- `analytics_events` — event name, optional user id (set null on account deletion), anonymous
  visitor id, page path, referrer host, UTM source/medium/campaign, small JSON meta, timestamp.
  No IP address, cookie or third-party identifier is stored.
- `generation_thumbnails` — generation id (PK, cascade), mime, JPEG bytes BLOB, timestamps.
  Deleted when the generation expires or the account is deleted.
- `generation_edits` — one current non-destructive edit recipe per paid/admin generation: label,
  preset, rotation, zoom, `pan_x`, `pan_y`, perspective `tilt`, side-to-side `tilt_side`, normalized crop, export
  mode, output dimensions, optional branding `watermark_config` (text/font/logo/etc.),
  `finalized_at`/`finalized_ts` and generation/user ids, timestamps. Saving again updates this row
  in place; a draft save clears finalization and `/finalize` sets it again. Cascade-deleted;
  free-trial generations do not expose edits.
- `showcase_entries` — Community post metadata: owner (detached on account deletion),
  generation, status, optional display name/caption, `is_admin`, admin edited-copy config
  (branding/watermark + optional normalized `crop` for the admin-only marketing copy), clean raw
  `after_*` master paths/dimensions/bytes, the creator's final-edit fields (`edited_full_path`,
  `edited_display_path`, `edited_thumb_path`, `edited_width`, `edited_height`, `edited_bytes` and
  geometry-only `edit_recipe`; legacy rows have no edited files and fall back to raw after),
  `credit_awarded`, `download_count` (public full-file downloads, `NOT NULL DEFAULT 0`),
  `approved_by_user_id`, legacy featured/order flags and timestamps.
- `showcase_reports` — Community reports: entry id, reason (`copyright`/`privacy`/`other`),
  details, reporter IP, resolved flag and timestamp; deleted when the entry is deleted.
- `showcase_use_reports` — optional visitor use notes for published posts: entry id, `use_type`
  (`personal`/`social`/`blog`/`education`/`commercial`/`other`), optional `note` (trimmed, ≤240
  chars, NULL when empty) and `created_at`/`created_ts`, indexed on `(entry_id, created_ts DESC)`
  and `created_ts`. **No IP, user or email columns.** Notes are shown only to the photographer via
  `/api/showcase/mine` and are deleted with the post (admin delete/reject and pending cleanup) or
  when the owning account deletes itself (published posts remain public); unpublishing keeps them,
  and they are not included in the account JSON export.
- `landing_demo_items` — curated landing hero demo: `kind` (`builtin`/`showcase`), `sample_id` or
  `showcase_entry_id`, label, note and sort order; seeded once with the nine built-in samples,
  managed from **Admin → Landing demo**. The [examples](#before--after) show one possible selection.
- `landing_detail_items` — curated landing-page **Detail spotlights**: `kind` (`builtin`/`showcase`),
  `sample_id` or `showcase_entry_id`, title, description, `crop_mode` (`tracking`/`free`), normalized
  before crop (`crop_x`/`crop_y`/`crop_w`/`crop_h`), optional independent after crop
  (`after_crop_x`/`after_crop_y`/`after_crop_w`/`after_crop_h`, falling back to the before crop) and
  sort order. Seeded once with two built-in examples and managed from **Admin → Detail spotlights**.
  The after side uses the Community post’s final edit when available.
- `contact_messages` — contact/report-abuse form submissions: name, email, topic, message, IP,
  `email_sent` flag and timestamps.
- `abuse_events` — persistent free-trial/sign-up counters (kind, scope, hashed key, amount, user
  and generation references, timestamp); retained across account deletion and pruned after
  `ABUSE_EVENT_RETENTION_DAYS`.
- `admin_recovery_codes` — admin user, keyed HMAC-SHA256 hash of each single-use code, used flag/time.
- `app_meta` — reserved key/value metadata (also stores the `landing_how_it_works_v1` pipeline
  source metadata: chosen Community post ids and/or upload dimensions; uploaded files live under
  `media/landing/how-it-works/`, and `showcase_missing_since_v1:<entry_id>` first-seen timestamps
  for the missing-media grace period).

Existing databases are migrated automatically (all new columns/tables added, legacy
`DATA_DIR/generations` files purged, legacy rows without a task ID marked expired, and the
`purchases`/`token_transactions` tables rebuilt with nullable `SET NULL` user foreign keys). Phase
2 adds `tilt_side` + finalization columns to `generation_edits` and the `edited_*`/`edit_recipe`
final-edit columns to `showcase_entries`; existing rows keep working via defaults and the raw-after
fallback. The Community pass adds `showcase_entries.download_count` (existing rows default to 0)
and the `showcase_use_reports` table. The editor adds `generation_edits.pan_x` and
`generation_edits.pan_y` with defaults of 0 so existing recipes keep their centred zoom.
The migration batch — DDL, financial-table rebuilds, `abuse_events` backfill and one-time landing
seeds plus their `app_meta` markers — runs in one `BEGIN IMMEDIATE` transaction, so a failure rolls
back cleanly and retries on the next startup; the backfill is also duplicate-safe for databases
partially populated by older releases. Legacy clean-showcase repair records its completion marker
only when every selected entry succeeds, so failed entries retry on later startups.
A background maintenance thread (every 6 hours) prunes expired abuse/analytics rows and old
password-reset/verification tokens, cleans expired temporary media, expires pending Community
submissions older than the fixed 14-day window, and handles entries with missing media safely:
destructive media cleanup is skipped when `MEDIA_DIR`/`MEDIA_DIR/showcase` (or the temp directory)
looks missing, empty or unmounted; **published** Community posts are never auto-deleted for
missing files; other entries are removed only after their required media has been missing for 48
hours (first-seen stored in `app_meta`) and cleanup also stops if a row is published before the
delete. Deleting/rejecting/cleaning up a post also removes its rows from `showcase_reports` and
`showcase_use_reports`. Temporary paid/admin media and permanent Community media live under the
media directory instead.

---

## Testing

[CI](.github/workflows/ci.yml) builds `frontend/dist` once and uses that build for the
backend tests, full Chromium suite and targeted Firefox suite. The browser jobs upload logs
and screenshots, including on failure. The [deployment script](deploy/deploy.sh) runs the
same suites against a private build before restarting the app.

### Prepare a local test checkout

Start from the repository root with the [virtual environment](#quick-start) active. The
backend tests include SPA and Help checks, so build the frontend first. For Linux CI hosts,
use `python -m playwright install --with-deps chromium firefox` if browser libraries are missing.

```bash
python -m pip install -r requirements-dev.txt
python -m playwright install chromium firefox
npm --prefix frontend ci
npm --prefix frontend run build
```

Use a clean shell for each terminal. The following **test-only** values follow the isolated
CI setup. Set them in both terminals so the app and UI runner use the same test admin.
Use an empty environment file and leave `MEDIA_DIR`, `FONT_CACHE_DIR` and `LOG_FILE`
unset so the test data directory owns those paths. Existing process variables win over
dotenv values.

```bash
export ENV_FILE=/dev/null
export KIE_API_KEY=test-kie-key
export ADMIN_EMAIL=admin@8image.app
export ADMIN_PASSWORD='Temporary-UI-fixture-8image'
```

In PowerShell, use `$env:ENV_FILE = 'NUL'` and set the other values with the same
`$env:NAME = 'value'` syntax. The test scripts disable normal worker startup and use
disposable databases. Keep real credentials and production storage out of these shells.

### Run the checks

1. Run `python tests/test_saas_backend.py`. It creates a temporary data directory and
   checks the API, accounts, authorization, generation, billing, media, editing, Community,
   migrations, cleanup and public pages with mocked providers.
2. Run `python tests/e2e_server.py` in terminal one. Wait for `E2E_SERVER_READY`.
   The server listens on `http://127.0.0.1:5566` and **deletes its data directory on
   startup**, normally `tools/.e2e-data`. It seeds sample photos and users, captures
   outgoing mail locally and provides fake checkout and portal redirects.
3. Run `python tests/ui_e2e.py` in terminal two for Chromium. The suite exercises the
   public site, Help, accounts, billing, generation, touch gestures, keyboard navigation,
   native crop dimensions, branded downloads, Community publishing and admin tools.
4. Stop the test server, start it fresh, then run the same Firefox selection as CI from
   terminal two. The mobile multi-touch checks use Chromium’s DevTools protocol.

```bash
E2E_BROWSER=firefox \
E2E_ONLY=test_public_pages,test_editor_preview_pipeline_and_branding,test_paid_generator_editor_and_history,test_paid_marketing_watermark \
python tests/ui_e2e.py
```

For a focused run, set `E2E_ONLY` to comma-separated section names from
[tests/ui_e2e.py](tests/ui_e2e.py). Start a fresh server before each run. To run suites
in parallel, give each server a unique `E2E_PORT` and disposable `E2E_DATA_DIR`. Set the
same `E2E_DATA_DIR` on its runner so it can find the captured emails, and point `E2E_BASE`
to that server’s loopback URL. Leave `E2E_FULL_RES_RESULT` unset for the standard browser
suite, which expects the default test image sizes. The suite changes data and rejects
remote targets by default.

The frontend CI job also runs `node tools/help_media/export_guide.mjs --check`.
It verifies that the written guide matches the current Help content and checks
the recording files, durations, captions and transcript timestamps against the manifest.
See the [Help media instructions](tools/help_media/README.md) to update the recordings.

### Optional checks

- Run `python tests/editor_viewports.py` against a fresh local test server to try
  portrait and landscape photos on phones, tablets and desktops. Add `--safe-area`
  to simulate a phone notch and home indicator, or `--size 360x640` to check a
  specific size. The script edits and saves photos in the test account.
- [Desktop walkthrough](tests/desktop_walkthrough.py) opens a headed Firefox session
  and a separate step panel on Windows. It also needs a fresh test server.
- Run the [Help playback checks](tools/help_media/README.md) to test videos, GIF
  fallbacks, navigation and responsive layouts in the browser.
- [Live Kie smoke test](tests/live_kie_smoke.py) submits **one billable enhancement**.
  Run it separately from the mocked tests with isolated local settings, a real Kie key
  and test admin credentials. Opt in with `LIVE_KIE_SMOKE=1 python tests/live_kie_smoke.py`
  in Bash. It checks quota, storage of the original and result, downloads and history.

---

## Privacy & security notes

- **Photo storage.** Kie.ai processes uploaded photos. For paid/admin generations, 8image
  keeps the EXIF/GPS-stripped original and raw 8K PNG under `DATA_DIR/media/temp` for
  14 days. Failed generations retain accounting metadata, and the app removes their temporary
  media. The worker deletes free-trial uploads after submission to Kie succeeds.
  Free-trial results carry a tiled/repeated watermark and cannot be cropped or rotated in the app.
  8image keeps Kie task IDs, metadata, saved edit recipes, and a small JPEG preview thumbnail BLOB
  in SQLite. Community posts are submitted or updated with an explicit consent checkbox
  (the original photo, raw 8K result and the creator's unbranded final edit become public
  permanently for reuse) and copied into permanent Community storage; branding is never
  included in the Community final edit. Approved non-admin posts earn 0.25 Community credit.
  When SMTP is configured,
  lifecycle emails can notify users when an image is ready and shortly before a paid/admin file
  expires.
- **Community recognition loop:** `showcase_entries.download_count` is a public aggregate counter
  incremented when a successful public download serves a post's original, enhanced 8K or final edit
  full file (no count on `HEAD`/conditional/failed responses, pending or unpublished posts; no
  user, account or IP is stored with the count). The optional **"Using this photo?"** form after
  a download stores only the chosen use type (one of six), an optional note (≤240 characters)
  and the timestamp in `showcase_use_reports`; it stores **no IP address, account, email or other
  identifier** and requires no login. The form is rate-limited by client IP in memory (30 notes/
  hour/IP, separate from the abuse-report limiter); the IP is not written to the table or logs
  (the log line includes only the entry id and use type). Use notes are shown only to the
  photographer who owns the post — through `GET /api/showcase/mine` and the **Your Community
  posts → View receipts** panel — are not exposed to admins or the public API, and are deleted
  with the post or when the photographer deletes their account (published posts remain public).
  The account JSON export omits these notes. Unpublishing hides the notes and republishing
  makes them visible to the photographer again.
- **Private photos expire after 14 days.** Download any photos you want to keep before then.
  Expiry deletes thumbnails and makes saved edits unusable without the source image.
  Deleting an account removes account data, temporary media, thumbnails, saved edits, pending
  Community submissions and the use notes its Community posts received; approved Community posts
  remain public, and purchase/token-ledger rows are preserved with `user_id` set to NULL
  (anonymized) for legal, accounting and refund reconciliation.
- Passwords are hashed with scrypt; sessions are signed HttpOnly/SameSite=Lax cookies with
  server-side versioning. Disabling an account, changing/resetting its password, enabling admin
  2FA, and admin password sync all rotate or revoke sessions. OAuth access tokens are never stored.
- CSRF token required on state-changing API calls; Stripe webhook verified by signature.
  Production refuses a weak/placeholder `SECRET_KEY` or a known placeholder admin password; responses send HSTS, CSP,
  `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and `Permissions-Policy`.
- Uploads are validated by magic bytes + size and converted safely when HEIC/HEIF; filenames are
  sanitized and only kept as metadata.
- **Bounded media work and fail-safe cleanup:** edit/render outputs are capped at 10,880 px/side and
  67,108,864 total pixels; signed-in renders, Community bakes, HEIC conversion and public
  font-file downloads are rate- and concurrency-limited (`429` + `Retry-After`, in-process for the
  single-Waitress deployment). Retention uses one fixed 14-day clock. Destructive media cleanup
  verifies that `MEDIA_DIR` storage looks healthy and non-empty before acting, never auto-deletes
  published Community posts for missing files, and removes non-published broken entries
  only after a 48-hour missing-media grace. Migrations/backfills/seed markers are transactional,
  and failed one-time legacy repairs retry on later startups.
- Admin access is DB-role-only, guarded at the blueprint level, and cannot be claimed by
  registration or OAuth. Admin addresses and internal OAuth placeholders are reserved. Admin 2FA
  is TOTP-based; login and step-up actions (disable 2FA / regenerate recovery codes) reject replayed
  TOTP steps and are rate-limited; recovery codes are stored as keyed HMAC-SHA256 hashes. (TOTP
  secret is stored in the local SQLite DB — protect DB backups.)
- The [trial limits](#token-free-trial--watermark-policy) use a browser-generated
  digest of canvas, WebGL and user-agent data. The server hashes this value with
  `SECRET_KEY` and uses it only for trial checks. Keep these records separate from
  analytics. Turnstile verification runs on the server and fails closed when enabled.
- Optional OpenAI moderation receives a downscaled copy of uploads. If that check is
  unavailable, generation proceeds to Kie's safety filter.
- **Analytics privacy:** first-party and cookie-less. The browser stores a random visitor ID and
  first-touch campaign parameters in `localStorage` (no cookies); events store page path,
  event name, referrer host, UTM values and an optional user id — never the IP address or any
  device fingerprint. Device hashes used for trial limits are kept separate from analytics. Do Not Track browsers are not tracked, and `analytics_events.user_id` is set
  to NULL when an account is deleted. Analytics rows are pruned after
  `ANALYTICS_EVENT_RETENTION_DAYS` (default 730). UI fonts are self-hosted (no Google Fonts
  requests); the branding font catalog is fetched server-side from Fontsource and cached
  under `FONT_CACHE_DIR`, and browsers load visible preview/export files through the public
  same-origin `/api/watermark/fonts/...` endpoints. Analytics uses no third-party scripts
  or advertising pixels. When enabled, Cloudflare Turnstile loads a separate CAPTCHA script.
- **Contact and reports:** the contact/report form stores submissions in `contact_messages`
  (name, email, topic, message, IP, support-notification status, timestamp) and forwards/notifies
  support by email when SMTP is configured; Community reports are stored in
  `showcase_reports` with a resolution flag so admins can review/resolve them (reports are removed
  when the post is deleted; use notes are a separate table and are never exposed to admins).
  Contact, report and use-report endpoints are rate-limited and sanitized.
- `.env`, `instance/`, `frontend/dist/`, `venv/`, `results/` and logs are git-ignored.
- The [test setup](#testing) uses an isolated data directory. The [restore procedure](#back-up-and-restore)
  explains how to keep stale SQLite `-wal` and `-shm` files out of a restored database.
- Admin APIs never expose password hashes or OAuth tokens.

---

## Launch readiness

Use this checklist for each installation. The automated tests mock external services,
so they cannot confirm that a provider account or webhook is ready.

- **Customer journey.** Check sign-up, verification, each enabled social login, a
  watermarked trial and paid photo editing on a phone and desktop. Confirm the
  downloaded dimensions match **Full resolution** and the saved crop reopens in
  **My photos**. Verify that sharing requires separate consent.
- **Payments.** Exercise Checkout, signed webhook delivery, receipts, the Customer
  Portal and refunds in Stripe test mode. Check credit changes in **Admin → Purchases**
  and the user ledger. Verify tax and payment settings for your installation.
- **Messages and policies.** Test verification, password reset and support delivery.
  Review the [public policies](#public-policies-and-support), business identity,
  contact details and refund process before accepting payments.
- **Site and content.** Check the public origin, canonical links, social sharing image and
  `/sitemap.xml`. Review **Admin → Landing demo** and **Detail spotlights** on desktop
  and mobile. Verify the [Help guide](frontend/public/help/8image-help-guide.txt)
  and its walkthroughs match the deployed controls.
- **Operations.** Enable admin TOTP, store recovery codes securely, verify the host and
  external uptime monitors, and rehearse a restore from an off-host backup. Review error
  notifications, usage limits and provider spend in the admin dashboard and provider accounts.

---

## Production deployment

The [reference deployment](deploy) uses a single Waitress process listening on
`127.0.0.1:8230`, behind an HTTPS reverse proxy or Cloudflare Tunnel. The scripts use
absolute paths. Adapt them together if you change the service user, checkout, virtual
environment, data directory or port.

### Provision the host

| Path | Purpose |
| --- | --- |
| `/srv/8image/app` | Clean Git checkout on the intended tracking branch, normally `main`. Run deployments as the checkout owner. |
| `/srv/8image/venv` | Python virtual environment with runtime and test dependencies. |
| `/srv/8image/app/.env` | Private service configuration. The reference permissions are `root:8image` and `0640`. |
| `/srv/8image/instance` | Writable data directory owned by `8image:8image` for SQLite, photos, cached fonts and logs. |
| `/var/backups/8image` | Root-only backup directory. Store a second copy off the host. |

Start with [the example configuration](.env.example). Set strong admin credentials,
a random `SECRET_KEY` and your provider credentials. The example below assumes exactly
one trusted proxy and traffic arriving exclusively through Cloudflare. Replace the
hostname with your public origin. Route the proxy to `http://127.0.0.1:8230` and configure
it to supply the original host, scheme and client IP.

```dotenv
PUBLIC_BASE_URL=https://photos.example.com
SAAS_MODE=1
HOST=127.0.0.1
PORT=8230
TRUST_PROXY=1
TRUST_CLOUDFLARE_IP=1
COOKIE_SECURE=1
DATA_DIR=/srv/8image/instance
```

`TRUST_CLOUDFLARE_IP` defaults to enabled with `TRUST_PROXY=1`. For a different proxy,
set `TRUST_CLOUDFLARE_IP=0` and configure the proxy to overwrite forwarding headers.
The [systemd unit](deploy/8image.service) runs as `8image` with `ProtectSystem=strict`
and `ReadWritePaths=/srv/8image/instance`. Keep writable paths under that directory
or adapt both the unit and the backup script.

Install Git, Node.js, npm, Bash, curl, cmp, tar, rsync and Python with venv support. With
the directories and service account prepared, provision the test tools as the checkout
owner so Playwright can find its browsers during deployment.

```bash
cd /srv/8image/app
python3.12 -m venv /srv/8image/venv
/srv/8image/venv/bin/python -m pip install -r requirements-dev.txt
/srv/8image/venv/bin/python -m playwright install chromium firefox
```

If browser system libraries are missing, run
`/srv/8image/venv/bin/python -m playwright install-deps chromium firefox` with the host's
privilege wrapper. Repeat the browser installation after Playwright version changes.

Install the following host files separately. [deploy/deploy.sh](deploy/deploy.sh) updates
the app and frontend. It leaves installed service, cron, backup, monitoring and log rotation
files alone.

| Repository file | Install location and action |
| --- | --- |
| [8image.service](deploy/8image.service) | `/etc/systemd/system/8image.service`. Reload systemd after changes and enable the unit for startup. |
| [8image-backup](deploy/8image-backup) | `/usr/local/sbin/8image-backup`, executable by root. Schedule daily, for example in `/etc/cron.d/8image-backup`, with output to `/var/log/8image-backup.log`. |
| [8image-monitor](deploy/8image-monitor) and [monitor cron](deploy/8image-monitor.cron) | `/usr/local/sbin/8image-monitor` and `/etc/cron.d/8image-monitor`. The cron runs every five minutes. Set `MONITOR_PUBLIC_URL` to your public `/api/health` URL in the cron environment and the test shell. Check SMTP settings and run `8image-monitor --dry-run` as root. |
| [logrotate-8image](deploy/logrotate-8image) | `/etc/logrotate.d/8image`. Rotates the app and backup logs daily, keeping 14 rotations. |

### Deploy an update

Take a backup before schema or data changes. From the clean checkout, run
`(umask 022; bash deploy/deploy.sh)`. If the incoming release changes the deploy script,
review the new script first. Run it before advancing the checkout so it can remember
the previous commit for rollback.

```bash
cd /srv/8image/app
git fetch origin main
git diff HEAD FETCH_HEAD -- deploy/deploy.sh
(umask 022; bash <(git show FETCH_HEAD:deploy/deploy.sh))
```

The script chooses `vsudo` if available, then `sudo`. Set `SUDO_CMD` to use a different
wrapper. A normal deployment proceeds as follows.

1. Refuse a dirty tree, remember `HEAD`, fast-forward the tracked branch and install
   runtime Python dependencies in the shared virtual environment.
2. Check that Playwright can launch both browsers. Extract the tracked files from the
   new commit with `git archive`, run `npm ci` and build a private frontend.
3. Run backend checks against that build, then full Chromium and targeted Firefox.
   Each browser run uses a fresh mock server on `127.0.0.1:5566`. Leave that port free.
4. Restart `8image.service`. After the local `/api/health` endpoint reports `status: ok`,
   move the tested frontend into `frontend/dist`. Verify the public health endpoint, the
   landing page, Help and sign-in. Enable TOTP under **Admin → Security** on first setup.

The checkout owner builds the files, and the service account reads them. Use a creation
mask such as `022` for the deployment. A restrictive mask like `077` can leave the public
build readable only by the checkout owner. Use `mktemp` for a private log if needed.
Keep the permissions on `.env`, the database and customer media separate.

**Verify the published site** after the script finishes. A missing or unreadable
`frontend/dist/index.html` can return a fallback page with HTTP 200 while
`/api/health` still reports success. In Bash, adjust the public origin for your host.
This checks the three pages against the published JavaScript filename, then compares
the served file with the build on disk.

```bash
(
  set -euo pipefail
  cd /srv/8image/app
  public=https://image.8thfloorhq.com
  entry=$(grep -Eo '/assets/index-[[:alnum:]_-]+\.js' frontend/dist/index.html)
  for origin in http://127.0.0.1:8230 "$public"; do
    for route in / /login /help; do
      html=$(curl -fsS --max-time 20 -H 'Cache-Control: no-cache' "$origin$route")
      if [[ "$html" != *"$entry"* ]]; then
        echo "Missing $entry on $origin$route" >&2
        exit 1
      fi
    done
    curl -fsS --max-time 30 "$origin$entry" | cmp - "frontend/dist$entry"
    echo "Verified $origin with $entry"
  done
)
```

Open the public site in a fresh browser session as well. Drag the comparison, follow
the trial button to signup and play a Help demo before announcing the release.

**If a build or test fails**, the running process and published frontend stay in place.
The checkout and Python environment may already have advanced. Investigate before manually
restarting the service. When a UI suite fails, the script prints the directory holding its
logs. `SKIP_TESTS=1` and `SKIP_UI_TESTS=1` bypass the backend and browser checks respectively.
Reserve those overrides for emergencies.

**If a restart, health check or frontend activation fails**, the script attempts to restore
the previous code, dependencies and frontend, then restart and verify the service. Changes to
tracked files during deployment can block automatic rollback. Check the reported commit,
service journal and any retained frontend backup. Database migrations and media changes are
outside this rollback. Push a fix or revert before retrying a failed release.

### Back up and restore

The backup job uses SQLite’s online backup API, copies `.env` when present and takes an
incremental media snapshot using hard links to unchanged files. It retains the newest 14
of each in `/var/backups/8image`. Check the job output and off-host copies regularly.
Rehearse the following on an isolated host.

1. Choose a matching `8image-<stamp>.db`, `media-<stamp>/` and, if needed, `env-<stamp>.bak`.
   Stop the service and preserve the current files separately.
2. Restore the database to `/srv/8image/instance/8image.db`. Move aside stale `8image.db-wal`
   and `8image.db-shm` files before opening the restored database.
3. Restore the matching media snapshot to `/srv/8image/instance/media`, including temporary
   masters, public Community files and uploaded landing assets. Restore configuration only if
   needed. Verify owner, permissions and configured paths before starting the service.
4. Start the service. Check local and public health, log in, open **My photos** and inspect a
   Community post and its downloads. Confirm the restored database and files match.

The host monitor checks systemd, health endpoints and application errors. An external
uptime monitor can still alert you when the host or its network is unreachable.

---

## Troubleshooting

- **`KIE_API_KEY is not configured`** — set it in `.env` and restart.
- **Kie 402 / 433** — Kie balance or API-key spend cap exhausted; top up/raise the cap. User quota
  is refunded when a generation cannot start.
- **Kie 429** — submission pacing/rate limit; limiter retries with backoff. Sustained 429s mean
  it's time to request a higher Kie rate limit.
- **HEIC upload fails** — ensure `pillow-heif` is installed (`pip install -r requirements.txt`)
  for server-side conversion; HEIC/HEIF photos are converted by `POST /api/convert-heic` on the
  server (works in Firefox, Chrome, Safari and mobile browsers; no client WASM decoder).
- **Branding fonts fail to load or previews stay blank** — the server downloads Fontsource
  metadata and static font files on demand (TTF when available, otherwise WOFF2); ensure outbound
  HTTPS access and a writable `FONT_CACHE_DIR`, then check `DATA_DIR/8image-log.txt` for `font_api`
  warnings.
- **"This image has expired" (410)** — the 14-day private photo window has ended or
  the provider no longer has the file. Download private photos before expiry.
- **"Could not download this image from Kie.ai right now" (502)** — transient Kie CDN issue; retry.
  The generation is not marked expired by this error.
- **Generation timed out** — exceeded `GENERATION_TIMEOUT_SECONDS` (480s); token/free credit is
  refunded automatically. Check Kie logs for the task ID.
- **Payments are temporarily unavailable** — add `STRIPE_SECRET_KEY` (and `STRIPE_WEBHOOK_SECRET`), restart.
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
- **Frontend build missing** — run `npm --prefix frontend ci` and `npm --prefix frontend run build` from the repository root.
- **SQLite `database is locked`** — usually a long manual transaction; WAL + 15s busy timeout are
  enabled. Don't run two server processes against the same `DATA_DIR`.
- **Upload too large** — the default limit is 50 MiB (`MAX_UPLOAD_MB`). Also check
  the 20,000 px per-side and 80-megapixel limits, including after HEIC conversion.

---

## License & acknowledgements

- **License:** [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0). You are free to
  use, modify and self-host 8image; if you run a modified version as a network service, the AGPL
  requires you to make the corresponding source available to your users. See [LICENSE](LICENSE)
  for the full terms. Copyright © 2026 8thfloorhq.
- **Source:** the public repository is
  <https://github.com/Trengambit/8image>; the shared site footer links to **Source code
  (AGPL-3.0)** on public and signed-in pages.
- Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md), our
  [Code of Conduct](CODE_OF_CONDUCT.md), and [SECURITY.md](SECURITY.md). Bug reports and feature
  requests can use the issue forms; PRs should follow the pull-request template.
- Powered by [Kie.ai](https://kie.ai) and Google's **Nano Banana 3** model.
- Bundled Branding fonts — Space Grotesk, Inter, Oswald, Playfair Display, Montserrat, Caveat and
  JetBrains Mono — are included under the SIL Open Font License 1.1. Their license notices
  (`assets/fonts/OFL*.txt`) are copied into `frontend/public/fonts/` alongside the font files.
- Logo artwork generated with Nano Banana 3 via `tools/generate_logo.py`.
- Built-in landing examples use Unsplash photos enhanced with 8image. The README pairs
  and close-ups use previews of approved Community posts. The screenshots and workflow
  animation show the phone editor and public site. The [repository social preview](.github/social-preview.png)
  uses a street-sedan Community pair saved in [assets/github](assets/github).
- Brand: [8thfloorhq.com](https://8thfloorhq.com).
