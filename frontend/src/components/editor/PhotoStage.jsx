import { useEffect, useRef, useState } from "react";
import { adjustmentValue, swipeValue } from "./AdjustControls";
import { EditorPreview } from "./EditorPreview";
import { FULL_CROP, reframe, resizeCrop } from "@/lib/editor";

const CROP_CORNERS = { nw: "top left", ne: "top right", sw: "bottom left", se: "bottom right" };

function Grid({ precise }) {
  return (
    <div className="edit-grid" data-testid="editor-grid" aria-hidden="true" data-precise={precise}>
      {[1, 2, 3, 4, 5].map((line) => (
        <div key={line} style={{ "--guide": `${(line * 100) / 6}%` }} />
      ))}
    </div>
  );
}

function midpoint(points) {
  const [a, b] = points.values();
  if (!b) return { ...a, distance: 0 };
  return {
    x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
    distance: Math.hypot(a.x - b.x, a.y - b.y),
  };
}

// A single pointer owner for the photo and corners allows a second finger
// to take over a drag, even if it starts outside the white crop frame.
export function PhotoStage({
  areaRef, stageRef, box, stageAspect, normAspect, source, edit, tab, tool,
  busy, immersive, cropOnly, rulerMoving, watermark, logoImage,
  onLayout, onReframe, onAdjust, onTap, children,
}) {
  const active = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [resizeAnchor, setResizeAnchor] = useState(null);
  const [settling, setSettling] = useState(false);
  const cropping = tab === "crop" && !immersive;
  const adjusting = tab === "adjust" && !immersive;
  const aspect = cropping ? stageAspect : edit.outW / edit.outH;
  const { crop } = edit;

  // Keep the frame still while the photo moves underneath. Fit a small
  // amount of the surrounding photo and freeze the fit during a resize so
  // the opposite corner cannot slip away from the user's finger.
  const fit = cropping ? resizeAnchor || crop : FULL_CROP;
  const width = Math.min(
    box.w / Math.min(1, fit.w * 1.12),
    box.h * aspect / Math.min(1, fit.h * 1.12)
  );
  const height = width / aspect;
  const left = box.w / 2 - (fit.x + fit.w / 2) * width;
  const top = box.h / 2 - (fit.y + fit.h / 2) * height;

  useEffect(() => {
    // A quick horizontal swipe can start a browser fling even with pointer
    // capture. Stop it on the photo only, so the very next tool tap works.
    const area = areaRef.current;
    const stopScroll = (event) => {
      if (event.cancelable) event.preventDefault();
    };
    area.addEventListener("touchmove", stopScroll, { passive: false });
    return () => area.removeEventListener("touchmove", stopScroll);
  }, [areaRef]);

  useEffect(() => {
    const cancel = () => {
      if (active.current) cancelAnimationFrame(active.current.frame);
      active.current = null;
      setResizeAnchor(null);
      setDragging(false);
      setSettling(false);
    };
    window.addEventListener("blur", cancel);
    return () => {
      cancel();
      window.removeEventListener("blur", cancel);
    };
  }, [tab, tool, busy, immersive, box.w, box.h]);

  function begin(e) {
    if (busy || e.button !== 0 || !stageRef.current) return;
    if (active.current?.points.size >= 2) return;
    // A touch tap opens fullscreen on pointerup. The compatibility mousedown
    // that follows would otherwise blur its newly focused exit button.
    if (e.pointerType === "touch") e.preventDefault();
    if (!active.current) {
      const handle = e.target.closest("[data-handle]")?.dataset.handle;
      active.current = { points: new Map(), handle, edit, latest: edit, moved: false };
      setSettling(false);
      if (handle) setResizeAnchor(crop);
    }
    const drag = active.current;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (drag.points.size === 2) {
      cancelAnimationFrame(drag.frame);
      drag.frame = null;
      drag.multi = true;
      drag.handle = null;
      drag.edit = drag.latest;
    }
    drag.origin = midpoint(drag.points);
    drag.rect = stageRef.current.getBoundingClientRect();
  }

  function update(drag) {
    const { points, origin, rect, handle, edit: start } = drag;
    const pos = midpoint(points);
    const dx = pos.x - origin.x;
    const dy = pos.y - origin.y;
    if (!drag.moved && Math.max(Math.hypot(dx, dy), Math.abs(pos.distance - origin.distance)) < 4) return;
    drag.moved = true;
    if (busy || !rect.width || !rect.height || (!cropping && !adjusting)) return;
    setDragging(true);

    if (handle) {
      const next = resizeCrop(start.crop, handle, dx / rect.width, dy / rect.height, normAspect, stageAspect);
      drag.latest = { ...start, crop: next };
      onReframe(drag.latest);
      return;
    }
    if (!drag.multi && adjusting && tool !== "zoom") {
      const value = adjustmentValue(tool, swipeValue(tool, start[tool], dx));
      drag.latest = { ...start, [tool]: value };
      onAdjust(tool, value);
      return;
    }
    const region = cropping ? FULL_CROP : start.crop;
    const from = {
      x: region.x + ((origin.x - rect.left) / rect.width) * region.w,
      y: region.y + ((origin.y - rect.top) / rect.height) * region.h,
    };
    const to = { x: from.x + dx / rect.width * region.w, y: from.y + dy / rect.height * region.h };
    const zoom = origin.distance > 0 && !cropOnly
      ? adjustmentValue("zoom", start.zoom * pos.distance / origin.distance)
      : start.zoom;
    drag.latest = { ...start, ...reframe(start, from, to, zoom) };
    onReframe(drag.latest);
  }

  function move(e) {
    const drag = active.current;
    if (!drag?.points.has(e.pointerId)) return;
    drag.points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!drag.frame) {
      drag.frame = requestAnimationFrame(() => {
        drag.frame = null;
        if (active.current === drag) update(drag);
      });
    }
  }

  function end(e) {
    const drag = active.current;
    if (!drag?.points.has(e.pointerId)) return;
    cancelAnimationFrame(drag.frame);
    drag.frame = null;
    const released = e.type === "pointerup";
    if (released) {
      // Some touch devices coalesce the last move into pointerup.
      drag.points.set(e.pointerId, { x: e.clientX, y: e.clientY });
      update(drag);
    }
    drag.points.delete(e.pointerId);
    if (released && drag.points.size) {
      // Rebase a two-finger pinch as a pan, without nudging the active angle.
      drag.origin = midpoint(drag.points);
      drag.edit = drag.latest;
      return;
    }
    active.current = null;
    if (drag.handle && drag.moved) setSettling(true);
    setDragging(false);
    setResizeAnchor(null);
    if (released && !drag.moved && !drag.multi && !drag.handle && !busy) onTap();
  }

  function keyDown(e, handle) {
    if (busy || e.currentTarget !== e.target) return;
    const step = e.shiftKey ? 0.05 : 0.01;
    const x = e.key === "ArrowRight" ? step : e.key === "ArrowLeft" ? -step : 0;
    const y = e.key === "ArrowDown" ? step : e.key === "ArrowUp" ? -step : 0;
    if (!x && !y) return;
    e.preventDefault();
    e.stopPropagation();
    setSettling(false);
    if (handle || e.altKey) {
      onReframe({ ...edit, crop: resizeCrop(crop, handle || "se", x, y, normAspect, stageAspect) });
    } else {
      const from = { x: crop.x + crop.w / 2, y: crop.y + crop.h / 2 };
      onReframe(reframe(edit, from, { x: from.x + x, y: from.y + y }, edit.zoom));
    }
  }

  return (
    <div className="edit-stage-wrap">
      <div ref={areaRef} data-testid="editor-stage-area" className="edit-stage-area"
        data-dragging={dragging} data-action={cropping || (adjusting && tool === "zoom") ? "pan" : adjusting ? "angle" : undefined}
        onPointerDown={begin} onPointerMove={move}
        onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
        <div ref={stageRef} data-testid="editor-stage" className="edit-stage"
          style={{ width, height, left, top }} data-settling={settling}
          onTransitionEnd={(e) => {
            if (e.target === e.currentTarget) setSettling(false);
          }}>
          <EditorPreview source={source} edit={edit} fullStage={cropping} width={width} height={height}
            moving={dragging || rulerMoving} watermark={watermark} logoImage={logoImage} onLayout={onLayout} />
          {cropping && (
            <div className="edit-frame" data-testid="editor-crop" role="group" tabIndex={0}
              aria-label="Crop frame. Move the photo with the arrow keys. Hold Alt and use the arrow keys to resize the frame."
              onKeyDown={(e) => keyDown(e)}
              style={{
                left: `${crop.x * 100}%`, top: `${crop.y * 100}%`,
                width: `${crop.w * 100}%`, height: `${crop.h * 100}%`,
              }}>
              <Grid precise={dragging} />
              {Object.entries(CROP_CORNERS).map(([pos, corner]) => (
                <button key={pos} type="button" role="button" tabIndex={0}
                  aria-label={`Resize crop from ${corner} corner with the arrow keys.`}
                  data-handle={pos} onKeyDown={(e) => keyDown(e, pos)} />
              ))}
            </div>
          )}
          {adjusting && <Grid precise={dragging || rulerMoving} />}
          {!immersive && children}
        </div>
      </div>
    </div>
  );
}
