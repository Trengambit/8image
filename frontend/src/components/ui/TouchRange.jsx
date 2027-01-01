import { useRef } from "react";
import { cn } from "@/lib/utils";
import "./TouchRange.css";

const DRAG_THRESHOLD = 5;

// Let the native range handle dragging, stepping and accessibility. A touch on
// the track can fire input before we know which way the finger is moving.
// Ignore that initial jump and leave vertical gestures to the scroll container.
export function TouchRange({ value, onChange, disabled = false, className, style, ...props }) {
  const touch = useRef(null);
  const ignoreUntil = useRef(0);

  const start = (event) => {
    if (disabled || !event.isPrimary) return;
    ignoreUntil.current = 0;
    touch.current = event.pointerType === "touch"
      ? { id: event.pointerId, x: event.clientX, y: event.clientY, axis: null }
      : null;
  };

  const move = (event) => {
    const gesture = touch.current;
    if (!gesture || gesture.id !== event.pointerId || gesture.axis) return;
    const dx = Math.abs(event.clientX - gesture.x);
    const dy = Math.abs(event.clientY - gesture.y);
    if (Math.max(dx, dy) >= DRAG_THRESHOLD) gesture.axis = dx > dy ? "x" : "y";
  };

  const finish = (event) => {
    const gesture = touch.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    // Some mobile browsers deliver a final change after pointerup.
    if (gesture.axis !== "x") ignoreUntil.current = performance.now() + 200;
    touch.current = null;
  };

  const handleChange = (event) => {
    const gesture = touch.current;
    const suppress = gesture ? gesture.axis !== "x" : performance.now() < ignoreUntil.current;
    if (suppress && event.nativeEvent.isTrusted) {
      event.target.value = String(value);
      return;
    }
    onChange?.(event);
  };

  const min = Number(props.min ?? 0);
  const max = Number(props.max ?? 100);
  const fraction = max > min ? (Number(value) - min) / (max - min) : 0;
  return (
    <div className="touch-slider min-w-0">
      <input
        {...props}
        type="range"
        value={value}
        disabled={disabled}
        onChange={handleChange}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={finish}
        onKeyDown={(event) => {
          ignoreUntil.current = 0;
          props.onKeyDown?.(event);
        }}
        className={cn(
          "touch-slider-input block h-11 w-full cursor-pointer touch-pan-y rounded-lg accent-orange-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 disabled:cursor-not-allowed disabled:opacity-40",
          className
        )}
        style={{ "--fill": `${Math.min(1, Math.max(0, fraction)) * 100}%`, ...style }}
      />
    </div>
  );
}

export default TouchRange;
