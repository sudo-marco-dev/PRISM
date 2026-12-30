import React, { useEffect, useRef, useState } from "react";
import type { TurningPointItem } from "@codm/analytics";
import type { GameMode, ReplayEvent, RoundSegment } from "@codm/replay-parser";
import {
  ChevronLeft,
  ChevronRight,
  Link2,
  MoreHorizontal,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from "lucide-react";
import { MobileSheet } from "./MotionPrimitives";
import { formatClockMs, formatSignedMatchClockMs } from "../lib/telemetry";

const SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2, 4, 8] as const;

export interface TimelineScrubberProps {
  durationMs: number;
  timeMs: number;
  liveStartMs?: number;
  mode?: GameMode;
  showPreMatch?: boolean;
  onTogglePreMatch?: () => void;
  playing: boolean;
  speed: number;
  rounds: RoundSegment[];
  events: ReplayEvent[];
  turningPoints?: TurningPointItem[];
  onTimeChange: (nextMs: number) => void;
  onTogglePlay: () => void;
  onSpeedChange: (speed: number) => void;
  onJumpRoundDelta: (delta: number) => void;
  onJumpKillDelta: (delta: number) => void;
  onShareTimestamp: () => void;
  copiedLink?: boolean;
  mobileOverflowSlot?: React.ReactNode;
}

export const TimelineScrubber: React.FC<TimelineScrubberProps> = ({
  durationMs,
  timeMs,
  liveStartMs = 0,
  mode,
  showPreMatch = false,
  onTogglePreMatch,
  playing,
  speed,
  rounds,
  events,
  turningPoints,
  onTimeChange,
  onTogglePlay,
  onSpeedChange,
  onJumpRoundDelta,
  onJumpKillDelta,
  onShareTimestamp,
  copiedLink = false,
  mobileOverflowSlot,
}) => {
  const trackWrapRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLCanvasElement | null>(null);
  const bgCacheRef = useRef<ImageData | null>(null);
  const draggingRef = useRef(false);
  const [hoverTimeMs, setHoverTimeMs] = useState<number | null>(null);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [trackDims, setTrackDims] = useState<{ w: number; h: number }>({ w: 920, h: 40 });
  const hasPreMatch = liveStartMs > 3500;
  const windowStartMs = !showPreMatch && hasPreMatch ? Math.max(0, liveStartMs - 3000) : 0;
  const isHardpoint = mode === "hardpoint" || (!mode && rounds.some((r) => /^P\d+/i.test(r.label)));
  const unitShort = isHardpoint ? "P" : "R";
  const unitName = isHardpoint ? "hill" : "round";

  // Match scrubber backing canvas to actual displayed width at HiDPI
  useEffect(() => {
    const syncTrackSize = () => {
      const wrap = trackWrapRef.current;
      const w = wrap && wrap.clientWidth > 0 ? Math.floor(wrap.clientWidth) : 920;
      const h = wrap && wrap.clientHeight > 0 ? Math.min(44, Math.max(32, Math.floor(wrap.clientHeight))) : 40;
      setTrackDims((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    syncTrackSize();
    const ro =
      typeof ResizeObserver !== "undefined" && trackWrapRef.current
        ? new ResizeObserver(() => syncTrackSize())
        : null;
    if (ro && trackWrapRef.current) ro.observe(trackWrapRef.current);
    if (typeof window === "undefined") {
      return () => ro?.disconnect();
    }
    window.addEventListener("resize", syncTrackSize);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", syncTrackSize);
    };
  }, []);

  // Effect 1: Render and cache static round blocks & kill density ticks
  useEffect(() => {
    const canvas = trackRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const w = trackDims.w;
    const h = trackDims.h;
    const targetW = Math.max(1, Math.round(w * dpr));
    const targetH = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== targetW) canvas.width = targetW;
    if (canvas.height !== targetH) canvas.height = targetH;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const dur = Math.max(1, durationMs - windowStartMs);
    const toX = (ms: number) => ((ms - windowStartMs) / dur) * w;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#08090a";
    ctx.fillRect(0, 0, w, h);

    const track1H = Math.max(14, Math.floor(h * 0.45));
    const track2Y = track1H + 3;
    const track2H = Math.max(12, h - track2Y - 2);

    // Track 1: Phase / Hill / Round blocks
    for (let i = 0; i < rounds.length; i++) {
      const r = rounds[i];
      if (r.endMs < windowStartMs) continue;
      const x0 = Math.max(0, toX(r.startMs));
      const x1 = toX(r.endMs);
      const rw = Math.max(2, x1 - x0);
      const isWinner0 = r.winnerTeam === 0;
      const isWinner1 = r.winnerTeam === 1;

      ctx.fillStyle = isWinner0
        ? "rgba(212, 255, 59, 0.20)"
        : isWinner1
          ? "rgba(239, 68, 68, 0.20)"
          : i % 2 === 0
            ? "#171a1f"
            : "#13161b";
      ctx.fillRect(x0, 2, Math.max(1, rw - 1), track1H);

      ctx.strokeStyle = "rgba(255,255,255,0.08)";
      ctx.lineWidth = 1;
      ctx.strokeRect(x0, 2, Math.max(1, rw - 1), track1H);

      if (rw >= 24) {
        ctx.fillStyle = "#cbd5e1";
        ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "center";
        ctx.fillText(r.label, x0 + rw / 2, 2 + Math.round(track1H * 0.72));
      }
    }

    // Track 2: Dual-team kill density ticks
    ctx.fillStyle = "#101214";
    ctx.fillRect(0, track2Y, w, track2H);
    const halfH = Math.max(4, Math.floor((track2H - 2) / 2));

    for (const ev of events) {
      if (ev.type !== "kill" || ev.tMs < windowStartMs) continue;
      const kx = Math.round(toX(ev.tMs));
      if (ev.team === 0) {
        ctx.fillStyle = "rgba(212, 255, 59, 0.78)";
        ctx.fillRect(kx, track2Y + 1, 2, halfH);
      } else if (ev.team === 1) {
        ctx.fillStyle = "rgba(239, 68, 68, 0.78)";
        ctx.fillRect(kx, track2Y + halfH + 2, 2, halfH);
      } else {
        ctx.fillStyle = "rgba(250, 204, 21, 0.7)";
        ctx.fillRect(kx, track2Y + Math.floor(track2H / 3), 2, halfH);
      }
    }

    // Track overlay: Gold turning point diamond markers
    if (turningPoints && turningPoints.length > 0) {
      for (const tp of turningPoints) {
        if (tp.tMs < windowStartMs) continue;
        const tx = Math.round(toX(tp.tMs));
        const ty = track1H + 2;
        ctx.save();
        ctx.fillStyle = "#facc15";
        ctx.strokeStyle = "#08090a";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(tx, ty - 3.5);
        ctx.lineTo(tx + 3.5, ty);
        ctx.lineTo(tx, ty + 3.5);
        ctx.lineTo(tx - 3.5, ty);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.restore();

    bgCacheRef.current =
      typeof ctx.getImageData === "function" ? ctx.getImageData(0, 0, canvas.width, canvas.height) : null;
  }, [durationMs, windowStartMs, rounds, events, turningPoints, trackDims]);

  // Effect 2: Fast playhead + hover overlay using cached background ImageData
  useEffect(() => {
    const canvas = trackRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const w = trackDims.w;
    const h = trackDims.h;
    const dur = Math.max(1, durationMs - windowStartMs);
    const toX = (ms: number) => ((ms - windowStartMs) / dur) * w;

    if (bgCacheRef.current && typeof ctx.putImageData === "function") {
      ctx.putImageData(bgCacheRef.current, 0, 0);
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (hoverTimeMs !== null) {
      const hx = toX(hoverTimeMs);
      ctx.strokeStyle = "rgba(255,255,255,0.35)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, 0);
      ctx.lineTo(hx, h);
      ctx.stroke();
    }

    const px = Math.min(w - 1, Math.max(1, toX(timeMs)));
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();
    ctx.restore();
  }, [durationMs, windowStartMs, timeMs, hoverTimeMs, trackDims]);

  const timeFromPointer = (e: React.PointerEvent<HTMLCanvasElement>): number => {
    const c = trackRef.current;
    if (!c) return timeMs;
    const rect = c.getBoundingClientRect();
    const clientX = Number.isFinite(e.clientX) ? e.clientX : rect.left;
    const ratio = rect.width > 0 ? Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) : 0;
    const span = Math.max(1, durationMs - windowStartMs);
    return Math.round(Math.min(durationMs, Math.max(windowStartMs, windowStartMs + ratio * span)));
  };

  const formattedTime =
    hasPreMatch && !showPreMatch ? formatSignedMatchClockMs(timeMs, liveStartMs) : formatClockMs(timeMs);
  const formattedTotal =
    hasPreMatch && !showPreMatch
      ? formatClockMs(Math.max(0, durationMs - liveStartMs))
      : formatClockMs(durationMs);

  const handleSliderKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    const step = e.shiftKey ? 100 : 1000;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      e.stopPropagation();
      onTimeChange(Math.max(windowStartMs, timeMs - step));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      e.stopPropagation();
      onTimeChange(Math.min(durationMs, timeMs + step));
    } else if (e.key === "Home") {
      e.preventDefault();
      e.stopPropagation();
      onTimeChange(windowStartMs);
    } else if (e.key === "End") {
      e.preventDefault();
      e.stopPropagation();
      onTimeChange(durationMs);
    } else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      onTogglePlay();
    }
  };

  return (
    <div className="shrink-0 border-t border-white/10 bg-[#101214] px-2.5 lg:px-3 py-1.5 lg:py-2 space-y-1.5 prism-safe-bottom lg:pb-2 replay-landscape-compact">
      {/* Multi-Track Canvas Scrubber */}
      <div ref={trackWrapRef} className="relative prism-touch-stage h-11 lg:h-10 replay-landscape-scrubber">
        <canvas
          ref={trackRef}
          width={920}
          height={40}
          tabIndex={0}
          role="slider"
          aria-label="Replay timeline scrubber"
          aria-valuemin={windowStartMs}
          aria-valuemax={Math.max(windowStartMs + 1, durationMs)}
          aria-valuenow={Math.min(durationMs, Math.max(windowStartMs, timeMs))}
          aria-valuetext={`${formattedTime} of ${formattedTotal}`}
          data-testid="timeline-scrubber-canvas"
          onKeyDown={handleSliderKeyDown}
          onPointerDown={(e) => {
            draggingRef.current = true;
            e.currentTarget.setPointerCapture?.(e.pointerId);
            onTimeChange(timeFromPointer(e));
          }}
          onPointerMove={(e) => {
            const t = timeFromPointer(e);
            setHoverTimeMs(t);
            if (draggingRef.current) {
              onTimeChange(t);
            }
          }}
          onPointerUp={(e) => {
            if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
              e.currentTarget.releasePointerCapture?.(e.pointerId);
            }
            draggingRef.current = false;
            if (e.pointerType === "touch") {
              setHoverTimeMs(null);
            }
          }}
          onPointerCancel={(e) => {
            if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
              e.currentTarget.releasePointerCapture?.(e.pointerId);
            }
            draggingRef.current = false;
            setHoverTimeMs(null);
          }}
          onPointerLeave={(e) => {
            if (!e.currentTarget.hasPointerCapture?.(e.pointerId) && !draggingRef.current) {
              setHoverTimeMs(null);
            }
          }}
          className="w-full h-full rounded border border-white/10 block cursor-pointer select-none prism-touch-stage focus-visible:outline-2 focus-visible:outline-prism"
        />
        {hoverTimeMs !== null && (
          <div className="pointer-events-none absolute -top-6 right-1 rounded bg-[#08090a]/95 border border-white/10 px-1.5 py-0.5 text-[11px] font-mono tabular-nums text-slate-200">
            {hasPreMatch && !showPreMatch ? formatSignedMatchClockMs(hoverTimeMs, liveStartMs) : formatClockMs(hoverTimeMs)}
          </div>
        )}
      </div>

      {/* Mobile & Tablet/Landscape (<lg) single-row compact transport dock (>=44px targets) */}
      <div className="flex lg:hidden items-center justify-between gap-1.5 text-xs">
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={playing ? "Pause" : "Play"}
            className="inline-flex items-center justify-center gap-1 h-11 min-w-[72px] px-3 rounded-[6px] bg-bone text-canvas font-semibold active:scale-[0.97] transition-[background-color,transform] shrink-0"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{playing ? "Pause" : "Play"}</span>
          </button>
          <button
            type="button"
            onClick={() => onJumpRoundDelta(-1)}
            aria-label={`Previous ${unitName}`}
            className="h-11 min-w-[44px] px-2.5 rounded-[6px] border border-white/10 bg-[#08090a] font-mono text-[11px] text-ink-2 active:text-bone shrink-0"
          >
            « {unitShort}
          </button>
          <button
            type="button"
            onClick={() => onJumpRoundDelta(1)}
            aria-label={`Next ${unitName}`}
            className="h-11 min-w-[44px] px-2.5 rounded-[6px] border border-white/10 bg-[#08090a] font-mono text-[11px] text-ink-2 active:text-bone shrink-0"
          >
            {unitShort} »
          </button>
        </div>

        <span className="font-mono tabular-nums text-[11px] text-bone truncate px-1">
          {formattedTime}
          <span className="text-ink-3">/{formattedTotal}</span>
        </span>

        <button
          type="button"
          onClick={() => setMoreSheetOpen(true)}
          aria-label="More replay controls"
          data-testid="mobile-controls-sheet-btn"
          className="inline-flex items-center justify-center h-11 w-11 rounded-[6px] border border-white/12 bg-raised text-bone shrink-0"
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>
      </div>

      <MobileSheet
        open={moreSheetOpen}
        onClose={() => setMoreSheetOpen(false)}
        title="Replay Controls"
        subtitle={`Speed ${speed}× · ${formattedTime}`}
        testId="mobile-controls-sheet"
      >
        <div className="space-y-4 text-xs">
          <div className="space-y-1.5">
            <div className="text-[11px] font-mono text-ink-3">Playback speed</div>
            <div className="grid grid-cols-4 gap-1.5">
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={speed === s}
                  onClick={() => onSpeedChange(s)}
                  className={`h-11 rounded-[6px] border font-mono tabular-nums text-xs ${
                    speed === s
                      ? "border-prism/60 bg-prism/15 text-prism font-semibold"
                      : "border-white/10 bg-[#08090a] text-ink-2"
                  }`}
                >
                  {s}×
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-mono text-ink-3">Step &amp; jump</div>
            <div className="grid grid-cols-4 gap-1.5">
              <button
                type="button"
                onClick={() => onTimeChange(Math.max(windowStartMs, timeMs - 1000))}
                className="h-11 rounded-[6px] border border-white/10 bg-[#08090a] font-mono text-ink-2"
              >
                -1s
              </button>
              <button
                type="button"
                onClick={() => onTimeChange(Math.min(durationMs, timeMs + 1000))}
                className="h-11 rounded-[6px] border border-white/10 bg-[#08090a] font-mono text-ink-2"
              >
                +1s
              </button>
              <button
                type="button"
                onClick={() => onJumpKillDelta(-1)}
                className="h-11 rounded-[6px] border border-white/10 bg-[#08090a] font-mono text-ink-2"
              >
                ← Kill
              </button>
              <button
                type="button"
                onClick={() => onJumpKillDelta(1)}
                className="h-11 rounded-[6px] border border-white/10 bg-[#08090a] font-mono text-ink-2"
              >
                Kill →
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {hasPreMatch && onTogglePreMatch && (
              <button
                type="button"
                aria-pressed={showPreMatch}
                onClick={onTogglePreMatch}
                className={`flex-1 h-11 rounded-[6px] border text-xs font-medium ${
                  showPreMatch
                    ? "border-amber-500/40 bg-amber-500/15 text-amber-200"
                    : "border-white/10 bg-[#08090a] text-ink-2"
                }`}
              >
                Pre-Match
              </button>
            )}
            <button
              type="button"
              onClick={onShareTimestamp}
              className="flex-1 h-11 inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-white/12 bg-raised text-bone font-medium"
            >
              <Link2 className="w-3.5 h-3.5 text-prism" />
              {copiedLink ? "Link copied" : "Copy clip link"}
            </button>
          </div>

          {mobileOverflowSlot && (
            <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
              {mobileOverflowSlot}
            </div>
          )}
        </div>
      </MobileSheet>

      {/* Desktop (lg+) full transport & speed controls */}
      <div className="hidden lg:flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={playing ? "Pause" : "Play"}
            title="Play / Pause (Space)"
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[6px] bg-bone text-canvas font-semibold hover:bg-white active:scale-[0.98] transition-[background-color,transform]"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {playing ? "Pause" : "Play"}
          </button>

          <button
            type="button"
            onClick={() => onTimeChange(windowStartMs)}
            aria-label="Jump to start"
            title="Start (Home)"
            className="p-1.5 rounded border border-white/10 bg-[#08090a] text-slate-300 hover:text-white"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onTimeChange(Math.max(windowStartMs, timeMs - 1000))}
            aria-label="Step back 1s"
            title="Step Back 1s (←, Shift+← for 0.1s)"
            className="p-1.5 rounded border border-white/10 bg-[#08090a] text-slate-300 hover:text-white"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onTimeChange(Math.min(durationMs, timeMs + 1000))}
            aria-label="Step forward 1s"
            title="Step Forward 1s (→, Shift+→ for 0.1s)"
            className="p-1.5 rounded border border-white/10 bg-[#08090a] text-slate-300 hover:text-white"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onTimeChange(durationMs)}
            aria-label="Jump to end"
            title="End (End)"
            className="p-1.5 rounded border border-white/10 bg-[#08090a] text-slate-300 hover:text-white"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>

          <div className="flex items-center gap-1 ml-1">
            <button
              type="button"
              onClick={() => onJumpRoundDelta(-1)}
              aria-label={`Previous ${unitName}`}
              title={`Previous ${isHardpoint ? "Hill" : "Round"} ([ or P)`}
              className="px-2 py-1 rounded border border-white/10 bg-[#08090a] font-mono text-[11px] text-slate-300 hover:text-white"
            >
              « {unitShort}
            </button>
            <button
              type="button"
              onClick={() => onJumpRoundDelta(1)}
              aria-label={`Next ${unitName}`}
              title={`Next ${isHardpoint ? "Hill" : "Round"} (] or N)`}
              className="px-2 py-1 rounded border border-white/10 bg-[#08090a] font-mono text-[11px] text-slate-300 hover:text-white"
            >
              {unitShort} »
            </button>
            <button
              type="button"
              onClick={() => onJumpKillDelta(-1)}
              title="Previous Kill (,)"
              className="px-1.5 py-1 rounded border border-white/10 bg-[#08090a] font-mono text-[11px] text-slate-300 hover:text-white"
            >
              , Kill
            </button>
            <button
              type="button"
              onClick={() => onJumpKillDelta(1)}
              title="Next Kill (.)"
              className="px-1.5 py-1 rounded border border-white/10 bg-[#08090a] font-mono text-[11px] text-slate-300 hover:text-white"
            >
              Kill .
            </button>
          </div>

          <span className="ml-2 font-mono tabular-nums text-slate-200">
            {formattedTime} <span className="text-slate-400">/ {formattedTotal}</span>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {hasPreMatch && onTogglePreMatch && (
            <button
              type="button"
              aria-pressed={showPreMatch}
              onClick={onTogglePreMatch}
              className={`px-2 py-1 rounded border text-[11px] transition-colors ${
                showPreMatch
                  ? "border-amber-500/40 bg-amber-500/15 text-amber-200"
                  : "border-white/10 bg-[#08090a] text-slate-300 hover:text-white"
              }`}
              title="Toggle pre-match countdown"
            >
              Pre-Match
            </button>
          )}
          <button
            type="button"
            onClick={onShareTimestamp}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-white/10 bg-[#08090a] text-slate-300 hover:text-white"
            title="Copy deep-link at current timestamp"
          >
            <Link2 className="w-3.5 h-3.5 text-prism" />
            {copiedLink ? "Copied link" : "Share"}
          </button>

          <div className="flex items-center gap-0.5 rounded border border-white/10 bg-[#08090a] p-0.5">
            {SPEEDS.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={speed === s}
                onClick={() => onSpeedChange(s)}
                className={`px-1.5 py-0.5 rounded text-[11px] font-mono tabular-nums transition-colors ${
                  speed === s
                    ? "bg-prism/15 text-prism font-semibold"
                    : "text-ink-2 hover:text-bone"
                }`}
              >
                {s}×
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
