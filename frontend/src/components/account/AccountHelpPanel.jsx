import { BookOpen, CreditCard, Flag, Mail } from "lucide-react";
import { API_SUPPORT_EMAIL } from "@/lib/constants";
import { navigate } from "@/lib/api";

const HELP_CARDS = [
  {
    href: "/help",
    icon: BookOpen,
    title: "Help & tutorials",
    body: "The full field guide: step-by-step chapters, demo videos, transcripts, every button explained, and FAQs.",
    action: "Open the help hub",
  },
  {
    href: "/help#pricing",
    icon: CreditCard,
    title: "Pricing & account help",
    body: "Tokens, free-trial limits, prepaid packs, receipts, refunds, password changes and account data.",
    action: "Read pricing & account",
  },
  {
    href: "/contact",
    icon: Mail,
    title: "Contact support",
    body: "A question about an image, a payment or your account? Send us a message and include your account email.",
    action: "Contact support",
  },
  {
    href: "/report-abuse",
    icon: Flag,
    title: "Report a problem",
    body: "Report public gallery content, an infringing upload or a safety concern so we can review it.",
    action: "Report abuse",
  },
];

function HelpLinkCard({ card }) {
  const Icon = card.icon;
  return (
    <a
      href={card.href}
      onClick={(event) => {
        event.preventDefault();
        navigate(card.href);
      }}
      className="group flex min-w-0 flex-col rounded-2xl border border-border/70 bg-card/60 p-4 text-left transition-colors hover:border-orange-500/50 hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 sm:p-5"
    >
      <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-orange-500/30 bg-orange-500/10 text-orange-400">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <h2 className="mt-3 font-display text-base font-semibold text-white">{card.title}</h2>
      <p className="mt-1.5 flex-1 text-xs leading-relaxed text-muted-foreground">{card.body}</p>
      <span className="mt-3 inline-flex items-center gap-1.5 font-display text-xs font-semibold text-orange-400 group-hover:text-orange-300">
        {card.action}
        <span aria-hidden="true">→</span>
      </span>
    </a>
  );
}

export default function AccountHelpPanel() {
  return (
    <div data-testid="account-help" className="flex flex-col gap-4">
      <div>
        <h2 className="font-display text-lg font-semibold tracking-tight text-white">
          How can we help?
        </h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Start with the guide, or contact us directly. For anything about a specific image or
          payment, include your account email and the approximate time.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {HELP_CARDS.map((card) => (
          <HelpLinkCard key={card.href} card={card} />
        ))}
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground">
        Prefer email? Write to{" "}
        <a
          href={`mailto:${API_SUPPORT_EMAIL}`}
          className="font-medium text-orange-300 underline decoration-orange-500/40 underline-offset-4 hover:text-orange-200"
        >
          {API_SUPPORT_EMAIL}
        </a>
        . We aim to reply within 1–2 business days.
      </p>
    </div>
  );
}
