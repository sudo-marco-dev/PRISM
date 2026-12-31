import React, { useEffect, useMemo, useRef, useState } from "react";
import { getTacticalMapById } from "@codm/maps";
import {
  detectPovPairingGroups,
  inspectReplayHeaderPrefix,
  parseReplay,
  type GameMode,
  type ReplayRegion,
} from "@codm/replay-parser";
import {
  AlertTriangle,
  CheckSquare,
  Layers,
  Loader2,
  Search,
  Square,
  Upload,
  Users,
  X,
} from "lucide-react";
import type { TeamMembership } from "../context/AuthContext";
import { supabase } from "../lib/supabaseClient";
import { formatDurationCompact, formatModeLabel } from "../lib/telemetry";
import { PrismSelect } from "./PrismSelect";

export interface PreImportItem {
  key: string;
  file: File;
  status: "ok" | "non_custom" | "error";
  error?: string;
  mapId?: number;
  matchSessionId?: string;
  povPlayerIds?: string[];
  mapName: string;
  mode: GameMode | null;
  roomType: "custom" | "ranked" | "training" | null;
  scoreLabel: string | null;
  durationMs: number;
  recordedAt: number;
  region: ReplayRegion;
  team0Players: Array<{ id: string; ign: string }>;
  team1Players: Array<{ id: string; ign: string }>;
  allPlayerIds: string[];
  allIgnsLower: string[];
  bestTeamId: string | null;
  teamMatchCounts: Record<string, number>;
  selected: boolean;
  targetTeamId: string;
}

export interface PreImportSelectionEntry {
  file: File;
  targetTeamId: string;
}

export interface PreImportTriageModalProps {
  open: boolean;
  files: File[];
  teams: TeamMembership[];
  activeTeamId: string | null;
  defaultRegion: "auto" | ReplayRegion;
  authEnabled: boolean;
  onClose: () => void;
  onConfirm: (selected: PreImportSelectionEntry[]) => void;
}

type FilterMode = "all" | "custom" | "selected" | `team:${string}`;

function formatShortDate(ts: number): string {
  if (!ts || !Number.isFinite(ts)) return "Unknown time";
  const d = new Date(ts < 1e12 ? ts * 1000 : ts);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export const PreImportTriageModal: React.FC<PreImportTriageModalProps> = ({
  open,
  files,
  teams,
  activeTeamId,
  defaultRegion,
  authEnabled,
  onClose,
  onConfirm,
}) => {
  const [parsing, setParsing] = useState(false);
  const [parseProgress, setParseProgress] = useState({ done: 0, total: 0, current: "" });
  const [items, setItems] = useState<PreImportItem[]>([]);
  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [confirming, setConfirming] = useState(false);

  const defaultTeamId = activeTeamId ?? teams[0]?.teamId ?? "";
  // Stabilize teams prop by ID list so parent re-renders never wipe user checkboxes or re-parse .bin files.
  const teamsRef = useRef(teams);
  teamsRef.current = teams;
  const teamIdsKey = useMemo(() => teams.map((t) => t.teamId).join("|"), [teams]);

  useEffect(() => {
    if (!open) return;
    setConfirming(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !parsing) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, parsing, onClose]);

  useEffect(() => {
    if (!open || files.length === 0) return;
    const stableTeams = teamsRef.current;
    let cancelled = false;
    setParsing(true);
    setItems([]);
    setSearch("");
    setFilterMode("all");
    setParseProgress({ done: 0, total: files.length, current: files[0]?.name ?? "" });

    (async () => {
      // 1. Load saved roster UIDs (plus fallback repeat historical team UIDs)
      const knownUidsByTeam = new Map<string, Set<string>>();
      for (const t of stableTeams) knownUidsByTeam.set(t.teamId, new Set());

      if (authEnabled && supabase && stableTeams.length > 0) {
        const teamIds = stableTeams.map((t) => t.teamId);
        try {
          const [rostersRes, mpRes] = await Promise.all([
            supabase.from("team_rosters").select("team_id, member_ids").in("team_id", teamIds),
            supabase
              .from("match_players")
              .select("team_id, player_uid")
              .in("team_id", teamIds)
              .limit(4000),
          ]);
          const teamsWithExplicitRoster = new Set<string>();
          for (const r of rostersRes.data ?? []) {
            const set = knownUidsByTeam.get(String(r.team_id));
            if (!set || !Array.isArray(r.member_ids)) continue;
            for (const uid of r.member_ids) {
              if (uid) {
                set.add(String(uid));
                teamsWithExplicitRoster.add(String(r.team_id));
              }
            }
          }
          const freqByTeam = new Map<string, Map<string, number>>();
          for (const row of mpRes.data ?? []) {
            const tid = String(row.team_id);
            if (teamsWithExplicitRoster.has(tid)) continue;
            const uid = row.player_uid ? String(row.player_uid) : "";
            if (!uid) continue;
            let freq = freqByTeam.get(tid);
            if (!freq) {
              freq = new Map();
              freqByTeam.set(tid, freq);
            }
            freq.set(uid, (freq.get(uid) ?? 0) + 1);
          }
          for (const [tid, freq] of freqByTeam.entries()) {
            const set = knownUidsByTeam.get(tid);
            if (!set) continue;
            for (const [uid, count] of freq.entries()) {
              if (count >= 2) set.add(uid);
            }
          }
        } catch {
          // Non-fatal: still show full IGN/map preview without auto-matching
        }
      }

      if (cancelled) return;

      // 2. Parse each .bin file locally in the browser, yielding to the event loop between steps.
      const parsed: PreImportItem[] = [];
      for (let i = 0; i < files.length; i++) {
        if (cancelled) return;
        const file = files[i];
        setParseProgress({ done: i, total: files.length, current: file.name });
        await new Promise((resolve) => window.setTimeout(resolve, 16));
        if (cancelled) return;

        try {
          const headSlice = new Uint8Array(await file.slice(0, Math.min(file.size, 131_072)).arrayBuffer());
          const prefix = inspectReplayHeaderPrefix(headSlice);
          const resolvedMapName =
            getTacticalMapById(prefix.mapId)?.displayName ?? `Map ${prefix.mapId}`;
          const region: ReplayRegion =
            defaultRegion === "auto" ? prefix.inferredRegion : defaultRegion;

          if (prefix.roomType !== "custom") {
            parsed.push({
              key: `${file.name}-${file.size}-${i}`,
              file,
              status: "non_custom",
              mapName: resolvedMapName,
              mode: prefix.mode,
              roomType: prefix.roomType,
              scoreLabel: null,
              durationMs: 0,
              recordedAt: prefix.recordedAt,
              region,
              team0Players: [],
              team1Players: [],
              allPlayerIds: [],
              allIgnsLower: [],
              bestTeamId: null,
              teamMatchCounts: {},
              selected: false,
              targetTeamId: defaultTeamId,
            });
            continue;
          }

          const fullBuf = new Uint8Array(await file.arrayBuffer());
          if (cancelled) return;
          const replay = parseReplay(fullBuf, {
            region: defaultRegion === "auto" ? undefined : defaultRegion,
          });
          const livePlayers = replay.players.filter((p) => !p.isSpectator && !p.isBot);
          const team0Players = livePlayers
            .filter((p) => p.team === 0)
            .map((p) => ({ id: String(p.id), ign: p.ign }));
          const team1Players = livePlayers
            .filter((p) => p.team === 1)
            .map((p) => ({ id: String(p.id), ign: p.ign }));
          const allPlayerIds = livePlayers.map((p) => String(p.id));
          const allIgnsLower = livePlayers.map((p) => p.ign.toLowerCase());

          const teamMatchCounts: Record<string, number> = {};
          let bestTeamId: string | null = null;
          let bestCount = 0;
          let tied = false;

          for (const t of stableTeams) {
            const set = knownUidsByTeam.get(t.teamId);
            if (!set || set.size === 0) {
              teamMatchCounts[t.teamId] = 0;
              continue;
            }
            const c0 = team0Players.filter((p) => set.has(p.id)).length;
            const c1 = team1Players.filter((p) => set.has(p.id)).length;
            const bestSide = Math.max(c0, c1);
            teamMatchCounts[t.teamId] = bestSide;
            if (bestSide > bestCount) {
              bestCount = bestSide;
              bestTeamId = t.teamId;
              tied = false;
            } else if (bestSide === bestCount && bestSide > 0) {
              tied = true;
            }
          }

          const confidentTeamId = !tied && bestCount >= 2 ? bestTeamId : null;
          const targetTeamId = confidentTeamId ?? defaultTeamId;
          // In multi-team accounts, leave untagged matches unchecked so captains explicitly confirm destination.
          const selected =
            stableTeams.length <= 1 || (confidentTeamId !== null && confidentTeamId === activeTeamId);

          const s0 = replay.meta.finalScore[0] ?? 0;
          const s1 = replay.meta.finalScore[1] ?? 0;

          parsed.push({
            key: `${file.name}-${file.size}-${i}`,
            file,
            status: "ok",
            mapId: replay.meta.mapId,
            matchSessionId: replay.meta.matchSessionId,
            povPlayerIds: replay.meta.povPlayerIds,
            mapName: getTacticalMapById(replay.meta.mapId)?.displayName ?? replay.meta.mapName,
            mode: replay.meta.mode,
            roomType: replay.meta.roomType ?? "custom",
            scoreLabel: `${s0}–${s1}`,
            durationMs: replay.meta.durationMs,
            recordedAt: replay.meta.recordedAt || prefix.recordedAt,
            region: replay.meta.region,
            team0Players,
            team1Players,
            allPlayerIds,
            allIgnsLower,
            bestTeamId: confidentTeamId,
            teamMatchCounts,
            selected,
            targetTeamId,
          });
        } catch (err) {
          parsed.push({
            key: `${file.name}-${file.size}-${i}`,
            file,
            status: "error",
            error: err instanceof Error ? err.message : "Could not read replay header",
            mapName: file.name,
            mode: null,
            roomType: null,
            scoreLabel: null,
            durationMs: 0,
            recordedAt: file.lastModified,
            region: defaultRegion === "auto" ? "garena" : defaultRegion,
            team0Players: [],
            team1Players: [],
            allPlayerIds: [],
            allIgnsLower: [],
            bestTeamId: null,
            teamMatchCounts: {},
            selected: false,
            targetTeamId: defaultTeamId,
          });
        }
      }

      if (cancelled) return;
      parsed.sort((a, b) => (b.recordedAt || 0) - (a.recordedAt || 0));
      setItems(parsed);
      setParseProgress({ done: files.length, total: files.length, current: "" });
      setParsing(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [open, files, teamIdsKey, activeTeamId, defaultRegion, authEnabled, defaultTeamId]);

  const teamLabel = (teamId: string): string => {
    const t = teams.find((x) => x.teamId === teamId);
    return t ? t.name : "Team";
  };

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (filterMode === "custom" && item.status !== "ok") return false;
      if (filterMode === "selected" && !item.selected) return false;
      if (filterMode.startsWith("team:")) {
        const tid = filterMode.slice(5);
        if (item.targetTeamId !== tid && item.bestTeamId !== tid) return false;
      }
      if (!q) return true;
      return (
        item.mapName.toLowerCase().includes(q) ||
        item.file.name.toLowerCase().includes(q) ||
        (item.mode ? formatModeLabel(item.mode).toLowerCase().includes(q) : false) ||
        item.allIgnsLower.some((ign) => ign.includes(q)) ||
        item.allPlayerIds.some((uid) => uid.includes(q))
      );
    });
  }, [items, search, filterMode]);

  const customItemsCount = useMemo(() => items.filter((i) => i.status === "ok").length, [items]);
  const selectedItems = useMemo(() => items.filter((i) => i.selected && i.status === "ok"), [items]);

  const countsByTargetTeam = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of selectedItems) {
      m.set(i.targetTeamId, (m.get(i.targetTeamId) ?? 0) + 1);
    }
    return m;
  }, [selectedItems]);

  const { povPairGroups, povGroupByItemKey } = useMemo(() => {
    const okItems = items.filter((i) => i.status === "ok");
    const groups = detectPovPairingGroups(
      okItems.map((i) => ({
        key: i.key,
        matchSessionId: i.matchSessionId,
        mapId: i.mapId,
        mapName: i.mapName,
        mode: i.mode,
        recordedAt: i.recordedAt,
        playerIds: i.allPlayerIds,
        povPlayerIds: i.povPlayerIds,
      })),
    );
    const byKey = new Map<string, { groupIndex: number; count: number }>();
    groups.forEach((g, idx) => {
      for (const member of g.items) {
        byKey.set(member.key, { groupIndex: idx + 1, count: g.uniquePovCount });
      }
    });
    return { povPairGroups: groups, povGroupByItemKey: byKey };
  }, [items]);

  if (!open) return null;

  const toggleItem = (key: string) => {
    setItems((prev) =>
      prev.map((i) => (i.key === key && i.status === "ok" ? { ...i, selected: !i.selected } : i)),
    );
  };

  const setItemTargetTeam = (key: string, teamId: string) => {
    setItems((prev) =>
      prev.map((i) => (i.key === key ? { ...i, targetTeamId: teamId } : i)),
    );
  };

  const setVisibleSelected = (value: boolean) => {
    const visibleKeys = new Set(visibleItems.filter((i) => i.status === "ok").map((i) => i.key));
    setItems((prev) =>
      prev.map((i) => (visibleKeys.has(i.key) ? { ...i, selected: value } : i)),
    );
  };

  const qLower = search.trim().toLowerCase();
  const displayStep = Math.min(parseProgress.done + 1, Math.max(1, parseProgress.total));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="prism-preimport-title"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !parsing) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[92dvh] rounded-t-[14px] sm:rounded-xl border-t border-x sm:border border-white/10 bg-[#101214] shadow-2xl flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)] sm:pb-0">
        {/* Header */}
        <div className="px-4 py-3 border-b border-white/[0.08] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 id="prism-preimport-title" className="text-sm font-semibold text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-prism shrink-0" />
              Review &amp; Sort Replays Before Upload ({files.length} file{files.length === 1 ? "" : "s"})
            </h2>
            <p className="text-[11px] text-[#949ca8] mt-0.5">
              Parsed locally in your browser — nothing is uploaded until you click Upload Selected.
              {teams.length > 1
                ? " Unmatched replays stay unchecked until you pick their destination team."
                : " Uncheck any match you don’t want in this workspace."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cancel import preview"
            className="min-w-[44px] min-h-[44px] -mr-2 -mt-1 inline-flex items-center justify-center rounded-md text-[#949ca8] hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Parsing progress */}
        {parsing ? (
          <div className="p-8 flex flex-col items-center justify-center gap-3 text-center text-xs text-slate-300">
            <Loader2 className="w-6 h-6 text-prism animate-spin" />
            <div className="font-medium text-white">
              Reading replays locally ({displayStep} / {parseProgress.total})
            </div>
            <div className="font-mono text-[11px] text-[#949ca8] max-w-sm truncate">
              {parseProgress.current}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="mt-1 min-h-[44px] sm:min-h-[34px] px-4 rounded border border-white/10 text-slate-300 hover:text-white"
            >
              Cancel preview
            </button>
          </div>
        ) : (
          <>
            {/* Filter & Search Toolbar */}
            <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#08090a] flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <div className="relative w-full sm:w-56">
                  <Search className="w-3.5 h-3.5 text-[#949ca8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter by player IGN, map, file..."
                    aria-label="Filter preview replays"
                    className="w-full min-h-[44px] sm:min-h-[32px] pl-8 pr-2 rounded border border-white/10 bg-[#101214] text-xs text-slate-100 placeholder:text-[#6c7382] focus:outline-none focus:border-prism/60"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setFilterMode("all")}
                  className={`min-h-[40px] sm:min-h-[28px] px-2.5 rounded border text-[11px] ${
                    filterMode === "all"
                      ? "bg-white/10 border-white/25 text-white font-medium"
                      : "border-white/10 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  All ({items.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode("custom")}
                  className={`min-h-[40px] sm:min-h-[28px] px-2.5 rounded border text-[11px] ${
                    filterMode === "custom"
                      ? "bg-white/10 border-white/25 text-white font-medium"
                      : "border-white/10 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Custom ({customItemsCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode("selected")}
                  className={`min-h-[40px] sm:min-h-[28px] px-2.5 rounded border text-[11px] ${
                    filterMode === "selected"
                      ? "bg-prism/15 border-prism/40 text-prism-hi font-medium"
                      : "border-white/10 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Selected ({selectedItems.length})
                </button>
                {teams.length > 1 &&
                  teams.map((t) => {
                    const key: FilterMode = `team:${t.teamId}`;
                    return (
                      <button
                        key={t.teamId}
                        type="button"
                        onClick={() => setFilterMode(key)}
                        className={`min-h-[40px] sm:min-h-[28px] px-2.5 rounded border text-[11px] ${
                          filterMode === key
                            ? "bg-prism/15 border-prism/40 text-prism-hi font-medium"
                            : "border-white/10 text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {t.name}
                      </button>
                    );
                  })}
              </div>

              <div className="flex items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setVisibleSelected(true)}
                  className="min-h-[44px] sm:min-h-[28px] px-3 rounded-lg sm:rounded border border-white/10 bg-[#101214] text-sm sm:text-[11px] text-slate-300 hover:text-white"
                >
                  Select visible
                </button>
                <button
                  type="button"
                  onClick={() => setVisibleSelected(false)}
                  className="min-h-[44px] sm:min-h-[28px] px-3 rounded-lg sm:rounded border border-white/10 bg-[#101214] text-sm sm:text-[11px] text-slate-300 hover:text-white"
                >
                  Unselect visible
                </button>
              </div>
            </div>

            {/* Multi-POV God-Mode Auto-Pairing Banner */}
            {povPairGroups.length > 0 && (
              <div className="px-3.5 py-2.5 bg-emerald-500/10 border-b border-emerald-400/25 flex items-center gap-2 text-xs text-emerald-200">
                <Layers className="w-4 h-4 text-emerald-400 shrink-0" />
                <div>
                  <span className="font-semibold text-emerald-100">
                    {povPairGroups.length} Multi-POV Match Pair{povPairGroups.length === 1 ? "" : "s"} Detected
                  </span>{" "}
                  — PRISM will automatically merge matching POVs into{" "}
                  <strong className="text-emerald-200">Full-Vision (Zero Fog-of-War)</strong> replays on import.
                </div>
              </div>
            )}

            {/* Scrollable Preview List */}
            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06]">
              {visibleItems.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#949ca8]">
                  {search.trim()
                    ? `No replays match “${search.trim()}” for the current filter.`
                    : filterMode === "selected"
                      ? "No replays are currently selected."
                      : "No replays match your current filter."}
                </div>
              ) : (
                visibleItems.map((item) => {
                  const isOk = item.status === "ok";
                  const bestTeam = item.bestTeamId
                    ? teams.find((t) => t.teamId === item.bestTeamId)
                    : null;
                  const bestCount = bestTeam ? item.teamMatchCounts[bestTeam.teamId] ?? 0 : 0;
                  const needsTeamReview = isOk && teams.length > 1 && !bestTeam;
                  const povPair = povGroupByItemKey.get(item.key);

                  return (
                    <div
                      key={item.key}
                      className={`p-3 sm:p-3.5 transition-colors ${
                        item.selected ? "bg-prism/[0.04]" : "opacity-80"
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <button
                          type="button"
                          disabled={!isOk}
                          onClick={() => toggleItem(item.key)}
                          aria-label={item.selected ? `Unselect ${item.file.name}` : `Select ${item.file.name}`}
                          className="min-w-[44px] min-h-[44px] -ml-2 -mt-2 inline-flex items-center justify-center shrink-0 text-slate-400 hover:text-prism disabled:opacity-30"
                        >
                          {item.selected ? (
                            <CheckSquare className="w-4 h-4 text-prism" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>

                        <div className="flex-1 min-w-0 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                <span className="font-semibold text-white">{item.mapName}</span>
                                {item.mode && (
                                  <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-[11px] text-slate-300">
                                    {formatModeLabel(item.mode)}
                                  </span>
                                )}
                                {item.scoreLabel && (
                                  <span className="font-mono tabular-nums text-[11px] font-semibold text-prism-soft">
                                    {item.scoreLabel}
                                  </span>
                                )}
                                {povPair && (
                                  <span className="px-1.5 py-0.5 rounded border border-emerald-400/35 bg-emerald-500/15 text-[11px] font-semibold text-emerald-200 inline-flex items-center gap-1">
                                    <Layers className="w-3 h-3" />
                                    {povPair.count} POV → Full-Vision
                                  </span>
                                )}
                                {bestTeam && (
                                  <span className="px-1.5 py-0.5 rounded border border-prism/30 bg-prism/10 text-[11px] font-medium text-prism-hi">
                                    Match: {bestTeam.name} ({bestCount}/5)
                                  </span>
                                )}
                                {needsTeamReview && (
                                  <span className="px-1.5 py-0.5 rounded border border-amber-500/35 bg-amber-500/10 text-[11px] text-amber-200">
                                    Needs team review
                                  </span>
                                )}
                                {item.status === "non_custom" && (
                                  <span className="px-1.5 py-0.5 rounded border border-amber-500/30 bg-amber-500/10 text-[11px] text-amber-200 inline-flex items-center gap-1">
                                    <AlertTriangle className="w-2.5 h-2.5" />
                                    Skipped ({item.roomType})
                                  </span>
                                )}
                                {item.status === "error" && (
                                  <span className="px-1.5 py-0.5 rounded border border-rose-500/30 bg-rose-500/10 text-[11px] text-rose-200 break-words max-w-full">
                                    Unreadable: {item.error}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] font-mono text-[#949ca8] truncate mt-0.5">
                                {formatShortDate(item.recordedAt)}
                                {item.durationMs > 0 ? ` · ${formatDurationCompact(item.durationMs)}` : ""}
                                {" · "}
                                {item.file.name}
                              </div>
                            </div>

                            {isOk && teams.length > 1 && (
                              <label className="flex items-center gap-1.5 text-xs shrink-0">
                                <span className="text-[#949ca8]">Send to</span>
                                <PrismSelect
                                  aria-label={`Target team for ${item.file.name}`}
                                  value={item.targetTeamId}
                                  onChange={(e) => setItemTargetTeam(item.key, e.target.value)}
                                  className="min-h-[44px] sm:min-h-[30px] rounded-lg sm:rounded border border-white/10 bg-[#08090a] px-2.5 text-base sm:text-[11px] text-slate-100 focus:outline-none focus:border-prism/60"
                                >
                                  {teams.map((t) => (
                                    <option key={t.teamId} value={t.teamId}>
                                      {t.name}
                                    </option>
                                  ))}
                                </PrismSelect>
                              </label>
                            )}
                          </div>

                          {isOk && (item.team0Players.length > 0 || item.team1Players.length > 0) && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                              {[
                                { label: "Team A", list: item.team0Players },
                                { label: "Team B", list: item.team1Players },
                              ].map(({ label, list }) => (
                                <div
                                  key={label}
                                  className="rounded border border-white/[0.06] bg-[#08090a] px-2 py-1.5 flex flex-wrap items-center gap-1"
                                >
                                  <span className="text-[10px] font-mono text-[#949ca8] mr-1">{label}:</span>
                                  {list.map((p) => {
                                    const matchesSearch =
                                      qLower.length > 0 &&
                                      (p.ign.toLowerCase().includes(qLower) || p.id.includes(qLower));
                                    return (
                                      <span
                                        key={p.id}
                                        title={`UID ${p.id}`}
                                        className={`px-1.5 py-0.5 rounded text-[10px] ${
                                          matchesSearch
                                            ? "bg-prism/25 text-white border border-prism/50 font-medium"
                                            : "bg-white/[0.05] text-slate-300"
                                        }`}
                                      >
                                        {p.ign}
                                      </span>
                                    );
                                  })}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div className="px-4 py-3 border-t border-white/[0.08] bg-[#08090a] flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
              <div className="text-[11px] text-slate-400">
                {selectedItems.length === 0 ? (
                  "No replays selected to upload."
                ) : teams.length > 1 ? (
                  <span>
                    Uploading{" "}
                    {Array.from(countsByTargetTeam.entries())
                      .map(([tid, cnt]) => `${cnt} → ${teamLabel(tid)}`)
                      .join(" · ")}
                  </span>
                ) : (
                  <span>
                    Ready to upload <strong className="text-white">{selectedItems.length}</strong> custom match
                    {selectedItems.length === 1 ? "" : "es"}.
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] sm:min-h-[34px] px-3 rounded border border-white/10 text-slate-300 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={selectedItems.length === 0 || confirming}
                  onClick={() => {
                    if (confirming) return;
                    setConfirming(true);
                    onConfirm(
                      selectedItems.map((i) => ({ file: i.file, targetTeamId: i.targetTeamId })),
                    );
                  }}
                  className="min-h-[44px] sm:min-h-[34px] inline-flex items-center gap-1.5 px-4 rounded bg-prism hover:bg-prism-soft text-prism-ink font-semibold disabled:opacity-40"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload Selected ({selectedItems.length})
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
