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
  <a href="https://github.com/Trengambit/8image/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Trengambit/8image/actions/workflows/ci.yml/badge.svg" /></a>
</p>

<p align="center">
  <picture>
    <source type="image/webp" srcset="assets/readme/hero-before-after.webp" />
    <img src="assets/readme/hero-before-after.gif" alt="Before and after: real public-gallery photos — Arena, Night street signs, Storm cloud over the park, Towers and storm clouds and Winter branches in falling snow — enhanced by 8image" width="420" />
  </picture>
</p>

<p align="center">
  <a href="https://image.8thfloorhq.com"><strong>Try it live → image.8thfloorhq.com</strong></a>
  &nbsp;·&nbsp; up to 2 free enhancements &nbsp;·&nbsp; no subscription &nbsp;·&nbsp; AGPL-3.0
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

**8image** is a self-hosted SaaS for photo enhancement powered by
[Kie.ai's Nano Banana 3](https://docs.kie.ai/market/google/nano-banana-3) (`nano-banana-3`)
at **8K PNG**. Users create an account, may get **up to 2 free watermarked enhancements** (subject
to email verification when email is enabled and per-account/device/network limits), then buy
prepaid token packs with **Stripe Checkout** and generate clean images at **1 token per image**.

Key product rules:

- **Volume token pricing:** $1 → 2, $5 → 15, $10 → 40, $20 → 90, $50 → 250,
  $200 → 1,200 tokens. Bigger packs are cheaper per image; every tier is profitable
  (see margin table below).
- **Temporary full-resolution media for paid/admin generations; Kie-only for free trials.**
  8image stores the uploaded original (EXIF/GPS stripped, orientation applied) and the generated
  8K PNG for paid/admin generations in `DATA_DIR/media/temp/<generation-id>/` for **14 days**, so
  History viewing and downloads stay fast and survive a slow Kie CDN. Free-trial uploads are
  deleted after Kie accepts them and free results stay only at Kie.ai (watermarked with a
  tiled/repeated watermark on the fly when downloaded, and not cropped, rotated or edited in the app).
  Kie.ai also keeps media for **14 days**; History, viewing and downloads end after 14 days.
  SQLite stores only task IDs, metadata, crop/rotation recipes and small preview thumbnail BLOBs.
  Approved public-gallery entries are copied into permanent public-gallery storage.
- **Clean results are served from the stored local master or directly from Kie's Cloudflare CDN.**
  Browser downloads prefer the signed Kie CDN URL from `/api/generations/<id>/source` (returned
  only to the owner) and fall back to the temporary local master; watermarked free-trial results
  stream through 8image's on-the-fly watermark proxy.
- **Free trials are always watermarked; paid/admin results are always clean.** Free-trial results
  carry a tiled/repeated watermark and cannot be cropped, rotated or edited in the app. Optional
  Branding is added later inside Editing mode.
- **Unified full-screen editor:** one non-destructive, always-re-editable recipe per paid/admin image
  across four ordered steps: **Export size** (Max quality / Platform upload / Custom W × H),
  **Crop & ratio** (Instagram, YouTube, Shorts/TikTok, Facebook, X, LinkedIn, Pinterest, wallpapers
  and custom), **Adjust** (free rotation with automatic zoom so there are never black corners,
  zoom, and forward/back perspective lean), and **Branding** (text, fonts, built-in infinity logo
  placeholder or uploaded SVG logo on either side — or a logo with no text at all). Visible
  branding can be dragged flush to the exact image edge (invisible padding no longer blocks it),
  while a visible background box stays fully inside; phone sliders stay locked until double-tapped
  so scrolling cannot change values. Each step stays applied in the preview and export as you
  move forward (crop locks on Adjust; Branding shows the final cropped/adjusted frame). Exports
  are rendered server-side at the exact target dimensions.
- **Accounts & security:** email/password, optional password reset by email, Google/GitHub/
  X/TikTok/Facebook/Instagram OAuth, change password, sign out other devices, CSRF protection, and an
  admin role that cannot be claimed by registration, request fields or OAuth email matching.
  When SMTP is configured, email/password sign-ups receive a verification link (free-trial
  generations require verification; paid tokens and admin accounts never do).
- **Abuse & moderation:** Cloudflare Turnstile CAPTCHA on sign-up and free-trial generations,
  disposable-email blocking, canonical email matching (Gmail dots/plus-tags and `+tag` aliases),
  browser device fingerprints, and persistent per-account/device/network free-trial limits.
  Sign-up is not refused solely because of abuse signals: limits may instead grant zero free-trial
  credits or block free-trial generations, while paid tokens and paid generations are never subject
  to free-trial limits. Optional pre-upload OpenAI image moderation and Kie content-policy failure
  classification with automatic refunds complete the moderation stack.
- **Marketing site & growth basics:** a public landing page at `/` for logged-out
  visitors, redesigned as an orange-on-black editorial issue with numbered chapters (01–07):
  an admin-curated before/after hero demo of real user-generated results (the ordered demo is
  inlined into the SPA shell so the hero paints the first curated result immediately instead of
  flashing the built-in fallback), a full-bleed orange ticker ribbon, admin-curated **Detail
  spotlights** as a diptych wall (zoomed original-vs-enhanced crops, Tracking or Free crop boxes,
  optional blank copy drafts), a visual three-step **How it works** pipeline using a public-gallery
  pair or admin-uploaded images, an orange proof band (8K / 14d / 0 subscriptions / ¼
  public-gallery credit), a justified **public gallery** wall of up to 12 published results, a
  spacious six-row price list, a two-column sticky FAQ and a cinematic image-bleed final CTA. The
  same data, actions, anchors (`#samples`, `#details`, `#how-it-works`, `#showcase`, `#pricing`,
  `#faq`) and CTA tracking remain. Images use display-resolution previews with a conditional
  fade-in/progress loader (no half-loaded frames and no rotating spinners on fast/cached images).
  Open Graph/Twitter tags, a 1200×630 share image, canonical URLs, JSON-LD, `robots.txt`,
  `sitemap.xml` and web manifest; privacy-friendly first-party analytics (cookie-less, no raw IPs,
  Do Not Track respected); and public `/contact` + `/report-abuse` pages backed by a stored contact
  form that notifies support by email when configured and confirms receipt in the UI (plus report
  actions on public-gallery entries). Signed-in users can open the same landing page at `/landing`
  by clicking the header logo; its CTAs switch to **Open app** / **History** / Billing pack links
  instead of sign-up.
- **Help & tutorials hub (`/help`):** a public, indexable field guide linked from the landing
  header, hero, How it works, FAQ, final CTA and every footer. Eleven chapters cover Quick start,
  a single-player **real-UI demo hub** (7 clips: 6 desktop + 1 touch-recorded phone; each with
  muted/lazy WebM, an animated GIF fallback, poster, live captions, numbered steps and a full
  transcript), Enhance, Inside the editor, Branding & exact edges, Download & history, Public
  gallery & rewards, On your phone, Pricing & account, a searchable/device-filterable **control
  reference** covering every button in collapsible groups, and Troubleshooting & common questions.
  It also offers a sticky table of contents, support links and a downloadable plain-text guide at
  `/help/8image-help-guide.txt`. Media is self-hosted under `frontend/public/help/`; regenerate it
  with `tools/help_media/capture.py` (see [`tools/help_media/README.md`](tools/help_media/README.md)).
- **Public gallery & credits:** `/showcase` (legacy `/testimonials` 301-redirects there) lists
  approved entries in a larger two-column grid with display-resolution previews and free, no-login
  downloads of the full-resolution
  original and 8K PNG (public permanently, commercial use allowed, no attribution). Every card has
  three primary actions — **Download Original**, **Download 8K**, and **Editing mode** — plus a
  Report action. Editing mode opens the shared full-screen editor (export size, crop/ratio,
  rotation/zoom/lean, branding) with fresh
  edits and branding prefilled from the signed-in user's profile (or `image.8thfloorhq.com`
  defaults), then downloads a PNG rendered server-side from the clean 8K master without changing the
  public gallery. The editor uses the fast display preview for interactive edits while showing the
  true full-resolution 8K dimensions, and the download shows a progress bar (estimated preparing
  percentage/elapsed time while the server renders, then live percent and bytes while the PNG
  streams). Eligible paid/admin results can be submitted from the Generator or History; free-trial
  results are not
  eligible. Each approved non-admin customer entry earns **0.25 public gallery credit** (four
  credits add 1 token; ledgered as `showcase_reward`); admin-generated entries publish immediately
  and earn no credit. Public-gallery entries always display the clean original → generated pair;
  admins can still save a separate cropped/branded edited copy for any entry without changing the
  public gallery. Admins moderate submissions, edit public display names/captions, feature multiple
  entries (featured entries sort first), set position numbers to reorder them, resolve reports,
  curate the landing hero demo, choose public-gallery images or upload custom **How it works** images,
  and curate zoomed detail spotlights.
- **Admin panel:** tabs for **Overview** (live revenue/Kie cost/margin, per-tier margin table,
  capacity/scaling ceiling), **Users** (tokens, enable/disable, ledger), **Generations**
  (moderation filter), **Public gallery** moderation, **Landing demo**, **Detail spotlights**,
  **Purchases** (Stripe refunds), **Analytics** (visitor → signup → generated → paid funnel,
  sources and daily activity), and **Security** (TOTP 2FA with recovery codes).
- **Billing:** Stripe Checkout, Customer Portal ("Manage billing & invoices"), optional Stripe Tax,
  admin-initiated full refunds with optional unused-token clawback, and refund webhook sync.
- **Account:** self-service JSON data export and permanent account deletion, password management,
  session revocation, token ledger. Deletion is blocked while a recent pending Stripe Checkout
  exists so a payment cannot land after the account is gone. Invalidating an account's sessions is
  immediate on disable/password change; deletion removes account data, temporary media and pending
  public-gallery submissions, while anonymized purchase/token-ledger records are retained for legal,
  accounting and refund reconciliation.
- **Editor & History:** one non-destructive, always-re-editable recipe is stored per image
  (crop/rotation/zoom/perspective lean/export size/branding, not extra image files). Editing in the
  Generator, History, and public gallery uses the same full-screen tabbed editor; edits are never
  baked on top of the clean master, and History shows the edited result while public-gallery
  submissions always stay untouched. Per-user branding settings (text, style, font, logo, logo
  side) are saved to the profile and prefilled next time, with a built-in infinity placeholder
  logo or an uploaded SVG logo.
  Thumbnails are generated in the browser after generation and stored in SQLite. Rendering shows
  a time-based progress bar (estimated from recent render durations, reaching ~78% at the average
  and 100% only after a long grace window) instead of a spinner; every asynchronous UI operation
  uses a time-averaged progress bar rather than a rotating spinner.

> **Cost basis (verified 2026-12-25):** Nano Banana 3 @ 8K costs **18 Kie credits**.
> Kie credits are **≈ $0.005 each**, so our cost is **$0.09 per image**. Sources:
> [Kie Nano Banana 3 pricing](https://kie.ai/nano-banana-3),
> [Kie billing rules](https://docs.kie.ai/common-api/billing-and-failed-tasks),
> [Kie media retention](https://docs.kie.ai/getting-started).

---

## Demo

Real public-gallery results and the live site flow:

<p align="center">
  <picture>
    <source type="image/webp" srcset="assets/readme/workflow.webp" />
    <img src="assets/readme/workflow.gif" alt="8image live flow: the landing page with a curated public gallery hero demo, public gallery cards, and the full-screen Editing mode editor on the Branding tab with the built-in infinity logo" width="820" />
  </picture>
</p>

### Before & after

Real approved public-gallery entries from the
[live public gallery](https://image.8thfloorhq.com/showcase), shown as downscaled previews; the
full-resolution original and 8K PNG are free to download there with no login. The landing page's
hero demo, **How it works** images and **Detail spotlights** are curated in the admin panel; the
nine built-in enhanced Unsplash samples remain available to add back or replace at any time. At the
time of this update, production has **19 published public-gallery entries**, curates **12 of them**
for the hero demo, uses the **"Street sedan, rebuilt"** public-gallery pair for **How it works**,
and shows **12 Detail spotlights** (all sourced from public-gallery entries).

The five rows below feature **Arena, pulled out of the dark**, **Night street signs**, **Storm cloud
over the park**, **Towers and storm clouds**, and **Winter branches in falling snow**; all 12 zoomed
**Detail spotlight** crops are [below](#detail-spotlights).

| Before | After |
| --- | --- |
| <img src="assets/readme/showcase-arena-before.webp" alt="Arena, pulled out of the dark — original before enhancement (public gallery entry)" width="260" /> | <img src="assets/readme/showcase-arena-after.webp" alt="Arena, pulled out of the dark — after 8image enhancement (public gallery entry)" width="260" /> |
| <img src="assets/readme/showcase-street-signs-before.webp" alt="Night street signs — original before enhancement (public gallery entry)" width="260" /> | <img src="assets/readme/showcase-street-signs-after.webp" alt="Night street signs — after 8image enhancement (public gallery entry)" width="260" /> |
| <img src="assets/readme/showcase-storm-cloud-before.webp" alt="Storm cloud over the park — original before enhancement (public gallery entry)" width="260" /> | <img src="assets/readme/showcase-storm-cloud-after.webp" alt="Storm cloud over the park — after 8image enhancement (public gallery entry)" width="260" /> |
| <img src="assets/readme/showcase-towers-before.webp" alt="Towers and storm clouds — original before enhancement (public gallery entry)" width="260" /> | <img src="assets/readme/showcase-towers-after.webp" alt="Towers and storm clouds — after 8image enhancement (public gallery entry)" width="260" /> |
| <img src="assets/readme/showcase-winter-branches-before.webp" alt="Winter branches in falling snow — original before enhancement (public gallery entry)" width="260" /> | <img src="assets/readme/showcase-winter-branches-after.webp" alt="Winter branches in falling snow — after 8image enhancement (public gallery entry)" width="260" /> |

### Detail spotlights

All **12 Detail spotlights** from the landing page's [Detail spotlight section](https://image.8thfloorhq.com/#details), in curated order: the same shot and objects, zoomed in on the original and enhanced crops side by side. The crops use display previews; the full 8K result is download-only in the [public gallery](https://image.8thfloorhq.com/showcase). Titles, descriptions and source handles are the live production copy at the time of writing.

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

| Landing page (redesigned) | Help & tutorials hub | Public gallery before/after viewer |
| --- | --- | --- |
| <img src="assets/readme/screenshot-landing.jpg" alt="Redesigned 8image landing page: editorial orange-on-black hero with the live before/after demo, chapter navigation, help links and CTAs" width="420" /> | <img src="assets/readme/screenshot-help.jpg" alt="8image Help & tutorials hub: the field-guide hero with desktop and phone demo collage, quick task cards and an on-this-page chapter list" width="420" /> | <img src="assets/readme/screenshot-showcase.jpg" alt="8image public gallery before/after viewer with slider controls, free Download Original and Download 8K buttons, and Editing mode" width="420" /> |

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

### Token, free-trial & watermark policy

- New accounts may receive **up to 2 free generations** (`FREE_GENERATIONS_PER_USER=2`), subject
  to email verification (when SMTP is configured), a valid browser device token, and
  per-account/device/network limits. Sign-up is not refused solely because of abuse signals;
  limits may instead result in **zero free-trial credits**.
- **Free-trial abuse limits:** email aliases (`john+1@gmail.com`, `j.o.h.n@gmail.com`) are treated
  as the same address; disposable domains, CAPTCHA/rate limits and per-IP/device/network caps
  apply to free trials. Per-IP and per-device caps are rolling windows
  (`ABUSE_ROLLING_WINDOW_DAYS=30` by default); `/24` IPv4 and `/48` IPv6 subnet caps are rolling
  24h. Counters live in the persistent `abuse_events` table, survive account deletion and are
  pruned after `ABUSE_EVENT_RETENTION_DAYS` (default 180); support can clear rows for a legitimate
  user. Limits are env-configurable and `0` disables one. Sign-up is never refused for these
  signals; an account over a cap receives zero free-trial credits. Paid tokens, paid generations
  and admin generations never hit free-trial gates.
- **Free trial generations always have the watermark on** — there is no pre-generation watermark
  switch on the Generator; the backend forces a tiled/repeated `image.8thfloorhq.com` watermark for
  free trials, and free-trial results cannot be cropped, rotated or edited in the app so the
  watermark cannot be trivially cropped away.
- **Paid tokens are used before remaining free credits.** Paid and admin generations are always
  clean/unwatermarked (the backend ignores any legacy watermark flag); optional branding is added
  after generation inside Editing mode.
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
    an account is disabled or re-enabled (disabling and enabling both rotate the version, so an old
    copied cookie cannot come back after re-enable). A disabled user's live session stops working on
    the next request.
  - Forged/unsigned cookies are ignored; admin API responses are `Cache-Control: no-store`.
  - Production (`SAAS_MODE=1`) refuses to start with a missing, placeholder or short `SECRET_KEY`,
    or while the seeded admin still uses a known placeholder `ADMIN_PASSWORD` (choose a strong
    unique admin password regardless). Responses send `HSTS` (when served over HTTPS), `Content-Security-Policy`,
    `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and `Permissions-Policy`.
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
- **Optional transactional email:** verification links, password reset links, purchase receipts,
  and generation lifecycle emails (8K ready and expiry reminders) via any SMTP provider; contact
  and report-abuse form submissions also notify support by email when SMTP is configured. Receipts
  show subtotal, tax and total paid when Stripe Tax is used. Without `SMTP_HOST`/`SMTP_FROM`, no
  email is sent and the app keeps working.
- Login/sign-up/password-reset rate limiting by IP (and email for resets).
- **CAPTCHA & free-trial abuse controls:** when `TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY` are
  set, sign-up and free-trial generations require a Cloudflare Turnstile token (paid generations
  never do). Built-in disposable-email domains are blocked (`DISPOSABLE_EMAIL_DOMAINS`) and emails
  are canonicalized for duplicate detection. Sign-ups and free-trial usage are tracked in SQLite
  (`abuse_events`) per account, per device fingerprint (HMAC of a browser-computed canvas/WebGL/UA
  digest) and per IP/subnet. **Account creation is no longer refused solely for abuse signals**:
  when a device/network limit applies, the account is still created but free-trial credits may be
  granted as zero and free-trial generation may be blocked. Paid tokens/purchases are never
  blocked. OAuth sign-ups go through the same checks and record `signup_ip` + `signup_device`.
  Admin → Users shows each account's sign-up IP, whether it is shared, and device uniqueness.
  Anti-abuse records are retained for a limited period and pruned (see retention settings).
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
  thumbnails, saved edits and pending public-gallery submissions are removed. Approved public-gallery entries
  remain public, and anonymized purchase/token-ledger rows (no direct account identifier) are
  retained for legal, accounting and chargeback/refund reconciliation. Admin accounts cannot be
  self-deleted. Deletion returns `409 pending_checkout` while a Stripe Checkout created in the
  last 25 hours is still pending, so a payment cannot be credited to a deleted account.
- **Contact and abuse reports:** public `/contact` and `/report-abuse` pages submit through a
  server-side form (rate-limited, stored in SQLite, forwarded/notified to support when email is
  configured, and confirmed in the UI to the sender). Public-gallery cards also have a public
  Report action; admins can review reports and edit public-gallery display names/captions.
- **Content moderation:** optional pre-upload OpenAI omni-moderation (`MODERATION_PROVIDER=openai`
  + `OPENAI_API_KEY`) uses a downscaled copy of the upload and rejects severe categories before
  quota is charged or Kie is called. Kie failure messages that look policy-related are classified
  as content rejections (generic message, full refund, `moderation_status=rejected`, visible to
  admins with a filter). Kie's own safety filter remains the second layer.

### Asynchronous generation pipeline (temporary local masters for paid/admin; Kie-only for free)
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
   **on the fly** in memory if needed, using a tiled/repeated watermark for free-trial results)
   and otherwise resolves the task ID through Kie `recordInfo`
   and streams the result from Kie. Clean results can instead use `GET
   /api/generations/<id>/source`, which returns the signed Kie CDN URL to the owner; the browser
   then downloads directly from Kie's Cloudflare CDN (with automatic fallback to the stored local
   master or `/file`). No full-resolution bytes are stored in SQLite, and Kie input/output URLs are
   never persisted in the database.
   Free-trial results cannot be cropped or rotated in the app.
5. Rows orphaned before a task ID was saved are failed and refunded. Tasks exceeding
   `GENERATION_TIMEOUT_SECONDS` (default 480s) are failed and refunded. Restarts resume polling
   rows that already have a task ID.

### History & retention (14 days = Kie.ai retention)
- **Kie keeps generated media for 14 days** (task logs/metadata for up to 2 months).
- 8image stores paid/admin full-resolution originals and 8K results in `DATA_DIR/media/temp` for
  **14 days** (deleted on failure, expiry, or account deletion), plus the Kie task ID, metadata,
  saved crop/rotation recipes, and a small preview thumbnail (JPEG, ≤`THUMBNAIL_MAX_DIM` = 1,280
  px) in SQLite. Free-trial media is not kept at full resolution by 8image. Approved public-gallery
  entries are copied into permanent `media/showcase` storage. `HISTORY_RETENTION_DAYS` is fixed at
  **14**, matching Kie; it is not configurable to a longer period.
- **Thumbnails:** after a clean paid/admin generation finishes, the browser generates a 1,280 px
  JPEG preview and uploads it to `POST /api/generations/<id>/thumb` (stored as a BLOB in
  `generation_thumbnails`, no EXIF, no disk files); watermarked free-trial previews are generated
  server-side so a clean image never replaces the tiled preview. History cards and the lightbox use
  `/thumb` (`Cache-Control: private, max-age=86400`, ETag/304), so the grid never downloads 120 MB
  PNGs. If a thumbnail is missing (e.g. the tab was closed early), the first request with
  `?generate=1` builds and caches it from Kie, and subsequent requests are fast. Thumbnails are
  deleted on expiry and account deletion.
- **Original & compare:** paid/admin generations also keep the EXIF-stripped source original; the
  owner (or an admin) can view/download it at `GET /api/generations/<id>/original` and History's
  **Compare** button opens the before/after viewer with the original and the enhanced result.
- **Public gallery status & credits:** eligible paid/admin results show **Submit to public gallery**
  (and a pending/published/unpublished status chip) in History and on the Generator result; History
  also displays the owner's quarter-credit progress (`showcase_credit` / `showcase_approved_total`).
- **Current edit recipe:** `POST /api/generations/<id>/edits` stores one non-destructive recipe per
  paid/admin generation: `{label, preset_id, rotation, zoom, tilt, crop, export_mode, out_w, out_h}`
  plus optional branding (`watermark` config with text, font, logo toggle, `logo_side`, etc.).
  Saving again updates the single current recipe in place; no extra image bytes are stored.
  `POST /api/generations/<id>/render` renders the edited PNG from the clean full-resolution master
  server-side using an exact projective transform (crop, rotation, zoom, forward/back lean) and
  Pillow watermark/logo baking (including the built-in infinity placeholder when `logo` is on
  without an uploaded logo), so exports stay full-quality and never have black corners.
  History previews render the current recipe over the thumbnail. Free-trial results cannot be
  cropped, rotated or edited in the app and do not expose edit recipes.
- `/history` lists the last 14 days newest-first with edited previews, status, mode, watermark
  badge, duration, refunds, public-gallery status, lightbox, and actions in order: **Submit to
  public gallery** (if not already submitted), **Download original**, **Download 8K** (uses the
  current edit when present, otherwise the clean result), and **Editing mode** (restores the exact
  saved recipe; free trials are read-only). Processing items auto-refresh with a compact progress
  bar. Expired
  or unavailable images are excluded; a cleanup task marks old success rows `file_expired=1`,
  deletes their thumbnails, and keeps accounting metadata (`cost_usd`, credits) for admin
  reporting.
- **Lifecycle emails:** when SMTP is configured, the app can send an "8K ready" email and a
  pre-expiry reminder for paid/admin generations, alongside verification, password-reset, receipt
  and contact-notification emails. The 14-day expiry is also shown in History.
- Image endpoints return `410 image_expired` after 14 days or when Kie reports the task gone;
  transient Kie CDN errors return `502` and do **not** permanently expire a fresh paid result.
- Files are private: only the owner or an admin may fetch a generation. Image responses use
  `Cache-Control: private, max-age=600`; all other API responses are `no-store`.
- Edited downloads are rendered server-side from the stored clean master (projective
  rotation/zoom/lean + crop + branding/logo). Clean 8K downloads use the local master/Kie CDN;
  watermarked free-trial downloads go through `/file` so the tiled watermark is applied.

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
  "Payments are temporarily unavailable" and top-up buttons are disabled. Admins cannot top up.

### Admin panel (`/admin`)
Only `is_admin` accounts can load admin APIs; everyone else sees "Admins only".
- **Overview:** users, paid customers, images, revenue, Kie cost, gross margin, active slots,
  unredeemed-token/free-trial liabilities, **Token economics** with the full per-pack margin table
  (Kie cost, gross margin, estimated Stripe fee, net profit, net margin, savings vs Trial,
  best price/image and margin range), usage mix and the live **Capacity & scaling ceiling**.
  It also states image storage: temporary paid/admin full-resolution media, permanent public
  gallery storage, task IDs + preview thumbnails, 14-day retention, plus refund totals and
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
- **Public gallery moderation:** approve (awarding 0.25 public gallery credit for non-admin
  customer entries), reject, publish/unpublish, feature (multiple entries can be featured; featured
  entries appear first in the public gallery and landing grid), set a position number to reorder,
  and delete entries; edit an entry's public display name/caption; and review/resolve reports.
  Pending submissions are badged on the tab. **Clean-entry integrity:** every public-gallery entry
  always displays and downloads the clean original → generated pair — browser previews, public
  downloads and landing/demo surfaces never use a cropped or branded variant. For any entry,
  **Edited copy** opens the shared full-screen editor on the clean generated master (crop + Branding
  panel) and saves a separate admin-only `marketing.png` that can be downloaded from the card; it
  never replaces the public-gallery images. Disabling/clearing the edited copy removes that file.
  Legacy entries whose public after image was previously baked can be restored with **Restore
  clean**. The Branding panel has collapsible Content / Logo / Font / Style / Size, weight & position
  sections, custom multiline text, a built-in vector infinity mark as the default placeholder logo
  (inherits the text color and scales with the text; an uploaded SVG replaces it and can sit left
  or right of the text), font selection from the bundled + Fontsource catalog with extra
  popularity-sorted categories (Headlines, Condensed, Elegant, Modern, Vintage, Tech, Minimal),
  weight/size/spacing/opacity/rotation/colors/outline/background box/alignment/guide snapping and
  3×3 quick positions that align the whole branding block (including the logo) a fixed 4% inside
  the chosen corner. Visible-ink edge placement lets glyphs/logo/outline reach the exact image
  edge when no background box is shown, while a visible background box stays fully inside;
  logo-only branding is allowed by turning Show logo on and clearing the text. Server-side baking
  uses matching Pillow layout and clamps the composed layer's alpha bounds inside the image.
- **Landing demo:** curate the ordered landing-page hero demo: choose a position number to move
  items directly (items shift down instead of stepping with arrows), remove items (without deleting
  the source built-in sample or public-gallery entry), edit each item's label/note, and add removed
  built-in samples back or add any published public-gallery entry. For the **How it works** (“Three
  taps to 8K”) pipeline, pick any published public-gallery entry to use its original → enhanced
  pair (or pick one side from the public gallery), apply immediately with no upload, or upload your own original + enhanced
  image pair (optimized to 1600 px WebP); reset to the built-in default sample any time. Use your
  own or client photos rather than stock images.
  Unpublished public-gallery entries are hidden publicly until republished; deleting/rejecting an entry
  automatically removes its demo link. The panel shows demo / public gallery / built-in counts and the
  built-in/public-gallery catalogs.
- **Detail spotlights:** curate zoomed side-by-side detail crops for the landing page. Pick a
  built-in sample or published public-gallery entry, drag/zoom crop boxes (square / 4:3 / 3:2 / 16:9) over
  the original or enhanced image, see a live original-vs-enhanced crop preview, and add a title +
  description of what changed. Two crop modes: **Tracking** uses one normalized box on both images
  1:1; **Free** stores independent boxes for the original and enhanced images (useful when the
  regenerated framing differs, e.g. a wide-lens original vs a flatter result). Title and description
  can be left blank as a draft — blank-title spotlights stay hidden on the public landing page and
  are badged **Needs copy** in admin until copy is added. Spotlights move by position number and
  can be removed; all active (titled) spotlights appear publicly on the landing page in order.
  Unpublished public-gallery sources are hidden automatically and deleted entries remove their spotlights.
- Admin token adjustments and refunds record the acting admin id and reason, and public-gallery
  approvals record `approved_by_user_id`; other admin curation actions are recorded in the
  application log.

### Generator & editor
- Drag-and-drop or click upload: JPEG, PNG, WebP, HEIC/HEIF up to 50 MB and at most 20,000 px
  per side / 80 MP. HEIC/HEIF photos are converted to JPEG by the server
  (`POST /api/convert-heic`) with a time-averaged progress bar; there is no browser/WASM
  conversion dependency.
- **No pre-generation watermark switch:** free-trial generations are always watermarked, while
  paid/admin generations are always clean. Branding is added later inside Editing mode.
- After generation, the result actions are ordered: **Submit to public gallery** (or the review
  status chip once submitted), **Download 8K unedited** (clean 8K; watermarked for free trials,
  with a post-download success sheet offering Submit to public gallery / Editing mode / Done),
  **Editing mode**, and **Compare** (opens the fullscreen original-vs-enhanced lightbox).
- **Full-screen tabbed Editing mode** (one place, all viewports; full-screen on desktop and mobile):
 1. **Export size** — Max quality (native crop resolution), Platform upload size (uses the chosen
     crop preset), or Custom width × height (64–8192 px in the UI). The chosen mode stays selected
     while you change crop ratio or adjust the image. Server-side renders accept outputs up to
     **9,984 px per side and 67,108,864 total pixels** (enough for native 8K, 9984×6656, and a
     custom 8192×8192); larger payloads are rejected with `400 invalid_edit` before any image is
     decoded or transformed.
  2. **Crop & ratio** — Original, Social/Video/Screens platform presets (Instagram Post/Portrait/
     Landscape/Story, Facebook Post/Cover, X Post/Header, LinkedIn Post/Banner, Pinterest Pin,
     YouTube Thumbnail/Banner/Shorts, TikTok, HD/4K/Phone wallpapers), Custom, draggable/resizable
     crop frame with rule-of-thirds guides and keyboard nudging.
  3. **Adjust** — free rotation −180°..180° (±90° buttons), zoom 1×–3×, and forward/back
     perspective lean −30°..30°. Rotation/zoom/lean auto-zoom to cover the frame so there are
     never black corners. The crop frame from Crop & ratio stays visible and locked here.
     Stored as editable settings (never baked over the master); full-resolution downloads are
     rendered server-side with an exact projective transform + Pillow bicubic resampling.
  4. **Branding** (collapsible sections, scrollable): **Add branding** / **Remove branding**
     instead of an on/off switch; text prefilled with the user's last branding text or
     `image.8thfloorhq.com`; text always renders as typed (no uppercase/lowercase toggles).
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
     single searchable, paged Fontsource catalog (3,000+ families, including the bundled fonts),
     with curated style categories (Headlines, Condensed, Elegant, Modern, Vintage, Tech, Minimal)
     sorted by popularity within each category.
  - Cancel discards changes; **Save** (Generator and History) persists the edit recipe and closes;
    **Download edited PNG** persists the recipe and branding profile, renders from the clean 8K
    master, and shows a **Download complete** view with Done / Keep editing / Submit to public
    gallery (when eligible). Free-trial results are read-only (no Editing mode).
- **Phone editing layout:** on phones the editor switches to a phone-first shell: a compact top bar
  (close, reset, save/download), a large flexible preview stage, four equal bottom tabs
  (**Size**, **Crop**, **Adjust**, **Brand**) and a collapsible controls sheet (chevron handle;
  collapse it to a slim strip for a near-full-screen view). Tapping the preview toggles an
  immersive fullscreen preview (tap again or use the exit button to return); dragging the crop
  frame or branding block edits without triggering fullscreen, and the expand button in the sheet
  header works even when a full crop covers the image. Branding sections are a single-open
  accordion, and the branding block can be dragged directly on the image with an enlarged touch
  target, guide snapping and edge clamping (arrow keys nudge it for keyboard users). **Touch
  sliders are double-tap locked:** every Adjust and Branding slider has a comfortable 44px touch
  area and shows “Double-tap to adjust” on phones. A single tap or a swipe/scroll that starts on
  a slider changes nothing (vertical drags scroll the controls sheet); double-tap arms it (“Drag
  to adjust now”), dragging sets the value, and lifting the finger re-locks it. Mouse and keyboard
  input remain immediate, with no double-tap needed. On desktop the controls column fills the
  full height under the tabs and scrolls internally (it no longer stops at the mobile 34dvh cap),
  beside the flexible preview stage.
- **History:** cards render the current edit over the thumbnail and expose **Submit to public
  gallery**, **Download original**, **Download 8K**, and **Editing mode** (restores the exact
  recipe used in the Generator; always non-destructive and re-editable). Public gallery
  submissions always use the clean original and clean 8K master, never an edited/branded copy.
- **Progress bars everywhere:** every asynchronous operation uses a time-averaged progress bar
  instead of a rotating spinner. Bars aim to be slightly conservative (holding around 70–85% until
  the operation finishes, only reaching 100% when an operation runs longer than expected) instead
  of hitting 100% early. Render progress uses a rolling average of recent durations; HEIC
  conversion, uploads, editor save/download, public-gallery renders, font loading, admin actions
  and auth actions all use progress bars.
- **Wide desktop layout:** the app shell, Generator, History and public gallery use the full
  viewport width with larger images and bigger controls instead of narrow centered columns; the
  landing page's editorial sections sit in a centred 1440px shell, and the editor takes the whole
  viewport on desktop and mobile.
- When Turnstile is configured, the Generator shows a human check for free-trial generations only.
- Responsive layouts on desktop and mobile with no horizontal overflow.

### Server-side resource limits & throttling

Heavy image/media endpoints are bounded in-process (suitable for the single-Waitress-process
deployment; counters reset on restart and are not shared across instances):

- **Edit/export caps:** output sides are capped at `EDIT_MAX_OUTPUT_DIMENSION` (default 9,984 px)
  and total area at `EDIT_MAX_OUTPUT_PIXELS` (default 67,108,864 = 8192²). Applies to saved edit
  recipes, `POST /api/generations/<id>/render`, and public-gallery `marketing-copy` bakes. Oversized
  requests get `400 invalid_edit` before the master is opened/transformed.
- **Signed-in edit renders:** `POST /api/generations/<id>/render` allows **20 requests / 10 minutes
  per user**, and **1 concurrent render per user / 2 globally**; excess gets `429 rate_limited`
  with `Retry-After`.
- **Public Editing mode:** `POST /api/showcase/<id>/marketing-copy` keeps the existing **40 / hour
  / IP** request limit, adds **1 concurrent bake per IP / 2 globally**, and rejects over-cap edit
  payloads with `400 invalid_edit`; throttled/busy requests get `429 rate_limited` + `Retry-After`.
- **HEIC conversion:** `POST /api/convert-heic` allows **20 conversions / 10 minutes per user** and
  **1 per user / 2 globally**; excess gets `429 rate_limited`. The slot covers upload read +
  decode.
- **Public font files:** `GET /api/watermark/fonts/<id>/<weight>.ttf` allows **300 requests/minute
  per IP** overall and a separate **90 cache misses / 5 minutes / IP** upstream-download budget,
  with **3 concurrent upstream downloads** that may wait up to 8 seconds before returning
  `429 rate_limited` + `Retry-After`. Cached files never consume the cache-miss budget, so normal
  catalog previews/paging are unaffected.
- **Tuning:** all limits have env knobs in the configuration table below; a rate limit of `0`
  disables that window and concurrency values clamp to at least 1. Keep the output caps at least
  native 8K and 8192². For multi-instance deployments move these counters and the render
  concurrency gate to a shared store/queue.

### Public gallery
- `/showcase` (legacy `/testimonials` 301-redirects here) lists approved entries (featured first,
  then admin order/publish time) in a two-column grid (`grid-cols-1 md:grid-cols-2
  2xl:grid-cols-3`) with pagination (`limit`/`offset`, `has_more`), larger display-resolution WebP
  previews with a conditional fade-in/progress loader, and public full-resolution original/8K
  downloads. Every card has three primary actions — **Download Original**, **Download 8K**, and
  **Editing mode** — plus a Report action; the fullscreen viewer exposes the same three primary
  actions.
- **Editing mode on the public gallery** is public and login-free and uses the same full-screen
  tabbed editor as History/Generator (Export size, Crop & ratio, Adjust, Branding; large 8K display
  previews are downscaled for interactive transforms). It always starts fresh for that image (the
  image is not the visitor's history) while branding is prefilled from the signed-in user's saved
  profile or `image.8thfloorhq.com` defaults; branding is only added when the visitor chooses Add
  branding. The displayed public-gallery image is never modified: **Download edited PNG** sends the
  recipe, branding config (including `logo_side` and the built-in infinity mark when no logo is
  uploaded) and optional local logo PNG to `POST /api/showcase/<id>/marketing-copy`, which renders
  it server-side from the clean 8K master (crop, rotation, zoom, perspective lean, watermark/logo
  branding) and streams the PNG back with a progress bar (time-averaged preparing phase, then live
  percent/bytes while streaming) and a success view.
- **Public gallery entries** show the clean original → generated pair; media URLs include a version
  (`?v=updated_ts`) so browser/CDN caches invalidate when metadata, publication state or an admin
  edited copy changes; published media does not touch the session, so shared caches can store it
  (30 days for versioned URLs, 1 hour unversioned). Downscaled previews are called out, and full
  resolution is download-only. Deleting an entry removes its files and reports.
- **Submissions:** a result is eligible when it is a successful `paid` or `admin` generation with
  available temporary full-resolution files — no active-purchase gate (accounts granted tokens by
  an admin are eligible); free-trial results are not eligible. Owners submit from the Generator
  result (**Submit to public gallery**) or History (first card action) with an explicit consent
  checkbox, optional display name (60 chars) and optional caption (240 chars). Customer
  submissions enter `pending`; admin-generated submissions are published immediately. Pending
  submissions older than the fixed 14-day retention window (or whose temp files expired) are
  cleaned up automatically. Edited/branded recipes are never submitted — the clean original and clean 8K
  master are copied.
- **Credits & moderation:** the first approval of a non-admin customer entry awards **0.25 public
  gallery credit** to its owner; four credits add 1 token to the balance (`showcase_reward` ledger
  entry). History shows the credit progress badge (`showcase_credit` / `showcase_approved_total`),
  and approved entries remain public if the account is later deleted. Admin-generated entries are
  not eligible for credit. Admins approve, reject, publish/unpublish, feature, reorder, edit public
  display name/caption, create separate cropped/branded edited copies for any entry (without
  changing the public gallery), resolve reports and permanently delete entries from **Admin →
  Public gallery**; each public card has a Report action (`copyright`/`privacy`/`other`,
  rate-limited). The admin **Edited copy** editor previews the clean generated master; saving bakes
  a separate admin-only file server-side from the clean master. Public gallery display/download
  URLs always point to the clean generated master.
- The landing page public-gallery grid requests `limit=12` from the public gallery API, so it shows
  up to twelve published entries in a responsive justified gallery wall (three columns at
  ≥1280px, two at ≥768px, one on phones) — featured entries first, then the admin order — rather
  than only the featured ones. The hero demo is curated separately in
  **Admin → Landing demo** (see above) and is inlined into the SPA shell so the first curated image
  paints synchronously. Production's demo and landing public-gallery surfaces both use real
  published public-gallery results; the built-in enhanced samples remain available in the admin
  catalog.
- **Detail spotlight** section on the landing page (`#details`, just after the hero ticker): admin-curated
  zoomed crops of the original and enhanced image, shown side by side with title and description.
  Tracking mode uses the same normalized crop on both; Free mode stores separate crops per side
  (the display trims both panes to the enhanced crop’s aspect ratio so they align cleanly). Loaded
  from `GET /api/landing/details` (hidden when no items are available; blank-title drafts are
  omitted; all active spotlights are rendered, with no six-item cap). The current 12 detail
  spotlight images are owner-curated; title/description copy is maintained by the admin.
- Reporting/removal: public reports are stored with the entry, resolved by admins, and deleted with
  the entry; support can remove a listed entry, which stops future listing but cannot recall copies
  already downloaded.

### Legal pages & compliance scaffolding
- Public pages: `/terms`, `/privacy`, `/refunds`, `/acceptable-use`, plus `/contact` and
  `/report-abuse`, linked from the footer and landing page. They reflect the real product behavior:
  free-trial tiled watermarking and Kie-only full-resolution media, temporary 14-day
  full-resolution storage for paid/admin generations, permanent public-gallery copies (with
  submission consent, reporting, admin metadata editing and 0.25-credit rewards), lifecycle emails,
  small preview thumbnails and edit recipes in the DB, Kie.ai 14-day media retention, Stripe
  processing + tax + refunds, token packs,
  Cloudflare/Kie.ai/SMTP/OAuth/Turnstile processors, 2FA, email verification, first-party
  cookie-less analytics, anonymized financial records after account deletion, governing law and
  data-controller/rights sections, and self-service export/delete/report abuse.
- `/` is a public landing page for logged-out visitors (admin-curated before/after hero demo,
  admin-curated detail spotlights, a visual three-step pipeline and 8K/proof stats band, large
  public-gallery grid, live pricing from the server pack catalog, FAQ, final CTA); logged-in users see the Generator at
  `/` and can open the landing page at `/landing` via the header logo (the landing CTAs then point
  to the app, History and Billing instead of sign-up). `/showcase` is the public gallery
  (`/testimonials` redirects there); `/login` and `/signup`
  host the auth screens. `/contact` and `/report-abuse` submit through the server-side contact form
  (stored in SQLite and forwarded/notified to support when email is configured, with UI
  confirmation) as well as offering the support email `support@8thfloorhq.com`.
- **These policies are complete plain-English drafts, but the operator must still fill in the
  registered business address, company registration details and governing-law jurisdiction, and
  have a qualified lawyer review them (and complete Google/Meta app review where applicable)
  before public paid launch.** The LegalPage header comment marks the exact owner inputs.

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
  same way, so preview, edited PNG and public-gallery bakes agree.
- Inter for body and **Space Grotesk** for display text; both are self-hosted (no third-party web
  font requests). The Branding font picker bundles seven variable fonts under `assets/fonts/` and
  `frontend/public/fonts/` (Space Grotesk, Inter, Oswald, Playfair Display, Montserrat, Caveat and
  JetBrains Mono) and exposes a searchable, paginated Fontsource catalog (3,000+ open-source
  families) through the public JSON API; visible catalog fonts lazily preview in their own
  typeface, infinite scroll loads further pages, chosen font files are downloaded and cached
  server-side under `FONT_CACHE_DIR`, and they are served same-origin for preview/export parity.
  Fontsource metadata commonly lists WOFF2 only: the server derives and tries the matching TTF
  first (most families still publish it) and falls back to the advertised WOFF2 when no TTF exists.
  All seven bundled fonts are SIL OFL 1.1; their license notices sit beside the font files.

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
| Media retention | **14 days** (logs 2 months) | Kie media is fetched on demand; paid/admin originals and 8K results are also stored temporarily on 8image for 14 days, and approved public-gallery copies are kept permanently |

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
      UI[Auth / Generator + Editor / History / Billing / Account / Admin / Public gallery / Legal]
    end
    subgraph Flask["Flask + Waitress"]
      AUTH[auth.py<br/>sessions, CSRF, OAuth, passwords, email hooks]
      GEN[generation.py<br/>quota, async tickets, poller, local masters, stream/watermark proxy]
      BILL[billing.py<br/>Stripe Checkout + webhook + ledger]
      ADM[admin.py<br/>stats, economics, users, ledger]
      SHOW[showcase.py<br/>public gallery, submissions, edited-copy bake]
      BRAND[branding.py<br/>per-user branding profile + SVG logo]
      FONT[font_api.py + watermark_fonts.py<br/>public font catalog + cached font files]
      MAIL[email_service.py<br/>SMTP verification, reset, receipts, lifecycle + contact]
      DB[(SQLite<br/>users, generations, purchases, ledgers, contact/reports)]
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
`media/showcase/<entry-id>/` holds permanent public-gallery copies (original, clean 8K master, WebP
display and thumbnail, plus an optional admin-only `marketing.png` edited copy);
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
├── generation.py           # quota/refunds, worker, on-demand stream/watermark, thumbnails, local masters, direct CDN, saved edits, render
├── rate_limit.py           # bounded in-process rate limits, render/download concurrency gates and shared edit-output caps
├── billing.py              # Checkout, Customers, Tax, Portal, refunds, webhook, fulfilment, transactions
├── admin.py                # stats/economics/analytics/users/tokens/status/generations/purchases/refunds/2FA/ledger/showcase/landing-demo/landing-details/landing-pipeline/font-catalog/reports
├── showcase.py             # public gallery, submissions, 0.25-credit rewards, permanent media, reports, admin meta edit, edited-copy/branding bake (incl. built-in infinity mark + logo_side, logo-only, visible-ink edge clamp) + clean restore
├── landing_demo.py         # curated landing-page hero before/after gallery + public /api/landing/demo
├── landing_details.py      # curated landing-page zoomed detail spotlights + public /api/landing/details
├── landing_pipeline.py     # public-gallery-chosen or admin-uploaded How it works images + public /api/landing/how-it-works
├── watermark_fonts.py      # bundled fonts + Fontsource catalog metadata/cached static font files (TTF, WOFF2 fallback)
├── font_api.py             # public font catalog/metadata/font-file routes for Editing mode / Branding
├── tools/generate_logo.py  # Nano Banana 3 logo-candidate generator
├── tools/generate_landing_samples.py  # enhanced real landing samples via Kie (one-off)
├── tools/build_readme_gallery.py  # fetches the five chosen landing pairs + 12 Detail spotlights from production into assets/readme/
├── tools/build_readme_assets.py  # rebuilds README hero GIF/WebP and stitches workflow GIF/WebP
├── tools/help_media/       # re-runnable real-UI recorder/encoder + QA for the 7 /help demo clips (see its README)
├── tools/make_og_image.py  # builds frontend/public/og-image.png (1200×630 share image)
├── tools/make_repo_social_preview.py  # builds .github/social-preview.png (1280×640 GitHub repo link card)
├── make_icon.py            # derives .ico/.png/favicons from assets/logo.png
├── tests/test_saas_backend.py
├── tests/e2e_server.py + tests/ui_e2e.py  # mocked-server Playwright UI E2E
├── tests/fixtures/         # small binary fixtures (WOFF2 fallback coverage)
├── .github/                # workflows/ci.yml (CI), ISSUE_TEMPLATE/ bug + feature forms, pull_request_template.md, social-preview.png (1280×640 repo link card, uploaded via Settings → Social preview)
├── deploy/                 # systemd unit, test+UI-gated deploy script, backup script, monitor, logrotate
├── assets/                 # logo.png, bundled fonts + OFL, README media (assets/readme/), repo-card source pair (assets/github/)
├── instance/               # SQLite DB, app log, media/ (git-ignored; temporary + public-gallery media)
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
│       ├── lib/editor.js   # presets + crop/rotation/zoom/tilt math (auto-cover, affine/projective preview render)
│       ├── lib/branding.js # branding profile defaults, prefill, logo upload + rasterization helpers
│       ├── lib/watermark.js # shared branding/watermark config (incl. logo_side/logo-only), visible-ink bounds/position limits, canvas renderer + built-in infinity mark (preview/export parity)
│       ├── components/     # ImageEditor, BeforeAfterViewer, BrandingPanel, TouchRange, landing/* (editorial landing sections), DetailSpotlightSection/Admin, Showcase*, ProgressBar, Shell, Modal, ui primitives, …
│       ├── components/landing/ # HeroSection, CompareFrame, Marquee, PipelineSection, ProofBand, GallerySection, PricingSection, FaqSection, FinalCta, primitives
│       └── pages/          # Landing, Help, pages/help/* (content, media catalog, demo player, control reference, FAQ), Auth, VerifyEmail, Contact, Generator, History, Billing, Account, Admin, Legal, ResetPassword, Testimonials (public gallery at /showcase)
├── .env.example
├── requirements.txt / requirements-dev.txt  # runtime deps; runtime + Playwright for tests
├── start.bat / start.sh / start.command / launch.vbs / stop.bat
└── README.md
```

---

## Requirements

- Python 3.10+ (tested on 3.12 and 3.13)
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
python -m venv venv
# Windows PowerShell: .\venv\Scripts\Activate.ps1
source venv/bin/activate    # macOS / Linux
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
  admin-only (everyone else sees "Admins only") and every admin API checks the database role.
- **Regular users:** visitors see the public landing page at `/`; register at `/signup` with
  email/password, or use an OAuth provider once its client id/secret are configured. Signed-in
  users see the Generator at `/`; clicking the 8image logo opens the landing page at `/landing`.

> `.env` is git-ignored. Never commit real keys or admin passwords. Rotate any leaked key at the
> provider immediately.

---

## Configuration reference

| Variable | Default | Purpose |
| --- | --- | --- |
| `KIE_API_KEY` | _(required)_ | Kie.ai API key. Missing key blocks generation with a clear error. |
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
| `DATA_DIR` | `./instance` | SQLite DB, app log, default `media/` location (temporary paid/admin full-res media for 14 days plus permanent public-gallery media) and default `fonts/` cache. Use an absolute writable path in production and include it in backups. |
| `MEDIA_DIR` | `DATA_DIR/media` | Override for stored original/8K media and permanent public-gallery files; must be writable. |
| `FONT_CACHE_DIR` | `DATA_DIR/fonts` | Cache for the Fontsource branding font catalog/metadata and downloaded static font files (TTF preferred, WOFF2 fallback where no TTF exists); must be writable. |
| `MEDIA_RETENTION_DAYS` | ignored (14) | Deprecated compatibility alias. Temporary paid/admin full-resolution media and pending public-gallery submissions always use the same fixed **14-day** window as History/Kie; a differing value logs a warning and is ignored. |
| `LOG_FILE` | `DATA_DIR/8image-log.txt` | App log path (rotated at 5 MB, 3 backups). |
| `THUMBNAIL_MAX_DIM` | `1280` | Long-edge limit for stored History preview thumbnails. |
| `SHOWCASE_DISPLAY_MAX_DIM` | `2560` | Long-edge limit for WebP public-gallery display previews. |
| `SHOWCASE_THUMB_MAX_DIM` | `800` | Long-edge limit for WebP public-gallery card thumbnails. |
| `MAX_UPLOAD_MB` | `50` | Upload size limit (Kie accepts up to 50 MB per reference image). Images are also limited to 20,000 px per side and 80 MP (checked from headers before decoding). |
| `MAX_ACTIVE_GENERATIONS` | `100` | Global in-flight generation ceiling. |
| `MAX_ACTIVE_PER_USER` | `2` | Per-user in-flight ceiling (admins bypass per-user, not global). |
| `KIE_SUBMIT_LIMIT` / `KIE_SUBMIT_WINDOW_SECONDS` | `18` / `10` | App-side createTask pacing (Kie limit is 20/10s). |
| `GENERATION_TIMEOUT_SECONDS` | `480` | Task timeout before failing and refunding. |
| `POLL_INTERVAL_SECONDS` / `POLL_WORKERS` | `2.5` / `8` | Background poller cadence and pool size. |
| `EDIT_MAX_OUTPUT_DIMENSION` / `EDIT_MAX_OUTPUT_PIXELS` | `9984` / `67108864` | Per-side and total-pixel caps for edit/render outputs (native 8K 9984×6656 and custom 8192² fit; do not lower below either). Oversized payloads get `400 invalid_edit`. |
| `RENDER_RATE_LIMIT` / `RENDER_RATE_WINDOW_SECONDS` | `20` / `600` | Per-user request window for signed-in edit renders (`0` disables the window). |
| `RENDER_MAX_CONCURRENT` / `RENDER_MAX_CONCURRENT_PER_USER` | `2` / `1` | Global / per-user concurrent edit-render slots; excess gets `429 rate_limited` + `Retry-After`. |
| `MARKETING_RATE_LIMIT` / `MARKETING_RATE_WINDOW_SECONDS` | `40` / `3600` | Per-IP request window for public-gallery `marketing-copy` renders. |
| `MARKETING_MAX_CONCURRENT` / `MARKETING_MAX_CONCURRENT_PER_IP` | `2` / `1` | Global / per-IP concurrent public-gallery bake slots. |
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

**History visibility and temporary media** are fixed at **14 days** to match Kie's media retention;
there is no `HISTORY_RETENTION_DAYS` override. Temporary paid/admin media, pending public-gallery
submission cleanup and History expiry all share that one clock. `MEDIA_RETENTION_DAYS` is kept as
a deprecated compatibility alias only: any value other than 14 logs a warning and is ignored.
The rate/concurrency limits are in-process and reset on restart (no shared store); a rate limit of
`0` disables that window and concurrency values clamp to at least 1.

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
**Current production setup:** Google, GitHub, X and TikTok are enabled; Facebook and Instagram
are disabled.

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
| GET | `/api/auth/me` | Current user (including token/free-trial balances, public gallery credit progress and saved `branding` config/logo state), CSRF token, OAuth availability, Turnstile config, email-verification requirement, analytics flag, SaaS/auto-shutdown flags, 2FA-pending flag, public token packs, public config. |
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

### Generations & history
| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/convert-heic` | Authenticated raw/multipart HEIC/HEIF upload (max upload size) → `image/jpeg` (EXIF orientation applied, max edge 4096 px) for the Generator preview/upload; works identically in Firefox/Chrome/Safari/mobile. Rejects non-HEIC with `400 not_heic`. Throttled per user (20/10 min, 1 concurrent/user, 2 global; `429 rate_limited` + `Retry-After`). |
| POST | `/api/enhance` | Accepts multipart `image`, a raw binary body, or JSON `{image_base64, filename?, ...}`, plus `device_token` (+ `captcha_token` for free trial when configured; the legacy `watermark` flag is ignored because mode determines it). Returns `202 {generation, user}`. Supports HEIC/HEIF up to 50 MB, max 20,000 px per side / 80 MP, and optional moderation pre-check. Free-trial results are always tiled-watermarked and cannot be edited; paid/admin results are always clean. Paid generations ignore free-trial gates. |
| GET | `/api/generations/<id>` | Owner/admin status incl. `file_available`, `thumb_url`, `direct_available`, `original_url`, `original_download_url`, `compare_available`, `edits`, `expires_at`, refund, `moderation_status`, `showcase` eligibility/status. |
| GET | `/api/generations/<id>/file` | Owner/admin image: serves the stored local master when present (applying the tiled watermark on the fly for free trials) or streams from Kie (`?download=1` attachment). `410 image_expired` after 14 days. |
| GET | `/api/generations/<id>/original` | Owner/admin stored source original (paid/admin only; `?download=1` attachment). Free-trial originals return `404 original_unavailable`. |
| GET | `/api/generations/<id>/source` | Owner/admin clean (unwatermarked) result: returns Kie CDN URL for direct download; `409 watermark_required` for watermarked results. |
| GET | `/api/generations/<id>/thumb` | Owner/admin preview JPEG from SQLite; `?generate=1` builds and caches it from Kie if missing. |
| POST | `/api/generations/<id>/thumb` | Owner/admin uploads a small JPEG/PNG/WebP preview (≤2 MB); server re-encodes to ≤1,280 px JPEG in SQLite. |
| POST | `/api/generations/<id>/edits` | Save/update the single current non-destructive edit recipe `{label, preset_id, rotation, zoom, tilt, crop{x,y,w,h}, export_mode, out_w, out_h, watermark}` (paid/admin only; branding `watermark` config includes text/font/logo/`logo_side`/etc.). Output dimensions must fit the shared caps (≤9,984 px/side and ≤67,108,864 px total); oversized recipes get `400 invalid_edit`. Saves in place on repeat calls and deletes older legacy rows for that generation. Free-trial results return `403 free_trial_no_edit`. |
| POST | `/api/generations/<id>/render` | Render the current recipe from the clean full-resolution master server-side (Pillow projective crop/rotation/zoom/lean + branding/logo; `format` png/jpg/webp) and return it as an attachment with `Cache-Control: no-store`. Uses the user's saved profile logo when `watermark.logo` is on, or the built-in infinity mark when no logo is uploaded, on `logo_side`. Same output caps (`400 invalid_edit`); throttled per user (20/10 min, 1 concurrent/user, 2 global; `429 rate_limited` + `Retry-After`). |
| DELETE | `/api/generations/<id>/edits/<edit_id>` | Delete a saved edit recipe (compatibility helper). |
| GET | `/api/history?limit=24&offset=0` | Current user's last-14-days generations newest-first, including `edits`, original/compare URLs and public-gallery eligibility/status. |
| GET | `/api/account/export` | Download a JSON export of the current user's profile, OAuth links, public-gallery entries (`showcase_entries`), generations, edits, purchases and token ledger. |
| POST | `/api/account/delete` | `{password}` (or `{confirm:"DELETE"}` for OAuth-only users) permanently deletes the account (non-admin), including temp media, thumbnails, edits and pending public-gallery submissions; buys/ledger rows are detached (`user_id = NULL`) and retained anonymously for accounting/refund reconciliation, and approved public-gallery entries remain public. Returns `409 pending_checkout` if a recent Stripe Checkout is still pending. |

### Public gallery, branding, contact & reports
| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/landing/demo` | Public admin-curated landing hero demo: `{items, total, how_it_works}` with built-in and published public-gallery pairs, display/thumbnail URLs and the current pipeline image pair. `Cache-Control: no-store`; the same payload is inlined into the SPA HTML as `<script id="landing-demo-bootstrap">`. Production currently runs 12 published public-gallery pairs; the built-in catalog remains available to admins. |
| GET | `/api/landing/how-it-works` | Public current “How it works” pipeline image pair: `{before, after, custom}` with `src`, dimensions, `source` (`showcase`/`upload`/`default`) and URL versioning; public-gallery sources point at the published entry’s display media and fall back to the built-in sample if the entry is unpublished/deleted (`showcase_unavailable: true`). `Cache-Control: no-store`. |
| GET | `/api/landing/how-it-works/media/<before\|after>` | Serves the uploaded optimized WebP pipeline image (public, long-lived cache with `?v=`, 404 when not custom). |
| GET | `/api/landing/details` | Public admin-curated detail spotlights: `{items, total}` with title, description, `kind`, `source_label`, `crop_mode` (`tracking`/`free`), normalized `crop`/`before_crop` and `after_crop` rectangles `{x,y,w,h}`, source dimensions and display URLs for the original/enhanced pair. `Cache-Control: no-store`; items whose public-gallery source is unpublished/deleted or whose title is blank are omitted. |
| GET | `/api/showcase?featured=&limit=&offset=` | Published entries paginated (default limit 100, max 200), featured first then admin order/publish time; returns `items`, `total`, `offset`, `limit`, `has_more` and `published_count`. Multiple entries may be featured. Media/download URLs are versioned with the entry's `updated_ts`. The landing page requests `limit=12` (featured entries still sort first). |
| GET | `/api/showcase/<id>/media/<side>/<display\|thumb>` | Public derivative media; does not touch the session so shared caches/CDNs can cache it (30 days with `?v=`, 1 hour without; unpublished entries admin-only). |
| GET | `/api/showcase/<id>/download/<side>` | Public full-resolution public-gallery original/8K download (clean, untouched). |
| POST | `/api/showcase/<id>/marketing-copy` | Public Editing mode render (route name kept for compatibility): `{config:{...watermark/branding...}, edit?:{crop, rotation, zoom, tilt, out_w, out_h, preset_id, export_mode}, format?: png\|jpg\|webp, logo_png_base64?}`. Always starts from the published entry's clean 8K master, applies projective crop/rotation/zoom/lean + branding (uploaded/profile logo, or the built-in infinity mark with `logo:true` and no upload, on the configured `logo_side`), returns an `8image-edited-<id8>.<ext>` attachment with `Cache-Control: no-store`, and never changes stored files. Output dimensions must fit the shared edit/output caps (`400 invalid_edit`); rate-limited to 40/hour/IP with 1 concurrent bake/IP and 2 global (`429 rate_limited` + `Retry-After`). A legacy `{config:{...crop}}` body without `edit` still bakes a cropped/watermarked copy and returns `8image-marketing-*`. |
| GET | `/api/branding` | Signed-in user's saved branding profile: `{branding: {config, has_logo, logo_version}}`. |
| PUT | `/api/branding` | Save the normalized Branding config (text, style, font, logo toggle, `logo_side` `left`/`right`, etc.) as the user's profile; returns `{ok, branding, user}`. `POST /api/branding/config` is an alias. A `logo` toggle with no uploaded logo renders the built-in infinity mark on the configured side. |
| POST | `/api/branding/logo` | `{svg, png_base64}` upload/replace the user's SVG logo (sanitized, max 512 KB; PNG rasterization stored for server-side baking) and save it to their profile. |
| DELETE | `/api/branding/logo` | Remove the user's saved logo. |
| GET | `/api/branding/logo` | Serve the signed-in user's saved SVG logo (`image/svg+xml`). |
| POST | `/api/showcase/<id>/report` | Public `{reason: copyright\|privacy\|other, details?}` report; stored in `showcase_reports`, rate-limited (8/hour/IP). Admins resolve reports via the admin endpoint. |
| POST | `/api/showcase/submissions` | Signed-in owner submits a successful `paid` (or admin-generated) result with available temporary files: `{generation_id, display_name?, caption?, consent:true}` (display name ≤60 chars, caption ≤240 chars). Eligibility is based on generation mode/files — no active-purchase gate (accounts granted tokens by an admin are eligible); free-trial results are not. Customer submissions are `pending`; admin submissions publish immediately. Returns `{entry, user, message}`. |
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
| GET | `/api/admin/showcase` | List public-gallery entries (incl. branding config and report summaries/counts) for moderation. |
| GET | `/api/admin/showcase/<id>/media/clean` | Clean generated 8K master for the admin **Edited copy** editor preview. |
| GET | `/api/admin/showcase/<id>/marketing` | Serve the admin-only edited copy (`marketing.png`; `?download=1` forces download; 404 when absent). |
| POST | `/api/admin/showcase/<id>/meta` | Edit public `display_name` and/or `caption`. |
| POST | `/api/admin/showcase/<id>/approve` | Approve a pending entry, publish it and award 0.25 public-gallery credit to the owner (non-admin customer entries only; four credits add 1 token as `showcase_reward`). |
| POST | `/api/admin/showcase/<id>/reject` | Reject a submission and delete its files. |
| POST | `/api/admin/showcase/<id>/publish` | `{published:bool}` publish/unpublish. |
| POST | `/api/admin/showcase/<id>/feature` | `{featured:bool}` toggle the featured flag (only published entries; multiple entries can be featured and sort first in the public gallery and landing grid). |
| POST | `/api/admin/showcase/reorder` | `{ids:[...]}` reorder public-gallery entries. |
| POST | `/api/admin/showcase/reports/<report_id>/resolve` | `{resolved:bool}` mark a public-gallery report resolved. |
| DELETE | `/api/admin/showcase/<id>` | Delete an entry and its files permanently. |
| POST | `/api/admin/showcase/<id>/marketing` | `{config:{...}}` bake a separate admin-only edited copy (branding watermark and/or normalized `crop:{x,y,w,h}`) from the clean master on any public-gallery entry (customer or admin-generated). Never changes the public gallery display/download; `enabled:false` with no crop deletes the edited-copy file. `/watermark` remains a compatibility alias. |
| POST | `/api/admin/showcase/<id>/restore-clean` | Restore a legacy modified public-gallery entry to its clean generated master (preserves any old baked file as `marketing.png`; rebuilds public derivatives). |
| GET | `/api/admin/landing-demo` | Landing hero demo items, built-in catalog, published public-gallery catalog, counts, and current `how_it_works` pipeline images. |
| POST | `/api/admin/landing-demo/reorder` | `{ids:[...]}` reorder landing demo items. |
| POST | `/api/admin/landing-demo/from-showcase` | `{showcase_entry_id}` append a published public-gallery entry to the landing demo. |
| POST | `/api/admin/landing-demo/builtin` | `{sample_id}` append a removed built-in sample to the landing demo. |
| POST | `/api/admin/landing-demo/<item_id>` | `{label, note}` edit a landing demo item's label/note. |
| DELETE | `/api/admin/landing-demo/<item_id>` | Remove an item from the landing demo (the built-in sample or public-gallery entry is untouched). |
| GET | `/api/admin/landing-pipeline` | Current How it works pipeline images plus `defaults`, per-side `source`/`custom` flags and chosen public-gallery metadata. |
| POST | `/api/admin/landing-pipeline` | Multipart `before` and/or `after` image upload (JPEG/PNG/WebP/HEIC, ≤25 MB each; re-encoded to ≤1600 px WebP), or JSON `{showcase_entry_id}` (pair) / `{before_showcase_entry_id}` / `{after_showcase_entry_id}` to reference a published public-gallery entry directly (no file copy; validation rejects missing/unpublished entries). |
| DELETE | `/api/admin/landing-pipeline` | Reset the How it works pipeline to the built-in default sample and delete uploaded files. |
| GET | `/api/admin/landing-details` | Detail spotlight items, available sources (built-in samples + published public-gallery entries) and counts. |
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

The public-gallery admin helper routes (`GET media/clean`, `GET marketing`, `POST meta`,
`POST reports/<report_id>/resolve`) are also reachable under `/api/showcase/admin/...` as
compatibility aliases.

### Branding font catalog (public; `/api/watermark/fonts` path retained)
| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/watermark/fonts?q=&category=&limit=&offset=` | Public searchable/paginated Fontsource + bundled font catalog (`limit` ≤100, `offset` paging; returns `items` with `categories`, `total`, `offset`, `limit`, and the category list including the extra style categories) used by the shared Branding panel in Generator/History/public gallery and the admin edited-copy editor. |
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
  public-gallery eligibility/credit fields.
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
  preset, rotation, zoom, perspective `tilt`, normalized crop, export mode, output dimensions,
  optional branding `watermark_config` (text/font/logo/etc.), generation/user ids, timestamps.
  Saving again updates this row in place; cascade-deleted; free-trial generations do not expose
  edits.
- `showcase_entries` — public-gallery entry metadata: owner (detached on account deletion),
  generation, status, optional display name/caption, `is_admin`, edited-copy config (branding/watermark
  + optional normalized `crop`; never applied to public display/downloads), clean generated master
  and public media paths, dimensions/bytes, `credit_awarded`, `approved_by_user_id`, featured/order
  flags and timestamps.
- `showcase_reports` — public-gallery reports: entry id, reason (`copyright`/`privacy`/`other`),
  details, reporter IP, resolved flag and timestamp; deleted when the entry is deleted.
- `landing_demo_items` — curated landing hero demo: `kind` (`builtin`/`showcase`), `sample_id` or
  `showcase_entry_id`, label, note and sort order; seeded once with the nine built-in samples,
  managed from **Admin → Landing demo**, and currently curated in production as 12 published
  public-gallery entries.
- `landing_detail_items` — curated landing-page **Detail spotlights**: `kind` (`builtin`/`showcase`),
  `sample_id` or `showcase_entry_id`, title, description, `crop_mode` (`tracking`/`free`), normalized
  before crop (`crop_x`/`crop_y`/`crop_w`/`crop_h`), optional independent after crop
  (`after_crop_x`/`after_crop_y`/`after_crop_w`/`after_crop_h`, falling back to the before crop) and
  sort order; seeded once with two built-in examples, managed from **Admin → Detail spotlights**,
  and currently curated in production as 12 public-gallery-backed spotlights.
- `contact_messages` — contact/report-abuse form submissions: name, email, topic, message, IP,
  `email_sent` flag and timestamps.
- `abuse_events` — persistent free-trial/sign-up counters (kind, scope, hashed key, amount, user
  and generation references, timestamp); retained across account deletion and pruned after
  `ABUSE_EVENT_RETENTION_DAYS`.
- `admin_recovery_codes` — admin user, keyed HMAC-SHA256 hash of each single-use code, used flag/time.
- `app_meta` — reserved key/value metadata (also stores the `landing_how_it_works_v1` pipeline
  source metadata: chosen public-gallery entry ids and/or upload dimensions; uploaded files live under
  `media/landing/how-it-works/`, and `showcase_missing_since_v1:<entry_id>` first-seen timestamps
  for the missing-media grace period).

Existing databases are migrated automatically (all new columns/tables added, legacy
`DATA_DIR/generations` files purged, legacy rows without a task ID marked expired, and the
`purchases`/`token_transactions` tables rebuilt with nullable `SET NULL` user foreign keys).
The migration batch — DDL, financial-table rebuilds, `abuse_events` backfill and one-time landing
seeds plus their `app_meta` markers — runs in one `BEGIN IMMEDIATE` transaction, so a failure rolls
back cleanly and retries on the next startup; the backfill is also duplicate-safe for databases
partially populated by older releases. Legacy clean-showcase repair records its completion marker
only when every selected entry succeeds, so failed entries retry on later startups.
A background maintenance thread (every 6 hours) prunes expired abuse/analytics rows and old
password-reset/verification tokens, cleans expired temporary media, expires pending public-gallery
submissions older than the fixed 14-day window, and handles entries with missing media safely:
destructive media cleanup is skipped when `MEDIA_DIR`/`MEDIA_DIR/showcase` (or the temp directory)
looks missing, empty or unmounted; **published** public-gallery entries are never auto-deleted for
missing files; other entries are removed only after their required media has been missing for 48
hours (first-seen stored in `app_meta`) and cleanup also stops if a row is published before the
delete. Temporary paid/admin media and permanent public-gallery media live under the media directory
instead.

---

## Testing

```bash
# One-time Playwright setup for the browser suites (not a runtime dependency)
python -m pip install -r requirements-dev.txt
python -m playwright install chromium firefox

# Backend integration tests (mocked Kie/Stripe/email/OAuth; isolated temp DATA_DIR)
python tests/test_saas_backend.py
# Windows: .\venv\Scripts\python.exe tests\test_saas_backend.py

# Automated browser E2E (mocked Kie/email/Stripe/OAuth, isolated server on :5566)
# Start a FRESH e2e_server.py for every full or targeted run: it wipes tools/.e2e-data.
python tests/e2e_server.py          # terminal 1, leave running
python tests/ui_e2e.py              # terminal 2 (Chromium; E2E_BROWSER=firefox for Firefox)

# Targeted Firefox run used for the 156 checks (bash syntax; in PowerShell set the
# same names with $env:E2E_BROWSER and $env:E2E_ONLY).
E2E_BROWSER=firefox E2E_ONLY=test_public_pages,test_editor_preview_pipeline_and_branding,test_paid_generator_editor_and_history,test_paid_marketing_watermark python tests/ui_e2e.py

# Headed desktop walkthrough in the 2/3 browser + 1/3 panel layout (CURRENT STEP banner; Windows-only)
python tests/desktop_walkthrough.py # terminal 2, with e2e_server.py running

# Opt-in real Kie smoke test (spends ~$0.09 on one real 8K generation)
$env:LIVE_KIE_SMOKE = "1"; python tests/live_kie_smoke.py  # Windows PowerShell
```

`tests/e2e_server.py` deletes `tools/.e2e-data` on startup, so stop any previous instance and
start a fresh one before each full or targeted run (a second copy would wipe the running server's
data and fail to bind). The destructive UI suite refuses a non-loopback `E2E_BASE` unless
`E2E_ALLOW_REMOTE=1` is explicitly set; use that only for a disposable, non-production target.
`E2E_ONLY` accepts comma-separated full or short test names (for example
`test_public_pages`); `E2E_BASE` overrides the default `http://127.0.0.1:5566`.
For isolated parallel runs, set `E2E_PORT` + `E2E_DATA_DIR` (a disposable workspace directory) when
starting `tests/e2e_server.py`, and `E2E_BASE` for `ui_e2e.py`; `tools/help_media/capture.py`
uses its own `:5573` server/data dir. The Vite dev proxy targets `http://127.0.0.1:5000` by
default; set `VITE_API_TARGET` to point it at an isolated backend. The defaults remain `:5566`
and `tools/.e2e-data`.
`tests/desktop_walkthrough.py` is Windows-only (Win32 window positioning + tkinter).

**CI and the deploy UI gate:** [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on
every push, pull request and manual dispatch: backend tests (Python 3.12, currently **70**),
frontend build (Node 22, **1997** modules), and a UI matrix with a fresh mocked server per job —
full Chromium (**383** checks) and the targeted Firefox set (**156** checks). UI jobs upload server
and browser logs plus screenshots even on failure. In addition, `deploy/deploy.sh` rebuilds the
frontend, runs the backend suite against that fresh build (it now checks help assets/HTML), then
runs the same two Playwright suites before restarting the service; it fails closed when
Playwright/Chromium/Firefox or OS libraries are missing, restores the previous `frontend/dist` if
the build/backend tests/UI gate fail, and leaves the running service untouched. Provision the deploy host
once with `pip install -r requirements-dev.txt`, `python -m playwright install chromium firefox`
and (if system libraries are missing) `playwright install-deps chromium firefox`; the live VPS is
provisioned. `SKIP_UI_TESTS=1` is an explicit emergency override only.

**The backend test suite** covers: config/pack pricing, CSRF, registration/login/logout, public
catalog without internal economics, admin spoofing (reserved admin email, `@oauth.local`,
mass-assignment, session flag injection, forged cookie, all admin endpoints, OAuth admin claim)
and admin guard, per-pack margin math, user management + ledgers, generation/watermark/refund/
expiry flow (paid/admin temporary media, local `/file` serving and 14-day cleanup), HEIC upload
conversion, password change + session revocation, password policy and branded emails, email
password reset (mocked), Google/GitHub/Facebook/Instagram/X/TikTok OAuth flows, PKCE, state and
placeholder/admin-claim guards, Stripe checkout/confirm/signed webhook idempotency +
metadata/amount-mismatch rejection + receipt once, disposable-domain/canonical-email/IP/device/
subnet abuse controls, failed free-trial counter release + OAuth verified-email linking guards,
auth rate limits, security headers and API `Cache-Control: no-store`, Turnstile CAPTCHA on
sign-up/free trial (not paid), admin 2FA setup/enable/login/replay rejection/recovery codes/
regenerate/disable/non-admin denial, thumbnails (upload, ETag/304, Kie fallback), saved edit
recipes + single-current-recipe upsert/ownership, HEIC `/api/convert-heic` conversion, per-user branding profile + sanitized SVG/PNG logo upload/serving + built-in infinity placeholder logo with left/right placement, server-side `/api/generations/<id>/render` (crop/rotation/zoom/lean + logo branding), public-gallery edited-copy render with recipe/logo while the entry stays clean, logo-only branding normalization/profile/edit-recipe/Pillow-bake coverage, visible-ink edge bounds (huge padding reaches the edge, rotation ±30/45 not clipped, visible background box stays inside), public brand/bake parity, help route metadata/JSON-LD/sitemap, the downloadable written guide, the 7-clip media manifest + all 21 WebM/GIF/poster assets, direct-CDN source URLs for clean images, account JSON export +
self-delete guard, moderation pre-check + Kie policy failure classification/filter/stats,
Stripe Customer/Tax/Portal/admin refund + token clawback + idempotent refund record, public
landing SEO meta/JSON-LD/robots/sitemap/OG assets + inlined landing-demo bootstrap (JSON and CSP
nonce), landing demo + How it works public-gallery picker/upload/reset + detail spotlight admin controls
and public `/api/landing/details` + `/api/landing/how-it-works`, spotlight tracking/free crop modes and blank
copy drafts, multi-featured public-gallery entries, public Fontsource font catalog search/paging +
public font metadata/file serving (TTF preferred, WOFF2 fallback) + dynamic font bake with weight snapping, full public-gallery flow (submission,
approval, 0.25-credit rewards/`showcase_reward` ledger, metadata editing, reports, clean-master
preview, separate edited copy bake/crop/enable-disable, public edited-copy PNG render/validation/
recipe/logo, legacy clean restore, permanent
downloads and deletion), stored-original downloads, first-party analytics
events + admin funnel/source/daily aggregation + analytics disable switch, email verification
(gate, resend invalidation, single-use token, unlock), pending-checkout deletion guard and
tax-inclusive receipt formatting, edit output caps + render/marketing-copy/HEIC/font rate and
concurrency limits (429 + `Retry-After`, concurrency guards and font cache-hit exemptions),
shared retention-clock semantics, safe cleanup on unhealthy/unmounted media storage and published
entry protection/grace, legacy repair retry, and transactional/duplicate-safe migration backfill.
The suite sets an isolated temporary `DATA_DIR` before importing
the app, and `config.py` loads `.env` without overriding process environment variables so tests
stay isolated.

**Automated Playwright E2E (`tests/ui_e2e.py`)** runs against `tests/e2e_server.py`, which uses an
isolated temp DB, mocked Kie responses, captured email (no real SMTP), fake Stripe checkout/portal
redirects, and fake OAuth credentials. The full suite runs in Chromium covering:
public/legal/contact/report-abuse pages, copy-email, the **Help & tutorials hub** (direct + SPA
metadata/canonical/JSON-LD, TOC anchors, one-at-a-time Desktop/Phone demo playlist, real WebM
playback + GIF fallback + posters, 7-clip manifest and all 21 assets, searchable/device-filterable
collapsible control reference, troubleshooting FAQs, 390px jump nav/overflow/height budget),
landing help links and the phone primary CTA above the fold, generic password-reset request messaging,
invalid verification links, OAuth provider buttons and start redirect, Do Not Track analytics
suppression, landing hero demo ordering/thumbnails and delayed-demo API no-flash behavior, landing
detail spotlight section + admin crop editor (Tracking/Free modes, blank-copy drafts, position
numbers), signed-in `/landing` logo navigation, 12-slot landing public-gallery grid (`limit=12`),
three-step visual pipeline and 8K/proof stats band, How it works public-gallery
picker/upload/reset, position-number reordering, public-gallery API/media/viewer downloads and
credits, public Editing mode editor (export-size/crop/adjust/branding tabs, locked export/crop state across tabs, large-source preview transforms, `image.8thfloorhq.com`
branding prefill, dynamic typeface previews + paged font catalog, preparing progress bar,
built-in infinity default logo with left/right placement, quick-position corner alignment,
single-open branding accordion, server-rendered edited PNG download), **branding exact-edge
placement** (mouse drag past the corner, sliders, ±25° rotation and logo-only all stop flush at the
visible edge without clipping; tight overlay; desktop controls column fills the viewport; 44px
phone slider targets with single-tap/scroll-ignored, double-tap-drag, auto-relock behavior;
logo-only preview/public download/payload/server bake), landing section order + raised spotlight cap (all
returned spotlights rendered), sign-up validation, email verification banner + resend + single-use verify link +
free-trial unlock and automatic watermark enforcement (no generator watermark toggle, unverified
free-trial blocking, watermarked 8K download + success sheet), HEIC upload conversion to a JPEG
preview, full password reset (weak/mismatch/single-use/old-password-rejected/new-password-login),
paid generation (forced clean, no toggle), result action order (Submit to public gallery / Download
8K unedited / Editing mode / Compare) + success sheet, editor full-screen on desktop, rotation
(37°), zoom + forward/back lean, crop presets, custom-size validation, 1080×1080 server-rendered
export with no black corners, non-destructive recipe save/reopen, one-current-recipe persistence,
History edited previews + submit/public gallery/download original/download 8K/editing mode order,
thumbnail-only History loading, per-user branding profile + SVG logo upload/save/reuse, branding
text/outline/position snapping persistence across Generator and History, non-admin `/admin` denial,
Billing pack cards/checkout/portal redirects and cancel notice, landing pack-intent highlight on
Billing, account export JSON, sign-out-other-devices session revocation, password change, account
deletion (cancel/wrong-password/success), admin overview/users/add-tokens/ledger/generations
filter/purchases/analytics/public-gallery approval + edited copy editor (incl. Branding controls)
and clean-entry integrity/2FA enable, challenge, wrong-code rejection, recovery-code login and
disable, mobile overflow checks across app pages, mobile editor shell checks (bottom tab rail,
flexible preview stage, collapsible controls sheet, tap-to-fullscreen and exit, expand button,
single-open branding accordion, direct touch branding drag), accessible dialog focus traps and
restore (History/Admin/Generator lightboxes), editor/viewer tab keyboard navigation and
aria-controls, Escape while editing text, post-download Keep editing state, `/showcase` SPA
canonical/OG/Twitter metadata, the footer AGPL source link, and basic alt-text/accessible-name
checks including `/help` (383 checks in Chromium). Targeted public-gallery, editor preview
pipeline/branding, HEIC/editor, History and paid branding passes are also run in Firefox (156 checks).
`tests/desktop_walkthrough.py`
additionally runs a headed Firefox walkthrough in the 2/3-screen layout with a `CURRENT STEP`
banner in the 1/3 panel.

**Real Kie smoke test** (`tests/live_kie_smoke.py`, opt-in): a live paid clean generation on an
isolated temp DATA_DIR completed in **152.9s** with a **76,648,546-byte, 9984×6656 PNG**.
All 26 checks passed: token reserved before Kie call, paid/unwatermarked result, EXIF-stripped
original + full-size result stored under `media/temp`, 14-day media expiry, local `/file` serving
matched Content-Length and PNG dimensions, `/source` returned a signed Kie CDN URL that served
PNG bytes, `/history` listed it, and no loose image files sat at the data root. An earlier live run
also verified the free tiled-watermark proxy path (93s render; 127 MB 9984×6656 PNG). Live Kie tests
cost ~$0.09 per image.

---

## Privacy & security notes

- **Temporary full-resolution media for paid/admin generations; Kie-only for free trials.** Source
  photos and generated results are processed and hosted by Kie.ai (media 14 days, logs up to 2
  months). For paid/admin generations, 8image also stores the EXIF/GPS-stripped original and the
  raw 8K PNG in `DATA_DIR/media/temp` for 14 days, then deletes them automatically; failed
  generations are deleted immediately and free-trial uploads are deleted once Kie accepts them.
  Free-trial results carry a tiled/repeated watermark and cannot be cropped or rotated in the app.
  8image keeps Kie task IDs, metadata, saved crop/rotation recipes, and a small JPEG preview
  thumbnail BLOB in SQLite. Public-gallery entries are submitted with an explicit consent
  checkbox (both files become public permanently for reuse) and copied into permanent public-gallery
  storage; approved non-admin entries earn 0.25 public-gallery credit. When SMTP is configured,
  lifecycle emails can notify users when an image is ready and shortly before a paid/admin file
  expires.
- **History ends after 14 days**, matching Kie. Users are told to download anything they want to
  keep. Thumbnails are deleted on expiry; saved edit recipes become unusable with the source.
  Deleting an account removes account data, temporary media, thumbnails, saved edits and pending
  public-gallery submissions; approved public-gallery entries remain public, and purchase/token-ledger rows
  are preserved with `user_id` set to NULL (anonymized) for legal, accounting and refund
  reconciliation.
- Passwords are hashed with scrypt; sessions are signed HttpOnly/SameSite=Lax cookies with
  server-side versioning. Disabling an account, changing/resetting its password, enabling admin
  2FA, and admin password sync all rotate or revoke sessions. OAuth access tokens are never stored.
- CSRF token required on state-changing API calls; Stripe webhook verified by signature.
  Production refuses a weak/placeholder `SECRET_KEY` or a known placeholder admin password; responses send HSTS, CSP,
  `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and `Permissions-Policy`.
- Uploads are validated by magic bytes + size and converted safely when HEIC/HEIF; filenames are
  sanitized and only kept as metadata.
- **Bounded media work and fail-safe cleanup:** edit/render outputs are capped at 9,984 px/side and
  67,108,864 total pixels; signed-in renders, public-gallery bakes, HEIC conversion and public
  font-file downloads are rate- and concurrency-limited (`429` + `Retry-After`, in-process for the
  single-Waitress deployment). Retention uses one fixed 14-day clock. Destructive media cleanup
  verifies that `MEDIA_DIR` storage looks healthy and non-empty before acting, never auto-deletes
  published public-gallery entries for missing files, and removes non-published broken entries
  only after a 48-hour missing-media grace. Migrations/backfills/seed markers are transactional,
  and failed one-time legacy repairs retry on later startups.
- Admin access is DB-role-only, guarded at the blueprint level, and cannot be claimed by
  registration or OAuth. Admin addresses and internal OAuth placeholders are reserved. Admin 2FA
  is TOTP-based; login and step-up actions (disable 2FA / regenerate recovery codes) reject replayed
  TOTP steps and are rate-limited; recovery codes are stored as keyed HMAC-SHA256 hashes. (TOTP
  secret is stored in the local SQLite DB — protect DB backups.)
- Free-trial abuse protections: Turnstile on sign-up/free trial, disposable-domain block, canonical
  email dedupe, persistent rolling-window caps (`ABUSE_ROLLING_WINDOW_DAYS=30`) of **2 sign-ups and
  2 free-trial images per IP** and **2 sign-ups and 2 free-trial images per device**, rolling 24h
  per-subnet velocity caps, and a browser device fingerprint (canvas/WebGL/UA digest hashed
  in-browser and again with `SECRET_KEY` server-side; client-supplied values are never trusted for
  anything except this counter, and the fingerprint is required for free credits). Account creation
  is never refused for these signals; accounts over a cap receive zero free-trial credits.
  `abuse_events` keeps counters across account deletion so limits cannot be reset by
  re-registering, and is pruned after `ABUSE_EVENT_RETENTION_DAYS` (default 180). CAPTCHA tokens are
  verified server-side with Cloudflare and fail closed. When SMTP is configured, email/password
  accounts must verify their email before spending free-trial credits (verification tokens are
  hashed and single-use). Paid tokens, paid generations and admin generations bypass all
  free-trial gates. Optional OpenAI moderation receives a downscaled copy of uploads; provider
  failures fall through to Kie's safety filter.
- **Analytics privacy:** first-party and cookie-less. The browser stores a random visitor ID and
  first-touch campaign parameters in `localStorage` (no cookies); events store page path,
  event name, referrer host, UTM values and an optional user id — never the IP address or any
  device fingerprint (the device hash used for free-trial limits lives only in the user/abuse
  tables, never in analytics). Do Not Track browsers are not tracked, and `analytics_events.user_id` is set
  to NULL when an account is deleted. Analytics rows are pruned after
  `ANALYTICS_EVENT_RETENTION_DAYS` (default 730). UI fonts are self-hosted (no Google Fonts
  requests); the branding font catalog is fetched server-side from Fontsource and cached
  under `FONT_CACHE_DIR`, and browsers load visible preview/export files through the public
  same-origin `/api/watermark/fonts/...` endpoints. There are no third-party scripts, pixels or ad
  trackers.
- **Contact and reports:** the contact/report form stores submissions in `contact_messages`
  (name, email, topic, message, IP, support-notification status, timestamp) and forwards/notifies
  support by email when SMTP is configured; public-gallery reports are stored in
  `showcase_reports` with a resolution flag so admins can review/resolve them (reports are removed
  when the entry is deleted). Both endpoints are rate-limited and sanitized.
- Legal pages are complete plain-English drafts (Terms, Privacy, Refunds, Acceptable Use), but the
  operator must fill in the registered business address, company registration details and
  governing-law jurisdiction and have counsel review them before paid launch.
- `.env`, `instance/`, `frontend/dist/`, `venv/`, `results/` and logs are git-ignored.
- Tests force an isolated temp `DATA_DIR` and `.env` is loaded with `override=False`; `deploy/`
  restore instructions remove stale SQLite `-wal`/`-shm` files.
- Admin APIs never expose password hashes or OAuth tokens.

---

## Launch readiness

Implemented and deployed:

- **Public landing page** at `/` for logged-out visitors, redesigned as an editorial orange/black
  issue with numbered chapters: an admin-curated before/after hero demo (currently 12 curated
  public-gallery entries out of 19 published; the nine built-in enhanced Unsplash samples remain
  available in the admin catalog), server-inlined into the SPA shell so refresh never flashes the
  built-in fallback; a full-bleed orange ticker; admin-curated **Detail spotlights** as a diptych
  wall (currently 12); a visual three-step **How it works** pipeline using the **"Street sedan,
  rebuilt"** public-gallery pair (or an uploaded custom pair); an orange 8K/proof band;
  a justified public-gallery wall with before/after compare frames and fullscreen viewer; a
  six-row price list with pack CTAs that carry the chosen pack through sign-up to Billing; a
  two-column sticky FAQ; an image-bleed final CTA; and footer links to Public gallery / Help /
  Contact / Report abuse / legal pages.
- **Help & tutorials hub** at `/help`: indexable, linked from the landing header/hero/How it works/
  FAQ/CTA and every footer; 11 chapters, a single-player 7-clip real-UI demo hub (WebM + animated
  GIF fallback + poster + live captions + steps + transcript), searchable/device-filterable control
  reference (88 controls in 10 groups), troubleshooting/common-question FAQs and a downloadable
  written guide. Designed mobile-first with a sticky jump bar, no horizontal overflow, and a
  compact height budget (11,543 px desktop / 17,925 px phone).
- **SEO & social basics:** server-rendered per-route titles, descriptions, OG/Twitter metadata and
  JSON-LD (`WebSite`, `SoftwareApplication` + pack offers, `FAQPage`), 1200×630 share image
  (`/og-image.png`), route-aware canonical URLs, `noindex` for app/unknown routes with a real 404
  status for unknown paths, `/robots.txt`, `/sitemap.xml` and `/site.webmanifest`.
- **Landing performance & metadata:** self-hosted UI fonts (Google Fonts removed), lightweight
  ~1280px display and ~480px thumbnail derivatives for built-in samples, high-priority eager hero
  images with lazy thumbnails, conditional fade-in/loading placeholders so partial frames are never
  shown (and no spinner for cached/fast images), larger display derivatives in the bigger public
  gallery/landing grids, lazy-loaded/cached branding fonts, and client-side route meta updates
  for SPA navigation.
- **Privacy-friendly analytics:** first-party, cookie-less events with first-touch UTM/referrer
  capture; server-side signup/generation/checkout/purchase events; Admin → Analytics funnel,
  daily chart, sources and top pages; Do Not Track respected.
- **Email verification:** verification emails + `/verify-email` page + resend/refresh banner;
  free trial gated until verified when SMTP is configured (paid tokens/admin never gated).
- **Contact/report abuse:** public `/contact` and `/report-abuse` pages submit through a
  rate-limited server-side form stored in SQLite and forwarded/notified to support when SMTP is
  configured (the form confirms receipt in the UI); public-gallery entries also have a public Report
  action. Admins can edit public-gallery display names/captions and review reports. Footer links
  everywhere.
- **Editing, branding & public gallery:** free-trial results carry a tiled/repeated watermark and
  cannot be cropped, rotated or edited in the app; paid/admin results are clean. One full-screen
  tabbed editor (**Export size**, **Crop & ratio**, **Adjust**, **Branding**) is shared by Generator,
  History, public-gallery **Editing mode** and the admin **Edited copy** surface, with a single
  non-destructive recipe per generation, per-user branding profile + built-in infinity placeholder
  logo or sanitized SVG logo (left/right placement, or logo-only with no text), visible-ink edge
  placement (branding can touch but never leave the image; visible background boxes stay inside),
  phone-first mobile shell (large preview stage,
  bottom tab rail, collapsible controls sheet, tap-to-fullscreen, single-open branding accordion and
  direct touch branding drag, 44px double-tap-locked sliders so scrolling cannot change values),
  full-height desktop controls panel, server-side Pillow rendering, progress bars and a post-download
  success view. The public gallery always shows
  the clean original → generated pair (separate admin-only edited copies never replace public-gallery
  media), has display previews, a responsive two-column grid, pagination, multiple featured entries,
  three primary card/viewer actions (**Download Original**, **Download 8K**, **Editing mode**) plus
  Report, and login-free Editing mode downloads. Eligible results can be submitted from Generator or
  History with optional display name/caption and explicit consent; approved non-admin entries earn
  0.25 public-gallery credit (four credits = 1 token, `showcase_reward` ledger), shown as progress in
  History. Admins curate the landing hero demo (position-number reorder/remove/edit/add built-in or
  published public-gallery items), **How it works** images and **Detail spotlights** (Tracking or
  Free crop boxes, optional blank copy drafts) from **Admin → Landing demo** / **Detail spotlights**.
- **Progress & responsive UI:** all asynchronous operations use time-averaged progress bars; desktop
  app layouts use the full viewport width (the landing uses a centred 1440px editorial shell) and
  the editor is full-screen on desktop and mobile.
- **Accessibility & editor state:** shared dialog focus trap/restore and dialog semantics for
  History, Admin and Generator lightboxes; WAI-ARIA tablists with Arrow/Home/End keyboard
  navigation and `aria-controls`/`tabpanel` in the editor and before/after viewer; Escape no longer
  closes the editor while typing; post-download **Keep editing** preserves the active tab; and
  `/showcase` and `/help` client navigation refreshes canonical/OG/Twitter metadata; the Help hub
  has a single h1, native details/summary accordions, named controls, alt text, reduced-motion
  handling and sticky section navigation.
- **Lifecycle & retention:** optional email readiness/expiry notifications when SMTP is
  configured; retention pruning for abuse/analytics events and expired tokens, plus anonymized
  purchase/token-ledger retention after account deletion. Temporary media, pending submissions and
  History share one fixed 14-day clock; cleanup guards against unhealthy/unmounted media storage,
  protects published entries and retries failed legacy repairs.
- **Security & deploy hardening:** production fails closed on a weak/placeholder `SECRET_KEY` or a known placeholder admin password; security
  headers add HSTS and CSP; admin 2FA step-up actions reject replay and are rate-limited; account
  disable revokes sessions; tests run against an isolated temp `DATA_DIR`; contact/client-log
  endpoints are rate-limited; edit/render/HEIC/font resources are capped and throttled; the
  database migration batch and backfills are transactional/idempotent; `deploy/deploy.sh` gates on
  the frontend build, backend tests against the fresh build, then the full Playwright UI suites;
  it restores the previous build on gate failure and rolls back a failed restart. GitHub Actions CI runs the same backend/build/UI
  matrix on every push and PR.
- **Operational edges:** account deletion is blocked while a recent Stripe Checkout is pending;
  receipt emails include subtotal, tax and total paid when Stripe Tax is on.
- Earlier passes: CAPTCHA + disposable-domain + IP free-trial controls, admin TOTP 2FA with
  recovery codes, Stripe Customer Portal + Tax + admin refunds/clawback/webhook sync, self-service
  export/delete, saved edit recipes, OpenAI moderation + Kie policy classification, SQLite
  preview thumbnails and local-master / Kie CDN clean downloads.

**Still needed before/around launch (keep it small — the goal is the first paid customer):**

1. **Live provider verification (manual/human-input items):** Production already has Stripe,
   SMTP, Turnstile and Google/GitHub/X/TikTok OAuth configured (Facebook/Instagram are disabled).
   Verified so far: live Kie generation on an isolated run, live TikTok production login,
   production read-only health/SEO/asset/security checks, production browser smoke checks
   (landing, auth screens, OAuth buttons, Turnstile widget, mobile layout), and the mocked
   Stripe/SMTP/Google/GitHub/X/Facebook/Instagram paths. Still require human input: a real Stripe
   checkout + webhook + Customer Portal + refund (including `charge.refunded`), real SMTP
   verification/reset/receipt delivery, and real Google/GitHub/X OAuth logins. Configure
   Facebook/Instagram OAuth only if wanted. Admin TOTP 2FA is enabled on the production admin
   account; keep its recovery codes safe.
2. **Legal/business paperwork (must):** lawyer review of Terms/Privacy/Refunds/Acceptable Use,
   fill in the registered legal entity name, business address, company registration details and
   governing-law jurisdiction (the legal pages currently say these are available on request and
   must be finalized), confirm refund/tax wording, complete Stripe account business verification,
   and keep a monitored support inbox receiving `support@8thfloorhq.com` (the server-side contact
   form stores submissions, notifies support by email when SMTP is configured, and confirms
   receipt in the UI).
3. **Deployment basics (must):** the production host runs behind Cloudflare Tunnel with systemd,
   HTTPS and the daily local backup job (`deploy/8image-backup` snapshots the DB, `.env`,
   temporary paid/admin media and permanent public-gallery media; `deploy/8image-monitor` checks service,
   health and logs). Still needed: an **offsite copy** of backups (rclone/Borg/restic or provider
   snapshots), an **external synthetic uptime monitor** (the host-local cron cannot alert when the
   whole VPS/network is down), and a **tested restore** following the restore steps in this README
   (including removing stale SQLite `-wal`/`-shm` files). A single process on one VPS is enough.
4. **Search & social launch checks (cheap, 10 minutes):** verify the domain in Google Search
   Console and submit `https://your-domain.com/sitemap.xml`; run the live URL through Facebook
   Sharing Debugger / LinkedIn Post Inspector / X card validator; confirm the canonical/OG URLs
   show your production domain (they come from `PUBLIC_BASE_URL`). Share UTM-tagged links
   (`?utm_source=...&utm_medium=...&utm_campaign=...`) so Admin → Analytics shows which channel
   produces signups and payments.
5. **First-customer conversion assets (should, cheap):** the landing page already supports a
   curated hero demo and How it works pair from published public-gallery entries, and this README
   features approved public-gallery pairs. Keep curating stronger real entries via
   **Admin → Landing demo**; add short testimonials as genuine quotes become available and publish
   2–3 short before/after clips or a launch post; consider a simple share button on the landing
   page. Don't fabricate testimonials or usage counts.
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
| `deploy/deploy.sh` | refuse a dirty tree, pull fast-forward, install Python/Playwright tooling checks, `npm ci && npm run build` with a backup of the previous `dist`, run the backend test gate against that fresh build (`SKIP_TESTS=1` skips; not recommended), run the full Chromium + targeted Firefox UI gate against fresh isolated servers (`SKIP_UI_TESTS=1` skips; emergency only), restart via `vsudo`/`sudo`, verify `/api/health`, and roll back the previous application commit + frontend build if restart fails (code/frontend only — not DB/media; see operational notes) |
| `deploy/8image-backup` | daily root-only SQLite online backup, `.env` copy and incremental hardlinked media snapshot (temporary masters + permanent public-gallery files); keeps the 14 newest of each |
| `deploy/8image-monitor` + `.cron` | host-local cron monitor (every 5 minutes): service/health checks and error-log scan with SMTP alerts; state updates are retried/preserved so a temporary SMTP failure does not silently drop alerts |
| `deploy/logrotate-8image` | daily app-log rotation, 14 compressed copies |

The reference layout is `/srv/8image/app` (checkout), `/srv/8image/venv`
(Python 3.12), `/srv/8image/instance` (`DATA_DIR`), and
`/srv/8image/app/.env` (`root:8image` `0640`, never committed). On the live box
the backup script runs from `/usr/local/sbin/8image-backup` via
`/etc/cron.d/8image-backup` and writes to `/var/backups/8image/`.

`deploy/deploy.sh` deploys application code and the frontend only; it does **not** install or refresh
`/etc/systemd/system/8image.service`, `/etc/cron.d/8image-*`, `/etc/logrotate.d/8image`, or the
scripts under `/usr/local/sbin/` (`8image-backup`, `8image-monitor`). After changing those host
files, copy them into place (or rerun your provisioning step), preserve executable modes, compare
`sha256sum` with the repository copy, and run `8image-monitor --dry-run`. A stale installed monitor
can silently drop SMTP alerts. The live monitor was synced from this repository during the
2026-12-30 readiness pass.

The deploy UI gate uses `/srv/8image/venv` and runs **383 Chromium + 156 targeted Firefox** checks
after the build and before restarting `8image.service`; each suite gets a fresh
`tests/e2e_server.py` on `127.0.0.1:5566` and a throwaway data dir. Provision the host once:
`/srv/8image/venv/bin/pip install -r requirements-dev.txt`,
`/srv/8image/venv/bin/python -m playwright install chromium firefox`, and if system libraries are
missing, `vsudo /srv/8image/venv/bin/python -m playwright install-deps chromium firefox`. The live
VPS is provisioned (Chromium/Firefox launch successfully). Missing tooling fails closed before
build/restart with the exact commands. A UI-gate failure stops its servers, keeps the logs and
restores the previous `frontend/dist`; the service is not restarted. `SKIP_UI_TESTS=1` is an
explicit emergency override only. The same backend/build/UI matrix also runs in GitHub Actions CI
on every push/PR. If `deploy/deploy.sh` itself is being changed, pre-pull once (`git pull --ff-only`)
before executing it (or run it a second time) so the new UI gate is the script that runs.

Key production env values behind a single trusted proxy:

```dotenv
PUBLIC_BASE_URL=https://image.8thfloorhq.com
SAAS_MODE=1
HOST=127.0.0.1
PORT=8230
TRUST_PROXY=1
# Explicit for Cloudflare Tunnel; defaults to true whenever TRUST_PROXY=1.
TRUST_CLOUDFLARE_IP=1
COOKIE_SECURE=1
DATA_DIR=/srv/8image/instance
```

Keep the origin off the public internet (Cloudflare Tunnel, or Nginx/Caddy on
loopback) and forward the original `Host` / `X-Forwarded-*` headers so canonical
URLs, OAuth redirects, Stripe return URLs and email links use the public origin.
`TRUST_CLOUDFLARE_IP` defaults to true whenever `TRUST_PROXY=1` and makes the app
prefer Cloudflare's `CF-Connecting-IP` header for the client IP used by rate
limits and free-trial counters. That is correct behind Cloudflare Tunnel, which
overwrites the header, but if you use a non-Cloudflare reverse proxy
(Nginx/Caddy) **set `TRUST_CLOUDFLARE_IP=0`** (or strip any client-supplied
`CF-Connecting-IP`) so clients cannot spoof their IP through the proxy.
Point a proxied DNS name at the tunnel (or reverse proxy) and map it to
`http://127.0.0.1:8230`.

Operational notes:

- The admin account is seeded from `.env` (`ADMIN_EMAIL` / `ADMIN_PASSWORD`);
  change the password, keep `.env` restricted, and enable TOTP 2FA in
  **Admin → Security** immediately after first login (production currently has
  TOTP 2FA enabled). Production startup refuses a missing/placeholder/short
  `SECRET_KEY` or a seeded admin still using a known placeholder `ADMIN_PASSWORD`
  in `SAAS_MODE=1`; use a long random secret and a strong unique admin password.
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
  100 s limit — watch the app log for slow fetches. Clean (paid) downloads use
  the signed Kie CDN URL directly when available (falling back to the stored
  local master) and bypass the watermark proxy.
- Configure SMTP, Turnstile and Stripe keys to activate email verification,
  CAPTCHA, payments and lifecycle/contact emails; until Stripe is configured the
  Billing page shows "Payments are temporarily unavailable". Back up the SQLite DB, `.env`
  and the media directory (the backup script snapshots all three; permanent
  public-gallery media lives in `instance/media/showcase`). The daily backup usually
  runs at 03:30 server time; run `$SUDO_CMD /usr/local/sbin/8image-backup`
  manually before a risky deploy if you want a fresh restore point. Also keep an
  **offsite** copy (rclone/Borg/restic or provider snapshots) — `/var/backups`
  is on the same VPS.
- **Restore procedure (tested restore still required):**
  1. Stop the service: `$SUDO_CMD systemctl stop 8image.service`.
  2. Copy the chosen DB backup over `instance/8image.db`, then **remove stale
     SQLite WAL/SHM files**: `rm -f instance/8image.db-wal instance/8image.db-shm`.
  3. If restoring media, replace `instance/media` from the matching
     `media-<stamp>/` snapshot (for example with `rsync -a --delete`).
  4. Fix ownership/permissions (`chown -R 8image:8image /srv/8image/instance`,
     directory permissions `0700`, files readable only by the service/root) and
     start the service: `$SUDO_CMD systemctl start 8image.service`.
  5. Check `curl -fsS https://image.8thfloorhq.com/api/health`, sign in, open
     History and a public-gallery entry, and confirm the restored DB/media match.
  A tested restore on a staging directory/VPS is still recommended before relying
  on backups; the restore script is intentionally manual.
- `deploy/deploy.sh` uses `vsudo` when present and falls back to `sudo`;
  override with `SUDO_CMD` if your host needs something else. It refuses to run
  with a dirty working tree, rebuilds the frontend, runs the backend tests against
  that fresh build unless `SKIP_TESTS=1`, runs the Playwright UI gate unless
  `SKIP_UI_TESTS=1`, and on a failed health check
  rolls back the previous application commit and
  frontend build **only**. It does not revert database migrations/data or media,
  and it does not take a production backup. The failed commit also remains on
  `origin/main`, so push a revert or fix before running the script again;
  otherwise the next `git pull --ff-only` re-applies it. Take a fresh backup
  before risky schema/data changes and restore it if needed. If rollback also
  fails, the script prints the previous commit, preserved frontend backup path
  and `journalctl` command.
- `deploy.sh` does not install host provisioning files (systemd unit, cron jobs,
  logrotate config, `/usr/local/sbin/8image-{backup,monitor}`); sync those
  manually from `deploy/` and verify the installed monitor matches the repo.
  Otherwise alert-state fixes in the repo never reach production.
- The host-local `8image-monitor` cron cannot alert when the VPS or its network
  is down and email delivery shares the same host; configure an external
  synthetic monitor (for example UptimeRobot/Better Stack/Cloudflare
  Notifications) against `https://image.8thfloorhq.com/api/health` as a second
  layer.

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
- **"This image has expired" (410)** — images are only available for 14 days (Kie retention).
  Download anything you want to keep before then.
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
- Built-in landing sample source photos are from Unsplash and were enhanced with 8image; the
  README before/after media and the 12 Detail spotlight previews show real approved public-gallery
  entries (crops come from the public display previews; the full 8K is download-only), and the
  screenshots and workflow animation are captures of the live production site. The repository
  social preview card (`.github/social-preview.png`) is built from a snapshot of the landing hero
  pair, **"Street sedan, rebuilt"** (an approved public-gallery entry); its source snapshots live
  in `assets/github/`.
- Brand: [8thfloorhq.com](https://8thfloorhq.com).
