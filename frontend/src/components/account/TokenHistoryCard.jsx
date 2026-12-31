import { useEffect, useState } from "react";
import { AlertCircle, ReceiptText, ShieldCheck, UserRound } from "lucide-react";
import { InlineProgress } from "@/components/ProgressBar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api, formatDateTime } from "@/lib/api";
import { cn } from "@/lib/utils";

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

function TxAmount({ tx }) {
  if (tx.delta === 0) {
    return <span className="font-display text-xs text-muted-foreground">Free</span>;
  }
  return (
    <span
      className={cn(
        "font-display text-sm font-semibold tabular-nums",
        tx.delta > 0 ? "text-emerald-300" : "text-orange-300"
      )}
    >
      {tx.delta > 0 ? "+" : "−"}
      {Math.abs(tx.delta)}
    </span>
  );
}

/**
 * The signed-in token ledger, shared by the Account hub's "Tokens & billing"
 * tab. Top-up receipts live on the billing panel; this card is the complete
 * balance movement history (generations, refunds, rewards and admin credits).
 */
export default function TokenHistoryCard({ user }) {
  const isAdmin = !!user?.is_admin;
  const [ledger, setLedger] = useState([]);
  const [ledgerTotal, setLedgerTotal] = useState(0);
  const [ledgerHasMore, setLedgerHasMore] = useState(false);
  const [ledgerLoading, setLedgerLoading] = useState(true);
  const [ledgerMoreLoading, setLedgerMoreLoading] = useState(false);
  const [ledgerError, setLedgerError] = useState("");

  const loadLedger = async (offset = 0, append = false) => {
    if (append) setLedgerMoreLoading(true);
    else setLedgerLoading(true);
    try {
      const data = await api(`/api/billing/transactions?limit=50&offset=${offset}`);
      setLedger((prev) => (append ? [...prev, ...data.items] : data.items));
      setLedgerTotal(data.total);
      setLedgerHasMore(data.has_more);
      setLedgerError("");
    } catch (err) {
      setLedgerError(err.message || "Could not load your token history.");
    } finally {
      setLedgerLoading(false);
      setLedgerMoreLoading(false);
    }
  };

  useEffect(() => {
    if (isAdmin) {
      setLedgerLoading(false);
      return;
    }
    loadLedger(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  return (
    <Card
      data-testid="token-history"
      className="flex min-h-[320px] min-w-0 flex-col overflow-hidden rounded-2xl"
    >
      <div className="flex items-center justify-between gap-3 border-b border-border/70 px-4 py-3.5">
        <div className="flex items-center gap-2">
          <ReceiptText className="h-4 w-4 text-orange-400" />
          <h2 className="font-display text-sm font-semibold text-white">Token history</h2>
        </div>
        {!isAdmin && !ledgerLoading && (
          <span className="font-display text-[11px] text-muted-foreground">
            {ledgerTotal} entr{ledgerTotal === 1 ? "y" : "ies"}
          </span>
        )}
      </div>

      {isAdmin ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-5 py-12 text-center">
          <ShieldCheck className="h-6 w-6 text-orange-400" />
          <p className="text-sm text-muted-foreground">
            Admin accounts have unlimited tokens — generations don&apos;t use a balance.
          </p>
        </div>
      ) : ledgerLoading && ledger.length === 0 ? (
        <div className="flex flex-1 items-center justify-center gap-2 px-4 py-14 text-sm text-muted-foreground">
          <InlineProgress active estimateMs={1800} />
          Loading your token history…
        </div>
      ) : ledgerError ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-5 py-12 text-center">
          <AlertCircle className="h-5 w-5 text-red-400" />
          <p role="alert" className="break-words text-sm text-red-300">
            {ledgerError}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => loadLedger(0)}
            className="min-h-11 sm:min-h-10"
          >
            Retry
          </Button>
        </div>
      ) : ledger.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-5 py-12 text-center">
          <UserRound className="h-6 w-6 text-muted-foreground/50" />
          <p className="text-sm text-muted-foreground">No token activity yet.</p>
          <p className="max-w-xs text-xs text-muted-foreground/70">
            Top-ups, generations, refunds and admin adjustments will appear here.
          </p>
        </div>
      ) : (
        <>
          <div className="divide-y divide-border/40">
            {ledger.map((tx) => (
              <div key={tx.id} className="flex items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-foreground">
                    {TX_LABELS[tx.type] || tx.type}
                  </p>
                  {tx.reason && (
                    <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                      {tx.reason}
                    </p>
                  )}
                  <p className="mt-1 text-[10px] text-muted-foreground/70">
                    {formatDateTime(tx.created_at)}
                    {tx.balance_after !== null && tx.balance_after !== undefined
                      ? ` · balance ${tx.balance_after}`
                      : ""}
                  </p>
                </div>
                <TxAmount tx={tx} />
              </div>
            ))}
          </div>
          {ledgerHasMore && (
            <div className="border-t border-border/60 p-3 text-center">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => loadLedger(ledger.length, true)}
                disabled={ledgerMoreLoading}
                className="min-h-11 sm:min-h-10"
              >
                {ledgerMoreLoading && <InlineProgress active estimateMs={1800} />}
                Load more
              </Button>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
