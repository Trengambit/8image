import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,

  Mail,
  Send,
} from "lucide-react";
import { InlineProgress } from "@/components/ProgressBar";
import { BrandLockup } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { api, setCsrfToken, navigate } from "@/lib/api";

const RESEND_COOLDOWN_SECONDS = 30;

async function refreshCsrfToken() {
  try {
    const data = await api("/api/auth/me");
    if (data?.csrf_token) {
      setCsrfToken(data.csrf_token);
      return data.csrf_token;
    }
  } catch {
    // The caller will surface the original failure.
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

export default function VerifyEmailPage({ auth, onVerified }) {
  const token = useMemo(
    () => new URLSearchParams(window.location.search).get("token") || "",
    []
  );
  const startedRef = useRef(false);
  const [state, setState] = useState({
    status: token ? "verifying" : "missing",
    message: "",
  });
  const [resendState, setResendState] = useState({ busy: false, message: "", error: "" });
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const verifyToken = useCallback(async () => {
    if (!token) return;
    setState({ status: "verifying", message: "" });
    try {
      const data = await postWithCsrfRetry("/api/auth/verify-email", {
        method: "POST",
        body: { token },
      });
      setState({
        status: "success",
        message: data?.message || "Your email address is verified.",
      });
      try {
        await onVerified?.();
      } catch {
        // The verification itself succeeded; the banner can refresh later.
      }
    } catch (err) {
      setState({
        status: "error",
        message:
          err.message ||
          "This verification link is invalid or has expired. Request a new one below.",
      });
    }
  }, [token, onVerified]);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    if (!token) return;
    verifyToken();
  }, [token, verifyToken]);

  useEffect(() => {
    if (cooldownUntil <= Date.now()) return undefined;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= cooldownUntil) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownUntil]);

  const cooldownSeconds = Math.max(0, Math.ceil((cooldownUntil - now) / 1000));

  const resend = async () => {
    if (resendState.busy || cooldownSeconds > 0) return;
    setResendState({ busy: true, message: "", error: "" });
    try {
      const data = await postWithCsrfRetry("/api/auth/verify-email/resend", {
        method: "POST",
      });
      const createdAt = Date.now();
      setCooldownUntil(createdAt + RESEND_COOLDOWN_SECONDS * 1000);
      setNow(createdAt);
      setResendState({
        busy: false,
        message: data?.message || "Verification email sent. Check your inbox.",
        error: "",
      });
    } catch (err) {
      setResendState({
        busy: false,
        message: "",
        error: err.message || "Could not send the verification email. Please try again.",
      });
    }
  };

  const user = auth?.user;
  const alreadyVerified = !!user?.email_verified;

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
          <span
            className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border ${
              state.status === "success"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                : "border-orange-500/30 bg-orange-500/10 text-orange-400"
            }`}
          >
            {state.status === "verifying" ? (
              <InlineProgress active estimateMs={1800} />
            ) : state.status === "success" ? (
              <CheckCircle2 className="h-4 w-4" />
            ) : (
              <Mail className="h-4 w-4" />
            )}
          </span>
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-white">
              {state.status === "success"
                ? "Email verified"
                : state.status === "verifying"
                ? "Verifying your email"
                : state.status === "missing"
                ? "Verify your email"
                : "Link expired or invalid"}
            </h1>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {state.status === "success"
                ? alreadyVerified
                  ? "Your email address is confirmed."
                  : "Your free trial enhancements are now unlocked."
                : state.status === "verifying"
                ? "One moment while we confirm your link."
                : "Confirm your address to unlock your free trial enhancements."}
            </p>
          </div>
        </div>

        {state.status === "success" && (
          <div
            role="status"
            aria-live="polite"
            className="mt-5 flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2.5 text-xs leading-relaxed text-emerald-300"
          >
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{state.message}</span>
          </div>
        )}
        {state.status === "error" && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs leading-relaxed text-red-300"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{state.message}</span>
          </div>
        )}
        {state.status === "error" && token && (
          <Button
            type="button"
            variant="outline"
            className="mt-3 min-h-11 w-full sm:min-h-10"
            onClick={verifyToken}
          >
            Try verifying again
          </Button>
        )}
        {state.status === "missing" && (
          <div className="mt-5 rounded-xl border border-border/70 bg-black/30 p-3.5 text-xs leading-relaxed text-muted-foreground">
            {alreadyVerified
              ? "This account's email address is already verified."
              : "Open the verification link from your inbox, or sign in and request a new email below."}
          </div>
        )}

        {user && !alreadyVerified && state.status !== "success" && (
          <div className="mt-4">
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={resend}
              disabled={resendState.busy || cooldownSeconds > 0}
            >
              {resendState.busy ? (
                <InlineProgress active estimateMs={1800} />
              ) : (
                <Send className="h-4 w-4" />
              )}
              {resendState.busy
                ? "Sending…"
                : cooldownSeconds > 0
                ? `Resend in ${cooldownSeconds}s`
                : "Resend verification email"}
            </Button>
            {resendState.message && (
              <p
                role="status"
                className="mt-2 flex items-start gap-1.5 text-xs text-emerald-300"
              >
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {resendState.message}
              </p>
            )}
            {resendState.error && (
              <p role="alert" className="mt-2 flex items-start gap-1.5 text-xs text-red-300">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {resendState.error}
              </p>
            )}
          </div>
        )}

        <Button
          type="button"
          size="lg"
          className="mt-5 w-full"
          onClick={() => navigate(user ? "/" : "/login")}
        >
          {user ? "Continue to 8image" : "Back to sign in"}
        </Button>

        {!user && (
          <button
            type="button"
            onClick={() => navigate("/")}
            className="mt-2 inline-flex min-h-10 items-center gap-1.5 px-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to home
          </button>
        )}
      </div>
    </main>
  );
}
