import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getTacticalMapById } from "@codm/maps";
import {
  detectPovPairingGroups,
  formatQualityReasonLabel,
  type GameMode,
  type ReplayFlagOverride,
  type ReplayRegion,
} from "@codm/replay-parser";
import {
  ArrowDown,
  ArrowUp,
  BarChart2,
  Check,
  Cloud,
  Download,
  ExternalLink,
  Flag,
  FolderOpen,
  History,
  Image as ImageIcon,
  Layers,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Smartphone,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  InlineErrorBanner,
  isAbortError,
  OperationProgressModal,
  SkeletonBlock,
  TableSkeletonRows,
  UpdatingBadge,
  useGlobalLoadingIndicator,
} from "../components/LoadingUI";
import { BinImportGuide } from "../components/BinImportGuide";
import { ImportHistoryPanel } from "../components/ImportHistoryPanel";
import {
  PreImportTriageModal,
  type PreImportSelectionEntry,
} from "../components/PreImportTriageModal";
import {
  autoPostPreparedResults,
  ResultsWebhookModal,
} from "../components/ResultsWebhookModal";
import {
  ActiveFilterChips,
  FloatingFilterButton,
  MobileFilterSheet,
  type ActiveFilterChip,
} from "../components/MobileFilterSheet";
import { TeamRosterModal } from "../components/TeamRosterModal";
import { InstallInstructionsSheet, InstallPwaBanner } from "../components/InstallPwaBanner";
import { SortableHeader, toggleSort, type SortState } from "../components/SortableHeader";
import { useAuth } from "../context/AuthContext";
import { usePwaInstall } from "../lib/pwa";
import {
  deleteCloudReplay,
  fetchCloudReplays,
  fetchHealthStatus,
  fetchTeamDiscordResultsHistory,
  prepareTeamDiscordResults,
  uploadCloudReplaysDirect,
  type PrepareDiscordResultsResponse,
} from "../lib/cloudApi";
import {
  bulkDeleteReplays,
  createScrim,
  DEFAULT_CODM_PACKAGE,
  deleteReplay,
  deleteScrim,
  exportBundle,
  fetchAdbStatus,
  fetchDriveStatus,
  fetchReplays,
  fetchScrims,
  fetchTeams,
  importBundle,
  importLocalDriveSamples,
  mergeReplayPov,
  patchReplay,
  SUPPORTED_CODM_PACKAGES,
  syncAdbReplays,
  syncRemoteDrive,
  updateScrim,
  uploadReplayFilesBulk,
  type AdbStatusResponse,
  type DriveStatusResponse,
  type ExportBundleV1,
  type PerspectiveSettings,
  type ReplaySummary,
  type ScrimRecord,
  type SupportedCodmPackage,
  type TeamRosterRecord,
} from "../lib/api";
import {
  getLocalSnapshot,
  getMemoryCache,
  invalidateClientCache,
  setLocalSnapshot,
  setMemoryCache,
} from "../lib/clientCache";
import { formatDurationCompact, formatModeLabel } from "../lib/telemetry";
import { PrismSelect } from "../components/PrismSelect";
import { usePrismDialog } from "../components/PrismDialog";

interface LibraryFilterState {
  teamTag: string;
  scrimId: string;
  mode: "" | GameMode;
}

const DEFAULT_LIBRARY_FILTERS: LibraryFilterState = {
  teamTag: "",
  scrimId: "",
  mode: "",
};

const FLAG_BADGE_LABELS: Record<string, string> = {
  zero_zero_draw: "0–0 DRAW",
  non_comp_map: "NON-COMP MAP",
  small_lobby: "SMALL LOBBY",
  unfinished: "UNFINISHED",
};

function friendlyErrorMessage(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  if (!raw) return fallback;
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(raw)) {
    return "You appear to be offline or the server is unreachable. Check your connection and retry.";
  }
  return raw;
}

/** Prefer user-edited mapName when it differs from internal codenames or catalog defaults. */
function resolveDisplayMapName(r: ReplaySummary): string {
  const catalog = getTacticalMapById(r.mapId);
  const custom = r.mapName?.trim();
  if (custom) {
    const looksInternal = /^mp_/i.test(custom) || /^Map\s+\d+(?:\b|\s*\()/i.test(custom);
    const matchesCatalogName = catalog
      ? custom.toLowerCase() === catalog.displayName.toLowerCase()
      : false;
    if (!looksInternal && !matchesCatalogName) {
      return custom;
    }
  }
  return catalog?.displayName ?? custom ?? `Map ${r.mapId}`;
}

export interface LibraryPageProps {
  onOpenReplay: (replayId: string) => void;
  onOpenAnalysis?: (replayId: string) => void;
}

export const LibraryPage: React.FC<LibraryPageProps> = ({
  onOpenReplay,
  onOpenAnalysis,
}) => {
  const { authEnabled, activeTeam, teams: authTeams, profile } = useAuth();
  const { confirm } = usePrismDialog();
  const pwaInstall = usePwaInstall();
  const [installSheetOpen, setInstallSheetOpen] = useState(false);

  const canManageMatches =
    !authEnabled ||
    Boolean(profile?.isPlatformAdmin) ||
    activeTeam?.role === "captain" ||
    activeTeam?.role === "coach";

  const scopeKey = authEnabled && activeTeam ? activeTeam.teamId : "local";

  const [libraryTab, setLibraryTab] = useState<"matches" | "history">("matches");
  const [flaggedView, setFlaggedView] = useState<"clean" | "include" | "only">("clean");
  const [flaggedCount, setFlaggedCount] = useState<number>(0);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [runtimeMode, setRuntimeMode] = useState<"unknown" | "cloud" | "local">("unknown");
  const [cloudBackendReady, setCloudBackendReady] = useState(false);
  const isCloudRuntime = runtimeMode === "cloud";

  const filtersStorageKey = `library:${scopeKey}:appliedFilters`;
  const [appliedFilters, setAppliedFilters] = useState<LibraryFilterState>(
    () => getLocalSnapshot<LibraryFilterState>(filtersStorageKey) ?? DEFAULT_LIBRARY_FILTERS,
  );
  const makeReplaysCacheKey = useCallback(
    (scope: string, filters: LibraryFilterState, flagged: "clean" | "include" | "only") =>
      `replays:lib:${scope}:${JSON.stringify(filters)}:${flagged}`,
    [],
  );

  const initialCacheKey = makeReplaysCacheKey(scopeKey, appliedFilters, flaggedView);
  const [replays, setReplays] = useState<ReplaySummary[]>(
    () =>
      getMemoryCache<ReplaySummary[]>(initialCacheKey) ??
      getLocalSnapshot<ReplaySummary[]>(initialCacheKey) ??
      [],
  );
  const [scrims, setScrims] = useState<ScrimRecord[]>(
    () =>
      getMemoryCache<ScrimRecord[]>(`scrims:${scopeKey}`) ??
      getLocalSnapshot<ScrimRecord[]>(`scrims:${scopeKey}`) ??
      [],
  );
  const [teams, setTeams] = useState<string[]>(
    () =>
      getMemoryCache<string[]>(`teams:${scopeKey}`) ??
      getLocalSnapshot<string[]>(`teams:${scopeKey}`) ??
      [],
  );
  const [rosters, setRosters] = useState<TeamRosterRecord[]>(
    () =>
      getMemoryCache<TeamRosterRecord[]>(`rosters:${scopeKey}`) ??
      getLocalSnapshot<TeamRosterRecord[]>(`rosters:${scopeKey}`) ??
      [],
  );
  const [perspective, setPerspective] = useState<PerspectiveSettings>(
    () =>
      getMemoryCache<PerspectiveSettings>(`perspective:${scopeKey}`) ??
      getLocalSnapshot<PerspectiveSettings>(`perspective:${scopeKey}`) ?? {
        playerId: null,
        rosterId: null,
      },
  );

  const [rosterModalOpen, setRosterModalOpen] = useState(false);
  const [tableSearch, setTableSearch] = useState("");
  const [tableSort, setTableSort] = useState<SortState<"date" | "map" | "mode" | "result" | "duration">>({
    key: "date",
    dir: "desc",
  });
  const [adbStatus, setAdbStatus] = useState<AdbStatusResponse | null>(null);
  const [driveStatus, setDriveStatus] = useState<DriveStatusResponse | null>(null);

  const [selectedPackage, setSelectedPackage] =
    useState<SupportedCodmPackage>(DEFAULT_CODM_PACKAGE);
  const [uploadRegion, setUploadRegion] = useState<"auto" | ReplayRegion>("auto");
  const [uploadScrimId, setUploadScrimId] = useState<string>("");
  const [uploadTeamTag, setUploadTeamTag] = useState<string>("");

  const [importDrawerOpen, setImportDrawerOpen] = useState(false);
  const [newScrimName, setNewScrimName] = useState("");
  const [newScrimOpponent, setNewScrimOpponent] = useState("");
  const [newScrimTeamTag, setNewScrimTeamTag] = useState("");
  const [editingScrim, setEditingScrim] = useState<ScrimRecord | null>(null);
  const [scrimDraft, setScrimDraft] = useState({ name: "", opponent: "", teamTag: "", notes: "" });
  const [editingMatch, setEditingMatch] = useState<ReplaySummary | null>(null);
  const [matchDraft, setMatchDraft] = useState<{
    scrimId: string;
    teamTag: string;
    mapName: string;
    notes: string;
    flagOverride: "" | ReplayFlagOverride;
  }>({ scrimId: "", teamTag: "", mapName: "", notes: "", flagOverride: "" });
  const [modalError, setModalError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [busyScrimId, setBusyScrimId] = useState<string | null>(null);
  const [busyMatchId, setBusyMatchId] = useState<string | null>(null);
  const [busyFlagId, setBusyFlagId] = useState<string | null>(null);
  const [pendingImportFiles, setPendingImportFiles] = useState<File[] | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [initialLoading, setInitialLoading] = useState(
    () =>
      (getMemoryCache<ReplaySummary[]>(initialCacheKey) ??
        getLocalSnapshot<ReplaySummary[]>(initialCacheKey)) === null,
  );
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null);
  const [modalOp, setModalOp] = useState<{
    title: string;
    subtitle: string;
    cancellable?: boolean;
  } | null>(null);
  const [localBulkDir, setLocalBulkDir] = useState("");
  const [driveFolderInput, setDriveFolderInput] = useState("");
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [postedResultsIds, setPostedResultsIds] = useState<Set<string>>(() => new Set());
  const [resultsModalOpen, setResultsModalOpen] = useState(false);
  const [resultsPrepared, setResultsPrepared] = useState<PrepareDiscordResultsResponse | null>(null);
  const [resultsLoading, setResultsLoading] = useState(false);
  const [resultsError, setResultsError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const bundleInputRef = useRef<HTMLInputElement | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const fetchSeqRef = useRef(0);
  const opAbortRef = useRef<AbortController | null>(null);
  const dragDepthRef = useRef(0);
  const prevScopeRef = useRef(scopeKey);
  const healthPromiseRef = useRef<Promise<{ runtime?: "cloud" | "local"; cloudEnabled?: boolean } | null> | null>(null);

  // Isolate state immediately when switching teams so Team A never flashes inside Team B.
  useEffect(() => {
    if (prevScopeRef.current === scopeKey) return;
    prevScopeRef.current = scopeKey;
    const saved = getLocalSnapshot<LibraryFilterState>(`library:${scopeKey}:appliedFilters`) ?? DEFAULT_LIBRARY_FILTERS;
    setAppliedFilters(saved);
    setFlaggedView("clean");
    setTableSearch("");
    setUploadScrimId("");
    const nextKey = makeReplaysCacheKey(scopeKey, saved, "clean");
    const cachedReplays = getMemoryCache<ReplaySummary[]>(nextKey) ?? getLocalSnapshot<ReplaySummary[]>(nextKey);
    setReplays(cachedReplays ?? []);
    setInitialLoading(cachedReplays === null);
    setScrims(
      getMemoryCache<ScrimRecord[]>(`scrims:${scopeKey}`) ??
        getLocalSnapshot<ScrimRecord[]>(`scrims:${scopeKey}`) ??
        [],
    );
    setTeams(
      getMemoryCache<string[]>(`teams:${scopeKey}`) ??
        getLocalSnapshot<string[]>(`teams:${scopeKey}`) ??
        [],
    );
    setRosters(
      getMemoryCache<TeamRosterRecord[]>(`rosters:${scopeKey}`) ??
        getLocalSnapshot<TeamRosterRecord[]>(`rosters:${scopeKey}`) ??
        [],
    );
    setPerspective(
      getMemoryCache<PerspectiveSettings>(`perspective:${scopeKey}`) ??
        getLocalSnapshot<PerspectiveSettings>(`perspective:${scopeKey}`) ?? {
          playerId: null,
          rosterId: null,
        },
    );
  }, [scopeKey, makeReplaysCacheKey]);

  // Escape key closes inline modals when idle.
  useEffect(() => {
    if (!editingScrim && !editingMatch && !bulkDeleteOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (editingScrim && !savingEdit) {
        setEditingScrim(null);
        setModalError(null);
      } else if (editingMatch && !savingEdit) {
        setEditingMatch(null);
        setModalError(null);
      } else if (bulkDeleteOpen && !bulkDeleting) {
        setBulkDeleteOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editingScrim, editingMatch, bulkDeleteOpen, savingEdit, bulkDeleting]);

  useGlobalLoadingIndicator("library-fetch", initialLoading || isRefreshing);

  const refreshAll = useCallback(async (opts?: { forceHealth?: boolean }) => {
    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;
    const reqId = ++fetchSeqRef.current;

    const cacheKey = makeReplaysCacheKey(scopeKey, appliedFilters, flaggedView);
    const cached =
      getMemoryCache<ReplaySummary[]>(cacheKey) ?? getLocalSnapshot<ReplaySummary[]>(cacheKey);
    if (cached) {
      setReplays(cached);
      setInitialLoading(false);
    }

    setIsRefreshing(true);
    setLoadError(null);
    try {
      if (opts?.forceHealth || !healthPromiseRef.current) {
        healthPromiseRef.current = fetchHealthStatus().catch(() => null);
      }
      const healthRes = await healthPromiseRef.current;
      if (controller.signal.aborted || reqId !== fetchSeqRef.current) return;

      const cloudRuntime = healthRes?.runtime === "cloud";
      const cloudReady = Boolean(healthRes?.cloudEnabled);
      setRuntimeMode(healthRes ? (cloudRuntime ? "cloud" : "local") : authEnabled ? "cloud" : "local");
      setCloudBackendReady(cloudReady);

      const useCloud = Boolean(authEnabled && activeTeam && cloudReady);

      if (useCloud) {
        const [repRes, scrimRes, teamsRes] = await Promise.all([
          fetchReplays({
            teamTag: appliedFilters.teamTag || undefined,
            scrimId: appliedFilters.scrimId || undefined,
            mode: appliedFilters.mode || undefined,
            roomType: "custom",
            includeTraining: false,
            includeFlagged: flaggedView === "include",
            onlyFlagged: flaggedView === "only",
            signal: controller.signal,
          }).catch((err) => {
            if (isAbortError(err)) throw err;
            // Only fall back when no filters are active so filtered views never silently turn unfiltered.
            const hasActiveFilter = Boolean(
              appliedFilters.teamTag ||
                appliedFilters.scrimId ||
                appliedFilters.mode ||
                flaggedView !== "clean",
            );
            if (!hasActiveFilter) {
              return fetchCloudReplays(controller.signal);
            }
            throw err;
          }),
          fetchScrims({ signal: controller.signal }).catch((err) => {
            if (isAbortError(err)) throw err;
            return null;
          }),
          fetchTeams({ signal: controller.signal }).catch((err) => {
            if (isAbortError(err)) throw err;
            return null;
          }),
        ]);
        if (controller.signal.aborted || reqId !== fetchSeqRef.current) return;

        const nextReplays = repRes?.replays ?? [];
        setReplays(nextReplays);
        setFlaggedCount(repRes?.flaggedCount ?? 0);
        setMemoryCache(cacheKey, nextReplays);
        setLocalSnapshot(cacheKey, nextReplays);

        if (scrimRes) {
          const nextScrims = scrimRes.scrims ?? [];
          setScrims(nextScrims);
          setMemoryCache(`scrims:${scopeKey}`, nextScrims);
          setLocalSnapshot(`scrims:${scopeKey}`, nextScrims);
        }
        if (teamsRes) {
          const nextTeams = teamsRes.teams ?? [];
          const nextRosters = teamsRes.rosters ?? [];
          const nextPerspective = teamsRes.perspective ?? { playerId: null, rosterId: null };
          setTeams(nextTeams);
          setRosters(nextRosters);
          setPerspective(nextPerspective);
          setMemoryCache(`teams:${scopeKey}`, nextTeams);
          setLocalSnapshot(`teams:${scopeKey}`, nextTeams);
          setMemoryCache(`rosters:${scopeKey}`, nextRosters);
          setLocalSnapshot(`rosters:${scopeKey}`, nextRosters);
          setMemoryCache(`perspective:${scopeKey}`, nextPerspective);
          setLocalSnapshot(`perspective:${scopeKey}`, nextPerspective);
        }
        setInitialLoading(false);
        return;
      }

      const [repRes, scrimRes, teamsRes] = await Promise.all([
        fetchReplays({
          teamTag: appliedFilters.teamTag || undefined,
          scrimId: appliedFilters.scrimId || undefined,
          mode: appliedFilters.mode || undefined,
          roomType: "custom",
          includeTraining: false,
          includeFlagged: flaggedView === "include",
          onlyFlagged: flaggedView === "only",
          signal: controller.signal,
        }),
        fetchScrims({ signal: controller.signal }),
        fetchTeams({ signal: controller.signal }).catch((err) => {
          if (isAbortError(err)) throw err;
          return {
            teams: [],
            rosters: [],
            perspective: { playerId: null, rosterId: null },
          };
        }),
      ]);
      const [adbRes, drvRes] = cloudRuntime
        ? [null, null]
        : await Promise.all([
            fetchAdbStatus({ signal: controller.signal }).catch(() => null),
            fetchDriveStatus({ signal: controller.signal }).catch(() => null),
          ]);
      if (controller.signal.aborted || reqId !== fetchSeqRef.current) return;

      const nextReplays = repRes?.replays ?? [];
      const nextScrims = scrimRes?.scrims ?? [];
      const nextTeams = teamsRes?.teams ?? [];
      const nextRosters = teamsRes?.rosters ?? [];
      const nextPerspective = teamsRes?.perspective ?? { playerId: null, rosterId: null };
      setReplays(nextReplays);
      setFlaggedCount(repRes?.flaggedCount ?? 0);
      setScrims(nextScrims);
      setTeams(nextTeams);
      setRosters(nextRosters);
      setPerspective(nextPerspective);
      setMemoryCache(cacheKey, nextReplays);
      setLocalSnapshot(cacheKey, nextReplays);
      setMemoryCache(`scrims:${scopeKey}`, nextScrims);
      setLocalSnapshot(`scrims:${scopeKey}`, nextScrims);
      setMemoryCache(`teams:${scopeKey}`, nextTeams);
      setLocalSnapshot(`teams:${scopeKey}`, nextTeams);
      setMemoryCache(`rosters:${scopeKey}`, nextRosters);
      setLocalSnapshot(`rosters:${scopeKey}`, nextRosters);
      setMemoryCache(`perspective:${scopeKey}`, nextPerspective);
      setLocalSnapshot(`perspective:${scopeKey}`, nextPerspective);
      if (adbRes) {
        setAdbStatus(adbRes);
        setSelectedPackage(adbRes.defaultPackage);
      }
      if (drvRes) setDriveStatus(drvRes);
      setInitialLoading(false);
    } catch (err) {
      if (isAbortError(err) || reqId !== fetchSeqRef.current) return;
      setLoadError(friendlyErrorMessage(err, "Failed to load replay library"));
      setInitialLoading(false);
    } finally {
      if (fetchSeqRef.current === reqId) {
        setIsRefreshing(false);
      }
    }
  }, [appliedFilters, authEnabled, activeTeam?.teamId, flaggedView, makeReplaysCacheKey, scopeKey]);

  useEffect(() => {
    void refreshAll();
    return () => {
      fetchAbortRef.current?.abort();
    };
  }, [refreshAll]);

  useEffect(() => {
    if (!authEnabled || !activeTeam?.teamId || !cloudBackendReady || !canManageMatches) {
      setPostedResultsIds(new Set());
      return;
    }
    const controller = new AbortController();
    void fetchTeamDiscordResultsHistory(activeTeam.teamId, { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setPostedResultsIds(new Set(res.postedMatchIds ?? []));
        }
      })
      .catch(() => {
        // Best-effort badge sync; never block Matches view
      });
    return () => {
      controller.abort();
    };
  }, [activeTeam?.teamId, authEnabled, canManageMatches, cloudBackendReady, replays.length]);

  const openResultsModalForMatchIds = useCallback(
    async (matchIds: string[]) => {
      if (!authEnabled || !activeTeam?.teamId || !cloudBackendReady || !canManageMatches) return;
      const uniqueIds = Array.from(new Set(matchIds.filter(Boolean))).slice(0, 40);
      if (uniqueIds.length === 0) return;
      setResultsModalOpen(true);
      setResultsPrepared(null);
      setResultsError(null);
      setResultsLoading(true);
      try {
        const prepared = await prepareTeamDiscordResults(activeTeam.teamId, uniqueIds);
        setResultsPrepared(prepared);
        if (prepared.postedMatchIds.length > 0) {
          setPostedResultsIds((prev) => {
            const next = new Set(prev);
            for (const id of prepared.postedMatchIds) next.add(id);
            return next;
          });
        }
      } catch (err) {
        setResultsError(friendlyErrorMessage(err, "Failed to load match scoreboards"));
      } finally {
        setResultsLoading(false);
      }
    },
    [activeTeam?.teamId, authEnabled, canManageMatches, cloudBackendReady],
  );

  const updateFilterImmediate = useCallback(
    (patch: Partial<LibraryFilterState>) => {
      setAppliedFilters((prev) => {
        const next = { ...prev, ...patch };
        setLocalSnapshot(`library:${scopeKey}:appliedFilters`, next);
        return next;
      });
    },
    [scopeKey],
  );

  const hasActiveFilters = Boolean(
    appliedFilters.teamTag ||
      appliedFilters.scrimId ||
      appliedFilters.mode ||
      flaggedView !== "clean" ||
      tableSearch.trim(),
  );

  const clearAllFilters = () => {
    setLocalSnapshot(`library:${scopeKey}:appliedFilters`, DEFAULT_LIBRARY_FILTERS);
    setAppliedFilters(DEFAULT_LIBRARY_FILTERS);
    setFlaggedView("clean");
    setTableSearch("");
  };

  const startCancelableOp = (title: string, subtitle: string): AbortController => {
    opAbortRef.current?.abort();
    const controller = new AbortController();
    opAbortRef.current = controller;
    setModalOp({ title, subtitle, cancellable: true });
    return controller;
  };

  const handleCancelOp = () => {
    opAbortRef.current?.abort();
    opAbortRef.current = null;
    setModalOp(null);
    setBusyAction(null);
    setUploadProgress(null);
    setBanner({ kind: "ok", text: "Operation cancelled." });
  };

  const collectDroppedBinFiles = async (dataTransfer: DataTransfer): Promise<File[]> => {
    const collected: File[] = [];
    const items = dataTransfer.items;

    const readEntry = async (entry: FileSystemEntry): Promise<void> => {
      if (entry.isFile) {
        const file = await new Promise<File>((resolve, reject) =>
          (entry as FileSystemFileEntry).file(resolve, reject),
        );
        if (file.name.toLowerCase().endsWith(".bin")) {
          collected.push(file);
        }
      } else if (entry.isDirectory) {
        const reader = (entry as FileSystemDirectoryEntry).createReader();
        const readAllEntries = async (): Promise<FileSystemEntry[]> => {
          const out: FileSystemEntry[] = [];
          while (true) {
            const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
              reader.readEntries(resolve, reject),
            );
            if (batch.length === 0) break;
            out.push(...batch);
          }
          return out;
        };
        const subEntries = await readAllEntries();
        for (const sub of subEntries) {
          await readEntry(sub);
        }
      }
    };

    if (items && items.length > 0 && typeof items[0].webkitGetAsEntry === "function") {
      const entries: FileSystemEntry[] = [];
      for (const item of Array.from(items)) {
        const entry = item.webkitGetAsEntry();
        if (entry) entries.push(entry);
      }
      if (entries.length > 0) {
        for (const entry of entries) {
          await readEntry(entry);
        }
        return collected;
      }
    }

    return Array.from(dataTransfer.files).filter((f) => f.name.toLowerCase().endsWith(".bin"));
  };

  const handleFilesUpload = async (files: FileList | File[]) => {
    const allFiles = Array.from(files);
    if (allFiles.length === 0) return;
    const binFiles = allFiles.filter((f) => f.name.toLowerCase().endsWith(".bin"));
    if (binFiles.length === 0) {
      setBanner({ kind: "err", text: "No .bin replay files found in selection." });
      return;
    }
    setBanner(null);
    setPendingImportFiles(binFiles);
  };

  const executeConfirmedUpload = async (selected: PreImportSelectionEntry[]) => {
    setPendingImportFiles(null);
    if (selected.length === 0) return;

    setBusyAction("upload");
    setUploadProgress({ done: 0, total: selected.length });
    setBanner(null);
    const controller = startCancelableOp(
      "Importing Selected .bin Replays",
      `Decoding and indexing ${selected.length} replay file(s)...`,
    );

    try {
      if (authEnabled && activeTeam && cloudBackendReady) {
        const groups = new Map<string, File[]>();
        for (const entry of selected) {
          const tid = entry.targetTeamId || activeTeam.teamId;
          const list = groups.get(tid) ?? [];
          list.push(entry.file);
          groups.set(tid, list);
        }

        let importedCnt = 0;
        let mergedCnt = 0;
        let dupCnt = 0;
        let rejectedCnt = 0;
        let completedOverall = 0;
        let skippedScrimForOtherTeam = false;
        const errItems: Array<{ filename: string; error?: string }> = [];
        const rejectedItems: Array<{ filename: string; error?: string; reasons?: string[] }> = [];
        const routeSummary: string[] = [];
        const newActiveTeamMatchIds: string[] = [];

        for (const [targetTeamId, groupFiles] of groups.entries()) {
          if (controller.signal.aborted) return;
          const isCurrentTeam = targetTeamId === activeTeam.teamId;
          if (!isCurrentTeam && (uploadScrimId || uploadTeamTag.trim())) {
            skippedScrimForOtherTeam = true;
          }
          const cloudResults = await uploadCloudReplaysDirect(groupFiles, {
            region: uploadRegion === "auto" ? undefined : uploadRegion,
            scrimId: isCurrentTeam ? uploadScrimId || null : null,
            teamTag: isCurrentTeam ? uploadTeamTag.trim() || null : null,
            targetTeamId,
            signal: controller.signal,
            onProgress: (done) => {
              if (!controller.signal.aborted) {
                setUploadProgress({ done: completedOverall + done, total: selected.length });
              }
            },
          });
          if (controller.signal.aborted) return;
          completedOverall += groupFiles.length;
          const gImpItems = cloudResults.filter((r) => r.status === "imported");
          const gImp = gImpItems.length;
          const gMrg = cloudResults.filter((r) => r.status === "merged").length;
          const gDup = cloudResults.filter((r) => r.status === "duplicate").length;
          const gRej = cloudResults.filter((r) => r.status === "rejected");
          const gErr = cloudResults.filter((r) => r.status === "error");
          importedCnt += gImp;
          mergedCnt += gMrg;
          dupCnt += gDup;
          rejectedCnt += gRej.length;
          rejectedItems.push(...gRej);
          errItems.push(...gErr);
          if (isCurrentTeam) {
            for (const item of gImpItems) {
              if (item.matchId) newActiveTeamMatchIds.push(item.matchId);
            }
          }

          const tm = authTeams.find((t) => t.teamId === targetTeamId);
          const lbl = tm ? tm.name : "workspace";
          if (gImp > 0 || gMrg > 0) {
            routeSummary.push(`${gImp + gMrg} → ${lbl}`);
          }
        }

        if (controller.signal.aborted) return;
        invalidateClientCache("all");
        await refreshAll();
        if (controller.signal.aborted) return;

        let autoPostNote = "";
        if (canManageMatches && newActiveTeamMatchIds.length > 0) {
          try {
            const prepared = await prepareTeamDiscordResults(
              activeTeam.teamId,
              Array.from(new Set(newActiveTeamMatchIds)).slice(0, 40),
              { signal: controller.signal },
            );
            const postedAlready = new Set(prepared.postedMatchIds);
            const unpostedCount = prepared.matches.filter(
              (m) => !postedAlready.has(m.matchId) && !m.alreadyPostedAt,
            ).length;
            if (prepared.resultsConfig.configured && unpostedCount > 0) {
              if (prepared.resultsConfig.autoPost) {
                const autoRes = await autoPostPreparedResults(activeTeam.teamId, prepared, {
                  skipAlreadyPosted: true,
                });
                if (autoRes.postedMatchIds.length > 0) {
                  setPostedResultsIds((prev) => {
                    const next = new Set(prev);
                    for (const id of autoRes.postedMatchIds) next.add(id);
                    return next;
                  });
                  autoPostNote = ` Auto-posted ${autoRes.postedSeries} scrim series (${autoRes.postedMatchIds.length} maps) to Results Discord.`;
                }
              } else {
                setResultsPrepared(prepared);
                setResultsError(null);
                setResultsLoading(false);
                setResultsModalOpen(true);
              }
            }
          } catch {
            // Best-effort post-upload Results Hook check must never fail replay import
          }
        }

        const otherTeamNote = skippedScrimForOtherTeam
          ? " Scrim/tag applied to the active team only."
          : "";
        const rejectedSuffix =
          rejectedItems.length > 0
            ? `, rejected ${rejectedCnt} (${rejectedItems
                .map((r) => `${r.filename}: ${(r.reasons ?? []).map(formatQualityReasonLabel).join("/") || r.error}`)
                .join(" | ")})`
            : "";
        if (errItems.length > 0 || rejectedItems.length > 0) {
          setBanner({
            kind: errItems.length > 0 ? "err" : "ok",
            text: `Imported ${importedCnt}, merged POV ${mergedCnt}, duplicates ${dupCnt}${rejectedSuffix}${errItems.length > 0 ? `, failed ${errItems.length}: ${errItems.map((e) => `${e.filename}: ${e.error}`).join(" | ")}` : ""}.${otherTeamNote}${autoPostNote}`,
          });
          if (errItems.length === 0) setImportDrawerOpen(false);
        } else {
          const routedText = routeSummary.length > 0 ? ` (${routeSummary.join(" · ")})` : "";
          setBanner({
            kind: "ok",
            text: `Uploaded ${importedCnt} new, merged ${mergedCnt} POV(s), skipped ${dupCnt} duplicate(s)${routedText}.${otherTeamNote}${autoPostNote}`,
          });
          setImportDrawerOpen(false);
        }
        return;
      }

      const filesToSend = selected.map((s) => s.file);
      const res = await uploadReplayFilesBulk(filesToSend, {
        region: uploadRegion === "auto" ? undefined : uploadRegion,
        scrimId: uploadScrimId || null,
        teamTag: uploadTeamTag.trim() || null,
        signal: controller.signal,
        onProgress: (done, total) => setUploadProgress({ done, total }),
      });

      if (controller.signal.aborted) return;
      invalidateClientCache("all");
      await refreshAll();
      if (res.errors.length > 0) {
        const errText = res.errors.map((e) => `${e.file}: ${e.error}`).join(" | ");
        setBanner({
          kind: "err",
          text: `Imported ${res.imported}, merged ${res.merged ?? 0}, duplicates ${res.duplicates}, failed ${res.errors.length}: ${errText}`,
        });
      } else {
        setBanner({
          kind: "ok",
          text: `Bulk imported ${res.imported} replay(s), merged ${res.merged ?? 0} POV(s), skipped ${res.duplicates} duplicate(s) out of ${res.total}.`,
        });
        setImportDrawerOpen(false);
      }
    } catch (err) {
      if (isAbortError(err)) {
        setBanner({ kind: "ok", text: "Bulk .bin import cancelled." });
      } else {
        setBanner({
          kind: "err",
          text: friendlyErrorMessage(err, "Upload failed"),
        });
      }
    } finally {
      if (opAbortRef.current === controller) {
        opAbortRef.current = null;
        setModalOp(null);
        setBusyAction(null);
        setUploadProgress(null);
      }
    }
  };

  const handleLocalDirBulkImport = async () => {
    const dir = localBulkDir.trim();
    if (!dir) return;
    setBusyAction("local-dir");
    setBanner(null);
    const controller = startCancelableOp(
      "Importing Local Folder",
      `Scanning ${dir} for .bin replays...`,
    );
    try {
      const res = await importLocalDriveSamples(
        {
          dir,
          scrimId: uploadScrimId || null,
          teamTag: uploadTeamTag.trim() || null,
          region: uploadRegion === "auto" ? undefined : uploadRegion,
          recursive: true,
        },
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      invalidateClientCache("all");
      await refreshAll();
      const errSuffix =
        res.errors.length > 0 ? ` (${res.errors.length} failed)` : "";
      setBanner({
        kind: res.errors.length > 0 && res.imported === 0 ? "err" : "ok",
        text: `Bulk folder import (${res.dir}): found ${res.found} .bin, imported ${res.imported}, duplicates ${res.duplicates}${errSuffix}.`,
      });
    } catch (err) {
      if (isAbortError(err)) {
        setBanner({ kind: "ok", text: "Folder import cancelled." });
      } else {
        setBanner({
          kind: "err",
          text: friendlyErrorMessage(err, "Bulk folder import failed"),
        });
      }
    } finally {
      if (opAbortRef.current === controller) {
        opAbortRef.current = null;
        setModalOp(null);
        setBusyAction(null);
      }
    }
  };

  const handleAdbSync = async () => {
    setBusyAction("adb");
    setBanner(null);
    const controller = startCancelableOp(
      "Pulling Custom Room Replays via ADB (Read-Only)",
      `Inspecting ${selectedPackage} headers read-only and skipping ranked/practice...`,
    );
    try {
      const res = await syncAdbReplays(
        {
          packageName: selectedPackage,
          scrimId: uploadScrimId || null,
          customOnly: true,
        },
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      invalidateClientCache("all");
      await refreshAll();
      const skipped = res.skippedNonCustom ?? 0;
      const skipTxt = skipped > 0 ? ` · skipped ${skipped} ranked/practice` : "";
      setBanner({
        kind: "ok",
        text: `ADB read-only pull (${res.packageName}): found ${res.found}, imported ${res.imported} custom${skipTxt}, duplicates ${res.duplicates}.`,
      });
    } catch (err) {
      if (isAbortError(err)) {
        setBanner({ kind: "ok", text: "ADB sync cancelled." });
      } else {
        setBanner({
          kind: "err",
          text: friendlyErrorMessage(err, "ADB sync failed"),
        });
      }
    } finally {
      if (opAbortRef.current === controller) {
        opAbortRef.current = null;
        setModalOp(null);
        setBusyAction(null);
      }
    }
  };

  const handleDriveImport = async () => {
    setBusyAction("drive");
    setBanner(null);
    const controller = startCancelableOp(
      "Importing Local Drive Samples",
      "Scanning local samples directory for .bin files...",
    );
    try {
      const res = await importLocalDriveSamples(
        { scrimId: uploadScrimId || null },
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      invalidateClientCache("all");
      await refreshAll();
      setBanner({
        kind: "ok",
        text: `Drive/Samples import: found ${res.found}, imported ${res.imported}, duplicates ${res.duplicates}.`,
      });
    } catch (err) {
      if (isAbortError(err)) {
        setBanner({ kind: "ok", text: "Local sample import cancelled." });
      } else {
        setBanner({
          kind: "err",
          text: friendlyErrorMessage(err, "Drive sample import failed"),
        });
      }
    } finally {
      if (opAbortRef.current === controller) {
        opAbortRef.current = null;
        setModalOp(null);
        setBusyAction(null);
      }
    }
  };

  const handleRemoteDriveSync = async () => {
    setBusyAction("drive-sync");
    setBanner(null);
    const controller = startCancelableOp(
      "Syncing from Google Drive",
      driveFolderInput.trim()
        ? `Listing & downloading .bin files from ${driveFolderInput.trim()}...`
        : "Listing & downloading .bin files from Drive folder...",
    );
    try {
      const res = await syncRemoteDrive(
        {
          folderId: driveFolderInput.trim() || undefined,
          scrimId: uploadScrimId || null,
          teamTag: uploadTeamTag.trim() || null,
          region: uploadRegion === "auto" ? undefined : uploadRegion,
        },
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      invalidateClientCache("all");
      await refreshAll();
      const errSuffix =
        res.errors.length > 0 ? `, failed ${res.errors.length}` : "";
      setBanner({
        kind: res.errors.length > 0 && res.imported === 0 ? "err" : "ok",
        text: `Live Drive sync: found ${res.found} .bin, imported ${res.imported}, duplicates ${res.duplicates}${errSuffix}.`,
      });
    } catch (err) {
      if (isAbortError(err)) {
        setBanner({ kind: "ok", text: "Google Drive sync cancelled." });
      } else {
        setBanner({
          kind: "err",
          text: friendlyErrorMessage(err, "Live Google Drive sync failed"),
        });
      }
    } finally {
      if (opAbortRef.current === controller) {
        opAbortRef.current = null;
        setModalOp(null);
        setBusyAction(null);
      }
    }
  };

  const handleCreateScrim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageMatches || !newScrimName.trim()) return;
    setBusyAction("scrim");
    setBanner(null);
    try {
      await createScrim({
        name: newScrimName.trim(),
        opponent: newScrimOpponent.trim() || null,
        teamTag: newScrimTeamTag.trim() || null,
      });
      setNewScrimName("");
      setNewScrimOpponent("");
      setNewScrimTeamTag("");
      invalidateClientCache("all");
      await refreshAll();
    } catch (err) {
      setBanner({ kind: "err", text: friendlyErrorMessage(err, "Failed to create scrim") });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteScrim = async (s: ScrimRecord) => {
    if (!canManageMatches || busyScrimId) return;
    const ok = await confirm({
      title: "Delete scrim",
      message: `Delete scrim "${s.name}"? Linked matches will be kept and unlinked.`,
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!ok) return;
    setBusyScrimId(s.id);
    setBanner(null);
    try {
      await deleteScrim(s.id);
      if (appliedFilters.scrimId === s.id) {
        updateFilterImmediate({ scrimId: "" });
      }
      setBanner({ kind: "ok", text: `Deleted scrim "${s.name}".` });
      invalidateClientCache("all");
      await refreshAll();
    } catch (err) {
      setBanner({ kind: "err", text: friendlyErrorMessage(err, "Failed to delete scrim") });
    } finally {
      setBusyScrimId(null);
    }
  };

  const openEditScrim = (s: ScrimRecord) => {
    setModalError(null);
    setEditingScrim(s);
    setScrimDraft({
      name: s.name,
      opponent: s.opponent ?? "",
      teamTag: s.teamTag ?? "",
      notes: s.notes ?? "",
    });
  };

  const handleSaveScrimEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingScrim || !scrimDraft.name.trim()) return;
    setSavingEdit(true);
    setModalError(null);
    try {
      await updateScrim(editingScrim.id, {
        name: scrimDraft.name.trim(),
        opponent: scrimDraft.opponent.trim() || null,
        teamTag: scrimDraft.teamTag.trim() || null,
        notes: scrimDraft.notes.trim() || null,
      });
      setEditingScrim(null);
      setBanner({ kind: "ok", text: `Updated scrim "${scrimDraft.name.trim()}".` });
      invalidateClientCache("all");
      await refreshAll();
    } catch (err) {
      setModalError(friendlyErrorMessage(err, "Failed to update scrim"));
    } finally {
      setSavingEdit(false);
    }
  };

  const openEditMatch = (r: ReplaySummary) => {
    setModalError(null);
    setEditingMatch(r);
    setMatchDraft({
      scrimId: r.scrimId ?? "",
      teamTag: r.teamTag ?? "",
      mapName: resolveDisplayMapName(r),
      notes: r.notes ?? "",
      flagOverride: r.flagOverride ?? "",
    });
  };

  const handleSaveMatchEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMatch) return;
    setSavingEdit(true);
    setModalError(null);
    try {
      await patchReplay(editingMatch.id, {
        scrimId: matchDraft.scrimId || null,
        teamTag: matchDraft.teamTag.trim() || null,
        mapName: matchDraft.mapName.trim() || editingMatch.mapName,
        notes: matchDraft.notes.trim() || null,
        flagOverride: matchDraft.flagOverride || null,
      });
      setEditingMatch(null);
      setBanner({ kind: "ok", text: "Updated match metadata." });
      invalidateClientCache("all");
      await refreshAll();
    } catch (err) {
      setModalError(friendlyErrorMessage(err, "Failed to update match"));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleInlineScrimAssign = async (r: ReplaySummary, nextScrimId: string) => {
    if (!canManageMatches || busyMatchId) return;
    setBusyMatchId(r.id);
    setBanner(null);
    try {
      await patchReplay(r.id, { scrimId: nextScrimId || null });
      invalidateClientCache("all");
      await refreshAll();
    } catch (err) {
      setBanner({ kind: "err", text: friendlyErrorMessage(err, "Failed to assign scrim") });
    } finally {
      setBusyMatchId(null);
    }
  };

  const handleQuickFlagOverride = async (r: ReplaySummary, nextOverride: ReplayFlagOverride | null) => {
    if (busyFlagId) return;
    setBusyFlagId(r.id);
    setBanner(null);
    try {
      await patchReplay(r.id, { flagOverride: nextOverride });
      const label = resolveDisplayMapName(r);
      setBanner({
        kind: "ok",
        text:
          nextOverride === "keep"
            ? `Marked "${label}" as valid scrim.`
            : nextOverride === "flagged"
              ? `Flagged "${label}" as non-scrim.`
              : `Reset "${label}" flag to auto.`,
      });
      invalidateClientCache("all");
      await refreshAll();
    } catch (err) {
      setBanner({ kind: "err", text: friendlyErrorMessage(err, "Failed to update flag") });
    } finally {
      setBusyFlagId(null);
    }
  };

  const flaggedVisibleReplays = useMemo(
    () => replays.filter((r) => Boolean(r.isFlagged)),
    [replays],
  );

  const handleBulkDeleteFlagged = async () => {
    const ids = flaggedVisibleReplays.map((r) => r.id);
    if (ids.length === 0) {
      setBulkDeleteOpen(false);
      return;
    }
    setBulkDeleting(true);
    setBanner(null);
    try {
      let totalDeleted = 0;
      for (let i = 0; i < ids.length; i += 100) {
        const res = await bulkDeleteReplays(ids.slice(i, i + 100));
        totalDeleted += res.deletedCount;
      }
      setBulkDeleteOpen(false);
      setFlaggedView("clean");
      setBanner({
        kind: "ok",
        text: `Deleted ${totalDeleted} flagged replay(s).`,
      });
      invalidateClientCache("all");
      await refreshAll();
    } catch (err) {
      setBanner({ kind: "err", text: friendlyErrorMessage(err, "Bulk delete failed") });
    } finally {
      setBulkDeleting(false);
    }
  };

  const resolveFocusScores = useCallback((r: ReplaySummary) => {
    const povId = r.povPlayerIds?.[0];
    const povPlayer = povId ? r.players?.find((p) => p.id === povId) : undefined;
    const usTeam = r.focusTeam ?? povPlayer?.team ?? 0;
    const oppTeam = usTeam === 0 ? 1 : 0;
    const usScore = r.finalScore[usTeam] ?? 0;
    const oppScore = r.finalScore[oppTeam] ?? 0;
    return { usScore, oppScore };
  }, []);

  const handleDeleteReplayConfirm = async (r: ReplaySummary) => {
    if (busyMatchId) return;
    const label = resolveDisplayMapName(r);
    const { usScore, oppScore } = resolveFocusScores(r);
    const datePart = r.recordedAt
      ? new Date(r.recordedAt).toLocaleString(undefined, {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      : r.filename;
    const povCount = r.povPlayerIds?.length ?? 0;
    const povWarning =
      povCount > 1 ? ` Includes ${povCount} merged player POVs.` : "";
    const ok = await confirm({
      title: "Delete match",
      message: `Delete "${label}" (${formatModeLabel(r.mode)}, ${usScore}–${oppScore}, ${datePart})?${povWarning} This cannot be undone.`,
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!ok) return;
    setBusyMatchId(r.id);
    setBanner(null);
    try {
      if (authEnabled && activeTeam && cloudBackendReady) {
        await deleteCloudReplay(r.id);
      } else {
        await deleteReplay(r.id);
      }
      invalidateClientCache("all");
      await refreshAll();
    } catch (err) {
      setBanner({ kind: "err", text: friendlyErrorMessage(err, "Failed to delete match") });
    } finally {
      setBusyMatchId(null);
    }
  };

  const handleExportBundle = async () => {
    setBusyAction("export");
    const controller = startCancelableOp(
      "Exporting JSON Backup",
      "Packaging replays, scrims, calibrations, and notes...",
    );
    try {
      const bundle = await exportBundle({ signal: controller.signal });
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `codm-analytics-bundle-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setBanner({ kind: "ok", text: "Exported portable JSON bundle." });
    } catch (err) {
      if (isAbortError(err)) {
        setBanner({ kind: "ok", text: "Export cancelled." });
      } else {
        setBanner({
          kind: "err",
          text: friendlyErrorMessage(err, "Export bundle failed"),
        });
      }
    } finally {
      if (opAbortRef.current === controller) {
        opAbortRef.current = null;
        setModalOp(null);
        setBusyAction(null);
      }
    }
  };

  const handleImportBundle = async (file: File) => {
    const ok = await confirm({
      title: "Restore JSON backup",
      message: `Import "${file.name}" (${(file.size / 1024).toFixed(0)} KB)? Existing matching records will be updated.`,
      confirmLabel: "Restore backup",
      tone: "danger",
    });
    if (!ok) return;
    setBusyAction("import");
    const controller = startCancelableOp(
      "Restoring JSON Backup",
      `Importing ${file.name}...`,
    );
    try {
      const parsed = JSON.parse(await file.text()) as ExportBundleV1;
      const res = await importBundle(parsed, { signal: controller.signal });
      invalidateClientCache("all");
      await refreshAll();
      setBanner({
        kind: "ok",
        text: `Imported bundle: ${res.imported.replays ?? 0} replays, ${res.imported.scrims ?? 0} scrims.`,
      });
    } catch (err) {
      if (isAbortError(err)) {
        setBanner({ kind: "ok", text: "Restore cancelled." });
      } else {
        setBanner({
          kind: "err",
          text: friendlyErrorMessage(err, "Import bundle failed"),
        });
      }
    } finally {
      if (opAbortRef.current === controller) {
        opAbortRef.current = null;
        setModalOp(null);
        setBusyAction(null);
      }
    }
  };

  const summaryStats = useMemo(() => {
    const nonTrain = replays.filter((r) => r.mode !== "training");
    let w = 0;
    let l = 0;
    let d = 0;
    for (const r of nonTrain) {
      const { usScore, oppScore } = resolveFocusScores(r);
      if (usScore > oppScore) w++;
      else if (oppScore > usScore) l++;
      else d++;
    }
    const decided = w + l;
    const wr = decided > 0 ? Number(((w / decided) * 100).toFixed(1)) : 0;
    return { count: replays.length, wins: w, losses: l, draws: d, winRate: wr };
  }, [replays, resolveFocusScores]);

  const [mergingPovGroupId, setMergingPovGroupId] = useState<string | null>(null);
  const povMergeGroups = useMemo(() => {
    const candidates = replays
      .filter((r) => r.mode !== "training")
      .map((r) => ({
        key: r.id,
        replay: r,
        matchSessionId: r.matchSessionId,
        mapId: r.mapId,
        mapName: getTacticalMapById(r.mapId)?.displayName ?? r.mapName,
        mode: r.mode,
        recordedAt: r.recordedAt,
        playerIds: (r.players ?? []).filter((p) => !p.isSpectator && !p.isBot).map((p) => p.id),
        povPlayerIds: r.povPlayerIds ?? [],
      }));
    return detectPovPairingGroups(candidates);
  }, [replays]);

  const handleMergePovGroup = useCallback(
    async (group: (typeof povMergeGroups)[number]) => {
      if (group.items.length < 2 || mergingPovGroupId) return;
      setMergingPovGroupId(group.groupId);
      setBanner(null);
      try {
        // Keep the replay with the most POVs / earliest creation as primary
        const sorted = [...group.items].sort(
          (a, b) =>
            (b.povPlayerIds?.length ?? 1) - (a.povPlayerIds?.length ?? 1) ||
            (a.replay.createdAt ?? 0) - (b.replay.createdAt ?? 0),
        );
        const primary = sorted[0];
        let mergedCount = 0;
        for (let i = 1; i < sorted.length; i++) {
          await mergeReplayPov(primary.replay.id, { secondaryReplayId: sorted[i].replay.id });
          mergedCount++;
        }
        invalidateClientCache("all");
        await refreshAll();
        setBanner({
          kind: "ok",
          text: `Merged ${mergedCount + 1} POVs into Full-Vision ${primary.mapName} (${formatModeLabel(primary.replay.mode)}) — fog-of-war eliminated!`,
        });
      } catch (err) {
        setBanner({
          kind: "err",
          text: err instanceof Error ? err.message : "Failed to merge matching POV replays",
        });
      } finally {
        setMergingPovGroupId(null);
      }
    },
    [mergingPovGroupId, refreshAll],
  );

  const visibleReplays = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    const filtered = q
      ? replays.filter((r) => {
          const mapName = resolveDisplayMapName(r).toLowerCase();
          const modeLabel = formatModeLabel(r.mode).toLowerCase();
          const scrimName = (scrims.find((s) => s.id === r.scrimId)?.name ?? "").toLowerCase();
          const playerHit = (r.players ?? []).some((p) => p.ign.toLowerCase().includes(q));
          return (
            mapName.includes(q) ||
            modeLabel.includes(q) ||
            r.filename.toLowerCase().includes(q) ||
            scrimName.includes(q) ||
            playerHit
          );
        })
      : replays;

    const dir = tableSort.dir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      switch (tableSort.key) {
        case "map":
          return resolveDisplayMapName(a).localeCompare(resolveDisplayMapName(b)) * dir;
        case "mode":
          return formatModeLabel(a.mode).localeCompare(formatModeLabel(b.mode)) * dir;
        case "result": {
          const sa = resolveFocusScores(a);
          const sb = resolveFocusScores(b);
          return (sa.usScore - sa.oppScore - (sb.usScore - sb.oppScore)) * dir;
        }
        case "duration":
          return (a.durationMs - b.durationMs) * dir;
        case "date":
        default:
          return ((a.recordedAt ?? 0) - (b.recordedAt ?? 0)) * dir;
      }
    });
  }, [replays, tableSearch, tableSort, scrims, resolveFocusScores]);

  const emptyLibraryNoError = !initialLoading && !loadError && replays.length === 0 && !hasActiveFilters;
  const adbReady = Boolean(adbStatus?.available && adbStatus.devices.length > 0);

  return (
    <div
      className="space-y-3.5 sm:space-y-5 pb-14 md:pb-0"
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        dragDepthRef.current += 1;
        setIsDragging(true);
        setImportDrawerOpen(true);
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
      }}
      onDragLeave={() => {
        if (dragDepthRef.current > 0) dragDepthRef.current -= 1;
        if (dragDepthRef.current === 0) setIsDragging(false);
      }}
      onDrop={async (e) => {
        e.preventDefault();
        dragDepthRef.current = 0;
        setIsDragging(false);
        const binFiles = await collectDroppedBinFiles(e.dataTransfer);
        if (binFiles.length > 0) {
          await handleFilesUpload(binFiles);
        } else if (e.dataTransfer.files.length > 0) {
          setBanner({ kind: "err", text: "No .bin replay files found in dropped items." });
        }
      }}
    >
      <div className="flex items-center justify-between gap-2 pb-0">
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-semibold text-slate-100">My Matches</h1>
          <p className="hidden sm:block text-xs text-[#a0a6b2]">
            Review Garena &amp; Global CODM custom scrims, organize sessions, or import new .bin files.
          </p>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            disabled={isRefreshing}
            aria-label="Refresh"
            onClick={() => void refreshAll({ forceHealth: true })}
            className="inline-flex items-center justify-center gap-1.5 min-h-[34px] h-[34px] sm:h-9 px-2.5 sm:px-3 rounded-md border border-white/10 bg-[#101214] text-xs font-medium text-slate-300 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => setImportDrawerOpen((v) => !v)}
            className="inline-flex items-center justify-center gap-1.5 min-h-[34px] h-[34px] sm:h-9 px-3 sm:px-3.5 rounded-[6px] bg-bone text-canvas text-xs font-semibold hover:bg-white active:scale-[0.98] transition-[background-color,transform] duration-150 whitespace-nowrap"
          >
            {importDrawerOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span className="sm:hidden">Import</span>
            <span className="hidden sm:inline">Import Replays</span>
          </button>
        </div>
      </div>

      {pwaInstall.showBanner && (
        <InstallPwaBanner
          canPromptNative={pwaInstall.canPromptNative}
          isIos={pwaInstall.isIos}
          onInstall={async () => {
            const res = await pwaInstall.promptInstall();
            if (res === "manual") setInstallSheetOpen(true);
          }}
          onDismiss={pwaInstall.dismissBanner}
        />
      )}

      <InstallInstructionsSheet
        open={installSheetOpen}
        onClose={() => setInstallSheetOpen(false)}
        isIos={pwaInstall.isIos}
      />

      {runtimeMode !== "local" && (
        <div
          role="tablist"
          aria-label="Library sections"
          className="grid grid-cols-2 sm:inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#0c0e11] p-1 w-full sm:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={libraryTab === "matches"}
            onClick={() => setLibraryTab("matches")}
            className={`min-h-[38px] h-[38px] sm:h-8 sm:min-h-0 px-3.5 rounded text-sm sm:text-xs font-medium inline-flex items-center justify-center transition-colors ${
              libraryTab === "matches"
                ? "prism-active-surface text-[#f4f5f7]"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Matches
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={libraryTab === "history"}
            onClick={() => setLibraryTab("history")}
            className={`min-h-[38px] h-[38px] sm:h-8 sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 rounded text-sm sm:text-xs font-medium transition-colors whitespace-nowrap ${
              libraryTab === "history"
                ? "prism-active-surface text-[#f4f5f7]"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Import History
          </button>
        </div>
      )}

      {banner && (
        <div
          role={banner.kind === "err" ? "alert" : "status"}
          className={`rounded-md border px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
            banner.kind === "err"
              ? "border-rose-500/40 bg-rose-500/10 text-rose-200"
              : "border-prism/40 bg-prism/10 text-prism-hi"
          }`}
        >
          <span className="break-words min-w-0 flex-1">{banner.text}</span>
          <div className="flex items-center gap-2 shrink-0">
            {isCloudRuntime && libraryTab !== "history" && (
              <button
                type="button"
                onClick={() => setLibraryTab("history")}
                className="min-h-[36px] sm:min-h-0 px-1.5 text-prism hover:text-prism-soft underline underline-offset-2"
              >
                Import History
              </button>
            )}
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="min-h-[36px] sm:min-h-0 px-1.5 text-slate-300 hover:text-white"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {loadError && (
        <InlineErrorBanner
          message={loadError}
          onRetry={() => void refreshAll({ forceHealth: true })}
          onDismiss={() => setLoadError(null)}
        />
      )}

      <OperationProgressModal
        open={modalOp !== null}
        title={modalOp?.title ?? ""}
        subtitle={modalOp?.subtitle}
        progress={uploadProgress}
        cancellable={modalOp?.cancellable}
        onCancel={handleCancelOp}
      />

      {importDrawerOpen && (
        <div className="rounded-lg border border-white/10 bg-[#101214] p-3.5 sm:p-4 space-y-4">
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
            <span className="text-sm font-medium text-slate-100">
              {isCloudRuntime ? "Import CODM .bin Replays" : runtimeMode === "local" ? "Import CODM Replays & Backups" : "Loading import options…"}
            </span>
            <button
              type="button"
              onClick={() => setImportDrawerOpen(false)}
              className="min-h-[44px] sm:min-h-[30px] px-2 text-xs text-slate-400 hover:text-white"
            >
              Close
            </button>
          </div>

          {runtimeMode === "unknown" ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <SkeletonBlock className="h-36 w-full" />
              <SkeletonBlock className="h-36 w-full" />
            </div>
          ) : (
            <div className={`grid grid-cols-1 gap-4 ${isCloudRuntime ? "lg:grid-cols-2" : "lg:grid-cols-3"}`}>
              <div
                className={`rounded-lg border p-4 transition-colors flex flex-col justify-between ${
                  isDragging ? "border-prism bg-prism/10" : "border-white/10 bg-[#08090a]"
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-semibold text-slate-100 flex items-center gap-2">
                      <Upload className="w-4 h-4 text-prism shrink-0" />
                      Bulk Import .bin Replays
                    </h2>
                    <span className="text-[11px] font-mono text-[#949ca8] shrink-0">
                      {isCloudRuntime ? "Max 25 MB" : "50 MB / file"}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                    <label className="space-y-1">
                      <span className="text-slate-400">Region</span>
                      <PrismSelect
                        aria-label="Upload region override"
                        value={uploadRegion}
                        onChange={(e) => setUploadRegion(e.target.value as "auto" | ReplayRegion)}
                        className="w-full min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded-md border border-white/10 bg-[#101214] px-2.5 text-sm sm:text-xs text-slate-200"
                      >
                        <option value="auto">Auto-detect</option>
                        <option value="garena">Garena</option>
                        <option value="global">Global</option>
                      </PrismSelect>
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-400">Scrim Set</span>
                      <PrismSelect
                        aria-label="Target scrim for imports"
                        value={uploadScrimId}
                        onChange={(e) => setUploadScrimId(e.target.value)}
                        disabled={scrims.length === 0}
                        className="w-full min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded-md border border-white/10 bg-[#101214] px-2.5 text-sm sm:text-xs text-slate-200 disabled:opacity-50"
                      >
                        <option value="">{scrims.length === 0 ? "No scrims yet" : "No scrim"}</option>
                        {scrims.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </PrismSelect>
                    </label>
                    <label className="space-y-1 col-span-2 sm:col-span-1">
                      <span className="text-slate-400">Team Tag</span>
                      <input
                        type="text"
                        placeholder="Roster..."
                        aria-label="Team tag for imports"
                        value={uploadTeamTag}
                        onChange={(e) => setUploadTeamTag(e.target.value)}
                        className="w-full min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded-md border border-white/10 bg-[#101214] px-3 text-sm sm:text-xs text-slate-200"
                      />
                    </label>
                  </div>
                </div>
                <div className="pt-3 space-y-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".bin,application/octet-stream"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files) handleFilesUpload(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  <input
                    ref={folderInputRef}
                    type="file"
                    accept=".bin,application/octet-stream"
                    multiple
                    {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files) handleFilesUpload(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={busyAction === "upload" || busyAction === "local-dir"}
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-3 rounded-md bg-prism text-slate-950 font-semibold text-sm sm:text-xs hover:bg-prism-soft disabled:opacity-50"
                    >
                      {busyAction === "upload" && uploadProgress
                        ? `Uploading ${uploadProgress.done}/${uploadProgress.total}...`
                        : "Select .bin File(s)"}
                    </button>
                    <button
                      type="button"
                      disabled={busyAction === "upload" || busyAction === "local-dir"}
                      onClick={() => folderInputRef.current?.click()}
                      className="min-h-[44px] sm:min-h-[36px] px-2.5 rounded border border-prism/40 bg-prism/15 text-prism-hi font-semibold text-xs hover:bg-prism/25 disabled:opacity-50"
                    >
                      Select Folder (.bin)
                    </button>
                  </div>
                  {!isCloudRuntime && (
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        placeholder="Local folder path (e.g. /replays/dec16)"
                        aria-label="Local folder path for bulk .bin import"
                        value={localBulkDir}
                        onChange={(e) => setLocalBulkDir(e.target.value)}
                        className="flex-1 min-w-0 min-h-[44px] sm:min-h-[32px] rounded border border-white/10 bg-[#101214] px-2 font-mono text-[11px] text-slate-200"
                      />
                      <button
                        type="button"
                        disabled={busyAction === "upload" || busyAction === "local-dir" || !localBulkDir.trim()}
                        onClick={handleLocalDirBulkImport}
                        className="min-h-[44px] sm:min-h-[32px] px-2.5 rounded border border-white/10 bg-[#101214] text-slate-200 text-[11px] font-medium hover:border-prism/60 disabled:opacity-40 shrink-0"
                      >
                        {busyAction === "local-dir" ? "Importing..." : "Bulk Import"}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {!isCloudRuntime && (
                <div className="rounded-lg border border-white/10 bg-[#08090a] p-4 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-xs font-semibold text-slate-100 flex items-center gap-2">
                        <Smartphone className="w-4 h-4 text-prism shrink-0" />
                        Android ADB Pull (Read-Only)
                      </h2>
                      <span className="text-[11px] font-mono text-slate-400 shrink-0">
                        {adbStatus?.available
                          ? `${adbStatus.devices.length} device`
                          : "No device"}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#a0a6b2]">
                      Pulls Custom Rooms only via read-only stream (ranked &amp; practice skipped at header; zero writes to game files).
                    </p>
                    <label className="block space-y-1 text-xs">
                      <span className="text-slate-400">CODM Package</span>
                      <PrismSelect
                        aria-label="CODM Android package"
                        value={selectedPackage}
                        onChange={(e) => setSelectedPackage(e.target.value as SupportedCodmPackage)}
                        className="w-full min-h-[44px] sm:min-h-[32px] rounded border border-white/10 bg-[#101214] px-2 font-mono text-xs text-slate-200"
                      >
                        {SUPPORTED_CODM_PACKAGES.map((pkg) => (
                          <option key={pkg} value={pkg}>
                            {pkg} {pkg === DEFAULT_CODM_PACKAGE ? "(Garena)" : "(Global)"}
                          </option>
                        ))}
                      </PrismSelect>
                    </label>
                  </div>
                  <div className="pt-3">
                    <button
                      type="button"
                      disabled={busyAction === "adb" || (adbStatus !== null && !adbReady)}
                      onClick={handleAdbSync}
                      className="w-full min-h-[44px] sm:min-h-[36px] px-3 rounded border border-prism/40 bg-prism/15 text-prism-hi font-medium text-xs hover:bg-prism/25 disabled:opacity-50"
                    >
                      {busyAction === "adb" ? "Pulling Custom Replays..." : "Pull Custom Scrims (Read-Only)"}
                    </button>
                  </div>
                </div>
              )}

              {isCloudRuntime ? (
                <BinImportGuide />
              ) : (
                <div className="rounded-lg border border-white/10 bg-[#08090a] p-4 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-xs font-semibold text-slate-100 flex items-center gap-2">
                        <Cloud className="w-4 h-4 text-amber-400 shrink-0" />
                        ZArchiver → Drive <span className="font-mono text-slate-400">bin</span>
                      </h2>
                      <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                        {driveStatus?.availableFiles.length ?? 0} local
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-[#949ca8] truncate">
                      {driveStatus?.folderId ?? "Set PRISM_DRIVE_FOLDER_ID or paste URL below"}
                    </div>
                    <input
                      type="text"
                      placeholder="Google Drive folder URL or ID"
                      aria-label="Google Drive folder URL or ID"
                      value={driveFolderInput}
                      onChange={(e) => setDriveFolderInput(e.target.value)}
                      className="w-full min-h-[44px] sm:min-h-[32px] rounded border border-white/10 bg-[#101214] px-2 font-mono text-[11px] text-slate-200"
                    />
                    {driveStatus?.folderUrl && (
                      <a
                        href={driveStatus.folderUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 min-h-[36px] sm:min-h-0 text-xs text-prism hover:text-prism-soft"
                      >
                        Open Drive Folder
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>

                  <div className="pt-3 space-y-2">
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={busyAction === "drive" || busyAction === "drive-sync"}
                        onClick={handleDriveImport}
                        className="min-h-[44px] sm:min-h-[34px] px-2 rounded border border-amber-500/40 bg-amber-500/15 text-amber-200 font-medium text-xs hover:bg-amber-500/25 disabled:opacity-50"
                      >
                        {busyAction === "drive" ? "Importing..." : "Import Local Samples"}
                      </button>
                      <button
                        type="button"
                        disabled={busyAction === "drive" || busyAction === "drive-sync" || (!driveFolderInput.trim() && !driveStatus?.folderId)}
                        onClick={handleRemoteDriveSync}
                        className="min-h-[44px] sm:min-h-[34px] px-2 rounded border border-white/10 bg-[#101214] text-slate-200 font-medium text-xs hover:border-amber-400/60 disabled:opacity-50"
                      >
                        {busyAction === "drive-sync" ? "Syncing..." : "Sync Live Drive"}
                      </button>
                    </div>
                    <div className="flex gap-1.5 text-[11px]">
                      <button
                        type="button"
                        disabled={busyAction === "export" || busyAction === "import"}
                        onClick={handleExportBundle}
                        className="flex-1 inline-flex items-center justify-center gap-1 min-h-[44px] sm:min-h-[32px] rounded border border-white/10 bg-[#101214] text-slate-300 hover:text-white disabled:opacity-50"
                      >
                        <Download className="w-3 h-3" />
                        Export JSON
                      </button>
                      <button
                        type="button"
                        disabled={busyAction === "export" || busyAction === "import"}
                        onClick={() => bundleInputRef.current?.click()}
                        className="flex-1 inline-flex items-center justify-center gap-1 min-h-[44px] sm:min-h-[32px] rounded border border-white/10 bg-[#101214] text-slate-300 hover:text-white disabled:opacity-50"
                      >
                        <Upload className="w-3 h-3" />
                        Restore JSON
                      </button>
                      <input
                        ref={bundleInputRef}
                        type="file"
                        accept="application/json"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = "";
                          if (f) void handleImportBundle(f);
                        }}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {libraryTab === "history" && runtimeMode !== "local" ? (
        <ImportHistoryPanel isCloudRuntime={isCloudRuntime} />
      ) : (
        <>
          {/* Prominent above-the-fold empty state on fresh workspaces */}
          {emptyLibraryNoError && (
            <div className="rounded-lg border border-prism/25 bg-[#101214] p-6 text-center space-y-3">
              <div className="text-sm font-semibold text-[#f4f5f7]">No scrim replays yet</div>
              <p className="text-xs text-[#a0a6b2] max-w-md mx-auto">
                Upload CODM custom room <code className="font-mono text-slate-200">.bin</code> replays to unlock 2D playback, debriefs, and team stats.
              </p>
              <button
                type="button"
                onClick={() => setImportDrawerOpen(true)}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-md bg-prism hover:bg-prism-soft text-prism-ink text-xs font-semibold"
              >
                <Upload className="w-4 h-4" />
                Import Your First Replay
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4">
            <div className="lg:col-span-4 rounded-lg border border-white/10 bg-[#101214] p-2.5 sm:p-4">
              {initialLoading ? (
                <div className="grid grid-cols-3 gap-2">
                  <SkeletonBlock className="h-10 w-full" />
                  <SkeletonBlock className="h-10 w-full" />
                  <SkeletonBlock className="h-10 w-full" />
                </div>
              ) : loadError && replays.length === 0 ? (
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] text-[#a0a6b2]">Matches</div>
                    <div className="text-lg sm:text-2xl font-semibold font-mono tabular-nums text-[#949ca8]">—</div>
                  </div>
                  <div className="text-right font-mono text-xs text-[#949ca8]">
                    Stats unavailable offline
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2 sm:gap-3 items-center">
                  <div className="min-w-0">
                    <div className="text-[10.5px] sm:text-xs text-[#a0a6b2]">Matches</div>
                    <div className="text-lg sm:text-2xl font-bold font-mono tabular-nums text-slate-100 leading-tight">
                      {summaryStats.count}
                    </div>
                  </div>
                  <div className="min-w-0 sm:text-right">
                    <div className="text-[10.5px] sm:text-xs text-[#a0a6b2]">Win Rate</div>
                    <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-prism leading-tight">
                      {summaryStats.wins + summaryStats.losses > 0
                        ? `${summaryStats.winRate.toFixed(1)}%`
                        : "—"}
                    </div>
                  </div>
                  <div className="min-w-0 text-right">
                    <div className="text-[10.5px] sm:text-xs text-[#a0a6b2]">W – L – D</div>
                    <div className="text-sm sm:text-base font-bold font-mono tabular-nums text-slate-100 whitespace-nowrap leading-tight">
                      {summaryStats.wins}–{summaryStats.losses}–{summaryStats.draws}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="hidden md:block lg:col-span-8 rounded-lg border border-white/10 bg-[#101214] p-3.5 sm:p-4 space-y-3 min-w-0 overflow-hidden">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-200 shrink-0">
                  <FolderOpen className="w-4 h-4 text-prism shrink-0" />
                  Scrim Sessions
                </div>
                {canManageMatches && (
                  <form onSubmit={handleCreateScrim} className="grid grid-cols-2 sm:flex sm:items-center gap-2 text-xs w-full sm:w-auto">
                    <input
                      type="text"
                      aria-label="New scrim title"
                      placeholder="Scrim title"
                      value={newScrimName}
                      onChange={(e) => setNewScrimName(e.target.value)}
                      className="col-span-2 sm:col-span-1 sm:w-36 h-8 rounded-md border border-white/10 bg-[#08090a] px-2.5 text-xs text-slate-200"
                    />
                    <input
                      type="text"
                      aria-label="Scrim opponent"
                      placeholder="Opponent"
                      value={newScrimOpponent}
                      onChange={(e) => setNewScrimOpponent(e.target.value)}
                      className="sm:w-28 h-8 rounded-md border border-white/10 bg-[#08090a] px-2.5 text-xs text-slate-200"
                    />
                    <input
                      type="text"
                      placeholder="Tag"
                      aria-label="Scrim team tag"
                      value={newScrimTeamTag}
                      onChange={(e) => setNewScrimTeamTag(e.target.value)}
                      className="sm:w-20 h-8 rounded-md border border-white/10 bg-[#08090a] px-2.5 text-xs text-slate-200"
                    />
                    <button
                      type="submit"
                      disabled={busyAction === "scrim" || !newScrimName.trim()}
                      className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-md border border-white/12 bg-[#08090a] text-xs font-medium text-slate-200 hover:border-prism/60 disabled:opacity-40 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5 text-prism" />
                      Add
                    </button>
                  </form>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5 text-xs min-w-0">
                <button
                  type="button"
                  onClick={() => updateFilterImmediate({ scrimId: "" })}
                  className={`h-8 px-3 rounded-md border text-xs transition-colors ${
                    appliedFilters.scrimId === ""
                      ? "bg-white/10 border-white/25 text-white font-medium"
                      : "bg-[#08090a] border-white/10 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  All Scrims
                </button>
                {scrims.map((s) => {
                  const draws = (s as ScrimRecord & { draws?: number }).draws ?? 0;
                  const active = appliedFilters.scrimId === s.id;
                  const isDeleting = busyScrimId === s.id;
                  return (
                    <div
                      key={s.id}
                      className={`inline-flex items-stretch max-w-full min-w-0 rounded-md border overflow-hidden ${
                        active
                          ? "bg-prism/15 border-prism/50 text-prism-hi"
                          : "bg-[#08090a] border-white/10 text-slate-300"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          updateFilterImmediate({
                            scrimId: active ? "" : s.id,
                          })
                        }
                        className="min-w-0 min-h-[30px] px-2.5 py-1 text-left text-xs break-words"
                      >
                        <span className="break-words">{s.name}</span>
                        {s.teamTag ? <span className="text-[#949ca8]"> [{s.teamTag}]</span> : null}
                        {s.opponent ? <span className="text-[#a0a6b2]"> · vs {s.opponent}</span> : null}
                        <span className="ml-1.5 font-mono text-[10px] text-[#949ca8] whitespace-nowrap">
                          ({s.wins ?? 0}-{s.losses ?? 0}{draws > 0 ? `-${draws}` : ""})
                        </span>
                      </button>
                      {canManageMatches && (
                        <div className="flex items-stretch shrink-0 border-l border-white/10">
                          {authEnabled && activeTeam && cloudBackendReady && (
                            <button
                              type="button"
                              disabled={isDeleting || resultsLoading}
                              onClick={() => {
                                const scrimMatchIds = replays
                                  .filter((m) => m.scrimId === s.id)
                                  .map((m) => m.id);
                                if (scrimMatchIds.length === 0) {
                                  setBanner({
                                    kind: "err",
                                    text: `No matches assigned to "${s.name}" yet.`,
                                  });
                                  return;
                                }
                                void openResultsModalForMatchIds(scrimMatchIds);
                              }}
                              aria-label={`Post results for scrim ${s.name}`}
                              title="Post scrim scoreboard PNGs to Results Discord"
                              className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-ink-2 hover:text-prism hover:bg-white/[0.04] disabled:opacity-40"
                            >
                              <Send className="w-3 h-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => openEditScrim(s)}
                            aria-label={`Edit scrim ${s.name}`}
                            title="Edit scrim session"
                            className={`min-w-[28px] min-h-[28px] inline-flex items-center justify-center ${
                              authEnabled && activeTeam && cloudBackendReady ? "border-l border-white/10" : ""
                            } text-slate-400 hover:text-prism-soft hover:bg-white/[0.04] disabled:opacity-40`}
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => void handleDeleteScrim(s)}
                            aria-label={`Delete scrim ${s.name}`}
                            title="Delete scrim session"
                            className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center border-l border-white/10 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 disabled:opacity-40"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {(() => {
            const chips: ActiveFilterChip[] = [];
            if (appliedFilters.mode) {
              chips.push({
                key: "mode",
                label: appliedFilters.mode === "hardpoint" ? "HP" : appliedFilters.mode === "snd" ? "S&D" : "Control",
                onRemove: () => updateFilterImmediate({ mode: "" }),
              });
            }
            if (appliedFilters.teamTag) {
              const label = appliedFilters.teamTag.startsWith("roster:")
                ? rosters.find((r) => `roster:${r.id}` === appliedFilters.teamTag)?.name ?? appliedFilters.teamTag
                : appliedFilters.teamTag;
              chips.push({ key: "team", label, onRemove: () => updateFilterImmediate({ teamTag: "" }) });
            }
            if (appliedFilters.scrimId) {
              const sName = scrims.find((s) => s.id === appliedFilters.scrimId)?.name ?? "Scrim";
              chips.push({ key: "scrim", label: sName, onRemove: () => updateFilterImmediate({ scrimId: "" }) });
            }
            if (tableSearch.trim()) {
              chips.push({ key: "search", label: `"${tableSearch.trim()}"`, onRemove: () => setTableSearch("") });
            }
            if (flaggedView !== "clean") {
              chips.push({
                key: "flagged",
                label: flaggedView === "only" ? "Flagged Only" : "Incl. Flagged",
                onRemove: () => setFlaggedView("clean"),
              });
            }
            const clearEverything = () => {
              clearAllFilters();
              setTableSearch("");
              setFlaggedView("clean");
            };
            return (
              <>
                <ActiveFilterChips
                  chips={chips}
                  onClearAll={chips.length > 0 ? clearEverything : undefined}
                />
                <FloatingFilterButton
                  onClick={() => setMobileFiltersOpen(true)}
                  activeCount={chips.length}
                  label="Filters"
                />
                <MobileFilterSheet
                  open={mobileFiltersOpen}
                  onClose={() => setMobileFiltersOpen(false)}
                  title="Matches & Filters"
                  mode="instant"
                  onReset={clearEverything}
                  resetLabel="Reset"
                  canReset={chips.length > 0}
                >
                  <div className="space-y-3 text-xs">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[#949ca8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={tableSearch}
                        onChange={(e) => setTableSearch(e.target.value)}
                        placeholder="Search map, player, scrim..."
                        aria-label="Search matches"
                        className="w-full min-h-[38px] h-[38px] pl-8 pr-3 rounded-md border border-white/10 bg-[#08090a] text-sm text-[#f4f5f7] placeholder-[#6c7382] focus:outline-none focus:border-prism/60"
                      />
                    </div>

                    <div>
                      <span className="h-5 flex items-center text-[11px] font-medium text-slate-400">Mode</span>
                      <div className="grid grid-cols-4 gap-1 rounded-md border border-white/10 bg-[#08090a] p-1">
                        {(
                          [
                            ["", "All"],
                            ["hardpoint", "HP"],
                            ["snd", "S&D"],
                            ["control", "Control"],
                          ] as const
                        ).map(([m, label]) => (
                          <button
                            key={label}
                            type="button"
                            onClick={() => updateFilterImmediate({ mode: m })}
                            className={`h-[34px] rounded text-xs font-medium transition-colors ${
                              appliedFilters.mode === m
                                ? "bg-prism/20 border border-prism/40 text-prism-hi"
                                : "text-slate-400 hover:text-slate-200 border border-transparent"
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="h-5 flex items-center text-[11px] font-medium text-slate-400">Team</label>
                        <PrismSelect
                          aria-label="Filter matches by team"
                          value={appliedFilters.teamTag}
                          onChange={(e) => updateFilterImmediate({ teamTag: e.target.value })}
                          className="w-full min-h-[38px] h-[38px] rounded-md border border-white/10 bg-[#08090a] px-2.5 text-sm text-slate-200"
                        >
                          <option value="">All Teams</option>
                          {(rosters ?? []).length > 0 && (
                            <optgroup label="Combined Rosters">
                              {rosters.map((r) => (
                                <option key={r.id} value={`roster:${r.id}`}>
                                  {r.name} ({r.memberIds.length})
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {(teams ?? []).length > 0 && (
                            <optgroup label="Tags">
                              {teams.map((t) => (
                                <option key={t} value={t}>
                                  {t}
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </PrismSelect>
                      </div>
                      <div className="flex flex-col justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setMobileFiltersOpen(false);
                            setRosterModalOpen(true);
                          }}
                          className="w-full h-[38px] px-3 rounded-md border border-prism/35 bg-prism/10 text-prism-hi text-xs font-medium whitespace-nowrap inline-flex items-center justify-center"
                        >
                          {perspective.playerId || rosters.length > 0 ? "Team / IGN" : "+ Set My IGN"}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-1 border-t border-white/[0.08]">
                      <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                        <span>Scrim Sessions</span>
                        {(flaggedCount > 0 || flaggedView !== "clean") && (
                          <button
                            type="button"
                            onClick={() =>
                              setFlaggedView((prev) =>
                                prev === "clean" ? "only" : prev === "only" ? "include" : "clean",
                              )
                            }
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium ${
                              flaggedView !== "clean"
                                ? "border-amber-500/40 bg-amber-500/15 text-amber-200"
                                : "border-white/10 bg-[#08090a] text-slate-300"
                            }`}
                          >
                            <Flag className="w-3 h-3" />
                            {flaggedView === "clean" ? `Flagged (${flaggedCount})` : flaggedView === "only" ? `Only (${flaggedCount})` : `All (${flaggedCount})`}
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => updateFilterImmediate({ scrimId: "" })}
                          className={`h-[34px] px-2.5 rounded-md border text-xs ${
                            appliedFilters.scrimId === ""
                              ? "bg-white/10 border-white/25 text-white font-medium"
                              : "bg-[#08090a] border-white/10 text-slate-400"
                          }`}
                        >
                          All Scrims
                        </button>
                        {scrims.map((s) => {
                          const active = appliedFilters.scrimId === s.id;
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => updateFilterImmediate({ scrimId: active ? "" : s.id })}
                              className={`h-[34px] px-2.5 rounded-md border text-xs ${
                                active
                                  ? "bg-prism/15 border-prism/50 text-prism-hi font-medium"
                                  : "bg-[#08090a] border-white/10 text-slate-300"
                              }`}
                            >
                              {s.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {canManageMatches && (
                      <form onSubmit={handleCreateScrim} className="grid grid-cols-2 gap-2 pt-2 border-t border-white/[0.08]">
                        <input
                          type="text"
                          aria-label="New scrim title"
                          placeholder="New scrim title"
                          value={newScrimName}
                          onChange={(e) => setNewScrimName(e.target.value)}
                          className="col-span-2 h-[38px] rounded-md border border-white/10 bg-[#08090a] px-2.5 text-sm text-slate-200"
                        />
                        <input
                          type="text"
                          aria-label="Scrim opponent"
                          placeholder="Opponent"
                          value={newScrimOpponent}
                          onChange={(e) => setNewScrimOpponent(e.target.value)}
                          className="h-[38px] rounded-md border border-white/10 bg-[#08090a] px-2.5 text-sm text-slate-200"
                        />
                        <button
                          type="submit"
                          disabled={busyAction === "scrim" || !newScrimName.trim()}
                          className="h-[38px] inline-flex items-center justify-center gap-1 rounded-md border border-prism/35 bg-prism/10 text-xs font-medium text-prism-hi disabled:opacity-40"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add Scrim
                        </button>
                      </form>
                    )}

                    {canManageMatches && flaggedView !== "clean" && flaggedVisibleReplays.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setMobileFiltersOpen(false);
                          setBulkDeleteOpen(true);
                        }}
                        className="w-full h-[38px] inline-flex items-center justify-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-500/15 text-rose-200 text-xs font-medium"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete Flagged ({flaggedVisibleReplays.length})
                      </button>
                    )}
                  </div>
                </MobileFilterSheet>
              </>
            );
          })()}

          <div className="rounded-lg border border-white/10 bg-[#101214] overflow-hidden">
            <div className="hidden md:flex flex-wrap items-center justify-between gap-2.5 border-b border-white/10 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="flex items-center gap-1.5">
                  <PrismSelect
                    aria-label="Filter matches by team"
                    value={appliedFilters.teamTag}
                    onChange={(e) => updateFilterImmediate({ teamTag: e.target.value })}
                    className="h-8 rounded-md border border-white/10 bg-[#08090a] px-2.5 text-xs text-slate-200"
                  >
                    <option value="">All Teams</option>
                    {(rosters ?? []).length > 0 && (
                      <optgroup label="Combined Rosters">
                        {rosters.map((r) => (
                          <option key={r.id} value={`roster:${r.id}`}>
                            {r.name} ({r.memberIds.length})
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {(teams ?? []).length > 0 && (
                      <optgroup label="Tags">
                        {teams.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </PrismSelect>
                  <button
                    type="button"
                    onClick={() => setRosterModalOpen(true)}
                    className="h-8 px-3 rounded-md border border-prism/35 bg-prism/10 text-prism-hi hover:bg-prism/20 text-[11px] font-medium whitespace-nowrap inline-flex items-center justify-center"
                    title="Set your IGN and combine teammates/subs into a roster"
                  >
                    {perspective.playerId || rosters.length > 0 ? "Team / IGN" : "+ Set My IGN"}
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  {(
                    [
                      ["", "All"],
                      ["hardpoint", "HP"],
                      ["snd", "S&D"],
                      ["control", "Control"],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={label}
                      type="button"
                      aria-label={m === "" ? "All Modes" : m === "hardpoint" ? "Hardpoint" : label}
                      onClick={() => updateFilterImmediate({ mode: m })}
                      className={`h-8 px-2.5 rounded border text-xs font-medium whitespace-nowrap transition-colors ${
                        appliedFilters.mode === m
                          ? "bg-white/10 border-white/25 text-white"
                          : "text-slate-400 hover:text-slate-200 bg-[#08090a] border-white/10"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="relative w-52">
                  <Search className="w-3.5 h-3.5 text-[#949ca8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={tableSearch}
                    onChange={(e) => setTableSearch(e.target.value)}
                    placeholder="Search map, player, scrim..."
                    aria-label="Search matches"
                    className="w-full h-8 pl-8 pr-3 rounded-md border border-white/10 bg-[#08090a] text-xs text-[#f4f5f7] placeholder-[#6c7382] focus:outline-none focus:border-prism/60"
                  />
                </div>
                {(flaggedCount > 0 || flaggedView !== "clean") && (
                  <button
                    type="button"
                    onClick={() =>
                      setFlaggedView((prev) =>
                        prev === "clean" ? "only" : prev === "only" ? "include" : "clean",
                      )
                    }
                    className={`shrink-0 h-8 inline-flex items-center gap-1.5 px-3 rounded-md border text-xs font-medium whitespace-nowrap transition-colors ${
                      flaggedView !== "clean"
                        ? "border-amber-500/40 bg-amber-500/15 text-amber-200"
                        : "border-white/10 bg-[#08090a] text-slate-300 hover:text-amber-200"
                    }`}
                    title="Cycle between Clean Scrims Only, Flagged Only, and All Including Flagged"
                  >
                    <Flag className="w-3.5 h-3.5" />
                    {flaggedView === "clean"
                      ? `Show Flagged (${flaggedCount})`
                      : flaggedView === "only"
                        ? `Flagged Only (${flaggedCount})`
                        : `All incl. Flagged (${flaggedCount})`}
                  </button>
                )}

                <span className="text-[11px] text-[#949ca8] px-1 whitespace-nowrap">
                  Custom rooms only
                </span>
                {authEnabled && activeTeam && cloudBackendReady && canManageMatches && visibleReplays.length > 0 && (
                  <button
                    type="button"
                    data-testid="library-post-results-btn"
                    disabled={resultsLoading}
                    onClick={() =>
                      void openResultsModalForMatchIds(visibleReplays.slice(0, 40).map((m) => m.id))
                    }
                    className="h-8 inline-flex items-center gap-1.5 px-3 rounded-md border border-white/[0.12] bg-canvas text-bone hover:bg-raised hover:border-prism/40 text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-40"
                    title="Auto-group visible matches by opponent series and post HD scoreboard PNGs to your Scrim Results Discord channel"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-prism" />
                    Post Results
                  </button>
                )}
                {canManageMatches && flaggedView !== "clean" && flaggedVisibleReplays.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setBulkDeleteOpen(true)}
                    className="h-8 inline-flex items-center gap-1.5 px-3 rounded-md border border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25 text-xs font-medium transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete Flagged ({flaggedVisibleReplays.length})
                  </button>
                )}
                {!initialLoading && isRefreshing && <UpdatingBadge />}
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="h-8 px-3 rounded-md border border-white/10 bg-[#08090a] text-xs text-slate-300 hover:text-white"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            </div>

            {/* Tier 2.5: Auto-Detected Multi-POV Merge Banner */}
            {povMergeGroups.length > 0 && (
              <div
                data-testid="library-pov-merge-banner"
                className="px-3.5 py-2.5 bg-emerald-500/10 border-b border-emerald-400/25 space-y-2"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-200">
                  <Layers className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    {povMergeGroups.length} Multi-POV Match{povMergeGroups.length === 1 ? "" : "es"} Ready to Merge into Full-Vision (Zero Fog-of-War)
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {povMergeGroups.map((g) => {
                    const first = g.items[0];
                    const busy = mergingPovGroupId === g.groupId;
                    return (
                      <div
                        key={g.groupId}
                        className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-[6px] bg-canvas border border-prism/30 text-xs"
                      >
                        <div className="text-slate-200">
                          <span className="font-semibold text-white">{first.mapName}</span>{" "}
                          <span className="text-slate-400">
                            · {formatModeLabel(first.replay.mode)} · {g.uniquePovCount} POVs detected
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={Boolean(mergingPovGroupId)}
                          onClick={() => void handleMergePovGroup(g)}
                          className="px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-[11px] transition-colors whitespace-nowrap"
                        >
                          {busy ? "Merging…" : "Merge Full-Vision"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Mobile & Tablet card list (< 1024px) — eliminates clipped Actions column at 768x1024 */}
            <div className={`lg:hidden ${!initialLoading && isRefreshing ? "opacity-60" : ""}`}>
              <div className="px-3.5 py-2.5 grid grid-cols-[1fr_auto] items-center gap-2 bg-[#08090a]/70 border-b border-white/[0.06] text-xs">
                <PrismSelect
                  aria-label="Sort matches on mobile"
                  sheetTitle="Sort matches"
                  value={tableSort.key}
                  onChange={(e) =>
                    setTableSort((prev) => ({
                      key: e.target.value as typeof prev.key,
                      dir: prev.dir,
                    }))
                  }
                  className="w-full min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded-md border border-white/10 bg-[#101214] px-3 text-sm sm:text-xs text-[#f4f5f7]"
                >
                  <option value="date">Sort: Date</option>
                  <option value="map">Sort: Map</option>
                  <option value="mode">Sort: Mode</option>
                  <option value="result">Sort: Result</option>
                  <option value="duration">Sort: Duration</option>
                </PrismSelect>
                <button
                  type="button"
                  onClick={() =>
                    setTableSort((prev) => ({ ...prev, dir: prev.dir === "desc" ? "asc" : "desc" }))
                  }
                  className="inline-flex items-center justify-center gap-1.5 min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-3.5 rounded-md border border-white/10 bg-[#101214] text-sm sm:text-xs font-medium text-[#d4d8df]"
                >
                  {tableSort.dir === "desc" ? <ArrowDown className="w-3.5 h-3.5" /> : <ArrowUp className="w-3.5 h-3.5" />}
                  {tableSort.dir === "desc" ? "Desc" : "Asc"}
                </button>
              </div>
              {initialLoading ? (
                <div className="p-3.5 grid grid-cols-1 md:grid-cols-2 gap-3">
                  <SkeletonBlock className="h-28 w-full" />
                  <SkeletonBlock className="h-28 w-full" />
                  <SkeletonBlock className="h-28 w-full" />
                </div>
              ) : visibleReplays.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-[#a0a6b2]">
                  {tableSearch.trim()
                    ? `No matches match “${tableSearch.trim()}”.`
                    : hasActiveFilters
                      ? "No matches found for the current filters."
                      : loadError
                        ? "Could not load matches while offline."
                        : "No replays yet. Tap Import Replays above to upload .bin files."}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-3 md:p-3 divide-white/[0.06]">
                  {visibleReplays.map((r) => {
                    const { usScore, oppScore } = resolveFocusScores(r);
                    const won = usScore > oppScore;
                    const lost = oppScore > usScore;
                    const resolvedMapName = resolveDisplayMapName(r);
                    const scrimName = scrims.find((s) => s.id === r.scrimId)?.name ?? null;
                    const playedLabel = r.recordedAt
                      ? new Date(r.recordedAt).toLocaleString(undefined, {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "Match";
                    const rowBusy = busyMatchId === r.id;
                    return (
                      <div
                        key={r.id}
                        className="p-3.5 space-y-2.5 min-w-0 md:rounded-lg md:border md:border-white/[0.08] md:bg-[#0c0e11]"
                      >
                        <div className="flex items-start justify-between gap-2 min-w-0">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-medium text-sm text-[#f4f5f7] break-words">{resolvedMapName}</span>
                              <span className="px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/10 font-mono text-[10px] text-[#a0a6b2]">
                                {r.region}
                              </span>
                              {(r.qualityFlags ?? []).map((f) => (
                                <span
                                  key={f}
                                  className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 font-mono text-[9px] text-amber-200"
                                >
                                  {FLAG_BADGE_LABELS[f] ?? f}
                                </span>
                              ))}
                              {r.flagOverride === "keep" && (
                                <span className="px-1.5 py-0.5 rounded bg-prism/15 border border-prism/35 font-mono text-[9px] text-prism-hi">
                                  KEPT
                                </span>
                              )}
                              {postedResultsIds.has(r.id) && (
                                <span
                                  data-testid={`match-posted-badge-${r.id}`}
                                  className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 font-mono text-[9px] text-emerald-300"
                                  title="Scoreboard posted to Results Discord"
                                >
                                  POSTED
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#a0a6b2] mt-0.5 font-mono tabular-nums break-words">
                              {formatModeLabel(r.mode)} · {formatDurationCompact(r.durationMs)} · {playedLabel}
                            </div>
                            <div className="text-[11px] text-[#949ca8] mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                              <span className="break-words">
                                {r.killsCount} kills{scrimName ? ` · Scrim: ${scrimName}` : ""}
                              </span>
                              {r.uploadedByName && (
                                <span className="px-1.5 py-0 rounded bg-white/[0.04] border border-white/[0.08] text-[10px] text-[#a0a6b2]">
                                  by {r.uploadedByName}
                                </span>
                              )}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 whitespace-nowrap inline-flex items-center px-2 py-0.5 rounded font-mono text-[11px] font-semibold tabular-nums ${
                              won
                                ? "bg-prism/15 text-prism-soft"
                                : lost
                                  ? "bg-rose-500/15 text-rose-300"
                                  : "bg-white/10 text-slate-300"
                            }`}
                          >
                            {won ? "WIN" : lost ? "LOSS" : "DRAW"} {usScore}–{oppScore}
                          </span>
                        </div>

                        {canManageMatches && scrims.length > 0 && (
                          <div className="min-w-0">
                            <PrismSelect
                              aria-label={`Assign scrim for ${resolvedMapName}`}
                              value={r.scrimId ?? ""}
                              disabled={rowBusy}
                              onChange={(e) => void handleInlineScrimAssign(r, e.target.value)}
                              className="w-full min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded-md border border-white/10 bg-[#08090a] px-3 text-sm sm:text-xs text-slate-200 disabled:opacity-50"
                            >
                              <option value="">No scrim assigned</option>
                              {scrims.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </PrismSelect>
                          </div>
                        )}

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenReplay(r.id)}
                            className="flex-1 min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 inline-flex items-center justify-center gap-1.5 rounded-md bg-prism hover:bg-prism-soft text-slate-950 font-semibold text-sm sm:text-xs"
                          >
                            <Play className="w-3.5 h-3.5" />
                            Watch
                          </button>
                          {canManageMatches && r.isFlagged && (
                            <button
                              type="button"
                              disabled={busyFlagId === r.id}
                              onClick={() => void handleQuickFlagOverride(r, "keep")}
                              className="min-h-[44px] sm:min-h-[36px] px-3 rounded border border-prism/40 bg-prism/15 text-prism-hi text-xs inline-flex items-center gap-1 disabled:opacity-50"
                              title="Keep as valid scrim"
                              aria-label={`Keep ${resolvedMapName} as scrim`}
                            >
                              <Check className="w-3.5 h-3.5" />
                              Keep
                            </button>
                          )}
                          {onOpenAnalysis && (
                            <button
                              type="button"
                              onClick={() => onOpenAnalysis(r.id)}
                              className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center rounded border border-white/10 bg-[#08090a] text-slate-200 text-xs"
                              aria-label={`Analyze ${resolvedMapName}`}
                            >
                              <BarChart2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {authEnabled && activeTeam && cloudBackendReady && canManageMatches && (
                            <button
                              type="button"
                              disabled={rowBusy || resultsLoading}
                              onClick={() => void openResultsModalForMatchIds([r.id])}
                              className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center rounded border border-white/10 bg-canvas text-ink-2 hover:text-prism hover:border-prism/40 disabled:opacity-50 transition-colors"
                              aria-label={`Post scoreboard for ${resolvedMapName}`}
                              title="Post HD scoreboard card to Results Discord"
                            >
                              <ImageIcon className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canManageMatches && (
                            <>
                              <button
                                type="button"
                                disabled={rowBusy}
                                onClick={() => openEditMatch(r)}
                                className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center rounded border border-white/10 bg-[#08090a] text-slate-300 disabled:opacity-50"
                                aria-label={`Edit match ${resolvedMapName}`}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={rowBusy}
                                onClick={() => void handleDeleteReplayConfirm(r)}
                                className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center rounded border border-white/10 bg-[#08090a] text-slate-400 hover:text-rose-400 disabled:opacity-50"
                                aria-label={`Delete replay ${r.filename}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Desktop table (>= 1024px) */}
            <div className={`hidden lg:block overflow-x-auto transition-opacity ${!initialLoading && isRefreshing ? "opacity-60" : ""}`}>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 bg-[#08090a] text-slate-400">
                  <tr>
                    <SortableHeader
                      label="Map & Replay"
                      sortKey="map"
                      sort={tableSort}
                      onSort={(k) => setTableSort((prev) => toggleSort(prev, k, "asc"))}
                      align="left"
                      className="px-4"
                    />
                    <SortableHeader
                      label="Date"
                      sortKey="date"
                      sort={tableSort}
                      onSort={(k) => setTableSort((prev) => toggleSort(prev, k, "desc"))}
                      align="left"
                    />
                    <SortableHeader
                      label="Mode"
                      sortKey="mode"
                      sort={tableSort}
                      onSort={(k) => setTableSort((prev) => toggleSort(prev, k, "asc"))}
                      align="left"
                    />
                    <SortableHeader
                      label="Result"
                      sortKey="result"
                      sort={tableSort}
                      onSort={(k) => setTableSort((prev) => toggleSort(prev, k, "desc"))}
                      align="left"
                    />
                    <SortableHeader
                      label="Duration"
                      sortKey="duration"
                      sort={tableSort}
                      onSort={(k) => setTableSort((prev) => toggleSort(prev, k, "asc"))}
                      align="left"
                    />
                    <th className="px-3 py-2.5 font-medium text-[#a0a6b2]">Scrim</th>
                    <th className="px-4 py-2.5 text-right font-medium text-[#a0a6b2]">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {initialLoading ? (
                    <TableSkeletonRows rows={6} cols={7} />
                  ) : visibleReplays.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-[#a0a6b2]">
                        {tableSearch.trim()
                          ? `No matches match “${tableSearch.trim()}”.`
                          : hasActiveFilters
                            ? "No matches found for the current filters."
                            : loadError
                              ? "Could not load matches while offline."
                              : (
                                <>
                                  No replays loaded yet. Click <span className="text-slate-200 font-medium">Import Replays</span> to choose <code className="font-mono">.bin</code> files (or drag them onto this page).
                                </>
                              )}
                      </td>
                    </tr>
                  ) : (
                    visibleReplays.map((r) => {
                      const { usScore, oppScore } = resolveFocusScores(r);
                      const won = usScore > oppScore;
                      const lost = oppScore > usScore;
                      const resolvedMapName = resolveDisplayMapName(r);
                      const playedLabel = r.recordedAt
                        ? new Date(r.recordedAt).toLocaleString(undefined, {
                            month: "short",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "Match";
                      const rowBusy = busyMatchId === r.id;
                      return (
                        <tr key={r.id} className="hover:bg-white/[0.02] transition-colors">
                          <td className="px-4 py-3" title={r.filename}>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium text-slate-100">{resolvedMapName}</span>
                              <span className="px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/10 font-mono text-[10px] text-[#a0a6b2]">
                                {r.region}
                              </span>
                              {(r.qualityFlags ?? []).map((f) => (
                                <span
                                  key={f}
                                  className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 font-mono text-[9px] text-amber-200"
                                >
                                  {FLAG_BADGE_LABELS[f] ?? f}
                                </span>
                              ))}
                              {r.flagOverride === "keep" && (
                                <span className="px-1.5 py-0.5 rounded bg-prism/15 border border-prism/35 font-mono text-[9px] text-prism-hi">
                                  KEPT
                                </span>
                              )}
                              {postedResultsIds.has(r.id) && (
                                <span
                                  className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 font-mono text-[9px] text-emerald-300"
                                  title="Scoreboard posted to Results Discord"
                                >
                                  POSTED
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#a0a6b2] flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5">
                              <span className="truncate max-w-[200px]">
                                Custom Room · {r.killsCount} kills
                              </span>
                              {r.uploadedByName && (
                                <span className="px-1.5 py-0 rounded bg-white/[0.04] border border-white/[0.08] text-[10px] text-[#a0a6b2]">
                                  by {r.uploadedByName}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-3 font-mono tabular-nums text-[11px] text-[#a0a6b2] whitespace-nowrap">
                            {playedLabel}
                          </td>
                          <td className="px-3 py-3 text-slate-300 whitespace-nowrap">{formatModeLabel(r.mode)}</td>
                          <td className="px-3 py-3 font-mono tabular-nums whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${
                                won
                                  ? "bg-prism/15 text-prism-soft"
                                  : lost
                                    ? "bg-rose-500/15 text-rose-300"
                                    : "bg-white/10 text-slate-300"
                              }`}
                            >
                              {won ? "WIN" : lost ? "LOSS" : "DRAW"} {usScore}–{oppScore}
                            </span>
                          </td>
                          <td className="px-3 py-3 font-mono tabular-nums text-[#a0a6b2] whitespace-nowrap">
                            {formatDurationCompact(r.durationMs)}
                          </td>
                          <td className="px-3 py-3">
                            {canManageMatches ? (
                              <PrismSelect
                                aria-label={`Assign scrim for ${r.filename}`}
                                value={r.scrimId ?? ""}
                                disabled={scrims.length === 0 || rowBusy}
                                title={
                                  scrims.length === 0
                                    ? "Create a scrim session above to group matches"
                                    : "Assign match to a scrim session"
                                }
                                onChange={(e) => void handleInlineScrimAssign(r, e.target.value)}
                                className="max-w-[180px] rounded border border-white/10 bg-[#08090a] px-2 py-1 text-xs text-slate-300 disabled:opacity-50"
                              >
                                <option value="">{scrims.length === 0 ? "No scrims yet" : "No scrim"}</option>
                                {scrims.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.name}
                                  </option>
                                ))}
                              </PrismSelect>
                            ) : (
                              <span className="text-xs text-[#949ca8]">
                                {scrims.find((s) => s.id === r.scrimId)?.name ?? "—"}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onOpenReplay(r.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-prism hover:bg-prism-soft text-slate-950 font-semibold text-xs"
                              >
                                <Play className="w-3 h-3" />
                                Watch
                              </button>
                              {onOpenAnalysis && (
                                <button
                                  type="button"
                                  onClick={() => onOpenAnalysis(r.id)}
                                  aria-label={`Analyze ${resolvedMapName}`}
                                  className="inline-flex items-center gap-1 px-2 py-1.5 rounded border border-white/10 bg-[#08090a] text-slate-300 hover:text-white text-xs"
                                  title="Match Analysis & Debrief"
                                >
                                  <BarChart2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {authEnabled && activeTeam && cloudBackendReady && canManageMatches && (
                                <button
                                  type="button"
                                  disabled={rowBusy || resultsLoading}
                                  onClick={() => void openResultsModalForMatchIds([r.id])}
                                  aria-label={`Post scoreboard for ${r.filename}`}
                                  title="Post HD scoreboard card to Results Discord"
                                  className="p-1.5 rounded border border-white/10 bg-canvas text-ink-2 hover:text-prism hover:border-prism/40 disabled:opacity-50 transition-colors"
                                >
                                  <ImageIcon className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {canManageMatches && (
                                <>
                                  {r.isFlagged && (
                                    <button
                                      type="button"
                                      disabled={busyFlagId === r.id}
                                      onClick={() => void handleQuickFlagOverride(r, "keep")}
                                      aria-label={`Keep ${r.filename} as scrim`}
                                      title="Keep as valid scrim"
                                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded border border-prism/40 bg-prism/15 text-prism-hi hover:bg-prism/25 text-[11px] font-medium disabled:opacity-50"
                                    >
                                      <Check className="w-3 h-3" />
                                      Keep
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={rowBusy}
                                    onClick={() => openEditMatch(r)}
                                    aria-label={`Edit match ${r.filename}`}
                                    title="Edit match metadata"
                                    className="p-1.5 rounded border border-white/10 bg-[#08090a] text-slate-400 hover:text-prism-soft disabled:opacity-50"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={rowBusy}
                                    onClick={() => void handleDeleteReplayConfirm(r)}
                                    aria-label={`Delete replay ${r.filename}`}
                                    title="Delete match"
                                    className="p-1.5 rounded border border-white/10 bg-[#08090a] text-slate-400 hover:text-rose-400 disabled:opacity-50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {editingScrim && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="prism-edit-scrim-title"
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingEdit) {
              setEditingScrim(null);
              setModalError(null);
            }
          }}
        >
          <form
            onSubmit={handleSaveScrimEdit}
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain rounded-t-[14px] md:rounded-xl border-t border-x md:border border-white/10 bg-[#101214] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] md:pb-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="prism-edit-scrim-title" className="text-sm font-semibold text-[#f4f5f7]">
                Edit scrim session
              </h2>
              <button
                type="button"
                disabled={savingEdit}
                aria-label="Close edit scrim dialog"
                onClick={() => {
                  setEditingScrim(null);
                  setModalError(null);
                }}
                className="min-w-[44px] min-h-[44px] -mr-2 -my-2 inline-flex items-center justify-center text-[#949ca8] hover:text-[#f4f5f7] disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5 text-xs">
              <label className="block space-y-1">
                <span className="text-[#a0a6b2]">Scrim title</span>
                <input
                  type="text"
                  required
                  value={scrimDraft.name}
                  onChange={(e) => setScrimDraft((d) => ({ ...d, name: e.target.value }))}
                  className="w-full min-h-[44px] sm:min-h-[36px] rounded border border-white/10 bg-[#08090a] px-2.5 text-[#f4f5f7]"
                />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-[#a0a6b2]">Opponent</span>
                  <input
                    type="text"
                    value={scrimDraft.opponent}
                    onChange={(e) => setScrimDraft((d) => ({ ...d, opponent: e.target.value }))}
                    className="w-full min-h-[44px] sm:min-h-[36px] rounded border border-white/10 bg-[#08090a] px-2.5 text-[#f4f5f7]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[#a0a6b2]">Team tag</span>
                  <input
                    type="text"
                    value={scrimDraft.teamTag}
                    onChange={(e) => setScrimDraft((d) => ({ ...d, teamTag: e.target.value }))}
                    className="w-full min-h-[44px] sm:min-h-[36px] rounded border border-white/10 bg-[#08090a] px-2.5 text-[#f4f5f7]"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-[#a0a6b2]">Notes</span>
                <textarea
                  rows={3}
                  maxLength={4000}
                  value={scrimDraft.notes}
                  onChange={(e) => setScrimDraft((d) => ({ ...d, notes: e.target.value }))}
                  className="w-full rounded border border-white/10 bg-[#08090a] px-2.5 py-2 text-[#f4f5f7]"
                />
              </label>
            </div>
            {modalError && (
              <div role="alert" className="rounded border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {modalError}
              </div>
            )}
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => {
                  setEditingScrim(null);
                  setModalError(null);
                }}
                className="min-h-[44px] sm:min-h-[34px] px-3 rounded border border-white/10 text-[#a0a6b2] hover:text-[#f4f5f7] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit || !scrimDraft.name.trim()}
                className="min-h-[44px] sm:min-h-[34px] px-4 rounded bg-[#f4f5f7] text-[#08090a] font-semibold disabled:opacity-50"
              >
                {savingEdit ? "Saving..." : "Save changes"}
              </button>
            </div>
          </form>
        </div>
      )}

      {editingMatch && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="prism-edit-match-title"
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingEdit) {
              setEditingMatch(null);
              setModalError(null);
            }
          }}
        >
          <form
            onSubmit={handleSaveMatchEdit}
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain rounded-t-[14px] md:rounded-xl border-t border-x md:border border-white/10 bg-[#101214] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] md:pb-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="prism-edit-match-title" className="text-sm font-semibold text-[#f4f5f7]">
                Edit match metadata
              </h2>
              <button
                type="button"
                disabled={savingEdit}
                aria-label="Close edit match dialog"
                onClick={() => {
                  setEditingMatch(null);
                  setModalError(null);
                }}
                className="min-w-[44px] min-h-[44px] -mr-2 -my-2 inline-flex items-center justify-center text-[#949ca8] hover:text-[#f4f5f7] disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5 text-xs">
              <label className="block space-y-1">
                <span className="text-[#a0a6b2]">Scrim session</span>
                <PrismSelect
                  value={matchDraft.scrimId}
                  onChange={(e) => setMatchDraft((d) => ({ ...d, scrimId: e.target.value }))}
                  className="w-full min-h-[44px] sm:min-h-[36px] rounded border border-white/10 bg-[#08090a] px-2.5 text-[#f4f5f7]"
                >
                  <option value="">No scrim</option>
                  {scrims.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </PrismSelect>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-[#a0a6b2]">Map display label</span>
                  <input
                    type="text"
                    value={matchDraft.mapName}
                    onChange={(e) => setMatchDraft((d) => ({ ...d, mapName: e.target.value }))}
                    className="w-full min-h-[44px] sm:min-h-[36px] rounded border border-white/10 bg-[#08090a] px-2.5 text-[#f4f5f7]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[#a0a6b2]">Team tag</span>
                  <input
                    type="text"
                    value={matchDraft.teamTag}
                    onChange={(e) => setMatchDraft((d) => ({ ...d, teamTag: e.target.value }))}
                    className="w-full min-h-[44px] sm:min-h-[36px] rounded border border-white/10 bg-[#08090a] px-2.5 text-[#f4f5f7]"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-[#a0a6b2]">Quality status override</span>
                <PrismSelect
                  aria-label="Quality status override"
                  value={matchDraft.flagOverride}
                  onChange={(e) =>
                    setMatchDraft((d) => ({
                      ...d,
                      flagOverride: e.target.value as "" | ReplayFlagOverride,
                    }))
                  }
                  className="w-full min-h-[44px] sm:min-h-[36px] rounded border border-white/10 bg-[#08090a] px-2.5 text-[#f4f5f7]"
                >
                  <option value="">
                    Auto {(editingMatch.qualityFlags ?? []).length > 0 ? `(flagged: ${(editingMatch.qualityFlags ?? []).map(formatQualityReasonLabel).join(", ")})` : "(clean scrim)"}
                  </option>
                  <option value="keep">Keep as valid scrim (always show in Matches &amp; Stats)</option>
                  <option value="flagged">Flag as non-scrim (hide from default Matches &amp; Stats)</option>
                </PrismSelect>
              </label>
              <label className="block space-y-1">
                <span className="text-[#a0a6b2]">Match notes</span>
                <textarea
                  rows={3}
                  maxLength={4000}
                  value={matchDraft.notes}
                  onChange={(e) => setMatchDraft((d) => ({ ...d, notes: e.target.value }))}
                  className="w-full rounded border border-white/10 bg-[#08090a] px-2.5 py-2 text-[#f4f5f7]"
                />
              </label>
              <p className="text-[11px] text-[#949ca8]">
                Scores, kills, and parsed replay stats stay read-only to preserve stat integrity.
              </p>
            </div>
            {modalError && (
              <div role="alert" className="rounded border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {modalError}
              </div>
            )}
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => {
                  setEditingMatch(null);
                  setModalError(null);
                }}
                className="min-h-[44px] sm:min-h-[34px] px-3 rounded border border-white/10 text-[#a0a6b2] hover:text-[#f4f5f7] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="min-h-[44px] sm:min-h-[34px] px-4 rounded bg-[#f4f5f7] text-[#08090a] font-semibold disabled:opacity-50"
              >
                {savingEdit ? "Saving..." : "Save changes"}
              </button>
            </div>
          </form>
        </div>
      )}

      {bulkDeleteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="prism-bulk-delete-title"
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !bulkDeleting) setBulkDeleteOpen(false);
          }}
        >
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain rounded-t-[14px] md:rounded-xl border-t border-x md:border border-rose-500/30 bg-[#101214] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] md:pb-5 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between gap-2">
              <h2 id="prism-bulk-delete-title" className="text-sm font-semibold text-[#f4f5f7]">
                Delete {flaggedVisibleReplays.length} flagged replay(s)?
              </h2>
              <button
                type="button"
                disabled={bulkDeleting}
                aria-label="Close bulk delete dialog"
                onClick={() => setBulkDeleteOpen(false)}
                className="min-w-[44px] min-h-[44px] -mr-2 -my-2 inline-flex items-center justify-center text-[#949ca8] hover:text-[#f4f5f7] disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[#a0a6b2] leading-relaxed">
              This permanently removes all {flaggedVisibleReplays.length} currently shown flagged replays from your team workspace and records each deletion in Import History.
            </p>
            <div className="max-h-40 overflow-y-auto rounded-md border border-white/[0.06] bg-[#08090a] divide-y divide-white/[0.04]">
              {flaggedVisibleReplays.map((r) => (
                <div key={r.id} className="px-3 py-1.5 flex items-center justify-between gap-2">
                  <span className="text-[#f4f5f7] truncate">
                    {resolveDisplayMapName(r)} · {formatModeLabel(r.mode)}
                  </span>
                  <span className="font-mono text-[10px] text-amber-200 shrink-0">
                    {(r.qualityFlags ?? []).map((f) => FLAG_BADGE_LABELS[f] ?? f).join(", ") || "MANUAL FLAG"}
                  </span>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => setBulkDeleteOpen(false)}
                className="min-h-[44px] sm:min-h-[34px] px-3 rounded border border-white/10 text-[#a0a6b2] hover:text-[#f4f5f7] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => void handleBulkDeleteFlagged()}
                className="min-h-[44px] sm:min-h-[34px] px-4 rounded bg-rose-500 hover:bg-rose-400 text-white font-semibold disabled:opacity-50"
              >
                {bulkDeleting ? "Deleting..." : `Delete ${flaggedVisibleReplays.length} flagged`}
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingImportFiles && (
        <PreImportTriageModal
          open={Boolean(pendingImportFiles)}
          files={pendingImportFiles}
          teams={authTeams}
          activeTeamId={activeTeam?.teamId ?? null}
          defaultRegion={uploadRegion}
          authEnabled={authEnabled}
          onClose={() => setPendingImportFiles(null)}
          onConfirm={(selected) => void executeConfirmedUpload(selected)}
        />
      )}

      <TeamRosterModal
        open={rosterModalOpen}
        rosters={rosters}
        perspective={perspective}
        canManageRosters={canManageMatches}
        onClose={() => setRosterModalOpen(false)}
        onSaved={() => {
          invalidateClientCache("all");
          void refreshAll();
        }}
      />

      {activeTeam && (
        <ResultsWebhookModal
          open={resultsModalOpen}
          teamId={activeTeam.teamId}
          prepared={resultsPrepared}
          loading={resultsLoading}
          initialError={resultsError}
          onClose={() => setResultsModalOpen(false)}
          onPosted={({ postedMatchIds, message }) => {
            setPostedResultsIds((prev) => {
              const next = new Set(prev);
              for (const id of postedMatchIds) next.add(id);
              return next;
            });
            setBanner({ kind: "ok", text: message });
          }}
        />
      )}
    </div>
  );
};
