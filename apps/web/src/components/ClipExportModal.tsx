import React, { useEffect, useMemo, useRef, useState } from "react";
import type { TurningPointItem } from "@codm/analytics";
import type { PlayerInfo, RoundSegment, TeamId } from "@codm/replay-parser";
import { Download, Film, Loader2, Play, Sparkles, Target, User, Users, X } from "lucide-react";
import {
  clampClipRange,
  exportTacticalVideoClip,
  isVideoClipExportSupported,
  MAX_TACTICAL_CLIP_MS,
  triggerBlobDownload,
  type ClipAspectRatio,
  type ClipCameraMode,
  type ClipFramingConfig,
  type ClipLabelMode,
  type ClipZoomPreset,
  type TacticalClipExportResult,
} from "../lib/clipExporter";
import { formatClockMs, formatSignedMatchClockMs } from "../lib/telemetry";
import { PrismSelect } from "./PrismSelect";

export interface ClipExportInitialRange {
  startMs: number;
  endMs: number;
  title?: string;
  actorId?: string;
  team?: TeamId | null;
}

export interface ClipExportModalProps {
  open: boolean;
  onClose: () => void;
  sourceCanvas: HTMLCanvasElement | null;
  renderExportFrame: (tMs: number, dtMs: number, framing: ClipFramingConfig) => void;
  onFinishExport: (restoreTimeMs: number) => void;
  currentTimeMs: number;
  durationMs: number;
  liveStartMs: number;
  rounds: RoundSegment[];
  turningPoints: TurningPointItem[];
  players: PlayerInfo[];
  usTeam: TeamId;
  selectedPlayerId?: string | null;
  followedPlayerId?: string | null;
  initialRange?: ClipExportInitialRange | null;
  mapName: string;
  modeLabel: string;
  scoreText?: string;
  usTeamName?: string;
  oppTeamName?: string;
}

const CLIP_SPEEDS = [0.5, 0.75, 1, 1.5, 2] as const;

export const ClipExportModal: React.FC<ClipExportModalProps> = ({
  open,
  onClose,
  sourceCanvas,
  renderExportFrame,
  onFinishExport,
  currentTimeMs,
  durationMs,
  liveStartMs,
  rounds,
  turningPoints,
  players,
  usTeam,
  selectedPlayerId,
  followedPlayerId,
  initialRange,
  mapName,
  modeLabel,
  scoreText,
  usTeamName = "Us",
  oppTeamName = "Opponent",
}) => {
  const minMs = liveStartMs > 3500 ? Math.max(0, liveStartMs - 1500) : 0;
  const supported = useMemo(() => isVideoClipExportSupported(), []);

  const activePlayers = useMemo(
    () => players.filter((p) => !p.isSpectator),
    [players],
  );
  const usPlayers = useMemo(
    () => activePlayers.filter((p) => p.team === usTeam),
    [activePlayers, usTeam],
  );
  const oppPlayers = useMemo(
    () => activePlayers.filter((p) => p.team !== usTeam),
    [activePlayers, usTeam],
  );

  const [startMs, setStartMs] = useState(minMs);
  const [endMs, setEndMs] = useState(Math.min(durationMs, minMs + 15_000));
  const [clipTitle, setClipTitle] = useState("");
  const [speed, setSpeed] = useState<number>(1);
  const [fps, setFps] = useState<30 | 60>(30);
  const [cameraMode, setCameraMode] = useState<ClipCameraMode>("auto_action");
  const [focusPlayerId, setFocusPlayerId] = useState<string>("");
  const [focusTeamSide, setFocusTeamSide] = useState<"us" | "opponent">("us");
  const [zoomPreset, setZoomPreset] = useState<ClipZoomPreset>("balanced");
  const [labelMode, setLabelMode] = useState<ClipLabelMode>("compact");
  const [aspectRatio, setAspectRatio] = useState<ClipAspectRatio>("1:1");
  const [includeHudBar, setIncludeHudBar] = useState(true);
  const [includeWatermark, setIncludeWatermark] = useState(true);

  const [recording, setRecording] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<TacticalClipExportResult | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setLastResult(null);
    setProgressPct(0);

    const defaultPlayer =
      initialRange?.actorId ||
      followedPlayerId ||
      selectedPlayerId ||
      usPlayers[0]?.id ||
      activePlayers[0]?.id ||
      "";
    setFocusPlayerId(defaultPlayer);

    if (initialRange) {
      const clamped = clampClipRange(initialRange.startMs, initialRange.endMs, minMs, durationMs);
      setStartMs(clamped.startMs);
      setEndMs(clamped.endMs);
      setClipTitle(initialRange.title ?? "");
      if (initialRange.actorId) {
        setCameraMode("player");
        setLabelMode("focus_only");
      } else if (initialRange.team !== undefined && initialRange.team !== null) {
        setCameraMode("team");
        setFocusTeamSide(initialRange.team === usTeam ? "us" : "opponent");
        setLabelMode("compact");
      } else {
        setCameraMode("auto_action");
        setLabelMode("compact");
      }
    } else {
      const clamped = clampClipRange(currentTimeMs - 5_000, currentTimeMs + 10_000, minMs, durationMs);
      setStartMs(clamped.startMs);
      setEndMs(clamped.endMs);
      setClipTitle("");
      if (followedPlayerId || selectedPlayerId) {
        setCameraMode("player");
      } else {
        setCameraMode("auto_action");
      }
      setLabelMode("compact");
    }
  }, [
    open,
    initialRange,
    currentTimeMs,
    minMs,
    durationMs,
    followedPlayerId,
    selectedPlayerId,
    usTeam,
    usPlayers,
    activePlayers,
  ]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !recording) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, recording, onClose]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  if (!open) return null;

  const hasPreMatch = liveStartMs > 3500;
  const fmt = (ms: number) =>
    hasPreMatch ? formatSignedMatchClockMs(ms, liveStartMs) : formatClockMs(ms);

  const clipSpanSec = Math.max(1, (endMs - startMs) / 1000);
  const outputDurationSec = Math.max(0.5, clipSpanSec / speed);

  const applyRange = (
    nextStart: number,
    nextEnd: number,
    title = "",
    hint?: { actorId?: string; team?: TeamId | null },
  ) => {
    const clamped = clampClipRange(nextStart, nextEnd, minMs, durationMs);
    setStartMs(clamped.startMs);
    setEndMs(clamped.endMs);
    setClipTitle(title);
    if (hint?.actorId) {
      setCameraMode("player");
      setFocusPlayerId(hint.actorId);
    } else if (hint?.team !== undefined && hint?.team !== null) {
      setCameraMode("team");
      setFocusTeamSide(hint.team === usTeam ? "us" : "opponent");
    }
    setLastResult(null);
    setErrorMsg(null);
  };

  const activeRound = rounds.find((r) => currentTimeMs >= r.startMs && currentTimeMs <= r.endMs) ?? null;
  const focusPlayerObj = activePlayers.find((p) => p.id === focusPlayerId) ?? null;

  const focusBadge =
    cameraMode === "player" && focusPlayerObj
      ? `POV: ${focusPlayerObj.ign}`
      : cameraMode === "team"
        ? `TEAM: ${focusTeamSide === "us" ? usTeamName : oppTeamName}`
        : cameraMode === "auto_action"
          ? "ACTION CAM"
          : undefined;

  const handleRecord = async () => {
    if (!sourceCanvas) {
      setErrorMsg("Replay canvas is not ready yet.");
      return;
    }
    const clamped = clampClipRange(startMs, endMs, minMs, durationMs);
    setRecording(true);
    setProgressPct(0);
    setErrorMsg(null);
    setLastResult(null);
    const savedTime = currentTimeMs;
    const controller = new AbortController();
    abortRef.current = controller;

    const framing: ClipFramingConfig = {
      cameraMode,
      focusPlayerId: cameraMode === "player" ? focusPlayerId || null : null,
      focusTeamSide,
      zoomPreset,
      labelMode,
      aspectRatio,
    };

    try {
      const result = await exportTacticalVideoClip({
        sourceCanvas,
        renderAtTime: (tMs, dtMs) => renderExportFrame(tMs, dtMs, framing),
        startMs: clamped.startMs,
        endMs: clamped.endMs,
        speed,
        fps,
        aspectRatio,
        includeHudBar,
        includeWatermark,
        hudMeta: {
          mapName,
          modeLabel,
          scoreText,
          clipTitle: clipTitle.trim() || undefined,
          focusBadge,
          usTeamName,
          oppTeamName,
          liveStartMs,
        },
        onProgress: setProgressPct,
        signal: controller.signal,
      });
      setLastResult(result);
      triggerBlobDownload(result.blob, result.filename);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setErrorMsg(err instanceof Error ? err.message : "Failed to record video clip.");
      }
    } finally {
      abortRef.current = null;
      setRecording(false);
      onFinishExport(savedTime);
    }
  };

  const handleCancelRecord = () => {
    abortRef.current?.abort();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="clip-export-modal-title"
      data-testid="clip-export-modal"
      className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !recording) onClose();
      }}
    >
      <div className="w-full sm:max-w-xl rounded-t-[14px] sm:rounded-[10px] border border-white/15 bg-[#101214] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-5 space-y-3.5 shadow-2xl text-xs max-h-[90dvh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-[6px] border border-prism/40 bg-prism/15 text-prism flex items-center justify-center shrink-0">
              <Film className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 id="clip-export-modal-title" className="text-sm font-semibold text-bone truncate">
                Export Tactical Video Clip
              </h2>
              <p className="text-[11px] text-ink-2 truncate">
                {mapName} · {modeLabel} · Instant browser capture
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={recording}
            onClick={onClose}
            aria-label="Close clip exporter"
            className="min-w-[38px] min-h-[38px] sm:min-w-0 sm:min-h-0 p-1.5 rounded-[6px] text-ink-2 hover:text-bone hover:bg-white/5 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!supported && (
          <div className="rounded-[6px] border border-amber-500/35 bg-amber-500/10 p-3 text-amber-200 text-xs">
            Your browser doesn&apos;t support Canvas MediaRecorder video export. Try Chrome, Edge, or Firefox on desktop or Android.
          </div>
        )}

        {/* Camera Focus & Framing Controls */}
        <div className="rounded-[8px] border border-white/[0.08] bg-[#0b0d10] p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-bone flex items-center gap-1.5">
              <Target className="w-3.5 h-3.5 text-prism" />
              Camera Focus
            </span>
            <span className="text-[10px] text-ink-3">Auto-zooms into action so IGNs don&apos;t crowd the view</span>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-5 gap-1">
            {(
              [
                ["auto_action", "Action"],
                ["player", "1 Player"],
                ["team", "Team"],
                ["current", "Current"],
                ["full_map", "Full Map"],
              ] as const
            ).map(([mode, lbl]) => (
              <button
                key={mode}
                type="button"
                data-testid={`clip-cam-${mode}`}
                disabled={recording}
                onClick={() => setCameraMode(mode)}
                className={`h-[34px] px-2 rounded-[5px] border text-[11px] font-medium transition-colors whitespace-nowrap ${
                  cameraMode === mode
                    ? "border-prism/60 bg-prism/15 text-prism-hi"
                    : "border-white/10 bg-[#13161b] text-ink-2 hover:text-bone"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          {cameraMode === "player" && (
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 pt-0.5">
              <label className="space-y-1">
                <span className="text-[10px] text-ink-3 flex items-center gap-1">
                  <User className="w-3 h-3 text-prism" />
                  Tracked Player
                </span>
                <PrismSelect
                  aria-label="Tracked player for video clip"
                  value={focusPlayerId}
                  onChange={(e) => setFocusPlayerId(e.target.value)}
                  disabled={recording}
                  className="w-full h-[36px] rounded-[6px] border border-white/12 bg-[#08090a] px-2.5 text-sm sm:text-xs text-bone"
                >
                  {usPlayers.length > 0 && (
                    <optgroup label={usTeamName}>
                      {usPlayers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.ign} ({usTeamName})
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {oppPlayers.length > 0 && (
                    <optgroup label={oppTeamName}>
                      {oppPlayers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.ign} ({oppTeamName})
                        </option>
                      ))}
                    </optgroup>
                  )}
                </PrismSelect>
              </label>
              <div className="space-y-1">
                <span className="text-[10px] text-ink-3">Zoom Tightness</span>
                <div className="flex items-center gap-1">
                  {(["wide", "balanced", "tight"] as const).map((z) => (
                    <button
                      key={z}
                      type="button"
                      disabled={recording}
                      onClick={() => setZoomPreset(z)}
                      className={`h-[36px] px-2.5 rounded-[5px] border text-[11px] capitalize ${
                        zoomPreset === z
                          ? "border-prism/60 bg-prism/15 text-prism-hi"
                          : "border-white/10 bg-[#08090a] text-ink-2 hover:text-bone"
                      }`}
                    >
                      {z}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {cameraMode === "team" && (
            <div className="space-y-1 pt-0.5">
              <span className="text-[10px] text-ink-3 flex items-center gap-1">
                <Users className="w-3 h-3 text-prism" />
                Auto-Frame Alive Squad
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={recording}
                  onClick={() => setFocusTeamSide("us")}
                  className={`h-[34px] rounded-[5px] border text-[11px] font-medium truncate px-2.5 ${
                    focusTeamSide === "us"
                      ? "border-prism/60 bg-prism/15 text-prism-hi"
                      : "border-white/10 bg-[#08090a] text-ink-2 hover:text-bone"
                  }`}
                >
                  {usTeamName} (Us)
                </button>
                <button
                  type="button"
                  disabled={recording}
                  onClick={() => setFocusTeamSide("opponent")}
                  className={`h-[34px] rounded-[5px] border text-[11px] font-medium truncate px-2.5 ${
                    focusTeamSide === "opponent"
                      ? "border-rose-400/60 bg-rose-500/15 text-rose-200"
                      : "border-white/10 bg-[#08090a] text-ink-2 hover:text-bone"
                  }`}
                >
                  {oppTeamName} (Opp)
                </button>
              </div>
            </div>
          )}

          {cameraMode === "auto_action" && (
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-[10px] text-ink-3">Action Zoom Tightness</span>
              <div className="flex items-center gap-1">
                {(["wide", "balanced", "tight"] as const).map((z) => (
                  <button
                    key={z}
                    type="button"
                    disabled={recording}
                    onClick={() => setZoomPreset(z)}
                    className={`h-[30px] px-2.5 rounded-[5px] border text-[11px] capitalize ${
                      zoomPreset === z
                        ? "border-prism/60 bg-prism/15 text-prism-hi"
                        : "border-white/10 bg-[#08090a] text-ink-2 hover:text-bone"
                    }`}
                  >
                    {z}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* IGN Labels + Aspect Ratio */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1.5 border-t border-white/[0.06]">
            <div className="space-y-1">
              <span className="text-[10px] text-ink-3">IGN Labels in Video</span>
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    ["compact", "Small"],
                    ["focus_only", "Focus"],
                    ["off", "Off"],
                    ["full", "Full"],
                  ] as const
                ).map(([m, lbl]) => (
                  <button
                    key={m}
                    type="button"
                    data-testid={`clip-labels-${m}`}
                    disabled={recording}
                    onClick={() => setLabelMode(m)}
                    className={`h-[32px] rounded-[5px] border text-[11px] font-medium ${
                      labelMode === m
                        ? "border-prism/60 bg-prism/15 text-prism-hi"
                        : "border-white/10 bg-[#08090a] text-ink-2 hover:text-bone"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <span className="text-[10px] text-ink-3">Frame Format</span>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    ["1:1", "1:1 Map"],
                    ["16:9", "16:9"],
                    ["9:16", "9:16"],
                  ] as const
                ).map(([ar, lbl]) => (
                  <button
                    key={ar}
                    type="button"
                    data-testid={`clip-aspect-${ar}`}
                    disabled={recording}
                    onClick={() => setAspectRatio(ar)}
                    className={`h-[32px] rounded-[5px] border text-[11px] font-medium ${
                      aspectRatio === ar
                        ? "border-prism/60 bg-prism/15 text-prism-hi"
                        : "border-white/10 bg-[#08090a] text-ink-2 hover:text-bone"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Quick presets */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-ink-2 mr-1">Range:</span>
            <button
              type="button"
              disabled={recording}
              onClick={() => applyRange(currentTimeMs - 15_000, currentTimeMs, "Last 15s")}
              className="px-2.5 py-1 rounded-[5px] border border-white/10 bg-[#171a1f] text-slate-200 hover:border-prism/45 disabled:opacity-40"
            >
              Last 15s
            </button>
            <button
              type="button"
              disabled={recording}
              onClick={() => applyRange(currentTimeMs - 5_000, currentTimeMs + 10_000, "Around Playhead")}
              className="px-2.5 py-1 rounded-[5px] border border-white/10 bg-[#171a1f] text-slate-200 hover:border-prism/45 disabled:opacity-40"
            >
              -5s / +10s
            </button>
            {activeRound && (
              <button
                type="button"
                disabled={recording}
                onClick={() =>
                  applyRange(
                    activeRound.startMs,
                    Math.min(activeRound.endMs, activeRound.startMs + MAX_TACTICAL_CLIP_MS),
                    activeRound.label,
                  )
                }
                className="px-2.5 py-1 rounded-[5px] border border-white/10 bg-[#171a1f] text-slate-200 hover:border-prism/45 disabled:opacity-40"
              >
                Active {activeRound.label}
              </button>
            )}
          </div>

          {turningPoints.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <Sparkles className="w-3 h-3 text-prism shrink-0" />
              {turningPoints.slice(0, 6).map((tp) => (
                <button
                  key={tp.id}
                  type="button"
                  disabled={recording}
                  onClick={() =>
                    applyRange(tp.clipStartMs, tp.clipEndMs, tp.title, {
                      actorId: tp.actorId,
                      team: tp.team,
                    })
                  }
                  className="shrink-0 px-2 py-1 rounded-[5px] border border-prism/25 bg-prism/10 text-prism-hi hover:bg-prism/20 text-[11px] disabled:opacity-40"
                >
                  {tp.title}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* In / Out Sliders */}
        <div className="rounded-[8px] border border-white/[0.08] bg-[#0b0d10] p-3 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-ink-2">
              In: <span className="font-mono text-bone">{fmt(startMs)}</span>
            </span>
            <span className="font-mono text-prism">
              {clipSpanSec.toFixed(1)}s game · {outputDurationSec.toFixed(1)}s video
            </span>
            <span className="text-ink-2">
              Out: <span className="font-mono text-bone">{fmt(endMs)}</span>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="block space-y-0.5">
              <span className="text-[10px] text-ink-3">Clip Start</span>
              <input
                type="range"
                aria-label="Clip start time"
                disabled={recording}
                min={minMs}
                max={Math.max(minMs + 1_500, durationMs - 1_500)}
                step={250}
                value={startMs}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  const clamped = clampClipRange(next, Math.max(endMs, next + 2_000), minMs, durationMs);
                  setStartMs(clamped.startMs);
                  setEndMs(clamped.endMs);
                }}
                className="w-full accent-prism"
              />
            </label>
            <label className="block space-y-0.5">
              <span className="text-[10px] text-ink-3">Clip End (max 60s)</span>
              <input
                type="range"
                aria-label="Clip end time"
                disabled={recording}
                min={Math.min(durationMs, startMs + 1_500)}
                max={Math.min(durationMs, startMs + MAX_TACTICAL_CLIP_MS)}
                step={250}
                value={endMs}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  const clamped = clampClipRange(startMs, next, minMs, durationMs);
                  setStartMs(clamped.startMs);
                  setEndMs(clamped.endMs);
                }}
                className="w-full accent-prism"
              />
            </label>
          </div>
        </div>

        {/* Title + Speed + FPS */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="space-y-1 sm:col-span-2">
            <span className="text-[11px] text-ink-2">Clip Caption (optional, burned into HUD bar)</span>
            <input
              type="text"
              disabled={recording}
              maxLength={48}
              value={clipTitle}
              onChange={(e) => setClipTitle(e.target.value)}
              placeholder="e.g. P2 Break — Double Pinch"
              className="w-full h-[36px] rounded-[6px] border border-white/12 bg-[#08090a] px-2.5 text-sm sm:text-xs text-bone placeholder:text-ink-3 focus:outline-none focus:border-prism/60"
            />
          </label>

          <div className="space-y-1">
            <span className="text-[11px] text-ink-2">Playback Speed</span>
            <div className="flex items-center gap-1">
              {CLIP_SPEEDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={recording}
                  onClick={() => setSpeed(s)}
                  className={`flex-1 h-[32px] rounded-[5px] border font-mono text-[11px] ${
                    speed === s
                      ? "border-prism/60 bg-prism/15 text-prism-hi"
                      : "border-white/10 bg-[#08090a] text-ink-2 hover:text-bone"
                  }`}
                >
                  {s}x
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <span className="text-[11px] text-ink-2">Frame Rate</span>
            <div className="flex items-center gap-1">
              {([30, 60] as const).map((rate) => (
                <button
                  key={rate}
                  type="button"
                  disabled={recording}
                  onClick={() => setFps(rate)}
                  className={`flex-1 h-[32px] rounded-[5px] border font-mono text-[11px] ${
                    fps === rate
                      ? "border-prism/60 bg-prism/15 text-prism-hi"
                      : "border-white/10 bg-[#08090a] text-ink-2 hover:text-bone"
                  }`}
                >
                  {rate} fps
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-300">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              disabled={recording}
              checked={includeHudBar}
              onChange={(e) => setIncludeHudBar(e.target.checked)}
              className="accent-prism"
            />
            Burn-in HUD header
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              disabled={recording}
              checked={includeWatermark}
              onChange={(e) => setIncludeWatermark(e.target.checked)}
              className="accent-prism"
            />
            PRISM watermark
          </label>
        </div>

        {/* Recording Progress / Error / Success */}
        {recording && (
          <div className="space-y-1.5 rounded-[6px] border border-prism/35 bg-prism/10 p-3">
            <div className="flex items-center justify-between text-[11px] text-prism-hi">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Recording live canvas frames… keep this tab active
              </span>
              <span className="font-mono tabular-nums">{progressPct}%</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-black/50 overflow-hidden">
              <div
                className="h-full bg-prism transition-[width] duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-[6px] border border-rose-500/35 bg-rose-500/10 p-2.5 text-rose-200 text-[11px]">
            {errorMsg}
          </div>
        )}

        {lastResult && !recording && (
          <div className="flex items-center justify-between gap-2 rounded-[6px] border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-emerald-200 text-[11px]">
            <span className="truncate">
              Saved <span className="font-mono">{lastResult.filename}</span> (
              {(lastResult.sizeBytes / (1024 * 1024)).toFixed(2)} MB)
            </span>
            <button
              type="button"
              onClick={() => triggerBlobDownload(lastResult.blob, lastResult.filename)}
              className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-100 font-medium"
            >
              <Download className="w-3 h-3" />
              Save again
            </button>
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 pt-1 border-t border-white/[0.08]">
          {recording ? (
            <button
              type="button"
              onClick={handleCancelRecord}
              className="h-[38px] px-4 rounded-[6px] border border-rose-500/40 bg-rose-500/15 text-rose-200 font-medium hover:bg-rose-500/25"
            >
              Cancel Recording
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="h-[38px] px-3.5 rounded-[6px] border border-white/12 bg-raised text-ink-2 hover:text-bone font-medium"
              >
                Close
              </button>
              <button
                type="button"
                data-testid="start-clip-export-btn"
                disabled={!supported || !sourceCanvas}
                onClick={() => void handleRecord()}
                className="h-[38px] px-4 rounded-[6px] bg-prism text-canvas font-semibold inline-flex items-center gap-1.5 hover:brightness-110 disabled:opacity-40"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Record &amp; Download Clip
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
