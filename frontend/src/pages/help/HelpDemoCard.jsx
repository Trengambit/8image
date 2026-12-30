import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ChevronDown,
  Clock,
  ExternalLink,
  Film,
  Image as ImageIcon,
  ListChecks,
  Monitor,
  Play,
  Smartphone,
  Sparkles,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DEMO_PLATFORM_LABEL,
  formatClock,
  formatMegabytes,
} from "./helpMedia";

function PlatformBadge({ platform }) {
  const Icon = platform === "phone" ? Smartphone : Monitor;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-500/35 bg-orange-500/10 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-orange-300">
      <Icon className="h-3 w-3" aria-hidden="true" />
      {DEMO_PLATFORM_LABEL[platform] || platform}
    </span>
  );
}

/**
 * One real-UI demo clip: poster + play button, native controls after the first
 * play, an optional GIF fallback, synced live captions, steps and transcript.
 * Never autoplays, never has audio, and loads video bytes only when asked
 * (`preload="none"`).
 */
export default function HelpDemoCard({ demo, manifest }) {
  const entry = manifest?.demos?.[demo.id] || null;
  const captions = useMemo(
    () => (Array.isArray(entry?.captions) ? entry.captions : []),
    [entry]
  );
  const duration = entry?.durationSec
    ? formatClock(entry.durationSec)
    : demo.duration;
  const sizeLabel = entry?.webmBytes ? formatMegabytes(entry.webmBytes) : "";
  const gifSizeLabel = entry?.gifBytes ? formatMegabytes(entry.gifBytes) : "";
  const width = entry?.width || (demo.platform === "phone" ? 390 : 1280);
  const height = entry?.height || (demo.platform === "phone" ? 844 : 800);

  const videoRef = useRef(null);
  const [mode, setMode] = useState("video");
  const [started, setStarted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [caption, setCaption] = useState("");
  const [mediaError, setMediaError] = useState("");
  const [gifError, setGifError] = useState("");

  const syncCaption = useCallback(() => {
    const video = videoRef.current;
    if (!video || captions.length === 0) return;
    const t = Number(video.currentTime) || 0;
    const current = captions.find((line) => t >= line.start && t < line.end);
    setCaption(current?.text || "");
  }, [captions]);

  useEffect(() => {
    if (mode !== "video") {
      const video = videoRef.current;
      if (video && !video.paused) video.pause();
      setPlaying(false);
      setCaption("");
    }
  }, [mode]);

  // Pause background playback when the card leaves the viewport so only one
  // demo is ever decoding/animating at a time.
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return undefined;
    const el = videoRef.current;
    if (!el) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const obs of entries) {
          if (!obs.isIntersecting && !el.paused) {
            el.pause();
          }
        }
      },
      { threshold: 0.05 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const handlePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    setMediaError("");
    setStarted(true);
    const attempt = video.play();
    if (attempt && typeof attempt.catch === "function") {
      attempt.catch(() => {
        setPlaying(false);
        setMediaError(
          "This clip could not start. Check your connection, or read the steps and transcript below."
        );
      });
    }
  };

  const selectMode = (next) => {
    setMode(next);
    if (next === "video" && !started) setStarted(false);
  };

  const aspect = `${width} / ${height}`;
  const isPortrait = height > width;

  return (
    <article
      id={`demo-${demo.id}`}
      data-platform={demo.platform}
      data-demo-id={demo.id}
      aria-labelledby={`demo-title-${demo.id}`}
      className="help-demo scroll-mt-12 overflow-hidden rounded-2xl border border-white/[0.09] bg-[#0b0b0d] shadow-[0_20px_60px_-35px_rgba(0,0,0,0.9)] lg:scroll-mt-3"
    >
      <div className="flex flex-col gap-0 sm:flex-row sm:items-stretch">
        <div
          className={cn(
            "relative flex shrink-0 items-center justify-center bg-black",
            isPortrait
              ? "mx-auto w-full max-w-[310px] sm:mx-0 sm:w-[34%] sm:max-w-[250px]"
              : "w-full sm:w-[56%]"
          )}
        >
          <div
            className="relative flex w-full items-center justify-center overflow-hidden bg-[#050506]"
            style={{ aspectRatio: isPortrait ? "390 / 700" : aspect }}
          >
            {mode === "video" ? (
              <>
                <video
                  ref={videoRef}
                  className="h-full w-full object-contain"
                  poster={demo.poster}
                  preload="none"
                  muted
                  loop
                  playsInline
                  controls={started}
                  width={width}
                  height={height}
                  aria-label={`${demo.title} — ${DEMO_PLATFORM_LABEL[demo.platform]} demo, ${duration}, no audio. Transcript below.`}
                  onPlay={() => {
                    setPlaying(true);
                    setMediaError("");
                  }}
                  onPause={() => setPlaying(false)}
                  onEnded={() => {
                    setPlaying(false);
                    setCaption("");
                  }}
                  onTimeUpdate={syncCaption}
                  onSeeked={syncCaption}
                  onError={() => {
                    setMediaError(
                      "This clip is not available right now. Read the steps and transcript below instead."
                    );
                  }}
                >
                  <source src={demo.webm} type="video/webm" />
                </video>
                {!started && !mediaError && (
                  <button
                    type="button"
                    onClick={handlePlay}
                    aria-label={`Play demo: ${demo.title} (${duration}, no audio)`}
                    className="help-play group absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-gradient-to-t from-black/75 via-black/10 to-black/30 p-4 text-center transition-colors hover:bg-black/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-400"
                  >
                    <span className="flex h-16 w-16 items-center justify-center rounded-full bg-orange-500 text-black shadow-[0_10px_40px_rgba(249,115,22,0.45)] transition-transform duration-200 group-hover:scale-105 group-focus-visible:scale-105">
                      <Play className="ml-1 h-7 w-7" fill="currentColor" aria-hidden="true" />
                    </span>
                    <span className="rounded-full border border-white/15 bg-black/70 px-3 py-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-white backdrop-blur">
                      Play {duration} demo
                    </span>
                    <span className="text-[11px] text-white/70">
                      No audio · captions and transcript below
                    </span>
                  </button>
                )}
                {!started && (
                  <span className="pointer-events-none absolute left-3 top-3 z-20 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/70 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-white backdrop-blur">
                    <Film className="h-3 w-3 text-orange-400" aria-hidden="true" />
                    {duration}
                  </span>
                )}
                {playing && caption && (
                  <div
                    aria-live="polite"
                    className="pointer-events-none absolute inset-x-2 bottom-12 z-20 flex justify-center sm:bottom-14"
                  >
                    <p className="max-w-[92%] rounded-lg border border-white/10 bg-black/80 px-3 py-1.5 text-center text-[11px] font-medium leading-snug text-white shadow-xl backdrop-blur sm:text-xs">
                      {caption}
                    </p>
                  </div>
                )}
                {mediaError && (
                  <div
                    role="status"
                    className="absolute inset-x-4 bottom-4 z-20 flex items-start gap-2 rounded-xl border border-amber-500/40 bg-black/85 px-3 py-2.5 text-[11px] leading-relaxed text-amber-100"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span>{mediaError}</span>
                  </div>
                )}
              </>
            ) : (
              <div className="relative flex h-full w-full items-center justify-center bg-black">
                {gifError ? (
                  <p className="px-5 text-center text-xs leading-relaxed text-muted-foreground">
                    The GIF fallback isn't available. Switch back to Video or read the
                    transcript below.
                  </p>
                ) : (
                  <img
                    src={demo.gif}
                    alt={`Animated GIF demo: ${demo.title} (${DEMO_PLATFORM_LABEL[demo.platform]}, ${duration})`}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-contain"
                    onError={() => setGifError(true)}
                  />
                )}
                {!gifError && (
                  <span className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/75 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-white backdrop-blur">
                    <ImageIcon className="h-3 w-3 text-orange-400" aria-hidden="true" />
                    GIF · loops{gifSizeLabel ? ` · ${gifSizeLabel}` : ""}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col p-3.5 sm:p-4 lg:p-5">
          <div className="flex flex-wrap items-center gap-2">
            <PlatformBadge platform={demo.platform} />
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-black/40 px-2.5 py-1 font-display text-[10px] font-medium tabular-nums text-muted-foreground">
              <Clock className="h-3 w-3 text-orange-400/80" aria-hidden="true" />
              {duration}
            </span>
            {sizeLabel && (
              <span className="hidden text-[10px] text-muted-foreground/70 sm:inline">
                WebM · {sizeLabel}
              </span>
            )}
            <div
              role="group"
              aria-label={`Demo format for ${demo.title}`}
              className="ml-auto inline-flex items-center rounded-full border border-border/80 bg-black/50 p-0.5"
            >
              <button
                type="button"
                aria-pressed={mode === "video"}
                onClick={() => selectMode("video")}
                className={cn(
                  "inline-flex min-h-8 items-center gap-1 rounded-full px-2.5 font-display text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60",
                  mode === "video"
                    ? "bg-orange-500 text-black"
                    : "text-muted-foreground hover:text-white"
                )}
              >
                <Film className="h-3 w-3" aria-hidden="true" />
                Video
              </button>
              <button
                type="button"
                aria-pressed={mode === "gif"}
                onClick={() => selectMode("gif")}
                className={cn(
                  "inline-flex min-h-8 items-center gap-1 rounded-full px-2.5 font-display text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60",
                  mode === "gif"
                    ? "bg-orange-500 text-black"
                    : "text-muted-foreground hover:text-white"
                )}
              >
                <ImageIcon className="h-3 w-3" aria-hidden="true" />
                GIF
              </button>
            </div>
          </div>

          <h3
            id={`demo-title-${demo.id}`}
            className="mt-3 font-display text-lg font-bold tracking-tight text-white sm:text-xl"
          >
            {demo.title}
          </h3>
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
            {demo.summary}
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground/80">
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="h-3 w-3 text-orange-400" aria-hidden="true" />
              Recorded on the real UI
            </span>
            <span className="text-muted-foreground/40" aria-hidden="true">
              ·
            </span>
            <span>No audio — captions on playback, full text below</span>
            {mode === "gif" && !gifError && (
              <>
                <span className="text-muted-foreground/40" aria-hidden="true">
                  ·
                </span>
                <a
                  href={demo.gif}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-orange-300 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
                >
                  Open GIF in a new tab
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </>
            )}
          </div>

          <details className="help-demo-details group mt-4 rounded-xl border border-border/70 bg-black/35">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 text-left font-display text-xs font-semibold text-foreground transition-colors hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 [&::-webkit-details-marker]:hidden">
              <span className="inline-flex items-center gap-2">
                <ListChecks className="h-4 w-4 text-orange-400" aria-hidden="true" />
                Steps &amp; transcript
              </span>
              <ChevronDown
                className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="border-t border-border/60 px-3 pb-4 pt-3">
              <p className="font-display text-[10px] font-semibold uppercase tracking-[0.16em] text-orange-400">
                Steps
              </p>
              <ol className="mt-2 space-y-2">
                {demo.steps.map((step, index) => (
                  <li key={index} className="flex gap-2.5 text-[12.5px] leading-relaxed text-foreground/90">
                    <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-orange-500/40 bg-orange-500/10 font-display text-[10px] font-semibold tabular-nums text-orange-300">
                      {index + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-4 font-display text-[10px] font-semibold uppercase tracking-[0.16em] text-orange-400">
                Transcript
              </p>
              <ul className="mt-2 space-y-1.5">
                {demo.transcript.map((line, index) => (
                  <li key={index} className="flex gap-2.5 text-[12px] leading-relaxed text-muted-foreground">
                    <span className="w-8 shrink-0 font-display text-[11px] tabular-nums text-orange-300/90">
                      {line.at}
                    </span>
                    <span>{line.text}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-[10px] leading-relaxed text-muted-foreground/70">
                Recorded length {duration}. The clip is muted and has no audio track;
                timestamps are approximate. Captions appear on the video while it
                plays, and this page is the complete text alternative.
              </p>
            </div>
          </details>
        </div>
      </div>
    </article>
  );
}
