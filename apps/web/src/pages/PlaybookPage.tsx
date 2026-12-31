import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyAffine, inverseAffine, type AffineMatrix } from "@codm/analytics";
import { listTacticalMaps } from "@codm/maps";
import {
  BookmarkPlus,
  Eraser,
  Map as MapIcon,
  MapPin,
  Minus,
  MoveUpRight,
  Pause,
  Pencil,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import {
  InlineErrorBanner,
  isAbortError,
  SkeletonBlock,
  UpdatingBadge,
  useGlobalLoadingIndicator,
} from "../components/LoadingUI";
import {
  createCallout,
  deleteCallout,
  deleteStrat,
  fetchCallouts,
  fetchMaps,
  fetchStrats,
  saveStrat,
  updateCallout,
  updateStrat,
  type AnnotationGeometry,
  type CalloutRecord,
  type CatalogMapEntry,
  type StratRecord,
} from "../lib/api";
import { loadMapImageWithFallback, resolvePreferredMapLayer } from "../lib/mapAssets";
import { isCoarsePointer } from "../lib/pwa";
import { PrismSelect } from "../components/PrismSelect";
import { usePrismDialog } from "../components/PrismDialog";
import { ModalDetent } from "../components/MotionPrimitives";

const COLORS = ["#d4ff3b", "#ef4444", "#eab308", "#38bdf8"] as const;

type PlaybookMode = "hardpoint" | "snd" | "control" | "general";

interface StratDraftBaseline {
  title: string;
  mode: PlaybookMode;
  side: string;
  tagsText: string;
  notes: string;
  strokesJson: string;
}

function distToSegmentSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return (px - ax) ** 2 + (py - ay) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return (px - projX) ** 2 + (py - projY) ** 2;
}

export const PlaybookPage: React.FC = () => {
  const { confirm } = usePrismDialog();
  const staticMaps = useMemo(() => listTacticalMaps(), []);
  const [maps, setMaps] = useState<CatalogMapEntry[]>([]);
  const [selectedMapId, setSelectedMapId] = useState<string>(
    String(staticMaps[0]?.mapId ?? "268500997"),
  );
  const [modeFilter, setModeFilter] = useState<PlaybookMode>("snd");

  const [strats, setStrats] = useState<StratRecord[]>([]);
  const [callouts, setCallouts] = useState<CalloutRecord[]>([]);
  const [activeStratId, setActiveStratId] = useState<string | undefined>(undefined);

  const [title, setTitle] = useState("New Tactical Play");
  const [side, setSide] = useState("ATK");
  const [tagsText, setTagsText] = useState("default, execute");
  const [notes, setNotes] = useState("");
  const [strokes, setStrokes] = useState<AnnotationGeometry[]>([]);
  const [undoStack, setUndoStack] = useState<AnnotationGeometry[][]>([]);
  const [redoStack, setRedoStack] = useState<AnnotationGeometry[][]>([]);
  const [baselineDraft, setBaselineDraft] = useState<StratDraftBaseline>({
    title: "New Tactical Play",
    mode: "snd",
    side: "ATK",
    tagsText: "default, execute",
    notes: "",
    strokesJson: "[]",
  });

  const [tool, setTool] = useState<"arrow" | "stroke" | "eraser" | "callout">("arrow");
  const [drawColor, setDrawColor] = useState<string>(COLORS[0]);
  const [activeKeyframeSec, setActiveKeyframeSec] = useState<number>(0);
  const [animPlaying, setAnimPlaying] = useState(false);
  const [animSec, setAnimSec] = useState<number>(0);
  const animDurationSec = 30;

  useEffect(() => {
    if (!animPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();
    const step = (now: number) => {
      const dtSec = Math.min(0.1, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      setAnimSec((prev) => {
        const next = prev + dtSec;
        return next >= animDurationSec ? 0 : next;
      });
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [animPlaying]);
  const [calloutInput, setCalloutInput] = useState("");
  const [banner, setBanner] = useState<string | null>(null);
  const [loadingMaps, setLoadingMaps] = useState(true);
  const [loadingMapData, setLoadingMapData] = useState(true);
  const [hasLoadedMapData, setHasLoadedMapData] = useState(false);
  const [savingStrat, setSavingStrat] = useState(false);
  const [editingStrat, setEditingStrat] = useState<StratRecord | null>(null);
  const [stratEditDraft, setStratEditDraft] = useState({
    title: "",
    mode: "snd" as PlaybookMode,
    side: "",
    notes: "",
  });
  const [editingCallout, setEditingCallout] = useState<CalloutRecord | null>(null);
  const [calloutEditDraft, setCalloutEditDraft] = useState({ name: "", color: "#d4ff3b" });
  const [savingEdit, setSavingEdit] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const mapDataAbortRef = useRef<AbortController | null>(null);

  const strokesJson = useMemo(() => JSON.stringify(strokes), [strokes]);
  const isDirty = useMemo(
    () =>
      title !== baselineDraft.title ||
      modeFilter !== baselineDraft.mode ||
      side !== baselineDraft.side ||
      tagsText !== baselineDraft.tagsText ||
      notes !== baselineDraft.notes ||
      strokesJson !== baselineDraft.strokesJson,
    [title, modeFilter, side, tagsText, notes, strokesJson, baselineDraft],
  );

  useGlobalLoadingIndicator("playbook-fetch", loadingMaps || loadingMapData);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [bgImg, setBgImg] = useState<HTMLImageElement | null>(null);
  const [bgDims, setBgDims] = useState<{ w: number; h: number }>({ w: 2000, h: 2000 });
  const [camera, setCamera] = useState<{ zoom: number; panX: number; panY: number }>({
    zoom: 1,
    panX: 0,
    panY: 0,
  });
  const [draftPts, setDraftPts] = useState<Array<{ x: number; y: number }>>([]);
  const drawingRef = useRef<"none" | "draw" | "erase" | "pan">("none");
  const eraserSnapshotTakenRef = useRef(false);
  const panStartRef = useRef<{ x: number; y: number; basePanX: number; basePanY: number }>({
    x: 0,
    y: 0,
    basePanX: 0,
    basePanY: 0,
  });
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    baseZoom: number;
    basePanX: number;
    basePanY: number;
    baseDist: number;
    baseMidX: number;
    baseMidY: number;
  } | null>(null);
  const coarsePointer = isCoarsePointer();

  const strokesRef = useRef(strokes);
  strokesRef.current = strokes;

  const commitStrokes = useCallback((updater: (prev: AnnotationGeometry[]) => AnnotationGeometry[]) => {
    const prev = strokesRef.current;
    const next = updater(prev);
    if (next === prev) return;
    setUndoStack((u) => [...u.slice(-39), prev]);
    setRedoStack([]);
    strokesRef.current = next;
    setStrokes(next);
  }, []);

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    const curr = strokesRef.current;
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [...r, curr]);
    setStrokes(previous);
  }, [undoStack]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    const curr = strokesRef.current;
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, curr]);
    setStrokes(next);
  }, [redoStack]);

  const loadMapsAndPlaybook = useCallback(async (signal?: AbortSignal) => {
    setLoadingMaps(true);
    try {
      const mRes = await fetchMaps({ signal }).catch((err) => {
        if (isAbortError(err)) throw err;
        return {
          maps: staticMaps.map((m) => ({
            ...m,
            svgUrl: `/api/maps/${m.mapId}/svg`,
            userImageUrl: null,
            calibration: null,
          })),
          calibrations: [],
        };
      });
      if (!signal?.aborted) setMaps(mRes.maps);
    } catch (err) {
      if (isAbortError(err)) return;
    } finally {
      if (!signal?.aborted) setLoadingMaps(false);
    }
  }, [staticMaps]);

  useEffect(() => {
    const controller = new AbortController();
    loadMapsAndPlaybook(controller.signal);
    return () => controller.abort();
  }, [loadMapsAndPlaybook]);

  const loadMapData = useCallback(async () => {
    mapDataAbortRef.current?.abort();
    const controller = new AbortController();
    mapDataAbortRef.current = controller;

    setLoadingMapData(true);
    setLoadError(null);
    try {
      const [sRes, cRes] = await Promise.all([
        fetchStrats({ mapId: selectedMapId, signal: controller.signal }),
        fetchCallouts(selectedMapId, { signal: controller.signal }),
      ]);
      if (controller.signal.aborted) return;
      setStrats(sRes.strats);
      setCallouts(cRes.callouts);
      setHasLoadedMapData(true);
    } catch (err) {
      if (isAbortError(err)) return;
      setLoadError(err instanceof Error ? err.message : "Failed to load strats & callouts");
      setHasLoadedMapData(true);
    } finally {
      if (mapDataAbortRef.current === controller) {
        setLoadingMapData(false);
      }
    }
  }, [selectedMapId]);

  useEffect(() => {
    loadMapData();
    return () => mapDataAbortRef.current?.abort();
  }, [loadMapData]);

  const mapSelectOptions = useMemo(() => {
    const byId = new Map<number, { mapId: number; displayName: string }>();
    for (const m of staticMaps) {
      byId.set(m.mapId, { mapId: m.mapId, displayName: m.displayName });
    }
    for (const m of maps) {
      byId.set(m.mapId, { mapId: m.mapId, displayName: m.displayName });
    }
    return [...byId.values()];
  }, [staticMaps, maps]);

  const activeMap = useMemo(() => {
    const idNum = Number(selectedMapId);
    return maps.find((m) => m.mapId === idNum) ?? staticMaps.find((m) => m.mapId === idNum);
  }, [maps, staticMaps, selectedMapId]);

  const resolvedMapLayer = useMemo(
    () => resolvePreferredMapLayer(activeMap as CatalogMapEntry | undefined),
    [activeMap],
  );
  const matrix: AffineMatrix = resolvedMapLayer.matrix;

  useEffect(() => {
    let cancelled = false;
    let blobUrl: string | null = null;
    let blobRevoked = false;
    const revokeBlob = () => {
      if (blobUrl && !blobRevoked) {
        blobRevoked = true;
        URL.revokeObjectURL(blobUrl);
      }
    };

    if (resolvedMapLayer.imageUrl) {
      loadMapImageWithFallback(resolvedMapLayer.imageUrl, {
        isCancelled: () => cancelled,
        onLoad: (img) => {
          setBgImg(img);
          setBgDims({ w: img.naturalWidth || 2000, h: img.naturalHeight || 2000 });
        },
        onError: () => {
          setBgImg(null);
          setBgDims({ w: 2000, h: 2000 });
        },
      });
      return () => {
        cancelled = true;
      };
    }

    const svg = activeMap?.svg;
    if (!svg || typeof URL.createObjectURL !== "function") {
      setBgImg(null);
      return;
    }
    const blob = new Blob([svg], { type: "image/svg+xml" });
    blobUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      revokeBlob();
      if (cancelled) return;
      setBgImg(img);
      setBgDims({ w: activeMap?.width || img.naturalWidth || 1000, h: activeMap?.height || img.naturalHeight || 1000 });
    };
    img.onerror = () => {
      revokeBlob();
      if (!cancelled) setBgImg(null);
    };
    img.src = blobUrl;
    return () => {
      cancelled = true;
      revokeBlob();
    };
  }, [activeMap, selectedMapId, resolvedMapLayer.imageUrl]);

  const getTransform = useCallback(
    (cw: number, ch: number) => {
      const baseScale = Math.min(cw / Math.max(1, bgDims.w), ch / Math.max(1, bgDims.h));
      const scale = baseScale * camera.zoom;
      return {
        scale,
        ox: (cw - bgDims.w * baseScale) / 2 + camera.panX,
        oy: (ch - bgDims.h * baseScale) / 2 + camera.panY,
      };
    },
    [bgDims, camera],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const cw = canvas.width;
    const ch = canvas.height;
    const { scale, ox, oy } = getTransform(cw, ch);

    const toCanvas = (wx: number, wz: number) => {
      const p = applyAffine(matrix, wx, wz);
      return { cx: p.x * scale + ox, cy: p.y * scale + oy };
    };

    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = "#08090a";
    ctx.fillRect(0, 0, cw, ch);

    if (bgImg && bgImg.complete && bgImg.naturalWidth > 0) {
      ctx.save();
      ctx.globalAlpha = 0.92;
      ctx.drawImage(bgImg, ox, oy, bgDims.w * scale, bgDims.h * scale);
      ctx.restore();
    }

    // Callout pins (user custom + built-in static callouts)
    for (const co of activeMap?.callouts ?? []) {
      const p = toCanvas(co.x, co.z);
      ctx.fillStyle = "rgba(11, 13, 17, 0.82)";
      ctx.font = "600 10px ui-sans-serif, system-ui, sans-serif";
      const tw = ctx.measureText(co.label).width + 8;
      ctx.fillRect(p.cx - tw / 2, p.cy - 8, tw, 14);
      ctx.fillStyle = "#94a3b8";
      ctx.textAlign = "center";
      ctx.fillText(co.label, p.cx, p.cy + 2);
    }

    for (const co of callouts) {
      const p = toCanvas(co.x, co.z);
      ctx.fillStyle = co.color ?? "#d4ff3b";
      ctx.beginPath();
      ctx.arc(p.cx, p.cy, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = "700 11px ui-sans-serif, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "#08090a";
      const w = ctx.measureText(co.name).width + 10;
      ctx.fillRect(p.cx - w / 2, p.cy - 22, w, 15);
      ctx.fillStyle = co.color ?? "#d4ff3b";
      ctx.fillText(co.name, p.cx, p.cy - 11);
    }

    // Saved/Active strokes (all AnnotationGeometry variants)
    for (const g of strokes) {
      const strokeColor = ("color" in g && g.color ? g.color : null) ?? "#d4ff3b";
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2.5;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if ((g.type === "arrow" || g.type === "line") && g.from && g.to) {
        const f = toCanvas(g.from.x, g.from.z);
        const t = toCanvas(g.to.x, g.to.z);
        ctx.beginPath();
        ctx.moveTo(f.cx, f.cy);
        ctx.lineTo(t.cx, t.cy);
        ctx.stroke();
        if (g.type === "arrow") {
          const ang = Math.atan2(t.cy - f.cy, t.cx - f.cx);
          ctx.beginPath();
          ctx.moveTo(t.cx, t.cy);
          ctx.lineTo(t.cx - 10 * Math.cos(ang - Math.PI / 6), t.cy - 10 * Math.sin(ang - Math.PI / 6));
          ctx.moveTo(t.cx, t.cy);
          ctx.lineTo(t.cx - 10 * Math.cos(ang + Math.PI / 6), t.cy - 10 * Math.sin(ang + Math.PI / 6));
          ctx.stroke();
        }
      } else if ((g.type === "stroke" || g.type === "polyline" || g.type === "polygon") && g.points && g.points.length > 0) {
        ctx.beginPath();
        g.points.forEach((pt, idx) => {
          const c = toCanvas(pt.x, pt.z);
          if (idx === 0) ctx.moveTo(c.cx, c.cy);
          else ctx.lineTo(c.cx, c.cy);
        });
        if (g.type === "polygon" && g.points.length >= 3) {
          ctx.closePath();
          ctx.save();
          ctx.globalAlpha = 0.16;
          ctx.fillStyle = strokeColor;
          ctx.fill();
          ctx.restore();
        }
        ctx.stroke();
      } else if (g.type === "circle" && g.center) {
        const c = toCanvas(g.center.x, g.center.z);
        const edge = toCanvas(g.center.x + g.radiusM, g.center.z);
        const rPx = Math.max(4, Math.hypot(edge.cx - c.cx, edge.cy - c.cy));
        ctx.beginPath();
        ctx.arc(c.cx, c.cy, rPx, 0, Math.PI * 2);
        ctx.save();
        ctx.globalAlpha = 0.14;
        ctx.fillStyle = strokeColor;
        ctx.fill();
        ctx.restore();
        ctx.stroke();
      } else if (g.type === "pin" && g.point) {
        const p = toCanvas(g.point.x, g.point.z);
        ctx.save();
        ctx.beginPath();
        ctx.arc(p.cx, p.cy, 7, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(8, 9, 10, 0.85)";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = strokeColor;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(p.cx, p.cy, 3, 0, Math.PI * 2);
        ctx.fillStyle = strokeColor;
        ctx.fill();
        ctx.restore();
      }
    }

    // Tier 3.1A: Animated Playbook Keyframe Tokens (glide along arrows & strokes on beat)
    if (animPlaying || animSec > 0) {
      let tokenNum = 1;
      for (const g of strokes) {
        const strokeColor = ("color" in g && g.color ? g.color : null) ?? "#d4ff3b";
        const startS = typeof g.startSec === "number" ? g.startSec : 0;
        const endS = typeof g.endSec === "number" && g.endSec > startS ? g.endSec : Math.min(animDurationSec, startS + 8);
        if (animSec < startS) {
          tokenNum++;
          continue;
        }
        const progress = Math.max(0, Math.min(1, (animSec - startS) / Math.max(0.5, endS - startS)));
        let gx: number | null = null;
        let gy: number | null = null;
        if ((g.type === "arrow" || g.type === "line") && g.from && g.to) {
          const f = toCanvas(g.from.x, g.from.z);
          const t = toCanvas(g.to.x, g.to.z);
          gx = f.cx + (t.cx - f.cx) * progress;
          gy = f.cy + (t.cy - f.cy) * progress;
        } else if ((g.type === "stroke" || g.type === "polyline") && g.points && g.points.length >= 2) {
          const pts = g.points.map((pt) => toCanvas(pt.x, pt.z));
          const idxF = progress * (pts.length - 1);
          const i0 = Math.floor(idxF);
          const i1 = Math.min(pts.length - 1, i0 + 1);
          const frac = idxF - i0;
          gx = pts[i0].cx + (pts[i1].cx - pts[i0].cx) * frac;
          gy = pts[i0].cy + (pts[i1].cy - pts[i0].cy) * frac;
        }
        if (gx !== null && gy !== null) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(gx, gy, 10, 0, Math.PI * 2);
          ctx.fillStyle = strokeColor;
          ctx.fill();
          ctx.strokeStyle = "#08090a";
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.font = "800 9.5px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = "#08090a";
          ctx.fillText(String(tokenNum), gx, gy + 0.5);
          ctx.restore();
        }
        tokenNum++;
      }
    }

    if (draftPts.length > 0) {
      ctx.strokeStyle = drawColor;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      if (tool === "arrow" && draftPts.length >= 2) {
        ctx.moveTo(draftPts[0].x, draftPts[0].y);
        ctx.lineTo(draftPts[draftPts.length - 1].x, draftPts[draftPts.length - 1].y);
      } else {
        draftPts.forEach((p, idx) => {
          if (idx === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
      }
      ctx.stroke();
    }
  }, [bgImg, bgDims, matrix, activeMap, callouts, strokes, draftPts, drawColor, tool, getTransform, animPlaying, animSec]);

  const canvasToWorld = (cx: number, cy: number) => {
    const canvas = canvasRef.current!;
    const { scale, ox, oy } = getTransform(canvas.width || 720, canvas.height || 560);
    return inverseAffine(matrix, (cx - ox) / scale, (cy - oy) / scale);
  };

  const getPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) * c.width) / (r.width || 1),
      y: ((e.clientY - r.top) * c.height) / (r.height || 1),
    };
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const px = ((e.clientX - rect.left) * canvas.width) / (rect.width || 1);
      const py = ((e.clientY - rect.top) * canvas.height) / (rect.height || 1);
      const factor = e.deltaY < 0 ? 1.14 : 0.88;
      setCamera((prev) => {
        const nextZoom = Math.max(1, Math.min(5, prev.zoom * factor));
        if (Math.abs(nextZoom - prev.zoom) < 0.001) return prev;
        const baseScale = Math.min(canvas.width / Math.max(1, bgDims.w), canvas.height / Math.max(1, bgDims.h));
        const baseOx = (canvas.width - bgDims.w * baseScale) / 2;
        const baseOy = (canvas.height - bgDims.h * baseScale) / 2;
        const mapX = (px - (baseOx + prev.panX)) / (baseScale * prev.zoom);
        const mapY = (py - (baseOy + prev.panY)) / (baseScale * prev.zoom);
        return {
          zoom: nextZoom,
          panX: nextZoom === 1 ? 0 : px - baseOx - mapX * baseScale * nextZoom,
          panY: nextZoom === 1 ? 0 : py - baseOy - mapY * baseScale * nextZoom,
        };
      });
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [bgDims]);

  const eraseStrokeNear = useCallback(
    (cx: number, cy: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const { scale, ox, oy } = getTransform(canvas.width || 720, canvas.height || 560);
      const toC = (wx: number, wz: number) => {
        const p = applyAffine(matrix, wx, wz);
        return { x: p.x * scale + ox, y: p.y * scale + oy };
      };
      const threshold = 18;
      const thresholdSq = threshold * threshold;
      const prev = strokesRef.current;
      const next = prev.filter((g) => {
        if ((g.type === "arrow" || g.type === "line") && g.from && g.to) {
          const f = toC(g.from.x, g.from.z);
          const t = toC(g.to.x, g.to.z);
          return distToSegmentSq(cx, cy, f.x, f.y, t.x, t.y) > thresholdSq;
        }
        if ((g.type === "stroke" || g.type === "polyline" || g.type === "polygon") && g.points && g.points.length > 0) {
          const pts = g.points.map((pt) => toC(pt.x, pt.z));
          if (pts.length === 1) {
            return (pts[0].x - cx) ** 2 + (pts[0].y - cy) ** 2 > thresholdSq;
          }
          for (let i = 0; i < pts.length - 1; i++) {
            if (distToSegmentSq(cx, cy, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y) <= thresholdSq) {
              return false;
            }
          }
          if (g.type === "polygon" && pts.length >= 3) {
            const last = pts[pts.length - 1];
            if (distToSegmentSq(cx, cy, last.x, last.y, pts[0].x, pts[0].y) <= thresholdSq) {
              return false;
            }
          }
          return true;
        }
        if (g.type === "circle" && g.center) {
          const c = toC(g.center.x, g.center.z);
          const edge = toC(g.center.x + g.radiusM, g.center.z);
          const rPx = Math.max(4, Math.hypot(edge.x - c.x, edge.y - c.y));
          const dist = Math.hypot(cx - c.x, cy - c.y);
          return dist > threshold && Math.abs(dist - rPx) > threshold;
        }
        if (g.type === "pin" && g.point) {
          const p = toC(g.point.x, g.point.z);
          return (p.x - cx) ** 2 + (p.y - cy) ** 2 > thresholdSq;
        }
        return true;
      });

      if (next.length === prev.length) return;
      if (!eraserSnapshotTakenRef.current) {
        setUndoStack((u) => [...u.slice(-39), prev]);
        setRedoStack([]);
        eraserSnapshotTakenRef.current = true;
      }
      strokesRef.current = next;
      setStrokes(next);
    },
    [getTransform, matrix],
  );

  const handlePointerDown = async (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointersRef.current.size === 2) {
      const pts = [...activePointersRef.current.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchRef.current = {
        baseZoom: camera.zoom,
        basePanX: camera.panX,
        basePanY: camera.panY,
        baseDist: Math.max(12, dist),
        baseMidX: (pts[0].x + pts[1].x) / 2,
        baseMidY: (pts[0].y + pts[1].y) / 2,
      };
      drawingRef.current = "pan";
      setDraftPts([]);
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }
    const pt = getPt(e);
    if (e.button === 1 || e.button === 2 || e.shiftKey) {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      drawingRef.current = "pan";
      panStartRef.current = { x: e.clientX, y: e.clientY, basePanX: camera.panX, basePanY: camera.panY };
      return;
    }
    if (tool === "callout") {
      const name = calloutInput.trim();
      if (!name) {
        setBanner("Enter a callout name first before tapping the map.");
        return;
      }
      try {
        const w = canvasToWorld(pt.x, pt.y);
        await createCallout({ mapId: selectedMapId, name, x: w.x, z: w.z, color: drawColor });
        setCalloutInput("");
        setBanner(`Pinned callout "${name}".`);
        await loadMapData();
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : "Failed to save callout");
      }
      return;
    }
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (tool === "eraser") {
      drawingRef.current = "erase";
      eraserSnapshotTakenRef.current = false;
      eraseStrokeNear(pt.x, pt.y);
      return;
    }
    drawingRef.current = "draw";
    setDraftPts([pt]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (pinchRef.current && activePointersRef.current.size >= 2) {
      const canvas = canvasRef.current;
      const rect = canvas?.getBoundingClientRect();
      const cw = canvas?.width || 760;
      const ch = canvas?.height || 580;
      const scaleX = canvas && rect && rect.width > 0 ? cw / rect.width : 1;
      const scaleY = canvas && rect && rect.height > 0 ? ch / rect.height : 1;
      const pts = [...activePointersRef.current.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const p = pinchRef.current;
      const nextZoom = Math.min(5, Math.max(1, +(p.baseZoom * (dist / p.baseDist)).toFixed(2)));
      if (nextZoom <= 1) {
        setCamera({ zoom: 1, panX: 0, panY: 0 });
      } else if (rect) {
        const baseScale = Math.min(cw / Math.max(1, bgDims.w), ch / Math.max(1, bgDims.h));
        const baseOx = (cw - bgDims.w * baseScale) / 2;
        const baseOy = (ch - bgDims.h * baseScale) / 2;
        const baseMidCx = (p.baseMidX - rect.left) * scaleX;
        const baseMidCy = (p.baseMidY - rect.top) * scaleY;
        const currMidCx = (midX - rect.left) * scaleX;
        const currMidCy = (midY - rect.top) * scaleY;
        const mapX = (baseMidCx - (baseOx + p.basePanX)) / (baseScale * p.baseZoom);
        const mapY = (baseMidCy - (baseOy + p.basePanY)) / (baseScale * p.baseZoom);
        setCamera({
          zoom: nextZoom,
          panX: currMidCx - baseOx - mapX * baseScale * nextZoom,
          panY: currMidCy - baseOy - mapY * baseScale * nextZoom,
        });
      } else {
        setCamera({
          zoom: nextZoom,
          panX: p.basePanX + (midX - p.baseMidX) * scaleX,
          panY: p.basePanY + (midY - p.baseMidY) * scaleY,
        });
      }
      return;
    }
    if (drawingRef.current === "none") return;
    if (drawingRef.current === "pan") {
      const canvas = canvasRef.current;
      const rect = canvas?.getBoundingClientRect();
      const scaleX = canvas && rect && rect.width > 0 ? canvas.width / rect.width : 1;
      const scaleY = canvas && rect && rect.height > 0 ? canvas.height / rect.height : 1;
      const dx = (e.clientX - panStartRef.current.x) * scaleX;
      const dy = (e.clientY - panStartRef.current.y) * scaleY;
      setCamera((prev) => ({
        ...prev,
        panX: panStartRef.current.basePanX + dx,
        panY: panStartRef.current.basePanY + dy,
      }));
      return;
    }
    const pt = getPt(e);
    if (drawingRef.current === "erase") {
      eraseStrokeNear(pt.x, pt.y);
      return;
    }
    setDraftPts((prev) => (tool === "arrow" ? [prev[0], pt] : [...prev, pt]));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    }
    if (pinchRef.current && activePointersRef.current.size < 2) {
      pinchRef.current = null;
      drawingRef.current = "none";
      eraserSnapshotTakenRef.current = false;
      setDraftPts([]);
      return;
    }
    if (drawingRef.current !== "draw") {
      drawingRef.current = "none";
      eraserSnapshotTakenRef.current = false;
      return;
    }
    drawingRef.current = "none";
    if (draftPts.length >= 2) {
      if (tool === "arrow") {
        const from = canvasToWorld(draftPts[0].x, draftPts[0].y);
        const to = canvasToWorld(draftPts[draftPts.length - 1].x, draftPts[draftPts.length - 1].y);
        commitStrokes((prev) => [
          ...prev,
          {
            type: "arrow",
            from,
            to,
            color: drawColor,
            startSec: activeKeyframeSec,
            endSec: Math.min(animDurationSec, activeKeyframeSec + 8),
          },
        ]);
      } else {
        commitStrokes((prev) => [
          ...prev,
          {
            type: "stroke",
            points: draftPts.map((p) => canvasToWorld(p.x, p.y)),
            color: drawColor,
            startSec: activeKeyframeSec,
            endSec: Math.min(animDurationSec, activeKeyframeSec + 8),
          },
        ]);
      }
    }
    setDraftPts([]);
  };

  const resetStratDraft = useCallback((nextMode?: PlaybookMode) => {
    const resolvedMode = nextMode ?? modeFilter;
    setActiveStratId(undefined);
    setTitle("New Tactical Play");
    setSide("");
    setTagsText("");
    setNotes("");
    setStrokes([]);
    strokesRef.current = [];
    setUndoStack([]);
    setRedoStack([]);
    setDraftPts([]);
    setBaselineDraft({
      title: "New Tactical Play",
      mode: resolvedMode,
      side: "",
      tagsText: "",
      notes: "",
      strokesJson: "[]",
    });
  }, [modeFilter]);

  const handleMapChange = async (nextMapId: string) => {
    if (nextMapId === selectedMapId) return;
    if (isDirty) {
      const ok = await confirm({
        title: "Discard unsaved strat changes?",
        message: "You have unsaved changes on this map. Switch maps and discard them?",
        confirmLabel: "Switch map",
        tone: "danger",
      });
      if (!ok) return;
    }
    resetStratDraft();
    setStrats([]);
    setCallouts([]);
    setHasLoadedMapData(false);
    setLoadError(null);
    setCamera({ zoom: 1, panX: 0, panY: 0 });
    setSelectedMapId(nextMapId);
  };

  const handleNewStrat = async () => {
    if (isDirty) {
      const ok = await confirm({
        title: "Start a new strat?",
        message: "You have unsaved playbook changes. Discard them and start fresh?",
        confirmLabel: "Discard & New",
        tone: "danger",
      });
      if (!ok) return;
    }
    resetStratDraft();
  };

  const handleSaveStrat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSavingStrat(true);
    try {
      const trimmedTitle = title.trim();
      const trimmedSide = side.trim();
      const trimmedNotes = notes.trim();
      const tags = tagsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await saveStrat({
        id: activeStratId,
        mapId: selectedMapId,
        mode: modeFilter,
        title: trimmedTitle,
        side: trimmedSide || null,
        tags,
        strokes,
        notes: trimmedNotes || null,
      });
      setActiveStratId(res.strat.id);
      setTitle(trimmedTitle);
      setSide(trimmedSide);
      setNotes(trimmedNotes);
      setBaselineDraft({
        title: trimmedTitle,
        mode: modeFilter,
        side: trimmedSide,
        tagsText,
        notes: trimmedNotes,
        strokesJson: JSON.stringify(strokes),
      });
      setBanner(`Saved strat "${res.strat.title}".`);
      await loadMapData();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to save playbook strat");
    } finally {
      setSavingStrat(false);
    }
  };

  const loadStrat = async (s: StratRecord) => {
    if (isDirty && s.id !== activeStratId) {
      const ok = await confirm({
        title: "Discard unsaved strat changes?",
        message: `Load "${s.title}" and discard your unsaved edits?`,
        confirmLabel: "Load strat",
        tone: "danger",
      });
      if (!ok) return;
    }
    const loadedMode = ((s.mode as PlaybookMode) || "snd");
    const loadedSide = s.side ?? "";
    const loadedTags = (s.tags ?? []).join(", ");
    const loadedNotes = s.notes ?? "";
    const loadedStrokes = s.strokes ?? [];
    setActiveStratId(s.id);
    setTitle(s.title);
    setModeFilter(loadedMode);
    setSide(loadedSide);
    setTagsText(loadedTags);
    setNotes(loadedNotes);
    setStrokes(loadedStrokes);
    strokesRef.current = loadedStrokes;
    setUndoStack([]);
    setRedoStack([]);
    setDraftPts([]);
    setBaselineDraft({
      title: s.title,
      mode: loadedMode,
      side: loadedSide,
      tagsText: loadedTags,
      notes: loadedNotes,
      strokesJson: JSON.stringify(loadedStrokes),
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#101214] px-4 py-3">
        <div>
          <h1 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <MapIcon className="w-4 h-4 text-prism" />
            Playbook &amp; Callouts
          </h1>
          <p className="text-xs text-slate-400">
            Draw team setups, default breaks, and custom map callouts over crisp architectural blueprints.
          </p>
        </div>

        <div className="w-full sm:w-auto flex flex-col sm:flex-row sm:items-center gap-2">
          {loadingMapData && hasLoadedMapData && <UpdatingBadge label="Loading map data..." />}
          <div className="grid grid-cols-[1fr_auto] sm:flex sm:items-center gap-2">
            <PrismSelect
              aria-label="Playbook map"
              value={selectedMapId}
              onChange={(e) => {
                void handleMapChange(e.target.value);
              }}
              className="w-full sm:w-auto min-w-0 min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded border border-white/[0.08] bg-[#08090a] px-2.5 text-sm sm:text-xs text-slate-200"
            >
              {mapSelectOptions.map((m) => (
                <option key={m.mapId} value={String(m.mapId)}>
                  {m.displayName}
                </option>
              ))}
            </PrismSelect>

            <button
              type="button"
              onClick={() => {
                void handleNewStrat();
              }}
              className="inline-flex items-center justify-center gap-1 min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-3 sm:px-2.5 rounded border border-white/[0.08] bg-[#171a1f] text-sm sm:text-xs text-slate-200 hover:border-prism/60 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 text-prism" />
              New Strat
            </button>
          </div>
        </div>
      </div>

      {banner && (
        <div className="rounded border border-prism/40 bg-prism/10 px-3 py-2 text-xs text-prism-hi flex items-center justify-between gap-2">
          <span>{banner}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="inline-flex items-center justify-center shrink-0 min-h-[38px] h-[38px] sm:h-7 sm:min-h-0 px-2.5 sm:px-2 text-sm sm:text-xs text-slate-400 hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-8 rounded-lg border border-white/[0.08] bg-[#101214] overflow-hidden relative">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2 border-b border-white/[0.08] bg-[#171a1f] p-2 sm:px-3 sm:py-2">
            <div className="grid grid-cols-4 sm:flex sm:flex-wrap items-center gap-1 sm:gap-1.5 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setTool("arrow")}
                className={`inline-flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-1 sm:px-2.5 rounded border text-sm sm:text-xs leading-tight whitespace-nowrap ${
                  tool === "arrow" ? "bg-prism/20 border-prism/60 text-prism-soft" : "bg-[#101214] border-white/[0.08] text-slate-300"
                }`}
              >
                <MoveUpRight className="w-3.5 h-3.5 shrink-0" />
                <span>Arrow</span>
              </button>
              <button
                type="button"
                onClick={() => setTool("stroke")}
                className={`inline-flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-1 sm:px-2.5 rounded border text-sm sm:text-xs leading-tight whitespace-nowrap ${
                  tool === "stroke" ? "bg-prism/20 border-prism/60 text-prism-soft" : "bg-[#101214] border-white/[0.08] text-slate-300"
                }`}
              >
                <Pencil className="w-3.5 h-3.5 shrink-0" />
                <span>Freehand</span>
              </button>
              <button
                type="button"
                aria-label="Eraser tool"
                onClick={() => setTool("eraser")}
                className={`inline-flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-1 sm:px-2.5 rounded border text-sm sm:text-xs leading-tight whitespace-nowrap ${
                  tool === "eraser" ? "bg-rose-500/20 border-rose-500/60 text-rose-300" : "bg-[#101214] border-white/[0.08] text-slate-300"
                }`}
              >
                <Eraser className="w-3.5 h-3.5 shrink-0" />
                <span>Erase</span>
              </button>
              <button
                type="button"
                onClick={() => setTool("callout")}
                className={`inline-flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-1 sm:px-2.5 rounded border text-sm sm:text-xs leading-tight whitespace-nowrap ${
                  tool === "callout" ? "bg-amber-500/20 border-amber-500/60 text-amber-200" : "bg-[#101214] border-white/[0.08] text-slate-300"
                }`}
              >
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                <span>
                  <span className="hidden sm:inline">Add </span>Callout
                </span>
              </button>
              {tool === "callout" && (
                <input
                  type="text"
                  aria-label="Callout name"
                  placeholder="Callout name (e.g. Tin, P2 Anchor)"
                  value={calloutInput}
                  onChange={(e) => setCalloutInput(e.target.value)}
                  className="col-span-4 sm:col-auto min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded border border-white/[0.08] bg-[#08090a] px-2.5 text-sm sm:text-xs text-slate-200 w-full sm:w-44 mt-1 sm:mt-0"
                />
              )}
            </div>
            <div className="flex items-center justify-between sm:justify-end gap-1 sm:gap-1.5 w-full sm:w-auto">
              <div className="flex items-center gap-0 sm:gap-0.5 shrink-0">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Color ${c}`}
                    aria-pressed={drawColor === c}
                    onClick={() => setDrawColor(c)}
                    className="min-w-[44px] min-h-[38px] h-[38px] w-11 sm:w-7 sm:h-7 sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center rounded-full shrink-0"
                  >
                    <span
                      className={`w-6 h-6 sm:w-5 sm:h-5 rounded-full border-2 transition-transform ${
                        drawColor === c ? "border-white scale-110" : "border-transparent opacity-75"
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  aria-label="Undo stroke"
                  disabled={undoStack.length === 0}
                  onClick={handleUndo}
                  className="inline-flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] h-11 w-11 sm:w-auto sm:h-9 sm:min-h-0 sm:min-w-0 sm:px-2.5 rounded border border-white/[0.08] bg-[#101214] text-sm sm:text-xs text-slate-300 hover:text-white disabled:opacity-40"
                >
                  <Undo2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  <span className="hidden sm:inline">Undo</span>
                </button>
                <button
                  type="button"
                  aria-label="Redo stroke"
                  disabled={redoStack.length === 0}
                  onClick={handleRedo}
                  className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] h-11 w-11 sm:h-9 sm:w-9 sm:min-h-0 sm:min-w-0 sm:px-2 rounded border border-white/[0.08] bg-[#101214] text-sm sm:text-xs text-slate-300 hover:text-white disabled:opacity-40"
                >
                  <Redo2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Clear Canvas"
                  onClick={() => {
                    if (strokes.length > 0) commitStrokes(() => []);
                  }}
                  className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] h-11 w-11 sm:w-auto sm:h-9 sm:min-h-0 sm:min-w-0 sm:px-2.5 rounded border border-white/[0.08] bg-[#101214] text-sm sm:text-xs text-slate-300 hover:text-rose-300 whitespace-nowrap"
                >
                  <Trash2 className="w-4 h-4 sm:hidden" />
                  <span className="hidden sm:inline">Clear Canvas</span>
                </button>
              </div>
            </div>
          </div>

          <canvas
            ref={canvasRef}
            width={760}
            height={580}
            data-testid="playbook-canvas"
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={(e) => {
              activePointersRef.current.delete(e.pointerId);
              pinchRef.current = null;
              if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
                e.currentTarget.releasePointerCapture?.(e.pointerId);
              }
              drawingRef.current = "none";
              eraserSnapshotTakenRef.current = false;
              setDraftPts([]);
            }}
            onPointerLeave={(e) => {
              activePointersRef.current.delete(e.pointerId);
              if (drawingRef.current === "pan" || drawingRef.current === "erase") {
                drawingRef.current = "none";
                eraserSnapshotTakenRef.current = false;
              }
            }}
            className="w-full h-auto block cursor-crosshair touch-none overscroll-none select-none"
          />

          {/* Tier 3.1A: Animated Playbook Keyframes & Execute Timeline */}
          <div
            data-testid="playbook-animation-bar"
            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-t border-white/[0.08] bg-canvas text-xs"
          >
            <div className="flex items-center gap-2 flex-1 min-w-[200px]">
              <button
                type="button"
                onClick={() => setAnimPlaying((p) => !p)}
                data-testid="playbook-play-btn"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] bg-prism/12 hover:bg-prism/20 border border-prism/35 text-prism-hi font-semibold text-[11px] shrink-0 transition-colors"
              >
                {animPlaying ? <Pause className="w-3.5 h-3.5 text-prism" /> : <Play className="w-3.5 h-3.5 text-prism" />}
                {animPlaying ? "Pause" : "Animate"}
              </button>
              <input
                type="range"
                aria-label="Playbook execute timeline"
                min={0}
                max={animDurationSec}
                step={0.2}
                value={animSec}
                onChange={(e) => {
                  setAnimPlaying(false);
                  setAnimSec(Number(e.target.value));
                }}
                className="flex-1 min-w-[90px] accent-[#d4ff3b] cursor-pointer"
              />
              <span className="font-mono text-[11px] text-prism tabular-nums shrink-0">
                0:{String(Math.floor(animSec)).padStart(2, "0")} / 0:{animDurationSec}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1 text-[10px]">
              <span className="text-ink-3 mr-1">Draw at:</span>
              {(
                [
                  [0, "0:00 Spawn"],
                  [8, "0:08 Setup"],
                  [15, "0:15 Execute"],
                  [22, "0:22 Post"],
                ] as const
              ).map(([sec, lbl]) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => {
                    setActiveKeyframeSec(sec);
                    setAnimPlaying(false);
                    setAnimSec(sec);
                  }}
                  className={`px-2 py-0.5 rounded-[5px] border font-mono transition-colors ${
                    activeKeyframeSec === sec
                      ? "bg-prism/15 border-prism/45 text-prism-hi font-semibold"
                      : "bg-surface border-white/[0.08] text-ink-3 hover:text-bone hover:border-white/20"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-white/[0.08] bg-[#08090a] text-[11px] text-slate-400">
            <span className="truncate">
              {coarsePointer
                ? "Pinch to zoom · Two-finger drag to pan"
                : "Wheel to zoom · Shift+Drag or Right-Drag to pan"}
            </span>
            <div className="flex items-center gap-1 font-mono tabular-nums shrink-0">
              <button
                type="button"
                aria-label="Zoom out playbook"
                onClick={() => setCamera((c) => ({ ...c, zoom: Math.max(1, +(c.zoom - 0.35).toFixed(2)), panX: c.zoom - 0.35 <= 1 ? 0 : c.panX, panY: c.zoom - 0.35 <= 1 ? 0 : c.panY }))}
                className="min-w-[44px] min-h-[38px] h-[38px] w-11 sm:w-8 sm:h-8 sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center rounded hover:bg-white/[0.06] text-slate-300"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="px-1.5 text-slate-300">{camera.zoom.toFixed(1)}×</span>
              <button
                type="button"
                aria-label="Zoom in playbook"
                onClick={() => setCamera((c) => ({ ...c, zoom: Math.min(5, +(c.zoom + 0.35).toFixed(2)) }))}
                className="min-w-[44px] min-h-[38px] h-[38px] w-11 sm:w-8 sm:h-8 sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center rounded hover:bg-white/[0.06] text-slate-300"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              {camera.zoom > 1 && (
                <button
                  type="button"
                  aria-label="Reset playbook zoom"
                  onClick={() => setCamera({ zoom: 1, panX: 0, panY: 0 })}
                  className="inline-flex items-center justify-center gap-1 min-h-[38px] h-[38px] sm:h-8 sm:min-h-0 px-2.5 sm:px-2 rounded border border-white/[0.08] text-sm sm:text-xs text-slate-300 hover:text-white"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 space-y-4">
          <form onSubmit={handleSaveStrat} className="rounded-lg border border-white/[0.08] bg-[#101214] p-4 space-y-3 text-xs">
            <div className="font-semibold text-slate-100 flex items-center gap-1.5">
              <BookmarkPlus className="w-4 h-4 text-prism" />
              Save Strat Play
            </div>
            <input
              type="text"
              aria-label="Strat title"
              placeholder="Strat title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded border border-white/[0.08] bg-[#08090a] px-2.5 text-sm sm:text-xs text-slate-200"
            />
            <div className="grid grid-cols-2 gap-2">
              <PrismSelect
                aria-label="Strat game mode"
                value={modeFilter}
                onChange={(e) => setModeFilter(e.target.value as PlaybookMode)}
                className="w-full min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded border border-white/[0.08] bg-[#08090a] px-2.5 sm:px-2 text-sm sm:text-xs text-slate-200"
              >
                <option value="snd">S&amp;D</option>
                <option value="hardpoint">Hardpoint</option>
                <option value="control">Control</option>
                <option value="general">General</option>
              </PrismSelect>
              <input
                type="text"
                aria-label="Side or phase"
                placeholder="Side / Phase (ATK, P2)"
                value={side}
                onChange={(e) => setSide(e.target.value)}
                className="w-full min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded border border-white/[0.08] bg-[#08090a] px-2.5 sm:px-2 text-sm sm:text-xs text-slate-200"
              />
            </div>
            <input
              type="text"
              aria-label="Strat tags"
              placeholder="Tags (comma-separated)"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              className="w-full min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded border border-white/[0.08] bg-[#08090a] px-2.5 text-sm sm:text-xs text-slate-200"
            />
            <textarea
              rows={3}
              aria-label="Execution notes"
              placeholder="Execution steps, smokes, trophy timing..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full min-h-[88px] sm:min-h-0 rounded border border-white/[0.08] bg-[#08090a] p-2.5 sm:p-2 text-sm sm:text-xs text-slate-200"
            />
            <button
              type="submit"
              disabled={savingStrat || !title.trim()}
              className="w-full min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 rounded bg-prism text-slate-950 text-sm sm:text-xs font-semibold hover:bg-prism disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {savingStrat ? "Saving Strat..." : `Save Strat (${strokes.length} strokes)`}
            </button>
          </form>

          {loadError && (
            <InlineErrorBanner
              message={loadError}
              onRetry={loadMapData}
              onDismiss={() => setLoadError(null)}
            />
          )}

          <div className={`rounded-lg border border-white/[0.08] bg-[#101214] p-4 space-y-2 text-xs transition-opacity ${hasLoadedMapData && loadingMapData ? "opacity-60" : ""}`}>
            <div className="font-semibold text-slate-200">Saved Strats ({strats.length})</div>
            {!hasLoadedMapData && loadingMapData ? (
              <div className="space-y-2">
                <SkeletonBlock className="h-10 w-full" />
                <SkeletonBlock className="h-10 w-full" />
              </div>
            ) : strats.length === 0 ? (
              <div className="text-slate-500">No saved strats for this map yet.</div>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {strats.map((s) => (
                  <div
                    key={s.id}
                    className={`flex items-center justify-between rounded border px-2.5 py-1.5 ${
                      activeStratId === s.id
                        ? "border-prism/60 bg-prism/10"
                        : "border-white/[0.08] bg-[#171a1f]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        void loadStrat(s);
                      }}
                      className="text-left min-w-0 flex-1 min-h-[44px] sm:min-h-0 flex flex-col justify-center py-1"
                    >
                      <div className="font-medium text-sm sm:text-xs text-slate-100 truncate">{s.title}</div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-400">
                        {(s.mode ?? "general").toUpperCase()} {s.side ? `· ${s.side}` : ""} ·{" "}
                        {(s.strokes ?? []).length} strokes
                      </div>
                    </button>
                    <div className="flex items-center gap-1 ml-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setModalError(null);
                          setEditingStrat(s);
                          setStratEditDraft({
                            title: s.title,
                            mode: (s.mode ?? "general") as PlaybookMode,
                            side: s.side ?? "",
                            notes: s.notes ?? "",
                          });
                        }}
                        aria-label={`Edit strat ${s.title}`}
                        title="Edit strat details"
                        className="min-w-[44px] min-h-[38px] h-[38px] w-11 sm:w-7 sm:h-7 sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center rounded text-slate-400 hover:text-prism-soft hover:bg-white/[0.06]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await confirm({
                            title: "Delete strat",
                            message: `Delete strat "${s.title}"?`,
                            confirmLabel: "Delete",
                            tone: "danger",
                          });
                          if (!ok) return;
                          try {
                            await deleteStrat(s.id);
                            if (activeStratId === s.id) setActiveStratId(undefined);
                            await loadMapData();
                          } catch (err) {
                            setLoadError(err instanceof Error ? err.message : "Failed to delete strat");
                          }
                        }}
                        aria-label={`Delete strat ${s.title}`}
                        className="min-w-[44px] min-h-[38px] h-[38px] w-11 sm:w-7 sm:h-7 sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center rounded text-slate-400 hover:text-rose-400 hover:bg-white/[0.06]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className={`rounded-lg border border-white/[0.08] bg-[#101214] p-4 space-y-2 text-xs transition-opacity ${hasLoadedMapData && loadingMapData ? "opacity-60" : ""}`}>
            <div className="font-semibold text-slate-200">Custom Callouts ({callouts.length})</div>
            {!hasLoadedMapData && loadingMapData ? (
              <div className="flex gap-2">
                <SkeletonBlock className="h-7 w-20" />
                <SkeletonBlock className="h-7 w-24" />
              </div>
            ) : callouts.length === 0 ? (
              <div className="text-slate-500">Select Add Callout above and click the map to pin one.</div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {callouts.map((c) => (
                  <span
                    key={c.id}
                    className="inline-flex items-center gap-0.5 sm:gap-1 rounded border border-white/[0.08] bg-[#171a1f] pl-2.5 pr-0.5 sm:pr-1 py-0 sm:py-0.5 text-sm sm:text-xs text-slate-200"
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: c.color ?? "#d4ff3b" }} />
                    <span className="px-1 sm:px-0.5">{c.name}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setModalError(null);
                        setEditingCallout(c);
                        setCalloutEditDraft({ name: c.name, color: c.color ?? "#d4ff3b" });
                      }}
                      aria-label={`Edit callout ${c.name}`}
                      title="Edit callout"
                      className="min-w-[44px] min-h-[38px] h-[38px] w-11 sm:w-6 sm:h-6 sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center rounded text-slate-400 hover:text-prism-soft hover:bg-white/[0.06]"
                    >
                      <Pencil className="w-3.5 h-3.5 sm:w-2.5 sm:h-2.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await confirm({
                          title: "Delete callout",
                          message: `Delete callout "${c.name}"?`,
                          confirmLabel: "Delete",
                          tone: "danger",
                        });
                        if (!ok) return;
                        try {
                          await deleteCallout(c.id);
                          await loadMapData();
                        } catch (err) {
                          setLoadError(err instanceof Error ? err.message : "Failed to delete callout");
                        }
                      }}
                      aria-label={`Delete callout ${c.name}`}
                      className="min-w-[44px] min-h-[38px] h-[38px] w-11 sm:w-6 sm:h-6 sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center rounded text-slate-400 hover:text-rose-400 hover:bg-white/[0.06]"
                    >
                      <X className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <ModalDetent
        open={Boolean(editingStrat)}
        onClose={
          savingEdit
            ? undefined
            : () => {
                setModalError(null);
                setEditingStrat(null);
              }
        }
        ariaLabelledBy="edit-strat-modal-title"
        maxWidthClass="max-w-md"
        paddingClass="p-5"
      >
        {editingStrat && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!stratEditDraft.title.trim()) return;
              setSavingEdit(true);
              setModalError(null);
              try {
                const trimmedTitle = stratEditDraft.title.trim();
                const trimmedSide = stratEditDraft.side.trim();
                const trimmedNotes = stratEditDraft.notes.trim();
                await updateStrat(editingStrat.id, {
                  title: trimmedTitle,
                  mode: stratEditDraft.mode,
                  side: trimmedSide || null,
                  notes: trimmedNotes || null,
                });
                if (activeStratId === editingStrat.id) {
                  setTitle(trimmedTitle);
                  setModeFilter(stratEditDraft.mode);
                  setSide(trimmedSide);
                  setNotes(trimmedNotes);
                  setBaselineDraft((b) => ({
                    ...b,
                    title: trimmedTitle,
                    mode: stratEditDraft.mode,
                    side: trimmedSide,
                    notes: trimmedNotes,
                  }));
                }
                setEditingStrat(null);
                setModalError(null);
                await loadMapData();
              } catch (err) {
                setModalError(err instanceof Error ? err.message : "Failed to update strat");
              } finally {
                setSavingEdit(false);
              }
            }}
            className="space-y-4 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="edit-strat-modal-title" className="text-sm font-semibold text-[#f4f5f7]">
                Edit playbook strat
              </h2>
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => {
                  setModalError(null);
                  setEditingStrat(null);
                }}
                aria-label="Close edit strat dialog"
                className="min-w-[44px] min-h-[38px] h-[38px] w-11 sm:w-8 sm:h-8 sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center rounded-md text-[#6c7382] hover:text-[#f4f5f7] disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {modalError && (
              <div
                role="alert"
                className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
              >
                {modalError}
              </div>
            )}
            <div className="space-y-2.5">
              <label className="block space-y-1">
                <span className="text-[#a0a6b2]">Title</span>
                <input
                  type="text"
                  required
                  aria-label="Edit strat title"
                  value={stratEditDraft.title}
                  onChange={(e) => setStratEditDraft((d) => ({ ...d, title: e.target.value }))}
                  className="w-full min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded border border-white/10 bg-[#08090a] px-2.5 text-sm sm:text-xs text-[#f4f5f7]"
                />
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-[#a0a6b2]">Mode</span>
                  <PrismSelect
                    aria-label="Edit strat mode"
                    value={stratEditDraft.mode}
                    onChange={(e) =>
                      setStratEditDraft((d) => ({
                        ...d,
                        mode: e.target.value as PlaybookMode,
                      }))
                    }
                    className="w-full min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded border border-white/10 bg-[#08090a] px-2.5 text-sm sm:text-xs text-[#f4f5f7]"
                  >
                    <option value="snd">S&amp;D</option>
                    <option value="hardpoint">Hardpoint</option>
                    <option value="control">Control</option>
                    <option value="general">General</option>
                  </PrismSelect>
                </label>
                <label className="block space-y-1">
                  <span className="text-[#a0a6b2]">Side</span>
                  <input
                    type="text"
                    aria-label="Edit strat side"
                    value={stratEditDraft.side}
                    onChange={(e) => setStratEditDraft((d) => ({ ...d, side: e.target.value }))}
                    placeholder="ATK / DEF"
                    className="w-full min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded border border-white/10 bg-[#08090a] px-2.5 text-sm sm:text-xs text-[#f4f5f7]"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-[#a0a6b2]">Notes</span>
                <textarea
                  rows={3}
                  aria-label="Edit strat notes"
                  value={stratEditDraft.notes}
                  onChange={(e) => setStratEditDraft((d) => ({ ...d, notes: e.target.value }))}
                  className="w-full min-h-[88px] sm:min-h-0 rounded border border-white/10 bg-[#08090a] px-2.5 py-2 text-sm sm:text-xs text-[#f4f5f7]"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2">
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => {
                  setModalError(null);
                  setEditingStrat(null);
                }}
                className="min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-3 rounded border border-white/10 text-sm sm:text-xs text-[#a0a6b2] hover:text-[#f4f5f7] disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit || !stratEditDraft.title.trim()}
                className="min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-3.5 rounded bg-[#f4f5f7] text-[#08090a] text-sm sm:text-xs font-semibold disabled:opacity-50"
              >
                {savingEdit ? "Saving..." : "Save changes"}
              </button>
            </div>
          </form>
        )}
      </ModalDetent>

      <ModalDetent
        open={Boolean(editingCallout)}
        onClose={
          savingEdit
            ? undefined
            : () => {
                setModalError(null);
                setEditingCallout(null);
              }
        }
        ariaLabelledBy="edit-callout-modal-title"
        maxWidthClass="max-w-sm"
        paddingClass="p-5"
      >
        {editingCallout && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!calloutEditDraft.name.trim()) return;
              setSavingEdit(true);
              setModalError(null);
              try {
                await updateCallout(editingCallout.id, {
                  name: calloutEditDraft.name.trim(),
                  color: calloutEditDraft.color,
                });
                setEditingCallout(null);
                setModalError(null);
                await loadMapData();
              } catch (err) {
                setModalError(err instanceof Error ? err.message : "Failed to update callout");
              } finally {
                setSavingEdit(false);
              }
            }}
            className="space-y-4 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="edit-callout-modal-title" className="text-sm font-semibold text-[#f4f5f7]">
                Edit callout
              </h2>
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => {
                  setModalError(null);
                  setEditingCallout(null);
                }}
                aria-label="Close edit callout dialog"
                className="min-w-[44px] min-h-[38px] h-[38px] w-11 sm:w-8 sm:h-8 sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center rounded-md text-[#6c7382] hover:text-[#f4f5f7] disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {modalError && (
              <div
                role="alert"
                className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
              >
                {modalError}
              </div>
            )}
            <label className="block space-y-1">
              <span className="text-[#a0a6b2]">Label</span>
              <input
                type="text"
                required
                aria-label="Callout label"
                value={calloutEditDraft.name}
                onChange={(e) => setCalloutEditDraft((d) => ({ ...d, name: e.target.value }))}
                className="w-full min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded border border-white/10 bg-[#08090a] px-2.5 text-sm sm:text-xs text-[#f4f5f7]"
              />
            </label>
            <div className="space-y-1">
              <span className="text-[#a0a6b2]">Color</span>
              <div className="flex gap-1.5">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCalloutEditDraft((d) => ({ ...d, color: c }))}
                    aria-label={`Set color ${c}`}
                    aria-pressed={calloutEditDraft.color === c}
                    className="min-w-[44px] min-h-[38px] h-[38px] w-11 sm:w-8 sm:h-8 sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center rounded-full"
                  >
                    <span
                      className={`w-6 h-6 rounded-full border-2 ${
                        calloutEditDraft.color === c ? "border-[#f4f5f7] scale-110" : "border-transparent"
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2">
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => {
                  setModalError(null);
                  setEditingCallout(null);
                }}
                className="min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-3 rounded border border-white/10 text-sm sm:text-xs text-[#a0a6b2] hover:text-[#f4f5f7] disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit || !calloutEditDraft.name.trim()}
                className="min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-3.5 rounded bg-[#f4f5f7] text-[#08090a] text-sm sm:text-xs font-semibold disabled:opacity-50"
              >
                {savingEdit ? "Saving..." : "Save"}
              </button>
            </div>
          </form>
        )}
      </ModalDetent>
    </div>
  );
};
