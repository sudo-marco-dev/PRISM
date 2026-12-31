import React from "react";
import type { DuelForensicsReport } from "@codm/analytics";
import type { TeamId } from "@codm/replay-parser";
import { Crosshair, Repeat, RotateCcw, ShieldCheck, X, Zap } from "lucide-react";

export interface DuelRewindCardProps {
  duel: DuelForensicsReport;
  usTeam: TeamId;
  looping: boolean;
  onToggleLoop: () => void;
  onRewind3s: () => void;
  onClose: () => void;
}

function fmtClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export const DuelRewindCard: React.FC<DuelRewindCardProps> = ({
  duel,
  usTeam,
  looping,
  onToggleLoop,
  onRewind3s,
  onClose,
}) => {
  const killerIsUs = duel.killerTeam === usTeam;
  const victimIsUs = duel.victimTeam === usTeam;

  return (
    <div
      data-testid="duel-rewind-card"
      className="prism-ticks w-[min(360px,calc(100vw-1.5rem))] rounded-lg border border-white/[0.14] bg-surface/95 backdrop-blur-md shadow-2xl p-3 space-y-2.5 text-xs"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-prism">
            <Crosshair className="w-3.5 h-3.5" />
            <span>1v1 Duel Forensics · {fmtClock(duel.tMs)}</span>
          </div>
          <div className="mt-0.5 text-sm font-semibold text-bone truncate">
            <span className={killerIsUs ? "text-prism" : "text-rose-400"}>
              {duel.killerIgn}
            </span>{" "}
            <span className="text-ink-3 font-normal">elim</span>{" "}
            <span className={victimIsUs ? "text-prism" : "text-rose-400"}>
              {duel.victimIgn}
            </span>
          </div>
          <div className="text-[11px] text-ink-3 font-mono tabular-nums flex flex-wrap items-center gap-1.5 mt-0.5">
            <span className="font-sans">{duel.weaponName}</span>
            {duel.distanceM !== null && <span>· {duel.distanceM}m</span>}
            {duel.elevationDeltaM !== null && Math.abs(duel.elevationDeltaM) >= 1.2 && (
              <span className={duel.elevationDeltaM > 0 ? "text-prism-soft" : "text-amber-300"}>
                · {duel.elevationDeltaM > 0 ? "+" : ""}
                {duel.elevationDeltaM}m {duel.elevationDeltaM > 0 ? "↑" : "↓"}
              </span>
            )}
            {duel.headshot && (
              <span className="px-1 py-0.2 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 font-semibold text-[10px]">
                HS
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close duel forensics"
          className="p-1 rounded-[5px] text-ink-3 hover:text-bone hover:bg-white/[0.06]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Head-to-Head Comparison Grid */}
      <div className="grid grid-cols-[1fr_auto_1fr] gap-1.5 rounded-[6px] bg-canvas border border-white/[0.08] p-2 font-mono tabular-nums text-[11px]">
        <div className={`text-left font-semibold truncate ${killerIsUs ? "text-prism" : "text-rose-400"}`}>
          {duel.killerIgn}
        </div>
        <div className="text-center text-[10px] text-ink-3 uppercase">Stat</div>
        <div className={`text-right font-semibold truncate ${victimIsUs ? "text-prism" : "text-rose-400"}`}>
          {duel.victimIgn}
        </div>

        <div className="text-left text-bone">
          {duel.killerPreAimErrorDeg !== null ? `${duel.killerPreAimErrorDeg}°` : "—"}
        </div>
        <div className="text-center text-[10px] text-ink-3 font-sans">Pre-Aim Err</div>
        <div className="text-right text-bone">
          {duel.victimPreAimErrorDeg !== null ? `${duel.victimPreAimErrorDeg}°` : "—"}
        </div>

        <div className="text-left text-ink-2 capitalize">{duel.killerStance}</div>
        <div className="text-center text-[10px] text-ink-3 font-sans">Stance</div>
        <div className="text-right text-ink-2 capitalize">{duel.victimStance}</div>

        <div className="text-left text-ink-2">
          {duel.killerHpBefore !== null ? `${duel.killerHpBefore} HP` : "—"}
        </div>
        <div className="text-center text-[10px] text-ink-3 font-sans">HP Before</div>
        <div className="text-right text-ink-2">
          {duel.victimHpBefore !== null ? `${duel.victimHpBefore} HP` : "—"}
        </div>

        <div className="text-left text-ink-2">
          {duel.killerPingMs !== null ? `${duel.killerPingMs}ms` : "—"}
        </div>
        <div className="text-center text-[10px] text-ink-3 font-sans">Ping</div>
        <div className="text-right text-ink-2">
          {duel.victimPingMs !== null ? `${duel.victimPingMs}ms` : "—"}
        </div>
      </div>

      {/* Tactical Tags: First Shot, Trade, Crossfire */}
      <div className="flex flex-wrap gap-1.5 text-[10px]">
        {duel.firstShotAdvantageMs !== null && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-prism/12 border border-prism/30 text-prism-hi font-mono tabular-nums">
            <Zap className="w-3 h-3 text-prism" />
            1st Shot: {duel.firstShotAdvantageMs >= 0 ? "+" : ""}
            {duel.firstShotAdvantageMs}ms
          </span>
        )}
        {duel.traded ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-prism/12 border border-prism/30 text-prism-hi font-mono">
            <ShieldCheck className="w-3 h-3 text-prism" />
            Traded in {(duel.traded.tradedInMs / 1000).toFixed(1)}s ({duel.traded.traderIgn})
          </span>
        ) : (
          <span className="px-2 py-0.5 rounded bg-canvas border border-white/[0.08] text-ink-3">
            Untraded
          </span>
        )}
        {duel.crossfire && (
          <span className="px-2 py-0.5 rounded bg-raised border border-white/[0.12] text-bone font-mono">
            {duel.crossfire.angleDeg}° CF w/ {duel.crossfire.partnerIgn}
          </span>
        )}
      </div>

      {/* Action Buttons */}
      <div className="grid grid-cols-2 gap-2 pt-0.5">
        <button
          type="button"
          onClick={onRewind3s}
          className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-[6px] bg-canvas hover:bg-raised border border-white/[0.10] text-bone font-medium text-[11px] transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5 text-ink-2" />
          Rewind 3s
        </button>
        <button
          type="button"
          onClick={onToggleLoop}
          className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-[6px] font-semibold text-[11px] border transition-colors ${
            looping
              ? "bg-prism text-prism-ink border-prism"
              : "bg-prism/12 hover:bg-prism/20 text-prism-hi border-prism/35"
          }`}
        >
          <Repeat className="w-3.5 h-3.5" />
          {looping ? "Stop Loop" : "Loop 3s Duel"}
        </button>
      </div>
    </div>
  );
};
