import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Lock, Unlock } from "lucide-react";
import { cn } from "@/lib/utils";

// Touch sliders stay locked so a single accidental touch or a scroll that
// starts on a slider never changes the value. On a coarse pointer:
//   locked (red) --first tap--> corner toast "Press one more time to unlock"
//   --second press within ~4s--> armed (orange, "Drag to adjust now")
//   --horizontal drag--> adjusts the value; release re-locks.
// A vertical swipe/scroll started on a locked slider keeps scrolling the page
// and never unlocks it. Mouse, keyboard (arrow keys) and programmatic
// input/change events are never gated: the component only suppresses a
// touch-origin value change while the slider is locked. Desktop fine pointers
// therefore never lock and stay immediate.
const TAP_MAX_MS = 450;
const UNLOCK_WINDOW_MS = 4000;
const ARM_TIMEOUT_MS = 4000;
const MOVE_TOLERANCE = 10;
const TRAILING_TOUCH_BLOCK_MS = 180;
const TOAST_VISIBLE_MS = 3200;

// One shared corner toast for every TouchRange. The module-level owner token
// guarantees only the slider that was actually tapped renders the toast, so
// there is always exactly one `slider-unlock-toast` in the document.
let toastOwner = null;
let toastTimer = null;
const toastListeners = new Set();

function emitToast() {
  toastListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // A stale subscriber must never break the toast.
    }
  });
}

function subscribeToast(listener) {
  toastListeners.add(listener);
  return () => toastListeners.delete(listener);
}

function getToastOwner() {
  return toastOwner;
}

function showUnlockToast(owner) {
  if (toastTimer) window.clearTimeout(toastTimer);
  toastOwner = owner;
  toastTimer = window.setTimeout(() => {
    toastTimer = null;
    if (toastOwner === owner) {
      toastOwner = null;
      emitToast();
    }
  }, TOAST_VISIBLE_MS);
  emitToast();
}

function hideUnlockToast(owner) {
  if (toastOwner !== owner) return;
  if (toastTimer) {
    window.clearTimeout(toastTimer);
    toastTimer = null;
  }
  toastOwner = null;
  emitToast();
}

function nowMs() {
  return typeof performance !== "undefined" && performance.now
    ? performance.now()
    : Date.now();
}

export function useCoarsePointer() {
  const [coarse, setCoarse] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }
    return window.matchMedia("(pointer: coarse)").matches;
  });
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return undefined;
    }
    const query = window.matchMedia("(pointer: coarse)");
    const update = () => setCoarse(query.matches);
    update();
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", update);
      return () => query.removeEventListener("change", update);
    }
    if (typeof query.addListener === "function") {
      query.addListener(update);
      return () => query.removeListener(update);
    }
    return undefined;
  }, []);
  return coarse;
}

/** Shared corner toast shown after the first tap on a locked slider. */
export function SliderUnlockToast({ visible }) {
  if (!visible || typeof document === "undefined") return null;
  return createPortal(
    <div
      role="status"
      aria-live="polite"
      data-testid="slider-unlock-toast"
      className="pointer-events-none fixed right-3 top-20 z-[140] flex items-center gap-2 rounded-xl border border-red-500/60 bg-[#1d0c0d] px-3 py-2 text-xs font-medium text-red-100 shadow-2xl shadow-black/60 sm:right-5 sm:top-24"
    >
      <Lock className="h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" />
      <span>Press one more time to unlock</span>
    </div>,
    document.body
  );
}

/**
 * Native `<input type="range">` with a touch-only two-press lock. All native
 * props (id, data-testid, min/max/step, value, aria-*, disabled) pass straight
 * through to the input, so keyboard, screen readers and Playwright range
 * setters keep working unchanged.
 */
export function TouchRange({
  id,
  value,
  onChange,
  disabled = false,
  className,
  title,
  "data-testid": testId,
  "aria-describedby": ariaDescribedBy,
  ...rest
}) {
  const coarse = useCoarsePointer();
  const [armed, setArmed] = useState(false);
  const ownerRef = useRef(null);
  if (ownerRef.current === null) ownerRef.current = {};
  const owner = ownerRef.current;
  const activeToastOwner = useSyncExternalStore(
    subscribeToast,
    getToastOwner,
    () => null
  );
  const valueRef = useRef(value);
  valueRef.current = value;
  const stateRef = useRef({
    armed: false,
    touching: false,
    suppress: false,
    pendingArm: false,
    gestureMoved: false,
    changed: false,
    startX: 0,
    startY: 0,
    startedAt: 0,
    lastTapAt: 0,
    blockUntil: 0,
    armTimer: null,
  });

  useEffect(
    () => () => {
      const state = stateRef.current;
      if (state.armTimer) window.clearTimeout(state.armTimer);
      hideUnlockToast(owner);
    },
    [owner]
  );

  const clearArmTimer = () => {
    const state = stateRef.current;
    if (state.armTimer) {
      window.clearTimeout(state.armTimer);
      state.armTimer = null;
    }
  };

  const disarm = () => {
    const state = stateRef.current;
    state.armed = false;
    state.pendingArm = false;
    state.suppress = false;
    clearArmTimer();
    hideUnlockToast(owner);
    setArmed(false);
  };

  const scheduleArmExpiry = (delay = ARM_TIMEOUT_MS) => {
    const state = stateRef.current;
    clearArmTimer();
    state.armTimer = window.setTimeout(() => {
      state.armTimer = null;
      if (state.armed && state.touching) {
        // Never lock mid-drag; re-check after the finger has had time to lift.
        scheduleArmExpiry(750);
        return;
      }
      if (!state.armed) return;
      state.armed = false;
      state.pendingArm = false;
      state.suppress = false;
      setArmed(false);
    }, delay);
  };

  const arm = () => {
    const state = stateRef.current;
    state.armed = true;
    state.pendingArm = false;
    state.suppress = false;
    hideUnlockToast(owner);
    scheduleArmExpiry();
    setArmed(true);
  };

  const handleTouchStart = (event) => {
    if (disabled) return;
    const touch = event.changedTouches?.[0];
    if (!touch) return;
    const state = stateRef.current;
    if (state.touching) return;
    const now = nowMs();
    state.touching = true;
    state.startX = touch.clientX;
    state.startY = touch.clientY;
    state.startedAt = now;
    state.gestureMoved = false;
    state.changed = false;
    state.blockUntil = 0;
    if (state.armed) {
      state.pendingArm = false;
      // Armed: still require a real horizontal drag in this gesture before
      // changes apply, so a stray tap on the track cannot jump the value.
      state.suppress = true;
      scheduleArmExpiry();
      return;
    }
    state.suppress = true;
    // A second press inside the unlock window may continue into a drag.
    // Keep it suppressed until it actually moves horizontally, so a plain
    // tap never jumps the value while a press-press-drag does adjust it.
    state.pendingArm =
      state.lastTapAt > 0 && now - state.lastTapAt <= UNLOCK_WINDOW_MS;
  };

  const handleTouchMove = (event) => {
    const state = stateRef.current;
    if (!state.touching) return;
    const touch = event.touches?.[0] || event.changedTouches?.[0];
    if (!touch) return;
    if (state.gestureMoved) return;
    const dx = touch.clientX - state.startX;
    const dy = touch.clientY - state.startY;
    if (Math.hypot(dx, dy) <= MOVE_TOLERANCE) return;
    state.gestureMoved = true;
    if (state.armed) scheduleArmExpiry();
    if (state.armed) {
      if (Math.abs(dx) > Math.abs(dy)) {
        state.suppress = false;
      } else {
        state.suppress = true;
      }
      return;
    }
    if (state.pendingArm) {
      state.pendingArm = false;
      if (Math.abs(dx) > Math.abs(dy)) {
        // Second press + horizontal drag: unlock and adjust in one gesture.
        arm();
        state.suppress = false;
      } else {
        // Vertical scroll started on a locked slider: never unlock from that.
        state.suppress = true;
        state.lastTapAt = 0;
        hideUnlockToast(owner);
      }
    }
  };

  const finishTouch = (now) => {
    const state = stateRef.current;
    state.touching = false;
    state.blockUntil = now + TRAILING_TOUCH_BLOCK_MS;
  };

  const handleTouchEnd = () => {
    const state = stateRef.current;
    if (!state.touching) return;
    const now = nowMs();
    const duration = now - state.startedAt;
    const isQuickTap = !state.gestureMoved && duration <= TAP_MAX_MS;
    finishTouch(now);
    if (state.pendingArm) {
      state.pendingArm = false;
      state.lastTapAt = 0;
      if (state.gestureMoved) {
        // Horizontal drag already unlocked + adjusted during this gesture.
        if (state.armed) {
          disarm();
          state.blockUntil = 0;
        } else {
          state.suppress = false;
        }
      } else if (isQuickTap || !state.gestureMoved) {
        // Second press completed the two-press unlock: stay armed for the
        // next drag.
        arm();
      }
      return;
    }
    if (state.armed) {
      state.lastTapAt = 0;
      if (state.gestureMoved) {
        // The adjustment happened: re-lock for the next accidental touch.
        disarm();
        state.blockUntil = 0;
      } else {
        // No-op touch while armed; keep the arm window alive briefly.
        arm();
      }
      return;
    }
    state.suppress = false;
    state.lastTapAt = isQuickTap ? now : 0;
    if (isQuickTap) {
      // First tap: show the corner hint, change nothing.
      showUnlockToast(owner);
    }
  };

  const handleTouchCancel = () => {
    const state = stateRef.current;
    if (!state.touching) return;
    finishTouch(nowMs());
    state.pendingArm = false;
    state.suppress = false;
    state.lastTapAt = 0;
    if (state.armed && (state.gestureMoved || state.changed)) {
      disarm();
    } else {
      hideUnlockToast(owner);
    }
  };

  const handleChange = (event) => {
    const state = stateRef.current;
    // Programmatic input/change events (tests, integrations) always work.
    if (event.nativeEvent && event.nativeEvent.isTrusted === false) {
      onChange?.(event);
      return;
    }
    const now = nowMs();
    if (state.touching) {
      if (state.suppress || !state.armed) {
        event.target.value = String(valueRef.current);
        return;
      }
      state.changed = true;
      if (state.armed) scheduleArmExpiry();
      onChange?.(event);
      return;
    }
    // A browser can emit the range `change` event just after touchend/scroll
    // for a touch that was blocked; ignore that tail of the gesture.
    if (now < state.blockUntil) {
      event.target.value = String(valueRef.current);
      return;
    }
    onChange?.(event);
  };

  const locked = coarse && !armed;
  const accentColor = locked ? "#ef4444" : "#f97316";
  const hintVisible = !disabled && coarse;
  const hintId = id || testId ? `${id || testId}-touch-hint` : undefined;
  const describedBy =
    hintVisible && hintId
      ? [ariaDescribedBy, hintId].filter(Boolean).join(" ")
      : ariaDescribedBy;
  const toastVisible = coarse && activeToastOwner === owner;

  return (
    <>
      <div
        className="touch-slider"
        data-touch-state={coarse ? (armed ? "armed" : "locked") : "unlocked"}
        data-touch-ui={coarse ? "coarse" : "fine"}
        data-touch-locked={locked ? "true" : "false"}
      >
        <input
          {...rest}
          id={id}
          data-testid={testId}
          type="range"
          value={value}
          disabled={disabled}
          title={title}
          aria-describedby={describedBy}
          onChange={handleChange}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchCancel}
          className={cn(
            "touch-slider-input touch-pan-y",
            locked ? "touch-slider-locked accent-red-500" : "accent-orange-500",
            className
          )}
          style={{ accentColor }}
        />
        {hintVisible && (
          <p
            id={hintId}
            data-testid={hintId || "touch-slider-hint"}
            data-touch-state={armed ? "armed" : "locked"}
            aria-live="polite"
            className={cn(
              "mt-0.5 flex items-center gap-1 text-[10px] leading-tight transition-colors",
              armed ? "text-orange-300" : "text-red-300"
            )}
          >
            {armed ? (
              <Unlock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
            ) : (
              <Lock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
            )}
            <span>{armed ? "Drag to adjust now" : "Locked — tap twice to adjust"}</span>
          </p>
        )}
      </div>
      <SliderUnlockToast visible={toastVisible} />
    </>
  );
}

export default TouchRange;
