import { useState } from "react";
import { CheckCircle2, MailWarning, Send } from "lucide-react";
import { InlineProgress } from "@/components/ProgressBar";
import { api, setCsrfToken } from "@/lib/api";
import { Button } from "@/components/ui/button";

async function refreshCsrfToken() {
  try {
    const data = await api("/api/auth/me");
    if (data?.csrf_token) {
      setCsrfToken(data.csrf_token);
      return data.csrf_token;
    }
  } catch {
    // Ignore: the caller will surface the original failure.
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

/**
 * Persistent prompt for accounts created with email/password while SMTP is
 * configured: resend the verification link or refresh once verified.
 */
export default function EmailVerifyBanner({ user, refreshAuth }) {
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  if (!user || user.email_verified || !user.email || user.email.endsWith("@oauth.local")) {
    return null;
  }

  const resend = async () => {
    if (busy) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const data = await postWithCsrfRetry("/api/auth/verify-email/resend", {
        method: "POST",
      });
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
    try {
      const result = await refreshAuth?.();
      if (result === null) {
        setError("Could not reach 8image to refresh your status. Please try again.");
      } else {
        setMessage("Status refreshed.");
      }
    } catch (err) {
      setError(err?.message || "Could not refresh your verification status. Try again.");
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="border-b border-amber-500/25 bg-amber-500/[0.07]">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-6">
        <div className="flex items-start gap-2.5">
          <MailWarning className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <p className="text-xs leading-relaxed text-amber-100">
              Verify <span className="break-all font-medium">{user.email}</span>{" "}
              {(user.free_generations_remaining ?? 0) > 0
                ? "to unlock your free trial enhancements."
                : "to verify your account for future free-trial eligibility and account recovery."}{" "}
              Paid top-ups work without verification.
            </p>
            {message && (
              <p
                role="status"
                className="mt-1 flex items-center gap-1.5 text-xs text-emerald-300"
              >
                <CheckCircle2 className="h-3 w-3" /> {message}
              </p>
            )}
            {error && (
              <p role="alert" className="mt-1 text-xs text-red-300">
                {error}
              </p>
            )}
          </div>
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={resend}
            disabled={busy}
            className="min-h-11 flex-1 border-amber-500/30 bg-black/30 text-xs sm:min-h-9 sm:flex-none"
          >
            {busy ? (
              <InlineProgress active estimateMs={1800} />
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
            disabled={checking || busy}
            className="min-h-11 px-3 text-xs text-amber-200 hover:bg-amber-500/10 hover:text-amber-100 sm:min-h-9"
          >
            {checking && <InlineProgress active estimateMs={1800} />}
            I&apos;ve verified
          </Button>
        </div>
      </div>
    </div>
  );
}
