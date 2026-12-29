import { useEffect, useState } from "react";
import {
  ShieldCheck,
  Users,
  Image as ImageIcon,
  DollarSign,
  Coins,
  Activity,
  Server,
  TrendingUp,
  Search,
  Plus,
  Minus,
  Ban,
  CheckCircle2,
  X,

  AlertCircle,
  RefreshCw,
  Download,
  Clock,
  Wallet,
  BarChart3,
  ReceiptText,
  ChevronLeft,
  ChevronRight,
  Stamp,
  Maximize2,
  Zap,
  Info,
  ScrollText,
  KeyRound,
  Copy,
  Check,
  RotateCcw,
  ShieldAlert,
  Eye,
  UserPlus,
  Images,
  GalleryHorizontal,
  ZoomIn,
} from "lucide-react";
import { InlineProgress } from "@/components/ProgressBar";
import { PageHeading } from "@/components/Shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Modal } from "@/components/Modal";
import { ShowcaseAdminPanel } from "@/components/ShowcaseAdminPanel";
import { LandingDemoAdminPanel } from "@/components/LandingDemoAdminPanel";
import { DetailSpotlightAdminPanel } from "@/components/DetailSpotlightAdminPanel";
import {
  api,
  formatDateTime,
  formatDuration,
  formatUsd,
  formatBytes,
  setCsrfToken,
} from "@/lib/api";
import { formatUnitPrice } from "@/lib/editor";
import { cn } from "@/lib/utils";

const INPUT =
  "w-full rounded-xl border border-border bg-black/50 px-3 py-2 text-sm text-white placeholder:text-muted-foreground/60 outline-none transition-colors focus:border-orange-500/60 focus:ring-2 focus:ring-orange-500/20";
const SELECT =
  "h-9 rounded-xl border border-border bg-black/50 px-3 text-xs text-foreground outline-none transition-colors focus:border-orange-500/60";

const TABS = [
  { id: "overview", label: "Overview", icon: BarChart3 },
  { id: "users", label: "Users", icon: Users },
  { id: "generations", label: "Generations", icon: ImageIcon },
  { id: "showcase", label: "Public gallery", icon: Images },
  { id: "landing-demo", label: "Landing demo", icon: GalleryHorizontal },
  { id: "landing-details", label: "Detail spotlights", icon: ZoomIn },
  { id: "purchases", label: "Purchases", icon: ReceiptText },
  { id: "analytics", label: "Analytics", icon: TrendingUp },
  { id: "security", label: "Security", icon: KeyRound },
];

const PROVIDER_LABELS = {
  password: "Email",
  google: "Google",
  github: "GitHub",
  x: "X",
  tiktok: "TikTok",
  facebook: "Facebook",
  instagram: "Instagram",
};

const MODE_STYLES = {
  free: "border-orange-500/30 bg-orange-500/10 text-orange-300",
  paid: "border-sky-500/30 bg-sky-500/10 text-sky-300",
  admin: "border-purple-500/30 bg-purple-500/10 text-purple-300",
};
const MODE_LABELS = { free: "Free trial", paid: "Paid", admin: "Admin" };

const STATUS_STYLES = {
  success: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  failed: "border-red-500/30 bg-red-500/10 text-red-300",
  processing: "border-amber-500/30 bg-amber-500/10 text-amber-300",
};

function Pill({ children, className }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-medium",
        className || "border-border bg-black/40 text-muted-foreground"
      )}
    >
      {children}
    </span>
  );
}

function StatCard({ label, value, sub, icon: Icon, accent = "orange" }) {
  const accents = {
    orange: "border-orange-500/25 bg-orange-500/10 text-orange-400",
    emerald: "border-emerald-500/25 bg-emerald-500/10 text-emerald-400",
    sky: "border-sky-500/25 bg-sky-500/10 text-sky-400",
    purple: "border-purple-500/25 bg-purple-500/10 text-purple-400",
    neutral: "border-border bg-black/40 text-muted-foreground",
  };
  return (
    <Card className="rounded-2xl p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            {label}
          </p>
          <p className="mt-2 truncate font-display text-2xl font-bold leading-none text-white sm:text-3xl">
            {value}
          </p>
          {sub && (
            <p className="mt-2 text-[11px] leading-snug text-muted-foreground">{sub}</p>
          )}
        </div>
        <span
          className={cn(
            "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border",
            accents[accent] || accents.orange
          )}
        >
          <Icon className="h-4 w-4" />
        </span>
      </div>
    </Card>
  );
}

function Pagination({ page, limit, total, hasMore, onPage, loading }) {
  if (!total) return null;
  const start = (page - 1) * limit + 1;
  const end = Math.min(total, page * limit);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-3.5 py-3 text-xs text-muted-foreground">
      <span>
        Showing <strong className="font-medium text-foreground">{start}</strong>–
        <strong className="font-medium text-foreground">{end}</strong> of{" "}
        <strong className="font-medium text-foreground">{total}</strong>
      </span>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page <= 1 || loading}
          onClick={() => onPage(page - 1)}
        >
          <ChevronLeft className="h-3.5 w-3.5" /> Prev
        </Button>
        <span className="font-display tabular-nums text-[11px]">Page {page}</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!hasMore || loading}
          onClick={() => onPage(page + 1)}
        >
          Next <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}

function ErrorBar({ message, onRetry }) {
  if (!message) return null;
  return (
    <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3.5 py-2.5 text-sm text-red-300">
      <AlertCircle className="h-4 w-4 shrink-0" />
      <span className="flex-1">{message}</span>
      {onRetry && (
        <Button type="button" variant="ghost" size="sm" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

function LoadingBlock({ label = "Loading…" }) {
  return (
    <div className="flex items-center justify-center gap-2 rounded-2xl border border-border bg-card/50 px-4 py-14 text-sm text-muted-foreground">
      <InlineProgress active estimateMs={1800} />
      {label}
    </div>
  );
}

function TokenModal({ state, currentBalance, onClose, onSaved }) {
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setAmount("");
    setReason("");
    setError("");
    setSubmitting(false);
  }, [state]);

  const open = !!state;
  const target = state?.user;
  const mode = state?.mode || "add";
  const isAdd = mode === "add";
  const parsed = Number.parseInt(amount, 10);
  const valid = Number.isInteger(parsed) && parsed > 0 && parsed <= 1000000;
  const tooMany = !isAdd && valid && parsed > currentBalance;

  const submit = async (e) => {
    e.preventDefault();
    if (!valid || tooMany || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const data = await api(`/api/admin/users/${target.id}/tokens`, {
        method: "POST",
        body: { delta: isAdd ? parsed : -parsed, reason: reason.trim() },
      });
      onSaved(data.user);
    } catch (err) {
      setError(err.message || "Token adjustment failed.");
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={submitting ? undefined : onClose}
      title={target ? `${isAdd ? "Add tokens" : "Remove tokens"} — ${target.name || target.email}` : ""}
      subtitle={
        target
          ? `${target.email} · current balance: ${target.token_balance} token${
              target.token_balance === 1 ? "" : "s"
            }`
          : ""
      }
    >
      {target && (
        <form onSubmit={submit} className="space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs text-red-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          <div>
            <label
              htmlFor="token-amount"
              className="mb-1.5 block text-xs font-medium text-muted-foreground"
            >
              Number of tokens
            </label>
            <input
              id="token-amount"
              type="number"
              min="1"
              step="1"
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 5"
              className={INPUT}
              autoFocus
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[1, 2, 5, 10, 25, 50].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setAmount(String(n))}
                  disabled={!isAdd && n > currentBalance}
                  className="inline-flex min-h-10 items-center justify-center rounded-lg border border-border bg-black/40 px-3 py-1 font-display text-[11px] text-muted-foreground transition-colors hover:border-orange-500/50 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-35"
                >
                  {isAdd ? "+" : "−"}
                  {n}
                </button>
              ))}
              {!isAdd && currentBalance > 0 && (
                <button
                  type="button"
                  onClick={() => setAmount(String(currentBalance))}
                  className="inline-flex min-h-10 items-center justify-center rounded-lg border border-border bg-black/40 px-3 py-1 font-display text-[11px] text-muted-foreground transition-colors hover:border-orange-500/50 hover:text-foreground"
                >
                  All ({currentBalance})
                </button>
              )}
            </div>
            {tooMany && (
              <p className="mt-2 text-[11px] text-red-300">
                This user only has {currentBalance} token{currentBalance === 1 ? "" : "s"}.
              </p>
            )}
          </div>
          <div>
            <label
              htmlFor="token-reason"
              className="mb-1.5 block text-xs font-medium text-muted-foreground"
            >
              Reason <span className="opacity-60">(optional, recorded in ledger)</span>
            </label>
            <input
              id="token-reason"
              type="text"
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={isAdd ? "e.g. goodwill credit" : "e.g. refund adjustment"}
              className={INPUT}
            />
          </div>
          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={isAdd ? "default" : "destructive"}
              disabled={!valid || tooMany || submitting}
            >
              {submitting ? (
                <InlineProgress active estimateMs={1800} />
              ) : isAdd ? (
                <Plus className="h-4 w-4" />
              ) : (
                <Minus className="h-4 w-4" />
              )}
              {submitting
                ? "Saving…"
                : `${isAdd ? "Add" : "Remove"} ${valid ? parsed : ""} token${
                    valid && parsed === 1 ? "" : "s"
                  }`}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function ImageLightbox({ item, onClose }) {
  useEffect(() => {
    if (!item) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [item, onClose]);

  if (!item) return null;
  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/95 p-3 backdrop-blur-sm sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close image preview"
        className="absolute right-3 top-3 z-10 inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/70 text-white transition-colors hover:border-orange-500/60 hover:text-orange-400 sm:right-5 sm:top-5"
      >
        <X className="h-5 w-5" />
      </button>
      <div
        className="flex max-h-full w-full max-w-6xl flex-col items-center gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <img
          src={item.thumb_url || item.file_url}
          alt="Generated result"
          onError={(e) => {
            const img = e.currentTarget;
            if (item.thumb_url && !img.dataset.retried) {
              img.dataset.retried = "1";
              img.src = `${item.thumb_url}?generate=1`;
            } else if (item.file_url && !img.dataset.fallback) {
              img.dataset.fallback = "1";
              img.src = item.file_url;
            }
          }}
          className="max-h-[80vh] w-auto max-w-full rounded-lg object-contain shadow-2xl"
        />
        <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{item.user_email}</span>
          <span>·</span>
          <span>{MODE_LABELS[item.mode] || item.mode}</span>
          <span>·</span>
          <span>{item.watermark ? "Watermarked" : "No watermark"}</span>
          <span>·</span>
          <span>{formatDateTime(item.created_at)}</span>
          {item.download_url && (
            <a
              href={item.download_url}
              download
              className="ml-1 inline-flex items-center gap-1.5 rounded-full border border-orange-500/40 bg-orange-500/10 px-3 py-1 font-medium text-orange-300 transition-colors hover:bg-orange-500/20"
            >
              <Download className="h-3.5 w-3.5" /> Download PNG
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

const TX_LABELS = {
  generation: "Image generated",
  free_generation: "Free trial",
  refund: "Refund",
  free_refund: "Free credit restored",
  admin_credit: "Admin credit",
  admin_debit: "Admin debit",
  purchase: "Token top-up",
  showcase_reward: "Public gallery reward",
};

function UserLedgerModal({ target, onClose }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!target) return;
    setPage(1);
    setData(null);
    setError("");
  }, [target]);

  useEffect(() => {
    if (!target) return undefined;
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const result = await api(
          `/api/admin/users/${target.id}/transactions?limit=25&page=${page}`
        );
        if (!cancelled) {
          setData(result);
          setError("");
        }
      } catch (err) {
        if (!cancelled) setError(err.message || "Could not load the token ledger.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [target, page, reloadKey]);

  return (
    <Modal
      open={!!target}
      onClose={onClose}
      title={target ? `Token ledger — ${target.name || target.email}` : ""}
      subtitle={
        target
          ? `${target.email} · balance ${target.unlimited_tokens ? "∞" : target.token_balance}`
          : ""
      }
      className="max-w-2xl"
      bodyClassName="p-0"
    >
      {target && (
        <div>
          {error && (
            <div className="flex items-center gap-2 border-b border-red-500/20 bg-red-500/5 px-4 py-2.5 text-xs text-red-300">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span className="flex-1">{error}</span>
              <button
                type="button"
                onClick={() => setReloadKey((k) => k + 1)}
                className="underline"
              >
                Retry
              </button>
            </div>
          )}
          {loading && !data ? (
            <div className="flex items-center justify-center gap-2 px-4 py-12 text-sm text-muted-foreground">
              <InlineProgress active estimateMs={1800} /> Loading ledger…
            </div>
          ) : data?.transactions?.length ? (
            <>
              <div className="max-h-[55vh] divide-y divide-border/40 overflow-y-auto">
                {data.transactions.map((tx) => (
                  <div key={tx.id} className="flex items-start justify-between gap-4 px-4 py-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-medium text-foreground">
                          {TX_LABELS[tx.type] || tx.type}
                        </span>
                        {tx.actor_user_id && <Pill>by admin #{tx.actor_user_id}</Pill>}
                        {tx.generation_id && (
                          <Pill>gen {String(tx.generation_id).slice(0, 8)}</Pill>
                        )}
                        {tx.purchase_id && <Pill>purchase #{tx.purchase_id}</Pill>}
                      </div>
                      {tx.reason && (
                        <p className="mt-1 break-words text-[11px] leading-relaxed text-muted-foreground">
                          {tx.reason}
                        </p>
                      )}
                      <p className="mt-1 text-[10px] text-muted-foreground/70">
                        {formatDateTime(tx.created_at)}
                        {tx.balance_after !== null && tx.balance_after !== undefined
                          ? ` · balance after ${tx.balance_after}`
                          : ""}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 font-display text-sm font-semibold tabular-nums",
                        tx.delta > 0
                          ? "text-emerald-300"
                          : tx.delta < 0
                          ? "text-orange-300"
                          : "text-muted-foreground"
                      )}
                    >
                      {tx.delta > 0 ? `+${tx.delta}` : tx.delta < 0 ? `−${Math.abs(tx.delta)}` : "Free"}
                    </span>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-border/60 px-4 py-2.5 text-[11px] text-muted-foreground">
                <span>
                  Page {data.page} · {data.total} entr{data.total === 1 ? "y" : "ies"}
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page <= 1 || loading}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Prev
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!data.has_more || loading}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="px-4 py-12 text-center text-sm text-muted-foreground">
              No token transactions for this account yet.
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function RefundModal({ target, onClose, onDone }) {
  const [reason, setReason] = useState("");
  const [revokeTokens, setRevokeTokens] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setReason("");
    setRevokeTokens(true);
    setSubmitting(false);
    setError("");
  }, [target]);

  if (!target) return null;
  const paidTotal = target.amount_cents + (target.tax_cents || 0);
  const remaining = Math.max(0, paidTotal - (target.refunded_cents || 0));

  const submit = async (e) => {
    e.preventDefault();
    if (submitting || remaining <= 0) return;
    setSubmitting(true);
    setError("");
    try {
      const data = await api(`/api/admin/purchases/${target.id}/refund`, {
        method: "POST",
        body: { reason: reason.trim(), revoke_tokens: revokeTokens },
      });
      onDone(data);
    } catch (err) {
      setError(err.message || "Stripe could not process the refund.");
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={!!target}
      onClose={submitting ? undefined : onClose}
      title={`Refund purchase #${target.id}`}
      subtitle={`${target.user_email} · ${target.pack_id} · ${formatUsd(paidTotal)}${
        target.tax_cents > 0 ? ` (incl. ${formatUsd(target.tax_cents)} tax)` : ""
      }`}
    >
      <form onSubmit={submit} className="space-y-4">
        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs text-red-300">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        <div className="rounded-xl border border-border/70 bg-black/30 p-3 text-xs">
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">Refund amount</span>
            <span className="font-display font-semibold tabular-nums text-white">
              {formatUsd(remaining)}
            </span>
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
            The full remaining purchase price (including any tax) is refunded to the original
            payment method through Stripe. Stripe typically takes 5–10 business days to show the
            credit.
          </p>
        </div>
        <div>
          <label
            htmlFor="refund-reason"
            className="mb-1.5 block text-xs font-medium text-muted-foreground"
          >
            Reason <span className="opacity-60">(internal note + Stripe metadata)</span>
          </label>
          <input
            id="refund-reason"
            type="text"
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. duplicate purchase — customer requested"
            className={INPUT}
            autoFocus
          />
        </div>
        <label className="flex items-start gap-2 rounded-xl border border-border/70 bg-black/30 px-3 py-2.5 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={revokeTokens}
            onChange={(e) => setRevokeTokens(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-orange-500"
          />
          <span>
            Remove unused tokens from this purchase (up to {target.tokens.toLocaleString()}) from
            the customer&apos;s current balance. Tokens already spent cannot be clawed back.
          </span>
        </label>
        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <Button type="button" variant="ghost" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" variant="destructive" disabled={submitting || remaining <= 0}>
            {submitting ? (
              <InlineProgress active estimateMs={1800} />
            ) : (
              <RotateCcw className="h-4 w-4" />
            )}
            {submitting ? "Refunding…" : `Refund ${formatUsd(remaining)} via Stripe`}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function AdminAnalytics() {
  const [days, setDays] = useState(30);
  const [reloadKey, setReloadKey] = useState(0);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api(`/api/admin/analytics?days=${days}`)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setError("");
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.message || "Could not load analytics.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [days, reloadKey]);

  const funnel = data?.funnel;
  const visitors = data?.visitors;
  const daily = data?.daily || [];
  const maxDay = Math.max(
    1,
    ...daily.map((day) => Math.max(day.signups, day.generations, day.purchases))
  );
  const maxFunnel = Math.max(
    1,
    visitors?.unique || 0,
    funnel?.signups || 0,
    funnel?.generated || 0,
    funnel?.paid || 0
  );
  const pct = (value) =>
    value === null || value === undefined ? "—" : `${Number(value).toFixed(1)}%`;
  const shortDate = (iso) => {
    if (!iso) return "";
    const [, month, day] = iso.split("-");
    return `${Number(month)}/${Number(day)}`;
  };
  const stages = funnel
    ? [
        {
          label: "Visitors",
          value: visitors?.unique || 0,
          sub: `${visitors?.page_views || 0} page views · ${visitors?.landing_views || 0} landing views`,
          color: "bg-sky-500",
        },
        {
          label: "Signups",
          value: funnel.signups,
          sub: `${pct(funnel.visitor_to_signup_pct)} of tracked visitors · ${funnel.verified} verified email`,
          color: "bg-orange-500",
        },
        {
          label: "Generated an image",
          value: funnel.generated,
          sub: `${pct(funnel.signup_to_generated_pct)} of signups · ${funnel.tried_generation} tried`,
          color: "bg-amber-500",
        },
        {
          label: "Paid",
          value: funnel.paid,
          sub: `${pct(funnel.generated_to_paid_pct)} of generators · ${pct(funnel.signup_to_paid_pct)} of signups`,
          color: "bg-emerald-500",
        },
      ]
    : [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <PageHeading
            eyebrow="Marketing"
            title="Conversion analytics"
            description="First-party, cookie-less funnel from visit to signup to paid. No third-party scripts, no raw IP addresses, no ad tracking."
          />
        </div>
        <div className="flex items-center gap-1 rounded-xl border border-border bg-card/60 p-1">
          {[7, 30, 90].map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setDays(value)}
              className={cn(
                "inline-flex min-h-10 items-center justify-center rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                days === value
                  ? "bg-orange-500/15 text-orange-400"
                  : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
              )}
            >
              {value}d
            </button>
          ))}
        </div>
      </div>

      {data && !data.tracking_enabled && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] px-3.5 py-2.5 text-xs text-amber-200">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>
            Event tracking is currently disabled (<code className="font-mono">ANALYTICS_ENABLED=0</code>).
            Funnel numbers below still come from accounts, generations and purchases.
          </span>
        </div>
      )}

      {error && <ErrorBar message={error} onRetry={() => setReloadKey((k) => k + 1)} />}
      {loading && !data ? (
        <LoadingBlock label="Loading analytics…" />
      ) : data && funnel ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Unique visitors"
              value={(visitors?.unique || 0).toLocaleString()}
              sub={`${(visitors?.page_views || 0).toLocaleString()} page views · ${(visitors?.landing_views || 0).toLocaleString()} on landing`}
              icon={Eye}
              accent="sky"
            />
            <StatCard
              label="Signups"
              value={funnel.signups.toLocaleString()}
              sub={`${funnel.verified} verified email · ${pct(funnel.visitor_to_signup_pct)} of tracked visitors`}
              icon={UserPlus}
            />
            <StatCard
              label="Activated (generated)"
              value={funnel.generated.toLocaleString()}
              sub={`${funnel.tried_generation} tried · ${pct(funnel.signup_to_generated_pct)} of signups`}
              icon={ImageIcon}
              accent="orange"
            />
            <StatCard
              label="Paying customers"
              value={funnel.paid.toLocaleString()}
              sub={`${pct(funnel.signup_to_paid_pct)} of signups · net ${formatUsd(funnel.revenue_cents)}`}
              icon={Wallet}
              accent="emerald"
            />
          </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.15fr_0.85fr]">
            <Card className="rounded-2xl p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold text-white">
                    Signup-to-paid funnel
                  </h3>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Accounts created in the last {days} days, excluding admins.
                  </p>
                </div>
                <TrendingUp className="h-4 w-4 text-orange-400" />
              </div>
              <div className="mt-5 space-y-4">
                {stages.map((stage) => (
                  <div key={stage.label}>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-display text-xs font-medium text-foreground">
                        {stage.label}
                      </span>
                      <span className="font-display text-sm font-bold tabular-nums text-white">
                        {stage.value.toLocaleString()}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-black/50">
                      <div
                        className={cn("h-full rounded-full transition-all", stage.color)}
                        style={{
                          width: `${stage.value > 0 ? Math.max(3, (stage.value / maxFunnel) * 100) : 0}%`,
                        }}
                      />
                    </div>
                    <p className="mt-1 text-[10px] text-muted-foreground">{stage.sub}</p>
                  </div>
                ))}
              </div>
              <p className="mt-4 border-t border-border/60 pt-3 text-[11px] leading-relaxed text-muted-foreground">
                Visitors are unique local browser IDs counted only when they allow
                analytics; signups, generations and payments always come from the
                database, so the funnel stays accurate even with ad blockers. Net revenue
                is top-up subtotal minus refunds for this signup cohort.
              </p>
            </Card>

            <Card className="rounded-2xl p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold text-white">
                    Daily activity
                  </h3>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    New signups, successful generations and paid purchases.
                  </p>
                </div>
                <Activity className="h-4 w-4 text-orange-400" />
              </div>
              <div className="mt-4 flex items-center gap-3 text-[10px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-sm bg-sky-500" /> Signups
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-sm bg-orange-500" /> Generations
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-sm bg-emerald-500" /> Purchases
                </span>
              </div>
              <div className="mt-3 flex h-32 items-end gap-[2px] border-b border-border/60 pb-1">
                {daily.map((day) => (
                  <div
                    key={day.date}
                    title={`${day.date}: ${day.visitors} visitors, ${day.signups} signups, ${day.generations} images, ${day.purchases} purchases (${formatUsd(day.revenue_cents)})`}
                    className="flex h-full min-w-0 flex-1 items-end justify-center gap-[1px]"
                  >
                    {[
                      [day.signups, "bg-sky-500"],
                      [day.generations, "bg-orange-500"],
                      [day.purchases, "bg-emerald-500"],
                    ].map(([value, color], index) => (
                      <div
                        key={index}
                        className={cn("w-1/3 max-w-[5px] rounded-t-sm", color)}
                        style={{
                          height: value > 0 ? `${Math.max(5, (value / maxDay) * 100)}%` : "0%",
                        }}
                      />
                    ))}
                  </div>
                ))}
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[10px] text-muted-foreground">
                <span>{shortDate(daily[0]?.date)}</span>
                <span>{shortDate(daily[Math.floor(daily.length / 2)]?.date)}</span>
                <span>{shortDate(daily[daily.length - 1]?.date)}</span>
              </div>
              <div className="mt-4 border-t border-border/60 pt-3 text-[11px] text-muted-foreground">
                This period:{" "}
                <span className="text-foreground">
                  {daily.reduce((sum, day) => sum + day.signups, 0)}
                </span>{" "}
                signups ·{" "}
                <span className="text-foreground">
                  {daily.reduce((sum, day) => sum + day.generations, 0)}
                </span>{" "}
                images ·{" "}
                <span className="text-foreground">
                  {formatUsd(daily.reduce((sum, day) => sum + day.revenue_cents, 0))}
                </span>{" "}
                top-ups
              </div>
            </Card>
          </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.25fr_0.75fr]">
            <Card className="overflow-hidden rounded-2xl">
              <div className="flex items-center justify-between gap-2 border-b border-border/70 px-4 py-3.5">
                <div>
                  <h3 className="font-display text-sm font-semibold text-white">
                    Signups by source
                  </h3>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    First-touch UTM source, external referrer or direct.
                  </p>
                </div>
                <Users className="h-4 w-4 text-orange-400" />
              </div>
              {data.sources.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] text-left text-xs">
                    <thead className="border-b border-border/60 text-[10px] uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Source</th>
                        <th className="px-4 py-2.5 text-right font-medium">Signups</th>
                        <th className="px-4 py-2.5 text-right font-medium">Generated</th>
                        <th className="px-4 py-2.5 text-right font-medium">Paid</th>
                        <th className="px-4 py-2.5 text-right font-medium">Conv.</th>
                        <th className="px-4 py-2.5 text-right font-medium">Net revenue</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.sources.map((source) => (
                        <tr key={source.source} className="border-b border-border/30 last:border-0">
                          <td className="max-w-[200px] truncate px-4 py-2.5 font-medium text-foreground">
                            {source.source}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                            {source.signups}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                            {source.generated}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                            {source.paid}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                            {pct(source.signup_to_paid_pct)}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-emerald-300">
                            {formatUsd(source.revenue_cents)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="px-4 py-8 text-center text-xs text-muted-foreground">
                  No signups in this period yet.
                </p>
              )}
            </Card>

            <Card className="overflow-hidden rounded-2xl">
              <div className="flex items-center justify-between gap-2 border-b border-border/70 px-4 py-3.5">
                <div>
                  <h3 className="font-display text-sm font-semibold text-white">
                    Top pages
                  </h3>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Tracked page views in this period.
                  </p>
                </div>
                <Activity className="h-4 w-4 text-orange-400" />
              </div>
              {data.top_pages.length ? (
                <div className="divide-y divide-border/40">
                  {data.top_pages.map((page) => (
                    <div
                      key={page.path}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                    >
                      <span className="min-w-0 truncate font-mono text-[11px] text-foreground">
                        {page.path}
                      </span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {page.views} views · {page.visitors} visitors
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="px-4 py-8 text-center text-xs text-muted-foreground">
                  No page views recorded yet.
                </p>
              )}
              {Object.keys(data.events || {}).length > 0 && (
                <div className="flex flex-wrap gap-1.5 border-t border-border/60 px-4 py-3">
                  {Object.entries(data.events).map(([name, count]) => (
                    <span
                      key={name}
                      className="rounded-full border border-border bg-black/40 px-2 py-0.5 text-[10px] text-muted-foreground"
                    >
                      {name}: <span className="text-foreground">{count}</span>
                    </span>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </>
      ) : (
        <div className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
          No analytics data yet.
        </div>
      )}
    </div>
  );
}

function AdminSecurity({ onStatusChange }) {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState(null);
  const [enableCode, setEnableCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState(null);
  const [regenCode, setRegenCode] = useState("");
  const [disablePassword, setDisablePassword] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [copied, setCopied] = useState("");

  const applyStatus = (next) => {
    setStatus(next);
    onStatusChange?.(!!next?.enabled);
  };

  const load = async () => {
    setLoading(true);
    try {
      const data = await api("/api/admin/2fa/status");
      applyStatus(data);
      setError("");
    } catch (err) {
      setError(err.message || "Could not load two-factor status.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const copyText = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(""), 1800);
    } catch {
      setError("Could not copy automatically — select the text and copy it manually.");
    }
  };

  const startSetup = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    setRecoveryCodes(null);
    try {
      const data = await api("/api/admin/2fa/setup", { method: "POST" });
      setSetup(data);
      setEnableCode("");
    } catch (err) {
      setError(err.message || "Could not start two-factor setup.");
    } finally {
      setBusy(false);
    }
  };

  const enable = async (e) => {
    e.preventDefault();
    if (busy || !enableCode.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = await api("/api/admin/2fa/enable", {
        method: "POST",
        body: { code: enableCode.trim() },
      });
      // Enabling 2FA rotates session_version and re-issues this session's
      // cookie, so the CSRF token returned with the response must replace the
      // cached one before any further admin mutations.
      if (data.csrf_token) setCsrfToken(data.csrf_token);
      setRecoveryCodes(data.recovery_codes || []);
      applyStatus(data.status);
      setSetup(null);
      setEnableCode("");
      setNotice("Two-factor authentication is now enabled.");
    } catch (err) {
      setError(err.message || "Could not enable two-factor authentication.");
    } finally {
      setBusy(false);
    }
  };

  const regenerate = async (e) => {
    e.preventDefault();
    if (busy || !regenCode.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = await api("/api/admin/2fa/recovery-codes", {
        method: "POST",
        body: { code: regenCode.trim() },
      });
      setRecoveryCodes(data.recovery_codes || []);
      applyStatus(data.status);
      setRegenCode("");
      setNotice("New recovery codes generated. Previous codes no longer work.");
    } catch (err) {
      setError(err.message || "Could not generate new recovery codes.");
    } finally {
      setBusy(false);
    }
  };

  const disable = async (e) => {
    e.preventDefault();
    if (busy || !disablePassword || !disableCode.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = await api("/api/admin/2fa/disable", {
        method: "POST",
        body: { password: disablePassword, code: disableCode.trim() },
      });
      if (data.csrf_token) setCsrfToken(data.csrf_token);
      applyStatus(data.status);
      setRecoveryCodes(null);
      setDisablePassword("");
      setDisableCode("");
      setNotice("Two-factor authentication disabled. Other sessions were signed out.");
    } catch (err) {
      setError(err.message || "Could not disable two-factor authentication.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Card className="rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-orange-500/30 bg-orange-500/10 text-orange-400">
              <KeyRound className="h-4 w-4" />
            </span>
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Two-factor authentication
              </h2>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">
                Require a 6-digit code from an authenticator app (Google Authenticator, 1Password,
                Authy, etc.) whenever an admin signs in. Recovery codes let you get back in if you
                lose your device.
              </p>
            </div>
          </div>
          {status && (
            <Pill
              className={
                status.enabled
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                  : "border-amber-500/30 bg-amber-500/10 text-amber-300"
              }
            >
              {status.enabled ? "Enabled" : "Not enabled"}
            </Pill>
          )}
        </div>
        {error && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs text-red-300">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="flex-1">{error}</span>
            <button type="button" onClick={load} className="underline">
              Retry
            </button>
          </div>
        )}
        {notice && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2.5 text-xs text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> {notice}
          </div>
        )}
      </Card>

      {recoveryCodes && (
        <Card className="rounded-2xl border-orange-500/40 p-4 sm:p-5">
          <h2 className="font-display text-sm font-semibold text-white">
            Save your recovery codes
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Each code can be used once to sign in or reset two-factor if you lose your
            authenticator. Store them somewhere safe — they won&apos;t be shown again.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {recoveryCodes.map((code) => (
              <code
                key={code}
                className="rounded-lg border border-border bg-black/50 px-2 py-1.5 text-center font-mono text-xs text-orange-200"
              >
                {code}
              </code>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => copyText(recoveryCodes.join("\n"), "codes")}
            >
              {copied === "codes" ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copied === "codes" ? "Copied" : "Copy codes"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setRecoveryCodes(null)}
            >
              I&apos;ve saved these codes
            </Button>
          </div>
        </Card>
      )}

      {loading && !status ? (
        <LoadingBlock label="Checking two-factor status…" />
      ) : status?.enabled ? (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="rounded-2xl p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <RotateCcw className="h-4 w-4 text-orange-400" />
              <h2 className="font-display text-sm font-semibold text-white">Recovery codes</h2>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {status.recovery_codes_remaining} unused recovery code
              {status.recovery_codes_remaining === 1 ? "" : "s"} remaining. Generate a fresh set
              with your current authenticator code (or an unused recovery code).
            </p>
            <form onSubmit={regenerate} className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={regenCode}
                onChange={(e) => setRegenCode(e.target.value)}
                placeholder="123456 or recovery code"
                aria-label="Authenticator or recovery code to regenerate recovery codes"
                className={INPUT}
                autoComplete="one-time-code"
              />
              <Button type="submit" variant="outline" disabled={busy || !regenCode.trim()}>
                {busy ? <InlineProgress active estimateMs={1800} /> : null}
                New codes
              </Button>
            </form>
          </Card>

          <Card className="rounded-2xl p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-red-400" />
              <h2 className="font-display text-sm font-semibold text-white">Disable 2FA</h2>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Disabling 2FA requires your password plus a current authenticator code or unused
              recovery code, and signs out all other sessions.
            </p>
            <form onSubmit={disable} className="mt-3 space-y-2.5">
              <input
                type="password"
                value={disablePassword}
                onChange={(e) => setDisablePassword(e.target.value)}
                placeholder="Current admin password"
                aria-label="Current admin password"
                className={INPUT}
                autoComplete="current-password"
              />
              <input
                type="text"
                value={disableCode}
                onChange={(e) => setDisableCode(e.target.value)}
                placeholder="123456 or recovery code"
                aria-label="Authenticator or recovery code to disable 2FA"
                className={INPUT}
                autoComplete="one-time-code"
              />
              <Button
                type="submit"
                variant="destructive"
                size="sm"
                disabled={busy || !disablePassword || !disableCode.trim()}
              >
                {busy ? <InlineProgress active estimateMs={1800} /> : null}
                Disable two-factor authentication
              </Button>
            </form>
          </Card>
        </div>
      ) : setup ? (
        <Card className="rounded-2xl p-4 sm:p-5">
          <h2 className="font-display text-sm font-semibold text-white">
            Step 1 — Add 8image to your authenticator
          </h2>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start">
            {setup.qr_data_url ? (
              <img
                src={setup.qr_data_url}
                alt="QR code to add 8image to your authenticator app"
                className="h-44 w-44 rounded-xl border border-border bg-white p-2"
              />
            ) : (
              <div className="flex h-44 w-44 items-center justify-center rounded-xl border border-dashed border-border text-center text-xs text-muted-foreground">
                QR unavailable — enter the key manually
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">
                Scan the QR code, or add a time-based account manually using this setup key for{" "}
                <strong className="font-medium text-foreground">{setup.account}</strong>:
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <code
                  data-testid="totp-secret"
                  className="break-all rounded-lg border border-border bg-black/50 px-2.5 py-1.5 font-mono text-xs tracking-wider text-orange-300"
                >
                  {setup.secret}
                </code>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => copyText(setup.secret, "secret")}
                >
                  {copied === "secret" ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copied === "secret" ? "Copied" : "Copy key"}
                </Button>
              </div>
              <details className="mt-2 text-[11px] text-muted-foreground">
                <summary className="cursor-pointer">Show otpauth:// URI</summary>
                <code className="mt-1 block break-all rounded-lg bg-black/40 p-2 font-mono text-[10px]">
                  {setup.otpauth_uri}
                </code>
              </details>
            </div>
          </div>
          <form onSubmit={enable} className="mt-4 flex flex-col gap-2 rounded-xl border border-border/70 bg-black/30 p-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label
                htmlFor="enable-2fa-code"
                className="mb-1.5 block text-xs font-medium text-muted-foreground"
              >
                Step 2 — Enter the 6-digit code to confirm
              </label>
              <input
                id="enable-2fa-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={enableCode}
                onChange={(e) => setEnableCode(e.target.value)}
                placeholder="123456"
                className={INPUT}
              />
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => setSetup(null)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || enableCode.trim().length !== 6}>
                {busy ? <InlineProgress active estimateMs={1800} /> : <KeyRound className="h-3.5 w-3.5" />}
                Enable 2FA
              </Button>
            </div>
          </form>
        </Card>
      ) : (
        <Card className="rounded-2xl p-4 sm:p-5">
          <p className="text-xs leading-relaxed text-muted-foreground">
            Two-factor authentication is not enabled for this admin account. We strongly
            recommend enabling it before sharing the admin password or launching publicly.
          </p>
          <Button type="button" className="mt-3" onClick={startSetup} disabled={busy}>
            {busy ? <InlineProgress active estimateMs={1800} /> : <KeyRound className="h-4 w-4" />}
            Set up two-factor authentication
          </Button>
        </Card>
      )}
    </div>
  );
}

export default function AdminPage({ user }) {
  const [tab, setTab] = useState("overview");
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(null);
  const [showcasePending, setShowcasePending] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api("/api/admin/2fa/status")
      .then((data) => {
        if (!cancelled) setTwoFactorEnabled(!!data.enabled);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    api("/api/admin/showcase?status=pending")
      .then((data) => {
        if (!cancelled) setShowcasePending(Number(data?.counts?.pending || 0));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Overview
  const [stats, setStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState("");

  const loadStats = async ({ silent = false } = {}) => {
    if (!silent) setStatsLoading(true);
    try {
      const data = await api("/api/admin/stats");
      setStats(data);
      setStatsError("");
    } catch (err) {
      if (!silent) setStatsError(err.message || "Could not load stats.");
    } finally {
      if (!silent) setStatsLoading(false);
    }
  };

  useEffect(() => {
    if (tab !== "overview") return undefined;
    loadStats();
    const id = setInterval(() => loadStats({ silent: true }), 15000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  // Users
  const [userQueryInput, setUserQueryInput] = useState("");
  const [userQuery, setUserQuery] = useState("");
  const [userPage, setUserPage] = useState(1);
  const [usersData, setUsersData] = useState(null);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyUserId, setBusyUserId] = useState(null);
  const [statusTarget, setStatusTarget] = useState(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusError, setStatusError] = useState("");
  const [tokenModal, setTokenModal] = useState(null);
  const [ledgerTarget, setLedgerTarget] = useState(null);

  const loadUsers = async (page = userPage, q = userQuery) => {
    setUsersLoading(true);
    try {
      const data = await api(
        `/api/admin/users?limit=25&page=${page}&q=${encodeURIComponent(q)}`
      );
      setUsersData(data);
      setUsersError("");
    } catch (err) {
      setUsersError(err.message || "Could not load users.");
    } finally {
      setUsersLoading(false);
    }
  };

  useEffect(() => {
    if (tab === "users") loadUsers(userPage, userQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, userPage, userQuery]);

  const submitUserSearch = (e) => {
    e.preventDefault();
    const q = userQueryInput.trim();
    if (userPage === 1 && q === userQuery) {
      loadUsers(1, q);
    } else {
      setUserPage(1);
      setUserQuery(q);
    }
  };

  const askToggleUserStatus = (target) => {
    if (busyUserId || statusBusy) return;
    setStatusError("");
    setStatusTarget(target);
  };

  const confirmToggleUserStatus = async () => {
    const target = statusTarget;
    if (!target || statusBusy) return;
    setStatusError("");
    setStatusBusy(true);
    setBusyUserId(target.id);
    try {
      await api(`/api/admin/users/${target.id}/status`, {
        method: "POST",
        body: { is_active: !target.is_active },
      });
      setStatusTarget(null);
      await loadUsers(userPage, userQuery);
    } catch (err) {
      setStatusError(err.message || "Could not update user status.");
    } finally {
      setStatusBusy(false);
      setBusyUserId(null);
    }
  };

  const onTokensSaved = async () => {
    setTokenModal(null);
    setActionError("");
    await loadUsers(userPage, userQuery);
  };

  // Generations
  const [genInput, setGenInput] = useState({ status: "", mode: "", moderation: "", q: "" });
  const [genFilters, setGenFilters] = useState({ status: "", mode: "", moderation: "", q: "" });
  const [genPage, setGenPage] = useState(1);
  const [genData, setGenData] = useState(null);
  const [genLoading, setGenLoading] = useState(false);
  const [genError, setGenError] = useState("");
  const [genLightbox, setGenLightbox] = useState(null);

  const loadGenerations = async (
    page = genPage,
    filters = genFilters,
    { silent = false } = {}
  ) => {
    if (!silent) setGenLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "24",
      });
      if (filters.status) params.set("status", filters.status);
      if (filters.mode) params.set("mode", filters.mode);
      if (filters.moderation) params.set("moderation", filters.moderation);
      if (filters.q) params.set("q", filters.q);
      const data = await api(`/api/admin/generations?${params.toString()}`);
      setGenData(data);
      setGenError("");
    } catch (err) {
      if (!silent) setGenError(err.message || "Could not load generations.");
    } finally {
      if (!silent) setGenLoading(false);
    }
  };

  useEffect(() => {
    if (tab === "generations") loadGenerations(genPage, genFilters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, genPage, genFilters]);

  const submitGenFilters = (e) => {
    e.preventDefault();
    setGenPage(1);
    setGenFilters({ ...genInput });
  };

  const resetGenFilters = () => {
    const empty = { status: "", mode: "", moderation: "", q: "" };
    setGenInput(empty);
    setGenPage(1);
    setGenFilters({ ...empty });
  };

  const anyGenProcessing = !!genData?.generations?.some((g) => g.status === "processing");
  useEffect(() => {
    if (tab !== "generations" || !anyGenProcessing) return undefined;
    const id = setInterval(() => loadGenerations(genPage, genFilters, { silent: true }), 8000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, anyGenProcessing, genPage, genFilters]);

  // Purchases
  const [purchasePage, setPurchasePage] = useState(1);
  const [purchasesData, setPurchasesData] = useState(null);
  const [purchasesLoading, setPurchasesLoading] = useState(false);
  const [purchasesError, setPurchasesError] = useState("");
  const [refundTarget, setRefundTarget] = useState(null);
  const [purchaseNotice, setPurchaseNotice] = useState("");

  const loadPurchases = async (page = purchasePage) => {
    setPurchasesLoading(true);
    try {
      const data = await api(`/api/admin/purchases?limit=25&page=${page}`);
      setPurchasesData(data);
      setPurchasesError("");
    } catch (err) {
      setPurchasesError(err.message || "Could not load purchases.");
    } finally {
      setPurchasesLoading(false);
    }
  };

  useEffect(() => {
    if (tab === "purchases") loadPurchases(purchasePage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, purchasePage]);

  const onRefundDone = async (data) => {
    setRefundTarget(null);
    const removed = data?.refund?.tokens_removed || 0;
    setPurchaseNotice(
      `Refund processed via Stripe.${removed > 0 ? ` ${removed} unused token${removed === 1 ? "" : "s"} removed from the customer's balance.` : ""}`
    );
    await loadPurchases(purchasePage);
  };

  const packEconomics = stats?.revenue?.packs || [];
  const bestValuePack = packEconomics.length
    ? packEconomics.reduce((best, pack) =>
        pack.unit_price_usd < best.unit_price_usd ? pack : best
      )
    : null;
  const maxBulkSavings = bestValuePack?.savings_pct ?? 0;
  const afterStripeMargins = packEconomics.map((pack) => pack.after_stripe_margin_pct);
  const afterStripeRange = afterStripeMargins.length
    ? `${Math.min(...afterStripeMargins)}–${Math.max(...afterStripeMargins)}%`
    : "—";

  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      <PageHeading
        eyebrow="Admin"
        title="Admin panel"
        description="Manage users and token balances, inspect every generation, and monitor capacity, costs and margin."
        actions={
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/5 px-3 py-1.5 font-display text-[11px] text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            {user?.email}
          </span>
        }
      />

      <div className="no-scrollbar flex max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-card/50 p-1 sm:w-fit">
        {TABS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                "inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2.5 text-xs font-medium transition-colors",
                tab === item.id
                  ? "bg-orange-500/15 text-orange-400"
                  : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
              {item.id === "showcase" && showcasePending > 0 && (
                <span className="ml-0.5 inline-flex min-w-[1.1rem] items-center justify-center rounded-full bg-orange-500 px-1 py-0.5 font-display text-[9px] font-bold leading-none text-black">
                  {showcasePending > 99 ? "99+" : showcasePending}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {twoFactorEnabled === false && tab !== "security" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/[0.06] px-4 py-3 text-sm text-amber-200">
          <span className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <span>
              <strong className="font-medium">Protect your admin account.</strong> Two-factor
              authentication is not enabled yet.
            </span>
          </span>
          <Button type="button" variant="outline" size="sm" onClick={() => setTab("security")}>
            Set up 2FA
          </Button>
        </div>
      )}

      {/* ── Overview ─────────────────────────────────────────────── */}
      {tab === "overview" && (
        <div className="flex flex-col gap-4">
          <ErrorBar message={statsError} onRetry={() => loadStats()} />
          {statsLoading && !stats ? (
            <LoadingBlock label="Loading dashboard…" />
          ) : stats ? (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard
                  label="Total users"
                  value={stats.users.total}
                  sub={`${stats.users.active} active · ${stats.users.new_last_7d} new in last 7 days`}
                  icon={Users}
                />
                <StatCard
                  label="Paid customers"
                  value={stats.users.paid}
                  sub={`${stats.revenue.paid_purchases} paid top-up${
                    stats.revenue.paid_purchases === 1 ? "" : "s"
                  } · ${stats.users.with_tokens} with tokens`}
                  icon={Wallet}
                  accent="emerald"
                />
                <StatCard
                  label="Images generated"
                  value={stats.generations.total}
                  sub={`${stats.generations.success} succeeded · ${stats.generations.failed} failed · ${stats.generations.today} today`}
                  icon={ImageIcon}
                />
                <StatCard
                  label="Revenue"
                  value={formatUsd(stats.revenue.gross_cents)}
                  sub={`${stats.revenue.tokens_sold} tokens sold`}
                  icon={DollarSign}
                  accent="emerald"
                />
                <StatCard
                  label="Kie.ai cost"
                  value={`$${stats.revenue.kie_cost_usd.toFixed(2)}`}
                  sub={`Our cost: $${stats.revenue.kie_cost_per_image_usd.toFixed(2)} per 8K image`}
                  icon={Server}
                  accent="neutral"
                />
                <StatCard
                  label="Gross margin"
                  value={`$${stats.revenue.gross_margin_usd.toFixed(2)}`}
                  sub={
                    stats.revenue.gross_margin_pct === null
                      ? "Before Stripe fees & hosting"
                      : `${stats.revenue.gross_margin_pct}% before Stripe fees & hosting`
                  }
                  icon={TrendingUp}
                  accent="emerald"
                />
                <StatCard
                  label="Active generations"
                  value={`${stats.capacity.active_generations} / ${stats.capacity.max_active_generations}`}
                  sub={`${stats.capacity.remaining_generation_slots} slots free · limiting at ${stats.capacity.kie_submit_limit} tasks / ${stats.capacity.kie_submit_window_seconds}s`}
                  icon={Activity}
                  accent="sky"
                />
                <StatCard
                  label="Unredeemed tokens"
                  value={stats.revenue.outstanding_tokens}
                  sub={`$${stats.revenue.outstanding_token_cost_liability_usd.toFixed(
                    2
                  )} fulfilment cost · ${stats.users.free_generations_remaining} free credits left`}
                  icon={Coins}
                  accent="purple"
                />
              </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <Card className="min-w-0 rounded-2xl p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Coins className="h-4 w-4 text-orange-400" />
                      <h2 className="font-display text-sm font-semibold text-white">
                        Token economics
                      </h2>
                    </div>
                    <Pill className="border-orange-500/30 bg-orange-500/10 text-orange-300">
                      Up to {maxBulkSavings}% cheaper in bulk
                    </Pill>
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-2.5">
                    <div className="rounded-xl border border-border/70 bg-black/30 p-3">
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        Kie cost
                      </p>
                      <p className="mt-1 font-display text-xl font-bold text-white">
                        ${stats.revenue.kie_cost_per_image_usd.toFixed(2)}
                      </p>
                      <p className="mt-0.5 text-[10px] text-muted-foreground">per 8K image</p>
                    </div>
                    <div className="rounded-xl border border-orange-500/25 bg-orange-500/[0.06] p-3">
                      <p className="text-[10px] uppercase tracking-wider text-orange-300/80">
                        Best price / image
                      </p>
                      <p className="mt-1 font-display text-xl font-bold text-orange-300">
                        {bestValuePack
                          ? formatUnitPrice(bestValuePack.unit_price_usd)
                          : "—"}
                      </p>
                      <p className="mt-0.5 text-[10px] text-orange-200/60">
                        {bestValuePack
                          ? `$${bestValuePack.amount_usd} pack · ${bestValuePack.tokens.toLocaleString()} tokens`
                          : "no packs configured"}
                      </p>
                    </div>
                    <div className="rounded-xl border border-border/70 bg-black/30 p-3">
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        Margin after Stripe
                      </p>
                      <p className="mt-1 font-display text-xl font-bold text-emerald-300">
                        {afterStripeRange}
                      </p>
                      <p className="mt-0.5 text-[10px] text-muted-foreground">
                        across all packs, % of sales
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 overflow-x-auto rounded-xl border border-border/70">
                    <table className="w-full min-w-[430px] text-left text-[11px]">
                      <thead className="border-b border-border/60 bg-black/30 text-[9px] uppercase tracking-wider text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2 font-medium">Pack</th>
                          <th className="px-3 py-2 font-medium">$ / image</th>
                          <th className="px-3 py-2 font-medium">Gross margin</th>
                          <th className="px-3 py-2 font-medium">After Stripe*</th>
                        </tr>
                      </thead>
                      <tbody>
                        {packEconomics.map((pack) => (
                          <tr
                            key={pack.id}
                            className="border-b border-border/30 last:border-0"
                          >
                            <td className="px-3 py-2.5">
                              <span className="font-display font-semibold text-foreground">
                                ${pack.amount_usd}
                              </span>
                              <span className="ml-1.5 text-muted-foreground">
                                {pack.tokens.toLocaleString()} tokens
                              </span>
                              {pack.badge && (
                                <span className="ml-1.5 hidden rounded-full border border-orange-500/30 bg-orange-500/10 px-1.5 py-0.5 text-[9px] text-orange-300 xl:inline">
                                  {pack.badge}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 font-display tabular-nums text-foreground">
                              {formatUnitPrice(pack.unit_price_usd)}
                            </td>
                            <td className="px-3 py-2.5 tabular-nums text-foreground">
                              ${pack.gross_profit_usd.toFixed(2)}
                              <span className="ml-1.5 text-emerald-300">
                                {pack.gross_margin_pct.toFixed(1)}%
                              </span>
                            </td>
                            <td className="px-3 py-2.5 tabular-nums text-foreground">
                              ${pack.net_profit_usd.toFixed(2)}
                              <span className="ml-1.5 text-emerald-300">
                                {pack.after_stripe_margin_pct.toFixed(1)}%
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
                    Gross margin = pack price − Kie cost ($
                    {stats.revenue.kie_cost_per_image_usd.toFixed(2)} per image). *After
                    Stripe deducts estimated processing fees (
                    {stats.revenue.stripe_fee_percent}% +{" "}
                    {formatUsd(stats.revenue.stripe_fee_fixed_cents)} per checkout, US cards);
                    percentages are profit as a share of what the customer pays. Hosting,
                    refunds, tax and FX fees are not deducted.
                  </p>

                  <div className="mt-4 space-y-2 border-t border-border/60 pt-3.5 text-xs">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-muted-foreground">Paid top-up revenue</span>
                      <span className="font-medium tabular-nums text-foreground">
                        {formatUsd(stats.revenue.gross_cents)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-muted-foreground">Kie.ai generation cost</span>
                      <span className="font-medium tabular-nums text-foreground">
                        ${stats.revenue.kie_cost_usd.toFixed(2)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-3 border-t border-border/40 pt-2">
                      <span className="font-medium text-foreground">Gross margin</span>
                      <span className="font-display font-semibold tabular-nums text-emerald-300">
                        ${stats.revenue.gross_margin_usd.toFixed(2)}
                        {stats.revenue.gross_margin_pct !== null && (
                          <span className="ml-1.5 text-[11px] font-normal text-emerald-300/70">
                            ({stats.revenue.gross_margin_pct}%)
                          </span>
                        )}
                      </span>
                    </div>
                    {stats.revenue.refunded_cents > 0 && (
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="text-muted-foreground">
                          Refunds issued ({stats.revenue.refunded_purchases} purchase
                          {stats.revenue.refunded_purchases === 1 ? "" : "s"})
                        </span>
                        <span className="font-medium tabular-nums text-red-300">
                          −{formatUsd(stats.revenue.refunded_cents)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-3 text-[11px] text-muted-foreground">
                      <span>Stripe fees &amp; hosting are not deducted in the totals above.</span>
                    </div>
                  </div>

                  <div className="mt-3.5 flex flex-wrap gap-1.5">
                    <Pill className={MODE_STYLES.free}>Free trial {stats.generations.free}</Pill>
                    <Pill className={MODE_STYLES.paid}>Paid {stats.generations.paid}</Pill>
                    <Pill className={MODE_STYLES.admin}>Admin {stats.generations.admin}</Pill>
                    <Pill>
                      <Stamp className="h-3 w-3" /> Watermarked {stats.generations.watermarked}
                    </Pill>
                    <Pill>Tokens spent {stats.generations.tokens_spent}</Pill>
                    <Pill>Refunds {stats.generations.refunds}</Pill>
                    {stats.generations.moderation_rejected > 0 && (
                      <Pill className="border-red-500/30 bg-red-500/10 text-red-300">
                        Content rejected {stats.generations.moderation_rejected}
                      </Pill>
                    )}
                  </div>
                </Card>

                <Card className="min-w-0 rounded-2xl p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Server className="h-4 w-4 text-orange-400" />
                      <h2 className="font-display text-sm font-semibold text-white">
                        Capacity &amp; scaling ceiling
                      </h2>
                    </div>
                    <span className="inline-flex items-center gap-1.5 font-display text-[10px] uppercase tracking-wider text-emerald-300">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                      Live
                    </span>
                  </div>

          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div className="rounded-xl border border-border/70 bg-black/30 p-3">
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        Active render slots
                      </p>
                      <p className="mt-1 font-display text-xl font-bold text-white">
                        {stats.capacity.active_generations}
                        <span className="text-sm font-medium text-muted-foreground">
                          {" "}
                          / {stats.capacity.max_active_generations}
                        </span>
                      </p>
                      <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
                        {stats.capacity.remaining_generation_slots} free · {stats.capacity.max_active_per_user} in
                        flight per user
                      </p>
                    </div>
                    <div className="rounded-xl border border-border/70 bg-black/30 p-3">
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        Kie submission pacing
                      </p>
                      <p className="mt-1 font-display text-xl font-bold text-white">
                        {stats.capacity.kie_submit_limit}
                        <span className="text-sm font-medium text-muted-foreground">
                          {" "}
                          / {stats.capacity.kie_submit_window_seconds}s
                        </span>
                      </p>
                      <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
                        Kie allows {stats.capacity.kie_documented_limit_per_10s}/10s · our paced
                        max ≈ {stats.capacity.estimated_throughput_per_min}/min
                      </p>
                    </div>
                    <div className="rounded-xl border border-border/70 bg-black/30 p-3">
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        Kie concurrency
                      </p>
                      <p className="mt-1 font-display text-xl font-bold text-white">100+</p>
                      <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
                        No hard running-task cap. Typical 100+ concurrent tasks on the default
                        account.
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 rounded-xl border border-border/60 bg-black/30 p-3 text-[11px] leading-relaxed text-muted-foreground">
                    <p className="flex items-start gap-1.5">
                      <Zap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400" />
                      <span>
                        <strong className="font-medium text-foreground">When to scale:</strong>{" "}
                        at {stats.capacity.kie_documented_latency}, the paced{" "}
                        {stats.capacity.kie_submit_limit} submissions /{" "}
                        {stats.capacity.kie_submit_window_seconds}s sustains 100+ concurrent
                        renders. Raise <code className="font-mono">MAX_ACTIVE_GENERATIONS</code>{" "}
                        first; if you sustain Kie 429s or exceed{" "}
                        {stats.capacity.kie_documented_limit_per_10s} new tasks / 10s, request a
                        per-account rate-limit increase from Kie support. 429s are not queued or
                        charged. Current window: {stats.capacity.submit_limiter.used} /{" "}
                        {stats.capacity.submit_limiter.limit} submitted,{" "}
                        {stats.capacity.submit_limiter.remaining} remaining.
                      </span>
                    </p>
                    <p className="mt-2 flex items-start gap-1.5">
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <span>
                        Other Kie limits: task polling 10 req/s per taskId (we poll every 2.5s), 30
                        large uploads/min per account, 429/433/402 never charge credits. Worker:
                        {" "}
                        {stats.capacity.pool_workers} poll workers, {stats.capacity.inflight_polls}{" "}
                        polls in flight, {stats.capacity.generation_timeout_seconds}s timeout.
                      </span>
                    </p>
                  </div>
                </Card>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                <span>
                  Kie credit balance is handled in your Kie dashboard; cost shown is per completed
                  8K generation.
                </span>
                <span>
                  Image storage on 8image:{" "}
                  <strong className="font-medium text-emerald-300">
                    temporary full-res + public gallery
                  </strong>{" "}
                  — paid/admin originals and 8K masters are deleted after{" "}
                  {stats.revenue.image_retention_days} days; approved public gallery entries are kept
                  permanently. Task IDs and preview thumbnails expire after{" "}
                  {stats.revenue.image_retention_days} days.
                </span>
                <span>
                  Free trial liability: $
                  {(
                    stats.users.free_generations_remaining * stats.revenue.kie_cost_per_image_usd
                  ).toFixed(2)}{" "}
                  ({stats.users.free_generations_remaining} credits).
                </span>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* ── Users ────────────────────────────────────────────────── */}
      {tab === "users" && (
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <form onSubmit={submitUserSearch} className="flex w-full max-w-md gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="search"
                  value={userQueryInput}
                  onChange={(e) => setUserQueryInput(e.target.value)}
                  placeholder="Search by email or name…"
                  className={cn(INPUT, "pl-9")}
                />
              </div>
              <Button type="submit" variant="outline" size="sm" className="h-9 shrink-0">
                Search
              </Button>
            </form>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Users className="h-3.5 w-3.5" />
              {usersData ? `${usersData.total} user${usersData.total === 1 ? "" : "s"}` : "…"}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => loadUsers(userPage, userQuery)}
                disabled={usersLoading}
                aria-label="Refresh users"
              >
                {usersLoading ? <InlineProgress active estimateMs={1800} /> : <RefreshCw className="h-3.5 w-3.5" />}
              </Button>
            </div>
          </div>

          <ErrorBar message={usersError} onRetry={() => loadUsers(userPage, userQuery)} />
          {actionError && (
            <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3.5 py-2.5 text-xs text-red-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="flex-1">{actionError}</span>
              <button
                type="button"
                onClick={() => setActionError("")}
                aria-label="Dismiss error"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <p className="text-[11px] text-muted-foreground sm:hidden">
            Swipe the table sideways to see balances, usage and actions.
          </p>
          <div className="overflow-hidden rounded-2xl border border-border bg-card/70">
            {usersLoading && !usersData ? (
              <LoadingBlock label="Loading users…" />
            ) : usersData?.users?.length ? (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[980px] text-left text-xs">
                    <thead className="border-b border-border/60 text-[10px] uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-3.5 py-2.5 font-medium">User</th>
                        <th className="px-3.5 py-2.5 font-medium">Access</th>
                        <th className="px-3.5 py-2.5 font-medium">Balance</th>
                        <th className="px-3.5 py-2.5 font-medium">Usage</th>
                        <th className="px-3.5 py-2.5 font-medium">Spent</th>
                        <th className="px-3.5 py-2.5 font-medium">Status</th>
                        <th className="px-3.5 py-2.5 text-right font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {usersData.users.map((u) => {
                        const isSelf = u.id === user?.id;
                        const protectedAccount = u.is_admin;
                        const busy = busyUserId === u.id;
                        return (
                          <tr
                            key={u.id}
                            className="border-b border-border/30 last:border-0 hover:bg-white/[0.02]"
                          >
                            <td className="px-3.5 py-3">
                              <div className="flex items-center gap-2.5">
                                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-orange-500/25 bg-orange-500/10 font-display text-[10px] font-semibold text-orange-300">
                                  {(u.name || u.email).slice(0, 2).toUpperCase()}
                                </span>
                                <div className="min-w-0">
                                  <p className="flex items-center gap-1.5 font-medium text-foreground">
                                    <span className="max-w-[190px] truncate">{u.name || "—"}</span>
                                    {isSelf && <Pill>You</Pill>}
                                  </p>
                                  <p className="max-w-[220px] truncate text-[11px] text-muted-foreground">
                                    {u.email}
                                  </p>
                                  <p className="text-[10px] text-muted-foreground/70">
                                    Joined {formatDateTime(u.created_at)}
                                  </p>
                                  {(u.signup_ip || u.signup_device) && (
                                    <p className="max-w-[220px] truncate text-[10px] text-muted-foreground/60">
                                      {u.signup_ip || "no IP"}
                                      {u.shared_ip_accounts > 0
                                        ? ` · ${u.shared_ip_accounts} other acct on IP`
                                        : ""}
                                      {u.signup_device
                                        ? u.shared_device_accounts > 0
                                          ? ` · ${u.shared_device_accounts} other on device`
                                          : " · device unique"
                                        : ""}
                                    </p>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="px-3.5 py-3">
                              <div className="flex max-w-[150px] flex-wrap gap-1">
                                {u.is_admin && (
                                  <Pill className="border-orange-500/30 bg-orange-500/10 text-orange-300">
                                    <ShieldCheck className="h-3 w-3" /> Admin
                                  </Pill>
                                )}
                                {u.providers.length === 0 && <Pill>None</Pill>}
                                {u.providers.map((p) => (
                                  <Pill key={p}>{PROVIDER_LABELS[p] || p}</Pill>
                                ))}
                              </div>
                            </td>
                            <td className="px-3.5 py-3">
                              <p className="font-display text-sm font-semibold tabular-nums text-foreground">
                                {u.unlimited_tokens ? "∞" : u.token_balance}
                              </p>
                              <p className="text-[10px] text-muted-foreground">
                                {u.unlimited_tokens
                                  ? "unlimited"
                                  : `${u.free_generations_remaining} free left`}
                              </p>
                            </td>
                            <td className="px-3.5 py-3">
                              <p className="tabular-nums text-foreground">
                                {u.generation_count} image{u.generation_count === 1 ? "" : "s"}
                              </p>
                              <p className="text-[10px] text-muted-foreground">
                                {u.success_count} succeeded · {u.tokens_spent} token
                                {u.tokens_spent === 1 ? "" : "s"} used
                              </p>
                              {u.last_generation_at && (
                                <p className="text-[10px] text-muted-foreground/70">
                                  Last {formatDateTime(u.last_generation_at)}
                                </p>
                              )}
                            </td>
                            <td className="px-3.5 py-3 tabular-nums text-foreground">
                              {formatUsd(u.total_spent_cents)}
                            </td>
                            <td className="px-3.5 py-3">
                              <Pill
                                className={
                                  u.is_active
                                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                                    : "border-red-500/30 bg-red-500/10 text-red-300"
                                }
                              >
                                <span
                                  className={cn(
                                    "h-1.5 w-1.5 rounded-full",
                                    u.is_active ? "bg-emerald-400" : "bg-red-400"
                                  )}
                                />
                                {u.is_active ? "Active" : "Disabled"}
                              </Pill>
                            </td>
                            <td className="px-3.5 py-3">
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  title={`View token ledger for ${u.email}`}
                                  onClick={() => setLedgerTarget(u)}
                                >
                                  <ScrollText className="h-3.5 w-3.5" /> Ledger
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={protectedAccount}
                                  title={
                                    protectedAccount
                                      ? "Admin accounts have unlimited tokens"
                                      : `Add tokens to ${u.email}`
                                  }
                                  onClick={() => setTokenModal({ user: u, mode: "add" })}
                                >
                                  <Plus className="h-3.5 w-3.5" /> Add
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={protectedAccount || u.token_balance <= 0}
                                  title={
                                    protectedAccount
                                      ? "Admin accounts have unlimited tokens"
                                      : u.token_balance <= 0
                                      ? "No tokens to remove"
                                      : `Remove tokens from ${u.email}`
                                  }
                                  onClick={() => setTokenModal({ user: u, mode: "remove" })}
                                >
                                  <Minus className="h-3.5 w-3.5" /> Remove
                                </Button>
                                <Button
                                  type="button"
                                  variant={u.is_active ? "ghost" : "outline"}
                                  size="sm"
                                  disabled={protectedAccount || isSelf || busy}
                                  title={
                                    protectedAccount
                                      ? "Admin accounts cannot be disabled"
                                      : isSelf
                                      ? "You cannot disable your own account"
                                      : u.is_active
                                      ? `Disable ${u.email}`
                                      : `Enable ${u.email}`
                                  }
                                  onClick={() => askToggleUserStatus(u)}
                                >
                                  {busy ? (
                                    <InlineProgress active estimateMs={1800} />
                                  ) : u.is_active ? (
                                    <Ban className="h-3.5 w-3.5" />
                                  ) : (
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                  )}
                                  {u.is_active ? "Disable" : "Enable"}
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Pagination
                  page={usersData.page}
                  limit={usersData.limit}
                  total={usersData.total}
                  hasMore={usersData.has_more}
                  onPage={setUserPage}
                  loading={usersLoading}
                />
              </>
            ) : (
              <div className="px-4 py-12 text-center text-sm text-muted-foreground">
                No users match “{userQuery}”.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Generations ──────────────────────────────────────────── */}
      {tab === "generations" && (
        <div className="flex flex-col gap-3.5">
          <form
            onSubmit={submitGenFilters}
            className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center"
          >
            <select
              aria-label="Filter by status"
              value={genInput.status}
              onChange={(e) => setGenInput((p) => ({ ...p, status: e.target.value }))}
              className={SELECT}
            >
              <option value="">All statuses</option>
              <option value="processing">Processing</option>
              <option value="success">Success</option>
              <option value="failed">Failed</option>
            </select>
            <select
              aria-label="Filter by source"
              value={genInput.mode}
              onChange={(e) => setGenInput((p) => ({ ...p, mode: e.target.value }))}
              className={SELECT}
            >
              <option value="">All sources</option>
              <option value="free">Free trial</option>
              <option value="paid">Paid</option>
              <option value="admin">Admin</option>
            </select>
            <select
              aria-label="Filter by moderation"
              value={genInput.moderation}
              onChange={(e) => setGenInput((p) => ({ ...p, moderation: e.target.value }))}
              className={SELECT}
            >
              <option value="">All moderation</option>
              <option value="clear">Clear</option>
              <option value="rejected">Content rejected</option>
            </select>
            <div className="relative min-w-0 flex-1 sm:min-w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={genInput.q}
                onChange={(e) => setGenInput((p) => ({ ...p, q: e.target.value }))}
                placeholder="Filter by user email or name…"
                className={cn(INPUT, "h-9 py-0 pl-9")}
              />
            </div>
            <div className="flex items-center gap-2">
              <Button type="submit" size="sm" className="h-9">
                Apply
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-9"
                onClick={resetGenFilters}
              >
                Reset
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9"
                onClick={() => loadGenerations(genPage, genFilters)}
                disabled={genLoading}
                aria-label="Refresh generations"
              >
                {genLoading ? <InlineProgress active estimateMs={1800} /> : <RefreshCw className="h-3.5 w-3.5" />}
              </Button>
            </div>
          </form>

          <ErrorBar message={genError} onRetry={() => loadGenerations(genPage, genFilters)} />

          <p className="text-[11px] text-muted-foreground sm:hidden">
            Swipe the table sideways to see source, tokens, status and actions.
          </p>
          <div className="overflow-hidden rounded-2xl border border-border bg-card/70">
            {genLoading && !genData ? (
              <LoadingBlock label="Loading generations…" />
            ) : genData?.generations?.length ? (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1020px] text-left text-xs">
                    <thead className="border-b border-border/60 text-[10px] uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-3.5 py-2.5 font-medium">Image</th>
                        <th className="px-3.5 py-2.5 font-medium">User</th>
                        <th className="px-3.5 py-2.5 font-medium">Source</th>
                        <th className="px-3.5 py-2.5 font-medium">Tokens / cost</th>
                        <th className="px-3.5 py-2.5 font-medium">Status</th>
                        <th className="px-3.5 py-2.5 font-medium">Created</th>
                        <th className="px-3.5 py-2.5 text-right font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {genData.generations.map((g) => (
                        <tr
                          key={g.id}
                          className="border-b border-border/30 last:border-0 hover:bg-white/[0.02]"
                        >
                          <td className="px-3.5 py-3">
                            {g.file_available ? (
                              <button
                                type="button"
                                onClick={() => setGenLightbox(g)}
                                title="View full image"
                                className="group relative block h-14 w-14 overflow-hidden rounded-lg border border-border bg-black transition-colors hover:border-orange-500/60"
                              >
                                <img
                                  src={g.thumb_url || g.file_url}
                                  alt="Generated result thumbnail"
                                  loading="lazy"
                                  onError={(e) => {
                                    const img = e.currentTarget;
                                    if (g.thumb_url && !img.dataset.retried) {
                                      img.dataset.retried = "1";
                                      img.src = `${g.thumb_url}?generate=1`;
                                    } else if (g.file_url && !img.dataset.fallback) {
                                      img.dataset.fallback = "1";
                                      img.src = g.file_url;
                                    }
                                  }}
                                  className="h-full w-full object-contain"
                                />
                                <span className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity group-hover:opacity-100">
                                  <Maximize2 className="h-4 w-4 text-orange-400" />
                                </span>
                              </button>
                            ) : (
                              <div className="flex h-14 w-14 items-center justify-center rounded-lg border border-border bg-black/50">
                                {g.status === "processing" ? (
                                  <InlineProgress active estimateMs={1800} />
                                ) : g.file_expired ? (
                                  <Clock className="h-4 w-4 text-muted-foreground/60" />
                                ) : (
                                  <AlertCircle className="h-4 w-4 text-red-400/70" />
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-3.5 py-3">
                            <p className="max-w-[190px] truncate font-medium text-foreground">
                              {g.user_email}
                            </p>
                            {g.user_name && (
                              <p className="max-w-[190px] truncate text-[10px] text-muted-foreground">
                                {g.user_name}
                              </p>
                            )}
                            {g.original_filename && (
                              <p
                                className="max-w-[190px] truncate text-[10px] text-muted-foreground/70"
                                title={g.original_filename}
                              >
                                {g.original_filename}
                              </p>
                            )}
                          </td>
                          <td className="px-3.5 py-3">
                            <div className="flex max-w-[160px] flex-wrap gap-1">
                              <Pill className={MODE_STYLES[g.mode]}>
                                {MODE_LABELS[g.mode] || g.mode}
                              </Pill>
                              {g.status === "success" && (
                                <Pill
                                  className={
                                    g.watermark
                                      ? "border-orange-500/30 bg-orange-500/10 text-orange-300"
                                      : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                                  }
                                >
                                  {g.watermark ? "Watermarked" : "Clean"}
                                </Pill>
                              )}
                            </div>
                          </td>
                          <td className="px-3.5 py-3">
                            <p className="tabular-nums text-foreground">
                              {g.tokens_charged > 0
                                ? `${g.tokens_charged} token${g.tokens_charged === 1 ? "" : "s"}`
                                : "—"}
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                              Kie cost ${Number(g.cost_usd || 0).toFixed(2)}
                              {g.refunded ? " · refunded" : ""}
                            </p>
                            {g.file_size ? (
                              <p className="text-[10px] text-muted-foreground/70">
                                {formatBytes(g.file_size)}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-3.5 py-3">
                            <Pill className={STATUS_STYLES[g.status] || ""}>
                              {g.status === "success" && <CheckCircle2 className="h-3 w-3" />}
                              {g.status === "failed" && <AlertCircle className="h-3 w-3" />}
                              {g.status === "processing" && (
                                <InlineProgress active estimateMs={1800} />
                              )}
                              {g.status}
                            </Pill>
                            {g.status === "failed" && g.error && (
                              <p
                                className="mt-1 max-w-[240px] truncate text-[10px] text-red-300/80"
                                title={g.error}
                              >
                                {g.error}
                              </p>
                            )}
                            {g.status === "failed" && g.refunded && (
                              <p className="text-[10px] text-emerald-300/80">
                                {g.mode === "free" ? "Free credit restored" : "Token refunded"}
                              </p>
                            )}
                            {g.moderation_status === "rejected" && (
                              <p className="mt-1">
                                <Pill className="border-red-500/30 bg-red-500/10 text-red-300">
                                  Content rejected
                                </Pill>
                              </p>
                            )}
                          </td>
                          <td className="px-3.5 py-3">
                            <p className="whitespace-nowrap text-[11px] text-muted-foreground">
                              {formatDateTime(g.created_at)}
                            </p>
                            <p className="text-[10px] text-muted-foreground/70">
                              {g.duration_seconds != null
                                ? formatDuration(g.duration_seconds)
                                : "—"}
                            </p>
                          </td>
                          <td className="px-3.5 py-3">
                            <div className="flex items-center justify-end gap-1.5">
                              {g.file_available ? (
                                <>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setGenLightbox(g)}
                                  >
                                    <Maximize2 className="h-3.5 w-3.5" /> View
                                  </Button>
                                  <Button asChild variant="outline" size="sm">
                                    <a href={g.download_url} download>
                                      <Download className="h-3.5 w-3.5" /> PNG
                                    </a>
                                  </Button>
                                </>
                              ) : (
                                <span className="text-[10px] text-muted-foreground/60">—</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination
                  page={genData.page}
                  limit={genData.limit}
                  total={genData.total}
                  hasMore={genData.has_more}
                  onPage={setGenPage}
                  loading={genLoading}
                />
              </>
            ) : (
              <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
                <ImageIcon className="h-6 w-6 text-muted-foreground/50" />
                <p className="text-sm text-muted-foreground">No generations match these filters.</p>
              </div>
            )}
          </div>

          {anyGenProcessing && (
            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <InlineProgress active estimateMs={1800} />
              Some generations are still processing — auto-refreshing every 8 seconds.
            </p>
          )}
        </div>
      )}

      {/* ── Purchases ────────────────────────────────────────────── */}
      {tab === "purchases" && (
        <div className="flex flex-col gap-3.5">
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <ReceiptText className="h-3.5 w-3.5" />
              Stripe top-up purchases
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => loadPurchases(purchasePage)}
              disabled={purchasesLoading}
              aria-label="Refresh purchases"
            >
              {purchasesLoading ? <InlineProgress active estimateMs={1800} /> : <RefreshCw className="h-3.5 w-3.5" />}
            </Button>
          </div>
          <ErrorBar message={purchasesError} onRetry={() => loadPurchases(purchasePage)} />
          {purchaseNotice && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3.5 py-2.5 text-xs text-emerald-300">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="flex-1">{purchaseNotice}</span>
              <button type="button" onClick={() => setPurchaseNotice("")} aria-label="Dismiss">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <p className="text-[11px] text-muted-foreground sm:hidden">
            Swipe the table sideways to see all purchase columns.
          </p>
          <div className="overflow-hidden rounded-2xl border border-border bg-card/70">
            {purchasesLoading && !purchasesData ? (
              <LoadingBlock label="Loading purchases…" />
            ) : purchasesData?.purchases?.length ? (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[980px] text-left text-xs">
                    <thead className="border-b border-border/60 text-[10px] uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-3.5 py-2.5 font-medium">Created</th>
                        <th className="px-3.5 py-2.5 font-medium">User</th>
                        <th className="px-3.5 py-2.5 font-medium">Pack</th>
                        <th className="px-3.5 py-2.5 font-medium">Amount</th>
                        <th className="px-3.5 py-2.5 font-medium">Tokens</th>
                        <th className="px-3.5 py-2.5 font-medium">Status</th>
                        <th className="px-3.5 py-2.5 font-medium">Paid</th>
                        <th className="px-3.5 py-2.5 text-right font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {purchasesData.purchases.map((p) => (
                        <tr
                          key={p.id}
                          className="border-b border-border/30 last:border-0 hover:bg-white/[0.02]"
                        >
                          <td className="px-3.5 py-3 text-muted-foreground">
                            {formatDateTime(p.created_at)}
                            <p
                              className="max-w-[150px] truncate text-[10px] text-muted-foreground/60"
                              title={p.stripe_session_id}
                            >
                              {p.stripe_session_id}
                            </p>
                          </td>
                          <td className="px-3.5 py-3">
                            <p className="max-w-[190px] truncate font-medium text-foreground">
                              {p.user_email}
                            </p>
                            {p.user_name && (
                              <p className="max-w-[190px] truncate text-[10px] text-muted-foreground">
                                {p.user_name}
                              </p>
                            )}
                          </td>
                          <td className="px-3.5 py-3 font-display text-foreground">
                            {p.pack_id?.startsWith("pack_")
                              ? `$${p.pack_id.replace("pack_", "")} top-up`
                              : p.pack_id}
                          </td>
                          <td className="px-3.5 py-3 tabular-nums text-foreground">
                            {formatUsd(p.amount_cents)}
                            {p.tax_cents > 0 && (
                              <p className="text-[10px] text-muted-foreground">
                                + {formatUsd(p.tax_cents)} tax
                              </p>
                            )}
                          </td>
                          <td className="px-3.5 py-3 tabular-nums text-orange-400">
                            +{p.tokens}
                          </td>
                          <td className="px-3.5 py-3">
                            <Pill
                              className={
                                p.status === "paid"
                                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                                  : p.status === "refunded"
                                  ? "border-red-500/30 bg-red-500/10 text-red-300"
                                  : p.status === "partially_refunded"
                                  ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                                  : p.status === "pending"
                                  ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                                  : p.status === "failed"
                                  ? "border-red-500/30 bg-red-500/10 text-red-300"
                                  : "border-border bg-black/40 text-muted-foreground"
                              }
                            >
                              {p.status}
                            </Pill>
                            {p.refunded_cents > 0 && (
                              <p className="mt-1 text-[10px] text-red-300/80">
                                {formatUsd(p.refunded_cents)} refunded
                                {p.refund_reason ? ` · ${p.refund_reason}` : ""}
                              </p>
                            )}
                          </td>
                          <td className="px-3.5 py-3 text-muted-foreground">
                            {p.paid_at ? formatDateTime(p.paid_at) : "—"}
                          </td>
                          <td className="px-3.5 py-3">
                            <div className="flex justify-end">
                              {["paid", "partially_refunded"].includes(p.status) &&
                              p.stripe_payment_intent ? (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setRefundTarget(p)}
                                  title="Refund this purchase through Stripe"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" /> Refund
                                </Button>
                              ) : (
                                <span className="text-[10px] text-muted-foreground/60">—</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination
                  page={purchasesData.page}
                  limit={purchasesData.limit}
                  total={purchasesData.total}
                  hasMore={purchasesData.has_more}
                  onPage={setPurchasePage}
                  loading={purchasesLoading}
                />
              </>
            ) : (
              <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
                <ReceiptText className="h-6 w-6 text-muted-foreground/50" />
                <p className="text-sm text-muted-foreground">No purchases yet.</p>
                <p className="text-xs text-muted-foreground/70">
                  Paid Stripe Checkout sessions will appear here.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Security ─────────────────────────────────────────────── */}
      {tab === "analytics" && <AdminAnalytics />}

      {/* ── Showcase ─────────────────────────────────────────────── */}
      {tab === "showcase" && (
        <ShowcaseAdminPanel onPendingCountChange={setShowcasePending} />
      )}

      {/* ── Landing page demo ────────────────────────────────────── */}
      {tab === "landing-demo" && <LandingDemoAdminPanel />}

      {/* ── Landing page detail spotlights ───────────────────────── */}
      {tab === "landing-details" && <DetailSpotlightAdminPanel />}

      {/* ── Security ─────────────────────────────────────────────── */}
      {tab === "security" && (
        <AdminSecurity onStatusChange={setTwoFactorEnabled} />
      )}

      <TokenModal
        state={tokenModal}
        currentBalance={tokenModal?.user?.token_balance ?? 0}
        onClose={() => setTokenModal(null)}
        onSaved={onTokensSaved}
      />
      <UserLedgerModal target={ledgerTarget} onClose={() => setLedgerTarget(null)} />
      <ImageLightbox item={genLightbox} onClose={() => setGenLightbox(null)} />
      <RefundModal
        target={refundTarget}
        onClose={() => setRefundTarget(null)}
        onDone={onRefundDone}
      />
      <Modal
        open={!!statusTarget}
        onClose={statusBusy ? undefined : () => setStatusTarget(null)}
        title={statusTarget?.is_active ? "Disable this account?" : "Enable this account?"}
        subtitle={statusTarget?.email}
      >
        <div className="space-y-4">
          {statusError && (
            <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs text-red-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{statusError}</span>
            </div>
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">
            {statusTarget?.is_active
              ? "Disabling signs this user out everywhere and blocks new sign-ins. Their tokens and history are kept, and you can re-enable the account at any time."
              : "Enabling restores sign-in access for this account."}
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setStatusTarget(null)}
              disabled={statusBusy}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={statusTarget?.is_active ? "destructive" : "default"}
              onClick={confirmToggleUserStatus}
              disabled={statusBusy}
            >
              {statusBusy && <InlineProgress active estimateMs={1800} />}
              {statusTarget?.is_active ? "Disable account" : "Enable account"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
