import React from "react";
import type {
  MatchDebrief,
  RosterPlayerDebriefCard,
  SessionDebriefResult,
  UtilityAnalysis,
} from "@codm/analytics";
import type { DebriefSessionResponse, SessionReviewRecord } from "../lib/api";

export type PdfReportPreset = "one_page" | "full";

export interface DebriefPrintReportProps {
  preset: PdfReportPreset;
  kind: "session" | "match";
  sessionDebrief?: SessionDebriefResult | null;
  sessionMeta?: DebriefSessionResponse["session"] | null;
  reviews?: SessionReviewRecord[];
  matchDebrief?: MatchDebrief | null;
  utilityAnalysis?: UtilityAnalysis | null;
}

const VOID_WARN_PCT = 45;
const RATING_DRAG_FACTOR = 0.85;
const RATING_PEAK_FACTOR = 1.15;

function fmtMmSs(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return "—";
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function fmtOffset(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return "—";
  return `${sec > 0 ? "+" : ""}${sec.toFixed(1)}s`;
}

function formatReportDate(includeTime = false): string {
  const now = new Date();
  const datePart = now.toISOString().slice(0, 10);
  if (!includeTime) return datePart;
  const hh = String(now.getUTCHours()).padStart(2, "0");
  const mm = String(now.getUTCMinutes()).padStart(2, "0");
  return `${datePart} ${hh}:${mm} UTC`;
}

function roleBadgeClass(roleTag: string): string {
  const r = roleTag.toLowerCase();
  if (r.includes("slayer")) return "bg-rose-500/15 text-[#fda4af] border-rose-400/40";
  if (r.includes("anchor")) return "bg-sky-500/15 text-[#7dd3fc] border-sky-400/40";
  if (r.includes("entry")) return "bg-amber-500/15 text-[#fde68a] border-amber-400/40";
  if (r.includes("support") || r.includes("utility")) return "bg-emerald-500/15 text-[#6ee7b7] border-emerald-400/40";
  return "bg-white/10 text-[#d1d5db] border-white/20";
}

function shortRole(roleTag: string): string {
  const r = roleTag.toLowerCase();
  if (r.includes("slayer")) return "Slayer";
  if (r.includes("anchor")) return "Anchor";
  if (r.includes("entry")) return "Entry";
  if (r.includes("support")) return "Support";
  return "Flex";
}

export function buildPdfDocumentTitle(opts: {
  preset: PdfReportPreset;
  kind: "session" | "match";
  label?: string;
  team?: string;
  opp?: string;
}): string {
  const raw = `PRISM-${opts.team ?? "Team"}-vs-${opts.opp ?? "Opp"}-${opts.label ?? opts.kind}-${opts.preset === "one_page" ? "1Page" : "Full"}-Debrief`;
  return raw.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
}

export function triggerDebriefPdfPrint(title: string): void {
  const prevTitle = document.title;
  document.title = title;
  try {
    window.print();
  } finally {
    setTimeout(() => {
      document.title = prevTitle;
    }, 300);
  }
}

export const DebriefPrintReport: React.FC<DebriefPrintReportProps> = ({
  preset,
  kind,
  sessionDebrief,
  sessionMeta,
  reviews = [],
  matchDebrief,
  utilityAnalysis,
}) => {
  const debriefTeamBrief =
    kind === "session" ? sessionDebrief?.teamBrief : matchDebrief?.teamBrief;
  const playerCards: RosterPlayerDebriefCard[] =
    (kind === "session" ? sessionDebrief?.playerCards : matchDebrief?.playerCards) ?? [];

  if (!debriefTeamBrief) return null;

  const focusLabel =
    (kind === "session" ? sessionDebrief?.focusTeamLabel : matchDebrief?.focusTeamLabel) ??
    debriefTeamBrief.focusTeamLabel;
  const oppLabel =
    (kind === "session" ? sessionDebrief?.opponentTeamLabel : matchDebrief?.opponentTeamLabel) ??
    debriefTeamBrief.opponentTeamLabel;

  const titleText =
    kind === "session"
      ? sessionMeta?.label ?? `Scrim coaching report · ${focusLabel} vs ${oppLabel}`
      : matchDebrief?.headline ?? `Match coaching report · ${focusLabel} vs ${oppLabel}`;

  const durationSec =
    matchDebrief && Number.isFinite(matchDebrief.durationMs)
      ? Math.round(matchDebrief.durationMs / 1000)
      : null;

  const subtitleText =
    kind === "session" && sessionDebrief
      ? `${sessionMeta?.date ?? ""} · ${sessionDebrief.mapsCount} Maps (${sessionDebrief.wins}W–${sessionDebrief.losses}L${sessionDebrief.draws ? `–${sessionDebrief.draws}D` : ""}) · Focus: ${sessionDebrief.focusIgn}`
      : matchDebrief
        ? `Map: ${matchDebrief.mapName} · Duration ${fmtMmSs(durationSec)} · Goal: ${matchDebrief.nextSessionGoal}`
        : "";

  const topStrengths =
    kind === "session"
      ? sessionDebrief?.whatWorked ?? []
      : matchDebrief?.whatWorked.map((w) => ({ title: w.title, detail: w.detail, metric: w.metric })) ?? [];

  const topFocusNext =
    kind === "session"
      ? sessionDebrief?.focusNext.map((f) => ({
          title: f.title,
          detail: f.tip,
          metric: f.metricText,
        })) ?? []
      : matchDebrief?.toFix.map((f) => ({ title: f.title, detail: f.detail, metric: f.metric })) ?? [];

  const avgRatingDisplay =
    kind === "session" && sessionDebrief
      ? sessionDebrief.kpis.rating.toFixed(2)
      : playerCards.length > 0
        ? (playerCards.reduce((s, p) => s + p.rating, 0) / playerCards.length).toFixed(2)
        : "1.00";

  const hillPerMapSec =
    kind === "session"
      ? sessionDebrief?.kpis.hillTimeSecPerMap ?? null
      : matchDebrief?.quickFacts.hillTimeSec !== undefined &&
          Number.isFinite(Number(matchDebrief.quickFacts.hillTimeSec))
        ? Number(matchDebrief.quickFacts.hillTimeSec)
        : null;

  const isOnePage = preset === "one_page";
  const manyPlayers = playerCards.length >= 7;

  if (isOnePage) {
    return (
      <div className="print-report-sheet bg-[#08090a] text-[#f4f5f7] space-y-2.5 text-[9.5px] leading-snug p-3">
        {/* Compact Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/20 pb-1.5">
          <div className="min-w-0">
            <div className="text-[8.5px] font-semibold tracking-wide text-[#e2ff70]">
              PRISM · 1-page scrim sheet ({focusLabel} vs {oppLabel})
            </div>
            <h1 className="text-[14px] font-bold text-[#f4f5f7] leading-snug break-words">{titleText}</h1>
            <div className="text-[9px] text-[#c5cbd6] break-words">{subtitleText}</div>
          </div>
          <div className="text-right font-mono shrink-0">
            <div className="text-[11px] font-bold text-[#f4f5f7]">
              {debriefTeamBrief.verdictTitle}
            </div>
            <div className="text-[8.5px] text-[#a0a6b2]">
              {formatReportDate(false)} · Custom competitive
            </div>
          </div>
        </div>

        {/* 7-Box KPI Ribbon (separate Hill/Map vs Traded cleanly) */}
        <div className="grid grid-cols-7 gap-1.5">
          {[
            { k: "Team MR", v: avgRatingDisplay, s: "1.00 = avg", cls: "text-[#d4ff3b]" },
            {
              k: "Team K/D",
              v: debriefTeamBrief.teamKd.toFixed(2),
              s: `Opp ${debriefTeamBrief.oppKd.toFixed(2)}`,
              cls: debriefTeamBrief.teamKd >= 1 ? "text-[#e2ff70]" : "text-[#fde68a]",
            },
            {
              k: "Dmg / map",
              v: `${Math.round(debriefTeamBrief.teamAdr)}`,
              s: `Opp ${Math.round(debriefTeamBrief.oppAdr)}`,
              cls: "text-[#f4f5f7]",
            },
            {
              k: hillPerMapSec !== null ? "Hill / map" : "Traded %",
              v: hillPerMapSec !== null ? fmtMmSs(hillPerMapSec) : `${debriefTeamBrief.deathsTradedPct}%`,
              s:
                hillPerMapSec !== null
                  ? "HP objective"
                  : `${debriefTeamBrief.teamTrades} trades`,
              cls: "text-[#7dd3fc]",
            },
            {
              k: "Rot faster",
              v: debriefTeamBrief.rotFasterPct !== null ? `${debriefTeamBrief.rotFasterPct}%` : "—",
              s: debriefTeamBrief.rotLatePct !== null ? `${debriefTeamBrief.rotLatePct}% late` : "Non-HP",
              cls: (debriefTeamBrief.rotFasterPct ?? 50) >= 55 ? "text-[#e2ff70]" : "text-[#fde68a]",
            },
            {
              k: "Util eff",
              v: `${debriefTeamBrief.utilityPressurePct}%`,
              s: `${debriefTeamBrief.utilityVoidPct}% void`,
              cls: debriefTeamBrief.utilityVoidPct >= VOID_WARN_PCT ? "text-[#fda4af]" : "text-[#e2ff70]",
            },
            {
              k: "Map ctrl",
              v: debriefTeamBrief.mapControlPct !== null ? `${debriefTeamBrief.mapControlPct}%` : "—",
              s:
                debriefTeamBrief.spawnFavorPct !== null
                  ? `Spawn ${debriefTeamBrief.spawnFavorPct}%`
                  : `Traded ${debriefTeamBrief.deathsTradedPct}%`,
              cls: "text-[#7dd3fc]",
            },
          ].map((b) => (
            <div key={b.k} className="rounded border border-white/15 bg-[#101214] px-1.5 py-1">
              <div className="text-[7.5px] font-mono font-medium text-[#a0a6b2]">{b.k}</div>
              <div className={`text-[12px] font-bold font-mono tabular-nums ${b.cls}`}>{b.v}</div>
              <div className="text-[7.5px] font-mono text-[#c5cbd6]">{b.s}</div>
            </div>
          ))}
        </div>

        {/* Team Synthesis Strip */}
        <div className="grid grid-cols-12 gap-1.5">
          <div className="col-span-5 space-y-1">
            {debriefTeamBrief.standoutPlayer && (
              <div className="rounded border border-[#d4ff3b]/40 bg-[#d4ff3b]/10 px-2 py-1">
                <div className="flex items-center justify-between gap-2 text-[8px] font-semibold text-[#f0ffba]">
                  <span>Standout · {shortRole(debriefTeamBrief.standoutPlayer.roleTag)}</span>
                  <span className="font-mono shrink-0">{debriefTeamBrief.standoutPlayer.metric}</span>
                </div>
                <div className="text-[9px] font-semibold text-[#f4f5f7] break-words">
                  {debriefTeamBrief.standoutPlayer.headline}
                </div>
              </div>
            )}
            {debriefTeamBrief.needsImprovementPlayer && (
              <div className="rounded border border-amber-400/40 bg-amber-500/12 px-2 py-1">
                <div className="flex items-center justify-between gap-2 text-[8px] font-semibold text-[#fde68a]">
                  <span>Watchlist · {shortRole(debriefTeamBrief.needsImprovementPlayer.roleTag)}</span>
                  <span className="font-mono shrink-0">{debriefTeamBrief.needsImprovementPlayer.metric}</span>
                </div>
                <div className="text-[9px] font-semibold text-[#f4f5f7] break-words">
                  {debriefTeamBrief.needsImprovementPlayer.headline}
                </div>
              </div>
            )}
          </div>

          <div className="col-span-7 grid grid-cols-2 gap-1.5">
            <div className="rounded border border-white/15 bg-[#101214] px-2 py-1 space-y-0.5">
              <div className="text-[8px] font-semibold text-[#d4ff3b]">Team worked</div>
              {topStrengths.slice(0, 2).map((w, i) => (
                <div key={i} className="text-[8.5px] text-[#f4f5f7] break-words">
                  <span className="font-semibold">+ {w.title}</span>
                  {w.metric ? ` (${w.metric})` : ""}
                </div>
              ))}
              {debriefTeamBrief.rotationVerdict && (
                <div className="text-[8px] text-[#c5cbd6] break-words">{debriefTeamBrief.rotationVerdict}</div>
              )}
            </div>
            <div className="rounded border border-white/15 bg-[#101214] px-2 py-1 space-y-0.5">
              <div className="text-[8px] font-semibold text-[#fde68a]">Team focus next</div>
              {topFocusNext.slice(0, 2).map((f, i) => (
                <div key={i} className="text-[8.5px] text-[#f4f5f7] break-words">
                  <span className="font-semibold">! {f.title}</span>
                </div>
              ))}
              {debriefTeamBrief.utilityVerdict && (
                <div className="text-[8px] text-[#c5cbd6] break-words">{debriefTeamBrief.utilityVerdict}</div>
              )}
            </div>
          </div>
        </div>

        {/* Dense Player Cards Grid */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[8.5px] font-semibold text-[#f4f5f7] border-b border-white/20 pb-0.5">
            <span>Roster breakdown &amp; roles ({focusLabel} · {playerCards.length} players)</span>
            <span className="font-normal text-[#a0a6b2]">
              Dmg/map · Trades · Iso% · Rot/FB · NG/Sprint · Top pro &amp; fix
            </span>
          </div>
          <div className={`grid ${manyPlayers ? "grid-cols-3" : "grid-cols-2"} gap-1.5`}>
            {playerCards.map((pc) => (
              <div
                key={pc.playerId}
                className={`pr-card rounded border px-2 py-1.5 space-y-1 ${
                  pc.isStandout
                    ? "border-[#d4ff3b]/50 bg-[#141a10]"
                    : pc.needsFocus
                      ? "border-amber-400/50 bg-[#1a160f]"
                      : "border-white/15 bg-[#101214]"
                }`}
              >
                <div className="flex items-start justify-between gap-1">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 flex-wrap">
                      <span className="text-[10.5px] font-bold text-[#f4f5f7] break-words">{pc.ign}</span>
                      <span className={`px-1 py-[1px] rounded border text-[7.5px] font-mono font-semibold ${roleBadgeClass(pc.roleTag)}`}>
                        {shortRole(pc.roleTag)}
                      </span>
                      {pc.isStandout && (
                        <span className="px-1 py-[1px] rounded bg-[#d4ff3b] text-[#08090a] text-[7px] font-mono font-bold">
                          MVP
                        </span>
                      )}
                      {pc.needsFocus && (
                        <span className="px-1 py-[1px] rounded bg-amber-400 text-[#08090a] text-[7px] font-mono font-bold">
                          Focus
                        </span>
                      )}
                    </div>
                    <div className="text-[8px] text-[#c5cbd6] break-words">
                      {pc.maps}m{pc.topWeapon ? ` · ${pc.topWeapon}` : ""}
                      {pc.hillTimeSec > 0 ? ` · Hill ${fmtMmSs(pc.hillTimeSec)}` : ""}
                      {pc.avgTtkMs !== null ? ` · ${Math.round(pc.avgTtkMs)}ms` : ""}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0 leading-none">
                    <div
                      className={`text-[11px] font-bold ${
                        pc.rating >= 1.12
                          ? "text-[#d4ff3b]"
                          : pc.rating < 0.9
                            ? "text-[#fda4af]"
                            : "text-[#f4f5f7]"
                      }`}
                    >
                      {pc.rating.toFixed(2)}
                    </div>
                    <div className="text-[8px] text-[#c5cbd6] mt-0.5">
                      {pc.kills}/{pc.deaths} ({pc.kd.toFixed(2)})
                    </div>
                  </div>
                </div>

                {/* Dense 5-Stat Strip */}
                <div className="grid grid-cols-5 gap-1 text-[7.5px] font-mono tabular-nums bg-[#171a1f] rounded px-1 py-0.5 text-center border border-white/10">
                  <div>
                    <div className="text-[#a0a6b2]">Dmg</div>
                    <div className="font-bold text-[#f4f5f7]">{Math.round(pc.dmgPerMap)}</div>
                  </div>
                  <div>
                    <div className="text-[#a0a6b2]">Trd</div>
                    <div className="font-bold text-[#6ee7b7]">{pc.trades} ({pc.deathsTradedPct ?? 0}%)</div>
                  </div>
                  <div>
                    <div className="text-[#a0a6b2]">Iso</div>
                    <div className={`font-bold ${pc.untradedIsolatedPct >= 45 ? "text-[#fda4af]" : "text-[#f4f5f7]"}`}>
                      {pc.untradedIsolatedPct}%
                    </div>
                  </div>
                  <div>
                    <div className="text-[#a0a6b2]">{pc.rotTotal > 0 ? "Late" : "FB/FD"}</div>
                    <div className="font-bold text-[#f4f5f7]">
                      {pc.rotTotal > 0 ? `${pc.rotLatePct ?? 0}%` : `${pc.firstBloods}/${pc.firstDeaths}`}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#a0a6b2]">NG/Spr</div>
                    <div className="font-bold text-[#f4f5f7]">{pc.noGunDeaths}/{pc.caughtSprintingPct}%</div>
                  </div>
                </div>

                {/* Top Pro + Top Con (no truncate clipping) */}
                <div className="space-y-0.5 text-[8px]">
                  {pc.pros[0] && (
                    <div className="rounded bg-[#d4ff3b]/10 border border-[#d4ff3b]/35 px-1.5 py-0.5 text-[#f0ffba] break-words">
                      <span className="font-semibold">+ {pc.pros[0].title}</span>
                      {pc.pros[0].metric ? ` [${pc.pros[0].metric}]` : ""}
                    </div>
                  )}
                  {(pc.cons[0] || pc.focusNext[0]) && (
                    <div className="rounded bg-amber-500/12 border border-amber-400/35 px-1.5 py-0.5 text-[#fde68a] break-words">
                      <span className="font-semibold">! {(pc.cons[0] ?? pc.focusNext[0]).title}</span>
                      {(pc.cons[0] ?? pc.focusNext[0]).metric ? ` [${(pc.cons[0] ?? pc.focusNext[0]).metric}]` : ""}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer Map Log Line */}
        {kind === "session" && sessionDebrief && sessionDebrief.mapByMap.length > 0 && (
          <div className="rounded border border-white/15 bg-[#101214] px-2 py-1 text-[8px] font-mono text-[#c5cbd6] flex flex-wrap gap-x-3 gap-y-0.5">
            <span className="font-bold text-[#f4f5f7]">Maps:</span>
            {sessionDebrief.mapByMap.map((m) => (
              <span key={m.replayId}>
                {m.mapName} ({m.mode.toUpperCase()}){" "}
                <strong
                  className={
                    m.outcome === "W"
                      ? "text-[#e2ff70]"
                      : m.outcome === "L"
                        ? "text-[#fda4af]"
                        : "text-[#c5cbd6]"
                  }
                >
                  {m.outcome} {m.scoreLabel}
                </strong>
              </span>
            ))}
          </div>
        )}
      </div>
    );
  }

  // FULL COMPREHENSIVE REPORT
  return (
    <div className="print-report-sheet bg-[#08090a] text-[#f4f5f7] space-y-2.5 text-[9.5px] leading-snug p-3">
      {/* Page 1: Executive Header + Team Intelligence + Map/Match Tables */}
      <div className="space-y-2">
        <div className="flex items-start justify-between gap-3 border-b border-white/20 pb-1.5">
          <div className="min-w-0">
            <div className="text-[8.5px] font-semibold tracking-wide text-[#e2ff70]">
              PRISM · Full scrim &amp; match debrief ({focusLabel} vs {oppLabel})
            </div>
            <h1 className="text-[15px] font-bold text-[#f4f5f7] break-words">{titleText}</h1>
            <div className="text-[9px] text-[#c5cbd6] break-words">{subtitleText}</div>
          </div>
          <div className="text-right font-mono shrink-0">
            <div className="text-[11px] font-bold text-[#f4f5f7]">{debriefTeamBrief.verdictTitle}</div>
            <div className="text-[8px] text-[#a0a6b2]">Generated {formatReportDate(true)}</div>
          </div>
        </div>

        {/* Team Strip + Mechanics */}
        <div className="grid grid-cols-6 gap-1.5">
          {[
            {
              k: "Team rating",
              v: avgRatingDisplay,
              s:
                sessionDebrief?.kpis.ratingDelta !== undefined && sessionDebrief.kpis.ratingDelta !== null
                  ? `${sessionDebrief.kpis.ratingDelta >= 0 ? "+" : ""}${sessionDebrief.kpis.ratingDelta.toFixed(2)} vs base`
                  : "1.00 = lobby",
            },
            {
              k: "K/D (opp)",
              v: `${debriefTeamBrief.teamKd.toFixed(2)} (${debriefTeamBrief.oppKd.toFixed(2)})`,
              s:
                kind === "session" && sessionDebrief
                  ? `${sessionDebrief.kpis.kills}K / ${sessionDebrief.kpis.deaths}D`
                  : `Trades ${debriefTeamBrief.teamTrades}`,
            },
            {
              k: "Dmg / map",
              v: `${Math.round(debriefTeamBrief.teamAdr)}`,
              s: `Opp ${Math.round(debriefTeamBrief.oppAdr)}`,
            },
            {
              k: "Hill / map",
              v: fmtMmSs(hillPerMapSec),
              s: debriefTeamBrief.mapControlPct !== null ? `Ctrl ${debriefTeamBrief.mapControlPct}%` : "Map control",
            },
            {
              k: "Traded / Iso",
              v: `${debriefTeamBrief.deathsTradedPct}% / ${debriefTeamBrief.untradedIsolatedPct}%`,
              s: `Sprint ${debriefTeamBrief.caughtSprintingPct}% · NG ${debriefTeamBrief.noGunDeaths}`,
            },
            {
              k: "Mechanics",
              v:
                kind === "session" && sessionDebrief?.mechanics
                  ? `${sessionDebrief.mechanics.slidesPerMap.toFixed(0)} sld / ${sessionDebrief.mechanics.jumpsPerMap.toFixed(0)} jmp`
                  : "Combat pace",
              s:
                kind === "session" && sessionDebrief?.mechanics?.avgTtkMs
                  ? `${Math.round(sessionDebrief.mechanics.avgTtkMs)}ms TTK · ${sessionDebrief.mechanics.avgBulletsToKill ?? "—"} BTK`
                  : `${debriefTeamBrief.operatorKills} OP kills`,
            },
          ].map((b) => (
            <div key={b.k} className="rounded border border-white/15 bg-[#101214] px-2 py-1">
              <div className="text-[7.5px] font-mono font-medium text-[#a0a6b2]">{b.k}</div>
              <div className="text-[11px] font-bold font-mono text-[#f4f5f7] tabular-nums">{b.v}</div>
              <div className="text-[7.5px] text-[#c5cbd6] break-words">{b.s}</div>
            </div>
          ))}
        </div>

        {/* 4 Team Pillars */}
        <div className="grid grid-cols-4 gap-1.5">
          <div className="pr-card rounded border border-white/15 bg-[#101214] p-2 space-y-0.5">
            <div className="flex justify-between gap-2 text-[8px] font-mono font-semibold text-[#e2ff70]">
              <span>Teamfight</span>
              <span>{debriefTeamBrief.teamKd.toFixed(2)} K/D</span>
            </div>
            <div className="text-[8.5px] font-mono text-[#c5cbd6]">
              <div>Trades: {debriefTeamBrief.teamTrades} ({debriefTeamBrief.deathsTradedPct}%)</div>
              <div>Isolated: {debriefTeamBrief.untradedIsolatedPct}% · Sprint: {debriefTeamBrief.caughtSprintingPct}%</div>
              <div>No-gun deaths: {debriefTeamBrief.noGunDeaths}</div>
            </div>
          </div>

          <div className="pr-card rounded border border-white/15 bg-[#101214] p-2 space-y-0.5">
            <div className="flex justify-between gap-2 text-[8px] font-mono font-semibold text-[#fde68a]">
              <span>Rotations</span>
              <span>{debriefTeamBrief.rotFasterPct !== null ? `${debriefTeamBrief.rotFasterPct}% faster` : "N/A"}</span>
            </div>
            <div className="text-[8.5px] font-mono text-[#c5cbd6]">
              <div>1st: {fmtOffset(debriefTeamBrief.teamAvg1stArrivalSec)} vs {fmtOffset(debriefTeamBrief.oppAvg1stArrivalSec)}</div>
              <div>3rd: {fmtOffset(debriefTeamBrief.teamAvg3rdArrivalSec)} vs {fmtOffset(debriefTeamBrief.oppAvg3rdArrivalSec)}</div>
              <div>Late: {debriefTeamBrief.rotLatePct ?? 0}% · Died: {debriefTeamBrief.rotDiedPct ?? 0}%</div>
            </div>
          </div>

          <div className="pr-card rounded border border-white/15 bg-[#101214] p-2 space-y-0.5">
            <div className="flex justify-between gap-2 text-[8px] font-mono font-semibold text-[#fdba74]">
              <span>Utility</span>
              <span>{debriefTeamBrief.utilityPressurePct}% eff</span>
            </div>
            <div className="text-[8.5px] font-mono text-[#c5cbd6]">
              <div>Throws: {debriefTeamBrief.utilityThrowsPerMap}/m (Opp {debriefTeamBrief.oppUtilityThrowsPerMap})</div>
              <div>Void: {debriefTeamBrief.utilityVoidPct}% (Opp {debriefTeamBrief.oppUtilityVoidPct}%)</div>
              <div>OP: {debriefTeamBrief.operatorKills}K / {debriefTeamBrief.operatorWasted}w · {debriefTeamBrief.trophyIntercepts} stops</div>
            </div>
          </div>

          <div className="pr-card rounded border border-white/15 bg-[#101214] p-2 space-y-0.5">
            <div className="flex justify-between gap-2 text-[8px] font-mono font-semibold text-[#7dd3fc]">
              <span>Map &amp; mode</span>
              <span>{debriefTeamBrief.mapControlPct !== null ? `${debriefTeamBrief.mapControlPct}% ctrl` : "—"}</span>
            </div>
            <div className="text-[8.5px] font-mono text-[#c5cbd6]">
              <div>Footprint: {debriefTeamBrief.mapControlPct ?? "—"}% vs {debriefTeamBrief.oppMapControlPct ?? "—"}%</div>
              {debriefTeamBrief.spawnFavorPct !== null && <div>HP spawns: {debriefTeamBrief.spawnFavorPct}% favor</div>}
              {(debriefTeamBrief.firstBloodsFor > 0 || debriefTeamBrief.firstBloodsAgainst > 0) && (
                <div>S&amp;D FB: {debriefTeamBrief.firstBloodsFor}-{debriefTeamBrief.firstBloodsAgainst}</div>
              )}
              {debriefTeamBrief.livesUsedFor !== null && (
                <div>Ctrl lives: {debriefTeamBrief.livesUsedFor}/{debriefTeamBrief.livesUsedAgainst ?? "—"}</div>
              )}
            </div>
          </div>
        </div>

        {/* Standout + Watchlist */}
        <div className="grid grid-cols-2 gap-1.5">
          {debriefTeamBrief.standoutPlayer && (
            <div className="pr-card rounded border border-[#d4ff3b]/40 bg-[#d4ff3b]/10 px-2.5 py-1.5">
              <div className="flex justify-between gap-2 text-[8px] font-semibold text-[#f0ffba]">
                <span>Standout MVP · {debriefTeamBrief.standoutPlayer.roleTag}</span>
                <span className="font-mono shrink-0">{debriefTeamBrief.standoutPlayer.metric}</span>
              </div>
              <div className="text-[10px] font-bold text-[#f4f5f7] break-words">{debriefTeamBrief.standoutPlayer.headline}</div>
              <div className="text-[8.5px] text-[#c5cbd6] break-words">{debriefTeamBrief.standoutPlayer.detail}</div>
            </div>
          )}
          {debriefTeamBrief.needsImprovementPlayer && (
            <div className="pr-card rounded border border-amber-400/40 bg-amber-500/12 px-2.5 py-1.5">
              <div className="flex justify-between gap-2 text-[8px] font-semibold text-[#fde68a]">
                <span>Focus watchlist · {debriefTeamBrief.needsImprovementPlayer.roleTag}</span>
                <span className="font-mono shrink-0">{debriefTeamBrief.needsImprovementPlayer.metric}</span>
              </div>
              <div className="text-[10px] font-bold text-[#f4f5f7] break-words">{debriefTeamBrief.needsImprovementPlayer.headline}</div>
              <div className="text-[8.5px] text-[#c5cbd6] break-words">{debriefTeamBrief.needsImprovementPlayer.detail}</div>
            </div>
          )}
        </div>

        {/* 9-Factor Rating Strip (Session) */}
        {kind === "session" && sessionDebrief && (
          <div className="rounded border border-white/15 bg-[#101214] px-2 py-1 space-y-1">
            <div className="flex justify-between gap-2 text-[8px] text-[#c5cbd6]">
              <span><strong className="text-[#f4f5f7]">Session verdict:</strong> {sessionDebrief.verdict.summaryLine}</span>
              {debriefTeamBrief.rotationVerdict && <span className="font-mono shrink-0">{debriefTeamBrief.rotationVerdict}</span>}
            </div>
            <div className="grid grid-cols-9 gap-1 text-center font-mono text-[8px]">
              {(
                [
                  ["Kills", sessionDebrief.kpis.ratingFactors.kills],
                  ["Dmg", sessionDebrief.kpis.ratingFactors.dmg],
                  ["Surv", sessionDebrief.kpis.ratingFactors.surv],
                  ["Ast", sessionDebrief.kpis.ratingFactors.assists],
                  ["Trades", sessionDebrief.kpis.ratingFactors.trades],
                  ["Obj", sessionDebrief.kpis.ratingFactors.obj],
                  ["Open", sessionDebrief.kpis.ratingFactors.open],
                  ["Util", sessionDebrief.kpis.ratingFactors.util],
                  ["Rot", sessionDebrief.kpis.ratingFactors.rot],
                ] as const
              ).map(([lbl, v]) => (
                <div key={lbl} className="rounded border border-white/10 bg-[#171a1f] py-0.5">
                  <div className="text-[#a0a6b2] text-[7px]">{lbl}</div>
                  <div
                    className={`font-bold ${
                      v >= RATING_PEAK_FACTOR
                        ? "text-[#e2ff70]"
                        : v < RATING_DRAG_FACTOR
                          ? "text-[#fda4af]"
                          : "text-[#f4f5f7]"
                    }`}
                  >
                    {v.toFixed(2)}×
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 3-Column Diagnostics Matrix */}
        <div className="grid grid-cols-3 gap-1.5">
          <div className="pr-card rounded border border-white/15 bg-[#101214] p-2 space-y-1">
            <div className="text-[8.5px] font-semibold text-[#e2ff70]">What worked &amp; strengths</div>
            {topStrengths.map((w, i) => (
              <div key={i} className="text-[8.5px] border-b border-white/10 pb-0.5 last:border-0">
                <div className="font-semibold text-[#f4f5f7] break-words">+ {w.title} {w.metric ? `(${w.metric})` : ""}</div>
                <div className="text-[#c5cbd6] break-words">{w.detail}</div>
              </div>
            ))}
            {debriefTeamBrief.teamStrengths.map((s, i) => (
              <div key={`ts-${i}`} className="text-[8.5px] text-[#f0ffba] break-words">
                <span className="font-semibold">+ {s.title}:</span> {s.detail}
              </div>
            ))}
          </div>

          <div className="pr-card rounded border border-white/15 bg-[#101214] p-2 space-y-1">
            <div className="text-[8.5px] font-semibold text-[#fde68a]">Focus next &amp; leaks</div>
            {topFocusNext.map((f, i) => (
              <div key={i} className="text-[8.5px] border-b border-white/10 pb-0.5 last:border-0">
                <div className="font-semibold text-[#f4f5f7] break-words">! {f.title} {f.metric ? `(${f.metric})` : ""}</div>
                <div className="text-[#c5cbd6] break-words">{f.detail}</div>
              </div>
            ))}
            {debriefTeamBrief.teamLeaks.map((l, i) => (
              <div key={`tl-${i}`} className="text-[8.5px] text-[#fda4af] break-words">
                <span className="font-semibold">! {l.title}:</span> {l.detail}
              </div>
            ))}
          </div>

          <div className="pr-card rounded border border-white/15 bg-[#101214] p-2 space-y-1">
            <div className="text-[8.5px] font-semibold text-[#f4f5f7]">Deaths, duels &amp; hill zones</div>
            {kind === "session" && sessionDebrief ? (
              <div className="space-y-1 text-[8px] font-mono">
                {sessionDebrief.whyYouDied.rows.map((r) => (
                  <div key={r.key} className="flex justify-between gap-2">
                    <span className="text-[#c5cbd6] break-words">{r.label}</span>
                    <span className="font-bold text-[#f4f5f7] shrink-0">{r.count} ({r.pct}%)</span>
                  </div>
                ))}
                <div className="border-t border-white/10 pt-1">
                  {sessionDebrief.yourFights.duels.map((d) => (
                    <div key={d.bucket} className="flex justify-between gap-2">
                      <span className="text-[#c5cbd6]">{d.bucket} duels</span>
                      <span className="font-bold text-[#f4f5f7]">{d.wins}-{d.losses} ({d.winPct}%)</span>
                    </div>
                  ))}
                </div>
                {sessionDebrief.hillPositioning && (
                  <div className="border-t border-white/10 pt-1 flex justify-between gap-2 text-[#7dd3fc] font-bold">
                    <span>Hill On/Edge/Away</span>
                    <span>{sessionDebrief.hillPositioning.onPct}% / {sessionDebrief.hillPositioning.edge8mPct}% / {sessionDebrief.hillPositioning.awayPct}%</span>
                  </div>
                )}
              </div>
            ) : matchDebrief ? (
              <div className="space-y-1 text-[8px]">
                <div className="font-semibold text-[#c5cbd6]">Key turning points:</div>
                {matchDebrief.keyMoments.map((m, idx) => (
                  <div key={idx} className="text-[#c5cbd6] break-words">
                    <span className="font-mono font-bold text-[#e2ff70]">[{m.timeLabel}]</span> {m.title}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        {/* Map-by-Map Table (Session) or Leaderboard + Utility (Single Match) */}
        {kind === "session" && sessionDebrief && sessionDebrief.mapByMap.length > 0 && (
          <div className="rounded border border-white/15 bg-[#101214] overflow-hidden">
            <div className="bg-[#171a1f] px-2 py-1 text-[8.5px] font-semibold text-[#f4f5f7] border-b border-white/15">
              Map-by-map breakdown &amp; rotation timing
            </div>
            <table className="w-full text-[8px] text-left border-collapse">
              <thead>
                <tr className="border-b border-white/15 text-[#a0a6b2] font-mono">
                  <th className="py-1 px-2">Map</th>
                  <th className="py-1 px-1.5">Mode</th>
                  <th className="py-1 px-1.5">Score</th>
                  <th className="py-1 px-1.5 text-right">MR</th>
                  <th className="py-1 px-1.5 text-right">K/D</th>
                  <th className="py-1 px-1.5 text-right">Dmg</th>
                  <th className="py-1 px-1.5 text-right">Hill / ADR</th>
                  <th className="py-1 px-2">Rotations / factors</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10 font-mono tabular-nums text-[#f4f5f7]">
                {sessionDebrief.mapByMap.map((m) => (
                  <tr key={m.replayId}>
                    <td className="py-1 px-2 font-sans font-semibold">{m.mapName}</td>
                    <td className="py-1 px-1.5 font-sans text-[#c5cbd6]">{m.mode.toUpperCase()}</td>
                    <td
                      className={`py-1 px-1.5 font-bold ${
                        m.outcome === "W"
                          ? "text-[#e2ff70]"
                          : m.outcome === "L"
                            ? "text-[#fda4af]"
                            : "text-[#c5cbd6]"
                      }`}
                    >
                      {m.outcome} {m.scoreLabel}
                    </td>
                    <td className="py-1 px-1.5 text-right font-bold">{m.rating.toFixed(2)}</td>
                    <td className="py-1 px-1.5 text-right">{m.kills}/{m.deaths}</td>
                    <td className="py-1 px-1.5 text-right">{Math.round(m.damage)}</td>
                    <td className="py-1 px-1.5 text-right">
                      {m.hillTimeSec !== null
                        ? fmtMmSs(m.hillTimeSec)
                        : m.sndAdr !== null && Number.isFinite(m.sndAdr)
                          ? `${Math.round(m.sndAdr)} ADR`
                          : "—"}
                    </td>
                    <td className="py-1 px-2 text-[7.5px] font-sans text-[#c5cbd6]">
                      {m.totalRotations > 0 && (
                        <span className="mr-1.5 font-mono">
                          Rot {m.totalRotations - m.lateCount}/{m.totalRotations} on time
                        </span>
                      )}
                      {m.strongestFactor && <span className="text-[#e2ff70] mr-1">+{m.strongestFactor}</span>}
                      {m.weakestFactor && <span className="text-[#fda4af]">-{m.weakestFactor}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {kind === "match" && matchDebrief && (
          <div className="grid grid-cols-12 gap-1.5">
            <div className="col-span-7 rounded border border-white/15 bg-[#101214] overflow-hidden">
              <div className="bg-[#171a1f] px-2 py-1 text-[8px] font-semibold text-[#f4f5f7] border-b border-white/15">
                Match rating leaderboard (1.00 = lobby avg)
              </div>
              <table className="w-full text-[8px] text-left font-mono text-[#f4f5f7]">
                <thead>
                  <tr className="border-b border-white/10 text-[#a0a6b2]">
                    <th className="py-0.5 px-1.5">#</th>
                    <th className="py-0.5 px-1.5 font-sans">Player</th>
                    <th className="py-0.5 px-1 text-right">Eff K/D</th>
                    <th className="py-0.5 px-1 text-right">Gun</th>
                    <th className="py-0.5 px-1 text-right">Obj</th>
                    <th className="py-0.5 px-1.5 text-right">MR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {matchDebrief.ratingSummary.players.map((rp) => (
                    <tr key={rp.playerId}>
                      <td className="py-0.5 px-1.5 text-[#a0a6b2]">{rp.rank}</td>
                      <td
                        className={`py-0.5 px-1.5 font-sans font-semibold ${
                          rp.team === matchDebrief.focusTeam ? "text-[#e2ff70]" : "text-[#fda4af]"
                        }`}
                      >
                        {rp.ign}
                      </td>
                      <td className="py-0.5 px-1 text-right">{rp.effectiveKills}/{rp.deaths}</td>
                      <td className="py-0.5 px-1 text-right">{rp.components.gunfight.toFixed(2)}</td>
                      <td className="py-0.5 px-1 text-right">{rp.components.objective.toFixed(2)}</td>
                      <td className="py-0.5 px-1.5 text-right font-bold">{rp.rating.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {utilityAnalysis && (
              <div className="col-span-5 rounded border border-white/15 bg-[#101214] overflow-hidden">
                <div className="bg-[#171a1f] px-2 py-1 text-[8px] font-semibold text-[#f4f5f7] border-b border-white/15">
                  Utility &amp; operator prop usage
                </div>
                <table className="w-full text-[7.5px] text-left font-mono text-[#f4f5f7]">
                  <thead>
                    <tr className="border-b border-white/10 text-[#a0a6b2]">
                      <th className="py-0.5 px-1.5 font-sans">Player</th>
                      <th className="py-0.5 px-1 text-right">Prop</th>
                      <th className="py-0.5 px-1 text-right">Util</th>
                      <th className="py-0.5 px-1.5 text-right">OP K</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {[...utilityAnalysis.players]
                      .sort((a, b) => (b.propScore ?? 0) - (a.propScore ?? 0))
                      .slice(0, 10)
                      .map((u) => (
                        <tr key={u.playerId}>
                          <td className="py-0.5 px-1.5 font-sans break-words">{u.ign}</td>
                          <td className="py-0.5 px-1 text-right font-bold">{u.propScore ?? 0}</td>
                          <td className="py-0.5 px-1 text-right">{u.lethalTacticalTotal ?? u.throwsTotal}</td>
                          <td className="py-0.5 px-1.5 text-right">{u.operatorKills ?? 0}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Page 2+: Full Individual Roster Debriefs */}
      {playerCards.length > 0 && (
        <div className="pr-page-break space-y-2">
          <div className="flex items-center justify-between gap-2 border-b border-white/20 pb-1 [break-after:avoid]">
            <div>
              <h2 className="text-[12px] font-bold text-[#f4f5f7]">
                Full roster individual debriefs — roles, telemetry, pros, cons &amp; drills ({focusLabel} · {playerCards.length})
              </h2>
            </div>
            <span className="text-[8px] font-mono text-[#a0a6b2] shrink-0">All players · zero POV switching required</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {playerCards.map((pc) => {
              const seen = new Set<string>();
              const allConsAndDrills = [...pc.cons, ...pc.focusNext].filter((it) => {
                const k = `${it.title.trim().toLowerCase()}|${it.metric ?? ""}`;
                if (seen.has(k)) return false;
                seen.add(k);
                return true;
              });

              return (
                <div
                  key={pc.playerId}
                  className={`pr-card rounded border p-2 space-y-1.5 ${
                    pc.isStandout
                      ? "border-[#d4ff3b]/50 bg-[#141a10]"
                      : pc.needsFocus
                        ? "border-amber-400/50 bg-[#1a160f]"
                        : "border-white/15 bg-[#101214]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-1.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1 flex-wrap">
                        <span className="text-[11px] font-bold text-[#f4f5f7] break-words">{pc.ign}</span>
                        <span className={`px-1.5 py-[1px] rounded border text-[7.5px] font-mono font-semibold ${roleBadgeClass(pc.roleTag)}`}>
                          {pc.roleTag}
                        </span>
                        {pc.isStandout && (
                          <span className="px-1 py-[1px] rounded bg-[#d4ff3b] text-[#08090a] text-[7px] font-mono font-bold">
                            Standout
                          </span>
                        )}
                        {pc.needsFocus && (
                          <span className="px-1 py-[1px] rounded bg-amber-400 text-[#08090a] text-[7px] font-mono font-bold">
                            Focus target
                          </span>
                        )}
                      </div>
                      <div className="text-[8px] text-[#c5cbd6]">
                        {pc.maps} map{pc.maps > 1 ? "s" : ""}
                        {pc.topWeapon ? ` · ${pc.topWeapon}` : ""}
                        {pc.hillTimeSec > 0 ? ` · Hill ${fmtMmSs(pc.hillTimeSec)}/m` : ""}
                        {pc.avgTtkMs !== null ? ` · ${Math.round(pc.avgTtkMs)}ms TTK` : ""}
                        {` · ${pc.slides} sld / ${pc.jumps} jmp`}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0 leading-tight">
                      <div
                        className={`text-[12px] font-bold ${
                          pc.rating >= 1.12
                            ? "text-[#d4ff3b]"
                            : pc.rating < 0.9
                              ? "text-[#fda4af]"
                              : "text-[#f4f5f7]"
                        }`}
                      >
                        {pc.rating.toFixed(2)} MR
                      </div>
                      <div className="text-[8.5px] text-[#c5cbd6]">
                        {pc.kills}/{pc.deaths}/{pc.assists} ({pc.kd.toFixed(2)})
                      </div>
                    </div>
                  </div>

                  {/* Full 6-Cell Stat Strip */}
                  <div className="grid grid-cols-6 gap-1 text-[7.5px] font-mono tabular-nums bg-[#171a1f] border border-white/10 rounded px-1 py-1 text-center text-[#f4f5f7]">
                    <div>
                      <div className="text-[#a0a6b2]">Dmg/m</div>
                      <div className="font-bold">{Math.round(pc.dmgPerMap)}</div>
                    </div>
                    <div>
                      <div className="text-[#a0a6b2]">Trd</div>
                      <div className="font-bold text-[#6ee7b7]">{pc.trades} ({pc.deathsTradedPct ?? 0}%)</div>
                    </div>
                    <div>
                      <div className="text-[#a0a6b2]">Iso</div>
                      <div className={`font-bold ${pc.untradedIsolatedPct >= 45 ? "text-[#fda4af]" : ""}`}>{pc.untradedIsolatedPct}%</div>
                    </div>
                    <div>
                      <div className="text-[#a0a6b2]">Util</div>
                      <div className="font-bold">{pc.utilityPressurePct !== null ? `${pc.utilityPressurePct}%` : "—"} ({pc.utilityThrows})</div>
                    </div>
                    <div>
                      <div className="text-[#a0a6b2]">{pc.rotTotal > 0 ? "Late" : "FB/FD"}</div>
                      <div className="font-bold">{pc.rotTotal > 0 ? `${pc.rotLatePct ?? 0}%` : `${pc.firstBloods}/${pc.firstDeaths}`}</div>
                    </div>
                    <div>
                      <div className="text-[#a0a6b2]">Spr/NG</div>
                      <div className="font-bold">{pc.caughtSprintingPct}% / {pc.noGunDeaths}</div>
                    </div>
                  </div>

                  <div className="text-[7.5px] font-mono text-[#c5cbd6] flex justify-between gap-2">
                    <span>Duels &lt;10m: <strong>{pc.duels.closePct ?? "—"}%</strong> · 10–25m: <strong>{pc.duels.midPct ?? "—"}%</strong> · &gt;25m: <strong>{pc.duels.longPct ?? "—"}%</strong></span>
                    {pc.mapControlPct !== null && <span>Ctrl: <strong>{pc.mapControlPct}%</strong></span>}
                  </div>

                  {/* All Pros & What Worked */}
                  <div className="space-y-0.5">
                    <div className="text-[7.5px] font-mono font-semibold text-[#e2ff70]">Pros &amp; what worked</div>
                    {pc.pros.map((item, idx) => (
                      <div key={idx} className="rounded border border-[#d4ff3b]/35 bg-[#d4ff3b]/10 px-1.5 py-0.5 text-[8px]">
                        <div className="flex justify-between gap-1 font-semibold text-[#f0ffba]">
                          <span className="break-words">+ {item.title}</span>
                          {item.metric && <span className="font-mono shrink-0">{item.metric}</span>}
                        </div>
                        <div className="text-[#c5cbd6] leading-tight break-words">{item.detail}</div>
                      </div>
                    ))}
                  </div>

                  {/* ALL Cons & Focus Next Drills (no .slice(0,5) cap!) */}
                  <div className="space-y-0.5">
                    <div className="text-[7.5px] font-mono font-semibold text-[#fde68a]">Cons &amp; focus next drills</div>
                    {allConsAndDrills.map((item, idx) => (
                      <div key={idx} className="rounded border border-amber-400/35 bg-amber-500/12 px-1.5 py-0.5 text-[8px]">
                        <div className="flex justify-between gap-1 font-semibold text-[#fde68a]">
                          <span className="break-words">! {item.title}</span>
                          <span className="font-mono shrink-0">
                            {item.metric ?? ""}
                            {item.clip ? ` [${item.clip.mapName} @${item.clip.timeLabel}]` : ""}
                          </span>
                        </div>
                        <div className="text-[#c5cbd6] leading-tight break-words">{item.detail}</div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Saved Reviews Footer */}
          {reviews.length > 0 && (
            <div className="pr-card rounded border border-white/15 bg-[#101214] p-2 space-y-1">
              <div className="text-[8.5px] font-semibold text-[#f4f5f7]">
                Saved coach &amp; player reviews ({reviews.length})
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {reviews.map((rev) => (
                  <div key={rev.id} className="rounded border border-white/10 bg-[#171a1f] px-2 py-1 text-[8px]">
                    <div className="flex justify-between gap-2 font-semibold text-[#f4f5f7]">
                      <span>{rev.reviewerName}</span>
                      <span className="font-mono text-[#fde68a] shrink-0">
                        {rev.stars}★ (C{rev.comms} TW{rev.teamwork} M{rev.mental} A{rev.aim})
                      </span>
                    </div>
                    {rev.notes && <div className="text-[#c5cbd6] mt-0.5 break-words">{rev.notes}</div>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
