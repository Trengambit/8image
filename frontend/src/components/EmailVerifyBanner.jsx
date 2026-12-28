import { useState } from "react";
import { CheckCircle2, Loader2, MailWarning, Send } from "lucide-react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";

/**
 * Persistent prompt for accounts created with email/password while SMTP is
 * configured: resend the verification link or refresh once verified.
 */
export default function EmailVerifyBanner({ user, refreshAuth }) {
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const resend = async () => {
    if (busy) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const data = await api("/api/auth/verify-email/resend", { method: "POST" });
      setMessage(data?.message || "Verification email sent. Check your inbox.");
    } catch (err) {
      setError(err.message || "Could not send the verification email. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const check = async () => {
    if (checking) return;
    setChecking(true);
    setError("");
    await refreshAuth();
    setChecking(false);
    setMessage("Status refreshed.");
  };

  return (
    <div className="border-b border-amber-500/25 bg-amber-500/[0.07]">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-6">
        <div className="flex items-start gap-2.5">
          <MailWarning className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <p className="text-xs leading-relaxed text-amber-100">
              Verify <span className="font-medium">{user.email}</span>{" "}
              {(user.free_generations_remaining ?? 0) > 0
                ? "to unlock your free trial enhancements."
                : "to secure your account."}{" "}
              Paid top-ups work without verification.
            </p>
            {message && (
              <p className="mt-1 flex items-center gap-1.5 text-[11px] text-emerald-300">
                <CheckCircle2 className="h-3 w-3" /> {message}
              </p>
            )}
            {error && <p className="mt-1 text-[11px] text-red-300">{error}</p>}
          </div>
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={resend}
            disabled={busy}
            className="h-10 flex-1 border-amber-500/30 bg-black/30 text-xs sm:h-9 sm:flex-none"
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            {busy ? "Sending…" : "Resend email"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={check}
            disabled={checking}
            className="h-10 px-3 text-xs text-amber-200 hover:bg-amber-500/10 hover:text-amber-100 sm:h-9"
          >
            {checking && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            I&apos;ve verified
          </Button>
        </div>
      </div>
    </div>
  );
}
