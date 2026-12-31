import type { MatchReplayV1, TeamId } from "@codm/replay-parser";
import { analyzeCrossfires, type CrossfireAnalysis } from "./crossfire.js";
import type { MatchDebrief } from "./debrief.js";
import { detectTurningPoints, type TurningPointItem } from "./turningPoints.js";
import { analyzeUltEconomy, type UltEconomyAnalysis } from "./ultEconomy.js";

export interface CopilotJumpLink {
  label: string;
  tMs: number;
  badge: string;
}

export interface CopilotAnswer {
  intent: string;
  title: string;
  summary: string;
  bullets: string[];
  jumps: CopilotJumpLink[];
  followUps: string[];
}

export interface AskPrismContext {
  replay: MatchReplayV1;
  focusTeam: TeamId;
  usLabel?: string;
  oppLabel?: string;
  debrief?: MatchDebrief | null;
  ultEconomy?: UltEconomyAnalysis | null;
  crossfire?: CrossfireAnalysis | null;
  turningPoints?: TurningPointItem[] | null;
}

function fmtClock(tMs: number): string {
  const s = Math.max(0, Math.floor(tMs / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export const COPILOT_QUICK_PROMPTS = [
  "Why did we win or lose this map?",
  "Show the biggest turning points",
  "Who held their operator too long?",
  "Which duo had the best & worst synergy?",
  "Build a 30-min practice plan from this scrim",
] as const;

/**
 * 100% Grounded Tactical Copilot — answers natural-language coaching questions strictly from
 * real .bin telemetry, Debrief, Ult Economy, Crossfire Geometry, and Turning Points (zero hallucination).
 */
export function askPrismCopilot(question: string, ctx: AskPrismContext): CopilotAnswer {
  const q = question.trim().toLowerCase();
  const { replay, focusTeam } = ctx;
  const oppTeam: TeamId = focusTeam === 0 ? 1 : 0;
  const usLabel = ctx.usLabel ?? "Our Team";
  const oppLabel = ctx.oppLabel ?? "Opponent";
  const usScore = replay.meta.finalScore[focusTeam] ?? 0;
  const oppScore = replay.meta.finalScore[oppTeam] ?? 0;
  const won = usScore > oppScore;

  const ult = ctx.ultEconomy ?? analyzeUltEconomy(replay, { focusTeam });
  const cf = ctx.crossfire ?? analyzeCrossfires(replay);
  const tps = ctx.turningPoints ?? detectTurningPoints(replay, { focusTeam });
  const debrief = ctx.debrief ?? null;

  // 1) Practice Plan Intent
  if (q.includes("practice") || q.includes("drill") || q.includes("plan") || q.includes("tomorrow")) {
    const drills: string[] = [];
    const jumps: CopilotJumpLink[] = [];

    const usUlt = ult.teams[focusTeam];
    const usCf = cf.teamSummary[focusTeam];
    const worstHolder = ult.players
      .filter((p) => p.team === focusTeam && p.heldTooLongCount > 0)
      .sort((a, b) => b.maxHeldAt100Sec - a.maxHeldAt100Sec)[0];

    if (debrief?.toFix && debrief.toFix.length > 0) {
      const topLeak = debrief.toFix[0];
      drills.push(`Block 1 (10m) — Fix #1 Leak (${topLeak.title}): ${topLeak.detail}`);
      if (topLeak.tMs !== undefined) {
        jumps.push({ label: `Review ${topLeak.title}`, tMs: topLeak.tMs, badge: fmtClock(topLeak.tMs) });
      }
    } else {
      drills.push(`Block 1 (10m) — Opening Setup & Spacing Drill on ${replay.meta.mapName} (${replay.meta.mode.toUpperCase()}).`);
    }

    if (worstHolder) {
      const firstReady = worstHolder.readyWindows.find((w) => w.heldTooLong);
      drills.push(
        `Block 2 (10m) — Ult Tempo & Chaining: ${worstHolder.ign} held 100% ${worstHolder.operatorName} for ${Math.round(worstHolder.maxHeldAt100Sec)}s (team chained ${usUlt.chainedActivations}/${usUlt.totalActivations} pops). Practice calling 2-ult break combos on hill unlock.`,
      );
      if (firstReady) {
        jumps.push({ label: `${worstHolder.ign} 100% Hold`, tMs: firstReady.startMs, badge: fmtClock(firstReady.startMs) });
      }
    } else {
      drills.push(
        `Block 2 (10m) — Ult Chaining Reps: Pair 2 operators together on contested objectives (recorded ${usUlt.chainedActivations} chained pops in this map).`,
      );
    }

    if (usCf.stackedWarnings > 0) {
      const firstStack = cf.stackedWarnings.find((s) => s.team === focusTeam);
      drills.push(
        `Block 3 (10m) — Crossfire Spacing: Team recorded ${usCf.crossfireKills} crossfire kills (${usCf.crossfireRatePct}%) but lined up ${usCf.stackedWarnings} time${usCf.stackedWarnings === 1 ? "" : "s"} (${usCf.punishedStacks} punished). Drill 60°–110° off-angle pinch holds.`,
      );
      if (firstStack) {
        jumps.push({ label: `Stacked Peek (${firstStack.playerAIgn} & ${firstStack.playerBIgn})`, tMs: firstStack.tMs, badge: fmtClock(firstStack.tMs) });
      }
    } else {
      drills.push(
        `Block 3 (10m) — 2v2 Trade & Pinch Lab: Reinforce your ${usCf.crossfireRatePct}% crossfire kill rate and aim for >65% immediate trade conversion.`,
      );
    }

    return {
      intent: "practice_plan",
      title: `30-Minute Practice Plan — ${replay.meta.mapName} (${replay.meta.mode.toUpperCase()})`,
      summary: `Built directly from ${usLabel}'s ${usScore}–${oppScore} telemetry leaks on ${replay.meta.mapName}.`,
      bullets: drills,
      jumps: jumps.slice(0, 4),
      followUps: [
        "Show the biggest turning points",
        "Who held their operator too long?",
        "Which duo had the best & worst synergy?",
      ],
    };
  }

  // 2) Operator / Ult Economy Intent
  if (
    q.includes("ult") ||
    q.includes("operator") ||
    q.includes("streak") ||
    q.includes("held") ||
    q.includes("shutdown") ||
    q.includes("charge")
  ) {
    const usUlt = ult.teams[focusTeam];
    const oppUlt = ult.teams[oppTeam];
    const bullets: string[] = [...ult.takeaways];
    const jumps: CopilotJumpLink[] = [];

    if (ult.chargeRaceWinner) {
      jumps.push({
        label: `1st Ready: ${ult.chargeRaceWinner.ign}`,
        tMs: ult.chargeRaceWinner.firstReadyMs,
        badge: fmtClock(ult.chargeRaceWinner.firstReadyMs),
      });
    }
    for (const p of ult.players.filter((pl) => pl.team === focusTeam)) {
      const longHold = p.readyWindows.find((w) => w.heldTooLong);
      if (longHold) {
        jumps.push({
          label: `${p.ign} Held ${Math.round(longHold.durationSec)}s`,
          tMs: longHold.startMs,
          badge: fmtClock(longHold.startMs),
        });
      }
    }
    for (const sd of ult.shutdowns.slice(0, 2)) {
      jumps.push({
        label: `Shutdown: ${sd.killerIgn} → ${sd.victimIgn}`,
        tMs: Math.max(0, sd.tMs - 1500),
        badge: fmtClock(sd.tMs),
      });
    }

    if (bullets.length === 0) {
      bullets.push(
        `${usLabel} logged ${usUlt.totalActivations} operator pops (${usUlt.totalOperatorKills}K) vs ${oppLabel}'s ${oppUlt.totalActivations} pops (${oppUlt.totalOperatorKills}K).`,
      );
    }

    return {
      intent: "ult_economy",
      title: `Operator & Scorestreak Economy — ${usLabel}`,
      summary: `${usLabel}: ${usUlt.totalActivations} pops (${usUlt.totalOperatorKills}K, ${usUlt.chainedActivations} chained, ${usUlt.shutdownsEarned} shutdowns) vs ${oppLabel}: ${oppUlt.totalActivations} pops (${oppUlt.totalOperatorKills}K).`,
      bullets,
      jumps: jumps.slice(0, 5),
      followUps: [
        "Build a 30-min practice plan from this scrim",
        "Why did we win or lose this map?",
        "Show the biggest turning points",
      ],
    };
  }

  // 3) Crossfire / Duo Synergy Intent
  if (
    q.includes("duo") ||
    q.includes("synergy") ||
    q.includes("crossfire") ||
    q.includes("pinch") ||
    q.includes("trade") ||
    q.includes("stack") ||
    q.includes("pair")
  ) {
    const usDuos = cf.duos.filter((d) => d.team === focusTeam);
    const usSummary = cf.teamSummary[focusTeam];
    const best = usDuos[0];
    const worst = usDuos.length > 1 ? usDuos[usDuos.length - 1] : null;
    const bullets: string[] = [
      `Crossfire Rate: ${usSummary.crossfireKills}/${usSummary.totalKills} kills (${usSummary.crossfireRatePct}%) came from 50°–140° pinch angles.`,
    ];
    if (best) {
      bullets.push(
        `Top Duo: ${best.playerAIgn} + ${best.playerBIgn} (Synergy ${best.synergyScore} · ${Math.round(best.tradeRatePct)}% trade rate · ${best.crossfireKills} crossfires).`,
      );
    }
    if (worst) {
      bullets.push(
        `Lowest Duo: ${worst.playerAIgn} + ${worst.playerBIgn} (Synergy ${worst.synergyScore} · ${Math.round(worst.tradeRatePct)}% trade rate · ${worst.stackedWarnings} stacked warnings).`,
      );
    }
    if (usSummary.stackedWarnings > 0) {
      bullets.push(
        `Spacing Risk: ${usSummary.stackedWarnings} collinear stacked peek${usSummary.stackedWarnings === 1 ? "" : "s"} detected (${usSummary.punishedStacks} directly punished).`,
      );
    }

    const jumps: CopilotJumpLink[] = [];
    for (const c of cf.crossfires.filter((x) => x.team === focusTeam).slice(0, 3)) {
      jumps.push({
        label: `CF ${c.angleDeg}°: ${c.killerIgn} + ${c.partnerIgn}`,
        tMs: Math.max(0, c.tMs - 1500),
        badge: fmtClock(c.tMs),
      });
    }
    for (const sw of cf.stackedWarnings.filter((x) => x.team === focusTeam).slice(0, 2)) {
      jumps.push({
        label: `Stacked: ${sw.playerAIgn} & ${sw.playerBIgn}`,
        tMs: Math.max(0, sw.tMs - 1000),
        badge: fmtClock(sw.tMs),
      });
    }

    return {
      intent: "crossfire_duos",
      title: `Crossfire & Duo Synergy — ${usLabel}`,
      summary: best
        ? `${best.playerAIgn} + ${best.playerBIgn} led ${usLabel} with a ${best.synergyScore} synergy index and ${Math.round(best.tradeRatePct)}% trade rate.`
        : `${usLabel} recorded ${usSummary.crossfireKills} crossfire kills across this match.`,
      bullets,
      jumps,
      followUps: [
        "Build a 30-min practice plan from this scrim",
        "Who held their operator too long?",
        "Why did we win or lose this map?",
      ],
    };
  }

  // 4) Turning Points / Highlights Intent
  if (q.includes("turning") || q.includes("highlight") || q.includes("moment") || q.includes("clutch") || q.includes("clip")) {
    const top = tps.slice(0, 5);
    return {
      intent: "turning_points",
      title: `Top Turning Points (${tps.length} detected)`,
      summary:
        top.length > 0
          ? `Found ${tps.length} high-leverage swings on ${replay.meta.mapName} — click any timestamp below to jump straight to the fight.`
          : `No major multi-kill, clutch, or hill-break swings exceeded the turning-point threshold on this map.`,
      bullets:
        top.length > 0
          ? top.map((tp) => `${fmtClock(tp.tMs)} — ${tp.title}: ${tp.subtitle}`)
          : ["Try reviewing individual crossfire kills or operator activations below."],
      jumps: top.map((tp) => ({
        label: tp.title,
        tMs: tp.clipStartMs,
        badge: fmtClock(tp.tMs),
      })),
      followUps: [
        "Why did we win or lose this map?",
        "Who held their operator too long?",
        "Build a 30-min practice plan from this scrim",
      ],
    };
  }

  // 5) Default: Why did we win / lose? (Full Grounded Executive Diagnosis)
  const bullets: string[] = [];
  const jumps: CopilotJumpLink[] = [];

  if (debrief?.whatWorked?.[0]) {
    bullets.push(`Strength — ${debrief.whatWorked[0].title}: ${debrief.whatWorked[0].detail}`);
    if (debrief.whatWorked[0].tMs !== undefined) {
      jumps.push({
        label: debrief.whatWorked[0].title,
        tMs: debrief.whatWorked[0].tMs,
        badge: fmtClock(debrief.whatWorked[0].tMs),
      });
    }
  }
  if (debrief?.toFix && debrief.toFix.length > 0) {
    for (const leak of debrief.toFix.slice(0, 2)) {
      bullets.push(`Leak — ${leak.title}: ${leak.detail}`);
      if (leak.tMs !== undefined) {
        jumps.push({
          label: leak.title,
          tMs: leak.tMs,
          badge: fmtClock(leak.tMs),
        });
      }
    }
  }

  const usUlt = ult.teams[focusTeam];
  const oppUlt = ult.teams[oppTeam];
  bullets.push(
    `Ult Economy: ${usLabel} got ${usUlt.totalOperatorKills}K from ${usUlt.totalActivations} pops (${usUlt.shutdownsEarned} shutdowns) vs ${oppLabel}'s ${oppUlt.totalOperatorKills}K from ${oppUlt.totalActivations} pops.`,
  );

  const usCf = cf.teamSummary[focusTeam];
  bullets.push(
    `Team Geometry: ${usCf.crossfireKills} crossfire kills (${usCf.crossfireRatePct}% of team kills) and ${usCf.stackedWarnings} stacked-angle warnings.`,
  );

  if (jumps.length < 3 && tps.length > 0) {
    for (const tp of tps.slice(0, 3 - jumps.length)) {
      jumps.push({ label: tp.title, tMs: tp.clipStartMs, badge: fmtClock(tp.tMs) });
    }
  }

  return {
    intent: "loss_diagnosis",
    title: `${won ? "Win" : usScore === oppScore ? "Draw" : "Loss"} Breakdown — ${replay.meta.mapName} (${usScore}–${oppScore})`,
    summary:
      debrief?.headline ??
      `${usLabel} ${won ? "defeated" : "fell to"} ${oppLabel} ${usScore}–${oppScore} on ${replay.meta.mapName} (${replay.meta.mode.toUpperCase()}).`,
    bullets,
    jumps: jumps.slice(0, 5),
    followUps: [
      "Show the biggest turning points",
      "Who held their operator too long?",
      "Build a 30-min practice plan from this scrim",
    ],
  };
}
