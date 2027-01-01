# Security policy

## Supported versions

Only the latest commit on `main` is supported. For a report about the
[hosted service](https://image.8thfloorhq.com), include the affected URL and
approximate time if you do not know the deployed revision.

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

- Private generation files are limited to the owner and admins. Paid and
  admin originals with EXIF/GPS stripped and 8K results live under `MEDIA_DIR/temp`
  for 14 days. The worker removes free-trial uploads after submission to Kie.
  Free-trial results stay with the provider and are watermarked on demand.
  SQLite stores preview thumbnails and edit settings. Full-resolution photos
  live outside the database.
- Approved Community posts intentionally expose the original, enhanced 8K and
  unbranded final edit. They remain public after the owner deletes their account.
  The optional post-download use notes are visible only to the photographer.
  Deleting the post or the photographer’s account removes those notes.
  An admin’s separate **Edited copy** stays private.
- Free-trial results are watermarked server-side with a tiled/repeated
  watermark; free-trial cropping, rotation and editing are disabled in the app,
  and paid/admin results are clean. Optional Branding (including a built-in
  infinity placeholder or an SVG logo sanitized server-side and rasterized for
  Pillow baking, with left/right `logo_side`) is stored per user and applied
  from the saved recipe and current profile logo. The owner’s `/render` endpoint
  requires a confirmed edit. A request can select the output format but cannot
  override the saved geometry or branding. Failed generations refund the reserved
  quota atomically.
- Admin access is a database role, protected by a blueprint-level and per-route
  guard, with optional TOTP 2FA. TOTP login and step-up (disable/regenerate
  recovery codes) reject replay and are rate-limited. Enabling 2FA and disabling
  an account revoke older sessions. Admin accounts cannot be claimed through
  registration or OAuth.
- Email sign-up and free generations can require Cloudflare Turnstile.
  Registration enforces a request rate limit and rejects disposable email
  addresses. Separate device and network limits govern trial credits. Accounts
  over those limits can still register, buy tokens and spend them.
- Contact/report submissions and browser client-log posts are rate-limited and
  sanitized. Community posts have a separate report action.
- Stripe webhooks are verified with the signing secret and processed
  idempotently; admin refund initiation is serialized to avoid double refunds.
- Security headers include HSTS on HTTPS responses, a Content Security Policy on
  HTML pages and nosniff, frame, referrer and permissions policies. Private
  API responses default to `Cache-Control: no-store`. Authorized private image
  and thumbnail responses can use a browser-only cache.
- [Media limits](README.md#server-side-resource-limits--throttling) apply to the
  actual crop on the enhanced master. The defaults are 10,880 px per side and
  67,108,864 pixels in total. Legacy resolution hints cannot lower the measured
  render cost. Signed-in renders, legacy public bakes, HEIC conversion and font-file
  downloads have rate and concurrency limits with `429` and `Retry-After`.
  These limits apply within one process.
- Maintenance cleanup verifies media-storage health before deleting anything,
  never auto-deletes published Community posts for missing files, gives
  non-published broken entries a 48 h grace, and uses one fixed 14-day retention
  clock (a differing `MEDIA_RETENTION_DAYS` is ignored with a warning).
  Schema migrations/backfills/seeding run in one transaction and failed legacy
  repairs are retried instead of being marked complete.
- Production fails closed on a missing, placeholder or short `SECRET_KEY`, and
  while the seeded admin still uses a known placeholder `ADMIN_PASSWORD` (there
  is no password-complexity check, so choose a strong unique password).
  [Test isolation](CONTRIBUTING.md#tests) also requires separate media, font cache
  and log paths if any of these are overridden outside `DATA_DIR`.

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
- [Back up and restore](README.md#back-up-and-restore) the database, media and
  configuration together. Keep an offsite copy and rehearse a restore on an
  isolated host, keeping stale SQLite `-wal` and `-shm` files out of the restore.
- Keep the backend and browser checks enabled in [deployment](deploy/deploy.sh).
  [GitHub Actions](.github/workflows/ci.yml) runs the same suites. Configure
  external uptime monitoring alongside the host-local monitor.
