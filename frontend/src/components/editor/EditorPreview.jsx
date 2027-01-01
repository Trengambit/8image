import { useLayoutEffect, useMemo, useRef } from "react";
import { FULL_CROP, previewTransform, renderEditedCanvas } from "@/lib/editor";
import { drawPromoWatermark, ensureWatermarkFont, watermarkLayoutPct } from "@/lib/watermark";

// Interactive motion is a transformation of a single GPU layer. When the
// fingers lift, paint the actual export geometry at preview resolution. The
// settled base stays cached while the user moves or restyles their brand.
export function EditorPreview({
  source, edit, fullStage, width, height, moving, watermark, logoImage, onLayout,
}) {
  const output = useRef(null);
  const texture = useRef(null);
  const base = useRef(null);
  const { rotation, zoom, panX, panY, tilt, tiltSide } = edit;
  const crop = fullStage ? FULL_CROP : edit.crop;
  const outW = fullStage ? (source?.naturalWidth || source?.width) : edit.outW;
  const outH = fullStage ? (source?.naturalHeight || source?.height) : edit.outH;
  const geometry = useMemo(
    () => ({ rotation, zoom, panX, panY, tilt, tiltSide, crop, outW, outH }),
    [rotation, zoom, panX, panY, tilt, tiltSide, crop, outW, outH]
  );

  useLayoutEffect(() => {
    if (!source) return;
    const canvas = texture.current;
    canvas.width = source.naturalWidth || source.width;
    canvas.height = source.naturalHeight || source.height;
    canvas.getContext("2d").drawImage(source, 0, 0);
    return () => {
      canvas.width = canvas.height = 0;
      if (base.current) {
        base.current.canvas.width = base.current.canvas.height = 0;
        base.current = null;
      }
    };
  }, [source]);

  useLayoutEffect(() => {
    if (!source || !width || !height) return;
    const layer = texture.current;
    const canvas = output.current;
    const changed = base.current?.geometry !== geometry;
    if (changed) {
      layer.style.transform = previewTransform(source, geometry, width, height);
      layer.style.visibility = "visible";
      canvas.style.visibility = "hidden";
    }
    if (moving) return;

    let cancelled = false;
    let frame;
    const paint = async () => {
      if (watermark) await ensureWatermarkFont(watermark.font, watermark.weight);
      if (cancelled) return;
      if (changed) {
        const rendered = renderEditedCanvas(source, geometry, 1500);
        if (base.current) base.current.canvas.width = base.current.canvas.height = 0;
        base.current = { geometry, canvas: rendered };
      }
      const photo = base.current.canvas;
      if (canvas.width !== photo.width) canvas.width = photo.width;
      if (canvas.height !== photo.height) canvas.height = photo.height;
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(photo, 0, 0);
      const layout = watermark && drawPromoWatermark(ctx, canvas.width, canvas.height, watermark, { logoImage });
      onLayout(layout ? watermarkLayoutPct(layout, canvas.width, canvas.height) : null);
      canvas.style.visibility = "visible";
      layer.style.visibility = "hidden";
    };
    // Coalesce rapid keyboard nudges as well as native slider changes.
    const schedule = () => { frame = requestAnimationFrame(paint); };
    const timer = changed && base.current && !watermark ? setTimeout(schedule, 85) : null;
    if (timer === null) schedule();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [source, width, height, geometry, moving, watermark, logoImage, onLayout]);

  return (
    <div className="edit-photo">
      <canvas ref={output} data-testid="editor-preview" role="img"
        aria-label={fullStage ? "Edited preview" : "Edited output preview"} />
      <canvas ref={texture} className="edit-texture" aria-hidden="true" />
    </div>
  );
}
