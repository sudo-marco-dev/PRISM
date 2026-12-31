import {
  DEFAULT_RESULTS_HEADER_TEMPLATE,
  type ResultsMatchPlayerRow,
  type ResultsMatchScoreboard,
} from "./cloudApi";

export const SCRIM_FORMAT_PRESETS = ["311", "211", "PlayAll", "5HP", "Bo5", "Bo3"] as const;
export type ScrimFormatPreset = (typeof SCRIM_FORMAT_PRESETS)[number];

export interface OpponentSeriesGroup {
  seriesKey: string;
  scrimId: string | null;
  matchIds: string[];
  matches: ResultsMatchScoreboard[];
  inferredOpponent: string;
  inferredFormat: string;
  wins: number;
  losses: number;
  draws: number;
  seriesResult: string; // e.g. "4-1" or "2-2-1"
  startedAt: number;
  formattedDate: string; // e.g. "DEC 10"
  formattedTime: string; // e.g. "9PM" or "9:30PM"
  alreadyPostedCount: number;
  allPosted: boolean;
}

const SAME_DAY_MAX_GAP_MS = 75 * 60 * 1000;
const DAY_CHANGE_MAX_GAP_MS = 30 * 60 * 1000;
const MONTHS_UPPER = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
] as const;

interface TagBucket {
  count: number;
  firstOrder: number;
  variantCounts: Map<string, number>;
  firstVariant: string;
}

function pickMostFrequentTag(candidates: string[], minCount: number): string | null {
  const buckets = new Map<string, TagBucket>();
  let order = 0;
  for (const raw of candidates) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        count: 0,
        firstOrder: order++,
        variantCounts: new Map<string, number>(),
        firstVariant: trimmed,
      };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    bucket.variantCounts.set(trimmed, (bucket.variantCounts.get(trimmed) ?? 0) + 1);
  }

  let best: TagBucket | null = null;
  for (const bucket of buckets.values()) {
    if (bucket.count < minCount) continue;
    if (
      !best ||
      bucket.count > best.count ||
      (bucket.count === best.count && bucket.firstOrder < best.firstOrder)
    ) {
      best = bucket;
    }
  }
  if (!best) return null;

  let bestVariant = best.firstVariant;
  let bestVariantCount = 0;
  for (const [variant, count] of best.variantCounts.entries()) {
    if (count > bestVariantCount) {
      bestVariant = variant;
      bestVariantCount = count;
    }
  }
  return bestVariant;
}

function extractIgnClanPrefix(ign: string): string | null {
  const trimmed = ign.trim();
  if (!trimmed) return null;

  // Common bracketed clan tags such as [AURA]Raijin, (AURA)Raijin, 「AURA」Raijin
  const bracketed = trimmed.match(/^[\[\(\{【「『<]([A-Za-z0-9_.]{2,8})[\]\)\}】」』>]/);
  if (bracketed?.[1]) {
    return bracketed[1];
  }

  // Primary prefix pattern: 2..6 alnum/underscore/dot chars followed by a separator
  const delimited = trimmed.match(/^([A-Za-z0-9_.]{2,6})[\s._\-|·•・/]/);
  if (delimited?.[1]) {
    return delimited[1];
  }

  // Fallback to first whitespace-delimited token when multiple tokens exist (e.g. "PHANTOM Alpha")
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens.length >= 2 && tokens[0].length >= 2 && tokens[0].length <= 10) {
    return tokens[0];
  }

  return null;
}

function getHumanEnemyPlayers(match: ResultsMatchScoreboard): ResultsMatchPlayerRow[] {
  const oppTeam: 0 | 1 = match.focusTeam === 0 ? 1 : 0;
  return match.players
    .filter((p) => p.team === oppTeam && !p.isBot && !p.isSpectator)
    .sort((a, b) => b.score - a.score || b.kills - a.kills);
}

function inferOpponentFromEnemyList(enemies: ResultsMatchPlayerRow[]): string {
  if (enemies.length === 0) return "Unknown Opponent";

  const clanCandidates = enemies
    .map((p) => (p.clan ?? "").trim())
    .filter((clan) => clan.length > 0);
  const commonClan = pickMostFrequentTag(clanCandidates, 2);
  if (commonClan) return commonClan;

  const prefixCandidates = enemies
    .map((p) => extractIgnClanPrefix(p.ign))
    .filter((prefix): prefix is string => Boolean(prefix));
  const commonPrefix = pickMostFrequentTag(prefixCandidates, 2);
  if (commonPrefix) return commonPrefix;

  const topIgn = enemies.find((p) => p.ign.trim().length > 0)?.ign.trim();
  return topIgn || "Unknown Opponent";
}

export function inferOpponentFromMatch(match: ResultsMatchScoreboard): string {
  const explicit = match.scrimOpponent?.trim();
  if (explicit) return explicit;
  return inferOpponentFromEnemyList(getHumanEnemyPlayers(match));
}

function inferOpponentForSeries(seriesMatches: ResultsMatchScoreboard[]): string {
  if (seriesMatches.length === 0) return "Unknown Opponent";
  if (seriesMatches.length === 1) return inferOpponentFromMatch(seriesMatches[0]);

  const explicitOpponents = seriesMatches
    .map((m) => m.scrimOpponent?.trim() ?? "")
    .filter((v) => v.length > 0);
  const explicitWinner = pickMostFrequentTag(explicitOpponents, 1);
  if (explicitWinner) return explicitWinner;

  // Deduplicate enemy humans across the series by playerUid so a single player doesn't
  // get double-counted across multiple maps as a shared clan tag.
  const uniqueEnemies = new Map<string, ResultsMatchPlayerRow>();
  for (const match of seriesMatches) {
    for (const enemy of getHumanEnemyPlayers(match)) {
      const existing = uniqueEnemies.get(enemy.playerUid);
      if (!existing || enemy.score > existing.score) {
        uniqueEnemies.set(enemy.playerUid, enemy);
      }
    }
  }
  const pooledEnemies = Array.from(uniqueEnemies.values()).sort(
    (a, b) => b.score - a.score || b.kills - a.kills,
  );

  const clanCandidates = pooledEnemies
    .map((p) => (p.clan ?? "").trim())
    .filter((c) => c.length > 0);
  const commonClan = pickMostFrequentTag(clanCandidates, 2);
  if (commonClan) return commonClan;

  const prefixCandidates = pooledEnemies
    .map((p) => extractIgnClanPrefix(p.ign))
    .filter((p): p is string => Boolean(p));
  const commonPrefix = pickMostFrequentTag(prefixCandidates, 2);
  if (commonPrefix) return commonPrefix;

  const perMatchInferred = seriesMatches
    .map((m) => inferOpponentFromMatch(m))
    .filter((name) => name !== "Unknown Opponent");
  return pickMostFrequentTag(perMatchInferred, 1) ?? inferOpponentFromMatch(seriesMatches[0]);
}

function normalizeModeBucket(mode: string): "hp" | "ctrl" | "snd" | "other" {
  const normalized = mode.trim().toLowerCase().replace(/[\s_-]+/g, "");
  if (normalized === "hardpoint" || normalized === "hp") return "hp";
  if (normalized === "control" || normalized === "ctrl") return "ctrl";
  if (
    normalized === "snd" ||
    normalized === "sd" ||
    normalized === "searchanddestroy" ||
    normalized === "searchdestroy"
  ) {
    return "snd";
  }
  return "other";
}

export function inferScrimFormatCode(matches: Array<{ mode: string }>): string {
  if (matches.length === 0) return "";

  let hp = 0;
  let ctrl = 0;
  let snd = 0;
  let other = 0;
  for (const m of matches) {
    const bucket = normalizeModeBucket(m.mode);
    if (bucket === "hp") hp += 1;
    else if (bucket === "ctrl") ctrl += 1;
    else if (bucket === "snd") snd += 1;
    else other += 1;
  }

  if (hp > 0 && ctrl > 0 && snd > 0) {
    return `${hp}${ctrl}${snd}`;
  }
  if (hp >= 2 && ctrl === 0 && snd === 0 && other === 0) {
    return `${hp}HP`;
  }
  if (snd >= 2 && hp === 0 && ctrl === 0 && other === 0) {
    return `${snd}SnD`;
  }
  if (ctrl >= 2 && hp === 0 && snd === 0 && other === 0) {
    return `${ctrl}Ctrl`;
  }
  if (matches.length === 1) {
    if (hp === 1) return "HP";
    if (snd === 1) return "SnD";
    if (ctrl === 1) return "Control";
    return matches[0].mode.trim() || "Custom";
  }

  if (other === 0) {
    const parts: string[] = [];
    if (hp > 0) parts.push(`${hp}HP`);
    if (ctrl > 0) parts.push(`${ctrl}Ctrl`);
    if (snd > 0) parts.push(`${snd}SnD`);
    if (parts.length >= 2) return parts.join("-");
  }

  return `Bo${matches.length}`;
}

function isDifferentLocalDay(aMs: number, bMs: number): boolean {
  const da = new Date(aMs);
  const db = new Date(bMs);
  return (
    da.getFullYear() !== db.getFullYear() ||
    da.getMonth() !== db.getMonth() ||
    da.getDate() !== db.getDate()
  );
}

export function formatSeriesDate(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  return `${MONTHS_UPPER[d.getMonth()]} ${d.getDate()}`;
}

export function formatSeriesTime(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  const hours24 = d.getHours();
  const minutes = d.getMinutes();
  const ampm = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  if (minutes <= 10) {
    return `${hours12}${ampm}`;
  }
  return `${hours12}:${String(minutes).padStart(2, "0")}${ampm}`;
}

function buildSeriesGroup(
  seriesKey: string,
  scrimId: string | null,
  seriesMatches: ResultsMatchScoreboard[],
  postedSet: Set<string>,
): OpponentSeriesGroup {
  const ordered = [...seriesMatches].sort(
    (a, b) => a.recordedAt - b.recordedAt || a.matchId.localeCompare(b.matchId),
  );
  let wins = 0;
  let losses = 0;
  let draws = 0;
  let alreadyPostedCount = 0;

  for (const m of ordered) {
    const usScore = m.finalScore[m.focusTeam] ?? 0;
    const oppScore = m.finalScore[m.focusTeam === 0 ? 1 : 0] ?? 0;
    if (usScore > oppScore) wins += 1;
    else if (usScore < oppScore) losses += 1;
    else draws += 1;

    if (postedSet.has(m.matchId) || Boolean(m.alreadyPostedAt)) {
      alreadyPostedCount += 1;
    }
  }

  const startedAt = ordered[0]?.recordedAt ?? 0;
  const seriesResult = draws > 0 ? `${wins}-${losses}-${draws}` : `${wins}-${losses}`;

  return {
    seriesKey,
    scrimId,
    matchIds: ordered.map((m) => m.matchId),
    matches: ordered,
    inferredOpponent: inferOpponentForSeries(ordered),
    inferredFormat: inferScrimFormatCode(ordered),
    wins,
    losses,
    draws,
    seriesResult,
    startedAt,
    formattedDate: formatSeriesDate(startedAt),
    formattedTime: formatSeriesTime(startedAt),
    alreadyPostedCount,
    allPosted: ordered.length > 0 && alreadyPostedCount === ordered.length,
  };
}

export function groupMatchesByOpponentSeries(
  matches: ResultsMatchScoreboard[],
  postedMatchIds?: Iterable<string>,
): OpponentSeriesGroup[] {
  if (matches.length === 0) return [];

  const postedSet = new Set<string>(postedMatchIds ?? []);

  // Deduplicate by matchId and sort chronologically ascending
  const dedupedMap = new Map<string, ResultsMatchScoreboard>();
  for (const match of matches) {
    if (!dedupedMap.has(match.matchId)) {
      dedupedMap.set(match.matchId, match);
    }
  }
  const ordered = Array.from(dedupedMap.values()).sort(
    (a, b) => a.recordedAt - b.recordedAt || a.matchId.localeCompare(b.matchId),
  );

  // Separate explicitly linked scrims vs unlinked matches
  const linkedByScrimId = new Map<string, ResultsMatchScoreboard[]>();
  const unlinked: ResultsMatchScoreboard[] = [];
  for (const match of ordered) {
    const scrimId = match.scrimId?.trim();
    if (scrimId) {
      const bucket = linkedByScrimId.get(scrimId);
      if (bucket) bucket.push(match);
      else linkedByScrimId.set(scrimId, [match]);
    } else {
      unlinked.push(match);
    }
  }

  const groups: OpponentSeriesGroup[] = [];

  for (const [scrimId, scrimMatches] of linkedByScrimId.entries()) {
    groups.push(buildSeriesGroup(`scrim:${scrimId}`, scrimId, scrimMatches, postedSet));
  }

  // Walk unlinked matches chronologically and segment into opponent series
  let currentMatches: ResultsMatchScoreboard[] = [];
  let currentEnemyUids = new Set<string>();

  const flushCurrent = () => {
    if (currentMatches.length === 0) return;
    const first = currentMatches[0];
    groups.push(
      buildSeriesGroup(
        `auto:${first.recordedAt}:${first.matchId}`,
        null,
        currentMatches,
        postedSet,
      ),
    );
    currentMatches = [];
    currentEnemyUids = new Set<string>();
  };

  for (const curr of unlinked) {
    const currEnemyPlayers = getHumanEnemyPlayers(curr);
    const currUids = new Set<string>(currEnemyPlayers.map((p) => p.playerUid));

    if (currentMatches.length === 0) {
      currentMatches.push(curr);
      for (const uid of currUids) currentEnemyUids.add(uid);
      continue;
    }

    const prev = currentMatches[currentMatches.length - 1];
    const prevEnd = prev.recordedAt + Math.max(prev.durationMs, 0);
    const gapMs = curr.recordedAt - prevEnd;

    let shouldSplit = false;

    // Rule 1: Time gap exceeds 75 minutes
    if (gapMs > SAME_DAY_MAX_GAP_MS) {
      shouldSplit = true;
    }

    // Rule 3: Local calendar day changes with gap > 30 minutes
    if (!shouldSplit && isDifferentLocalDay(prev.recordedAt, curr.recordedAt) && gapMs > DAY_CHANGE_MAX_GAP_MS) {
      shouldSplit = true;
    }

    // Rule 2: Enemy roster overlap < 2 (when both have >= 2 human enemy UIDs) AND inferred opponent differs
    if (!shouldSplit && currentEnemyUids.size >= 2 && currUids.size >= 2) {
      let overlap = 0;
      for (const uid of currUids) {
        if (currentEnemyUids.has(uid)) overlap += 1;
      }
      if (overlap < 2) {
        const runningOpp = inferOpponentForSeries(currentMatches).trim().toLowerCase();
        const currOpp = inferOpponentFromMatch(curr).trim().toLowerCase();
        if (runningOpp !== currOpp) {
          shouldSplit = true;
        }
      }
    }

    if (shouldSplit) {
      flushCurrent();
    }

    currentMatches.push(curr);
    for (const uid of currUids) currentEnemyUids.add(uid);
  }

  flushCurrent();

  // Sort chronologically ascending so earlier blocks (e.g. 9 PM) precede later blocks (10 PM)
  groups.sort((a, b) => a.startedAt - b.startedAt || a.seriesKey.localeCompare(b.seriesKey));
  return groups;
}

export function renderResultsHeaderText(
  template: string,
  vars: {
    opponent: string;
    tier?: string | null;
    format: string;
    date: string;
    time: string;
    result: string;
    team?: string;
    maps?: number;
  },
): string {
  const effectiveTemplate = template.trim() ? template : DEFAULT_RESULTS_HEADER_TEMPLATE;
  const replacements: Record<string, string> = {
    opponent: (vars.opponent ?? "").trim(),
    tier: (vars.tier ?? "").trim(),
    format: (vars.format ?? "").trim(),
    date: (vars.date ?? "").trim(),
    time: (vars.time ?? "").trim(),
    result: (vars.result ?? "").trim(),
    team: (vars.team ?? "").trim(),
    maps: vars.maps !== undefined && vars.maps !== null ? String(vars.maps) : "",
  };

  const substituted = effectiveTemplate.replace(
    /\{(opponent|tier|format|date|time|result|team|maps)\}/gi,
    (_full, key: string) => replacements[key.toLowerCase()] ?? "",
  );

  return substituted
    .split(/\r?\n/)
    .map((line) => {
      let cleaned = line;
      // Collapse empty pipe segments such as "aura raijin |  | 311" -> "aura raijin | 311"
      cleaned = cleaned.replace(/\s*\|\s*(?:\|\s*)+/g, " | ");
      // Remove leading pipes at start of line or immediately after a label colon (e.g. ":** |")
      cleaned = cleaned.replace(/^\s*\|\s*/g, "");
      cleaned = cleaned.replace(/(:\*\*|:)\s*\|\s*/g, "$1 ");
      // Remove trailing pipes at end of line
      cleaned = cleaned.replace(/\s*\|\s*$/g, "");
      // Clean dangling semicolon separators if date or time is blank
      cleaned = cleaned.replace(/(:\*\*|:)\s*;\s*/g, "$1 ");
      cleaned = cleaned.replace(/\s*;\s*$/g, "");
      // Collapse accidental multiple internal spaces after labels
      cleaned = cleaned.replace(/[ \t]{2,}/g, " ");
      return cleaned.trimEnd();
    })
    .join("\n")
    .trim();
}
