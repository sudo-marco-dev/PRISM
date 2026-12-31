import React, { useMemo } from "react";
import { analyzeUltEconomy, type PlayerUltEconomy } from "@codm/analytics";
import type { MatchReplayV1, TeamId } from "@codm/replay-parser";
import { AlertTriangle, Award, Flame, ShieldAlert, Zap } from "lucide-react";

export interface UltEconomyTimelineProps {
  replay: MatchReplayV1;
  focusTeam: TeamId;
  usLabel?: string;
  oppLabel?: string;
  onSeekMs: (tMs: number) => void;
}

function fmtClock(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

const PlayerTrackRow: React.FC<{
  player: PlayerUltEconomy;
  durationMs: number;
  isUs: boolean;
  onSeekMs: (tMs: number) => void;
}> = ({ player, durationMs, isUs, onSeekMs }) => {
  const pctX = (tMs: number) => Math.max(0, Math.min(100, (tMs / Math.max(1000, durationMs)) * 100));

  const areaPath = useMemo(() => {
    if (player.chargeCurve.length < 2) return "";
    const pts = player.chargeCurve.map(([t, pct]) => {
      const x = pctX(t).toFixed(2);
      const y = (100 - Math.max(0, Math.min(100, pct))).toFixed(2);
      return `${x},${y}`;
    });
    const firstX = pctX(player.chargeCurve[0][0]).toFixed(2);
    const lastX = pctX(player.chargeCurve[player.chargeCurve.length - 1][0]).toFixed(2);
    return `M ${firstX},100 L ${pts.join(" L ")} L ${lastX},100 Z`;
  }, [player.chargeCurve, durationMs]);

  const linePath = useMemo(() => {
    if (player.chargeCurve.length < 2) return "";
    return player.chargeCurve
      .map(([t, pct], idx) => {
        const x = pctX(t).toFixed(2);
        const y = (100 - Math.max(0, Math.min(100, pct))).toFixed(2);
        return `${idx === 0 ? "M" : "L"} ${x},${y}`;
      })
      .join(" ");
  }, [player.chargeCurve, durationMs]);

  const strokeColor = isUs ? "#d4ff3b" : "#fb7185";
  const fillColor = isUs ? "rgba(212, 255, 59, 0.14)" : "rgba(251, 113, 133, 0.14)";

  return (
    <div className="grid grid-cols-1 md:grid-cols-[185px_1fr_115px] gap-2 items-center py-2 px-2.5 rounded-[6px] bg-canvas border border-white/[0.06] hover:border-white/[0.14] transition-colors">
      {/* Player & Operator */}
      <div className="min-w-0 flex items-center justify-between md:block">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${isUs ? "bg-prism" : "bg-rose-400"}`}
          />
          <span className="text-xs font-semibold text-bone truncate">{player.ign}</span>
        </div>
        <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-ink-3">
          <span className="truncate">{player.operatorName}</span>
          {player.heldTooLongCount > 0 && (
            <span
              className="px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 font-medium shrink-0"
              title={`Held at 100% for up to ${Math.round(player.maxHeldAt100Sec)}s`}
            >
              Held {Math.round(player.maxHeldAt100Sec)}s
            </span>
          )}
        </div>
      </div>

      {/* Horizontal Charge / Ready / Pop Timeline Bar */}
      <div className="relative h-9 rounded-[5px] bg-inset border border-white/[0.08] overflow-hidden">
        {/* Charge Curve SVG */}
        {areaPath ? (
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none"
          >
            <path d={areaPath} fill={fillColor} />
            <path d={linePath} fill="none" stroke={strokeColor} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
          </svg>
        ) : (
          <div className="absolute inset-0 flex items-center px-2 text-[10px] text-ink-3 pointer-events-none">
            {player.activations.length > 0 ? "Detected via pop telemetry" : "No charge samples"}
          </div>
        )}

        {/* Ready (100% Held) Windows */}
        {player.readyWindows.map((w, idx) => {
          const left = pctX(w.startMs);
          const width = Math.max(0.8, pctX(w.endMs) - left);
          return (
            <button
              key={`rw-${idx}`}
              type="button"
              onClick={() => onSeekMs(w.startMs)}
              style={{ left: `${left}%`, width: `${width}%` }}
              title={`${player.ign} ready at 100% (${fmtClock(w.startMs)}–${fmtClock(w.endMs)}, ${Math.round(w.durationSec)}s${w.heldTooLong ? " · HELD TOO LONG" : ""}) — Click to jump`}
              className={`absolute top-0 h-2 transition-opacity hover:opacity-100 ${
                w.heldTooLong ? "bg-amber-400/90" : "bg-amber-300/45"
              }`}
            />
          );
        })}

        {/* Operator Activations (Pops) */}
        {player.activations.map((act, idx) => {
          const left = pctX(act.startMs);
          const width = Math.max(2.2, pctX(act.endMs) - left);
          return (
            <button
              key={`act-${idx}`}
              type="button"
              onClick={() => onSeekMs(Math.max(0, act.startMs - 1000))}
              style={{ left: `${left}%`, width: `${width}%` }}
              title={`${player.ign} popped ${act.operatorName} at ${fmtClock(act.startMs)} (${act.killsDuring}K${act.chainedWith.length > 0 ? ` · chained with ${act.chainedWith.join(", ")}` : ""}${act.wasShutdown ? " · SHUTDOWN" : ""}) — Click to jump`}
              className={`absolute bottom-0.5 top-2.5 min-w-[26px] whitespace-nowrap rounded px-1 flex items-center justify-center gap-0.5 text-[9px] font-mono font-bold border transition-transform hover:scale-[1.03] z-10 ${
                act.wasShutdown
                  ? "bg-rose-500/85 border-rose-300/80 text-white"
                  : act.chainedWith.length > 0
                    ? "bg-prism border-white/70 text-prism-ink"
                    : isUs
                      ? "bg-prism/20 border-prism/55 text-prism-hi"
                      : "bg-rose-500/20 border-rose-400/50 text-rose-200"
              }`}
            >
              <span>{act.killsDuring > 0 ? `${act.killsDuring}K` : "POP"}</span>
              {act.chainedWith.length > 0 && <span aria-hidden="true">⚡</span>}
            </button>
          );
        })}

        {/* Scorestreak Uses (Amber Diamonds) */}
        {player.scorestreaksUsed.map((st, idx) => {
          const left = pctX(st.tMs);
          return (
            <button
              key={`st-${idx}`}
              type="button"
              onClick={() => onSeekMs(Math.max(0, st.tMs - 1000))}
              style={{ left: `${left}%` }}
              title={`Scorestreak: ${st.name} at ${fmtClock(st.tMs)} (${st.kills}K) — Click to jump`}
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rotate-45 rounded-[2px] bg-amber-300 border border-canvas shadow hover:scale-125 transition-transform"
            />
          );
        })}
      </div>

      {/* Compact Stats */}
      <div className="flex items-center justify-between md:justify-end gap-2 text-[11px] font-mono tabular-nums text-ink-2">
        <span title="Operator activations (pops) and kills during activation">
          {player.activations.length}P /{" "}
          <strong className={isUs ? "text-prism" : "text-rose-300"}>{player.totalOperatorKills}K</strong>
        </span>
        {player.shutdownsEarned > 0 && (
          <span
            className="px-1.5 py-0.5 rounded bg-prism/12 text-prism-hi border border-prism/30 text-[10px]"
            title="Enemy full-charge or active operators denied"
          >
            {player.shutdownsEarned} SD
          </span>
        )}
      </div>
    </div>
  );
};

export const UltEconomyTimeline: React.FC<UltEconomyTimelineProps> = ({
  replay,
  focusTeam,
  usLabel = "Our Team",
  oppLabel = "Opponent",
  onSeekMs,
}) => {
  const data = useMemo(
    () => analyzeUltEconomy(replay, { focusTeam }),
    [replay, focusTeam],
  );

  const oppTeam: TeamId = focusTeam === 0 ? 1 : 0;
  const usSummary = data.teams[focusTeam];
  const oppSummary = data.teams[oppTeam];
  const usPlayers = data.players.filter((p) => p.team === focusTeam);
  const oppPlayers = data.players.filter((p) => p.team === oppTeam);

  const tickMarks = [0, 0.25, 0.5, 0.75, 1].map((f) => ({
    pct: f * 100,
    label: fmtClock(Math.round(data.durationMs * f)),
  }));

  return (
    <div className="space-y-3.5" data-testid="ult-economy-timeline">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="p-3 rounded-lg bg-canvas border border-white/[0.08]">
          <div className="flex items-center gap-1.5 text-[11px] text-ink-3">
            <Award className="w-3.5 h-3.5 text-prism" />
            <span>First 100% Charge</span>
          </div>
          {data.chargeRaceWinner ? (
            <button
              type="button"
              onClick={() => onSeekMs(data.chargeRaceWinner!.firstReadyMs)}
              className="mt-1 text-left group w-full"
            >
              <div className="text-sm font-semibold font-mono tabular-nums text-bone group-hover:text-prism truncate">
                {data.chargeRaceWinner.ign} · {fmtClock(data.chargeRaceWinner.firstReadyMs)}
              </div>
              <div className="text-[10px] text-ink-3 truncate">
                {data.chargeRaceWinner.operatorName} ({data.chargeRaceWinner.team === focusTeam ? usLabel : oppLabel})
              </div>
            </button>
          ) : (
            <div className="mt-1 text-xs text-ink-3">No charge peaks</div>
          )}
        </div>

        <div className="p-3 rounded-lg bg-canvas border border-white/[0.08]">
          <div className="flex items-center gap-1.5 text-[11px] text-ink-3">
            <Zap className="w-3.5 h-3.5 text-prism" />
            <span>Ult Pops &amp; Chaining</span>
          </div>
          <div className="mt-1 text-sm font-semibold text-bone font-mono tabular-nums">
            <span className="text-prism">{usSummary.totalActivations}</span>{" "}
            <span className="text-ink-3 font-normal">vs</span>{" "}
            <span className="text-rose-400">{oppSummary.totalActivations}</span>
          </div>
          <div className="text-[10px] text-ink-3">
            {usSummary.totalOperatorKills}K ({usSummary.killsPerActivation}/pop) · {usSummary.chainedActivations} chained
          </div>
        </div>

        <div className="p-3 rounded-lg bg-canvas border border-white/[0.08]">
          <div className="flex items-center gap-1.5 text-[11px] text-ink-3">
            <ShieldAlert className="w-3.5 h-3.5 text-emerald-400" />
            <span>Ult Shutdowns</span>
          </div>
          <div className="mt-1 text-sm font-semibold text-bone font-mono tabular-nums">
            <span className="text-emerald-400">{usSummary.shutdownsEarned}</span>{" "}
            <span className="text-ink-3 font-normal">denied</span>
          </div>
          <div className="text-[10px] text-ink-3">
            {usSummary.timesShutdown} times we were denied
          </div>
        </div>

        <div className="p-3 rounded-lg bg-canvas border border-white/[0.08]">
          <div className="flex items-center gap-1.5 text-[11px] text-ink-3">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
            <span>100% Hold Leak</span>
          </div>
          <div className="mt-1 text-sm font-semibold text-amber-300 font-mono tabular-nums">
            {Math.round(usSummary.avgHeldAt100Sec)}s avg
          </div>
          <div className="text-[10px] text-ink-3">
            {usSummary.totalHeldTooLongCount} held ≥30s · {usSummary.totalScorestreaksUsed} streaks used
          </div>
        </div>
      </div>

      {/* Coach Takeaways */}
      {data.takeaways.length > 0 && (
        <div className="p-3 rounded-lg bg-canvas border border-white/[0.08] border-l-2 border-l-prism space-y-1">
          <div className="text-[11px] font-mono font-semibold uppercase tracking-wider text-prism flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5" />
            Ult Economy Coaching Notes
          </div>
          <ul className="space-y-1 text-xs text-ink-2">
            {data.takeaways.map((line, i) => (
              <li key={i} className="leading-snug">
                • {line}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Legend & Clock Axis */}
      <div className="rounded-lg bg-surface border border-white/[0.08] p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-3">
          <div className="font-semibold text-bone">
            Operator &amp; Scorestreak Timeline <span className="font-normal text-ink-3">(Click any bar or diamond to seek)</span>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[10px]">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-1.5 rounded-sm bg-amber-400 inline-block" /> 100% Held
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-prism/30 border border-prism/60 inline-block" /> Solo Pop
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-prism inline-block" /> Chained Pop ⚡
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" /> Shutdown
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rotate-45 bg-amber-300 inline-block" /> Scorestreak
            </span>
          </div>
        </div>

        {/* Clock Axis */}
        <div className="hidden md:grid md:grid-cols-[185px_1fr_115px] gap-2 text-[10px] font-mono text-ink-3 px-2.5">
          <span>Player / Operator</span>
          <div className="relative h-4">
            {tickMarks.map((tm) => (
              <span
                key={tm.pct}
                style={{ left: `${tm.pct}%` }}
                className="absolute -translate-x-1/2"
              >
                {tm.label}
              </span>
            ))}
          </div>
          <span className="text-right">Pops / Kills</span>
        </div>

        {/* Our Team Rows */}
        <div className="space-y-1.5">
          <div className="text-[10px] font-mono font-semibold uppercase tracking-wider text-prism px-1">
            {usLabel}
          </div>
          {usPlayers.map((p) => (
            <PlayerTrackRow
              key={p.playerId}
              player={p}
              durationMs={data.durationMs}
              isUs={true}
              onSeekMs={onSeekMs}
            />
          ))}
        </div>

        {/* Opponent Rows */}
        <div className="space-y-1.5 pt-2 border-t border-white/[0.08]">
          <div className="text-[10px] font-mono font-semibold uppercase tracking-wider text-rose-400 px-1">
            {oppLabel}
          </div>
          {oppPlayers.map((p) => (
            <PlayerTrackRow
              key={p.playerId}
              player={p}
              durationMs={data.durationMs}
              isUs={false}
              onSeekMs={onSeekMs}
            />
          ))}
        </div>
      </div>

      {/* Shutdown Events Feed */}
      {data.shutdowns.length > 0 && (
        <div className="rounded-lg bg-surface border border-white/[0.08] p-3 space-y-2">
          <div className="text-xs font-semibold text-bone">
            Operator Shutdowns ({data.shutdowns.length})
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {data.shutdowns.map((sd, idx) => {
              const isOurShutdown = sd.killerTeam === focusTeam;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onSeekMs(Math.max(0, sd.tMs - 1500))}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-[6px] bg-canvas border border-white/[0.08] hover:border-prism/40 text-left transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-xs text-bone truncate">
                      <span className={isOurShutdown ? "text-prism font-semibold" : "text-rose-400 font-semibold"}>
                        {sd.killerIgn}
                      </span>{" "}
                      <span className="text-ink-3">denied</span>{" "}
                      <span className="font-semibold text-bone">{sd.victimIgn}</span>
                    </div>
                    <div className="text-[10px] text-ink-3">
                      {sd.victimOperatorName} · {sd.wasActive ? "Mid-Activation" : `${sd.victimChargePct}% Charged`}
                    </div>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-prism shrink-0">
                    {fmtClock(sd.tMs)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
