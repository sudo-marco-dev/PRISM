import React from "react";
import type { TurningPointItem, TurningPointKind } from "@codm/analytics";
import type { TeamId } from "@codm/replay-parser";
import {
  Crosshair,
  Film,
  Flame,
  RefreshCw,
  Shield,
  Sparkles,
  Square,
  Trophy,
  Zap,
} from "lucide-react";
import { formatClockMs, formatSignedMatchClockMs } from "../lib/telemetry";

export interface TurningPointsStripProps {
  items: TurningPointItem[];
  timeMs: number;
  liveStartMs?: number;
  showPreMatch?: boolean;
  usTeam: TeamId;
  reelActive: boolean;
  reelIndex: number;
  onToggleReel: () => void;
  onSelectPoint: (point: TurningPointItem, index: number) => void;
  onExportPoint?: (point: TurningPointItem) => void;
}

function kindIcon(kind: TurningPointKind): React.ReactNode {
  switch (kind) {
    case "multi_kill":
      return <Flame className="w-3 h-3 text-amber-400 shrink-0" aria-hidden="true" />;
    case "clutch":
      return <Trophy className="w-3 h-3 text-prism shrink-0" aria-hidden="true" />;
    case "hill_break":
      return <Crosshair className="w-3 h-3 text-sky-400 shrink-0" aria-hidden="true" />;
    case "spawn_flip":
      return <RefreshCw className="w-3 h-3 text-violet-400 shrink-0" aria-hidden="true" />;
    case "operator_swing":
      return <Zap className="w-3 h-3 text-yellow-300 shrink-0" aria-hidden="true" />;
    case "clutch_defuse":
    case "zone_swing":
      return <Shield className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />;
    case "opening_blood":
    default:
      return <Crosshair className="w-3 h-3 text-rose-400 shrink-0" aria-hidden="true" />;
  }
}

export const TurningPointsStrip: React.FC<TurningPointsStripProps> = ({
  items,
  timeMs,
  liveStartMs = 0,
  showPreMatch = false,
  usTeam,
  reelActive,
  reelIndex,
  onToggleReel,
  onSelectPoint,
  onExportPoint,
}) => {
  if (items.length === 0) return null;
  const hasPreMatch = liveStartMs > 3500;
  const fmtTime = (ms: number) =>
    hasPreMatch && !showPreMatch ? formatSignedMatchClockMs(ms, liveStartMs) : formatClockMs(ms);

  return (
    <div
      data-testid="turning-points-strip"
      className="flex items-center gap-1.5 border-t border-white/[0.06] bg-[#0b0d10] px-2 sm:px-3 py-1.5 text-[11px] overflow-hidden"
    >
      <button
        type="button"
        data-testid="highlight-reel-toggle"
        onClick={onToggleReel}
        className={`shrink-0 inline-flex items-center gap-1.5 rounded-[5px] border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
          reelActive
            ? "border-prism/70 bg-prism/20 text-prism-hi"
            : "border-white/12 bg-[#14171d] text-slate-200 hover:border-prism/45 hover:text-white"
        }`}
        title={reelActive ? "Stop Highlight Reel playback" : "Auto-play all detected turning points sequentially"}
      >
        {reelActive ? (
          <Square className="w-3 h-3 fill-current shrink-0" aria-hidden="true" />
        ) : (
          <Sparkles className="w-3 h-3 text-prism shrink-0" aria-hidden="true" />
        )}
        <span>
          {reelActive ? `Reel ${Math.min(items.length, reelIndex + 1)}/${items.length}` : `Highlights (${items.length})`}
        </span>
      </button>

      <div
        role="list"
        aria-label="Detected match turning points"
        className="flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0 flex-1 py-0.5"
      >
        {items.map((pt, idx) => {
          const isCurrent =
            (reelActive && reelIndex === idx) ||
            (timeMs >= pt.clipStartMs && timeMs <= pt.clipEndMs);
          const isUs = pt.team !== null && pt.team === usTeam;
          const isOpp = pt.team !== null && pt.team !== usTeam;
          return (
            <div
              key={pt.id}
              role="listitem"
              className={`shrink-0 inline-flex items-center rounded-[5px] border transition-colors ${
                isCurrent
                  ? "border-prism/60 bg-prism/15 text-slate-100"
                  : "border-white/[0.08] bg-[#13161b] text-slate-300 hover:border-white/20 hover:text-white"
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectPoint(pt, idx)}
                title={`${pt.title} — ${pt.subtitle}`}
                className="inline-flex items-center gap-1.5 pl-2 pr-1.5 py-1 text-left whitespace-nowrap"
              >
                <span
                  aria-hidden="true"
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    isUs ? "bg-prism" : isOpp ? "bg-rose-400" : "bg-amber-300"
                  }`}
                />
                {kindIcon(pt.kind)}
                <span className="font-medium max-w-[140px] truncate">{pt.title}</span>
                <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                  {fmtTime(pt.tMs)}
                </span>
              </button>
              {onExportPoint && (
                <button
                  type="button"
                  onClick={() => onExportPoint(pt)}
                  aria-label={`Export video clip for ${pt.title}`}
                  title={`Export tactical video clip (${Math.round((pt.clipEndMs - pt.clipStartMs) / 1000)}s)`}
                  className="inline-flex items-center justify-center px-1.5 py-1 border-l border-white/[0.08] text-slate-400 hover:text-prism transition-colors"
                >
                  <Film className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
