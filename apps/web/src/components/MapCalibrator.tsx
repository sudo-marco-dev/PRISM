import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  applyAffine,
  computeAffineFromTwoPoints,
  fitBoundsTransform,
  type AffineMatrix,
  type PixelPoint2D,
  type WorldPoint2D,
} from "@codm/analytics";
import { resolveTacticalMapForReplay } from "@codm/maps";
import type { MatchReplayV1 } from "@codm/replay-parser";
import { Check, Download, RotateCcw, Upload, X } from "lucide-react";
import {
  saveMapCalibration,
  uploadMapImage,
  type MapCalibrationRecord,
} from "../lib/api";
import { adjustAffineMatrix } from "../lib/telemetry";
import { PrismSelect } from "./PrismSelect";

export interface MapCalibratorProps {
  mapId: number | string;
  replay?: MatchReplayV1 | null;
  initialCalibration?: MapCalibrationRecord | null;
  initialImageUrl?: string | null;
  onSaved: (calibration: MapCalibrationRecord, imageUrl: string | null) => void;
  onClose?: () => void;
}

interface LandmarkOption {
  id: string;
  label: string;
  point: WorldPoint2D;
}

interface PairStrings {
  x: string;
  y: string;
}

interface WorldStrings {
  x: string;
  z: string;
}

function isFinitePoint2D(v: unknown): v is PixelPoint2D {
  return (
    typeof v === "object" &&
    v !== null &&
    typeof (v as PixelPoint2D).x === "number" &&
    Number.isFinite((v as PixelPoint2D).x) &&
    typeof (v as PixelPoint2D).y === "number" &&
    Number.isFinite((v as PixelPoint2D).y)
  );
}

function isFiniteWorld2D(v: unknown): v is WorldPoint2D {
  return (
    typeof v === "object" &&
    v !== null &&
    typeof (v as WorldPoint2D).x === "number" &&
    Number.isFinite((v as WorldPoint2D).x) &&
    typeof (v as WorldPoint2D).z === "number" &&
    Number.isFinite((v as WorldPoint2D).z)
  );
}

function deferredJsonDownload(payload: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export const MapCalibrator: React.FC<MapCalibratorProps> = ({
  mapId,
  replay = null,
  initialCalibration = null,
  initialImageUrl = null,
  onSaved,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const tacticalMap = useMemo(
    () => (replay ? resolveTacticalMapForReplay(replay) : null),
    [replay],
  );

  const landmarks = useMemo<LandmarkOption[]>(() => {
    const items: LandmarkOption[] = [];
    if (replay?.hills) {
      for (const h of replay.hills) {
        items.push({
          id: `hill-${h.index}`,
          label: `Hill ${h.label} (${h.x.toFixed(1)}, ${h.z.toFixed(1)})`,
          point: { x: h.x, z: h.z },
        });
      }
    }
    if (tacticalMap) {
      for (const obj of tacticalMap.objectives) {
        items.push({
          id: `obj-${obj.id}`,
          label: `${obj.kind}: ${obj.label} (${obj.x.toFixed(1)}, ${obj.z.toFixed(1)})`,
          point: { x: obj.x, z: obj.z },
        });
      }
      for (const c of tacticalMap.callouts) {
        items.push({
          id: `call-${c.id}`,
          label: `Callout: ${c.label} (${c.x.toFixed(1)}, ${c.z.toFixed(1)})`,
          point: { x: c.x, z: c.z },
        });
      }
    }
    const bounds = replay?.meta.bounds ?? tacticalMap?.bounds;
    if (bounds) {
      items.push(
        {
          id: "bounds-nw",
          label: `Bounds NW (${bounds.minX.toFixed(1)}, ${bounds.maxZ.toFixed(1)})`,
          point: { x: bounds.minX, z: bounds.maxZ },
        },
        {
          id: "bounds-se",
          label: `Bounds SE (${bounds.maxX.toFixed(1)}, ${bounds.minZ.toFixed(1)})`,
          point: { x: bounds.maxX, z: bounds.minZ },
        },
      );
    }
    return items;
  }, [replay, tacticalMap]);

  const defaultW1: WorldPoint2D = initialCalibration?.w1 ?? landmarks[0]?.point ?? { x: -30, z: 30 };
  const defaultW2: WorldPoint2D =
    initialCalibration?.w2 ?? landmarks[1]?.point ?? { x: 30, z: -30 };

  const [imageUrl, setImageUrl] = useState<string | null>(initialImageUrl);
  const [imageFilename, setImageFilename] = useState<string | null>(
    initialCalibration?.imageFilename ?? null,
  );
  const [imgDims, setImgDims] = useState<{ w: number; h: number }>({ w: 1000, h: 1000 });
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);

  const [activePick, setActivePick] = useState<"p1" | "p2">("p1");
  const [p1, setP1] = useState<PixelPoint2D>(initialCalibration?.p1 ?? { x: 200, y: 200 });
  const [p2, setP2] = useState<PixelPoint2D>(initialCalibration?.p2 ?? { x: 800, y: 800 });
  const [w1, setW1] = useState<WorldPoint2D>(defaultW1);
  const [w2, setW2] = useState<WorldPoint2D>(defaultW2);

  // Raw string drafts prevent blank input fields from coercing to 0 mid-edit
  const [p1Text, setP1Text] = useState<PairStrings>(() => ({
    x: String((initialCalibration?.p1 ?? { x: 200, y: 200 }).x),
    y: String((initialCalibration?.p1 ?? { x: 200, y: 200 }).y),
  }));
  const [p2Text, setP2Text] = useState<PairStrings>(() => ({
    x: String((initialCalibration?.p2 ?? { x: 800, y: 800 }).x),
    y: String((initialCalibration?.p2 ?? { x: 800, y: 800 }).y),
  }));
  const [w1Text, setW1Text] = useState<WorldStrings>(() => ({
    x: String(defaultW1.x),
    z: String(defaultW1.z),
  }));
  const [w2Text, setW2Text] = useState<WorldStrings>(() => ({
    x: String(defaultW2.x),
    z: String(defaultW2.z),
  }));

  const [reflectZ, setReflectZ] = useState<boolean>(initialCalibration?.reflectZ ?? true);

  // Fine-tune adjustments
  const [rotationDeg, setRotationDeg] = useState(0);
  const [scalePct, setScalePct] = useState(100);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);

  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const syncPointStrings = (np1: PixelPoint2D, np2: PixelPoint2D, nw1: WorldPoint2D, nw2: WorldPoint2D) => {
    setP1Text({ x: String(np1.x), y: String(np1.y) });
    setP2Text({ x: String(np2.x), y: String(np2.y) });
    setW1Text({ x: String(nw1.x), z: String(nw1.z) });
    setW2Text({ x: String(nw2.x), z: String(nw2.z) });
  };

  // Re-sync cleanly if parent switches mapId while calibrator stays mounted
  useEffect(() => {
    const np1 = initialCalibration?.p1 ?? { x: 200, y: 200 };
    const np2 = initialCalibration?.p2 ?? { x: 800, y: 800 };
    const nw1 = initialCalibration?.w1 ?? landmarks[0]?.point ?? { x: -30, z: 30 };
    const nw2 = initialCalibration?.w2 ?? landmarks[1]?.point ?? { x: 30, z: -30 };
    setImageUrl(initialImageUrl);
    setImageFilename(initialCalibration?.imageFilename ?? null);
    setP1(np1);
    setP2(np2);
    setW1(nw1);
    setW2(nw2);
    syncPointStrings(np1, np2, nw1, nw2);
    setReflectZ(initialCalibration?.reflectZ ?? true);
    setRotationDeg(0);
    setScalePct(100);
    setOffsetX(0);
    setOffsetY(0);
    setErrorMsg(null);
    setStatusMsg(null);
  }, [mapId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!imageUrl) {
      setLoadedImg(null);
      return;
    }
    let cancelled = false;
    setLoadedImg(null);
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      setLoadedImg(img);
      setImgDims({
        w: img.naturalWidth || 1000,
        h: img.naturalHeight || 1000,
      });
    };
    img.onerror = () => {
      if (!cancelled) setLoadedImg(null);
    };
    img.src = imageUrl;
    return () => {
      cancelled = true;
    };
  }, [imageUrl]);

  const hasInvalidDraft = useMemo(() => {
    const vals = [p1Text.x, p1Text.y, p2Text.x, p2Text.y, w1Text.x, w1Text.z, w2Text.x, w2Text.z];
    return vals.some((s) => s.trim() === "" || !Number.isFinite(Number(s)));
  }, [p1Text, p2Text, w1Text, w2Text]);

  const computedMatrixResult = useMemo<{
    matrix: AffineMatrix | null;
    error: string | null;
  }>(() => {
    if (
      !Number.isFinite(p1.x) ||
      !Number.isFinite(p1.y) ||
      !Number.isFinite(p2.x) ||
      !Number.isFinite(p2.y) ||
      !Number.isFinite(w1.x) ||
      !Number.isFinite(w1.z) ||
      !Number.isFinite(w2.x) ||
      !Number.isFinite(w2.z)
    ) {
      return { matrix: null, error: "Enter finite coordinates for P1/P2 and W1/W2." };
    }
    try {
      const base = computeAffineFromTwoPoints(w1, w2, p1, p2, { reflectZ });
      const adjusted = adjustAffineMatrix(base, {
        rotationDeg,
        scaleMul: scalePct / 100,
        offsetX,
        offsetY,
        pivotPx: imgDims.w / 2,
        pivotPy: imgDims.h / 2,
      });
      return { matrix: adjusted, error: null };
    } catch (err) {
      return {
        matrix: null,
        error: err instanceof Error ? err.message : "Invalid calibration points",
      };
    }
  }, [w1, w2, p1, p2, reflectZ, rotationDeg, scalePct, offsetX, offsetY, imgDims]);

  // Draw DPR-scaled preview canvas (image + player trails + p1/p2 crosshairs)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const cw = 640;
    const ch = 460;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const scale = Math.min(cw / imgDims.w, ch / imgDims.h);
    const ox = (cw - imgDims.w * scale) / 2;
    const oy = (ch - imgDims.h * scale) / 2;

    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = "#08090a";
    ctx.fillRect(0, 0, cw, ch);

    if (loadedImg && loadedImg.complete && loadedImg.naturalWidth > 0) {
      ctx.drawImage(loadedImg, ox, oy, imgDims.w * scale, imgDims.h * scale);
    } else {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
      ctx.lineWidth = 1;
      for (let gx = 0; gx <= cw; gx += 40) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, ch);
        ctx.stroke();
      }
      for (let gy = 0; gy <= ch; gy += 40) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(cw, gy);
        ctx.stroke();
      }
    }

    const mat = computedMatrixResult.matrix;
    if (mat && replay && replay.ticks.length > 0) {
      const teamByPlayer = new Map(replay.players.map((p) => [p.id, p.team]));
      const step = Math.max(1, Math.floor(replay.ticks.length / 220));
      const ptsByPlayer = new Map<string, Array<{ cx: number; cy: number }>>();

      for (let i = 0; i < replay.ticks.length; i += step) {
        for (const ent of replay.ticks[i].entities) {
          if (!ent.alive) continue;
          const p = applyAffine(mat, ent.x, ent.z);
          const cx = p.x * scale + ox;
          const cy = p.y * scale + oy;
          let list = ptsByPlayer.get(ent.playerId);
          if (!list) {
            list = [];
            ptsByPlayer.set(ent.playerId, list);
          }
          list.push({ cx, cy });
        }
      }

      for (const [pid, pts] of ptsByPlayer) {
        if (pts.length < 2) continue;
        const team = teamByPlayer.get(pid);
        ctx.strokeStyle = team === 1 ? "rgba(245, 158, 11, 0.55)" : "rgba(212, 255, 59, 0.55)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        pts.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.cx, pt.cy);
          else ctx.lineTo(pt.cx, pt.cy);
        });
        ctx.stroke();
      }
    }

    const drawPin = (pt: PixelPoint2D, label: string, color: string) => {
      const cx = pt.x * scale + ox;
      const cy = pt.y * scale + oy;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.moveTo(cx - 12, cy);
      ctx.lineTo(cx + 12, cy);
      ctx.moveTo(cx, cy - 12);
      ctx.lineTo(cx, cy + 12);
      ctx.stroke();

      ctx.fillStyle = "#08090a";
      ctx.fillRect(cx + 10, cy - 14, 24, 15);
      ctx.fillStyle = color;
      ctx.font = "700 11px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillText(label, cx + 14, cy - 3);
    };

    drawPin(p1, "P1", "#d4ff3b");
    drawPin(p2, "P2", "#f59e0b");
    ctx.restore();
  }, [loadedImg, imgDims, computedMatrixResult.matrix, replay, p1, p2]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cw = 640;
    const ch = 460;
    const scaleX = rect.width > 0 ? cw / rect.width : 1;
    const scaleY = rect.height > 0 ? ch / rect.height : 1;
    const cx = (e.clientX - rect.left) * scaleX;
    const cy = (e.clientY - rect.top) * scaleY;

    const fitScale = Math.min(cw / imgDims.w, ch / imgDims.h);
    const ox = (cw - imgDims.w * fitScale) / 2;
    const oy = (ch - imgDims.h * fitScale) / 2;
    const rawX = (cx - ox) / fitScale;
    const rawY = (cy - oy) / fitScale;
    const clampedX = Math.max(0, Math.min(imgDims.w, rawX));
    const clampedY = Math.max(0, Math.min(imgDims.h, rawY));
    const imgPt: PixelPoint2D = {
      x: Math.round(clampedX * 100) / 100,
      y: Math.round(clampedY * 100) / 100,
    };

    if (activePick === "p1") {
      setP1(imgPt);
      setP1Text({ x: String(imgPt.x), y: String(imgPt.y) });
      setActivePick("p2");
    } else {
      setP2(imgPt);
      setP2Text({ x: String(imgPt.x), y: String(imgPt.y) });
      setActivePick("p1");
    }
  };

  const handleImageUpload = async (file: File) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setUploading(true);
    try {
      const res = await uploadMapImage(mapId, file);
      setImageFilename(res.imageFilename);
      setImageUrl(`${res.imageUrl}?v=${Date.now()}`);
      setStatusMsg(`Uploaded local map image (${res.imageFilename})`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to upload map image";
      setErrorMsg(
        msg.includes("404") || msg.includes("501")
          ? "Custom local map image upload is available only in local desktop server mode."
          : msg,
      );
    } finally {
      setUploading(false);
    }
  };

  const handleAutoFitFromBounds = () => {
    const bounds = replay?.meta.bounds ?? tacticalMap?.bounds;
    if (!bounds) {
      setErrorMsg("No world bounds available for auto-fit.");
      return;
    }
    const fitted = fitBoundsTransform(bounds, imgDims.w, imgDims.h, Math.round(imgDims.w * 0.06));
    const nw = { x: bounds.minX, z: bounds.maxZ };
    const se = { x: bounds.maxX, z: bounds.minZ };
    const pNw = applyAffine(fitted, nw.x, nw.z);
    const pSe = applyAffine(fitted, se.x, se.z);
    const np1 = { x: Math.round(pNw.x), y: Math.round(pNw.y) };
    const np2 = { x: Math.round(pSe.x), y: Math.round(pSe.y) };
    setW1(nw);
    setW2(se);
    setP1(np1);
    setP2(np2);
    syncPointStrings(np1, np2, nw, se);
    setReflectZ(true);
    setRotationDeg(0);
    setScalePct(100);
    setOffsetX(0);
    setOffsetY(0);
    setErrorMsg(null);
    setStatusMsg("Auto-fitted P1/P2 from replay world bounds");
  };

  const handleSave = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    if (hasInvalidDraft) {
      setErrorMsg("Fill all P1/P2 and W1/W2 coordinate fields with finite numbers.");
      return;
    }
    if (!computedMatrixResult.matrix) {
      setErrorMsg(computedMatrixResult.error ?? "Cannot compute affine matrix");
      return;
    }
    setSaving(true);
    try {
      const mat = computedMatrixResult.matrix;
      const hasAdjustment =
        rotationDeg !== 0 || scalePct !== 100 || offsetX !== 0 || offsetY !== 0;

      // Bake fine-tune adjustments into persisted P1/P2 so reopening preserves exact alignment
      const savedP1 = hasAdjustment ? applyAffine(mat, w1.x, w1.z) : p1;
      const savedP2 = hasAdjustment ? applyAffine(mat, w2.x, w2.z) : p2;
      const roundedP1 = {
        x: Math.round(savedP1.x * 100) / 100,
        y: Math.round(savedP1.y * 100) / 100,
      };
      const roundedP2 = {
        x: Math.round(savedP2.x * 100) / 100,
        y: Math.round(savedP2.y * 100) / 100,
      };

      const res = await saveMapCalibration(mapId, {
        mode: imageUrl ? "local_image" : "svg",
        // Always include worldToPixel so cloud-compat.ts never rejects with HTTP 400
        worldToPixel: mat,
        reflectZ,
        p1: roundedP1,
        p2: roundedP2,
        w1,
        w2,
        imageFilename,
      });

      if (hasAdjustment) {
        setP1(roundedP1);
        setP2(roundedP2);
        syncPointStrings(roundedP1, roundedP2, w1, w2);
        setRotationDeg(0);
        setScalePct(100);
        setOffsetX(0);
        setOffsetY(0);
      }

      setStatusMsg("Calibration saved");
      onSaved(res.calibration, imageUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save calibration");
    } finally {
      setSaving(false);
    }
  };

  const handleExportProfile = () => {
    const payload = {
      mapId: String(mapId),
      reflectZ,
      p1,
      p2,
      w1,
      w2,
      rotationDeg,
      scalePct,
      offsetX,
      offsetY,
      worldToPixel: computedMatrixResult.matrix,
    };
    deferredJsonDownload(payload, `map-${mapId}-calibration.json`);
  };

  const handleImportProfile = async (file: File) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const parsed = JSON.parse(await file.text()) as Record<string, unknown>;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Root must be a JSON object");
      }
      const nextP1 = isFinitePoint2D(parsed.p1) ? parsed.p1 : null;
      const nextP2 = isFinitePoint2D(parsed.p2) ? parsed.p2 : null;
      const nextW1 = isFiniteWorld2D(parsed.w1) ? parsed.w1 : null;
      const nextW2 = isFiniteWorld2D(parsed.w2) ? parsed.w2 : null;
      if (!nextP1 && !nextP2 && !nextW1 && !nextW2 && typeof parsed.reflectZ !== "boolean") {
        throw new Error("Profile contains no valid calibration fields");
      }
      const appliedP1 = nextP1 ?? p1;
      const appliedP2 = nextP2 ?? p2;
      const appliedW1 = nextW1 ?? w1;
      const appliedW2 = nextW2 ?? w2;
      if (nextP1) setP1(nextP1);
      if (nextP2) setP2(nextP2);
      if (nextW1) setW1(nextW1);
      if (nextW2) setW2(nextW2);
      syncPointStrings(appliedP1, appliedP2, appliedW1, appliedW2);
      if (typeof parsed.reflectZ === "boolean") setReflectZ(parsed.reflectZ);
      setRotationDeg(
        typeof parsed.rotationDeg === "number" && Number.isFinite(parsed.rotationDeg)
          ? Math.max(-15, Math.min(15, parsed.rotationDeg))
          : 0,
      );
      setScalePct(
        typeof parsed.scalePct === "number" && Number.isFinite(parsed.scalePct)
          ? Math.max(80, Math.min(120, parsed.scalePct))
          : 100,
      );
      setOffsetX(
        typeof parsed.offsetX === "number" && Number.isFinite(parsed.offsetX)
          ? Math.max(-60, Math.min(60, parsed.offsetX))
          : 0,
      );
      setOffsetY(
        typeof parsed.offsetY === "number" && Number.isFinite(parsed.offsetY)
          ? Math.max(-60, Math.min(60, parsed.offsetY))
          : 0,
      );
      setStatusMsg("Imported calibration profile");
    } catch {
      setErrorMsg("Invalid calibration JSON profile");
    }
  };

  const updatePixelField = (which: "p1" | "p2", axis: "x" | "y", raw: string) => {
    if (which === "p1") {
      setP1Text((prev) => ({ ...prev, [axis]: raw }));
      if (raw.trim() !== "" && Number.isFinite(Number(raw))) {
        setP1((prev) => ({ ...prev, [axis]: Number(raw) }));
      }
    } else {
      setP2Text((prev) => ({ ...prev, [axis]: raw }));
      if (raw.trim() !== "" && Number.isFinite(Number(raw))) {
        setP2((prev) => ({ ...prev, [axis]: Number(raw) }));
      }
    }
  };

  const updateWorldField = (which: "w1" | "w2", axis: "x" | "z", raw: string) => {
    if (which === "w1") {
      setW1Text((prev) => ({ ...prev, [axis]: raw }));
      if (raw.trim() !== "" && Number.isFinite(Number(raw))) {
        setW1((prev) => ({ ...prev, [axis]: Number(raw) }));
      }
    } else {
      setW2Text((prev) => ({ ...prev, [axis]: raw }));
      if (raw.trim() !== "" && Number.isFinite(Number(raw))) {
        setW2((prev) => ({ ...prev, [axis]: Number(raw) }));
      }
    }
  };

  return (
    <div
      role="region"
      aria-label={`Map calibrator for map ${mapId}`}
      className="rounded-lg border border-white/10 bg-[#101214] p-4 space-y-4"
    >
      <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">
            2-Point Affine Map Calibrator (Map #{mapId})
          </h3>
          <p className="text-xs text-slate-400">
            Align a PNG/JPEG/WEBP image using North-up world-to-pixel similarity affine.
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close calibrator"
            className="inline-flex items-center justify-center p-2 min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] rounded border border-white/10 bg-[#08090a] text-slate-300 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={uploading}
                onClick={() => uploadInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 min-h-[44px] sm:min-h-[32px] rounded border border-white/10 bg-[#08090a] text-slate-200 hover:border-prism/50 disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5 text-prism" />
                {uploading ? "Uploading..." : "Upload Local Image"}
              </button>
              <input
                ref={uploadInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                aria-label="Upload local map image"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void handleImageUpload(f);
                }}
              />
              <button
                type="button"
                onClick={handleAutoFitFromBounds}
                className="px-2.5 py-1.5 min-h-[44px] sm:min-h-[32px] rounded border border-white/10 bg-[#08090a] text-slate-200 hover:border-prism/50"
              >
                Auto-Fit Bounds
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setActivePick("p1")}
                className={`px-2.5 py-1 min-h-[44px] sm:min-h-[30px] rounded border font-mono ${
                  activePick === "p1"
                    ? "bg-prism/15 border-prism/60 text-prism-hi"
                    : "bg-[#08090a] border-white/10 text-slate-400"
                }`}
              >
                Pick P1
              </button>
              <button
                type="button"
                onClick={() => setActivePick("p2")}
                className={`px-2.5 py-1 min-h-[44px] sm:min-h-[30px] rounded border font-mono ${
                  activePick === "p2"
                    ? "bg-amber-500/20 border-amber-400 text-amber-200"
                    : "bg-[#08090a] border-white/10 text-slate-400"
                }`}
              >
                Pick P2
              </button>
            </div>
          </div>

          <div className="rounded border border-white/10 bg-[#08090a] overflow-hidden">
            <canvas
              ref={canvasRef}
              width={640}
              height={460}
              onClick={handleCanvasClick}
              data-testid="calibrator-canvas"
              className="w-full h-auto block cursor-crosshair"
            />
          </div>
          <p className="text-[11px] text-slate-400">
            Click on the canvas to place <span className="text-prism-soft font-mono">P1</span> or{" "}
            <span className="text-amber-400 font-mono">P2</span>. Clicks clamp inside image bounds. Replay player trails preview live alignment.
          </p>
        </div>

        <div className="lg:col-span-5 space-y-3 text-xs">
          <div className="rounded border border-white/10 bg-[#08090a]/70 p-3 space-y-2">
            <div className="font-semibold text-prism-soft font-mono">Anchor 1 (P1 ↔ W1)</div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-slate-400">P1 X (px)</span>
                <input
                  type="number"
                  value={p1Text.x}
                  onChange={(e) => updatePixelField("p1", "x", e.target.value)}
                  className="w-full h-9 sm:h-8 rounded border border-white/10 bg-[#08090a] px-2 font-mono tabular-nums text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">P1 Y (px)</span>
                <input
                  type="number"
                  value={p1Text.y}
                  onChange={(e) => updatePixelField("p1", "y", e.target.value)}
                  className="w-full h-9 sm:h-8 rounded border border-white/10 bg-[#08090a] px-2 font-mono tabular-nums text-slate-100"
                />
              </label>
            </div>
            {landmarks.length > 0 && (
              <PrismSelect
                aria-label="Select landmark for W1"
                value=""
                onChange={(e) => {
                  const found = landmarks.find((l) => l.id === e.target.value);
                  if (found) {
                    setW1(found.point);
                    setW1Text({ x: String(found.point.x), z: String(found.point.z) });
                  }
                }}
                className="w-full h-9 sm:h-8 rounded border border-white/10 bg-[#08090a] px-2 text-slate-200"
              >
                <option value="">Choose world landmark for W1...</option>
                {landmarks.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </PrismSelect>
            )}
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-slate-400">W1 X (m)</span>
                <input
                  type="number"
                  step="0.1"
                  value={w1Text.x}
                  onChange={(e) => updateWorldField("w1", "x", e.target.value)}
                  className="w-full h-9 sm:h-8 rounded border border-white/10 bg-[#08090a] px-2 font-mono tabular-nums text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">W1 Z (m)</span>
                <input
                  type="number"
                  step="0.1"
                  value={w1Text.z}
                  onChange={(e) => updateWorldField("w1", "z", e.target.value)}
                  className="w-full h-9 sm:h-8 rounded border border-white/10 bg-[#08090a] px-2 font-mono tabular-nums text-slate-100"
                />
              </label>
            </div>
          </div>

          <div className="rounded border border-white/10 bg-[#08090a]/70 p-3 space-y-2">
            <div className="font-semibold text-amber-300 font-mono">Anchor 2 (P2 ↔ W2)</div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-slate-400">P2 X (px)</span>
                <input
                  type="number"
                  value={p2Text.x}
                  onChange={(e) => updatePixelField("p2", "x", e.target.value)}
                  className="w-full h-9 sm:h-8 rounded border border-white/10 bg-[#08090a] px-2 font-mono tabular-nums text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">P2 Y (px)</span>
                <input
                  type="number"
                  value={p2Text.y}
                  onChange={(e) => updatePixelField("p2", "y", e.target.value)}
                  className="w-full h-9 sm:h-8 rounded border border-white/10 bg-[#08090a] px-2 font-mono tabular-nums text-slate-100"
                />
              </label>
            </div>
            {landmarks.length > 0 && (
              <PrismSelect
                aria-label="Select landmark for W2"
                value=""
                onChange={(e) => {
                  const found = landmarks.find((l) => l.id === e.target.value);
                  if (found) {
                    setW2(found.point);
                    setW2Text({ x: String(found.point.x), z: String(found.point.z) });
                  }
                }}
                className="w-full h-9 sm:h-8 rounded border border-white/10 bg-[#08090a] px-2 text-slate-200"
              >
                <option value="">Choose world landmark for W2...</option>
                {landmarks.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </PrismSelect>
            )}
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-slate-400">W2 X (m)</span>
                <input
                  type="number"
                  step="0.1"
                  value={w2Text.x}
                  onChange={(e) => updateWorldField("w2", "x", e.target.value)}
                  className="w-full h-9 sm:h-8 rounded border border-white/10 bg-[#08090a] px-2 font-mono tabular-nums text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">W2 Z (m)</span>
                <input
                  type="number"
                  step="0.1"
                  value={w2Text.z}
                  onChange={(e) => updateWorldField("w2", "z", e.target.value)}
                  className="w-full h-9 sm:h-8 rounded border border-white/10 bg-[#08090a] px-2 font-mono tabular-nums text-slate-100"
                />
              </label>
            </div>
          </div>

          <div className="rounded border border-white/10 bg-[#08090a]/70 p-3 space-y-2.5">
            <label className="flex items-center justify-between cursor-pointer min-h-[32px]">
              <span className="font-medium text-slate-200">
                Reflect Z (North-up +Z → Top)
              </span>
              <input
                type="checkbox"
                checked={reflectZ}
                onChange={(e) => setReflectZ(e.target.checked)}
                className="accent-prism"
              />
            </label>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10">
              <label className="space-y-1">
                <span className="text-slate-400 font-mono">Rot: {rotationDeg}°</span>
                <input
                  type="range"
                  aria-label="Fine-tune rotation degrees"
                  min={-15}
                  max={15}
                  step={0.5}
                  value={rotationDeg}
                  onChange={(e) => setRotationDeg(Number(e.target.value))}
                  className="w-full accent-prism"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 font-mono">Scale: {scalePct}%</span>
                <input
                  type="range"
                  aria-label="Fine-tune scale percent"
                  min={80}
                  max={120}
                  step={0.5}
                  value={scalePct}
                  onChange={(e) => setScalePct(Number(e.target.value))}
                  className="w-full accent-prism"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 font-mono">Offset X: {offsetX}px</span>
                <input
                  type="range"
                  aria-label="Fine-tune horizontal offset"
                  min={-60}
                  max={60}
                  step={1}
                  value={offsetX}
                  onChange={(e) => setOffsetX(Number(e.target.value))}
                  className="w-full accent-prism"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 font-mono">Offset Y: {offsetY}px</span>
                <input
                  type="range"
                  aria-label="Fine-tune vertical offset"
                  min={-60}
                  max={60}
                  step={1}
                  value={offsetY}
                  onChange={(e) => setOffsetY(Number(e.target.value))}
                  className="w-full accent-prism"
                />
              </label>
            </div>
          </div>

          {computedMatrixResult.matrix && (
            <div
              data-testid="calibrator-matrix"
              className="rounded border border-white/10 bg-[#08090a] px-2.5 py-2 font-mono text-[10px] text-slate-400 tabular-nums"
            >
              M = [{computedMatrixResult.matrix.map((v) => v.toFixed(4)).join(", ")}]
            </div>
          )}

          {(errorMsg || computedMatrixResult.error) && (
            <div role="alert" className="rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-rose-200">
              {errorMsg ?? computedMatrixResult.error}
            </div>
          )}
          {statusMsg && (
            <div role="status" className="rounded border border-prism/30 bg-prism/10 px-2.5 py-1.5 text-prism-hi">
              {statusMsg}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleExportProfile}
                className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 min-h-[44px] sm:min-h-[32px] rounded border border-white/10 bg-[#08090a] text-slate-300 hover:text-white"
              >
                <Download className="w-3.5 h-3.5" />
                Export
              </button>
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 min-h-[44px] sm:min-h-[32px] rounded border border-white/10 bg-[#08090a] text-slate-300 hover:text-white"
              >
                <Upload className="w-3.5 h-3.5" />
                Import
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept="application/json"
                aria-label="Import calibration JSON profile"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void handleImportProfile(f);
                }}
              />
              <button
                type="button"
                aria-label="Reset fine-tune offsets"
                onClick={() => {
                  setRotationDeg(0);
                  setScalePct(100);
                  setOffsetX(0);
                  setOffsetY(0);
                }}
                title="Reset fine-tune offsets"
                className="inline-flex items-center justify-center p-2 min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] rounded border border-white/10 bg-[#08090a] text-slate-300 hover:text-white"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              disabled={saving || hasInvalidDraft || !computedMatrixResult.matrix}
              onClick={() => void handleSave()}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 min-h-[44px] sm:min-h-[32px] rounded bg-prism text-[#08090a] font-semibold hover:bg-prism-soft disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              {saving ? "Saving..." : "Save Calibration"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
