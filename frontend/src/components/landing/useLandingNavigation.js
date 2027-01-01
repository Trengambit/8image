import { useCallback, useEffect, useRef } from "react";

const sections = ["samples", "details", "how-it-works", "showcase", "pricing", "faq"];

function currentSection() {
  const hash = window.location.hash.slice(1);
  return hash === "results" ? "showcase" : sections.includes(hash) ? hash : "";
}

function scrollToSection(id, smooth) {
  const target = id && document.getElementById(id);
  if (id && !target) return;
  const header = document.querySelector("header")?.getBoundingClientRect().height || 0;
  const top = target ? target.getBoundingClientRect().top + window.scrollY - header - 12 : 0;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  window.scrollTo({ top: Math.max(0, top), behavior: smooth && !reduce ? "smooth" : "auto" });
}

// The gallery and detail photos arrive separately. Keep the requested section
// in view as their heights settle, but release it as soon as the visitor moves.
export function useLandingNavigation(mainRef) {
  const pending = useRef("");
  const goTo = useCallback((id = "") => {
    pending.current = id;
    const url = new URL(window.location.href);
    url.hash = id;
    window.history.replaceState(window.history.state, "", url);
    scrollToSection(id, true);
  }, []);

  useEffect(() => {
    const root = mainRef.current;
    const align = () => {
      if (pending.current && pending.current === currentSection()) {
        scrollToSection(pending.current, false);
      }
    };
    const followLocation = () => {
      pending.current = currentSection();
      align();
    };
    const release = () => { pending.current = ""; };
    const events = ["wheel", "pointerdown", "touchstart", "keydown"];
    events.forEach((type) => window.addEventListener(type, release, { capture: true, passive: true }));
    window.addEventListener("hashchange", followLocation);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(align) : null;
    if (root) observer?.observe(root);
    followLocation();
    return () => {
      observer?.disconnect();
      window.removeEventListener("hashchange", followLocation);
      events.forEach((type) => window.removeEventListener(type, release, true));
    };
  }, [mainRef]);

  return goTo;
}
