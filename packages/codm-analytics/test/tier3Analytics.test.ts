import { describe, expect, it } from "vitest";
import type { MatchReplayV1 } from "@codm/replay-parser";
import {
  analyzeDuelForensics,
  askPrismCopilot,
  predictHardpointSpawns,
} from "../src/index.js";

function makeDuelReplay(): MatchReplayV1 {
  return {
    schemaVersion: 1,
    parserPlugin: "test",
    meta: {
      replayHash: "hash-t3",
      matchSessionId: "sess-t3",
      region: "garena",
      recordedAt: 1700000000,
      mapId: 269549592,
      mapName: "Takeoff",
      mode: "hardpoint",
      durationMs: 180_000,
      finalScore: [220, 250],
      povPlayerIds: ["p1"],
      formatVersion: 1,
      bounds: { minX: -60, maxX: 60, minY: 0, maxY: 10, minZ: -60, maxZ: 60 },
    },
    players: [
      {
        id: "p1",
        entityId: 1,
        ign: "Viper",
        team: 0,
        slot: 0,
        weaponLoadouts: [10101],
        equippedOperatorSkillId: 11002,
        stats: { kills: 3, deaths: 1, assists: 0, score: 800, damage: 420, objectiveTicks: 8 },
        profile: { accountBind: "garena", avgPingMs: 22 },
      },
      {
        id: "p2",
        entityId: 2,
        ign: "Kestrel",
        team: 0,
        slot: 1,
        weaponLoadouts: [10101],
        stats: { kills: 2, deaths: 1, assists: 1, score: 650, damage: 300, objectiveTicks: 12 },
      },
      {
        id: "e1",
        entityId: 6,
        ign: "Enemy1",
        team: 1,
        slot: 0,
        weaponLoadouts: [10101],
        stats: { kills: 1, deaths: 3, assists: 0, score: 450, damage: 200, objectiveTicks: 5 },
        profile: { accountBind: "garena", avgPingMs: 48 },
      },
    ],
    rounds: [],
    ticks: [
      {
        tMs: 19_700,
        entities: [
          { playerId: "p1", x: -10, y: 4.5, z: 0, yawDeg: 4, hp: 100, alive: true, stance: "slide" },
          { playerId: "p2", x: 0, y: 1.0, z: 10, yawDeg: 270, hp: 100, alive: true, stance: "stand" },
          { playerId: "e1", x: 0, y: 1.0, z: 0, yawDeg: 110, hp: 100, alive: true, stance: "sprint" },
        ],
      },
      {
        tMs: 20_000,
        entities: [
          { playerId: "p1", x: -10, y: 4.5, z: 0, yawDeg: 2, hp: 82, alive: true, stance: "slide" },
          { playerId: "p2", x: 0, y: 1.0, z: 10, yawDeg: 270, hp: 100, alive: true, stance: "stand" },
          { playerId: "e1", x: 0, y: 1.0, z: 0, yawDeg: 115, hp: 0, alive: false, stance: "sprint" },
        ],
      },
    ],
    events: [
      { tMs: 19_650, type: "damage", actorId: "p1", targetId: "e1", data: { damage: 36, headshot: true } },
      { tMs: 19_800, type: "damage", actorId: "e1", targetId: "p1", data: { damage: 18 } },
      { tMs: 20_000, type: "kill", actorId: "p1", targetId: "e1", weaponId: 10101, team: 0, x: 0, y: 1.0, z: 0 },
      { tMs: 21_400, type: "kill", actorId: "e1", targetId: "p1", weaponId: 10101, team: 1, x: -10, y: 4.5, z: 0 },
    ],
    operatorChargeTracks: {
      p1: [
        [0, 0],
        [40_000, 100],
        [80_000, 100],
      ],
    },
  };
}

describe("Tier 3: Duel Forensics 1v1 Analyzer", () => {
  it("computes distance, elevation delta, pre-aim error, stance, ping, first-shot lead, and trade info", () => {
    const rep = makeDuelReplay();
    const killEv = rep.events.find((e) => e.type === "kill")!;
    const report = analyzeDuelForensics(rep, killEv);
    expect(report).not.toBeNull();
    expect(report!.distanceM).toBe(10);
    expect(report!.elevationDeltaM).toBe(3.5);
    expect(report!.killerPreAimErrorDeg).toBeLessThanOrEqual(5);
    expect(report!.victimPreAimErrorDeg).toBeGreaterThan(50);
    expect(report!.killerStance).toBe("slide");
    expect(report!.victimStance).toBe("sprint");
    expect(report!.killerPingMs).toBe(22);
    expect(report!.victimPingMs).toBe(48);
    expect(report!.headshot).toBe(true);
    expect(report!.firstShotAdvantageMs).toBe(150);
    expect(report!.crossfire?.partnerIgn).toBe("Kestrel");
    expect(report!.traded?.tradedInMs).toBe(1400);
  });
});

describe("Tier 3: Hardpoint Spawn Anchor & Flip Lab", () => {
  it("shows SAFE ANCHOR when anchor holds back spawn and FLIP DANGER when friendlies over-extend", () => {
    const bounds = { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };
    const hill = { x: 0, z: -20 };

    // Anchor holding behind hill at (0, -38), team holding around hill -> safe!
    const safe = predictHardpointSpawns({
      hill,
      bounds,
      friendlyPlayers: [
        { x: 0, z: -38 },
        { x: -4, z: -22 },
        { x: 5, z: -19 },
        { x: -10, z: -16 },
        { x: 10, z: -15 },
      ],
    });
    expect(safe.status).toBe("safe_anchor");
    expect(safe.overExtendedPlayerIndices.length).toBe(0);
    expect(safe.zones.reduce((s, z) => s + z.probabilityPct, 0)).toBeCloseTo(100, 0);

    // Team pushes way past hill into enemy spawn half (z = +25..+38) leaving back open -> FLIP DANGER!
    const flipped = predictHardpointSpawns({
      hill,
      bounds,
      friendlyPlayers: [
        { x: -5, z: 22 },
        { x: 5, z: 28 },
        { x: 0, z: 35 },
        { x: -12, z: 18 },
        { x: 12, z: 20 },
      ],
    });
    expect(flipped.overExtendedPlayerIndices.length).toBeGreaterThanOrEqual(4);
    expect(flipped.flipRiskPct).toBeGreaterThanOrEqual(58);
    expect(flipped.status).toBe("flip_danger");
  });
});

describe("Tier 3: Grounded Ask PRISM Copilot", () => {
  it("answers ult economy, practice plan, and loss breakdown strictly from telemetry with jump timestamps", () => {
    const rep = makeDuelReplay();
    const ultAns = askPrismCopilot("Who held their operator too long?", {
      replay: rep,
      focusTeam: 0,
      usLabel: "PRISM",
      oppLabel: "Rivals",
    });
    expect(ultAns.intent).toBe("ult_economy");
    expect(ultAns.jumps.length).toBeGreaterThan(0);

    const planAns = askPrismCopilot("Build a 30-min practice plan for tomorrow", {
      replay: rep,
      focusTeam: 0,
      usLabel: "PRISM",
      oppLabel: "Rivals",
    });
    expect(planAns.intent).toBe("practice_plan");
    expect(planAns.bullets.length).toBe(3);

    const diagAns = askPrismCopilot("Why did we lose this map?", {
      replay: rep,
      focusTeam: 0,
      usLabel: "PRISM",
      oppLabel: "Rivals",
    });
    expect(diagAns.intent).toBe("loss_diagnosis");
    expect(diagAns.title).toContain("Loss Breakdown");
  });
});
