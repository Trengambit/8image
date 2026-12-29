import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Coins,
  KeyRound,

  LogOut,
  MonitorSmartphone,
  ReceiptText,
  ShieldCheck,
  UserRound,
  Download,
  Trash2,
  AlertTriangle,
} from "lucide-react";
import { InlineProgress } from "@/components/ProgressBar";
import { PageHeading } from "@/components/Shell";
import { Modal } from "@/components/Modal";
import PasswordField from "@/components/PasswordField";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api, setCsrfToken, formatDateTime } from "@/lib/api";
import { track } from "@/lib/analytics";
import { downloadBlob } from "@/lib/media";
import { passwordValid } from "@/lib/password";
import { cn } from "@/lib/utils";

const INPUT =
  "w-full rounded-xl border border-border bg-black/50 px-3 py-2 text-sm text-white placeholder:text-muted-foreground/60 outline-none transition-colors focus:border-orange-500/60 focus:ring-2 focus:ring-orange-500/20";

async function refreshCsrfToken() {
  try {
    const data = await api("/api/auth/me");
    if (data?.csrf_token) {
      setCsrfToken(data.csrf_token);
      return data.csrf_token;
    }
  } catch {
    // The original request error is more useful to the user.
  }
  return "";
}

async function mutateWithCsrfRetry(url, options = {}) {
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

const PROVIDER_LABELS = {
  password: "Email & password",
  google: "Google",
  github: "GitHub",
  x: "X",
  tiktok: "TikTok",
  facebook: "Facebook",
  instagram: "Instagram",
};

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

export default function AccountPage({ user, config, refreshUser }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [newPasswordError, setNewPasswordError] = useState("");
  const [confirmPasswordError, setConfirmPasswordError] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState("");
  const [pwSuccess, setPwSuccess] = useState("");
  const [revoking, setRevoking] = useState(false);
  const [revokeMessage, setRevokeMessage] = useState("");
  const [revokeError, setRevokeError] = useState("");

  const [ledger, setLedger] = useState([]);
  const [ledgerTotal, setLedgerTotal] = useState(0);
  const [ledgerHasMore, setLedgerHasMore] = useState(false);
  const [ledgerLoading, setLedgerLoading] = useState(true);
  const [ledgerMoreLoading, setLedgerMoreLoading] = useState(false);
  const [ledgerError, setLedgerError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [dataMessage, setDataMessage] = useState("");
  const [dataError, setDataError] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const isAdmin = !!user?.is_admin;
  const retentionDays = config?.historyRetentionDays ?? 14;
  const providers = user?.oauth_providers || [];
  const providerList = [
    ...(user?.has_password ? ["password"] : []),
    ...providers,
  ];
  const placeholderEmail = !!user?.email && user.email.endsWith("@oauth.local");
  const passwordUnavailable = placeholderEmail && !user?.has_password;
  const primaryProvider = providers[0];
  const providerNames = providers
    .map((provider) => PROVIDER_LABELS[provider] || provider)
    .filter(Boolean)
    .join(", ");
  const emailLabel = placeholderEmail
    ? `${PROVIDER_LABELS[primaryProvider] || "Social"} sign-in — no email on file`
    : user?.email;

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

  const submitPassword = async (e) => {
    e.preventDefault();
    if (pwBusy) return;
    setPwError("");
    setPwSuccess("");
    setNewPasswordError("");
    setConfirmPasswordError("");
    if (user?.has_password && !currentPassword) {
      setPwError("Enter your current password.");
      return;
    }
    if (!passwordValid(newPassword)) {
      setNewPasswordError("Password doesn't meet all the requirements below.");
      return;
    }
    if (!confirmPassword) {
      setConfirmPasswordError("Confirm your new password.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setConfirmPasswordError("The new passwords don't match.");
      return;
    }
    setPwBusy(true);
    try {
      const data = await mutateWithCsrfRetry("/api/auth/password", {
        method: "POST",
        body: {
          current_password: currentPassword,
          new_password: newPassword,
        },
      });
      if (data?.csrf_token) setCsrfToken(data.csrf_token);
      if (data?.user) refreshUser(data.user);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwSuccess(
        user?.has_password
          ? "Password changed. All other browsers have been signed out."
          : "Password set. You can now sign in with your email and password too."
      );
    } catch (err) {
      setPwError(err.message || "Could not update your password.");
    } finally {
      setPwBusy(false);
    }
  };

  const revokeOthers = async () => {
    if (revoking) return;
    setRevokeError("");
    setRevokeMessage("");
    setRevoking(true);
    try {
      const data = await mutateWithCsrfRetry("/api/auth/sessions/revoke", {
        method: "POST",
      });
      if (data?.csrf_token) setCsrfToken(data.csrf_token);
      if (data?.user) refreshUser(data.user);
      setRevokeMessage("Signed out of every other browser and device.");
    } catch (err) {
      setRevokeError(err.message || "Could not sign out your other sessions.");
    } finally {
      setRevoking(false);
    }
  };

  const exportData = async () => {
    if (exporting) return;
    setExporting(true);
    setDataError("");
    setDataMessage("");
    try {
      const res = await fetch("/api/account/export", { credentials: "same-origin" });
      if (!res.ok) {
        let detail = "";
        try {
          detail = (await res.json())?.error || "";
        } catch {
          // non-JSON error
        }
        if (res.status === 401) window.dispatchEvent(new Event("8image:unauthorized"));
        throw new Error(detail || "Could not export your data right now.");
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") || "";
      const match = /filename="?([^";]+)"?/i.exec(disposition);
      downloadBlob(blob, match?.[1] || "8image-data-export.json");
      setDataMessage("Your data export download has started.");
    } catch (err) {
      setDataError(err.message || "Could not export your data right now.");
    } finally {
      setExporting(false);
    }
  };

  const openDelete = () => {
    setDeletePassword("");
    setDeleteConfirm("");
    setDeleteError("");
    setDeleteOpen(true);
  };

  const deleteAccount = async (e) => {
    e.preventDefault();
    if (deleting) return;
    setDeleteError("");
    if (!user?.has_password && deleteConfirm.trim().toUpperCase() !== "DELETE") {
      setDeleteError("Type DELETE to confirm.");
      return;
    }
    if (user?.has_password && !deletePassword) {
      setDeleteError("Enter your password to confirm.");
      return;
    }
    setDeleting(true);
    try {
      const body = user?.has_password
        ? { password: deletePassword }
        : { confirm: deleteConfirm.trim().toUpperCase() };
      await mutateWithCsrfRetry("/api/account/delete", { method: "POST", body });
      window.location.assign("/");
    } catch (err) {
      setDeleteError(err.message || "Your account could not be deleted.");
      setDeleting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      <PageHeading
        eyebrow="Account"
        title="Account & security"
        description="Manage your password, review sign-in methods, sign out other devices, and see every token movement on your account."
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card className="rounded-2xl p-4 sm:p-5">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-orange-500/30 bg-orange-500/10 font-display text-sm font-semibold text-orange-300">
                {(user?.name || user?.email || "U").slice(0, 2).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-base font-semibold text-white">
                  {user?.name || "8image user"}
                </p>
                <p className="truncate text-xs text-muted-foreground">{emailLabel}</p>
                <p className="mt-1 text-[11px] text-muted-foreground/70">
                  Member since {formatDateTime(user?.created_at)}
                </p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-1.5">
              {providerList.length === 0 && (
                <span className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">
                  No sign-in method
                </span>
              )}
              {providerList.map((provider) => (
                <span
                  key={provider}
                  className="rounded-full border border-border bg-black/40 px-2 py-0.5 text-[10px] text-muted-foreground"
                >
                  {PROVIDER_LABELS[provider] || provider}
                </span>
              ))}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-border/60 pt-3.5 text-xs">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Token balance
                </p>
                <p className="mt-1 flex items-center gap-1.5 font-display text-lg font-bold text-white">
                  <Coins className="h-4 w-4 text-orange-400" />
                  {isAdmin ? "∞" : user?.token_balance ?? 0}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Free trial
                </p>
                <p className="mt-1 font-display text-lg font-bold text-white">
                  {isAdmin ? "—" : user?.free_generations_remaining ?? 0}
                </p>
              </div>
            </div>
          </Card>

          <Card className="rounded-2xl p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-orange-400" />
              <h2 className="font-display text-sm font-semibold text-white">
                {user?.has_password ? "Change password" : "Set a password"}
              </h2>
            </div>
            {passwordUnavailable ? (
              <div className="mt-2 space-y-2 text-xs leading-relaxed text-muted-foreground">
                <p>
                  This account signs in with{" "}
                  <span className="font-medium text-foreground">
                    {providerNames || "a linked social account"}
                  </span>{" "}
                  and has no email address on file, so email &amp; password sign-in is not
                  available.
                </p>
                <p>
                  Continue signing in with{" "}
                  {providerNames || "your linked provider"}. If you want to add an email
                  address or password later, contact{" "}
                  <a
                    href="mailto:support@8thfloorhq.com"
                    onClick={() =>
                      track("contact_click", {
                        path: window.location.pathname,
                        meta: { topic: "account" },
                      })
                    }
                    className="inline-flex min-h-11 items-center text-orange-400 underline-offset-4 hover:underline sm:min-h-0"
                  >
                    support@8thfloorhq.com
                  </a>
                  .
                </p>
              </div>
            ) : (
              <>
                <p className="mt-1 text-xs text-muted-foreground">
                  {user?.has_password
                    ? "Changing your password signs out every other browser. You stay signed in here."
                    : `You signed up with a social account. Add a password to also sign in with ${
                        placeholderEmail ? "your account" : "your email"
                      }.`}
                </p>
                <form onSubmit={submitPassword} className="mt-3.5 space-y-3" noValidate>
                  {pwError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs text-red-300"
                    >
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{pwError}</span>
                    </div>
                  )}
                  {pwSuccess && (
                    <div
                      role="status"
                      className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2.5 text-xs text-emerald-300"
                    >
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{pwSuccess}</span>
                    </div>
                  )}
                  {user?.has_password && (
                    <PasswordField
                      id="account-current-password"
                      name="current_password"
                      label="Current password"
                      value={currentPassword}
                      onChange={(e) => {
                        setCurrentPassword(e.target.value);
                        if (pwError) setPwError("");
                        if (pwSuccess) setPwSuccess("");
                      }}
                      autoComplete="current-password"
                      inputClassName={INPUT}
                      required
                    />
                  )}
                  <PasswordField
                    id="account-new-password"
                    name="new_password"
                    label="New password"
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      if (newPasswordError) setNewPasswordError("");
                      if (confirmPasswordError) setConfirmPasswordError("");
                      if (pwError) setPwError("");
                      if (pwSuccess) setPwSuccess("");
                    }}
                    autoComplete="new-password"
                    inputClassName={INPUT}
                    error={newPasswordError}
                    showChecklist
                    required
                  />
                  <PasswordField
                    id="account-confirm-password"
                    name="confirm_password"
                    label="Confirm new password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (confirmPasswordError) setConfirmPasswordError("");
                      if (pwError) setPwError("");
                      if (pwSuccess) setPwSuccess("");
                    }}
                    autoComplete="new-password"
                    inputClassName={INPUT}
                    error={confirmPasswordError}
                    required
                  />
                  <p className="text-[11px] text-muted-foreground/80">
                    Stored as a salted scrypt hash.
                  </p>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={pwBusy}
                    className="min-h-11 sm:min-h-10"
                  >
                    {pwBusy ? (
                      <InlineProgress active estimateMs={1800} />
                    ) : (
                      <KeyRound className="h-3.5 w-3.5" />
                    )}
                    {pwBusy
                      ? "Saving…"
                      : user?.has_password
                      ? "Change password"
                      : "Set password"}
                  </Button>
                </form>
              </>
            )}
          </Card>

          <Card className="rounded-2xl p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <MonitorSmartphone className="h-4 w-4 text-orange-400" />
              <h2 className="font-display text-sm font-semibold text-white">Active sessions</h2>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Suspect another device is signed in? Sign out of every other browser. Your current
              session stays active.
            </p>
            {revokeError && (
              <p role="alert" className="mt-2 text-xs text-red-300">
                {revokeError}
              </p>
            )}
            {revokeMessage && (
              <p
                role="status"
                className="mt-2 flex items-center gap-1.5 text-xs text-emerald-300"
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> {revokeMessage}
              </p>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3 min-h-11 sm:min-h-10"
              onClick={revokeOthers}
              disabled={revoking}
            >
              {revoking ? (
                <InlineProgress active estimateMs={1800} />
              ) : (
                <LogOut className="h-3.5 w-3.5" />
              )}
              {revoking ? "Signing out…" : "Sign out other devices"}
            </Button>
          </Card>

          <Card className="rounded-2xl p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <Download className="h-4 w-4 text-orange-400" />
              <h2 className="font-display text-sm font-semibold text-white">Your data</h2>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Download a JSON copy of your account details, linked sign-in accounts, generation
              metadata, saved edits, public gallery entries, purchases and token history — or
              permanently delete your account.
            </p>
            {dataError && (
              <p role="alert" className="mt-2 flex items-start gap-1.5 text-xs text-red-300">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {dataError}
              </p>
            )}
            {dataMessage && (
              <p
                role="status"
                className="mt-2 flex items-center gap-1.5 text-xs text-emerald-300"
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> {dataMessage}
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={exportData}
                disabled={exporting}
                className="min-h-11 sm:min-h-10"
              >
                {exporting ? (
                  <InlineProgress active estimateMs={1800} />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                {exporting ? "Preparing export…" : "Download my data"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={openDelete}
                disabled={isAdmin}
                title={isAdmin ? "Admin accounts cannot be deleted here" : "Delete your account"}
                className="min-h-11 text-red-300 hover:bg-red-500/10 hover:text-red-200 sm:min-h-10"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete account
              </Button>
            </div>
            {isAdmin && (
              <p className="mt-2 text-[11px] text-muted-foreground/70">
                Admin accounts cannot be deleted from this page.
              </p>
            )}
          </Card>
        </div>

        <Card className="flex min-h-[320px] min-w-0 flex-col overflow-hidden rounded-2xl">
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
      </div>

      <Modal
        open={deleteOpen}
        onClose={deleting ? undefined : () => setDeleteOpen(false)}
        title="Delete your account?"
        subtitle="This action is permanent and cannot be undone."
      >
        <form onSubmit={deleteAccount} className="space-y-4">
          <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs leading-relaxed text-red-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <span>
              This deletes your profile, linked sign-in accounts, generation history, saved
              edits, preview thumbnails, temporary full-resolution files, pending public gallery
              submissions and remaining tokens. Anonymized purchase and token-ledger records are
              kept for tax, accounting, refund and dispute reconciliation. Stripe keeps payment
              records as required by law, and Kie.ai images remain subject to Kie&apos;s{" "}
              {retentionDays}-day retention. Approved public gallery entries remain public under
              the public gallery terms — contact support to request removal from future listing.
            </span>
          </div>
          {deleteError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs text-red-300"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{deleteError}</span>
            </div>
          )}
          {user?.has_password ? (
            <div>
              <label
                htmlFor="delete-account-password"
                className="mb-1.5 block text-xs font-medium text-muted-foreground"
              >
                Confirm with your password
              </label>
              <input
                id="delete-account-password"
                type="password"
                autoComplete="current-password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                className={INPUT}
                required
                autoFocus
              />
            </div>
          ) : (
            <div>
              <label
                htmlFor="delete-account-confirm"
                className="mb-1.5 block text-xs font-medium text-muted-foreground"
              >
                Type <span className="font-mono text-foreground">DELETE</span> to confirm
              </label>
              <input
                id="delete-account-confirm"
                type="text"
                autoComplete="off"
                value={deleteConfirm}
                onChange={(e) => setDeleteConfirm(e.target.value)}
                placeholder="DELETE"
                className={INPUT}
                required
                autoFocus
              />
            </div>
          )}
          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setDeleteOpen(false)}
              disabled={deleting}
              className="min-h-11 sm:min-h-10"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="destructive"
              disabled={deleting}
              className="min-h-11 sm:min-h-10"
            >
              {deleting ? (
                <InlineProgress active estimateMs={1800} />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              {deleting ? "Deleting…" : "Delete my account permanently"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
