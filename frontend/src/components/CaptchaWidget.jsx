import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

let turnstileScriptPromise = null;

function loadTurnstileScript() {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  if (window.turnstile) return Promise.resolve();
  if (!turnstileScriptPromise) {
    turnstileScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => {
        turnstileScriptPromise = null;
        reject(new Error("Could not load Turnstile."));
      };
      document.head.appendChild(script);
    });
  }
  return turnstileScriptPromise;
}

/**
 * Cloudflare Turnstile widget. Renders nothing when no site key is configured.
 * Change `resetKey` to remount/reset the challenge after an attempt.
 */
export function CaptchaWidget({ siteKey, onToken, resetKey = 0, className }) {
  const containerRef = useRef(null);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;

  useEffect(() => {
    if (!siteKey) return undefined;
    let cancelled = false;
    let widgetId = null;
    loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;
        containerRef.current.innerHTML = "";
        widgetId = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          theme: "dark",
          size: window.innerWidth < 340 ? "compact" : "flexible",
          callback: (token) => onTokenRef.current?.(token || ""),
          "expired-callback": () => onTokenRef.current?.(""),
          "error-callback": () => onTokenRef.current?.(""),
        });
      })
      .catch(() => {
        if (!cancelled) onTokenRef.current?.("");
      });
    return () => {
      cancelled = true;
      if (widgetId !== null && window.turnstile) {
        try {
          window.turnstile.remove(widgetId);
        } catch {
          // ignore
        }
      }
    };
  }, [siteKey, resetKey]);

  if (!siteKey) return null;
  return (
    <div
      ref={containerRef}
      data-testid="captcha-widget"
      className={cn("min-h-[65px] w-full", className)}
    />
  );
}
