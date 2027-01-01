import { useEffect, useRef, useState } from "react";
import { BookOpen, Coins, LogOut, ShieldCheck } from "lucide-react";
import { InlineProgress } from "@/components/ProgressBar";
import { PageHeading } from "@/components/Shell";
import AccountHelpPanel from "@/components/account/AccountHelpPanel";
import ProfileSecurityPanel from "@/components/account/ProfileSecurityPanel";
import TokensBillingPanel from "@/components/account/TokensBillingPanel";
import { cn } from "@/lib/utils";

const ACCOUNT_TABS = [
  { id: "profile", label: "Profile & security", icon: ShieldCheck },
  { id: "tokens", label: "Tokens & billing", icon: Coins },
  { id: "help", label: "Help", icon: BookOpen },
];

const TAB_IDS = ACCOUNT_TABS.map((tab) => tab.id);

function readAccountTab() {
  const params = new URLSearchParams(window.location.search);
  const requested = params.get("tab");
  if (TAB_IDS.includes(requested)) return requested;
  // Loose pack links (and the /billing alias, normalized to this URL by the
  // router) always open the top-up tab.
  if (params.get("pack")) return "tokens";
  return "profile";
}

/**
 * One Account hub for everything that used to be split across "Billing" and
 * "Account": profile & security, tokens & billing, help, and sign out. The
 * active section is deep-linkable via /account?tab=tokens|help.
 */
export default function AccountPage({ user, config, refreshUser, onLogout }) {
  const [tab, setTab] = useState(readAccountTab);
  const [signingOut, setSigningOut] = useState(false);
  const tabRefs = useRef({});

  // Keep the hub in sync when another control navigates to /account?tab=…
  // (for example the header balance chip) while this page is already mounted.
  useEffect(() => {
    const onPop = () => setTab(readAccountTab());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const selectTab = (next) => {
    if (!TAB_IDS.includes(next)) return;
    setTab(next);
    const url = new URL(window.location.href);
    url.pathname = "/account";
    url.searchParams.delete("tab");
    if (next !== "profile") url.searchParams.set("tab", next);
    if (next !== "tokens") url.searchParams.delete("pack");
    window.history.replaceState({}, "", url.pathname + url.search + url.hash);
  };

  const handleTabKeyDown = (event, index) => {
    let nextIndex = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % ACCOUNT_TABS.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (index - 1 + ACCOUNT_TABS.length) % ACCOUNT_TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = ACCOUNT_TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextId = ACCOUNT_TABS[nextIndex].id;
    selectTab(nextId);
    tabRefs.current[nextId]?.focus();
  };

  const signOut = async () => {
    if (signingOut || typeof onLogout !== "function") return;
    setSigningOut(true);
    try {
      await onLogout();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div data-testid="account-hub" className="flex flex-col gap-3 sm:gap-6">
      <PageHeading
        eyebrow="Account"
        title="Your account"
        inlineActions
        description={<span className="max-sm:sr-only">Your profile and security, tokens and billing, and help — all in one place.</span>}
        actions={
          <button
            type="button"
            data-testid="account-signout"
            onClick={signOut}
            disabled={signingOut}
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-red-500/10 hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 disabled:opacity-60 sm:ml-1"
          >
            {signingOut ? (
              <InlineProgress active estimateMs={1800} />
            ) : (
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        }
      />

      <div className="rounded-2xl border border-border/70 bg-card/50 p-1.5">
        <div
          role="tablist"
          aria-label="Account sections"
          aria-orientation="horizontal"
          onKeyDown={(event) => {
            const index = TAB_IDS.indexOf(tab);
            if (index >= 0) handleTabKeyDown(event, index);
          }}
          className="grid min-w-0 grid-cols-3 gap-1 sm:flex"
        >
          {ACCOUNT_TABS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                ref={(node) => {
                  tabRefs.current[item.id] = node;
                }}
                type="button"
                role="tab"
                id={`account-tab-${item.id}`}
                aria-selected={active}
                aria-controls={`account-panel-${item.id}`}
                tabIndex={active ? 0 : -1}
                data-testid={`account-tab-${item.id}`}
                onClick={() => selectTab(item.id)}
                className={cn(
                  "inline-flex min-h-12 min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-center font-display text-[11px] font-semibold leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 sm:flex-1 sm:px-3 sm:text-xs",
                  active
                    ? "bg-orange-500 text-black shadow-[0_6px_20px_rgba(249,115,22,0.18)]"
                    : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
                )}
              >
                <Icon
                  className="hidden h-3.5 w-3.5 shrink-0 sm:block"
                  strokeWidth={active ? 2.4 : 2}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {tab === "profile" && (
        <div
          id="account-panel-profile"
          role="tabpanel"
          aria-labelledby="account-tab-profile"
          data-testid="account-panel-profile"
        >
          <ProfileSecurityPanel user={user} config={config} refreshUser={refreshUser} />
        </div>
      )}
      {tab === "tokens" && (
        <div
          id="account-panel-tokens"
          role="tabpanel"
          aria-labelledby="account-tab-tokens"
          data-testid="account-panel-tokens"
        >
          <TokensBillingPanel user={user} config={config} refreshUser={refreshUser} />
        </div>
      )}
      {tab === "help" && (
        <div
          id="account-panel-help"
          role="tabpanel"
          aria-labelledby="account-tab-help"
          data-testid="account-panel-help"
        >
          <AccountHelpPanel />
        </div>
      )}
    </div>
  );
}
