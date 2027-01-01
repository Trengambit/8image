import { useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,

  Mail,
} from "lucide-react";
import { InlineProgress } from "@/components/ProgressBar";
import { BrandLockup } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import PasswordField from "@/components/PasswordField";
import { api, setCsrfToken, navigate } from "@/lib/api";
import { PASSWORD_HINT, passwordValid } from "@/lib/password";

const INPUT =
  "w-full rounded-xl border border-border bg-black/50 px-3.5 py-2.5 text-sm text-white placeholder:text-muted-foreground/60 outline-none transition-colors focus:border-orange-500/60 focus:ring-2 focus:ring-orange-500/20";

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

export default function ResetPasswordPage({ auth }) {
  const initialToken = useMemo(
    () => new URLSearchParams(window.location.search).get("token") || "",
    []
  );
  const [token, setToken] = useState(initialToken);
  const [email, setEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [newPasswordError, setNewPasswordError] = useState("");
  const [confirmPasswordError, setConfirmPasswordError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(false);

  const emailEnabled = !!auth?.emailEnabled;
  const supportEmail = "support@8thfloorhq.com";

  const requestReset = async (e) => {
    e.preventDefault();
    if (busy) return;
    setError("");
    setMessage("");
    const clean = email.trim().toLowerCase();
    if (!clean || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) {
      setError("Enter a valid email address.");
      return;
    }
    setBusy(true);
    try {
      const data = await postWithCsrfRetry("/api/auth/password/forgot", {
        method: "POST",
        body: { email: clean },
      });
      setMessage(data?.message || "If that address has an account, a reset link is on its way.");
      setDone(true);
    } catch (err) {
      setError(err.message || "Could not request a reset link. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const submitNewPassword = async (e) => {
    e.preventDefault();
    if (busy) return;
    setError("");
    setMessage("");
    setNewPasswordError("");
    setConfirmPasswordError("");
    if (!passwordValid(newPassword)) {
      setNewPasswordError("Password doesn't meet all the requirements below.");
      return;
    }
    if (!confirmPassword) {
      setConfirmPasswordError("Confirm your new password.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setConfirmPasswordError("The passwords don't match.");
      return;
    }
    setBusy(true);
    try {
      const data = await postWithCsrfRetry("/api/auth/password/reset", {
        method: "POST",
        body: { token, new_password: newPassword },
      });
      setDone(true);
      setMessage(data?.message || "Your password has been updated. You can sign in now.");
    } catch (err) {
      setError(err.message || "Could not reset your password. The link may have expired.");
    } finally {
      setBusy(false);
    }
  };

  const title = token ? "Choose a new password" : "Reset your password";

  const requestNewLink = () => {
    setToken("");
    setError("");
    setMessage("");
    setNewPasswordError("");
    setConfirmPasswordError("");
    setDone(false);
    navigate("/reset-password");
  };

  const goToSignIn = () => {
    if (done && token) {
      // A password reset revokes all sessions (including a stale local one),
      // so do a full load to refresh auth state cleanly.
      window.location.assign("/login");
    } else {
      navigate("/login");
    }
  };

  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center px-4 py-6 sm:py-10">
      <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="absolute left-1/2 top-[-18rem] h-[30rem] w-[30rem] -translate-x-1/2 rounded-full bg-orange-500/15 blur-[120px]" />
      </div>
      <div className="mb-4 flex flex-col items-center sm:mb-6">
        <BrandLockup size={44} />
      </div>
      <div className="w-full max-w-md rounded-2xl border border-border/80 bg-card/85 p-4 break-words shadow-[0_30px_90px_rgba(0,0,0,0.55)] backdrop-blur-xl sm:rounded-3xl sm:p-7">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-orange-500/30 bg-orange-500/10 text-orange-400">
            {token ? <KeyRound className="h-4 w-4" /> : <Mail className="h-4 w-4" />}
          </span>
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-white">{title}</h1>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {token
                ? "Your reset link is single-use and expires after 30 minutes."
                : "Enter your account email and we'll send you a one-time reset link."}
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs leading-relaxed text-red-300"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {message && done && (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2.5 text-xs leading-relaxed text-emerald-300"
          >
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{message}</span>
          </div>
        )}

        {token && !done && (
          <form onSubmit={submitNewPassword} className="mt-5 space-y-3.5" noValidate>
            <PasswordField
              id="reset-new-password"
              name="new_password"
              label="New password"
              value={newPassword}
              onChange={(e) => {
                setNewPassword(e.target.value);
                if (newPasswordError) setNewPasswordError("");
                if (confirmPasswordError) setConfirmPasswordError("");
                if (error) setError("");
              }}
              autoComplete="new-password"
              placeholder="Create a strong password"
              required
              error={newPasswordError}
              showChecklist
              helper={PASSWORD_HINT}
            />
            <PasswordField
              id="reset-confirm-password"
              name="confirm_password"
              label="Confirm new password"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (confirmPasswordError) setConfirmPasswordError("");
                if (error) setError("");
              }}
              autoComplete="new-password"
              placeholder="Re-enter new password"
              required
              error={confirmPasswordError}
            />
            <Button type="submit" size="lg" className="w-full" disabled={busy}>
              {busy ? (
                <InlineProgress active estimateMs={1800} />
              ) : (
                <KeyRound className="h-4 w-4" />
              )}
              {busy ? "Updating password…" : "Update password"}
            </Button>
          </form>
        )}

        {!token && !done && (
          <>
            {!emailEnabled && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] px-3 py-2.5 text-xs leading-relaxed text-amber-200">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>
                  Email delivery isn&apos;t set up on this server yet, so password reset emails
                  can&apos;t be sent. Contact{" "}
                  <a
                    href={`mailto:${supportEmail}`}
                    className="text-amber-100 underline-offset-4 hover:underline"
                  >
                    {supportEmail}
                  </a>{" "}
                  for help.
                </span>
              </div>
            )}
            <form onSubmit={requestReset} className="mt-5 space-y-3.5" noValidate>
              <div>
                <label
                  htmlFor="reset-email"
                  className="mb-1.5 block text-xs font-medium text-muted-foreground"
                >
                  Email
                </label>
                <input
                  id="reset-email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className={INPUT}
                  disabled={!emailEnabled}
                  required
                />
              </div>
              <Button
                type="submit"
                size="lg"
                className="w-full"
                disabled={busy || !emailEnabled}
              >
                {busy ? <InlineProgress active estimateMs={1800} /> : <Mail className="h-4 w-4" />}
                {busy ? "Sending…" : "Send reset link"}
              </Button>
            </form>
          </>
        )}

        {done && token && (
          <div className="mt-5 rounded-xl border border-border/70 bg-black/30 p-3.5 text-xs leading-relaxed text-muted-foreground">
            For your security, every other browser signed in to this account has been signed
            out. Sign in again with your new password.
          </div>
        )}

        {done && !token && (
          <div className="mt-5 rounded-xl border border-border/70 bg-black/30 p-3.5 text-xs leading-relaxed text-muted-foreground">
            No email? Check spam/junk and make sure you entered the address on your account. You
            can request another link in a few minutes.
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={goToSignIn}
            className="inline-flex min-h-11 items-center gap-1.5 px-1 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 sm:min-h-10"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to sign in
          </button>
          {token && !done && (
            <button
              type="button"
              onClick={requestNewLink}
              className="inline-flex min-h-11 items-center px-1 text-xs text-orange-400 underline-offset-4 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 sm:min-h-10"
            >
              Request a new link
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
