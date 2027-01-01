import { useEffect, useRef, useState } from "react";
import {
  Coins,
  Gift,
  ShieldCheck,

  AlertCircle,
  AlertTriangle,
  CreditCard,
  CheckCircle2,
  Clock,
  ReceiptText,
  Lock,
  Stamp,
  Sparkles,
} from "lucide-react";
import { InlineProgress } from "@/components/ProgressBar";
import TokenHistoryCard from "@/components/account/TokenHistoryCard";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api, setCsrfToken, formatDateTime, formatUsd } from "@/lib/api";
import { track } from "@/lib/analytics";
import { formatUnitPrice } from "@/lib/editor";
import { cn } from "@/lib/utils";

async function refreshCsrfToken() {
  try {
    const data = await api("/api/auth/me");
    if (data?.csrf_token) {
      setCsrfToken(data.csrf_token);
      return data.csrf_token;
    }
  } catch {
    // The original error is more useful to the user.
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

function packLabel(pack) {
  const label = String(pack?.label || "").trim();
  if (!label) return "Token pack";
  return label;
}

function statusBadge(status) {
  const styles = {
    paid: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
    pending: "border-amber-500/30 bg-amber-500/10 text-amber-300",
    expired: "border-border bg-black/40 text-muted-foreground",
    failed: "border-red-500/30 bg-red-500/10 text-red-300",
    refunded: "border-red-500/30 bg-red-500/10 text-red-300",
    partially_refunded: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  };
  const labels = {
    paid: "Paid",
    pending: "Pending",
    expired: "Expired",
    failed: "Failed",
    refunded: "Refunded",
    partially_refunded: "Partially refunded",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize",
        styles[status] || styles.expired
      )}
    >
      {labels[status] || status}
    </span>
  );
}

export default function TokensBillingPanel({ user, config, refreshUser }) {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [checkoutError, setCheckoutError] = useState(null);
  const checkoutAlert = useRef(null);
  const [buyingPack, setBuyingPack] = useState("");
  const [portalBusy, setPortalBusy] = useState(false);
  const [portalError, setPortalError] = useState("");
  const intentPack = new URLSearchParams(window.location.search).get("pack");

  const load = async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const data = await api("/api/billing/overview");
      setOverview(data);
      if (data.user) refreshUser(data.user);
      setError("");
    } catch (err) {
      if (!silent) setError(err.message || "Could not load billing information.");
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!intentPack || !overview) return undefined;
    const el = document.getElementById(`pack-${intentPack}`);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    el?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
  }, [intentPack, overview]);

  useEffect(() => {
    if (checkoutError) checkoutAlert.current?.scrollIntoView({ block: "nearest" });
  }, [checkoutError]);

  const handleBuy = async (pack) => {
    if (buyingPack) return;
    setCheckoutError(null);
    setBuyingPack(pack.id);
    track("checkout_click", {
      path: window.location.pathname,
      meta: {
        pack_id: pack.id,
        amount_usd: pack.amount_usd,
        tokens: pack.tokens,
      },
    });
    try {
      const data = await postWithCsrfRetry("/api/billing/checkout", {
        method: "POST",
        body: { pack_id: pack.id },
      });
      if (!data?.url) throw new Error("Stripe did not return a checkout URL.");
      window.location.href = data.url;
    } catch (err) {
      setCheckoutError({
        packId: pack.id,
        message: err.message || "Could not start checkout. Please try again.",
      });
      setBuyingPack("");
    }
  };

  const openPortal = async () => {
    if (portalBusy) return;
    setPortalError("");
    setPortalBusy(true);
    try {
      const data = await postWithCsrfRetry("/api/billing/portal", { method: "POST" });
      if (!data?.url) throw new Error("Stripe did not return a billing portal URL.");
      window.location.href = data.url;
    } catch (err) {
      setPortalError(err.message || "Could not open the billing portal. Please try again.");
      setPortalBusy(false);
    }
  };

  const isAdmin = !!user?.is_admin;
  const packs = overview?.packs || [];
  const purchases = overview?.purchases || [];
  const stripeEnabled = overview ? overview.stripe_enabled : config?.stripeEnabled;
  const freeLeft = user?.free_generations_remaining ?? 0;
  const freePerAccount = config?.freeGenerations ?? 2;
  const balance = user?.token_balance ?? 0;
  const sortedPacks = [...packs].sort((a, b) => a.amount_usd - b.amount_usd);
  const entryPack = sortedPacks[0] || null;
  const bestPack = sortedPacks.length
    ? sortedPacks.reduce((best, pack) =>
        pack.unit_price_usd < best.unit_price_usd ? pack : best
      )
    : null;
  const entryPrice = entryPack ? formatUnitPrice(entryPack.unit_price_usd) : "—";
  const bestPrice = bestPack ? formatUnitPrice(bestPack.unit_price_usd) : "—";
  const maxSavings = bestPack?.savings_pct ?? 0;
  const retentionDays = config?.historyRetentionDays ?? overview?.image_retention_days ?? 14;

  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
        <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
          One token per successful 8K photo. Tokens never expire. No subscription.
        </p>
        {stripeEnabled && !isAdmin ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={openPortal}
            disabled={portalBusy}
            className="min-h-11 w-full shrink-0 sm:min-h-10 sm:w-auto"
          >
            {portalBusy ? (
              <InlineProgress active estimateMs={1800} />
            ) : (
              <ReceiptText className="h-3.5 w-3.5" />
            )}
            {portalBusy ? "Opening Stripe…" : "Manage billing & invoices"}
          </Button>
        ) : null}
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3.5 py-2.5 text-sm text-red-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 break-words">{error}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => load()}
            className="min-h-11 sm:min-h-10"
          >
            Retry
          </Button>
        </div>
      )}

      {portalError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3.5 py-2.5 text-sm text-red-300"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">{portalError}</span>
        </div>
      )}

      {loading && !overview ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-32 animate-pulse rounded-2xl border border-border bg-card/60" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-3.5">
            <Card className="min-w-0 break-words rounded-2xl p-3 sm:p-4 lg:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-display text-[10px] font-medium uppercase tracking-[0.2em] text-muted-foreground">
                    Token balance
                  </p>
                  <p className="mt-2 font-display text-3xl font-bold leading-none text-white sm:text-4xl">
                    {isAdmin ? "∞" : balance}
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {isAdmin
                      ? "Admin account — unlimited tokens"
                      : `${balance} image${balance === 1 ? "" : "s"} ready to generate`}
                  </p>
                </div>
                <span aria-hidden="true" className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg border lg:inline-flex border-orange-500/30 bg-orange-500/10 text-orange-400 sm:h-10 sm:w-10 sm:rounded-xl">
                  {isAdmin ? <ShieldCheck className="h-5 w-5" /> : <Coins className="h-5 w-5" />}
                </span>
              </div>
            </Card>

            <Card className="min-w-0 break-words rounded-2xl p-3 sm:p-4 lg:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-display text-[10px] font-medium uppercase tracking-[0.2em] text-muted-foreground">
                    Free trial
                  </p>
                  <p className="mt-2 font-display text-3xl font-bold leading-none text-white sm:text-4xl">
                    {isAdmin ? "—" : `${freeLeft}`}
                    {!isAdmin && (
                      <span className="ml-1.5 font-display text-sm font-medium text-muted-foreground sm:text-base">
                        / {freePerAccount} left
                      </span>
                    )}
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {isAdmin
                      ? "Admins generate without using credits."
                      : "Trial photos include a watermark."}
                  </p>
                </div>
                <span aria-hidden="true" className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg border lg:inline-flex border-border bg-black/40 text-orange-400 sm:h-10 sm:w-10 sm:rounded-xl">
                  <Gift className="h-5 w-5" />
                </span>
              </div>
            </Card>

            <Card className="col-span-2 min-w-0 break-words rounded-2xl p-3 sm:col-span-1 sm:p-4 lg:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-display text-[10px] font-medium uppercase tracking-[0.2em] text-muted-foreground">
                    Best price per image
                  </p>
                  <p className="mt-2 font-display text-3xl font-bold leading-none text-white sm:text-4xl">
                    {bestPrice}
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {bestPack
                      ? `with the $${bestPack.amount_usd} ${packLabel(bestPack)} pack · save up to ${maxSavings}%`
                      : "volume pricing in bulk packs"}
                  </p>
                </div>
                <span aria-hidden="true" className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg border lg:inline-flex border-border bg-black/40 text-orange-400 sm:h-10 sm:w-10 sm:rounded-xl">
                  <Sparkles className="h-5 w-5" />
                </span>
              </div>
            </Card>
          </div>

          {isAdmin && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-orange-500/25 bg-orange-500/[0.06] px-4 py-3 text-sm text-orange-200">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-orange-400" />
              <p>
                You&apos;re signed in as an admin. Your account has unlimited tokens, so
                top-ups are disabled.
              </p>
            </div>
          )}

          {!stripeEnabled && !isAdmin && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/[0.06] px-4 py-3 text-sm text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div>
                <p className="font-medium">Payments are temporarily unavailable</p>
                <p className="mt-0.5 text-xs leading-relaxed text-amber-200/80">
                  Secure checkout can&apos;t be opened right now. Please try again shortly, or
                  contact{" "}
                  <a
                    href="mailto:support@8thfloorhq.com"
                    className="underline underline-offset-2 hover:text-amber-100"
                  >
                    support@8thfloorhq.com
                  </a>{" "}
                  if it keeps happening.
                </p>
              </div>
            </div>
          )}

          <section className="flex flex-col gap-3.5">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-semibold tracking-tight text-white">
                  Choose a top-up
                </h2>
                <p className="text-xs text-muted-foreground">
                  Pay securely with Stripe. Tokens appear in your balance after payment.
                </p>
              </div>
              <span className="text-xs text-zinc-400">
                {bestPrice} to {entryPrice} per photo · Prices in USD
              </span>
            </div>

            <div className="grid grid-cols-2 gap-x-3 gap-y-5 lg:grid-cols-3 xl:grid-cols-6">
              {packs.map((pack) => {
                const badge = pack.badge;
                const hasBadge = Boolean(badge);
                const isLowest = hasBadge && /lowest/i.test(String(badge));
                const buying = buyingPack === pack.id;
                const problem = checkoutError?.packId === pack.id ? checkoutError.message : "";
                return (
                  <div
                    key={pack.id}
                    id={`pack-${pack.id}`}
                    data-testid="pack-card"
                    className={cn(
                      "relative flex min-w-0 flex-col rounded-2xl border bg-card/80 px-2.5 py-3.5 transition-colors min-[370px]:px-3.5 sm:p-4",
                      intentPack === pack.id && "ring-2 ring-orange-500/60 ring-offset-2 ring-offset-black",
                      hasBadge && !isLowest
                        ? "border-orange-500/60 shadow-[0_0_35px_rgba(249,115,22,0.12)]"
                        : isLowest
                        ? "border-orange-500/40 bg-orange-500/[0.03]"
                        : "border-border hover:border-orange-500/30"
                    )}
                  >
                    {badge && (
                      <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-orange-500 px-2.5 py-0.5 font-display text-[9px] font-bold uppercase tracking-wider text-black">
                        {badge}
                      </span>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
                        {packLabel(pack)}
                      </span>
                      {hasBadge && (
                        <Sparkles className="h-3.5 w-3.5 text-orange-400" />
                      )}
                    </div>
                    <p className="mt-2 font-display text-2xl font-bold leading-none text-white sm:text-3xl">
                      ${pack.amount_usd}
                    </p>
                    <p className="mt-2.5 font-display text-sm font-semibold text-orange-400">
                      {pack.tokens.toLocaleString()} tokens
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px]">
                      <span className="font-display font-medium text-foreground">
                        {formatUnitPrice(pack.unit_price_usd)}
                      </span>
                      <span className="text-muted-foreground">/ image</span>
                      {Number(pack.savings_pct) > 0 ? (
                        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                          Save {pack.savings_pct}%
                        </span>
                      ) : (
                        <span className="text-[10px] text-muted-foreground/70">
                          entry price
                        </span>
                      )}
                    </div>
                    <div className="mt-auto pt-4">
                      <Button
                        type="button"
                        variant={hasBadge ? "default" : "outline"}
                        size="sm"
                        className="min-h-11 w-full gap-1.5 px-1.5 sm:gap-2 sm:px-3.5"
                        aria-describedby={problem ? "checkout-error" : undefined}
                        disabled={isAdmin || !stripeEnabled || !!buyingPack}
                        onClick={() => handleBuy(pack)}
                        title={
                          isAdmin
                            ? "Admin accounts have unlimited tokens"
                            : !stripeEnabled
                            ? "Stripe is not configured yet"
                            : `Top up $${pack.amount_usd} for ${pack.tokens} tokens`
                        }
                      >
                        {buying ? (
                          <InlineProgress active estimateMs={1800} />
                        ) : (
                          <CreditCard className="h-3.5 w-3.5" />
                        )}
                        {buying ? "Opening…" : `Top up $${pack.amount_usd}`}
                      </Button>
                      {problem && (
                        <p
                          id="checkout-error"
                          role="alert"
                          ref={checkoutAlert}
                          className="mt-2 scroll-mb-4 scroll-mt-4 break-words text-xs leading-relaxed text-red-300"
                        >
                          {problem}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
              <Lock className="mt-0.5 h-3 w-3 shrink-0 text-orange-400/80" />
              <span>
                Packs are prepaid: bigger packs buy more tokens at a lower price per image (up to{" "}
                {maxSavings}% cheaper than{" "}
                {entryPack ? `the $${entryPack.amount_usd} ${packLabel(entryPack)}` : "the entry"} pack).
                Tokens never expire and are only
                consumed when an image is successfully generated — failed generations are
                refunded automatically.
              </span>
            </p>
          </section>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                icon: Gift,
                title: freePerAccount > 0 ? `Up to ${freePerAccount} free ${freePerAccount === 1 ? "enhancement" : "enhancements"}` : "Free trial unavailable",
                body: freePerAccount > 0
                  ? "Free trial photos include the image.8thfloorhq.com watermark. Limits apply per account, device and network."
                  : "Free trials are currently unavailable. You can use a prepaid pack to enhance photos.",
              },
              {
                icon: Stamp,
                title: "Clean 8K photos",
                body: "New paid photos come without the 8image watermark. Use Brand in the editor to add your own text or logo.",
              },
              {
                icon: CheckCircle2,
                title: "Failed images are refunded",
                body: "If Kie.ai cannot produce your image, your token (or free credit) is restored automatically.",
              },
              {
                icon: Clock,
                title: `Images available for ${retentionDays} days`,
                body: `Paid and admin results keep the full-resolution original and 8K PNG on 8image for ${retentionDays} days, then they are deleted automatically (free trial results stay on Kie only). Approved Community posts are kept permanently.`,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="min-w-0 break-words rounded-2xl border border-border/70 bg-card/50 p-3.5"
                >
                  <div className="flex items-center gap-2">
                    <Icon className="h-3.5 w-3.5 text-orange-400" />
                    <p className="font-display text-xs font-semibold text-foreground">
                      {item.title}
                    </p>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                    {item.body}
                  </p>
                </div>
              );
            })}
          </div>

          <section className="overflow-hidden rounded-2xl border border-border bg-card/70">
            <div className="flex items-center justify-between gap-3 border-b border-border/70 px-4 py-3.5">
              <div className="flex items-center gap-2">
                <ReceiptText className="h-4 w-4 text-orange-400" />
                <h2 className="font-display text-sm font-semibold text-white">
                  Top-up history
                </h2>
              </div>
              <span className="font-display text-[11px] text-muted-foreground">
                {purchases.length} purchase{purchases.length === 1 ? "" : "s"}
              </span>
            </div>

            {purchases.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
                <ReceiptText className="h-6 w-6 text-muted-foreground/50" />
                <p className="text-sm text-muted-foreground">No top-ups yet.</p>
                <p className="text-xs text-muted-foreground/70">
                  Your Stripe receipts and token top-ups will appear here.
                </p>
              </div>
            ) : (
              <>
              <p className="border-b border-border/60 px-4 py-2 text-[11px] text-muted-foreground md:hidden">
                Swipe the table sideways to see all columns.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[580px] text-left text-xs">
                  <thead className="border-b border-border/60 text-[10px] uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Date</th>
                      <th className="px-4 py-2.5 font-medium">Pack</th>
                      <th className="px-4 py-2.5 font-medium">Amount</th>
                      <th className="px-4 py-2.5 font-medium">Tokens</th>
                      <th className="px-4 py-2.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {purchases.map((p) => (
                      <tr key={p.id} className="border-b border-border/30 last:border-0">
                        <td className="px-4 py-3 text-muted-foreground">
                          {formatDateTime(p.paid_at || p.created_at)}
                        </td>
                        <td className="px-4 py-3 font-display font-medium text-foreground">
                          {p.pack_id?.startsWith("pack_")
                            ? `$${p.pack_id.replace("pack_", "")} top-up`
                            : p.pack_id}
                        </td>
                            <td className="px-4 py-3 tabular-nums text-foreground">
                              {formatUsd(p.amount_cents)}
                              {p.tax_cents > 0 && (
                                <p className="text-[10px] text-muted-foreground">
                                  + {formatUsd(p.tax_cents)} tax
                                </p>
                              )}
                              {p.refunded_cents > 0 && (
                                <p className="text-[10px] text-red-300">
                                  − {formatUsd(p.refunded_cents)} refunded
                                </p>
                              )}
                            </td>
                        <td className="px-4 py-3 tabular-nums text-orange-400">
                          +{p.tokens}
                        </td>
                        <td className="px-4 py-3">{statusBadge(p.status)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </section>

          <TokenHistoryCard user={user} />
        </>
      )}

      <p className="flex items-center justify-center gap-1.5 text-center font-display text-[11px] text-muted-foreground/70">
        <Clock className="h-3 w-3" />
        Prices in USD. {overview?.tax_enabled ? "Sales tax is calculated at checkout where applicable. " : ""}
        Need help with a payment? Contact support@8thfloorhq.com
      </p>
    </div>
  );
}
