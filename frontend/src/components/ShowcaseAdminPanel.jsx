import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Images,
  Loader2,
  Maximize2,
  Move,
  RefreshCw,
  Stamp,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { PageHeading } from "@/components/Shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Modal } from "@/components/Modal";
import {
  BeforeAfterSlider,
  BeforeAfterViewer,
  beforeAfterItemFromEntry,
} from "@/components/BeforeAfterViewer";
import { api, formatDateTime } from "@/lib/api";
import { cn } from "@/lib/utils";

const WATERMARK_BASE_TEXT = "powered by image.8thfloorhq";
const WATERMARK_ORANGE = "#f97316";
const WATERMARK_DEFAULTS = {
  enabled: true,
  case: "lower",
  mark: true,
  color: "orange",
  x: 0.5,
  y: 0.86,
  scale: 0.42,
};

const CASE_OPTIONS = [
  { value: "lower", label: "lower" },
  { value: "upper", label: "Upper" },
  { value: "uppercase", label: "UPPERCASE" },
];

const COLOR_OPTIONS = [
  { value: "black", label: "Black", dotClass: "bg-black" },
  { value: "orange", label: "Orange", dotClass: "bg-orange-500" },
];

const STATUS_META = {
  pending: {
    label: "Pending",
    className: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  },
  published: {
    label: "Published",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  },
  unpublished: {
    label: "Unpublished",
    className: "border-border bg-black/40 text-muted-foreground",
  },
};

const EMPTY_COPY = {
  all: {
    title: "No showcase submissions yet.",
    hint: "Customer submissions and admin-generated entries will appear here for review.",
  },
  pending: {
    title: "No submissions awaiting review.",
    hint: "New customer submissions land in this queue for approval.",
  },
  published: {
    title: "No published entries yet.",
    hint: "Approve a pending submission or publish an unpublished entry to show it on the landing page.",
  },
  unpublished: {
    title: "No unpublished entries.",
    hint: "Entries you unpublish stay here with their files intact so you can re-list them later.",
  },
};

function Pill({ children, className, title }) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-medium",
        className || "border-border bg-black/40 text-muted-foreground"
      )}
    >
      {children}
    </span>
  );
}

function Toggle({ checked, onChange, label, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:opacity-40",
        checked ? "border-orange-500/60 bg-orange-500/80" : "border-border bg-black/50"
      )}
    >
      <span
        className={cn(
          "inline-block h-4 w-4 rounded-full bg-white shadow transition-transform",
          checked ? "translate-x-[22px]" : "translate-x-[3px]"
        )}
      />
    </button>
  );
}

function ChoiceButton({ active, onClick, children, disabled = false }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex min-h-10 items-center justify-center rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:opacity-40",
        active
          ? "border-orange-500/60 bg-orange-500/15 text-orange-300"
          : "border-border bg-black/40 text-muted-foreground hover:border-orange-500/40 hover:text-foreground"
      )}
    >
      {children}
    </button>
  );
}

// ── Helpers ───────────────────────────────────────────────────────────
function round4(value) {
  return Math.round(value * 10000) / 10000;
}

function clampValue(value, lo, hi) {
  if (!Number.isFinite(value)) return lo;
  return Math.min(hi, Math.max(lo, value));
}

function withVersion(url, version) {
  if (!url) return "";
  if (!version) return url;
  return `${url}${url.includes("?") ? "&" : "?"}v=${version}`;
}

function watermarkTextFor(cfg) {
  let text = WATERMARK_BASE_TEXT;
  const caseValue = String(cfg?.case || "lower").toLowerCase();
  if (caseValue === "uppercase") {
    text = WATERMARK_BASE_TEXT.toUpperCase();
  } else if (caseValue === "upper") {
    text = WATERMARK_BASE_TEXT[0].toUpperCase() + WATERMARK_BASE_TEXT.slice(1);
  }
  return cfg?.mark ? `∞  ${text}` : text;
}

function normalizeWatermarkConfig(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const readNumber = (value, fallback) => {
    if (value === null || value === undefined || value === "") return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  };
  const caseValue = String(src.case || "").toLowerCase();
  const colorValue = String(src.color || "").toLowerCase();
  return {
    enabled: typeof src.enabled === "boolean" ? src.enabled : WATERMARK_DEFAULTS.enabled,
    case: ["lower", "upper", "uppercase"].includes(caseValue)
      ? caseValue
      : WATERMARK_DEFAULTS.case,
    mark: typeof src.mark === "boolean" ? src.mark : WATERMARK_DEFAULTS.mark,
    color: colorValue === "black" || colorValue === "orange" ? colorValue : WATERMARK_DEFAULTS.color,
    x: clampValue(readNumber(src.x, WATERMARK_DEFAULTS.x), 0, 1),
    y: clampValue(readNumber(src.y, WATERMARK_DEFAULTS.y), 0, 1),
    scale: clampValue(readNumber(src.scale, WATERMARK_DEFAULTS.scale), 0.05, 0.95),
  };
}

function buildAwardMessage(award, action) {
  const prefix = action === "Published" ? "Published" : "Approved";
  if (award?.token_awarded) {
    return `${prefix} — 4th quarter credit converted to +1 token.`;
  }
  if (award?.quarter_awarded) {
    const quarters = Number(award.quarters);
    const balance = Number.isFinite(quarters) ? ` (now ${(quarters * 0.25).toFixed(2)})` : "";
    return `${prefix} — 0.25 showcase credit added to the customer${balance}.`;
  }
  return `${prefix} — now visible on the public showcase.`;
}

function sortByOrder(list) {
  const stamp = (entry) => {
    const parsed = Date.parse(entry?.created_at || "");
    return Number.isNaN(parsed) ? 0 : parsed;
  };
  return [...list].sort((a, b) => {
    const ao = Number(a.sort_order ?? 0);
    const bo = Number(b.sort_order ?? 0);
    if (ao !== bo) return ao - bo;
    return stamp(b) - stamp(a);
  });
}

function normalizeCounts(raw, fallbackEntries = []) {
  const source = raw && typeof raw === "object" ? raw : {};
  return {
    pending: Number(source.pending || 0),
    published: Number(source.published || 0),
    unpublished: Number(source.unpublished || 0),
    total: Number(source.total ?? fallbackEntries.length) || 0,
  };
}

function ErrorBanner({ message, onRetry }) {
  if (!message) return null;
  return (
    <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3.5 py-2.5 text-sm text-red-300">
      <AlertCircle className="h-4 w-4 shrink-0" />
      <span className="flex-1">{message}</span>
      {onRetry && (
        <Button type="button" variant="ghost" size="sm" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

function LoadingBlock({ label = "Loading…" }) {
  return (
    <div className="flex items-center justify-center gap-2 rounded-2xl border border-border bg-card/50 px-4 py-14 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin text-orange-500" />
      {label}
    </div>
  );
}

function SectionHeading({ icon: Icon, title, count, hint, tone = "orange" }) {
  return (
    <div className="flex items-start gap-2.5">
      <span
        className={cn(
          "mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border",
          tone === "amber"
            ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
            : "border-orange-500/30 bg-orange-500/10 text-orange-400"
        )}
      >
        <Icon className="h-3.5 w-3.5" />
      </span>
      <div className="min-w-0">
        <h2 className="flex flex-wrap items-center gap-2 font-display text-sm font-semibold text-white">
          {title}
          <span className="rounded-full border border-border bg-black/40 px-2 py-0.5 font-display text-[10px] tabular-nums text-muted-foreground">
            {count}
          </span>
        </h2>
        {hint && <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
}

function EmptyState({ filter }) {
  const copy = EMPTY_COPY[filter] || EMPTY_COPY.all;
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border px-4 py-12 text-center">
      <Images className="h-6 w-6 text-muted-foreground/50" />
      <p className="text-sm text-muted-foreground">{copy.title}</p>
      <p className="max-w-md text-xs text-muted-foreground/70">{copy.hint}</p>
    </div>
  );
}

// ── Entry card ────────────────────────────────────────────────────────
function EntryCard({
  entry,
  pending = false,
  busy = false,
  busyAction = "",
  canMoveUp = false,
  canMoveDown = false,
  afterSrc,
  onView,
  onApprove,
  onReject,
  onPublish,
  onFeature,
  onWatermark,
  onMoveUp,
  onMoveDown,
  onDelete,
}) {
  const beforeSrc = entry.before?.display_url || entry.before?.thumb_url || "";
  const isPublished = entry.status === "published";
  const status = STATUS_META[entry.status] || STATUS_META.unpublished;
  const displayName = entry.display_name || "";
  const caption = entry.caption || "";
  const ownerLabel = entry.owner_name
    ? `${entry.owner_name} · ${entry.owner_email || "no email"}`
    : entry.owner_email || "Unknown owner";
  const watermarkOn = !!entry.watermark_config?.enabled;
  const featureDisabled = !isPublished && !entry.featured;
  const featureTitle = featureDisabled
    ? "Publish this entry before featuring it on the landing page."
    : entry.featured
    ? "Remove this entry from the landing page featured slot."
    : "Show this entry in the featured slot on the landing page.";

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
        pending && "border-orange-500/40 bg-orange-500/[0.03]"
      )}
    >
        <div className="grid grid-cols-1 gap-4 p-3 sm:p-4 md:grid-cols-[minmax(0,280px)_minmax(0,1fr)]">
        <div className="min-w-0">
          <BeforeAfterSlider
            beforeSrc={beforeSrc}
            afterSrc={afterSrc}
            beforeAlt={`Before: ${displayName || "Customer result"}`}
            afterAlt={`After: ${displayName || "Customer result"}`}
            aspectClass="aspect-[4/3]"
            onOpen={() => onView(entry)}
          />
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <Pill className={status.className}>{status.label}</Pill>
            <Pill className="border-border bg-black/40 text-muted-foreground">
              <Images className="h-3 w-3" />
              {entry.label || "Customer result"}
            </Pill>
            {entry.is_admin_generated && (
              <Pill
                title="Internal info — the public label still reads Customer result."
                className="border-purple-500/30 bg-purple-500/10 text-purple-300"
              >
                Admin-generated
              </Pill>
            )}
            {entry.featured && (
              <Pill className="border-orange-500/40 bg-orange-500/10 text-orange-300">
                <Star className="h-3 w-3 fill-current" />
                Featured
              </Pill>
            )}
            {entry.is_admin_generated && watermarkOn && (
              <Pill className="border-sky-500/30 bg-sky-500/10 text-sky-300">
                <Stamp className="h-3 w-3" />
                Promo watermark
              </Pill>
            )}
            {entry.credit_awarded && (
              <Pill className="border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                Credit awarded
              </Pill>
            )}
          </div>

          <div className="min-w-0">
            {displayName ? (
              <h3 className="break-words font-display text-sm font-semibold text-white">
                {displayName}
              </h3>
            ) : (
              <h3 className="font-display text-sm font-semibold text-muted-foreground/70">
                No display name
              </h3>
            )}
            {caption ? (
              <p className="mt-1 whitespace-pre-line break-words text-xs leading-relaxed text-muted-foreground">
                {caption}
              </p>
            ) : (
              <p className="mt-1 text-xs italic text-muted-foreground/60">No caption provided.</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
            <span className="min-w-0 break-words">
              Owner: <span className="text-foreground/90">{ownerLabel}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" />
              Submitted {formatDateTime(entry.created_at)}
            </span>
            {entry.published_at && (
              <span className="inline-flex items-center gap-1">
                <Eye className="h-3 w-3" />
                Published {formatDateTime(entry.published_at)}
              </span>
            )}
            <span className="font-mono text-[10px] text-muted-foreground/60">
              #{String(entry.id).slice(0, 8)}
            </span>
          </div>

          <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-border/50 pt-3">
            {pending ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => onApprove(entry)}
                  disabled={busy}
                >
                  {renderIcon("approve", Check)}
                  Approve
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  onClick={() => onReject(entry)}
                  disabled={busy}
                >
                  <X className="h-3.5 w-3.5" />
                  Reject
                </Button>
                {entry.is_admin_generated && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onWatermark(entry)}
                    disabled={busy}
                    title="Edit the promo watermark on this admin-generated image"
                  >
                    <Stamp className="h-3.5 w-3.5" />
                    Promo watermark
                  </Button>
                )}
              </>
            ) : (
              <>
                {isPublished ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onPublish(entry)}
                    disabled={busy}
                  >
                    {renderIcon("publish", EyeOff)}
                    Unpublish
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => onPublish(entry)}
                    disabled={busy}
                  >
                    {renderIcon("publish", Eye)}
                    Publish
                  </Button>
                )}
                <span title={featureTitle} className="inline-flex">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onFeature(entry)}
                    disabled={busy || featureDisabled}
                    title={featureTitle}
                    className={cn(
                      entry.featured &&
                        "border-orange-500/50 bg-orange-500/10 text-orange-300 hover:border-orange-400 hover:bg-orange-500/15"
                    )}
                  >
                    {busyAction === "feature" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Star className={cn("h-3.5 w-3.5", entry.featured && "fill-current")} />
                    )}
                    {entry.featured ? "Unfeature" : "Feature"}
                  </Button>
                </span>
                {entry.is_admin_generated && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onWatermark(entry)}
                    disabled={busy}
                    title="Edit the promo watermark on this admin-generated image"
                  >
                    <Stamp className="h-3.5 w-3.5" />
                    Promo watermark
                  </Button>
                )}
                <div className="ml-auto flex items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onMoveUp(entry)}
                    disabled={busy || !canMoveUp}
                    title={canMoveUp ? "Move up in the showcase order" : "Already first"}
                    aria-label="Move up"
                  >
                    {renderIcon("up", ArrowUp)}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onMoveDown(entry)}
                    disabled={busy || !canMoveDown}
                    title={canMoveDown ? "Move down in the showcase order" : "Already last"}
                    aria-label="Move down"
                  >
                    {renderIcon("down", ArrowDown)}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    onClick={() => onDelete(entry)}
                    disabled={busy}
                    title="Delete permanently"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

// ── Promo watermark editor ────────────────────────────────────────────
function WatermarkModal({ entry, afterSrc, onClose, onSaved }) {
  const [cfg, setCfg] = useState(() => normalizeWatermarkConfig(entry.watermark_config));
  const [submitting, setSubmitting] = useState(null); // null | "save" | "remove"
  const [error, setError] = useState("");
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [natural, setNatural] = useState(() => ({
    w: Number(entry.after?.width) || 0,
    h: Number(entry.after?.height) || 0,
  }));
  const [imgError, setImgError] = useState(false);
  const [dragMode, setDragMode] = useState(null);
  const wrapRef = useRef(null);
  const previewRef = useRef(null);
  const dragRef = useRef(null);

  const busy = submitting !== null;
  const savedEnabled = !!entry.watermark_config?.enabled;
  const text = watermarkTextFor(cfg);

  // Measure the available preview area and fit the image box to its aspect ratio.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const measure = () => {
      const availableWidth = el.clientWidth || 0;
      const maxHeight = Math.max(
        160,
        Math.min(460, Math.round((window.innerHeight || 800) * 0.42))
      );
      const imageWidth = natural.w > 0 ? natural.w : 4;
      const imageHeight = natural.h > 0 ? natural.h : 3;
      const ratio = imageWidth / imageHeight;
      let width = availableWidth;
      let height = width / ratio;
      if (height > maxHeight) {
        height = maxHeight;
        width = height * ratio;
      }
      const next = { width: Math.round(width), height: Math.round(height) };
      setBox((prev) => (prev.width === next.width && prev.height === next.height ? prev : next));
    };
    measure();
    let observer = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(measure);
      observer.observe(el);
    }
    window.addEventListener("resize", measure);
    return () => {
      if (observer) observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [natural.w, natural.h]);

  // Approximate the server's font scaling: overlay text width = image width * scale.
  const fontSize = useMemo(() => {
    if (!box.width) return 0;
    const targetWidth = Math.max(8, box.width * cfg.scale);
    const fallback = targetWidth / Math.max(1, text.length * 0.52);
    try {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      if (!ctx) return fallback;
      const base = 100;
      ctx.font = `700 ${base}px "Space Grotesk", Inter, ui-sans-serif, sans-serif`;
      let measured = ctx.measureText(text).width;
      if (!(measured > 0)) measured = text.length * base * 0.52;
      return Math.max(6, Math.min(box.width, (targetWidth / measured) * base));
    } catch {
      return fallback;
    }
  }, [box.width, cfg.scale, text]);

  const beginDrag = (event, mode) => {
    if (!cfg.enabled || busy) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      /* pointer capture is best-effort */
    }
    dragRef.current = {
      pointerId: event.pointerId,
      mode,
      startX: event.clientX,
      startY: event.clientY,
      origX: cfg.x,
      origY: cfg.y,
    };
    setDragMode(mode);
  };

  const moveDrag = (event) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const rect = previewRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return;
    event.preventDefault();
    if (drag.mode === "move") {
      const x = clampValue(round4(drag.origX + (event.clientX - drag.startX) / rect.width), 0, 1);
      const y = clampValue(round4(drag.origY + (event.clientY - drag.startY) / rect.height), 0, 1);
      setCfg((prev) => ({ ...prev, x, y }));
    } else if (drag.mode === "resize") {
      const centerX = rect.left + drag.origX * rect.width;
      const width = Math.max(0, (event.clientX - centerX) * 2);
      const scale = clampValue(round4(width / rect.width), 0.05, 0.95);
      setCfg((prev) => ({ ...prev, scale }));
    }
  };

  const endDrag = (event) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (event?.pointerId !== undefined && drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragMode(null);
    try {
      event?.currentTarget?.releasePointerCapture?.(event.pointerId);
    } catch {
      /* ignore */
    }
  };

  const handleOverlayKeyDown = (event) => {
    if (!cfg.enabled || busy) return;
    const step = event.shiftKey ? 0.05 : 0.01;
    let dx = 0;
    let dy = 0;
    if (event.key === "ArrowLeft") dx = -step;
    else if (event.key === "ArrowRight") dx = step;
    else if (event.key === "ArrowUp") dy = -step;
    else if (event.key === "ArrowDown") dy = step;
    else return;
    event.preventDefault();
    setCfg((prev) => ({
      ...prev,
      x: clampValue(round4(prev.x + dx), 0, 1),
      y: clampValue(round4(prev.y + dy), 0, 1),
    }));
  };

  const handleResizeKeyDown = (event) => {
    event.stopPropagation();
    if (busy) return;
    const step = event.shiftKey ? 0.05 : 0.01;
    if (event.key === "Home") {
      event.preventDefault();
      setCfg((prev) => ({ ...prev, scale: 0.05 }));
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      setCfg((prev) => ({ ...prev, scale: 0.95 }));
      return;
    }
    let delta = 0;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") delta = -step;
    else if (event.key === "ArrowRight" || event.key === "ArrowUp") delta = step;
    else return;
    event.preventDefault();
    setCfg((prev) => ({
      ...prev,
      scale: clampValue(round4(prev.scale + delta), 0.05, 0.95),
    }));
  };

  const saveConfig = async (config, kind) => {
    if (busy) return;
    setError("");
    setSubmitting(kind);
    try {
      const data = await api(`/api/admin/showcase/${entry.id}/watermark`, {
        method: "POST",
        body: {
          config: {
            enabled: !!config.enabled,
            case: config.case,
            mark: !!config.mark,
            color: config.color,
            x: round4(config.x),
            y: round4(config.y),
            scale: round4(config.scale),
          },
        },
      });
      if (!data?.entry) throw new Error("The server did not return the updated entry.");
      onSaved(data.entry, !!config.enabled);
    } catch (err) {
      setError(err.message || "Could not save the promo watermark.");
      setSubmitting(null);
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    if (busy) return;
    saveConfig(cfg, "save");
  };

  const handleRemove = () => {
    if (busy) return;
    saveConfig({ ...cfg, enabled: false }, "remove");
  };

  return (
    <Modal
      open
      onClose={busy ? undefined : onClose}
      title="Promo watermark"
      subtitle={`${entry.display_name || entry.label || "Customer result"} — admin-generated image`}
      className="flex max-h-[calc(100dvh-2rem)] max-w-3xl flex-col"
      bodyClassName="min-h-0 overflow-y-auto p-4 sm:p-5"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs text-red-300">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="flex-1">{error}</span>
          </div>
        )}

        {/* Live preview */}
        <div className="rounded-xl border border-border/70 bg-black/50 p-2 sm:p-3">
          <div ref={wrapRef} className="flex w-full justify-center">
            {box.width > 0 && (
              <div
                ref={previewRef}
                className="relative select-none overflow-hidden rounded-lg bg-black"
                style={{ width: `${box.width}px`, height: `${box.height}px` }}
              >
                {!imgError && (
                  <img
                    src={afterSrc}
                    alt={`After preview: ${entry.display_name || "Customer result"}`}
                    draggable={false}
                    onLoad={(event) => {
                      const img = event.currentTarget;
                      if (img.naturalWidth && img.naturalHeight) {
                        setNatural((prev) =>
                          prev.w === img.naturalWidth && prev.h === img.naturalHeight
                            ? prev
                            : { w: img.naturalWidth, h: img.naturalHeight }
                        );
                      }
                    }}
                    onError={() => setImgError(true)}
                    className="pointer-events-none h-full w-full object-contain"
                  />
                )}
                {imgError && (
                  <div className="flex h-full w-full items-center justify-center px-4 text-center text-xs text-red-300">
                    Could not load the after image preview.
                  </div>
                )}

                {cfg.enabled && fontSize > 0 && (
                  <div
                    role="group"
                    tabIndex={0}
                    aria-label="Watermark overlay. Drag to move, or use the arrow keys."
                    onPointerDown={(event) => beginDrag(event, "move")}
                    onPointerMove={moveDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                    onLostPointerCapture={endDrag}
                    onKeyDown={handleOverlayKeyDown}
                    className={cn(
                      "absolute z-10 flex cursor-grab touch-none select-none items-center rounded-sm outline-none ring-1 transition-shadow focus-visible:ring-orange-400",
                      dragMode === "move"
                        ? "cursor-grabbing ring-orange-400/80"
                        : "ring-white/25 hover:ring-orange-400/70"
                    )}
                    style={{
                      left: `${cfg.x * 100}%`,
                      top: `${cfg.y * 100}%`,
                      transform: "translate(-50%, -50%)",
                    }}
                  >
                    <span
                      className="pointer-events-none font-display"
                      style={{
                        fontSize: `${fontSize}px`,
                        fontWeight: 700,
                        lineHeight: 1,
                        color: cfg.color === "orange" ? WATERMARK_ORANGE : "#000000",
                        opacity: 0.92,
                        whiteSpace: "pre",
                      }}
                    >
                      {text}
                    </span>
                    <span
                      role="slider"
                      tabIndex={0}
                      aria-label="Resize watermark overlay"
                      aria-valuemin={5}
                      aria-valuemax={95}
                      aria-valuenow={Math.round(cfg.scale * 100)}
                      onPointerDown={(event) => beginDrag(event, "resize")}
                      onPointerMove={moveDrag}
                      onPointerUp={endDrag}
                      onPointerCancel={endDrag}
                      onLostPointerCapture={endDrag}
                      onKeyDown={handleResizeKeyDown}
                      className={cn(
                        "absolute -bottom-2 -right-2 h-4 w-4 cursor-nwse-resize touch-none rounded-full border-2 border-white bg-orange-500 shadow-[0_2px_8px_rgba(0,0,0,0.65)] outline-none focus-visible:ring-2 focus-visible:ring-orange-300",
                        dragMode === "resize" && "scale-125"
                      )}
                    />
                  </div>
                )}

                {!cfg.enabled && (
                  <span className="pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/15 bg-black/70 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-wider text-white backdrop-blur">
                    Watermark off
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Move className="h-3.5 w-3.5 text-orange-400" />
            Drag the text to position it
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Maximize2 className="h-3.5 w-3.5 text-orange-400" />
            Drag the corner handle to resize
          </span>
          <span className="font-display tabular-nums text-foreground/80">
            x {(cfg.x * 100).toFixed(0)}% · y {(cfg.y * 100).toFixed(0)}% · width{" "}
            {(cfg.scale * 100).toFixed(0)}%
          </span>
        </div>

        {/* Controls */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-black/30 px-3 py-2.5 sm:col-span-2">
            <div>
              <p className="text-xs font-medium text-foreground">Watermark enabled</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Turn off to restore the clean after image with no overlay baked in.
              </p>
            </div>
            <Toggle
              checked={cfg.enabled}
              onChange={(value) => setCfg((prev) => ({ ...prev, enabled: value }))}
              label="Enable watermark"
              disabled={busy}
            />
          </div>

          <div className="rounded-xl border border-border/70 bg-black/30 px-3 py-2.5">
            <p className="text-xs font-medium text-foreground">Letter case</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {CASE_OPTIONS.map((option) => (
                <ChoiceButton
                  key={option.value}
                  active={cfg.case === option.value}
                  onClick={() => setCfg((prev) => ({ ...prev, case: option.value }))}
                  disabled={busy}
                >
                  {option.label}
                </ChoiceButton>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-border/70 bg-black/30 px-3 py-2.5">
            <p className="text-xs font-medium text-foreground">Color</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {COLOR_OPTIONS.map((option) => (
                <ChoiceButton
                  key={option.value}
                  active={cfg.color === option.value}
                  onClick={() => setCfg((prev) => ({ ...prev, color: option.value }))}
                  disabled={busy}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className={cn(
                        "h-2.5 w-2.5 rounded-full border border-white/30",
                        option.dotClass
                      )}
                    />
                    {option.label}
                  </span>
                </ChoiceButton>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-black/30 px-3 py-2.5">
            <div>
              <p className="text-xs font-medium text-foreground">∞ mark</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Prefixes the text with ∞.
              </p>
            </div>
            <Toggle
              checked={cfg.mark}
              onChange={(value) => setCfg((prev) => ({ ...prev, mark: value }))}
              label="Show infinity mark"
              disabled={busy}
            />
          </div>

          <div className="rounded-xl border border-border/70 bg-black/30 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="watermark-scale" className="text-xs font-medium text-foreground">
                Overlay width
              </label>
              <span className="font-display text-[11px] tabular-nums text-orange-300">
                {Math.round(cfg.scale * 100)}%
              </span>
            </div>
            <input
              id="watermark-scale"
              type="range"
              min="0.05"
              max="0.95"
              step="0.01"
              value={cfg.scale}
              onChange={(event) =>
                setCfg((prev) => ({
                  ...prev,
                  scale: round4(clampValue(Number(event.target.value), 0.05, 0.95)),
                }))
              }
              disabled={busy}
              className="mt-2 w-full accent-orange-500"
            />
          </div>
        </div>

            <div className="grid grid-cols-1 gap-3 rounded-xl border border-border/70 bg-black/30 px-3 py-2.5 sm:grid-cols-2">
          <div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="watermark-x" className="text-xs font-medium text-foreground">
                Horizontal position
              </label>
              <span className="font-display text-[11px] tabular-nums text-orange-300">
                {Math.round(cfg.x * 100)}%
              </span>
            </div>
            <input
              id="watermark-x"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={cfg.x}
              onChange={(event) =>
                setCfg((prev) => ({
                  ...prev,
                  x: round4(clampValue(Number(event.target.value), 0, 1)),
                }))
              }
              disabled={busy}
              className="mt-2 w-full accent-orange-500"
            />
          </div>
          <div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="watermark-y" className="text-xs font-medium text-foreground">
                Vertical position
              </label>
              <span className="font-display text-[11px] tabular-nums text-orange-300">
                {Math.round(cfg.y * 100)}%
              </span>
            </div>
            <input
              id="watermark-y"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={cfg.y}
              onChange={(event) =>
                setCfg((prev) => ({
                  ...prev,
                  y: round4(clampValue(Number(event.target.value), 0, 1)),
                }))
              }
              disabled={busy}
              className="mt-2 w-full accent-orange-500"
            />
          </div>
        </div>

        <div className="rounded-xl border border-border/70 bg-black/30 p-3 text-[11px] leading-relaxed text-muted-foreground">
          <p className="font-medium text-foreground/90">Preview text</p>
          <p className="mt-1 whitespace-pre-wrap break-words font-display text-xs text-orange-200">
            {text}
          </p>
          <p className="mt-2">
            The live preview overlays your new watermark on the current after image. Saving re-bakes
            from the clean master with Space Grotesk, so the final image contains only the new
            watermark (or none when disabled).
          </p>
          {savedEnabled && (
            <p className="mt-1 text-amber-300/90">
              This entry already has a saved promo watermark baked into the after image behind the
              preview.
            </p>
          )}
        </div>

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:items-center sm:justify-end">
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          {savedEnabled && (
            <Button type="button" variant="destructive" onClick={handleRemove} disabled={busy}>
              {submitting === "remove" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              {submitting === "remove" ? "Removing…" : "Remove watermark"}
            </Button>
          )}
          <Button type="submit" disabled={busy}>
            {submitting === "save" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Stamp className="h-4 w-4" />
            )}
            {submitting === "save"
              ? "Saving…"
              : cfg.enabled
              ? "Save watermark"
              : "Save without watermark"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ── Main panel ────────────────────────────────────────────────────────
export function ShowcaseAdminPanel({ onPendingCountChange }) {
  const [entries, setEntries] = useState([]);
  const [counts, setCounts] = useState({ pending: 0, published: 0, unpublished: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(null); // { tone: "success" | "error", text }
  const [filter, setFilter] = useState("all");
  const [busy, setBusy] = useState(null); // { id, action }
  const [confirm, setConfirm] = useState(null); // { type: "reject" | "delete", entry }
  const [confirmError, setConfirmError] = useState("");
  const [watermarkEntryId, setWatermarkEntryId] = useState(null);
  const [mediaVersions, setMediaVersions] = useState({});
  const [viewer, setViewer] = useState(null); // { ids, index }

  const load = useCallback(async ({ silent = false } = {}) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const data = await api("/api/admin/showcase");
      const nextEntries = Array.isArray(data?.entries) ? data.entries : [];
      setEntries(nextEntries);
      setCounts(normalizeCounts(data?.counts, nextEntries));
      setHasLoaded(true);
      setError("");
    } catch (err) {
      setError(err.message || "Could not load showcase submissions.");
    } finally {
      if (silent) setRefreshing(false);
      else setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (typeof onPendingCountChange === "function") {
      onPendingCountChange(counts.pending);
    }
  }, [counts.pending, onPendingCountChange]);

  useEffect(() => {
    if (!notice || notice.tone !== "success") return undefined;
    const timer = setTimeout(() => {
      setNotice((current) => (current === notice ? null : current));
    }, 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  const applyEntry = useCallback((updated) => {
    if (!updated) return;
    setEntries((prev) => prev.map((entry) => (entry.id === updated.id ? updated : entry)));
  }, []);

  const showNotice = useCallback((tone, text) => {
    setNotice({ tone, text });
  }, []);

  const orderedEntries = useMemo(() => sortByOrder(entries), [entries]);
  const pendingEntries = useMemo(
    () => entries.filter((entry) => entry.status === "pending"),
    [entries]
  );
  const managedEntries = useMemo(
    () => orderedEntries.filter((entry) => entry.status !== "pending"),
    [orderedEntries]
  );
  const publishedEntries = useMemo(
    () => orderedEntries.filter((entry) => entry.status === "published"),
    [orderedEntries]
  );
  const unpublishedEntries = useMemo(
    () => orderedEntries.filter((entry) => entry.status === "unpublished"),
    [orderedEntries]
  );

  const managedList =
    filter === "published"
      ? publishedEntries
      : filter === "unpublished"
      ? unpublishedEntries
      : filter === "all"
      ? managedEntries
      : [];

  const moveInfo = useMemo(() => {
    const map = new Map();
    if (filter === "pending") return map;
    const matchesScope = (entry) =>
      filter === "all" ? entry.status !== "pending" : entry.status === filter;
    orderedEntries.forEach((entry, index) => {
      if (entry.status === "pending") return;
      let up = false;
      let down = false;
      for (let i = index - 1; i >= 0; i -= 1) {
        if (matchesScope(orderedEntries[i])) {
          up = true;
          break;
        }
      }
      for (let i = index + 1; i < orderedEntries.length; i += 1) {
        if (matchesScope(orderedEntries[i])) {
          down = true;
          break;
        }
      }
      map.set(entry.id, { up, down });
    });
    return map;
  }, [orderedEntries, filter]);

  // ── Actions ────────────────────────────────────────────────────────
  const approveEntry = async (entry) => {
    if (busy) return;
    setBusy({ id: entry.id, action: "approve" });
    setNotice(null);
    try {
      const data = await api(`/api/admin/showcase/${entry.id}/approve`, { method: "POST" });
      applyEntry(data?.entry);
      showNotice("success", buildAwardMessage(data?.award, "Approved"));
      await load({ silent: true });
    } catch (err) {
      showNotice("error", err.message || "Could not approve this submission.");
    } finally {
      setBusy(null);
    }
  };

  const togglePublished = async (entry, published) => {
    if (busy) return;
    setBusy({ id: entry.id, action: "publish" });
    setNotice(null);
    try {
      const data = await api(`/api/admin/showcase/${entry.id}/publish`, {
        method: "POST",
        body: { published },
      });
      applyEntry(data?.entry);
      if (published) {
        showNotice("success", buildAwardMessage(data?.award, "Published"));
      } else {
        showNotice("success", "Unpublished — hidden from the public showcase.");
      }
      await load({ silent: true });
    } catch (err) {
      showNotice(
        "error",
        err.message || `Could not ${published ? "publish" : "unpublish"} this entry.`
      );
    } finally {
      setBusy(null);
    }
  };

  const toggleFeatured = async (entry) => {
    if (busy) return;
    const next = !entry.featured;
    setBusy({ id: entry.id, action: "feature" });
    setNotice(null);
    try {
      const data = await api(`/api/admin/showcase/${entry.id}/feature`, {
        method: "POST",
        body: { featured: next },
      });
      applyEntry(data?.entry);
      showNotice(
        "success",
        data?.entry?.featured ? "Featured on the landing page." : "Removed from the landing page featured slot."
      );
      await load({ silent: true });
    } catch (err) {
      showNotice("error", err.message || "Could not update the featured status.");
    } finally {
      setBusy(null);
    }
  };

  const reorderEntry = async (entry, direction) => {
    if (busy) return;
    const current = sortByOrder(entries);
    const from = current.findIndex((item) => item.id === entry.id);
    if (from < 0) return;
    const matchesScope = (item) =>
      filter === "all" ? item.status !== "pending" : item.status === filter;
    let to = -1;
    for (let i = from + direction; i >= 0 && i < current.length; i += direction) {
      if (matchesScope(current[i])) {
        to = i;
        break;
      }
    }
    if (to < 0) return;
    const next = [...current];
    [next[from], next[to]] = [next[to], next[from]];
    setBusy({ id: entry.id, action: direction < 0 ? "up" : "down" });
    setNotice(null);
    try {
      const data = await api("/api/admin/showcase/reorder", {
        method: "POST",
        body: { ids: next.map((item) => item.id) },
      });
      if (Array.isArray(data?.entries)) {
        setEntries(data.entries);
        setCounts(normalizeCounts(data.counts, data.entries));
      }
      await load({ silent: true });
      showNotice("success", "Showcase order saved.");
    } catch (err) {
      showNotice("error", err.message || "Could not save the new showcase order.");
    } finally {
      setBusy(null);
    }
  };

  const openConfirm = (type, entry) => {
    if (busy) return;
    setConfirmError("");
    setConfirm({ type, entry });
  };

  const confirmAction = async () => {
    if (!confirm || busy) return;
    const { type, entry } = confirm;
    setBusy({ id: entry.id, action: type });
    setConfirmError("");
    try {
      if (type === "reject") {
        await api(`/api/admin/showcase/${entry.id}/reject`, { method: "POST" });
        showNotice("success", "Submission rejected — entry and files were permanently deleted.");
      } else {
        await api(`/api/admin/showcase/${entry.id}`, { method: "DELETE" });
        showNotice("success", "Entry deleted permanently.");
      }
      setConfirm(null);
      setEntries((prev) => prev.filter((item) => item.id !== entry.id));
      await load({ silent: true });
    } catch (err) {
      setConfirmError(
        err.message || `Could not ${type === "reject" ? "reject" : "delete"} this entry.`
      );
    } finally {
      setBusy(null);
    }
  };

  const handleWatermarkSaved = (updated, enabled) => {
    if (updated) {
      setEntries((prev) => prev.map((entry) => (entry.id === updated.id ? updated : entry)));
      setMediaVersions((prev) => ({ ...prev, [updated.id]: Date.now() }));
    }
    setWatermarkEntryId(null);
    showNotice(
      "success",
      enabled
        ? "Promo watermark saved — showcase images regenerated."
        : "Watermark removed — the after image was restored from the clean master."
    );
    load({ silent: true });
  };

  const openViewer = (entry) => {
    const list =
      filter === "pending"
        ? pendingEntries
        : filter === "all"
        ? [...pendingEntries, ...managedEntries]
        : managedList;
    const index = list.findIndex((item) => item.id === entry.id);
    setViewer({ ids: list.map((item) => item.id), index: Math.max(0, index) });
  };

  const viewerItems = useMemo(() => {
    if (!viewer) return [];
    return viewer.ids
      .map((id) => entries.find((entry) => entry.id === id))
      .filter(Boolean)
      .map((entry) => {
        const item = beforeAfterItemFromEntry(entry);
        return {
          ...item,
          afterSrc: withVersion(item.afterSrc, mediaVersions[entry.id]),
          afterThumb: withVersion(item.afterThumb, mediaVersions[entry.id]),
        };
      });
  }, [viewer, entries, mediaVersions]);

  const closeViewer = useCallback(() => setViewer(null), []);
  const changeViewerIndex = useCallback((index) => {
    setViewer((prev) => (prev ? { ...prev, index } : prev));
  }, []);

  const watermarkEntry = watermarkEntryId
    ? entries.find((entry) => entry.id === watermarkEntryId) || null
    : null;
  const watermarkAfterSrc = watermarkEntry
    ? withVersion(
        watermarkEntry.after?.display_url || watermarkEntry.after?.thumb_url || "",
        mediaVersions[watermarkEntry.id]
      )
    : "";

  const filterButtons = [
    { id: "all", label: "All", count: counts.total },
    { id: "pending", label: "Pending", count: counts.pending },
    { id: "published", label: "Published", count: counts.published },
    { id: "unpublished", label: "Unpublished", count: counts.unpublished },
  ];

  const showPending = filter === "all" || filter === "pending";
  const showManage = filter !== "pending";
  const pendingEmpty = filter === "pending" && pendingEntries.length === 0;
  const manageEmpty = showManage && managedList.length === 0;
  const allEmpty = filter === "all" && pendingEntries.length === 0 && managedEntries.length === 0;
  const confirmBusy = !!busy && !!confirm && busy.id === confirm.entry.id;

  const renderCard = (entry, pending) => {
    const info = moveInfo.get(entry.id) || { up: false, down: false };
    return (
      <EntryCard
        key={entry.id}
        entry={entry}
        pending={pending}
        busy={!!busy}
        busyAction={busy?.id === entry.id ? busy.action : ""}
        canMoveUp={info.up}
        canMoveDown={info.down}
        afterSrc={withVersion(
          entry.after?.display_url || entry.after?.thumb_url || "",
          mediaVersions[entry.id]
        )}
        onView={openViewer}
        onApprove={approveEntry}
        onReject={(target) => openConfirm("reject", target)}
        onPublish={(target) => togglePublished(target, target.status !== "published")}
        onFeature={toggleFeatured}
        onWatermark={(target) => setWatermarkEntryId(target.id)}
        onMoveUp={(target) => reorderEntry(target, -1)}
        onMoveDown={(target) => reorderEntry(target, 1)}
        onDelete={(target) => openConfirm("delete", target)}
      />
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeading
        eyebrow="Showcase"
        title="Showcase moderation"
        description="Approve customer submissions, curate the public gallery order and featured slot, and add the promo watermark to admin-generated images."
        actions={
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
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-border bg-card/50 p-1">
          {filterButtons.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              aria-pressed={filter === item.id}
              className={cn(
                "inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                filter === item.id
                  ? "bg-orange-500/15 text-orange-400"
                  : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
              )}
            >
              {item.label}
              <span
                className={cn(
                  "inline-flex min-w-[1.25rem] items-center justify-center rounded-full px-1.5 py-0.5 font-display text-[10px] tabular-nums leading-none",
                  filter === item.id
                    ? "bg-orange-500/20 text-orange-300"
                    : "bg-black/40 text-muted-foreground"
                )}
              >
                {item.count}
              </span>
            </button>
          ))}
        </div>
        {entryCountLabel(entries.length, counts) && (
          <span className="text-[11px] text-muted-foreground">
            {entryCountLabel(entries.length, counts)}
          </span>
        )}
      </div>

      <ErrorBanner
        message={error}
        onRetry={
          hasLoaded
            ? () => load({ silent: true })
            : () => load()
        }
      />

      {loading && !hasLoaded ? (
        <LoadingBlock label="Loading showcase submissions…" />
      ) : hasLoaded ? (
        <>
          {showPending && pendingEntries.length > 0 && (
            <section className="flex flex-col gap-2.5">
              <SectionHeading
                icon={Clock}
                tone="amber"
                title="Pending approval"
                count={pendingEntries.length}
                hint="Review each before/after preview. Approving publishes the entry and awards showcase credit automatically; rejecting permanently deletes the entry and its files."
              />
              {pendingEntries.map((entry) => renderCard(entry, true))}
            </section>
          )}

          {showManage && managedList.length > 0 && (
            <section className="flex flex-col gap-2.5">
              <SectionHeading
                icon={Images}
                title={
                  filter === "published"
                    ? "Published"
                    : filter === "unpublished"
                    ? "Unpublished"
                    : "Published & unpublished"
                }
                count={managedList.length}
                hint={
                  filter === "published"
                    ? "Live on the public showcase in display order. Feature an entry to highlight it on the landing page."
                    : filter === "unpublished"
                    ? "Hidden from the public showcase. Publish to re-list; republishing does not award showcase credit again."
                    : "Published and unpublished entries in public showcase order. Use the arrows to reorder within the current view; unpublished entries keep their place for later."
                }
              />
              {managedList.map((entry) => renderCard(entry, false))}
            </section>
          )}

          {allEmpty && <EmptyState filter="all" />}
          {pendingEmpty && <EmptyState filter="pending" />}
          {manageEmpty && filter !== "all" && <EmptyState filter={filter} />}
        </>
      ) : null}

      {/* Fullscreen before/after viewer */}
      {viewer && viewerItems.length > 0 && (
        <BeforeAfterViewer
          entries={viewerItems}
          index={viewer.index}
          onIndexChange={changeViewerIndex}
          onClose={closeViewer}
          showDownloads={false}
        />
      )}

      {/* Toast notice */}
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

      {/* Promo watermark editor */}
      {watermarkEntry && (
        <WatermarkModal
          key={watermarkEntry.id}
          entry={watermarkEntry}
          afterSrc={watermarkAfterSrc}
          onClose={() => setWatermarkEntryId(null)}
          onSaved={handleWatermarkSaved}
        />
      )}

      {/* Reject / delete confirmation */}
      <Modal
        open={!!confirm}
        onClose={confirmBusy ? undefined : () => setConfirm(null)}
        title={
          confirm?.type === "reject"
            ? "Reject this submission?"
            : "Delete this entry permanently?"
        }
        subtitle={
          confirm
            ? `${confirm.entry.display_name || confirm.entry.label || "Customer result"} · ${
                confirm.entry.owner_email || "unknown owner"
              }`
            : ""
        }
      >
        {confirm && (
          <div className="space-y-4">
            {confirmError && (
              <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs text-red-300">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="flex-1">{confirmError}</span>
              </div>
            )}
            <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs leading-relaxed text-red-200">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-300" />
              <span>
                {confirm.type === "reject" ? (
                  <>
                    Rejecting permanently deletes this showcase entry and its before/after image
                    files. This cannot be undone, and the customer will not receive showcase
                    credit.
                  </>
                ) : (
                  <>
                    This permanently removes the showcase entry and its before/after image files.
                    If the entry is published, it disappears from the public showcase immediately.
                    Copies already downloaded or shared by visitors cannot be recalled.
                  </>
                )}
              </span>
            </div>
            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setConfirm(null)}
                disabled={confirmBusy}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={confirmAction}
                disabled={confirmBusy}
              >
                {confirmBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                {confirmBusy
                  ? confirm.type === "reject"
                    ? "Rejecting…"
                    : "Deleting…"
                  : confirm.type === "reject"
                  ? "Reject & delete files"
                  : "Delete permanently"}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function entryCountLabel(loadedCount, counts) {
  if (!loadedCount && !counts.total) return "";
  return loadedCount === counts.total
    ? `${counts.total} entr${counts.total === 1 ? "y" : "ies"}`
    : `${loadedCount} of ${counts.total} entries loaded`;
}

export default ShowcaseAdminPanel;
