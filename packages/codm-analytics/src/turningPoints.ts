import type { MatchReplayV1, RoundSegment, TeamId } from "@codm/replay-parser";
import { analyzeHardpoint } from "./hardpoint.js";
import { analyzeSnD } from "./snd.js";
import { dist2D, findEntityNearTime, getActivePlayers, indexTicks, round2, shouldIncludeBots } from "./utils.js";

export type TurningPointKind =
  | "multi_kill"
  | "clutch"
  | "hill_break"
  | "spawn_flip"
  | "opening_blood"
  | "clutch_defuse"
  | "operator_swing"
  | "zone_swing";

export interface TurningPointItem {
  id: string;
  kind: TurningPointKind;
  title: string;
  subtitle: string;
  tMs: number;
  clipStartMs: number;
  clipEndMs: number;
  impactScore: number;
  team: TeamId | null;
  actorId?: string;
  actorIgn?: string;
  roundLabel?: string;
  focusPos?: { x: number; z: number };
}

export interface DetectTurningPointsOptions {
  focusTeam?: TeamId;
  includeBots?: boolean;
  maxItems?: number;
  minSeparationMs?: number;
}

const MULTI_KILL_WINDOW_MS = 8_000;
const OPERATOR_SWING_WINDOW_MS = 10_000;
const DEFAULT_MAX_ITEMS = 12;
const DEFAULT_MIN_SEPARATION_MS = 5_500;

function findRoundLabel(rounds: RoundSegment[], tMs: number): string | undefined {
  for (const r of rounds) {
    if (tMs >= r.startMs && tMs <= r.endMs) {
      return r.label;
    }
  }
  return undefined;
}

function clampClipWindow(
  startMs: number,
  endMs: number,
  liveStartMs: number,
  durationMs: number,
): { clipStartMs: number; clipEndMs: number } {
  const floorMs = Math.max(0, liveStartMs > 3_000 ? liveStartMs - 1_500 : 0);
  const ceilMs = Math.max(floorMs + 1_000, durationMs);
  const clipStartMs = Math.round(Math.max(floorMs, Math.min(ceilMs - 1_000, startMs)));
  const clipEndMs = Math.round(Math.max(clipStartMs + 2_000, Math.min(ceilMs, endMs)));
  return { clipStartMs, clipEndMs };
}

function multiKillTitle(count: number, ign: string): string {
  if (count >= 5) return `ACE · ${ign}`;
  return `${count}K · ${ign}`;
}

/**
 * Automatically detects high-leverage turning points and clip-worthy highlights
 * directly from parsed CODM replay telemetry across Hardpoint, S&D, and Control.
 */
export function detectTurningPoints(
  replay: MatchReplayV1,
  options?: DetectTurningPointsOptions,
): TurningPointItem[] {
  let durationMs = Math.max(0, replay.meta.durationMs || 0);
  if (durationMs <= 0) {
    const maxEv = replay.events.reduce((m, e) => (e.tMs > m ? e.tMs : m), 0);
    const maxTick = replay.ticks.reduce((m, t) => (t.tMs > m ? t.tMs : m), 0);
    durationMs = Math.max(maxEv, maxTick);
  }
  if (durationMs <= 0 && replay.events.length === 0) return [];

  const liveStartMs = Math.max(0, replay.meta.liveStartMs ?? 0);
  const includeBots = shouldIncludeBots(replay, options?.includeBots);
  const maxItems = Math.max(1, Math.min(24, options?.maxItems ?? DEFAULT_MAX_ITEMS));
  const minSeparationMs = Math.max(1_000, options?.minSeparationMs ?? DEFAULT_MIN_SEPARATION_MS);

  const activePlayers = getActivePlayers(replay, includeBots);
  const playerById = new Map(activePlayers.map((p) => [p.id, p]));
  const indexed = indexTicks(replay);

  const kills = replay.events
    .filter((ev) => {
      if (ev.type !== "kill") return false;
      if (ev.tMs < liveStartMs - 1_500) return false;
      if (!ev.actorId || !playerById.has(ev.actorId)) return false;
      if (ev.targetId && !playerById.has(ev.targetId)) return false;
      return true;
    })
    .sort((a, b) => a.tMs - b.tMs);

  const candidates: TurningPointItem[] = [];
  let seq = 0;
  const nextId = (kind: TurningPointKind, tMs: number) => `${kind}_${Math.round(tMs)}_${++seq}`;

  const resolvePos = (
    evX: number | undefined,
    evZ: number | undefined,
    actorId: string | undefined,
    tMs: number,
  ): { x: number; z: number } | undefined => {
    if (typeof evX === "number" && Number.isFinite(evX) && typeof evZ === "number" && Number.isFinite(evZ)) {
      return { x: round2(evX), z: round2(evZ) };
    }
    if (actorId) {
      const ent = findEntityNearTime(indexed, actorId, tMs, 2_500);
      if (ent && Number.isFinite(ent.x) && Number.isFinite(ent.z)) {
        return { x: round2(ent.x), z: round2(ent.z) };
      }
    }
    return undefined;
  };

  // 1. Multi-Kills (3K, 4K, 5K / Ace within 8s sliding window per player)
  const killsByActor = new Map<string, typeof kills>();
  for (const k of kills) {
    if (!k.actorId) continue;
    const arr = killsByActor.get(k.actorId);
    if (arr) arr.push(k);
    else killsByActor.set(k.actorId, [k]);
  }

  for (const [actorId, actorKills] of killsByActor.entries()) {
    const actor = playerById.get(actorId);
    if (!actor || actorKills.length < 3) continue;
    let i = 0;
    while (i < actorKills.length) {
      let j = i;
      while (j + 1 < actorKills.length && actorKills[j + 1].tMs - actorKills[i].tMs <= MULTI_KILL_WINDOW_MS) {
        j++;
      }
      const streakLen = j - i + 1;
      if (streakLen >= 3) {
        const firstKill = actorKills[i];
        const lastKill = actorKills[j];
        const spanSec = Math.max(0.1, (lastKill.tMs - firstKill.tMs) / 1000);
        const roundLabel = findRoundLabel(replay.rounds, firstKill.tMs);
        const { clipStartMs, clipEndMs } = clampClipWindow(
          firstKill.tMs - 3_000,
          lastKill.tMs + 3_500,
          liveStartMs,
          durationMs,
        );
        const impactScore = streakLen >= 5 ? 99 : streakLen === 4 ? 93 : 85;
        candidates.push({
          id: nextId("multi_kill", firstKill.tMs),
          kind: "multi_kill",
          title: multiKillTitle(streakLen, actor.ign),
          subtitle: `${streakLen} kills in ${spanSec.toFixed(1)}s${roundLabel ? ` · ${roundLabel}` : ""}`,
          tMs: firstKill.tMs,
          clipStartMs,
          clipEndMs,
          impactScore,
          team: actor.team,
          actorId: actor.id,
          actorIgn: actor.ign,
          roundLabel,
          focusPos: resolvePos(firstKill.x, firstKill.z, actor.id, firstKill.tMs),
        });
        i = j + 1;
      } else {
        i++;
      }
    }
  }

  // 2. Operator & Scorestreak Swings (>= 2 kills within 10s of activation)
  for (const util of replay.utilityProjectiles ?? []) {
    if (util.kind !== "operator" && util.kind !== "scorestreak") continue;
    if (!util.ownerId) continue;
    const owner = playerById.get(util.ownerId);
    if (!owner) continue;
    const ownerKills = (killsByActor.get(owner.id) ?? []).filter(
      (k) => k.tMs >= util.spawnMs - 500 && k.tMs <= util.spawnMs + OPERATOR_SWING_WINDOW_MS,
    );
    if (ownerKills.length >= 2) {
      const lastKill = ownerKills[ownerKills.length - 1];
      const roundLabel = findRoundLabel(replay.rounds, util.spawnMs);
      const { clipStartMs, clipEndMs } = clampClipWindow(
        util.spawnMs - 2_500,
        lastKill.tMs + 3_000,
        liveStartMs,
        durationMs,
      );
      const labelKind = util.kind === "scorestreak" ? "Streak" : "Operator";
      candidates.push({
        id: nextId("operator_swing", util.spawnMs),
        kind: "operator_swing",
        title: `${labelKind} ${ownerKills.length}K · ${owner.ign}`,
        subtitle: `${ownerKills.length} eliminations on ${labelKind.toLowerCase()} swing${roundLabel ? ` · ${roundLabel}` : ""}`,
        tMs: util.spawnMs,
        clipStartMs,
        clipEndMs,
        impactScore: Math.min(92, 76 + ownerKills.length * 4),
        team: owner.team,
        actorId: owner.id,
        actorIgn: owner.ign,
        roundLabel,
        focusPos: { x: round2(util.spawnPos.x), z: round2(util.spawnPos.z) },
      });
    }
  }

  // 3. Mode-specific turning points
  if (replay.meta.mode === "snd") {
    const snd = analyzeSnD(replay, { includeBots });

    // 3a. 1vX Clutches (won clutches get top priority)
    for (const c of snd.clutches) {
      if (!c.won) continue;
      const roundObj = replay.rounds[c.roundIndex];
      const endMs = roundObj ? roundObj.endMs : c.tMs + 10_000;
      const { clipStartMs, clipEndMs } = clampClipWindow(
        c.tMs - 2_500,
        Math.min(endMs + 1_000, c.tMs + 18_000),
        liveStartMs,
        durationMs,
      );
      const impactScore = c.versusCount >= 3 ? 98 : c.versusCount === 2 ? 91 : 83;
      candidates.push({
        id: nextId("clutch", c.tMs),
        kind: "clutch",
        title: `${c.label} Clutch · ${c.ign}`,
        subtitle: `Won ${c.label} in ${c.roundLabel}`,
        tMs: c.tMs,
        clipStartMs,
        clipEndMs,
        impactScore,
        team: c.team,
        actorId: c.playerId,
        actorIgn: c.ign,
        roundLabel: c.roundLabel,
        focusPos: resolvePos(undefined, undefined, c.playerId, c.tMs),
      });
    }

    // 3b. Opening Bloods (within first 18s of round) & Clutch Defuses
    for (const r of snd.rounds) {
      if (r.firstBlood && r.firstBlood.offsetMs <= 18_000) {
        const fb = r.firstBlood;
        const killerIgn = fb.killerIgn ?? playerById.get(fb.killerId)?.ign ?? "Player";
        const { clipStartMs, clipEndMs } = clampClipWindow(
          fb.tMs - 3_500,
          fb.tMs + 4_500,
          liveStartMs,
          durationMs,
        );
        candidates.push({
          id: nextId("opening_blood", fb.tMs),
          kind: "opening_blood",
          title: `Opening Pick · ${killerIgn}`,
          subtitle: `First blood at ${(fb.offsetMs / 1000).toFixed(1)}s in ${r.label}${fb.victimIgn ? ` vs ${fb.victimIgn}` : ""}`,
          tMs: fb.tMs,
          clipStartMs,
          clipEndMs,
          impactScore: 68,
          team: fb.killerTeam ?? null,
          actorId: fb.killerId,
          actorIgn: killerIgn,
          roundLabel: r.label,
          focusPos: resolvePos(fb.x, fb.z, fb.killerId, fb.tMs),
        });
      }

      if (r.outcome === "Bomb Defused" && r.defuseCoords) {
        const actor = r.defuseCoords.actorId ? playerById.get(r.defuseCoords.actorId) : undefined;
        const lastAdv = r.manAdvantageTimeline[r.manAdvantageTimeline.length - 1];
        const defAlive = lastAdv?.defAlive ?? 2;
        if (defAlive <= 2 || r.endMs - r.defuseCoords.tMs <= 7_000) {
          const { clipStartMs, clipEndMs } = clampClipWindow(
            r.defuseCoords.tMs - 6_500,
            r.defuseCoords.tMs + 2_500,
            liveStartMs,
            durationMs,
          );
          candidates.push({
            id: nextId("clutch_defuse", r.defuseCoords.tMs),
            kind: "clutch_defuse",
            title: `Clutch Defuse · ${r.label}`,
            subtitle: `${actor?.ign ?? "Defense"} secured the defuse in ${r.label}`,
            tMs: r.defuseCoords.tMs,
            clipStartMs,
            clipEndMs,
            impactScore: 87,
            team: r.defTeam,
            actorId: actor?.id,
            actorIgn: actor?.ign,
            roundLabel: r.label,
            focusPos: resolvePos(r.defuseCoords.x, r.defuseCoords.z, actor?.id, r.defuseCoords.tMs),
          });
        }
      }
    }
  } else if (replay.meta.mode === "hardpoint") {
    const hp = analyzeHardpoint(replay, { includeBots });

    // 3c. Decisive Hill Breaks (team gets >=2 kills near the hill within 7s & wins meaningful hill time)
    for (const rot of hp.rotations) {
      if (!rot.hillCentroid) continue;
      const hillKills = kills.filter((k) => {
        if (k.tMs < rot.unlockMs || k.tMs > rot.endMs) return false;
        const pos = resolvePos(k.x, k.z, k.actorId, k.tMs);
        if (!pos) return false;
        return dist2D(pos.x, pos.z, rot.hillCentroid!.x, rot.hillCentroid!.z) <= 20;
      });
      if (hillKills.length < 2) continue;

      let bestBurst: { team: TeamId; count: number; startMs: number; endMs: number; pos?: { x: number; z: number } } | null = null;
      for (const team of [0, 1] as const) {
        const teamHillKills = hillKills.filter((k) => {
          const p = k.actorId ? playerById.get(k.actorId) : undefined;
          return p?.team === team;
        });
        for (let i = 0; i < teamHillKills.length; i++) {
          let j = i;
          while (j + 1 < teamHillKills.length && teamHillKills[j + 1].tMs - teamHillKills[i].tMs <= 7_000) {
            j++;
          }
          const count = j - i + 1;
          if (count >= 2 && (!bestBurst || count > bestBurst.count)) {
            bestBurst = {
              team,
              count,
              startMs: teamHillKills[i].tMs,
              endMs: teamHillKills[j].tMs,
              pos: rot.hillCentroid,
            };
          }
        }
      }

      if (bestBurst) {
        const teamSec = Math.round(rot.hillTimeMs[bestBurst.team] / 1000);
        const pts = rot.pointsScored[bestBurst.team];
        if (teamSec >= 12 || pts >= 12 || bestBurst.count >= 3) {
          const { clipStartMs, clipEndMs } = clampClipWindow(
            bestBurst.startMs - 3_500,
            bestBurst.endMs + 5_000,
            liveStartMs,
            durationMs,
          );
          candidates.push({
            id: nextId("hill_break", bestBurst.startMs),
            kind: "hill_break",
            title: `${rot.label} Break`,
            subtitle: `${bestBurst.count}-kill breach · ${teamSec}s hill time on ${rot.label}`,
            tMs: bestBurst.startMs,
            clipStartMs,
            clipEndMs,
            impactScore: Math.min(89, 75 + bestBurst.count * 3 + Math.min(6, Math.floor(teamSec / 10))),
            team: bestBurst.team,
            roundLabel: rot.label,
            focusPos: bestBurst.pos,
          });
        }
      }
    }

    // 3d. Spawn Flips (team's rolling 3-spawn centroid jumps >= 28m within 25s during active hill)
    for (const team of [0, 1] as const) {
      const teamSpawns = replay.events
        .filter((ev) => {
          if (ev.type !== "spawn" || ev.tMs < liveStartMs + 8_000) return false;
          const p = ev.actorId ? playerById.get(ev.actorId) : undefined;
          if (!p || p.team !== team) return false;
          return typeof ev.x === "number" && typeof ev.z === "number";
        })
        .sort((a, b) => a.tMs - b.tMs);

      let lastFlipMs = -Infinity;
      for (let i = 4; i < teamSpawns.length; i++) {
        const cur = teamSpawns[i];
        if (cur.tMs - lastFlipMs < 35_000) continue;
        const prevWindow = teamSpawns.slice(i - 4, i - 1);
        const curWindow = teamSpawns.slice(i - 1, i + 1);
        if (cur.tMs - prevWindow[prevWindow.length - 1].tMs > 25_000) continue;
        const px = prevWindow.reduce((s, e) => s + (e.x ?? 0), 0) / prevWindow.length;
        const pz = prevWindow.reduce((s, e) => s + (e.z ?? 0), 0) / prevWindow.length;
        const cx = curWindow.reduce((s, e) => s + (e.x ?? 0), 0) / curWindow.length;
        const cz = curWindow.reduce((s, e) => s + (e.z ?? 0), 0) / curWindow.length;
        const jumpM = dist2D(px, pz, cx, cz);
        if (jumpM >= 28) {
          lastFlipMs = cur.tMs;
          const roundLabel = findRoundLabel(replay.rounds, cur.tMs);
          const { clipStartMs, clipEndMs } = clampClipWindow(
            cur.tMs - 4_500,
            cur.tMs + 5_500,
            liveStartMs,
            durationMs,
          );
          candidates.push({
            id: nextId("spawn_flip", cur.tMs),
            kind: "spawn_flip",
            title: `Spawn Flip${roundLabel ? ` · ${roundLabel}` : ""}`,
            subtitle: `Spawns shifted ${Math.round(jumpM)}m across the map`,
            tMs: cur.tMs,
            clipStartMs,
            clipEndMs,
            impactScore: Math.min(82, 70 + Math.round((jumpM - 28) / 4)),
            team,
            roundLabel,
            focusPos: { x: round2(cx), z: round2(cz) },
          });
        }
      }
    }
  } else if (replay.meta.mode === "control") {
    // 3e. Control Zone Captures & Rapid Team Wipes
    for (const ev of replay.events) {
      if (ev.type !== "zone_capture" || ev.tMs < liveStartMs) continue;
      const roundLabel = findRoundLabel(replay.rounds, ev.tMs);
      const { clipStartMs, clipEndMs } = clampClipWindow(
        ev.tMs - 5_000,
        ev.tMs + 3_500,
        liveStartMs,
        durationMs,
      );
      candidates.push({
        id: nextId("zone_swing", ev.tMs),
        kind: "zone_swing",
        title: `Zone Capture${roundLabel ? ` · ${roundLabel}` : ""}`,
        subtitle: `Objective secured${roundLabel ? ` in ${roundLabel}` : ""}`,
        tMs: ev.tMs,
        clipStartMs,
        clipEndMs,
        impactScore: 81,
        team: ev.team ?? null,
        roundLabel,
        focusPos: resolvePos(ev.x, ev.z, ev.actorId, ev.tMs),
      });
    }

    // Rapid 3-kill team burst within 6s
    for (const team of [0, 1] as const) {
      const teamKills = kills.filter((k) => {
        const p = k.actorId ? playerById.get(k.actorId) : undefined;
        return p?.team === team;
      });
      let i = 0;
      while (i < teamKills.length) {
        let j = i;
        while (j + 1 < teamKills.length && teamKills[j + 1].tMs - teamKills[i].tMs <= 6_000) {
          j++;
        }
        const count = j - i + 1;
        if (count >= 3) {
          const first = teamKills[i];
          const last = teamKills[j];
          const roundLabel = findRoundLabel(replay.rounds, first.tMs);
          const { clipStartMs, clipEndMs } = clampClipWindow(
            first.tMs - 3_000,
            last.tMs + 3_500,
            liveStartMs,
            durationMs,
          );
          candidates.push({
            id: nextId("zone_swing", first.tMs),
            kind: "zone_swing",
            title: `${count}-Kill Swing${roundLabel ? ` · ${roundLabel}` : ""}`,
            subtitle: `Team life-swing burst (${count} kills in ${((last.tMs - first.tMs) / 1000).toFixed(1)}s)`,
            tMs: first.tMs,
            clipStartMs,
            clipEndMs,
            impactScore: Math.min(90, 78 + count * 3),
            team,
            roundLabel,
            focusPos: resolvePos(first.x, first.z, first.actorId, first.tMs),
          });
          i = j + 1;
        } else {
          i++;
        }
      }
    }
  }

  // Slight boost (+2) if the turning point belongs to the coach's focusTeam so ties prefer their roster
  const scored = candidates.map((item) => ({
    ...item,
    _rankScore:
      item.impactScore + (options?.focusTeam !== undefined && item.team === options.focusTeam ? 2 : 0),
  }));

  // Rank descending, suppress temporally overlapping lower-priority moments
  scored.sort((a, b) => b._rankScore - a._rankScore || a.tMs - b.tMs);

  const selected: TurningPointItem[] = [];
  for (const cand of scored) {
    if (selected.length >= maxItems) break;
    const tooClose = selected.some((kept) => Math.abs(kept.tMs - cand.tMs) < minSeparationMs);
    if (tooClose) continue;
    const { _rankScore: _ignored, ...clean } = cand;
    selected.push(clean);
  }

  // Return chronologically for smooth highlight-reel playback
  selected.sort((a, b) => a.tMs - b.tMs);
  return selected;
}
