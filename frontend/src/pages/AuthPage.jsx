import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Sparkles,
  Infinity as InfinityIcon,
  Camera,
  ArrowRight,
  Check,
  Zap,
} from "lucide-react";
import { InlineProgress } from "@/components/ProgressBar";
import { BrandLockup } from "@/components/Logo";
import { CaptchaWidget } from "@/components/CaptchaWidget";
import PasswordField from "@/components/PasswordField";
import { Button } from "@/components/ui/button";
import {
  PROVIDER_ICONS,
  PROVIDER_LABELS,
} from "@/components/BrandIcons";
import { api, setCsrfToken, navigate } from "@/lib/api";
import { formatUnitPrice } from "@/lib/editor";
import { track } from "@/lib/analytics";
import { getAttribution, getVisitorId } from "@/lib/attribution";
import { getDeviceToken } from "@/lib/device";
import { passwordValid } from "@/lib/password";
import { cn } from "@/lib/utils";

const PROVIDERS = ["google", "github", "x", "tiktok", "facebook", "instagram"];

async function refreshCsrfToken() {
  try {
    const data = await api("/api/auth/me");
    if (data?.csrf_token) {
      setCsrfToken(data.csrf_token);
      return data.csrf_token;
    }
  } catch {
    // The caller will show a clear error for the original request.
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

const INPUT_CLASS =
  "w-full rounded-xl border border-border bg-black/50 px-3.5 py-2.5 text-sm text-white placeholder:text-muted-foreground/60 outline-none transition-colors focus:border-orange-500/60 focus:ring-2 focus:ring-orange-500/20";

function buildFeatures(retentionDays, hasTrial) {
  return [
    {
      icon: Camera,
      title: "Compare before downloading",
      body: "Check lighting, color and detail against your original photo.",
    },
    {
      icon: InfinityIcon,
      title: "Full-resolution crops",
      body: `Download a paid 8K PNG or crop it at the full resolution of the selected area. We keep the original and the 8K photo for ${retentionDays} days.`,
    },
    {
      icon: Zap,
      title: "Pay as you go",
      body: "One token per successful paid photo. Unused tokens never expire." +
        (hasTrial ? " Free trial photos stay on Kie.ai and include a watermark." : ""),
    },
  ];
}

export default function AuthPage({ auth, initialMode = "login", nextPath = "/", onAuthed }) {
  const [mode, setMode] = useState(
    auth?.twoFactorPending ? "2fa" : initialMode === "register" ? "register" : "login"
  );
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [confirmPasswordError, setConfirmPasswordError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaKey, setCaptchaKey] = useState(0);

  const packs = [...(auth?.tokenPacks || [])].sort((a, b) => a.amount_usd - b.amount_usd);
  const entryAmount = packs[0]?.amount_usd ?? 1;
  const bestPrice = formatUnitPrice(auth?.bestUnitPriceUsd || 0.1667);
  const freeCount = auth?.freeGenerations ?? 2;
  const oauth = auth?.oauth || {};
  const anyOAuth = PROVIDERS.some((p) => oauth[p]);
  const configuredProviders = PROVIDERS.filter((p) => oauth[p]);
  const retentionDays = auth?.historyRetentionDays ?? 14;
  const features = buildFeatures(retentionDays, freeCount > 0);
  const packId = new URLSearchParams(window.location.search).get("pack");
  const selectedPack = packs.find((p) => p.id === packId);
  const alertRef = useRef(null);
  const captcha = auth?.captcha || {};
  const captchaRequired = !!captcha.enabled && !!captcha.site_key;
  const verificationRequired =
    !!auth?.emailVerificationRequired && auth?.emailEnabled !== false;

  useEffect(() => {
    // On a short screen the submit button can be a full screen below a server
    // error. Keep it visible without moving the caret out of an invalid field.
    alertRef.current?.scrollIntoView({ block: "nearest" });
  }, [error]);

  const finishAuth = (data) => {
    try {
      if (typeof onAuthed === "function") onAuthed(data);
    } catch {
      // Authentication itself succeeded; fall back to a clean page load.
      const target = nextPath && nextPath.startsWith("/") ? nextPath : "/";
      window.location.assign(target);
    }
  };

  useEffect(() => {
    if (auth?.twoFactorPending) setMode("2fa");
  }, [auth?.twoFactorPending]);

  useEffect(() => {
    if (auth?.twoFactorPending) return;
    setMode(initialMode === "register" ? "register" : "login");
    setError("");
    setPassword("");
    setConfirmPassword("");
    setPasswordError("");
    setConfirmPasswordError("");
    setCaptchaToken("");
    setCaptchaKey((k) => k + 1);
  }, [initialMode, auth?.twoFactorPending]);

  const switchMode = (next) => {
    if (next === mode || submitting) return;
    if (["/login", "/signup"].includes(window.location.pathname)) {
      const target = next === "register" ? "/signup" : "/login";
      navigate(target + window.location.search + window.location.hash, { replace: true });
    }
    setMode(next);
    setError("");
    setPassword("");
    setConfirmPassword("");
    setPasswordError("");
    setConfirmPasswordError("");
    setTwoFactorCode("");
    setCaptchaToken("");
    setCaptchaKey((k) => k + 1);
    track(next === "register" ? "signup_start" : "login_start", {
      path: window.location.pathname,
      meta: { source: "auth_tabs" },
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    const fields = e.currentTarget.elements;
    setError("");
    if (mode === "2fa") {
      const code = twoFactorCode.trim();
      if (!code) {
        fields.namedItem("two_factor_code")?.focus();
        setError("Enter the code from your authenticator app.");
        return;
      }
      setSubmitting(true);
      try {
        if (!auth?.csrfToken) await refreshCsrfToken();
        const data = await postWithCsrfRetry("/api/auth/2fa/verify", {
          method: "POST",
          body: { code },
        });
        setCsrfToken(data.csrf_token);
        finishAuth(data);
      } catch (err) {
        setError(err.message || "Could not verify that code.");
        if (err.code === "two_factor_expired" || err.code === "two_factor_locked") {
          setMode("login");
          setTwoFactorCode("");
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
      fields.namedItem("email")?.focus();
      setError("Enter a valid email address.");
      return;
    }
    if (mode === "login") {
      if (!password) {
        fields.namedItem("password")?.focus();
        setPasswordError("Enter your password.");
        return;
      }
    } else {
      let invalidField = "";
      if (!passwordValid(password)) {
        setPasswordError("Password doesn't meet all the requirements below.");
        invalidField = "password";
      } else {
        setPasswordError("");
      }
      if (!confirmPassword) {
        setConfirmPasswordError("Confirm your password.");
        invalidField ||= "confirm_password";
      } else if (password !== confirmPassword) {
        setConfirmPasswordError("Passwords do not match.");
        invalidField ||= "confirm_password";
      } else {
        setConfirmPasswordError("");
      }
      if (invalidField) {
        fields.namedItem(invalidField)?.focus();
        return;
      }
    }
    if (mode === "register" && captchaRequired && !captchaToken) {
      setError("Please complete the human verification below.");
      return;
    }
    setSubmitting(true);
    try {
      if (!auth?.csrfToken) await refreshCsrfToken();
      const deviceToken = mode === "register" ? await getDeviceToken() : null;
      const body =
        mode === "login"
          ? { email: cleanEmail, password }
          : {
              email: cleanEmail,
              password,
              name: name.trim(),
              attribution: getAttribution(),
              visitor_id: getVisitorId(),
              ...(deviceToken ? { device_token: deviceToken } : {}),
              ...(captchaRequired ? { captcha_token: captchaToken } : {}),
            };
      const data = await postWithCsrfRetry(
        mode === "login" ? "/api/auth/login" : "/api/auth/register",
        {
          method: "POST",
          body,
        }
      );
      setCsrfToken(data.csrf_token);
      if (data.two_factor_required) {
        setMode("2fa");
        setPassword("");
        setConfirmPassword("");
        setPasswordError("");
        setConfirmPasswordError("");
        setTwoFactorCode("");
        return;
      }
      finishAuth(data);
    } catch (err) {
      setError(err.message || "Something went wrong. Please try again.");
      if (mode === "register" && captchaRequired) {
        setCaptchaToken("");
        setCaptchaKey((k) => k + 1);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const cancelTwoFactor = async () => {
    try {
      await postWithCsrfRetry("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore
    }
    window.location.assign("/");
  };

  const startOAuth = async (provider) => {
    if (!oauth[provider]) return;
    track(mode === "register" ? "signup_start" : "login_start", {
      path: window.location.pathname,
      meta: { source: "oauth", provider },
    });
    const target = nextPath && nextPath.startsWith("/") ? nextPath : "/";
    try {
      const deviceToken = await getDeviceToken();
      if (deviceToken) {
        await postWithCsrfRetry("/api/auth/oauth/device", {
          method: "POST",
          body: { device_token: deviceToken },
        });
      }
    } catch {
      // OAuth still works without a device token; free-trial credits are then
      // simply not granted until the account uses a tracked browser.
    }
    window.location.href = `/api/auth/oauth/${provider}/start?next=${encodeURIComponent(target)}`;
  };

  return (
    <main className="relative min-h-dvh overflow-hidden">
      <div className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute left-1/2 top-[-18rem] h-[34rem] w-[34rem] -translate-x-1/2 rounded-full bg-orange-500/15 blur-[120px]" />
        <div className="absolute bottom-[-16rem] right-[-10rem] h-[30rem] w-[30rem] rounded-full bg-orange-600/10 blur-[130px]" />
        <div
          className="absolute inset-0 opacity-[0.18]"
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.06) 1px, transparent 1px)",
            backgroundSize: "64px 64px",
            maskImage: "radial-gradient(ellipse at 50% 20%, black, transparent 72%)",
            WebkitMaskImage: "radial-gradient(ellipse at 50% 20%, black, transparent 72%)",
          }}
        />
      </div>

      <div className="mx-auto grid min-h-dvh w-full max-w-6xl grid-cols-1 items-center gap-6 px-3 py-3 sm:gap-10 sm:px-6 sm:py-6 lg:grid-cols-[1.05fr_0.95fr] lg:gap-14 lg:py-8">
        {/* Desktop hero */}
        <div className="hidden lg:flex lg:flex-col lg:gap-8">
          <button
            type="button"
            onClick={() => navigate("/")}
            onMouseDown={(e) => e.preventDefault()}
            className="w-fit cursor-pointer select-none rounded-xl text-left focus-visible:outline focus-visible:outline-orange-400"
            aria-label="Back to 8image home"
          >
            <BrandLockup size={46} />
          </button>

          <div>
            <div className="min-w-0">
              <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-orange-500/25 bg-orange-500/10 px-3 py-1 font-display text-[10px] uppercase tracking-[0.2em] text-orange-300">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-orange-500" />
                Nano Banana 3 · 8K · PNG
              </div>
              <p className="font-display text-4xl font-bold leading-[1.05] tracking-tight text-white xl:text-5xl">
                Your phone photos,
                <br />
                rebuilt at <span className="text-orange-500">8K.</span>
              </p>
              <p className="mt-4 max-w-md text-[15px] leading-relaxed text-muted-foreground">
                Turn an everyday shot into an 8K photo with AI lighting and color adjustments.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4">
            {features.map((feature) => {
              const Icon = feature.icon;
              return (
                <div key={feature.title} className="flex items-start gap-3.5">
                  <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-orange-500/25 bg-orange-500/10 text-orange-400">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="font-display text-sm font-semibold text-white">
                      {feature.title}
                    </p>
                    <p className="mt-0.5 max-w-xl text-[13px] leading-relaxed text-muted-foreground">
                      {feature.body}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl border border-border/70 bg-card/50 px-4 py-3 text-xs text-muted-foreground backdrop-blur-sm">
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-orange-400" />
              Top-up packs from{" "}
              <strong className="font-medium text-foreground">${entryAmount}</strong> · down to{" "}
              <strong className="font-medium text-foreground">{bestPrice}</strong> per image
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Check className="h-3.5 w-3.5 text-orange-400" />
              No subscription
            </span>
          </div>
        </div>

        {/* Mobile / tablet top + auth card */}
        <div className="mx-auto flex w-full max-w-md flex-col lg:mx-0 lg:max-w-none lg:justify-self-end">
          <div className="mb-3 flex justify-center text-center sm:mb-5 lg:hidden">
            <button
              type="button"
              onClick={() => navigate("/")}
              onMouseDown={(e) => e.preventDefault()}
              className="min-h-11 cursor-pointer select-none rounded-xl focus-visible:outline focus-visible:outline-orange-400"
              aria-label="Back to 8image home"
            >
              <BrandLockup size={36} />
            </button>
          </div>

          <div className="w-full rounded-2xl border border-border/80 bg-card/85 p-3 min-[360px]:p-4 shadow-[0_30px_90px_rgba(0,0,0,0.55)] backdrop-blur-xl sm:rounded-3xl sm:p-7">
            {mode !== "2fa" && (
              <div role="group" aria-label="Account access" className="mb-4 flex rounded-xl border border-border/70 bg-black/50 p-1 sm:mb-5">
                {[
                  ["login", "Sign in"],
                  ["register", "Create account"],
                ].map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => switchMode(value)}
                    aria-pressed={mode === value}
                    disabled={submitting}
                    className={cn(
                      "min-h-11 flex-1 rounded-lg px-1 py-2 text-[13px] font-medium transition-colors focus-visible:outline focus-visible:outline-offset-2 focus-visible:outline-orange-400 min-[360px]:text-sm",
                      mode === value
                        ? "bg-orange-500 text-black shadow-[0_0_20px_rgba(249,115,22,0.25)]"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            <div>
              <h1 className="font-display text-xl font-bold tracking-tight text-white">
                {mode === "2fa"
                  ? "Two-factor verification"
                  : mode === "login"
                  ? "Welcome back"
                  : "Create your 8image account"}
              </h1>
              {mode !== "2fa" && selectedPack && (
                <p className="mt-2 text-sm font-medium text-orange-300">
                  {selectedPack.label} · {Number(selectedPack.tokens).toLocaleString()} tokens · ${selectedPack.amount_usd}
                  <span className="mt-1 block text-xs font-normal text-zinc-400">
                    Review your pack after signing in. You won&apos;t be charged here.
                  </span>
                </p>
              )}
              {mode === "2fa" ? (
                <p className="mt-2 text-sm text-zinc-400">
                  Use the six-digit code from your authenticator app or a one-time recovery code.
                </p>
              ) : mode === "register" ? (
                <div role="note" className="mt-2 space-y-1.5 text-[13px] leading-relaxed text-zinc-300">
                  {freeCount > 0 ? (
                    <>
                      <p>
                        Up to {freeCount} free watermarked {freeCount === 1 ? "photo" : "photos"}
                        {verificationRequired ? " after email verification" : ""}. No card needed.
                        {" "}Limits apply per account, device and network.
                      </p>
                      {verificationRequired && (
                        <p className="text-xs text-zinc-400">
                          We&apos;ll email you a verification link. You can buy tokens before verifying.
                        </p>
                      )}
                    </>
                  ) : (
                    <p>
                      One token per successful 8K photo. Packs start at ${entryAmount}.
                      {verificationRequired && " We’ll email you a verification link."}
                    </p>
                  )}
                </div>
              ) : !selectedPack && (
                <p className="mt-1 text-sm text-zinc-400">
                  Sign in to enhance a photo or open My photos.
                </p>
              )}
            </div>

            {error && (
              <div
                ref={alertRef}
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs leading-relaxed text-red-300"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="min-w-0 break-words">{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-4 space-y-3 sm:mt-5 sm:space-y-3.5" noValidate>
              {mode === "2fa" ? (
                <div>
                  <label
                    htmlFor="auth-2fa-code"
                    className="mb-1.5 block text-xs font-medium text-muted-foreground"
                  >
                    Authentication or recovery code
                  </label>
                  <input
                    id="auth-2fa-code"
                    name="two_factor_code"
                    type="text"
                    inputMode="text"
                    autoComplete="one-time-code"
                    autoFocus
                    maxLength={64}
                    value={twoFactorCode}
                    onChange={(e) => { setTwoFactorCode(e.target.value); setError(""); }}
                    placeholder="123456 or XXXX-XXXX"
                    className={INPUT_CLASS}
                  />
                </div>
              ) : (
                <>
              {mode === "register" && (
                <div>
                  <label
                    htmlFor="auth-name"
                    className="mb-1.5 block text-xs font-medium text-muted-foreground"
                  >
                    Name <span className="opacity-60">(optional)</span>
                  </label>
                  <input
                    id="auth-name"
                    name="name"
                    type="text"
                    autoComplete="name"
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex"
                    className={INPUT_CLASS}
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="mb-1.5 block text-xs font-medium text-muted-foreground"
                >
                  Email
                </label>
                <input
                  id="auth-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setError(""); }}
                  placeholder="you@example.com"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <PasswordField
                  key={mode}
                  id="auth-password"
                  name="password"
                  label="Password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (passwordError) setPasswordError("");
                    if (confirmPasswordError) setConfirmPasswordError("");
                    if (error) setError("");
                  }}
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  placeholder={mode === "login" ? "Your password" : "Create a strong password"}
                  required
                  error={passwordError}
                  showChecklist={mode === "register"}
                />
                {mode === "login" && (
                  <div className="mt-1.5 text-right">
                    <button
                      type="button"
                      onClick={() => navigate("/reset-password")}
                      className="inline-flex min-h-11 items-center px-1 text-xs text-orange-400/90 underline-offset-4 transition-colors hover:text-orange-300 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 sm:min-h-9"
                    >
                      Forgot password?
                    </button>
                  </div>
                )}
              </div>

              {mode === "register" && (
                <PasswordField
                  id="auth-confirm-password"
                  name="confirm_password"
                  label="Confirm password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (confirmPasswordError) setConfirmPasswordError("");
                    if (error) setError("");
                  }}
                  autoComplete="new-password"
                  placeholder="Re-enter your password"
                  required
                  error={confirmPasswordError}
                />
              )}

              {mode === "register" && captchaRequired && (
                <div className="rounded-xl border border-border/70 bg-black/30 px-0 py-2.5 sm:px-3">
                  <p className="mb-1 px-3 text-[11px] text-muted-foreground sm:px-0">
                    Please confirm you’re human.
                  </p>
                  <CaptchaWidget
                    siteKey={captcha.site_key}
                    onToken={setCaptchaToken}
                    resetKey={captchaKey}
                  />
                </div>
              )}
                </>
              )}

              <Button type="submit" size="lg" className="mt-1 w-full" disabled={submitting}>
                {submitting ? (
                  <InlineProgress active estimateMs={1800} />
                ) : (
                  <ArrowRight className="h-4 w-4" />
                )}
                {submitting
                  ? mode === "2fa"
                    ? "Verifying…"
                    : mode === "login"
                    ? "Signing in…"
                    : "Creating account…"
                  : mode === "2fa"
                  ? "Verify & sign in"
                  : mode === "login"
                  ? "Sign in"
                  : "Create account"}
              </Button>
              {mode === "2fa" && (
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="w-full"
                  onClick={cancelTwoFactor}
                  disabled={submitting}
                >
                  Back to sign in
                </Button>
              )}
            </form>

            {mode !== "2fa" && anyOAuth && (
              <>
                <div className="my-4 flex items-center gap-3 sm:my-5">
                  <div className="h-px flex-1 bg-border" />
                  <span className="font-display text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                    or continue with
                  </span>
                  <div className="h-px flex-1 bg-border" />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {configuredProviders.map((provider) => {
                    const Icon = PROVIDER_ICONS[provider];
                    const label = PROVIDER_LABELS[provider];
                    return (
                      <button
                        key={provider}
                        type="button"
                        onClick={() => startOAuth(provider)}
                        title={`Continue with ${label}`}
                        className={cn(
                          "inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-border bg-black/40 px-3 text-xs font-medium text-foreground transition-colors",
                          "hover:border-orange-500/50 hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
                        )}
                      >
                        <Icon className="h-4 w-4" />
                        {label}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          <p className="mt-3 text-center text-xs leading-relaxed text-zinc-400">
            By continuing you agree to our{" "}
            <button
              type="button"
              onClick={() => navigate("/terms")}
              className="inline-block py-1 text-orange-400/80 underline-offset-4 hover:text-orange-400 hover:underline"
            >
              Terms
            </button>
            ,{" "}
            <button
              type="button"
              onClick={() => navigate("/privacy")}
              className="inline-block py-1 text-orange-400/80 underline-offset-4 hover:text-orange-400 hover:underline"
            >
              Privacy Policy
            </button>{" "}
            and{" "}
            <button
              type="button"
              onClick={() => navigate("/refunds")}
              className="inline-block py-1 text-orange-400/80 underline-offset-4 hover:text-orange-400 hover:underline"
            >
              Refund Policy
            </button>
            .
          </p>

          <p className="mt-2 text-center font-display text-xs text-zinc-400 sm:mt-3">
            Powered by{" "}
            <a
              href="https://8thfloorhq.com"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-8 items-center px-1 text-orange-400/80 underline-offset-4 transition-colors hover:text-orange-400 hover:underline"
            >
              8thfloorhq.com
            </a>
          </p>
        </div>
      </div>
    </main>
  );
}
