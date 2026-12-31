import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  applyAffine,
  inverseAffine,
  predictHardpointSpawns,
  type AffineMatrix,
  type HardpointSpawnAnalysis,
  type SpawnLabCandidate,
  type SpawnLabPoint,
} from "@codm/analytics";
import { getTacticalMapById } from "@codm/maps";
import { AlertTriangle, Move, RotateCcw, ShieldCheck, Target } from "lucide-react";

export interface SpawnLabPanelProps {
  mapId: number;
  mapName: string;
  bgImg: HTMLImageElement | null;
  bgDims: { w: number; h: number };
  activeMapMatrix: AffineMatrix;
  spawnAnalysis?: HardpointSpawnAnalysis | null;
}

interface LabHill {
  index: number;
  label: string;
  x: number;
  z: number;
  radiusM: number;
}

const ROLE_LABELS = ["ANCHOR", "HILL", "MAIN AR", "FLEX", "ENTRY"] as const;

export const SpawnLabPanel: React.FC<SpawnLabPanelProps> = ({
  mapId,
  mapName,
  bgImg,
  bgDims,
  activeMapMatrix,
  spawnAnalysis,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingIdxRef = useRef<number | null>(null);

  const mapMeta = useMemo(() => getTacticalMapById(mapId), [mapId]);

  const bounds = useMemo(() => {
    const b = mapMeta?.bounds;
    if (b) return { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ };
    return { minX: -55, maxX: 55, minZ: -55, maxZ: 55 };
  }, [mapMeta]);

  // Resolve calibrated Hardpoint hills from catalog objectives (or fallback around map center)
  const hills = useMemo<LabHill[]>(() => {
    const raw = (mapMeta?.objectives ?? []).filter((o) => o.kind === "hardpoint");
    if (raw.length > 0) {
      return raw.map((h, i) => ({
        index: i + 1,
        label: h.label || `P${i + 1}`,
        x: h.x,
        z: h.z,
        radiusM: h.radiusM ?? 6,
      }));
    }
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cz = (bounds.minZ + bounds.maxZ) / 2;
    return [
      { index: 1, label: "P1", x: cx, z: cz, radiusM: 6 },
      { index: 2, label: "P2", x: cx - 18, z: cz - 14, radiusM: 6 },
      { index: 3, label: "P3", x: cx + 18, z: cz + 14, radiusM: 6 },
      { index: 4, label: "P4", x: cx - 16, z: cz + 16, radiusM: 6 },
    ];
  }, [mapMeta, bounds]);

  const [selectedHillIdx, setSelectedHillIdx] = useState<number>(hills[0]?.index ?? 1);
  useEffect(() => {
    setSelectedHillIdx(hills[0]?.index ?? 1);
  }, [mapId, hills]);

  const activeHill = useMemo<LabHill>(
    () => hills.find((h) => h.index === selectedHillIdx) ?? hills[0],
    [hills, selectedHillIdx],
  );

  // Build default 5-player anchor formation around the active hill
  const buildPresetFormation = useCallback(
    (kind: "anchor" | "overextend"): SpawnLabPoint[] => {
      const cx = (bounds.minX + bounds.maxX) / 2;
      const cz = (bounds.minZ + bounds.maxZ) / 2;
      let ax = activeHill.x - cx;
      let az = activeHill.z - cz;
      const len = Math.hypot(ax, az);
      if (len < 3) {
        ax = 0;
        az = -1;
      }
      const n = Math.max(1e-4, Math.hypot(ax, az));
      const ux = ax / n;
      const uz = az / n;
      const px = -uz;
      const pz = ux;

      const clamp = (x: number, z: number): SpawnLabPoint => ({
        x: Math.max(bounds.minX + 4, Math.min(bounds.maxX - 4, x)),
        z: Math.max(bounds.minZ + 4, Math.min(bounds.maxZ - 4, z)),
      });

      if (kind === "overextend") {
        // Push 3 players deep past the hill into enemy spawn half -> demonstrates spawn flip!
        return [
          clamp(activeHill.x - ux * 4, activeHill.z - uz * 4),
          clamp(activeHill.x - ux * 16 + px * 5, activeHill.z - uz * 16 + pz * 5),
          clamp(activeHill.x - ux * 20 - px * 6, activeHill.z - uz * 20 - pz * 6),
          clamp(activeHill.x - ux * 26, activeHill.z - uz * 26),
          clamp(activeHill.x + px * 9, activeHill.z + pz * 9),
        ];
      }

      return [
        clamp(activeHill.x + ux * 17, activeHill.z + uz * 17), // #1 Anchor holding back spawn
        clamp(activeHill.x + ux * 1.5, activeHill.z + uz * 1.5), // #2 Hill player
        clamp(activeHill.x + ux * 8 + px * 9, activeHill.z + uz * 8 + pz * 9), // #3 Main AR lane
        clamp(activeHill.x + px * -9, activeHill.z + pz * -9), // #4 Flex cut
        clamp(activeHill.x - ux * 7 + px * 5, activeHill.z - uz * 7 + pz * 5), // #5 Entry holding front cut
      ];
    },
    [activeHill, bounds],
  );

  const [players, setPlayers] = useState<SpawnLabPoint[]>(() => buildPresetFormation("anchor"));
  useEffect(() => {
    setPlayers(buildPresetFormation("anchor"));
  }, [buildPresetFormation]);

  // Convert real team empirical spawn clusters into SpawnLabCandidate inputs
  const empiricalCandidates = useMemo<SpawnLabCandidate[]>(() => {
    if (!spawnAnalysis?.clusters || spawnAnalysis.clusters.length === 0) return [];
    return spawnAnalysis.clusters.slice(0, 10).map((c, i) => ({
      id: `emp-${i}`,
      label: `Scrim Zone ${i + 1}`,
      x: c.x,
      z: c.z,
      empiricalWeight: Math.max(1.2, Math.min(4, c.count / 3)),
    }));
  }, [spawnAnalysis]);

  const prediction = useMemo(
    () =>
      predictHardpointSpawns({
        hill: { x: activeHill.x, z: activeHill.z },
        bounds,
        friendlyPlayers: players,
        empiricalCandidates,
      }),
    [activeHill, bounds, players, empiricalCandidates],
  );

  // Canvas coordinate transforms
  const getTransform = useCallback(
    (cw: number, ch: number) => {
      const mapW = bgDims.w || 1000;
      const mapH = bgDims.h || 1000;
      const scale = Math.min(cw / mapW, ch / mapH);
      const ox = (cw - mapW * scale) / 2;
      const oy = (ch - mapH * scale) / 2;
      return { scale, ox, oy, mapW, mapH };
    },
    [bgDims],
  );

  const worldToCanvas = useCallback(
    (wx: number, wz: number, cw: number, ch: number) => {
      const { scale, ox, oy } = getTransform(cw, ch);
      const px = applyAffine(activeMapMatrix, wx, wz);
      return { cx: px.x * scale + ox, cy: px.y * scale + oy };
    },
    [activeMapMatrix, getTransform],
  );

  const canvasToWorld = useCallback(
    (cx: number, cy: number, cw: number, ch: number): SpawnLabPoint => {
      const { scale, ox, oy } = getTransform(cw, ch);
      const px = (cx - ox) / Math.max(1e-4, scale);
      const py = (cy - oy) / Math.max(1e-4, scale);
      const w = inverseAffine(activeMapMatrix, px, py);
      return {
        x: Math.max(bounds.minX, Math.min(bounds.maxX, w.x)),
        z: Math.max(bounds.minZ, Math.min(bounds.maxZ, w.z)),
      };
    },
    [activeMapMatrix, bounds, getTransform],
  );

  // Draw interactive Spawn Flip Lab canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    const cw = Math.max(300, Math.round(rect.width));
    const ch = Math.max(300, Math.round(rect.height));
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#08090a";
    ctx.fillRect(0, 0, cw, ch);

    const { scale, ox, oy, mapW, mapH } = getTransform(cw, ch);
    if (bgImg && bgImg.complete && bgImg.naturalWidth > 0) {
      ctx.globalAlpha = 0.85;
      ctx.drawImage(bgImg, ox, oy, mapW * scale, mapH * scale);
      ctx.globalAlpha = 1;
    }

    const meterPx = Math.max(1.5, Math.hypot(activeMapMatrix[0], activeMapMatrix[3]) * scale);

    // 1) Recommended Anchor Zone (emerald dashed halo)
    const ancPt = worldToCanvas(
      prediction.recommendedAnchor.x,
      prediction.recommendedAnchor.z,
      cw,
      ch,
    );
    const ancR = Math.max(18, prediction.recommendedAnchor.radiusM * meterPx);
    ctx.save();
    ctx.fillStyle = "rgba(16, 185, 129, 0.14)";
    ctx.strokeStyle = "rgba(52, 211, 153, 0.85)";
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(ancPt.cx, ancPt.cy, ancR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = "700 9px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.fillStyle = "#6ee7b7";
    ctx.fillText("ANCHOR ZONE", ancPt.cx, ancPt.cy - ancR - 4);
    ctx.restore();

    // 2) Over-Extension Danger Line (amber/red dashed boundary)
    const dl1 = worldToCanvas(prediction.dangerLine.x1, prediction.dangerLine.z1, cw, ch);
    const dl2 = worldToCanvas(prediction.dangerLine.x2, prediction.dangerLine.z2, cw, ch);
    ctx.save();
    ctx.strokeStyle =
      prediction.overExtendedPlayerIndices.length > 0
        ? "rgba(244, 63, 94, 0.92)"
        : "rgba(251, 191, 36, 0.72)";
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(dl1.cx, dl1.cy);
    ctx.lineTo(dl2.cx, dl2.cy);
    ctx.stroke();
    ctx.setLineDash([]);
    const mx = (dl1.cx + dl2.cx) / 2;
    const my = (dl1.cy + dl2.cy) / 2;
    ctx.font = "700 8.5px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.fillStyle =
      prediction.overExtendedPlayerIndices.length > 0 ? "#fda4af" : "#fde68a";
    ctx.fillText("FLIP DANGER LINE", mx, my - 5);
    ctx.restore();

    // 3) Predicted Enemy Spawn Zones
    for (const z of prediction.zones) {
      if (z.probabilityPct < 3) continue;
      const zp = worldToCanvas(z.x, z.z, cw, ch);
      const rPx = Math.max(12, Math.min(44, (z.radiusM + z.probabilityPct * 0.25) * meterPx * 0.75));
      const fill =
        z.status === "flip_risk"
          ? "rgba(244, 63, 94, 0.34)"
          : z.status === "primary"
            ? "rgba(251, 146, 60, 0.30)"
            : z.status === "blocked"
              ? "rgba(100, 116, 139, 0.14)"
              : "rgba(250, 204, 21, 0.20)";
      const stroke =
        z.status === "flip_risk"
          ? "#fb7185"
          : z.status === "primary"
            ? "#fb923c"
            : z.status === "blocked"
              ? "#64748b"
              : "#facc15";
      ctx.save();
      ctx.fillStyle = fill;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = z.status === "flip_risk" || z.status === "primary" ? 2 : 1.2;
      ctx.beginPath();
      ctx.arc(zp.cx, zp.cy, rPx, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = "700 10px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#ffffff";
      ctx.fillText(`${Math.round(z.probabilityPct)}%`, zp.cx, zp.cy);
      if (z.status === "flip_risk") {
        ctx.font = "700 8px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.fillStyle = "#fecdd3";
        ctx.fillText("FLIP!", zp.cx, zp.cy + 12);
      }
      ctx.restore();
    }

    // 4) Active Hardpoint Hill
    const hpPt = worldToCanvas(activeHill.x, activeHill.z, cw, ch);
    const hpR = Math.max(14, activeHill.radiusM * meterPx);
    ctx.save();
    ctx.fillStyle = "rgba(250, 204, 21, 0.22)";
    ctx.strokeStyle = "#facc15";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(hpPt.cx, hpPt.cy, hpR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.font = "800 11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#fef08a";
    ctx.fillText(activeHill.label, hpPt.cx, hpPt.cy);
    ctx.restore();

    // 5) Draggable Friendly Player Tokens (1..5) + 16m Spawn-Block Aura
    players.forEach((fp, idx) => {
      const pp = worldToCanvas(fp.x, fp.z, cw, ch);
      const isOverExt = prediction.overExtendedPlayerIndices.includes(idx);

      ctx.save();
      // Subtle spawn-block radius ring
      ctx.strokeStyle = isOverExt
        ? "rgba(251, 113, 133, 0.38)"
        : "rgba(212, 255, 59, 0.24)";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(pp.cx, pp.cy, Math.max(18, 16 * meterPx), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Token circle (PRISM Acid Lime for safe/anchored, Rose for over-extended)
      ctx.fillStyle = isOverExt ? "#fb7185" : "#d4ff3b";
      ctx.strokeStyle = "#08090a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pp.cx, pp.cy, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = "800 10px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#08090a";
      ctx.fillText(String(idx + 1), pp.cx, pp.cy + 0.5);

      // Role tag underneath
      const lbl = ROLE_LABELS[idx] ?? `P${idx + 1}`;
      ctx.font = "700 8.5px ui-monospace, SFMono-Regular, Menlo, monospace";
      const tw = ctx.measureText(lbl).width + 6;
      ctx.fillStyle = "rgba(8, 9, 10, 0.90)";
      ctx.fillRect(pp.cx - tw / 2, pp.cy + 13, tw, 11);
      ctx.fillStyle = isOverExt ? "#fda4af" : "#f0ffba";
      ctx.fillText(lbl, pp.cx, pp.cy + 18.5);
      ctx.restore();
    });

    ctx.restore();
  }, [activeHill, activeMapMatrix, bgImg, bgDims, getTransform, players, prediction, worldToCanvas]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    let bestIdx: number | null = null;
    let bestDist = e.pointerType === "touch" ? 30 : 20;
    players.forEach((fp, idx) => {
      const pp = worldToCanvas(fp.x, fp.z, rect.width, rect.height);
      const d = Math.hypot(cx - pp.cx, cy - pp.cy);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });
    if (bestIdx !== null) {
      draggingIdxRef.current = bestIdx;
      canvas.setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const idx = draggingIdxRef.current;
    const canvas = canvasRef.current;
    if (idx === null || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const world = canvasToWorld(cx, cy, rect.width, rect.height);
    setPlayers((prev) => prev.map((p, i) => (i === idx ? world : p)));
  };

  const handlePointerUp = () => {
    draggingIdxRef.current = null;
  };

  return (
    <div className="space-y-3" data-testid="spawn-flip-lab">
      {/* Lab Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-ink-3 font-medium mr-1">Active Hill:</span>
          {hills.map((h) => (
            <button
              key={h.index}
              type="button"
              onClick={() => setSelectedHillIdx(h.index)}
              className={`px-2.5 py-1 rounded-[6px] font-mono font-semibold border transition-colors ${
                activeHill.index === h.index
                  ? "bg-prism/15 border-prism/45 text-prism-hi"
                  : "bg-canvas border-white/[0.08] text-ink-3 hover:text-bone hover:border-white/20"
              }`}
            >
              {h.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPlayers(buildPresetFormation("anchor"))}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] bg-canvas hover:bg-raised border border-white/[0.10] hover:border-prism/40 text-bone font-medium transition-colors"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-prism" />
            Good Anchor Setup
          </button>
          <button
            type="button"
            onClick={() => setPlayers(buildPresetFormation("overextend"))}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] bg-canvas hover:bg-raised border border-white/[0.10] hover:border-rose-400/45 text-bone font-medium transition-colors"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
            Test Over-Extend Flip
          </button>
          <button
            type="button"
            onClick={() => setPlayers(buildPresetFormation("anchor"))}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] bg-canvas hover:bg-raised border border-white/[0.10] text-ink-2 hover:text-bone transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        </div>
      </div>

      {/* Interactive Split: Draggable Canvas + Live Flip Risk Readout */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_290px] gap-3">
        <div className="relative rounded-lg border border-white/[0.08] bg-canvas overflow-hidden">
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="w-full h-[380px] sm:h-[460px] touch-none cursor-grab active:cursor-grabbing block"
          />
          <div className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-[6px] bg-canvas/90 border border-white/[0.10] text-[10px] text-ink-2 inline-flex items-center gap-1.5 pointer-events-none">
            <Move className="w-3 h-3 text-prism" />
            Drag any player token (#1–#5) to simulate enemy spawn flips on {mapName}
          </div>
        </div>

        <div className="space-y-3 text-xs">
          {/* Flip Risk Gauge */}
          <div
            className={`p-3.5 rounded-lg border bg-canvas space-y-2 border-l-2 ${
              prediction.status === "flip_danger"
                ? "border-white/[0.10] border-l-rose-400"
                : prediction.status === "contested"
                  ? "border-white/[0.10] border-l-amber-400"
                  : "border-white/[0.10] border-l-prism"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-ink-3">
                Spawn Flip Risk
              </span>
              <span
                className={`px-2 py-0.5 rounded font-mono font-semibold text-[10px] ${
                  prediction.status === "flip_danger"
                    ? "bg-rose-500/15 text-rose-300 border border-rose-500/30"
                    : prediction.status === "contested"
                      ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                      : "bg-prism/15 text-prism-hi border border-prism/35"
                }`}
              >
                {prediction.statusLabel}
              </span>
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-bone">
              {prediction.flipRiskPct}%
            </div>
            <div className="w-full h-1.5 rounded-full bg-raised overflow-hidden">
              <div
                className={`h-full transition-all duration-150 ${
                  prediction.status === "flip_danger"
                    ? "bg-rose-400"
                    : prediction.status === "contested"
                      ? "bg-amber-400"
                      : "bg-prism"
                }`}
                style={{ width: `${prediction.flipRiskPct}%` }}
              />
            </div>
            <p className="text-[11px] text-ink-2 leading-snug">
              {prediction.coachingCallout}
            </p>
          </div>

          {/* Top Predicted Enemy Spawn Zones */}
          <div className="p-3 rounded-lg bg-canvas border border-white/[0.08] space-y-2">
            <div className="text-[11px] font-mono font-semibold uppercase tracking-wider text-ink-2 flex items-center gap-1.5">
              <Target className="w-3.5 h-3.5 text-amber-400" />
              Predicted Enemy Spawns
            </div>
            <div className="space-y-1.5">
              {prediction.zones.slice(0, 5).map((z) => (
                <div
                  key={z.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[6px] bg-surface border border-white/[0.06]"
                >
                  <div className="min-w-0">
                    <div className="text-bone font-medium truncate">{z.label}</div>
                    <div className="text-[10px] text-ink-3 font-mono tabular-nums">
                      {z.distToHillM}m to {activeHill.label} · {z.nearestFriendlyM}m from us
                    </div>
                  </div>
                  <span
                    className={`px-1.5 py-0.5 rounded font-mono font-semibold tabular-nums text-[11px] shrink-0 ${
                      z.status === "flip_risk"
                        ? "bg-rose-500/15 text-rose-300"
                        : z.status === "primary"
                          ? "bg-amber-500/15 text-amber-300"
                          : "bg-raised text-ink-2"
                    }`}
                  >
                    {Math.round(z.probabilityPct)}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
