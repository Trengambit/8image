# Security policy

## Supported versions

Only the latest commit on `main` is supported. The hosted instance at
<https://image.8thfloorhq.com> runs `main`.

## Reporting a vulnerability

Please report security issues **privately**:

1. Preferred: open a private
   [GitHub Security Advisory](https://github.com/Trengambit/8image/security/advisories/new)
   on this repository.
2. Or email **support@8thfloorhq.com** with a clear subject such as
   "8image security report".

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
  handling, token accounting, file access, watermark enforcement, and data
  exposure through the API).

Out of scope:

- Third-party services (Stripe, Cloudflare, Kie.ai, Resend, OAuth providers) —
  report those to the respective provider.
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

- Media and private API responses are owner/admin-scoped; full-resolution
  results are never stored by 8image and are fetched from Kie.ai with
  short-lived owner-scoped URLs.
- Free-trial results are watermarked server-side; paid tokens and quota are
  validated and charged server-side.
- Admin access is a database role, protected by a per-route guard and optional
  TOTP 2FA. Admin accounts cannot be claimed through registration or OAuth.
- Sign-up and free-trial generations can require Cloudflare Turnstile, and
  sign-ups are rate-limited per IP and protected against disposable email
  domains.
- Stripe webhooks are verified with the signing secret and processed
  idempotently.
