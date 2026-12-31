import type { GameMode } from "@codm/replay-parser";
import { round2 } from "./utils.js";

export type VetoMode = "hardpoint" | "snd" | "control";
export type VetoSeriesFormat = "bo5" | "bo7";
export type VetoSide = "us" | "opp";
export type VetoActionType = "ban" | "pick" | "decider";

export interface VetoPoolEntry {
  key: string;
  mapId: number;
  mapName: string;
  mode: VetoMode;
}

export interface VetoMapStatInput {
  mapId: number;
  mapName: string;
  mode: GameMode;
  matches: number;
  wins: number;
  losses: number;
  winRatePct: number;
}

export interface VetoStepTemplate {
  stepIndex: number;
  action: VetoActionType;
  actor: VetoSide | "auto";
  mode: VetoMode;
  label: string;
}

export interface VetoDecision {
  stepIndex: number;
  action: VetoActionType;
  actor: VetoSide | "auto";
  mode: VetoMode;
  mapKey: string;
  mapId: number;
  mapName: string;
}

export interface VetoCandidateEvaluation {
  entry: VetoPoolEntry;
  ourMatches: number;
  ourWinRatePct: number | null;
  /** Opponent win rate against us (or general win rate when provided) */
  oppMatches: number;
  oppWinRatePct: number | null;
  /** Confidence-adjusted expected win probability for us (0..100) */
  ourExpectedWinPct: number;
  /** Net edge in percentage points (+ favors us, - favors opponent) */
  edgePct: number;
  rationale: string;
}

/**
 * Official 2026 CODM Competitive Esports Map Pool aligned with PRISM's calibrated tactical maps.
 */
export const CODM_2026_MAP_POOL: VetoPoolEntry[] = [
  // Hardpoint (5)
  { key: "269549592:hardpoint", mapId: 269549592, mapName: "Takeoff", mode: "hardpoint" },
  { key: "269549600:hardpoint", mapId: 269549600, mapName: "Summit", mode: "hardpoint" },
  { key: "269549652:hardpoint", mapId: 269549652, mapName: "Hacienda", mode: "hardpoint" },
  { key: "269549687:hardpoint", mapId: 269549687, mapName: "Combine", mode: "hardpoint" },
  { key: "269549639:hardpoint", mapId: 269549639, mapName: "Slums", mode: "hardpoint" },
  // Search & Destroy (5)
  { key: "269549589:snd", mapId: 269549589, mapName: "Firing Range", mode: "snd" },
  { key: "270139394:snd", mapId: 270139394, mapName: "Standoff", mode: "snd" },
  { key: "270139414:snd", mapId: 270139414, mapName: "Raid", mode: "snd" },
  { key: "268500997:snd", mapId: 268500997, mapName: "Tunisia", mode: "snd" },
  { key: "268501045:snd", mapId: 268501045, mapName: "Coastal", mode: "snd" },
  // Control (5)
  { key: "270139414:control", mapId: 270139414, mapName: "Raid", mode: "control" },
  { key: "270139394:control", mapId: 270139394, mapName: "Standoff", mode: "control" },
  { key: "270139493:control", mapId: 270139493, mapName: "Crossroads Strike", mode: "control" },
  { key: "269549672:control", mapId: 269549672, mapName: "Arsenal", mode: "control" },
  { key: "269549589:control", mapId: 269549589, mapName: "Firing Range", mode: "control" },
];

export function isVetoMode(mode: GameMode): mode is VetoMode {
  return mode === "hardpoint" || mode === "snd" || mode === "control";
}

export function formatVetoModeShort(mode: VetoMode): string {
  if (mode === "hardpoint") return "HP";
  if (mode === "snd") return "S&D";
  return "CTL";
}

/**
 * Builds the official BO5 or BO7 tournament veto step order.
 * Team A (coin-flip winner) bans first on Hardpoint, Team B bans first on S&D, alternating picks.
 */
export function buildVetoSequence(
  format: VetoSeriesFormat,
  teamA: VetoSide,
): VetoStepTemplate[] {
  const teamB: VetoSide = teamA === "us" ? "opp" : "us";
  if (format === "bo5") {
    return [
      { stepIndex: 0, action: "ban", actor: teamA, mode: "hardpoint", label: "Ban 1 · HP" },
      { stepIndex: 1, action: "ban", actor: teamB, mode: "hardpoint", label: "Ban 2 · HP" },
      { stepIndex: 2, action: "pick", actor: teamA, mode: "hardpoint", label: "Map 1 · HP" },
      { stepIndex: 3, action: "pick", actor: teamB, mode: "hardpoint", label: "Map 4 · HP" },
      { stepIndex: 4, action: "ban", actor: teamB, mode: "snd", label: "Ban 3 · S&D" },
      { stepIndex: 5, action: "ban", actor: teamA, mode: "snd", label: "Ban 4 · S&D" },
      { stepIndex: 6, action: "pick", actor: teamB, mode: "snd", label: "Map 2 · S&D" },
      { stepIndex: 7, action: "pick", actor: teamA, mode: "snd", label: "Map 5 · S&D" },
      { stepIndex: 8, action: "ban", actor: teamA, mode: "control", label: "Ban 5 · CTL" },
      { stepIndex: 9, action: "ban", actor: teamB, mode: "control", label: "Ban 6 · CTL" },
      { stepIndex: 10, action: "pick", actor: teamA, mode: "control", label: "Map 3 · CTL" },
    ];
  }
  // BO7: 2 HP, 3 S&D, 2 Control
  return [
    { stepIndex: 0, action: "ban", actor: teamA, mode: "hardpoint", label: "Ban 1 · HP" },
    { stepIndex: 1, action: "ban", actor: teamB, mode: "hardpoint", label: "Ban 2 · HP" },
    { stepIndex: 2, action: "pick", actor: teamA, mode: "hardpoint", label: "Map 1 · HP" },
    { stepIndex: 3, action: "pick", actor: teamB, mode: "hardpoint", label: "Map 4 · HP" },
    { stepIndex: 4, action: "ban", actor: teamB, mode: "snd", label: "Ban 3 · S&D" },
    { stepIndex: 5, action: "ban", actor: teamA, mode: "snd", label: "Ban 4 · S&D" },
    { stepIndex: 6, action: "pick", actor: teamB, mode: "snd", label: "Map 2 · S&D" },
    { stepIndex: 7, action: "pick", actor: teamA, mode: "snd", label: "Map 5 · S&D" },
    { stepIndex: 8, action: "decider", actor: "auto", mode: "snd", label: "Map 7 · S&D Decider" },
    { stepIndex: 9, action: "ban", actor: teamA, mode: "control", label: "Ban 5 · CTL" },
    { stepIndex: 10, action: "ban", actor: teamB, mode: "control", label: "Ban 6 · CTL" },
    { stepIndex: 11, action: "pick", actor: teamA, mode: "control", label: "Map 3 · CTL" },
    { stepIndex: 12, action: "pick", actor: teamB, mode: "control", label: "Map 6 · CTL" },
  ];
}

/**
 * Bayesian shrinkage toward 50% so small sample sizes (e.g., 1-0) don't overpower 8-2 map strengths.
 */
function shrinkWinRate(wins: number, matches: number, priorStrength = 3): number {
  return ((wins + priorStrength * 0.5) / (matches + priorStrength)) * 100;
}

/**
 * Merges the official 2026 map pool with any extra competitive maps played in team/opponent history.
 */
export function resolveVetoMapPool(
  ourMapStats: VetoMapStatInput[],
  oppMapStats: VetoMapStatInput[] = [],
): VetoPoolEntry[] {
  const byKey = new Map<string, VetoPoolEntry>(CODM_2026_MAP_POOL.map((e) => [e.key, e]));
  for (const s of [...ourMapStats, ...oppMapStats]) {
    if (!isVetoMode(s.mode)) continue;
    const key = `${s.mapId}:${s.mode}`;
    if (!byKey.has(key) && s.mapName && s.mapName !== "Training Range") {
      byKey.set(key, {
        key,
        mapId: s.mapId,
        mapName: s.mapName,
        mode: s.mode,
      });
    }
  }
  return Array.from(byKey.values());
}

/**
 * Evaluates every remaining map/mode candidate in the pool for a given actor & action.
 */
export function evaluateVetoCandidates(params: {
  pool: VetoPoolEntry[];
  mode: VetoMode;
  takenKeys: Set<string>;
  ourMapStats: VetoMapStatInput[];
  /** Opponent stats where wins/winRatePct represent the OPPONENT's win rate */
  oppMapStats?: VetoMapStatInput[];
  actor: VetoSide | "auto";
  action: VetoActionType;
}): VetoCandidateEvaluation[] {
  const ourByKey = new Map<string, VetoMapStatInput>();
  for (const s of params.ourMapStats) {
    if (isVetoMode(s.mode)) ourByKey.set(`${s.mapId}:${s.mode}`, s);
  }
  const oppByKey = new Map<string, VetoMapStatInput>();
  for (const s of params.oppMapStats ?? []) {
    if (isVetoMode(s.mode)) oppByKey.set(`${s.mapId}:${s.mode}`, s);
  }

  const candidates = params.pool.filter(
    (e) => e.mode === params.mode && !params.takenKeys.has(e.key),
  );

  const evals: VetoCandidateEvaluation[] = candidates.map((entry) => {
    const our = ourByKey.get(entry.key);
    const opp = oppByKey.get(entry.key);

    const ourMatches = our?.matches ?? 0;
    const oppMatches = opp?.matches ?? 0;
    const ourWinRatePct = ourMatches > 0 ? round2(our!.winRatePct) : null;
    const oppWinRatePct = oppMatches > 0 ? round2(opp!.winRatePct) : null;

    const ourShrunk = ourMatches > 0 ? shrinkWinRate(our!.wins, ourMatches, 3) : 50;
    const oppShrunk = oppMatches > 0 ? shrinkWinRate(opp!.wins, oppMatches, 2.5) : 50;

    // Combine our overall map strength + head-to-head/opponent map strength
    // If opponent has 70% WR on this map, our head-to-head expectation drops toward 30%
    const expectedUsPct =
      oppMatches > 0
        ? round2(ourShrunk * 0.55 + (100 - oppShrunk) * 0.45)
        : round2(ourShrunk);
    const edgePct = round2(expectedUsPct - 50);

    const parts: string[] = [];
    if (ourWinRatePct !== null) {
      parts.push(`Us ${Math.round(ourWinRatePct)}% (${our!.wins}-${our!.losses})`);
    } else {
      parts.push("Us no scrim data");
    }
    if (oppWinRatePct !== null) {
      parts.push(`Opp ${Math.round(oppWinRatePct)}% (${opp!.wins}-${opp!.losses})`);
    }
    const edgeStr = `${edgePct >= 0 ? "+" : ""}${Math.round(edgePct)}% edge`;
    const rationale = `${parts.join(" · ")} · ${edgeStr}`;

    return {
      entry,
      ourMatches,
      ourWinRatePct,
      oppMatches,
      oppWinRatePct,
      ourExpectedWinPct: expectedUsPct,
      edgePct,
      rationale,
    };
  });

  // Sort best recommendation first for whoever is acting:
  // - Us PICK -> highest edgePct first
  // - Us BAN  -> lowest edgePct first (ban our worst / opponent's strongest!)
  // - Opp PICK -> lowest edgePct first (opponent picks their strongest!)
  // - Opp BAN  -> highest edgePct first (opponent bans our strongest!)
  // - Auto decider -> closest to 50% or remaining map
  evals.sort((a, b) => {
    const preferHighForUs =
      (params.actor === "us" && params.action === "pick") ||
      (params.actor === "opp" && params.action === "ban");
    const preferLowForUs =
      (params.actor === "us" && params.action === "ban") ||
      (params.actor === "opp" && params.action === "pick");

    if (preferHighForUs) {
      return b.edgePct - a.edgePct || b.ourMatches - a.ourMatches;
    }
    if (preferLowForUs) {
      return a.edgePct - b.edgePct || b.oppMatches - a.oppMatches;
    }
    return b.edgePct - a.edgePct;
  });

  return evals;
}

/**
 * Simulates the remaining veto steps greedily using optimal recommendations for both teams.
 */
export function simulateRemainingVeto(params: {
  sequence: VetoStepTemplate[];
  existingDecisions: VetoDecision[];
  pool: VetoPoolEntry[];
  ourMapStats: VetoMapStatInput[];
  oppMapStats?: VetoMapStatInput[];
}): VetoDecision[] {
  const decisions = [...params.existingDecisions];
  const taken = new Set(decisions.map((d) => d.mapKey));

  for (let i = decisions.length; i < params.sequence.length; i++) {
    const step = params.sequence[i];
    const ranked = evaluateVetoCandidates({
      pool: params.pool,
      mode: step.mode,
      takenKeys: taken,
      ourMapStats: params.ourMapStats,
      oppMapStats: params.oppMapStats,
      actor: step.actor,
      action: step.action,
    });
    const chosen = ranked[0];
    if (!chosen) break;
    taken.add(chosen.entry.key);
    decisions.push({
      stepIndex: step.stepIndex,
      action: step.action,
      actor: step.actor,
      mode: step.mode,
      mapKey: chosen.entry.key,
      mapId: chosen.entry.mapId,
      mapName: chosen.entry.mapName,
    });
  }

  return decisions;
}

/**
 * Formats a clean Discord-ready Veto Plan summary.
 */
export function formatDiscordVetoPlan(params: {
  teamName: string;
  opponentName: string;
  format: VetoSeriesFormat;
  decisions: VetoDecision[];
  sequence: VetoStepTemplate[];
}): string {
  const lines: string[] = [
    `**PRISM Pre-Match Veto Plan (${params.format.toUpperCase()})**`,
    `${params.teamName} vs ${params.opponentName}`,
    "",
  ];
  const bans = params.decisions.filter((d) => d.action === "ban");
  const picks = params.decisions.filter((d) => d.action !== "ban");

  if (bans.length > 0) {
    lines.push("**Bans:**");
    for (const b of bans) {
      const side = b.actor === "us" ? params.teamName : params.opponentName;
      lines.push(`- ${side} BAN: **${b.mapName} ${formatVetoModeShort(b.mode)}**`);
    }
    lines.push("");
  }

  if (picks.length > 0) {
    lines.push("**Series Map Order:**");
    // Sort by label number ("Map 1", "Map 2", ...)
    const ordered = [...picks].sort((a, b) => {
      const la = params.sequence[a.stepIndex]?.label ?? "";
      const lb = params.sequence[b.stepIndex]?.label ?? "";
      const na = Number(la.match(/Map\s+(\d+)/i)?.[1] ?? 99);
      const nb = Number(lb.match(/Map\s+(\d+)/i)?.[1] ?? 99);
      return na - nb;
    });
    for (const p of ordered) {
      const stepLabel = params.sequence[p.stepIndex]?.label ?? formatVetoModeShort(p.mode);
      const side =
        p.actor === "auto"
          ? "Decider"
          : p.actor === "us"
            ? `${params.teamName} Pick`
            : `${params.opponentName} Pick`;
      lines.push(`- ${stepLabel}: **${p.mapName}** (${side})`);
    }
  }

  return lines.join("\n");
}
