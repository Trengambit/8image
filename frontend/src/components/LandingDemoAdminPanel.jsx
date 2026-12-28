import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  EyeOff,
  Image as ImageIcon,
  Images,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { PageHeading } from "@/components/Shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Modal } from "@/components/Modal";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const INPUT =
  "w-full rounded-xl border border-border bg-black/50 px-3 py-2 text-sm text-white placeholder:text-muted-foreground/60 outline-none transition-colors focus:border-orange-500/60 focus:ring-2 focus:ring-orange-500/20";

function LoadingBlock({ label = "Loading…" }) {
  return (
    <div className="flex items-center justify-center gap-2 rounded-2xl border border-border bg-card/50 px-4 py-14 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin text-orange-500" />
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
      {isShowcase ? "Showcase" : "Built-in"}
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
                Showcase: {item.showcase_status}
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
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onMoveUp}
              disabled={busy || anyBusy || index === 0}
              aria-label={`Move ${item.label} up`}
              title={index === 0 ? "Already first" : "Move up"}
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
              aria-label={`Move ${item.label} down`}
              title={index === total - 1 ? "Already last" : "Move down"}
              className="min-h-10 min-w-10"
            >
              {renderIcon("down", ArrowDown)}
            </Button>
          </div>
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
      subtitle="Pick a published showcase result or re-add a built-in sample."
      className="flex max-h-[calc(100dvh-2rem)] max-w-3xl flex-col"
      bodyClassName="min-h-0 overflow-y-auto p-4 sm:p-5"
    >
      <div className="flex flex-col gap-4">
        <div className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-card/50 p-1">
          {[
            { id: "showcase", label: "From showcase", count: showcase.length, icon: Images },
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
                Only published showcase entries appear here. Adding one puts its before/after pair
                on the landing hero demo; removing it from the demo does not affect the showcase.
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
                      alt={entry.display_name || "Showcase result"}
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
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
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
                No published showcase entries yet.
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted-foreground/70">
                Approve a customer submission or publish an entry in the Showcase tab, then come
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
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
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
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Pencil className="h-4 w-4" />}
              {saving ? "Saving…" : "Save text"}
            </Button>
          </div>
        </form>
      )}
    </Modal>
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

  const reorder = async (fromIndex, direction) => {
    if (busy) return;
    const toIndex = fromIndex + direction;
    if (toIndex < 0 || toIndex >= items.length) return;
    const next = [...items];
    [next[fromIndex], next[toIndex]] = [next[toIndex], next[fromIndex]];
    const moved = next[toIndex];
    setBusy({ id: moved.id, action: direction < 0 ? "up" : "down" });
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
      showToast("success", `Added "${entry.label || "showcase result"}" to the landing demo.`);
    } catch (err) {
      showToast("error", err.message || "Could not add this showcase entry.");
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

  return (
    <div className="flex flex-col gap-4">
      <PageHeading
        eyebrow="Landing page"
        title="Hero demo images"
        description="Control the before/after demo on the landing page: reorder, remove, edit captions, add published showcase results, or restore built-in samples. Changes go live immediately."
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

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span>
          <strong className="font-medium text-foreground">{counts.demo}</strong> image
          {counts.demo === 1 ? "" : "s"} in the hero demo
        </span>
        <span>{counts.builtin_in_demo} built-in</span>
        <span>{counts.showcase_in_demo} from showcase</span>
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
              Add a published showcase result or restore a built-in sample. Until then, the landing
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
              onMoveUp={() => reorder(index, -1)}
              onMoveDown={() => reorder(index, 1)}
              onEdit={() => setEditItem(item)}
              onRemove={() => removeItem(item)}
            />
          ))}
        </div>
      )}

      <p className="rounded-xl border border-border/60 bg-card/30 px-3.5 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
        <EyeOff className="mr-1 inline h-3.5 w-3.5 align-[-3px] text-orange-400" />
        Showcase-backed demo items are hidden automatically if their showcase entry is unpublished,
        and removed if the showcase entry is deleted or rejected. Removing a demo item never deletes
        the source showcase entry or built-in sample file.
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
