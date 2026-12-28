import { ArrowLeft, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Footer, PublicHeader } from "@/components/Shell";
import { cn } from "@/lib/utils";

const SUPPORT_EMAIL = "support@8thfloorhq.com";
const UPDATED = "December 27, 2026";

const DOCS = {
  "/terms": {
    key: "terms",
    title: "Terms of Service",
    intro:
      "These Terms govern your use of 8image, an AI photo-enhancement service operated by 8thfloorhq. By creating an account or using 8image, you agree to these Terms.",
    sections: [
      {
        heading: "1. The service",
        paragraphs: [
          "8image lets you upload a photo and have it enhanced to an 8K PNG using third-party AI models (currently Google Nano Banana 3 via Kie.ai). You need an account to generate images. You must be at least 18 years old (or the age of majority where you live) to use 8image.",
          "We may add, change or remove features, models or limits at any time. We aim to keep the service available but do not guarantee uninterrupted or error-free operation.",
        ],
      },
      {
        heading: "2. Accounts and security",
        paragraphs: [
          "You are responsible for keeping your login credentials secure and for all activity under your account. Use a unique password. Tell us promptly at " +
            SUPPORT_EMAIL +
            " if you believe your account has been compromised.",
          "We may disable an account that we reasonably believe is being abused, is involved in fraud or chargebacks, or violates these Terms or our Acceptable Use Policy.",
        ],
      },
      {
        heading: "3. Tokens, free trials and payment",
        paragraphs: [
          "Each successful enhanced image costs one token. Two free trial enhancements are included per account; free trial results always include the 8thfloorhq watermark and may not be removed. Free-trial credits belong to the account and can be used from any browser or device. Free trials are limited per account, device and network: we allow a limited number of accounts and free-trial images per IP address and device, and may decline free credits or new accounts from a network or device that has already used the free trial. Paid tokens and paid generations are never subject to these free-trial limits. If you believe a free-trial limit was applied to you by mistake, contact support.",
          "Tokens are sold in prepaid packs (currently $1 / 2 tokens, $5 / 15 tokens, $10 / 40 tokens, $20 / 90 tokens, $50 / 250 tokens, and $200 / 1,200 tokens). Prices are in US dollars and may change for future purchases. Purchased tokens never expire, have no cash value, are non-transferable, and are not redeemable for cash except where required by law.",
          "If a generation fails or times out, your token (or free trial credit) is restored automatically. If you are charged twice or charged for a purchase you did not complete, contact us and we will correct it.",
          "Payments are processed by Stripe. By making a purchase you also agree to Stripe's applicable terms. Applicable sales tax or VAT may be calculated and added at checkout. Refunds approved by us are issued through Stripe to the original payment method; unused tokens may be removed when a purchase is refunded.",
          "Separate from paid tokens, approved public showcase submissions earn showcase credit in quarter steps (shown as 0.25, 0.50 and 0.75). When a fourth submission is approved, the quarter balance resets and 1 token is added to your account. Showcase credit is awarded only when an admin approves a submission, has no cash value, is not transferable, and is not part of any purchased token pack.",
        ],
      },
      {
        heading: "4. Your content and AI output",
        paragraphs: [
          "You keep ownership of the photos you upload. You give us a limited license to store, transmit and process your uploads solely to provide the enhancement, including sending them to Kie.ai and the underlying AI model provider for processing.",
          "AI-generated output may be inaccurate, unexpected or similar to output generated for others. You are responsible for how you use your results and for having the rights needed to upload the source image. Do not present AI-enhanced images as unedited documentary evidence, or use them to mislead, defame or impersonate anyone.",
        ],
      },
      {
        heading: "5. Image storage and retention",
        paragraphs: [
          "Free trial generations are not stored at full resolution by 8image: they are processed and hosted by Kie.ai for up to 14 days, and we keep only a small compressed preview thumbnail (at most 1,280 pixels on the long edge) plus generation metadata. Paid and admin generations keep the full-resolution original (with EXIF/GPS metadata stripped) and the raw generated 8K PNG on 8image's servers for 14 days from completion, whether or not you choose to submit the result to the showcase. Failed generations are deleted immediately. After 14 days, temporary full-resolution files are deleted automatically and cannot be downloaded from History.",
          "If you submit an eligible result to the public showcase and an admin approves it, permanent copies are kept and published as described in section 6. Deleting your account immediately deletes your temporary full-resolution files and any pending showcase submissions; approved showcase entries remain public. Preview thumbnails, saved edits (crop/rotation settings and output dimensions), generation metadata, account details and your token/purchase ledger are also stored as needed to operate the service.",
        ],
      },
      {
        heading: "6. Public showcase and content license",
        paragraphs: [
          "The 8image showcase at /testimonials is public. When you submit a photo for the showcase, you must tick the explicit consent checkbox and you must own the photo or have all rights and consents needed to share and license it (including any people, private property, trademarks or other content shown in it). Admin submissions are covered by the same terms.",
          "If your submission is approved, you agree that the original photo and the enhanced result become public and that you grant 8image and everyone who accesses the showcase a perpetual, worldwide, irrevocable, royalty-free, sublicensable license to view, download, store, reproduce, share, modify, display and use both the full-resolution original and the enhanced 8K result for any purpose, including commercial purposes, with no attribution and without paying you. Anyone can download both full-resolution files without an account, and those copies remain usable permanently even if you later delete your account or the entry is removed.",
          "Only submit photos you are comfortable making public in this way. You can ask support to remove an approved entry from future listing; if we agree, we will stop distributing it from the showcase, but removal cannot recall or undo copies that other people have already downloaded. Admin approval is discretionary and a rejected or pending submission earns no showcase credit.",
        ],
      },
      {
        heading: "7. Acceptable use",
        paragraphs: [
          "Your use of 8image must comply with the Acceptable Use Policy. In particular, you may not upload unlawful content, content that sexualises minors, non-consensual intimate imagery, or content that infringes someone else's rights.",
        ],
      },
      {
        heading: "8. Third-party services",
        paragraphs: [
          "8image relies on third parties including Kie.ai (AI processing and temporary media hosting), Stripe (payments), email delivery providers, and social login providers (Google, GitHub, X, TikTok, Facebook, Instagram). Their services are subject to their own terms and privacy policies. We are not responsible for third-party outages or their independent acts and omissions.",
        ],
      },
      {
        heading: "9. Disclaimers and liability",
        paragraphs: [
          'The service is provided "as is" and "as available" to the maximum extent permitted by law. We disclaim implied warranties, including fitness for a particular purpose and non-infringement.',
          "To the maximum extent permitted by law, 8image and 8thfloorhq are not liable for indirect, incidental, special, consequential or punitive damages, or for lost profits, revenue, data or goodwill. Our total liability for any claim relating to the service is limited to the amount you paid us for tokens in the 3 months before the claim arose.",
        ],
      },
      {
        heading: "10. Termination, changes and contact",
        paragraphs: [
          "You may stop using 8image at any time. You can download a copy of your account data and delete your account yourself from the Account page, or contact us for help. Deleting your account removes your account data, temporary full-resolution files and pending showcase submissions; approved showcase entries remain public under the perpetual license in section 6. We may suspend or terminate access for breach of these Terms. We may update these Terms; the updated version will be posted on this page with a new date. Material changes will be notified by email or in the app where practicable.",
          "Questions about these Terms? Contact " + SUPPORT_EMAIL + ".",
        ],
      },
    ],
  },
  "/privacy": {
    key: "privacy",
    title: "Privacy Policy",
    intro:
      "This Privacy Policy explains what 8image (operated by 8thfloorhq) collects, how we use it, and the choices you have. Free trial images are not stored at full resolution by 8image; paid and admin images are kept temporarily for 14 days, and approved public showcase entries are kept permanently under the showcase terms.",
    sections: [
      {
        heading: "Images: temporary full-resolution storage and the public showcase",
        paragraphs: [
          "Your uploaded photo and the generated 8K result pass through Kie.ai, our AI processing provider, which stores generated media for up to 14 days (and related task logs for up to 2 months). Free trial generations are not stored at full resolution by 8image; we keep only a small preview thumbnail and metadata.",
          "Paid and admin generations are stored at full resolution on 8image's servers for 14 days from completion, whether or not you submit them to the showcase: the uploaded original with EXIF/GPS metadata stripped and orientation applied, plus the raw generated 8K PNG. We use these temporary files to serve your History and downloads and to let you optionally submit the result to the public showcase. They are deleted automatically after 14 days, immediately when a generation fails, and immediately when you delete your account. We also store a small compressed preview thumbnail (at most 1,280 pixels on the long edge), crop/rotation edit recipes, generation metadata and the Kie task ID.",
          "If you submit an eligible result to the public showcase and an admin approves it, we copy the original and generated 8K image (plus smaller WebP display and thumbnail versions) into permanent showcase storage and publish them. Approved showcase entries are public: anyone can view, download both full-resolution files, share, modify and use them for any purpose including commercially, with no attribution, permanently. Approved entries and the optional display name and caption you supplied remain public even if you later delete your account; we detach the entry from your account identifier on deletion. Pending showcase submissions and their files are deleted when you delete your account or if an admin rejects them. You can contact support to request removal of an approved entry from future listing; removal stops future distribution from our site but cannot recall copies already downloaded.",
        ],
      },
      {
        heading: "Information we collect",
        paragraphs: ["We collect the following categories of information:"],
        bullets: [
          "Account data: email address, name, hashed password (if you use email sign-in), avatar URL and provider account IDs for linked social logins.",
          "Authentication data: a signed session cookie, a CSRF token, session version, login timestamps and rate-limit counters.",
          "Email verification data: a hashed one-time verification token with its expiry time, and the date your email address was confirmed.",
          "Image metadata and media: Kie task IDs, original filename, status, watermark flag, moderation status, saved crop/rotation settings and output dimensions, token charge, refund status, timestamps and cost, temporary full-resolution media paths, a small preview thumbnail stored in our database, and any showcase submission details (optional display name, optional caption, approval status, featured/order settings, showcase credit progress and promo watermark settings for admin-generated images).",
          "Payment data: Stripe customer, Checkout session and payment identifiers, pack purchased, amount, tax, currency, token quantity, payment/refund status and refund reason. Full card details are handled by Stripe, never by 8image.",
          "Token ledger: purchases, token credits/debits, admin adjustments, reasons and balance after each change.",
          "Technical data: IP address and network subnet (for rate limiting, free-trial abuse prevention and security), user agent and server logs, including client-side error messages you trigger. For free-trial abuse prevention we also collect a device fingerprint hash computed in your browser from technical characteristics such as user agent, browser languages, timezone, screen dimensions and canvas/WebGL rendering. We store only a keyed hash of that browser value together with your sign-up IP/subnet and free-trial counters; it is not used for advertising or analytics.",
          "If you set a password reset: a hashed one-time token with an expiry time. Admin accounts can enable two-factor authentication, which stores a TOTP secret and hashed single-use recovery codes.",
        ],
      },
      {
        heading: "How we use information",
        paragraphs: [
          "We use this information to create and operate your account, process enhancements through Kie.ai, charge and credit tokens, prevent abuse and fraud, troubleshoot errors, comply with legal obligations and communicate with you about your account (for example, password reset emails or purchase receipts if email is configured).",
        ],
      },
      {
        heading: "Cookies and local storage",
        paragraphs: [
          "We use a single essential, HttpOnly session cookie to keep you signed in. The CSRF token is held in memory in the browser and in your session. If CAPTCHA protection is enabled (Cloudflare Turnstile), Cloudflare receives technical data needed to issue and verify the challenge on sign-up and free-trial generations. We do not use advertising cookies or third-party analytics trackers.",
          "To prevent free-trial abuse, your browser computes a device fingerprint hash locally and sends it when you create an account, start social sign-in or use a free-trial generation. No third-party fingerprinting script or cookie is involved; the server stores only a keyed hash of the value.",
          "For first-party, cookie-less analytics we store a random visitor ID and any first-touch campaign parameters (UTM values or the referring website) in your browser's localStorage. Our server records page paths, event names (such as sign-up or checkout started) and those campaign parameters so we can see which pages and channels lead to sign-ups and purchases. These analytics events do not store your IP address, are not shared with third parties, and are not used for advertising. Browsers sending Do Not Track are not tracked, and operators can disable analytics with ANALYTICS_ENABLED=0.",
        ],
      },
      {
        heading: "Service providers",
        paragraphs: ["We share data only as needed to run 8image:"],
        bullets: [
          "Kie.ai — image upload, AI processing, temporary hosting (media 14 days, logs up to 2 months) and task lookup.",
          "Stripe — payment processing, receipts and fraud prevention.",
          "Cloudflare Turnstile — bot/human verification on sign-up and free-trial generations, when enabled.",
          "An optional moderation provider (currently OpenAI) — may receive a downscaled copy of an upload for safety screening when configured by the operator.",
          "Google, GitHub, X, TikTok, Facebook and Instagram — only if you choose to sign in with them; we receive basic profile data and, where the provider supplies it, a verified email address.",
          "Hosting, database and email delivery providers that process data on our instructions.",
          "Email delivery provider (only when configured) — receives your email address to deliver verification, password reset and purchase receipt messages.",
        ],
      },
      {
        heading: "Retention",
        paragraphs: [
          "Temporary full-resolution files (original + 8K result) and preview thumbnails for paid/admin generations are deleted after 14 days; failed generations are deleted immediately. Free trial images are not stored at full resolution by 8image and are retrievable from Kie.ai for up to 14 days. Saved edits expire with History after 14 days; generation accounting metadata may be retained longer for accounting, fraud prevention and service integrity. Approved showcase entries (full-resolution files, WebP display/thumbnail versions, optional display name/caption and settings) are retained permanently and publicly unless removed by support or an admin. Pending showcase entries are deleted on rejection or account deletion. Account data and the token ledger are kept while your account is active and for a reasonable period afterward to satisfy legal and accounting obligations. Password reset tokens expire after 30 minutes. Server logs rotate automatically.",
          "Anti-abuse records (sign-up IP address and subnet, hashed device fingerprint, IP/device free-trial counters and timestamps) are kept for as long as needed to enforce free-trial limits and prevent fraud. They are not deleted when you delete your account, because they are needed to keep the limits effective; they are not used for advertising or marketing.",
        ],
      },
      {
        heading: "Security",
        paragraphs: [
          "Passwords are hashed with scrypt. Sessions are signed cookies with server-side versioning so a password change or account disable invalidates older sessions. API calls require CSRF tokens, and admin endpoints are restricted to admin accounts; admins can enable TOTP two-factor authentication with single-use recovery codes. No method of transmission or storage is completely secure, so please use a unique password.",
        ],
      },
      {
        heading: "Your rights",
        paragraphs: [
          "Depending on where you live, you may have the right to access, correct, export or delete your personal data, to object to or restrict certain processing, and to lodge a complaint with your local data protection authority. To exercise these rights, email " +
            SUPPORT_EMAIL +
            " from the email address on your account. You can also download a JSON copy of your data and delete your account yourself from the Account page. Deleting your account removes your account data, temporary full-resolution media, preview thumbnails, saved edits, pending showcase submissions, generation metadata and token ledger (subject to legal retention requirements and the anti-abuse records described under Retention); approved showcase entries and any display name/caption remain public under the showcase terms, and you can contact support to request removal from future listing. Full-resolution images at Kie.ai remain governed by Kie's 14-day retention and Stripe retains payment records for legal and accounting purposes.",
          "We may need to verify your identity before acting on a request.",
        ],
      },
      {
        heading: "Children and changes",
        paragraphs: [
          "8image is not directed to children under 18, and we do not knowingly collect their data. If you believe a child has created an account, contact us and we will delete it.",
          "We may update this policy; we will post the new version here with a new effective date and, for material changes, notify you where required. Contact " +
            SUPPORT_EMAIL +
            " with privacy questions.",
        ],
      },
    ],
  },
  "/refunds": {
    key: "refunds",
    title: "Refund Policy",
    intro:
      "We want the token model to be fair. This policy explains when tokens are refunded automatically and when you can request a refund from us.",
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
          "Approved refunds are issued by Stripe to the original payment method. Banks and card issuers typically take 5–10 business days to show the credit. We will confirm when we submit the refund. If tokens remain on your account, they are removed when the purchase is refunded.",
        ],
      },
      {
        heading: "Chargebacks",
        paragraphs: [
          "Please contact us before filing a chargeback so we can help resolve the issue. If a chargeback is filed, we may suspend the account while the payment is investigated and, if the chargeback is decided against us, remove the corresponding tokens or disable the account.",
        ],
      },
      {
        heading: "Showcase credits",
        paragraphs: [
          "Showcase quarter credits (0.25 per approved public showcase submission, converted to 1 token after four approvals) are awarded at our discretion only when and if an admin approves a submission. They are not purchased tokens, have no cash value, are not refundable or redeemable for cash, and do not affect refunds of token purchases. Rejected, pending or removed submissions earn no credit, and we may correct credit awarded in error.",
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
        paragraphs: ["Refund requests and questions: " + SUPPORT_EMAIL + "."],
      },
    ],
  },
  "/acceptable-use": {
    key: "acceptable-use",
    title: "Acceptable Use Policy",
    intro:
      "This policy keeps 8image safe for everyone and helps us comply with Kie.ai's and the AI model provider's rules. It applies to every upload and every use of the service.",
    sections: [
      {
        heading: "You must have the rights to your upload",
        paragraphs: [
          "Only upload photos you own or have permission to use and edit. If other people appear in a photo, you are responsible for having the rights and consents needed to process it, especially for intimate, private or commercially sensitive images.",
          "If you submit a photo to the public showcase, you must own it or have all rights and consents needed to publish it publicly and license it as described in the Terms, including consents from any identifiable people, permission for private locations, and respect for trademarks, copyrights and privacy rights. Do not submit IDs, financial documents, confidential material or images of other people without their permission. Showcase submissions are public and can be downloaded and used by anyone, including commercially and without attribution, and approval is at our discretion.",
        ],
      },
      {
        heading: "Prohibited content and uses",
        paragraphs: ["You may not use 8image to:"],
        bullets: [
          "Create or enhance child sexual abuse material, content that sexualises minors, or any content that exploits or endangers a child.",
          "Create non-consensual intimate imagery, sexual deepfakes, or intimate imagery of someone else without their consent.",
          "Harass, threaten, stalk, defame, impersonate or spread hate against any person or group.",
          "Infringe copyrights, trademarks, privacy rights, publicity rights or other rights; or upload IDs, financial documents or other sensitive data unless you are authorised to.",
          "Create malware, phishing material, disinformation, fake news or fraudulent documents; or misrepresent AI-enhanced output as unedited reality in legal, journalistic, financial or safety-critical contexts.",
          "Violate any law, or Kie.ai's, Google's or any other provider's acceptable-use terms.",
        ],
      },
      {
        heading: "No abuse of the service",
        paragraphs: [
          "Do not attempt to bypass rate limits, concurrency limits, quotas, watermarks, CAPTCHA or human-verification checks, authentication, CSRF protections or admin access; do not probe, scan or attack our servers; do not create multiple accounts, use disposable email addresses, or manipulate your network or device to farm free trials; do not resell or share access to the service; and do not use automated scripts to submit images beyond the normal UI or API flow we provide.",
        ],
      },
      {
        heading: "Enforcement",
        paragraphs: [
          "We use automated safety filters (including our AI providers' content filters and, when configured, an image moderation provider) to refuse uploads or generations that may violate this policy. Refused generations are not charged. We may also remove content, refuse generation, suspend accounts or report illegal activity to the authorities if we detect a violation or receive a credible report. Tokens on suspended accounts may be forfeited where the suspension is due to serious abuse, as permitted by law. You can appeal by emailing " +
            SUPPORT_EMAIL +
            ".",
        ],
      },
      {
        heading: "Reporting",
        paragraphs: [
          "To report abuse or content that violates this policy, use the Report abuse link in the footer or email " +
            SUPPORT_EMAIL +
            " with the account email or generation ID and a short description. We review reports promptly.",
        ],
      },
    ],
  },
};

export function legalTitle(path) {
  return DOCS[path]?.title || "Legal";
}

export default function LegalPage({ path, publicView = false, onBack }) {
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
      <PublicHeader />
      <main className={cn("mx-auto w-full max-w-4xl flex-1 px-4 py-6 sm:px-6 sm:py-8")}>
        {content}
      </main>
      <Footer />
    </div>
  );
}
