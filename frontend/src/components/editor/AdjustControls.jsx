import { useEffect, useRef } from "react";
import { RotateCw, ZoomIn } from "lucide-react";
import { ActionHelp } from "@/components/PhotoActions";
import { clamp } from "@/lib/editor";

export function formatAngle(value) {
  const n = Math.round((Number(value) || 0) * 10) / 10;
  return `${n > 0 ? "+" : ""}${n.toFixed(1)}°`;
}

function PerspectiveIcon({ horizontal }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      <g transform={horizontal ? "rotate(90 12 12)" : undefined}>
        <path d="M5 3.5h14l3 17H2zM12 2v20" />
      </g>
    </svg>
  );
}

export const TOOLS = [
  {
    key: "rotation", id: "rotation", title: "Rotate", label: "Rotate",
    limit: 180, icon: <RotateCw />,
    help: "Line up the horizon with the grid. Drag the photo or ruler left or right. Use the small steps below for a precise angle.",
  },
  {
    key: "tilt", id: "tilt", title: "Vertical", label: "Tilt forward / back",
    limit: 30, icon: <PerspectiveIcon />,
    help: "Make the sides of a building look straight. Swipe left or right to widen the top or bottom until the sides follow the grid.",
  },
  {
    key: "tiltSide", id: "tilt-side", title: "Horizontal", label: "Tilt side-to-side",
    limit: 30, icon: <PerspectiveIcon horizontal />,
    help: "Straighten a photo taken from one side. Swipe left or right to line up the top and bottom edges with the grid.",
  },
  {
    key: "zoom", id: "zoom", title: "Zoom", label: "Zoom",
    limit: 3, icon: <ZoomIn />,
    help: "Spread two fingers on the photo or slide the ruler right to zoom in. Drag the photo to move it. At 1× the photo fills the frame.",
  },
];

const STEPS = [
  { delta: -1, key: "minus1", label: "-1°", aria: "minus 1" },
  { delta: -0.1, key: "minus01", label: "-0.1°", aria: "minus 0.1" },
  { delta: 0, key: "reset", label: "0°" },
  { delta: 0.1, key: "plus01", label: "+0.1°", aria: "plus 0.1" },
  { delta: 1, key: "plus1", label: "+1°", aria: "plus 1" },
];

// Short swipes give 0.1° per pixel. Longer swipes accelerate for large turns.
export function swipeValue(tool, initial, dx) {
  if (tool === "zoom") return initial + dx / 100;
  const extra = tool === "rotation" ? Math.sign(dx) * Math.max(0, Math.abs(dx) - 90) ** 2 * 0.003 : 0;
  return initial + dx / 10 + extra;
}

export function adjustmentValue(key, raw) {
  const tool = TOOLS.find((item) => item.key === key);
  const zoom = key === "zoom";
  const scale = zoom ? 100 : 10;
  return Math.round(clamp(Number(raw), zoom ? 1 : -tool.limit, tool.limit) * scale) / scale;
}

function Ruler({ tool, value, busy, onChange, onDrag }) {
  const drag = useRef(null);
  const isZoom = tool.key === "zoom";
  const id = "editor-" + tool.id;
  const text = isZoom ? `${value.toFixed(2)}×` : formatAngle(value);
  const min = isZoom ? 1 : -tool.limit;
  const pixels = isZoom ? 180 : 10;

  function begin(e) {
    if (busy || e.button !== 0 || drag.current) return;
    // Keep the native range for assistive technology and keyboard controls.
    // A pointer starts a relative drag anywhere on the scale, never a jump.
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, value };
  }
  function move(e) {
    const start = drag.current;
    if (!start || start.id !== e.pointerId || start.vertical || busy) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!start.moved) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 4) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        start.vertical = true;
        return;
      }
      start.moved = true;
      onDrag(true);
    }
    onChange(tool.key, swipeValue(tool.key, start.value, dx));
  }
  function end(e) {
    if (e.pointerId !== drag.current?.id) return;
    drag.current = null;
    onDrag(false);
  }
  useEffect(() => () => {
    if (drag.current?.moved) onDrag(false);
  }, [onDrag]);

  return (
    <div className="edit-ruler">
      <output htmlFor={id} data-testid={id + "-value"}>{text}</output>
      <div className="edit-scale" aria-hidden="true">
        <div className="edit-ticks" style={{
          width: (tool.limit - min) * pixels + 1,
          transform: `translate3d(${(min - value) * pixels}px, 0, 0)`,
        }} />
      </div>
      <input
        id={id} data-testid={id} type="range"
        min={min} max={tool.limit} step={isZoom ? 0.01 : 0.1}
        aria-label={tool.label} aria-valuetext={text}
        value={value} disabled={busy}
        onChange={(e) => {
          if (!drag.current) onChange(tool.key, e.target.valueAsNumber);
        }}
        onPointerDown={begin} onPointerMove={move}
        onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      />
    </div>
  );
}

export function AdjustControls({ edit, active, onSelect, busy, onChange, onDrag }) {
  const tool = TOOLS.find((item) => item.key === active);
  const value = edit[active];
  const id = "editor-" + tool.id;
  return (
    <div className="edit-adjust" data-testid="editor-panel-adjust">
      <div className="edit-choices" role="group" aria-label="Adjust photo">
        {TOOLS.map((item) => (
          <div className="edit-choice" key={item.id}>
            <button type="button" aria-pressed={item.key === active}
              disabled={busy} data-testid={`editor-tool-${item.id}`}
              data-changed={edit[item.key] !== (item.key === "zoom" ? 1 : 0)}
              onClick={() => onSelect(item.key)}>
              {item.icon}
              <span>{item.title}</span>
            </button>
            <ActionHelp label={item.title}>{item.help}</ActionHelp>
          </div>
        ))}
      </div>
      <Ruler key={active} tool={tool} value={value} busy={busy} onChange={onChange} onDrag={onDrag} />
      {active === "zoom" ? (
        <div className="edit-steps">
          <button type="button" disabled={busy} onClick={() => onChange("zoom", 1)}
            data-testid="editor-zoom-reset">Reset zoom to 1×</button>
          <ActionHelp label="Reset zoom">Remove the extra zoom and keep your crop and angle adjustments.</ActionHelp>
        </div>
      ) : (
        <div className="edit-steps">
          <div role="group" aria-label={`${tool.label} quick adjustments`} data-testid={id + "-quick"}>
            {STEPS.map((step) => (
              <button type="button" key={step.key} disabled={busy}
                aria-label={step.delta ? `Nudge ${tool.label} ${step.aria} degrees` : `Reset ${tool.label} to 0 degrees`}
                data-testid={id + "-" + step.key}
                onClick={() => onChange(active, step.delta ? value + step.delta : 0)}>
                {step.label}
              </button>
            ))}
          </div>
          <ActionHelp label="Angle steps">
            Tap − or + to change the angle by one degree or a tenth of a degree. Tap 0° to reset just this adjustment.
          </ActionHelp>
        </div>
      )}
    </div>
  );
}
