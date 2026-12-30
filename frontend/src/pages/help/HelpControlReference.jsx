import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Monitor,
  Search,
  Smartphone,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

const DEVICE_FILTERS = [
  { id: "all", label: "All devices" },
  { id: "desktop", label: "Desktop" },
  { id: "phone", label: "Phone" },
];

function DeviceTag({ device }) {
  const Icon = device === "phone" ? Smartphone : Monitor;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wider",
        device === "phone"
          ? "border-orange-500/30 bg-orange-500/[0.08] text-orange-300/90"
          : "border-border/80 bg-black/40 text-muted-foreground"
      )}
    >
      <Icon className="h-2.5 w-2.5" aria-hidden="true" />
      {device === "phone" ? "Phone" : "Desktop"}
    </span>
  );
}

function normalise(value) {
  return String(value || "").toLowerCase();
}

/**
 * Searchable, device-filterable reference of every button and control in the
 * app, editor, History, public gallery and account pages.
 *
 * Groups are collapsible `<details>` (closed by default) so the chapter stays
 * short; searching or filtering opens every matching group automatically.
 * Every row is also in the downloadable written guide.
 */
export default function HelpControlReference({ groups }) {
  const [query, setQuery] = useState("");
  const [device, setDevice] = useState("all");
  const [openIds, setOpenIds] = useState(() => new Set());

  const totalRows = useMemo(
    () => groups.reduce((sum, group) => sum + group.rows.length, 0),
    [groups]
  );

  const searching = query.trim().length > 0 || device !== "all";

  const filtered = useMemo(() => {
    const tokens = normalise(query).split(/\s+/).filter(Boolean);
    const out = [];
    for (const group of groups) {
      const rows = group.rows.filter((row) => {
        if (device !== "all" && !row.tags.includes(device)) return false;
        if (tokens.length === 0) return true;
        const haystack = normalise(
          `${group.title} ${group.intro} ${row.control} ${row.where} ${row.what} ${row.tags.join(" ")}`
        );
        return tokens.every((token) => haystack.includes(token));
      });
      if (rows.length > 0) out.push({ ...group, rows });
    }
    return out;
  }, [groups, query, device]);

  const shownRows = useMemo(
    () => filtered.reduce((sum, group) => sum + group.rows.length, 0),
    [filtered]
  );

  const allOpen = openIds.size >= groups.length;

  const toggleGroup = (id, open) => {
    if (searching) return;
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const setAll = (open) => {
    if (searching) return;
    setOpenIds(open ? new Set(groups.map((group) => group.id)) : new Set());
  };

  const clear = () => {
    setQuery("");
    setDevice("all");
  };

  return (
    <div className="help-reference">
      <div className="rounded-2xl border border-border/80 bg-black/40 p-3 sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <label htmlFor="help-control-search" className="sr-only">
            Search the control reference
          </label>
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              id="help-control-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
          placeholder="Search controls — e.g. Finalize, outline, tilt, press one more time, original…"
              autoComplete="off"
              className="h-11 w-full rounded-xl border border-border bg-[#0a0a0b] pl-9 pr-10 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-orange-500/60 focus:ring-2 focus:ring-orange-500/20"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear control search"
                className="absolute right-1.5 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
          <div
            role="group"
            aria-label="Filter controls by device"
            className="inline-flex w-fit shrink-0 items-center rounded-full border border-border/80 bg-[#0a0a0b] p-1"
          >
            {DEVICE_FILTERS.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={device === option.id}
                onClick={() => setDevice(option.id)}
                className={cn(
                  "inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 font-display text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60",
                  device === option.id
                    ? "bg-orange-500 text-black"
                    : "text-muted-foreground hover:text-white"
                )}
              >
                {option.id === "desktop" && <Monitor className="h-3 w-3" aria-hidden="true" />}
                {option.id === "phone" && <Smartphone className="h-3 w-3" aria-hidden="true" />}
                {option.label}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <p className="text-[11px] leading-relaxed text-muted-foreground" role="status" aria-live="polite">
            {searching ? (
              <>
                Showing <strong className="font-semibold text-foreground">{shownRows}</strong> of{" "}
                {totalRows} controls — matching groups are expanded.
              </>
            ) : (
              <>
                <strong className="font-semibold text-foreground">{totalRows} controls</strong> in{" "}
                {groups.length} groups. Expand a group, or search by name.
              </>
            )}
          </p>
          {!searching && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAll(true)}
                disabled={allOpen}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border/70 bg-black/30 px-2.5 font-display text-[10px] font-semibold text-muted-foreground transition-colors hover:border-orange-500/40 hover:text-orange-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronsUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                Expand all
              </button>
              <button
                type="button"
                onClick={() => setAll(false)}
                disabled={openIds.size === 0}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border/70 bg-black/30 px-2.5 font-display text-[10px] font-semibold text-muted-foreground transition-colors hover:border-orange-500/40 hover:text-orange-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronsDownUp className="h-3.5 w-3.5" aria-hidden="true" />
                Collapse all
              </button>
            </div>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="mt-4 rounded-2xl border border-dashed border-border bg-card/30 px-5 py-9 text-center">
          <p className="font-display text-base font-semibold text-white">
            No controls match “{query.trim()}”
          </p>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground">
            Try a shorter word like “Finalize”, “outline”, “logo”, “tilt”, “toast” or “download” — or ask
            us through the{" "}
            <a
              href="/contact"
              className="font-medium text-orange-300 underline underline-offset-4 hover:text-orange-200"
            >
              contact form
            </a>
            .
          </p>
          <button
            type="button"
            onClick={clear}
            className="mt-4 inline-flex min-h-11 items-center gap-1.5 rounded-full border border-orange-500/40 bg-orange-500/10 px-4 font-display text-xs font-semibold text-orange-300 transition-colors hover:bg-orange-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
          >
            Clear search and filters
          </button>
        </div>
      ) : (
        <div className="mt-4 space-y-2">
          {filtered.map((group, groupIndex) => {
            const isOpen = searching || openIds.has(group.id);
            return (
              <details
                key={group.id}
                id={`controls-${group.id}`}
                open={isOpen}
                onToggle={(event) => toggleGroup(group.id, event.currentTarget.open)}
                className="help-ref-group group scroll-mt-12 overflow-hidden rounded-xl border border-border/70 bg-black/25 lg:scroll-mt-3"
              >
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-white/[0.025] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500/60 [&::-webkit-details-marker]:hidden">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-orange-500/30 bg-orange-500/[0.08] font-display text-[9px] font-bold tabular-nums text-orange-300">
                    {String(groupIndex + 1).padStart(2, "0")}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-display text-[13px] font-bold text-white sm:text-sm">
                        {group.title}
                      </span>
                      <span className="rounded-full border border-border/70 bg-black/40 px-1.5 py-0.5 font-display text-[9px] font-semibold tabular-nums text-muted-foreground">
                        {group.rows.length} control{group.rows.length === 1 ? "" : "s"}
                      </span>
                    </span>
                    <span className="mt-0.5 hidden truncate text-[11px] text-muted-foreground sm:block">
                      {group.intro}
                    </span>
                  </span>
                  <ChevronDown
                    className="h-4 w-4 shrink-0 text-orange-400/80 transition-transform duration-200 group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <div className="border-t border-border/60 px-3 pb-2 pt-1 sm:px-4 sm:pb-3">
                  <dl className="divide-y divide-border/50">
                    {group.rows.map((row, index) => (
                      <div
                        key={`${group.id}-${row.control}-${index}`}
                        className="grid grid-cols-1 gap-x-5 gap-y-1 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.55fr)]"
                      >
                        <dt className="min-w-0">
                          <span className="font-display text-[12.5px] font-semibold leading-snug text-foreground">
                            {row.control}
                          </span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] leading-snug text-muted-foreground">
                            <span>{row.where}</span>
                            {row.tags.includes("desktop") && <DeviceTag device="desktop" />}
                            {row.tags.includes("phone") && <DeviceTag device="phone" />}
                          </span>
                        </dt>
                        <dd className="min-w-0 text-[12px] leading-relaxed text-muted-foreground">
                          {row.what}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              </details>
            );
          })}
        </div>
      )}
    </div>
  );
}
