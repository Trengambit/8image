/**
 * Public legal pages for 8image.
 *
 * LEGAL REVIEW REQUIRED BEFORE PAID LAUNCH: the operator must replace the
 * "registered business address / company registration details available on
 * request" placeholder with the finalized legal entity name, registered
 * address, company registration number and governing-law jurisdiction, and
 * have qualified counsel review these Terms, Privacy Policy, Refund Policy and
 * Acceptable Use Policy. Keep this text in sync with the actual product
 * behavior and processor list whenever the service changes.
 */
import { ArrowLeft, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Footer, PublicHeader } from "@/components/Shell";
import { cn } from "@/lib/utils";

const SUPPORT_EMAIL = "support@8thfloorhq.com";
const OPERATOR = "8thfloorhq";
const OPERATOR_DETAILS =
  "8image is operated by " +
  OPERATOR +
  ". Registered business address and company registration details are available on request via our Contact page and will be published here once finalized.";
const UPDATED = "December 31, 2026";

const DOCS = {
  "/terms": {
    key: "terms",
    title: "Terms of Service",
    intro:
      "These Terms govern your use of 8image, an AI photo-enhancement service operated by " +
      OPERATOR +
      ". By creating an account or using 8image, you agree to these Terms. If you do not agree, do not use the service.",
    sections: [
      {
        heading: "1. The service and operator",
        paragraphs: [
          "8image lets you upload a photo and have it enhanced to an 8K PNG using third-party AI models (currently Google Nano Banana 3 via Kie.ai). You need an account to generate images. You must be at least 18 years old (or the age of majority where you live) to use 8image.",
          OPERATOR_DETAILS,
          "We may add, change or remove features, models or limits at any time. We aim to keep the service available but do not guarantee uninterrupted or error-free operation.",
        ],
      },
      {
        heading: "2. Accounts and security",
        paragraphs: [
          "You are responsible for keeping your login credentials secure and for all activity under your account. Use a unique password. Tell us promptly at " +
            SUPPORT_EMAIL +
            " if you believe your account has been compromised.",
          "Disabling or suspending an account ends its active sessions, and you must not create new accounts to evade a suspension. We may disable, suspend or terminate an account that we reasonably believe is being abused, is involved in fraud or chargebacks, violates these Terms or our Acceptable Use Policy, or where required by law. Tokens on a suspended account may be forfeited where the suspension is due to serious abuse, as permitted by law.",
        ],
      },
      {
        heading: "3. Tokens, free trials and payment",
        paragraphs: [
          "Each successful enhanced image costs one token. New accounts may be eligible for up to two free trial enhancements, subject to email verification when email is configured and to per-account, device and network limits. Free trials are not guaranteed: limits may mean an account receives fewer free-trial credits (including zero). Free trial results always include a tiled/repeated image.8thfloorhq.com watermark, cannot be cropped or rotated in the app, and may not be removed. Free-trial credits belong to the account and can be used from any browser or device within those limits. We allow a limited number of free-trial images per account, device and network and may apply limits based on device or network signals. Paid tokens, paid generations and paid accounts are not subject to free-trial limits. If you believe a free-trial limit was applied to you by mistake, contact support.",
          "Tokens are sold in prepaid packs (currently $1 / 2 tokens, $5 / 15 tokens, $10 / 40 tokens, $20 / 90 tokens, $50 / 250 tokens, and $200 / 1,200 tokens). Prices are in US dollars and may change for future purchases. Purchased tokens never expire, have no cash value, are non-transferable, and are not redeemable for cash except where required by law.",
          "If a generation fails or times out, your token (or free trial credit) is restored automatically. If you are charged twice or charged for a purchase you did not complete, contact us and we will correct it.",
          "Payments are processed by Stripe. By making a purchase you also agree to Stripe's applicable terms. Applicable sales tax or VAT may be calculated and added at checkout. Refunds approved by us are issued through Stripe to the original payment method; unused tokens may be removed when a purchase is refunded. Chargebacks and refund requests are handled under our Refund Policy.",
          "Separate from paid tokens, approved Community submissions earn Community credit in quarter steps (shown as 0.25, 0.50 and 0.75). When a fourth submission is approved, the quarter balance resets and 1 token is added to your account. Community credit is awarded only when an admin approves a submission, has no cash value, is not transferable, and is not part of any purchased token pack.",
        ],
      },
      {
        heading: "4. Your content and AI output",
        paragraphs: [
          "You keep ownership of the photos you upload. You give us a limited license to store, transmit and process your uploads solely to provide the enhancement, including sending them to Kie.ai and the underlying AI model provider for processing.",
          "AI-generated output may be inaccurate, unexpected or similar to output generated for others. You are responsible for how you use your results and for having the rights needed to upload the source image. Do not present AI-enhanced images as unedited documentary evidence, or use them to mislead, defame or impersonate anyone. You are responsible for any AI-content disclosure required by law where you publish or use a result.",
        ],
      },
      {
        heading: "5. Image storage, retention and account deletion",
        paragraphs: [
          "Free trial results are processed and hosted by Kie.ai for up to 14 days, and 8image does not store free-trial images at full resolution. We keep a small compressed preview thumbnail (at most 1,280 pixels on the long edge) plus generation metadata. Free-trial results carry a tiled/repeated watermark and cannot be cropped or rotated in the app. If email is configured, we may send a lifecycle email when the image is ready.",
          "Paid and admin generations keep the full-resolution original (with EXIF/GPS metadata stripped and orientation applied) and the generated 8K PNG on 8image's servers for 14 days from completion, whether or not you submit the result to the Community. We use these temporary files to provide My photos, downloads and optional Community submission. Failed generations are deleted immediately. After 14 days, temporary full-resolution files are deleted automatically and cannot be downloaded from My photos. If email is configured, we may send lifecycle emails such as an 8K-ready notice and an expiry reminder.",
          "If you submit an eligible result to the Community and an admin approves it, permanent copies are kept and published as described in section 6. Deleting your account deletes your account data, temporary full-resolution files, preview thumbnails, saved edits, any pending Community submissions and the use notes your Community posts received; approved Community posts remain public. We retain anonymized purchase and token-ledger records without direct account identifiers for legal, accounting, tax, chargeback and refund-reconciliation purposes, and limited anti-abuse records as described in the Privacy Policy. Preview thumbnails, saved edits (crop/rotation settings and output dimensions), generation metadata and your token/purchase ledger are stored as needed to operate the service.",
        ],
      },
      {
        heading: "6. Community and content license",
        paragraphs: [
          "The 8image Community at /showcase (also called the 'public gallery'; the names refer to the same feature and content) is public. When you submit a photo to the Community, you must tick the explicit consent checkbox and you must own the photo or have all rights and consents needed to share and license it (including any people, private property, trademarks or other content shown in it). Admin submissions are covered by the same terms. We may decline, remove, or edit the display name or caption of a Community post, and anyone can report a post using the public Report action.",
            "If your submission is approved, you agree that the original photo, the raw enhanced 8K result and the final edit (without branding) become public and that you grant 8image and everyone who accesses the Community a perpetual, worldwide, irrevocable, royalty-free, sublicensable license to view, download, store, reproduce, share, modify, display and use the full-resolution original, the raw enhanced 8K result and the final edit for any purpose, including commercial purposes, with no attribution and without paying you. Anyone can download all three full-resolution files without an account, and those copies remain usable permanently even if you later delete your account or the post is removed.",
          "Only submit photos you are comfortable making public in this way. You can ask support to remove an approved post from future listing; if we agree, we will stop distributing it from the Community, but removal cannot recall or undo copies that other people have already downloaded. Admin approval is discretionary and a rejected or pending submission earns no Community credit.",
          "Once your post is published, the Community page may show how many times its files have been downloaded and may let visitors who download a file optionally send you a note about how they are using it (a use type and an optional note of up to 240 characters). Use notes are voluntary and require no account or email address; they do not change the license above or limit anyone's rights to use the photo, and they are shown to you in your Community receipts. We delete use notes when the post is deleted or when you delete your account, even if the post remains public.",
        ],
      },
      {
        heading: "7. Acceptable use",
        paragraphs: [
          "Your use of 8image must comply with the Acceptable Use Policy. In particular, you may not upload unlawful content, content that sexualises minors, non-consensual intimate imagery, or content that infringes someone else's rights, and you may not bypass rate limits, quotas, watermarks, CAPTCHA checks, authentication, CSRF protections or admin access.",
        ],
      },
      {
        heading: "8. Third-party services",
        paragraphs: [
          "8image relies on third parties including Kie.ai (AI processing and temporary media hosting), Stripe (payments), Cloudflare (hosting, content delivery, security and Turnstile when enabled), email delivery providers when configured, optional moderation providers such as OpenAI when configured, and social login providers (Google, GitHub, X and TikTok, plus Facebook and Instagram when enabled). Their services are subject to their own terms and privacy policies. We are not responsible for third-party outages or their independent acts and omissions.",
        ],
      },
      {
        heading: "9. Disclaimers and liability",
        paragraphs: [
          'The service is provided "as is" and "as available" to the maximum extent permitted by law. We disclaim implied warranties, including fitness for a particular purpose and non-infringement.',
          "To the maximum extent permitted by law, 8image and " +
            OPERATOR +
            " are not liable for indirect, incidental, special, consequential or punitive damages, or for lost profits, revenue, data or goodwill. Our total liability for any claim relating to the service is limited to the amount you paid us for tokens in the 3 months before the claim arose.",
        ],
      },
      {
        heading: "10. Governing law and disputes",
        paragraphs: [
          "These Terms and any dispute or claim arising out of or in connection with them or the service are governed by the laws of the jurisdiction in which " +
            OPERATOR +
            " has its principal place of business, without regard to conflict-of-law principles. If you are a consumer, this choice does not deprive you of mandatory consumer protections under the laws of the country or state where you live, and you may bring claims in a competent court there where required by law.",
          "Before starting formal proceedings, please contact " +
            SUPPORT_EMAIL +
            " so we can try to resolve the issue informally. If any provision of these Terms is found unenforceable, the remaining provisions remain in full force.",
        ],
      },
      {
        heading: "11. Termination, changes and contact",
        paragraphs: [
          "You may stop using 8image at any time. You can download a copy of your account data and delete your account yourself from the Account page, or contact us for help. Deleting your account removes your account data, temporary full-resolution files, preview thumbnails, saved edits, pending Community submissions and the use notes your Community posts received, while approved Community posts remain public under the perpetual license in section 6 and anonymized purchase/token-ledger and limited anti-abuse records are retained as described in the Privacy Policy. We may suspend or terminate access for breach of these Terms. We may update these Terms; the updated version will be posted on this page with a new date. Material changes will be notified by email or in the app where practicable. Continued use after the effective date means you accept the updated Terms.",
          "Questions about these Terms? Contact " +
            SUPPORT_EMAIL +
            " or use our Contact page. Registered business address and company registration details are available on request and will be published here once finalized.",
        ],
      },
    ],
  },
  "/privacy": {
    key: "privacy",
    title: "Privacy Policy",
    intro:
      "This Privacy Policy explains what 8image (operated by " +
      OPERATOR +
      ") collects, how we use and share it, and the choices you have. 8image is operated by " +
      OPERATOR +
      ". Registered business address and company registration details are available on request via our Contact page and will be published here once finalized. For privacy requests or questions, contact " +
      SUPPORT_EMAIL +
      ".",
    sections: [
      {
        heading: "Images, AI processing and the Community",
        paragraphs: [
          "Your uploaded photo and the generated 8K result pass through Kie.ai, our AI processing provider, which stores generated media for up to 14 days (and related task logs for up to 2 months). Free trial generations are not stored at full resolution by 8image; they are watermarked with a tiled/repeated image.8thfloorhq.com watermark, cannot be cropped or rotated in the app, and we keep only a small preview thumbnail and metadata. If email is configured, we may send an 8K-ready lifecycle email for a completed generation.",
          "Paid and admin generations are stored at full resolution on 8image's servers for 14 days from completion, whether or not you submit them to the 8image Community (also called the 'public gallery'; the names refer to the same feature and content): the uploaded original with EXIF/GPS metadata stripped and orientation applied, plus the raw generated 8K PNG. We use these temporary files to serve your My photos page and downloads and to let you optionally submit the result to the Community. They are deleted automatically after 14 days, immediately when a generation fails, and immediately when you delete your account. We also store a small compressed preview thumbnail (at most 1,280 pixels on the long edge), crop/rotation edit recipes, generation metadata and the Kie task ID. If email is configured, we may send lifecycle emails about your generations, such as a notice that your 8K image is ready and an expiry reminder.",
            "If you submit an eligible result to the Community and an admin approves it, we copy the original, the generated 8K image and the final edit (plus smaller WebP display and thumbnail versions) into permanent Community storage and publish them. Approved Community posts are public: anyone can view, download all three full-resolution files, share, modify and use them for any purpose including commercially, with no attribution, permanently. Approved posts and the optional display name and caption you supplied remain public even if you later delete your account; we detach the post from your account identifier on deletion. Pending Community submissions and their files are deleted when you delete your account or if an admin rejects them, and use notes on your Community posts are deleted when you delete your account even if the posts remain public. Anyone can report a Community post using the public Report action; admins may edit a post's display name or caption or remove it from future listing. You can also contact support to request removal of an approved post; removal stops future distribution from our site but cannot recall copies already downloaded.",
        ],
      },
      {
        heading: "Information we collect",
        paragraphs: ["We collect the following categories of information:"],
        bullets: [
          "Account data: email address, name, hashed password (if you use email sign-in), avatar URL and provider account IDs for linked social logins.",
          "Authentication data: a signed session cookie, a CSRF token, session version, login timestamps and rate-limit counters.",
          "Email verification data: a hashed one-time verification token with its expiry time, and the date your email address was confirmed.",
          "Image metadata and media: Kie task IDs, original filename, status, watermark flag, moderation status, saved crop/rotation settings and output dimensions, token charge, refund status, timestamps and cost, temporary full-resolution media paths, a small preview thumbnail stored in our database, and any Community submission details (optional display name, optional caption, approval status, featured/order settings, Community credit progress, public download count and branding settings for admin-generated images).",
          "Payment data: Stripe customer, Checkout session and payment identifiers, pack purchased, amount, tax, currency, token quantity, payment/refund status and refund reason. Full card details are handled by Stripe, never by 8image.",
          "Token ledger: purchases, token credits/debits, admin adjustments, reasons and balance after each change.",
          "Contact and report submissions: the information you provide in a contact or abuse-report form (such as your email address, name or other details, topic, message and any image, generation or Community post reference), together with the submission time and IP address used for rate limiting and handling your request. We use it to respond, keep a record of the report, and (when email is configured) notify support of the submission.",
          "Community reports: if you use the Report action on a Community post, we store the post reference, reason (copyright, privacy or other), optional details, your IP address, timestamp and resolution status, so admins can review the report. Reports are deleted if the post is deleted.",
          "Community download counts: we count successful downloads of the full-resolution files for each published Community post and display the total publicly on the post.",
          "Community use notes: if you use the optional 'Using this photo?' form after downloading a Community file, we store the selected use type, your optional note (up to 240 characters) and the time of submission, and show them to the photographer who shared the post. No account or email address is required. Use notes are not public and are deleted with the post they relate to or when the photographer deletes their account. The form is rate-limited using your IP address; the note itself does not store your IP address, account or email.",
          "Technical data: IP address and network subnet (for rate limiting, free-trial abuse prevention and security), user agent and server logs, including client-side error messages you trigger. For free-trial abuse prevention we also collect a device fingerprint hash computed in your browser from technical characteristics such as user agent, browser languages, timezone, screen dimensions and canvas/WebGL rendering. We store only a keyed hash of that browser value together with your sign-up IP/subnet and free-trial counters; it is not used for advertising or analytics.",
          "Email delivery data: when email is configured, our email provider processes your email address and delivery/error logs so we can deliver verification, password-reset, receipt and lifecycle messages and forward contact/report notifications to support.",
          "If you set a password reset: a hashed one-time token with an expiry time. Admin accounts can enable two-factor authentication, which stores a TOTP secret and hashed single-use recovery codes.",
        ],
      },
      {
        heading: "How we use information",
        paragraphs: ["We use personal information to:"],
        bullets: [
          "create and operate your account, process image enhancements through Kie.ai, provide My photos/editor features, and deliver the Community if you submit an eligible result;",
          "count Community downloads and deliver optional use notes to the photographer who shared the post;",
          "process payments, maintain token balances and ledgers, issue refunds and prevent payment fraud or chargebacks;",
          "send service messages such as verification links, password resets, purchase receipts, 8K-ready notices and expiry reminders when email is configured, and notify support of contact/report submissions;",
          "respond to contact requests and abuse reports, investigate violations and enforce our Terms and Acceptable Use Policy;",
          "prevent abuse, fraud, spam and security incidents, secure the service and troubleshoot errors using logs and device/IP signals;",
          "understand how visitors find and use 8image through first-party, cookie-less analytics;",
          "comply with legal, tax, accounting and regulatory obligations, and establish or defend legal claims; and",
          "maintain, improve and develop the service.",
        ],
      },
      {
        heading: "Legal bases for processing (GDPR and UK GDPR)",
        paragraphs: [
          "Where the EU GDPR or UK GDPR applies, we process personal data on the following legal bases:",
        ],
        bullets: [
          "Contract: creating and operating your account, providing enhancements and My photos, delivering paid tokens and processing payments, and handling requests you make to us.",
          "Legitimate interests: keeping 8image secure, preventing abuse and fraud, enforcing free-trial limits, operating and improving the service, responding to reports and contact, first-party analytics, and protecting our legal rights. We balance these interests against your rights and freedoms.",
          "Legal obligation: retaining tax, accounting, payment and transaction records, responding to lawful requests, and complying with applicable law.",
          "Consent: where we ask for consent, including publishing a Community submission (which requires the explicit consent checkbox) and any optional processing where consent is required by law. You can withdraw consent at any time without affecting processing that happened before withdrawal; withdrawing Community consent stops future listing but cannot recall copies already downloaded.",
        ],
      },
      {
        heading: "Cookies and local storage",
        paragraphs: [
          "We use a single essential, HttpOnly session cookie to keep you signed in. The CSRF token is held in memory in the browser and in your session. We do not use advertising cookies or third-party analytics trackers. If CAPTCHA protection is enabled (Cloudflare Turnstile), Cloudflare receives technical data needed to issue and verify the challenge on sign-up and free-trial generations.",
          "To prevent free-trial abuse, your browser computes a device fingerprint hash locally and sends it when you create an account, start social sign-in or use a free-trial generation. No third-party fingerprinting script or cookie is involved; the server stores only a keyed hash of the value.",
          "For first-party, cookie-less analytics we store a random visitor ID and any first-touch campaign parameters (UTM values or the referring website) in your browser's localStorage. Our server records page paths, event names (such as sign-up or checkout started) and those campaign parameters so we can see which pages and channels lead to sign-ups and purchases. These analytics events do not store your IP address, are not shared with third parties, and are not used for advertising. Browsers sending Do Not Track are not tracked, and operators can disable analytics with ANALYTICS_ENABLED=0. We do not load third-party web fonts, advertising pixels or third-party analytics scripts.",
          "You can clear cookies and localStorage in your browser at any time; clearing the session cookie signs you out.",
        ],
      },
      {
        heading: "Service providers and sharing",
        paragraphs: [
          "We do not sell your personal information and do not share it for cross-context behavioral advertising. We share data only as needed to run 8image, with processors acting on our instructions or as required by law:",
        ],
        bullets: [
          "Kie.ai — image upload, AI processing, temporary hosting (media 14 days, logs up to 2 months) and task lookup.",
          "Stripe — payment processing, receipts, fraud prevention and refunds.",
          "Cloudflare — hosting, content delivery/CDN, network security and proxy services, and Turnstile bot/human verification when enabled.",
          "An SMTP/email delivery provider (when configured) — receives your email address and message content needed to deliver verification, password-reset, purchase receipt and lifecycle (8K-ready/expiry) messages and to forward contact/report messages to support.",
          "An optional moderation provider (currently OpenAI, when configured) — may receive a downscaled copy of an upload for safety screening.",
          "Google, GitHub, X, TikTok, Facebook and Instagram — only if you choose to sign in with a provider enabled on this deployment; we receive basic profile data and, where the provider supplies it, a verified email address.",
          "Hosting, database, infrastructure and professional advisers that process data on our instructions under confidentiality and security obligations, and authorities or counterparties where required by law or needed to protect rights, safety or security.",
        ],
      },
      {
        heading: "International data transfers",
        paragraphs: [
          "8image and many of our service providers operate in the United States and other countries, so your personal data may be processed outside the country where you live, including outside the UK, EEA or Switzerland. Where we transfer personal data internationally, we rely on lawful transfer mechanisms recognised under applicable law, such as adequacy decisions, standard contractual clauses or the UK International Data Transfer Addendum, together with contractual and security measures. You can contact " +
            SUPPORT_EMAIL +
            " for more information about the safeguards we use.",
        ],
      },
      {
        heading: "Retention",
        paragraphs: [
          "Temporary full-resolution files (original + 8K result) and preview thumbnails for paid/admin generations are deleted after 14 days; failed generations are deleted immediately. Free trial images are not stored at full resolution by 8image and are retrievable from Kie.ai for up to 14 days. Saved edits expire with My photos after 14 days; generation accounting metadata may be retained longer for accounting, fraud prevention and service integrity.",
          "Approved Community posts (full-resolution files, WebP display/thumbnail versions, optional display name/caption and settings) are retained permanently and publicly unless removed by support or an admin from future listing. Pending Community posts are deleted on rejection or account deletion.",
          "Community use notes are stored with the post they relate to, are shown only to the photographer, and are deleted with the post or when the photographer's account is deleted (published posts remain public). Community download counts are stored with the post.",
          "Account data is kept while your account is active. When you delete your account, we remove your account data, temporary full-resolution media, preview thumbnails, saved edits, pending Community submissions, use notes on your Community posts and generation metadata. We retain anonymized purchase and token-ledger records without direct account identifiers for legal, accounting, tax, chargeback and refund-reconciliation purposes, as well as approved Community posts under the Community terms.",
          "Anti-abuse records (sign-up IP address and subnet, hashed device fingerprint, IP/device free-trial counters and timestamps) are kept for a limited retention period needed to enforce free-trial limits and prevent fraud. They are not deleted when you delete your account because they are needed to keep those limits effective; they are not used for advertising or marketing.",
          "First-party analytics events are kept for a limited retention period for reporting and service improvement, and contact/report submissions are kept for as long as needed to handle your request and maintain a record of abuse reports, after which they are deleted or anonymized under our retention schedule. Password reset tokens expire after 30 minutes, email verification tokens after 48 hours, and server logs rotate automatically.",
          "Community reports are kept with the Community post for moderation and removed when the post is deleted.",
        ],
      },
      {
        heading: "Security",
        paragraphs: [
          "We use technical and organisational measures to protect personal data, including TLS/HTTPS in transit, scrypt password hashing, signed HttpOnly session cookies with server-side versioning so password changes and account disablement invalidate older sessions, CSRF protection, rate limiting, strict HTTP security headers (including HSTS and a Content Security Policy), admin-only endpoints with optional TOTP two-factor authentication and replay protection, and restricted access to production data and backups. No method of transmission or storage is completely secure, so please use a unique password and keep your account credentials private.",
        ],
      },
      {
        heading: "Your rights",
        paragraphs: [
          "Depending on where you live, you may have the right to access, correct, export, delete or restrict the processing of your personal data, to object to processing, to data portability, to withdraw consent, and to lodge a complaint with your local data protection authority. To exercise these rights, email " +
            SUPPORT_EMAIL +
            " from the email address on your account or use our Contact page. You can also download a JSON copy of your data and delete your account yourself from the Account page.",
          "Deleting your account removes your account data, temporary full-resolution media, preview thumbnails, saved edits, pending Community submissions, use notes on your Community posts and generation metadata, while anonymized purchase/token-ledger records, limited anti-abuse records and approved Community posts are retained as described under Retention. Full-resolution images at Kie.ai remain governed by Kie's 14-day retention, and Stripe retains payment records for legal and accounting purposes. These retention exceptions may limit or delay deletion of those records, and approved Community posts remain public with any display name/caption unless removed from future listing on request.",
          "If you are a California resident, you have rights under the CCPA/CPRA to know/access, delete, correct, opt out of sale or sharing for cross-context behavioral advertising, limit the use of sensitive personal information, and be free from discrimination for exercising your rights. We do not sell personal information and do not share it for cross-context behavioral advertising. We may need to verify your identity before acting on a request; an authorized agent may submit a request with written permission.",
        ],
      },
      {
        heading: "Children's privacy",
        paragraphs: [
          "8image is not directed to children under 18, and we do not knowingly collect personal data from children. If you believe a child has created an account or provided personal data, contact us and we will delete it.",
        ],
      },
      {
        heading: "Changes to this policy",
        paragraphs: [
          "We may update this policy occasionally. We will post the new version here with a new effective date and, for material changes, notify you by email or in the app where required by law. Please review this page periodically.",
        ],
      },
      {
        heading: "Contact and data controller",
        paragraphs: [
          "For privacy questions, requests or complaints, contact " +
            OPERATOR +
            " (the data controller for 8image) at " +
            SUPPORT_EMAIL +
            " or through our Contact page. Registered business address and company registration details are available on request and will be published here once finalized.",
        ],
      },
    ],
  },
  "/refunds": {
    key: "refunds",
    title: "Refund Policy",
    intro:
      "We want the token model to be fair. This policy explains when tokens are refunded automatically and when you can request a refund from us. You can contact us through the Contact page or at " +
      SUPPORT_EMAIL +
      ".",
    sections: [
      {
        heading: "Failed or timed-out generations",
        paragraphs: [
          "If Kie.ai fails to produce your image or the generation times out, the token (or free trial credit) is restored to your account automatically. You are never charged a token for a failed generation. If you notice a charge for a failed image that was not restored, contact us and we will fix it.",
        ],
      },
      {
        heading: "Unused tokens",
        paragraphs: [
          "Tokens are prepaid credits for a service that is delivered on demand. Unused tokens are generally non-refundable except where required by applicable law. Tokens never expire, so you can use them whenever you like.",
          "Tokens already spent on successfully generated images cannot be refunded simply because you do not like the AI output. If a result is materially broken (for example, corrupt or not matching what was requested because of a service error, not a creative preference), contact us within 14 days and we will review it.",
        ],
      },
      {
        heading: "Duplicate, accidental or unauthorised purchases",
        paragraphs: [
          "If you were charged twice for the same top-up, charged for a purchase you did not intend to make, or notice an unauthorised purchase on your account, email " +
            SUPPORT_EMAIL +
            " within 14 days of the charge with your account email and the Stripe receipt or approximate time. Where the tokens are still unused, we can refund the payment to your original payment method through Stripe. If the tokens were already used, we will work with you on a fair resolution.",
        ],
      },
      {
        heading: "How refunds are paid",
        paragraphs: [
          "Approved refunds are issued by Stripe to the original payment method. Banks and card issuers typically take 5–10 business days to show the credit. We will confirm when we submit the refund. If tokens remain on your account, they are removed when the purchase is refunded. We retain anonymized purchase and token-ledger records after account deletion or refunds as needed for tax, accounting, chargeback and refund-reconciliation purposes.",
        ],
      },
      {
        heading: "Chargebacks",
        paragraphs: [
          "Please contact us before filing a chargeback so we can help resolve the issue. If a chargeback is filed, we may suspend the account while the payment is investigated and, if the chargeback is decided against us, remove the corresponding tokens or disable the account.",
        ],
      },
      {
        heading: "Community credits",
        paragraphs: [
          "Community quarter credits (0.25 per approved Community submission, converted to 1 token after four approvals) are awarded at our discretion only when and if an admin approves a submission. They are not purchased tokens, have no cash value, are not refundable or redeemable for cash, and do not affect refunds of token purchases. Rejected, pending or removed submissions earn no credit, and we may correct credit awarded in error.",
        ],
      },
      {
        heading: "Statutory rights",
        paragraphs: [
          "Nothing in this policy excludes or limits any refund or cancellation right you have under mandatory consumer law where you live. If you are an EU/UK consumer, you may have a 14-day right to withdraw from a digital purchase, unless you asked us to supply the digital content immediately and acknowledged losing that right; tokens that have already been spent are not refundable.",
        ],
      },
      {
        heading: "Contact",
        paragraphs: [
          "Refund requests and questions: " +
            SUPPORT_EMAIL +
            " or our Contact page. Registered business address and company registration details are available on request and will be published here once finalized.",
        ],
      },
    ],
  },
  "/acceptable-use": {
    key: "acceptable-use",
    title: "Acceptable Use Policy",
    intro:
      "This policy keeps 8image safe for everyone and helps us comply with Kie.ai's and the AI model provider's rules. It applies to every upload, Community submission and use of the service.",
    sections: [
      {
        heading: "You must have the rights to your upload",
        paragraphs: [
          "Only upload photos you own or have permission to use and edit. If other people appear in a photo, you are responsible for having the rights and consents needed to process it, especially for intimate, private or commercially sensitive images.",
          "If you submit a photo to the 8image Community (also called the 'public gallery'; the names refer to the same feature and content), you must own it or have all rights and consents needed to publish it publicly and license it as described in the Terms, including consents from any identifiable people, permission for private locations, and respect for trademarks, copyrights and privacy rights. Do not submit IDs, financial documents, confidential material or images of other people without their permission. Community submissions are public and can be downloaded and used by anyone, including commercially and without attribution, and approval is at our discretion. We may edit the display name or caption of an approved post or remove a post from future listing.",
        ],
      },
      {
        heading: "Prohibited content and uses",
        paragraphs: ["You may not use 8image to:"],
        bullets: [
          "Create or enhance child sexual abuse material, content that sexualises minors, or any content that exploits or endangers a child.",
          "Create non-consensual intimate imagery, sexual deepfakes, or intimate imagery of someone else without their consent.",
          "Harass, threaten, stalk, defame, impersonate or spread hate against any person or group.",
          "Infringe copyrights, trademarks, privacy rights, publicity rights or other rights; or upload IDs, financial documents or other sensitive data unless you are authorised to do so.",
          "Create malware, phishing material, disinformation, fake news or fraudulent documents; or misrepresent AI-enhanced output as unedited reality in legal, journalistic, financial or safety-critical contexts.",
          "Violate any law, or Kie.ai's, Google's or any other provider's acceptable-use terms.",
        ],
      },
      {
        heading: "No abuse of the service",
        paragraphs: [
          "Do not attempt to bypass rate limits, concurrency limits, quotas, watermarks, CAPTCHA or human-verification checks, authentication, CSRF protections or admin access; do not remove, crop out, cover or otherwise evade the free-trial watermark; do not probe, scan or attack our servers; do not create multiple accounts, use disposable email addresses, or manipulate your network or device to farm free trials; do not resell or share access to the service; and do not use automated scripts to submit images beyond the normal UI or API flow we provide.",
        ],
      },
      {
        heading: "Enforcement",
        paragraphs: [
          "We use automated safety filters (including our AI providers' content filters and, when configured, an image moderation provider) to refuse uploads or generations that may violate this policy. Refused generations are not charged. We may also remove or edit Community content, refuse generation, suspend or disable accounts (which ends active sessions), or report illegal activity to the authorities if we detect a violation or receive a credible report. Tokens on suspended accounts may be forfeited where the suspension is due to serious abuse, as permitted by law. You can appeal by emailing " +
            SUPPORT_EMAIL +
            ".",
        ],
      },
      {
        heading: "Reporting",
        paragraphs: [
          "To report abuse or content that violates this policy, use the public Report action on any Community post, our Report abuse page, or our Contact page, or email " +
            SUPPORT_EMAIL +
            " with the account email or generation/Community post reference and a short description. We review reports promptly and may remove content or suspend accounts while we investigate.",
        ],
      },
    ],
  },
};

export function legalTitle(path) {
  return DOCS[path]?.title || "Legal";
}

export default function LegalPage({ path, publicView = false, hasFree = true, onBack }) {
  const doc = DOCS[path] || DOCS["/terms"];
  const content = (
    <article className="rounded-2xl border border-border bg-card/70 p-5 sm:p-8">
      <div className="flex items-center gap-2 font-display text-[10px] font-medium uppercase tracking-[0.2em] text-orange-400">
        <FileText className="h-3.5 w-3.5" /> Legal
      </div>
      <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
        {doc.title}
      </h1>
      <p className="mt-1.5 text-[11px] text-muted-foreground">Last updated: {UPDATED}</p>
      <p className="mt-5 text-sm leading-relaxed text-muted-foreground">{doc.intro}</p>
      <div className="mt-6 space-y-6">
        {doc.sections.map((section) => (
          <section key={section.heading}>
            <h2 className="font-display text-base font-semibold text-white">
              {section.heading}
            </h2>
            {(section.paragraphs || []).map((paragraph, index) => (
              <p key={index} className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {paragraph}
              </p>
            ))}
            {section.bullets && (
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-muted-foreground">
                {section.bullets.map((bullet, index) => (
                  <li key={index}>{bullet}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
      <div className="mt-8 flex flex-wrap items-center gap-2 border-t border-border/60 pt-5">
        {onBack && (
          <Button type="button" variant="outline" size="sm" onClick={onBack}>
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </Button>
        )}
        <span className="text-[11px] text-muted-foreground">
          Questions? Email{" "}
          <a
            href={`mailto:${SUPPORT_EMAIL}`}
            className="inline-flex min-h-9 items-center text-orange-400 underline-offset-4 hover:underline"
          >
            {SUPPORT_EMAIL}
          </a>
        </span>
      </div>
    </article>
  );

  if (!publicView) return content;

  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader hasFree={hasFree} />
      <main className={cn("mx-auto w-full max-w-4xl flex-1 px-4 py-6 sm:px-6 sm:py-8")}>
        {content}
      </main>
      <Footer />
    </div>
  );
}
