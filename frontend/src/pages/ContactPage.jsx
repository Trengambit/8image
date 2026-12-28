import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  CreditCard,
  Flag,
  LifeBuoy,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { API_SUPPORT_EMAIL } from "@/lib/constants";
import { track } from "@/lib/analytics";
import { navigate } from "@/lib/api";
import { cn } from "@/lib/utils";

const SUPPORT_EMAIL = API_SUPPORT_EMAIL;

const TOPICS = [
  {
    id: "general",
    icon: LifeBuoy,
    title: "General support",
    subject: "8image support request",
    body: "Hi 8image team,\n\nI need help with:\n\n(Describe the issue)\n\nAccount email: \n",
    description:
      "Questions about an enhancement, your history, downloads, the editor or how tokens work.",
  },
  {
    id: "abuse",
    icon: Flag,
    title: "Report abuse or illegal content",
    subject: "8image abuse report",
    body: "Hi 8image trust & safety team,\n\nI am reporting:\n\n(Describe the content or account)\n\nGeneration ID or link (if available): \nAccount email (if known): \n",
    description:
      "Report content that violates our Acceptable Use Policy, impersonation, or non-consensual imagery.",
    tone: "danger",
  },
  {
    id: "billing",
    icon: CreditCard,
    title: "Billing, refunds & account access",
    subject: "8image billing request",
    body: "Hi 8image team,\n\nI need help with:\n\n(Describe the billing or account issue)\n\nAccount email: \nStripe receipt or approximate charge date: \n",
    description:
      "Duplicate or accidental charges, refunds, missing tokens, password reset or sign-in trouble.",
  },
  {
    id: "privacy",
    icon: ShieldCheck,
    title: "Privacy & data requests",
    subject: "8image privacy request",
    body: "Hi 8image team,\n\nI have a privacy request:\n\n(Describe the request)\n\nAccount email: \n",
    description:
      "Data access or deletion questions. You can also export or delete your data yourself from the Account page.",
  },
];

function mailto(topic) {
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
    topic.subject
  )}&body=${encodeURIComponent(topic.body)}`;
}

export default function ContactPage({ forcedTopic = "general" }) {
  const [topicId, setTopicId] = useState(forcedTopic);
  const [copied, setCopied] = useState(false);
  const topic = TOPICS.find((t) => t.id === topicId) || TOPICS[0];

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requested = params.get("topic");
    if (requested && TOPICS.some((t) => t.id === requested)) setTopicId(requested);
  }, []);

  const copyEmail = async () => {
    try {
      await navigator.clipboard.writeText(SUPPORT_EMAIL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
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
          Email us and we&apos;ll get back to you, usually within 1–2 business days. Choose a
          topic below to open your mail app with the right details pre-filled.
        </p>
      </div>

      <div className="mt-7 rounded-2xl border border-border bg-card/70 p-4 sm:p-5">
        <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-orange-500/25 bg-orange-500/10 text-orange-400">
              <Mail className="h-4 w-4" />
            </span>
            <div>
              <p className="font-display text-sm font-semibold text-white">Email support</p>
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                onClick={() => track("contact_click", { path: window.location.pathname, meta: { topic: topicId } })}
                className="inline-flex min-h-9 items-center text-sm text-orange-400 underline-offset-4 hover:underline"
              >
                {SUPPORT_EMAIL}
              </a>
            </div>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={copyEmail}>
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
                onClick={() => setTopicId(item.id)}
                className="flex items-start gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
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
                ? "Include the generation ID or link, the account involved if known, and a short description. For CSAM or immediate threats, contact local emergency services first."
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
            className="inline-flex h-11 w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-white px-4 font-display text-xs font-semibold text-black transition-colors hover:bg-white/90 sm:w-auto"
          >
            <Mail className="h-3.5 w-3.5" />
            Open email draft
          </a>
        </div>
        {topicId === "abuse" && (
          <p className="mt-3 flex items-start gap-2 rounded-xl border border-red-500/25 bg-red-500/[0.05] px-3 py-2.5 text-[11px] leading-relaxed text-red-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
            We review abuse reports promptly and may suspend accounts or remove access. You
            can also read our{" "}
            <button
              type="button"
              onClick={() => navigate("/acceptable-use")}
              className="inline-block py-1 underline underline-offset-2 hover:text-white"
            >
              Acceptable Use Policy
            </button>
            .
          </p>
        )}
      </div>

      <p className="mt-5 text-center text-[11px] leading-relaxed text-muted-foreground/75">
        This page opens your own email app — messages aren&apos;t stored on 8image. For
        account data export or deletion you can use the Account page at any time.
      </p>
    </div>
  );
}
