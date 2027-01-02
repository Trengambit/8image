import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { Header, Footer, Notice, PublicHeader } from "@/components/Shell";
import { BusyProgress } from "@/components/ProgressBar";
import { Button } from "@/components/ui/button";
import EmailVerifyBanner from "@/components/EmailVerifyBanner";
import LandingPage from "@/pages/LandingPage";
import { Logo } from "@/components/Logo";
import { api, setCsrfToken, navigate } from "@/lib/api";
import { track } from "@/lib/analytics";
import { useCommunitySubmission } from "@/lib/useCommunitySubmission";
import { captureAttribution } from "@/lib/attribution";
import { applyRouteMeta } from "@/lib/routeMeta";

// Keep the public landing page in the initial bundle for fast first paint;
// every other route is split into its own chunk and loaded on demand.
const AuthPage = lazy(() => import("@/pages/AuthPage"));
const GeneratorPage = lazy(() => import("@/pages/GeneratorPage"));
const CommunitySubmission = lazy(() => import("@/components/ShowcaseSubmitModal"));
const HistoryPage = lazy(() => import("@/pages/HistoryPage"));
const AdminPage = lazy(() => import("@/pages/AdminPage"));
const AccountPage = lazy(() => import("@/pages/AccountPage"));
const ContactPage = lazy(() => import("@/pages/ContactPage"));
const VerifyEmailPage = lazy(() => import("@/pages/VerifyEmailPage"));
const LegalPage = lazy(() => import("@/pages/LegalPage"));
const ResetPasswordPage = lazy(() => import("@/pages/ResetPasswordPage"));
const TestimonialsPage = lazy(() => import("@/pages/TestimonialsPage"));
const HelpPage = lazy(() => import("@/pages/HelpPage"));

const LEGAL_PATHS = new Set(["/terms", "/privacy", "/refunds", "/acceptable-use"]);
const AUTH_PATHS = new Set(["/login", "/signup"]);
const CONTACT_PATHS = new Set(["/contact", "/report-abuse"]);
const SHOWCASE_PATHS = new Set(["/showcase", "/testimonials"]);
const HELP_PATHS = new Set(["/help"]);
const PROTECTED_PATHS = new Set(["/history", "/billing", "/account", "/admin"]);
const KNOWN_PATHS = new Set([
  "/",
  "/landing",
  "/login",
  "/signup",
  "/contact",
  "/report-abuse",
  "/verify-email",
  "/history",
  "/billing",
  "/account",
  "/admin",
  "/reset-password",
  "/showcase",
  "/testimonials",
  "/help",
  ...LEGAL_PATHS,
]);
const normalizePath = (value) => (value === "/testimonials" ? "/showcase" : value);
const resolvePath = (value) => {
  const normalized = normalizePath(value);
  return KNOWN_PATHS.has(normalized) ? normalized : "/";
};

// Legacy /billing links (old bookmarks, OAuth `next` targets and emails) open
// the Account hub's Tokens & billing tab. Rewrite the URL before routing so
// the canonical location is /account?tab=tokens; keep ?pack= and other params.
function resolveAppPath() {
  if (window.location.pathname === "/billing") {
    const url = new URL(window.location.href);
    url.pathname = "/account";
    url.searchParams.set("tab", "tokens");
    window.history.replaceState({}, "", url.pathname + url.search + url.hash);
    return resolvePath("/account");
  }
  return resolvePath(window.location.pathname);
}

const INITIAL_AUTH = {
  loading: true,
  user: null,
  csrfToken: "",
  oauth: {},
  stripeEnabled: false,
  emailEnabled: false,
  tokenPacks: [],
  bestUnitPriceUsd: 0,
  freeGenerations: 2,
  historyRetentionDays: 14,
  imageRetentionDays: 14,
  maxUploadMb: 50,
  captcha: { enabled: false, site_key: "" },
  twoFactorPending: false,
  emailVerificationRequired: false,
  analyticsEnabled: false,
  // Local-only auto-shutdown mode (SAAS_MODE=0). null means the backend did
  // not report it; fall back to loopback-host detection in that case.
  autoShutdown: null,
  // True after a retryable /api/auth/me failure while signed out.
  meFailed: false,
};

function clientLog(level, message) {
  fetch("/client-log", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ level, message }),
    keepalive: true,
  }).catch(() => {});
}

function cleanQuery(keys) {
  const url = new URL(window.location.href);
  keys.forEach((key) => url.searchParams.delete(key));
  const search = url.searchParams.toString();
  window.history.replaceState({}, "", url.pathname + (search ? `?${search}` : ""));
}

function AdminDenied() {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/40 px-6 py-16 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-red-500/30 bg-red-500/10 text-red-400">
        <ShieldAlert className="h-6 w-6" />
      </div>
      <h1 className="font-display text-xl font-bold text-white">Admins only</h1>
      <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
        This area is restricted to admin accounts. If you think you should have access, contact
        the account owner.
      </p>
      <Button type="button" className="mt-5" onClick={() => navigate("/")}>
        Back to Enhance
      </Button>
    </div>
  );
}

function FullPageLoading() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4">
      <Logo size={68} />
      <BusyProgress
        active
        label="Loading 8image"
        estimateMs={2400}
        className="w-64"
      />
    </div>
  );
}

function InlineLoading({ label = "Loading…" }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[45vh] w-full flex-col items-center justify-center gap-3 font-display text-xs text-muted-foreground"
    >
      <BusyProgress active label={label} estimateMs={2200} className="w-72" />
      {label}
    </div>
  );
}

export default function App() {
  const [auth, setAuth] = useState(INITIAL_AUTH);
  const [path, setPath] = useState(() => resolveAppPath());
  const acceptedRef = useRef(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const sharing = useCommunitySubmission(auth.user?.id, path);

  // The free-trial original is available for comparison on this visit only.
  // Never put it in browser storage, the URL or the navigation history.
  useEffect(() => {
    if (path !== "/history" || auth.user?.id !== acceptedRef.current?.owner) {
      acceptedRef.current = null;
    }
  }, [path, auth.user?.id]);

  function showAcceptedPhoto(generation, trialFile) {
    // popstate can update the route before a batched React state write lands.
    acceptedRef.current = { generation, trialFile, owner: auth.user.id };
    navigate("/history");
  }

  const submission = sharing.job && (
    <Suspense fallback={null}>
      <CommunitySubmission
        sharing={sharing}
        onCheck={() => {
          sharing.dismiss();
          acceptedRef.current = null;
          setHistoryVersion((version) => version + 1);
          navigate("/history");
        }}
      />
    </Suspense>
  );
  const [notice, setNotice] = useState(null);
  const checkoutHandledRef = useRef(false);
  const lastPageViewRef = useRef("");
  const lastMetaPathRef = useRef(path);
  const authRequestRef = useRef(false);
  // A refund refresh from My photos may finish after a new charge, another
  // account update or logout. Only apply the newest account snapshot.
  const accountVersion = useRef(0);
  const lastAuthAttemptRef = useRef(0);

  const applyAuthData = useCallback((data) => {
    accountVersion.current++;
    if (data?.csrf_token) setCsrfToken(data.csrf_token);
    setAuth((prev) => {
      const autoShutdown =
        typeof data?.auto_shutdown === "boolean"
          ? data.auto_shutdown
          : typeof data?.saas_mode === "boolean"
          ? !data.saas_mode
          : prev.autoShutdown;
      return {
        ...prev,
        loading: false,
        user: data?.user ?? null,
        csrfToken: data?.csrf_token || prev.csrfToken,
        oauth: data?.oauth ?? prev.oauth,
        stripeEnabled: data?.stripe_enabled ?? prev.stripeEnabled,
        emailEnabled: data?.email_enabled ?? prev.emailEnabled,
        tokenPacks: data?.token_packs ?? prev.tokenPacks,
        bestUnitPriceUsd: data?.best_unit_price_usd ?? prev.bestUnitPriceUsd,
        freeGenerations: data?.free_generations_per_account ?? prev.freeGenerations,
        historyRetentionDays: data?.history_retention_days ?? prev.historyRetentionDays,
        imageRetentionDays: data?.image_retention_days ?? prev.imageRetentionDays,
        maxUploadMb: data?.max_upload_mb ?? prev.maxUploadMb,
        captcha: data?.captcha ?? prev.captcha,
        twoFactorPending: data?.two_factor_pending ?? prev.twoFactorPending,
        emailVerificationRequired:
          data?.email_verification_required ?? prev.emailVerificationRequired,
        analyticsEnabled: data?.analytics_enabled ?? prev.analyticsEnabled,
        autoShutdown,
        meFailed: false,
      };
    });
    // A successful auth response clears stale connectivity/auth errors, but
    // keeps an explicit "session ended" message until the visitor signs in.
    setNotice((prev) => {
      if (!prev) return prev;
      if (prev.source === "auth_network") return null;
      if (prev.source === "session_expired" || prev.source === "oauth_error") return prev;
      if (prev.type === "error") return null;
      return prev;
    });
  }, []);

  const refreshAuth = useCallback(async (options = {}) => {
    const silent = !!(options && typeof options === "object" && options.silent);
    if (authRequestRef.current) return null;
    authRequestRef.current = true;
    const version = ++accountVersion.current;
    lastAuthAttemptRef.current = Date.now();
    try {
      const data = await api("/api/auth/me");
      if (version !== accountVersion.current) return null;
      applyAuthData(data);
      return data;
    } catch {
      if (version !== accountVersion.current) return null;
      setAuth((prev) => ({ ...prev, loading: false, meFailed: true }));
      if (!silent) {
        setNotice((prev) => {
          if (prev?.type === "error" || prev?.type === "loading") return prev;
          return {
            type: "info",
            source: "auth_network",
            message:
              "Couldn't reach 8image just now — we'll retry automatically. You can still sign in.",
          };
        });
      }
      return null;
    } finally {
      authRequestRef.current = false;
    }
  }, [applyAuthData]);

  const refreshUser = useCallback(
    async (immediateUser) => {
      const version = ++accountVersion.current;
      if (immediateUser) {
        setAuth((prev) => ({ ...prev, user: immediateUser }));
        return;
      }
      try {
        const data = await api("/api/auth/me");
        if (version === accountVersion.current) applyAuthData(data);
      } catch {
        // Keep the current user state; the next action will surface errors.
      }
    },
    [applyAuthData]
  );

  // Initial auth load + client error reporting.
  useEffect(() => {
    captureAttribution();
    refreshAuth();

    const onError = (e) =>
      clientLog("error", `window error: ${e.message || e.error || "unknown"}`);
    const onRejection = (e) =>
      clientLog("error", `unhandled rejection: ${e.reason?.message || String(e.reason)}`);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    // A stale tab can request a route chunk removed by a newer deploy; reload
    // once to pick up the new asset manifest instead of failing the navigation.
    const onPreloadError = (event) => {
      event.preventDefault();
      window.location.reload();
    };
    window.addEventListener("vite:preloadError", onPreloadError);
    const onUnauthorized = () => {
      accountVersion.current++;
      setNotice({
        type: "error",
        source: "session_expired",
        message: "Your session ended. Please sign in again.",
      });
      setAuth((prev) => ({ ...prev, user: null, loading: false, meFailed: false }));
      setPath("/");
      window.history.replaceState({}, "", "/");
      refreshAuth({ silent: true });
    };
    window.addEventListener("8image:unauthorized", onUnauthorized);

    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      window.removeEventListener("vite:preloadError", onPreloadError);
      window.removeEventListener("8image:unauthorized", onUnauthorized);
    };
  }, [refreshAuth]);

  // Local desktop auto-shutdown heartbeat. SaaS deployments report
  // auto_shutdown=false (or saas_mode=true) so open tabs never poll the
  // server every 3s. If an older backend omits the flag, only loopback hosts
  // keep the heartbeat so local desktop mode still works safely.
  useEffect(() => {
    if (auth.loading) return undefined;
    const host = window.location.hostname;
    const isLoopback =
      host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
    const autoShutdown =
      typeof auth.autoShutdown === "boolean" ? auth.autoShutdown : isLoopback;
    if (!autoShutdown) return undefined;

    const beat = () =>
      fetch("/heartbeat", { method: "POST", keepalive: true }).catch(() => {});
    beat();
    const id = setInterval(beat, 3000);
    const onPageHide = () => {
      try {
        navigator.sendBeacon("/bye");
      } catch {
        // ignore
      }
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      clearInterval(id);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [auth.loading, auth.autoShutdown]);

  // If the initial /api/auth/me failed, retry when the browser comes back
  // online, regains focus or a signed-out tab becomes visible again.
  useEffect(() => {
    if (auth.loading || auth.user || !auth.meFailed) return undefined;
    const retry = (force = false) => {
      if (authRequestRef.current) return;
      if (!force && Date.now() - lastAuthAttemptRef.current < 2000) return;
      refreshAuth({ silent: true });
    };
    const onOnline = () => retry(true);
    const onFocus = () => retry(false);
    const onVisibility = () => {
      if (document.visibilityState === "visible") retry(false);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [auth.loading, auth.user, auth.meFailed, refreshAuth]);

  // Entering the login/signup screens after a failed initial auth check gets
  // one immediate retry so OAuth buttons and account config appear promptly.
  useEffect(() => {
    if (auth.loading || auth.user || !auth.meFailed) return;
    if (!AUTH_PATHS.has(path) && !PROTECTED_PATHS.has(path)) return;
    if (authRequestRef.current) return;
    if (Date.now() - lastAuthAttemptRef.current < 750) return;
    refreshAuth({ silent: true });
  }, [path, auth.loading, auth.user, auth.meFailed, refreshAuth]);

  // Keep the tab title, description and social meta aligned with SPA
  // navigation. The public gallery uses the same server-aligned metadata
  // (title, description, canonical, og:url, og/twitter tags) as every route.
  useEffect(() => {
    if (lastMetaPathRef.current === path) return;
    lastMetaPathRef.current = path;
    applyRouteMeta(path);
  }, [path]);

  // A transient auth-network notice shouldn't follow the visitor around.
  useEffect(() => {
    setNotice((prev) => (prev?.source === "auth_network" ? null : prev));
  }, [path]);

  // First-party page-view analytics (skips admin, Do Not Track and opted-out).
  useEffect(() => {
    if (auth.loading || !auth.analyticsEnabled) return;
    if (auth.user?.is_admin) return;
    const viewKey = `${path}:${auth.user ? "in" : "out"}`;
    if (lastPageViewRef.current === viewKey) return;
    lastPageViewRef.current = viewKey;
    track("page_view", { path, meta: { signed_in: !!auth.user } });
  }, [auth.loading, auth.analyticsEnabled, auth.user, path]);

  // Signed-in visitors never need the login/signup screens.
  useEffect(() => {
    if (!auth.loading && auth.user && AUTH_PATHS.has(path)) {
      navigate("/", { replace: true });
    }
  }, [auth.loading, auth.user, path]);

  // Keep route state in sync with browser back/forward and navigate().
  useEffect(() => {
    if (window.location.pathname === "/testimonials") {
      window.history.replaceState({}, "", "/showcase" + window.location.search + window.location.hash);
    }
  }, []);

  useEffect(() => {
    const onPop = () => {
      const next = resolveAppPath();
      setPath(next);
      // Firefox also sends popstate on a chapter link. A second scroll
      // here would cancel the browser's jump to that heading.
      if (!window.location.hash) window.scrollTo(0, 0);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Resolve OAuth errors and Stripe Checkout return parameters once auth is known.
  useEffect(() => {
    if (auth.loading) return;
    const params = new URLSearchParams(window.location.search);

    const authError = params.get("auth_error");
    if (authError) {
      setNotice({ type: "error", source: "oauth_error", message: authError });
      cleanQuery(["auth_error"]);
    }
    if (params.get("auth") === "success") {
      cleanQuery(["auth"]);
    }

    const checkout = params.get("checkout");
    if (checkout === "cancel") {
      setNotice({ type: "info", message: "Checkout cancelled — no charge was made." });
      cleanQuery(["checkout", "session_id"]);
      return;
    }
    if (checkout === "success") {
      if (!auth.user) return; // wait for the session to load
      const sessionId = params.get("session_id");
      if (!sessionId) {
        cleanQuery(["checkout", "session_id"]);
        return;
      }
      if (checkoutHandledRef.current) return;
      checkoutHandledRef.current = true;
      (async () => {
        setNotice({ type: "loading", message: "Confirming your payment…" });
        try {
          const data = await api("/api/billing/confirm", {
            method: "POST",
            body: { session_id: sessionId },
          });
          if (data.user) accountVersion.current++;
          if (data.paid) {
            setAuth((prev) => ({ ...prev, user: data.user }));
            setNotice({
              type: "success",
              message: `Payment received — ${data.tokens_added} token${
                data.tokens_added === 1 ? "" : "s"
              } added to your balance.`,
            });
          } else {
            if (data.user) setAuth((prev) => ({ ...prev, user: data.user }));
            setNotice({
              type: "info",
              message:
                "Payment is still processing. Your tokens will appear as soon as Stripe confirms it.",
            });
          }
        } catch (err) {
          setNotice({
            type: "error",
            message:
              err.message ||
              "Could not confirm the payment yet. If you were charged, your tokens will be applied by the Stripe webhook.",
          });
        } finally {
          cleanQuery(["checkout", "session_id"]);
          navigate("/account?tab=tokens", { replace: true });
        }
      })();
    }
  }, [auth.loading, auth.user]);

  // Auto-dismiss non-error notices after a while.
  useEffect(() => {
    if (!notice || notice.type === "loading" || notice.type === "error") return undefined;
    const id = setTimeout(() => setNotice(null), 7000);
    return () => clearTimeout(id);
  }, [notice]);

  const handleAuthed = (data) => {
    setNotice(null);
    applyAuthData(data);
    const params = new URLSearchParams(window.location.search);
    const packParam = params.get("pack");
    // A pack belongs to this signup or login URL. Going Back and choosing
    // a free trial must discard a previous visit to a paid pack.
    const packOptions = data.token_packs || auth.tokenPacks || [];
    const chosenPack = packOptions.some((pack) => pack.id === packParam) ? packParam : null;
    // Keep the query string of the page the visitor was trying to reach, so
    // protected deep links such as /account?tab=tokens (and legacy /billing)
    // survive the sign-in round-trip.
    let target = window.location.pathname + window.location.search;
    let targetPath = window.location.pathname;
    if (AUTH_PATHS.has(path)) {
      target =
        chosenPack && !data.user?.is_admin
          ? `/account?tab=tokens&pack=${encodeURIComponent(chosenPack)}`
          : "/";
      targetPath = target.split("?")[0];
      if (path === "/signup") {
        const hasTrial = (data.user?.free_generations_remaining ?? 0) > 0;
        const hasTokens = (data.user?.token_balance ?? 0) > 0;
        const email = data.user?.email || "your inbox";
        const noTrial = !hasTrial && !hasTokens && !data.user?.is_admin;
        if (data.verification_email_sent) {
          setNotice({
            type: "success",
            message:
              hasTrial
                ? `Account created! We sent a verification link to ${email} — verify it to unlock your free trial enhancements.`
                : `Account created! We sent a verification link to ${email}.${
                    noTrial
                      ? " The free trial isn't available for this account. You can buy tokens in Account → Tokens & billing."
                      : ""
                  }`,
          });
        } else if (noTrial) {
          setNotice({
            type: "info",
            message:
              "Account created. The free trial isn't available for this account. You can buy tokens in Account → Tokens & billing.",
          });
        }
      }
    } else if (path === "/admin" && !data.user?.is_admin) {
      target = "/";
      targetPath = "/";
    }
    if (!KNOWN_PATHS.has(targetPath) || (targetPath === "/admin" && !data.user?.is_admin)) {
      target = "/";
    }
    navigate(target, { replace: true });
  };

  const handleLogout = async () => {
    accountVersion.current++;
    try {
      const data = await api("/api/auth/logout", { method: "POST" });
      if (data?.csrf_token) setCsrfToken(data.csrf_token);
    } catch {
      // Even if the request fails, clear local auth state below.
    }
    accountVersion.current++;
    setAuth((prev) => ({
      ...INITIAL_AUTH,
      loading: false,
      oauth: prev.oauth,
      stripeEnabled: prev.stripeEnabled,
      emailEnabled: prev.emailEnabled,
      tokenPacks: prev.tokenPacks,
      bestUnitPriceUsd: prev.bestUnitPriceUsd,
      freeGenerations: prev.freeGenerations,
      historyRetentionDays: prev.historyRetentionDays,
      imageRetentionDays: prev.imageRetentionDays,
      maxUploadMb: prev.maxUploadMb,
      captcha: prev.captcha,
      twoFactorPending: false,
      emailVerificationRequired: prev.emailVerificationRequired,
      analyticsEnabled: prev.analyticsEnabled,
      autoShutdown: prev.autoShutdown,
      meFailed: false,
    }));
    setNotice(null);
    navigate("/", { replace: true });
  };

  const config = useMemo(
    () => ({
      freeGenerations: auth.freeGenerations,
      maxUploadMb: auth.maxUploadMb,
      historyRetentionDays: auth.historyRetentionDays,
      imageRetentionDays: auth.imageRetentionDays,
      tokenPacks: auth.tokenPacks,
      bestUnitPriceUsd: auth.bestUnitPriceUsd,
      emailEnabled: auth.emailEnabled,
      stripeEnabled: auth.stripeEnabled,
      oauth: auth.oauth,
      captcha: auth.captcha,
      twoFactorPending: auth.twoFactorPending,
      emailVerificationRequired: auth.emailVerificationRequired,
    }),
    [
      auth.freeGenerations,
      auth.maxUploadMb,
      auth.historyRetentionDays,
      auth.imageRetentionDays,
      auth.tokenPacks,
      auth.bestUnitPriceUsd,
      auth.emailEnabled,
      auth.stripeEnabled,
      auth.oauth,
      auth.captcha,
      auth.twoFactorPending,
      auth.emailVerificationRequired,
    ]
  );

  if (auth.loading) return <FullPageLoading />;

  if (SHOWCASE_PATHS.has(path) && !auth.user) {
    return (
      <>
        <Notice notice={notice} onDismiss={() => setNotice(null)} />
        <div className="flex min-h-dvh flex-col">
          <PublicHeader hasFree={auth.freeGenerations > 0} />
          <main className="w-full flex-1 px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
            <Suspense fallback={<InlineLoading label="Loading Community…" />}>
              <TestimonialsPage auth={auth} refreshUser={refreshUser} />
            </Suspense>
          </main>
          <Footer />
        </div>
      </>
    );
  }

  // Signed-out visitors get the public shell for the help hub. Signed-in
  // visitors keep the app header (Help is in the avatar menu) so the frame
  // never jumps from app chrome to marketing chrome.
  if (HELP_PATHS.has(path) && !auth.user) {
    return (
      <>
        <Notice notice={notice} onDismiss={() => setNotice(null)} />
        <div className="flex min-h-dvh flex-col">
          <PublicHeader hasFree={auth.freeGenerations > 0} />
          <main className="w-full flex-1">
            <Suspense fallback={<InlineLoading label="Loading help & tutorials…" />}>
              <HelpPage auth={auth} signedIn={false} />
            </Suspense>
          </main>
          <Footer />
        </div>
      </>
    );
  }

  if (!auth.user) {
    if (path === "/reset-password") {
      return (
        <>
          <Notice notice={notice} onDismiss={() => setNotice(null)} />
          <Suspense fallback={<FullPageLoading />}>
            <ResetPasswordPage auth={auth} />
          </Suspense>
        </>
      );
    }
    if (path === "/verify-email") {
      return (
        <>
          <Notice notice={notice} onDismiss={() => setNotice(null)} />
          <Suspense fallback={<FullPageLoading />}>
            <VerifyEmailPage auth={auth} onVerified={refreshAuth} />
          </Suspense>
        </>
      );
    }
    if (LEGAL_PATHS.has(path)) {
      return (
        <>
          <Notice notice={notice} onDismiss={() => setNotice(null)} />
          <Suspense fallback={<FullPageLoading />}>
            <LegalPage
              path={path}
              publicView
              hasFree={auth.freeGenerations > 0}
              onBack={() => navigate("/", { replace: true })}
            />
          </Suspense>
        </>
      );
    }
    if (CONTACT_PATHS.has(path)) {
      return (
        <>
          <Notice notice={notice} onDismiss={() => setNotice(null)} />
          <div className="flex min-h-dvh flex-col">
            <PublicHeader hasFree={auth.freeGenerations > 0} />
            <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
              <Suspense fallback={<InlineLoading label="Loading contact…" />}>
                <ContactPage
                  key={path}
                  forcedTopic={path === "/report-abuse" ? "abuse" : "general"}
                />
              </Suspense>
            </main>
            <Footer />
          </div>
        </>
      );
    }
    if (AUTH_PATHS.has(path)) {
      const mode = path === "/signup" ? "register" : "login";
      const pack = new URLSearchParams(window.location.search).get("pack");
      const nextPath =
        pack && auth.tokenPacks?.some((option) => option.id === pack)
          ? `/account?tab=tokens&pack=${encodeURIComponent(pack)}`
          : "/";
      return (
        <>
          <Notice notice={notice} onDismiss={() => setNotice(null)} />
          <Suspense fallback={<FullPageLoading />}>
            <AuthPage
              auth={auth}
              initialMode={mode}
              nextPath={nextPath}
              onAuthed={handleAuthed}
            />
          </Suspense>
        </>
      );
    }
    if (PROTECTED_PATHS.has(path)) {
      return (
        <>
          <Notice notice={notice} onDismiss={() => setNotice(null)} />
          <Suspense fallback={<FullPageLoading />}>
            <AuthPage
              key={path}
              auth={auth}
              initialMode="login"
              nextPath={path + window.location.search}
              onAuthed={handleAuthed}
            />
          </Suspense>
        </>
      );
    }
    return (
      <>
        <Notice notice={notice} onDismiss={() => setNotice(null)} />
        <LandingPage auth={auth} />
      </>
    );
  }

  if (path === "/reset-password") {
    return (
      <>
        <Notice notice={notice} onDismiss={() => setNotice(null)} />
        <Suspense fallback={<FullPageLoading />}>
          <ResetPasswordPage auth={auth} />
        </Suspense>
      </>
    );
  }

  if (path === "/verify-email") {
    return (
      <>
        <Notice notice={notice} onDismiss={() => setNotice(null)} />
        <Suspense fallback={<FullPageLoading />}>
          <VerifyEmailPage auth={auth} onVerified={refreshAuth} />
        </Suspense>
      </>
    );
  }

  if (AUTH_PATHS.has(path)) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <BusyProgress active label="Signing you in" estimateMs={2000} className="w-64" />
      </div>
    );
  }

  if (path === "/landing") {
    return (
      <>
        <Notice notice={notice} onDismiss={() => setNotice(null)} />
        {submission}
        <LandingPage auth={auth} />
      </>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-0">
      <Notice notice={notice} onDismiss={() => setNotice(null)} />
      <Header user={auth.user} path={path} onLogout={handleLogout} />
      {submission}
      {auth.emailVerificationRequired &&
        !auth.user.email_verified &&
        !auth.user.is_admin && (
          <EmailVerifyBanner user={auth.user} refreshAuth={refreshAuth} />
        )}
      {path === "/help" ? (
        <main className="w-full flex-1">
          <Suspense fallback={<InlineLoading label="Loading help & tutorials…" />}>
            <HelpPage auth={auth} signedIn />
          </Suspense>
        </main>
      ) : (
        <main className="w-full flex-1 px-4 py-5 sm:px-6 sm:py-8 lg:px-8">
          <Suspense fallback={<InlineLoading />}>
            {path === "/" && (
              <GeneratorPage
                user={auth.user}
                refreshUser={refreshUser}
                config={config}
                onAccepted={showAcceptedPhoto}
              />
            )}
            {path === "/history" && (
              <HistoryPage
                key={`${auth.user.id}:${historyVersion}`}
                accepted={acceptedRef.current?.owner === auth.user.id ? acceptedRef.current : null}
                sharing={sharing}
                config={config}
                user={auth.user}
                refreshUser={refreshUser}
              />
            )}
            {(path === "/account" || path === "/billing") && (
              <AccountPage
                user={auth.user}
                config={config}
                refreshUser={refreshUser}
                onLogout={handleLogout}
              />
            )}
            {SHOWCASE_PATHS.has(path) && (
              <TestimonialsPage user={auth.user} auth={auth} refreshUser={refreshUser} />
            )}
            {path === "/admin" &&
              (auth.user.is_admin ? <AdminPage user={auth.user} /> : <AdminDenied />)}
            {CONTACT_PATHS.has(path) && (
              <ContactPage
                key={path}
                forcedTopic={path === "/report-abuse" ? "abuse" : "general"}
              />
            )}
            {LEGAL_PATHS.has(path) && (
              <LegalPage path={path} onBack={() => navigate("/")} />
            )}
          </Suspense>
        </main>
      )}
      <Footer />
    </div>
  );
}
