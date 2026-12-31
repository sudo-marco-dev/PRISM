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
      className="w-[min(360px,calc(100vw-1.5rem))] rounded-xl border border-cyan-400/35 bg-[#0c0f14]/95 backdrop-blur-md shadow-2xl p-3 space-y-2.5 text-xs"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-cyan-300">
            <Crosshair className="w-3.5 h-3.5" />
            <span>1v1 Duel Forensics · {fmtClock(duel.tMs)}</span>
          </div>
          <div className="mt-0.5 text-sm font-bold text-white truncate">
            <span className={killerIsUs ? "text-prism-soft" : "text-rose-300"}>
              {duel.killerIgn}
            </span>{" "}
            <span className="text-slate-500 font-normal">elim</span>{" "}
            <span className={victimIsUs ? "text-prism-soft" : "text-rose-300"}>
              {duel.victimIgn}
            </span>
          </div>
          <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-1.5 mt-0.5">
            <span>{duel.weaponName}</span>
            {duel.distanceM !== null && <span>· {duel.distanceM}m</span>}
            {duel.elevationDeltaM !== null && Math.abs(duel.elevationDeltaM) >= 1.2 && (
              <span className={duel.elevationDeltaM > 0 ? "text-sky-300" : "text-amber-300"}>
                · {duel.elevationDeltaM > 0 ? "+" : ""}
                {duel.elevationDeltaM}m {duel.elevationDeltaM > 0 ? "↑" : "↓"}
              </span>
            )}
            {duel.headshot && (
              <span className="px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 font-bold text-[10px]">
                HS
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close duel forensics"
          className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Head-to-Head Comparison Grid */}
      <div className="grid grid-cols-[1fr_auto_1fr] gap-1.5 rounded-lg bg-slate-950/80 border border-white/10 p-2 font-mono text-[11px]">
        <div className="text-left font-bold truncate text-emerald-300">{duel.killerIgn}</div>
        <div className="text-center text-[10px] text-slate-500 uppercase">Stat</div>
        <div className="text-right font-bold truncate text-rose-300">{duel.victimIgn}</div>

        <div className="text-left text-slate-100">
          {duel.killerPreAimErrorDeg !== null ? `${duel.killerPreAimErrorDeg}°` : "—"}
        </div>
        <div className="text-center text-[10px] text-slate-400 font-sans">Pre-Aim Err</div>
        <div className="text-right text-slate-100">
          {duel.victimPreAimErrorDeg !== null ? `${duel.victimPreAimErrorDeg}°` : "—"}
        </div>

        <div className="text-left text-slate-200 capitalize">{duel.killerStance}</div>
        <div className="text-center text-[10px] text-slate-400 font-sans">Stance</div>
        <div className="text-right text-slate-200 capitalize">{duel.victimStance}</div>

        <div className="text-left text-slate-200">
          {duel.killerHpBefore !== null ? `${duel.killerHpBefore} HP` : "—"}
        </div>
        <div className="text-center text-[10px] text-slate-400 font-sans">HP Before</div>
        <div className="text-right text-slate-200">
          {duel.victimHpBefore !== null ? `${duel.victimHpBefore} HP` : "—"}
        </div>

        <div className="text-left text-slate-300">
          {duel.killerPingMs !== null ? `${duel.killerPingMs}ms` : "—"}
        </div>
        <div className="text-center text-[10px] text-slate-400 font-sans">Ping</div>
        <div className="text-right text-slate-300">
          {duel.victimPingMs !== null ? `${duel.victimPingMs}ms` : "—"}
        </div>
      </div>

      {/* Tactical Tags: First Shot, Trade, Crossfire */}
      <div className="flex flex-wrap gap-1.5 text-[10px]">
        {duel.firstShotAdvantageMs !== null && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/30 text-cyan-200 font-mono">
            <Zap className="w-3 h-3" />
            1st Shot: {duel.firstShotAdvantageMs >= 0 ? "+" : ""}
            {duel.firstShotAdvantageMs}ms
          </span>
        )}
        {duel.traded ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 font-mono">
            <ShieldCheck className="w-3 h-3" />
            Traded in {(duel.traded.tradedInMs / 1000).toFixed(1)}s ({duel.traded.traderIgn})
          </span>
        ) : (
          <span className="px-2 py-0.5 rounded bg-slate-800/80 border border-white/10 text-slate-400">
            Untraded
          </span>
        )}
        {duel.crossfire && (
          <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 font-mono">
            {duel.crossfire.angleDeg}° CF w/ {duel.crossfire.partnerIgn}
          </span>
        )}
      </div>

      {/* Action Buttons */}
      <div className="grid grid-cols-2 gap-2 pt-0.5">
        <button
          type="button"
          onClick={onRewind3s}
          className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold text-[11px] transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5 text-cyan-300" />
          Rewind 3s
        </button>
        <button
          type="button"
          onClick={onToggleLoop}
          className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg font-semibold text-[11px] border transition-colors ${
            looping
              ? "bg-cyan-500 text-slate-950 border-cyan-300"
              : "bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border-cyan-400/40"
          }`}
        >
          <Repeat className="w-3.5 h-3.5" />
          {looping ? "Stop Loop" : "Loop 3s Duel"}
        </button>
      </div>
    </div>
  );
};
