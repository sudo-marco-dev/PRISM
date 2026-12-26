import React, { useState } from "react";
import { Pause, Play } from "lucide-react";
import { TeamLogoBadge } from "./TeamLogoBadge";

export interface MarqueeTeamItem {
  name: string;
  clanTag: string | null;
  logoUrl?: string | null;
}

interface TeamMarqueeProps {
  teams: MarqueeTeamItem[];
  loading: boolean;
}

/**
 * Displays registered PRISM team names, clan tags, and custom logos.
 * Uses a clean static row when fewer than 5 teams exist (avoids awkward repetition).
 * Scrolls smoothly at 5+ teams with hover pause, touch pause toggle, and reduced-motion wrap.
 */
export const TeamMarquee: React.FC<TeamMarqueeProps> = ({ teams, loading }) => {
  const [paused, setPaused] = useState(false);

  if (loading) {
    return (
      <div className="flex items-center gap-2 overflow-hidden py-1" aria-hidden="true">
        {[1, 2, 3, 4].map((idx) => (
          <div
            key={idx}
            className="h-8 w-36 shrink-0 rounded-full border border-white/[0.07] bg-white/[0.04] animate-pulse"
          />
        ))}
      </div>
    );
  }

  if (teams.length === 0) return null;

  const renderPill = (team: MarqueeTeamItem, key: string, duplicate = false) => (
    <span
      key={key}
      aria-hidden={duplicate ? true : undefined}
      className="inline-flex items-center gap-2 shrink-0 rounded-md border border-white/[0.1] bg-raised/90 pl-2 pr-3.5 py-1.5 text-xs text-bone whitespace-nowrap"
    >
      {team.logoUrl ? (
        <TeamLogoBadge name={team.name} clanTag={team.clanTag} logoUrl={team.logoUrl} size="xs" />
      ) : (
        <span className="w-1.5 h-1.5 ml-1 rounded-full bg-prism shrink-0" />
      )}
      {team.clanTag && (
        <span className="font-mono text-[10px] font-semibold tracking-wider text-prism">
          {team.clanTag}
        </span>
      )}
      <span className="font-medium text-bone">{team.name}</span>
    </span>
  );

  // Fewer than 5 teams: show each roster once without duplicating across the viewport
  if (teams.length < 5) {
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-[#9aa3b2]">
            Teams active on PRISM
          </span>
          <span className="font-mono text-[11px] text-[#9aa3b2] tabular-nums">
            {teams.length} {teams.length === 1 ? "roster" : "rosters"}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-white/[0.07] bg-canvas/70 p-2.5">
          {teams.map((team, idx) => renderPill(team, `static-${team.name}-${idx}`, false))}
        </div>
      </div>
    );
  }

  const minCopies = Math.max(1, Math.ceil(6 / teams.length));
  const halfTrack: MarqueeTeamItem[] = [];
  for (let i = 0; i < minCopies; i++) {
    halfTrack.push(...teams);
  }
  const durationSec = Math.max(22, halfTrack.length * 5.2);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-[#9aa3b2]">
          Teams active on PRISM
        </span>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] text-[#9aa3b2] tabular-nums">
            {teams.length} rosters
          </span>
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? "Resume team ticker" : "Pause team ticker"}
            aria-pressed={paused}
            className="min-w-[44px] min-h-[44px] -my-2 -mr-2 inline-flex items-center justify-center rounded-md text-[#9aa3b2] hover:text-bone hover:bg-white/[0.06] transition-colors"
          >
            {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
      <div className="prism-marquee-mask relative w-full overflow-hidden rounded-lg border border-white/[0.07] bg-canvas/70 py-2.5">
        <div
          className="prism-marquee-track flex w-max items-center gap-2.5 px-2.5"
          style={{
            ["--prism-marquee-duration" as string]: `${durationSec}s`,
            animationPlayState: paused ? "paused" : undefined,
          }}
        >
          {halfTrack.map((team, idx) => renderPill(team, `a-${team.name}-${idx}`, false))}
          {halfTrack.map((team, idx) => renderPill(team, `b-${team.name}-${idx}`, true))}
        </div>
      </div>
    </div>
  );
};
