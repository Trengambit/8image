# Security policy

## Supported versions

Only the latest commit on `main` is supported. The hosted instance at
<https://image.8thfloorhq.com> runs `main`.

## Reporting a vulnerability

Please report security issues **privately**:

1. Preferred: email **support@8thfloorhq.com** with a clear subject such as
   "8image security report".
2. If this repository is public and GitHub private vulnerability reporting is
   enabled, you can also open a private
   [GitHub Security Advisory](https://github.com/Trengambit/8image/security/advisories/new).

Please do not open a public issue, and do not include live secrets or other
people's personal data in your report.

Helpful details: affected version/commit, steps to reproduce, impact, and any
proof-of-concept you can share safely. We aim to acknowledge reports within a
few days and will keep you updated on remediation. There is currently no
bug-bounty program.

## Scope

In scope:

- The application code in this repository.
- The hosted service at `https://image.8thfloorhq.com` (including
  authentication, CSRF, authorization/admin checks, payment and webhook
  handling, token accounting, file access, watermark enforcement, contact/report
  forms, and data exposure through the API).

Out of scope:

- Third-party services (Stripe, Cloudflare, Kie.ai, SMTP/email providers,
  OAuth providers) — report those to the respective provider.
- Denial of service, volumetric attacks, spam, or social engineering.
- Issues that require access to another user's account or a compromised
  browser/device.
- Findings from automated scanners without a demonstrated, practical impact.
- Missing "nice to have" headers or best-practice suggestions with no
  exploitable impact.

## Safe harbour

Good-faith research that respects the rules below is welcome:

- Only test against **your own** accounts and data. Do not access, modify or
  delete other users' data, and do not disrupt the service for others.
- Do not use real payment cards you are not authorized to use; Stripe test cards
  are fine where test mode is available.
- Do not run destructive or high-volume automated testing against the live
  service.
- Give us a reasonable chance to fix the issue before disclosing it publicly.

## Design notes

A few protections that are intentional and relevant to triage:

- Media and private API responses are owner/admin-scoped. Paid/admin
  full-resolution originals (EXIF/GPS stripped) and 8K results are stored
  temporarily under `DATA_DIR/media/temp` for 14 days, then deleted; free-trial
  results are not stored at full resolution by 8image (they stay with Kie.ai and
  are watermarked on demand). Approved public-gallery entries are intentionally
  public under the public-gallery terms and license. Full-resolution bytes are
  never stored in SQLite.
- Free-trial results are watermarked server-side with a tiled/repeated
  watermark; free-trial cropping, rotation and editing are disabled in the app,
  and paid/admin results are clean. Optional Branding (including a built-in
  infinity placeholder or an SVG logo sanitized server-side and rasterized for
  Pillow baking, with left/right `logo_side`) is stored per user and applied
  only from the normalized stored recipe. Paid tokens and quota are validated
  and charged server-side, and failed generations are
  refunded atomically.
- Admin access is a database role, protected by a blueprint-level and per-route
  guard, with optional TOTP 2FA. TOTP login and step-up (disable/regenerate
  recovery codes) reject replay and are rate-limited. Enabling 2FA and disabling
  an account revoke older sessions. Admin accounts cannot be claimed through
  registration or OAuth.
- Sign-up and free-trial generations can require Cloudflare Turnstile, and
  sign-ups are rate-limited per IP and protected against disposable email
  domains. Abuse signals do not by themselves block account creation; they may
  withhold free-trial credits or block free-trial generations. Paid tokens and
  paid generations are not subject to free-trial limits.
- Contact/report submissions and browser client-log posts are rate-limited and
  sanitized; public-gallery entries have a report action.
- Stripe webhooks are verified with the signing secret and processed
  idempotently; admin refund initiation is serialized to avoid double refunds.
- Security headers include HSTS on HTTPS responses, a Content Security Policy on
  HTML pages, and nosniff/frame-deny/referrer/permissions policies; private API
  responses are `Cache-Control: no-store`.
- Heavy media work is bounded in-process: edit/render outputs are capped at
  10,880 px/side and 67,108,864 total pixels. Signed-in renders, public-gallery
  bakes, HEIC conversion and public font-file downloads use rate and concurrency
  limits returning `429` + `Retry-After`. This is sized for the documented
  single-Waitress-process deployment, not a multi-instance/distributed limiter.
- Maintenance cleanup verifies media-storage health before deleting anything,
  never auto-deletes published public-gallery entries for missing files, gives
  non-published broken entries a 48 h grace, and uses one fixed 14-day retention
  clock (a differing `MEDIA_RETENTION_DAYS` is ignored with a warning).
  Schema migrations/backfills/seeding run in one transaction and failed legacy
  repairs are retried instead of being marked complete.
- Production fails closed on a missing, placeholder or short `SECRET_KEY`, and
  while the seeded admin still uses a known placeholder `ADMIN_PASSWORD` (there
  is no password-complexity check, so choose a strong unique password); tests
  run against an isolated temporary `DATA_DIR` and cannot be pointed at
  production data by `.env`.

## Operational requirements

These are deployment-side requirements for self-hosted instances and are not
vulnerabilities in the application code:

- Serve 8image over HTTPS only, set `PUBLIC_BASE_URL` to the public HTTPS
  origin, and keep the origin loopback-only behind a trusted reverse proxy or
  Cloudflare Tunnel.
- Set `TRUST_PROXY=1` only behind one trusted proxy that overwrites forwarding
  headers. `TRUST_CLOUDFLARE_IP` defaults to true whenever `TRUST_PROXY=1` and
  trusts `CF-Connecting-IP` for client-IP extraction and rate limits; that is
  appropriate only when the origin is reachable exclusively through Cloudflare.
  Behind Nginx/Caddy (or any non-Cloudflare proxy) set `TRUST_CLOUDFLARE_IP=0`
  or strip client-supplied `CF-Connecting-IP` at the proxy.
- Use a long random `SECRET_KEY` and a strong, unique admin password; enable
  TOTP 2FA on the admin account. Keep `.env` and backups (`0640`/`0600`,
  root-only backup directory) out of the web root and out of git.
- Run the documented daily backup job, keep an offsite copy, and test restoration
  (including removing stale SQLite `-wal`/`-shm` files when restoring a backup).
- Run the backend test suite and Playwright UI gate in deployment (both are
  default gates in `deploy/deploy.sh`; the same matrix runs in GitHub Actions CI)
  and keep an external synthetic monitor in addition to the host-local monitor.
