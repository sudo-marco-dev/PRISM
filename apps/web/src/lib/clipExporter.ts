import { formatClockMs } from "./telemetry";

export interface ClipMimeSelection {
  mimeType: string;
  ext: "mp4" | "webm";
}

export type ClipAspectRatio = "1:1" | "16:9" | "9:16";
export type ClipCameraMode = "auto_action" | "player" | "team" | "current" | "full_map";
export type ClipLabelMode = "compact" | "focus_only" | "off" | "full";
export type ClipZoomPreset = "wide" | "balanced" | "tight";

export interface ClipFramingConfig {
  cameraMode: ClipCameraMode;
  focusPlayerId: string | null;
  focusTeamSide: "us" | "opponent";
  zoomPreset: ClipZoomPreset;
  labelMode: ClipLabelMode;
  aspectRatio: ClipAspectRatio;
}

const PREFERRED_MIME_TYPES: Array<ClipMimeSelection> = [
  { mimeType: "video/mp4;codecs=avc1.42E01E", ext: "mp4" },
  { mimeType: "video/mp4;codecs=avc1", ext: "mp4" },
  { mimeType: "video/mp4", ext: "mp4" },
  { mimeType: "video/webm;codecs=vp9", ext: "webm" },
  { mimeType: "video/webm;codecs=vp8", ext: "webm" },
  { mimeType: "video/webm", ext: "webm" },
];

export const MAX_TACTICAL_CLIP_MS = 60_000;
export const MIN_TACTICAL_CLIP_MS = 1_500;

export function pickSupportedClipMimeType(
  isTypeSupported?: (mime: string) => boolean,
): ClipMimeSelection | null {
  const checker =
    isTypeSupported ??
    (typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function"
      ? (m: string) => MediaRecorder.isTypeSupported(m)
      : null);
  if (!checker) return null;
  for (const cand of PREFERRED_MIME_TYPES) {
    try {
      if (checker(cand.mimeType)) return cand;
    } catch {
      // Ignore browser-specific MIME check errors
    }
  }
  return null;
}

export function isVideoClipExportSupported(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  if (typeof MediaRecorder === "undefined") return false;
  if (typeof HTMLCanvasElement === "undefined" || typeof HTMLCanvasElement.prototype.captureStream !== "function") {
    return false;
  }
  return pickSupportedClipMimeType() !== null;
}

export function clampClipRange(
  startMs: number,
  endMs: number,
  minMs: number,
  maxMs: number,
  maxClipMs = MAX_TACTICAL_CLIP_MS,
): { startMs: number; endMs: number } {
  const lo = Math.max(0, Math.round(minMs));
  const hi = Math.max(lo + MIN_TACTICAL_CLIP_MS, Math.round(maxMs));
  const s = Math.max(lo, Math.min(hi - MIN_TACTICAL_CLIP_MS, Math.round(startMs)));
  let e = Math.max(s + MIN_TACTICAL_CLIP_MS, Math.min(hi, Math.round(endMs)));
  if (e - s > maxClipMs) {
    e = Math.min(hi, s + maxClipMs);
  }
  return { startMs: s, endMs: e };
}

export function resolveClipDimensions(aspectRatio: ClipAspectRatio): { width: number; height: number } {
  switch (aspectRatio) {
    case "1:1":
      return { width: 960, height: 960 };
    case "9:16":
      return { width: 720, height: 1280 };
    case "16:9":
    default:
      return { width: 1280, height: 720 };
  }
}

/**
 * Computes an aspect-preserving center-crop ("cover") source rectangle so circles
 * and maps are never stretched when exporting to 1:1 Square, 16:9 Wide, or 9:16 Vertical.
 */
export function computeCoverCropRect(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): { sx: number; sy: number; sw: number; sh: number } {
  const safeSrcW = Math.max(1, srcW);
  const safeSrcH = Math.max(1, srcH);
  const srcAspect = safeSrcW / safeSrcH;
  const dstAspect = Math.max(0.1, dstW / Math.max(1, dstH));

  if (srcAspect > dstAspect) {
    // Source is wider than destination -> crop left/right equally
    const sw = safeSrcH * dstAspect;
    return {
      sx: (safeSrcW - sw) / 2,
      sy: 0,
      sw,
      sh: safeSrcH,
    };
  }
  // Source is taller than destination -> crop top/bottom equally
  const sh = safeSrcW / dstAspect;
  return {
    sx: 0,
    sy: (safeSrcH - sh) / 2,
    sw: safeSrcW,
    sh,
  };
}

function slugPart(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
}

function clockSlug(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}m${String(s).padStart(2, "0")}s`;
}

export function buildClipFilename(opts: {
  mapName: string;
  modeLabel: string;
  label?: string | null;
  startMs: number;
  endMs: number;
  ext: "mp4" | "webm";
}): string {
  const parts = [
    "prism",
    slugPart(opts.mapName || "map"),
    slugPart(opts.modeLabel || "match"),
    opts.label ? slugPart(opts.label) : "",
    `${clockSlug(opts.startMs)}-${clockSlug(opts.endMs)}`,
  ].filter(Boolean);
  return `${parts.join("-")}.${opts.ext}`;
}

export interface TacticalClipExportOptions {
  sourceCanvas: HTMLCanvasElement;
  /** Called synchronously before each frame is composited. dtMs === 0 on frame 0 (initial snap). */
  renderAtTime: (tMs: number, dtMs: number) => void;
  startMs: number;
  endMs: number;
  speed?: number;
  fps?: 30 | 60;
  aspectRatio?: ClipAspectRatio;
  includeHudBar?: boolean;
  includeWatermark?: boolean;
  hudMeta: {
    mapName: string;
    modeLabel: string;
    scoreText?: string;
    clipTitle?: string;
    focusBadge?: string;
    usTeamName?: string;
    oppTeamName?: string;
    liveStartMs?: number;
  };
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}

export interface TacticalClipExportResult {
  blob: Blob;
  filename: string;
  mimeType: string;
  ext: "mp4" | "webm";
  durationSec: number;
  sizeBytes: number;
}

function drawBurnedOverlays(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  frameMs: number,
  opts: TacticalClipExportOptions,
) {
  if (opts.includeHudBar) {
    const barH = Math.max(38, Math.round(Math.min(w, h) * 0.056));
    ctx.save();
    ctx.fillStyle = "rgba(8, 9, 10, 0.88)";
    ctx.fillRect(0, 0, w, barH);
    ctx.fillStyle = "rgba(212, 255, 59, 0.35)";
    ctx.fillRect(0, barH - 1.5, w, 1.5);

    ctx.fillStyle = "#d4ff3b";
    ctx.beginPath();
    ctx.arc(16, barH / 2, 4, 0, Math.PI * 2);
    ctx.fill();

    const fontPx = Math.max(12, Math.round(barH * 0.35));
    ctx.font = `700 ${fontPx}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillStyle = "#f4f5f7";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    const leftText = [
      opts.hudMeta.mapName,
      opts.hudMeta.modeLabel,
      opts.hudMeta.clipTitle || opts.hudMeta.focusBadge,
    ]
      .filter(Boolean)
      .join(" · ");
    ctx.fillText(leftText, 28, barH / 2, w * 0.62);

    ctx.textAlign = "right";
    ctx.font = `600 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const relMs =
      opts.hudMeta.liveStartMs && opts.hudMeta.liveStartMs > 3500
        ? Math.max(0, frameMs - opts.hudMeta.liveStartMs)
        : frameMs;
    const rightParts = [opts.hudMeta.scoreText || "", formatClockMs(relMs)].filter(Boolean);
    ctx.fillStyle = "#d4ff3b";
    ctx.fillText(rightParts.join("  |  "), w - 16, barH / 2);
    ctx.restore();
  }

  if (opts.includeWatermark) {
    ctx.save();
    const padX = 14;
    const padY = 12;
    const label = opts.hudMeta.focusBadge
      ? `PRISM · ${opts.hudMeta.focusBadge}`
      : "PRISM · TACTICAL REPLAY";
    ctx.font = "700 11px ui-monospace, SFMono-Regular, Menlo, monospace";
    const tw = ctx.measureText(label).width;
    const bw = Math.min(w - 28, tw + 18);
    const bh = 22;
    const bx = w - bw - padX;
    const by = h - bh - padY;
    ctx.fillStyle = "rgba(8, 9, 10, 0.76)";
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = "rgba(212, 255, 59, 0.35)";
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, bw, bh);
    ctx.fillStyle = "rgba(244, 245, 247, 0.9)";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, bx + bw / 2, by + bh / 2 + 0.5, bw - 10);
    ctx.restore();
  }
}

export async function exportTacticalVideoClip(
  opts: TacticalClipExportOptions,
): Promise<TacticalClipExportResult> {
  const selected = pickSupportedClipMimeType();
  if (!selected) {
    throw new Error("This browser does not support video clip recording (MediaRecorder).");
  }
  const { sourceCanvas, renderAtTime, startMs, endMs, onProgress, signal } = opts;
  if (!sourceCanvas || sourceCanvas.width <= 0 || sourceCanvas.height <= 0) {
    throw new Error("Replay canvas is hidden or not sized yet. Switch to the 2D Replay view first.");
  }

  const speed = Math.max(0.25, Math.min(4, opts.speed ?? 1));
  const fps = opts.fps ?? 30;
  const spanMs = Math.max(MIN_TACTICAL_CLIP_MS, endMs - startMs);
  const { width: outW, height: outH } = resolveClipDimensions(opts.aspectRatio ?? "1:1");

  const composite = document.createElement("canvas");
  composite.width = outW;
  composite.height = outH;
  const ctx = composite.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize video composition canvas.");
  }

  const stream = composite.captureStream(fps);
  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(stream, {
    mimeType: selected.mimeType,
    videoBitsPerSecond: 5_000_000,
  });

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stopPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: selected.mimeType }));
    };
    recorder.onerror = (ev) => {
      const errObj = (ev as Event & { error?: Error }).error;
      reject(errObj ?? new Error("MediaRecorder failed while recording clip."));
    };
  });

  const paintFrame = (frameMs: number, dtMs: number) => {
    renderAtTime(frameMs, dtMs);
    const crop = computeCoverCropRect(sourceCanvas.width, sourceCanvas.height, outW, outH);
    ctx.fillStyle = "#08090a";
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(sourceCanvas, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, outW, outH);
    drawBurnedOverlays(ctx, outW, outH, frameMs, opts);
  };

  paintFrame(startMs, 0);
  onProgress?.(0);
  recorder.start(250);

  let rafId = 0;
  let aborted = false;

  const cleanupTracks = () => {
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // Ignore
      }
    }
  };

  try {
    await new Promise<void>((resolve, reject) => {
      let currentMs = startMs;
      let lastWall = performance.now();

      const onAbort = () => {
        aborted = true;
        if (rafId) cancelAnimationFrame(rafId);
        reject(new DOMException("Clip export cancelled", "AbortError"));
      };
      if (signal?.aborted) {
        onAbort();
        return;
      }
      signal?.addEventListener("abort", onAbort, { once: true });

      const step = (now: number) => {
        if (aborted) return;
        const dt = Math.min(100, Math.max(0, now - lastWall));
        lastWall = now;
        currentMs = Math.min(endMs, currentMs + dt * speed);
        paintFrame(currentMs, dt);
        const pct = Math.min(100, Math.round(((currentMs - startMs) / spanMs) * 100));
        onProgress?.(pct);

        if (currentMs >= endMs) {
          signal?.removeEventListener("abort", onAbort);
          resolve();
          return;
        }
        rafId = requestAnimationFrame(step);
      };

      rafId = requestAnimationFrame(step);
    });
  } catch (err) {
    if (recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        // Ignore
      }
    }
    cleanupTracks();
    throw err;
  }

  if (recorder.state !== "inactive") {
    recorder.stop();
  }
  const blob = await stopPromise;
  cleanupTracks();
  onProgress?.(100);

  const filename = buildClipFilename({
    mapName: opts.hudMeta.mapName,
    modeLabel: opts.hudMeta.modeLabel,
    label: opts.hudMeta.clipTitle || opts.hudMeta.focusBadge,
    startMs,
    endMs,
    ext: selected.ext,
  });

  return {
    blob,
    filename,
    mimeType: selected.mimeType,
    ext: selected.ext,
    durationSec: Math.round((spanMs / speed / 1000) * 10) / 10,
    sizeBytes: blob.size,
  };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5_000);
}
