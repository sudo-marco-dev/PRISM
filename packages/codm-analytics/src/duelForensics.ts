import {
  lookupWeapon,
  type EntitySample,
  type MatchReplayV1,
  type PlayerInfo,
  type PlayerStance,
  type ReplayEvent,
  type TeamId,
} from "@codm/replay-parser";
import { analyzeCrossfires } from "./crossfire.js";
import { round2 } from "./utils.js";

export interface DuelForensicsReport {
  tMs: number;
  killerId: string;
  killerIgn: string;
  killerTeam: TeamId;
  victimId: string;
  victimIgn: string;
  victimTeam: TeamId;
  weaponId?: number;
  weaponName: string;
  weaponCategory: string;
  distanceM: number | null;
  elevationDeltaM: number | null;
  killerPreAimErrorDeg: number | null;
  victimPreAimErrorDeg: number | null;
  killerStance: PlayerStance | "unknown";
  victimStance: PlayerStance | "unknown";
  killerHpBefore: number | null;
  victimHpBefore: number | null;
  killerPingMs: number | null;
  victimPingMs: number | null;
  headshot: boolean;
  damageHits: number;
  totalDamage: number;
  /** Positive ms = killer landed first shot earlier than victim; negative = victim shot first */
  firstShotAdvantageMs: number | null;
  traded: {
    tradedInMs: number;
    traderId: string;
    traderIgn: string;
  } | null;
  crossfire: {
    partnerIgn: string;
    angleDeg: number;
  } | null;
  victimPos: { x: number; z: number } | null;
  killerPos: { x: number; z: number } | null;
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

function findTickAtOrBefore(ticks: MatchReplayV1["ticks"], tMs: number): MatchReplayV1["ticks"][number] | null {
  if (ticks.length === 0) return null;
  let lo = 0;
  let hi = ticks.length - 1;
  let ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (ticks[mid].tMs <= tMs) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return Math.abs(ticks[ans].tMs - tMs) <= 2500 ? ticks[ans] : null;
}

function samplePingAt(
  replay: MatchReplayV1,
  player: PlayerInfo | undefined,
  tMs: number,
): number | null {
  if (!player) return null;
  const track = replay.pingTracks?.[player.id];
  if (track && track.length > 0) {
    let best = track[0][1];
    let bestDt = Math.abs(track[0][0] - tMs);
    for (let i = 1; i < track.length; i++) {
      const dt = Math.abs(track[i][0] - tMs);
      if (dt < bestDt) {
        bestDt = dt;
        best = track[i][1];
      }
    }
    if (Number.isFinite(best) && best > 0) return Math.round(best);
  }
  if (player.profile?.avgPingMs && Number.isFinite(player.profile.avgPingMs)) {
    return Math.round(player.profile.avgPingMs);
  }
  return null;
}

function getEntityFromTick(tick: MatchReplayV1["ticks"][number] | null, pid: string): EntitySample | null {
  if (!tick) return null;
  return tick.entities.find((e) => e.playerId === pid) ?? null;
}

/**
 * Extracts a full 1v1 Duel Forensics breakdown for a specific kill event in a replay.
 */
export function analyzeDuelForensics(
  replay: MatchReplayV1,
  killEvent: ReplayEvent,
): DuelForensicsReport | null {
  if (killEvent.type !== "kill" || !killEvent.actorId || !killEvent.targetId) return null;

  const playerMap = new Map<string, PlayerInfo>(replay.players.map((p) => [p.id, p]));
  const killer = playerMap.get(killEvent.actorId);
  const victim = playerMap.get(killEvent.targetId);
  if (!killer || !victim) return null;

  const wInfo =
    killEvent.weaponId !== undefined
      ? lookupWeapon(killEvent.weaponId)
      : { name: "Weapon", category: "Other" };

  // Sample pre-duel (~350ms before kill) and at-kill ticks for HP, stance, position, and pre-aim
  const preTick = findTickAtOrBefore(replay.ticks, Math.max(0, killEvent.tMs - 350));
  const atTick = findTickAtOrBefore(replay.ticks, killEvent.tMs);

  const kPre = getEntityFromTick(preTick, killer.id) ?? getEntityFromTick(atTick, killer.id);
  const vPre = getEntityFromTick(preTick, victim.id) ?? getEntityFromTick(atTick, victim.id);
  const kAt = getEntityFromTick(atTick, killer.id) ?? kPre;
  const vAt = getEntityFromTick(atTick, victim.id) ?? vPre;

  const killerPos = kAt ? { x: kAt.x, z: kAt.z } : null;
  const victimPos =
    killEvent.x !== undefined && killEvent.z !== undefined
      ? { x: killEvent.x, z: killEvent.z }
      : vAt
        ? { x: vAt.x, z: vAt.z }
        : null;

  const distanceM =
    killerPos && victimPos
      ? round2(Math.hypot(killerPos.x - victimPos.x, killerPos.z - victimPos.z))
      : null;

  const vY =
    typeof killEvent.y === "number" && Number.isFinite(killEvent.y) ? killEvent.y : vAt?.y;
  const elevationDeltaM =
    kAt && typeof kAt.y === "number" && typeof vY === "number" ? round2(kAt.y - vY) : null;

  // Pre-aim error (angle between player's yawDeg and true bearing to opponent before kill)
  let killerPreAimErrorDeg: number | null = null;
  let victimPreAimErrorDeg: number | null = null;
  if (kPre && vPre) {
    if (Number.isFinite(kPre.yawDeg)) {
      killerPreAimErrorDeg = Math.round(
        angularDiffDeg(kPre.yawDeg, bearingDeg(kPre.x, kPre.z, vPre.x, vPre.z)),
      );
    }
    if (Number.isFinite(vPre.yawDeg)) {
      victimPreAimErrorDeg = Math.round(
        angularDiffDeg(vPre.yawDeg, bearingDeg(vPre.x, vPre.z, kPre.x, kPre.z)),
      );
    }
  }

  // Inspect damage events in the 2.2s leading up to the kill for HS, hits, and first-shot advantage
  const duelWindowStart = Math.max(0, killEvent.tMs - 2200);
  let damageHits = 0;
  let totalDamage = 0;
  let headshot = Boolean(killEvent.data?.headshot);
  let killerFirstHitMs: number | null = null;
  let victimFirstHitMs: number | null = null;

  for (const ev of replay.events) {
    if (ev.type !== "damage" || ev.tMs < duelWindowStart || ev.tMs > killEvent.tMs + 100) continue;
    if (ev.actorId === killer.id && ev.targetId === victim.id) {
      damageHits += 1;
      const dmg = typeof ev.data?.damage === "number" ? ev.data.damage : 0;
      totalDamage += dmg;
      if (ev.data?.headshot) headshot = true;
      if (killerFirstHitMs === null || ev.tMs < killerFirstHitMs) killerFirstHitMs = ev.tMs;
    } else if (ev.actorId === victim.id && ev.targetId === killer.id) {
      if (victimFirstHitMs === null || ev.tMs < victimFirstHitMs) victimFirstHitMs = ev.tMs;
    }
  }

  const firstShotAdvantageMs =
    killerFirstHitMs !== null && victimFirstHitMs !== null
      ? Math.round(victimFirstHitMs - killerFirstHitMs)
      : killerFirstHitMs !== null
        ? Math.max(0, Math.round(killEvent.tMs - killerFirstHitMs))
        : null;

  // Check whether victim's teammates traded the killer within 4.0s
  let traded: DuelForensicsReport["traded"] = null;
  for (const ev of replay.events) {
    if (ev.type !== "kill" || ev.tMs <= killEvent.tMs || ev.tMs > killEvent.tMs + 4000) continue;
    if (ev.targetId === killer.id && ev.actorId) {
      const trader = playerMap.get(ev.actorId);
      if (trader && trader.team === victim.team) {
        traded = {
          tradedInMs: Math.round(ev.tMs - killEvent.tMs),
          traderId: trader.id,
          traderIgn: trader.ign,
        };
        break;
      }
    }
  }

  // Check crossfire assist from analyzeCrossfires
  let crossfire: DuelForensicsReport["crossfire"] = null;
  const cfRes = analyzeCrossfires(replay);
  const matchingCf = cfRes.crossfires.find(
    (c) =>
      c.killerId === killer.id &&
      c.victimId === victim.id &&
      Math.abs(c.tMs - killEvent.tMs) <= 400,
  );
  if (matchingCf) {
    crossfire = {
      partnerIgn: matchingCf.partnerIgn,
      angleDeg: matchingCf.angleDeg,
    };
  }

  return {
    tMs: killEvent.tMs,
    killerId: killer.id,
    killerIgn: killer.ign,
    killerTeam: killer.team,
    victimId: victim.id,
    victimIgn: victim.ign,
    victimTeam: victim.team,
    weaponId: killEvent.weaponId,
    weaponName: wInfo.name,
    weaponCategory: wInfo.category,
    distanceM,
    elevationDeltaM,
    killerPreAimErrorDeg,
    victimPreAimErrorDeg,
    killerStance: kPre?.stance ?? kAt?.stance ?? "unknown",
    victimStance: vPre?.stance ?? vAt?.stance ?? "unknown",
    killerHpBefore: kPre ? Math.round(kPre.hp) : null,
    victimHpBefore: vPre ? Math.round(vPre.hp) : null,
    killerPingMs: samplePingAt(replay, killer, killEvent.tMs),
    victimPingMs: samplePingAt(replay, victim, killEvent.tMs),
    headshot,
    damageHits,
    totalDamage: Math.round(totalDamage),
    firstShotAdvantageMs,
    traded,
    crossfire,
    victimPos,
    killerPos,
  };
}
