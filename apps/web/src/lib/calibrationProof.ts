export interface VodProofLandmark {
  minimap: { u: number; v: number };
  tactical: { x: number; y: number };
}

export interface VodProofStats {
  inliers: number;
  rms_px: number;
  median_px: number;
  max_px: number;
  px_per_m: number;
  rms_m: number;
  median_m: number;
  determinant_sign: number;
}

export interface VodCalibrationProof {
  schemaVersion: number;
  slug: string;
  mapId: string;
  mode: string;
  generatedAt: string;
  team0Color: string;
  team1Color: string;
  worldToMinimap: [number, number, number, number, number, number];
  minimapToTactical: [number, number, number, number, number, number];
  worldToTactical: [number, number, number, number, number, number];
  minimapPng: string;
  minimapBbox: [number, number, number, number];
  tacticalBbox: [number, number, number, number];
  tacticalSize: [number, number];
  bestOrientation: { rot_deg: number; flip_x: boolean; ncc: number };
  confidence: "high" | "needs_4pt_review";
  stats: VodProofStats;
  fallbackLandmarks: VodProofLandmark[];
  zoneOverrides: Array<{
    id: string;
    label: string;
    x: number;
    z: number;
    widthM: number;
    depthM: number;
    shape?: "circle" | "rect" | "polygon";
    polygon?: Array<{ x: number; z: number }>;
    pixelPolygon?: Array<{ x: number; y: number }>;
    source?: string;
  }>;
}

export async function fetchVodCalibrationProof(
  mapId: string,
  opts?: { signal?: AbortSignal },
): Promise<VodCalibrationProof | null> {
  const res = await fetch(`/api/maps/${encodeURIComponent(mapId)}/proof`, {
    signal: opts?.signal,
  });
  if (res.status === 404 || res.status === 501) return null;
  if (!res.ok) {
    throw new Error(`Failed to fetch VOD proof (${res.status})`);
  }
  const data = (await res.json()) as { proof?: VodCalibrationProof | null };
  return data.proof ?? null;
}
