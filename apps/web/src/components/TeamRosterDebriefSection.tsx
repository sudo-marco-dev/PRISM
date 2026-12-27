import React, { useState } from "react";
import type {
  DebriefFeedbackItem,
  DebriefTeamBrief,
  RosterPlayerDebriefCard,
} from "@codm/analytics";
import {
  AlertTriangle,
  ArrowLeftRight,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Flame,
  Play,
  Shield,
  Target,
  Users,
} from "lucide-react";

function formatHillMmSs(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return "—";
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

function formatOffsetSec(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return "—";
  const sign = sec > 0 ? "+" : "";
  return `${sign}${sec.toFixed(1)}s`;
}

export interface TeamSideSwitcherProps {
  focusSide: "us" | "opponent";
  focusTeamLabel: string;
  opponentTeamLabel: string;
  onChangeSide: (side: "us" | "opponent") => void;
}

export const TeamSideSwitcher: React.FC<TeamSideSwitcherProps> = ({
  focusSide,
  focusTeamLabel,
  opponentTeamLabel,
  onChangeSide,
}) => {
  const usLabel = focusSide === "us" ? focusTeamLabel : opponentTeamLabel;
  const oppLabel = focusSide === "us" ? opponentTeamLabel : focusTeamLabel;

  return (
    <div
      role="group"
      aria-label="Team perspective"
      className="grid grid-cols-[1fr_1fr_auto] sm:flex sm:flex-wrap items-center gap-1 rounded-md border-0 sm:border sm:border-white/[0.08] bg-[#08090a] p-1 text-sm sm:text-xs max-w-full no-print"
    >
      <button
        type="button"
        aria-pressed={focusSide === "us"}
        onClick={() => onChangeSide("us")}
        className={`inline-flex items-center justify-center text-sm sm:text-xs min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-2 sm:px-3 rounded transition-colors min-w-0 truncate ${
          focusSide === "us"
            ? "bg-prism/20 border border-prism/50 text-prism-hi font-semibold"
            : "border border-transparent text-slate-400 hover:text-slate-200"
        }`}
      >
        <span className="sm:hidden">{usLabel}</span>
        <span className="hidden sm:inline">Our Team ({usLabel})</span>
      </button>
      <button
        type="button"
        aria-pressed={focusSide === "opponent"}
        onClick={() => onChangeSide("opponent")}
        className={`inline-flex items-center justify-center text-sm sm:text-xs min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-2 sm:px-3 rounded transition-colors min-w-0 ${
          focusSide === "opponent"
            ? "bg-rose-500/20 border border-rose-500/50 text-rose-200 font-semibold"
            : "border border-transparent text-slate-400 hover:text-slate-200"
        }`}
      >
        <span className="sm:hidden">{oppLabel}</span>
        <span className="hidden sm:inline">Opponent ({oppLabel})</span>
      </button>
      <button
        type="button"
        onClick={() => onChangeSide(focusSide === "us" ? "opponent" : "us")}
        className="inline-flex items-center justify-center gap-1 text-sm sm:text-xs min-h-[38px] h-[38px] min-w-[44px] sm:h-9 sm:min-h-0 sm:min-w-0 px-2.5 rounded text-slate-400 hover:text-slate-100 hover:bg-white/[0.05] transition-colors shrink-0"
        title="Flip active team perspective"
        aria-label="Flip active team perspective"
      >
        <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
        <span className="sr-only sm:not-sr-only">Flip</span>
      </button>
    </div>
  );
};

export interface TeamBriefOverviewPanelProps {
  teamBrief: DebriefTeamBrief;
}

export const TeamBriefOverviewPanel: React.FC<TeamBriefOverviewPanelProps> = ({ teamBrief }) => {
  return (
    <div className="rounded-lg border border-white/[0.08] bg-[#101214] p-4 space-y-4 print-section">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.06] pb-3">
        <div>
          <div className="text-[11px] font-mono text-prism">
            Whole-Team Coaching Summary · {teamBrief.focusTeamLabel} vs {teamBrief.opponentTeamLabel}
          </div>
          <h2 className="text-sm font-semibold text-slate-100 mt-0.5">{teamBrief.verdictTitle}</h2>
          {teamBrief.verdictDetail && (
            <p className="text-xs text-slate-400 mt-1">{teamBrief.verdictDetail}</p>
          )}
        </div>
      </div>

      {/* 4 Comparison Pillars: Gunfights/Spacing · Rotations · Utility · Map/Objectives */}
      <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 xl:grid-cols-4 gap-3 text-xs">
        <div className="rounded border-0 sm:border sm:border-white/[0.08] bg-[#08090a] p-3 space-y-1.5 print-card">
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
            <span className="flex items-center gap-1.5 text-slate-200 font-medium">
              <Target className="w-3.5 h-3.5 text-prism shrink-0" aria-hidden="true" />
              Teamfight &amp; spacing
            </span>
            <span className="text-prism-soft font-semibold shrink-0">{teamBrief.teamKd.toFixed(2)} K/D</span>
          </div>
          <div className="text-[11px] font-mono text-slate-300 tabular-nums space-y-1">
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Opp K/D · Avg Dmg/map</span>
              <span className="shrink-0">{teamBrief.oppKd.toFixed(2)} · {Math.round(teamBrief.teamAdr)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Trades (traded%)</span>
              <span className="text-emerald-300 shrink-0">{teamBrief.teamTrades} ({teamBrief.deathsTradedPct}%)</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Isolated · Sprint</span>
              <span className={`shrink-0 ${teamBrief.untradedIsolatedPct >= 45 ? "text-rose-300" : "text-slate-200"}`}>
                {teamBrief.untradedIsolatedPct}% · {teamBrief.caughtSprintingPct}%
              </span>
            </div>
          </div>
        </div>

        <div className="rounded border-0 sm:border sm:border-white/[0.08] bg-[#08090a] p-3 space-y-1.5 print-card">
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
            <span className="flex items-center gap-1.5 text-slate-200 font-medium">
              <Compass className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
              Rotations vs opp
            </span>
            <span
              className={`font-semibold shrink-0 ${
                (teamBrief.rotFasterPct ?? 50) >= 55
                  ? "text-prism-soft"
                  : (teamBrief.rotLatePct ?? 0) >= 30
                    ? "text-rose-300"
                    : "text-amber-300"
              }`}
            >
              {teamBrief.hasHardpoint && teamBrief.rotFasterPct !== null
                ? `${teamBrief.rotFasterPct}% faster`
                : "N/A"}
            </span>
          </div>
          {teamBrief.hasHardpoint && teamBrief.rotTotal > 0 ? (
            <div className="text-[11px] font-mono text-slate-300 tabular-nums space-y-1">
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">1st arrival (Us / Opp)</span>
                <span className="shrink-0">
                  {formatOffsetSec(teamBrief.teamAvg1stArrivalSec)} / {formatOffsetSec(teamBrief.oppAvg1stArrivalSec)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">3rd arrival (Us / Opp)</span>
                <span className="shrink-0">
                  {formatOffsetSec(teamBrief.teamAvg3rdArrivalSec)} / {formatOffsetSec(teamBrief.oppAvg3rdArrivalSec)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Late · Died transit</span>
                <span className={`shrink-0 ${(teamBrief.rotLatePct ?? 0) >= 30 ? "text-amber-300" : "text-slate-200"}`}>
                  {teamBrief.rotLatePct ?? 0}% · {teamBrief.rotDiedPct ?? 0}%
                </span>
              </div>
            </div>
          ) : (
            <div className="text-[11px] text-slate-500">Applies to Hardpoint transitions after P1.</div>
          )}
        </div>

        <div className="rounded border-0 sm:border sm:border-white/[0.08] bg-[#08090a] p-3 space-y-1.5 print-card">
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
            <span className="flex items-center gap-1.5 text-slate-200 font-medium">
              <Flame className="w-3.5 h-3.5 text-orange-400 shrink-0" aria-hidden="true" />
              Utility discipline
            </span>
            <span
              className={`font-semibold shrink-0 ${
                teamBrief.utilityPressurePct >= 52
                  ? "text-prism-soft"
                  : teamBrief.utilityVoidPct >= 45
                    ? "text-rose-300"
                    : "text-amber-300"
              }`}
            >
              {teamBrief.utilityPressurePct}% eff
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-300 tabular-nums space-y-1">
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Throws / map (Opp)</span>
              <span className="shrink-0">{teamBrief.utilityThrowsPerMap} ({teamBrief.oppUtilityThrowsPerMap})</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Void % (Opp)</span>
              <span className={`shrink-0 ${teamBrief.utilityVoidPct >= 45 ? "text-rose-300" : "text-slate-200"}`}>
                {teamBrief.utilityVoidPct}% ({teamBrief.oppUtilityVoidPct}%)
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-400 shrink-0">Trophies · Op</span>
              <span className="text-right whitespace-nowrap">
                {teamBrief.trophyIntercepts} stops · {teamBrief.operatorKills}K/{teamBrief.operatorWasted}w
              </span>
            </div>
          </div>
        </div>

        <div className="rounded border-0 sm:border sm:border-white/[0.08] bg-[#08090a] p-3 space-y-1.5 print-card">
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
            <span className="flex items-center gap-1.5 text-slate-200 font-medium">
              <Shield className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
              Map &amp; mode control
            </span>
            <span className="text-sky-300 font-semibold shrink-0">
              {teamBrief.mapControlPct !== null ? `${teamBrief.mapControlPct}% ctrl` : "—"}
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-300 tabular-nums space-y-1">
            <div className="flex justify-between gap-3">
              <span className="text-slate-400 shrink-0">Footprint</span>
              <span className="text-right whitespace-nowrap">
                {teamBrief.mapControlPct ?? "—"}% vs {teamBrief.oppMapControlPct ?? "—"}%
              </span>
            </div>
            {teamBrief.spawnFavorPct !== null && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">HP spawn favor</span>
                <span className={`shrink-0 ${teamBrief.spawnFavorPct >= 50 ? "text-prism-soft" : "text-amber-300"}`}>
                  {teamBrief.spawnFavorPct}%
                </span>
              </div>
            )}
            {(teamBrief.firstBloodsFor > 0 || teamBrief.firstBloodsAgainst > 0) && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">S&amp;D first bloods</span>
                <span className="shrink-0">
                  {teamBrief.firstBloodsFor}-{teamBrief.firstBloodsAgainst} ({teamBrief.firstBloodSharePct ?? 0}%)
                </span>
              </div>
            )}
            {teamBrief.livesUsedFor !== null && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Control lives</span>
                <span className="shrink-0">
                  {teamBrief.livesUsedFor} / {teamBrief.livesUsedAgainst ?? "—"}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Explicit Verdicts for Rotations & Utility when informative */}
      {(teamBrief.rotationVerdict || teamBrief.utilityVerdict) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 print:grid-cols-2 gap-2.5 text-xs">
          {teamBrief.rotationVerdict && (
            <div className="rounded border-0 sm:border sm:border-white/[0.06] bg-[#08090a]/80 px-3 py-2 text-slate-300">
              <span className="font-mono text-[10px] uppercase text-amber-300 mr-2">Rotations</span>
              {teamBrief.rotationVerdict}
            </div>
          )}
          {teamBrief.utilityVerdict && (
            <div className="rounded border-0 sm:border sm:border-white/[0.06] bg-[#08090a]/80 px-3 py-2 text-slate-300">
              <span className="font-mono text-[10px] uppercase text-orange-300 mr-2">Utility</span>
              {teamBrief.utilityVerdict}
            </div>
          )}
        </div>
      )}

      {/* Standout MVP vs Needs-Focus Watchlist */}
      {(teamBrief.standoutPlayer || teamBrief.needsImprovementPlayer) && (
        <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-3 text-xs">
          {teamBrief.standoutPlayer && (
            <div className="rounded border border-prism/35 bg-prism/[0.08] p-3 space-y-1 print-card">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase text-prism-soft font-semibold">
                  <Award className="w-3.5 h-3.5" />
                  Standout Performer · {teamBrief.standoutPlayer.roleTag}
                </span>
                <span className="font-mono text-[11px] font-bold text-prism-hi">
                  {teamBrief.standoutPlayer.metric}
                </span>
              </div>
              <div className="font-semibold text-slate-100">{teamBrief.standoutPlayer.headline}</div>
              <div className="text-[11px] text-slate-300">{teamBrief.standoutPlayer.detail}</div>
            </div>
          )}

          {teamBrief.needsImprovementPlayer && (
            <div className="rounded border border-amber-500/35 bg-amber-500/[0.08] p-3 space-y-1 print-card">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase text-amber-300 font-semibold">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Focus Watchlist · {teamBrief.needsImprovementPlayer.roleTag}
                </span>
                <span className="font-mono text-[11px] font-bold text-amber-200">
                  {teamBrief.needsImprovementPlayer.metric}
                </span>
              </div>
              <div className="font-semibold text-slate-100">{teamBrief.needsImprovementPlayer.headline}</div>
              <div className="text-[11px] text-slate-300">{teamBrief.needsImprovementPlayer.detail}</div>
            </div>
          )}
        </div>
      )}

      {/* Team Strengths vs Leaks */}
      {(teamBrief.teamStrengths.length > 0 || teamBrief.teamLeaks.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 print:grid-cols-2 gap-3 text-xs">
          <div className="rounded border border-prism/20 bg-[#08090a] p-3 space-y-1.5 print-card">
            <div className="text-[11px] font-mono uppercase text-prism-soft flex items-center gap-1.5 font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Team Strengths ({teamBrief.teamStrengths.length})
            </div>
            {teamBrief.teamStrengths.length === 0 ? (
              <div className="text-slate-500 text-[11px]">No clear team-wide edge flagged in this sample.</div>
            ) : (
              teamBrief.teamStrengths.map((s, idx) => (
                <div key={idx} className="text-[11px]">
                  <span className="font-semibold text-slate-100">{s.title}:</span>{" "}
                  <span className="text-slate-400">{s.detail}</span>
                </div>
              ))
            )}
          </div>
          <div className="rounded border border-rose-500/20 bg-[#08090a] p-3 space-y-1.5 print-card">
            <div className="text-[11px] font-mono uppercase text-rose-300 flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="w-3.5 h-3.5" />
              Team Leaks to Fix ({teamBrief.teamLeaks.length})
            </div>
            {teamBrief.teamLeaks.length === 0 ? (
              <div className="text-slate-500 text-[11px]">No major team structural leak flagged.</div>
            ) : (
              teamBrief.teamLeaks.map((l, idx) => (
                <div key={idx} className="text-[11px]">
                  <span className="font-semibold text-slate-100">{l.title}:</span>{" "}
                  <span className="text-slate-400">{l.detail}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export interface RosterDebriefGridProps {
  cards: RosterPlayerDebriefCard[];
  focusedPlayerId?: string | null;
  onWatchClip?: (replayId: string, tMs: number) => void;
  teamLabel?: string;
}

const FeedbackRow: React.FC<{
  item: DebriefFeedbackItem;
  tone: "pro" | "con";
  onWatchClip?: (replayId: string, tMs: number) => void;
}> = ({ item, tone, onWatchClip }) => {
  const hasClipButton = Boolean(item.clip && onWatchClip);
  return (
    <div
      className={`rounded border-0 sm:border px-2.5 py-2 sm:py-1.5 text-[11px] ${
        tone === "pro"
          ? "sm:border-prism/20 bg-prism/[0.04]"
          : "sm:border-amber-500/25 bg-amber-500/[0.04]"
      }`}
    >
      <div
        className={`flex gap-2 ${
          hasClipButton
            ? "flex-col sm:flex-row sm:items-start sm:justify-between"
            : "items-start justify-between"
        }`}
      >
        <div className="min-w-0">
          <div className={`font-medium ${tone === "pro" ? "text-prism-hi" : "text-amber-200"}`}>
            {tone === "pro" ? "+" : "!"} {item.title}
          </div>
          <div className="text-slate-400 mt-0.5 leading-snug">{item.detail}</div>
        </div>
        <div
          className={`flex items-center gap-1.5 shrink-0 ${
            hasClipButton ? "justify-between sm:justify-end" : ""
          }`}
        >
          {item.metric && (
            <span className="px-1.5 py-0.5 rounded bg-black/40 font-mono text-[10px] text-slate-300">
              {item.metric}
            </span>
          )}
          {item.clip && onWatchClip && (
            <button
              type="button"
              onClick={() => onWatchClip(item.clip!.replayId, item.clip!.tMs)}
              className="no-print inline-flex items-center justify-center gap-1.5 min-h-[38px] h-[38px] sm:h-7 sm:min-h-0 px-3 sm:px-2 py-1 rounded bg-prism/20 border-0 sm:border sm:border-prism/40 text-prism-hi hover:bg-prism/30 font-mono text-sm sm:text-xs transition-colors"
              title={`Jump to ${item.clip.mapName} ${item.clip.timeLabel}`}
              aria-label={`Jump to ${item.clip.mapName} at ${item.clip.timeLabel}`}
            >
              <Play className="w-3.5 h-3.5 sm:w-3 sm:h-3 fill-current shrink-0" aria-hidden="true" />
              {item.clip.timeLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

function mergeConsAndFocusNext(
  cons: DebriefFeedbackItem[],
  focusNext: DebriefFeedbackItem[],
): DebriefFeedbackItem[] {
  const seen = new Set<string>();
  const out: DebriefFeedbackItem[] = [];
  for (const item of [...cons, ...focusNext]) {
    const key = `${item.title.trim().toLowerCase()}|${item.metric ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

export const RosterDebriefGrid: React.FC<RosterDebriefGridProps> = ({
  cards,
  focusedPlayerId,
  onWatchClip,
  teamLabel,
}) => {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [mobileOpenIds, setMobileOpenIds] = useState<Record<string, boolean>>({});

  if (cards.length === 0) return null;

  const allMobileOpen = cards.every((pc) => Boolean(mobileOpenIds[pc.playerId]));
  const handleToggleAllMobile = () => {
    if (allMobileOpen) {
      setMobileOpenIds({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const pc of cards) {
      next[pc.playerId] = true;
    }
    setMobileOpenIds(next);
  };

  return (
    <div className="rounded-lg border border-white/[0.08] bg-[#101214] p-3 sm:p-4 space-y-3 print-section">
      <div className="flex items-center justify-between gap-2 [break-after:avoid]">
        <h2 className="text-xs font-semibold text-slate-100 flex items-center gap-1.5 min-w-0">
          <Users className="w-4 h-4 text-prism shrink-0" aria-hidden="true" />
          <span className="truncate">
            <span className="md:hidden">
              Individual debriefs ({cards.length})
            </span>
            <span className="hidden md:inline">
              Full roster individual debriefs — pros, cons, what worked &amp; focus next
              {teamLabel ? ` (${teamLabel} · ${cards.length})` : ` (${cards.length})`}
            </span>
          </span>
        </h2>
        <span className="hidden md:inline text-[11px] text-slate-400 shrink-0">
          Every teammate evaluated side-by-side without switching POV
        </span>
        <button
          type="button"
          onClick={handleToggleAllMobile}
          className="md:hidden no-print inline-flex items-center justify-center gap-1.5 text-sm min-h-[44px] h-11 px-3 rounded-md border border-white/[0.12] bg-[#08090a] text-slate-200 hover:border-prism/45 transition-colors shrink-0 whitespace-nowrap"
        >
          {allMobileOpen ? (
            <>
              <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              Collapse all
            </>
          ) : (
            <>
              <ChevronDown className="w-4 h-4 text-prism shrink-0" aria-hidden="true" />
              Expand all
            </>
          )}
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 print:grid-cols-2 gap-2 md:gap-3.5">
        {cards.map((pc) => {
          const isExpanded = Boolean(expandedIds[pc.playerId]);
          const isMobileOpen = Boolean(mobileOpenIds[pc.playerId]);
          const isHighlighted = focusedPlayerId === pc.playerId;
          const allConsAndDrills = mergeConsAndFocusNext(pc.cons, pc.focusNext);

          return (
            <div
              key={pc.playerId}
              className={`rounded-lg border px-3 py-1 md:p-3.5 print-card ${
                isMobileOpen ? "pb-3" : ""
              } ${
                isHighlighted
                  ? "border-prism/60 bg-[#0d141a]"
                  : pc.isStandout
                    ? "border-prism/35 bg-[#08090a]"
                    : pc.needsFocus
                      ? "border-amber-500/35 bg-[#08090a]"
                      : "border-white/[0.08] bg-[#08090a]"
              }`}
            >
              {/* Mobile Compact Tappable Summary Row (< md) */}
              <button
                type="button"
                aria-expanded={isMobileOpen}
                onClick={() =>
                  setMobileOpenIds((prev) => ({ ...prev, [pc.playerId]: !prev[pc.playerId] }))
                }
                className="md:hidden print:hidden no-print w-full min-h-[44px] py-2 flex items-center justify-between gap-2 text-left"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-sm font-semibold text-slate-100 truncate">{pc.ign}</span>
                    {pc.isStandout && (
                      <span className="text-[10px] font-mono font-medium text-prism-hi shrink-0">
                        Standout
                      </span>
                    )}
                    {pc.needsFocus && (
                      <span className="text-[10px] font-mono font-medium text-amber-200 shrink-0">
                        Focus
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 truncate">{pc.roleTag}</div>
                </div>
                <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                  <div className="text-right">
                    <div className="text-[10px] font-sans text-slate-500 leading-none">K/D</div>
                    <div className={`text-xs font-semibold mt-0.5 ${pc.kd >= 1 ? "text-prism-soft" : "text-amber-300"}`}>
                      {pc.kd.toFixed(2)}
                    </div>
                  </div>
                  <div className="text-right min-w-[40px]">
                    <div className="text-[10px] font-sans text-slate-500 leading-none">Dmg</div>
                    <div className="text-xs font-semibold text-slate-200 mt-0.5">
                      {Math.round(pc.dmgPerMap)}
                    </div>
                  </div>
                  {isMobileOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                  )}
                </div>
              </button>

              {/* Card Body (collapsible on < md, always expanded on md+ and print) */}
              <div
                className={
                  isMobileOpen
                    ? "block mt-1 pt-3 border-t border-white/[0.06] space-y-3 md:mt-0 md:pt-0 md:border-t-0 print:mt-0 print:pt-0 print:border-t-0"
                    : "hidden md:block print:block space-y-3"
                }
              >
                {/* Mobile Expanded Meta Line */}
                <div className="flex md:hidden print:hidden flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-400">
                  <div>
                    {pc.maps} map{pc.maps > 1 ? "s" : ""}
                    {pc.topWeapon ? ` · ${pc.topWeapon}` : ""}
                    {pc.hillTimeSec > 0 ? ` · Hill ${formatHillMmSs(pc.hillTimeSec)}/m` : ""}
                    {pc.avgTtkMs !== null ? ` · ${Math.round(pc.avgTtkMs)}ms TTK` : ""}
                  </div>
                  <div className="text-slate-200">
                    <span
                      className={`font-bold ${
                        pc.rating >= 1.12
                          ? "text-prism-soft"
                          : pc.rating < 0.9
                            ? "text-rose-300"
                            : "text-slate-100"
                      }`}
                    >
                      {pc.rating.toFixed(2)} MR
                    </span>
                    {" · "}
                    {pc.kills}/{pc.deaths}/{pc.assists}
                  </div>
                </div>

                {/* Desktop Card Header (unchanged on md+ and print) */}
                <div className="hidden md:flex print:flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-slate-100">{pc.ign}</span>
                      <span className="px-1.5 py-0.5 rounded bg-white/[0.06] border-0 sm:border sm:border-white/[0.08] text-[11px] font-mono text-slate-300">
                        {pc.roleTag}
                      </span>
                      {pc.isStandout && (
                        <span className="px-1.5 py-0.5 rounded bg-prism/20 border-0 sm:border sm:border-prism/40 text-[11px] font-mono font-medium text-prism-hi">
                          Standout
                        </span>
                      )}
                      {pc.needsFocus && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border-0 sm:border sm:border-amber-500/40 text-[11px] font-mono font-medium text-amber-200">
                          Focus target
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {pc.maps} map{pc.maps > 1 ? "s" : ""}
                      {pc.topWeapon ? ` · ${pc.topWeapon}` : ""}
                      {pc.hillTimeSec > 0 ? ` · Hill ${formatHillMmSs(pc.hillTimeSec)}/map` : ""}
                      {pc.avgTtkMs !== null ? ` · ${Math.round(pc.avgTtkMs)}ms TTK` : ""}
                    </div>
                  </div>

                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div
                      className={`text-base font-bold ${
                        pc.rating >= 1.12
                          ? "text-prism-soft"
                          : pc.rating < 0.9
                            ? "text-rose-300"
                            : "text-slate-100"
                      }`}
                    >
                      {pc.rating.toFixed(2)} <span className="text-[11px] font-normal text-slate-400">MR</span>
                    </div>
                    <div className="text-[11px] text-slate-300">
                      {pc.kills}/{pc.deaths}/{pc.assists}{" "}
                      <span className={pc.kd >= 1 ? "text-prism-soft" : "text-amber-300"}>
                        ({pc.kd.toFixed(2)})
                      </span>
                    </div>
                  </div>
                </div>

                {/* Telemetry Strip */}
                <div className="grid grid-cols-3 sm:grid-cols-6 print:grid-cols-3 gap-1.5 text-[11px] font-mono tabular-nums">
                  <div className="rounded bg-[#101214] px-2 py-1 border-0 sm:border sm:border-white/[0.05]">
                    <div className="text-slate-500 font-sans">Dmg/map</div>
                    <div className="text-slate-200 font-semibold">{Math.round(pc.dmgPerMap)}</div>
                  </div>
                  <div className="rounded bg-[#101214] px-2 py-1 border-0 sm:border sm:border-white/[0.05]">
                    <div className="text-slate-500 font-sans">Trades</div>
                    <div className="text-emerald-300 font-semibold">
                      {pc.trades} ({pc.deathsTradedPct ?? 0}%)
                    </div>
                  </div>
                  <div className="rounded bg-[#101214] px-2 py-1 border-0 sm:border sm:border-white/[0.05]">
                    <div className="text-slate-500 font-sans">Isolated</div>
                    <div className={pc.untradedIsolatedPct >= 45 ? "text-rose-300 font-semibold" : "text-slate-200 font-semibold"}>
                      {pc.untradedIsolatedPct}%
                    </div>
                  </div>
                  <div className="rounded bg-[#101214] px-2 py-1 border-0 sm:border sm:border-white/[0.05]">
                    <div className="text-slate-500 font-sans">Util eff</div>
                    <div className="text-slate-200 font-semibold">
                      {pc.utilityPressurePct !== null ? `${pc.utilityPressurePct}%` : "—"} ({pc.utilityThrows})
                    </div>
                  </div>
                  <div className="rounded bg-[#101214] px-2 py-1 border-0 sm:border sm:border-white/[0.05]">
                    <div className="text-slate-500 font-sans">{pc.rotTotal > 0 ? "Rot late" : "FB / FD"}</div>
                    <div className="text-slate-200 font-semibold">
                      {pc.rotTotal > 0 ? `${pc.rotLatePct ?? 0}%` : `${pc.firstBloods} / ${pc.firstDeaths}`}
                    </div>
                  </div>
                  <div className="rounded bg-[#101214] px-2 py-1 border-0 sm:border sm:border-white/[0.05]">
                    <div className="text-slate-500 font-sans">Sprint / NG</div>
                    <div className="text-slate-200 font-semibold">
                      {pc.caughtSprintingPct}% / {pc.noGunDeaths}
                    </div>
                  </div>
                </div>

                {/* Distance Duels + Movement */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>
                      &lt;10m:{" "}
                      <span className="text-slate-200">
                        {pc.duels.closePct !== null ? `${pc.duels.closePct}%` : "—"}
                      </span>
                    </span>
                    <span>
                      10–25m:{" "}
                      <span className="text-slate-200">
                        {pc.duels.midPct !== null ? `${pc.duels.midPct}%` : "—"}
                      </span>
                    </span>
                    <span>
                      &gt;25m:{" "}
                      <span className="text-slate-200">
                        {pc.duels.longPct !== null ? `${pc.duels.longPct}%` : "—"}
                      </span>
                    </span>
                  </div>
                  <div>
                    {pc.slides} slides · {pc.jumps} jumps
                  </div>
                </div>

                {/* Pros & What Worked vs Cons & Focus Next */}
                <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-1 gap-2.5">
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-prism">
                      Pros &amp; what worked
                    </div>
                    {(isExpanded ? pc.pros : pc.pros.slice(0, 2)).map((item, idx) => (
                      <FeedbackRow key={idx} item={item} tone="pro" onWatchClip={onWatchClip} />
                    ))}
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-amber-400">
                      Cons &amp; focus next
                    </div>
                    {(isExpanded ? allConsAndDrills : allConsAndDrills.slice(0, 2)).map((item, idx) => (
                      <FeedbackRow key={idx} item={item} tone="con" onWatchClip={onWatchClip} />
                    ))}
                  </div>
                </div>

                {(pc.pros.length > 2 || allConsAndDrills.length > 2) && (
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() =>
                      setExpandedIds((prev) => ({ ...prev, [pc.playerId]: !prev[pc.playerId] }))
                    }
                    className="no-print inline-flex items-center gap-1.5 text-sm sm:text-xs min-h-[44px] h-11 sm:h-8 sm:min-h-0 px-2 -ml-2 rounded text-slate-400 hover:text-prism-soft transition-colors"
                  >
                    {isExpanded ? (
                      <>
                        <ChevronUp className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" aria-hidden="true" />
                        Show concise summary
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" aria-hidden="true" />
                        Show all pros, cons &amp; drills ({pc.pros.length} pros · {allConsAndDrills.length} cons/drills)
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
