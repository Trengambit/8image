"""Transactional email delivery over SMTP (verification, password reset, receipts).

Email is optional: when SMTP_HOST / SMTP_FROM are not configured every send
returns False and the app keeps working (password reset links are simply not
delivered). Configure the SMTP_* variables in .env to turn it on.

All messages use a reusable, table-based HTML template (black/orange, logo,
orange CTA and footer) with a plain-text fallback, and are sent as
``8image <address>``.
"""

import logging
import smtplib
import ssl
import threading
from email.message import EmailMessage
from email.utils import formataddr, parseaddr

import config

logger = logging.getLogger(__name__)

# Socket timeout for every SMTP connection attempt. Kept short so a slow or
# unreachable mail server cannot hold an HTTP request or Stripe webhook open
# for long.
SMTP_TIMEOUT_SECONDS = 10

# Absolute public URL used for the email logo, links and footer.
def _base_url() -> str:
    return config.public_base_url().rstrip("/")


def _sender() -> str:
    raw = config.SMTP_FROM or config.SMTP_USERNAME or "no-reply@8image.app"
    name, address = parseaddr(raw)
    if not address:
        address = raw
    return formataddr((name or "8image", address))


def send_email(to_email: str, subject: str, text_body: str, html_body: str | None = None) -> bool:
    if not config.EMAIL_ENABLED or not to_email:
        logger.info("Email not sent (SMTP not configured or missing recipient): %s", subject)
        return False
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = _sender()
    message["To"] = to_email
    message.set_content(text_body)
    if html_body:
        message.add_alternative(html_body, subtype="html")

    try:
        if config.SMTP_SSL:
            context = ssl.create_default_context()
            with smtplib.SMTP_SSL(
                config.SMTP_HOST,
                config.SMTP_PORT,
                timeout=SMTP_TIMEOUT_SECONDS,
                context=context,
            ) as smtp:
                if config.SMTP_USERNAME:
                    smtp.login(config.SMTP_USERNAME, config.SMTP_PASSWORD)
                smtp.send_message(message)
        else:
            with smtplib.SMTP(
                config.SMTP_HOST, config.SMTP_PORT, timeout=SMTP_TIMEOUT_SECONDS
            ) as smtp:
                smtp.ehlo()
                if config.SMTP_STARTTLS:
                    smtp.starttls(context=ssl.create_default_context())
                    smtp.ehlo()
                if config.SMTP_USERNAME:
                    smtp.login(config.SMTP_USERNAME, config.SMTP_PASSWORD)
                smtp.send_message(message)
    except (smtplib.SMTPException, OSError):
        logger.exception("Could not send email %r to %s", subject, to_email)
        return False
    logger.info("Email sent: subject=%r", subject)
    return True


def send_async(fn, *args, **kwargs):
    """Run one email-sending callable on a daemon thread.

    Used by background workers so a slow or failing SMTP server never blocks
    polling, webhooks or HTTP responses. Exceptions are always logged. Returns
    the started thread (useful for tests that want to join it).
    """
    name = getattr(fn, "__name__", "email-task")

    def _runner():
        try:
            result = fn(*args, **kwargs)
            if result is False:
                logger.warning("Async email task %s returned False", name)
        except Exception:
            logger.exception("Async email task %s failed", name)

    thread = threading.Thread(target=_runner, name="8image-email", daemon=True)
    thread.start()
    return thread


def _escape(value: str) -> str:
    return (
        str(value)
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def branded_html(
    *,
    preheader: str,
    heading: str,
    paragraphs: list[str],
    cta_label: str | None = None,
    cta_url: str | None = None,
    details_html: str = "",
    footer_note: str = "",
) -> str:
    """Reusable table-based transactional email: black/orange, logo, CTA, footer.

    Paragraph strings are trusted HTML produced by this module; callers escape
    any user-supplied values first.
    """
    base = _escape(_base_url())
    logo_url = f"{base}/logo-email.png"
    orange = "#f97316"
    bg = "#050505"
    card = "#0b0b0c"
    border = "#262626"
    muted = "#a1a1aa"
    body_html = "".join(
        f'<p style="margin:0 0 16px 0;font-size:15px;line-height:24px;color:#e4e4e7;">{p}</p>'
        for p in paragraphs
    )
    cta_html = ""
    if cta_label and cta_url:
        safe_url = _escape(cta_url)
        cta_html = (
            '<table role="presentation" cellpadding="0" cellspacing="0" border="0" '
            'style="margin:26px 0 22px 0;">'
            "<tr><td style=\"border-radius:12px;background-color:{orange};\">"
            f'<a href="{safe_url}" target="_blank" '
            'style="display:inline-block;padding:14px 26px;font-family:\'Space Grotesk\',Arial,sans-serif;'
            f'font-size:15px;font-weight:700;line-height:20px;color:#050505;text-decoration:none;border-radius:12px;">'
            f"{_escape(cta_label)}</a></td></tr></table>"
        ).replace("{orange}", orange)
        fallback = (
            '<p style="margin:0 0 18px 0;font-size:12px;line-height:19px;color:#71717a;">'
            "Button not working? Paste this link into your browser:<br />"
            f'<a href="{safe_url}" target="_blank" style="color:{orange};word-break:break-all;text-decoration:underline;">'
            f"{safe_url}</a></p>"
        ).replace("{orange}", orange)
    else:
        fallback = ""
    footer_note_html = (
        f'<p style="margin:0 0 12px 0;font-size:13px;line-height:20px;color:{muted};">{footer_note}</p>'
        if footer_note
        else ""
    )
    return f"""<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="dark" />
    <meta name="supported-color-schemes" content="dark" />
    <title>{_escape(heading)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:{bg};-webkit-text-size-adjust:100%;">
    <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;color:{bg};">{_escape(preheader)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:{bg};padding:28px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background-color:{card};border:1px solid {border};border-radius:18px;overflow:hidden;">
            <tr>
              <td style="padding:24px 28px 0 28px;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td style="vertical-align:middle;padding-right:10px;">
                      <a href="{base}/" target="_blank" style="text-decoration:none;">
                        <img src="{logo_url}" width="40" height="40" alt="8image" style="display:block;border:0;outline:none;text-decoration:none;width:40px;height:40px;" />
                      </a>
                    </td>
                    <td style="vertical-align:middle;font-family:'Space Grotesk',Arial,sans-serif;font-size:20px;font-weight:700;letter-spacing:-0.02em;color:#ffffff;">
                      <a href="{base}/" target="_blank" style="text-decoration:none;color:#ffffff;">8<span style="color:{orange};">image</span></a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:22px 28px 6px 28px;font-family:'Space Grotesk',Arial,sans-serif;">
                <h1 style="margin:0 0 14px 0;font-size:24px;line-height:31px;font-weight:700;letter-spacing:-0.02em;color:#ffffff;">{_escape(heading)}</h1>
                <div style="font-family:Inter,Arial,sans-serif;">
                  {body_html}
                  {details_html}
                  {cta_html}
                  {fallback}
                </div>
              </td>
            </tr>
            <tr>
              <td style="padding:0 28px 26px 28px;font-family:Inter,Arial,sans-serif;">
                {footer_note_html}
                <div style="border-top:1px solid {border};padding-top:16px;font-size:11px;line-height:18px;color:#71717a;">
                  <a href="{base}/terms" target="_blank" style="color:#a1a1aa;text-decoration:underline;">Terms</a>
                  &nbsp;·&nbsp;
                  <a href="{base}/privacy" target="_blank" style="color:#a1a1aa;text-decoration:underline;">Privacy</a>
                  &nbsp;·&nbsp;
                  <a href="{base}/contact" target="_blank" style="color:#a1a1aa;text-decoration:underline;">Support</a>
                  <br />
                  8image by 8thfloorhq · Turn phone photos into DSLR-quality 8K PNGs.
                </div>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>"""


def _details_table(rows: list[tuple[str, str]], *, total_label: str | None = None) -> str:
    """Small dark details box used by receipts."""
    html_rows = []
    for label, value in rows:
        strong = total_label is not None and label == total_label
        html_rows.append(
            "<tr>"
            f'<td style="padding:4px 0;font-size:13px;color:#a1a1aa;">{_escape(label)}</td>'
            f'<td align="right" style="padding:4px 0;font-size:13px;color:{"#ffffff" if strong else "#e4e4e7"};font-weight:{"700" if strong else "500"};">{_escape(value)}</td>'
            "</tr>"
        )
    return (
        f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
        f'style="margin:4px 0 18px 0;padding:14px 16px;background-color:#050505;border:1px solid {("#262626")};border-radius:12px;">'
        f'<tr><td style="padding:14px 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">{"".join(html_rows)}</table></td></tr>'
        "</table>"
    )


def send_password_reset(to_email: str, reset_url: str, expires_minutes: int) -> bool:
    subject = "Reset your 8image password"
    text_body = (
        "We received a request to reset your 8image password.\n\n"
        f"Open this link to choose a new password (expires in {expires_minutes} minutes):\n"
        f"{reset_url}\n\n"
        "Your new password must be at least 8 characters and include a lowercase letter, "
        "an uppercase letter, a number and a symbol.\n\n"
        "If you did not request this, you can ignore this email — your password has not changed.\n"
    )
    html_body = branded_html(
        preheader=f"Choose a new 8image password — link expires in {expires_minutes} minutes.",
        heading="Reset your password",
        paragraphs=[
            "We received a request to reset your <strong>8image</strong> password.",
            f"This link expires in {int(expires_minutes)} minutes and can be used once.",
        ],
        cta_label="Choose a new password",
        cta_url=reset_url,
        footer_note="If you did not request this, you can safely ignore this email — your password has not changed.",
    )
    return send_email(to_email, subject, text_body, html_body)


def send_verification_email(
    to_email: str, verify_url: str, expires_hours: int, *, include_trial: bool = True
) -> bool:
    subject = "Verify your 8image email address"
    purpose = (
        "Please confirm your email address so we can unlock your free trial enhancements "
        "and keep your account secure"
        if include_trial
        else "Please confirm your email address so we can keep your account secure"
    )
    text_body = (
        "Welcome to 8image!\n\n"
        f"{purpose} (link expires in {expires_hours} hours):\n"
        f"{verify_url}\n\n"
        "If you did not create an 8image account, you can ignore this email.\n"
    )
    html_body = branded_html(
        preheader="Verify your email to finish setting up 8image.",
        heading="Verify your email",
        paragraphs=[
            "Welcome to <strong>8image</strong>!",
            f"{_escape(purpose)}. This link expires in {int(expires_hours)} hours.",
        ],
        cta_label="Verify my email",
        cta_url=verify_url,
        footer_note="If you did not create an 8image account, you can ignore this email.",
    )
    return send_email(to_email, subject, text_body, html_body)


def send_purchase_receipt(
    to_email: str,
    name: str,
    tokens: int,
    amount_usd: float,
    pack_label: str,
    purchase_id: int,
    *,
    tax_usd: float = 0.0,
    currency: str = "USD",
) -> bool:
    subject = f"Your 8image top-up — {tokens:,} tokens added"
    greeting = f"Hi {name}," if name else "Hi,"
    cur = (currency or "USD").upper()
    tax_usd = max(0.0, float(tax_usd or 0.0))
    total_usd = amount_usd + tax_usd
    rows = [
        ("Pack", pack_label),
        ("Tokens added", f"{tokens:,}"),
        ("Subtotal", f"${amount_usd:.2f} {cur}"),
    ]
    if tax_usd > 0:
        rows.append(("Tax", f"${tax_usd:.2f} {cur}"))
    rows.append(("Total paid", f"${total_usd:.2f} {cur}"))
    rows.append(("Purchase reference", f"#{purchase_id}"))
    if tax_usd > 0:
        price_lines = (
            f"Subtotal: ${amount_usd:.2f} {cur}\n"
            f"Tax: ${tax_usd:.2f} {cur}\n"
            f"Total paid: ${total_usd:.2f} {cur}\n"
        )
    else:
        price_lines = f"Amount paid: ${amount_usd:.2f} {cur}\n"
    text_body = (
        f"{greeting}\n\n"
        f"Thanks for your purchase. {tokens:,} tokens ({pack_label}) "
        "have been added to your 8image account.\n\n"
        f"{price_lines}\n"
        "1 token = 1 8K photo enhancement. Tokens never expire, and failed generations "
        "are refunded automatically.\n\n"
        f"Purchase reference: #{purchase_id}\n"
        f"See your balance and purchase history: {_base_url()}/account?tab=tokens\n"
    )
    details = _details_table(rows, total_label="Total paid")
    html_body = branded_html(
        preheader=f"{tokens:,} tokens added to your 8image account.",
        heading="Payment received — tokens added",
        paragraphs=[
            _escape(greeting),
            f"Thanks for your purchase. <strong>{tokens:,} tokens</strong> ({_escape(pack_label)}) "
            "have been added to your 8image account.",
        ],
        details_html=details,
        cta_label="View your balance",
        cta_url=f"{_base_url()}/account?tab=tokens",
        footer_note=(
            "1 token = 1 8K photo enhancement. Tokens never expire, and failed "
            "generations are refunded automatically."
        ),
    )
    return send_email(to_email, subject, text_body, html_body)


def send_generation_ready_email(
    to_email: str,
    name: str = "",
    generation_id: str = "",
    *,
    mode: str = "",
    watermarked: bool = False,
    retention_days: int | None = None,
) -> bool:
    """Notify a user that their enhanced image is ready to download."""
    retention = int(
        retention_days
        if retention_days is not None
        else config.HISTORY_RETENTION_DAYS
    )
    retention = max(1, retention)
    history_url = f"{_base_url()}/history"
    greeting = f"Hi {name}," if name else "Hi,"
    ref = str(generation_id or "")[:8]
    trial_line = (
        "This is a free-trial image and includes the 8image watermark."
        if watermarked
        else ""
    )
    subject = f"Your 8K image is ready — download within {retention} days"
    text_lines = [
        greeting,
        "",
        "Your 8K enhancement is ready.",
    ]
    if trial_line:
        text_lines.append(trial_line)
    text_lines.extend(
        [
            "",
            "Open your History to view, crop and download it:",
            history_url,
            "",
            f"Full-resolution files are kept for {retention} days and then permanently "
            "deleted, so download the PNG you want to keep before then.",
            "",
        ]
    )
    if ref:
        text_lines.append(f"Generation reference: #{ref}")
    html_paragraphs = [
        _escape(greeting),
        "Your 8K enhancement is ready.",
        (
            "Open your <strong>History</strong> to view, crop and download it. "
            f"Full-resolution files are kept for <strong>{retention} days</strong> "
            "and then permanently deleted, so download anything you want to keep "
            "before then."
        ),
    ]
    if trial_line:
        html_paragraphs.append(_escape(trial_line))
    if ref:
        html_paragraphs.append(
            f'<span style="font-size:12px;color:#a1a1aa;">Generation reference: '
            f"#{_escape(ref)}</span>"
        )
    html_body = branded_html(
        preheader=f"Your 8K image is ready — download it within {retention} days.",
        heading="Your 8K image is ready",
        paragraphs=html_paragraphs,
        cta_label="Open History",
        cta_url=history_url,
        footer_note=f"Images are automatically deleted after {retention} days.",
    )
    return send_email(to_email, subject, "\n".join(text_lines), html_body)


def send_expiry_reminder_email(
    to_email: str,
    name: str = "",
    generation_id: str = "",
    *,
    hours_left: int = 48,
    retention_days: int | None = None,
) -> bool:
    """Warn a user shortly before a paid/admin full-resolution file expires."""
    retention = int(
        retention_days
        if retention_days is not None
        else config.HISTORY_RETENTION_DAYS
    )
    retention = max(1, retention)
    hours = max(1, int(hours_left or 1))
    hour_label = "hour" if hours == 1 else "hours"
    history_url = f"{_base_url()}/history"
    greeting = f"Hi {name}," if name else "Hi,"
    ref = str(generation_id or "")[:8]
    subject = f"Your 8K image expires in {hours} {hour_label} — download it now"
    text_lines = [
        greeting,
        "",
        f"Your 8K enhancement will expire in about {hours} {hour_label} "
        f"(retention is {retention} days).",
        "",
        "Download the full-resolution PNG you want to keep from your History:",
        history_url,
        "",
        "After it expires, 8image deletes its copy and it can no longer be downloaded.",
        "",
    ]
    if ref:
        text_lines.append(f"Generation reference: #{ref}")
    html_paragraphs = [
        _escape(greeting),
        f"Your 8K enhancement will expire in about <strong>{hours} {hour_label}</strong> "
        f"(retention is {retention} days).",
        "Open your <strong>History</strong> to download the full-resolution PNG you "
        "want to keep. After it expires, 8image deletes its copy and it can no "
        "longer be downloaded.",
    ]
    if ref:
        html_paragraphs.append(
            f'<span style="font-size:12px;color:#a1a1aa;">Generation reference: '
            f"#{_escape(ref)}</span>"
        )
    html_body = branded_html(
        preheader=f"Your 8K image expires in about {hours} {hour_label}.",
        heading="Your 8K image expires soon",
        paragraphs=html_paragraphs,
        cta_label="Download before it expires",
        cta_url=history_url,
        footer_note=f"Images are automatically deleted after {retention} days.",
    )
    return send_email(to_email, subject, "\n".join(text_lines), html_body)
