import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  analyzeCrossfires,
  analyzeDuelForensics,
  applyAffine,
  buildHeatmap,
  detectTurningPoints,
  inverseAffine,
  inverseSmoothWarp,
  projectWithSmoothWarp,
  type AffineMatrix,
  type DuelForensicsReport,
  type HardpointRotationAnalysis,
  type HeatmapKind,
  type PixelPoint2D,
  type TurningPointItem,
  type WorldPoint2D,
} from "@codm/analytics";
import {
  generateSchematicSvg,
  getTacticalMapById,
  listTacticalMaps,
  resolveTacticalMapForReplay,
} from "@codm/maps";
import { lookupWeapon, type MatchReplayV1, type TeamId } from "@codm/replay-parser";
import {
  Camera,
  Crosshair,
  Eye,
  EyeOff,
  Film,
  Flame,
  Heart,
  HelpCircle,
  Layers,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Pencil,
  Play,
  Plus,
  Radio,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  Target,
  Tv,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  ReplayAudioEngine,
  type ReplayAudioSettings,
} from "../lib/replayAudio";
import {
  saveMapCalibration,
  uploadMapImage,
  type AnnotationGeometry,
  type AnnotationRecord,
  type MapCalibrationRecord,
  type StratRecord,
  type ZoneOverride,
} from "../lib/api";
import { DuelRewindCard } from "./DuelRewindCard";
import {
  drawElevationTriangle,
  drawKnifeBadge,
  drawSpawnMarker,
  drawUtilityEffect,
  type UtilityImpactBadge,
} from "../lib/canvasIcons";
import {
  buildFilmRoomShareUrl,
  createFilmRoomSession,
  generateFilmRoomCode,
  sanitizeFilmRoomCode,
  type FilmRoomLaserEvent,
  type FilmRoomParticipant,
  type FilmRoomPingEvent,
  type FilmRoomRole,
  type FilmRoomSession,
  type FilmRoomStrokeItem,
} from "../lib/filmRoom";
import { ClipExportModal, type ClipExportInitialRange } from "./ClipExportModal";
import { FilmRoomBar } from "./FilmRoomBar";
import { TurningPointsStrip } from "./TurningPointsStrip";
import type { ClipFramingConfig, ClipLabelMode } from "../lib/clipExporter";
import {
  adjustAffineMatrix,
  buildSmoothMotionTracks,
  evaluateBulletTracersAtTime,
  evaluateSmoothFrame,
  extractSmoothTrails,
  formatClockMs,
  formatSignedMatchClockMs,
  resolveActiveRoundAtTime,
  resolveBombStateAtTime,
  resolveLiveMatchHudAtTime,
  type LiveMatchHudState,
  screenDeltaToBaseOffset,
  type SmoothedEntityFrame,
} from "../lib/telemetry";
import type { BroadcastPlayerSnapshot } from "../lib/broadcastHud";
import { loadMapImageWithFallback } from "../lib/mapAssets";
import {
  clampCamera,
  computeDoubleTapZoom,
  computePinchCamera,
  computeZoomAtPoint,
  type Point2D,
  type ReplayCameraState,
} from "../lib/replayCamera";
import { CompactSelectedPlayerStrip, SelectedPlayerCard } from "./broadcast/SelectedPlayerCard";
import { SpectatorHudBar } from "./broadcast/SpectatorHudBar";
import {
  buildChamferedZonePolygon,
  canonicalHillZoneId,
  extractZonePolygonFromImage,
  pointInZoneShape,
  resolveHillZoneOverride,
  type ZonePoint2D,
} from "../lib/zoneShapes";
import { MapAlignOverlay } from "./MapAlignOverlay";
import { MobileSheet } from "./MotionPrimitives";
import { ReplayLegendPopover } from "./ReplayLegendPopover";
import { TelestratorToolbar, TELESTRATOR_COLORS, type DrawToolMode } from "./TelestratorToolbar";
import { TimelineScrubber } from "./TimelineScrubber";
import { PrismSelect } from "./PrismSelect";

export type MapLayerMode = "v2" | "v1" | "tactical" | "ingame" | "blueprint" | "local_image" | "svg" | "schematic";

export interface LocalDraftStroke {
  id: string;
  color: string;
  geometry: AnnotationGeometry;
  persistedId?: string;
}

export interface ReplayCanvasHandle {
  enterFullscreen: () => void;
  toggleFullscreen: () => void;
  exportSnapshotPng: () => void;
  togglePlay: () => void;
  setPlaying: (playing: boolean) => void;
  resetCamera: () => void;
}

export interface ReplayCanvasProps {
  replayId?: string;
  replay: MatchReplayV1;
  ghostReplay?: MatchReplayV1 | null;
  ghostFocusTeam?: TeamId;
  calibration?: MapCalibrationRecord | null;
  userImageUrl?: string | null;
  annotations?: AnnotationRecord[];
  rotations?: HardpointRotationAnalysis[];
  utilityEvents?: UtilityImpactBadge[];
  timeMs: number;
  onTimeChange: (nextMs: number) => void;
  focusTeam?: TeamId;
  focusedPlayerId?: string | null;
  onFocusPlayerChange?: (playerId: string | null) => void;
  selectedPlayerId?: string | null;
  selectedDisplaySlot?: number;
  onSelectPlayer?: (playerId: string | null) => void;
  broadcastSnapshots?: Map<string, BroadcastPlayerSnapshot>;
  hideInternalScoreboard?: boolean;
  previewMode?: boolean;
  autoPlay?: boolean;
  loop?: boolean;
  initialSpeed?: number;
  onPlayingChange?: (playing: boolean) => void;
  swapTeams?: boolean;
  onSwapTeamsChange?: (next: boolean) => void;
  onCreateAnnotation?: (payload: {
    roundLabel: string | null;
    tMs: number;
    kind: "stroke" | "arrow" | "circle" | "pin";
    geometry: AnnotationGeometry;
    label?: string | null;
    color: string;
  }) => Promise<AnnotationRecord | void> | void;
  onDeleteAnnotation?: (annotationId: string) => Promise<void> | void;
  onClearRoundAnnotations?: (annotationIds: string[]) => Promise<void> | void;
  onCalibrationSaved?: (cal: MapCalibrationRecord, newImageUrl: string | null) => void;
  onOpenMergePov?: () => void;
  onOpenCalibrator?: () => void;
  allowMapAlign?: boolean;
  showDeveloperInfo?: boolean;
  onShareTimestamp?: (tMs: number) => void;
  fillMobileViewport?: boolean;
  mobileOverflowSlot?: React.ReactNode;
  orderedBroadcastPlayers?: { us: string[]; opp: string[] };
  liveHudOverride?: LiveMatchHudState | null;
  targetScore?: number;
  modeLabel?: string;
  usTeamName?: string;
  oppTeamName?: string;
  usLogoUrl?: string | null;
  oppLogoUrl?: string | null;
  stratOverlay?: StratRecord | null;
  casterMode?: boolean;
  casterChroma?: boolean;
  fullscreenRequestNonce?: number;
  initialFilmRoomId?: string | null;
  filmRoomUserName?: string;
  isActive?: boolean;
  gunfightStatsByPlayer?: Map<
    string,
    {
      shotsHit: number;
      headshotPct: number;
      avgBulletsToKill: number;
      avgTtkMs: number;
      kills: number;
      deaths: number;
    }
  >;
}

const VALID_PLAYBACK_SPEEDS = new Set([0.25, 0.5, 0.75, 1, 1.5, 2, 4, 8]);
const SPEED_STORAGE_KEY = "codm_replay_speed_v1";

function loadInitialPlaybackSpeed(): number {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const raw = window.localStorage.getItem(SPEED_STORAGE_KEY);
      if (raw !== null) {
        const parsed = Number(raw);
        if (VALID_PLAYBACK_SPEEDS.has(parsed)) return parsed;
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return 0.75;
}

const STANCE_SHORT_LABEL: Record<string, string> = {
  slide: "SLD",
  jump: "JMP",
  prone: "PRN",
  crouch: "CRC",
  mantle: "MNT",
};

interface CameraState {
  zoom: number;
  panX: number;
  panY: number;
}

const DEFAULT_TEAM_PALETTE: Record<
  TeamId,
  { fill: string; stroke: string; trail: string; cone: string; hex: string }
> = {
  0: {
    fill: "#d4ff3b",
    stroke: "#ccfbf1",
    trail: "rgba(212, 255, 59, 0.45)",
    cone: "rgba(212, 255, 59, 0.19)",
    hex: "#d4ff3b",
  },
  1: {
    fill: "#ef4444",
    stroke: "#fee2e2",
    trail: "rgba(239, 68, 68, 0.45)",
    cone: "rgba(239, 68, 68, 0.19)",
    hex: "#ef4444",
  },
};

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  headLen = 10,
): void {
  const angle = Math.atan2(toY - fromY, toX - fromX);
  ctx.beginPath();
  ctx.moveTo(toX, toY);
  ctx.lineTo(
    toX - headLen * Math.cos(angle - Math.PI / 6),
    toY - headLen * Math.sin(angle - Math.PI / 6),
  );
  ctx.moveTo(toX, toY);
  ctx.lineTo(
    toX - headLen * Math.cos(angle + Math.PI / 6),
    toY - headLen * Math.sin(angle + Math.PI / 6),
  );
  ctx.stroke();
}

function pointToSegmentDist(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function lowerBoundByTime<T extends { tMs: number }>(items: readonly T[], minMs: number): number {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (items[mid].tMs < minMs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function truncateIgn(ign: string, maxLen = 14): string {
  return ign.length > maxLen ? `${ign.slice(0, maxLen - 1)}…` : ign;
}

function readInitialCleanFeed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return new URLSearchParams(window.location.search).get("clean") === "1";
  } catch {
    return false;
  }
}

type ActivePopover = "none" | "layers" | "map" | "draw" | "audio" | "legend";

export const ReplayCanvas = React.forwardRef<ReplayCanvasHandle, ReplayCanvasProps>(({
  replayId,
  replay,
  ghostReplay = null,
  ghostFocusTeam,
  calibration = null,
  userImageUrl = null,
  annotations = [],
  rotations,
  utilityEvents,
  timeMs,
  onTimeChange,
  focusTeam = 0,
  focusedPlayerId,
  onFocusPlayerChange,
  selectedPlayerId,
  selectedDisplaySlot,
  onSelectPlayer,
  broadcastSnapshots,
  hideInternalScoreboard = false,
  previewMode = false,
  autoPlay = false,
  loop = false,
  initialSpeed,
  onPlayingChange,
  swapTeams: swapTeamsProp,
  onSwapTeamsChange,
  onCreateAnnotation,
  onDeleteAnnotation,
  onClearRoundAnnotations,
  onCalibrationSaved,
  onOpenMergePov,
  onOpenCalibrator,
  allowMapAlign = true,
  showDeveloperInfo = false,
  onShareTimestamp,
  fillMobileViewport = false,
  mobileOverflowSlot,
  orderedBroadcastPlayers,
  liveHudOverride,
  targetScore = 250,
  modeLabel = "Match",
  usTeamName = "Us",
  oppTeamName = "Opponent",
  usLogoUrl = null,
  oppLogoUrl = null,
  fullscreenRequestNonce = 0,
  initialFilmRoomId = null,
  filmRoomUserName = "Coach",
  isActive = true,
  gunfightStatsByPlayer,
  stratOverlay = null,
  casterMode = false,
  casterChroma = false,
}, ref) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageDimsRef = useRef<{ w: number; h: number }>({ w: 960, h: 660 });
  const copiedLinkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deletingIdsRef = useRef<Set<string>>(new Set());
  const [activeDuel, setActiveDuel] = useState<DuelForensicsReport | null>(null);
  const [duelLooping, setDuelLooping] = useState(false);
  const duelLoopRangeRef = useRef<{ startMs: number; endMs: number } | null>(null);

  const [playing, setPlaying] = useState(() => {
    if (!autoPlay) return false;
    try {
      if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        return false;
      }
    } catch {
      // Ignore matchMedia issues
    }
    return true;
  });
  const [speed, setSpeed] = useState<number>(() =>
    initialSpeed !== undefined && VALID_PLAYBACK_SPEEDS.has(initialSpeed)
      ? initialSpeed
      : loadInitialPlaybackSpeed(),
  );
  const onPlayingChangeRef = useRef(onPlayingChange);
  onPlayingChangeRef.current = onPlayingChange;
  useEffect(() => {
    onPlayingChangeRef.current?.(playing);
  }, [playing]);
  const handleSpeedChange = useCallback((nextSpeed: number) => {
    setSpeed(nextSpeed);
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        window.localStorage.setItem(SPEED_STORAGE_KEY, String(nextSpeed));
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const audioEngineRef = useRef<ReplayAudioEngine | null>(null);
  if (!audioEngineRef.current) {
    audioEngineRef.current = new ReplayAudioEngine();
  }
  useEffect(() => {
    const engine = audioEngineRef.current;
    return () => {
      engine?.dispose();
      audioEngineRef.current = null;
      if (copiedLinkTimerRef.current) {
        clearTimeout(copiedLinkTimerRef.current);
        copiedLinkTimerRef.current = null;
      }
    };
  }, []);

  const [audioSettings, setAudioSettings] = useState<ReplayAudioSettings>(() =>
    audioEngineRef.current!.getSettings(),
  );
  const updateAudioSettings = useCallback((patch: Partial<ReplayAudioSettings>) => {
    if (!audioEngineRef.current) return;
    setAudioSettings(audioEngineRef.current.updateSettings(patch));
  }, []);
  const latestEntitiesRef = useRef<SmoothedEntityFrame[]>([]);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [cleanFeed, setCleanFeed] = useState<boolean>(readInitialCleanFeed);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [bgLoading, setBgLoading] = useState(false);
  const [alignError, setAlignError] = useState<string | null>(null);
  const [telestratorError, setTelestratorError] = useState<string | null>(null);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);

  // Unified mutually exclusive popover state
  const [activePopover, setActivePopover] = useState<ActivePopover>("none");
  const showMapMenu = activePopover === "map";
  const showLayersMenu = activePopover === "layers";
  const showDrawMenu = activePopover === "draw";
  const showAudioMenu = activePopover === "audio";
  const showLegend = activePopover === "legend";
  const setShowMapMenu = useCallback(
    (u: boolean | ((p: boolean) => boolean)) =>
      setActivePopover((cur) => {
        const next = typeof u === "function" ? u(cur === "map") : u;
        return next ? "map" : cur === "map" ? "none" : cur;
      }),
    [],
  );
  const setShowLayersMenu = useCallback(
    (u: boolean | ((p: boolean) => boolean)) =>
      setActivePopover((cur) => {
        const next = typeof u === "function" ? u(cur === "layers") : u;
        return next ? "layers" : cur === "layers" ? "none" : cur;
      }),
    [],
  );
  const setShowDrawMenu = useCallback(
    (u: boolean | ((p: boolean) => boolean)) =>
      setActivePopover((cur) => {
        const next = typeof u === "function" ? u(cur === "draw") : u;
        return next ? "draw" : cur === "draw" ? "none" : cur;
      }),
    [],
  );
  const setShowAudioMenu = useCallback(
    (u: boolean | ((p: boolean) => boolean)) =>
      setActivePopover((cur) => {
        const next = typeof u === "function" ? u(cur === "audio") : u;
        return next ? "audio" : cur === "audio" ? "none" : cur;
      }),
    [],
  );
  const setShowLegend = useCallback(
    (u: boolean | ((p: boolean) => boolean)) =>
      setActivePopover((cur) => {
        const next = typeof u === "function" ? u(cur === "legend") : u;
        return next ? "legend" : cur === "legend" ? "none" : cur;
      }),
    [],
  );

  const staticMaps = useMemo(() => listTacticalMaps(), []);
  const catalogOrFallbackMap = useMemo(() => resolveTacticalMapForReplay(replay), [replay]);
  const schematicMap = useMemo(() => generateSchematicSvg(replay), [replay]);

  const initialPresetSlug = calibration?.transform?.presetSlug ?? catalogOrFallbackMap.slug;
  const [presetSlug, setPresetSlug] = useState<string>(initialPresetSlug);
  useEffect(() => {
    setPresetSlug(calibration?.transform?.presetSlug ?? catalogOrFallbackMap.slug);
  }, [calibration?.transform?.presetSlug, catalogOrFallbackMap.slug]);

  const activeBlueprintMap = useMemo(
    () => getTacticalMapById(presetSlug) ?? catalogOrFallbackMap,
    [presetSlug, catalogOrFallbackMap],
  );

  // Layer Mode: default to custom 1:1 v2 if generated, else v1/tactical, then in-game minimap, then blueprint
  const detectInitialLayerMode = useCallback((): MapLayerMode => {
    if (calibration?.mode === "local_image" && userImageUrl) return "local_image";
    if (calibration?.mode === "v2" && activeBlueprintMap.v2MapUrl) return "v2";
    if (calibration?.mode === "v1" && activeBlueprintMap.v1MapUrl) return "v1";
    if (calibration?.mode === "ingame" && activeBlueprintMap.ingameMapUrl) return "ingame";
    if (calibration?.mode === "blueprint" && activeBlueprintMap.blueprintUrl) return "blueprint";
    if (calibration?.mode === "tactical" && activeBlueprintMap.tacticalMapUrl) return "tactical";
    if (activeBlueprintMap.v2MapUrl) return "v2";
    if (activeBlueprintMap.tacticalMapUrl) return "tactical";
    if (activeBlueprintMap.v1MapUrl) return "v1";
    if (activeBlueprintMap.ingameMapUrl) return "ingame";
    if (activeBlueprintMap.blueprintUrl) return "blueprint";
    return "svg";
  }, [
    calibration?.mode,
    userImageUrl,
    activeBlueprintMap.v2MapUrl,
    activeBlueprintMap.v1MapUrl,
    activeBlueprintMap.tacticalMapUrl,
    activeBlueprintMap.ingameMapUrl,
    activeBlueprintMap.blueprintUrl,
  ]);

  const [layerMode, setLayerMode] = useState<MapLayerMode>(detectInitialLayerMode);
  useEffect(() => {
    setLayerMode(detectInitialLayerMode());
    setCustomMatrixOverride(null);
  }, [replay.meta.mapId, detectInitialLayerMode]);
  useEffect(() => {
    if (calibration?.mode === "local_image" && userImageUrl) {
      setLayerMode("local_image");
    } else if (calibration?.mode === "v2" && activeBlueprintMap.v2MapUrl) {
      setLayerMode("v2");
    } else if (calibration?.mode === "v1" && activeBlueprintMap.v1MapUrl) {
      setLayerMode("v1");
    } else if (calibration?.mode === "ingame" && activeBlueprintMap.ingameMapUrl) {
      setLayerMode("ingame");
    } else if (calibration?.mode === "blueprint" && activeBlueprintMap.blueprintUrl) {
      setLayerMode("blueprint");
    } else if (calibration?.mode === "tactical" && activeBlueprintMap.tacticalMapUrl) {
      setLayerMode("tactical");
    }
  }, [
    calibration?.mode,
    userImageUrl,
    activeBlueprintMap.v2MapUrl,
    activeBlueprintMap.v1MapUrl,
    activeBlueprintMap.tacticalMapUrl,
    activeBlueprintMap.ingameMapUrl,
    activeBlueprintMap.blueprintUrl,
  ]);

  // Alignment & Map Visual Controls
  const [alignOpen, setAlignOpen] = useState(false);
  const [editZonesMode, setEditZonesMode] = useState(false);
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [editedZoneOverrides, setEditedZoneOverrides] = useState<ZoneOverride[] | null>(null);
  useEffect(() => {
    setEditedZoneOverrides(null);
  }, [calibration?.transform?.zoneOverrides]);
  const zoneOverrides = useMemo<ZoneOverride[]>(
    () => editedZoneOverrides ?? calibration?.transform?.zoneOverrides ?? [],
    [editedZoneOverrides, calibration?.transform?.zoneOverrides],
  );
  const setZoneOverrides = useCallback(
    (updater: ZoneOverride[] | ((prev: ZoneOverride[]) => ZoneOverride[])) => {
      setEditedZoneOverrides((prev) => {
        const base = prev ?? calibration?.transform?.zoneOverrides ?? [];
        return typeof updater === "function" ? updater(base) : updater;
      });
    },
    [calibration?.transform?.zoneOverrides],
  );
  const [alignOpacity, setAlignOpacity] = useState<number>(
    calibration?.transform?.opacity ?? 0.92,
  );
  const [alignContrast, setAlignContrast] = useState<number>(
    calibration?.transform?.contrast ?? 1.08,
  );
  const [alignMirrorX, setAlignMirrorX] = useState<boolean>(
    Boolean(calibration?.transform?.mirrorX),
  );
  const [alignMirrorY, setAlignMirrorY] = useState<boolean>(
    Boolean(calibration?.transform?.mirrorY),
  );
  const [mirrorReplayX, setMirrorReplayX] = useState<boolean>(
    Boolean(calibration?.transform?.mirrorReplayX),
  );
  const [flipReplayY, setFlipReplayY] = useState<boolean>(
    Boolean(calibration?.transform?.flipReplayY),
  );
  useEffect(() => {
    setAlignMirrorX(Boolean(calibration?.transform?.mirrorX));
    setAlignMirrorY(Boolean(calibration?.transform?.mirrorY));
    setMirrorReplayX(Boolean(calibration?.transform?.mirrorReplayX));
    setFlipReplayY(Boolean(calibration?.transform?.flipReplayY));
  }, [
    calibration?.transform?.mirrorX,
    calibration?.transform?.mirrorY,
    calibration?.transform?.mirrorReplayX,
    calibration?.transform?.flipReplayY,
  ]);
  const [customMatrixOverride, setCustomMatrixOverride] = useState<AffineMatrix | null>(null);
  const [savingAlign, setSavingAlign] = useState(false);
  const [mapRotationSteps, setMapRotationSteps] = useState(0);
  const [internalSwapTeams, setInternalSwapTeams] = useState(false);
  useEffect(() => {
    setInternalSwapTeams(false);
  }, [focusTeam]);
  const swapTeams = swapTeamsProp !== undefined ? swapTeamsProp : internalSwapTeams;
  const effectiveUsTeam: TeamId = swapTeams ? (focusTeam === 0 ? 1 : 0) : focusTeam;
  const setSwapTeams = useCallback(
    (updater: boolean | ((prev: boolean) => boolean)) => {
      const next = typeof updater === "function" ? updater(swapTeams) : updater;
      if (swapTeamsProp === undefined) {
        setInternalSwapTeams(next);
      }
      onSwapTeamsChange?.(next);
    },
    [swapTeams, swapTeamsProp, onSwapTeamsChange],
  );
  const [showPreMatch, setShowPreMatch] = useState(false);

  // Camera Pan, Zoom & Focus Follow / Auto-Focus
  const [camera, setCamera] = useState<CameraState>({ zoom: 1, panX: 0, panY: 0 });
  const cameraRef = useRef<CameraState>(camera);
  cameraRef.current = camera;
  const [autoFocus, setAutoFocus] = useState(() => Boolean(previewMode));
  const autoFocusRef = useRef(autoFocus);
  autoFocusRef.current = autoFocus;

  // Layer Toggles
  const [showMapBg, setShowMapBg] = useState(true);
  const [showTrails, setShowTrails] = useState(true);
  const [showCones, setShowCones] = useState(true);
  const [showNames, setShowNames] = useState(() => !previewMode);
  const [showKillLines, setShowKillLines] = useState(true);
  const [showCrossfires, setShowCrossfires] = useState(true);
  const [floorFocus, setFloorFocus] = useState<"all" | "2f" | "1f">("all");
  const [showDeathMarks, setShowDeathMarks] = useState(true);
  const [showAllMatchDeaths, setShowAllMatchDeaths] = useState(false);
  const [showTeamShape, setShowTeamShape] = useState(true);
  const [showRotationLines, setShowRotationLines] = useState(true);
  const [showUtility, setShowUtility] = useState(true);
  const [showCallouts, setShowCallouts] = useState(true);
  const [showSpawns, setShowSpawns] = useState(true);
  const [showSpawnPops, setShowSpawnPops] = useState(true);
  const [showHpBars, setShowHpBars] = useState(true);
  const [showTracers, setShowTracers] = useState(true);
  const [showStanceFx, setShowStanceFx] = useState(true);
  const [showDamageNumbers, setShowDamageNumbers] = useState(false);
  const [showStancePills, setShowStancePills] = useState(false);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [heatmapKind, setHeatmapKind] = useState<HeatmapKind>("deaths");
  const [showGhost, setShowGhost] = useState(true);
  const [showAllAnnotations, setShowAllAnnotations] = useState(false);
  const crossfireAnalysis = useMemo(() => analyzeCrossfires(replay), [replay]);
  const [internalFollowedId, setInternalFollowedId] = useState<string | null>(null);
  const followedPlayerId = focusedPlayerId !== undefined ? focusedPlayerId : internalFollowedId;
  const followedPlayerIdRef = useRef<string | null>(followedPlayerId);
  followedPlayerIdRef.current = followedPlayerId;

  const updateFollowedPlayer = useCallback(
    (next: string | null) => {
      if (focusedPlayerId === undefined) {
        setInternalFollowedId(next);
      }
      if (next !== null) setAutoFocus(false);
      onFocusPlayerChange?.(next);
    },
    [focusedPlayerId, onFocusPlayerChange],
  );

  const resetCamera = useCallback(() => {
    setAutoFocus(false);
    updateFollowedPlayer(null);
    const resetState = { zoom: 1, panX: 0, panY: 0 };
    cameraRef.current = resetState;
    setCamera(resetState);
  }, [updateFollowedPlayer]);

  // Telestrator State with Local Undo/Redo/Eraser History (drafts stay local until explicit Save)
  const [drawTool, setDrawTool] = useState<DrawToolMode>("select");
  const [drawColor, setDrawColor] = useState<string>(TELESTRATOR_COLORS[0]);
  const [localStrokes, setLocalStrokes] = useState<LocalDraftStroke[]>([]);
  const localStrokesRef = useRef<LocalDraftStroke[]>([]);
  localStrokesRef.current = localStrokes;
  const [undoStack, setUndoStack] = useState<LocalDraftStroke[][]>([]);
  const undoStackRef = useRef<LocalDraftStroke[][]>([]);
  undoStackRef.current = undoStack;
  const [redoStack, setRedoStack] = useState<LocalDraftStroke[][]>([]);
  const redoStackRef = useRef<LocalDraftStroke[][]>([]);
  redoStackRef.current = redoStack;
  const [noteText, setNoteText] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [draftPointsPx, setDraftPointsPx] = useState<Array<{ x: number; y: number }>>([]);
  const draftPointsPxRef = useRef<Array<{ x: number; y: number }>>([]);

  // Clear draft telestrator strokes, popovers, errors, and camera cleanly when switching to a different replay
  const replayKey = replayId ?? replay.meta.replayHash;
  const prevReplayKeyRef = useRef<string>(replayKey);
  useEffect(() => {
    if (prevReplayKeyRef.current === replayKey) return;
    prevReplayKeyRef.current = replayKey;
    setPlaying(false);
    setLocalStrokes([]);
    localStrokesRef.current = [];
    setUndoStack([]);
    undoStackRef.current = [];
    setRedoStack([]);
    redoStackRef.current = [];
    setDraftPointsPx([]);
    draftPointsPxRef.current = [];
    setNoteText("");
    setTelestratorError(null);
    setAlignError(null);
    setSnapshotError(null);
    setActivePopover("none");
    setMobileToolsOpen(false);
    setDrawTool("select");
    deletingIdsRef.current.clear();
    const resetState = { zoom: 1, panX: 0, panY: 0 };
    cameraRef.current = resetState;
    setCamera(resetState);
  }, [replayKey]);

  // Pointer interaction refs (supports multi-touch pinch-to-zoom + 2-finger pan)
  const activePointersRef = useRef<Map<number, Point2D>>(new Map());
  const lastTapRef = useRef<{ t: number; x: number; y: number } | null>(null);
  const [mobilePlayerExpanded, setMobilePlayerExpanded] = useState(false);
  const [immersiveHud, setImmersiveHud] = useState(false);
  const [rotateHintDismissed, setRotateHintDismissed] = useState(false);
  const lastFsNonceRef = useRef(fullscreenRequestNonce);
  const interactionRef = useRef<
    | { kind: "none" }
    | { kind: "draw" }
    | { kind: "pan"; startX: number; startY: number; basePanX: number; basePanY: number; moved: boolean }
    | { kind: "pinch"; baseCam: ReplayCameraState; baseP1: Point2D; baseP2: Point2D }
    | { kind: "align_drag"; lastPxX: number; lastPxY: number }
    | { kind: "zone_drag"; zoneId: string; zoneLabel: string }
    | { kind: "erase" }
  >({ kind: "none" });

  // Active background image element
  const [bgImg, setBgImg] = useState<HTMLImageElement | null>(null);
  const [bgDims, setBgDims] = useState<{ w: number; h: number }>({ w: 2000, h: 2000 });

  const activeVectorMeta = layerMode === "schematic" ? schematicMap : activeBlueprintMap;
  const baseWorldMatrix: AffineMatrix = useMemo(() => {
    if (customMatrixOverride) return customMatrixOverride;
    if (calibration?.worldToPixel && calibration.mode === layerMode) {
      return calibration.worldToPixel;
    }
    if (layerMode === "local_image" && calibration) {
      return calibration.worldToPixel;
    }
    if (layerMode === "v2" && activeVectorMeta.v2MapMatrix) {
      return activeVectorMeta.v2MapMatrix;
    }
    if (layerMode === "v1" && activeVectorMeta.v1MapMatrix) {
      return activeVectorMeta.v1MapMatrix;
    }
    if (layerMode === "tactical") {
      return (
        activeVectorMeta.tacticalMapMatrix ??
        activeVectorMeta.blueprintMatrix ?? [
          activeVectorMeta.worldToSvgMatrix[0] * 2,
          activeVectorMeta.worldToSvgMatrix[1] * 2,
          activeVectorMeta.worldToSvgMatrix[2] * 2,
          activeVectorMeta.worldToSvgMatrix[3] * 2,
          activeVectorMeta.worldToSvgMatrix[4] * 2,
          activeVectorMeta.worldToSvgMatrix[5] * 2,
        ]
      );
    }
    if (layerMode === "ingame") {
      return (
        activeVectorMeta.ingameMapMatrix ??
        activeVectorMeta.tacticalMapMatrix ??
        activeVectorMeta.blueprintMatrix ?? [
          activeVectorMeta.worldToSvgMatrix[0] * 2,
          activeVectorMeta.worldToSvgMatrix[1] * 2,
          activeVectorMeta.worldToSvgMatrix[2] * 2,
          activeVectorMeta.worldToSvgMatrix[3] * 2,
          activeVectorMeta.worldToSvgMatrix[4] * 2,
          activeVectorMeta.worldToSvgMatrix[5] * 2,
        ]
      );
    }
    if (layerMode === "blueprint") {
      return (
        activeVectorMeta.blueprintMatrix ?? [
          activeVectorMeta.worldToSvgMatrix[0] * 2,
          activeVectorMeta.worldToSvgMatrix[1] * 2,
          activeVectorMeta.worldToSvgMatrix[2] * 2,
          activeVectorMeta.worldToSvgMatrix[3] * 2,
          activeVectorMeta.worldToSvgMatrix[4] * 2,
          activeVectorMeta.worldToSvgMatrix[5] * 2,
        ]
      );
    }
    return activeVectorMeta.worldToSvgMatrix;
  }, [customMatrixOverride, layerMode, calibration, activeVectorMeta]);

  const alignPivot = useMemo(
    () => ({
      x: layerMode === "svg" || layerMode === "schematic" ? 500 : bgDims.w / 2,
      y: layerMode === "svg" || layerMode === "schematic" ? 500 : bgDims.h / 2,
    }),
    [layerMode, bgDims.w, bgDims.h],
  );

  const activeMatrix: AffineMatrix = useMemo(() => {
    let m = baseWorldMatrix;
    if (mapRotationSteps !== 0) {
      m = adjustAffineMatrix(m, {
        rotationDeg: mapRotationSteps * 90,
        pivotPx: alignPivot.x,
        pivotPy: alignPivot.y,
      });
    }
    if (mirrorReplayX) {
      m = [-m[0], -m[1], 2 * alignPivot.x - m[2], m[3], m[4], m[5]];
    }
    if (flipReplayY) {
      m = [m[0], m[1], m[2], -m[3], -m[4], 2 * alignPivot.y - m[5]];
    }
    return m;
  }, [baseWorldMatrix, mapRotationSteps, mirrorReplayX, flipReplayY, alignPivot]);

  const activeWarpAnchors = useMemo(
    () =>
      layerMode === "tactical" && calibration?.transform?.useLocalWarp
        ? calibration.transform.smoothWarpAnchors
        : undefined,
    [layerMode, calibration?.transform?.useLocalWarp, calibration?.transform?.smoothWarpAnchors],
  );

  const basePixelToAlignedPixel = useCallback(
    (px: number, py: number): PixelPoint2D => {
      let rx = px;
      let ry = py;
      if (mapRotationSteps !== 0) {
        const rad = (mapRotationSteps * 90 * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const dx = rx - alignPivot.x;
        const dy = ry - alignPivot.y;
        rx = alignPivot.x + dx * cos - dy * sin;
        ry = alignPivot.y + dx * sin + dy * cos;
      }
      if (mirrorReplayX) {
        rx = 2 * alignPivot.x - rx;
      }
      if (flipReplayY) {
        ry = 2 * alignPivot.y - ry;
      }
      return { x: rx, y: ry };
    },
    [mapRotationSteps, alignPivot, mirrorReplayX, flipReplayY],
  );

  const worldToAlignedPixel = useCallback(
    (wx: number, wz: number): PixelPoint2D => {
      if (activeWarpAnchors && activeWarpAnchors.length > 0 && !customMatrixOverride) {
        const p = projectWithSmoothWarp(baseWorldMatrix, activeWarpAnchors, wx, wz);
        return basePixelToAlignedPixel(p.x, p.y);
      }
      return applyAffine(activeMatrix, wx, wz);
    },
    [
      activeWarpAnchors,
      customMatrixOverride,
      baseWorldMatrix,
      basePixelToAlignedPixel,
      activeMatrix,
    ],
  );

  const alignedPixelToWorld = useCallback(
    (px: number, py: number): WorldPoint2D => {
      if (activeWarpAnchors && activeWarpAnchors.length > 0 && !customMatrixOverride) {
        let rx = px;
        let ry = py;
        if (flipReplayY) {
          ry = 2 * alignPivot.y - ry;
        }
        if (mirrorReplayX) {
          rx = 2 * alignPivot.x - rx;
        }
        if (mapRotationSteps !== 0) {
          const rad = (-mapRotationSteps * 90 * Math.PI) / 180;
          const cos = Math.cos(rad);
          const sin = Math.sin(rad);
          const dx = rx - alignPivot.x;
          const dy = ry - alignPivot.y;
          rx = alignPivot.x + dx * cos - dy * sin;
          ry = alignPivot.y + dx * sin + dy * cos;
        }
        return inverseSmoothWarp(baseWorldMatrix, activeWarpAnchors, rx, ry);
      }
      return inverseAffine(activeMatrix, px, py);
    },
    [
      activeWarpAnchors,
      customMatrixOverride,
      baseWorldMatrix,
      flipReplayY,
      mirrorReplayX,
      mapRotationSteps,
      alignPivot,
      activeMatrix,
    ],
  );

  // Smooth Motion Caches (memoized per replay & ghostReplay)
  const smoothCache = useMemo(() => buildSmoothMotionTracks(replay), [replay]);
  const ghostSmoothCache = useMemo(
    () => (ghostReplay ? buildSmoothMotionTracks(ghostReplay) : null),
    [ghostReplay],
  );
  const playerMap = useMemo(
    () => new Map(replay.players.map((p) => [p.id, p])),
    [replay.players],
  );
  const ghostPlayerMap = useMemo(
    () => new Map((ghostReplay?.players ?? []).map((p) => [p.id, p])),
    [ghostReplay],
  );
  const utilityImpactMap = useMemo(() => {
    const map = new Map<number, UtilityImpactBadge>();
    for (const u of utilityEvents ?? []) {
      map.set(u.objectId, u);
    }
    return map;
  }, [utilityEvents]);

  // Sampled match footprints shown subtly when Line Up overlay is open
  const alignFootprints = useMemo(() => {
    const out: Array<{ x: number; z: number }> = [];
    const stride = Math.max(1, Math.floor(replay.ticks.length / 260));
    for (let i = 0; i < replay.ticks.length; i += stride) {
      for (const e of replay.ticks[i].entities) {
        if (e.alive && Number.isFinite(e.x) && Number.isFinite(e.z)) {
          out.push({ x: e.x, z: e.z });
        }
      }
    }
    return out;
  }, [replay.ticks]);

  // Reactive image-wall polygons for Hardpoint hills when curated shapes are absent (deferred during live align drag)
  const extractedHillPolygonsRef = useRef<Map<string, ZonePoint2D[]>>(new Map());
  const extractedHillPolygons = useMemo(() => {
    if (alignOpen) return extractedHillPolygonsRef.current;
    const out = new Map<string, ZonePoint2D[]>();
    if (!bgImg || !bgImg.complete || bgImg.naturalWidth <= 0) {
      extractedHillPolygonsRef.current = out;
      return out;
    }
    if (
      layerMode !== "v1" &&
      layerMode !== "v2" &&
      layerMode !== "tactical" &&
      layerMode !== "ingame" &&
      layerMode !== "blueprint" &&
      layerMode !== "local_image"
    ) {
      extractedHillPolygonsRef.current = out;
      return out;
    }
    const curatedByLabel = new Map<string, (typeof activeVectorMeta.objectives)[number]>();
    for (const o of activeVectorMeta.objectives) {
      curatedByLabel.set(o.label, o);
    }
    for (const h of replay.hills ?? []) {
      const curated = curatedByLabel.get(h.label);
      if (
        curated?.shape === "circle" ||
        curated?.shape === "rect" ||
        (curated?.polygon && curated.polygon.length >= 3)
      ) {
        continue;
      }
      const poly = extractZonePolygonFromImage(bgImg, activeMatrix, h, layerMode);
      if (poly && poly.length >= 4) {
        out.set(h.label, poly);
      }
    }
    extractedHillPolygonsRef.current = out;
    return out;
  }, [alignOpen, bgImg, activeMatrix, layerMode, replay.hills, activeVectorMeta.objectives]);

  // Merged Hardpoint hills with curated geometry, reactive wall-hugging polygons, or user overrides
  const effectiveHills = useMemo(() => {
    const curatedByLabel = new Map(activeVectorMeta.objectives.map((o) => [o.label, o]));
    return (replay.hills ?? []).map((h) => {
      const ov = resolveHillZoneOverride(h, zoneOverrides);
      const curated = curatedByLabel.get(h.label);
      const extractedPoly = extractedHillPolygons.get(h.label);
      if (ov) {
        return {
          ...h,
          x: ov.x,
          z: ov.z,
          widthM: ov.widthM,
          depthM: ov.depthM,
          shape: ov.shape ?? ("rect" as const),
          polygon: ov.polygon,
          pixelPolygon: ov.pixelPolygon,
        };
      }
      if (curated?.shape === "circle") {
        const rad = curated.radiusM ?? h.radiusM ?? 5.8;
        return {
          ...h,
          x: curated.x,
          z: curated.z,
          radiusM: rad,
          widthM: rad * 2,
          depthM: rad * 2,
          shape: "circle" as const,
          polygon: undefined,
          rotationDeg: curated.rotationDeg,
        };
      }
      if (curated?.polygon && curated.polygon.length >= 3) {
        return {
          ...h,
          x: curated.x,
          z: curated.z,
          widthM: (h.radiusM ?? 5.8) * 1.9,
          depthM: (h.radiusM ?? 5.8) * 1.9,
          shape: "polygon" as const,
          polygon: curated.polygon,
          rotationDeg: curated.rotationDeg,
        };
      }
      if (curated?.shape === "rect" && curated.widthM && curated.depthM) {
        return {
          ...h,
          x: curated.x,
          z: curated.z,
          widthM: curated.widthM,
          depthM: curated.depthM,
          shape: "rect" as const,
          polygon: undefined,
          rotationDeg: curated.rotationDeg,
        };
      }
      if (extractedPoly && extractedPoly.length >= 4) {
        return {
          ...h,
          widthM: (h.radiusM ?? 5.5) * 1.9,
          depthM: (h.radiusM ?? 5.5) * 1.9,
          shape: "polygon" as const,
          polygon: extractedPoly,
        };
      }
      const rM = h.radiusM ?? 5.5;
      return {
        ...h,
        widthM: rM * 1.9,
        depthM: rM * 1.9,
        shape: "polygon" as const,
        polygon: buildChamferedZonePolygon(h.x, h.z, rM * 0.98, rM * 0.98),
      };
    });
  }, [replay.hills, zoneOverrides, activeVectorMeta.objectives, extractedHillPolygons]);

  const heatmapResult = useMemo(() => {
    if (!showHeatmap) return null;
    return buildHeatmap([replay], {
      kind: heatmapKind,
      excludeTraining: false,
      minPoints: 1,
      epsM: 5,
    });
  }, [replay, showHeatmap, heatmapKind]);

  // Load image / Gamecoach tactical / In-Game minimap / blueprint / vector SVG into bgImg
  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;

    const loadPngUrl = (url: string) => {
      setBgLoading(true);
      loadMapImageWithFallback(url, {
        isCancelled: () => cancelled,
        onLoad: (img) => {
          setBgImg(img);
          setBgDims({ w: img.naturalWidth || 2000, h: img.naturalHeight || 2000 });
          setBgLoading(false);
        },
        onError: () => {
          setBgImg(null);
          setBgDims({ w: 2000, h: 2000 });
          setBgLoading(false);
        },
      });
    };

    if (layerMode === "local_image" && userImageUrl) {
      loadPngUrl(userImageUrl);
      return () => {
        cancelled = true;
      };
    }

    if (layerMode === "v2" && activeVectorMeta.v2MapUrl) {
      loadPngUrl(activeVectorMeta.v2MapUrl);
      return () => {
        cancelled = true;
      };
    }

    if (layerMode === "v1" && activeVectorMeta.v1MapUrl) {
      loadPngUrl(activeVectorMeta.v1MapUrl);
      return () => {
        cancelled = true;
      };
    }

    if (layerMode === "tactical" && activeVectorMeta.tacticalMapUrl) {
      loadPngUrl(activeVectorMeta.tacticalMapUrl);
      return () => {
        cancelled = true;
      };
    }

    if (layerMode === "ingame" && activeVectorMeta.ingameMapUrl) {
      loadPngUrl(activeVectorMeta.ingameMapUrl);
      return () => {
        cancelled = true;
      };
    }

    if (layerMode === "blueprint" && activeVectorMeta.blueprintUrl) {
      loadPngUrl(activeVectorMeta.blueprintUrl);
      return () => {
        cancelled = true;
      };
    }

    const svgText = activeVectorMeta.svg;
    if (!svgText || typeof Blob === "undefined") {
      setBgImg(null);
      setBgDims({ w: activeVectorMeta.width || 1000, h: activeVectorMeta.height || 1000 });
      setBgLoading(false);
      return;
    }

    setBgLoading(true);
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      setBgImg(img);
      setBgDims({
        w: activeVectorMeta.width || img.naturalWidth || 1000,
        h: activeVectorMeta.height || img.naturalHeight || 1000,
      });
      setBgLoading(false);
    };
    img.onerror = () => {
      if (!cancelled) {
        setBgImg(null);
        setBgLoading(false);
      }
    };

    try {
      if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        const blob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
        objectUrl = URL.createObjectURL(blob);
        img.src = objectUrl;
      } else {
        img.src = `data:image/svg+xml;utf8,${encodeURIComponent(svgText)}`;
      }
    } catch {
      setBgImg(null);
    }

    return () => {
      cancelled = true;
      if (objectUrl && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [layerMode, userImageUrl, activeVectorMeta]);

  const durationMs = Math.max(1000, replay.meta.durationMs);
  const hasPreMatch = (replay.meta.liveStartMs ?? 0) > 3500;
  const windowStartMs = !showPreMatch && hasPreMatch ? Math.max(0, (replay.meta.liveStartMs ?? 0) - 3000) : 0;
  const timeRef = useRef(timeMs);
  if (!playing) {
    timeRef.current = timeMs;
  }
  const onTimeChangeRef = useRef(onTimeChange);
  onTimeChangeRef.current = onTimeChange;

  const activeRound = useMemo(
    () => resolveActiveRoundAtTime(replay.rounds, timeMs),
    [replay.rounds, timeMs],
  );

  const jumpToRoundIndex = useCallback(
    (delta: number) => {
      if (replay.rounds.length === 0) return;
      const idx = activeRound ? replay.rounds.findIndex((r) => r.index === activeRound.index) : 0;
      const targetIdx = Math.min(replay.rounds.length - 1, Math.max(0, idx + delta));
      const target = Math.max(windowStartMs, replay.rounds[targetIdx].startMs);
      timeRef.current = target;
      onTimeChange(target);
    },
    [replay.rounds, activeRound, onTimeChange, windowStartMs],
  );

  const killEventsSorted = useMemo(
    () => replay.events.filter((e) => e.type === "kill").sort((a, b) => a.tMs - b.tMs),
    [replay.events],
  );
  const spawnEventsSorted = useMemo(
    () => replay.events.filter((e) => e.type === "spawn").sort((a, b) => a.tMs - b.tMs),
    [replay.events],
  );

  const jumpToKillDelta = useCallback(
    (delta: number) => {
      if (killEventsSorted.length === 0) return;
      const curT = timeRef.current;
      let targetMs = curT;
      if (delta > 0) {
        const next = killEventsSorted.find((k) => k.tMs > curT + 250);
        targetMs = next ? Math.max(windowStartMs, next.tMs - 800) : killEventsSorted[killEventsSorted.length - 1].tMs;
      } else {
        let prev: (typeof killEventsSorted)[number] | undefined;
        for (let i = killEventsSorted.length - 1; i >= 0; i--) {
          if (killEventsSorted[i].tMs < curT - 800) {
            prev = killEventsSorted[i];
            break;
          }
        }
        targetMs = prev ? Math.max(windowStartMs, prev.tMs - 800) : Math.max(windowStartMs, killEventsSorted[0].tMs);
      }
      timeRef.current = targetMs;
      onTimeChange(targetMs);
    },
    [killEventsSorted, onTimeChange, windowStartMs],
  );

  // Telestrator Undo / Redo / Clear helpers (strictly local draft stack — never deletes server rows on Undo/Redo)
  const pushLocalStroke = useCallback((nextStroke: LocalDraftStroke) => {
    const prev = localStrokesRef.current;
    const next = [...prev, nextStroke];
    localStrokesRef.current = next;
    setUndoStack((u) => [...u.slice(-24), prev]);
    setRedoStack([]);
    setLocalStrokes(next);
    setTelestratorError(null);
  }, []);

  const handleUndo = useCallback(() => {
    const u = undoStackRef.current;
    if (u.length === 0) return;
    const prevState = u[u.length - 1];
    const curr = localStrokesRef.current;
    localStrokesRef.current = prevState;
    setUndoStack(u.slice(0, -1));
    setRedoStack((r) => [...r, curr]);
    setLocalStrokes(prevState);
  }, []);

  const handleRedo = useCallback(() => {
    const r = redoStackRef.current;
    if (r.length === 0) return;
    const nextState = r[r.length - 1];
    const curr = localStrokesRef.current;
    localStrokesRef.current = nextState;
    setRedoStack(r.slice(0, -1));
    setUndoStack((u) => [...u.slice(-24), curr]);
    setLocalStrokes(nextState);
  }, []);

  const handleClearStrokes = useCallback(() => {
    const curr = localStrokesRef.current;
    if (curr.length === 0) return;
    localStrokesRef.current = [];
    setUndoStack((u) => [...u.slice(-24), curr]);
    setRedoStack([]);
    setLocalStrokes([]);
  }, []);

  // --- Tier 1.4: Automated Turning Points & Highlight Reel ---
  const turningPoints = useMemo<TurningPointItem[]>(
    () => (previewMode ? [] : detectTurningPoints(replay, { focusTeam: effectiveUsTeam, maxItems: 12 })),
    [previewMode, replay, effectiveUsTeam],
  );
  const [reelActive, setReelActive] = useState(false);
  const [reelIndex, setReelIndex] = useState(0);
  const reelActiveRef = useRef(reelActive);
  reelActiveRef.current = reelActive;
  const reelIndexRef = useRef(reelIndex);
  reelIndexRef.current = reelIndex;
  const turningPointsRef = useRef(turningPoints);
  turningPointsRef.current = turningPoints;

  useEffect(() => {
    setReelActive(false);
    setReelIndex(0);
  }, [replayId]);

  // --- Tier 1.2: Tactical Video Clip Exporter ---
  const [clipModalOpen, setClipModalOpen] = useState(false);
  const [clipInitialRange, setClipInitialRange] = useState<ClipExportInitialRange | null>(null);
  const exportRenderOverrideRef = useRef<{
    labelMode: ClipLabelMode;
    focusPlayerId: string | null;
    focusTeamId: TeamId | null;
  } | null>(null);
  const preExportCameraRef = useRef<CameraState | null>(null);

  const openClipExporter = useCallback((range?: ClipExportInitialRange | null) => {
    setReelActive(false);
    setPlaying(false);
    setActivePopover("none");
    setClipInitialRange(range ?? null);
    setClipModalOpen(true);
  }, []);

  // Pause playback cleanly when the Replay tab is hidden (kept alive in AppShell)
  useEffect(() => {
    if (!isActive) {
      setPlaying(false);
    }
  }, [isActive]);

  // --- Tier 1.1: Live Synchronized Coach Film Room ---
  const [filmRoomId, setFilmRoomId] = useState<string | null>(() =>
    previewMode ? null : sanitizeFilmRoomCode(initialFilmRoomId),
  );
  const [filmRoomRole, setFilmRoomRole] = useState<FilmRoomRole>(() =>
    sanitizeFilmRoomCode(initialFilmRoomId) ? "viewer" : "host",
  );
  useEffect(() => {
    if (previewMode) return;
    const nextCode = sanitizeFilmRoomCode(initialFilmRoomId);
    if (nextCode && nextCode !== filmRoomId) {
      setFilmRoomRole("viewer");
      setFollowHost(true);
      setFilmRoomId(nextCode);
    }
  }, [initialFilmRoomId, previewMode, filmRoomId]);
  const [filmRoomStatus, setFilmRoomStatus] = useState<"connecting" | "connected" | "disconnected">("disconnected");
  const [filmRoomTransport, setFilmRoomTransport] = useState<"supabase" | "broadcast_channel">("broadcast_channel");
  const [filmRoomParticipants, setFilmRoomParticipants] = useState<FilmRoomParticipant[]>([]);
  const [followHost, setFollowHost] = useState(true);
  const [laserMode, setLaserMode] = useState(false);
  const [pingMode, setPingMode] = useState(false);
  const [filmRoomNotice, setFilmRoomNotice] = useState<string | null>(null);

  const filmRoomSessionRef = useRef<FilmRoomSession | null>(null);
  const followHostRef = useRef(followHost);
  followHostRef.current = followHost;
  const laserModeRef = useRef(laserMode);
  laserModeRef.current = laserMode;
  const pingModeRef = useRef(pingMode);
  pingModeRef.current = pingMode;
  const remoteLaserRef = useRef<FilmRoomLaserEvent | null>(null);
  const mapPingsRef = useRef<FilmRoomPingEvent[]>([]);
  const remoteStrokesRef = useRef<FilmRoomStrokeItem[]>([]);
  const lastHostSyncBroadcastRef = useRef(0);
  const lastLaserBroadcastRef = useRef(0);

  const roundSavedAnnotations = useMemo(() => {
    if (!activeRound) return annotations;
    return annotations.filter(
      (a) =>
        (a.roundLabel && a.roundLabel === activeRound.label) ||
        (a.tMs !== null && a.tMs >= activeRound.startMs && a.tMs <= activeRound.endMs),
    );
  }, [annotations, activeRound]);

  const handleClearSavedRound = useCallback(async () => {
    const ids = roundSavedAnnotations.map((a) => a.id);
    if (ids.length === 0) return;
    if (onClearRoundAnnotations) {
      await onClearRoundAnnotations(ids);
      return;
    }
    if (onDeleteAnnotation) {
      for (const id of ids) {
        try {
          await onDeleteAnnotation(id);
        } catch (err) {
          setTelestratorError(err instanceof Error ? err.message : "Failed to delete saved annotation");
          break;
        }
      }
    }
  }, [roundSavedAnnotations, onClearRoundAnnotations, onDeleteAnnotation]);

  const togglePlaySafe = useCallback(() => {
    setPlaying((p) => {
      if (!p) {
        audioEngineRef.current?.ensureContext();
        if (timeRef.current >= durationMs - 20) {
          timeRef.current = windowStartMs;
          onTimeChangeRef.current(windowStartMs);
        }
      }
      return !p;
    });
  }, [durationMs, windowStartMs]);

  const toggleFullscreenRef = useRef<() => void>(() => {});

  // Keyboard shortcuts
  useEffect(() => {
    if (previewMode || !isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "Escape") {
        if (activePopover !== "none") {
          setActivePopover("none");
          if (activePopover === "draw") setDrawTool("select");
          return;
        }
        if (alignOpen) {
          setAlignOpen(false);
          setEditZonesMode(false);
          return;
        }
        if (cleanFeed) {
          setCleanFeed(false);
          return;
        }
        if (document.fullscreenElement) {
          document.exitFullscreen?.().catch(() => {});
        }
        setIsFullscreen(false);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (e.code === "Space") {
        // Do not hijack Spacebar when activating a focused button, link, or slider
        const tag = target?.tagName;
        if (tag === "BUTTON" || tag === "A" || tag === "SUMMARY" || target?.getAttribute?.("role") === "slider") {
          return;
        }
        e.preventDefault();
        togglePlaySafe();
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        const step = e.shiftKey ? 100 : 1000;
        const t = Math.max(windowStartMs, timeRef.current - step);
        timeRef.current = t;
        onTimeChange(t);
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        const step = e.shiftKey ? 100 : 1000;
        const t = Math.min(durationMs, timeRef.current + step);
        timeRef.current = t;
        onTimeChange(t);
      } else if (e.key === "Home") {
        e.preventDefault();
        timeRef.current = windowStartMs;
        onTimeChange(windowStartMs);
      } else if (e.key === "End") {
        e.preventDefault();
        timeRef.current = durationMs;
        onTimeChange(durationMs);
      } else if (e.key === "]" || e.key === "n" || e.key === "N") {
        e.preventDefault();
        jumpToRoundIndex(1);
      } else if (e.key === "[" || e.key === "p" || e.key === "P") {
        e.preventDefault();
        jumpToRoundIndex(-1);
      } else if (e.key === ".") {
        e.preventDefault();
        jumpToKillDelta(1);
      } else if (e.key === ",") {
        e.preventDefault();
        jumpToKillDelta(-1);
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        audioEngineRef.current?.ensureContext();
        updateAudioSettings({ muted: !audioEngineRef.current?.getSettings().muted });
      } else if (e.key === "f" || e.key === "F") {
        if (!e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          toggleFullscreenRef.current();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    previewMode,
    isActive,
    activePopover,
    alignOpen,
    cleanFeed,
    durationMs,
    windowStartMs,
    jumpToRoundIndex,
    jumpToKillDelta,
    onTimeChange,
    handleUndo,
    handleRedo,
    togglePlaySafe,
    updateAudioSettings,
  ]);

  const getViewportTransform = useCallback(
    (logicalW: number, logicalH: number) => {
      const mapW = Math.max(1, bgDims.w);
      const mapH = Math.max(1, bgDims.h);
      const baseScale = Math.min(logicalW / mapW, logicalH / mapH);
      const cam = cameraRef.current;
      const scale = baseScale * cam.zoom;
      const cx0 = (logicalW - mapW * baseScale) / 2;
      const cy0 = (logicalH - mapH * baseScale) / 2;
      return {
        baseScale,
        scale,
        offsetX: logicalW / 2 + (cx0 - logicalW / 2) * cam.zoom + cam.panX,
        offsetY: logicalH / 2 + (cy0 - logicalH / 2) * cam.zoom + cam.panY,
        mapW,
        mapH,
      };
    },
    [bgDims],
  );

  // Core imperative frame renderer (callable from both rAF loop AND React state updates)
  const renderFrame = useCallback(
    (frameMs: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const { w: logicalW, h: logicalH } = stageDimsRef.current;
      const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const { scale, offsetX, offsetY, mapW, mapH } = getViewportTransform(logicalW, logicalH);

      const basePixelToCanvas = (px: number, py: number) => {
        const p = basePixelToAlignedPixel(px, py);
        return { cx: p.x * scale + offsetX, cy: p.y * scale + offsetY };
      };

      const toCanvas = (wx: number, wz: number) => {
        const p = worldToAlignedPixel(wx, wz);
        return { cx: p.x * scale + offsetX, cy: p.y * scale + offsetY };
      };

      const roundObj = resolveActiveRoundAtTime(replay.rounds, frameMs);
      const hudState = resolveLiveMatchHudAtTime(replay, frameMs, rotations);

      const tColors =
        effectiveUsTeam === 0
          ? DEFAULT_TEAM_PALETTE
          : { 0: DEFAULT_TEAM_PALETTE[1], 1: DEFAULT_TEAM_PALETTE[0] };

      // 1. Background Clear (supports OBS Chromakey Green in Caster Radar Mode)
      ctx.fillStyle = casterMode && casterChroma ? "#00b140" : "#08090a";
      ctx.fillRect(0, 0, logicalW, logicalH);

      // 2. Map Image / Blueprint / Vector Floorplan Layer
      if (showMapBg && bgImg && bgImg.complete && bgImg.naturalWidth > 0) {
        ctx.save();
        ctx.globalAlpha = alignOpacity;
        ctx.filter = `contrast(${alignContrast})`;
        if (alignMirrorX || alignMirrorY) {
          const sx = alignMirrorX ? -1 : 1;
          const sy = alignMirrorY ? -1 : 1;
          ctx.translate(
            alignMirrorX ? offsetX + mapW * scale : offsetX,
            alignMirrorY ? offsetY + mapH * scale : offsetY,
          );
          ctx.scale(sx, sy);
          ctx.drawImage(bgImg, 0, 0, mapW * scale, mapH * scale);
        } else {
          ctx.drawImage(bgImg, offsetX, offsetY, mapW * scale, mapH * scale);
        }
        ctx.restore();
      } else {
        ctx.strokeStyle = "rgba(255,255,255,0.04)";
        ctx.lineWidth = 1;
        for (let gx = 0; gx <= logicalW; gx += 48) {
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, logicalH);
          ctx.stroke();
        }
        for (let gy = 0; gy <= logicalH; gy += 48) {
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(logicalW, gy);
          ctx.stroke();
        }
      }

      const mapScalePx = Math.hypot(activeMatrix[0], activeMatrix[3]) * scale;

      // 2b. "Strat vs. Reality" Playbook Ghost Overlay (synced to current round/hill elapsed seconds)
      if (stratOverlay && Array.isArray(stratOverlay.strokes) && stratOverlay.strokes.length > 0) {
        const roundStartRef = roundObj?.startMs ?? replay.meta.liveStartMs ?? 0;
        const elapsedSec = Math.max(0, (frameMs - roundStartRef) / 1000);
        ctx.save();
        for (let si = 0; si < stratOverlay.strokes.length; si++) {
          const st = stratOverlay.strokes[si];
          const col = st.color ?? "#38bdf8";
          const startS = typeof st.startSec === "number" ? st.startSec : 0;
          const endS = typeof st.endSec === "number" && st.endSec > startS ? st.endSec : startS + 12;
          const activeNow = elapsedSec >= startS;
          const progress = Math.max(0, Math.min(1, (elapsedSec - startS) / Math.max(0.5, endS - startS)));

          ctx.globalAlpha = activeNow ? 0.72 : 0.25;
          ctx.strokeStyle = col;
          ctx.lineWidth = 2.2;
          ctx.setLineDash([6, 4]);

          if (st.type === "arrow" || st.type === "line") {
            const p0 = toCanvas(st.from.x, st.from.z);
            const p1 = toCanvas(st.to.x, st.to.z);
            ctx.beginPath();
            ctx.moveTo(p0.cx, p0.cy);
            ctx.lineTo(p1.cx, p1.cy);
            ctx.stroke();
            if (st.type === "arrow") {
              const ang = Math.atan2(p1.cy - p0.cy, p1.cx - p0.cx);
              ctx.setLineDash([]);
              ctx.beginPath();
              ctx.moveTo(p1.cx, p1.cy);
              ctx.lineTo(p1.cx - Math.cos(ang - 0.45) * 9, p1.cy - Math.sin(ang - 0.45) * 9);
              ctx.moveTo(p1.cx, p1.cy);
              ctx.lineTo(p1.cx - Math.cos(ang + 0.45) * 9, p1.cy - Math.sin(ang + 0.45) * 9);
              ctx.stroke();
            }
            // Animated ghost execute token gliding along planned arrow
            if (activeNow) {
              const gx = p0.cx + (p1.cx - p0.cx) * progress;
              const gy = p0.cy + (p1.cy - p0.cy) * progress;
              ctx.setLineDash([]);
              ctx.globalAlpha = 0.9;
              ctx.fillStyle = col;
              ctx.beginPath();
              ctx.arc(gx, gy, 5.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = "#08090a";
              ctx.lineWidth = 1.4;
              ctx.stroke();
              if (st.label) {
                ctx.font = "700 9px ui-monospace, SFMono-Regular, Menlo, monospace";
                ctx.textAlign = "center";
                ctx.fillStyle = "#f8fafc";
                ctx.fillText(st.label, gx, gy - 8);
              }
            }
          } else if (st.type === "stroke" || st.type === "polyline" || st.type === "polygon") {
            if (st.points.length >= 2) {
              const pts = st.points.map((w) => toCanvas(w.x, w.z));
              ctx.beginPath();
              pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.cx, p.cy) : ctx.lineTo(p.cx, p.cy)));
              if (st.type === "polygon") ctx.closePath();
              ctx.stroke();
              if (activeNow) {
                const idxF = progress * (pts.length - 1);
                const i0 = Math.floor(idxF);
                const i1 = Math.min(pts.length - 1, i0 + 1);
                const frac = idxF - i0;
                const gx = pts[i0].cx + (pts[i1].cx - pts[i0].cx) * frac;
                const gy = pts[i0].cy + (pts[i1].cy - pts[i0].cy) * frac;
                ctx.setLineDash([]);
                ctx.globalAlpha = 0.9;
                ctx.fillStyle = col;
                ctx.beginPath();
                ctx.arc(gx, gy, 5.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = "#08090a";
                ctx.lineWidth = 1.4;
                ctx.stroke();
              }
            }
          } else if (st.type === "circle") {
            const c = toCanvas(st.center.x, st.center.z);
            const rPx = Math.max(8, st.radiusM * mapScalePx);
            ctx.beginPath();
            ctx.arc(c.cx, c.cy, rPx, 0, Math.PI * 2);
            ctx.fillStyle = `${col}22`;
            ctx.fill();
            ctx.stroke();
          }
        }
        // Subtle "STRAT OVERLAY" watermark pill in top-left of map
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.92;
        const badgeText = `STRAT: ${stratOverlay.title} (+${Math.round(elapsedSec)}s)`;
        ctx.font = "700 10px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "left";
        const bw = ctx.measureText(badgeText).width + 14;
        ctx.fillStyle = "rgba(8, 12, 18, 0.85)";
        ctx.beginPath();
        ctx.roundRect(12, 12, bw, 20, 5);
        ctx.fill();
        ctx.strokeStyle = "rgba(56, 189, 248, 0.6)";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = "#7dd3fc";
        ctx.fillText(badgeText, 19, 25);
        ctx.restore();
      }

      // Subtle walked-path footprint guide while aligning map image under P1-P4
      if (alignOpen && alignFootprints.length > 0) {
        ctx.save();
        ctx.fillStyle = "rgba(212, 255, 59, 0.35)";
        for (const fp of alignFootprints) {
          const p = toCanvas(fp.x, fp.z);
          ctx.fillRect(p.cx - 1, p.cy - 1, 2.2, 2.2);
        }
        ctx.restore();
      }

      // 3. Callouts
      if (
        showCallouts &&
        activeVectorMeta.callouts.length > 0 &&
        layerMode !== "v1" &&
        layerMode !== "v2" &&
        layerMode !== "blueprint" &&
        layerMode !== "tactical" &&
        layerMode !== "ingame"
      ) {
        ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "center";
        for (const co of activeVectorMeta.callouts) {
          const pt = toCanvas(co.x, co.z);
          ctx.fillStyle = "rgba(11, 13, 17, 0.72)";
          const w = ctx.measureText(co.label).width + 8;
          ctx.fillRect(pt.cx - w / 2, pt.cy - 8, w, 14);
          ctx.fillStyle = "#94a3b8";
          ctx.fillText(co.label, pt.cx, pt.cy + 3);
        }
      }

      // 4. Optional Heatmap Overlay
      if (showHeatmap && heatmapResult && heatmapResult.clusters.length > 0) {
        const maxCnt = Math.max(1, ...heatmapResult.clusters.map((c) => c.count));
        for (const cl of heatmapResult.clusters) {
          const pt = toCanvas(cl.cx, cl.cz);
          const rad = Math.max(14, Math.min(48, 12 + (cl.count / maxCnt) * 34));
          ctx.beginPath();
          ctx.arc(pt.cx, pt.cy, rad, 0, Math.PI * 2);
          ctx.fillStyle =
            heatmapKind === "kills"
              ? "rgba(212, 255, 59, 0.24)"
              : heatmapKind === "positions"
                ? "rgba(16, 185, 129, 0.22)"
                : "rgba(239, 68, 68, 0.28)";
          ctx.fill();
          ctx.strokeStyle = heatmapKind === "kills" ? "#d4ff3b" : "#ef4444";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      // 5. Reactive Hardpoint Zones (Circle / Room Polygon / Active vs Yellow dashed next-hill preview) & S&D Bomb Sites
      let rotTargetHill: (typeof effectiveHills)[number] | null = null;
      let activeHillObj: (typeof effectiveHills)[number] | null = null;
      if (replay.meta.mode === "hardpoint" && effectiveHills.length > 0) {
        const activeHillIdx = roundObj?.hillIndex;
        const roundIdx = roundObj ? replay.rounds.findIndex((r) => r.index === roundObj.index) : -1;
        const nextRound = roundIdx >= 0 ? replay.rounds[roundIdx + 1] : undefined;
        const activeRemMs = roundObj ? roundObj.endMs - frameMs : Infinity;
        const previewNextIdx =
          hudState.isRotating
            ? activeHillIdx
            : activeRemMs <= 12_000 && nextRound?.hillIndex !== undefined
              ? nextRound.hillIndex
              : undefined;

        for (const hill of effectiveHills) {
          const pt = toCanvas(hill.x, hill.z);
          const isCurrent = activeHillIdx === hill.index;
          const isNextPreview = !isCurrent && previewNextIdx === hill.index;
          const isSelectedForEdit = editZonesMode && selectedZoneId === canonicalHillZoneId(hill);

          if (isCurrent) activeHillObj = hill;
          if (isCurrent && hudState.isRotating) rotTargetHill = hill;
          if (isNextPreview) rotTargetHill = hill;

          let strokeCol = alignOpen ? "rgba(250, 204, 21, 0.72)" : "rgba(148, 163, 184, 0.35)";
          let fillCol = alignOpen ? "rgba(250, 204, 21, 0.12)" : "rgba(148, 163, 184, 0.04)";
          let dashed = true;

          if (isCurrent && !alignOpen) {
            if (hudState.isRotating || hudState.isContested || hudState.holderTeam === null) {
              strokeCol = "#eab308";
              fillCol = "rgba(234, 179, 8, 0.16)";
              dashed = hudState.isRotating;
            } else {
              const hc = tColors[hudState.holderTeam];
              strokeCol = hc.fill;
              fillCol =
                hudState.holderTeam === effectiveUsTeam
                  ? "rgba(212, 255, 59, 0.21)"
                  : "rgba(239, 68, 68, 0.21)";
              dashed = false;
            }
          } else if (isNextPreview && !alignOpen) {
            strokeCol = "#facc15";
            fillCol = "rgba(250, 204, 21, 0.10)";
            dashed = true;
          }

          if (isSelectedForEdit) {
            strokeCol = "#f43f5e";
            fillCol = "rgba(244, 63, 94, 0.2)";
            dashed = false;
          }

          ctx.save();
          if (dashed) ctx.setLineDash([6, 4]);
          ctx.fillStyle = fillCol;
          ctx.strokeStyle = strokeCol;
          ctx.lineWidth = isCurrent || isSelectedForEdit || alignOpen ? 2 : 1.3;
          ctx.lineJoin = "round";

          const hillPixelPoly =
            layerMode === "tactical" && "pixelPolygon" in hill
              ? (hill.pixelPolygon as PixelPoint2D[] | undefined)
              : undefined;

          if (hillPixelPoly && hillPixelPoly.length >= 3) {
            ctx.beginPath();
            hillPixelPoly.forEach((v, i) => {
              const cp = basePixelToCanvas(v.x, v.y);
              if (i === 0) ctx.moveTo(cp.cx, cp.cy);
              else ctx.lineTo(cp.cx, cp.cy);
            });
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          } else if (hill.shape === "circle") {
            const rPx = Math.max(14, (hill.radiusM ?? 5.8) * mapScalePx);
            ctx.beginPath();
            ctx.arc(pt.cx, pt.cy, rPx, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          } else if (hill.polygon && hill.polygon.length >= 3) {
            ctx.beginPath();
            hill.polygon.forEach((v, i) => {
              const cp = toCanvas(v.x, v.z);
              if (i === 0) ctx.moveTo(cp.cx, cp.cy);
              else ctx.lineTo(cp.cx, cp.cy);
            });
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          } else {
            const boxW = Math.max(20, (hill.widthM ?? 10.5) * mapScalePx);
            const boxH = Math.max(20, (hill.depthM ?? 10.5) * mapScalePx);
            const rot = (("rotationDeg" in hill && typeof hill.rotationDeg === "number" ? hill.rotationDeg : 0) * Math.PI) / 180;
            if (rot !== 0) {
              ctx.save();
              ctx.translate(pt.cx, pt.cy);
              ctx.rotate(rot);
              ctx.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);
              ctx.strokeRect(-boxW / 2, -boxH / 2, boxW, boxH);
              ctx.restore();
            } else {
              ctx.fillRect(pt.cx - boxW / 2, pt.cy - boxH / 2, boxW, boxH);
              ctx.strokeRect(pt.cx - boxW / 2, pt.cy - boxH / 2, boxW, boxH);
            }
          }
          ctx.restore();

          // Compute clean label anchor (inside polygon bbox or center)
          let labelX = pt.cx;
          let labelY = pt.cy;
          if (hillPixelPoly && hillPixelPoly.length >= 3) {
            let sx = 0;
            let sy = 0;
            for (const v of hillPixelPoly) {
              const cp = basePixelToCanvas(v.x, v.y);
              sx += cp.cx;
              sy += cp.cy;
            }
            labelX = sx / hillPixelPoly.length;
            labelY = sy / hillPixelPoly.length;
          } else if (hill.polygon && hill.polygon.length >= 3) {
            let sx = 0;
            let sy = 0;
            for (const v of hill.polygon) {
              const cp = toCanvas(v.x, v.z);
              sx += cp.cx;
              sy += cp.cy;
            }
            labelX = sx / hill.polygon.length;
            labelY = sy / hill.polygon.length;
          }
          ctx.fillStyle = isCurrent || alignOpen ? "#f8fafc" : "rgba(148, 163, 184, 0.78)";
          ctx.font = "700 11px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.textAlign = "center";
          ctx.fillText(hill.label, labelX, labelY + 4);
        }
      }

      // S&D Bomb State + Objectives
      const bombState = resolveBombStateAtTime(
        replay.events,
        frameMs,
        roundObj?.startMs ?? 0,
        roundObj?.endMs ?? durationMs,
      );
      if (replay.meta.mode === "snd") {
        for (const obj of activeVectorMeta.objectives) {
          if (obj.kind !== "bomb_site") continue;
          const shortLbl = obj.label.replace(/^Site\s+/i, "").trim();
          const ov = zoneOverrides.find(
            (z) =>
              z.label === obj.label ||
              z.label === `Site ${shortLbl}` ||
              z.label === shortLbl ||
              z.id === obj.id,
          );
          const ovPxPoly = layerMode === "tactical" ? ov?.pixelPolygon : undefined;
          const ovWorldPoly = ov?.polygon ?? obj.polygon;

          let lblPt = toCanvas(obj.x, obj.z);
          ctx.save();
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = "rgba(239, 68, 68, 0.7)";
          ctx.fillStyle = "rgba(239, 68, 68, 0.11)";
          if (ovPxPoly && ovPxPoly.length >= 3) {
            ctx.beginPath();
            let sx = 0;
            let sy = 0;
            ovPxPoly.forEach((v, i) => {
              const cp = basePixelToCanvas(v.x, v.y);
              sx += cp.cx;
              sy += cp.cy;
              if (i === 0) ctx.moveTo(cp.cx, cp.cy);
              else ctx.lineTo(cp.cx, cp.cy);
            });
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            lblPt = { cx: sx / ovPxPoly.length, cy: sy / ovPxPoly.length };
          } else if (ovWorldPoly && ovWorldPoly.length >= 3) {
            ctx.beginPath();
            let sx = 0;
            let sy = 0;
            ovWorldPoly.forEach((v, i) => {
              const cp = toCanvas(v.x, v.z);
              sx += cp.cx;
              sy += cp.cy;
              if (i === 0) ctx.moveTo(cp.cx, cp.cy);
              else ctx.lineTo(cp.cx, cp.cy);
            });
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            lblPt = { cx: sx / ovWorldPoly.length, cy: sy / ovWorldPoly.length };
          } else {
            const rPx = Math.max(14, (obj.radiusM ?? 5) * mapScalePx);
            ctx.beginPath();
            ctx.arc(lblPt.cx, lblPt.cy, rPx, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
          ctx.fillStyle = "#fca5a5";
          ctx.font = "700 11px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.textAlign = "center";
          ctx.fillText(obj.label, lblPt.cx, lblPt.cy + 4);
        }
        if (bombState.planted) {
          const bp = toCanvas(bombState.planted.x, bombState.planted.z);
          const bombDurMs = 40_000;
          const remMs = Math.max(0, bombDurMs - (frameMs - bombState.planted.tMs));
          const remFrac = Math.min(1, remMs / bombDurMs);
          const remSec = Math.ceil(remMs / 1000);
          const pulse = 0.65 + 0.35 * Math.sin(frameMs / 180);
          ctx.save();
          ctx.beginPath();
          ctx.arc(bp.cx, bp.cy, 16, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(239, 68, 68, ${(0.28 * pulse).toFixed(2)})`;
          ctx.lineWidth = 3;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(bp.cx, bp.cy, 16, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * remFrac);
          ctx.strokeStyle = remSec <= 7 ? "#facc15" : "#ef4444";
          ctx.lineWidth = 2.6;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(bp.cx, bp.cy, 9, 0, Math.PI * 2);
          ctx.fillStyle = "#ef4444";
          ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.font = "700 10px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.textAlign = "center";
          ctx.fillText("C4", bp.cx, bp.cy + 3.5);
          ctx.fillStyle = "rgba(11, 13, 17, 0.92)";
          ctx.fillRect(bp.cx - 15, bp.cy + 18, 30, 13);
          ctx.fillStyle = remSec <= 7 ? "#facc15" : "#fca5a5";
          ctx.fillText(`${remSec}s`, bp.cx, bp.cy + 28);
          ctx.restore();
        }
      }

      // 5b. Control Mode Objectives (Zone A & Zone B with 0xb5 progress bar)
      if (replay.meta.mode === "control") {
        for (const obj of activeVectorMeta.objectives) {
          if (obj.kind !== "control_zone") continue;
          const shortLbl = obj.label.replace(/^Zone\s+/i, "").trim();
          const ov = zoneOverrides.find(
            (z) =>
              z.label === obj.label ||
              z.label === `Zone ${shortLbl}` ||
              z.label === shortLbl ||
              z.id === obj.id,
          );
          const ovPxPoly = layerMode === "tactical" ? ov?.pixelPolygon : undefined;
          const ovWorldPoly = ov?.polygon ?? obj.polygon;
          let pt = toCanvas(obj.x, obj.z);
          const pct =
            obj.label === "A"
              ? (hudState.zoneAProgressPct ?? 0)
              : obj.label === "B"
                ? (hudState.zoneBProgressPct ?? 0)
                : 0;
          const cap = obj.label === "A" ? hudState.zoneACaptured : hudState.zoneBCaptured;

          ctx.save();
          ctx.strokeStyle = cap ? "#d4ff3b" : pct > 0 ? "#f59e0b" : "rgba(148, 163, 184, 0.72)";
          ctx.fillStyle = cap
            ? "rgba(212, 255, 59, 0.22)"
            : pct > 0
              ? "rgba(245, 158, 11, 0.16)"
              : "rgba(148, 163, 184, 0.08)";
          ctx.lineWidth = cap || pct > 0 ? 2 : 1.4;

          if (ovPxPoly && ovPxPoly.length >= 3) {
            ctx.beginPath();
            let sx = 0;
            let sy = 0;
            ovPxPoly.forEach((v, i) => {
              const cp = basePixelToCanvas(v.x, v.y);
              sx += cp.cx;
              sy += cp.cy;
              if (i === 0) ctx.moveTo(cp.cx, cp.cy);
              else ctx.lineTo(cp.cx, cp.cy);
            });
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            pt = { cx: sx / ovPxPoly.length, cy: sy / ovPxPoly.length };
          } else if (ovWorldPoly && ovWorldPoly.length >= 3) {
            ctx.beginPath();
            let sx = 0;
            let sy = 0;
            ovWorldPoly.forEach((v, i) => {
              const cp = toCanvas(v.x, v.z);
              sx += cp.cx;
              sy += cp.cy;
              if (i === 0) ctx.moveTo(cp.cx, cp.cy);
              else ctx.lineTo(cp.cx, cp.cy);
            });
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            pt = { cx: sx / ovWorldPoly.length, cy: sy / ovWorldPoly.length };
          } else {
            const boxW = Math.max(22, (obj.widthM ?? 11.5) * mapScalePx);
            const boxH = Math.max(22, (obj.depthM ?? 11.5) * mapScalePx);
            ctx.fillRect(pt.cx - boxW / 2, pt.cy - boxH / 2, boxW, boxH);
            ctx.strokeRect(pt.cx - boxW / 2, pt.cy - boxH / 2, boxW, boxH);
          }
          ctx.restore();

          ctx.fillStyle = cap ? "#e2ff70" : "#f8fafc";
          ctx.font = "700 11px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.textAlign = "center";
          ctx.fillText(cap ? `${obj.label} ✓` : pct > 0 ? `${obj.label} ${pct}%` : obj.label, pt.cx, pt.cy + 4);
        }
      }

      // 6. Spawns (◆ spawns this rotation + ○ recent individual respawns) — binary-searched
      if (showSpawns && spawnEventsSorted.length > 0) {
        const spawnWindowStart =
          replay.meta.mode === "hardpoint" && roundObj
            ? roundObj.startMs
            : Math.max(0, frameMs - 15_000);
        for (let i = lowerBoundByTime(spawnEventsSorted, spawnWindowStart); i < spawnEventsSorted.length; i++) {
          const ev = spawnEventsSorted[i];
          if (ev.tMs > frameMs) break;
          if (ev.x === undefined || ev.z === undefined) continue;
          const sp = toCanvas(ev.x, ev.z);
          const col = ev.team === 1 ? tColors[1].fill : tColors[0].fill;
          const isFreshRespawn = frameMs - ev.tMs <= 4500;
          drawSpawnMarker(ctx, sp.cx, sp.cy, col, isFreshRespawn ? "respawn_ring" : "rotation_diamond");
        }
      }

      // 6b. Standalone Spawn Pop Ripples — binary-searched
      if (showSpawnPops && spawnEventsSorted.length > 0) {
        for (let i = lowerBoundByTime(spawnEventsSorted, frameMs - 450); i < spawnEventsSorted.length; i++) {
          const ev = spawnEventsSorted[i];
          if (ev.tMs > frameMs) break;
          if (ev.x === undefined || ev.z === undefined) continue;
          const popAge = frameMs - ev.tMs;
          const spPt = toCanvas(ev.x, ev.z);
          const spCol = ev.team === 1 ? tColors[1].fill : tColors[0].fill;
          const spProg = Math.min(1, Math.max(0, popAge / 450));
          ctx.save();
          ctx.globalAlpha = Math.max(0.06, 1 - spProg);
          ctx.beginPath();
          ctx.arc(spPt.cx, spPt.cy, 8 + spProg * 16, 0, Math.PI * 2);
          ctx.strokeStyle = spCol;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
        }
      }

      // 7. Ghost Replay Overlay (aligned by liveStartMs and matched team perspective)
      if (ghostSmoothCache && ghostReplay && showGhost) {
        const ghostFrameMs = Math.max(
          0,
          frameMs - (replay.meta.liveStartMs ?? 0) + (ghostReplay.meta.liveStartMs ?? 0),
        );
        const gUsTeam: TeamId =
          ghostFocusTeam ??
          ghostReplay.players.find((p) => !p.isSpectator && (ghostReplay.meta.povPlayerIds.includes(p.id) || p.isPov))
            ?.team ??
          0;
        const gColors =
          gUsTeam === 0 ? DEFAULT_TEAM_PALETTE : { 0: DEFAULT_TEAM_PALETTE[1], 1: DEFAULT_TEAM_PALETTE[0] };
        const gEntities = evaluateSmoothFrame(ghostSmoothCache, ghostFrameMs, ghostPlayerMap);
        for (const ge of gEntities) {
          if (!ge.alive) continue;
          const c = toCanvas(ge.x, ge.z);
          ctx.save();
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.arc(c.cx, c.cy, 6.5, 0, Math.PI * 2);
          ctx.strokeStyle = gColors[ge.player.team].fill;
          ctx.globalAlpha = 0.55;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.font = "600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.textAlign = "center";
          ctx.fillStyle = gColors[ge.player.team].fill;
          ctx.fillText(`G`, c.cx, c.cy + 3);
          ctx.restore();
        }
      }

      // 8. Smoothed Movement Trails (solid for real updates, dashed for estimated smooth glide, never crossing deaths)
      if (showTrails) {
        const trails = extractSmoothTrails(smoothCache, frameMs, 5500);
        for (const [pid, pts] of trails) {
          if (pts.length < 2) continue;
          const p = playerMap.get(pid);
          if (!p || p.isSpectator) continue;
          ctx.save();
          ctx.strokeStyle = tColors[p.team].trail;
          ctx.lineWidth = followedPlayerId === pid ? 2.4 : 1.6;
          for (let i = 1; i < pts.length; i++) {
            const a = toCanvas(pts[i - 1].x, pts[i - 1].z);
            const b = toCanvas(pts[i].x, pts[i].z);
            ctx.beginPath();
            ctx.setLineDash(pts[i].estimated ? [4, 3] : []);
            ctx.moveTo(a.cx, a.cy);
            ctx.lineTo(b.cx, b.cy);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // 9. Persistent Death ✕ Spots — binary-searched
      if (showDeathMarks && killEventsSorted.length > 0) {
        const killWindowStart = showAllMatchDeaths
          ? 0
          : replay.meta.mode === "snd" && roundObj
            ? roundObj.startMs
            : Math.max(0, frameMs - 12_000);

        for (let i = lowerBoundByTime(killEventsSorted, killWindowStart); i < killEventsSorted.length; i++) {
          const kev = killEventsSorted[i];
          if (kev.tMs > frameMs) break;
          const vPlayer = kev.targetId ? playerMap.get(kev.targetId) : undefined;
          const kx = kev.x;
          const kz = kev.z;
          if (kx === undefined || kz === undefined) continue;

          const dp = toCanvas(kx, kz);
          const ageMs = frameMs - kev.tMs;
          const alpha =
            showAllMatchDeaths || replay.meta.mode === "snd"
              ? 0.92
              : ageMs > 9000
                ? Math.max(0.25, 1 - (ageMs - 9000) / 3000)
                : 0.92;

          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.arc(dp.cx, dp.cy, 7, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(10, 12, 16, 0.92)";
          ctx.fill();
          ctx.strokeStyle = vPlayer ? tColors[vPlayer.team].fill : "#94a3b8";
          ctx.lineWidth = 1.5;
          ctx.stroke();

          ctx.strokeStyle = "#f8fafc";
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(dp.cx - 3.2, dp.cy - 3.2);
          ctx.lineTo(dp.cx + 3.2, dp.cy + 3.2);
          ctx.moveTo(dp.cx + 3.2, dp.cy - 3.2);
          ctx.lineTo(dp.cx - 3.2, dp.cy + 3.2);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 10. Smoothed 60fps Player Entities + Support Lines + Aim Cones + Knife Badges
      const entities = evaluateSmoothFrame(smoothCache, frameMs, playerMap);
      const entityById = new Map<string, SmoothedEntityFrame>();
      for (const e of entities) entityById.set(e.playerId, e);

      if (showKillLines && killEventsSorted.length > 0) {
        for (let i = lowerBoundByTime(killEventsSorted, frameMs - 3000); i < killEventsSorted.length; i++) {
          const kev = killEventsSorted[i];
          if (kev.tMs > frameMs) break;
          const kEnt = kev.actorId ? entityById.get(kev.actorId) : undefined;
          const vEnt = kev.targetId ? entityById.get(kev.targetId) : undefined;
          if (kEnt && kev.x !== undefined && kev.z !== undefined) {
            const from = toCanvas(kEnt.x, kEnt.z);
            const to = toCanvas(kev.x, kev.z);
            const killerColor = tColors[kEnt.player.team].fill;
            ctx.save();
            ctx.setLineDash([4, 3]);
            ctx.strokeStyle = killerColor;
            ctx.globalAlpha = 0.85;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(from.cx, from.cy);
            ctx.lineTo(to.cx, to.cy);
            ctx.stroke();

            // 2.5D Vertical Kill-Line Delta Badge (+4.2m ↑ / -3.8m ↓) for cross-floor gunfights
            const victimY = typeof kev.y === "number" && Number.isFinite(kev.y) ? kev.y : vEnt?.y;
            if (typeof victimY === "number" && Number.isFinite(kEnt.y)) {
              const dy = kEnt.y - victimY;
              if (Math.abs(dy) >= 1.5 && Math.hypot(to.cx - from.cx, to.cy - from.cy) >= 24) {
                const mx = (from.cx + to.cx) / 2;
                const my = (from.cy + to.cy) / 2;
                const label = `${dy > 0 ? "+" : ""}${dy.toFixed(1)}m ${dy > 0 ? "↑" : "↓"}`;
                ctx.setLineDash([]);
                ctx.font = "700 8.5px ui-monospace, SFMono-Regular, Menlo, monospace";
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                const tw = ctx.measureText(label).width + 8;
                ctx.fillStyle = "rgba(8, 10, 14, 0.9)";
                ctx.beginPath();
                ctx.roundRect(mx - tw / 2, my - 6.5, tw, 13, 3);
                ctx.fill();
                ctx.strokeStyle = dy > 0 ? "rgba(56, 189, 248, 0.75)" : "rgba(251, 191, 36, 0.75)";
                ctx.lineWidth = 0.9;
                ctx.stroke();
                ctx.fillStyle = dy > 0 ? "#7dd3fc" : "#fde68a";
                ctx.fillText(label, mx, my + 0.5);
              }
            }
            ctx.restore();
          }
        }
      }

      // Live Crossfire Arcs (50°–140° pinch kills) & Stacked/Lined-Up Warning Arcs
      if (showCrossfires) {
        for (const cf of crossfireAnalysis.crossfires) {
          if (cf.tMs > frameMs + 150 || cf.tMs < frameMs - 2800) continue;
          const ageFrac = Math.max(0, Math.min(1, (frameMs - cf.tMs) / 2800));
          const alpha = Math.max(0.18, 1 - ageFrac * 0.75);
          const kPt = toCanvas(cf.killerPos.x, cf.killerPos.z);
          const pPt = toCanvas(cf.partnerPos.x, cf.partnerPos.z);
          const vPt = toCanvas(cf.victimPos.x, cf.victimPos.z);

          ctx.save();
          ctx.globalAlpha = alpha;
          // Partner support ray (emerald dashed)
          ctx.strokeStyle = "#34d399";
          ctx.lineWidth = 1.6;
          ctx.setLineDash([5, 3]);
          ctx.beginPath();
          ctx.moveTo(pPt.cx, pPt.cy);
          ctx.lineTo(vPt.cx, vPt.cy);
          ctx.stroke();

          // Curved angle sector around victim showing the pinch geometry
          const angK = Math.atan2(kPt.cy - vPt.cy, kPt.cx - vPt.cx);
          const angP = Math.atan2(pPt.cy - vPt.cy, pPt.cx - vPt.cx);
          let diff = angP - angK;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          ctx.setLineDash([]);
          ctx.fillStyle = "rgba(16, 185, 129, 0.16)";
          ctx.strokeStyle = "rgba(52, 211, 153, 0.85)";
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(vPt.cx, vPt.cy);
          ctx.arc(vPt.cx, vPt.cy, 20, angK, angK + diff, diff < 0);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          // Crisp crossfire angle pill
          const midAng = angK + diff / 2;
          const lx = vPt.cx + Math.cos(midAng) * 28;
          const ly = vPt.cy + Math.sin(midAng) * 28;
          const cfLabel = `${cf.angleDeg}° CF`;
          ctx.font = "700 8.5px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          const cw = ctx.measureText(cfLabel).width + 8;
          ctx.fillStyle = "rgba(6, 78, 59, 0.92)";
          ctx.beginPath();
          ctx.roundRect(lx - cw / 2, ly - 6, cw, 12, 3);
          ctx.fill();
          ctx.strokeStyle = "#34d399";
          ctx.lineWidth = 0.9;
          ctx.stroke();
          ctx.fillStyle = "#a7f3d0";
          ctx.fillText(cfLabel, lx, ly + 0.5);
          ctx.restore();
        }

        for (const sw of crossfireAnalysis.stackedWarnings) {
          if (sw.tMs > frameMs + 200 || sw.tMs < frameMs - 1800) continue;
          const aPt = toCanvas(sw.posA.x, sw.posA.z);
          const bPt = toCanvas(sw.posB.x, sw.posB.z);
          ctx.save();
          ctx.globalAlpha = 0.85;
          ctx.strokeStyle = sw.punished ? "#f87171" : "#fbbf24";
          ctx.lineWidth = 1.6;
          ctx.setLineDash([2.5, 2.5]);
          ctx.beginPath();
          ctx.moveTo(aPt.cx, aPt.cy);
          ctx.lineTo(bPt.cx, bPt.cy);
          ctx.stroke();
          const mx = (aPt.cx + bPt.cx) / 2;
          const my = (aPt.cy + bPt.cy) / 2 - 10;
          const tag = sw.punished ? "STACKED ✕" : "STACKED";
          ctx.setLineDash([]);
          ctx.font = "700 8px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          const swW = ctx.measureText(tag).width + 7;
          ctx.fillStyle = sw.punished ? "rgba(127, 29, 29, 0.92)" : "rgba(120, 53, 15, 0.9)";
          ctx.beginPath();
          ctx.roundRect(mx - swW / 2, my - 5.5, swW, 11, 2.5);
          ctx.fill();
          ctx.fillStyle = sw.punished ? "#fecaca" : "#fde68a";
          ctx.fillText(tag, mx, my + 0.5);
          ctx.restore();
        }
      }

      if (showTeamShape) {
        const focusTeamId: TeamId = effectiveUsTeam;
        const focusAlive = entities.filter((e) => e.alive && e.player.team === focusTeamId);
        ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "center";
        for (let i = 0; i < focusAlive.length; i++) {
          let bestNbr: (typeof focusAlive)[number] | null = null;
          let bestDist = Infinity;
          for (let j = 0; j < focusAlive.length; j++) {
            if (i === j) continue;
            const d = Math.hypot(focusAlive[i].x - focusAlive[j].x, focusAlive[i].z - focusAlive[j].z);
            if (d < bestDist) {
              bestDist = d;
              bestNbr = focusAlive[j];
            }
          }
          if (bestNbr && bestDist <= 28 && focusAlive[i].playerId < bestNbr.playerId) {
            const aPt = toCanvas(focusAlive[i].x, focusAlive[i].z);
            const bPt = toCanvas(bestNbr.x, bestNbr.z);
            const isClose = bestDist <= 12;
            ctx.save();
            if (!isClose) ctx.setLineDash([4, 3]);
            ctx.strokeStyle = isClose ? "rgba(34, 197, 94, 0.72)" : "rgba(234, 179, 8, 0.68)";
            ctx.lineWidth = 1.35;
            ctx.beginPath();
            ctx.moveTo(aPt.cx, aPt.cy);
            ctx.lineTo(bPt.cx, bPt.cy);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = isClose ? "#86efac" : "#fde047";
            ctx.fillText(`${Math.round(bestDist)}m`, (aPt.cx + bPt.cx) / 2, (aPt.cy + bPt.cy) / 2 - 3);
            ctx.restore();
          }
        }
      }

      // ↝ Rotation distance lines toward next / rotating Hardpoint
      if (showRotationLines && rotTargetHill) {
        const hPt = toCanvas(rotTargetHill.x, rotTargetHill.z);
        ctx.save();
        ctx.font = "600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "center";
        for (const ent of entities) {
          if (!ent.alive) continue;
          const distM = Math.hypot(rotTargetHill.x - ent.x, rotTargetHill.z - ent.z);
          if (distM < 12) continue;
          const pPt = toCanvas(ent.x, ent.z);
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle =
            ent.player.team === effectiveUsTeam ? "rgba(212, 255, 59, 0.55)" : "rgba(239, 68, 68, 0.5)";
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(pPt.cx, pPt.cy);
          ctx.lineTo(hPt.cx, hPt.cy);
          ctx.stroke();
          ctx.setLineDash([]);
          const lx = pPt.cx + (hPt.cx - pPt.cx) * 0.35;
          const ly = pPt.cy + (hPt.cy - pPt.cy) * 0.35;
          ctx.fillStyle = "rgba(11, 13, 17, 0.85)";
          ctx.fillRect(lx - 14, ly - 7, 28, 11);
          ctx.fillStyle = ent.player.team === effectiveUsTeam ? "#e2ff70" : "#fca5a5";
          ctx.fillText(`${Math.round(distM)}m`, lx, ly + 1);
        }
        ctx.restore();
      }

      // Utility Projectiles (Trophy, Smoke cloud + timer, Frag trajectories + blast rings + ✓/✕ badges)
      if (showUtility && replay.utilityProjectiles) {
        for (const proj of replay.utilityProjectiles) {
          const teamCol = proj.team === 1 ? tColors[1].fill : tColors[0].fill;
          drawUtilityEffect(
            ctx,
            proj,
            frameMs,
            toCanvas,
            mapScalePx,
            teamCol,
            utilityImpactMap.get(proj.objectId),
          );
        }
      }

      // 0x06 Bullet Tracers, Headshot Sparks & Floating Damage Numbers
      if (showTracers || showDamageNumbers) {
        const windowMs = showDamageNumbers ? 600 : 180;
        const tracers = evaluateBulletTracersAtTime(replay, frameMs, windowMs, smoothCache);
        for (const tr of tracers) {
          const ageMs = frameMs - tr.tMs;
          const fromPt = toCanvas(tr.fromX, tr.fromZ);
          const toPt = toCanvas(tr.toX, tr.toZ);
          const trColor = tr.team === 1 ? tColors[1] : tColors[0];

          if (showTracers && ageMs <= 180) {
            const fade = Math.max(0.08, 1 - ageMs / 180);
            ctx.save();
            ctx.globalAlpha = fade;
            ctx.strokeStyle = tr.headshot ? "#facc15" : trColor.fill;
            ctx.lineWidth = tr.headshot ? 2.2 : 1.5;
            ctx.beginPath();
            ctx.moveTo(fromPt.cx, fromPt.cy);
            ctx.lineTo(toPt.cx, toPt.cy);
            ctx.stroke();

            ctx.fillStyle = tr.headshot ? "#fef08a" : trColor.stroke;
            ctx.beginPath();
            ctx.arc(toPt.cx, toPt.cy, tr.headshot ? 3.5 : 2.1, 0, Math.PI * 2);
            ctx.fill();

            if (tr.headshot) {
              ctx.strokeStyle = "#facc15";
              ctx.lineWidth = 1.6;
              ctx.beginPath();
              ctx.moveTo(toPt.cx - 6, toPt.cy);
              ctx.lineTo(toPt.cx + 6, toPt.cy);
              ctx.moveTo(toPt.cx, toPt.cy - 6);
              ctx.lineTo(toPt.cx, toPt.cy + 6);
              ctx.stroke();
            }
            ctx.restore();
          }

          if (showDamageNumbers && tr.damage > 0 && ageMs <= 600) {
            const dmgProgress = ageMs / 600;
            const riseY = toPt.cy - 11 - dmgProgress * 18;
            ctx.save();
            ctx.globalAlpha = Math.max(0.05, 1 - dmgProgress);
            ctx.font = tr.headshot
              ? "700 10px ui-monospace, SFMono-Regular, Menlo, monospace"
              : "600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace";
            ctx.textAlign = "center";
            ctx.fillStyle = tr.headshot ? "#facc15" : "#f8fafc";
            ctx.fillText(
              `-${Math.round(tr.damage)}${tr.headshot ? " HS" : ""}`,
              toPt.cx,
              riseY,
            );
            ctx.restore();
          }
        }
      }

      latestEntitiesRef.current = entities;

      // Living Players
      for (const ent of entities) {
        if (!ent.alive) continue;
        const pt = toCanvas(ent.x, ent.z);
        const colors = tColors[ent.player.team];
        const isFollowed = followedPlayerId === ent.playerId;
        const isOnPoint = Boolean(activeHillObj && pointInZoneShape(ent.x, ent.z, activeHillObj));

        const rad = (ent.yawDeg * Math.PI) / 180;
        const fwdWx = Math.sin(rad);
        const fwdWz = Math.cos(rad);
        const sx = activeMatrix[0] * fwdWx + activeMatrix[1] * fwdWz;
        const sy = activeMatrix[3] * fwdWx + activeMatrix[4] * fwdWz;
        const canvasYaw = Math.atan2(sy, sx);

        ctx.save();
        const staleAlpha = (1 - 0.65 * ent.stale) * (ent.isEstimated ? 0.75 : 1);
        const floorDimmed =
          (floorFocus === "2f" && ent.elevation !== "upper") ||
          (floorFocus === "1f" && ent.elevation === "upper");
        ctx.globalAlpha = floorDimmed ? Math.min(0.26, staleAlpha) : Math.max(0.2, staleAlpha);

        // 2.5D Elevation Drop-Shadow & Halo for 2F / Elevated Players
        if (ent.elevation === "upper" && !floorDimmed) {
          ctx.save();
          ctx.fillStyle = "rgba(0, 0, 0, 0.52)";
          ctx.beginPath();
          ctx.ellipse(pt.cx + 3, pt.cy + 5.2, 7.2, 4.2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(pt.cx, pt.cy, 8.6, 0, Math.PI * 2);
          ctx.strokeStyle =
            floorFocus === "2f" ? "rgba(248, 250, 252, 0.85)" : "rgba(248, 250, 252, 0.36)";
          ctx.lineWidth = floorFocus === "2f" ? 1.8 : 1.1;
          ctx.stroke();
          ctx.restore();
        }

        if (showCones && ent.hasFreshView) {
          const coneLen = 28;
          const spread = Math.PI / 6;

          ctx.beginPath();
          ctx.moveTo(pt.cx, pt.cy);
          ctx.arc(pt.cx, pt.cy, coneLen, canvasYaw - spread, canvasYaw + spread);
          ctx.closePath();
          ctx.fillStyle = colors.cone;
          ctx.fill();

          ctx.strokeStyle = colors.stroke;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(pt.cx, pt.cy);
          ctx.lineTo(pt.cx + Math.cos(canvasYaw) * 11, pt.cy + Math.sin(canvasYaw) * 11);
          ctx.stroke();
        }

        // Stance & Movement FX
        const isJumping = ent.stance === "jump" || (ent.vy !== undefined && ent.vy > 0.35);
        if (showStanceFx) {
          if (ent.stance === "slide") {
            ctx.save();
            ctx.strokeStyle = "#e0f2fe";
            ctx.lineWidth = 1.5;
            for (const offset of [9.5, 13.5]) {
              const bx = pt.cx - Math.cos(canvasYaw) * offset;
              const by = pt.cy - Math.sin(canvasYaw) * offset;
              ctx.beginPath();
              ctx.moveTo(
                bx + Math.cos(canvasYaw - 2.35) * 4.5,
                by + Math.sin(canvasYaw - 2.35) * 4.5,
              );
              ctx.lineTo(bx, by);
              ctx.lineTo(
                bx + Math.cos(canvasYaw + 2.35) * 4.5,
                by + Math.sin(canvasYaw + 2.35) * 4.5,
              );
              ctx.stroke();
            }
            ctx.restore();
          } else if (isJumping) {
            ctx.save();
            ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
            ctx.beginPath();
            ctx.ellipse(pt.cx, pt.cy + 5.5, 5.2, 2.5, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = "#f8fafc";
            ctx.lineWidth = 1.25;
            ctx.beginPath();
            ctx.arc(pt.cx, pt.cy, 8.8, -Math.PI * 0.85, -Math.PI * 0.15);
            ctx.stroke();
            ctx.restore();
          } else if (ent.stance === "crouch") {
            ctx.save();
            ctx.setLineDash([2.5, 2.5]);
            ctx.beginPath();
            ctx.arc(pt.cx, pt.cy, 8.2, 0, Math.PI * 2);
            ctx.strokeStyle = colors.stroke;
            ctx.lineWidth = 1.1;
            ctx.stroke();
            ctx.restore();
          } else if (ent.stance === "mantle") {
            ctx.save();
            ctx.strokeStyle = "#fbbf24";
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.arc(pt.cx, pt.cy - 1, 9.5, -Math.PI * 0.8, -Math.PI * 0.2);
            ctx.stroke();
            ctx.restore();
          }
        }

        if (isOnPoint && !isFollowed) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(pt.cx, pt.cy, 9.2, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(250, 204, 21, 0.92)";
          ctx.lineWidth = 1.8;
          ctx.stroke();
          ctx.restore();
        }

        const isSelectedRing = !isFollowed && selectedPlayerId === ent.playerId;
        if (ent.stale > 0 || ent.isEstimated || isFollowed || isSelectedRing) {
          ctx.save();
          if (ent.stale > 0 || ent.isEstimated) ctx.setLineDash([2.5, 2.5]);
          ctx.beginPath();
          ctx.arc(pt.cx, pt.cy, isFollowed ? 11.5 : isSelectedRing ? 10.8 : 9.5, 0, Math.PI * 2);
          ctx.strokeStyle = isFollowed ? "#facc15" : isSelectedRing ? "#38bdf8" : "#ffffff";
          ctx.lineWidth = isFollowed || isSelectedRing ? 2 : 1.25;
          ctx.stroke();
          ctx.restore();
        }

        if (showStanceFx && ent.stance === "prone") {
          ctx.save();
          ctx.translate(pt.cx, pt.cy);
          ctx.rotate(canvasYaw);
          ctx.beginPath();
          ctx.roundRect(-9.5, -4, 19, 8, 4);
          ctx.fillStyle = colors.fill;
          ctx.fill();
          ctx.strokeStyle = "#08090a";
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.restore();
        } else {
          ctx.beginPath();
          ctx.arc(pt.cx, pt.cy, 6.5, 0, Math.PI * 2);
          ctx.fillStyle = colors.fill;
          ctx.fill();
          ctx.strokeStyle = "#08090a";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }

        // Prominent 2F (▲) / Underground (▼) marker on shoulder
        drawElevationTriangle(ctx, pt.cx, pt.cy, ent.elevation);

        if (bombState.carrierId === ent.playerId) {
          ctx.fillStyle = "#ef4444";
          ctx.fillRect(pt.cx + 5, pt.cy - 13, 13, 13);
          ctx.fillStyle = "#ffffff";
          ctx.font = "700 10px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.textAlign = "center";
          ctx.fillText("B", pt.cx + 11.5, pt.cy - 3);
        }

        // Compact 24px Live HP Bar under player dot
        if (showHpBars) {
          const hpFrac = Math.max(0, Math.min(1, (ent.hp ?? 100) / 100));
          const barW = 24;
          const barH = 3.5;
          const bx = pt.cx - barW / 2;
          const by = pt.cy + 9;
          ctx.fillStyle = "rgba(11, 13, 17, 0.88)";
          ctx.fillRect(bx - 0.5, by - 0.5, barW + 1, barH + 1);
          ctx.fillStyle = hpFrac > 0.6 ? "#10b981" : hpFrac >= 0.3 ? "#f59e0b" : "#ef4444";
          ctx.fillRect(bx, by, Math.max(1, barW * hpFrac), barH);
        }

        if (showStancePills) {
          const stShort = ent.stance ? STANCE_SHORT_LABEL[ent.stance] ?? "" : "";
          const ammoTxt =
            ent.ammoInMag !== undefined
              ? ent.ammoReserve !== undefined
                ? `${ent.ammoInMag}/${ent.ammoReserve}`
                : `${ent.ammoInMag}`
              : "";
          const pillText = [stShort, ammoTxt].filter(Boolean).join(" · ");
          if (pillText) {
            ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
            ctx.textAlign = "center";
            const pw = ctx.measureText(pillText).width + 8;
            const py = pt.cy + (showHpBars ? 14 : 10);
            ctx.fillStyle = "rgba(11, 13, 17, 0.88)";
            ctx.fillRect(pt.cx - pw / 2, py, pw, 12.5);
            ctx.fillStyle = "#e2e8f0";
            ctx.fillText(pillText, pt.cx, py + 9.5);
          }
        }

        if (ent.isMeleeOut) {
          drawKnifeBadge(ctx, pt.cx, pt.cy);
        }
        ctx.restore();
      }

      // Second pass: Player IGN labels with zoom-aware & clip-export scaling, truncation, viewport clamping & collision dodge
      const exportOv = exportRenderOverrideRef.current;
      const shouldDrawNames = exportOv ? exportOv.labelMode !== "off" : showNames;
      if (shouldDrawNames) {
        const curZoom = cameraRef.current.zoom;
        const isCompactExport = exportOv?.labelMode === "compact";
        const isZoomedOutNormal = !exportOv && curZoom <= 1.15;
        const fontPx = isCompactExport ? 8.5 : isZoomedOutNormal ? 9.5 : 10.5;
        const labelH = isCompactExport ? 11.5 : isZoomedOutNormal ? 12.5 : 14;
        const maxChars = isCompactExport ? 9 : isZoomedOutNormal ? 10 : logicalW < 520 ? 11 : 14;
        const padX = isCompactExport ? 6 : 8;
        const yOffset = isCompactExport ? 20 : 23;
        const bgStyle = isCompactExport ? "rgba(8, 9, 10, 0.72)" : isZoomedOutNormal ? "rgba(8, 9, 10, 0.78)" : "rgba(8, 9, 10, 0.84)";

        const placed: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
        const activeFocusPid = exportOv?.focusPlayerId ?? followedPlayerId;
        const sortedForLabels = entities
          .filter((e) => {
            if (!e.alive) return false;
            if (exportOv?.labelMode === "focus_only") {
              if (exportOv.focusPlayerId) return e.playerId === exportOv.focusPlayerId;
              if (exportOv.focusTeamId !== null) return e.player.team === exportOv.focusTeamId;
            }
            return true;
          })
          .sort((a, b) => {
            const aPri = a.playerId === activeFocusPid || a.playerId === selectedPlayerId ? 1 : 0;
            const bPri = b.playerId === activeFocusPid || b.playerId === selectedPlayerId ? 1 : 0;
            return bPri - aPri;
          });
        ctx.save();
        ctx.font = `500 ${fontPx}px ui-sans-serif, system-ui, sans-serif`;
        ctx.textAlign = "center";
        for (const ent of sortedForLabels) {
          const pt = toCanvas(ent.x, ent.z);
          if (pt.cx < -40 || pt.cx > logicalW + 40 || pt.cy < -40 || pt.cy > logicalH + 40) continue;
          const displayIgn = truncateIgn(ent.player.ign, maxChars);
          const labelW = ctx.measureText(displayIgn).width + padX;
          let lx = Math.max(labelW / 2 + 2, Math.min(logicalW - labelW / 2 - 2, pt.cx));
          let ly = pt.cy - yOffset;
          const overlaps = (x: number, y: number) =>
            placed.some(
              (b) => x - labelW / 2 < b.x1 + 2 && x + labelW / 2 > b.x0 - 2 && y < b.y1 + 1 && y + labelH > b.y0 - 1,
            );
          for (let attempt = 0; attempt < 4 && overlaps(lx, ly); attempt++) {
            const dir = attempt % 2 === 0 ? -1 : 1;
            const step = Math.ceil((attempt + 1) / 2) * (labelH + 1.5);
            ly = pt.cy - yOffset + dir * step;
          }
          ly = Math.max(2, Math.min(logicalH - labelH - 2, ly));
          placed.push({ x0: lx - labelW / 2, y0: ly, x1: lx + labelW / 2, y1: ly + labelH });

          const staleAlpha = (1 - 0.65 * ent.stale) * (ent.isEstimated ? 0.8 : 1);
          ctx.globalAlpha = Math.max(0.35, staleAlpha);
          ctx.fillStyle = bgStyle;
          ctx.fillRect(lx - labelW / 2, ly, labelW, labelH);
          ctx.fillStyle = ent.playerId === activeFocusPid ? "#facc15" : "#f1f5f9";
          ctx.fillText(displayIgn, lx, ly + labelH - 3);
        }
        ctx.restore();
      }

      // 11. Draw Saved Annotations (scoped to active round or ±5s unless showAllAnnotations) + Local Draft Strokes
      const drawGeom = (geom: AnnotationGeometry, color: string, label?: string | null) => {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = 2.5;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        if (
          (geom.type === "stroke" || geom.type === "polyline" || geom.type === "polygon") &&
          Array.isArray(geom.points) &&
          geom.points.length > 0
        ) {
          ctx.beginPath();
          geom.points.forEach((wp, i) => {
            const c = toCanvas(wp.x, wp.z);
            if (i === 0) ctx.moveTo(c.cx, c.cy);
            else ctx.lineTo(c.cx, c.cy);
          });
          if (geom.type === "polygon") ctx.closePath();
          ctx.stroke();
        } else if ((geom.type === "arrow" || geom.type === "line") && geom.from && geom.to) {
          const f = toCanvas(geom.from.x, geom.from.z);
          const t = toCanvas(geom.to.x, geom.to.z);
          ctx.beginPath();
          ctx.moveTo(f.cx, f.cy);
          ctx.lineTo(t.cx, t.cy);
          ctx.stroke();
          if (geom.type === "arrow") drawArrowHead(ctx, f.cx, f.cy, t.cx, t.cy, 11);
        } else if (geom.type === "circle" && geom.center) {
          const c = toCanvas(geom.center.x, geom.center.z);
          const rPx = Math.max(8, geom.radiusM * Math.max(1, mapScalePx));
          ctx.beginPath();
          ctx.arc(c.cx, c.cy, rPx, 0, Math.PI * 2);
          ctx.globalAlpha = 0.16;
          ctx.fill();
          ctx.globalAlpha = 0.9;
          ctx.stroke();
        } else if (geom.type === "pin" && geom.point) {
          const c = toCanvas(geom.point.x, geom.point.z);
          ctx.beginPath();
          ctx.arc(c.cx, c.cy, 7, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.fill();
          ctx.strokeStyle = "#08090a";
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(c.cx, c.cy, 2.5, 0, Math.PI * 2);
          ctx.fillStyle = "#08090a";
          ctx.fill();
          if (label) {
            const shortLbl = truncateIgn(label, 24);
            ctx.font = "600 10.5px ui-sans-serif, system-ui, sans-serif";
            const lw = ctx.measureText(shortLbl).width + 10;
            ctx.fillStyle = "rgba(8, 9, 10, 0.9)";
            ctx.fillRect(c.cx - lw / 2, c.cy - 24, lw, 15);
            ctx.strokeStyle = color;
            ctx.lineWidth = 1;
            ctx.strokeRect(c.cx - lw / 2, c.cy - 24, lw, 15);
            ctx.fillStyle = "#f4f5f7";
            ctx.textAlign = "center";
            ctx.fillText(shortLbl, c.cx, c.cy - 13);
          }
        }
        ctx.restore();
      };

      const persistedAnnotationIds = new Set(annotations.map((a) => a.id));
      for (const ann of annotations) {
        if (!showAllAnnotations) {
          const inRound = Boolean(roundObj && ann.roundLabel && ann.roundLabel === roundObj.label);
          const nearTime = ann.tMs !== null && Math.abs(ann.tMs - frameMs) <= 5000;
          if (!inRound && !nearTime && (ann.roundLabel !== null || ann.tMs !== null)) {
            continue;
          }
        }
        const g = ann.geometry as AnnotationGeometry | undefined;
        if (g && typeof g === "object" && "type" in g) {
          drawGeom(g, ann.color ?? "#ef4444", ann.label);
        }
      }
      for (const ls of localStrokes) {
        if (ls.persistedId && persistedAnnotationIds.has(ls.persistedId)) continue;
        drawGeom(ls.geometry, ls.color);
      }

      // 12. In-Progress Drawing Preview (read from ref so rAF loop never restarts per pointermove)
      const liveDraft = draftPointsPxRef.current;
      if (liveDraft.length > 0) {
        ctx.save();
        ctx.strokeStyle = drawColor;
        ctx.lineWidth = 2.5;
        ctx.lineCap = "round";
        if (drawTool === "arrow" && liveDraft.length >= 2) {
          const f = liveDraft[0];
          const l = liveDraft[liveDraft.length - 1];
          ctx.beginPath();
          ctx.moveTo(f.x, f.y);
          ctx.lineTo(l.x, l.y);
          ctx.stroke();
          drawArrowHead(ctx, f.x, f.y, l.x, l.y, 11);
        } else if (drawTool === "circle" && liveDraft.length >= 2) {
          const f = liveDraft[0];
          const l = liveDraft[liveDraft.length - 1];
          const r = Math.max(8, Math.hypot(l.x - f.x, l.y - f.y));
          ctx.beginPath();
          ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          ctx.beginPath();
          liveDraft.forEach((p, i) => {
            if (i === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          });
          ctx.stroke();
        }
        ctx.restore();
      }

      // 13. Film Room Overlays: Remote Host Strokes, Pulsing Map Pings & Live Laser Pointer
      const remoteStrokes = remoteStrokesRef.current;
      if (remoteStrokes.length > 0) {
        for (const rs of remoteStrokes) {
          drawGeom(rs.geometry, rs.color);
        }
      }

      const nowWallMs = Date.now();
      const activePings = mapPingsRef.current.filter((p) => nowWallMs - p.createdAtMs <= 3500);
      if (activePings.length !== mapPingsRef.current.length) {
        mapPingsRef.current = activePings;
      }
      for (const ping of activePings) {
        const age = (nowWallMs - ping.createdAtMs) / 3500;
        const alpha = Math.max(0, 1 - age);
        const c = toCanvas(ping.wx, ping.wz);
        ctx.save();
        ctx.globalAlpha = alpha;
        // Expanding radar rings
        const ringR = 10 + age * 28;
        ctx.strokeStyle = ping.color;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(c.cx, c.cy, ringR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(c.cx, c.cy, 5, 0, Math.PI * 2);
        ctx.fillStyle = ping.color;
        ctx.fill();
        ctx.strokeStyle = "#08090a";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        const lbl = truncateIgn(ping.senderName, 14);
        ctx.font = "600 10px ui-sans-serif, system-ui, sans-serif";
        const lw = ctx.measureText(lbl).width + 10;
        ctx.fillStyle = "rgba(8, 9, 10, 0.88)";
        ctx.fillRect(c.cx - lw / 2, c.cy - 24, lw, 14);
        ctx.strokeStyle = ping.color;
        ctx.lineWidth = 1;
        ctx.strokeRect(c.cx - lw / 2, c.cy - 24, lw, 14);
        ctx.fillStyle = "#f4f5f7";
        ctx.textAlign = "center";
        ctx.fillText(lbl, c.cx, c.cy - 13.5);
        ctx.restore();
      }

      const laser = remoteLaserRef.current;
      if (laser && laser.active) {
        const c = toCanvas(laser.wx, laser.wz);
        ctx.save();
        const grad = ctx.createRadialGradient(c.cx, c.cy, 1, c.cx, c.cy, 16);
        grad.addColorStop(0, laser.color);
        grad.addColorStop(0.4, "rgba(212, 255, 59, 0.45)");
        grad.addColorStop(1, "rgba(212, 255, 59, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(c.cx, c.cy, 16, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(c.cx, c.cy, 3.5, 0, Math.PI * 2);
        ctx.fill();

        if (laser.senderName) {
          const lbl = truncateIgn(laser.senderName, 14);
          ctx.font = "600 10px ui-sans-serif, system-ui, sans-serif";
          const lw = ctx.measureText(lbl).width + 8;
          ctx.fillStyle = "rgba(8, 9, 10, 0.88)";
          ctx.fillRect(c.cx + 10, c.cy - 8, lw, 14);
          ctx.fillStyle = laser.color;
          ctx.textAlign = "left";
          ctx.fillText(lbl, c.cx + 14, c.cy + 2);
        }
        ctx.restore();
      }

      ctx.restore();
    },
    [
      replay,
      rotations,
      effectiveHills,
      durationMs,
      activeMatrix,
      activeVectorMeta,
      layerMode,
      bgImg,
      showMapBg,
      alignOpen,
      editZonesMode,
      selectedZoneId,
      alignFootprints,
      alignOpacity,
      alignContrast,
      alignMirrorX,
      alignMirrorY,
      mirrorReplayX,
      flipReplayY,
      showCallouts,
      showHeatmap,
      heatmapKind,
      heatmapResult,
      showSpawns,
      showSpawnPops,
      showHpBars,
      showTracers,
      showStanceFx,
      showDamageNumbers,
      showStancePills,
      ghostSmoothCache,
      ghostReplay,
      ghostFocusTeam,
      showGhost,
      ghostPlayerMap,
      showTrails,
      playerMap,
      followedPlayerId,
      showDeathMarks,
      showAllMatchDeaths,
      smoothCache,
      spawnEventsSorted,
      killEventsSorted,
      showKillLines,
      showCrossfires,
      floorFocus,
      crossfireAnalysis,
      stratOverlay,
      casterMode,
      casterChroma,
      showTeamShape,
      showRotationLines,
      showUtility,
      utilityImpactMap,
      showCones,
      showNames,
      showAllAnnotations,
      swapTeams,
      effectiveUsTeam,
      basePixelToAlignedPixel,
      worldToAlignedPixel,
      selectedPlayerId,
      annotations,
      localStrokes,
      drawTool,
      drawColor,
      getViewportTransform,
    ],
  );

  // Compute desired camera state for Followed Player or Auto-Focus Gunfights
  const computeFocusCameraTarget = useCallback(
    (frameMs: number): CameraState | null => {
      const fid = followedPlayerIdRef.current;
      const isAuto = autoFocusRef.current;
      if (!fid && !isAuto) return null;

      let wx: number | null = null;
      let wz: number | null = null;
      let targetZoom = 1.95;

      const entities = evaluateSmoothFrame(smoothCache, frameMs, playerMap);
      if (fid) {
        const ent = entities.find((e) => e.playerId === fid);
        if (ent) {
          wx = ent.x;
          wz = ent.z;
          targetZoom = Math.max(1.95, cameraRef.current.zoom);
        }
      } else if (isAuto) {
        // Priority 1: Active gunfight kill within ±1.5s
        let bestKill: (typeof killEventsSorted)[number] | null = null;
        let bestDt = Infinity;
        for (const kev of killEventsSorted) {
          const dt = Math.abs(kev.tMs - frameMs);
          if (dt <= 1500 && dt < bestDt) {
            bestDt = dt;
            bestKill = kev;
          }
        }
        if (bestKill) {
          const kEnt = bestKill.actorId ? entities.find((e) => e.playerId === bestKill.actorId) : undefined;
          const vEnt = bestKill.targetId ? entities.find((e) => e.playerId === bestKill.targetId) : undefined;
          if (kEnt && vEnt) {
            wx = (kEnt.x + vEnt.x) / 2;
            wz = (kEnt.z + vEnt.z) / 2;
          } else if (bestKill.x !== undefined && bestKill.z !== undefined) {
            wx = bestKill.x;
            wz = bestKill.z;
          }
          targetZoom = previewMode ? 2.35 : 1.85;
        } else {
          // Priority 2: Tightest living opposing combat pair within 22m
          const t0 = entities.filter((e) => e.alive && e.player.team === 0);
          const t1 = entities.filter((e) => e.alive && e.player.team === 1);
          let bestPairDist = 22;
          for (const a of t0) {
            for (const b of t1) {
              const d = Math.hypot(a.x - b.x, a.z - b.z);
              if (d < bestPairDist) {
                bestPairDist = d;
                wx = (a.x + b.x) / 2;
                wz = (a.z + b.z) / 2;
                targetZoom = previewMode ? 2.15 : 1.75;
              }
            }
          }
          // Priority 3: Active Hardpoint hill
          if (wx === null && replay.meta.mode === "hardpoint" && effectiveHills.length > 0) {
            const rnd = replay.rounds.find((r) => frameMs >= r.startMs && frameMs <= r.endMs) ?? replay.rounds[0];
            const hill = rnd?.hillIndex !== undefined ? effectiveHills.find((h) => h.index === rnd.hillIndex) : effectiveHills[0];
            if (hill) {
              wx = hill.x;
              wz = hill.z;
              targetZoom = previewMode ? 2.0 : 1.5;
            }
          }
        }
      }

      if (wx === null || wz === null) return null;
      const { w: logicalW, h: logicalH } = stageDimsRef.current;
      const mapW = Math.max(1, bgDims.w);
      const mapH = Math.max(1, bgDims.h);
      const baseScale = Math.min(logicalW / mapW, logicalH / mapH);
      const cx0 = (logicalW - mapW * baseScale) / 2;
      const cy0 = (logicalH - mapH * baseScale) / 2;
      const p = worldToAlignedPixel(wx, wz);
      const rawCam: CameraState = {
        zoom: targetZoom,
        panX: (logicalW / 2 - cx0) * targetZoom - p.x * baseScale * targetZoom,
        panY: (logicalH / 2 - cy0) * targetZoom - p.y * baseScale * targetZoom,
      };
      return clampCamera(rawCam, logicalW, logicalH);
    },
    [previewMode, smoothCache, playerMap, killEventsSorted, replay.meta.mode, replay.rounds, effectiveHills, bgDims, worldToAlignedPixel],
  );

  // Snap preview camera directly onto the opening fight once the stage & map dimensions are ready
  const didInitialPreviewSnapRef = useRef(false);
  useEffect(() => {
    if (!previewMode || didInitialPreviewSnapRef.current) return;
    if (stageDimsRef.current.w <= 0 || bgDims.w <= 0) return;
    const snap = () => {
      const target = computeFocusCameraTarget(timeRef.current);
      if (!target) return false;
      cameraRef.current = target;
      setCamera(target);
      renderFrameRef.current(timeRef.current);
      return true;
    };
    const id = window.requestAnimationFrame(() => {
      if (snap()) didInitialPreviewSnapRef.current = true;
    });
    return () => window.cancelAnimationFrame(id);
  }, [previewMode, bgDims.w, bgDims.h, computeFocusCameraTarget]);

  // Smoothly glide camera onto Followed Player or Auto-Focus target even while paused
  useEffect(() => {
    if (playing || (!followedPlayerId && !autoFocus)) return;
    let rafId = 0;
    let lastTs = performance.now();
    const startTs = lastTs;

    const easeStep = (now: number) => {
      const dt = Math.min(50, Math.max(1, now - lastTs));
      lastTs = now;
      const target = computeFocusCameraTarget(timeRef.current);
      if (!target) return;

      const cur = cameraRef.current;
      const alpha = 1 - Math.exp(-dt * 0.012);
      const next: CameraState = {
        zoom: cur.zoom + (target.zoom - cur.zoom) * alpha,
        panX: cur.panX + (target.panX - cur.panX) * alpha,
        panY: cur.panY + (target.panY - cur.panY) * alpha,
      };
      cameraRef.current = next;
      renderFrame(timeRef.current);

      const err = Math.abs(target.zoom - next.zoom) * 100 + Math.hypot(target.panX - next.panX, target.panY - next.panY);
      if (err > 0.6 && now - startTs < 650) {
        rafId = requestAnimationFrame(easeStep);
      } else {
        cameraRef.current = target;
        setCamera(target);
        renderFrame(timeRef.current);
      }
    };

    rafId = requestAnimationFrame(easeStep);
    return () => cancelAnimationFrame(rafId);
  }, [playing, followedPlayerId, autoFocus, timeMs, computeFocusCameraTarget, renderFrame]);

  const renderFrameRef = useRef(renderFrame);
  renderFrameRef.current = renderFrame;

  // Sync HiDPI backing store directly to full stage width × height (fills stage edge-to-edge with 1:1 uniform world scale, zero dead sidebars & zero stretch)
  useEffect(() => {
    const syncStageAndBacking = () => {
      const stage = stageRef.current;
      const c = canvasRef.current;
      const availW = stage && stage.clientWidth > 0 ? Math.floor(stage.clientWidth) : 960;
      const availH = stage && stage.clientHeight > 0 ? Math.floor(stage.clientHeight) : 660;
      stageDimsRef.current = { w: availW, h: availH };
      if (c) {
        const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
        const targetW = Math.max(1, Math.round(availW * dpr));
        const targetH = Math.max(1, Math.round(availH * dpr));
        if (c.width !== targetW) c.width = targetW;
        if (c.height !== targetH) c.height = targetH;
      }
      renderFrameRef.current(timeRef.current);
    };
    syncStageAndBacking();
    const ro =
      typeof ResizeObserver !== "undefined" && stageRef.current
        ? new ResizeObserver(() => {
            syncStageAndBacking();
          })
        : null;
    if (ro && stageRef.current) ro.observe(stageRef.current);
    const onFsChange = () => {
      const isNativeFs = document.fullscreenElement === containerRef.current;
      setIsFullscreen(isNativeFs);
      syncStageAndBacking();
    };
    if (typeof window === "undefined") {
      return () => ro?.disconnect();
    }
    window.addEventListener("resize", syncStageAndBacking);
    document?.addEventListener("fullscreenchange", onFsChange);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", syncStageAndBacking);
      document?.removeEventListener("fullscreenchange", onFsChange);
    };
  }, [isActive]);

  useEffect(() => {
    if (playing) return;
    renderFrame(timeMs);
  }, [renderFrame, playing, timeMs, camera]);

  // 60fps requestAnimationFrame Loop (imperative canvas draws + smooth Focus damping + 250ms React HUD sync)
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTs = performance.now();
    let lastReactSync = performance.now();

    const step = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - lastTs));
      lastTs = now;
      const prev = timeRef.current;
      let next = Math.min(durationMs, prev + dt * speed);
      const duelLoop = duelLoopRangeRef.current;
      if (duelLoop && next >= duelLoop.endMs) {
        next = duelLoop.startMs;
      }
      timeRef.current = next;

      const focusTarget = computeFocusCameraTarget(next);
      if (focusTarget) {
        const cur = cameraRef.current;
        const alpha = 1 - Math.exp(-dt * 0.0085);
        cameraRef.current = {
          zoom: cur.zoom + (focusTarget.zoom - cur.zoom) * alpha,
          panX: cur.panX + (focusTarget.panX - cur.panX) * alpha,
          panY: cur.panY + (focusTarget.panY - cur.panY) * alpha,
        };
      }

      renderFrame(next);

      const slides = latestEntitiesRef.current
        .filter((e) => e.alive && e.stance === "slide")
        .map((e) => ({ playerId: e.playerId }));
      audioEngineRef.current?.advance(prev, next, speed, replay, slides);

      if (now - lastReactSync >= 250 || next >= durationMs) {
        lastReactSync = now;
        onTimeChangeRef.current(Math.round(next));
        if (focusTarget) {
          setCamera({ ...cameraRef.current });
        }
      }

      // Film Room host throttled broadcast during continuous playback (~10Hz)
      const session = filmRoomSessionRef.current;
      if (session && session.role === "host" && now - lastHostSyncBroadcastRef.current >= 100) {
        lastHostSyncBroadcastRef.current = now;
        session.sendSyncState({
          timeMs: Math.round(next),
          playing: true,
          speed,
          camera: { ...cameraRef.current },
          layerMode,
        });
      }

      // Highlight Reel auto-stepping between detected Turning Points
      if (reelActiveRef.current) {
        const pts = turningPointsRef.current;
        const curPt = pts[reelIndexRef.current];
        if (!curPt) {
          reelActiveRef.current = false;
          setReelActive(false);
        } else if (next >= curPt.clipEndMs) {
          const nextIdx = reelIndexRef.current + 1;
          if (nextIdx < pts.length) {
            const nextPt = pts[nextIdx];
            reelIndexRef.current = nextIdx;
            setReelIndex(nextIdx);
            timeRef.current = nextPt.clipStartMs;
            onTimeChangeRef.current(Math.round(nextPt.clipStartMs));
            rafId = requestAnimationFrame(step);
            return;
          } else {
            reelActiveRef.current = false;
            setReelActive(false);
            setPlaying(false);
            onTimeChangeRef.current(Math.round(next));
            return;
          }
        }
      }

      if (next >= durationMs) {
        if (loop) {
          timeRef.current = windowStartMs;
          onTimeChangeRef.current(Math.round(windowStartMs));
          rafId = requestAnimationFrame(step);
          return;
        }
        setPlaying(false);
        return;
      }
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [playing, speed, durationMs, loop, windowStartMs, layerMode, renderFrame, computeFocusCameraTarget]);

  const handleSelectTurningPoint = useCallback(
    (pt: TurningPointItem, idx: number) => {
      audioEngineRef.current?.ensureContext();
      setReelIndex(idx);
      reelIndexRef.current = idx;
      timeRef.current = pt.clipStartMs;
      onTimeChange(pt.clipStartMs);
      if (pt.focusPos && cameraRef.current.zoom > 1.05) {
        const { w: logicalW, h: logicalH } = stageDimsRef.current;
        const mapW = Math.max(1, bgDims.w);
        const mapH = Math.max(1, bgDims.h);
        const baseScale = Math.min(logicalW / mapW, logicalH / mapH);
        const cx0 = (logicalW - mapW * baseScale) / 2;
        const cy0 = (logicalH - mapH * baseScale) / 2;
        const p = worldToAlignedPixel(pt.focusPos.x, pt.focusPos.z);
        const targetZoom = cameraRef.current.zoom;
        const nextCam = clampCamera(
          {
            zoom: targetZoom,
            panX: (logicalW / 2 - cx0) * targetZoom - p.x * baseScale * targetZoom,
            panY: (logicalH / 2 - cy0) * targetZoom - p.y * baseScale * targetZoom,
          },
          logicalW,
          logicalH,
        );
        cameraRef.current = nextCam;
        setCamera(nextCam);
      }
      setPlaying(true);
    },
    [onTimeChange, bgDims, worldToAlignedPixel],
  );

  // Compute smooth target camera for Tactical Video Clip Exporter (1 Player, Team Squad Bounding Box, Auto Action, Current, Full Map)
  const computeExportCameraTarget = useCallback(
    (frameMs: number, framing: ClipFramingConfig): CameraState | null => {
      const { w: logicalW, h: logicalH } = stageDimsRef.current;
      const mapW = Math.max(1, bgDims.w);
      const mapH = Math.max(1, bgDims.h);
      const baseScale = Math.min(logicalW / mapW, logicalH / mapH);
      const cx0 = (logicalW - mapW * baseScale) / 2;
      const cy0 = (logicalH - mapH * baseScale) / 2;

      if (framing.cameraMode === "full_map") {
        return { zoom: 1, panX: 0, panY: 0 };
      }
      if (framing.cameraMode === "current") {
        return preExportCameraRef.current ? { ...preExportCameraRef.current } : { ...cameraRef.current };
      }

      const zoomMult =
        framing.zoomPreset === "tight" ? 1.24 : framing.zoomPreset === "wide" ? 0.8 : 1.0;

      const buildCamAtWorld = (wx: number, wz: number, targetZoom: number): CameraState => {
        const clampedZoom = Math.max(1.1, Math.min(3.2, targetZoom));
        const p = worldToAlignedPixel(wx, wz);
        return clampCamera(
          {
            zoom: clampedZoom,
            panX: (logicalW / 2 - cx0) * clampedZoom - p.x * baseScale * clampedZoom,
            panY: (logicalH / 2 - cy0) * clampedZoom - p.y * baseScale * clampedZoom,
          },
          logicalW,
          logicalH,
        );
      };

      const entities = evaluateSmoothFrame(smoothCache, frameMs, playerMap);

      if (framing.cameraMode === "player" && framing.focusPlayerId) {
        const target = entities.find((e) => e.playerId === framing.focusPlayerId);
        if (target) {
          return buildCamAtWorld(target.x, target.z, 2.2 * zoomMult);
        }
        return null;
      }

      if (framing.cameraMode === "team") {
        const targetTeam: TeamId =
          framing.focusTeamSide === "us" ? effectiveUsTeam : effectiveUsTeam === 0 ? 1 : 0;
        const aliveSquad = entities.filter((e) => e.alive && e.player.team === targetTeam);
        if (aliveSquad.length > 0) {
          let minPx = Infinity;
          let maxPx = -Infinity;
          let minPy = Infinity;
          let maxPy = -Infinity;
          for (const ent of aliveSquad) {
            const p = worldToAlignedPixel(ent.x, ent.z);
            if (p.x < minPx) minPx = p.x;
            if (p.x > maxPx) maxPx = p.x;
            if (p.y < minPy) minPy = p.y;
            if (p.y > maxPy) maxPy = p.y;
          }
          const spanPx = Math.max(120, (maxPx - minPx) * 1.45);
          const spanPy = Math.max(120, (maxPy - minPy) * 1.45);
          const fitScale = Math.min(logicalW / spanPx, logicalH / spanPy);
          const desiredZoom = Math.max(1.25, Math.min(2.45, fitScale / Math.max(0.0001, baseScale)));
          const midPx = (minPx + maxPx) / 2;
          const midPy = (minPy + maxPy) / 2;
          return clampCamera(
            {
              zoom: desiredZoom,
              panX: (logicalW / 2 - cx0) * desiredZoom - midPx * baseScale * desiredZoom,
              panY: (logicalH / 2 - cy0) * desiredZoom - midPy * baseScale * desiredZoom,
            },
            logicalW,
            logicalH,
          );
        }
      }

      // Default: "auto_action" — track active gunfights/kills cluster or active Hardpoint hill
      const recentKills: Array<{ x: number; z: number }> = [];
      for (const k of killEventsSorted) {
        if (k.tMs >= frameMs - 3000 && k.tMs <= frameMs + 2500) {
          if (typeof k.x === "number" && typeof k.z === "number") {
            recentKills.push({ x: k.x, z: k.z });
          } else if (k.actorId) {
            const ent = entities.find((e) => e.playerId === k.actorId);
            if (ent) recentKills.push({ x: ent.x, z: ent.z });
          }
        }
      }
      if (recentKills.length > 0) {
        const avgX = recentKills.reduce((s, p) => s + p.x, 0) / recentKills.length;
        const avgZ = recentKills.reduce((s, p) => s + p.z, 0) / recentKills.length;
        return buildCamAtWorld(avgX, avgZ, 2.0 * zoomMult);
      }
      if (replay.meta.mode === "hardpoint" && effectiveHills.length > 0) {
        const rnd = replay.rounds.find((r) => frameMs >= r.startMs && frameMs <= r.endMs) ?? replay.rounds[0];
        const hill =
          rnd?.hillIndex !== undefined ? effectiveHills.find((h) => h.index === rnd.hillIndex) : effectiveHills[0];
        if (hill) {
          return buildCamAtWorld(hill.x, hill.z, 1.8 * zoomMult);
        }
      }
      const aliveAll = entities.filter((e) => e.alive);
      if (aliveAll.length > 0) {
        const avgX = aliveAll.reduce((s, e) => s + e.x, 0) / aliveAll.length;
        const avgZ = aliveAll.reduce((s, e) => s + e.z, 0) / aliveAll.length;
        return buildCamAtWorld(avgX, avgZ, 1.75 * zoomMult);
      }
      return { zoom: 1, panX: 0, panY: 0 };
    },
    [bgDims, worldToAlignedPixel, smoothCache, playerMap, effectiveUsTeam, killEventsSorted, replay.meta.mode, replay.rounds, effectiveHills],
  );

  const handleRenderExportFrame = useCallback(
    (frameMs: number, dtMs: number, framing: ClipFramingConfig) => {
      const targetTeamId: TeamId | null =
        framing.cameraMode === "team"
          ? framing.focusTeamSide === "us"
            ? effectiveUsTeam
            : effectiveUsTeam === 0
              ? 1
              : 0
          : null;

      exportRenderOverrideRef.current = {
        labelMode: framing.labelMode,
        focusPlayerId: framing.cameraMode === "player" ? framing.focusPlayerId : null,
        focusTeamId: targetTeamId,
      };

      if (dtMs === 0) {
        preExportCameraRef.current = { ...cameraRef.current };
        const initialCam = computeExportCameraTarget(frameMs, framing);
        if (initialCam) {
          cameraRef.current = initialCam;
        }
      } else {
        const targetCam = computeExportCameraTarget(frameMs, framing);
        if (targetCam) {
          const cur = cameraRef.current;
          const alpha = 1 - Math.exp(-dtMs * 0.0085);
          cameraRef.current = {
            zoom: cur.zoom + (targetCam.zoom - cur.zoom) * alpha,
            panX: cur.panX + (targetCam.panX - cur.panX) * alpha,
            panY: cur.panY + (targetCam.panY - cur.panY) * alpha,
          };
        }
      }

      timeRef.current = frameMs;
      renderFrameRef.current(frameMs);
    },
    [effectiveUsTeam, computeExportCameraTarget],
  );

  const handleFinishExport = useCallback(
    (restoreTimeMs: number) => {
      exportRenderOverrideRef.current = null;
      if (preExportCameraRef.current) {
        cameraRef.current = preExportCameraRef.current;
        setCamera(preExportCameraRef.current);
        preExportCameraRef.current = null;
      }
      timeRef.current = restoreTimeMs;
      renderFrameRef.current(restoreTimeMs);
      onTimeChange(restoreTimeMs);
    },
    [onTimeChange],
  );

  const handleToggleHighlightReel = useCallback(() => {
    if (turningPoints.length === 0) return;
    if (reelActive) {
      setReelActive(false);
      reelActiveRef.current = false;
      setPlaying(false);
      return;
    }
    audioEngineRef.current?.ensureContext();
    const first = turningPoints[0];
    setReelIndex(0);
    reelIndexRef.current = 0;
    setReelActive(true);
    reelActiveRef.current = true;
    timeRef.current = first.clipStartMs;
    onTimeChange(first.clipStartMs);
    setPlaying(true);
  }, [turningPoints, reelActive, onTimeChange]);

  const broadcastFilmRoomState = useCallback(
    (overrides?: { timeMs?: number; playing?: boolean; speed?: number; camera?: CameraState; layerMode?: MapLayerMode }) => {
      const session = filmRoomSessionRef.current;
      if (!session || session.role !== "host") return;
      lastHostSyncBroadcastRef.current = performance.now();
      session.sendSyncState({
        timeMs: Math.round(overrides?.timeMs ?? timeRef.current),
        playing: overrides?.playing ?? playing,
        speed: overrides?.speed ?? speed,
        camera: overrides?.camera ?? { ...cameraRef.current },
        layerMode: overrides?.layerMode ?? layerMode,
      });
    },
    [playing, speed, layerMode],
  );
  const broadcastFilmRoomStateRef = useRef(broadcastFilmRoomState);
  broadcastFilmRoomStateRef.current = broadcastFilmRoomState;

  // Trigger ping fade animation loop even while paused so radar pings always animate smoothly
  const startPingAnimationLoop = useCallback(() => {
    let rafId = 0;
    const tick = () => {
      const alive = mapPingsRef.current.some((p) => Date.now() - p.createdAtMs <= 3500);
      renderFrameRef.current(timeRef.current);
      if (alive) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Connect / disconnect Coach Film Room realtime session
  useEffect(() => {
    if (previewMode || !filmRoomId) {
      filmRoomSessionRef.current?.leave();
      filmRoomSessionRef.current = null;
      remoteLaserRef.current = null;
      remoteStrokesRef.current = [];
      setFilmRoomStatus("disconnected");
      setFilmRoomParticipants([]);
      return;
    }

    const session = createFilmRoomSession({
      replayId: String(replayId ?? replay.meta.mapId ?? "replay"),
      roomId: filmRoomId,
      role: filmRoomRole,
      userName: filmRoomUserName,
      handlers: {
        onStatusChange: setFilmRoomStatus,
        onParticipantsChange: setFilmRoomParticipants,
        onSyncState: (state) => {
          if (filmRoomRole !== "viewer" || !followHostRef.current) return;
          const drift = Math.abs(timeRef.current - state.timeMs);
          if (drift > 350 || !state.playing) {
            timeRef.current = state.timeMs;
            onTimeChangeRef.current(state.timeMs);
          }
          setPlaying(state.playing);
          if (VALID_PLAYBACK_SPEEDS.has(state.speed)) {
            setSpeed(state.speed);
          }
          if (state.camera) {
            const clamped = clampCamera(state.camera, stageDimsRef.current.w, stageDimsRef.current.h);
            cameraRef.current = clamped;
            setCamera(clamped);
          }
          if (state.layerMode) {
            setLayerMode(state.layerMode as MapLayerMode);
          }
          renderFrameRef.current(timeRef.current);
        },
        onLaser: (laser) => {
          remoteLaserRef.current = laser.active ? laser : null;
          renderFrameRef.current(timeRef.current);
        },
        onPing: (ping) => {
          mapPingsRef.current = [...mapPingsRef.current.slice(-8), ping];
          startPingAnimationLoop();
        },
        onStrokes: ({ strokes }) => {
          remoteStrokesRef.current = strokes;
          renderFrameRef.current(timeRef.current);
        },
        onSyncRequested: () => {
          broadcastFilmRoomStateRef.current();
          if (localStrokesRef.current.length > 0) {
            session.sendStrokes(
              localStrokesRef.current.map((s) => ({
                id: s.id,
                color: s.color,
                geometry: s.geometry,
              })),
            );
          }
        },
        onHostEnded: () => {
          setFilmRoomNotice("Coach ended this Film Room session.");
          setFilmRoomId(null);
        },
      },
    });

    filmRoomSessionRef.current = session;
    setFilmRoomTransport(session.transport);
    setFilmRoomNotice(null);

    return () => {
      session.leave();
      if (filmRoomSessionRef.current === session) {
        filmRoomSessionRef.current = null;
      }
      remoteLaserRef.current = null;
      remoteStrokesRef.current = [];
    };
  }, [previewMode, filmRoomId, filmRoomRole, replayId, replay.meta.mapId, filmRoomUserName, startPingAnimationLoop]);

  // Host immediately broadcasts discrete state changes (play/pause, speed, camera, layer, and paused seeks)
  useEffect(() => {
    if (!filmRoomId || filmRoomRole !== "host") return;
    broadcastFilmRoomState();
  }, [filmRoomId, filmRoomRole, playing, speed, layerMode, camera, broadcastFilmRoomState]);

  useEffect(() => {
    if (!filmRoomId || filmRoomRole !== "host" || playing) return;
    broadcastFilmRoomState({ timeMs });
  }, [filmRoomId, filmRoomRole, playing, timeMs, broadcastFilmRoomState]);

  useEffect(() => {
    const session = filmRoomSessionRef.current;
    if (!session || session.role !== "host") return;
    session.sendStrokes(
      localStrokes.map((s) => ({
        id: s.id,
        color: s.color,
        geometry: s.geometry,
      })),
    );
  }, [localStrokes, filmRoomId, filmRoomRole]);

  const handleStartFilmRoom = useCallback(() => {
    if (filmRoomId) return;
    const code = generateFilmRoomCode();
    setFilmRoomNotice(null);
    setFilmRoomRole("host");
    setFilmRoomId(code);
    setFollowHost(true);
    setActivePopover("none");
    if (typeof window !== "undefined" && replayId) {
      const url = buildFilmRoomShareUrl(replayId, code, timeRef.current);
      window.history.replaceState({}, "", url);
      navigator.clipboard?.writeText(url).catch(() => {});
    }
  }, [filmRoomId, replayId]);

  const handleCopyFilmRoomInvite = useCallback(() => {
    if (!filmRoomId || typeof window === "undefined") return;
    const url = replayId
      ? buildFilmRoomShareUrl(replayId, filmRoomId, timeRef.current)
      : (() => {
          const u = new URL(window.location.href);
          u.searchParams.set("room", filmRoomId);
          return u.toString();
        })();
    navigator.clipboard?.writeText(url).catch(() => {});
  }, [filmRoomId, replayId]);

  const handleLeaveFilmRoom = useCallback(() => {
    const session = filmRoomSessionRef.current;
    if (session) {
      if (filmRoomRole === "host") session.endRoom();
      else session.leave();
    }
    setFilmRoomId(null);
    setLaserMode(false);
    setPingMode(false);
    remoteLaserRef.current = null;
    remoteStrokesRef.current = [];
    if (typeof window !== "undefined") {
      const u = new URL(window.location.href);
      if (u.searchParams.has("room")) {
        u.searchParams.delete("room");
        window.history.replaceState({}, "", u.toString());
      }
    }
  }, [filmRoomRole]);

  const clientToLogical = (clientX: number, clientY: number): { x: number; y: number } => {
    const c = canvasRef.current!;
    const rect = c.getBoundingClientRect();
    const { w: logicalW, h: logicalH } = stageDimsRef.current;
    return {
      x: rect.width > 0 ? ((clientX - rect.left) * logicalW) / rect.width : 0,
      y: rect.height > 0 ? ((clientY - rect.top) * logicalH) / rect.height : 0,
    };
  };

  const logicalToWorld = useCallback(
    (lx: number, ly: number): WorldPoint2D => {
      const { w: logicalW, h: logicalH } = stageDimsRef.current;
      const { scale, offsetX, offsetY } = getViewportTransform(logicalW, logicalH);
      return alignedPixelToWorld((lx - offsetX) / scale, (ly - offsetY) / scale);
    },
    [alignedPixelToWorld, getViewportTransform],
  );

  const eraseAtLogicalPoint = useCallback(
    (lx: number, ly: number) => {
      const { w: logicalW, h: logicalH } = stageDimsRef.current;
      const { scale, offsetX, offsetY } = getViewportTransform(logicalW, logicalH);
      const hitStroke = (geom: AnnotationGeometry): boolean => {
        const toLx = (wp: WorldPoint2D) => {
          const p = worldToAlignedPixel(wp.x, wp.z);
          return { x: p.x * scale + offsetX, y: p.y * scale + offsetY };
        };
        if ((geom.type === "arrow" || geom.type === "line") && geom.from && geom.to) {
          const a = toLx(geom.from);
          const b = toLx(geom.to);
          return pointToSegmentDist(lx, ly, a.x, a.y, b.x, b.y) <= 14;
        }
        if ((geom.type === "stroke" || geom.type === "polyline" || geom.type === "polygon") && geom.points.length > 0) {
          for (let i = 0; i < geom.points.length - 1; i++) {
            const a = toLx(geom.points[i]);
            const b = toLx(geom.points[i + 1]);
            if (pointToSegmentDist(lx, ly, a.x, a.y, b.x, b.y) <= 14) return true;
          }
          const only = toLx(geom.points[0]);
          return Math.hypot(lx - only.x, ly - only.y) <= 14;
        }
        if (geom.type === "circle" && geom.center) {
          const c = toLx(geom.center);
          const rPx = Math.max(8, geom.radiusM * Math.max(1, Math.hypot(activeMatrix[0], activeMatrix[3]) * scale));
          return Math.abs(Math.hypot(lx - c.x, ly - c.y) - rPx) <= 16;
        }
        if (geom.type === "pin" && geom.point) {
          const c = toLx(geom.point);
          return Math.hypot(lx - c.x, ly - c.y) <= 16;
        }
        return false;
      };

      // Pure update outside React state updater (safe under StrictMode; never triggers confirm() storms)
      const curr = localStrokesRef.current;
      const hitIdx = curr.findIndex((s) => hitStroke(s.geometry));
      if (hitIdx >= 0) {
        const next = curr.filter((_, idx) => idx !== hitIdx);
        localStrokesRef.current = next;
        setUndoStack((u) => [...u.slice(-24), curr]);
        setRedoStack([]);
        setLocalStrokes(next);
        return;
      }

      // If user explicitly taps/drags over a single saved annotation (with dedupe guard), delete cleanly once
      if (onDeleteAnnotation && interactionRef.current.kind === "erase") {
        const hitAnn = annotations.find((ann) => {
          if (deletingIdsRef.current.has(ann.id)) return false;
          const g = ann.geometry as AnnotationGeometry | undefined;
          return Boolean(g && hitStroke(g));
        });
        if (hitAnn) {
          deletingIdsRef.current.add(hitAnn.id);
          Promise.resolve(onDeleteAnnotation(hitAnn.id))
            .catch((err) => {
              setTelestratorError(err instanceof Error ? err.message : "Failed to delete annotation");
            })
            .finally(() => {
              deletingIdsRef.current.delete(hitAnn.id);
            });
        }
      }
    },
    [activeMatrix, getViewportTransform, worldToAlignedPixel, annotations, onDeleteAnnotation],
  );

  const handleWheelRef = useRef<(e: WheelEvent) => void>(() => {});
  handleWheelRef.current = (e: WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    if (alignOpen && e.shiftKey) {
      setCustomMatrixOverride((prev) =>
        adjustAffineMatrix(prev ?? baseWorldMatrix, {
          scaleMul: factor,
          pivotPx: alignPivot.x,
          pivotPy: alignPivot.y,
        }),
      );
      return;
    }

    const pt = clientToLogical(e.clientX, e.clientY);
    setCamera((prev) =>
      computeZoomAtPoint(
        prev,
        stageDimsRef.current.w,
        stageDimsRef.current.h,
        prev.zoom * factor,
        pt.x,
        pt.y,
      ),
    );
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheelNative = (e: WheelEvent) => handleWheelRef.current(e);
    const onTouchStartNative = (e: TouchEvent) => {
      if (e.touches.length > 1) e.preventDefault();
    };
    const onTouchMoveNative = (e: TouchEvent) => {
      e.preventDefault();
    };
    const onGestureNative = (e: Event) => {
      e.preventDefault();
    };
    canvas.addEventListener("wheel", onWheelNative, { passive: false });
    canvas.addEventListener("touchstart", onTouchStartNative, { passive: false });
    canvas.addEventListener("touchmove", onTouchMoveNative, { passive: false });
    canvas.addEventListener("gesturestart", onGestureNative, { passive: false });
    canvas.addEventListener("gesturechange", onGestureNative, { passive: false });
    canvas.addEventListener("gestureend", onGestureNative, { passive: false });
    return () => {
      canvas.removeEventListener("wheel", onWheelNative);
      canvas.removeEventListener("touchstart", onTouchStartNative);
      canvas.removeEventListener("touchmove", onTouchMoveNative);
      canvas.removeEventListener("gesturestart", onGestureNative);
      canvas.removeEventListener("gesturechange", onGestureNative);
      canvas.removeEventListener("gestureend", onGestureNative);
    };
  }, []);

  useEffect(() => {
    if (!isFullscreen) {
      setImmersiveHud(false);
      return;
    }
    const prevOverflow = document.body.style.overflow;
    const prevOverscroll = document.documentElement.style.overscrollBehavior;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overscrollBehavior = "none";
    const blockGesture = (e: Event) => e.preventDefault();
    document.addEventListener("gesturestart", blockGesture, { passive: false });
    document.addEventListener("gesturechange", blockGesture, { passive: false });
    return () => {
      document.body.style.overflow = prevOverflow;
      document.documentElement.style.overscrollBehavior = prevOverscroll;
      document.removeEventListener("gesturestart", blockGesture);
      document.removeEventListener("gesturechange", blockGesture);
    };
  }, [isFullscreen]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const pt = clientToLogical(e.clientX, e.clientY);
    activePointersRef.current.set(e.pointerId, pt);

    // 2nd finger down always transitions seamlessly into pinch-to-zoom + 2-finger pan
    if (activePointersRef.current.size === 2) {
      const [baseP1, baseP2] = Array.from(activePointersRef.current.values());
      draftPointsPxRef.current = [];
      setDraftPointsPx([]);
      renderFrameRef.current(timeRef.current);
      if (followedPlayerIdRef.current) updateFollowedPlayer(null);
      if (autoFocusRef.current) setAutoFocus(false);
      interactionRef.current = {
        kind: "pinch",
        baseCam: { ...cameraRef.current },
        baseP1,
        baseP2,
      };
      return;
    }

    if (pingModeRef.current && filmRoomSessionRef.current && drawTool === "select" && !alignOpen) {
      const world = logicalToWorld(pt.x, pt.y);
      const ping = filmRoomSessionRef.current.sendPing({
        wx: Math.round(world.x * 100) / 100,
        wz: Math.round(world.z * 100) / 100,
        color: filmRoomRole === "host" ? "#d4ff3b" : "#38bdf8",
      });
      mapPingsRef.current = [...mapPingsRef.current.slice(-8), ping];
      startPingAnimationLoop();
      return;
    }

    if (alignOpen && editZonesMode && drawTool === "select") {
      const { scale, offsetX, offsetY } = getViewportTransform(
        stageDimsRef.current.w,
        stageDimsRef.current.h,
      );
      let hitZone: (typeof effectiveHills)[number] | null = null;
      let minDist = e.pointerType === "touch" ? 36 : 28;
      for (const hill of effectiveHills) {
        const p = worldToAlignedPixel(hill.x, hill.z);
        const cx = p.x * scale + offsetX;
        const cy = p.y * scale + offsetY;
        const d = Math.hypot(pt.x - cx, pt.y - cy);
        if (d < minDist) {
          minDist = d;
          hitZone = hill;
        }
      }
      if (hitZone) {
        const zid = canonicalHillZoneId(hitZone);
        setSelectedZoneId(zid);
        interactionRef.current = { kind: "zone_drag", zoneId: zid, zoneLabel: hitZone.label };
        return;
      }
    }
    if (alignOpen && drawTool === "select") {
      interactionRef.current = { kind: "align_drag", lastPxX: pt.x, lastPxY: pt.y };
      return;
    }
    if (drawTool === "eraser") {
      interactionRef.current = { kind: "erase" };
      eraseAtLogicalPoint(pt.x, pt.y);
      return;
    }
    if (drawTool !== "select") {
      interactionRef.current = { kind: "draw" };
      draftPointsPxRef.current = [pt];
      setDraftPointsPx([pt]);
      renderFrameRef.current(timeRef.current);
      return;
    }
    interactionRef.current = {
      kind: "pan",
      startX: pt.x,
      startY: pt.y,
      basePanX: cameraRef.current.panX,
      basePanY: cameraRef.current.panY,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = clientToLogical(e.clientX, e.clientY);
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, pt);
    }

    // Film Room Host live laser pointer (world-space coordinates so it aligns across all screen sizes)
    if (laserModeRef.current && filmRoomSessionRef.current?.role === "host") {
      const now = performance.now();
      const world = logicalToWorld(pt.x, pt.y);
      remoteLaserRef.current = {
        wx: world.x,
        wz: world.z,
        active: true,
        senderId: filmRoomSessionRef.current.participantId,
        senderName: filmRoomUserName,
        color: "#d4ff3b",
      };
      if (now - lastLaserBroadcastRef.current >= 45) {
        lastLaserBroadcastRef.current = now;
        filmRoomSessionRef.current.sendLaser({
          wx: Math.round(world.x * 100) / 100,
          wz: Math.round(world.z * 100) / 100,
          active: true,
        });
      }
      renderFrameRef.current(timeRef.current);
    }

    const inter = interactionRef.current;
    if (inter.kind === "none") return;

    if (inter.kind === "pinch" && activePointersRef.current.size >= 2) {
      const [curP1, curP2] = Array.from(activePointersRef.current.values());
      if (followedPlayerIdRef.current) updateFollowedPlayer(null);
      if (autoFocusRef.current) setAutoFocus(false);
      if (filmRoomRole === "viewer" && followHostRef.current) setFollowHost(false);
      setCamera(
        computePinchCamera(
          inter.baseCam,
          inter.baseP1,
          inter.baseP2,
          curP1,
          curP2,
          stageDimsRef.current.w,
          stageDimsRef.current.h,
        ),
      );
      return;
    }

    if (inter.kind === "zone_drag") {
      const worldPt = logicalToWorld(pt.x, pt.y);
      const nx = Math.round(worldPt.x * 100) / 100;
      const nz = Math.round(worldPt.z * 100) / 100;
      setZoneOverrides((prev) => {
        const existingOv = prev.find(
          (z) => z.id === inter.zoneId || z.label.trim().toUpperCase() === inter.zoneLabel.trim().toUpperCase(),
        );
        const baseHill = effectiveHills.find((h) => canonicalHillZoneId(h) === inter.zoneId);
        const prevX = existingOv?.x ?? baseHill?.x ?? nx;
        const prevZ = existingOv?.z ?? baseHill?.z ?? nz;
        const dx = nx - prevX;
        const dz = nz - prevZ;
        const srcPoly = existingOv?.polygon ?? baseHill?.polygon;
        const srcShape =
          existingOv?.shape ??
          (baseHill && "shape" in baseHill ? baseHill.shape : undefined);
        const shiftedPoly = srcPoly?.map((v) => ({
          x: Math.round((v.x + dx) * 100) / 100,
          z: Math.round((v.z + dz) * 100) / 100,
        }));
        const nextEntry: ZoneOverride = {
          ...(existingOv ?? {}),
          id: inter.zoneId,
          label: inter.zoneLabel,
          x: nx,
          z: nz,
          widthM: existingOv?.widthM ?? baseHill?.widthM ?? 10.5,
          depthM: existingOv?.depthM ?? baseHill?.depthM ?? 10.5,
          ...(srcShape ? { shape: srcShape } : {}),
          ...(shiftedPoly ? { polygon: shiftedPoly } : {}),
          ...(existingOv?.pixelPolygon ? { pixelPolygon: undefined } : {}),
        };
        return [
          ...prev.filter(
            (z) => z.id !== inter.zoneId && z.label.trim().toUpperCase() !== inter.zoneLabel.trim().toUpperCase(),
          ),
          nextEntry,
        ];
      });
      return;
    }

    if (inter.kind === "align_drag") {
      const dx = pt.x - inter.lastPxX;
      const dy = pt.y - inter.lastPxY;
      inter.lastPxX = pt.x;
      inter.lastPxY = pt.y;
      const { scale } = getViewportTransform(stageDimsRef.current.w, stageDimsRef.current.h);
      const { offsetX, offsetY } = screenDeltaToBaseOffset(
        dx,
        dy,
        scale,
        mapRotationSteps,
        mirrorReplayX,
        flipReplayY,
      );
      setCustomMatrixOverride((prev) =>
        adjustAffineMatrix(prev ?? baseWorldMatrix, {
          offsetX,
          offsetY,
        }),
      );
      return;
    }

    if (inter.kind === "pan") {
      const dx = pt.x - inter.startX;
      const dy = pt.y - inter.startY;
      if (Math.hypot(dx, dy) > 4) {
        inter.moved = true;
      }
      if (cameraRef.current.zoom > 1 && inter.moved) {
        if (followedPlayerIdRef.current) updateFollowedPlayer(null);
        if (autoFocusRef.current) setAutoFocus(false);
        if (filmRoomRole === "viewer" && followHostRef.current) setFollowHost(false);
        setCamera((prev) =>
          clampCamera(
            {
              ...prev,
              panX: inter.basePanX + dx,
              panY: inter.basePanY + dy,
            },
            stageDimsRef.current.w,
            stageDimsRef.current.h,
          ),
        );
      }
      return;
    }

    if (inter.kind === "erase") {
      eraseAtLogicalPoint(pt.x, pt.y);
      return;
    }

    if (inter.kind === "draw") {
      const prev = draftPointsPxRef.current;
      let next: Array<{ x: number; y: number }>;
      if (drawTool === "arrow" || drawTool === "circle") {
        next = prev.length > 0 ? [prev[0], pt] : [pt];
      } else {
        const last = prev[prev.length - 1];
        if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 3) return;
        next = [...prev, pt];
      }
      draftPointsPxRef.current = next;
      renderFrameRef.current(timeRef.current);
    }
  };

  const handlePointerUp = async (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    }
    activePointersRef.current.delete(e.pointerId);
    const inter = interactionRef.current;

    if (inter.kind === "pinch") {
      if (activePointersRef.current.size === 1) {
        const remaining = Array.from(activePointersRef.current.values())[0];
        interactionRef.current = {
          kind: "pan",
          startX: remaining.x,
          startY: remaining.y,
          basePanX: cameraRef.current.panX,
          basePanY: cameraRef.current.panY,
          moved: true,
        };
      } else {
        interactionRef.current = { kind: "none" };
      }
      return;
    }

    interactionRef.current = { kind: "none" };

    if (inter.kind === "pan" && !inter.moved) {
      const pt = clientToLogical(e.clientX, e.clientY);
      const { scale, offsetX, offsetY } = getViewportTransform(
        stageDimsRef.current.w,
        stageDimsRef.current.h,
      );
      const entities = evaluateSmoothFrame(smoothCache, timeRef.current, playerMap);
      let closestId: string | null = null;
      let bestDist = e.pointerType === "touch" ? 28 : 18;
      for (const ent of entities) {
        if (!ent.alive) continue;
        const p = worldToAlignedPixel(ent.x, ent.z);
        const cx = p.x * scale + offsetX;
        const cy = p.y * scale + offsetY;
        const d = Math.hypot(pt.x - cx, pt.y - cy);
        if (d < bestDist) {
          bestDist = d;
          closestId = ent.playerId;
        }
      }
      // Hit-test both alive players AND visible Death ✕ spots; whichever is strictly closer wins!
      let bestKill: (typeof killEventsSorted)[number] | null = null;
      let bestKillDist = e.pointerType === "touch" ? 26 : 18;
      if (showDeathMarks && killEventsSorted.length > 0 && !previewMode && !casterMode) {
        const curT = timeRef.current;
        const curRound = resolveActiveRoundAtTime(replay.rounds, curT);
        const killWindowStart = showAllMatchDeaths
          ? 0
          : replay.meta.mode === "snd" && curRound
            ? curRound.startMs
            : Math.max(0, curT - 12_000);
        for (let i = lowerBoundByTime(killEventsSorted, killWindowStart); i < killEventsSorted.length; i++) {
          const kev = killEventsSorted[i];
          if (kev.tMs > curT) break;
          if (kev.x === undefined || kev.z === undefined) continue;
          const kp = worldToAlignedPixel(kev.x, kev.z);
          const d = Math.hypot(pt.x - (kp.x * scale + offsetX), pt.y - (kp.y * scale + offsetY));
          if (d < bestKillDist) {
            bestKillDist = d;
            bestKill = kev;
          }
        }
      }
      if (bestKill && (!closestId || bestKillDist <= bestDist)) {
        const report = analyzeDuelForensics(replay, bestKill);
        if (report) {
          lastTapRef.current = null;
          setDuelLooping(false);
          duelLoopRangeRef.current = null;
          setActiveDuel(report);
          return;
        }
      }
      if (closestId) {
        lastTapRef.current = null;
        onSelectPlayer?.(closestId);
        updateFollowedPlayer(followedPlayerIdRef.current === closestId ? null : closestId);
        return;
      }
      // Double-tap on empty map toggles 1x <-> 2.5x zoom around the tapped point
      const now = Date.now();
      const prevTap = lastTapRef.current;
      if (prevTap && now - prevTap.t < 280 && Math.hypot(pt.x - prevTap.x, pt.y - prevTap.y) < 32) {
        lastTapRef.current = null;
        if (followedPlayerIdRef.current) updateFollowedPlayer(null);
        if (autoFocusRef.current) setAutoFocus(false);
        setCamera((prev) =>
          computeDoubleTapZoom(prev, stageDimsRef.current.w, stageDimsRef.current.h, pt.x, pt.y),
        );
        return;
      }
      lastTapRef.current = { t: now, x: pt.x, y: pt.y };
      updateFollowedPlayer(null);
      return;
    }

    if (inter.kind !== "draw") return;
    const pts = draftPointsPxRef.current;
    draftPointsPxRef.current = [];
    setDraftPointsPx([]);
    renderFrameRef.current(timeRef.current);
    if (pts.length < 2) return;

    let geometry: AnnotationGeometry;
    if (drawTool === "arrow") {
      geometry = {
        type: "arrow",
        from: logicalToWorld(pts[0].x, pts[0].y),
        to: logicalToWorld(pts[pts.length - 1].x, pts[pts.length - 1].y),
      };
    } else if (drawTool === "circle") {
      const cWorld = logicalToWorld(pts[0].x, pts[0].y);
      const edgeWorld = logicalToWorld(pts[pts.length - 1].x, pts[pts.length - 1].y);
      geometry = {
        type: "circle",
        center: cWorld,
        radiusM: Math.max(1.5, Math.hypot(edgeWorld.x - cWorld.x, edgeWorld.z - cWorld.z)),
      };
    } else {
      geometry = {
        type: "stroke",
        points: pts.map((p) => logicalToWorld(p.x, p.y)),
      };
    }

    const localId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    // Keep stroke as local draft until coach clicks Save note (prevents duplicate rows & server deletes on Undo)
    pushLocalStroke({
      id: localId,
      color: drawColor,
      geometry,
    });
  };

  const handleSaveAlign = async () => {
    setSavingAlign(true);
    setAlignError(null);
    try {
      const saveMode: MapCalibrationRecord["mode"] =
        layerMode === "local_image"
          ? "local_image"
          : layerMode === "v1" || layerMode === "v2" || layerMode === "tactical" || layerMode === "ingame" || layerMode === "blueprint"
            ? layerMode
            : "tactical";
      const imageStyle =
        layerMode === "local_image"
          ? "custom"
          : layerMode === "v2"
            ? "v2"
            : layerMode === "v1"
              ? "v1"
              : layerMode === "ingame"
                ? "ingame"
                : layerMode === "blueprint"
                  ? "blueprint"
                  : "tactical";
      const savedWorldToPixel =
        mapRotationSteps !== 0
          ? adjustAffineMatrix(baseWorldMatrix, {
              rotationDeg: mapRotationSteps * 90,
              pivotPx: alignPivot.x,
              pivotPy: alignPivot.y,
            })
          : baseWorldMatrix;
      const res = await saveMapCalibration(replay.meta.mapId, {
        mode: saveMode,
        worldToPixel: savedWorldToPixel,
        reflectZ: true,
        transform: {
          presetSlug,
          imageStyle,
          opacity: alignOpacity,
          contrast: alignContrast,
          mirrorX: alignMirrorX,
          mirrorY: alignMirrorY,
          mirrorReplayX,
          flipReplayY,
          ...(calibration?.transform?.useLocalWarp !== undefined
            ? { useLocalWarp: calibration.transform.useLocalWarp }
            : {}),
          ...(calibration?.transform?.smoothWarpAnchors?.length
            ? { smoothWarpAnchors: calibration.transform.smoothWarpAnchors }
            : {}),
          ...(zoneOverrides.length > 0 ? { zoneOverrides } : {}),
        },
      });
      if (mapRotationSteps !== 0) {
        setMapRotationSteps(0);
        setCustomMatrixOverride(savedWorldToPixel);
      }
      onCalibrationSaved?.(
        res.calibration,
        userImageUrl ?? activeVectorMeta.tacticalMapUrl ?? activeVectorMeta.blueprintUrl ?? null,
      );
      setAlignOpen(false);
      setEditZonesMode(false);
    } catch (err) {
      setAlignError(
        err instanceof Error ? err.message : "Failed to save map alignment. Check permissions or server connection.",
      );
    } finally {
      setSavingAlign(false);
    }
  };

  const handleUploadCustomMap = async (file: File) => {
    setSavingAlign(true);
    setAlignError(null);
    try {
      const up = await uploadMapImage(replay.meta.mapId, file);
      setLayerMode("local_image");
      setCustomMatrixOverride(up.calibration.worldToPixel);
      onCalibrationSaved?.(up.calibration, up.imageUrl);
    } catch (err) {
      setAlignError(
        err instanceof Error
          ? err.message
          : "Failed to upload custom map image (not supported in cloud mode).",
      );
    } finally {
      setSavingAlign(false);
    }
  };

  const handleSaveAsNote = async (): Promise<boolean> => {
    if (!onCreateAnnotation || (localStrokes.length === 0 && !noteText.trim())) return false;
    setSavingNote(true);
    setTelestratorError(null);
    const trimmedNote = noteText.trim() || null;
    const roundLabel = activeRound?.label ?? null;
    const savedTMs = Math.round(timeRef.current);

    try {
      if (localStrokes.length === 0) {
        const { w, h } = stageDimsRef.current;
        const centerWorld = logicalToWorld(w / 2, h / 2);
        await onCreateAnnotation({
          roundLabel,
          tMs: savedTMs,
          kind: "pin",
          geometry: { type: "pin", point: { x: Math.round(centerWorld.x * 100) / 100, z: Math.round(centerWorld.z * 100) / 100 } },
          label: trimmedNote,
          color: drawColor,
        });
      } else {
        // Persist EVERY draft stroke in order (attach note label to the last stroke so no strokes are dropped or duplicated)
        const strokesToSave = [...localStrokes];
        const remaining: LocalDraftStroke[] = [];
        for (let i = 0; i < strokesToSave.length; i++) {
          const st = strokesToSave[i];
          const kind: "stroke" | "arrow" | "circle" =
            st.geometry.type === "arrow"
              ? "arrow"
              : st.geometry.type === "circle"
                ? "circle"
                : "stroke";
          try {
            await onCreateAnnotation({
              roundLabel,
              tMs: savedTMs,
              kind,
              geometry: st.geometry,
              label: i === strokesToSave.length - 1 ? trimmedNote : null,
              color: st.color,
            });
          } catch (err) {
            remaining.push(...strokesToSave.slice(i));
            localStrokesRef.current = remaining;
            setLocalStrokes(remaining);
            setTelestratorError(
              err instanceof Error ? err.message : "Failed to save telestrator note. Unsaved strokes retained.",
            );
            return false;
          }
        }
      }

      localStrokesRef.current = [];
      setLocalStrokes([]);
      setUndoStack([]);
      setRedoStack([]);
      setNoteText("");
      setShowDrawMenu(false);
      setDrawTool("select");
      return true;
    } catch (err) {
      setTelestratorError(
        err instanceof Error ? err.message : "Failed to save note. Your draft is still here.",
      );
      return false;
    } finally {
      setSavingNote(false);
    }
  };

  const handleShareClick = () => {
    const rounded = Math.round(timeRef.current);
    if (onShareTimestamp) {
      onShareTimestamp(rounded);
    } else if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("t", String(rounded));
      window.history.replaceState({}, "", url.toString());
      navigator.clipboard?.writeText(url.toString()).catch(() => {});
    }
    setCopiedLink(true);
    if (copiedLinkTimerRef.current) clearTimeout(copiedLinkTimerRef.current);
    copiedLinkTimerRef.current = setTimeout(() => {
      copiedLinkTimerRef.current = null;
      setCopiedLink(false);
    }, 1800);
  };

  const exportSnapshotPng = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setSnapshotError(null);
    try {
      const dataUrl = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = dataUrl;
      const slug = activeVectorMeta.slug || "replay";
      a.download = `prism-${slug}-${Math.round(timeRef.current)}ms.png`;
      a.click();
    } catch (err) {
      setSnapshotError(
        err instanceof Error
          ? `Snapshot failed: ${err.message}`
          : "Cannot export PNG — active map image blocks cross-origin canvas export.",
      );
    }
  }, [activeVectorMeta.slug]);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el || typeof document === "undefined") return;
    setIsFullscreen((prev) => {
      const next = !prev;
      const orientation = (
        screen as unknown as { orientation?: { lock?: (o: string) => Promise<void>; unlock?: () => void } }
      ).orientation;
      if (next) {
        setRotateHintDismissed(false);
        el.requestFullscreen?.()
          .then(() => orientation?.lock?.("landscape")?.catch(() => {}))
          .catch(() => {
            orientation?.lock?.("landscape")?.catch(() => {});
          });
      } else {
        setImmersiveHud(false);
        setCleanFeed(false);
        try {
          orientation?.unlock?.();
        } catch {
          // Ignore browsers that block unlock
        }
        if (document.fullscreenElement) {
          document.exitFullscreen?.().catch(() => {});
        }
      }
      return next;
    });
  }, []);

  toggleFullscreenRef.current = toggleFullscreen;

  React.useImperativeHandle(
    ref,
    () => ({
      enterFullscreen: () => {
        if (!isFullscreen) toggleFullscreen();
      },
      toggleFullscreen,
      exportSnapshotPng,
      togglePlay: togglePlaySafe,
      setPlaying,
      resetCamera,
    }),
    [isFullscreen, toggleFullscreen, exportSnapshotPng, togglePlaySafe, resetCamera],
  );

  // Kept strictly for backwards compatibility if a caller still increments fullscreenRequestNonce
  useEffect(() => {
    if (fullscreenRequestNonce !== lastFsNonceRef.current) {
      lastFsNonceRef.current = fullscreenRequestNonce;
      if (!isFullscreen) toggleFullscreen();
    }
  }, [fullscreenRequestNonce, isFullscreen, toggleFullscreen]);

  const liveHud = useMemo(
    () => resolveLiveMatchHudAtTime(replay, timeMs, rotations),
    [replay, timeMs, rotations],
  );

  const recentFeedKills = useMemo(() => {
    if (killEventsSorted.length === 0) return [];
    const out: (typeof killEventsSorted)[number][] = [];
    for (let i = lowerBoundByTime(killEventsSorted, timeMs - 5000); i < killEventsSorted.length; i++) {
      const ev = killEventsSorted[i];
      if (ev.tMs > timeMs) break;
      out.push(ev);
    }
    return out.slice(-3).reverse();
  }, [killEventsSorted, timeMs]);

  const activeSelectedId = selectedPlayerId !== undefined ? selectedPlayerId : followedPlayerId;
  const selectedBroadcastSnap =
    activeSelectedId && broadcastSnapshots ? broadcastSnapshots.get(activeSelectedId) ?? null : null;
  const followedPlayer = followedPlayerId ? playerMap.get(followedPlayerId) ?? null : null;
  const followedLiveEntity = useMemo(() => {
    if (!followedPlayerId) return null;
    return evaluateSmoothFrame(smoothCache, timeMs, playerMap).find(
      (e) => e.playerId === followedPlayerId,
    ) ?? null;
  }, [followedPlayerId, smoothCache, timeMs, playerMap]);
  const selectedOrFollowedId = activeSelectedId ?? followedPlayerId;
  const selectedGunfight = selectedOrFollowedId ? gunfightStatsByPlayer?.get(selectedOrFollowedId) ?? null : null;

  return (
    <div
      ref={containerRef}
      className={`flex flex-col bg-[#08090a] overflow-hidden ${
        isFullscreen
          ? "fixed inset-0 z-[75] w-full h-dvh rounded-none border-0 prism-fs-safe"
          : previewMode
            ? "relative w-full h-full border-0 rounded-none"
            : fillMobileViewport
              ? "flex-1 min-h-0 relative border-0 lg:border lg:border-white/10 lg:rounded-lg"
              : "relative rounded-lg border border-white/10"
      }`}
    >
      {/* Live Synchronized Coach Film Room Bar */}
      {!previewMode && !cleanFeed && filmRoomId && (
        <FilmRoomBar
          roomId={filmRoomId}
          role={filmRoomRole}
          status={filmRoomStatus}
          transport={filmRoomTransport}
          participants={filmRoomParticipants}
          followHost={followHost}
          laserMode={laserMode}
          pingMode={pingMode}
          onCopyInvite={handleCopyFilmRoomInvite}
          onToggleFollowHost={() => {
            setFollowHost((prev) => {
              const next = !prev;
              if (next) filmRoomSessionRef.current?.requestSync();
              return next;
            });
          }}
          onResyncNow={() => {
            setFollowHost(true);
            filmRoomSessionRef.current?.requestSync();
          }}
          onToggleLaser={() => {
            setLaserMode((prev) => {
              const next = !prev;
              if (!next) {
                remoteLaserRef.current = null;
                filmRoomSessionRef.current?.sendLaser({ wx: 0, wz: 0, active: false });
                renderFrameRef.current(timeRef.current);
              } else {
                setPingMode(false);
                setDrawTool("select");
              }
              return next;
            });
          }}
          onTogglePing={() => {
            setPingMode((prev) => {
              const next = !prev;
              if (next) {
                setLaserMode(false);
                setDrawTool("select");
              }
              return next;
            });
          }}
          onLeave={handleLeaveFilmRoom}
        />
      )}

      {!previewMode && !cleanFeed && !filmRoomId && filmRoomNotice && (
        <div className="flex items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200">
          <span>{filmRoomNotice}</span>
          <button
            type="button"
            onClick={() => setFilmRoomNotice(null)}
            aria-label="Dismiss Film Room notice"
            className="text-amber-300 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* CODM-Style Horizontal Spectator Top Bar (hidden in Clean Feed OBS capture mode) */}
      {isFullscreen && !cleanFeed && broadcastSnapshots && orderedBroadcastPlayers && (
        <SpectatorHudBar
          snapshots={broadcastSnapshots}
          orderedPlayers={orderedBroadcastPlayers}
          liveHud={liveHudOverride ?? liveHud}
          timeMs={timeMs}
          liveStartMs={replay.meta.liveStartMs ?? 0}
          targetScore={targetScore}
          modeLabel={modeLabel}
          usTeam={focusTeam}
          swapTeams={swapTeams}
          selectedPlayerId={selectedPlayerId ?? null}
          onSelectPlayer={(pid) => onSelectPlayer?.(pid)}
          onExitFullscreen={toggleFullscreen}
        />
      )}

      {/* Main Interactive Map Stage (dynamic stage width × height at uniform 1:1 scale) */}
      <div
        ref={stageRef}
        className={`relative w-full bg-[#08090a] flex items-center justify-center overflow-hidden prism-touch-stage ${
          isFullscreen
            ? "flex-1 min-h-0"
            : previewMode
              ? "w-full h-full min-h-0"
              : fillMobileViewport
                ? "flex-1 min-h-0 lg:min-h-[340px]"
                : "h-[clamp(380px,calc(100dvh-260px),640px)]"
        }`}
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={(e) => {
            if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
              e.currentTarget.releasePointerCapture?.(e.pointerId);
            }
            activePointersRef.current.delete(e.pointerId);
            if (activePointersRef.current.size === 0) {
              interactionRef.current = { kind: "none" };
            }
            draftPointsPxRef.current = [];
            setDraftPointsPx([]);
            renderFrameRef.current(timeRef.current);
          }}
          onPointerLeave={(e) => {
            if (laserModeRef.current && filmRoomSessionRef.current?.role === "host") {
              remoteLaserRef.current = null;
              filmRoomSessionRef.current.sendLaser({ wx: 0, wz: 0, active: false });
              renderFrameRef.current(timeRef.current);
            }
            if (
              !e.currentTarget.hasPointerCapture?.(e.pointerId) &&
              interactionRef.current.kind !== "none" &&
              interactionRef.current.kind !== "draw" &&
              interactionRef.current.kind !== "pinch"
            ) {
              interactionRef.current = { kind: "none" };
            }
          }}
          className={`w-full h-full block select-none prism-touch-stage ${
            drawTool === "eraser"
              ? "cursor-cell"
              : drawTool !== "select"
                ? "cursor-crosshair"
                : camera.zoom > 1 || alignOpen
                  ? "cursor-grab active:cursor-grabbing"
                  : "cursor-default"
          }`}
          data-testid="replay-canvas"
          data-layer-mode={layerMode}
          data-zoom={camera.zoom.toFixed(2)}
        />

        {bgLoading && !cleanFeed && (
          <div className="pointer-events-none absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#101214]/90 px-2.5 py-1 text-[11px] font-medium text-prism-soft backdrop-blur-md shadow">
            <span className="inline-block w-2 h-2 rounded-full bg-prism" />
            Loading map layer...
          </div>
        )}

        {/* Inline non-destructive error banners for Map Align & PNG Snapshot */}
        {(alignError || snapshotError) && !cleanFeed && (
          <div
            role="alert"
            className="absolute top-3 left-1/2 -translate-x-1/2 z-[66] max-w-[min(460px,calc(100%-24px))] flex items-center gap-2 rounded-lg border border-rose-500/45 bg-[#1b0e12]/95 px-3 py-2 text-xs text-rose-100 shadow-2xl backdrop-blur-md"
          >
            <span className="min-w-0 flex-1">{alignError ?? snapshotError}</span>
            <button
              type="button"
              onClick={() => {
                setAlignError(null);
                setSnapshotError(null);
              }}
              aria-label="Dismiss error banner"
              className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded hover:bg-white/10 text-rose-200 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Minimal OBS Clean Feed Scorebug + Exit pill */}
        {cleanFeed && (
          <>
            <div
              data-testid="clean-feed-scorebug"
              className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 rounded-lg border border-white/15 bg-[#08090a]/92 px-4 py-1.5 backdrop-blur-md shadow-2xl"
            >
              <div className="flex items-center gap-2 min-w-0">
                {usLogoUrl && (
                  <img src={usLogoUrl} alt="" className="w-5 h-5 rounded object-cover shrink-0" />
                )}
                <span className="text-xs font-semibold text-bone truncate max-w-[120px]">{usTeamName}</span>
                <span className="text-base font-bold font-mono tabular-nums text-prism">
                  {effectiveUsTeam === 1 ? liveHud.score1 : liveHud.score0}
                </span>
              </div>
              <div className="text-center leading-tight border-x border-white/10 px-3">
                <div className="text-[11px] font-semibold text-slate-100">{liveHud.phaseLabel}</div>
                <div className="text-[10px] font-mono text-slate-300 tabular-nums">{liveHud.subLabel}</div>
              </div>
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-base font-bold font-mono tabular-nums text-rose-400">
                  {effectiveUsTeam === 1 ? liveHud.score0 : liveHud.score1}
                </span>
                <span className="text-xs font-semibold text-bone truncate max-w-[120px]">{oppTeamName}</span>
                {oppLogoUrl && (
                  <img src={oppLogoUrl} alt="" className="w-5 h-5 rounded object-cover shrink-0" />
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCleanFeed(false)}
              data-testid="exit-clean-feed-btn"
              className="absolute bottom-3 right-3 z-40 min-h-[36px] px-3 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#0c0e11]/75 hover:bg-[#0c0e11]/95 text-[11px] font-mono text-slate-200 opacity-60 hover:opacity-100 transition-opacity backdrop-blur-md"
            >
              <Eye className="w-3.5 h-3.5 text-prism" />
              Exit Clean Feed
            </button>
          </>
        )}

        {/* Non-blocking portrait rotation hint inside Fullscreen */}
        {isFullscreen && !cleanFeed && !rotateHintDismissed && (
          <div className="sm:hidden absolute bottom-[106px] left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 rounded-full border border-prism/40 bg-[#101214]/92 pl-3 pr-1 py-0.5 text-[11px] font-mono text-bone backdrop-blur-md shadow-xl whitespace-nowrap">
            <Smartphone className="w-3.5 h-3.5 text-prism rotate-90 shrink-0" />
            <span>Rotate sideways for Spectator HUD</span>
            <button
              type="button"
              onClick={() => setRotateHintDismissed(true)}
              aria-label="Dismiss rotate hint"
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-full text-ink-2 hover:text-bone"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Top-Center Live Score + Hill Rotation Countdown / Control Lives Pill */}
        {!hideInternalScoreboard && !isFullscreen && !cleanFeed && (
          <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 flex items-center gap-3 rounded-lg border border-white/10 bg-[#101214]/90 px-3.5 py-1.5 backdrop-blur-md shadow-lg">
            <span className="inline-flex items-center gap-1 text-sm font-semibold font-mono tabular-nums text-prism">
              {effectiveUsTeam === 1 ? liveHud.score1 : liveHud.score0}
              {(effectiveUsTeam === 1 ? liveHud.lives1 : liveHud.lives0) !== undefined && (
                <span className="inline-flex items-center gap-0.5 ml-1 text-[10px] text-prism-soft/90">
                  ({effectiveUsTeam === 1 ? liveHud.lives1 : liveHud.lives0}
                  <Heart className="w-2.5 h-2.5 fill-current" aria-hidden="true" />)
                </span>
              )}
            </span>
            <div className="text-center leading-tight">
              <div className="text-[11px] font-semibold text-slate-100">{liveHud.phaseLabel}</div>
              <div className="text-[10px] font-mono text-slate-300 tabular-nums">
                {liveHud.subLabel}
                {liveHud.lives0 !== undefined && (
                  <span className="ml-1.5 text-amber-300">
                    · A {liveHud.zoneACaptured ? "✓" : `${liveHud.zoneAProgressPct ?? 0}%`} · B {liveHud.zoneBCaptured ? "✓" : `${liveHud.zoneBProgressPct ?? 0}%`}
                  </span>
                )}
              </div>
            </div>
            <span className="inline-flex items-center gap-1 text-sm font-semibold font-mono tabular-nums text-rose-400">
              {(effectiveUsTeam === 1 ? liveHud.lives0 : liveHud.lives1) !== undefined && (
                <span className="inline-flex items-center gap-0.5 mr-1 text-[10px] text-rose-300/90">
                  ({effectiveUsTeam === 1 ? liveHud.lives0 : liveHud.lives1}
                  <Heart className="w-2.5 h-2.5 fill-current" aria-hidden="true" />)
                </span>
              )}
              {effectiveUsTeam === 1 ? liveHud.score0 : liveHud.score1}
            </span>
          </div>
        )}

        {/* Live Kill Feed Strip (Top-Left quiet — hidden during Draw, Align, Preview & Clean Feed) */}
        {recentFeedKills.length > 0 && !showDrawMenu && !alignOpen && !cleanFeed && !previewMode && (
          <div className="pointer-events-none absolute top-3 left-3 flex flex-col gap-1 items-start max-w-[235px]">
            {recentFeedKills.map((ev, idx) => {
              const killer = ev.actorId ? playerMap.get(ev.actorId) : undefined;
              const victim = ev.targetId ? playerMap.get(ev.targetId) : undefined;
              const weapon = ev.weaponId ? lookupWeapon(ev.weaponId).name : null;
              return (
                <div
                  key={`${ev.tMs}-${idx}`}
                  className="flex items-center gap-1.5 rounded border border-white/10 bg-[#101214]/88 px-2 py-0.5 text-[10.5px] backdrop-blur-sm max-w-full truncate"
                >
                  <span className={killer?.team === effectiveUsTeam ? "text-prism font-medium truncate max-w-[75px]" : "text-rose-400 font-medium truncate max-w-[75px]"}>
                    {killer?.ign ?? "Player"}
                  </span>
                  <Crosshair className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                  <span className="text-slate-300 font-mono truncate max-w-[75px]">{weapon ?? "Elim"}</span>
                  <span className={victim?.team === effectiveUsTeam ? "text-prism font-medium truncate max-w-[75px]" : "text-rose-400 font-medium truncate max-w-[75px]"}>
                    {victim?.ign ?? "Player"}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* Top-Right Rail: collapsed behind a single >=44px Tools toggle on <lg so P2 stays unobstructed; expanded vertical rail on lg+ */}
        {!cleanFeed && !previewMode && !casterMode && !(isFullscreen && immersiveHud) && (
          <div
            className={`absolute top-2.5 lg:top-3 right-2.5 lg:right-3 flex flex-col items-end gap-1.5 text-xs ${
              activePopover !== "none" ? "z-[65]" : "z-20"
            }`}
          >
            <button
              type="button"
              onClick={() => setMobileToolsOpen((o) => !o)}
              aria-expanded={mobileToolsOpen}
              aria-label="Replay tools menu"
              data-testid="mobile-replay-tools-btn"
              className={`lg:hidden min-w-[44px] min-h-[44px] px-3 inline-flex items-center justify-center gap-1.5 rounded-lg border backdrop-blur-md text-xs font-medium shadow-lg ${
                mobileToolsOpen || activePopover !== "none"
                  ? "border-prism/60 bg-prism/15 text-prism-soft"
                  : "border-white/15 bg-[#101214]/92 text-slate-100"
              }`}
            >
              {mobileToolsOpen ? <X className="w-4 h-4" /> : <SlidersHorizontal className="w-4 h-4" />}
              <span>Tools</span>
            </button>

            <div
              className={`${
                mobileToolsOpen ? "flex" : "hidden lg:flex"
              } flex-col items-stretch w-[104px] lg:w-[96px] gap-1`}
            >
            <div className="relative">
              <button
                type="button"
                aria-expanded={showLayersMenu}
                onClick={() => setShowLayersMenu((v) => !v)}
                className={`w-full min-h-[44px] lg:min-h-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border backdrop-blur-md transition-colors text-[11px] font-medium ${
                  showLayersMenu
                    ? "border-prism/60 bg-prism/15 text-prism-soft"
                    : "border-white/10 bg-[#101214]/92 text-slate-200 hover:border-white/25"
                }`}
              >
                <Layers className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                Layers
              </button>
              {showLayersMenu && (
                <>
                  <div
                    aria-hidden="true"
                    onClick={() => setShowLayersMenu(false)}
                    className="fixed inset-0 z-[64] bg-black/55 backdrop-blur-[1px] lg:hidden"
                  />
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="Replay layers"
                    className="fixed inset-x-0 bottom-0 z-[65] max-h-[76dvh] overflow-y-auto overscroll-contain rounded-t-[14px] border-t border-x border-white/15 bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] lg:absolute lg:inset-auto lg:right-full lg:mr-2 lg:top-0 lg:max-h-[min(340px,calc(100vh-300px))] lg:w-56 lg:rounded-lg lg:border lg:border-white/10 lg:bg-[#101214]/95 lg:p-3 lg:pb-3 shadow-2xl lg:z-30 space-y-1.5 text-xs backdrop-blur-md"
                  >
                    <div className="flex lg:hidden items-center justify-between pb-2 mb-1 border-b border-white/[0.08]">
                      <span className="text-sm font-semibold text-bone">Overlay Layers</span>
                      <button
                        type="button"
                        onClick={() => setShowLayersMenu(false)}
                        aria-label="Close layers sheet"
                        className="p-1.5 rounded-[6px] border border-white/10 bg-raised text-ink-2 hover:text-bone"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  {(
                    [
                      ["Names", showNames, setShowNames],
                      ["Movement Trails", showTrails, setShowTrails],
                      ["Aim & FOV Cones", showCones, setShowCones],
                      ["Team Shape (Support)", showTeamShape, setShowTeamShape],
                      ["↝ Rotation Lines", showRotationLines, setShowRotationLines],
                      ["Death ✕ Spots", showDeathMarks, setShowDeathMarks],
                      ["All Match Deaths", showAllMatchDeaths, setShowAllMatchDeaths],
                      ["◆ Spawns", showSpawns, setShowSpawns],
                      ["Spawn Pop Ripples", showSpawnPops, setShowSpawnPops],
                      ["Live HP Bars", showHpBars, setShowHpBars],
                      ["Bullet Tracers & HS", showTracers, setShowTracers],
                      ["Stance & Movement FX", showStanceFx, setShowStanceFx],
                      ["Kill Vectors", showKillLines, setShowKillLines],
                      ["Crossfire & Stack Arcs", showCrossfires, setShowCrossfires],
                      ["Utility & Icons", showUtility, setShowUtility],
                      ["Callout Labels", showCallouts, setShowCallouts],
                      ["Floating Damage (-24 / HS)", showDamageNumbers, setShowDamageNumbers],
                      ["Live Stance & Ammo Pills", showStancePills, setShowStancePills],
                    ] as Array<[string, boolean, React.Dispatch<React.SetStateAction<boolean>>]>
                  ).map(([label, checked, setter]) => (
                    <label key={label} className="flex items-center justify-between cursor-pointer text-slate-200">
                      <span>{label}</span>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => setter(e.target.checked)}
                        className="accent-prism"
                      />
                    </label>
                  ))}
                  <div className="pt-1.5 border-t border-white/10">
                    <div className="flex items-center justify-between text-[11px] text-slate-300 mb-1">
                      <span>2.5D Floor Focus</span>
                      <span className="text-[10px] text-slate-400">
                        {floorFocus === "all" ? "All Floors" : floorFocus === "2f" ? "2F / Roof" : "1F Ground"}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          ["all", "All"],
                          ["2f", "▲ 2F"],
                          ["1f", "1F"],
                        ] as const
                      ).map(([mode, lbl]) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setFloorFocus(mode)}
                          className={`px-1.5 py-1 rounded text-[10px] font-semibold border transition-colors ${
                            floorFocus === mode
                              ? "bg-cyan-500/20 border-cyan-400/60 text-cyan-200"
                              : "bg-slate-900/80 border-white/10 text-slate-400 hover:text-slate-200"
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                  {ghostReplay && (
                    <label className="flex items-center justify-between cursor-pointer text-slate-200">
                      <span>Ghost Overlay</span>
                      <input
                        type="checkbox"
                        checked={showGhost}
                        onChange={(e) => setShowGhost(e.target.checked)}
                        className="accent-prism"
                      />
                    </label>
                  )}
                  <div className="pt-1.5 border-t border-white/10">
                    <label className="flex items-center justify-between cursor-pointer text-slate-200">
                      <span className="inline-flex items-center gap-1">
                        <Flame className="w-3 h-3 text-rose-400" />
                        Heatmap Overlay
                      </span>
                      <input
                        type="checkbox"
                        checked={showHeatmap}
                        onChange={(e) => setShowHeatmap(e.target.checked)}
                        className="accent-rose-400"
                      />
                    </label>
                    {showHeatmap && (
                      <PrismSelect
                        aria-label="Heatmap overlay kind"
                        value={heatmapKind}
                        onChange={(e) => setHeatmapKind(e.target.value as HeatmapKind)}
                        className="mt-1.5 w-full rounded border border-white/10 bg-[#08090a] px-2 py-1 text-xs"
                      >
                        <option value="deaths">Deaths</option>
                        <option value="kills">Kills</option>
                        <option value="positions">Positions</option>
                      </PrismSelect>
                    )}
                  </div>
                  </div>
                </>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowMapMenu((v) => !v);
                  setShowLayersMenu(false);
                  setShowLegend(false);
                }}
                className={`w-full inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border backdrop-blur-md transition-colors text-[11px] font-medium ${
                  showMapMenu
                    ? "border-prism/60 bg-prism/15 text-prism-soft"
                    : "border-white/10 bg-[#101214]/90 text-slate-200 hover:border-white/25"
                }`}
              >
                <MapIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                Map
              </button>
              {showMapMenu && (
                <>
                  <div
                    aria-hidden="true"
                    onClick={() => setShowMapMenu(false)}
                    className="fixed inset-0 z-[64] bg-black/55 backdrop-blur-[1px] lg:hidden"
                  />
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="Map layer settings"
                    className="fixed inset-x-0 bottom-0 z-[65] max-h-[76dvh] overflow-y-auto overscroll-contain rounded-t-[14px] border-t border-x border-white/15 bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] lg:absolute lg:inset-auto lg:right-full lg:mr-2 lg:top-0 lg:w-56 lg:max-h-none lg:rounded-lg lg:border lg:border-white/10 lg:bg-[#101214]/95 lg:p-3 lg:pb-3 shadow-2xl lg:z-30 space-y-2 text-xs backdrop-blur-md"
                  >
                    <div className="flex lg:hidden items-center justify-between pb-2 mb-1 border-b border-white/[0.08]">
                      <span className="text-sm font-semibold text-bone">Map Layer</span>
                      <button
                        type="button"
                        onClick={() => setShowMapMenu(false)}
                        aria-label="Close map sheet"
                        className="p-1.5 rounded-[6px] border border-white/10 bg-raised text-ink-2 hover:text-bone"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  <div className="text-[11px] font-medium text-slate-400">Map Background Layer</div>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        ...(activeVectorMeta.v2MapUrl ? [["v2", "Custom 1:1 (v2)"]] : []),
                        ...(activeVectorMeta.v1MapUrl ? [["v1", "Clean 1:1 (v1)"]] : []),
                        ...(activeVectorMeta.tacticalMapUrl ? [["tactical", "Gamecoach"]] : []),
                        ...(activeVectorMeta.ingameMapUrl ? [["ingame", "In-Game"]] : []),
                        ["blueprint", "Blueprint"],
                        ["svg", "Vector"],
                        ["schematic", "Schematic"],
                        ...(userImageUrl ? [["local_image", "Custom Image"]] : []),
                      ] as Array<[MapLayerMode, string]>
                    ).map(([m, lbl]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setLayerMode(m)}
                        className={`px-2 py-1 rounded border text-[11px] font-medium ${
                          layerMode === m
                            ? "border-prism/60 bg-prism/15 text-prism-soft"
                            : "border-white/10 bg-[#08090a] text-slate-300 hover:text-white"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <div className="border-t border-white/10 pt-2 space-y-1">
                    {allowMapAlign && (
                      <button
                        type="button"
                        onClick={() => {
                          setAlignOpen((v) => !v);
                          setShowMapMenu(false);
                        }}
                        className="w-full text-left px-2 py-1 rounded hover:bg-white/5 text-slate-200"
                      >
                        Line up / Assign Map Image...
                      </button>
                    )}
                    {onOpenCalibrator && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowMapMenu(false);
                          onOpenCalibrator();
                        }}
                        className="w-full text-left px-2 py-1 rounded hover:bg-white/5 text-slate-200"
                      >
                        2-Point Landmark Calibrator
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setMapRotationSteps((r) => (r + 1) % 4)}
                      className="w-full text-left px-2 py-1 rounded hover:bg-white/5 text-slate-200"
                    >
                      Rotate View 90° ({mapRotationSteps * 90}°)
                    </button>
                    <button
                      type="button"
                      onClick={() => setMirrorReplayX((m) => !m)}
                      className="w-full text-left px-2 py-1 rounded hover:bg-white/5 text-slate-200"
                    >
                      {mirrorReplayX ? "✓ Replay Mirrored" : "Mirror Replay Overlay"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSwapTeams((s) => !s)}
                      className="w-full text-left px-2 py-1 rounded hover:bg-white/5 text-slate-200"
                    >
                      {swapTeams ? "✓ Teams Swapped" : "Swap Team Colors"}
                    </button>
                    <label className="flex items-center justify-between px-2 py-1 cursor-pointer text-slate-200">
                      <span>Show Map Image</span>
                      <input
                        type="checkbox"
                        checked={showMapBg}
                        onChange={(e) => setShowMapBg(e.target.checked)}
                        className="accent-prism"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        resetCamera();
                        setShowMapMenu(false);
                      }}
                      className="w-full text-left px-2 py-1 rounded hover:bg-white/5 text-prism-soft"
                    >
                      Reset Zoom &amp; Fit
                    </button>
                  </div>
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                const next = !autoFocus;
                setAutoFocus(next);
                if (next) updateFollowedPlayer(null);
              }}
              aria-label="Auto Focus"
              title="Auto Focus camera on active gunfights"
              className={`w-full min-h-[44px] lg:min-h-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border backdrop-blur-md transition-colors text-[11px] font-medium ${
                autoFocus
                  ? "border-amber-400/60 bg-amber-500/15 text-amber-300"
                  : "border-white/10 bg-[#101214]/92 text-slate-200 hover:border-white/25"
              }`}
            >
              <Target className="w-3.5 h-3.5 shrink-0" />
              Focus
            </button>

            <button
              type="button"
              onClick={() => {
                setShowDrawMenu((v) => !v);
                setShowLayersMenu(false);
                setShowMapMenu(false);
                setShowLegend(false);
                setShowAudioMenu(false);
              }}
              className={`w-full min-h-[44px] lg:min-h-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border backdrop-blur-md transition-colors text-[11px] font-medium ${
                showDrawMenu || drawTool !== "select"
                  ? "border-prism/60 bg-prism/15 text-prism-soft"
                  : "border-white/10 bg-[#101214]/92 text-slate-200 hover:border-white/25"
              }`}
            >
              <Pencil className="w-3.5 h-3.5 shrink-0" />
              Draw
            </button>

            <button
              type="button"
              data-testid="open-clip-exporter-btn"
              onClick={() => openClipExporter(null)}
              title="Record and download a tactical video clip (.mp4 / .webm)"
              className={`w-full min-h-[44px] lg:min-h-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border backdrop-blur-md transition-colors text-[11px] font-medium ${
                clipModalOpen
                  ? "border-prism/60 bg-prism/15 text-prism-soft"
                  : "border-white/10 bg-[#101214]/92 text-slate-200 hover:border-white/25"
              }`}
            >
              <Film className="w-3.5 h-3.5 text-prism shrink-0" />
              Clip
            </button>

            <button
              type="button"
              data-testid="start-film-room-btn"
              onClick={() => {
                if (filmRoomId) handleCopyFilmRoomInvite();
                else handleStartFilmRoom();
              }}
              title={filmRoomId ? "Copy active Film Room invite link" : "Start a live synchronized Coach Film Room"}
              className={`w-full min-h-[44px] lg:min-h-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border backdrop-blur-md transition-colors text-[11px] font-medium ${
                filmRoomId
                  ? "border-emerald-400/60 bg-emerald-500/15 text-emerald-200"
                  : "border-white/10 bg-[#101214]/92 text-slate-200 hover:border-white/25"
              }`}
            >
              <Radio className={`w-3.5 h-3.5 shrink-0 ${filmRoomId ? "text-emerald-400 animate-pulse" : "text-prism"}`} />
              {filmRoomId ? "Live" : "Room"}
            </button>

            {onOpenMergePov && (
              <button
                type="button"
                onClick={onOpenMergePov}
                className="w-full min-h-[44px] lg:min-h-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-white/10 bg-[#101214]/92 text-slate-200 hover:border-white/25 backdrop-blur-md text-[11px] font-medium"
              >
                <Users className="w-3.5 h-3.5 text-prism shrink-0" />
                + POV
              </button>
            )}

            <div className="relative">
              <button
                type="button"
                aria-expanded={showAudioMenu}
                onClick={() => {
                  setShowAudioMenu((v) => !v);
                  setShowLayersMenu(false);
                  setShowMapMenu(false);
                  setShowLegend(false);
                  setShowDrawMenu(false);
                }}
                aria-label="Replay Audio"
                title="Replay Audio Foley"
                className={`w-full min-h-[44px] lg:min-h-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border backdrop-blur-md text-[11px] font-medium ${
                  showAudioMenu
                    ? "border-prism/60 bg-prism/15 text-prism-soft"
                    : audioSettings.muted
                      ? "border-white/10 bg-[#101214]/92 text-slate-400 hover:border-white/25"
                      : "border-white/10 bg-[#101214]/92 text-slate-200 hover:border-white/25"
                }`}
              >
                {audioSettings.muted ? (
                  <VolumeX className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-prism shrink-0" />
                )}
                Audio
              </button>
              {showAudioMenu && (
                <>
                  <div
                    aria-hidden="true"
                    onClick={() => setShowAudioMenu(false)}
                    className="fixed inset-0 z-[64] bg-black/55 backdrop-blur-[1px] lg:hidden"
                  />
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="Replay foley audio settings"
                    className="fixed inset-x-0 bottom-0 z-[65] max-h-[76dvh] overflow-y-auto overscroll-contain rounded-t-[14px] border-t border-x border-white/15 bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] lg:absolute lg:inset-auto lg:right-full lg:mr-2 lg:bottom-0 lg:w-56 lg:max-h-none lg:rounded-lg lg:border lg:border-white/10 lg:bg-[#101214]/95 lg:p-3 lg:pb-3 shadow-2xl lg:z-30 space-y-2 text-xs backdrop-blur-md"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-200">Replay Foley Audio</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            audioEngineRef.current?.ensureContext();
                            updateAudioSettings({ muted: !audioSettings.muted });
                          }}
                          className={`min-h-[36px] lg:min-h-0 px-2.5 py-0.5 rounded border text-[10px] font-mono ${
                            audioSettings.muted
                              ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                              : "border-prism/40 bg-prism/15 text-prism-soft"
                          }`}
                        >
                          {audioSettings.muted ? "Muted" : "Active"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowAudioMenu(false)}
                          aria-label="Close audio settings"
                          className="lg:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-[6px] border border-white/10 bg-raised text-ink-2 hover:text-bone"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-slate-400">
                        <span>Volume</span>
                        <span className="font-mono text-slate-200">
                          {Math.round(audioSettings.volume * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(audioSettings.volume * 100)}
                        onChange={(e) => {
                          audioEngineRef.current?.ensureContext();
                          updateAudioSettings({
                            volume: Number(e.target.value) / 100,
                            muted: false,
                          });
                        }}
                        aria-label="Replay audio volume"
                        className="w-full accent-prism"
                      />
                    </div>
                    <div className="pt-1.5 border-t border-white/10 space-y-1">
                      {(
                        [
                          ["combat", "Combat (Shots / HS / Slides)"],
                          ["utility", "Utility (Smoke / Frag / Trophy)"],
                          ["objectives", "Objectives (Hills / Bomb)"],
                        ] as const
                      ).map(([key, label]) => (
                        <label
                          key={key}
                          className="flex items-center justify-between min-h-[36px] lg:min-h-0 cursor-pointer text-[11px] text-slate-200"
                        >
                          <span>{label}</span>
                          <input
                            type="checkbox"
                            checked={audioSettings.categories[key]}
                            onChange={(e) =>
                              updateAudioSettings({
                                categories: {
                                  ...audioSettings.categories,
                                  [key]: e.target.checked,
                                },
                              })
                            }
                            className="accent-prism"
                          />
                        </label>
                      ))}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      Gunfire softens at 1.5x-2x and mutes above 2x.
                    </div>
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setShowLegend((v) => !v);
                setShowLayersMenu(false);
                setShowMapMenu(false);
                setShowAudioMenu(false);
              }}
              aria-label="Legend"
              className={`w-full min-h-[44px] lg:min-h-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border backdrop-blur-md text-[11px] font-medium ${
                showLegend
                  ? "border-prism/60 bg-prism/15 text-prism-soft"
                  : "border-white/10 bg-[#101214]/92 text-slate-200 hover:border-white/25"
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5 shrink-0" />
              Legend
            </button>
          </div>
        </div>
        )}

        {/* Floating Telestrator Popover */}
        <TelestratorToolbar
          open={showDrawMenu}
          tool={drawTool}
          color={drawColor}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          strokeCount={localStrokes.length}
          timeLabel={formatClockMs(timeMs)}
          noteText={noteText}
          saving={savingNote}
          onSelectTool={setDrawTool}
          onSelectColor={setDrawColor}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onClear={handleClearStrokes}
          onNoteTextChange={setNoteText}
          onSaveAsNote={handleSaveAsNote}
          onClose={() => {
            setShowDrawMenu(false);
            setDrawTool("select");
          }}
        />

        {/* Floating Legend Popover */}
        <ReplayLegendPopover open={showLegend} onClose={() => setShowLegend(false)} />

        {/* Live Map Image Alignment Overlay (Developer role only) */}
        {allowMapAlign && (
        <MapAlignOverlay
          open={alignOpen}
          maps={staticMaps}
          activePresetSlug={presetSlug}
          imageStyle={
            layerMode === "local_image"
              ? "custom"
              : layerMode === "v2"
                ? "v2"
                : layerMode === "v1"
                  ? "v1"
                  : layerMode === "ingame"
                    ? "ingame"
                    : layerMode === "blueprint"
                      ? "blueprint"
                      : "tactical"
          }
          hasV1Map={Boolean(activeVectorMeta.v1MapUrl)}
          hasV2Map={Boolean(activeVectorMeta.v2MapUrl)}
          hasTacticalMap={Boolean(activeVectorMeta.tacticalMapUrl)}
          hasIngameMap={Boolean(activeVectorMeta.ingameMapUrl)}
          opacity={alignOpacity}
          contrast={alignContrast}
          mirrorX={alignMirrorX}
          mirrorY={alignMirrorY}
          mirrorReplayX={mirrorReplayX}
          flipReplayY={flipReplayY}
          editZonesMode={editZonesMode}
          selectedZoneLabel={
            effectiveHills.find((h) => canonicalHillZoneId(h) === selectedZoneId)?.label ?? null
          }
          saving={savingAlign}
          onSelectPreset={(slug) => {
            setPresetSlug(slug);
            setCustomMatrixOverride(null);
            const target = getTacticalMapById(slug);
            setLayerMode(
              target?.v2MapUrl
                ? "v2"
                : target?.v1MapUrl
                  ? "v1"
                  : target?.tacticalMapUrl
                    ? "tactical"
                    : target?.ingameMapUrl
                      ? "ingame"
                      : "blueprint",
            );
          }}
          onSelectStyle={(style) => {
            setCustomMatrixOverride(null);
            setLayerMode(style);
          }}
          onUploadFile={handleUploadCustomMap}
          onRotate={(deg) =>
            setCustomMatrixOverride((prev) =>
              adjustAffineMatrix(prev ?? baseWorldMatrix, {
                rotationDeg: mirrorReplayX ? -deg : deg,
                pivotPx: alignPivot.x,
                pivotPy: alignPivot.y,
              }),
            )
          }
          onScale={(mul) =>
            setCustomMatrixOverride((prev) =>
              adjustAffineMatrix(prev ?? baseWorldMatrix, {
                scaleMul: mul,
                pivotPx: alignPivot.x,
                pivotPy: alignPivot.y,
              }),
            )
          }
          onToggleMirror={() => setAlignMirrorX((m) => !m)}
          onToggleMirrorY={() => setAlignMirrorY((m) => !m)}
          onToggleMirrorReplay={() => setMirrorReplayX((m) => !m)}
          onToggleFlipReplayY={() => setFlipReplayY((m) => !m)}
          onToggleEditZones={() => setEditZonesMode((v) => !v)}
          onResizeSelectedZone={(deltaM) => {
            if (!selectedZoneId) return;
            setZoneOverrides((prev) => {
              const hill = effectiveHills.find((h) => canonicalHillZoneId(h) === selectedZoneId);
              if (!hill) return prev;
              const nextW = Math.max(4, Math.min(30, (hill.widthM ?? 10.5) + deltaM));
              const nextD = Math.max(4, Math.min(30, (hill.depthM ?? 10.5) + deltaM));
              return [
                ...prev.filter(
                  (z) => z.id !== selectedZoneId && z.label.trim().toUpperCase() !== hill.label.trim().toUpperCase(),
                ),
                {
                  id: selectedZoneId,
                  label: hill.label,
                  x: hill.x,
                  z: hill.z,
                  widthM: nextW,
                  depthM: nextD,
                },
              ];
            });
          }}
          onOpacityChange={setAlignOpacity}
          onContrastChange={setAlignContrast}
          onReset={() => {
            setCustomMatrixOverride(null);
            setEditedZoneOverrides(null);
            setEditZonesMode(false);
            setAlignOpacity(0.92);
            setAlignContrast(1.08);
            setAlignMirrorX(false);
            setAlignMirrorY(false);
            setMirrorReplayX(false);
            setFlipReplayY(false);
            setMapRotationSteps(0);
          }}
          onSave={handleSaveAlign}
          onClose={() => {
            setAlignOpen(false);
            setEditZonesMode(false);
          }}
        />
        )}

        {/* Bottom-Left Map Tag, Focus Indicator & Compact Zoom Controls (lifted above scrubber in portrait FS; hidden in Immersive) */}
        <div
          className={`pointer-events-none absolute left-3 gap-2 text-[11px] font-mono max-w-[360px] z-20 ${
            isFullscreen ? "bottom-[58px] sm:bottom-3" : "bottom-3"
          } ${isFullscreen && immersiveHud ? "hidden" : "flex flex-col items-start"}`}
        >
          {!selectedBroadcastSnap && followedPlayer && (
            <div
              data-testid="player-telemetry-card"
              className="pointer-events-auto w-full rounded-lg border border-white/15 bg-[#101214]/95 p-2.5 shadow-xl backdrop-blur-md space-y-1.5 text-[11px]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      (followedPlayer.team === effectiveUsTeam) ? "bg-prism" : "bg-rose-400"
                    }`}
                  />
                  <span className="font-sans font-semibold text-slate-100 truncate">
                    {followedPlayer.ign}
                  </span>
                  {followedPlayer.profile?.accountBind && followedPlayer.profile.accountBind !== "none" && (
                    <span className="px-1 py-0.2 rounded bg-white/10 text-[9px] uppercase text-slate-300">
                      {followedPlayer.profile.accountBind === "facebook"
                        ? "FB"
                        : followedPlayer.profile.accountBind === "garena"
                          ? "Garena"
                          : "Linked"}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => updateFollowedPlayer(null)}
                  aria-label="Close telemetry card"
                  className="text-slate-400 hover:text-white px-1"
                >
                  ×
                </button>
              </div>
              {followedPlayer.profile?.deviceModel && (
                <div className="text-[10px] text-slate-400 truncate">
                  {followedPlayer.profile.deviceModel}
                  {followedPlayer.profile.osVersion ? ` · ${followedPlayer.profile.osVersion}` : ""}
                </div>
              )}
              <div className="flex items-center gap-2 text-[10px]">
                <span className="text-slate-400">HP</span>
                <div className="flex-1 h-1.5 rounded bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full ${
                      (followedLiveEntity?.hp ?? 0) > 60
                        ? "bg-emerald-500"
                        : (followedLiveEntity?.hp ?? 0) >= 30
                          ? "bg-amber-500"
                          : "bg-rose-500"
                    }`}
                    style={{
                      width: `${Math.max(0, Math.min(100, followedLiveEntity?.alive ? followedLiveEntity.hp : 0))}%`,
                    }}
                  />
                </div>
                <span className="tabular-nums text-slate-200">
                  {followedLiveEntity?.alive ? Math.round(followedLiveEntity.hp) : "DEAD"}
                </span>
                {followedLiveEntity?.stance && (
                  <span className="px-1 rounded bg-white/10 text-[9px] uppercase text-prism-soft">
                    {followedLiveEntity.stance}
                  </span>
                )}
              </div>
              {followedLiveEntity?.alive && (followedLiveEntity.weaponName || followedLiveEntity.ammoInMag !== undefined) && (
                <div className="flex items-center justify-between text-[10px] text-slate-300">
                  <span className="truncate">{followedLiveEntity.weaponName ?? "Weapon"}</span>
                  {followedLiveEntity.ammoInMag !== undefined && (
                    <span className="text-prism-soft tabular-nums">
                      {followedLiveEntity.ammoInMag}
                      {followedLiveEntity.ammoReserve !== undefined ? `/${followedLiveEntity.ammoReserve}` : ""}
                    </span>
                  )}
                </div>
              )}
              {followedPlayer.movement && (
                <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[10px] text-slate-400 border-t border-white/10 pt-1">
                  <span>SLD {followedPlayer.movement.slides}</span>
                  <span>JMP {followedPlayer.movement.jumps}</span>
                  <span>PRN {followedPlayer.movement.prones}</span>
                  {selectedGunfight && (
                    <>
                      <span>{selectedGunfight.shotsHit} hit ({selectedGunfight.headshotPct}% HS)</span>
                      <span>{selectedGunfight.avgBulletsToKill} BTK · {selectedGunfight.avgTtkMs}ms</span>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <div className="hidden lg:block rounded border border-white/10 bg-[#101214]/85 px-2 py-1 text-slate-300 backdrop-blur-sm">
              {activeVectorMeta.displayName}
            </div>
            {/* Zoom & Fullscreen Controls (anchored bottom-left to leave bottom-right free for Broadcast Selected Player card) */}
            <div className={`pointer-events-auto items-center gap-0.5 sm:gap-1 rounded-md border border-white/10 bg-[#101214]/90 p-1 backdrop-blur-md text-xs ${previewMode ? "hidden sm:flex" : "flex"}`}>
              <button
                type="button"
                onClick={() =>
                  setCamera((c) => {
                    const nz = Math.max(1, c.zoom / 1.25);
                    return nz <= 1.01 ? { zoom: 1, panX: 0, panY: 0 } : { ...c, zoom: nz };
                  })
                }
                aria-label="Zoom out"
                title="Zoom out"
                className="min-w-[44px] min-h-[44px] lg:min-w-0 lg:min-h-0 p-1 inline-flex items-center justify-center rounded text-slate-300 hover:text-white hover:bg-white/5"
              >
                <Minus className="w-4 h-4 lg:w-3.5 lg:h-3.5" />
              </button>
              <button
                type="button"
                onClick={resetCamera}
                aria-label="Reset zoom"
                title="Reset zoom & pan (Fit)"
                className="min-w-[44px] min-h-[44px] lg:min-w-0 lg:min-h-0 px-2 lg:px-1.5 py-0.5 rounded font-mono text-xs lg:text-[11px] tabular-nums text-slate-200 hover:bg-white/5 inline-flex items-center justify-center gap-1"
              >
                {camera.zoom > 1.02 && <RotateCcw className="w-3 h-3 text-prism" />}
                {camera.zoom.toFixed(1)}×
              </button>
              <button
                type="button"
                onClick={() => setCamera((c) => ({ ...c, zoom: Math.min(6, c.zoom * 1.25) }))}
                aria-label="Zoom in"
                title="Zoom in"
                className="min-w-[44px] min-h-[44px] lg:min-w-0 lg:min-h-0 p-1 inline-flex items-center justify-center rounded text-slate-300 hover:text-white hover:bg-white/5"
              >
                <Plus className="w-4 h-4 lg:w-3.5 lg:h-3.5" />
              </button>
              {!previewMode && (
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
                  title="Toggle fullscreen"
                  className="min-w-[44px] min-h-[44px] lg:min-w-0 lg:min-h-0 p-1 inline-flex items-center justify-center rounded text-slate-300 hover:text-white hover:bg-white/5 border-l border-white/10 pl-1.5 ml-0.5"
                >
                  {isFullscreen ? <Minimize2 className="w-4 h-4 lg:w-3.5 lg:h-3.5" /> : <Maximize2 className="w-4 h-4 lg:w-3.5 lg:h-3.5" />}
                </button>
              )}
            </div>
            {followedPlayerId && (
              <div className="pointer-events-auto flex items-center gap-1.5 rounded border border-amber-400/40 bg-[#101214]/90 px-2 py-1 text-amber-300">
                <span>Following {playerMap.get(followedPlayerId)?.ign}</span>
                <button
                  type="button"
                  onClick={() => updateFollowedPlayer(null)}
                  aria-label="Stop following player"
                  className="text-slate-400 hover:text-white"
                >
                  ×
                </button>
              </div>
            )}
            {!followedPlayerId && autoFocus && !previewMode && (
              <div className="pointer-events-auto flex items-center gap-1.5 rounded border border-amber-400/40 bg-[#101214]/90 px-2 py-1 text-amber-300">
                <span>Auto Focus · Gunfights</span>
                <button
                  type="button"
                  onClick={() => setAutoFocus(false)}
                  aria-label="Disable auto focus"
                  className="text-slate-400 hover:text-white"
                >
                  ×
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Bottom-Right Selected Player Live Broadcast Card (lifted above floating scrubber on short landscape FS; hidden in Immersive) */}
        {selectedBroadcastSnap && !alignOpen && !previewMode && !casterMode && !(isFullscreen && immersiveHud) && (
          <div
            className={`${
              isFullscreen ? "hidden sm:block bottom-[58px] lg:bottom-3 right-2.5 lg:right-3" : "hidden lg:block bottom-3 right-3"
            } pointer-events-none absolute z-20`}
          >
            <SelectedPlayerCard
              snap={selectedBroadcastSnap}
              displaySlot={selectedDisplaySlot}
              mode={replay.meta.mode}
              usTeam={focusTeam}
              swapTeams={swapTeams}
              isFollowing={followedPlayerId === selectedBroadcastSnap.player.id}
              onToggleFollow={() => {
                const pid = selectedBroadcastSnap.player.id;
                updateFollowedPlayer(followedPlayerId === pid ? null : pid);
              }}
              onClose={() => {
                onSelectPlayer?.(null);
                if (followedPlayerId === selectedBroadcastSnap.player.id) {
                  updateFollowedPlayer(null);
                }
              }}
              gunfightStats={selectedGunfight}
            />
          </div>
        )}

        {/* Floating Fullscreen Bottom-Center Scrubber + Immersive Toggle (always visible in Fullscreen) */}
        {isFullscreen && (
          <div
            data-testid="fullscreen-floating-scrubber"
            className="absolute bottom-2.5 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 rounded-full border border-white/15 bg-[#0c0e11]/90 backdrop-blur-md px-2.5 py-1.5 shadow-2xl w-[min(460px,calc(100vw-24px))] sm:w-[min(420px,52vw)]"
          >
            <button
              type="button"
              onClick={() => {
                setPlaying((p) => {
                  if (!p) audioEngineRef.current?.ensureContext();
                  return !p;
                });
              }}
              aria-label={playing ? "Pause" : "Play"}
              className="inline-flex items-center justify-center w-9 h-9 sm:w-7 sm:h-7 rounded-full bg-bone text-canvas hover:bg-white shrink-0"
            >
              {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
            </button>
            <input
              type="range"
              aria-label="Fullscreen timeline scrubber"
              min={replay.meta.liveStartMs && !showPreMatch && replay.meta.liveStartMs > 3500 ? Math.max(0, replay.meta.liveStartMs - 3000) : 0}
              max={Math.max(1, durationMs)}
              value={Math.min(durationMs, Math.max(0, timeMs))}
              onChange={(e) => {
                const ms = Number(e.target.value);
                timeRef.current = ms;
                onTimeChange(ms);
              }}
              className="flex-1 min-w-0 accent-prism cursor-pointer prism-touch-stage"
            />
            <span className="font-mono text-[10px] tabular-nums text-bone shrink-0">
              {replay.meta.liveStartMs && !showPreMatch && replay.meta.liveStartMs > 3500
                ? formatSignedMatchClockMs(timeMs, replay.meta.liveStartMs)
                : formatClockMs(timeMs)}
            </span>
            <button
              type="button"
              onClick={() => setImmersiveHud((v) => !v)}
              data-testid="immersive-toggle-btn"
              aria-pressed={immersiveHud}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-mono font-medium shrink-0 transition-colors ${
                immersiveHud
                  ? "border-prism/60 bg-prism/15 text-prism"
                  : "border-white/15 bg-raised text-ink-2 hover:text-bone"
              }`}
            >
              {immersiveHud ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
              <span>{immersiveHud ? "Show HUD" : "Immersive"}</span>
            </button>
          </div>
        )}
        {/* Tier 3.5: Floating Interactive 1v1 Duel Forensics & 3s Loop Card */}
        {activeDuel && !previewMode && !casterMode && (
          <div className="absolute bottom-3 left-3 z-40">
            <DuelRewindCard
              duel={activeDuel}
              usTeam={effectiveUsTeam}
              looping={duelLooping}
              onRewind3s={() => {
                const startMs = Math.max(0, activeDuel.tMs - 3000);
                setDuelLooping(false);
                duelLoopRangeRef.current = null;
                timeRef.current = startMs;
                onTimeChange(startMs);
                setPlaying(true);
              }}
              onToggleLoop={() => {
                if (duelLooping) {
                  setDuelLooping(false);
                  duelLoopRangeRef.current = null;
                } else {
                  const startMs = Math.max(0, activeDuel.tMs - 3000);
                  const endMs = Math.min(durationMs, activeDuel.tMs + 1000);
                  duelLoopRangeRef.current = { startMs, endMs };
                  setDuelLooping(true);
                  timeRef.current = startMs;
                  onTimeChange(startMs);
                  setPlaying(true);
                }
              }}
              onClose={() => {
                setDuelLooping(false);
                duelLoopRangeRef.current = null;
                setActiveDuel(null);
              }}
            />
          </div>
        )}
      </div>

      {/* Mobile (<lg) compact selected player strip docked directly above scrubber (normal mode only) */}
      {!isFullscreen && !previewMode && selectedBroadcastSnap && !alignOpen && (
        <CompactSelectedPlayerStrip
          snap={selectedBroadcastSnap}
          displaySlot={selectedDisplaySlot}
          usTeam={focusTeam}
          swapTeams={swapTeams}
          isFollowing={followedPlayerId === selectedBroadcastSnap.player.id}
          onToggleFollow={() => {
            const pid = selectedBroadcastSnap.player.id;
            updateFollowedPlayer(followedPlayerId === pid ? null : pid);
          }}
          onExpand={() => setMobilePlayerExpanded(true)}
          onClose={() => {
            setMobilePlayerExpanded(false);
            onSelectPlayer?.(null);
            if (followedPlayerId === selectedBroadcastSnap.player.id) {
              updateFollowedPlayer(null);
            }
          }}
        />
      )}

      {/* Mobile (<lg) expanded player telemetry sheet */}
      {selectedBroadcastSnap && !previewMode && (
        <MobileSheet
          open={mobilePlayerExpanded}
          onClose={() => setMobilePlayerExpanded(false)}
          title={selectedBroadcastSnap.ign}
          subtitle={`${selectedBroadcastSnap.weaponName} · ${selectedBroadcastSnap.alive ? `${selectedBroadcastSnap.hp} HP` : "DEAD"}`}
          testId="mobile-player-detail-sheet"
        >
          <div className="flex justify-center">
            <SelectedPlayerCard
              snap={selectedBroadcastSnap}
              displaySlot={selectedDisplaySlot}
              mode={replay.meta.mode}
              usTeam={focusTeam}
              swapTeams={swapTeams}
              isFollowing={followedPlayerId === selectedBroadcastSnap.player.id}
              onToggleFollow={() => {
                const pid = selectedBroadcastSnap.player.id;
                updateFollowedPlayer(followedPlayerId === pid ? null : pid);
              }}
              gunfightStats={selectedGunfight}
            />
          </div>
        </MobileSheet>
      )}

      {/* Multi-Track Hill / Round / Kill Scrubber & Transport (hidden in Fullscreen and Preview; floating pill takes over) */}
      {!isFullscreen && !previewMode && (
        <>
          <TimelineScrubber
            durationMs={durationMs}
            timeMs={timeMs}
            liveStartMs={replay.meta.liveStartMs ?? 0}
            mode={replay.meta.mode}
            showPreMatch={showPreMatch}
            onTogglePreMatch={() => setShowPreMatch((v) => !v)}
            playing={playing}
            speed={speed}
            rounds={replay.rounds}
            events={replay.events}
            turningPoints={turningPoints}
            onTimeChange={(ms) => {
              setReelActive(false);
              reelActiveRef.current = false;
              timeRef.current = ms;
              onTimeChange(ms);
            }}
            onTogglePlay={() => {
              setPlaying((p) => {
                if (!p) audioEngineRef.current?.ensureContext();
                return !p;
              });
            }}
            onSpeedChange={handleSpeedChange}
            onJumpRoundDelta={jumpToRoundIndex}
            onJumpKillDelta={jumpToKillDelta}
            onShareTimestamp={handleShareClick}
            copiedLink={copiedLink}
            mobileOverflowSlot={mobileOverflowSlot}
          />
          <TurningPointsStrip
            items={turningPoints}
            timeMs={timeMs}
            liveStartMs={replay.meta.liveStartMs ?? 0}
            showPreMatch={showPreMatch}
            usTeam={effectiveUsTeam}
            reelActive={reelActive}
            reelIndex={reelIndex}
            onToggleReel={handleToggleHighlightReel}
            onSelectPoint={handleSelectTurningPoint}
            onExportPoint={(pt) =>
              openClipExporter({
                startMs: pt.clipStartMs,
                endMs: pt.clipEndMs,
                title: pt.title,
                actorId: pt.actorId,
                team: pt.team,
              })
            }
          />
        </>
      )}

      {/* One-Click Tactical Video Clip Exporter Modal */}
      {!previewMode && (
        <ClipExportModal
          open={clipModalOpen}
          onClose={() => setClipModalOpen(false)}
          sourceCanvas={canvasRef.current}
          renderExportFrame={handleRenderExportFrame}
          onFinishExport={handleFinishExport}
          currentTimeMs={timeMs}
          durationMs={durationMs}
          liveStartMs={replay.meta.liveStartMs ?? 0}
          rounds={replay.rounds}
          turningPoints={turningPoints}
          players={replay.players}
          usTeam={effectiveUsTeam}
          selectedPlayerId={selectedPlayerId ?? null}
          followedPlayerId={followedPlayerId}
          initialRange={clipInitialRange}
          mapName={activeBlueprintMap.displayName ?? replay.meta.mapName}
          modeLabel={modeLabel}
          scoreText={`${effectiveUsTeam === 1 ? liveHud.score1 : liveHud.score0}–${effectiveUsTeam === 1 ? liveHud.score0 : liveHud.score1}`}
          usTeamName={usTeamName}
          oppTeamName={oppTeamName}
        />
      )}
    </div>
  );
});

ReplayCanvas.displayName = "ReplayCanvas";

