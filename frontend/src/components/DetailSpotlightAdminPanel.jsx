import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Image as ImageIcon,
  Images,
  Layers,
  Loader2,
  Move,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
  ZoomIn,
} from "lucide-react";
import { PageHeading } from "@/components/Shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Modal } from "@/components/Modal";
import { DetailCropImage } from "@/components/DetailCrop";
import { LoadingImage } from "@/components/LoadingImage";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const INPUT =
  "w-full rounded-xl border border-border bg-black/50 px-3 py-2 text-sm text-white placeholder:text-muted-foreground/60 outline-none transition-colors focus:border-orange-500/60 focus:ring-2 focus:ring-orange-500/20";

const ASPECT_PRESETS = [
  { value: 1, label: "Square" },
  { value: 4 / 3, label: "4:3" },
  { value: 3 / 2, label: "3:2" },
  { value: 16 / 9, label: "16:9" },
];

const MIN_CROP = 0.04;

function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

function round4(value) {
  return Math.round(value * 10000) / 10000;
}

function fallbackSourceDims(source) {
  const w = Number(source?.before_width) || Number(source?.after_width) || 1280;
  const h = Number(source?.before_height) || Number(source?.after_height) || 853;
  return { w, h };
}

function cropForAspect(aspect, dims, size = 0.32) {
  const imgW = dims.w || 4;
  const imgH = dims.h || 3;
  const hPerW = imgW / (aspect * imgH);
  let w = clamp(size, MIN_CROP, 1);
  let h = w * hPerW;
  if (h > 1) {
    h = 1;
    w = h / hPerW;
  }
  if (w > 1) {
    w = 1;
    h = hPerW;
  }
  return {
    x: round4((1 - w) / 2),
    y: round4((1 - h) / 2),
    w: round4(w),
    h: round4(h),
  };
}

function refitCrop(crop, aspect, dims) {
  const imgW = dims.w || 4;
  const imgH = dims.h || 3;
  const hPerW = imgW / (aspect * imgH);
  let w = crop.w;
  let h = w * hPerW;
  if (h > 1) {
    h = 1;
    w = h / hPerW;
  }
  if (w > 1) {
    w = 1;
    h = hPerW;
  }
  const cx = crop.x + crop.w / 2;
  const cy = crop.y + crop.h / 2;
  return {
    x: round4(clamp(cx - w / 2, 0, Math.max(0, 1 - w))),
    y: round4(clamp(cy - h / 2, 0, Math.max(0, 1 - h))),
    w: round4(w),
    h: round4(h),
  };
}

function aspectForCrop(crop, dims) {
  const imgW = dims.w || 4;
  const imgH = dims.h || 3;
  if (!crop?.w || !crop?.h) return 1;
  return (crop.w * imgW) / (crop.h * imgH);
}

function closestAspect(crop, dims) {
  const current = aspectForCrop(crop, dims);
  let best = ASPECT_PRESETS[0].value;
  let bestDiff = Infinity;
  for (const preset of ASPECT_PRESETS) {
    const diff = Math.abs(preset.value - current);
    if (diff < bestDiff) {
      best = preset.value;
      bestDiff = diff;
    }
  }
  return best;
}

function LoadingBlock({ label = "Loading…" }) {
  return (
    <div className="flex items-center justify-center gap-2 rounded-2xl border border-border bg-card/50 px-4 py-14 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin text-orange-500" />
      {label}
    </div>
  );
}

function SourceThumb({ src, alt }) {
  return (
    <div className="h-16 w-20 shrink-0 overflow-hidden rounded-lg border border-border/70 bg-black sm:h-20 sm:w-24">
      <LoadingImage
        src={src}
        alt={alt}
        className="h-full w-full"
        imgClassName="h-full w-full object-cover"
      />
    </div>
  );
}

function SourcePicker({ sources, onPick, onCancel }) {
  const [tab, setTab] = useState("showcase");
  const builtin = sources.filter((source) => source.kind === "builtin");
  const showcase = sources.filter((source) => source.kind === "showcase");
  const list = tab === "showcase" ? showcase : builtin;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-card/50 p-1">
        {[
          { id: "showcase", label: "Published showcase", count: showcase.length, icon: Images },
          { id: "builtin", label: "Built-in samples", count: builtin.length, icon: Layers },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              aria-pressed={tab === item.id}
              className={cn(
                "inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                tab === item.id
                  ? "bg-orange-500/15 text-orange-400"
                  : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
              <span className="rounded-full bg-black/40 px-1.5 py-0.5 font-display text-[10px] tabular-nums leading-none">
                {item.count}
              </span>
            </button>
          );
        })}
      </div>
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Choose an original/enhanced pair. You will then drag and zoom a crop box over the
        image to spotlight the small detail you want to compare.
      </p>
      {list.length ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {list.map((source) => (
            <button
              key={source.key}
              type="button"
              onClick={() => onPick(source)}
              className="flex items-center gap-3 rounded-xl border border-border/70 bg-black/30 p-2.5 text-left transition-colors hover:border-orange-500/50 hover:bg-orange-500/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/50"
            >
              <SourceThumb src={source.after} alt={source.label} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-sm font-semibold text-white">
                  {source.label}
                </p>
                <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                  {source.note || source.label}
                </p>
                <span className="mt-1 inline-flex items-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground/70">
                  {source.kind === "showcase" ? (
                    <Images className="h-3 w-3" />
                  ) : (
                    <Layers className="h-3 w-3" />
                  )}
                  {source.kind === "showcase" ? "Showcase" : "Built-in"}
                </span>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-border px-4 py-10 text-center">
          <Images className="mx-auto h-6 w-6 text-muted-foreground/50" />
          <p className="mt-2 text-sm text-muted-foreground">
            {tab === "showcase"
              ? "No published showcase entries yet."
              : "No built-in samples available."}
          </p>
        </div>
      )}
      <div className="flex justify-end">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function CropOverlay({
  crop,
  dims,
  aspect,
  onChange,
  onAspectChange,
  side,
  onSideChange,
  source,
}) {
  const frameRef = useRef(null);
  const dragRef = useRef(null);
  const [naturalDims, setNaturalDims] = useState(null);
  const activeDims = naturalDims && naturalDims.w && naturalDims.h ? naturalDims : dims;

  const beginDrag = (event, mode) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
    dragRef.current = {
      mode,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      orig: { ...crop },
    };
  };

  const moveDrag = (event) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect?.width || !rect?.height) return;
    event.preventDefault();
    const dx = (event.clientX - drag.startX) / rect.width;
    const dy = (event.clientY - drag.startY) / rect.height;
    const orig = drag.orig;
    if (drag.mode === "move") {
      onChange({
        ...orig,
        x: round4(clamp(orig.x + dx, 0, Math.max(0, 1 - orig.w))),
        y: round4(clamp(orig.y + dy, 0, Math.max(0, 1 - orig.h))),
      });
      return;
    }
    const imgW = dims.w || 4;
    const imgH = dims.h || 3;
    const hPerW = imgW / (aspect * imgH);
    let nextW = clamp(orig.w + dx, MIN_CROP, 1 - orig.x);
    let nextH = nextW * hPerW;
    if (nextH > 1 - orig.y) {
      nextH = Math.max(MIN_CROP, 1 - orig.y);
      nextW = nextH / hPerW;
    }
    nextW = Math.max(MIN_CROP, nextW);
    nextH = Math.max(MIN_CROP, nextH);
    onChange({
      x: orig.x,
      y: orig.y,
      w: round4(Math.min(nextW, 1 - orig.x)),
      h: round4(Math.min(nextH, 1 - orig.y)),
    });
  };

  const endDrag = (event) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (event?.pointerId !== undefined && drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    try {
      event?.currentTarget?.releasePointerCapture?.(event.pointerId);
    } catch {
      // ignore
    }
  };

  const imageSrc = side === "before" ? source.before : source.after;
  const overlayProps = {
    onPointerMove: moveDrag,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onLostPointerCapture: endDrag,
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center rounded-full border border-border/80 bg-card/70 p-1">
          {[
            { id: "after", label: "Enhanced image" },
            { id: "before", label: "Original image" },
          ].map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => {
                setNaturalDims(null);
                onSideChange(option.id);
              }}
              aria-pressed={side === option.id}
              className={cn(
                "inline-flex min-h-9 items-center rounded-full px-3 py-1.5 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400",
                side === option.id
                  ? "bg-orange-500 text-black"
                  : "text-muted-foreground hover:text-white"
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <Move className="h-3.5 w-3.5 text-orange-400" />
          Drag the box to move · drag the corner to zoom
        </span>
      </div>

      <div className="flex min-h-[220px] items-center justify-center overflow-hidden rounded-xl border border-border/70 bg-black/60 p-3">
        <div
          ref={frameRef}
          className="relative mx-auto w-fit max-w-full select-none overflow-hidden rounded-lg"
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
        >
          <img
            src={imageSrc}
            alt={side === "before" ? "Original source" : "Enhanced source"}
            draggable={false}
            onLoad={(event) => {
              const img = event.currentTarget;
              if (img.naturalWidth && img.naturalHeight) {
                setNaturalDims({ w: img.naturalWidth, h: img.naturalHeight });
              }
            }}
            className="block max-h-[46dvh] w-auto max-w-full rounded-lg"
          />
          <div
            role="group"
            tabIndex={0}
            aria-label="Detail crop rectangle. Drag to move or drag the corner handle to resize."
            onPointerDown={(event) => beginDrag(event, "move")}
            {...overlayProps}
            className="absolute z-10 cursor-grab touch-none border-2 border-orange-500 shadow-[0_0_0_9999px_rgba(0,0,0,0.55),0_0_0_1px_rgba(0,0,0,0.65),0_0_22px_rgba(249,115,22,0.35)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300 active:cursor-grabbing"
            style={{
              left: `${crop.x * 100}%`,
              top: `${crop.y * 100}%`,
              width: `${crop.w * 100}%`,
              height: `${crop.h * 100}%`,
            }}
          >
            <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-orange-500 px-1.5 py-0.5 font-display text-[9px] font-semibold uppercase tracking-wider text-black">
              Detail
            </span>
            <button
              type="button"
              aria-label="Resize crop box"
              onPointerDown={(event) => beginDrag(event, "resize")}
              {...overlayProps}
              className="absolute bottom-0.5 right-0.5 h-5 w-5 cursor-nwse-resize touch-none rounded-full border-2 border-black bg-orange-500 shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-200"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="detail-crop-size" className="text-xs font-medium text-foreground">
              Zoom (crop size)
            </label>
            <span className="font-display text-[11px] tabular-nums text-orange-300">
              {Math.round(crop.w * 100)}%
            </span>
          </div>
          <input
            id="detail-crop-size"
            type="range"
            min={MIN_CROP}
            max={1}
            step={0.005}
            value={Math.min(1, Math.max(MIN_CROP, crop.w))}
            onChange={(event) => {
              const imgW = activeDims.w || 4;
              const imgH = activeDims.h || 3;
              const hPerW = imgW / (aspect * imgH);
              let w = clamp(Number(event.target.value) || 0.32, MIN_CROP, 1);
              let h = w * hPerW;
              if (h > 1) {
                h = 1;
                w = h / hPerW;
              }
              if (w > 1) {
                w = 1;
                h = hPerW;
              }
              const cx = crop.x + crop.w / 2;
              const cy = crop.y + crop.h / 2;
              onChange({
                x: round4(clamp(cx - w / 2, 0, Math.max(0, 1 - w))),
                y: round4(clamp(cy - h / 2, 0, Math.max(0, 1 - h))),
                w: round4(w),
                h: round4(h),
              });
            }}
            className="mt-1 h-10 w-full rounded accent-orange-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40"
          />
        </div>
        <div>
          <p className="text-xs font-medium text-foreground">Crop shape</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {ASPECT_PRESETS.map((preset) => {
              const active = Math.abs(preset.value - aspect) < 0.01;
              return (
                <button
                  key={preset.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    onAspectChange(preset.value);
                    onChange(refitCrop(crop, preset.value, activeDims));
                  }}
                  className={cn(
                    "min-h-9 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40",
                    active
                      ? "border-orange-500/60 bg-orange-500/15 text-orange-300"
                      : "border-border bg-black/40 text-muted-foreground hover:border-orange-500/40 hover:text-foreground"
                  )}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Same normalized region on the original and enhanced image · box{" "}
        {Math.round(crop.x * 100)}% / {Math.round(crop.y * 100)}% · size{" "}
        {Math.round(crop.w * 100)}% × {Math.round(crop.h * 100)}%
      </p>
    </div>
  );
}

function SpotlightEditorModal({ open, item, sources, onClose, onSave }) {
  const [source, setSource] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [crop, setCrop] = useState({ x: 0.34, y: 0.34, w: 0.32, h: 0.32 });
  const [aspect, setAspect] = useState(1);
  const [previewSide, setPreviewSide] = useState("after");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    setSaving(false);
    setPreviewSide("after");
    if (item) {
      const matched = sources.find(
        (candidate) =>
          (item.kind === "builtin" &&
            candidate.kind === "builtin" &&
            candidate.sample_id === item.sample_id) ||
          (item.kind === "showcase" &&
            candidate.kind === "showcase" &&
            candidate.showcase_entry_id === item.showcase_entry_id)
      );
      const fallback = {
        key: `item:${item.id}`,
        kind: item.kind,
        sample_id: item.sample_id,
        showcase_entry_id: item.showcase_entry_id,
        label: item.source_label || item.title,
        before: item.before,
        after: item.after,
        before_width: item.before_width,
        before_height: item.before_height,
        after_width: item.after_width,
        after_height: item.after_height,
      };
      const nextSource = matched || fallback;
      setSource(nextSource);
      setTitle(item.title || "");
      setDescription(item.description || "");
      const dims = fallbackSourceDims(nextSource);
      const nextCrop = item.crop
        ? {
            x: clamp(Number(item.crop.x) || 0, 0, 1),
            y: clamp(Number(item.crop.y) || 0, 0, 1),
            w: clamp(Number(item.crop.w) || 0.32, MIN_CROP, 1),
            h: clamp(Number(item.crop.h) || 0.32, MIN_CROP, 1),
          }
        : cropForAspect(1, dims);
      setCrop(nextCrop);
      setAspect(closestAspect(nextCrop, dims));
      setPickerOpen(false);
    } else {
      setSource(null);
      setTitle("");
      setDescription("");
      setCrop({ x: 0.34, y: 0.34, w: 0.32, h: 0.32 });
      setAspect(1);
      setPickerOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item]);

  const dims = useMemo(() => fallbackSourceDims(source), [source]);

  const pickSource = (picked) => {
    const nextDims = fallbackSourceDims(picked);
    setSource(picked);
    setCrop(cropForAspect(1, nextDims));
    setAspect(1);
    setPreviewSide("after");
    setPickerOpen(false);
    setError("");
  };

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    if (!source) {
      setError("Choose a source image for this spotlight.");
      return;
    }
    if (!title.trim()) {
      setError("Enter a title for this detail spotlight.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSave(
        {
          kind: source.kind,
          sample_id: source.sample_id,
          showcase_entry_id: source.showcase_entry_id,
          title: title.trim(),
          description: description.trim(),
          crop,
        },
        item?.id || null
      );
      setSaving(false);
    } catch (err) {
      setError(err?.message || "Could not save this detail spotlight.");
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={saving ? undefined : onClose}
      title={item ? "Edit detail spotlight" : "Add detail spotlight"}
      subtitle="Choose an original/enhanced pair, zoom into the detail, and write what changed."
      className="flex max-h-[calc(100dvh-1.5rem)] max-w-6xl flex-col sm:max-h-[calc(100dvh-2rem)]"
      bodyClassName="min-h-0 overflow-y-auto p-4 sm:p-5"
    >
      {pickerOpen || !source ? (
        <SourcePicker sources={sources} onPick={pickSource} onCancel={onClose} />
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs text-red-300"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="flex-1">{error}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-black/30 px-3 py-2">
            <p className="text-xs text-muted-foreground">
              Source:{" "}
              <span className="font-medium text-foreground">
                {source.label || source.source_label || "Selected image"}
              </span>
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPickerOpen(true)}
              disabled={saving}
            >
              Change source
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
            <div className="min-w-0">
              <CropOverlay
                crop={crop}
                dims={dims}
                aspect={aspect}
                onChange={setCrop}
                onAspectChange={setAspect}
                side={previewSide}
                onSideChange={setPreviewSide}
                source={source}
              />
            </div>

            <div className="flex min-w-0 flex-col gap-4">
              <div>
                <p className="mb-2 font-display text-[10px] font-semibold uppercase tracking-[0.18em] text-orange-400">
                  Live side-by-side crop
                </p>
                <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border/70 bg-border/60">
                  {[
                    {
                      key: "before",
                      label: "Original",
                      src: source.before,
                      w: source.before_width,
                      h: source.before_height,
                    },
                    {
                      key: "after",
                      label: "After",
                      src: source.after,
                      w: source.after_width,
                      h: source.after_height,
                    },
                  ].map((pane) => (
                    <figure key={pane.key} className="relative m-0 bg-black">
                      <DetailCropImage
                        src={pane.src}
                        alt={`${pane.label} crop preview`}
                        crop={crop}
                        width={pane.w || dims.w}
                        height={pane.h || dims.h}
                        showLoader={false}
                      />
                      <figcaption
                        className={cn(
                          "pointer-events-none absolute left-1.5 top-1.5 rounded-full px-2 py-0.5 font-display text-[9px] font-semibold uppercase tracking-wider",
                          pane.key === "after"
                            ? "bg-orange-500 text-black"
                            : "border border-white/15 bg-black/75 text-white"
                        )}
                      >
                        {pane.label}
                      </figcaption>
                    </figure>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="detail-spotlight-title"
                  className="mb-1.5 block text-xs font-medium text-muted-foreground"
                >
                  Title
                </label>
                <input
                  id="detail-spotlight-title"
                  type="text"
                  maxLength={80}
                  value={title}
                  disabled={saving}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="e.g. Small lettering becomes readable"
                  className={INPUT}
                  required
                />
              </div>
              <div>
                <label
                  htmlFor="detail-spotlight-description"
                  className="mb-1.5 block text-xs font-medium text-muted-foreground"
                >
                  What changed in this detail?{" "}
                  <span className="opacity-60">(optional)</span>
                </label>
                <textarea
                  id="detail-spotlight-description"
                  rows={4}
                  maxLength={300}
                  value={description}
                  disabled={saving}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Describe what the zoomed comparison shows — e.g. the sign text was unreadable in the original and is crisp after enhancement."
                  className={cn(INPUT, "resize-y")}
                />
                <p className="mt-1 text-right text-[10px] tabular-nums text-muted-foreground/70">
                  {description.length}/300
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-border/60 pt-3 sm:flex-row sm:items-center sm:justify-end">
            <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !title.trim()}>
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              {saving ? "Saving…" : item ? "Save changes" : "Add spotlight"}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function SpotlightCard({
  item,
  index,
  total,
  busyAction,
  anyBusy,
  onMoveUp,
  onMoveDown,
  onEdit,
  onRemove,
}) {
  const busy = Boolean(busyAction);
  const renderIcon = (action, Icon) =>
    busyAction === action ? (
      <Loader2 className="h-3.5 w-3.5 animate-spin" />
    ) : (
      <Icon className="h-3.5 w-3.5" />
    );
  return (
    <Card
      className={cn(
        "overflow-hidden rounded-2xl",
        !item.available && "border-amber-500/30 bg-amber-500/[0.02]"
      )}
    >
      <div className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:p-4">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-black/40 font-display text-xs font-semibold tabular-nums text-muted-foreground">
            {index + 1}
          </span>
          <div className="grid w-36 shrink-0 grid-cols-2 gap-px overflow-hidden rounded-lg border border-border/70 bg-border/60">
            <DetailCropImage
              src={item.before}
              alt="Original detail crop"
              crop={item.crop}
              width={item.before_width}
              height={item.before_height}
              showLoader={false}
            />
            <DetailCropImage
              src={item.after}
              alt="Enhanced detail crop"
              crop={item.crop}
              width={item.after_width || item.before_width}
              height={item.after_height || item.before_height}
              showLoader={false}
            />
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <p className="break-words font-display text-sm font-semibold text-white">
            {item.title || "Untitled spotlight"}
          </p>
          <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
            {item.description || "No description"}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-medium",
                item.kind === "showcase"
                  ? "border-orange-500/35 bg-orange-500/10 text-orange-300"
                  : "border-border bg-black/40 text-muted-foreground"
              )}
            >
              {item.kind === "showcase" ? (
                <Images className="h-3 w-3" />
              ) : (
                <Layers className="h-3 w-3" />
              )}
              {item.kind === "showcase" ? "Showcase" : "Built-in"} · {item.source_label}
            </span>
            {!item.available && (
              <span className="inline-flex items-center gap-1 text-[10px] text-amber-300">
                <AlertCircle className="h-3 w-3" />
                {item.unavailable_reason || "Hidden from the landing page"}
              </span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:justify-end">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onMoveUp}
            disabled={busy || anyBusy || index === 0}
            aria-label={`Move ${item.title} up`}
            className="min-h-10 min-w-10"
          >
            {renderIcon("up", ArrowUp)}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onMoveDown}
            disabled={busy || anyBusy || index === total - 1}
            aria-label={`Move ${item.title} down`}
            className="min-h-10 min-w-10"
          >
            {renderIcon("down", ArrowDown)}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onEdit}
            disabled={busy || anyBusy}
            className="min-h-10"
          >
            <Pencil className="h-3.5 w-3.5" />
            Edit
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            onClick={onRemove}
            disabled={busy || anyBusy}
            className="min-h-10"
            title="Remove this detail spotlight from the landing page"
          >
            {renderIcon("remove", Trash2)}
            Remove
          </Button>
        </div>
      </div>
    </Card>
  );
}

export function DetailSpotlightAdminPanel() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(null);
  const [editor, setEditor] = useState(null); // { item?: object } | null

  const load = useCallback(async ({ silent = false } = {}) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await api("/api/admin/landing-details");
      setData(result);
      setError("");
    } catch (err) {
      setError(err.message || "Could not load detail spotlights.");
    } finally {
      if (silent) setRefreshing(false);
      else setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  const items = useMemo(() => data?.items || [], [data]);
  const sources = useMemo(() => data?.sources || [], [data]);
  const showToast = (tone, text) => setNotice({ tone, text });

  const reorder = async (fromIndex, direction) => {
    if (busy) return;
    const toIndex = fromIndex + direction;
    if (toIndex < 0 || toIndex >= items.length) return;
    const next = [...items];
    [next[fromIndex], next[toIndex]] = [next[toIndex], next[fromIndex]];
    const moved = next[toIndex];
    setBusy({ id: moved.id, action: direction < 0 ? "up" : "down" });
    try {
      const result = await api("/api/admin/landing-details/reorder", {
        method: "POST",
        body: { ids: next.map((item) => item.id) },
      });
      setData((prev) => ({ ...(prev || {}), ...result }));
      showToast("success", `Moved "${moved.title}" to position ${toIndex + 1}.`);
    } catch (err) {
      showToast("error", err.message || "Could not save the new spotlight order.");
    } finally {
      setBusy(null);
    }
  };

  const removeItem = async (item) => {
    if (busy) return;
    setBusy({ id: item.id, action: "remove" });
    try {
      const result = await api(`/api/admin/landing-details/${item.id}`, {
        method: "DELETE",
      });
      setData((prev) => ({ ...(prev || {}), ...result }));
      showToast("success", `Removed "${item.title}" from the landing page.`);
    } catch (err) {
      showToast("error", err.message || "Could not remove this detail spotlight.");
    } finally {
      setBusy(null);
    }
  };

  const saveSpotlight = async (payload, itemId) => {
    const result = itemId
      ? await api(`/api/admin/landing-details/${itemId}`, {
          method: "POST",
          body: payload,
        })
      : await api("/api/admin/landing-details", {
          method: "POST",
          body: payload,
        });
    setData((prev) => ({ ...(prev || {}), ...result }));
    setEditor(null);
    showToast("success", itemId ? "Detail spotlight updated." : "Detail spotlight added.");
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeading
        eyebrow="Landing page"
        title="Detail spotlights"
        description="Curate zoomed side-by-side detail crops for the landing page. Pick an original/enhanced pair, choose the detail region, and describe what changed."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => load({ silent: true })}
              disabled={loading || refreshing}
            >
              <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
              {refreshing ? "Refreshing…" : "Refresh"}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => setEditor({})}
              disabled={loading}
            >
              <Plus className="h-3.5 w-3.5" />
              Add spotlight
            </Button>
          </div>
        }
      />

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3.5 py-2.5 text-sm text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="flex-1">{error}</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => load()}>
            Retry
          </Button>
        </div>
      )}

      <p className="rounded-xl border border-border/60 bg-card/30 px-3.5 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
        <ZoomIn className="mr-1 inline h-3.5 w-3.5 align-[-3px] text-orange-400" />
        Spotlights appear on the public landing page in this order (up to the first six) and are
        hidden automatically if their showcase entry is unpublished or deleted.
      </p>

      {loading && !data ? (
        <LoadingBlock label="Loading detail spotlights…" />
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border px-4 py-12 text-center">
          <ImageIcon className="h-7 w-7 text-muted-foreground/50" />
          <div>
            <p className="text-sm text-muted-foreground">No detail spotlights yet.</p>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted-foreground/70">
              Add a spotlight to show a zoomed original-vs-enhanced detail comparison on the
              landing page.
            </p>
          </div>
          <Button type="button" onClick={() => setEditor({})}>
            <Plus className="h-4 w-4" />
            Add spotlight
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {items.map((item, index) => (
            <SpotlightCard
              key={item.id}
              item={item}
              index={index}
              total={items.length}
              busyAction={busy?.id === item.id ? busy.action : ""}
              anyBusy={Boolean(busy)}
              onMoveUp={() => reorder(index, -1)}
              onMoveDown={() => reorder(index, 1)}
              onEdit={() => setEditor({ item })}
              onRemove={() => removeItem(item)}
            />
          ))}
        </div>
      )}

      <SpotlightEditorModal
        open={!!editor}
        item={editor?.item || null}
        sources={sources}
        onClose={() => setEditor(null)}
        onSave={saveSpotlight}
      />

      {notice && (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[100] flex justify-center px-4 sm:justify-end sm:px-6">
          <div
            role={notice.tone === "error" ? "alert" : "status"}
            className={cn(
              "pointer-events-auto flex max-w-md items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm shadow-2xl backdrop-blur-xl",
              notice.tone === "error"
                ? "border-red-500/40 bg-[#160808]/95 text-red-300"
                : "border-emerald-500/30 bg-[#07130d]/95 text-emerald-300"
            )}
          >
            {notice.tone === "error" ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span className="flex-1 break-words leading-snug">{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss notice"
              className="rounded-md p-0.5 opacity-70 transition-opacity hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default DetailSpotlightAdminPanel;
