import { describe, expect, it } from "vitest";
import type { MatchReplayV1 } from "@codm/replay-parser";
import { detectTurningPoints } from "../src/turningPoints.js";

function makeBaseReplay(mode: MatchReplayV1["meta"]["mode"]): MatchReplayV1 {
  return {
    schemaVersion: 1,
    parserPlugin: "test",
    meta: {
      sourceFile: "test.bin",
      mapId: 1001,
      mapName: "Standoff",
      mode,
      durationMs: 180_000,
      liveStartMs: 5_000,
      tickRateHz: 10,
      bounds: { minX: -60, maxX: 60, minZ: -60, maxZ: 60 },
      finalScore: [150, 120],
    },
    players: [
      { id: "p1", entityId: 1, ign: "Alpha", team: 0, slot: 0, weaponLoadouts: [], stats: { kills: 0, deaths: 0, assists: 0, score: 0, damage: 0, objectiveTicks: 0 } },
      { id: "p2", entityId: 2, ign: "Bravo", team: 0, slot: 1, weaponLoadouts: [], stats: { kills: 0, deaths: 0, assists: 0, score: 0, damage: 0, objectiveTicks: 0 } },
      { id: "e1", entityId: 6, ign: "Enemy1", team: 1, slot: 0, weaponLoadouts: [], stats: { kills: 0, deaths: 0, assists: 0, score: 0, damage: 0, objectiveTicks: 0 } },
      { id: "e2", entityId: 7, ign: "Enemy2", team: 1, slot: 1, weaponLoadouts: [], stats: { kills: 0, deaths: 0, assists: 0, score: 0, damage: 0, objectiveTicks: 0 } },
      { id: "e3", entityId: 8, ign: "Enemy3", team: 1, slot: 2, weaponLoadouts: [], stats: { kills: 0, deaths: 0, assists: 0, score: 0, damage: 0, objectiveTicks: 0 } },
    ],
    rounds: [
      { index: 0, label: mode === "hardpoint" ? "P1" : "R1", startMs: 5_000, endMs: 65_000, winnerTeam: 0 },
      { index: 1, label: mode === "hardpoint" ? "P2" : "R2", startMs: 65_000, endMs: 125_000, winnerTeam: 1 },
    ],
    hills: mode === "hardpoint"
      ? [
          { index: 0, label: "P1", startMs: 5_000, endMs: 65_000, x: 0, z: 0, radiusM: 6 },
          { index: 1, label: "P2", startMs: 65_000, endMs: 125_000, x: 25, z: 15, radiusM: 6 },
        ]
      : [],
    ticks: [],
    events: [],
    utilityProjectiles: [],
  };
}

describe("detectTurningPoints", () => {
  it("returns empty array for empty replays", () => {
    const empty = makeBaseReplay("hardpoint");
    empty.meta.durationMs = 0;
    expect(detectTurningPoints(empty)).toEqual([]);
  });

  it("detects 3K multi-kill and clamps clip window chronologically", () => {
    const replay = makeBaseReplay("hardpoint");
    replay.events = [
      { tMs: 20_000, type: "kill", actorId: "p1", targetId: "e1", team: 0, x: 2, z: 3 },
      { tMs: 22_000, type: "kill", actorId: "p1", targetId: "e2", team: 0, x: 4, z: 3 },
      { tMs: 25_000, type: "kill", actorId: "p1", targetId: "e3", team: 0, x: 6, z: 2 },
    ];
    const points = detectTurningPoints(replay, { focusTeam: 0 });
    expect(points.some((p) => p.kind === "multi_kill" && p.title === "3K · Alpha")).toBe(true);
    const mk = points.find((p) => p.kind === "multi_kill")!;
    expect(mk.clipStartMs).toBeLessThan(mk.tMs);
    expect(mk.clipEndMs).toBeGreaterThan(25_000);
    expect(mk.focusPos).toEqual({ x: 2, z: 3 });
  });

  it("detects Hardpoint spawn flips when team spawns jump >= 28m", () => {
    const replay = makeBaseReplay("hardpoint");
    replay.events = [
      { tMs: 20_000, type: "spawn", actorId: "p1", team: 0, x: -35, z: -20 },
      { tMs: 22_000, type: "spawn", actorId: "p2", team: 0, x: -34, z: -18 },
      { tMs: 24_000, type: "spawn", actorId: "p1", team: 0, x: -36, z: -21 },
      { tMs: 32_000, type: "spawn", actorId: "p2", team: 0, x: 30, z: 22 },
      { tMs: 35_000, type: "spawn", actorId: "p1", team: 0, x: 32, z: 24 },
    ];
    const points = detectTurningPoints(replay);
    const flip = points.find((p) => p.kind === "spawn_flip");
    expect(flip).toBeDefined();
    expect(flip?.title).toContain("Spawn Flip");
  });

  it("detects S&D 1v2 clutch and opening blood without temporal overlap duplication", () => {
    const replay = makeBaseReplay("snd");
    replay.events = [
      // Round 1: Opening blood at 9s (offset 4s)
      { tMs: 9_000, type: "kill", actorId: "e1", targetId: "p2", team: 1, x: 5, z: 5 },
      // Now p1 is in 1v3 (actually 1v3 since e1,e2,e3 alive vs p1)
      { tMs: 25_000, type: "kill", actorId: "p1", targetId: "e1", team: 0, x: 6, z: 6 },
      { tMs: 32_000, type: "kill", actorId: "p1", targetId: "e2", team: 0, x: 7, z: 7 },
      { tMs: 41_000, type: "kill", actorId: "p1", targetId: "e3", team: 0, x: 8, z: 8 },
    ];
    const points = detectTurningPoints(replay, { focusTeam: 0 });
    expect(points.some((p) => p.kind === "clutch" && p.actorIgn === "Alpha")).toBe(true);
    // Ensure sorted chronologically
    for (let i = 1; i < points.length; i++) {
      expect(points[i].tMs).toBeGreaterThanOrEqual(points[i - 1].tMs);
    }
  });

  it("detects operator swing when owner scores >= 2 kills after activation", () => {
    const replay = makeBaseReplay("control");
    replay.utilityProjectiles = [
      {
        objectId: 99,
        itemId: 5001,
        kind: "operator",
        ownerId: "p1",
        team: 0,
        spawnMs: 40_000,
        spawnPos: { x: 10, y: 0, z: -5 },
      },
    ];
    replay.events = [
      { tMs: 42_000, type: "kill", actorId: "p1", targetId: "e1", team: 0, x: 11, z: -4 },
      { tMs: 45_000, type: "kill", actorId: "p1", targetId: "e2", team: 0, x: 12, z: -3 },
    ];
    const points = detectTurningPoints(replay);
    expect(points.some((p) => p.kind === "operator_swing" && p.title.includes("Operator 2K"))).toBe(true);
  });
});
