import { useEffect, useRef, useState } from "react";
import { Lock, Unlock } from "lucide-react";
import { cn } from "@/lib/utils";

// Touch sliders stay locked so a single accidental touch or a scroll that
// starts on a slider never changes the value. Two quick taps arm the slider;
// a drag while armed changes the value and re-locks it afterwards. Mouse,
// keyboard (arrow keys) and programmatic input/change events are never
// gated: `onChange` is only suppressed for a touch-origin value change while
// the slider is locked.
const TAP_MAX_MS = 450;
const DOUBLE_TAP_MS = 450;
const ARM_TIMEOUT_MS = 3500;
const MOVE_TOLERANCE = 10;
const TRAILING_TOUCH_BLOCK_MS = 180;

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

/**
 * Native `<input type="range">` with a touch-only double-tap lock. All native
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
  const [notice, setNotice] = useState(false);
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
    noticeTimer: null,
  });

  useEffect(
    () => () => {
      const state = stateRef.current;
      if (state.armTimer) window.clearTimeout(state.armTimer);
      if (state.noticeTimer) window.clearTimeout(state.noticeTimer);
    },
    []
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
    scheduleArmExpiry();
    setArmed(true);
  };

  const flashNotice = () => {
    const state = stateRef.current;
    setNotice(true);
    if (state.noticeTimer) window.clearTimeout(state.noticeTimer);
    state.noticeTimer = window.setTimeout(() => {
      state.noticeTimer = null;
      setNotice(false);
    }, 2200);
  };

  const handleTouchStart = (event) => {
    if (disabled) return;
    const touch = event.changedTouches?.[0];
    if (!touch) return;
    const state = stateRef.current;
    if (state.touching) return;
    const now =
      typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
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
    // A second tap inside the double-tap window may continue into a drag.
    // Keep it suppressed until it actually moves horizontally, so a plain
    // tap never jumps the value while a tap-tap-drag does adjust it.
    state.pendingArm = state.lastTapAt > 0 && now - state.lastTapAt <= DOUBLE_TAP_MS;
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
        arm();
        state.suppress = false;
      } else {
        // Vertical scroll started on a locked slider: never unlock from that.
        state.suppress = true;
      }
    }
  };

  const finishTouch = (now) => {
    const state = stateRef.current;
    state.touching = false;
    state.blockUntil = now + TRAILING_TOUCH_BLOCK_MS;
  };

  const handleTouchEnd = (event) => {
    const state = stateRef.current;
    if (!state.touching) return;
    const now =
      typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
    const duration = now - state.startedAt;
    const isTap = !state.gestureMoved && duration <= TAP_MAX_MS;
    finishTouch(now);
    if (state.pendingArm) {
      // The second tap completed the double-tap: unlock and stay armed for
      // the next drag.
      state.pendingArm = false;
      state.lastTapAt = 0;
      if (isTap) arm();
      else state.suppress = false;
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
        state.lastTapAt = 0;
        arm();
      }
      return;
    }
    state.suppress = false;
    state.lastTapAt = isTap ? now : 0;
    if (isTap) flashNotice();
  };

  const handleTouchCancel = () => {
    const state = stateRef.current;
    if (!state.touching) return;
    const now =
      typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
    finishTouch(now);
    state.pendingArm = false;
    state.suppress = false;
    state.lastTapAt = 0;
    if (state.armed && (state.gestureMoved || state.changed)) disarm();
  };

  const handleChange = (event) => {
    const state = stateRef.current;
    // Programmatic input/change events (tests, integrations) always work.
    if (event.nativeEvent && event.nativeEvent.isTrusted === false) {
      onChange?.(event);
      return;
    }
    const now =
      typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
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

  const hintVisible = !disabled && (coarse || armed || notice);
  const hintId = id || testId ? `${id || testId}-touch-hint` : undefined;
  const describedBy = hintVisible && hintId
    ? [ariaDescribedBy, hintId].filter(Boolean).join(" ")
    : ariaDescribedBy;

  return (
    <div
      className="touch-slider"
      data-touch-state={armed ? "armed" : "locked"}
      data-touch-ui={coarse ? "coarse" : "fine"}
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
        className={cn("touch-slider-input touch-pan-y", className)}
      />
      {hintVisible && (
        <p
          id={hintId}
          data-testid={hintId || "touch-slider-hint"}
          data-touch-state={armed ? "armed" : "locked"}
          aria-live="polite"
          className={cn(
            "mt-0.5 flex items-center gap-1 text-[10px] leading-tight transition-colors",
            armed ? "text-orange-300" : notice ? "text-orange-300/90" : "text-muted-foreground/80"
          )}
        >
          {armed ? (
            <Unlock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
          ) : (
            <Lock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
          )}
          <span>{armed ? "Drag to adjust now" : "Double-tap to adjust"}</span>
        </p>
      )}
    </div>
  );
}

export default TouchRange;
