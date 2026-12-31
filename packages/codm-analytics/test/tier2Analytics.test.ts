import { describe, expect, it } from "vitest";
import { detectPovPairingGroups, type MatchReplayV1 } from "@codm/replay-parser";
import {
  aggregateDuoSynergy,
  analyzeCrossfires,
  analyzeUltEconomy,
  buildVetoSequence,
  evaluateVetoCandidates,
  formatDiscordVetoPlan,
  resolveVetoMapPool,
  simulateRemainingVeto,
} from "../src/index.js";

function makeReplay(): MatchReplayV1 {
  return {
    schemaVersion: 1,
    parserPlugin: "test",
    meta: {
      replayHash: "hash-t2",
      matchSessionId: "sess-123",
      region: "garena",
      recordedAt: 1700000000,
      mapId: 269549592,
      mapName: "Takeoff",
      mode: "hardpoint",
      durationMs: 240_000,
      finalScore: [250, 210],
      povPlayerIds: ["p1"],
      formatVersion: 1,
      bounds: { minX: -60, maxX: 60, minY: 0, maxY: 12, minZ: -60, maxZ: 60 },
    },
    players: [
      {
        id: "p1",
        entityId: 1,
        ign: "Alpha",
        team: 0,
        slot: 0,
        weaponLoadouts: [],
        equippedOperatorSkillId: 11002,
        stats: { kills: 5, deaths: 1, assists: 1, score: 1200, damage: 600, objectiveTicks: 10 },
      },
      {
        id: "p2",
        entityId: 2,
        ign: "Bravo",
        team: 0,
        slot: 1,
        weaponLoadouts: [],
        equippedOperatorSkillId: 11004,
        stats: { kills: 3, deaths: 2, assists: 2, score: 900, damage: 450, objectiveTicks: 15 },
      },
      {
        id: "e1",
        entityId: 6,
        ign: "Enemy1",
        team: 1,
        slot: 0,
        weaponLoadouts: [],
        equippedOperatorSkillId: 11001,
        stats: { kills: 2, deaths: 4, assists: 0, score: 700, damage: 300, objectiveTicks: 5 },
      },
      {
        id: "e2",
        entityId: 7,
        ign: "Enemy2",
        team: 1,
        slot: 1,
        weaponLoadouts: [],
        stats: { kills: 1, deaths: 4, assists: 1, score: 500, damage: 250, objectiveTicks: 8 },
      },
    ],
    rounds: [],
    ticks: [
      // t = 10_000: Crossfire setup (Alpha at (-10, 0), Bravo at (0, 10) aiming toward Enemy1 at (0, 0) -> 90 deg!)
      {
        tMs: 10_000,
        entities: [
          { playerId: "p1", x: -10, y: 1, z: 0, yawDeg: 0, hp: 100, alive: true },
          { playerId: "p2", x: 0, y: 5, z: 10, yawDeg: 270, hp: 100, alive: true },
          { playerId: "e1", x: 0, y: 1, z: 0, yawDeg: 180, hp: 100, alive: true },
          { playerId: "e2", x: 25, y: 1, z: 0, yawDeg: 180, hp: 100, alive: true },
        ],
      },
      // t = 20_000: Trade opportunity (Enemy1 kills Bravo at (0, 0), Alpha is 8m away and trades 1.5s later)
      {
        tMs: 20_000,
        entities: [
          { playerId: "p1", x: -8, y: 1, z: 0, yawDeg: 0, hp: 100, alive: true },
          { playerId: "p2", x: 0, y: 1, z: 0, yawDeg: 0, hp: 100, alive: true },
          { playerId: "e1", x: 10, y: 1, z: 0, yawDeg: 180, hp: 100, alive: true },
        ],
      },
      // t = 30_000: Stacked warning (Alpha at (0,0) and Bravo at (3,0) both aiming 0 deg -> collinear!)
      {
        tMs: 30_000,
        entities: [
          { playerId: "p1", x: 0, y: 1, z: 0, yawDeg: 0, hp: 100, alive: true },
          { playerId: "p2", x: 3, y: 1, z: 0, yawDeg: 2, hp: 100, alive: true },
          { playerId: "e1", x: 20, y: 1, z: 0, yawDeg: 180, hp: 100, alive: true },
        ],
      },
    ],
    events: [
      { tMs: 10_000, type: "kill", actorId: "p1", targetId: "e1", weaponId: 10101, team: 0 },
      { tMs: 20_000, type: "kill", actorId: "e1", targetId: "p2", weaponId: 10101, team: 1 },
      { tMs: 21_500, type: "kill", actorId: "p1", targetId: "e1", weaponId: 10101, team: 0 },
      // Operator kills & shutdown
      { tMs: 72_000, type: "kill", actorId: "p1", targetId: "e1", weaponId: 11002, team: 0 },
      { tMs: 74_000, type: "kill", actorId: "p1", targetId: "e2", weaponId: 11002, team: 0 },
    ],
    operatorChargeTracks: {
      p1: [
        [0, 0],
        [40_000, 100],
        [70_000, 100],
        [71_000, 80],
        [76_000, 0],
      ],
      p2: [
        [0, 0],
        [68_000, 100],
        [73_000, 100],
        [74_000, 75],
        [80_000, 0],
      ],
      e1: [
        [0, 0],
        [65_000, 95],
        [72_000, 96],
      ],
    },
    streakScoreTracks: {
      p1: [
        [0, 0],
        [40_000, 500],
        [74_000, 900],
      ],
    },
  };
}

describe("Tier 2 Analytics: Ult Economy Timeline", () => {
  it("detects charge race winner, held-too-long window, chained pops, and shutdowns", () => {
    const res = analyzeUltEconomy(makeReplay(), { focusTeam: 0, heldTooLongSec: 25 });
    expect(res.hasChargeTelemetry).toBe(true);
    expect(res.chargeRaceWinner?.playerId).toBe("p1");
    expect(res.chargeRaceWinner?.firstReadyMs).toBe(40_000);

    const p1 = res.players.find((p) => p.playerId === "p1")!;
    expect(p1.totalHeldAt100Sec).toBeGreaterThanOrEqual(30);
    expect(p1.heldTooLongCount).toBe(1);
    expect(p1.activations.length).toBe(1);
    expect(p1.activations[0].killsDuring).toBe(2);
    // p2 popped at 73s, within 8s of p1 popping at 70s -> chained!
    expect(p1.activations[0].chainedWith).toContain("Bravo");
    // e1 died at 72s while at 96% charge -> shutdown!
    expect(res.shutdowns.length).toBe(1);
    expect(res.shutdowns[0].killerId).toBe("p1");
    expect(res.shutdowns[0].victimId).toBe("e1");
    expect(p1.shutdownsEarned).toBe(1);
    expect(res.takeaways.length).toBeGreaterThan(0);
  });
});

describe("Tier 2 Analytics: Crossfire & Duo Synergy", () => {
  it("detects 90-deg crossfires, trade execution, stacked warnings, and aggregates duos", () => {
    const res = analyzeCrossfires(makeReplay());
    expect(res.crossfires.length).toBe(1);
    expect(res.crossfires[0].angleDeg).toBe(90);
    expect(res.crossfires[0].killerId).toBe("p1");
    expect(res.crossfires[0].partnerId).toBe("p2");

    expect(res.stackedWarnings.length).toBe(1);
    expect(res.stackedWarnings[0].separationM).toBe(3);

    const duo = res.duos.find((d) => d.team === 0)!;
    expect(duo.crossfireKills).toBe(1);
    expect(duo.tradesForEachOther).toBe(1);
    expect(duo.tradeOpportunities).toBe(1);
    expect(duo.tradeRatePct).toBe(100);

    const agg = aggregateDuoSynergy([{ duos: res.duos, focusTeam: 0 }]);
    expect(agg.length).toBe(1);
    expect(agg[0].matchesTogether).toBe(1);
    expect(agg[0].synergyScore).toBeGreaterThan(50);
  });
});

describe("Tier 2 Analytics: Pre-Match Veto Strategist", () => {
  it("recommends banning opponent's strongest map and picking our strongest map", () => {
    const ourStats = [
      { mapId: 269549592, mapName: "Takeoff", mode: "hardpoint" as const, matches: 10, wins: 9, losses: 1, winRatePct: 90 },
      { mapId: 269549652, mapName: "Hacienda", mode: "hardpoint" as const, matches: 9, wins: 2, losses: 7, winRatePct: 22.2 },
    ];
    const oppStats = [
      { mapId: 269549652, mapName: "Hacienda", mode: "hardpoint" as const, matches: 8, wins: 7, losses: 1, winRatePct: 87.5 },
      { mapId: 269549592, mapName: "Takeoff", mode: "hardpoint" as const, matches: 6, wins: 2, losses: 4, winRatePct: 33.3 },
    ];
    const pool = resolveVetoMapPool(ourStats, oppStats);
    const seq = buildVetoSequence("bo5", "us");
    expect(seq.length).toBe(11);

    const banRecs = evaluateVetoCandidates({
      pool,
      mode: "hardpoint",
      takenKeys: new Set(),
      ourMapStats: ourStats,
      oppMapStats: oppStats,
      actor: "us",
      action: "ban",
    });
    expect(banRecs[0].entry.mapName).toBe("Hacienda");

    const pickRecs = evaluateVetoCandidates({
      pool,
      mode: "hardpoint",
      takenKeys: new Set(["269549652:hardpoint"]),
      ourMapStats: ourStats,
      oppMapStats: oppStats,
      actor: "us",
      action: "pick",
    });
    expect(pickRecs[0].entry.mapName).toBe("Takeoff");

    const sim = simulateRemainingVeto({
      sequence: seq,
      existingDecisions: [],
      pool,
      ourMapStats: ourStats,
      oppMapStats: oppStats,
    });
    expect(sim.length).toBe(11);

    const md = formatDiscordVetoPlan({
      teamName: "Team PRISM",
      opponentName: "Rivals",
      format: "bo5",
      decisions: sim,
      sequence: seq,
    });
    expect(md).toContain("PRISM Pre-Match Veto Plan (BO5)");
    expect(md).toContain("Map 1 · HP");
  });
});

describe("Tier 2 Parser: Multi-POV Auto-Pairing Detector", () => {
  it("groups matching POVs by session ID or fallback roster+time overlap", () => {
    const groups = detectPovPairingGroups([
      {
        key: "r1",
        matchSessionId: "0",
        mapId: 269549592,
        mode: "hardpoint",
        recordedAt: 1700000000,
        playerIds: ["p1", "p2", "p3", "p4", "p5", "e1", "e2"],
        povPlayerIds: ["p1"],
      },
      {
        key: "r2",
        matchSessionId: "0",
        mapId: 269549592,
        mode: "hardpoint",
        recordedAt: 1700000045,
        playerIds: ["p1", "p2", "p3", "p4", "p5", "e1", "e3"],
        povPlayerIds: ["p2"],
      },
      {
        key: "r3",
        matchSessionId: "sess-999",
        mapId: 269549600,
        mode: "snd",
        recordedAt: 1700090000,
        playerIds: ["p1", "p2"],
        povPlayerIds: ["p1"],
      },
      {
        key: "r4",
        matchSessionId: "sess-999",
        mapId: 269549600,
        mode: "snd",
        recordedAt: 1700090020,
        playerIds: ["p1", "p2"],
        povPlayerIds: ["p3"],
      },
    ]);

    expect(groups.length).toBe(2);
    expect(groups.some((g) => g.reason === "roster_time_match" && g.items.length === 2)).toBe(true);
    expect(groups.some((g) => g.reason === "session_id" && g.items.length === 2)).toBe(true);
  });
});
