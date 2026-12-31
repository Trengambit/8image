import { useEffect, useState } from "react";
import {
  AlertTriangle,
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Flag,
  HelpCircle,
  LifeBuoy,

  Mail,
  Send,
  ShieldCheck,
} from "lucide-react";
import { InlineProgress } from "@/components/ProgressBar";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { API_SUPPORT_EMAIL } from "@/lib/constants";
import { track } from "@/lib/analytics";
import { api, setCsrfToken, navigate } from "@/lib/api";
import { cn } from "@/lib/utils";

const SUPPORT_EMAIL = API_SUPPORT_EMAIL;
const NAME_MAX = 120;
const EMAIL_MAX = 254;
const MESSAGE_MAX = 5000;

const INPUT_CLASS =
  "w-full min-h-11 rounded-xl border border-border bg-black/50 px-3.5 py-2.5 text-base text-white placeholder:text-muted-foreground/60 outline-none transition-colors focus:border-orange-500/60 focus:ring-2 focus:ring-orange-500/20 sm:text-sm";

async function refreshCsrfToken() {
  try {
    const data = await api("/api/auth/me");
    if (data?.csrf_token) {
      setCsrfToken(data.csrf_token);
      return data.csrf_token;
    }
  } catch {
    // The caller will show the original request failure.
  }
  return "";
}

async function postWithCsrfRetry(url, options = {}) {
  try {
    return await api(url, options);
  } catch (err) {
    if (err?.status === 403 && err?.code === "csrf_failed") {
      const token = await refreshCsrfToken();
      if (token) return api(url, options);
    }
    throw err;
  }
}

const TOPICS = [
  {
    id: "general",
    apiTopic: "support",
    icon: LifeBuoy,
    title: "General support",
    subject: "8image support request",
    body: "Hi 8image team,\n\nI need help with:\n\n(Describe the issue)\n\nAccount email: \n",
    description:
      "Questions about an enhancement, your photos, downloads, the editor or how tokens work.",
  },
  {
    id: "abuse",
    apiTopic: "abuse",
    icon: Flag,
    title: "Report abuse or illegal content",
    subject: "8image abuse report",
    body: "Hi 8image trust & safety team,\n\nI am reporting:\n\n(Describe the content or account)\n\nCommunity post or generation link (if available): \nAccount email (if known): \n",
    description:
      "Report Community posts or other content that violates our Acceptable Use Policy, impersonation, or non-consensual imagery.",
    tone: "danger",
  },
  {
    id: "billing",
    apiTopic: "refund",
    icon: CreditCard,
    title: "Billing, refunds & account access",
    subject: "8image billing request",
    body: "Hi 8image team,\n\nI need help with:\n\n(Describe the billing or account issue)\n\nAccount email: \nStripe receipt or approximate charge date: \n",
    description:
      "Duplicate or accidental charges, refunds, missing tokens, password reset or sign-in trouble.",
  },
  {
    id: "privacy",
    apiTopic: "privacy",
    icon: ShieldCheck,
    title: "Privacy & data requests",
    subject: "8image privacy request",
    body: "Hi 8image team,\n\nI have a privacy request:\n\n(Describe the request)\n\nAccount email: \n",
    description:
      "Data access or deletion questions. You can also export or delete your data yourself from the Account page.",
  },
  {
    id: "other",
    apiTopic: "other",
    icon: HelpCircle,
    title: "Something else",
    subject: "8image question",
    body: "Hi 8image team,\n\nI have a question:\n\n(Describe your question)\n\nAccount email: \n",
    description: "Press, partnerships, feedback or anything that doesn't fit another topic.",
  },
];

const TOPIC_ALIASES = {
  general: "general",
  support: "general",
  billing: "billing",
  refund: "billing",
  refunds: "billing",
  privacy: "privacy",
  abuse: "abuse",
  report: "abuse",
  other: "other",
};

function mailto(topic) {
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
    topic.subject
  )}&body=${encodeURIComponent(topic.body)}`;
}

export default function ContactPage({ forcedTopic = "general" }) {
  const [topicId, setTopicId] = useState(forcedTopic);
  const [copied, setCopied] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [formSuccess, setFormSuccess] = useState("");
  const [emailSent, setEmailSent] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const topic = TOPICS.find((t) => t.id === topicId) || TOPICS[0];

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requested = params.get("topic");
    const mapped = requested ? TOPIC_ALIASES[requested.toLowerCase()] : null;
    if (mapped && TOPICS.some((t) => t.id === mapped)) setTopicId(mapped);
  }, []);

  const selectTopic = (nextId) => {
    setTopicId(nextId);
    setFormError("");
    setFormSuccess("");
    setEmailSent(null);
    setFieldErrors({});
  };

  const copyEmail = async () => {
    try {
      await navigator.clipboard.writeText(SUPPORT_EMAIL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const validate = () => {
    const errors = {};
    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const cleanMessage = message.trim();
    if (!cleanName) errors.name = "Please enter your name.";
    else if (cleanName.length > NAME_MAX) errors.name = `Keep your name under ${NAME_MAX} characters.`;
    if (!cleanEmail) errors.email = "Please enter a valid email address.";
    else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
      errors.email = "Please enter a valid email address.";
    } else if (cleanEmail.length > EMAIL_MAX) {
      errors.email = "That email address is too long.";
    }
    if (!cleanMessage) errors.message = "Please enter a message.";
    else if (cleanMessage.length < 2) errors.message = "Please enter a longer message.";
    else if (cleanMessage.length > MESSAGE_MAX) {
      errors.message = `Keep your message under ${MESSAGE_MAX} characters.`;
    }
    return { errors, cleanName, cleanEmail, cleanMessage };
  };

  const submitContact = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setFormError("");
    setFormSuccess("");
    setEmailSent(null);
    const { errors, cleanName, cleanEmail, cleanMessage } = validate();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setFormError("Please fix the highlighted fields and try again.");
      return;
    }
    // Honeypot submissions are silently treated as sent without calling the API.
    if (website.trim()) {
      setFormSuccess("Message sent — we'll reply to your email soon.");
      setEmailSent(true);
      setMessage("");
      return;
    }
    setSubmitting(true);
    try {
      const data = await postWithCsrfRetry("/api/contact", {
        method: "POST",
        body: {
          name: cleanName,
          email: cleanEmail,
          topic: topic.apiTopic,
          message: cleanMessage,
        },
      });
      const sent = data?.email_sent === true;
      setEmailSent(sent);
      setFormSuccess(
        sent
          ? "Message sent — thanks! We'll reply to your email, usually within 1–2 business days."
          : "Message received — thanks! Our email notification service is temporarily unavailable, so our reply may be delayed. You can also email us directly using the address above."
      );
      setMessage("");
      track("contact_click", {
        path: window.location.pathname,
        meta: { topic: topicId, action: "sent" },
      });
    } catch (err) {
      if (err?.status === 404) {
        setFormError(
          "Online messaging isn't available right now. Please use the email draft below or email support@8thfloorhq.com directly."
        );
      } else {
        setFormError(
          err?.message ||
            "Your message could not be sent right now. Please try again or use the email draft below."
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-4xl">
      <div className="text-center">
        <p className="font-display text-[10px] font-medium uppercase tracking-[0.24em] text-orange-400">
          Support
        </p>
        <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
          {topicId === "abuse" ? "Report abuse" : "Contact 8image"}
        </h1>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
          Send us a message below or open your mail app with the details pre-filled. Choose a
          topic first — we aim to reply within 1–2 business days.
        </p>
      </div>

      <div className="mt-7 rounded-2xl border border-border bg-card/70 p-4 sm:p-5">
        <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex min-w-0 items-center gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-orange-500/25 bg-orange-500/10 text-orange-400">
              <Mail className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="font-display text-sm font-semibold text-white">Email support</p>
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                onClick={() =>
                  track("contact_click", {
                    path: window.location.pathname,
                    meta: { topic: topicId },
                  })
                }
                className="inline-flex min-h-11 items-center break-all text-sm text-orange-400 underline-offset-4 hover:underline"
              >
                {SUPPORT_EMAIL}
              </a>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={copyEmail}
            className="min-h-11 w-full sm:min-h-10 sm:w-auto"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy email"}
          </Button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {TOPICS.map((item) => {
          const Icon = item.icon;
          const active = item.id === topicId;
          return (
            <Card
              key={item.id}
              className={cn(
                "flex flex-col rounded-2xl p-4 transition-colors",
                active
                  ? item.tone === "danger"
                    ? "border-red-500/50 bg-red-500/[0.04]"
                    : "border-orange-500/50 bg-orange-500/[0.04]"
                  : "border-border/80 hover:border-border"
              )}
            >
              <button
                type="button"
                onClick={() => selectTopic(item.id)}
                className="flex w-full items-start gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
                aria-pressed={active}
              >
                <span
                  className={cn(
                    "mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border",
                    item.tone === "danger"
                      ? "border-red-500/30 bg-red-500/10 text-red-400"
                      : "border-orange-500/25 bg-orange-500/10 text-orange-400"
                  )}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="block font-display text-sm font-semibold text-white">
                    {item.title}
                  </span>
                  <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                    {item.description}
                  </span>
                </span>
              </button>
            </Card>
          );
        })}
      </div>

      <div className="mt-4 rounded-2xl border border-orange-500/25 bg-orange-500/[0.04] p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="font-display text-sm font-semibold text-white">
              {topicId === "abuse" ? "Report abuse or illegal content" : topic.title}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {topicId === "abuse"
                ? "Include the Community post or generation link, the account involved if known, and a short description. For CSAM or immediate threats, contact local emergency services first."
                : "Tell us which email you signed up with and what happened. Screenshots or the generation ID help us fix things faster."}
            </p>
          </div>
          <a
            href={mailto(topic)}
            onClick={() =>
              track("contact_click", {
                path: window.location.pathname,
                meta: { topic: topicId, action: "mailto" },
              })
            }
            className="inline-flex h-11 w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-white px-4 font-display text-xs font-semibold text-black transition-colors hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 sm:w-auto"
          >
            <Mail className="h-3.5 w-3.5" />
            Open email draft
          </a>
        </div>
        {topicId === "abuse" && (
          <p className="mt-3 flex items-start gap-2 rounded-xl border border-red-500/25 bg-red-500/[0.05] px-3 py-2.5 text-xs leading-relaxed text-red-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
            <span>
              We review abuse reports promptly and may suspend accounts or remove access. You
              can also read our{" "}
              <button
                type="button"
                onClick={() => navigate("/acceptable-use")}
                className="inline-block min-h-11 py-1 underline underline-offset-2 hover:text-white sm:min-h-0"
              >
                Acceptable Use Policy
              </button>
              .
            </span>
          </p>
        )}
      </div>

      <Card className="mt-4 rounded-2xl p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-orange-500/25 bg-orange-500/10 text-orange-400">
            <Send className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-white">
              Send a message to support
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Topic: <span className="font-medium text-foreground">{topic.title}</span>. We use
              your email address only to reply to this request.
            </p>
          </div>
        </div>

        {formSuccess && (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.07] px-3 py-2.5 text-xs leading-relaxed text-emerald-200"
          >
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 break-words">
              {formSuccess}
              {emailSent === false && (
                <span className="mt-1 block text-emerald-200/80">
                  Direct email fallback:{" "}
                  <a
                    href={`mailto:${SUPPORT_EMAIL}`}
                    className="text-emerald-100 underline underline-offset-2"
                  >
                    {SUPPORT_EMAIL}
                  </a>
                </span>
              )}
            </span>
          </div>
        )}
        {formError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs leading-relaxed text-red-300"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 break-words">{formError}</span>
          </div>
        )}

        <form onSubmit={submitContact} className="mt-4 space-y-3.5" noValidate>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div className="min-w-0">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor="contact-name"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Name
                </label>
                <span className="text-[11px] tabular-nums text-muted-foreground/70">
                  {name.length}/{NAME_MAX}
                </span>
              </div>
              <input
                id="contact-name"
                name="name"
                type="text"
                autoComplete="name"
                maxLength={NAME_MAX}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (fieldErrors.name) setFieldErrors((prev) => ({ ...prev, name: "" }));
                  if (formError) setFormError("");
                  if (formSuccess) {
                    setFormSuccess("");
                    setEmailSent(null);
                  }
                }}
                placeholder="Alex"
                aria-invalid={fieldErrors.name ? true : undefined}
                aria-describedby={fieldErrors.name ? "contact-name-error" : undefined}
                className={cn(INPUT_CLASS, fieldErrors.name && "border-red-500/60")}
                required
              />
              {fieldErrors.name && (
                <p id="contact-name-error" role="alert" className="mt-1.5 text-xs text-red-300">
                  {fieldErrors.name}
                </p>
              )}
            </div>
            <div className="min-w-0">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor="contact-email"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Email
                </label>
                <span className="text-[11px] tabular-nums text-muted-foreground/70">
                  {email.length}/{EMAIL_MAX}
                </span>
              </div>
              <input
                id="contact-email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                maxLength={EMAIL_MAX}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: "" }));
                  if (formError) setFormError("");
                  if (formSuccess) {
                    setFormSuccess("");
                    setEmailSent(null);
                  }
                }}
                placeholder="you@example.com"
                aria-invalid={fieldErrors.email ? true : undefined}
                aria-describedby={fieldErrors.email ? "contact-email-error" : undefined}
                className={cn(INPUT_CLASS, fieldErrors.email && "border-red-500/60")}
                required
              />
              {fieldErrors.email && (
                <p id="contact-email-error" role="alert" className="mt-1.5 text-xs text-red-300">
                  {fieldErrors.email}
                </p>
              )}
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label
                htmlFor="contact-message"
                className="text-xs font-medium text-muted-foreground"
              >
                Message
              </label>
              <span className="text-[11px] tabular-nums text-muted-foreground/70">
                {message.length}/{MESSAGE_MAX}
              </span>
            </div>
            <textarea
              id="contact-message"
              name="message"
              rows={5}
              maxLength={MESSAGE_MAX}
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
                if (fieldErrors.message) {
                  setFieldErrors((prev) => ({ ...prev, message: "" }));
                }
                if (formError) setFormError("");
                if (formSuccess) {
                  setFormSuccess("");
                  setEmailSent(null);
                }
              }}
              placeholder={
                topicId === "abuse"
                  ? "Describe the content or account, and include the Community post link or generation ID if available…"
                  : topicId === "billing"
                  ? "Tell us what happened, including your account email and approximate charge date…"
                  : topicId === "privacy"
                  ? "Tell us about your privacy or data request…"
                  : "How can we help?"
              }
              aria-invalid={fieldErrors.message ? true : undefined}
              aria-describedby={fieldErrors.message ? "contact-message-error" : undefined}
              className={cn(INPUT_CLASS, "resize-y", fieldErrors.message && "border-red-500/60")}
              required
            />
            {fieldErrors.message && (
              <p id="contact-message-error" role="alert" className="mt-1.5 text-xs text-red-300">
                {fieldErrors.message}
              </p>
            )}
          </div>

          {/* Honeypot field for bots; real users never see or focus it. */}
          <div className="hidden" aria-hidden="true">
            <label htmlFor="contact-website">Website</label>
            <input
              id="contact-website"
              name="website"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs leading-relaxed text-muted-foreground">
              By sending a message you agree to our{" "}
              <button
                type="button"
                onClick={() => navigate("/privacy")}
                className="inline-block min-h-11 py-1 text-orange-400 underline-offset-4 hover:underline sm:min-h-0"
              >
                Privacy Policy
              </button>
              .
            </p>
            <Button
              type="submit"
              size="lg"
              disabled={submitting}
              className="min-h-12 w-full sm:w-auto"
            >
              {submitting ? (
                <InlineProgress active estimateMs={1800} />
              ) : (
                <Send className="h-4 w-4" />
              )}
              {submitting ? "Sending message…" : "Send message"}
            </Button>
          </div>
        </form>
      </Card>

      <p className="mt-5 text-center text-xs leading-relaxed text-muted-foreground/75">
        Prefer to use your own email app? Use the email draft button above. For profile changes or
        account data export/delete you can use the Account page at any time.
      </p>
    </div>
  );
}
