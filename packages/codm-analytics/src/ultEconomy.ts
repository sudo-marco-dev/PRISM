import {
  lookupOperatorSkill,
  lookupScorestreak,
  lookupWeapon,
  type MatchReplayV1,
  type PlayerInfo,
  type TeamId,
} from "@codm/replay-parser";
import { round2, shouldIncludeBots } from "./utils.js";

export interface UltActivationWindow {
  startMs: number;
  endMs: number;
  durationMs: number;
  killsDuring: number;
  deathsDuring: number;
  wasShutdown: boolean;
  /** Teammate IGNs who popped their operator skill within ±8s of this activation */
  chainedWith: string[];
  operatorName: string;
}

export interface UltReadyWindow {
  startMs: number;
  endMs: number;
  durationSec: number;
  heldTooLong: boolean;
  endedBy: "pop" | "match_end";
}

export interface UltShutdownEvent {
  tMs: number;
  killerId: string;
  killerIgn: string;
  killerTeam: TeamId;
  victimId: string;
  victimIgn: string;
  victimTeam: TeamId;
  victimOperatorName: string;
  victimChargePct: number;
  wasActive: boolean;
}

export interface ScorestreakUsageEvent {
  tMs: number;
  itemId: number;
  name: string;
  shortLabel: string;
  cost: number;
  kills: number;
}

export interface PlayerUltEconomy {
  playerId: string;
  ign: string;
  team: TeamId;
  operatorSkillId?: number;
  operatorName: string;
  operatorShortLabel: string;
  /** True when operatorChargeTracks had telemetry samples for this player */
  hasChargeTrack: boolean;
  /** Downsampled [tMs, pct] charge curve (0..100) for rendering */
  chargeCurve: Array<[number, number]>;
  /** Downsampled [tMs, score] scorestreak progression curve */
  streakCurve: Array<[number, number]>;
  firstReadyMs: number | null;
  readyWindows: UltReadyWindow[];
  totalHeldAt100Sec: number;
  maxHeldAt100Sec: number;
  heldTooLongCount: number;
  activations: UltActivationWindow[];
  totalOperatorKills: number;
  shutdownsEarned: number;
  timesShutdown: number;
  scorestreaksUsed: ScorestreakUsageEvent[];
  peakStreakScore: number;
}

export interface TeamUltSummary {
  team: TeamId;
  totalActivations: number;
  totalOperatorKills: number;
  killsPerActivation: number;
  chainedActivations: number;
  shutdownsEarned: number;
  timesShutdown: number;
  avgHeldAt100Sec: number;
  totalHeldTooLongCount: number;
  firstReadyMs: number | null;
  firstReadyIgn: string | null;
  totalScorestreaksUsed: number;
}

export interface UltEconomyAnalysis {
  durationMs: number;
  hasChargeTelemetry: boolean;
  players: PlayerUltEconomy[];
  teams: [TeamUltSummary, TeamUltSummary];
  chargeRaceWinner: {
    team: TeamId;
    playerId: string;
    ign: string;
    operatorName: string;
    firstReadyMs: number;
  } | null;
  shutdowns: UltShutdownEvent[];
  takeaways: string[];
}

export interface AnalyzeUltEconomyOptions {
  focusTeam?: TeamId;
  includeBots?: boolean;
  /** Seconds sitting at ~100% charge before flagging "Held Too Long" (default 30s) */
  heldTooLongSec?: number;
  /** Window in ms for considering two teammate activations "chained" (default 8000ms) */
  chainWindowMs?: number;
}

function resolveDurationMs(replay: MatchReplayV1): number {
  let maxT = replay.meta.durationMs ?? 0;
  const lastTick = replay.ticks[replay.ticks.length - 1];
  if (lastTick && lastTick.tMs > maxT) maxT = lastTick.tMs;
  const lastEv = replay.events[replay.events.length - 1];
  if (lastEv && lastEv.tMs > maxT) maxT = lastEv.tMs;
  return Math.max(1000, maxT);
}

function mergeIntervals(raw: Array<[number, number]>, bridgeGapMs = 1800): Array<[number, number]> {
  if (raw.length === 0) return [];
  const sorted = [...raw].sort((a, b) => a[0] - b[0]);
  const out: Array<[number, number]> = [[sorted[0][0], sorted[0][1]]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = out[out.length - 1];
    const [s, e] = sorted[i];
    if (s <= prev[1] + bridgeGapMs) {
      prev[1] = Math.max(prev[1], e);
    } else {
      out.push([s, e]);
    }
  }
  return out;
}

function latestTupleValue(arr: Array<[number, number]>, tMs: number): number | null {
  if (arr.length === 0) return null;
  let lo = 0;
  let hi = arr.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid][0] <= tMs) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans >= 0 ? arr[ans][1] : null;
}

function downsampleCurve(
  pts: Array<[number, number]>,
  maxPoints = 120,
): Array<[number, number]> {
  if (pts.length <= maxPoints) return pts.map(([t, v]) => [t, v]);
  const out: Array<[number, number]> = [];
  const stride = (pts.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) {
    const idx = Math.min(pts.length - 1, Math.round(i * stride));
    out.push([pts[idx][0], pts[idx][1]]);
  }
  return out;
}

function formatClockSimple(tMs: number): string {
  const totalSec = Math.max(0, Math.floor(tMs / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function analyzeUltEconomy(
  replay: MatchReplayV1,
  options?: AnalyzeUltEconomyOptions,
): UltEconomyAnalysis {
  const includeBots = shouldIncludeBots(replay, options?.includeBots);
  const heldTooLongThresholdSec = options?.heldTooLongSec ?? 30;
  const chainWindowMs = options?.chainWindowMs ?? 8000;
  const durationMs = resolveDurationMs(replay);

  const combatants = replay.players.filter(
    (p) => !p.isSpectator && (includeBots || !p.isBot),
  );
  const playerMap = new Map<string, PlayerInfo>(combatants.map((p) => [p.id, p]));

  // Gather raw operator activation windows from 4 complementary telemetry signals:
  // 1) operatorChargeTracks sharp drops (>=90 -> <=50)
  // 2) Operator weapon kills
  // 3) Operator utility projectiles
  // 4) Held operator weapon ticks
  const rawOpWindows = new Map<string, Array<[number, number]>>();
  const inferredOpId = new Map<string, number>();
  const streakUsesByPlayer = new Map<string, ScorestreakUsageEvent[]>();

  for (const p of combatants) {
    if (p.equippedOperatorSkillId !== undefined) {
      inferredOpId.set(p.id, p.equippedOperatorSkillId);
    }
    rawOpWindows.set(p.id, []);
    streakUsesByPlayer.set(p.id, []);
  }

  // Signal 1: Charge drop detection (popping an operator drains charge from >=95% down)
  let hasChargeTelemetry = false;
  for (const p of combatants) {
    const track = replay.operatorChargeTracks?.[p.id];
    if (!track || track.length === 0) continue;
    hasChargeTelemetry = true;

    let activeStart: number | null = null;
    for (let i = 1; i < track.length; i++) {
      const [prevT, prevPct] = track[i - 1];
      const [curT, curPct] = track[i];
      if (activeStart === null && prevPct >= 92 && curPct < prevPct - 8 && curT - prevT <= 15_000) {
        activeStart = prevT;
      } else if (activeStart !== null) {
        // Active continues while charge is draining or stays below 5% briefly, ends when it bottoms out or ticks back up
        if (curPct <= 2 || curPct > prevPct + 2 || curT - activeStart >= 22_000) {
          rawOpWindows.get(p.id)?.push([activeStart, Math.max(activeStart + 1500, curT)]);
          activeStart = null;
        }
      }
    }
    if (activeStart !== null) {
      const lastT = track[track.length - 1][0];
      rawOpWindows.get(p.id)?.push([activeStart, Math.max(activeStart + 1500, lastT)]);
    }
  }

  // Signal 2: Kill events with Operator / Scorestreak weapons
  const kills = replay.events.filter((e) => e.type === "kill");
  for (const ev of kills) {
    if (!ev.actorId || !playerMap.has(ev.actorId) || ev.weaponId === undefined) continue;
    const w = lookupWeapon(ev.weaponId);
    if (w.category === "Operator") {
      if (!inferredOpId.has(ev.actorId)) inferredOpId.set(ev.actorId, ev.weaponId);
      rawOpWindows.get(ev.actorId)?.push([Math.max(0, ev.tMs - 1000), ev.tMs + 1500]);
    } else if (w.category === "Scorestreak") {
      const list = streakUsesByPlayer.get(ev.actorId);
      if (list) {
        const existing = list.find(
          (s) => s.itemId === ev.weaponId && Math.abs(s.tMs - ev.tMs) <= 18_000,
        );
        if (existing) {
          existing.kills += 1;
        } else {
          const info = lookupScorestreak(ev.weaponId);
          list.push({
            tMs: ev.tMs,
            itemId: ev.weaponId,
            name: info.name,
            shortLabel: info.shortLabel,
            cost: info.cost,
            kills: 1,
          });
        }
      }
    }
  }

  // Signal 3: Utility projectiles of kind operator / scorestreak
  for (const u of replay.utilityProjectiles ?? []) {
    if (!u.ownerId || !playerMap.has(u.ownerId)) continue;
    if (u.kind === "operator") {
      if (!inferredOpId.has(u.ownerId)) inferredOpId.set(u.ownerId, u.itemId);
      rawOpWindows.get(u.ownerId)?.push([
        u.spawnMs,
        u.detonateMs ?? u.landMs ?? u.spawnMs + 4000,
      ]);
    } else if (u.kind === "scorestreak") {
      const list = streakUsesByPlayer.get(u.ownerId);
      if (list) {
        const existing = list.find(
          (s) => s.itemId === u.itemId && Math.abs(s.tMs - u.spawnMs) <= 12_000,
        );
        if (!existing) {
          const info = lookupScorestreak(u.itemId);
          list.push({
            tMs: u.spawnMs,
            itemId: u.itemId,
            name: info.name,
            shortLabel: info.shortLabel,
            cost: info.cost,
            kills: 0,
          });
        }
      }
    }
  }

  // Signal 4: Held operator weapon ticks
  for (const tk of replay.ticks) {
    for (const e of tk.entities) {
      if (!e.alive || !e.weaponId || !playerMap.has(e.playerId)) continue;
      const w = lookupWeapon(e.weaponId);
      if (w.category === "Operator") {
        if (!inferredOpId.has(e.playerId)) inferredOpId.set(e.playerId, e.weaponId);
        rawOpWindows.get(e.playerId)?.push([tk.tMs, tk.tMs + 400]);
      }
    }
  }

  // Merge operator activation intervals per player
  const mergedWindowsByPlayer = new Map<string, Array<[number, number]>>();
  for (const p of combatants) {
    mergedWindowsByPlayer.set(p.id, mergeIntervals(rawOpWindows.get(p.id) ?? [], 2200));
  }

  // Build activation objects and compute chained teammate ults & shutdowns
  const shutdowns: UltShutdownEvent[] = [];
  const shutdownsEarnedByPlayer = new Map<string, number>();
  const timesShutdownByPlayer = new Map<string, number>();

  for (const ev of kills) {
    if (!ev.actorId || !ev.targetId) continue;
    const killer = playerMap.get(ev.actorId);
    const victim = playerMap.get(ev.targetId);
    if (!killer || !victim || killer.team === victim.team) continue;

    const vWindows = mergedWindowsByPlayer.get(victim.id) ?? [];
    const wasActive = vWindows.some(([s, e]) => ev.tMs >= s - 250 && ev.tMs <= e + 250);
    const vTrack = replay.operatorChargeTracks?.[victim.id] ?? [];
    const vCharge = latestTupleValue(vTrack, ev.tMs);

    if (wasActive || (vCharge !== null && vCharge >= 90)) {
      const vicOpId = inferredOpId.get(victim.id);
      const opInfo =
        vicOpId !== undefined
          ? lookupOperatorSkill(vicOpId)
          : { name: "Operator Skill", shortLabel: "OP" };
      shutdowns.push({
        tMs: ev.tMs,
        killerId: killer.id,
        killerIgn: killer.ign,
        killerTeam: killer.team,
        victimId: victim.id,
        victimIgn: victim.ign,
        victimTeam: victim.team,
        victimOperatorName: opInfo.name,
        victimChargePct: wasActive ? 100 : Math.round(vCharge ?? 100),
        wasActive,
      });
      shutdownsEarnedByPlayer.set(killer.id, (shutdownsEarnedByPlayer.get(killer.id) ?? 0) + 1);
      timesShutdownByPlayer.set(victim.id, (timesShutdownByPlayer.get(victim.id) ?? 0) + 1);
    }
  }

  // Build per-player economy profiles
  const players: PlayerUltEconomy[] = combatants.map((p) => {
    const opId = inferredOpId.get(p.id);
    const opInfo =
      opId !== undefined
        ? lookupOperatorSkill(opId)
        : { name: "Operator Skill", shortLabel: "OP" };
    const rawCharge = replay.operatorChargeTracks?.[p.id] ?? [];
    const rawStreak = replay.streakScoreTracks?.[p.id] ?? [];
    const windows = mergedWindowsByPlayer.get(p.id) ?? [];

    // Compute ready (100% held) windows from charge track
    const readyWindows: UltReadyWindow[] = [];
    let firstReadyMs: number | null = null;
    if (rawCharge.length > 0) {
      let readyStart: number | null = null;
      for (let i = 0; i < rawCharge.length; i++) {
        const [t, pct] = rawCharge[i];
        if (pct >= 98) {
          if (firstReadyMs === null) firstReadyMs = t;
          if (readyStart === null) readyStart = t;
        } else if (readyStart !== null && pct < 92) {
          const durSec = round2(Math.max(0, (t - readyStart) / 1000));
          if (durSec >= 1) {
            readyWindows.push({
              startMs: readyStart,
              endMs: t,
              durationSec: durSec,
              heldTooLong: durSec >= heldTooLongThresholdSec,
              endedBy: "pop",
            });
          }
          readyStart = null;
        }
      }
      if (readyStart !== null) {
        const endT = Math.max(rawCharge[rawCharge.length - 1][0], durationMs);
        const durSec = round2(Math.max(0, (endT - readyStart) / 1000));
        if (durSec >= 1) {
          readyWindows.push({
            startMs: readyStart,
            endMs: endT,
            durationSec: durSec,
            heldTooLong: durSec >= heldTooLongThresholdSec,
            endedBy: "match_end",
          });
        }
      }
    } else if (windows.length > 0) {
      firstReadyMs = windows[0][0];
    }

    const totalHeldAt100Sec = round2(readyWindows.reduce((acc, w) => acc + w.durationSec, 0));
    const maxHeldAt100Sec = round2(
      readyWindows.reduce((acc, w) => Math.max(acc, w.durationSec), 0),
    );
    const heldTooLongCount = readyWindows.filter((w) => w.heldTooLong).length;

    const activations: UltActivationWindow[] = windows.map(([startMs, endMs]) => {
      const killsDuring = kills.filter(
        (ev) => ev.actorId === p.id && ev.tMs >= startMs - 300 && ev.tMs <= endMs + 500,
      ).length;
      const deathsDuring = kills.filter(
        (ev) => ev.targetId === p.id && ev.tMs >= startMs - 200 && ev.tMs <= endMs + 300,
      ).length;

      // Chained with teammates who popped within ±chainWindowMs
      const chainedWith: string[] = [];
      for (const mate of combatants) {
        if (mate.id === p.id || mate.team !== p.team) continue;
        const mWins = mergedWindowsByPlayer.get(mate.id) ?? [];
        if (mWins.some(([ms]) => Math.abs(ms - startMs) <= chainWindowMs)) {
          chainedWith.push(mate.ign);
        }
      }

      return {
        startMs,
        endMs,
        durationMs: Math.max(500, endMs - startMs),
        killsDuring,
        deathsDuring,
        wasShutdown: deathsDuring > 0 && killsDuring === 0,
        chainedWith,
        operatorName: opInfo.name,
      };
    });

    const totalOperatorKills = activations.reduce((acc, a) => acc + a.killsDuring, 0);
    const streakList = (streakUsesByPlayer.get(p.id) ?? []).sort((a, b) => a.tMs - b.tMs);
    const peakStreakScore = rawStreak.reduce((acc, [, v]) => Math.max(acc, v), 0);

    return {
      playerId: p.id,
      ign: p.ign,
      team: p.team,
      operatorSkillId: opId,
      operatorName: opInfo.name,
      operatorShortLabel: opInfo.shortLabel,
      hasChargeTrack: rawCharge.length > 0,
      chargeCurve: downsampleCurve(rawCharge, 110),
      streakCurve: downsampleCurve(rawStreak, 90),
      firstReadyMs,
      readyWindows,
      totalHeldAt100Sec,
      maxHeldAt100Sec,
      heldTooLongCount,
      activations,
      totalOperatorKills,
      shutdownsEarned: shutdownsEarnedByPlayer.get(p.id) ?? 0,
      timesShutdown: timesShutdownByPlayer.get(p.id) ?? 0,
      scorestreaksUsed: streakList,
      peakStreakScore,
    };
  });

  // Team summaries
  const buildTeamSummary = (team: TeamId): TeamUltSummary => {
    const members = players.filter((p) => p.team === team);
    const totalActivations = members.reduce((s, p) => s + p.activations.length, 0);
    const totalOperatorKills = members.reduce((s, p) => s + p.totalOperatorKills, 0);
    const chainedActivations = members.reduce(
      (s, p) => s + p.activations.filter((a) => a.chainedWith.length > 0).length,
      0,
    );
    const shutdownsEarned = members.reduce((s, p) => s + p.shutdownsEarned, 0);
    const timesShutdown = members.reduce((s, p) => s + p.timesShutdown, 0);
    const totalHeldTooLongCount = members.reduce((s, p) => s + p.heldTooLongCount, 0);
    const readyMembers = members.filter((p) => p.readyWindows.length > 0);
    const avgHeldAt100Sec =
      readyMembers.length > 0
        ? round2(
            readyMembers.reduce((s, p) => s + p.totalHeldAt100Sec, 0) / readyMembers.length,
          )
        : 0;
    const totalScorestreaksUsed = members.reduce((s, p) => s + p.scorestreaksUsed.length, 0);

    let firstPlayer: PlayerUltEconomy | null = null;
    for (const m of members) {
      if (m.firstReadyMs !== null) {
        if (!firstPlayer || m.firstReadyMs < (firstPlayer.firstReadyMs ?? Infinity)) {
          firstPlayer = m;
        }
      }
    }

    return {
      team,
      totalActivations,
      totalOperatorKills,
      killsPerActivation:
        totalActivations > 0 ? round2(totalOperatorKills / totalActivations) : 0,
      chainedActivations,
      shutdownsEarned,
      timesShutdown,
      avgHeldAt100Sec,
      totalHeldTooLongCount,
      firstReadyMs: firstPlayer?.firstReadyMs ?? null,
      firstReadyIgn: firstPlayer?.ign ?? null,
      totalScorestreaksUsed,
    };
  };

  const teams: [TeamUltSummary, TeamUltSummary] = [buildTeamSummary(0), buildTeamSummary(1)];

  // Charge race winner across both teams
  let chargeRaceWinner: UltEconomyAnalysis["chargeRaceWinner"] = null;
  for (const p of players) {
    if (p.firstReadyMs === null) continue;
    if (!chargeRaceWinner || p.firstReadyMs < chargeRaceWinner.firstReadyMs) {
      chargeRaceWinner = {
        team: p.team,
        playerId: p.playerId,
        ign: p.ign,
        operatorName: p.operatorName,
        firstReadyMs: p.firstReadyMs,
      };
    }
  }

  // Generate crisp coach takeaways
  const focusTeam: TeamId = options?.focusTeam ?? 0;
  const oppTeam: TeamId = focusTeam === 0 ? 1 : 0;
  const usSummary = teams[focusTeam];
  const oppSummary = teams[oppTeam];
  const takeaways: string[] = [];

  if (chargeRaceWinner) {
    const side = chargeRaceWinner.team === focusTeam ? "Our team" : "Opponent";
    takeaways.push(
      `Charge Race: ${side}'s ${chargeRaceWinner.ign} hit 100% ${chargeRaceWinner.operatorName} first at ${formatClockSimple(chargeRaceWinner.firstReadyMs)}.`,
    );
  }

  const worstHolder = players
    .filter((p) => p.team === focusTeam && p.maxHeldAt100Sec >= heldTooLongThresholdSec)
    .sort((a, b) => b.maxHeldAt100Sec - a.maxHeldAt100Sec)[0];
  if (worstHolder) {
    takeaways.push(
      `Ult Hold Leak: ${worstHolder.ign} sat at 100% ${worstHolder.operatorName} for ${Math.round(worstHolder.maxHeldAt100Sec)}s without popping — risking a missed 2nd/3rd cycle.`,
    );
  }

  if (usSummary.shutdownsEarned > 0) {
    takeaways.push(
      `Shutdown Value: Our team denied ${usSummary.shutdownsEarned} enemy full-charge/active operator${usSummary.shutdownsEarned === 1 ? "" : "s"} (vs ${oppSummary.shutdownsEarned} denied against us).`,
    );
  }

  if (usSummary.totalActivations > 0) {
    const chainNote =
      usSummary.chainedActivations > 0
        ? ` (${usSummary.chainedActivations} chained with a teammate)`
        : " (0 chained with teammates — consider pairing pops on hill breaks)";
    takeaways.push(
      `Ult Efficiency: ${usSummary.totalOperatorKills} kills across ${usSummary.totalActivations} pops (${usSummary.killsPerActivation} K/pop)${chainNote}.`,
    );
  }

  return {
    durationMs,
    hasChargeTelemetry,
    players,
    teams,
    chargeRaceWinner,
    shutdowns: shutdowns.sort((a, b) => a.tMs - b.tMs),
    takeaways,
  };
}
