import type { EntitySample, MatchReplayV1, PlayerInfo, TeamId } from "@codm/replay-parser";
import { round2, shouldIncludeBots } from "./utils.js";

export interface CrossfireEvent {
  tMs: number;
  team: TeamId;
  killerId: string;
  killerIgn: string;
  partnerId: string;
  partnerIgn: string;
  victimId: string;
  victimIgn: string;
  /** Angular separation (50°..140°) between killer & partner relative to victim */
  angleDeg: number;
  killerPos: { x: number; z: number };
  partnerPos: { x: number; z: number };
  victimPos: { x: number; z: number };
  partnerDistM: number;
}

export interface StackedWarningEvent {
  tMs: number;
  team: TeamId;
  playerAId: string;
  playerAIgn: string;
  playerBId: string;
  playerBIgn: string;
  separationM: number;
  aimDiffDeg: number;
  posA: { x: number; z: number };
  posB: { x: number; z: number };
  /** True when one of the stacked players died within ±2.5s of lining up */
  punished: boolean;
}

export interface DuoSynergyPair {
  pairKey: string;
  team: TeamId;
  playerAId: string;
  playerAIgn: string;
  playerBId: string;
  playerBIgn: string;
  crossfireKills: number;
  tradesForEachOther: number;
  tradeOpportunities: number;
  tradeRatePct: number;
  coPresenceSec: number;
  stackedWarnings: number;
  /** Composite 0..100 duo synergy index */
  synergyScore: number;
}

export interface CrossfireAnalysis {
  crossfires: CrossfireEvent[];
  stackedWarnings: StackedWarningEvent[];
  duos: DuoSynergyPair[];
  teamSummary: [
    {
      team: 0;
      totalKills: number;
      crossfireKills: number;
      crossfireRatePct: number;
      stackedWarnings: number;
      punishedStacks: number;
    },
    {
      team: 1;
      totalKills: number;
      crossfireKills: number;
      crossfireRatePct: number;
      stackedWarnings: number;
      punishedStacks: number;
    },
  ];
}

export interface AnalyzeCrossfireOptions {
  includeBots?: boolean;
  /** Minimum crossfire separation angle in degrees (default 50) */
  minAngleDeg?: number;
  /** Maximum crossfire separation angle in degrees (default 140) */
  maxAngleDeg?: number;
  /** Maximum distance from partner to victim for crossfire credit (default 42m) */
  maxPartnerDistM?: number;
  /** Trade window in ms (default 4000ms) */
  tradeWindowMs?: number;
}

function normalizeDeg(deg: number): number {
  let d = deg % 360;
  if (d < 0) d += 360;
  return d;
}

function angularDiffDeg(a: number, b: number): number {
  const d = Math.abs(normalizeDeg(a) - normalizeDeg(b));
  return d > 180 ? 360 - d : d;
}

function bearingDeg(fromX: number, fromZ: number, toX: number, toZ: number): number {
  return normalizeDeg((Math.atan2(toZ - fromZ, toX - fromX) * 180) / Math.PI);
}

/**
 * Returns the acute angular difference between two rays originating at a common point (victim -> A vs victim -> B).
 */
function vertexAngleDeg(
  vx: number,
  vz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const ux = ax - vx;
  const uz = az - vz;
  const wx = bx - vx;
  const wz = bz - vz;
  const mu = Math.hypot(ux, uz);
  const mw = Math.hypot(wx, wz);
  if (mu < 0.25 || mw < 0.25) return 0;
  const cos = Math.max(-1, Math.min(1, (ux * wx + uz * wz) / (mu * mw)));
  return (Math.acos(cos) * 180) / Math.PI;
}

function findNearestTickIndex(ticks: MatchReplayV1["ticks"], tMs: number): number {
  if (ticks.length === 0) return -1;
  let lo = 0;
  let hi = ticks.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ticks[mid].tMs < tMs) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(ticks[lo - 1].tMs - tMs) < Math.abs(ticks[lo].tMs - tMs)) {
    return lo - 1;
  }
  return lo;
}

function makePairKey(a: string, b: string): [string, string, string] {
  return a < b ? [`${a}::${b}`, a, b] : [`${b}::${a}`, b, a];
}

function computeSynergyScore(
  tradeRatePct: number,
  tradeOpportunities: number,
  crossfireKills: number,
  coPresenceSec: number,
  stackedWarnings: number,
): number {
  // Neutral prior of 48 when trade sample is tiny, smoothly blending toward observed trade rate (0..62 pts)
  const tradeWeight = tradeOpportunities > 0 ? Math.min(1, tradeOpportunities / 3) : 0;
  const tradeComponent = tradeWeight * (tradeRatePct * 0.62) + (1 - tradeWeight) * 40;
  const crossfireComponent = Math.min(28, crossfireKills * 11);
  const presenceComponent = Math.min(14, (coPresenceSec / 45) * 8);
  const stackPenalty = Math.min(18, stackedWarnings * 4);
  return Math.max(
    0,
    Math.min(100, Math.round(tradeComponent + crossfireComponent + presenceComponent - stackPenalty)),
  );
}

export function analyzeCrossfires(
  replay: MatchReplayV1,
  options?: AnalyzeCrossfireOptions,
): CrossfireAnalysis {
  const includeBots = shouldIncludeBots(replay, options?.includeBots);
  const minAngle = options?.minAngleDeg ?? 50;
  const maxAngle = options?.maxAngleDeg ?? 140;
  const maxPartnerDistM = options?.maxPartnerDistM ?? 42;
  const tradeWindowMs = options?.tradeWindowMs ?? 4000;

  const combatants = replay.players.filter(
    (p) => !p.isSpectator && (includeBots || !p.isBot),
  );
  const playerMap = new Map<string, PlayerInfo>(combatants.map((p) => [p.id, p]));

  // Initialize pair accumulators for all same-team teammate pairs
  interface PairAccum {
    pairKey: string;
    team: TeamId;
    playerAId: string;
    playerAIgn: string;
    playerBId: string;
    playerBIgn: string;
    crossfireKills: number;
    tradesForEachOther: number;
    tradeOpportunities: number;
    coPresenceMs: number;
    stackedWarnings: number;
  }
  const pairAccums = new Map<string, PairAccum>();
  for (let i = 0; i < combatants.length; i++) {
    for (let j = i + 1; j < combatants.length; j++) {
      const a = combatants[i];
      const b = combatants[j];
      if (a.team !== b.team) continue;
      const [key, idA, idB] = makePairKey(a.id, b.id);
      const pA = playerMap.get(idA)!;
      const pB = playerMap.get(idB)!;
      pairAccums.set(key, {
        pairKey: key,
        team: a.team,
        playerAId: pA.id,
        playerAIgn: pA.ign,
        playerBId: pB.id,
        playerBIgn: pB.ign,
        crossfireKills: 0,
        tradesForEachOther: 0,
        tradeOpportunities: 0,
        coPresenceMs: 0,
        stackedWarnings: 0,
      });
    }
  }

  const kills = replay.events
    .filter((e) => e.type === "kill" && e.actorId && e.targetId)
    .sort((a, b) => a.tMs - b.tMs);

  const deathTimesByPlayer = new Map<string, number[]>();
  for (const k of kills) {
    if (!k.targetId) continue;
    const arr = deathTimesByPlayer.get(k.targetId) ?? [];
    arr.push(k.tMs);
    deathTimesByPlayer.set(k.targetId, arr);
  }

  const crossfires: CrossfireEvent[] = [];
  const totalKillsByTeam: [number, number] = [0, 0];
  const crossfireKillsByTeam: [number, number] = [0, 0];

  // 1) Crossfire & Trade Opportunity Analysis per kill
  for (let ki = 0; ki < kills.length; ki++) {
    const ev = kills[ki];
    const killer = playerMap.get(ev.actorId!);
    const victim = playerMap.get(ev.targetId!);
    if (!killer || !victim || killer.team === victim.team) continue;

    totalKillsByTeam[killer.team] += 1;

    const tickIdx = findNearestTickIndex(replay.ticks, ev.tMs);
    const tick = tickIdx >= 0 ? replay.ticks[tickIdx] : null;
    if (!tick || Math.abs(tick.tMs - ev.tMs) > 1500) continue;

    const byId = new Map<string, EntitySample>();
    for (const ent of tick.entities) {
      byId.set(ent.playerId, ent);
    }

    const kEnt = byId.get(killer.id);
    const vEnt = byId.get(victim.id);
    const vPos =
      vEnt
        ? { x: vEnt.x, z: vEnt.z }
        : ev.x !== undefined && ev.z !== undefined
          ? { x: ev.x, z: ev.z }
          : null;

    // Crossfire detection on killer's team
    if (kEnt && vPos) {
      let bestPartner: {
        mate: PlayerInfo;
        ent: EntitySample;
        angleDeg: number;
        distM: number;
        score: number;
      } | null = null;

      for (const mate of combatants) {
        if (mate.id === killer.id || mate.team !== killer.team) continue;
        const mEnt = byId.get(mate.id);
        if (!mEnt || !mEnt.alive) continue;

        const distToVictim = Math.hypot(mEnt.x - vPos.x, mEnt.z - vPos.z);
        if (distToVictim > maxPartnerDistM || distToVictim < 1.0) continue;

        const angle = vertexAngleDeg(vPos.x, vPos.z, kEnt.x, kEnt.z, mEnt.x, mEnt.z);
        if (angle < minAngle || angle > maxAngle) continue;

        // Check partner's view cone roughly toward victim (within 65° or close pinch <=12m)
        const expectedBearing = bearingDeg(mEnt.x, mEnt.z, vPos.x, vPos.z);
        const aimError = Number.isFinite(mEnt.yawDeg)
          ? angularDiffDeg(mEnt.yawDeg, expectedBearing)
          : 0;
        if (aimError > 68 && distToVictim > 12) continue;

        // Ideal crossfire is right around 90° and close-to-mid distance
        const optimality = 100 - Math.abs(90 - angle) - distToVictim * 0.6;
        if (!bestPartner || optimality > bestPartner.score) {
          bestPartner = {
            mate,
            ent: mEnt,
            angleDeg: Math.round(angle),
            distM: round2(distToVictim),
            score: optimality,
          };
        }
      }

      if (bestPartner) {
        crossfireKillsByTeam[killer.team] += 1;
        crossfires.push({
          tMs: ev.tMs,
          team: killer.team,
          killerId: killer.id,
          killerIgn: killer.ign,
          partnerId: bestPartner.mate.id,
          partnerIgn: bestPartner.mate.ign,
          victimId: victim.id,
          victimIgn: victim.ign,
          angleDeg: bestPartner.angleDeg,
          killerPos: { x: kEnt.x, z: kEnt.z },
          partnerPos: { x: bestPartner.ent.x, z: bestPartner.ent.z },
          victimPos: vPos,
          partnerDistM: bestPartner.distM,
        });

        const [pk] = makePairKey(killer.id, bestPartner.mate.id);
        const acc = pairAccums.get(pk);
        if (acc) acc.crossfireKills += 1;
      }
    }

    // Trade opportunity & trade execution tracking on victim's team
    if (vPos) {
      // Find who traded the killer within tradeWindowMs
      let traderId: string | null = null;
      for (let kj = ki + 1; kj < kills.length; kj++) {
        const nextEv = kills[kj];
        if (nextEv.tMs - ev.tMs > tradeWindowMs) break;
        if (nextEv.targetId === killer.id && nextEv.actorId) {
          const trader = playerMap.get(nextEv.actorId);
          if (trader && trader.team === victim.team) {
            traderId = trader.id;
            break;
          }
        }
      }

      for (const mate of combatants) {
        if (mate.id === victim.id || mate.team !== victim.team) continue;
        const mEnt = byId.get(mate.id);
        if (!mEnt || !mEnt.alive) continue;
        const dist = Math.hypot(mEnt.x - vPos.x, mEnt.z - vPos.z);
        const didTrade = traderId === mate.id;
        if (dist <= 22 || didTrade) {
          const [pk] = makePairKey(victim.id, mate.id);
          const acc = pairAccums.get(pk);
          if (acc) {
            acc.tradeOpportunities += 1;
            if (didTrade) acc.tradesForEachOther += 1;
          }
        }
      }
    }
  }

  // 2) Co-presence & Stacked/Lined-Up Warning Scan (sampled every ~500ms)
  const stackedWarnings: StackedWarningEvent[] = [];
  const lastStackByPair = new Map<string, number>();
  let lastSampleT = -Infinity;

  for (let ti = 0; ti < replay.ticks.length; ti++) {
    const tk = replay.ticks[ti];
    if (tk.tMs - lastSampleT < 500) continue;
    const dtMs = lastSampleT > -Infinity ? Math.min(1000, tk.tMs - lastSampleT) : 500;
    lastSampleT = tk.tMs;

    const alive = tk.entities.filter((e) => e.alive && playerMap.has(e.playerId));
    for (let i = 0; i < alive.length; i++) {
      const ea = alive[i];
      const pa = playerMap.get(ea.playerId)!;
      for (let j = i + 1; j < alive.length; j++) {
        const eb = alive[j];
        const pb = playerMap.get(eb.playerId)!;
        if (pa.team !== pb.team) continue;

        const dist = Math.hypot(ea.x - eb.x, ea.z - eb.z);
        const [pk] = makePairKey(pa.id, pb.id);
        const acc = pairAccums.get(pk);
        if (dist <= 18 && acc) {
          acc.coPresenceMs += dtMs;
        }

        // Stacked/Lined-Up Warning: within 1.2m..7.5m, same yaw within 15°, AND collinear along aim direction (<15°)
        if (dist >= 1.2 && dist <= 7.5 && Number.isFinite(ea.yawDeg) && Number.isFinite(eb.yawDeg)) {
          const aimDiff = angularDiffDeg(ea.yawDeg, eb.yawDeg);
          if (aimDiff <= 15) {
            const bearingAB = bearingDeg(ea.x, ea.z, eb.x, eb.z);
            const bearingBA = bearingDeg(eb.x, eb.z, ea.x, ea.z);
            const lineAlign = Math.min(
              angularDiffDeg(ea.yawDeg, bearingAB),
              angularDiffDeg(eb.yawDeg, bearingBA),
            );
            if (lineAlign <= 15) {
              const prevT = lastStackByPair.get(pk) ?? -Infinity;
              if (tk.tMs - prevT >= 6000) {
                lastStackByPair.set(pk, tk.tMs);
                const dA = deathTimesByPlayer.get(pa.id) ?? [];
                const dB = deathTimesByPlayer.get(pb.id) ?? [];
                const punished =
                  dA.some((dt) => dt >= tk.tMs - 500 && dt <= tk.tMs + 2500) ||
                  dB.some((dt) => dt >= tk.tMs - 500 && dt <= tk.tMs + 2500);
                stackedWarnings.push({
                  tMs: tk.tMs,
                  team: pa.team,
                  playerAId: pa.id,
                  playerAIgn: pa.ign,
                  playerBId: pb.id,
                  playerBIgn: pb.ign,
                  separationM: round2(dist),
                  aimDiffDeg: Math.round(aimDiff),
                  posA: { x: ea.x, z: ea.z },
                  posB: { x: eb.x, z: eb.z },
                  punished,
                });
                if (acc) acc.stackedWarnings += 1;
              }
            }
          }
        }
      }
    }
  }

  const duos: DuoSynergyPair[] = Array.from(pairAccums.values())
    .map((acc) => {
      const tradeRatePct =
        acc.tradeOpportunities > 0
          ? round2((acc.tradesForEachOther / acc.tradeOpportunities) * 100)
          : 0;
      const coPresenceSec = round2(acc.coPresenceMs / 1000);
      return {
        pairKey: acc.pairKey,
        team: acc.team,
        playerAId: acc.playerAId,
        playerAIgn: acc.playerAIgn,
        playerBId: acc.playerBId,
        playerBIgn: acc.playerBIgn,
        crossfireKills: acc.crossfireKills,
        tradesForEachOther: acc.tradesForEachOther,
        tradeOpportunities: acc.tradeOpportunities,
        tradeRatePct,
        coPresenceSec,
        stackedWarnings: acc.stackedWarnings,
        synergyScore: computeSynergyScore(
          tradeRatePct,
          acc.tradeOpportunities,
          acc.crossfireKills,
          coPresenceSec,
          acc.stackedWarnings,
        ),
      };
    })
    .sort((a, b) => b.synergyScore - a.synergyScore || b.crossfireKills - a.crossfireKills);

  const stacksT0 = stackedWarnings.filter((w) => w.team === 0);
  const stacksT1 = stackedWarnings.filter((w) => w.team === 1);

  return {
    crossfires,
    stackedWarnings,
    duos,
    teamSummary: [
      {
        team: 0,
        totalKills: totalKillsByTeam[0],
        crossfireKills: crossfireKillsByTeam[0],
        crossfireRatePct:
          totalKillsByTeam[0] > 0
            ? round2((crossfireKillsByTeam[0] / totalKillsByTeam[0]) * 100)
            : 0,
        stackedWarnings: stacksT0.length,
        punishedStacks: stacksT0.filter((w) => w.punished).length,
      },
      {
        team: 1,
        totalKills: totalKillsByTeam[1],
        crossfireKills: crossfireKillsByTeam[1],
        crossfireRatePct:
          totalKillsByTeam[1] > 0
            ? round2((crossfireKillsByTeam[1] / totalKillsByTeam[1]) * 100)
            : 0,
        stackedWarnings: stacksT1.length,
        punishedStacks: stacksT1.filter((w) => w.punished).length,
      },
    ],
  };
}

export interface AggregatedDuoSynergyPair {
  pairKey: string;
  playerAId: string;
  playerAIgn: string;
  playerBId: string;
  playerBIgn: string;
  matchesTogether: number;
  crossfireKills: number;
  tradesForEachOther: number;
  tradeOpportunities: number;
  tradeRatePct: number;
  coPresenceSec: number;
  stackedWarnings: number;
  synergyScore: number;
}

/**
 * Aggregates per-match DuoSynergyPair records across multiple scrims into a roster-wide Duo Synergy Matrix.
 */
export function aggregateDuoSynergy(
  matchDuos: Array<{ duos: DuoSynergyPair[]; focusTeam?: TeamId }>,
): AggregatedDuoSynergyPair[] {
  const byKey = new Map<
    string,
    {
      pairKey: string;
      playerAId: string;
      playerAIgn: string;
      playerBId: string;
      playerBIgn: string;
      matchesTogether: number;
      crossfireKills: number;
      tradesForEachOther: number;
      tradeOpportunities: number;
      coPresenceSec: number;
      stackedWarnings: number;
    }
  >();

  for (const m of matchDuos) {
    const filtered =
      m.focusTeam !== undefined ? m.duos.filter((d) => d.team === m.focusTeam) : m.duos;
    for (const d of filtered) {
      const existing = byKey.get(d.pairKey);
      if (!existing) {
        byKey.set(d.pairKey, {
          pairKey: d.pairKey,
          playerAId: d.playerAId,
          playerAIgn: d.playerAIgn,
          playerBId: d.playerBId,
          playerBIgn: d.playerBIgn,
          matchesTogether: 1,
          crossfireKills: d.crossfireKills,
          tradesForEachOther: d.tradesForEachOther,
          tradeOpportunities: d.tradeOpportunities,
          coPresenceSec: d.coPresenceSec,
          stackedWarnings: d.stackedWarnings,
        });
      } else {
        existing.matchesTogether += 1;
        existing.playerAIgn = d.playerAIgn;
        existing.playerBIgn = d.playerBIgn;
        existing.crossfireKills += d.crossfireKills;
        existing.tradesForEachOther += d.tradesForEachOther;
        existing.tradeOpportunities += d.tradeOpportunities;
        existing.coPresenceSec = round2(existing.coPresenceSec + d.coPresenceSec);
        existing.stackedWarnings += d.stackedWarnings;
      }
    }
  }

  return Array.from(byKey.values())
    .map((acc) => {
      const tradeRatePct =
        acc.tradeOpportunities > 0
          ? round2((acc.tradesForEachOther / acc.tradeOpportunities) * 100)
          : 0;
      const avgCrossfirePerMatch = acc.crossfireKills / Math.max(1, acc.matchesTogether);
      const avgCoPresPerMatch = acc.coPresenceSec / Math.max(1, acc.matchesTogether);
      const avgStacksPerMatch = acc.stackedWarnings / Math.max(1, acc.matchesTogether);
      return {
        ...acc,
        tradeRatePct,
        synergyScore: computeSynergyScore(
          tradeRatePct,
          acc.tradeOpportunities,
          avgCrossfirePerMatch,
          avgCoPresPerMatch,
          avgStacksPerMatch,
        ),
      };
    })
    .sort((a, b) => b.synergyScore - a.synergyScore || b.matchesTogether - a.matchesTogether);
}
