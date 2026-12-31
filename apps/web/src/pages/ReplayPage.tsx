import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { analyzeCrossfires, type MatchDebrief, type UtilityAnalysis } from "@codm/analytics";
import { getTacticalMapById } from "@codm/maps";
import { lookupWeapon, type MatchReplayV1, type TeamId } from "@codm/replay-parser";
import {
  ArrowLeft,
  Award,
  BarChart2,
  Bot,
  CheckCircle2,
  Cpu,
  Crosshair,
  Download,
  FileText,
  Flame,
  Ghost,
  Heart,
  Image as ImageIcon,
  Layers,
  Loader2,
  MapPin,
  Maximize2,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Play,
  Printer,
  RotateCcw,
  Save,
  Shield,
  Sparkles,
  Trash2,
  Tv,
  Upload,
  Users,
  X,
  Zap,
} from "lucide-react";
import {
  InlineErrorBanner,
  isAbortError,
  OperationProgressModal,
  SkeletonBlock,
  UpdatingBadge,
  useGlobalLoadingIndicator,
} from "../components/LoadingUI";
import { usePrismToast } from "../components/MotionPrimitives";
import { MapCalibrator } from "../components/MapCalibrator";
import { CoachingInsightsPanel } from "../components/CoachingInsightsPanel";
import { DuoSynergyMatrix } from "../components/DuoSynergyMatrix";
import { ReplayCanvas } from "../components/ReplayCanvas";
import { UltEconomyTimeline } from "../components/UltEconomyTimeline";
import { ScoutCardModal } from "../components/ScoutCardModal";
import { AskPrismDrawer } from "../components/AskPrismDrawer";
import { useAuth } from "../context/AuthContext";
import { fetchCloudReplayInstant, fetchCloudReplays } from "../lib/cloudApi";
import {
  RosterDebriefGrid,
  TeamBriefOverviewPanel,
  TeamSideSwitcher,
} from "../components/TeamRosterDebriefSection";
import {
  buildPdfDocumentTitle,
  DebriefPrintReport,
  triggerDebriefPdfPrint,
  type PdfReportPreset,
} from "../components/DebriefPrintReport";
import { BroadcastTopBar } from "../components/broadcast/BroadcastTopBar";
import {
  buildBroadcastHudIndex,
  evaluateBroadcastHudAtTime,
} from "../lib/broadcastHud";
import {
  buildSmoothMotionTracks,
  evaluateSmoothFrame,
  resolveLiveMatchHudAtTime,
} from "../lib/telemetry";
import {
  createAnnotation,
  DebriefPdfUnavailableError,
  deleteAnnotation,
  downloadDebriefPdf,
  downloadDebriefPngChunks,
  fetchAnnotations,
  fetchMapDetail,
  fetchReplayAnalytics,
  fetchReplayDebrief,
  fetchReplayDebriefMarkdown,
  fetchReplayDetail,
  fetchReplays,
  fetchReplayUtility,
  fetchStrats,
  mergeReplayPov,
  patchReplay,
  triggerBlobDownload,
  updateAnnotation,
  type AnnotationGeometry,
  type AnnotationRecord,
  type DebriefPngChunk,
  type MapCalibrationRecord,
  type ReplayAnalyticsResponse,
  type ReplayDetailResponse,
  type ReplaySummary,
  type StratRecord,
} from "../lib/api";
import { PngChunksModal } from "../components/PngChunksModal";
import {
  getCachedReplayBundle,
  getMemoryCache,
  invalidateClientCache,
  setCachedReplayBundle,
  setMemoryCache,
} from "../lib/clientCache";
import { formatClockMs, formatModeLabel } from "../lib/telemetry";
import { PrismSelect } from "../components/PrismSelect";
import { usePrismDialog } from "../components/PrismDialog";

export type ReplayTab = "players" | "kills" | "zones" | "stuff" | "notes" | "forensics";
export type ReplayViewMode = "replay" | "analysis";

export interface ReplayPageProps {
  replayId: string;
  initialTimeMs?: number;
  initialViewMode?: ReplayViewMode;
  initialFilmRoomId?: string | null;
  casterMode?: boolean;
  onToggleCasterMode?: (next: boolean) => void;
  isActive?: boolean;
  seekRequest?: { timeMs: number; nonce: number } | null;
  onViewModeChange?: (mode: ReplayViewMode) => void;
  onSelectReplay?: (replayId: string) => void;
  onBackToLibrary?: () => void;
}

export const ReplayPage: React.FC<ReplayPageProps> = ({
  replayId,
  initialTimeMs = 0,
  initialViewMode = "replay",
  initialFilmRoomId = null,
  casterMode = false,
  onToggleCasterMode,
  isActive = true,
  seekRequest = null,
  onViewModeChange,
  onSelectReplay,
  onBackToLibrary,
}) => {
  const { authEnabled, activeTeam, profile } = useAuth();
  const activeTeamId = activeTeam?.teamId ?? null;
  const { confirm, prompt } = usePrismDialog();
  const pushToast = usePrismToast();
  const isDeveloper = !authEnabled || Boolean(profile?.isPlatformAdmin);
  const [detail, setDetail] = useState<ReplayDetailResponse | null>(null);
  const [analytics, setAnalytics] = useState<ReplayAnalyticsResponse | null>(null);
  const [debrief, setDebrief] = useState<MatchDebrief | null>(null);
  const [utilityAnalysis, setUtilityAnalysis] = useState<UtilityAnalysis | null>(null);
  const [calibration, setCalibration] = useState<MapCalibrationRecord | null>(null);
  const [userImageUrl, setUserImageUrl] = useState<string | null>(null);
  const [annotations, setAnnotations] = useState<AnnotationRecord[]>([]);
  const [libraryReplays, setLibraryReplays] = useState<ReplaySummary[]>([]);

  const [ghostReplay, setGhostReplay] = useState<MatchReplayV1 | null>(null);
  const [ghostReplayId, setGhostReplayId] = useState<string>("");
  const [ghostFocusTeam, setGhostFocusTeam] = useState<TeamId | undefined>(undefined);
  const [mapStrats, setMapStrats] = useState<StratRecord[]>([]);
  const [selectedStratId, setSelectedStratId] = useState<string>("");
  const [scoutCardOpen, setScoutCardOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [casterChroma, setCasterChroma] = useState(false);
  const [followedPlayerId, setFollowedPlayerId] = useState<string | null>(null);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [swapTeams, setSwapTeams] = useState(false);
  const [debriefSide, setDebriefSide] = useState<"us" | "opponent">("us");
  const [pdfPreset, setPdfPreset] = useState<PdfReportPreset>("full");
  const [exportingPdf, setExportingPdf] = useState<string | null>(null);
  const [pngChunks, setPngChunks] = useState<DebriefPngChunk[] | null>(null);
  const [keepingScrim, setKeepingScrim] = useState(false);
  const [showAllStuff, setShowAllStuff] = useState(false);
  const [showAllLoadouts, setShowAllLoadouts] = useState(false);
  const [showAllFlips, setShowAllFlips] = useState(false);

  const initialTimeMsRef = useRef<number>(initialTimeMs);
  initialTimeMsRef.current = initialTimeMs;
  const restoredPosRef = useRef<boolean>(false);

  const [timeMs, setTimeMs] = useState<number>(() => {
    if (initialTimeMs > 0) return initialTimeMs;
    try {
      if (typeof window !== "undefined" && window.sessionStorage) {
        const raw = window.sessionStorage.getItem(`prism:replay-pos:${replayId}`);
        const parsed = raw ? Number(raw) : NaN;
        if (Number.isFinite(parsed) && parsed > 0) {
          restoredPosRef.current = true;
          return Math.round(parsed);
        }
      }
    } catch {
      // Ignore storage failures
    }
    return 0;
  });

  useEffect(() => {
    if (timeMs <= 0) return;
    try {
      if (typeof window !== "undefined" && window.sessionStorage) {
        window.sessionStorage.setItem(`prism:replay-pos:${replayId}`, String(Math.round(timeMs)));
      }
    } catch {
      // Ignore storage failures
    }
  }, [replayId, timeMs]);

  useEffect(() => {
    if (seekRequest && seekRequest.timeMs > 0) {
      setTimeMs(seekRequest.timeMs);
    }
  }, [seekRequest?.nonce, seekRequest?.timeMs]);

  const [viewMode, setViewMode] = useState<ReplayViewMode>(initialViewMode);
  useEffect(() => {
    onViewModeChange?.(viewMode);
  }, [viewMode, onViewModeChange]);
  const [activeTab, setActiveTab] = useState<ReplayTab>("players");
  const [stuffFilter, setStuffFilter] = useState<"all" | "t0" | "t1" | "wasted">("all");
  const [showCalibrator, setShowCalibrator] = useState(false);
  const [showMergeModal, setShowMergeModal] = useState(false);

  const [notesDraft, setNotesDraft] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);
  const [mergeSecondaryId, setMergeSecondaryId] = useState("");
  const [busyMerge, setBusyMerge] = useState(false);
  const [busyGhost, setBusyGhost] = useState(false);
  const [mapControlOpen, setMapControlOpen] = useState(false);
  const [fsRequestNonce, setFsRequestNonce] = useState(0);
  const [loading, setLoading] = useState(true);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const matchCrossfire = useMemo(
    () => (detail?.replay ? analyzeCrossfires(detail.replay) : null),
    [detail?.replay],
  );
  const [loadStages, setLoadStages] = useState<{
    detail: "loading" | "done" | "error";
    map: "pending" | "loading" | "done";
    analytics: "loading" | "done";
  }>({ detail: "loading", map: "pending", analytics: "loading" });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const loadAbortRef = useRef<AbortController | null>(null);
  const mergeAbortRef = useRef<AbortController | null>(null);
  const ghostAbortRef = useRef<AbortController | null>(null);
  const ghostReqSeqRef = useRef(0);

  useGlobalLoadingIndicator("replay-fetch", loading || analyticsLoading || busyGhost);

  useEffect(() => {
    setTimeMs(initialTimeMs);
  }, [replayId, initialTimeMs]);

  useEffect(() => {
    setViewMode(initialViewMode);
  }, [replayId, initialViewMode]);

  // Escape dismisses inspector drawer (QA-06) or merge modal (REPL-26)
  useEffect(() => {
    if (!inspectorOpen && !showMergeModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (showMergeModal && !busyMerge) {
        setShowMergeModal(false);
      } else if (inspectorOpen) {
        setInspectorOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inspectorOpen, showMergeModal, busyMerge]);

  const handleExportMatchPdf = async (
    preset: PdfReportPreset,
    meta: { label: string; team: string; opp: string; focusTeam: number },
    format: "pdf" | "png" = "pdf",
  ) => {
    setExportingPdf(`${preset}:${format}`);
    setActionError(null);
    try {
      const req = {
        kind: "match" as const,
        preset,
        replayId,
        focusTeam: meta.focusTeam,
        focusSide: debriefSide,
      };
      if (format === "png") {
        const res = await downloadDebriefPngChunks(req);
        setPngChunks(res.chunks);
        return;
      }
      const { blob, filename } = await downloadDebriefPdf({ ...req, format: "pdf" });
      triggerBlobDownload(blob, filename);
      pushToast("Downloaded match debrief PDF");
    } catch (err) {
      if (err instanceof DebriefPdfUnavailableError) {
        if (format === "png") {
          pushToast("PNG export needs local Chromium — opening Save-as-PDF print view instead");
        }
        flushSync(() => setPdfPreset(preset));
        triggerDebriefPdfPrint(
          buildPdfDocumentTitle({
            preset,
            kind: "match",
            label: meta.label,
            team: meta.team,
            opp: meta.opp,
          }),
        );
      } else {
        setActionError(err instanceof Error ? err.message : `Failed to export ${format.toUpperCase()}`);
      }
    } finally {
      setExportingPdf(null);
    }
  };

  const loadReplay = useCallback(async () => {
    loadAbortRef.current?.abort();
    ghostAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;

    // Reset per-replay state cleanly so stale data never bleeds across replay switches (REPL-02)
    setAnnotations([]);
    setGhostReplay(null);
    setGhostReplayId("");
    setGhostFocusTeam(undefined);
    setSelectedStratId("");
    setCalibration(null);
    setUserImageUrl(null);
    setAnalytics(null);
    setDebrief(null);
    setUtilityAnalysis(null);
    setDebriefSide("us");
    setShowMergeModal(false);
    setMergeSecondaryId("");
    setShowAllStuff(false);
    setShowAllLoadouts(false);
    setShowAllFlips(false);
    setActionError(null);
    setLoadError(null);

    const cachedBundle = await getCachedReplayBundle<
      ReplayDetailResponse,
      ReplayAnalyticsResponse,
      MatchDebrief,
      UtilityAnalysis
    >(replayId);
    if (controller.signal.aborted) return;

    if (cachedBundle?.detail) {
      setDetail(cachedBundle.detail);
      const cachedMap = getMemoryCache<{ calibration: MapCalibrationRecord | null; userImageUrl: string | null }>(
        `map-detail:${cachedBundle.detail.replay.meta.mapId}`,
      );
      if (cachedMap) {
        setCalibration(cachedMap.calibration);
        setUserImageUrl(cachedMap.userImageUrl);
      }
      if (initialTimeMsRef.current <= 0 && !restoredPosRef.current && (cachedBundle.detail.replay.meta.liveStartMs ?? 0) > 3500) {
        setTimeMs(Math.max(0, (cachedBundle.detail.replay.meta.liveStartMs ?? 0) - 3000));
      }
      setNotesDraft(cachedBundle.detail.metaRow.notes ?? "");
      if (cachedBundle.analytics) setAnalytics(cachedBundle.analytics);
      if (cachedBundle.debrief) setDebrief(cachedBundle.debrief);
      if (cachedBundle.utility) setUtilityAnalysis(cachedBundle.utility);
      setLoadStages({ detail: "done", map: "loading", analytics: cachedBundle.analytics ? "done" : "loading" });
      setLoading(false);
    } else {
      setDetail(null);
      setLoading(true);
      setLoadStages({ detail: "loading", map: "pending", analytics: "loading" });
    }
    setAnalyticsLoading(true);

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(replayId);
    if (authEnabled && activeTeamId && isUuid) {
      try {
        const cloud = await fetchCloudReplayInstant(replayId, controller.signal);
        if (controller.signal.aborted) return;
        const det: ReplayDetailResponse = {
          replay: cloud.replay,
          summary: cloud.summary,
          metaRow: {
            id: cloud.summary.id,
            sha256: cloud.summary.sha256,
            filename: cloud.summary.filename,
            rawPath: "",
            region: cloud.summary.region,
            packageName: cloud.summary.packageName,
            matchSessionId: cloud.summary.matchSessionId,
            recordedAt: cloud.summary.recordedAt,
            mapId: cloud.summary.mapId,
            mapName: cloud.summary.mapName,
            mode: cloud.summary.mode,
            roomType: cloud.summary.roomType,
            durationMs: cloud.summary.durationMs,
            scoreTeam0: cloud.summary.finalScore[0],
            scoreTeam1: cloud.summary.finalScore[1],
            scrimId: cloud.summary.scrimId,
            teamTag: cloud.summary.teamTag ?? null,
            notes: cloud.summary.notes,
            qualityFlags: cloud.summary.qualityFlags ?? [],
            flagOverride: cloud.summary.flagOverride ?? null,
            isFlagged: Boolean(cloud.summary.isFlagged),
            uploadedByUserId: cloud.summary.uploadedByUserId ?? null,
            uploadedByName: cloud.summary.uploadedByName ?? null,
            createdAt: cloud.summary.createdAt,
          },
          povs: cloud.povs.map((p) => ({
            id: p.id,
            replayId: cloud.summary.id,
            sha256: p.sha256,
            filename: p.filename,
            povPlayerId: p.pov_player_uid,
            rawPath: "",
            uploadedByUserId: p.uploadedByUserId ?? null,
            uploadedByName: p.uploadedByName ?? null,
            createdAt: p.created_at ? Date.parse(String(p.created_at)) || cloud.summary.createdAt : cloud.summary.createdAt,
          })),
        };
        setDetail(det);
        if (initialTimeMsRef.current <= 0 && !restoredPosRef.current && (det.replay.meta.liveStartMs ?? 0) > 3500) {
          setTimeMs(Math.max(0, (det.replay.meta.liveStartMs ?? 0) - 3000));
        }
        setNotesDraft(det.metaRow.notes ?? "");
        const snap = cloud.analytics as
          | {
              debrief?: MatchDebrief;
              utility?: UtilityAnalysis;
              gunfights?: ReplayAnalyticsResponse["gunfights"];
              rating?: ReplayAnalyticsResponse["rating"];
              mapControl?: ReplayAnalyticsResponse["mapControl"];
              hardpoint?: ReplayAnalyticsResponse["hardpoint"];
              snd?: ReplayAnalyticsResponse["snd"];
              control?: ReplayAnalyticsResponse["control"];
              spawnRelay?: ReplayAnalyticsResponse["spawnRelay"];
              coaching?: ReplayAnalyticsResponse["coaching"];
            }
          | null
          | undefined;
        if (snap) {
          if (snap.debrief) setDebrief(snap.debrief);
          if (snap.utility) setUtilityAnalysis(snap.utility);
          if (snap.gunfights && snap.rating && snap.mapControl) {
            setAnalytics({
              id: cloud.summary.id,
              mode: cloud.summary.mode,
              roomType: cloud.summary.roomType,
              gunfights: snap.gunfights,
              rating: snap.rating,
              mapControl: snap.mapControl,
              utility: snap.utility,
              hardpoint: snap.hardpoint ?? undefined,
              snd: snap.snd ?? undefined,
              control: snap.control ?? undefined,
              modeAnalytics: snap.hardpoint ?? snap.snd ?? snap.control ?? null,
              spawnRelay: snap.spawnRelay,
              coaching: snap.coaching,
            });
          }
        }
        setLoadStages({ detail: "done", map: "loading", analytics: "done" });
        setAnalyticsLoading(false);
        setLoading(false);

        // Fetch cloud annotations alongside map detail and library list (REPL-02)
        const [mapRes, libRes, annRes] = await Promise.all([
          fetchMapDetail(det.replay.meta.mapId, { signal: controller.signal }).catch(() => null),
          fetchCloudReplays().catch(() => ({ replays: [] })),
          fetchAnnotations(replayId, { signal: controller.signal }).catch(() => ({
            replayId,
            annotations: [],
          })),
        ]);
        if (controller.signal.aborted) return;
        setCalibration(mapRes?.calibration ?? null);
        setUserImageUrl(mapRes?.userImageUrl ?? null);
        setLibraryReplays(libRes.replays.filter((r) => r.id !== replayId));
        setAnnotations(annRes.annotations);
        setLoadStages((prev) => ({ ...prev, map: "done" }));
        return;
      } catch (err) {
        if (isAbortError(err)) return;
        // Never mask cloud load errors by falling through to local SQLite endpoints (REPL-16)
        if (!cachedBundle?.detail) {
          setLoadStages((prev) => ({ ...prev, detail: "error" }));
          setLoadError(err instanceof Error ? err.message : "Failed to load cloud replay");
          setLoading(false);
        } else {
          setActionError(err instanceof Error ? err.message : "Could not refresh cloud replay");
        }
        setAnalyticsLoading(false);
        return;
      }
    }

    const secondaryPromise = Promise.all([
      fetchReplayAnalytics(replayId, undefined, { signal: controller.signal }).catch(() => null),
      fetchReplayDebrief(replayId, { signal: controller.signal }).catch(() => null),
      fetchReplayUtility(replayId, undefined, { signal: controller.signal }).catch(() => null),
      fetchAnnotations(replayId, { signal: controller.signal }).catch(() => ({
        replayId,
        annotations: [],
      })),
      fetchReplays({ includeTraining: true, signal: controller.signal }).catch(() => ({
        replays: [],
      })),
    ]).then(([an, debRes, utRes, anns, lib]) => {
      if (controller.signal.aborted) return null;
      if (an) setAnalytics(an);
      if (debRes?.debrief) setDebrief(debRes.debrief);
      if (utRes?.utility) setUtilityAnalysis(utRes.utility);
      setAnnotations(anns.annotations);
      setLibraryReplays(lib.replays.filter((r) => r.id !== replayId));
      setAnalyticsLoading(false);
      setLoadStages((prev) => ({ ...prev, analytics: "done" }));
      return { an, debrief: debRes?.debrief ?? null, utility: utRes?.utility ?? null };
    });

    try {
      const det = await fetchReplayDetail(replayId, { signal: controller.signal });
      if (controller.signal.aborted) return;

      setDetail(det);
      if (!cachedBundle?.detail && initialTimeMsRef.current <= 0 && !restoredPosRef.current && (det.replay.meta.liveStartMs ?? 0) > 3500) {
        setTimeMs(Math.max(0, (det.replay.meta.liveStartMs ?? 0) - 3000));
      }
      setNotesDraft(det.metaRow.notes ?? "");
      setLoadStages((prev) => ({ ...prev, detail: "done", map: "loading" }));

      const mapRes = await fetchMapDetail(det.replay.meta.mapId, {
        signal: controller.signal,
      }).catch(() => null);
      if (controller.signal.aborted) return;

      const mapCal = mapRes?.calibration ?? null;
      const mapImg = mapRes?.userImageUrl ?? null;
      setCalibration(mapCal);
      setUserImageUrl(mapImg);
      setMemoryCache(`map-detail:${det.replay.meta.mapId}`, {
        calibration: mapCal,
        userImageUrl: mapImg,
      });
      setLoadStages((prev) => ({ ...prev, map: "done" }));
      setLoading(false);

      const sec = await secondaryPromise;
      if (!controller.signal.aborted && sec) {
        void setCachedReplayBundle({
          id: replayId,
          detail: det,
          analytics: sec.an ?? cachedBundle?.analytics ?? null,
          debrief: sec.debrief ?? cachedBundle?.debrief ?? null,
          utility: sec.utility ?? cachedBundle?.utility ?? null,
        });
      }
    } catch (err) {
      if (isAbortError(err)) return;
      if (!cachedBundle?.detail) {
        setLoadStages((prev) => ({ ...prev, detail: "error" }));
        setLoadError(err instanceof Error ? err.message : "Failed to load replay");
        setLoading(false);
      } else {
        setActionError(err instanceof Error ? err.message : "Could not refresh replay");
      }
      setAnalyticsLoading(false);
    }
  }, [replayId, authEnabled, activeTeamId]);

  useEffect(() => {
    loadReplay();
    return () => {
      loadAbortRef.current?.abort();
      ghostAbortRef.current?.abort();
    };
  }, [loadReplay]);

  const currentMapIdStr = detail?.replay.meta.mapId != null ? String(detail.replay.meta.mapId) : "";
  useEffect(() => {
    if (!currentMapIdStr) {
      setMapStrats([]);
      return;
    }
    const ctrl = new AbortController();
    fetchStrats({ mapId: currentMapIdStr, signal: ctrl.signal })
      .then((res) => {
        if (!ctrl.signal.aborted) setMapStrats(res.strats ?? []);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setMapStrats([]);
      });
    return () => ctrl.abort();
  }, [currentMapIdStr]);

  const selectedStrat = useMemo(
    () => mapStrats.find((s) => s.id === selectedStratId) ?? null,
    [mapStrats, selectedStratId],
  );

  const handleSelectGhost = async (selectedId: string) => {
    ghostAbortRef.current?.abort();
    const seq = ++ghostReqSeqRef.current;
    setGhostReplayId(selectedId);
    setActionError(null);
    if (!selectedId) {
      setGhostReplay(null);
      setGhostFocusTeam(undefined);
      setBusyGhost(false);
      return;
    }
    const controller = new AbortController();
    ghostAbortRef.current = controller;
    setBusyGhost(true);
    try {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(selectedId);
      let loadedReplay: MatchReplayV1;
      let loadedFocusTeam: TeamId | undefined;
      if (authEnabled && activeTeam && isUuid) {
        const cloud = await fetchCloudReplayInstant(selectedId, controller.signal);
        loadedReplay = cloud.replay;
        loadedFocusTeam = cloud.summary.focusTeam;
      } else {
        const det = await fetchReplayDetail(selectedId, { signal: controller.signal });
        loadedReplay = det.replay;
        loadedFocusTeam = det.summary.focusTeam;
      }
      if (controller.signal.aborted || seq !== ghostReqSeqRef.current) return;
      setGhostReplay(loadedReplay);
      setGhostFocusTeam(loadedFocusTeam);
    } catch (err) {
      if (isAbortError(err) || seq !== ghostReqSeqRef.current) return;
      setGhostReplay(null);
      setGhostReplayId("");
      setGhostFocusTeam(undefined);
      setActionError(err instanceof Error ? err.message : "Failed to load ghost comparison replay");
    } finally {
      if (seq === ghostReqSeqRef.current) {
        setBusyGhost(false);
      }
    }
  };

  const handleCreateAnnotation = async (payload: {
    roundLabel: string | null;
    tMs: number;
    kind: "stroke" | "arrow" | "circle" | "pin";
    geometry: AnnotationGeometry;
    label?: string | null;
    color: string;
  }) => {
    setActionError(null);
    try {
      const res = await createAnnotation(replayId, payload);
      setAnnotations((prev) => [...prev, res.annotation]);
      return res.annotation;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to save annotation");
      throw err;
    }
  };

  const handleDeleteAnnotation = async (annotationId: string) => {
    const ok = await confirm({
      title: "Delete annotation",
      message: "Delete this timestamped note/drawing?",
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!ok) return;
    setActionError(null);
    try {
      await deleteAnnotation(replayId, annotationId);
      setAnnotations((prev) => prev.filter((a) => a.id !== annotationId));
      pushToast("Annotation deleted");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to delete annotation");
    }
  };

  const handleClearRoundAnnotations = async (annotationIds: string[]) => {
    if (annotationIds.length === 0) return;
    const ok = await confirm({
      title: "Clear saved round drawings",
      message: `Delete ${annotationIds.length} saved drawing${annotationIds.length === 1 ? "" : "s"} in the current round?`,
      confirmLabel: "Clear round",
      tone: "danger",
    });
    if (!ok) return;
    setActionError(null);
    try {
      await Promise.all(annotationIds.map((id) => deleteAnnotation(replayId, id)));
      const removed = new Set(annotationIds);
      setAnnotations((prev) => prev.filter((a) => !removed.has(a.id)));
      pushToast(`Cleared ${annotationIds.length} saved drawing${annotationIds.length === 1 ? "" : "s"}`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to clear saved drawings");
    }
  };

  const handleRenameAnnotation = async (ann: AnnotationRecord) => {
    const nextLabel = await prompt({
      title: "Edit note label",
      message: "Update the label for this annotation (leave blank to clear).",
      defaultValue: ann.label ?? "",
      placeholder: "Optional label...",
      confirmLabel: "Save label",
    });
    if (nextLabel === null) return;
    setActionError(null);
    try {
      const res = await updateAnnotation(replayId, ann.id, {
        label: nextLabel.trim() || null,
      });
      setAnnotations((prev) => prev.map((a) => (a.id === ann.id ? res.annotation : a)));
      pushToast("Annotation label updated");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to rename annotation");
    }
  };

  const handleSaveNotes = async () => {
    setSavingNotes(true);
    setActionError(null);
    const trimmed = notesDraft.trim() || null;
    try {
      await patchReplay(replayId, { notes: trimmed });
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              metaRow: { ...prev.metaRow, notes: trimmed },
              summary: { ...prev.summary, notes: trimmed },
            }
          : prev,
      );
      invalidateClientCache("replays");
      pushToast("Match notes saved");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to save match notes");
    } finally {
      setSavingNotes(false);
    }
  };

  const handleMergeById = async () => {
    if (!mergeSecondaryId) return;
    mergeAbortRef.current?.abort();
    const controller = new AbortController();
    mergeAbortRef.current = controller;
    setBusyMerge(true);
    setActionError(null);
    try {
      const res = await mergeReplayPov(
        replayId,
        { secondaryReplayId: mergeSecondaryId },
        { signal: controller.signal },
      );
      setDetail((prev) =>
        prev ? { ...prev, replay: res.replay, summary: res.summary, povs: res.povs } : prev,
      );
      const [an, dbRes, utRes] = await Promise.all([
        fetchReplayAnalytics(replayId).catch(() => null),
        fetchReplayDebrief(replayId).catch(() => null),
        fetchReplayUtility(replayId).catch(() => null),
      ]);
      if (an) setAnalytics(an);
      if (dbRes?.debrief) setDebrief(dbRes.debrief);
      if (utRes?.utility) setUtilityAnalysis(utRes.utility);
      invalidateClientCache("all");
      setShowMergeModal(false);
      pushToast("Secondary POV merged");
    } catch (err) {
      if (!isAbortError(err)) {
        setActionError(err instanceof Error ? err.message : "Failed to merge POV");
      }
    } finally {
      mergeAbortRef.current = null;
      setBusyMerge(false);
    }
  };

  const handleMergeFile = async (file: File) => {
    mergeAbortRef.current?.abort();
    const controller = new AbortController();
    mergeAbortRef.current = controller;
    setBusyMerge(true);
    setActionError(null);
    try {
      const res = await mergeReplayPov(replayId, { file }, { signal: controller.signal });
      setDetail((prev) =>
        prev ? { ...prev, replay: res.replay, summary: res.summary, povs: res.povs } : prev,
      );
      const [an, dbRes, utRes] = await Promise.all([
        fetchReplayAnalytics(replayId).catch(() => null),
        fetchReplayDebrief(replayId).catch(() => null),
        fetchReplayUtility(replayId).catch(() => null),
      ]);
      if (an) setAnalytics(an);
      if (dbRes?.debrief) setDebrief(dbRes.debrief);
      if (utRes?.utility) setUtilityAnalysis(utRes.utility);
      invalidateClientCache("all");
      setShowMergeModal(false);
      pushToast("Teammate POV merged");
    } catch (err) {
      if (!isAbortError(err)) {
        setActionError(err instanceof Error ? err.message : "Failed to merge POV file");
      }
    } finally {
      mergeAbortRef.current = null;
      setBusyMerge(false);
    }
  };

  const watchAtTime = (targetMs: number) => {
    setTimeMs(targetMs);
    setViewMode("replay");
  };

  const jumpFromInspector = (targetMs: number) => {
    setTimeMs(Math.max(0, targetMs));
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setInspectorOpen(false);
    }
  };

  const playerMap = useMemo(
    () => new Map((detail?.replay.players ?? []).map((p) => [p.id, p])),
    [detail?.replay.players],
  );

  const gunfightByPlayer = useMemo(
    () => new Map((analytics?.gunfights?.players ?? []).map((p) => [p.playerId, p])),
    [analytics],
  );

  // Default selectedPlayerId & manual swapTeams cleanly whenever a new replay loads
  const loadedHash = detail?.replay.meta.replayHash;
  useEffect(() => {
    if (!detail?.replay) return;
    const pov =
      detail.replay.players.find(
        (p) => !p.isSpectator && (detail.replay.meta.povPlayerIds.includes(p.id) || p.isPov),
      ) ?? detail.replay.players.find((p) => !p.isSpectator);
    setSelectedPlayerId(pov?.id ?? null);
    setFollowedPlayerId(null);
    setSwapTeams(false);
  }, [loadedHash]);

  const smoothCache = useMemo(
    () => (detail?.replay ? buildSmoothMotionTracks(detail.replay) : null),
    [detail?.replay],
  );
  const broadcastIndex = useMemo(
    () => (detail?.replay ? buildBroadcastHudIndex(detail.replay) : null),
    [detail?.replay],
  );
  const liveFrames = useMemo(
    () => (smoothCache ? evaluateSmoothFrame(smoothCache, timeMs, playerMap) : []),
    [smoothCache, timeMs, playerMap],
  );
  const broadcastSnapshots = useMemo(
    () =>
      broadcastIndex
        ? evaluateBroadcastHudAtTime(broadcastIndex, liveFrames, timeMs)
        : new Map(),
    [broadcastIndex, liveFrames, timeMs],
  );
  const liveBroadcastHud = useMemo(
    () =>
      detail?.replay
        ? resolveLiveMatchHudAtTime(detail.replay, timeMs, analytics?.hardpoint?.rotations)
        : null,
    [detail?.replay, timeMs, analytics?.hardpoint?.rotations],
  );
  const orderedBroadcastPlayers = useMemo(() => {
    if (!detail?.replay) {
      return { us: [] as string[], opp: [] as string[], slotByPlayerId: new Map<string, number>() };
    }
    const baseUs: TeamId =
      detail.summary.focusTeam ??
      detail.replay.players.find((p) => !p.isSpectator && (detail.replay.meta.povPlayerIds.includes(p.id) || p.isPov))
        ?.team ??
      0;
    const leftTeam: TeamId = swapTeams ? (baseUs === 0 ? 1 : 0) : baseUs;
    const rightTeam: TeamId = leftTeam === 0 ? 1 : 0;
    const bySlot = (a: { slot: number; ign: string }, b: { slot: number; ign: string }) =>
      a.slot - b.slot || a.ign.localeCompare(b.ign);
    const active = detail.replay.players.filter((p) => !p.isSpectator);
    const us = active.filter((p) => p.team === leftTeam).sort(bySlot).map((p) => p.id);
    const opp = active.filter((p) => p.team === rightTeam).sort(bySlot).map((p) => p.id);
    const slotByPlayerId = new Map<string, number>();
    us.forEach((pid, idx) => slotByPlayerId.set(pid, idx + 1));
    opp.forEach((pid, idx) => slotByPlayerId.set(pid, idx + 1));
    return { us, opp, slotByPlayerId };
  }, [detail?.replay, detail?.summary.focusTeam, swapTeams]);

  const gunfightStatsByPlayer = useMemo(
    () =>
      new Map(
        (analytics?.gunfights?.players ?? []).map((gp) => [
          gp.playerId,
          {
            shotsHit: gp.shotsHit,
            headshotPct: gp.headshotPct,
            avgBulletsToKill: gp.avgBulletsToKill ?? 0,
            avgTtkMs: gp.avgTtkMs ?? 0,
            kills: gp.kills,
            deaths: gp.deaths,
          },
        ]),
      ),
    [analytics?.gunfights?.players],
  );

  const killEvents = useMemo(
    () => (detail?.replay.events ?? []).filter((e) => e.type === "kill").sort((a, b) => a.tMs - b.tMs),
    [detail?.replay.events],
  );

  const playerWeaponsMap = useMemo(() => {
    const out = new Map<string, string[]>();
    if (!detail?.replay) return out;
    const gunCats = new Set(["AR", "SMG", "SR", "Marksman", "SG", "LMG"]);
    const secCats = new Set(["Melee", "Pistol", "Launcher"]);
    const presetByPlayer = new Map<string, number[]>();
    for (const pr of detail.replay.loadoutPresets ?? []) {
      const arr = presetByPlayer.get(pr.playerId) ?? [];
      if (pr.primaryId) arr.push(pr.primaryId);
      if (pr.secondaryId) arr.push(pr.secondaryId);
      presetByPlayer.set(pr.playerId, arr);
    }
    for (const p of detail.replay.players) {
      const counts = new Map<string, { cat: string; n: number }>();
      for (const ev of detail.replay.events) {
        if (ev.type === "kill" && ev.actorId === p.id && ev.weaponId) {
          const info = lookupWeapon(ev.weaponId);
          if (info.category === "Unknown") continue;
          const prev = counts.get(info.name) ?? { cat: info.category, n: 0 };
          counts.set(info.name, { cat: info.category, n: prev.n + 1 });
        }
      }
      const ids = [...(presetByPlayer.get(p.id) ?? []), ...p.weaponLoadouts];
      for (const id of ids) {
        if (!id || id <= 0) continue;
        const info = lookupWeapon(id);
        if (info.category === "Unknown") continue;
        if (!counts.has(info.name)) {
          counts.set(info.name, { cat: info.category, n: 0 });
        }
      }
      const entries = Array.from(counts.entries());
      const primaries = entries
        .filter(([, v]) => gunCats.has(v.cat))
        .sort((a, b) => b[1].n - a[1].n)
        .map(([k]) => k);
      const secondaries = entries
        .filter(([, v]) => secCats.has(v.cat))
        .sort((a, b) => b[1].n - a[1].n)
        .map(([k]) => k);
      const picked: string[] = [];
      if (primaries[0]) picked.push(primaries[0]);
      if (secondaries[0]) picked.push(secondaries[0]);
      if (picked.length === 0 && entries[0]) picked.push(entries[0][0]);
      out.set(p.id, picked.slice(0, 2));
    }
    return out;
  }, [detail?.replay]);

  const usTeamId: TeamId =
    detail?.summary.focusTeam ??
    detail?.replay.players.find((p) => !p.isSpectator && (detail.replay.meta.povPlayerIds.includes(p.id) || p.isPov))
      ?.team ??
    0;
  const oppTeamId: TeamId = usTeamId === 0 ? 1 : 0;

  const filteredStuffEvents = useMemo(() => {
    if (!utilityAnalysis) return [];
    return utilityAnalysis.events.filter((ev) => {
      if (stuffFilter === "t0") return ev.team === usTeamId;
      if (stuffFilter === "t1") return ev.team === oppTeamId;
      if (stuffFilter === "wasted") return ev.impact === "Wasted" || ev.impact === "Intercepted";
      return true;
    });
  }, [utilityAnalysis, stuffFilter, usTeamId, oppTeamId]);

  if (loading) {
    const stageRows = [
      { key: "detail", label: "Decoding replay telemetry", status: loadStages.detail },
      { key: "map", label: "Loading map geometry & calibration", status: loadStages.map },
      { key: "analytics", label: "Computing gunfights, spawns & debrief", status: loadStages.analytics },
    ] as const;

    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading replay telemetry">
        <div className="flex items-center justify-between rounded-lg border border-white/10 bg-[#101214] px-4 py-3">
          <div className="flex items-center gap-3">
            <SkeletonBlock className="h-7 w-20" />
            <div className="space-y-1.5">
              <SkeletonBlock className="h-4 w-48" />
              <SkeletonBlock className="h-3 w-32" />
            </div>
          </div>
          <SkeletonBlock className="h-7 w-44" />
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          <div className="xl:col-span-8 rounded-lg border border-white/10 bg-[#101214] p-6 min-h-[420px] flex items-center justify-center">
            <div className="w-full max-w-sm rounded-xl border border-white/10 bg-[#08090a] p-5 space-y-3 shadow-xl">
              <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-100">
                <Loader2 className="w-4 h-4 text-prism animate-spin" />
                Loading Replay Telemetry
              </div>
              <div className="space-y-2 text-xs">
                {stageRows.map((st) => (
                  <div
                    key={st.key}
                    className="flex items-center justify-between rounded border border-white/5 bg-[#101214] px-3 py-2"
                  >
                    <span className={st.status === "done" ? "text-slate-200" : "text-slate-400"}>
                      {st.label}
                    </span>
                    {st.status === "done" ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-prism shrink-0" />
                    ) : st.status === "loading" ? (
                      <Loader2 className="w-3.5 h-3.5 text-prism animate-spin shrink-0" />
                    ) : (
                      <span className="text-[10px] font-mono text-slate-500">Queued</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="xl:col-span-4 rounded-lg border border-white/10 bg-[#101214] p-4 space-y-3">
            <div className={`grid ${isDeveloper ? "grid-cols-6" : "grid-cols-5"} gap-1`}>
              <SkeletonBlock className="h-7 w-full" />
              <SkeletonBlock className="h-7 w-full" />
              <SkeletonBlock className="h-7 w-full" />
              <SkeletonBlock className="h-7 w-full" />
              <SkeletonBlock className="h-7 w-full" />
              {isDeveloper && <SkeletonBlock className="h-7 w-full" />}
            </div>
            <SkeletonBlock className="h-12 w-full" />
            <SkeletonBlock className="h-12 w-full" />
            <SkeletonBlock className="h-12 w-full" />
            <SkeletonBlock className="h-12 w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (loadError || !detail) {
    return (
      <div className="p-4 sm:p-0">
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-6 text-sm text-rose-200 space-y-4">
          <div className="space-y-1">
            <div className="font-semibold text-rose-100">Unable to load replay</div>
            <div className="text-xs text-rose-200/90">{loadError ?? "Replay not found."}</div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadReplay()}
              className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded border border-prism/40 bg-prism/15 text-prism-hi hover:bg-prism/25 text-xs font-medium"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Retry
            </button>
            {onBackToLibrary && (
              <button
                type="button"
                onClick={onBackToLibrary}
                className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded border border-white/10 bg-[#101214] text-slate-200 hover:text-white text-xs font-medium"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Matches
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const { replay, summary, povs } = detail;
  const povFallbackTeam =
    replay.players.find((p) => !p.isSpectator && (replay.meta.povPlayerIds.includes(p.id) || p.isPov))
      ?.team ?? 0;
  const usTeam: TeamId = summary.focusTeam ?? povFallbackTeam;
  const oppTeam: TeamId = usTeam === 0 ? 1 : 0;
  const usTeamLabel = debrief?.focusTeamLabel ?? activeTeam?.name ?? "Us";
  const oppTeamLabel = debrief?.opponentTeamLabel ?? "Opponent";
  const switcherReplays = [
    summary,
    ...libraryReplays.filter((r) => r.id !== summary.id),
  ].sort((a, b) => (b.recordedAt ?? 0) - (a.recordedAt ?? 0));

  const formatReplayOptionScore = (r: ReplaySummary) => {
    const rPov =
      r.players?.find(
        (p) => !p.isSpectator && (r.povPlayerIds?.includes(p.id) || p.isPov),
      )?.team ?? 0;
    const rUs = r.focusTeam ?? rPov;
    const rOpp = rUs === 0 ? 1 : 0;
    return `${r.finalScore[rUs] ?? 0}–${r.finalScore[rOpp] ?? 0}`;
  };

  const compatibleComparisonReplays = libraryReplays.filter(
    (r) => r.mapId === replay.meta.mapId && r.mode === replay.meta.mode,
  );

  const isReplayMode = casterMode || viewMode === "replay";

  const mobileReplayOverflow = (
    <>
      <button
        type="button"
        onClick={() => setViewMode("analysis")}
        className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-white/12 bg-raised text-xs font-medium text-bone"
      >
        <BarChart2 className="w-3.5 h-3.5 text-amber-400" />
        Switch to Match Analysis &amp; Debrief
      </button>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setCopilotOpen(true)}
          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-white/[0.10] bg-canvas hover:border-prism/40 text-xs font-medium text-bone"
        >
          <Bot className="w-3.5 h-3.5 text-prism" />
          Ask PRISM
        </button>
        <button
          type="button"
          onClick={() => setScoutCardOpen(true)}
          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-white/[0.10] bg-canvas hover:border-prism/40 text-xs font-medium text-bone"
        >
          <Sparkles className="w-3.5 h-3.5 text-ink-2" />
          Scout Card
        </button>
      </div>
      {onToggleCasterMode && (
        <button
          type="button"
          onClick={() => onToggleCasterMode(!casterMode)}
          className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-white/[0.10] bg-canvas hover:border-prism/40 text-xs font-medium text-bone"
        >
          <Tv className="w-3.5 h-3.5 text-ink-2" />
          {casterMode ? "Exit Caster Radar" : "Open Broadcast Caster Radar"}
        </button>
      )}
      {onSelectReplay && switcherReplays.length > 0 && (
        <label className="block space-y-1">
          <span className="text-[11px] font-mono text-ink-3">Switch match</span>
          <PrismSelect
            aria-label="Switch match (mobile)"
            sheetTitle="Switch match"
            value={replayId}
            onChange={(e) => {
              if (e.target.value && e.target.value !== replayId) {
                onSelectReplay(e.target.value);
              }
            }}
            className="w-full min-h-[44px] rounded-[6px] border border-white/10 bg-[#08090a] px-2.5 text-xs text-slate-200"
          >
            {switcherReplays.map((r) => (
              <option key={r.id} value={r.id}>
                {getTacticalMapById(r.mapId)?.displayName ?? r.mapName} · {formatModeLabel(r.mode)} · {formatReplayOptionScore(r)}
              </option>
            ))}
          </PrismSelect>
        </label>
      )}
      <label className="block space-y-1">
        <span className="text-[11px] font-mono text-ink-3">Ghost overlay match</span>
        <PrismSelect
          aria-label="Ghost comparison match (mobile)"
          sheetTitle="Ghost overlay match"
          value={ghostReplayId}
          onChange={(e) => void handleSelectGhost(e.target.value)}
          className="w-full min-h-[44px] rounded-[6px] border border-white/10 bg-[#08090a] px-2.5 text-xs text-slate-200"
        >
          <option value="">Ghost: None</option>
          {compatibleComparisonReplays.map((r) => (
            <option key={r.id} value={r.id}>
              {getTacticalMapById(r.mapId)?.displayName ?? r.mapName} ({formatReplayOptionScore(r)})
            </option>
          ))}
        </PrismSelect>
      </label>
      <label className="block space-y-1">
        <span className="text-[11px] font-mono text-ink-3">Strat vs. Reality overlay</span>
        <PrismSelect
          aria-label="Playbook strat overlay (mobile)"
          sheetTitle="Playbook strat overlay"
          value={selectedStratId}
          onChange={(e) => setSelectedStratId(e.target.value)}
          className="w-full min-h-[44px] rounded-[6px] border border-white/10 bg-[#08090a] px-2.5 text-xs text-slate-200"
        >
          <option value="">Strat Overlay: None</option>
          {mapStrats.map((st) => (
            <option key={st.id} value={st.id}>
              {st.title}
            </option>
          ))}
        </PrismSelect>
      </label>
    </>
  );

  return (
    <div
      data-testid={casterMode ? "caster-radar-stage" : undefined}
      className={
        casterMode
          ? `fixed inset-0 z-[60] flex flex-col overflow-hidden ${casterChroma ? "bg-[#00b140]" : "bg-[#050608]"}`
          : isReplayMode
            ? "flex flex-col flex-1 min-h-0 overflow-hidden space-y-0 lg:h-[calc(100dvh-2.5rem)] lg:space-y-2"
            : "space-y-4"
      }
    >
      {casterMode && (
        <div
          data-testid="caster-radar-pill"
          className="no-print fixed top-2.5 right-2.5 z-[75] flex items-center gap-1.5 rounded-full border border-white/15 bg-canvas/90 backdrop-blur-md px-2.5 py-1 text-[11px] shadow-xl opacity-85 hover:opacity-100 transition-opacity"
        >
          <span className="inline-flex items-center gap-1 font-mono font-semibold text-prism pr-1.5 border-r border-white/10">
            <Tv className="w-3 h-3" />
            CASTER RADAR
          </span>
          <button
            type="button"
            data-testid="caster-chroma-toggle"
            onClick={() => setCasterChroma((v) => !v)}
            className={`px-2 py-0.5 rounded-full font-medium transition-colors ${
              casterChroma
                ? "bg-[#00b140] text-slate-950 font-semibold"
                : "bg-white/10 text-slate-200 hover:bg-white/20"
            }`}
          >
            {casterChroma ? "Chroma: ON" : "Chroma Green"}
          </button>
          {onToggleCasterMode && (
            <button
              type="button"
              data-testid="caster-exit-btn"
              onClick={() => onToggleCasterMode(false)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 text-slate-200 hover:bg-white/20"
            >
              <X className="w-3 h-3" />
              Exit
            </button>
          )}
        </div>
      )}
      <OperationProgressModal
        open={busyMerge}
        title="Merging Secondary POV"
        subtitle="Synchronizing multi-POV trajectories and re-evaluating match analytics..."
        cancellable
        onCancel={() => {
          mergeAbortRef.current?.abort();
          mergeAbortRef.current = null;
          setBusyMerge(false);
        }}
      />
      {/* Mobile (<lg) single consolidated safe-area Replay bar (owns top chrome on phones) */}
      {!casterMode && isReplayMode && (
        <div className="no-print lg:hidden shrink-0 bg-[#101214] border-b border-white/[0.08] prism-safe-top">
          <div className="flex items-center justify-between gap-2 px-2.5 min-h-[44px] py-1 replay-landscape-bar">
            <div className="flex items-center gap-2 min-w-0">
              {onBackToLibrary && (
                <button
                  type="button"
                  onClick={onBackToLibrary}
                  aria-label="Back to matches"
                  className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-[6px] border border-white/10 bg-[#08090a] text-ink-2 hover:text-bone shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <div className="min-w-0 flex items-center gap-1.5">
                <span className="text-xs font-semibold text-bone whitespace-nowrap">
                  {getTacticalMapById(replay.meta.mapId)?.displayName ?? replay.meta.mapName}
                </span>
                <span className="text-[11px] font-mono text-ink-3 shrink-0 whitespace-nowrap">
                  <span className="sm:hidden">
                    {replay.meta.mode === "hardpoint"
                      ? "HP"
                      : replay.meta.mode === "snd"
                        ? "S&D"
                        : replay.meta.mode === "control"
                          ? "Ctrl"
                          : formatModeLabel(replay.meta.mode)}
                  </span>
                  <span className="hidden sm:inline">{formatModeLabel(replay.meta.mode)}</span>
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="mobile-enter-fullscreen-btn"
                onClick={() => setFsRequestNonce((n) => n + 1)}
                aria-label="Enter fullscreen spectator mode"
                title="Fullscreen Horizontal Spectator Mode"
                className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-[6px] border border-prism/40 bg-prism/12 text-prism"
              >
                <Maximize2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode("analysis")}
                aria-label="Open match analysis"
                className="inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-[6px] border border-white/10 bg-[#08090a] text-[11px] font-medium text-ink-2"
              >
                <BarChart2 className="w-3.5 h-3.5 text-amber-400" />
                <span>Stats</span>
              </button>
              <button
                type="button"
                data-testid="mobile-toggle-inspector-btn"
                onClick={() => setInspectorOpen((o) => !o)}
                aria-label="Toggle match inspector"
                className={`inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-[6px] border text-[11px] font-medium ${
                  inspectorOpen
                    ? "border-prism/60 bg-prism/15 text-prism-hi"
                    : "border-white/10 bg-[#08090a] text-bone"
                }`}
              >
                <PanelRightOpen className="w-3.5 h-3.5 text-prism" />
                <span>Info</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Non-fatal action error banner (REPL-01: keeps viewer and playback session intact) */}
      {actionError && (
        <div className="no-print shrink-0 px-2.5 lg:px-0">
          <InlineErrorBanner
            message={actionError}
            onDismiss={() => setActionError(null)}
          />
        </div>
      )}

      {/* Quiet Top Bar + [2D Replay | Match Analysis] Toggle (Desktop lg+, or mobile Analysis mode) */}
      <div
        className={`no-print shrink-0 ${
          casterMode ? "hidden" : isReplayMode ? "hidden lg:flex" : "flex flex-col md:flex-row"
        } flex-wrap md:items-center justify-between gap-2.5 rounded-lg border border-white/10 bg-[#101214] px-3.5 py-2`}
      >
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 min-w-0">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            {onBackToLibrary && (
              <button
                type="button"
                onClick={onBackToLibrary}
                className="no-print min-h-[44px] sm:min-h-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-white/10 bg-[#08090a] text-xs text-slate-300 hover:text-white shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Matches
              </button>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h1 className="text-sm font-semibold text-slate-100 whitespace-nowrap">
                  {getTacticalMapById(replay.meta.mapId)?.displayName ?? replay.meta.mapName}
                </h1>
                <span className="px-1.5 py-0.5 rounded bg-white/5 text-[11px] text-slate-300 whitespace-nowrap">
                  {formatModeLabel(replay.meta.mode)}
                </span>
                {replay.meta.roomType === "ranked" ? (
                  <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 font-mono text-[10px] uppercase text-amber-300 whitespace-nowrap">
                    RANKED
                  </span>
                ) : replay.meta.roomType === "custom" ? (
                  <span className="px-1.5 py-0.5 rounded bg-prism/15 border border-prism/30 font-mono text-[10px] uppercase text-prism-soft whitespace-nowrap">
                    CUSTOM ROOM
                  </span>
                ) : null}
                {(summary.qualityFlags ?? []).map((f) => (
                  <span
                    key={f}
                    className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 font-mono text-[10px] uppercase text-amber-200 whitespace-nowrap"
                  >
                    {f.replace(/_/g, " ")}
                  </span>
                ))}
                {summary.flagOverride === "keep" && (
                  <span className="px-1.5 py-0.5 rounded bg-prism/15 border border-prism/35 font-mono text-[10px] uppercase text-prism-hi whitespace-nowrap">
                    KEPT
                  </span>
                )}
                {summary.isFlagged &&
                  (!authEnabled ||
                    Boolean(profile?.isPlatformAdmin) ||
                    activeTeam?.role === "captain" ||
                    activeTeam?.role === "coach") && (
                    <button
                      type="button"
                      disabled={keepingScrim}
                      onClick={async () => {
                        setKeepingScrim(true);
                        setActionError(null);
                        try {
                          await patchReplay(replayId, { flagOverride: "keep" });
                          invalidateClientCache("all");
                          setDetail((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  summary: { ...prev.summary, flagOverride: "keep", isFlagged: false },
                                  metaRow: { ...prev.metaRow, flagOverride: "keep", isFlagged: false },
                                }
                              : prev,
                          );
                          pushToast("Match marked as kept scrim");
                        } catch (err) {
                          setActionError(
                            err instanceof Error ? err.message : "Failed to update match flag",
                          );
                        } finally {
                          setKeepingScrim(false);
                        }
                      }}
                      className="px-2 py-0.5 rounded border border-prism/40 bg-prism/15 hover:bg-prism/25 disabled:opacity-50 text-[10px] font-medium text-prism-hi whitespace-nowrap"
                    >
                      {keepingScrim ? "Saving..." : "Keep as Scrim"}
                    </button>
                  )}
                <span className="font-mono text-xs tabular-nums text-slate-400 whitespace-nowrap">
                  <span className="text-prism font-semibold">{replay.meta.finalScore[usTeam]}</span>–
                  <span className="text-rose-400 font-semibold">{replay.meta.finalScore[oppTeam]}</span>
                </span>
                {(() => {
                  const povDisplayCount = Math.max(
                    povs.length,
                    replay.meta.povPlayerIds.length,
                  );
                  if (povDisplayCount < 2 && !(povs.length > 0 && povs.some((p) => p.uploadedByName))) {
                    return null;
                  }
                  const tooltip = povs
                    .map(
                      (p, idx) =>
                        `POV ${idx + 1}: ${p.filename ?? p.sha256.slice(0, 8)}${p.uploadedByName ? ` (by ${p.uploadedByName})` : ""}`,
                    )
                    .join("\n");
                  return (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono cursor-help whitespace-nowrap ${
                        povDisplayCount >= 2
                          ? "bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 font-semibold"
                          : "bg-prism/15 text-prism-soft"
                      }`}
                      title={tooltip || undefined}
                    >
                      {povDisplayCount >= 2
                        ? `${povDisplayCount} POV Full-Vision`
                        : `${povDisplayCount} POV`}
                    </span>
                  );
                })()}
              </div>
              <div className="text-[11px] text-slate-400 truncate" title={summary.filename}>
                {replay.meta.recordedAt
                  ? new Date(replay.meta.recordedAt).toLocaleString(undefined, {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })
                  : "Scrim Replay"}{" "}
                · {replay.players.filter((p) => !p.isSpectator).length} players
                {summary.uploadedByName ? ` · Imported by ${summary.uploadedByName}` : ""}
              </div>
            </div>
          </div>
          {onSelectReplay && switcherReplays.length > 0 && (
            <div className="w-full min-w-0 sm:w-auto sm:max-w-[270px]">
              <PrismSelect
                aria-label="Switch match"
                value={replayId}
                onChange={(e) => {
                  if (e.target.value && e.target.value !== replayId) {
                    onSelectReplay(e.target.value);
                  }
                }}
                className="no-print w-full min-w-0 min-h-[44px] sm:min-h-0 rounded border border-white/10 bg-[#08090a] px-2.5 py-1.5 text-xs text-slate-200"
                title="Switch directly to another match"
              >
                {switcherReplays.map((r) => {
                  const dt = r.recordedAt
                    ? new Date(r.recordedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })
                    : "";
                  return (
                    <option key={r.id} value={r.id}>
                      {getTacticalMapById(r.mapId)?.displayName ?? r.mapName} · {formatModeLabel(r.mode)} · {formatReplayOptionScore(r)}
                      {r.roomType ? ` (${r.roomType}${dt ? ` · ${dt}` : ""})` : dt ? ` (${dt})` : ""}
                    </option>
                  );
                })}
              </PrismSelect>
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 no-print w-full md:w-auto">
          {analyticsLoading && <UpdatingBadge label="Hydrating analytics..." />}
          {busyGhost && <UpdatingBadge label="Loading ghost..." />}
          {/* Segmented View Toggle */}
          <div className="grid grid-cols-2 sm:inline-flex items-center rounded-md border border-white/10 bg-[#08090a] p-1 sm:p-0.5 text-sm sm:text-xs gap-1 sm:gap-0 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setViewMode("replay")}
              className={`min-h-[38px] h-[38px] sm:h-8 sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 rounded font-medium transition-colors whitespace-nowrap ${
                viewMode === "replay"
                  ? "bg-white/10 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Play className="w-3.5 h-3.5 text-prism" />
              2D Replay
            </button>
            <button
              type="button"
              onClick={() => setViewMode("analysis")}
              className={`min-h-[38px] h-[38px] sm:h-8 sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 rounded font-medium transition-colors whitespace-nowrap ${
                viewMode === "analysis"
                  ? "bg-white/10 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <BarChart2 className="w-3.5 h-3.5 text-amber-400" />
              <span className="sm:hidden">Analysis</span>
              <span className="hidden sm:inline">Match Analysis &amp; Debrief</span>
            </button>
          </div>

          {viewMode === "replay" && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs w-full sm:w-auto">
              <div className="flex items-center gap-1.5 min-w-0">
                <Ghost className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <PrismSelect
                  aria-label="Ghost comparison match"
                  value={ghostReplayId}
                  onChange={(e) => void handleSelectGhost(e.target.value)}
                  className="w-full min-h-[38px] h-[38px] sm:h-8 sm:min-h-0 rounded-md border border-white/10 bg-[#08090a] px-2 text-sm sm:text-xs text-slate-200 sm:max-w-[145px]"
                >
                  <option value="">Ghost: None</option>
                  {compatibleComparisonReplays.map((r) => (
                    <option key={r.id} value={r.id}>
                      {getTacticalMapById(r.mapId)?.displayName ?? r.mapName} ({formatReplayOptionScore(r)})
                    </option>
                  ))}
                </PrismSelect>
              </div>
              <div className="flex items-center gap-1.5 min-w-0">
                <Layers className="w-3.5 h-3.5 text-ink-3 shrink-0" />
                <PrismSelect
                  aria-label="Playbook strat overlay"
                  data-testid="strat-overlay-select"
                  value={selectedStratId}
                  onChange={(e) => setSelectedStratId(e.target.value)}
                  className="w-full min-h-[38px] h-[38px] sm:h-8 sm:min-h-0 rounded-md border border-white/10 bg-[#08090a] px-2 text-sm sm:text-xs text-slate-200 sm:max-w-[145px]"
                  title="Strat vs. Reality: overlay a saved Playbook strat synced to round time"
                >
                  <option value="">Strat: None</option>
                  {mapStrats.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.title}
                    </option>
                  ))}
                </PrismSelect>
              </div>
              <button
                type="button"
                data-testid="toggle-inspector-drawer"
                onClick={() => setInspectorOpen((o) => !o)}
                className={`min-h-[38px] h-[38px] sm:h-8 sm:min-h-0 inline-flex items-center justify-center gap-1.5 rounded-md border px-2.5 text-sm sm:text-xs font-medium transition-colors whitespace-nowrap ${
                  inspectorOpen
                    ? "border-prism/60 bg-prism/15 text-prism-hi"
                    : "border-white/10 bg-[#08090a] text-slate-200 hover:border-white/25"
                }`}
              >
                {inspectorOpen ? (
                  <PanelRightClose className="w-3.5 h-3.5 text-prism" />
                ) : (
                  <PanelRightOpen className="w-3.5 h-3.5 text-prism" />
                )}
                Inspector
              </button>
            </div>
          )}

          {/* Tier 3 Quick Tools: Ask PRISM Copilot, Scout Card Studio, Broadcast Caster Radar */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              data-testid="open-ask-prism-btn"
              onClick={() => setCopilotOpen(true)}
              className="min-h-[38px] h-[38px] sm:h-8 sm:min-h-0 inline-flex items-center gap-1.5 rounded-[6px] border border-white/[0.10] bg-canvas hover:bg-raised hover:border-prism/40 px-2.5 text-xs font-medium text-bone whitespace-nowrap transition-colors"
              title="Ask PRISM Tactical Copilot (telemetry-grounded Q&A)"
            >
              <Bot className="w-3.5 h-3.5 text-prism" />
              Ask PRISM
            </button>
            <button
              type="button"
              data-testid="open-scout-card-btn"
              onClick={() => setScoutCardOpen(true)}
              className="min-h-[38px] h-[38px] sm:h-8 sm:min-h-0 inline-flex items-center gap-1.5 rounded-[6px] border border-white/[0.10] bg-canvas hover:bg-raised hover:border-prism/40 px-2.5 text-xs font-medium text-ink-2 hover:text-bone whitespace-nowrap transition-colors"
              title="Generate 16:9 Match Card or 4:5 Player Flex Card PNG"
            >
              <Sparkles className="w-3.5 h-3.5 text-ink-2" />
              Scout Card
            </button>
            {onToggleCasterMode && (
              <button
                type="button"
                data-testid="toggle-caster-mode-btn"
                onClick={() => onToggleCasterMode(true)}
                className="min-h-[38px] h-[38px] sm:h-8 sm:min-h-0 inline-flex items-center gap-1.5 rounded-[6px] border border-white/[0.10] bg-canvas hover:bg-raised hover:border-prism/40 px-2.5 text-xs font-medium text-ink-2 hover:text-bone whitespace-nowrap transition-colors"
                title="Open clean full-bleed OBS / Streamer Caster Radar (?caster=1)"
              >
                <Tv className="w-3.5 h-3.5 text-ink-2" />
                Caster
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Advanced 2-Point Calibrator Modal/Drawer (Developer role only) */}
      {isDeveloper && showCalibrator && (
        <MapCalibrator
          mapId={replay.meta.mapId}
          replay={replay}
          initialCalibration={calibration}
          initialImageUrl={userImageUrl}
          onSaved={(cal, imgUrl) => {
            setCalibration(cal);
            if (imgUrl) setUserImageUrl(imgUrl);
          }}
          onClose={() => setShowCalibrator(false)}
        />
      )}

      {/* + POV Merge Dialog */}
      {showMergeModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="merge-pov-dialog-title"
          className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyMerge) setShowMergeModal(false);
          }}
        >
          <div className="w-full sm:max-w-xl rounded-t-[14px] sm:rounded-lg border border-prism/40 bg-[#101214] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-4 space-y-3 text-xs shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <h3 id="merge-pov-dialog-title" className="font-semibold text-slate-100">
                Merge Secondary POV Recording
              </h3>
              <button
                type="button"
                disabled={busyMerge}
                onClick={() => setShowMergeModal(false)}
                aria-label="Close merge POV dialog"
                className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center rounded p-1 text-slate-400 hover:text-white disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              Select another {getTacticalMapById(replay.meta.mapId)?.displayName ?? replay.meta.mapName}{" "}
              ({formatModeLabel(replay.meta.mode)}) match or upload a teammate&apos;s `.bin` from the same game.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <PrismSelect
                  aria-label="Select library replay to merge"
                  value={mergeSecondaryId}
                  onChange={(e) => setMergeSecondaryId(e.target.value)}
                  className="flex-1 min-w-0 min-h-[44px] sm:min-h-0 rounded border border-white/10 bg-[#08090a] px-2 py-1.5 text-slate-200"
                >
                  <option value="">
                    {compatibleComparisonReplays.length > 0
                      ? "Pick matching map/mode replay..."
                      : "No other matching map/mode replays"}
                  </option>
                  {compatibleComparisonReplays.map((r) => (
                    <option key={r.id} value={r.id}>
                      {getTacticalMapById(r.mapId)?.displayName ?? r.mapName} · {formatReplayOptionScore(r)}
                    </option>
                  ))}
                </PrismSelect>
                <button
                  type="button"
                  disabled={busyMerge || !mergeSecondaryId}
                  onClick={() => void handleMergeById()}
                  className="min-h-[44px] sm:min-h-0 px-3 py-1.5 rounded bg-prism text-slate-950 font-semibold disabled:opacity-50"
                >
                  Merge
                </button>
              </div>
              <label className="min-h-[44px] sm:min-h-0 flex items-center justify-center gap-2 rounded border border-dashed border-white/15 bg-[#08090a] px-3 py-1.5 cursor-pointer hover:border-prism/50">
                <Upload className="w-3.5 h-3.5 text-prism" />
                <span className="text-slate-300">Or upload teammate .bin</span>
                <input
                  type="file"
                  accept=".bin,application/octet-stream"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleMergeFile(f);
                  }}
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 1: FULL-WIDTH BROADCAST HUD + COLLAPSIBLE INSPECTOR DRAWER */}
      {isReplayMode && (
        <div className="relative flex flex-col flex-1 min-h-0 overflow-hidden space-y-0 lg:space-y-2 max-w-full lg:overflow-x-clip">
          {!casterMode && liveBroadcastHud && broadcastIndex && (
            <div className="shrink-0">
              <BroadcastTopBar
                snapshots={broadcastSnapshots}
                orderedPlayers={orderedBroadcastPlayers}
                liveHud={liveBroadcastHud}
                timeMs={timeMs}
                liveStartMs={replay.meta.liveStartMs ?? 0}
                targetScore={broadcastIndex.matchTargetScore}
                modeLabel={formatModeLabel(replay.meta.mode)}
                usTeam={usTeam}
                swapTeams={swapTeams}
                selectedPlayerId={selectedPlayerId}
                onSelectPlayer={(pid) => setSelectedPlayerId(pid)}
                usLabel={usTeamLabel}
                oppLabel={oppTeamLabel}
              />
            </div>
          )}

          <div
            className={
              !casterMode && inspectorOpen
                ? "flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_390px] xl:grid-cols-[minmax(0,1fr)_430px] gap-0 lg:gap-3 lg:items-stretch"
                : "flex-1 min-h-0 flex flex-col w-full"
            }
          >
            <div className="min-w-0 w-full flex-1 min-h-0 flex flex-col">
              <ReplayCanvas
                replayId={replayId}
                fillMobileViewport
                mobileOverflowSlot={mobileReplayOverflow}
                orderedBroadcastPlayers={orderedBroadcastPlayers}
                liveHudOverride={liveBroadcastHud}
                targetScore={broadcastIndex?.matchTargetScore ?? 250}
                modeLabel={formatModeLabel(replay.meta.mode)}
                usTeamName={usTeamLabel}
                oppTeamName={oppTeamLabel}
                usLogoUrl={activeTeam?.logoUrl ?? null}
                fullscreenRequestNonce={fsRequestNonce}
                replay={replay}
                ghostReplay={ghostReplay}
                ghostFocusTeam={ghostFocusTeam}
                stratOverlay={selectedStrat}
                casterMode={casterMode}
                casterChroma={casterChroma}
                calibration={calibration}
                userImageUrl={userImageUrl}
                annotations={annotations}
                rotations={analytics?.hardpoint?.rotations}
                utilityEvents={utilityAnalysis?.events}
                timeMs={timeMs}
                onTimeChange={setTimeMs}
                focusTeam={usTeam}
                focusedPlayerId={followedPlayerId}
                onFocusPlayerChange={setFollowedPlayerId}
                selectedPlayerId={selectedPlayerId}
                selectedDisplaySlot={
                  selectedPlayerId
                    ? orderedBroadcastPlayers.slotByPlayerId.get(selectedPlayerId)
                    : undefined
                }
                onSelectPlayer={setSelectedPlayerId}
                broadcastSnapshots={broadcastSnapshots}
                hideInternalScoreboard={casterMode || Boolean(liveBroadcastHud && broadcastIndex)}
                swapTeams={swapTeams}
                onSwapTeamsChange={setSwapTeams}
                gunfightStatsByPlayer={gunfightStatsByPlayer}
                onCreateAnnotation={handleCreateAnnotation}
                onDeleteAnnotation={handleDeleteAnnotation}
                onClearRoundAnnotations={handleClearRoundAnnotations}
                onCalibrationSaved={(cal, imgUrl) => {
                  setCalibration(cal);
                  if (imgUrl) setUserImageUrl(imgUrl);
                  if (replay?.meta?.mapId) {
                    setMemoryCache(`map-detail:${replay.meta.mapId}`, {
                      calibration: cal,
                      userImageUrl: imgUrl ?? userImageUrl,
                    });
                  }
                }}
                onOpenCalibrator={isDeveloper ? () => setShowCalibrator((v) => !v) : undefined}
                allowMapAlign={isDeveloper}
                showDeveloperInfo={isDeveloper}
                onOpenMergePov={() => setShowMergeModal((v) => !v)}
                initialFilmRoomId={initialFilmRoomId}
                filmRoomUserName={profile?.displayName || activeTeam?.name || "Coach"}
                isActive={isActive}
              />

              {/* Collapsible GSN Map Control Strip (Desktop lg+) */}
              {!casterMode && analytics?.mapControl?.hasAxis && (
                <div className="hidden lg:block shrink-0 mt-1.5 rounded-lg border border-white/10 bg-[#101214] overflow-hidden text-xs">
                  <button
                    type="button"
                    onClick={() => setMapControlOpen((o) => !o)}
                    className="w-full px-3.5 py-1.5 flex items-center justify-between hover:bg-white/[0.03] transition-colors"
                  >
                    <div className="flex items-center gap-3 font-mono">
                      <span className="text-[11px] text-[#a0a6b2]">
                        {mapControlOpen ? "▼" : "▶"} Map Control
                      </span>
                      <span className="text-prism font-semibold tabular-nums">
                        Us {analytics.mapControl.teamSharePct[usTeam]}%
                      </span>
                      <span className="text-slate-500">vs</span>
                      <span className="text-rose-400 font-semibold tabular-nums">
                        Opp {analytics.mapControl.teamSharePct[oppTeam]}%
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                      &gt;50% Hold: {Math.round(analytics.mapControl.majorityHoldMs[usTeam] / 1000)}s vs {Math.round(analytics.mapControl.majorityHoldMs[oppTeam] / 1000)}s
                    </span>
                  </button>
                  {mapControlOpen && (
                    <div className="px-3.5 pb-3 pt-1 border-t border-white/10 grid grid-cols-1 md:grid-cols-3 gap-2.5">
                      {analytics.mapControl.thirds.map((th) => {
                        const usPct = usTeam === 0 ? th.team0ControlPct : th.team1ControlPct;
                        const oppPct = usTeam === 0 ? th.team1ControlPct : th.team0ControlPct;
                        const usAlive = usTeam === 0 ? th.team0AvgAlive : th.team1AvgAlive;
                        const oppAlive = usTeam === 0 ? th.team1AvgAlive : th.team0AvgAlive;
                        return (
                          <div key={th.zone} className="rounded border border-white/10 bg-[#08090a] p-2.5 space-y-1 font-mono">
                            <div className="flex justify-between text-[11px]">
                              <span className="text-slate-300 font-sans font-medium">{th.label}</span>
                              <span className="text-slate-400">
                                <span className="text-prism">{usPct}%</span> / <span className="text-rose-400">{oppPct}%</span>
                              </span>
                            </div>
                            <div className="h-1.5 w-full rounded bg-slate-800 overflow-hidden flex">
                              <div className="bg-prism" style={{ width: `${usPct}%` }} />
                              <div className="bg-rose-400" style={{ width: `${oppPct}%` }} />
                            </div>
                            <div className="text-[10px] text-slate-400">
                              Avg alive: {usAlive} vs {oppAlive}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Expanded Side-by-Side Inspector Panel (Desktop lg+) / Slide-up Bottom Sheet (Mobile <lg) */}
            {!casterMode && inspectorOpen && (
              <>
                <div
                  aria-hidden="true"
                  onClick={() => setInspectorOpen(false)}
                  className="fixed inset-0 z-[64] bg-black/60 backdrop-blur-[2px] lg:hidden"
                />
                <aside
                  role="dialog"
                  aria-modal="true"
                  aria-label="Match inspector"
                  data-testid="replay-inspector-drawer"
                  className="fixed inset-x-0 bottom-0 z-[65] h-[78dvh] rounded-t-[14px] border-t border-x border-white/15 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:static lg:inset-auto lg:z-auto lg:w-full lg:rounded-lg lg:border lg:h-full lg:min-h-0 lg:pb-0 bg-[#101214] overflow-hidden flex flex-col shadow-2xl"
                >
                  <div className="flex items-center justify-between px-3.5 py-2 border-b border-white/10 bg-[#08090a]">
                    <span className="text-[11px] font-medium text-[#f4f5f7]">
                      Match Inspector
                    </span>
                    <button
                      type="button"
                      onClick={() => setInspectorOpen(false)}
                      aria-label="Close inspector drawer"
                      className="min-w-[44px] min-h-[44px] lg:min-w-0 lg:min-h-0 inline-flex items-center justify-center p-1 rounded text-slate-400 hover:text-white hover:bg-white/5"
                    >
                      <X className="w-4 h-4 lg:w-3.5 lg:h-3.5" />
                    </button>
                  </div>
                  <div className={`grid ${isDeveloper ? "grid-cols-6" : "grid-cols-5"} border-b border-white/10 bg-[#08090a] text-[11px] font-medium`}>
                    {(
                      [
                        ["players", "Players", Users],
                        ["kills", "Kills", Crosshair],
                        ["zones", "Zones", Shield],
                        ["stuff", "Stuff", Flame],
                        ["notes", "Notes", FileText],
                        ...(isDeveloper ? [["forensics", "Bin", Cpu] as const] : []),
                      ] as const
                    ).map(([tabId, label, Icon]) => (
                      <button
                        key={tabId}
                        type="button"
                        onClick={() => setActiveTab(tabId)}
                        className={`min-h-[44px] lg:min-h-0 py-2.5 px-1 inline-flex items-center justify-center gap-1 border-b-2 transition-colors ${
                          activeTab === tabId
                            ? "border-prism text-white bg-[#101214]"
                            : "border-transparent text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        <Icon className="w-3 h-3" />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>

            <div className="p-3 overflow-y-auto flex-1 text-xs space-y-3">
              {/* TAB 1: PLAYERS */}
              {activeTab === "players" && (
                <div className="space-y-4">
                  {([usTeam, oppTeam] as const).map((team) => {
                    const isUs = team === usTeam;
                    const teamPlayers = replay.players.filter((p) => !p.isSpectator && p.team === team);
                    return (
                      <div key={team} className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-medium px-1">
                          <span className={isUs ? "text-prism" : "text-rose-400"}>
                            {isUs ? usTeamLabel : oppTeamLabel} ({replay.meta.finalScore[team]})
                          </span>
                          <span className="text-slate-400 font-mono">K / D / ADR</span>
                        </div>
                        <div className="divide-y divide-white/5 rounded-md border border-white/10 bg-[#08090a]">
                          {teamPlayers.length === 0 ? (
                            <div className="px-3 py-4 text-center text-[11px] text-slate-400">
                              No active players recorded on this side.
                            </div>
                          ) : teamPlayers.map((p) => {
                            const gf = gunfightByPlayer.get(p.id);
                            const isSelected = selectedPlayerId === p.id;
                            const isFocused = followedPlayerId === p.id;
                            return (
                              <div
                                key={p.id}
                                className={`flex items-center justify-between gap-1.5 px-2.5 py-2 transition-colors ${
                                  isFocused
                                    ? "bg-amber-500/10"
                                    : isSelected
                                      ? "bg-white/[0.04]"
                                      : "hover:bg-white/[0.03]"
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => setSelectedPlayerId(p.id)}
                                  title="Select player card in HUD"
                                  className="min-w-0 flex-1 text-left"
                                >
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className={`w-2 h-2 rounded-full shrink-0 ${
                                        isUs ? "bg-prism" : "bg-rose-400"
                                      }`}
                                    />
                                    <span className="font-medium text-slate-100 truncate">{p.ign}</span>
                                    {p.isPov && (
                                      <span className="px-1 rounded bg-white/10 text-[9px] font-mono text-slate-300">
                                        POV
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10px] text-slate-400 pl-3.5 mt-0.5 flex flex-wrap items-center gap-x-1.5">
                                    {(playerWeaponsMap.get(p.id)?.length ?? 0) > 0 && (
                                      <span className="text-slate-300 font-medium">
                                        {playerWeaponsMap.get(p.id)!.join(" · ")}
                                      </span>
                                    )}
                                    <span className="text-slate-400 font-mono">
                                      · {gf?.trades ?? 0}T / {gf?.untradedIsolatedDeaths ?? 0}U
                                    </span>
                                  </div>
                                  {((isDeveloper &&
                                    (p.profile?.deviceModel ||
                                      (p.profile?.accountBind && p.profile.accountBind !== "none") ||
                                      p.profile?.minPingMs !== undefined)) ||
                                    p.movement ||
                                    (gf?.avgTtkMs !== null && gf?.avgTtkMs !== undefined)) && (
                                    <div className="text-[10px] text-slate-400 pl-3.5 mt-0.5 flex flex-wrap items-center gap-1 font-mono">
                                      {isDeveloper && p.profile?.accountBind && p.profile.accountBind !== "none" && (
                                        <span className="px-1 rounded bg-white/10 text-[9px] uppercase text-slate-300">
                                          {p.profile.accountBind === "facebook"
                                            ? "FB"
                                            : p.profile.accountBind === "garena"
                                              ? "Garena"
                                              : "Linked"}
                                        </span>
                                      )}
                                      {isDeveloper && p.profile?.deviceModel && (
                                        <span className="text-slate-400 truncate max-w-[115px]">
                                          {p.profile.deviceModel}
                                        </span>
                                      )}
                                      {isDeveloper && p.profile?.minPingMs !== undefined && (
                                        <span className="text-prism-soft/90">{p.profile.minPingMs}ms</span>
                                      )}
                                      {p.movement && (
                                        <span className="text-slate-400">
                                          {p.movement.slides}S/{p.movement.jumps}J
                                        </span>
                                      )}
                                      {gf?.avgTtkMs !== null && gf?.avgTtkMs !== undefined && (
                                        <span className="text-amber-300/90">
                                          {Math.round(gf.avgTtkMs)}ms TTK
                                          {gf.avgBulletsToKill ? ` · ${gf.avgBulletsToKill}B` : ""}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </button>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <div className="text-right font-mono tabular-nums">
                                    <div className="text-slate-200">
                                      {gf?.kills ?? p.stats.kills} / {gf?.deaths ?? p.stats.deaths}
                                    </div>
                                    <div className="text-[10px] text-slate-400">
                                      {gf?.adr ?? 0} ADR
                                      {(gf?.shotsHit ?? 0) > 0 && ` · ${gf!.shotsHit} hit (${gf!.headshotPct}%)`}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedPlayerId(p.id);
                                      setFollowedPlayerId((prev) => (prev === p.id ? null : p.id));
                                    }}
                                    aria-pressed={isFocused}
                                    aria-label={isFocused ? `Stop following ${p.ign}` : `Follow camera on ${p.ign}`}
                                    title={isFocused ? "Stop following player camera" : "Follow player camera in 2D replay"}
                                    className={`min-w-[44px] min-h-[44px] lg:min-w-[36px] lg:min-h-[36px] inline-flex items-center justify-center rounded-md border transition-colors ${
                                      isFocused
                                        ? "border-amber-400/60 bg-amber-500/20 text-amber-300"
                                        : "border-white/10 bg-[#101214] text-slate-400 hover:text-white hover:border-white/25"
                                    }`}
                                  >
                                    <Crosshair className="w-4 h-4 lg:w-3.5 lg:h-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* TAB 2: KILLS */}
              {activeTab === "kills" && (
                <div className="space-y-2">
                  <div className="text-[11px] font-mono text-slate-400">
                    Kill Feed ({killEvents.length}) · click to watch
                  </div>
                  {killEvents.length === 0 ? (
                    <div className="rounded border border-white/10 bg-[#08090a] px-3 py-5 text-center text-slate-400">
                      No eliminations recorded in this replay yet.
                    </div>
                  ) : (
                    killEvents.map((ev, idx) => {
                      const killer = ev.actorId ? playerMap.get(ev.actorId) : undefined;
                      const victim = ev.targetId ? playerMap.get(ev.targetId) : undefined;
                      const wName = ev.weaponId ? lookupWeapon(ev.weaponId).name : null;
                      const vHeld = (ev.data as { victimHeldWeaponId?: number } | undefined)?.victimHeldWeaponId;
                      const vMelee = vHeld ? lookupWeapon(vHeld).category === "Melee" : false;
                      const gfLog = (analytics?.gunfights?.gunfightLogs ?? []).find(
                        (g) =>
                          g.tMs === ev.tMs &&
                          g.killerId === ev.actorId &&
                          g.victimId === ev.targetId,
                      );
                      return (
                        <button
                          key={`${ev.tMs}-${idx}`}
                          type="button"
                          onClick={() => jumpFromInspector(ev.tMs - 800)}
                          className="w-full min-h-[44px] lg:min-h-0 rounded border border-white/10 bg-[#08090a] px-2.5 py-1.5 hover:border-prism/50 text-left space-y-1"
                        >
                          <div className="flex items-center justify-between gap-1.5 min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                                {formatClockMs(ev.tMs)}
                              </span>
                              <span className={`truncate font-medium ${killer?.team === usTeam ? "text-prism" : "text-rose-400"}`}>
                                {killer?.ign ?? "?"}
                              </span>
                              <span className="text-slate-400">›</span>
                              <span className={`truncate font-medium ${victim?.team === usTeam ? "text-prism" : "text-rose-400"}`}>
                                {victim?.ign ?? "?"}
                              </span>
                              {wName && <span className="text-[10px] font-mono text-slate-400 truncate">({wName})</span>}
                              {vMelee && <span className="text-[10px] font-mono text-amber-300">no gun</span>}
                            </div>
                          </div>
                          {gfLog && (
                            <div className="flex flex-wrap items-center gap-1.5 pl-10 text-[10px] font-mono text-slate-400">
                              {gfLog.bulletsHit > 0 && (
                                <span className="text-slate-300">{gfLog.bulletsHit}B hit</span>
                              )}
                              {gfLog.headshots > 0 && (
                                <span className="px-1 rounded bg-amber-500/20 text-amber-300">
                                  {gfLog.headshots} HS
                                </span>
                              )}
                              {gfLog.ttkMs !== null && (
                                <span className="text-prism-soft">{Math.round(gfLog.ttkMs)}ms</span>
                              )}
                              {gfLog.distanceM !== null && (
                                <span>{gfLog.distanceM.toFixed(1)}m</span>
                              )}
                              {gfLog.killerStance && gfLog.killerStance !== "stand" && (
                                <span className="uppercase text-sky-300">{gfLog.killerStance}</span>
                              )}
                            </div>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              )}

              {/* TAB 3: ZONES */}
              {activeTab === "zones" && (
                <div className="space-y-2.5">
                  {!analytics?.hardpoint && !analytics?.snd && !analytics?.control ? (
                    <div className="rounded border border-white/10 bg-[#08090a] px-3 py-5 text-center text-slate-400">
                      No hill rotations or round objective segments extracted for this mode.
                    </div>
                  ) : null}
                  {analytics?.hardpoint && (
                    <div className="space-y-2">
                      <div className="rounded border border-white/10 bg-[#08090a] p-2.5 flex justify-between font-mono tabular-nums text-[11px]">
                        <span>
                          Hill Time:{" "}
                          <span className="text-prism">{Math.round(analytics.hardpoint.totalHillTimeMs[usTeam] / 1000)}s</span>
                          {" vs "}
                          <span className="text-rose-400">{Math.round(analytics.hardpoint.totalHillTimeMs[oppTeam] / 1000)}s</span>
                        </span>
                        <span className="text-amber-300">
                          Contested {Math.round(analytics.hardpoint.totalContestedMs / 1000)}s
                        </span>
                      </div>
                      {analytics.hardpoint.rotations.map((rot) => (
                        <button
                          key={rot.rotationIndex}
                          type="button"
                          onClick={() => jumpFromInspector(rot.unlockMs)}
                          className="w-full min-h-[44px] lg:min-h-0 text-left rounded border border-white/10 bg-[#08090a] p-2.5 hover:border-prism/50 space-y-1"
                        >
                          <div className="flex justify-between font-mono">
                            <span className="font-semibold text-slate-100">
                              {rot.label} (Cycle {rot.cycle})
                            </span>
                            <span className="text-slate-400">{formatClockMs(rot.unlockMs)}</span>
                          </div>
                          <div className="flex justify-between font-mono tabular-nums text-[11px] text-slate-400">
                            <span>
                              Pts: <span className="text-prism">{rot.pointsScored[usTeam]}</span>–
                              <span className="text-rose-400">{rot.pointsScored[oppTeam]}</span>
                            </span>
                            <span>
                              Spawns:{" "}
                              {rot.spawnsHeldTeam !== null
                                ? rot.spawnsHeldTeam === usTeam
                                  ? usTeamLabel
                                  : oppTeamLabel
                                : "Split"}
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                  {analytics?.snd &&
                    analytics.snd.rounds.map((rnd) => (
                      <button
                        key={rnd.index}
                        type="button"
                        onClick={() => jumpFromInspector(rnd.startMs)}
                        className="w-full min-h-[44px] lg:min-h-0 text-left rounded border border-white/10 bg-[#08090a] p-2.5 hover:border-prism/50 space-y-1"
                      >
                        <div className="flex justify-between font-mono">
                          <span className="font-semibold text-slate-100">
                            {rnd.label} · {rnd.outcome}
                          </span>
                          <span className={rnd.winnerTeam === usTeam ? "text-prism" : "text-rose-400"}>
                            {rnd.winnerTeam !== undefined
                              ? rnd.winnerTeam === usTeam
                                ? `${usTeamLabel} Win`
                                : `${oppTeamLabel} Win`
                              : "—"}
                          </span>
                        </div>
                        {rnd.firstBlood && (
                          <div className="text-[11px] text-slate-400">
                            FB: {rnd.firstBlood.killerIgn} → {rnd.firstBlood.victimIgn}
                          </div>
                        )}
                      </button>
                    ))}
                  {analytics?.control &&
                    analytics.control.rounds.map((rnd) => (
                      <button
                        key={rnd.index}
                        type="button"
                        onClick={() => jumpFromInspector(rnd.startMs)}
                        className="w-full min-h-[44px] lg:min-h-0 text-left rounded border border-white/10 bg-[#08090a] p-2.5 hover:border-prism/50 space-y-1"
                      >
                        <div className="flex justify-between font-mono">
                          <span className="font-semibold text-slate-100">
                            {rnd.label} · {rnd.winCondition}
                          </span>
                          <span className="text-slate-400">
                            Lives{" "}
                            <span className="text-prism">{rnd.livesRemaining[usTeam]}</span>–
                            <span className="text-rose-400">{rnd.livesRemaining[oppTeam]}</span>
                          </span>
                        </div>
                      </button>
                    ))}
                </div>
              )}

              {/* TAB 4: STUFF (UTILITY & LOADOUTS) */}
              {activeTab === "stuff" && (
                <div className="space-y-3">
                  {!utilityAnalysis ? (
                    <div className="text-slate-400 py-4 text-center">No utility events extracted.</div>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        {utilityAnalysis.teams.map((t) => (
                          <div key={t.team} className="rounded border border-white/10 bg-[#08090a] p-2 font-mono">
                            <div className={`text-[11px] font-semibold ${t.team === usTeam ? "text-prism" : "text-rose-400"}`}>
                              {t.team === usTeam ? usTeamLabel : oppTeamLabel} · {t.pressurePct}% eff
                            </div>
                            <div className="text-[10px] text-slate-400 tabular-nums mt-0.5">
                              {t.direct}✓ · {t.pressure}~ · {t.wasted}✗ · {t.trophyIntercepts} Trophy
                            </div>
                          </div>
                        ))}
                      </div>

                      {utilityAnalysis.players.length > 0 && (
                        <div className="rounded border border-white/10 bg-[#08090a] p-2 space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-200">
                            <span>Prop Summary (Util · Op · Streaks)</span>
                            <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-400">
                              L+T+
                              <Shield className="w-2.5 h-2.5 text-amber-300" aria-label="Trophy" /> / Op / SS
                            </span>
                          </div>
                          <div className="space-y-1 max-h-40 overflow-y-auto pr-1 font-mono text-[10px] tabular-nums">
                            {[...utilityAnalysis.players]
                              .sort(
                                (a, b) =>
                                  (b.propScore ?? 0) - (a.propScore ?? 0) ||
                                  (b.lethalTacticalTotal ?? b.throwsTotal) - (a.lethalTacticalTotal ?? a.throwsTotal),
                              )
                              .map((ps) => (
                                <div key={ps.playerId} className="flex items-center justify-between gap-2 text-slate-300">
                                  <span className={`font-sans truncate ${ps.team === usTeam ? "text-prism-soft" : "text-rose-300"}`}>
                                    {ps.ign}
                                  </span>
                                  <span className="shrink-0 text-slate-400">
                                    ×{ps.lethalTacticalTotal ?? ps.lethals + ps.smokes + ps.tacticals + ps.trophies} · Op×
                                    {ps.operatorActivations ?? ps.operators} · SS×{ps.scorestreaks}
                                  </span>
                                </div>
                              ))}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap gap-1 text-[11px]">
                        {(
                          [
                            ["all", "All"],
                            ["t0", "Us"],
                            ["t1", "Opponent"],
                            ["wasted", "In the void"],
                          ] as const
                        ).map(([f, lbl]) => (
                          <button
                            key={f}
                            type="button"
                            onClick={() => setStuffFilter(f)}
                            className={`min-h-[36px] lg:min-h-0 px-2.5 py-1 rounded border ${
                              stuffFilter === f
                                ? "border-prism/50 bg-prism/15 text-prism-hi"
                                : "border-white/10 bg-[#08090a] text-slate-400"
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>

                      <div className="space-y-1">
                        {filteredStuffEvents.length === 0 ? (
                          <div className="rounded border border-white/10 bg-[#08090a] px-3 py-4 text-center text-slate-400">
                            No utility events match this filter.
                          </div>
                        ) : (
                          <>
                            {(showAllStuff ? filteredStuffEvents : filteredStuffEvents.slice(0, 60)).map((ev) => (
                              <button
                                key={`${ev.objectId}-${ev.spawnMs}`}
                                type="button"
                                onClick={() => jumpFromInspector(ev.spawnMs)}
                                className="w-full min-h-[44px] lg:min-h-0 flex items-center justify-between rounded border border-white/10 bg-[#08090a] px-2.5 py-1.5 hover:border-prism/50 text-left"
                              >
                                <div className="min-w-0 pr-2">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className={`inline-flex items-center font-mono text-[10px] ${
                                        ev.impact === "Direct"
                                          ? "text-emerald-400"
                                          : ev.impact === "Pressure"
                                            ? "text-prism-soft"
                                            : ev.impact === "Intercepted"
                                              ? "text-amber-300"
                                              : "text-rose-400"
                                      }`}
                                    >
                                      {ev.impact === "Direct" ? (
                                        "✓"
                                      ) : ev.impact === "Pressure" ? (
                                        "~"
                                      ) : ev.impact === "Intercepted" ? (
                                        <Shield className="w-3 h-3" aria-label="Intercepted by Trophy" />
                                      ) : (
                                        "✗"
                                      )}
                                    </span>
                                    <span className="text-slate-200 font-medium truncate">
                                      {ev.ownerIgn ?? "Player"} · {ev.itemName}
                                    </span>
                                  </div>
                                  <div className="text-[10px] text-slate-400 truncate">{ev.impactReason}</div>
                                </div>
                                <span className="font-mono tabular-nums text-slate-400 text-[11px] shrink-0">
                                  {formatClockMs(ev.spawnMs)}
                                </span>
                              </button>
                            ))}
                            {filteredStuffEvents.length > 60 && (
                              <div className="flex items-center justify-between pt-1 text-[11px] text-slate-400">
                                <span>
                                  Showing {showAllStuff ? filteredStuffEvents.length : 60} of {filteredStuffEvents.length}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setShowAllStuff((v) => !v)}
                                  className="text-prism hover:underline font-medium"
                                >
                                  {showAllStuff ? "Show fewer" : "Show all"}
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* TAB 5: NOTES */}
              {activeTab === "notes" && (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <textarea
                      aria-label="Match notes"
                      rows={3}
                      value={notesDraft}
                      onChange={(e) => setNotesDraft(e.target.value)}
                      placeholder="Match takeaways, spawn fixes, mid-round calls..."
                      className="w-full rounded border border-white/10 bg-[#08090a] p-2 text-xs text-slate-200"
                    />
                    <button
                      type="button"
                      disabled={savingNotes}
                      onClick={() => void handleSaveNotes()}
                      className="min-h-[44px] lg:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-prism text-slate-950 font-semibold hover:bg-prism-soft disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingNotes ? "Saving..." : "Save Match Notes"}
                    </button>
                  </div>

                  <div className="pt-2 border-t border-white/10 space-y-1.5">
                    <div className="text-[11px] font-mono text-slate-400">
                      Timestamped Notes &amp; Drawings ({annotations.length})
                    </div>
                    {annotations.length === 0 ? (
                      <div className="rounded border border-white/10 bg-[#08090a] px-3 py-4 text-center text-slate-400">
                        No drawings or timestamped notes yet. Open Draw on the map to sketch plays and save them here.
                      </div>
                    ) : (
                      annotations.map((ann) => (
                        <div
                          key={ann.id}
                          className="flex items-center justify-between rounded border border-white/10 bg-[#08090a] px-2.5 py-1.5"
                        >
                          <button
                            type="button"
                            onClick={() => ann.tMs !== null && jumpFromInspector(ann.tMs)}
                            className="flex items-center gap-2 text-left min-w-0 flex-1 min-h-[36px] lg:min-h-0"
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: ann.color ?? "#ef4444" }}
                            />
                            <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="truncate text-slate-200">
                              {ann.label ?? `${ann.roundLabel ? `${ann.roundLabel} · ` : ""}${ann.kind}`}
                            </span>
                            {ann.tMs !== null && (
                              <span className="font-mono text-prism shrink-0">
                                {formatClockMs(ann.tMs)}
                              </span>
                            )}
                          </button>
                          <div className="flex items-center gap-1 ml-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleRenameAnnotation(ann)}
                              aria-label={`Edit annotation ${ann.id}`}
                              title="Edit note label"
                              className="min-w-[36px] min-h-[36px] lg:min-w-0 lg:min-h-0 inline-flex items-center justify-center rounded p-1 text-slate-400 hover:text-prism-soft"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteAnnotation(ann.id)}
                              aria-label={`Delete annotation ${ann.id}`}
                              className="min-w-[36px] min-h-[36px] lg:min-w-0 lg:min-h-0 inline-flex items-center justify-center rounded p-1 text-slate-400 hover:text-rose-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                  {(povs.length > 0 || summary.uploadedByName) && (
                    <div className="pt-3 border-t border-white/10 space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-300">
                        Import &amp; POV Sources
                      </div>
                      {summary.uploadedByName && (
                        <div className="text-[11px] text-slate-400">
                          Match imported by <span className="text-slate-200">{summary.uploadedByName}</span>
                        </div>
                      )}
                      {povs.length > 0 && (
                        <div className="space-y-1">
                          {povs.map((p, idx) => (
                            <div
                              key={p.id}
                              className="rounded border border-white/[0.08] bg-[#08090a] px-2.5 py-1.5 text-[11px] flex flex-wrap items-center justify-between gap-2"
                            >
                              <span className="font-mono text-slate-300 truncate max-w-[180px]" title={p.filename ?? p.sha256}>
                                POV {idx + 1}: {p.filename ?? p.sha256.slice(0, 10)}
                              </span>
                              {p.uploadedByName && (
                                <span className="text-[10px] text-[#a0a6b2]">by {p.uploadedByName}</span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 6: BIN FORENSICS */}
              {activeTab === "forensics" && (
                <div className="space-y-3" data-testid="bin-forensics-tab">
                  <div className="text-[11px] font-mono text-slate-400">
                    Native `.bin` Forensic Telemetry (offline decoded)
                  </div>

                  {/* Stream & Opcode Census */}
                  <div className="rounded border border-white/10 bg-[#08090a] p-2.5 space-y-1.5 font-mono text-[10px]">
                    <div className="text-slate-200 font-sans font-semibold text-[11px]">
                      Stream &amp; Opcode Census
                    </div>
                    <div className="grid grid-cols-2 gap-1 text-slate-400">
                      <div>
                        Format: <span className="text-slate-200">v{replay.meta.formatVersion} · 20 Hz</span>
                      </div>
                      <div>
                        Ticks: <span className="text-slate-200">{replay.ticks.length}</span>
                      </div>
                      {replay.forensics && (
                        <>
                          <div>
                            Chunks: <span className="text-slate-200">{replay.forensics.chunkCount}</span>
                          </div>
                          <div>
                            Packets: <span className="text-slate-200">{replay.forensics.totalSubpackets}</span>
                          </div>
                          <div>
                            0x07 Spawns: <span className="text-prism-soft">{replay.forensics.nativeSpawnCount}</span>
                          </div>
                          <div>
                            0x06 Hits: <span className="text-amber-300">{replay.forensics.damageHitCount}</span>
                          </div>
                          <div>
                            0x13 Equip: <span className="text-slate-200">{replay.forensics.equipmentUpdateCount}</span>
                          </div>
                          <div>
                            Header: <span className="text-slate-200">{replay.forensics.headerBytes}B</span>
                          </div>
                        </>
                      )}
                    </div>
                    {replay.forensics?.serverToken && (
                      <div className="text-slate-400 truncate">
                        Server: {replay.forensics.serverToken}
                      </div>
                    )}
                  </div>

                  {/* Lobby Hardware & Profile Intel */}
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-200">
                      Lobby Hardware &amp; Account Profiles
                    </div>
                    {replay.players
                      .filter((p) => !p.isSpectator)
                      .map((p) => {
                        const prof = p.profile;
                        const mov = p.movement;
                        const mastery = prof?.weaponMastery
                          ? lookupWeapon(prof.weaponMastery.weaponId).name
                          : null;
                        return (
                          <div
                            key={p.id}
                            className="rounded border border-white/10 bg-[#08090a] p-2 space-y-1 text-[10px]"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className={`font-semibold truncate ${
                                    p.team === usTeam ? "text-prism-soft" : "text-rose-300"
                                  }`}
                                >
                                  {p.ign}
                                </span>
                                {prof?.clan && (
                                  <span className="text-slate-400 font-mono">[{prof.clan}]</span>
                                )}
                              </div>
                              <div className="flex items-center gap-1 shrink-0 font-mono">
                                {prof?.accountBind && (
                                  <span className="px-1 rounded bg-white/10 uppercase text-[9px] text-slate-300">
                                    {prof.accountBind === "facebook" ? "FB" : prof.accountBind}
                                  </span>
                                )}
                                {prof?.mpRankPoints !== undefined && (
                                  <span className="text-amber-300">{prof.mpRankPoints} RP</span>
                                )}
                              </div>
                            </div>
                            <div className="font-mono text-slate-400 flex flex-wrap gap-x-2 gap-y-0.5">
                              <span>{prof?.deviceModel ?? "Unknown Device"}</span>
                              {prof?.osVersion && <span>· {prof.osVersion}</span>}
                              {prof?.gpu && <span>· {prof.gpu}</span>}
                              {prof?.networkType && <span>· {prof.networkType}</span>}
                              {prof?.minPingMs !== undefined && (
                                <span className="text-prism-soft">{prof.minPingMs}ms ping</span>
                              )}
                            </div>
                            {(mov || mastery || prof?.level) && (
                              <div className="font-mono text-slate-400 flex flex-wrap gap-x-2">
                                {prof?.level && <span>Lv.{prof.level}</span>}
                                {mastery && (
                                  <span className="text-slate-300">
                                    Mastery: {prof?.weaponMastery?.customName || mastery}
                                  </span>
                                )}
                                {mov && (
                                  <span>
                                    {mov.slides} SLD · {mov.jumps} JMP · {mov.prones} PRN · {Math.round(mov.distanceM)}m
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>

                  {/* Gunsmith Loadout Presets (0x3e) */}
                  {replay.loadoutPresets && replay.loadoutPresets.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-200">
                        Gunsmith Loadouts &amp; Attachments ({replay.loadoutPresets.length})
                      </div>
                      <div className="space-y-1 max-h-56 overflow-y-auto">
                        {(showAllLoadouts
                          ? replay.loadoutPresets
                          : replay.loadoutPresets.slice(0, 20)
                        ).map((lp, idx) => {
                          const owner = playerMap.get(lp.playerId);
                          const primary = lp.primaryId ? lookupWeapon(lp.primaryId).name : null;
                          return (
                            <div
                              key={`${lp.playerId}-${lp.slot}-${idx}`}
                              className="rounded border border-white/10 bg-[#08090a] px-2 py-1.5 text-[10px] font-mono"
                            >
                              <div className="flex justify-between text-slate-200">
                                <span className="truncate font-sans font-medium">
                                  {owner?.ign ?? lp.playerId} · #{lp.slot + 1} {lp.name}
                                </span>
                                {primary && <span className="text-prism-soft">{primary}</span>}
                              </div>
                              {lp.attachmentIds.length > 0 && (
                                <div className="text-slate-400 truncate">
                                  Attachments: {lp.attachmentIds.join(", ")}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      {replay.loadoutPresets.length > 20 && (
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span>
                            Showing {showAllLoadouts ? replay.loadoutPresets.length : 20} of {replay.loadoutPresets.length}
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowAllLoadouts((v) => !v)}
                            className="text-prism hover:underline font-medium"
                          >
                            {showAllLoadouts ? "Show fewer" : "Show all"}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
              </div>
              </aside>
            </>
          )}
          </div>
        </div>
      )}

      {/* VIEW 2: FULL-WIDTH MATCH ANALYSIS & DEBRIEF */}
      {!casterMode && viewMode === "analysis" && (
        <div className={debrief ? "has-print-report" : ""}>
        <div className="print-screen-view space-y-4">
          {analyticsLoading && !debrief ? (
            <div className="rounded-lg border border-white/10 bg-[#101214] p-6 space-y-4">
              <div className="flex items-center gap-2 text-xs font-medium text-prism-soft">
                <Loader2 className="w-4 h-4 animate-spin" />
                Computing post-match debrief &amp; ratings...
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <SkeletonBlock className="h-24 w-full" />
                <SkeletonBlock className="h-24 w-full" />
                <SkeletonBlock className="h-24 w-full" />
              </div>
              <SkeletonBlock className="h-44 w-full" />
            </div>
          ) : !debrief ? (
            <div className="rounded-lg border border-white/10 bg-[#101214] p-8 text-center text-sm text-slate-400">
              Match debrief analysis unavailable.
            </div>
          ) : (
            <>
              <div className="print-card flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#101214] p-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-100">{debrief.headline}</h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Automated post-match debrief · {debrief.nextSessionGoal}
                  </p>
                </div>
                <div className="no-print grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 text-sm sm:text-xs w-full sm:w-auto">
                  <div className="col-span-2 sm:col-span-1">
                    <TeamSideSwitcher
                      focusSide={debriefSide}
                      focusTeamLabel={debrief.focusTeamLabel}
                      opponentTeamLabel={debrief.opponentTeamLabel}
                      onChangeSide={async (nextSide) => {
                        const prevSide = debriefSide;
                        setDebriefSide(nextSide);
                        setActionError(null);
                        try {
                          const res = await fetchReplayDebrief(replayId, { focusSide: nextSide });
                          if (res?.debrief) setDebrief(res.debrief);
                        } catch (err) {
                          setDebriefSide(prevSide);
                          setActionError(
                            err instanceof Error ? err.message : "Failed to switch debrief perspective",
                          );
                        }
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      setActionError(null);
                      try {
                        const md = await fetchReplayDebriefMarkdown(replayId, debrief.focusTeam, debriefSide);
                        const blob = new Blob([md], { type: "text/markdown" });
                        triggerBlobDownload(blob, `debrief-${replay.meta.mapId}-${replay.meta.mode}.md`);
                        pushToast("Downloaded match debrief Markdown");
                      } catch (err) {
                        setActionError(
                          err instanceof Error ? err.message : "Failed to export debrief Markdown",
                        );
                      }
                    }}
                    className="col-span-2 sm:col-span-1 min-h-[38px] h-[38px] sm:h-8 sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 rounded-md border border-white/10 bg-[#08090a] text-slate-200 hover:border-prism/50 font-medium"
                  >
                    <Download className="w-3.5 h-3.5 text-prism" />
                    Export Markdown
                  </button>
                  <button
                    type="button"
                    disabled={exportingPdf !== null}
                    onClick={() =>
                      void handleExportMatchPdf(
                        "one_page",
                        {
                          label: `${debrief.mapName}-${debrief.mode}`,
                          team: debrief.focusTeamLabel,
                          opp: debrief.opponentTeamLabel,
                          focusTeam: debrief.focusTeam,
                        },
                        "pdf",
                      )
                    }
                    className="min-h-[38px] h-[38px] sm:h-8 sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-2.5 rounded-md border border-prism/40 bg-prism/15 text-prism-hi hover:bg-prism/25 disabled:opacity-40 font-medium whitespace-nowrap"
                    title="Download dark 1-page A4 summary PDF"
                  >
                    <Printer className="w-3.5 h-3.5 text-prism-soft" />
                    {exportingPdf === "one_page:pdf" ? "Generating…" : "1-Page PDF"}
                  </button>
                  <button
                    type="button"
                    disabled={exportingPdf !== null}
                    onClick={() =>
                      void handleExportMatchPdf(
                        "full",
                        {
                          label: `${debrief.mapName}-${debrief.mode}`,
                          team: debrief.focusTeamLabel,
                          opp: debrief.opponentTeamLabel,
                          focusTeam: debrief.focusTeam,
                        },
                        "pdf",
                      )
                    }
                    className="min-h-[38px] h-[38px] sm:h-8 sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-2.5 rounded-md border border-white/10 bg-[#08090a] text-slate-200 hover:border-prism/40 disabled:opacity-40 font-medium whitespace-nowrap"
                    title="Download dark full match debrief PDF"
                  >
                    <Printer className="w-3.5 h-3.5 text-prism" />
                    {exportingPdf === "full:pdf" ? "Generating…" : "Full PDF"}
                  </button>
                  <button
                    type="button"
                    disabled={exportingPdf !== null}
                    onClick={() =>
                      void handleExportMatchPdf(
                        "one_page",
                        {
                          label: `${debrief.mapName}-${debrief.mode}`,
                          team: debrief.focusTeamLabel,
                          opp: debrief.opponentTeamLabel,
                          focusTeam: debrief.focusTeam,
                        },
                        "png",
                      )
                    }
                    className="min-h-[38px] h-[38px] sm:h-8 sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-2.5 rounded-md border border-sky-500/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25 disabled:opacity-40 font-medium whitespace-nowrap"
                    title="Download dark 2x retina 1-page summary PNG"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-sky-300" />
                    {exportingPdf === "one_page:png" ? "Rendering…" : "1-Page PNG"}
                  </button>
                  <button
                    type="button"
                    disabled={exportingPdf !== null}
                    onClick={() =>
                      void handleExportMatchPdf(
                        "full",
                        {
                          label: `${debrief.mapName}-${debrief.mode}`,
                          team: debrief.focusTeamLabel,
                          opp: debrief.opponentTeamLabel,
                          focusTeam: debrief.focusTeam,
                        },
                        "png",
                      )
                    }
                    className="min-h-[38px] h-[38px] sm:h-8 sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-2.5 rounded-md border border-white/10 bg-[#08090a] text-slate-200 hover:border-sky-500/40 disabled:opacity-40 font-medium whitespace-nowrap"
                    title="Download dark 2x retina full match report PNG"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-sky-400" />
                    {exportingPdf === "full:png" ? "Rendering…" : "Full PNG"}
                  </button>
                </div>
              </div>

              {debrief.teamBrief && <TeamBriefOverviewPanel teamBrief={debrief.teamBrief} />}

              {debrief.playerCards && debrief.playerCards.length > 0 && (
                <RosterDebriefGrid
                  cards={debrief.playerCards}
                  teamLabel={debrief.focusTeamLabel}
                  onWatchClip={(rid, tMs) => {
                    if (rid && rid !== replayId && onSelectReplay) {
                      onSelectReplay(rid);
                    } else {
                      watchAtTime(tMs);
                    }
                  }}
                />
              )}

              {/* Tier 2.1: Operator Skill & Scorestreak Economy Timeline ("Ult Tempo") */}
              <div className="rounded-lg border border-white/10 bg-[#101214] p-4 space-y-3 print-card">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Zap className="w-4 h-4 text-prism" />
                    <h3 className="text-sm font-semibold text-bone">
                      Operator &amp; Scorestreak Economy Timeline (Ult Tempo)
                    </h3>
                  </div>
                  <span className="text-[10px] text-slate-400 font-mono">
                    Click any marker to jump into 2D Replay
                  </span>
                </div>
                <UltEconomyTimeline
                  replay={replay}
                  focusTeam={usTeam}
                  usLabel={usTeamLabel}
                  oppLabel={oppTeamLabel}
                  onSeekMs={watchAtTime}
                />
              </div>

              {/* Tier 2.3: Crossfire, Pinch & Duo Synergy Matrix */}
              {matchCrossfire && (
                <div className="rounded-lg border border-white/10 bg-[#101214] p-4 print-card">
                  <DuoSynergyMatrix
                    duos={matchCrossfire.duos.filter((d) => d.team === usTeam)}
                    title={`Crossfire, Pinch & Duo Synergy — ${usTeamLabel}`}
                    subtitle="50°–140° pinch kills, trade reliability, and stacked-angle discipline in this map."
                    matchAnalysis={matchCrossfire}
                    focusTeam={usTeam}
                    onSeekMs={watchAtTime}
                  />
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 print:grid-cols-2 gap-4 text-xs">
                <div className="rounded-lg border border-white/10 bg-[#101214] p-4 space-y-2.5 print-card">
                  <div className="font-semibold text-prism">What Worked</div>
                  {debrief.whatWorked.map((w, i) => (
                    <div key={i} className="flex items-start justify-between gap-2 rounded border border-white/10 bg-[#08090a] p-2.5">
                      <div>
                        <div className="font-medium text-slate-100">{w.title}</div>
                        <div className="text-slate-400 mt-0.5">{w.detail}</div>
                      </div>
                      {w.tMs !== undefined && (
                        <button
                          type="button"
                          onClick={() => watchAtTime(w.tMs!)}
                          className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1 px-3 sm:px-2 py-1 rounded-md bg-prism/15 text-prism-soft font-mono text-xs sm:text-[11px] shrink-0"
                        >
                          <Play className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                          Watch
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <div className="rounded-lg border border-white/10 bg-[#101214] p-4 space-y-2.5 print-card">
                  <div className="font-semibold text-rose-400">To Fix Next</div>
                  {debrief.toFix.map((w, i) => (
                    <div key={i} className="flex items-start justify-between gap-2 rounded border border-white/10 bg-[#08090a] p-2.5">
                      <div>
                        <div className="font-medium text-slate-100">{w.title}</div>
                        <div className="text-slate-400 mt-0.5">{w.detail}</div>
                      </div>
                      {w.tMs !== undefined && (
                        <button
                          type="button"
                          onClick={() => watchAtTime(w.tMs!)}
                          className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1 px-3 sm:px-2 py-1 rounded-md bg-prism/15 text-prism-soft font-mono text-xs sm:text-[11px] shrink-0"
                        >
                          <Play className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                          Watch
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {debrief.keyMoments.length > 0 && (
                <div className="rounded-lg border border-white/10 bg-[#101214] p-4 space-y-2.5 text-xs print-section">
                  <div className="font-semibold text-slate-100">Key Turning Points</div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 print:grid-cols-2 gap-2.5">
                    {debrief.keyMoments.map((m, i) => (
                      <div key={i} className="flex items-center justify-between gap-2 rounded border border-white/10 bg-[#08090a] p-2.5">
                        <div className="min-w-0">
                          <div className="font-medium text-slate-100 truncate">
                            <span className="font-mono text-prism mr-1.5">[{m.timeLabel}]</span>
                            {m.title}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate mt-0.5">{m.detail}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => watchAtTime(m.tMs)}
                          className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1 px-3 sm:px-2 py-1 rounded-md bg-prism text-slate-950 font-semibold text-xs sm:text-[11px] shrink-0"
                        >
                          <Play className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                          Watch
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-lg border border-white/10 bg-[#101214] overflow-hidden text-xs print-section">
                <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
                  <span className="font-semibold text-slate-100 flex items-center gap-2">
                    <Award className="w-4 h-4 text-amber-400" />
                    Match Rating Leaderboard (1.00 = Lobby Avg)
                  </span>
                  <span className="text-[11px] text-slate-500">{debrief.ratingSummary.formulaDescription}</span>
                </div>
                <div className="sm:hidden divide-y divide-white/[0.06] no-print">
                  {debrief.ratingSummary.players.map((rp) => (
                    <div key={rp.playerId} className="px-3.5 py-2.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-[11px] text-slate-500 w-4 shrink-0">#{rp.rank}</span>
                          <span className={`font-medium truncate ${rp.team === usTeam ? "text-prism-soft" : "text-rose-300"}`}>
                            {rp.ign}
                          </span>
                        </div>
                        <span className="font-mono font-semibold text-white tabular-nums shrink-0">
                          {rp.rating.toFixed(2)}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5 pl-6 font-mono tabular-nums text-[11px]">
                        <div>
                          <div className="text-slate-500 font-sans">Eff K/D</div>
                          <div className="text-slate-200">{rp.effectiveKills}/{rp.deaths}</div>
                        </div>
                        <div>
                          <div className="text-slate-500 font-sans">Adj</div>
                          <div className="text-slate-300">{rp.adjustedKd.toFixed(2)}</div>
                        </div>
                        <div>
                          <div className="text-slate-500 font-sans">GF/Trd</div>
                          <div className="text-slate-300">{rp.components.gunfight.toFixed(1)}/{rp.components.trades.toFixed(1)}</div>
                        </div>
                        <div>
                          <div className="text-slate-500 font-sans">Obj/Util</div>
                          <div className="text-slate-300">{rp.components.objective.toFixed(1)}/{rp.components.utility.toFixed(1)}</div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="hidden sm:block print:block overflow-x-auto">
                  <table className="w-full text-left">
                    <thead className="border-b border-white/10 bg-[#08090a] text-slate-400">
                      <tr>
                        <th className="px-4 py-2 font-medium">#</th>
                        <th className="px-4 py-2 font-medium">Player</th>
                        <th className="px-4 py-2 text-right font-medium">Eff K / D</th>
                        <th className="px-4 py-2 text-right font-medium">Adj K/D</th>
                        <th className="px-4 py-2 text-right font-medium">Gunfight</th>
                        <th className="px-4 py-2 text-right font-medium">Trades</th>
                        <th className="px-4 py-2 text-right font-medium">Obj</th>
                        <th className="px-4 py-2 text-right font-medium">Utility</th>
                        <th className="px-4 py-2 text-right font-medium">Rating</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5 font-mono tabular-nums">
                      {debrief.ratingSummary.players.map((rp) => (
                        <tr key={rp.playerId} className="hover:bg-white/[0.02]">
                          <td className="px-4 py-2 text-slate-500">{rp.rank}</td>
                          <td className={`px-4 py-2 font-sans font-medium ${rp.team === usTeam ? "text-prism-soft" : "text-rose-300"}`}>
                            {rp.ign}
                          </td>
                          <td className="px-4 py-2 text-right text-slate-200">
                            {rp.effectiveKills} / {rp.deaths}
                          </td>
                          <td className="px-4 py-2 text-right text-slate-300">{rp.adjustedKd.toFixed(2)}</td>
                          <td className="px-4 py-2 text-right text-slate-400">{rp.components.gunfight.toFixed(2)}</td>
                          <td className="px-4 py-2 text-right text-slate-400">{rp.components.trades.toFixed(2)}</td>
                          <td className="px-4 py-2 text-right text-slate-400">{rp.components.objective.toFixed(2)}</td>
                          <td className="px-4 py-2 text-right text-slate-400">{rp.components.utility.toFixed(2)}</td>
                          <td className="px-4 py-2 text-right font-semibold text-white">{rp.rating.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {utilityAnalysis && (
                <div className="rounded-lg border border-white/10 bg-[#101214] overflow-hidden text-xs print-section">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-white/10">
                    <span className="font-semibold text-slate-100 flex items-center gap-2">
                      <Flame className="w-4 h-4 text-prism" />
                      Post-Game Prop, Utility &amp; Operator Usage
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {isDeveloper
                        ? "Decoded from 0x13 equip, 0x0140/0x02 projectiles & 110xx operator sessions"
                        : "Extracted from match equipment, projectile & operator telemetry"}
                    </span>
                  </div>
                  {utilityAnalysis.players.length === 0 ? (
                    <div className="px-4 py-4 text-slate-400 text-center">No per-player prop usage recorded.</div>
                  ) : (
                    <>
                    <div className="sm:hidden divide-y divide-white/[0.06] no-print">
                      {[...utilityAnalysis.players]
                        .sort(
                          (a, b) =>
                            (b.propScore ?? 0) - (a.propScore ?? 0) ||
                            (b.operatorActivations ?? b.operators) - (a.operatorActivations ?? a.operators),
                        )
                        .map((ps) => {
                          const ltTotal =
                            ps.lethalTacticalTotal ??
                            ps.lethals + ps.smokes + ps.tacticals + ps.trophies;
                          const opActs = ps.operatorActivations ?? ps.operators;
                          const opKills = ps.operatorKills ?? 0;
                          const ssKills = ps.scorestreakKills ?? 0;
                          const propScore = ps.propScore ?? 0;
                          return (
                            <div key={ps.playerId} className="px-3.5 py-2.5 space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className={`font-medium truncate ${ps.team === usTeam ? "text-prism-soft" : "text-rose-300"}`}>
                                  {ps.ign}
                                </span>
                                <span className="font-mono text-white font-semibold tabular-nums">
                                  Score {propScore}
                                </span>
                              </div>
                              <div className="grid grid-cols-3 gap-2 font-mono tabular-nums text-[11px] text-slate-300">
                                <div>
                                  <div className="text-slate-400 font-sans">Props</div>
                                  <div>×{ltTotal} ({ps.pressurePct}%)</div>
                                </div>
                                <div>
                                  <div className="text-slate-400 font-sans">Operator</div>
                                  <div>×{opActs}{opKills > 0 ? ` · ${opKills}K` : ""}</div>
                                </div>
                                <div>
                                  <div className="text-slate-400 font-sans">Streaks</div>
                                  <div>{ssKills > 0 ? `${ssKills}K` : "—"}</div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                    <div className="hidden sm:block print:block overflow-x-auto">
                      <table className="w-full text-left">
                        <thead className="border-b border-white/10 bg-[#08090a] text-slate-400">
                          <tr>
                            <th className="px-4 py-2 font-medium">Player</th>
                            <th className="px-4 py-2 text-right font-medium">Prop Score</th>
                            <th className="px-4 py-2 font-medium">Lethal / Tactical / Trophy</th>
                            <th className="px-4 py-2 font-medium">Operator Skill</th>
                            <th className="px-4 py-2 font-medium">Scorestreaks</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5 font-mono tabular-nums">
                          {[...utilityAnalysis.players]
                            .sort(
                              (a, b) =>
                                (b.propScore ?? 0) - (a.propScore ?? 0) ||
                                (b.operatorActivations ?? b.operators) - (a.operatorActivations ?? a.operators),
                            )
                            .map((ps) => {
                              const ltTotal =
                                ps.lethalTacticalTotal ??
                                ps.lethals + ps.smokes + ps.tacticals + ps.trophies;
                              const opActs = ps.operatorActivations ?? ps.operators;
                              const opKills = ps.operatorKills ?? 0;
                              const opNames = ps.operatorNames ?? [];
                              const ssKills = ps.scorestreakKills ?? 0;
                              const ssNames = ps.scorestreakNames ?? [];
                              const propScore = ps.propScore ?? 0;
                              return (
                                <tr key={ps.playerId} className="hover:bg-white/[0.02]">
                                  <td className="px-4 py-2">
                                    <span
                                      className={`font-sans font-medium ${
                                        ps.team === usTeam ? "text-prism-soft" : "text-rose-300"
                                      }`}
                                    >
                                      {ps.ign}
                                    </span>
                                  </td>
                                  <td className="px-4 py-2 text-right font-semibold text-white">{propScore}</td>
                                  <td className="px-4 py-2 text-slate-200">
                                    <span>×{ltTotal}</span>
                                    <span className="inline-flex items-center gap-1 text-slate-400 text-[11px] ml-2">
                                      ({ps.lethals}L · {ps.smokes + ps.tacticals}T · {ps.trophies}
                                      <Shield className="w-3 h-3 text-amber-300 inline" aria-label="Trophy" /> · {ps.pressurePct}% eff)
                                    </span>
                                  </td>
                                  <td className="px-4 py-2 text-slate-200">
                                    <span>×{opActs}</span>
                                    {opKills > 0 && (
                                      <span className="text-prism-soft text-[11px] ml-1.5">{opKills}K</span>
                                    )}
                                    {opNames.length > 0 && (
                                      <span className="text-slate-400 font-sans text-[11px] ml-2">
                                        {opNames.join(", ")}
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-4 py-2 text-slate-200">
                                    <span>×{ps.scorestreaks}</span>
                                    {ssKills > 0 && (
                                      <span className="text-amber-300 text-[11px] ml-1.5">{ssKills}K</span>
                                    )}
                                    {ssNames.length > 0 && (
                                      <span className="text-slate-400 font-sans text-[11px] ml-2">
                                        {ssNames.join(", ")}
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                        </tbody>
                      </table>
                    </div>
                    </>
                  )}
                </div>
              )}

              {/* Spawn Relay + Why You Died + 5v5 Matrix + Control Rounds */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                {analytics?.gunfights?.teams && analytics.gunfights.teams.length > 0 && (
                  <div className="rounded-lg border border-white/10 bg-[#101214] p-4 space-y-3">
                    <div className="font-semibold text-slate-100">
                      Why You Died &amp; Shot Precision{isDeveloper ? " (0x06)" : ""}
                    </div>
                    <div className="grid grid-cols-2 gap-2 font-mono">
                      {([usTeam, oppTeam] as const).map((t) => {
                        const ts = analytics.gunfights.teams[t];
                        if (!ts) return null;
                        const isUsCol = t === usTeam;
                        return (
                          <div key={t} className="rounded border border-white/10 bg-[#08090a] p-2.5 space-y-1">
                            <div className={isUsCol ? "text-prism font-semibold font-sans" : "text-rose-400 font-semibold font-sans"}>
                              {isUsCol ? usTeamLabel : oppTeamLabel}
                            </div>
                            <div className="text-[11px] text-slate-300">
                              Shots Hit: {ts.shotsHit ?? 0} · HS: {ts.headshotPct ?? 0}%
                            </div>
                            <div className="text-[11px] text-slate-400">
                              Weapon Dmg: {ts.weaponDamage ?? ts.damage} · Weak Esc: {ts.weakEscapes ?? 0}
                            </div>
                            {ts.whyYouDied && (
                              <div className="pt-1 border-t border-white/5 text-[10px] text-slate-400 space-y-0.5">
                                <div>Untraded (&gt;12m): <span className="text-rose-300">{ts.whyYouDied.alone}</span></div>
                                <div>Caught Sprinting: <span className="text-amber-300">{ts.whyYouDied.caughtSprinting}</span></div>
                                <div>Mate Near (No Trade): <span className="text-slate-200">{ts.whyYouDied.mateNearDidntTrade}</span></div>
                                <div>On Hill / Obj: <span className="text-prism-soft">{ts.whyYouDied.onObjective}</span></div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {analytics?.spawnRelay && (
                  <div className="rounded-lg border border-white/10 bg-[#101214] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-100">Spawn Relay BETA</span>
                      <span className="font-mono text-[11px] text-slate-400">
                        Spawn Favor: <span className="text-prism">{analytics.spawnRelay.spawnsFavorPct[usTeam]}%</span> vs{" "}
                        <span className="text-rose-400">{analytics.spawnRelay.spawnsFavorPct[oppTeam]}%</span>
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
                      <div className="rounded border border-white/10 bg-[#08090a] p-2">
                        <div className="text-slate-400 font-sans">Side Split</div>
                        <div className="text-slate-200 mt-0.5">
                          {analytics.spawnRelay.hasSplit ? `${analytics.spawnRelay.centroidSeparationM}m` : "Low (<30m)"}
                        </div>
                      </div>
                      <div className="rounded border border-white/10 bg-[#08090a] p-2">
                        <div className="text-slate-400 font-sans">Flips Held (Us/Opp)</div>
                        <div className="text-amber-300 mt-0.5">
                          {analytics.spawnRelay.teamHeldFlipCounts[usTeam]} / {analytics.spawnRelay.teamHeldFlipCounts[oppTeam]}
                        </div>
                      </div>
                      <div className="rounded border border-white/10 bg-[#08090a] p-2">
                        <div className="text-slate-400 font-sans">Flips Open (Us/Opp)</div>
                        <div className="text-slate-200 mt-0.5">
                          {analytics.spawnRelay.teamOpenFlipCounts[usTeam]} / {analytics.spawnRelay.teamOpenFlipCounts[oppTeam]}
                        </div>
                      </div>
                    </div>
                    {analytics.spawnRelay.flips.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="max-h-40 overflow-y-auto space-y-1 font-mono text-[11px]">
                          {(showAllFlips
                            ? analytics.spawnRelay.flips
                            : analytics.spawnRelay.flips.slice(0, 8)
                          ).map((fl, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => watchAtTime(fl.tMs)}
                              className="w-full flex items-center justify-between rounded border border-white/5 bg-[#08090a] px-2 py-1 hover:border-prism/40 text-left"
                            >
                              <span>
                                <span className="text-slate-400 mr-1.5">{formatClockMs(fl.tMs)}</span>
                                <span className={fl.team === usTeam ? "text-prism-soft" : "text-rose-300"}>{fl.playerIgn}</span>{" "}
                                ({fl.fromSide}→{fl.toSide})
                              </span>
                              <span className={fl.attribution === "held" ? "text-amber-300" : "text-slate-400"}>
                                {fl.attribution === "held" ? `held (${fl.anchorIgn ?? "anchor"})` : "open"}
                              </span>
                            </button>
                          ))}
                        </div>
                        {analytics.spawnRelay.flips.length > 8 && (
                          <div className="flex items-center justify-between text-[11px] text-slate-400">
                            <span>
                              Showing {showAllFlips ? analytics.spawnRelay.flips.length : 8} of {analytics.spawnRelay.flips.length} flips
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowAllFlips((v) => !v)}
                              className="text-prism hover:underline font-medium"
                            >
                              {showAllFlips ? "Show fewer" : "Show all"}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {analytics?.control && (
                  <div className="rounded-lg border border-white/10 bg-[#101214] p-4 space-y-2.5 lg:col-span-2">
                    <div className="font-semibold text-slate-100">Control Round &amp; Zone Capture Ledger</div>
                    <div className="sm:hidden divide-y divide-white/[0.06] font-mono text-[11px]">
                      {analytics.control.rounds.map((cr) => (
                        <div key={cr.index} className="py-2.5 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-200 font-semibold">
                              {cr.label} · ATK {cr.atkTeam === usTeam ? usTeamLabel : oppTeamLabel}
                            </span>
                            <span className="text-amber-300">{cr.winCondition}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-300">
                            <span className="inline-flex items-center gap-1">
                              Lives <span className="text-prism">{cr.livesRemaining[usTeam]}</span>
                              <Heart className="w-3 h-3 text-prism fill-current" aria-hidden="true" /> /{" "}
                              <span className="text-rose-400">{cr.livesRemaining[oppTeam]}</span>
                              <Heart className="w-3 h-3 text-rose-400 fill-current" aria-hidden="true" />
                            </span>
                            <span>A: {cr.zoneA.captured ? "Captured" : `${cr.zoneA.ticks}/3`}</span>
                            <span>B: {cr.zoneB.captured ? "Captured" : `${cr.zoneB.ticks}/3`}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="hidden sm:block overflow-x-auto">
                      <table className="w-full text-left font-mono text-[11px]">
                        <thead className="border-b border-white/10 bg-[#08090a] text-slate-400">
                          <tr>
                            <th className="px-3 py-1.5">Round</th>
                            <th className="px-3 py-1.5">ATK Side</th>
                            <th className="px-3 py-1.5">Outcome</th>
                            <th className="px-3 py-1.5">Lives Left (Us / Opp)</th>
                            <th className="px-3 py-1.5">Zone A</th>
                            <th className="px-3 py-1.5">Zone B</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                          {analytics.control.rounds.map((cr) => (
                            <tr key={cr.index} className="hover:bg-white/[0.02]">
                              <td className="px-3 py-1.5 text-slate-200">{cr.label}</td>
                              <td className={cr.atkTeam === usTeam ? "px-3 py-1.5 text-prism" : "px-3 py-1.5 text-rose-400"}>
                                {cr.atkTeam === usTeam ? usTeamLabel : oppTeamLabel}
                              </td>
                              <td className="px-3 py-1.5 text-amber-300">{cr.winCondition}</td>
                              <td className="px-3 py-1.5 text-slate-200">
                                <span className="inline-flex items-center gap-1">
                                  <span className="text-prism">{cr.livesRemaining[usTeam]}</span>
                                  <Heart className="w-3 h-3 text-prism fill-current" aria-hidden="true" />
                                  <span className="text-slate-500">/</span>
                                  <span className="text-rose-400">{cr.livesRemaining[oppTeam]}</span>
                                  <Heart className="w-3 h-3 text-rose-400 fill-current" aria-hidden="true" />
                                </span>
                              </td>
                              <td className="px-3 py-1.5 text-slate-300">
                                {cr.zoneA.captured ? "Captured" : `${cr.zoneA.ticks}/3 ticks`}
                              </td>
                              <td className="px-3 py-1.5 text-slate-300">
                                {cr.zoneB.captured ? "Captured" : `${cr.zoneB.ticks}/3 ticks`}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>

              {analytics?.coaching && (
                <CoachingInsightsPanel
                  coaching={analytics.coaching}
                  usTeam={usTeam}
                  onWatchAtTime={watchAtTime}
                />
              )}
            </>
          )}
        </div>
        {debrief && (
          <DebriefPrintReport
            preset={pdfPreset}
            kind="match"
            matchDebrief={debrief}
            utilityAnalysis={utilityAnalysis}
          />
        )}
        <PngChunksModal chunks={pngChunks} onClose={() => setPngChunks(null)} />
        </div>
      )}

      <ScoutCardModal
        open={scoutCardOpen}
        replay={replay}
        focusTeam={usTeam}
        usTeamName={usTeamLabel}
        oppTeamName={oppTeamLabel}
        debrief={debrief}
        rating={analytics?.rating ?? null}
        onClose={() => setScoutCardOpen(false)}
      />

      <AskPrismDrawer
        open={copilotOpen}
        replay={replay}
        focusTeam={usTeam}
        usLabel={usTeamLabel}
        oppLabel={oppTeamLabel}
        debrief={debrief}
        onJumpToMs={(tMs) => {
          setCopilotOpen(false);
          watchAtTime(tMs);
        }}
        onClose={() => setCopilotOpen(false)}
      />
    </div>
  );
};
