import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  EyeOff,
  Image as ImageIcon,
  Images,
  Layers,

  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { InlineProgress } from "@/components/ProgressBar";
import { PageHeading } from "@/components/Shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Modal } from "@/components/Modal";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { PositionSelect } from "@/components/PositionSelect";

const INPUT =
  "w-full rounded-xl border border-border bg-black/50 px-3 py-2 text-sm text-white placeholder:text-muted-foreground/60 outline-none transition-colors focus:border-orange-500/60 focus:ring-2 focus:ring-orange-500/20";

function LoadingBlock({ label = "Loading…" }) {
  return (
    <div className="flex items-center justify-center gap-2 rounded-2xl border border-border bg-card/50 px-4 py-14 text-sm text-muted-foreground">
      <InlineProgress active estimateMs={1800} />
      {label}
    </div>
  );
}

function SourcePill({ kind, unavailable }) {
  const isShowcase = kind === "showcase";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-medium",
        isShowcase
          ? "border-orange-500/35 bg-orange-500/10 text-orange-300"
          : "border-border bg-black/40 text-muted-foreground"
      )}
    >
      {isShowcase ? <Images className="h-3 w-3" /> : <Layers className="h-3 w-3" />}
      {isShowcase ? "Public gallery" : "Built-in"}
      {unavailable ? " · hidden" : ""}
    </span>
  );
}

function Thumb({ src, alt }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="relative h-20 w-28 shrink-0 overflow-hidden rounded-lg border border-border/70 bg-black sm:h-24 sm:w-32">
      {src && !broken ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          onError={() => setBroken(true)}
          className="h-full w-full object-contain"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-muted-foreground/50">
          <ImageIcon className="h-5 w-5" />
        </div>
      )}
    </div>
  );
}

function DemoItemCard({
  item,
  index,
  total,
  busyAction,
  anyBusy,
  onMoveTo,
  onEdit,
  onRemove,
}) {
  const busy = Boolean(busyAction);
  const renderIcon = (action, Icon) =>
    busyAction === action ? (
      <InlineProgress active estimateMs={1800} />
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
        <div className="flex w-full items-center gap-3 sm:w-auto">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-black/40 font-display text-xs font-semibold tabular-nums text-muted-foreground">
            {index + 1}
          </span>
          <Thumb
            src={item.after_thumb || item.after || item.before_thumb || item.before}
            alt={item.label || "Landing demo image"}
          />
          <div className="min-w-0 flex-1 sm:hidden">
            <p className="break-words font-display text-sm font-semibold text-white">
              {item.label}
            </p>
            <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
              {item.note || "No note"}
            </p>
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <div className="hidden sm:block">
            <p className="break-words font-display text-sm font-semibold text-white">
              {item.label}
            </p>
            <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
              {item.note || "No note"}
            </p>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <SourcePill kind={item.kind} unavailable={!item.available} />
            {item.kind === "showcase" && item.showcase_status && (
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Public gallery: {item.showcase_status}
              </span>
            )}
          </div>
          {!item.available && item.unavailable_reason && (
            <p className="mt-1.5 inline-flex items-start gap-1.5 text-[11px] leading-snug text-amber-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {item.unavailable_reason}
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:justify-end">
          <PositionSelect
            value={index + 1}
            total={total}
            onChange={onMoveTo}
            disabled={busy || anyBusy}
            busy={busyAction === "move"}
            label={`Move ${item.label} to position`}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onEdit}
            disabled={busy || anyBusy}
            className="min-h-10"
          >
            <Pencil className="h-3.5 w-3.5" />
            Edit text
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            onClick={onRemove}
            disabled={busy || anyBusy}
            className="min-h-10"
            title="Remove from the landing demo (the source image is not deleted)"
          >
            {renderIcon("remove", Trash2)}
            Remove
          </Button>
        </div>
      </div>
    </Card>
  );
}

function AddImagesModal({ open, data, busyId, onClose, onAddShowcase, onAddBuiltin }) {
  const [tab, setTab] = useState("showcase");
  const showcase = data?.showcase_catalog || [];
  const builtin = data?.builtin_catalog || [];

  useEffect(() => {
    if (open) setTab("showcase");
  }, [open]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add images to the landing demo"
      subtitle="Pick a published public gallery result or re-add a built-in sample."
      className="flex max-h-[calc(100dvh-2rem)] max-w-3xl flex-col"
      bodyClassName="min-h-0 overflow-y-auto p-4 sm:p-5"
    >
      <div className="flex flex-col gap-4">
        <div className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-card/50 p-1">
          {[
            { id: "showcase", label: "From public gallery", count: showcase.length, icon: Images },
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

        {tab === "showcase" ? (
          showcase.length > 0 ? (
            <div className="flex flex-col gap-2">
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Only published public gallery entries appear here. Adding one puts its original and
                final edit on the landing hero demo; removing it from the demo does not affect the
                public gallery.
              </p>
              {showcase.map((entry) => {
                const busy = busyId === entry.id;
                return (
                  <div
                    key={entry.id}
                    className="flex items-center gap-3 rounded-xl border border-border/70 bg-black/25 p-2.5"
                  >
                    <Thumb
                      src={entry.after?.thumb_url || entry.after?.display_url}
                      alt={entry.display_name || "Public gallery result"}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display text-sm font-semibold text-white">
                        {entry.display_name || "Customer result"}
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                        {entry.caption || "No caption"}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={entry.in_demo ? "outline" : "default"}
                      disabled={entry.in_demo || Boolean(busyId)}
                      onClick={() => onAddShowcase(entry)}
                      className="min-h-10 shrink-0"
                    >
                      {busy ? (
                        <InlineProgress active estimateMs={1800} />
                      ) : entry.in_demo ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <Plus className="h-3.5 w-3.5" />
                      )}
                      {entry.in_demo ? "In demo" : busy ? "Adding…" : "Add"}
                    </Button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-border px-4 py-10 text-center">
              <Images className="mx-auto h-6 w-6 text-muted-foreground/50" />
              <p className="mt-2 text-sm text-muted-foreground">
                No published public gallery entries yet.
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted-foreground/70">
                Approve a customer submission or publish an entry in the Public gallery tab, then come
                back here to add it to the landing demo.
              </p>
            </div>
          )
        ) : builtin.length > 0 ? (
          <div className="flex flex-col gap-2">
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              The original built-in sample pairs. Removed samples can be added back at the end of
              the demo order.
            </p>
            {builtin.map((sample) => {
              const busy = busyId === `builtin:${sample.sample_id}`;
              return (
                <div
                  key={sample.sample_id}
                  className="flex items-center gap-3 rounded-xl border border-border/70 bg-black/25 p-2.5"
                >
                  <Thumb src={sample.after} alt={sample.label} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-display text-sm font-semibold text-white">
                      {sample.label}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                      {sample.note}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={sample.in_demo ? "outline" : "default"}
                    disabled={sample.in_demo || Boolean(busyId)}
                    onClick={() => onAddBuiltin(sample)}
                    className="min-h-10 shrink-0"
                  >
                    {busy ? (
                      <InlineProgress active estimateMs={1800} />
                    ) : sample.in_demo ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                    {sample.in_demo ? "In demo" : busy ? "Adding…" : "Add"}
                  </Button>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">
            No built-in samples available.
          </p>
        )}
      </div>
    </Modal>
  );
}

function EditTextModal({ item, onClose, onSave }) {
  const [label, setLabel] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!item) return;
    setLabel(item.label || "");
    setNote(item.note || "");
    setError("");
    setSaving(false);
  }, [item]);

  const submit = async (event) => {
    event.preventDefault();
    if (!item || saving) return;
    if (!label.trim()) {
      setError("Enter a label for this demo image.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSave(item.id, { label: label.trim(), note: note.trim() });
    } catch (err) {
      setError(err.message || "Could not save this text.");
      setSaving(false);
    }
  };

  return (
    <Modal
      open={!!item}
      onClose={saving ? undefined : onClose}
      title="Edit demo caption"
      subtitle={item?.label || ""}
    >
      {item && (
        <form onSubmit={submit} className="space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs text-red-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="flex-1">{error}</span>
            </div>
          )}
          <div>
            <label htmlFor="demo-label" className="mb-1.5 block text-xs font-medium text-muted-foreground">
              Label (shown under the demo image)
            </label>
            <input
              id="demo-label"
              type="text"
              maxLength={80}
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              className={INPUT}
              autoFocus
              required
            />
          </div>
          <div>
            <label htmlFor="demo-note" className="mb-1.5 block text-xs font-medium text-muted-foreground">
              Note <span className="opacity-60">(optional)</span>
            </label>
            <textarea
              id="demo-note"
              rows={3}
              maxLength={300}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              className={cn(INPUT, "resize-y")}
            />
          </div>
          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !label.trim()}>
              {saving ? <InlineProgress active estimateMs={1800} /> : <Pencil className="h-4 w-4" />}
              {saving ? "Saving…" : "Save text"}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function ChoosePipelineShowcaseModal({
  open,
  target,
  catalog,
  busy,
  current,
  onClose,
  onSelect,
}) {
  const [pendingId, setPendingId] = useState("");

  useEffect(() => {
    if (open) setPendingId("");
  }, [open, target]);

  const side = target === "before" || target === "after" ? target : null;
  const isPair = !side;
  const title = isPair
    ? "Choose a public gallery image pair"
    : side === "before"
      ? "Choose an original from public gallery"
      : "Choose an enhanced image from public gallery";
  const subtitle = isPair
    ? "Use the clean original → enhanced pair from a published public gallery entry for the How it works pipeline."
    : side === "before"
      ? "Use the original photo from a published public gallery entry as step 1."
      : "Use the enhanced photo from a published public gallery entry for steps 2 and 3.";
  const currentId = side
    ? current?.[side]?.source === "showcase"
      ? current?.[side]?.showcase_entry_id || ""
      : ""
    : current?.before?.source === "showcase" &&
        current?.after?.source === "showcase" &&
        current?.before?.showcase_entry_id &&
        current.before.showcase_entry_id === current?.after?.showcase_entry_id
      ? current.before.showcase_entry_id
      : "";

  const choose = async (entry) => {
    if (pendingId || busy) return;
    setPendingId(entry.id);
    try {
      await onSelect(
        isPair
          ? { showcase_entry_id: entry.id }
          : { [`${side}_showcase_entry_id`]: entry.id }
      );
      onClose();
    } catch {
      setPendingId("");
    }
  };

  return (
    <Modal
      open={open}
      onClose={pendingId ? undefined : onClose}
      title={title}
      subtitle={subtitle}
      className="flex max-h-[calc(100dvh-2rem)] max-w-3xl flex-col"
      bodyClassName="min-h-0 overflow-y-auto p-4 sm:p-5"
    >
      {catalog.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border px-4 py-10 text-center">
          <Images className="mx-auto h-6 w-6 text-muted-foreground/50" />
          <p className="mt-2 text-sm text-muted-foreground">
            No published public gallery entries yet.
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted-foreground/70">
            Approve or publish an entry in the Public gallery tab, then come back here to choose it for
            the How it works images.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {isPair && (
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Only published public gallery entries appear here. Choosing one uses its original and
              enhanced images directly — no upload needed.
            </p>
          )}
          {catalog.map((entry) => {
            const selected = currentId === entry.id;
            const pending = pendingId === entry.id;
            const name = entry.display_name || entry.label || "Customer result";
            return (
              <div
                key={entry.id}
                className={cn(
                  "flex flex-col gap-3 rounded-xl border p-2.5 sm:flex-row sm:items-center",
                  selected
                    ? "border-orange-500/40 bg-orange-500/[0.04]"
                    : "border-border/70 bg-black/25"
                )}
              >
                <div className="flex min-w-0 shrink-0 items-center gap-2">
                  {isPair ? (
                    <>
                      <Thumb
                        src={entry.before?.thumb_url || entry.before?.display_url}
                        alt={`${name} original`}
                      />
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-orange-400" />
                      <Thumb
                        src={entry.after?.thumb_url || entry.after?.display_url}
                        alt={`${name} enhanced`}
                      />
                    </>
                  ) : (
                    <Thumb
                      src={
                        side === "before"
                          ? entry.before?.thumb_url || entry.before?.display_url
                          : entry.after?.thumb_url || entry.after?.display_url
                      }
                      alt={`${name} ${side === "before" ? "original" : "enhanced"}`}
                    />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display text-sm font-semibold text-white">
                    {name}
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                    {entry.caption || "No caption"}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={selected ? "outline" : "default"}
                  disabled={selected || Boolean(pendingId) || busy}
                  onClick={() => choose(entry)}
                  className="min-h-10 shrink-0"
                >
                  {pending ? (
                    <InlineProgress active estimateMs={1800} />
                  ) : selected ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <Images className="h-3.5 w-3.5" />
                  )}
                  {selected
                    ? "Selected"
                    : pending
                      ? "Saving…"
                      : isPair
                        ? "Use pair"
                        : side === "before"
                          ? "Use original"
                          : "Use enhanced"}
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}

function HowItWorksImagesCard({
  data,
  catalog,
  busy,
  onUpload,
  onSelectShowcase,
  onReset,
}) {
  const [beforeFile, setBeforeFile] = useState(null);
  const [afterFile, setAfterFile] = useState(null);
  const [beforePreview, setBeforePreview] = useState("");
  const [afterPreview, setAfterPreview] = useState("");
  const [error, setError] = useState("");
  const [picker, setPicker] = useState(null);

  useEffect(() => {
    if (!beforeFile) {
      setBeforePreview("");
      return undefined;
    }
    const url = URL.createObjectURL(beforeFile);
    setBeforePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [beforeFile]);

  useEffect(() => {
    if (!afterFile) {
      setAfterPreview("");
      return undefined;
    }
    const url = URL.createObjectURL(afterFile);
    setAfterPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [afterFile]);

  if (!data) return null;
  const hasSelection = Boolean(beforeFile || afterFile);
  const beforeSrc = beforePreview || data.before?.src || "";
  const afterSrc = afterPreview || data.after?.src || "";

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (!hasSelection) {
      setError("Choose an original image, an enhanced image, or both.");
      return;
    }
    setError("");
    try {
      await onUpload({ before: beforeFile, after: afterFile });
      setBeforeFile(null);
      setAfterFile(null);
    } catch (err) {
      setError(err?.message || "Could not save the How it works images.");
    }
  };

  const reset = async () => {
    if (busy) return;
    setError("");
    try {
      await onReset();
      setBeforeFile(null);
      setAfterFile(null);
    } catch (err) {
      setError(err?.message || "Could not reset the How it works images.");
    }
  };

  return (
    <Card className="rounded-2xl">
      <form onSubmit={submit} className="flex flex-col gap-4 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-semibold text-white">
              How it works images
            </h2>
            <p className="mt-1 max-w-2xl text-[11px] leading-relaxed text-muted-foreground">
              Pick a published public gallery pair or upload your own original and enhanced photo for the
              landing page &ldquo;Three taps to 8K&rdquo; pipeline. Step 1 uses the original; steps
              2 and 3 use the enhanced image. Use your own or client photos — not stock images.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {data.custom && (
              <span className="inline-flex items-center gap-1 rounded-full border border-orange-500/35 bg-orange-500/10 px-2 py-0.5 text-[10px] font-medium text-orange-300">
                <CheckCircle2 className="h-3 w-3" />
                Custom images live
              </span>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPicker({ target: "pair" })}
              disabled={busy}
              className="min-h-9"
            >
              <Images className="h-3.5 w-3.5" />
              Choose from public gallery
            </Button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs text-red-300"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="flex-1">{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[
            {
              side: "before",
              label: "Original photo (step 1)",
              inputId: "pipeline-before-input",
              src: beforeSrc,
              custom: data.before?.custom,
              source: data.before?.source,
              showcaseLabel: data.before?.label,
              showcaseUnavailable: data.before?.showcase_unavailable,
              file: beforeFile,
              setFile: setBeforeFile,
            },
            {
              side: "after",
              label: "Enhanced photo (steps 2 & 3)",
              inputId: "pipeline-after-input",
              src: afterSrc,
              custom: data.after?.custom,
              source: data.after?.source,
              showcaseLabel: data.after?.label,
              showcaseUnavailable: data.after?.showcase_unavailable,
              file: afterFile,
              setFile: setAfterFile,
            },
          ].map((slot) => (
            <div
              key={slot.side}
              className="flex min-w-0 flex-col gap-2 rounded-xl border border-border/70 bg-black/30 p-2.5"
            >
              <div className="relative aspect-[16/10] overflow-hidden rounded-lg border border-border/60 bg-black">
                {slot.src ? (
                  <img
                    src={slot.src}
                    alt={slot.label}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-muted-foreground/50">
                    <ImageIcon className="h-5 w-5" />
                  </div>
                )}
                {slot.file && (
                  <span className="absolute left-2 top-2 rounded-full bg-orange-500 px-2 py-0.5 font-display text-[9px] font-bold uppercase tracking-wider text-black">
                    New upload
                  </span>
                )}
                {!slot.file && slot.custom && (
                  <span className="absolute left-2 top-2 rounded-full border border-white/15 bg-black/70 px-2 py-0.5 font-display text-[9px] font-semibold uppercase tracking-wider text-white backdrop-blur">
                    {slot.source === "showcase" ? "Public gallery" : "Custom"}
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={slot.inputId}
                  className="text-[11px] font-medium text-muted-foreground"
                >
                  {slot.label}
                </label>
                <button
                  type="button"
                  onClick={() => setPicker({ target: slot.side })}
                  disabled={busy}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium text-orange-300 transition-colors hover:bg-orange-500/10 hover:text-orange-200 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Images className="h-3 w-3" />
                  From public gallery
                </button>
              </div>
              <input
                id={slot.inputId}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,.heic"
                disabled={busy}
                onChange={(event) => {
                  setError("");
                  slot.setFile(event.target.files?.[0] || null);
                }}
                className="block w-full cursor-pointer rounded-lg border border-border/70 bg-black/40 px-2 py-1.5 text-[11px] text-muted-foreground file:mr-2 file:rounded-md file:border-0 file:bg-orange-500/15 file:px-2 file:py-1 file:font-display file:text-[10px] file:font-semibold file:text-orange-300 hover:border-orange-500/40 disabled:cursor-not-allowed disabled:opacity-60"
              />
              {slot.file && (
                <p className="truncate text-[10px] text-muted-foreground/80">
                  Selected: {slot.file.name}
                </p>
              )}
              {!slot.file && slot.source === "showcase" && slot.showcaseLabel && (
                <p className="truncate text-[10px] text-muted-foreground/80">
                  From public gallery: {slot.showcaseLabel}
                </p>
              )}
              {!slot.file && slot.showcaseUnavailable && (
                <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-2 py-1.5 text-[10px] leading-relaxed text-amber-300">
                  That public gallery entry is no longer published — showing the default sample instead.
                </p>
              )}
            </div>
          ))}
        </div>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={reset}
            disabled={busy || !data.custom}
            className="min-h-10"
          >
            {busy ? (
              <InlineProgress active estimateMs={1800} />
            ) : (
              <RotateCcw className="h-3.5 w-3.5" />
            )}
            Reset to default sample
          </Button>
          <Button
            type="submit"
            size="sm"
            disabled={busy || !hasSelection}
            className="min-h-10"
          >
            {busy ? (
              <InlineProgress active estimateMs={1800} />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            {busy ? "Saving…" : "Save How it works images"}
          </Button>
        </div>
        <p className="text-[10px] leading-relaxed text-muted-foreground/70">
          Public gallery images are applied as soon as you choose them. Uploaded files are optimized to
          1600 px WebP for fast loading; leaving one slot unchanged keeps its current image and
          selecting files in both slots replaces both.
        </p>
      </form>
      <ChoosePipelineShowcaseModal
        open={Boolean(picker)}
        target={picker?.target || "pair"}
        catalog={catalog}
        busy={busy}
        current={data}
        onClose={() => setPicker(null)}
        onSelect={onSelectShowcase}
      />
    </Card>
  );
}

export function LandingDemoAdminPanel() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(null); // { id, action }
  const [addOpen, setAddOpen] = useState(false);
  const [addBusyId, setAddBusyId] = useState(null);
  const [editItem, setEditItem] = useState(null);
  const [pipelineBusy, setPipelineBusy] = useState(false);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await api("/api/admin/landing-demo");
      setData(result);
      setError("");
    } catch (err) {
      setError(err.message || "Could not load the landing demo.");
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
  const counts = data?.counts || { demo: 0, showcase_in_demo: 0, builtin_in_demo: 0 };

  const showToast = (tone, text) => setNotice({ tone, text });

  const reorder = async (fromIndex, toIndex) => {
    if (busy) return;
    if (toIndex < 0 || toIndex >= items.length || toIndex === fromIndex) return;
    const next = [...items];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    setBusy({ id: moved.id, action: "move" });
    try {
      const result = await api("/api/admin/landing-demo/reorder", {
        method: "POST",
        body: { ids: next.map((item) => item.id) },
      });
      setData((prev) => ({ ...(prev || {}), ...result }));
      setError("");
      showToast("success", `Moved "${moved.label}" to position ${toIndex + 1}.`);
    } catch (err) {
      showToast("error", err.message || "Could not save the new demo order.");
    } finally {
      setBusy(null);
    }
  };

  const removeItem = async (item) => {
    if (busy) return;
    setBusy({ id: item.id, action: "remove" });
    try {
      const result = await api(`/api/admin/landing-demo/${item.id}`, { method: "DELETE" });
      setData((prev) => ({ ...(prev || {}), ...result }));
      setError("");
      showToast("success", `Removed "${item.label}" from the landing demo.`);
    } catch (err) {
      showToast("error", err.message || "Could not remove this demo image.");
    } finally {
      setBusy(null);
    }
  };

  const addShowcase = async (entry) => {
    if (addBusyId) return;
    setAddBusyId(entry.id);
    try {
      const result = await api("/api/admin/landing-demo/from-showcase", {
        method: "POST",
        body: { showcase_entry_id: entry.id },
      });
      setData((prev) => ({ ...(prev || {}), ...result }));
      showToast("success", `Added "${entry.label || "public gallery result"}" to the landing demo.`);
    } catch (err) {
      showToast("error", err.message || "Could not add this public gallery entry.");
    } finally {
      setAddBusyId(null);
    }
  };

  const addBuiltin = async (sample) => {
    if (addBusyId) return;
    setAddBusyId(`builtin:${sample.sample_id}`);
    try {
      const result = await api("/api/admin/landing-demo/builtin", {
        method: "POST",
        body: { sample_id: sample.sample_id },
      });
      setData((prev) => ({ ...(prev || {}), ...result }));
      showToast("success", `Added "${sample.label}" back to the landing demo.`);
    } catch (err) {
      showToast("error", err.message || "Could not add this built-in sample.");
    } finally {
      setAddBusyId(null);
    }
  };

  const saveText = async (itemId, payload) => {
    const result = await api(`/api/admin/landing-demo/${itemId}`, {
      method: "POST",
      body: payload,
    });
    setData((prev) => ({ ...(prev || {}), ...result }));
    setEditItem(null);
    showToast("success", "Demo caption updated.");
  };

  const uploadHowItWorks = async ({ before, after }) => {
    if (pipelineBusy) return;
    setPipelineBusy(true);
    try {
      const form = new FormData();
      if (before) form.append("before", before);
      if (after) form.append("after", after);
      const result = await api("/api/admin/landing-pipeline", {
        method: "POST",
        body: form,
      });
      setData((prev) => (prev ? { ...prev, how_it_works: result } : prev));
      showToast("success", "How it works images updated on the landing page.");
    } catch (err) {
      showToast("error", err.message || "Could not save the How it works images.");
      throw err;
    } finally {
      setPipelineBusy(false);
    }
  };

  const resetHowItWorks = async () => {
    if (pipelineBusy) return;
    setPipelineBusy(true);
    try {
      const result = await api("/api/admin/landing-pipeline", { method: "DELETE" });
      setData((prev) => (prev ? { ...prev, how_it_works: result } : prev));
      showToast("success", "How it works images reset to the default sample.");
    } catch (err) {
      showToast("error", err.message || "Could not reset the How it works images.");
      throw err;
    } finally {
      setPipelineBusy(false);
    }
  };

  const selectHowItWorksShowcase = async (payload) => {
    if (pipelineBusy) return;
    setPipelineBusy(true);
    try {
      const result = await api("/api/admin/landing-pipeline", {
        method: "POST",
        body: payload,
      });
      setData((prev) => (prev ? { ...prev, how_it_works: result } : prev));
      const sideKey = payload.before_showcase_entry_id
        ? "before_showcase_entry_id"
        : payload.after_showcase_entry_id
          ? "after_showcase_entry_id"
          : null;
      const entryId = payload.showcase_entry_id || (sideKey ? payload[sideKey] : "");
      const entry = (data?.showcase_catalog || []).find((item) => item.id === entryId);
      const name = entry?.display_name || entry?.label || "public gallery result";
      showToast(
        "success",
        sideKey
          ? `How it works ${sideKey === "before_showcase_entry_id" ? "original" : "enhanced"} image updated from "${name}".`
          : `How it works images now use "${name}" from public gallery.`
      );
    } catch (err) {
      showToast("error", err.message || "Could not use that public gallery image.");
      throw err;
    } finally {
      setPipelineBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeading
        eyebrow="Landing page"
        title="Hero demo images"
        description="Control the landing page visuals: manage the 8 hand-picked images in the hero before/after carousel (set a position number, remove, edit captions, add published public gallery results or built-in samples) and choose public gallery images or upload your own for How it works. The carousel should contain 8 hand-picked images; changes go live immediately."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => load({ silent: true })}
              disabled={loading || refreshing}
            >
              {refreshing ? <InlineProgress active estimateMs={1800} /> : <RefreshCw className="h-3.5 w-3.5" />}
              {refreshing ? "Refreshing…" : "Refresh"}
            </Button>
            <Button type="button" size="sm" onClick={() => setAddOpen(true)} disabled={loading}>
              <Plus className="h-3.5 w-3.5" />
              Add images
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

      {data && (
        <HowItWorksImagesCard
          data={data.how_it_works}
          catalog={data.showcase_catalog || []}
          busy={pipelineBusy}
          onUpload={uploadHowItWorks}
          onSelectShowcase={selectHowItWorksShowcase}
          onReset={resetHowItWorks}
        />
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span>
          <strong className="font-medium text-foreground">{counts.demo}</strong> image
          {counts.demo === 1 ? "" : "s"} in the hero demo
          <span className="text-muted-foreground/70"> · target 8 hand-picked carousel images</span>
        </span>
        <span>{counts.builtin_in_demo} built-in</span>
        <span>{counts.showcase_in_demo} from public gallery</span>
        <span className="inline-flex items-center gap-1">
          <Clock className="h-3 w-3" />
          Live on the landing page as soon as you save
        </span>
      </div>

      {loading && !data ? (
        <LoadingBlock label="Loading landing demo…" />
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border px-4 py-12 text-center">
          <ImageIcon className="h-7 w-7 text-muted-foreground/50" />
          <div>
            <p className="text-sm text-muted-foreground">The landing demo is empty.</p>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted-foreground/70">
              Add a published public gallery result or restore a built-in sample. Until then, the landing
              hero shows a placeholder instead of the demo comparison.
            </p>
          </div>
          <Button type="button" onClick={() => setAddOpen(true)}>
            <Plus className="h-4 w-4" />
            Add images
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {items.map((item, index) => (
            <DemoItemCard
              key={item.id}
              item={item}
              index={index}
              total={items.length}
              busyAction={busy?.id === item.id ? busy.action : ""}
              anyBusy={Boolean(busy) || Boolean(addBusyId)}
              onMoveTo={(position) => reorder(index, position - 1)}
              onEdit={() => setEditItem(item)}
              onRemove={() => removeItem(item)}
            />
          ))}
        </div>
      )}

      <p className="rounded-xl border border-border/60 bg-card/30 px-3.5 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
        <EyeOff className="mr-1 inline h-3.5 w-3.5 align-[-3px] text-orange-400" />
        Public-gallery-backed demo items are hidden automatically if their public gallery entry is unpublished,
        and removed if the public gallery entry is deleted or rejected. Removing a demo item never deletes
        the source public gallery entry or built-in sample file.
      </p>

      <AddImagesModal
        open={addOpen}
        data={data}
        busyId={addBusyId}
        onClose={() => {
          if (!addBusyId) setAddOpen(false);
        }}
        onAddShowcase={addShowcase}
        onAddBuiltin={addBuiltin}
      />

      <EditTextModal
        item={editItem}
        onClose={() => setEditItem(null)}
        onSave={saveText}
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
