import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Crop,
  Download,
  Eye,
  EyeOff,
  Flag,
  Images,
  Loader2,
  Maximize2,
  Pencil,
  RefreshCw,
  RotateCcw,
  Stamp,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { PageHeading } from "@/components/Shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Modal } from "@/components/Modal";
import { ImageEditor } from "@/components/ImageEditor";
import {
  BeforeAfterSlider,
  BeforeAfterViewer,
  beforeAfterItemFromEntry,
} from "@/components/BeforeAfterViewer";
import { api, formatDateTime } from "@/lib/api";
import { normalizeWatermarkConfig } from "@/lib/watermark";
import { FULL_CROP } from "@/lib/editor";
import { loadImageFromBlob } from "@/lib/media";
import { cn } from "@/lib/utils";
import { PositionSelect } from "@/components/PositionSelect";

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

const REPORT_REASON_LABELS = {
  copyright: "Copyright",
  privacy: "Privacy",
  other: "Other",
};

function reportReasonLabel(reason) {
  return REPORT_REASON_LABELS[reason] || reason || "Report";
}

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
function withVersion(url, version) {
  if (!url) return "";
  if (!version) return url;
  return `${url}${url.includes("?") ? "&" : "?"}v=${version}`;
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
  index = 0,
  total = 1,
  afterSrc,
  onView,
  onApprove,
  onReject,
  onPublish,
  onFeature,
  onEditImage,
  imageEditLoading = false,
  onEdit,
  onResolveReport,
  onMoveTo,
  onRestoreClean,
  onDownloadMarketing,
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
  const marketingAvailable = !!entry.marketing?.available;
  const reportCount = Number(entry.report_count || 0);
  const unresolvedReports = Number(entry.unresolved_report_count || 0);
  const reports = Array.isArray(entry.reports) ? entry.reports : [];
  const featureDisabled = !isPublished && !entry.featured;
  const featureTitle = featureDisabled
    ? "Publish this entry before featuring it in the public showcase."
    : entry.featured
    ? "Remove this entry from the featured group at the top of the showcase."
    : "Feature this entry so it appears first in the public showcase and landing showcase grid.";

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
            {entry.is_admin_generated && marketingAvailable && (
              <Pill className="border-sky-500/30 bg-sky-500/10 text-sky-300">
                <Stamp className="h-3 w-3" />
                Marketing copy
              </Pill>
            )}
            {reportCount > 0 && (
              <Pill
                title={`${reportCount} report${reportCount === 1 ? "" : "s"}, ${unresolvedReports} unresolved`}
                className={
                  unresolvedReports > 0
                    ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
                    : "border-border bg-black/40 text-muted-foreground"
                }
              >
                <Flag className="h-3 w-3" />
                Reported ({reportCount})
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

          {reports.length > 0 && (
            <div className="rounded-xl border border-rose-500/25 bg-rose-500/[0.04] p-2.5">
              <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-rose-300">
                <Flag className="h-3 w-3" />
                Reports ({reportCount})
                {unresolvedReports > 0 && (
                  <span className="text-rose-200/80">· {unresolvedReports} open</span>
                )}
              </p>
              <ul className="mt-1.5 space-y-1.5">
                {reports.map((report) => (
                  <li
                    key={report.id}
                    className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-border/50 bg-black/30 px-2 py-1.5 text-[11px]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-foreground">
                        {reportReasonLabel(report.reason)}
                        <span
                          className={cn(
                            "ml-1.5 font-normal",
                            report.resolved ? "text-emerald-300/80" : "text-rose-300/90"
                          )}
                        >
                          {report.resolved ? "Resolved" : "Open"}
                        </span>
                      </p>
                      {report.details && (
                        <p className="mt-0.5 break-words text-muted-foreground">
                          {report.details}
                        </p>
                      )}
                      <p className="mt-0.5 text-[10px] text-muted-foreground/70">
                        {formatDateTime(report.created_at)}
                        {report.ip ? ` · ${report.ip}` : ""}
                      </p>
                    </div>
                    {!report.resolved && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onResolveReport(entry, report)}
                        disabled={busy}
                        title="Mark this report as resolved"
                        className="min-h-9 shrink-0"
                      >
                        {busyAction === `report-${report.id}` ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Check className="h-3 w-3" />
                        )}
                        Resolve
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              {reportCount > reports.length && (
                <p className="mt-1.5 text-[10px] text-muted-foreground/70">
                  Showing the latest {reports.length} of {reportCount} reports.
                </p>
              )}
            </div>
          )}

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
                onClick={() => onEditImage(entry)}
                disabled={busy || imageEditLoading}
                data-testid="showcase-image-editor"
                title="Make a cropped/watermarked marketing copy — the public showcase stays clean original → generated"
              >
                {imageEditLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Crop className="h-3.5 w-3.5" />
                )}
                Marketing copy
              </Button>
            )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onEdit(entry)}
                  disabled={busy}
                  title="Edit the public display name and caption"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </Button>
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
                    onClick={() => onEditImage(entry)}
                    disabled={busy || imageEditLoading}
                    data-testid="showcase-image-editor"
                    title="Make a cropped/watermarked marketing copy — the public showcase stays clean original → generated"
                  >
                    {imageEditLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Crop className="h-3.5 w-3.5" />
                    )}
                    Marketing copy
                  </Button>
                )}
                {entry.is_admin_generated && marketingAvailable && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onDownloadMarketing(entry)}
                    disabled={busy}
                    title="Download the cropped/watermarked marketing copy"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download copy
                  </Button>
                )}
                {entry.after?.is_modified && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onRestoreClean(entry)}
                    disabled={busy}
                    title="Restore the clean generated image as the public showcase image"
                  >
                    {busyAction === "restore" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="h-3.5 w-3.5" />
                    )}
                    Restore clean
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onEdit(entry)}
                  disabled={busy}
                  title="Edit the public display name and caption"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </Button>
                <div className="ml-auto flex items-center gap-1">
                  <PositionSelect
                    value={index + 1}
                    total={total}
                    onChange={onMoveTo}
                    disabled={busy}
                    busy={busyAction === "move"}
                    label={`Move ${displayName || entry.label || "entry"} to position`}
                  />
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
  const [imageEditTarget, setImageEditTarget] = useState(null);
  const [imageEditLoadingId, setImageEditLoadingId] = useState(null);
  const [imageEditSaving, setImageEditSaving] = useState(false);
  const [imageEditError, setImageEditError] = useState("");
  const [metaEditor, setMetaEditor] = useState(null); // { entryId, displayName, caption }
  const [metaSaving, setMetaSaving] = useState(false);
  const [metaError, setMetaError] = useState("");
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
        data?.entry?.featured
          ? "Featured — now shown first in the public showcase and landing grid."
          : "Removed from the featured group."
      );
      await load({ silent: true });
    } catch (err) {
      showNotice("error", err.message || "Could not update the featured status.");
    } finally {
      setBusy(null);
    }
  };

  const reorderEntryTo = async (entry, targetPosition) => {
    if (busy) return;
    const current = sortByOrder(entries);
    const matchesScope = (item) =>
      filter === "all" ? item.status !== "pending" : item.status === filter;
    const visible = current.filter(matchesScope);
    const from = visible.findIndex((item) => item.id === entry.id);
    if (from < 0) return;
    const to = Math.max(0, Math.min(visible.length - 1, Number(targetPosition) - 1));
    if (to === from) return;
    const nextVisible = [...visible];
    const [moved] = nextVisible.splice(from, 1);
    nextVisible.splice(to, 0, moved);
    let visibleIndex = 0;
    const next = current.map((item) =>
      matchesScope(item) ? nextVisible[visibleIndex++] : item
    );
    setBusy({ id: entry.id, action: "move" });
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
      showNotice("success", `Moved "${entry.display_name || entry.label || "entry"}" to position ${to + 1}.`);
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

  const openImageEditor = async (entry) => {
    if (busy || imageEditLoadingId) return;
    setImageEditLoadingId(entry.id);
    setImageEditError("");
    try {
      const cleanUrl = entry.after?.clean_url || "";
      if (!cleanUrl) throw new Error("The clean generated image is unavailable.");
      const response = await fetch(cleanUrl, {
        credentials: "same-origin",
        headers: { Accept: "image/*" },
      });
      if (!response.ok) throw new Error("Could not load the clean generated image.");
      const blob = await response.blob();
      const image = await loadImageFromBlob(blob);
      const wm = entry.watermark_config
        ? normalizeWatermarkConfig(entry.watermark_config)
        : null;
      setImageEditTarget({
        entry,
        image,
        sourceWidth: image.naturalWidth,
        sourceHeight: image.naturalHeight,
        value: {
          rotation: 0,
          crop: wm?.crop || { ...FULL_CROP },
          presetId: "original",
          outW: image.naturalWidth,
          outH: image.naturalHeight,
          label: "Full image",
          watermark: wm,
        },
        promoConfig: wm,
      });
    } catch (err) {
      showNotice("error", err.message || "Could not load this image for editing.");
    } finally {
      setImageEditLoadingId(null);
    }
  };

  const saveImageEditor = async (nextEdit) => {
    if (!imageEditTarget?.entry || imageEditSaving) return;
    const entry = imageEditTarget.entry;
    setImageEditSaving(true);
    setImageEditError("");
    try {
      const baseCfg = entry.watermark_config
        ? normalizeWatermarkConfig(entry.watermark_config)
        : normalizeWatermarkConfig({ enabled: false });
      const nextWatermark = nextEdit?.watermark;
      const merged = normalizeWatermarkConfig({
        ...baseCfg,
        ...(nextWatermark || {}),
        enabled: nextWatermark ? !!nextWatermark.enabled : !!baseCfg.enabled,
        crop: nextEdit?.crop || baseCfg.crop || null,
      });
      const data = await api(`/api/admin/showcase/${entry.id}/marketing`, {
        method: "POST",
        body: {
          config: {
            ...merged,
            enabled: !!merged.enabled,
          },
        },
      });
      if (!data?.entry) throw new Error("The server did not return the updated entry.");
      const updated = data.entry;
      setEntries((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setMediaVersions((prev) => ({ ...prev, [updated.id]: Date.now() }));
      setImageEditTarget(null);
      showNotice(
        "success",
        updated.marketing?.available
          ? "Marketing copy saved — the public showcase stays clean original → generated."
          : "Marketing copy cleared — the public showcase stays clean original → generated."
      );
      load({ silent: true });
    } catch (err) {
      setImageEditError(err.message || "Could not save the marketing copy.");
    } finally {
      setImageEditSaving(false);
    }
  };

  const restoreCleanImage = async (entry) => {
    if (busy) return;
    setBusy({ id: entry.id, action: "restore" });
    setNotice(null);
    try {
      const data = await api(`/api/admin/showcase/${entry.id}/restore-clean`, {
        method: "POST",
      });
      if (data?.entry) applyEntry(data.entry);
      setMediaVersions((prev) => ({ ...prev, [entry.id]: Date.now() }));
      await load({ silent: true });
      showNotice("success", "Showcase restored to the clean generated image.");
    } catch (err) {
      showNotice("error", err.message || "Could not restore the clean generated image.");
    } finally {
      setBusy(null);
    }
  };

  const downloadMarketingCopy = (entry) => {
    const url = entry.marketing?.download_url;
    if (!url) return;
    const link = document.createElement("a");
    link.href = url;
    link.rel = "noopener";
    link.download = "";
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const openMetaEditor = (entry) => {
    if (busy) return;
    setMetaError("");
    setMetaEditor({
      entryId: entry.id,
      displayName: entry.display_name || "",
      caption: entry.caption || "",
    });
  };

  const saveMetaEditor = async (event) => {
    event?.preventDefault?.();
    if (!metaEditor || metaSaving) return;
    setMetaSaving(true);
    setMetaError("");
    try {
      const data = await api(`/api/admin/showcase/${metaEditor.entryId}/meta`, {
        method: "POST",
        body: {
          display_name: metaEditor.displayName,
          caption: metaEditor.caption,
        },
      });
      if (data?.entry) applyEntry(data.entry);
      else await load({ silent: true });
      setMetaEditor(null);
      showNotice("success", "Showcase details updated.");
    } catch (err) {
      setMetaError(err.message || "Could not update the showcase details.");
    } finally {
      setMetaSaving(false);
    }
  };

  const resolveReport = async (entry, report) => {
    if (busy) return;
    setBusy({ id: entry.id, action: `report-${report.id}` });
    setNotice(null);
    try {
      const data = await api(`/api/admin/showcase/reports/${report.id}/resolve`, {
        method: "POST",
        body: { resolved: true },
      });
      if (data?.entry) applyEntry(data.entry);
      else await load({ silent: true });
      showNotice("success", "Report marked resolved.");
    } catch (err) {
      showNotice("error", err.message || "Could not resolve this report.");
    } finally {
      setBusy(null);
    }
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

  const metaEntryRow = metaEditor
    ? entries.find((entry) => entry.id === metaEditor.entryId) || null
    : null;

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
    const listIndex = pending
      ? 0
      : managedList.findIndex((item) => item.id === entry.id);
    return (
      <EntryCard
        key={entry.id}
        entry={entry}
        pending={pending}
        busy={!!busy}
        busyAction={busy?.id === entry.id ? busy.action : ""}
        index={Math.max(0, listIndex)}
        total={pending ? 1 : managedList.length}
        afterSrc={withVersion(
          entry.after?.display_url || entry.after?.thumb_url || "",
          mediaVersions[entry.id]
        )}
        onView={openViewer}
        onApprove={approveEntry}
        onReject={(target) => openConfirm("reject", target)}
        onPublish={(target) => togglePublished(target, target.status !== "published")}
        onFeature={toggleFeatured}
        onEditImage={openImageEditor}
        imageEditLoading={imageEditLoadingId === entry.id}
        onEdit={openMetaEditor}
        onResolveReport={resolveReport}
        onMoveTo={(position) => reorderEntryTo(entry, position)}
        onRestoreClean={restoreCleanImage}
        onDownloadMarketing={downloadMarketingCopy}
        onDelete={(target) => openConfirm("delete", target)}
      />
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeading
        eyebrow="Showcase"
        title="Showcase moderation"
        description="Approve customer submissions, curate the public gallery order and featured slot, edit public names and captions, and review reports. The showcase always displays the clean original → generated pair; optional crop/watermark marketing copies are kept separate and never replace the showcase images."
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
                    ? "Live on the public showcase in display order. Feature entries to move them to the front of the showcase and landing grid (multiple entries can be featured)."
                    : filter === "unpublished"
                    ? "Hidden from the public showcase. Publish to re-list; republishing does not award showcase credit again."
                    : "Published and unpublished entries in public showcase order. Set a position number to move an entry within the current view; unpublished entries keep their place for later."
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

      {/* Separate marketing-copy editor (never changes the public showcase) */}
      {imageEditTarget && (
        <ImageEditor
          open={!!imageEditTarget}
          image={imageEditTarget.image}
          value={imageEditTarget.value}
          sourceWidth={imageEditTarget.sourceWidth}
          sourceHeight={imageEditTarget.sourceHeight}
          cropOnly
          isAdmin
          promoConfig={imageEditTarget.promoConfig}
          title="Marketing copy — crop & watermark"
          subtitle="Creates a separate cropped/watermarked marketing copy for admin-generated images. The public showcase always stays clean original → generated."
          applyLabel="Save marketing copy"
          onApply={saveImageEditor}
          onCancel={() => {
            if (imageEditSaving) return;
            setImageEditTarget(null);
            setImageEditError("");
          }}
          applying={imageEditSaving}
          errorMessage={imageEditError}
        />
      )}

      {/* Edit public display name / caption */}
      <Modal
        open={!!metaEditor}
        onClose={metaSaving ? undefined : () => setMetaEditor(null)}
        title="Edit showcase details"
        subtitle={
          metaEntryRow
            ? `Public card for ${metaEntryRow.display_name || metaEntryRow.label || "Customer result"} · #${String(metaEntryRow.id).slice(0, 8)}`
            : "Changes appear on the public showcase immediately."
        }
      >
        {metaEditor && (
          <form onSubmit={saveMetaEditor} className="space-y-4">
            {metaError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs text-red-300"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="flex-1">{metaError}</span>
              </div>
            )}
            <label className="block">
              <span className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                <span>Display name</span>
                <span className="text-[10px] tabular-nums text-muted-foreground/70">
                  {metaEditor.displayName.length}/60
                </span>
              </span>
              <input
                type="text"
                value={metaEditor.displayName}
                maxLength={60}
                disabled={metaSaving}
                onChange={(event) =>
                  setMetaEditor((prev) =>
                    prev
                      ? { ...prev, displayName: event.target.value.slice(0, 60) }
                      : prev
                  )
                }
                placeholder="e.g. Alex R."
                className="mt-1.5 h-11 w-full rounded-xl border border-border bg-black/50 px-3 text-sm text-white placeholder:text-muted-foreground/50 focus:border-orange-500/60 focus:outline-none focus:ring-2 focus:ring-orange-500/30 disabled:opacity-60"
              />
            </label>
            <label className="block">
              <span className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                <span>Short caption</span>
                <span className="text-[10px] tabular-nums text-muted-foreground/70">
                  {metaEditor.caption.length}/240
                </span>
              </span>
              <textarea
                value={metaEditor.caption}
                rows={4}
                maxLength={240}
                disabled={metaSaving}
                onChange={(event) =>
                  setMetaEditor((prev) =>
                    prev ? { ...prev, caption: event.target.value.slice(0, 240) } : prev
                  )
                }
                placeholder="Tell viewers what this photo is or what changed."
                className="mt-1.5 w-full resize-y rounded-xl border border-border bg-black/50 px-3 py-2 text-sm text-white placeholder:text-muted-foreground/50 focus:border-orange-500/60 focus:outline-none focus:ring-2 focus:ring-orange-500/30 disabled:opacity-60"
              />
            </label>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Leave either field blank to remove it from the public card. The updated values
              are shown on the showcase immediately.
            </p>
            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:items-center sm:justify-end">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setMetaEditor(null)}
                disabled={metaSaving}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={metaSaving}>
                {metaSaving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Pencil className="h-4 w-4" />
                )}
                {metaSaving ? "Saving…" : "Save details"}
              </Button>
            </div>
          </form>
        )}
      </Modal>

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
