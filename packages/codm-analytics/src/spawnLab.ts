import { round2 } from "./utils.js";

export interface SpawnLabPoint {
  x: number;
  z: number;
}

export interface SpawnLabCandidate {
  id: string;
  label: string;
  x: number;
  z: number;
  /** Empirical weight from historical team scrim spawns (default 1) */
  empiricalWeight?: number;
}

export interface PredictedSpawnZone {
  id: string;
  label: string;
  x: number;
  z: number;
  radiusM: number;
  probabilityPct: number;
  status: "primary" | "secondary" | "flip_risk" | "blocked";
  nearestFriendlyM: number;
  distToHillM: number;
}

export interface SpawnLabPrediction {
  hill: SpawnLabPoint;
  zones: PredictedSpawnZone[];
  /** 0..100 likelihood that enemy spawns are flipping behind our hill */
  flipRiskPct: number;
  status: "safe_anchor" | "contested" | "flip_danger";
  statusLabel: string;
  coachingCallout: string;
  recommendedAnchor: { x: number; z: number; radiusM: number };
  /** Over-extension danger line dividing safe anchor half from flip-triggering push half */
  dangerLine: { x1: number; z1: number; x2: number; z2: number };
  /** 0-based indices of friendly player tokens currently pushing past the over-extension line */
  overExtendedPlayerIndices: number[];
}

export interface PredictHardpointSpawnsInput {
  hill: SpawnLabPoint;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  friendlyPlayers: SpawnLabPoint[];
  /** Optional historical spawn cluster centers from real team .bin scrims */
  empiricalCandidates?: SpawnLabCandidate[];
}

/**
 * Generates perimeter & flank spawn candidates around map bounds when empirical history is sparse.
 */
function buildDefaultCandidates(
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
  hill: SpawnLabPoint,
): SpawnLabCandidate[] {
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  const rx = Math.max(12, (bounds.maxX - bounds.minX) * 0.4);
  const rz = Math.max(12, (bounds.maxZ - bounds.minZ) * 0.4);

  const ring: Array<[string, number, number]> = [
    ["North Back", cx, cz - rz],
    ["South Back", cx, cz + rz],
    ["West Back", cx - rx, cz],
    ["East Back", cx + rx, cz],
    ["NW Corner", cx - rx * 0.78, cz - rz * 0.78],
    ["NE Corner", cx + rx * 0.78, cz - rz * 0.78],
    ["SW Corner", cx - rx * 0.78, cz + rz * 0.78],
    ["SE Corner", cx + rx * 0.78, cz + rz * 0.78],
  ];

  // Filter out any candidate sitting right on top of the active hill (<12m)
  return ring
    .filter(([, x, z]) => Math.hypot(x - hill.x, z - hill.z) >= 12)
    .map(([label, x, z], idx) => ({
      id: `grid-${idx}`,
      label,
      x: round2(x),
      z: round2(z),
      empiricalWeight: 1,
    }));
}

/**
 * Interactive Hardpoint Spawn Anchor & Flip Predictor:
 * Models CODM Hardpoint spawn repulsion (enemy avoids spawning within ~18m of friendlies),
 * good-spawn anchor control (holding the closer anchor half pushes enemies to the far side),
 * and over-extension flip detection (pushing past the danger line flips enemies right behind your hill!).
 */
export function predictHardpointSpawns(input: PredictHardpointSpawnsInput): SpawnLabPrediction {
  const { hill, bounds, friendlyPlayers } = input;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  const mapSpan = Math.max(30, Math.hypot(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ));

  // Blend empirical scrim spawn clusters with perimeter grid so the whole map stays responsive
  const defaults = buildDefaultCandidates(bounds, hill);
  const candidates: SpawnLabCandidate[] = [];
  if (input.empiricalCandidates && input.empiricalCandidates.length > 0) {
    for (const ec of input.empiricalCandidates) {
      candidates.push({ ...ec, empiricalWeight: Math.max(1.2, ec.empiricalWeight ?? 2) });
    }
    for (const def of defaults) {
      const nearEmp = candidates.some((c) => Math.hypot(c.x - def.x, c.z - def.z) < 14);
      if (!nearEmp) candidates.push({ ...def, empiricalWeight: 0.65 });
    }
  } else {
    candidates.push(...defaults);
  }

  // Determine the "Good Spawn / Anchor" side:
  // Direction from map center through the active hill toward the nearest back-spawn edge
  let ax = hill.x - cx;
  let az = hill.z - cz;
  const aLen = Math.hypot(ax, az);
  if (aLen < 3) {
    // Center hill (like P1): pick the side currently closest to our team's centroid
    if (friendlyPlayers.length > 0) {
      const fx = friendlyPlayers.reduce((s, p) => s + p.x, 0) / friendlyPlayers.length;
      const fz = friendlyPlayers.reduce((s, p) => s + p.z, 0) / friendlyPlayers.length;
      ax = fx - hill.x;
      az = fz - hill.z;
    } else {
      ax = 0;
      az = -1;
    }
  }
  const normLen = Math.max(1e-4, Math.hypot(ax, az));
  const ux = ax / normLen;
  const uz = az / normLen;

  // Recommended Anchor Zone sits ~16–22m behind the hill along (ux, uz), clamped inside map bounds
  const anchorDist = Math.min(24, mapSpan * 0.22);
  const padX = (bounds.maxX - bounds.minX) * 0.1;
  const padZ = (bounds.maxZ - bounds.minZ) * 0.1;
  const anchorX = Math.max(
    bounds.minX + padX,
    Math.min(bounds.maxX - padX, hill.x + ux * anchorDist),
  );
  const anchorZ = Math.max(
    bounds.minZ + padZ,
    Math.min(bounds.maxZ - padZ, hill.z + uz * anchorDist),
  );

  // Over-Extension Danger Line sits ~12m PAST the hill toward the enemy half (-ux, -uz)
  const lineCenterX = hill.x - ux * 12;
  const lineCenterZ = hill.z - uz * 12;
  const perpX = -uz;
  const perpZ = ux;
  const halfLen = Math.min(34, mapSpan * 0.32);
  const dangerLine = {
    x1: round2(lineCenterX - perpX * halfLen),
    z1: round2(lineCenterZ - perpZ * halfLen),
    x2: round2(lineCenterX + perpX * halfLen),
    z2: round2(lineCenterZ + perpZ * halfLen),
  };

  // Detect any friendly players crossing past the Over-Extension Danger Line into enemy spawn territory
  const overExtendedPlayerIndices: number[] = [];
  friendlyPlayers.forEach((fp, idx) => {
    // Projection along enemy-side axis (-ux, -uz) relative to hill
    const pushDepth = (fp.x - hill.x) * -ux + (fp.z - hill.z) * -uz;
    if (pushDepth > 12) {
      overExtendedPlayerIndices.push(idx);
    }
  });

  // Score each candidate enemy spawn zone:
  // Enemies prefer spawning FAR from friendly players (especially >18m), and closer to the hill once safe
  const scored = candidates.map((c) => {
    let minFriendlyM = Infinity;
    let sumInvSq = 0;
    for (const fp of friendlyPlayers) {
      const d = Math.hypot(c.x - fp.x, c.z - fp.z);
      if (d < minFriendlyM) minFriendlyM = d;
      sumInvSq += 1 / Math.max(25, d * d);
    }
    if (!Number.isFinite(minFriendlyM)) minFriendlyM = 45;
    const distToHillM = Math.hypot(c.x - hill.x, c.z - hill.z);

    // Hard block radius when a friendly stands within 16m
    const blocked = minFriendlyM < 16;
    const safetyFactor = blocked
      ? 0.02
      : Math.min(1.8, Math.pow(Math.min(minFriendlyM, 50) / 24, 1.8));
    // Prefer spawns not insanely far if safe, weighted by empirical frequency
    const hillBias = 1 / (1 + distToHillM / Math.max(35, mapSpan * 0.6));
    const repulsionPenalty = 1 / (1 + sumInvSq * 180);
    const rawScore = Math.max(
      0.001,
      (c.empiricalWeight ?? 1) * safetyFactor * hillBias * repulsionPenalty,
    );

    // Is this zone on our "Good Anchor" side behind the hill?
    const anchorSideProj = (c.x - hill.x) * ux + (c.z - hill.z) * uz;
    const isBehindOurHill = anchorSideProj > 4;

    return {
      c,
      minFriendlyM: round2(minFriendlyM),
      distToHillM: round2(distToHillM),
      blocked,
      rawScore,
      isBehindOurHill,
    };
  });

  const totalScore = scored.reduce((s, x) => s + x.rawScore, 0);
  const zones: PredictedSpawnZone[] = scored
    .map((item) => {
      const probabilityPct = round2((item.rawScore / Math.max(1e-6, totalScore)) * 100);
      let status: PredictedSpawnZone["status"] = "secondary";
      if (item.blocked || probabilityPct < 4) {
        status = "blocked";
      } else if (item.isBehindOurHill && probabilityPct >= 16) {
        status = "flip_risk";
      } else if (probabilityPct >= 22) {
        status = "primary";
      }
      return {
        id: item.c.id,
        label: item.c.label,
        x: item.c.x,
        z: item.c.z,
        radiusM: status === "primary" || status === "flip_risk" ? 9 : 6.5,
        probabilityPct,
        status,
        nearestFriendlyM: item.minFriendlyM,
        distToHillM: item.distToHillM,
      };
    })
    .sort((a, b) => b.probabilityPct - a.probabilityPct);

  // Flip Risk % = probability mass spawning behind our hill + over-extension pressure
  const behindMassPct = zones
    .filter((z) => {
      const proj = (z.x - hill.x) * ux + (z.z - hill.z) * uz;
      return proj > 4;
    })
    .reduce((s, z) => s + z.probabilityPct, 0);

  const hasAnchorHolder = friendlyPlayers.some(
    (fp) => Math.hypot(fp.x - anchorX, fp.z - anchorZ) <= 18,
  );
  const overExtBonus = overExtendedPlayerIndices.length * 14;
  const anchorRelief = hasAnchorHolder ? -18 : 10;
  const flipRiskPct = Math.max(
    0,
    Math.min(100, Math.round(behindMassPct * 0.85 + overExtBonus + anchorRelief)),
  );

  let status: SpawnLabPrediction["status"] = "safe_anchor";
  let statusLabel = "SAFE ANCHOR";
  let coachingCallout =
    "Good spawn locked — anchor blocks back spawns and forces enemies to spawn far side.";

  if (flipRiskPct >= 58) {
    status = "flip_danger";
    statusLabel = "FLIP DANGER";
    coachingCallout =
      overExtendedPlayerIndices.length > 0
        ? `Player${overExtendedPlayerIndices.length > 1 ? "s" : ""} ${overExtendedPlayerIndices.map((i) => `#${i + 1}`).join(", ")} crossed the over-extension line — enemies are flipping behind your hill!`
        : "Back anchor is wide open — move 1 player into the green Anchor Zone immediately to prevent a spawn flip.";
  } else if (flipRiskPct >= 32) {
    status = "contested";
    statusLabel = "SPLIT / CONTESTED";
    coachingCallout = hasAnchorHolder
      ? "Anchor is holding, but forward pressure is creating split-spawn risk. Pull entry back before the danger line."
      : "No dedicated anchor in the back zone — one death on hill could give enemies back spawns.";
  }

  return {
    hill,
    zones,
    flipRiskPct,
    status,
    statusLabel,
    coachingCallout,
    recommendedAnchor: { x: round2(anchorX), z: round2(anchorZ), radiusM: 11 },
    dangerLine,
    overExtendedPlayerIndices,
  };
}
