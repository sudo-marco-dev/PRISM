import React, { useMemo } from "react";
import type {
  AggregatedDuoSynergyPair,
  CrossfireAnalysis,
  DuoSynergyPair,
} from "@codm/analytics";
import type { TeamId } from "@codm/replay-parser";
import { AlertTriangle, Crosshair, Users } from "lucide-react";

type GenericDuoRow = DuoSynergyPair | AggregatedDuoSynergyPair;

export interface DuoSynergyMatrixProps {
  duos: GenericDuoRow[];
  title?: string;
  subtitle?: string;
  /** Optional single-match CrossfireAnalysis to also show clickable Crossfire & Stacked feeds */
  matchAnalysis?: CrossfireAnalysis;
  focusTeam?: TeamId;
  onSeekMs?: (tMs: number) => void;
}

function fmtClock(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

function cellTone(score: number): string {
  if (score >= 70) return "bg-emerald-500/20 border-emerald-400/40 text-emerald-200";
  if (score >= 48) return "bg-cyan-500/15 border-cyan-400/30 text-cyan-200";
  return "bg-amber-500/15 border-amber-400/30 text-amber-200";
}

export const DuoSynergyMatrix: React.FC<DuoSynergyMatrixProps> = ({
  duos,
  title = "Duo Synergy & Crossfire Matrix",
  subtitle = "Trade rate, 50°–140° crossfire kills, and stacked-angle discipline between teammate pairs.",
  matchAnalysis,
  focusTeam = 0,
  onSeekMs,
}) => {
  const { players, pairLookup } = useMemo(() => {
    const pMap = new Map<string, string>();
    const lookup = new Map<string, GenericDuoRow>();
    for (const d of duos) {
      pMap.set(d.playerAId, d.playerAIgn);
      pMap.set(d.playerBId, d.playerBIgn);
      lookup.set(`${d.playerAId}::${d.playerBId}`, d);
      lookup.set(`${d.playerBId}::${d.playerAId}`, d);
    }
    // Keep top 8 most-active players so the matrix stays clean and scannable
    const counts = new Map<string, number>();
    for (const d of duos) {
      const w = "matchesTogether" in d ? d.matchesTogether : 1;
      counts.set(d.playerAId, (counts.get(d.playerAId) ?? 0) + w);
      counts.set(d.playerBId, (counts.get(d.playerBId) ?? 0) + w);
    }
    const ordered = Array.from(pMap.entries())
      .sort((a, b) => (counts.get(b[0]) ?? 0) - (counts.get(a[0]) ?? 0))
      .slice(0, 8)
      .map(([id, ign]) => ({ id, ign }));
    return { players: ordered, pairLookup: lookup };
  }, [duos]);

  const topDuos = useMemo(() => duos.slice(0, 4), [duos]);
  const teamCrossfires = useMemo(
    () =>
      matchAnalysis
        ? matchAnalysis.crossfires.filter((c) => c.team === focusTeam)
        : [],
    [matchAnalysis, focusTeam],
  );
  const teamStacks = useMemo(
    () =>
      matchAnalysis
        ? matchAnalysis.stackedWarnings.filter((w) => w.team === focusTeam)
        : [],
    [matchAnalysis, focusTeam],
  );

  if (duos.length === 0) {
    return (
      <div className="p-4 rounded-xl bg-slate-900/50 border border-white/10 text-xs text-slate-400">
        No teammate duo synergy data available for this selection yet.
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="duo-synergy-matrix">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-100 flex items-center gap-1.5">
            <Users className="w-4 h-4 text-emerald-400" />
            {title}
          </h3>
          <p className="text-[11px] text-slate-400">{subtitle}</p>
        </div>
        {matchAnalysis && (
          <div className="flex items-center gap-2 text-[11px] font-mono">
            <span className="px-2 py-1 rounded-md bg-emerald-500/15 border border-emerald-400/30 text-emerald-300">
              {matchAnalysis.teamSummary[focusTeam].crossfireKills} Crossfires (
              {matchAnalysis.teamSummary[focusTeam].crossfireRatePct}%)
            </span>
            <span className="px-2 py-1 rounded-md bg-amber-500/15 border border-amber-400/30 text-amber-300">
              {matchAnalysis.teamSummary[focusTeam].stackedWarnings} Stacked
            </span>
          </div>
        )}
      </div>

      {/* Top Duos Ranked Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {topDuos.map((d) => (
          <div
            key={d.pairKey}
            className="p-3 rounded-xl bg-slate-900/70 border border-white/10 flex flex-col justify-between gap-2"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-100 truncate">
                {d.playerAIgn} + {d.playerBIgn}
              </div>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${cellTone(d.synergyScore)}`}
              >
                {d.synergyScore}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1 text-[10px] text-slate-400 font-mono">
              <div>
                <div className="text-slate-200 font-semibold">{Math.round(d.tradeRatePct)}%</div>
                <div>Trade</div>
              </div>
              <div>
                <div className="text-emerald-300 font-semibold">{d.crossfireKills}</div>
                <div>Crossfire</div>
              </div>
              <div>
                <div className={d.stackedWarnings > 0 ? "text-amber-300 font-semibold" : "text-slate-300"}>
                  {d.stackedWarnings}
                </div>
                <div>Stacked</div>
              </div>
            </div>
            {"matchesTogether" in d && (
              <div className="text-[10px] text-slate-500">
                {d.matchesTogether} map{d.matchesTogether === 1 ? "" : "s"} ·{" "}
                {d.tradesForEachOther}/{d.tradeOpportunities} trades
              </div>
            )}
          </div>
        ))}
      </div>

      {/* N x N Synergy Matrix Table */}
      {players.length >= 2 && (
        <div className="overflow-x-auto rounded-xl bg-slate-900/50 border border-white/10">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-white/10 text-slate-400">
                <th className="p-2.5 font-semibold sticky left-0 bg-slate-950/95 z-10">Player</th>
                {players.map((p) => (
                  <th key={p.id} className="p-2 text-center font-semibold whitespace-nowrap">
                    {p.ign}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {players.map((rowP) => (
                <tr key={rowP.id} className="border-b border-white/5 last:border-b-0">
                  <td className="p-2.5 font-semibold text-slate-200 sticky left-0 bg-slate-950/95 z-10 whitespace-nowrap">
                    {rowP.ign}
                  </td>
                  {players.map((colP) => {
                    if (rowP.id === colP.id) {
                      return (
                        <td key={colP.id} className="p-1.5 text-center text-slate-600 font-mono">
                          —
                        </td>
                      );
                    }
                    const pair = pairLookup.get(`${rowP.id}::${colP.id}`);
                    if (!pair) {
                      return (
                        <td key={colP.id} className="p-1.5 text-center text-slate-600 font-mono">
                          ·
                        </td>
                      );
                    }
                    return (
                      <td key={colP.id} className="p-1.5 text-center">
                        <div
                          className={`px-2 py-1 rounded-md border font-mono leading-tight ${cellTone(pair.synergyScore)}`}
                          title={`${rowP.ign} + ${colP.ign}: Synergy ${pair.synergyScore} | Trade ${Math.round(pair.tradeRatePct)}% (${pair.tradesForEachOther}/${pair.tradeOpportunities}) | Crossfires ${pair.crossfireKills} | Stacked ${pair.stackedWarnings}`}
                        >
                          <div className="font-bold">{Math.round(pair.tradeRatePct)}%</div>
                          <div className="text-[9px] opacity-80">
                            {pair.crossfireKills} CF · {pair.synergyScore}
                          </div>
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Single-Match Clickable Crossfire & Stacked Feeds */}
      {matchAnalysis && onSeekMs && (teamCrossfires.length > 0 || teamStacks.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="rounded-xl bg-slate-900/50 border border-white/10 p-3 space-y-2">
            <div className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
              <Crosshair className="w-3.5 h-3.5" />
              Crossfire Kills ({teamCrossfires.length})
            </div>
            {teamCrossfires.length === 0 ? (
              <div className="text-[11px] text-slate-500">No 50°–140° crossfire kills detected.</div>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {teamCrossfires.map((cf, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onSeekMs(Math.max(0, cf.tMs - 1500))}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950/70 border border-white/10 hover:border-emerald-400/50 text-left text-xs transition-colors"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-semibold text-slate-100">{cf.killerIgn}</span>
                      <span className="text-slate-400"> + </span>
                      <span className="font-semibold text-emerald-300">{cf.partnerIgn}</span>
                      <span className="text-slate-400"> → {cf.victimIgn}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 font-mono text-[10px]">
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                        {cf.angleDeg}°
                      </span>
                      <span className="text-cyan-300">{fmtClock(cf.tMs)}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl bg-slate-900/50 border border-white/10 p-3 space-y-2">
            <div className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" />
              Stacked / Lined-Up Warnings ({teamStacks.length})
            </div>
            {teamStacks.length === 0 ? (
              <div className="text-[11px] text-slate-500">Clean angle spacing — zero lined-up collateral risks!</div>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {teamStacks.map((sw, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onSeekMs(Math.max(0, sw.tMs - 1000))}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950/70 border border-white/10 hover:border-amber-400/50 text-left text-xs transition-colors"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-semibold text-slate-100">{sw.playerAIgn}</span>
                      <span className="text-slate-400"> & </span>
                      <span className="font-semibold text-slate-100">{sw.playerBIgn}</span>
                      <span className="text-slate-400 text-[11px]"> ({sw.separationM}m apart)</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 font-mono text-[10px]">
                      {sw.punished && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300">
                          Punished
                        </span>
                      )}
                      <span className="text-cyan-300">{fmtClock(sw.tMs)}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
