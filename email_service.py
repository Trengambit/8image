"""Transactional email delivery over SMTP (verification, password reset, receipts).

Email is optional: when SMTP_HOST / SMTP_FROM are not configured every send
returns False and the app keeps working (password reset links are simply not
delivered). Configure the SMTP_* variables in .env to turn it on.
"""

import logging
import smtplib
import ssl
from email.message import EmailMessage

import config

logger = logging.getLogger(__name__)


def _sender() -> str:
    return config.SMTP_FROM or config.SMTP_USERNAME or "no-reply@8image.app"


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
                config.SMTP_HOST, config.SMTP_PORT, timeout=15, context=context
            ) as smtp:
                if config.SMTP_USERNAME:
                    smtp.login(config.SMTP_USERNAME, config.SMTP_PASSWORD)
                smtp.send_message(message)
        else:
            with smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT, timeout=15) as smtp:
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


def _escape(value: str) -> str:
    return (
        str(value)
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def send_password_reset(to_email: str, reset_url: str, expires_minutes: int) -> bool:
    subject = "Reset your 8image password"
    text_body = (
        "We received a request to reset your 8image password.\n\n"
        f"Open this link to choose a new password (expires in {expires_minutes} minutes):\n"
        f"{reset_url}\n\n"
        "If you did not request this, you can ignore this email — your password has not changed.\n"
    )
    html_body = (
        "<p>We received a request to reset your 8image password.</p>"
        f'<p><a href="{_escape(reset_url)}" style="color:#f97316">Choose a new password</a> '
        f"(expires in {expires_minutes} minutes).</p>"
        f'<p style="color:#666;font-size:12px">Or paste this link into your browser:<br>{_escape(reset_url)}</p>'
        "<p>If you did not request this, you can ignore this email — your password has not changed.</p>"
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
    html_body = (
        "<p>Welcome to 8image!</p>"
        f"<p>{_escape(purpose)}.</p>"
        f'<p><a href="{_escape(verify_url)}" style="color:#f97316">Verify my email</a> '
        f"(expires in {expires_hours} hours).</p>"
        f'<p style="color:#666;font-size:12px">Or paste this link into your browser:<br>{_escape(verify_url)}</p>'
        "<p>If you did not create an 8image account, you can ignore this email.</p>"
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
    if tax_usd > 0:
        price_lines = (
            f"Subtotal: ${amount_usd:.2f} {cur}\n"
            f"Tax: ${tax_usd:.2f} {cur}\n"
            f"Total paid: ${total_usd:.2f} {cur}\n"
        )
        html_price_lines = (
            f"<p>Subtotal: ${amount_usd:.2f} {_escape(cur)}<br>"
            f"Tax: ${tax_usd:.2f} {_escape(cur)}<br>"
            f"<strong>Total paid: ${total_usd:.2f} {_escape(cur)}</strong></p>"
        )
    else:
        price_lines = f"Amount paid: ${amount_usd:.2f} {cur}\n"
        html_price_lines = f"<p>Amount paid: ${amount_usd:.2f} {_escape(cur)}</p>"
    text_body = (
        f"{greeting}\n\n"
        f"Thanks for your purchase. {tokens:,} tokens ({pack_label}) "
        "have been added to your 8image account.\n\n"
        f"{price_lines}\n"
        "1 token = 1 8K photo enhancement. Tokens never expire, and failed generations "
        "are refunded automatically.\n\n"
        f"Purchase reference: #{purchase_id}\n"
        "You can see your balance and purchase history under Add tokens.\n"
    )
    html_body = (
        f"<p>{_escape(greeting)}</p>"
        f"<p>Thanks for your purchase. <strong>{tokens:,} tokens</strong> "
        f"({_escape(pack_label)}) have been added to your 8image account.</p>"
        f"{html_price_lines}"
        "<p>1 token = 1 8K photo enhancement. Tokens never expire, and failed generations "
        "are refunded automatically.</p>"
        f'<p style="color:#666;font-size:12px">Purchase reference: #{purchase_id}</p>'
    )
    return send_email(to_email, subject, text_body, html_body)
