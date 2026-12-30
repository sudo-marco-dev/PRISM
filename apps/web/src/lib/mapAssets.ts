/** Map asset helper: prefer sibling .webp for built-in map layers with automatic .png fallback. */

const WEBP_ELIGIBLE_MAP_RE = /^\/maps\/(?:ingame|tactical|v1)\/[^/?#]+\.png$/i;

export function toPreferredMapWebp(url: string): string {
  if (!url) return url;
  if (WEBP_ELIGIBLE_MAP_RE.test(url)) {
    return url.replace(/\.png$/i, ".webp");
  }
  return url;
}

export function loadMapImageWithFallback(
  url: string,
  callbacks: {
    onLoad: (img: HTMLImageElement) => void;
    onError: () => void;
    isCancelled: () => boolean;
  },
): void {
  const preferred = toPreferredMapWebp(url);
  const canFallback = preferred !== url;

  const img = new Image();
  img.onload = () => {
    if (callbacks.isCancelled()) return;
    callbacks.onLoad(img);
  };
  img.onerror = () => {
    if (callbacks.isCancelled()) return;
    if (canFallback) {
      const fallbackImg = new Image();
      fallbackImg.onload = () => {
        if (callbacks.isCancelled()) return;
        callbacks.onLoad(fallbackImg);
      };
      fallbackImg.onerror = () => {
        if (callbacks.isCancelled()) return;
        callbacks.onError();
      };
      fallbackImg.src = url;
    } else {
      callbacks.onError();
    }
  };
  img.src = preferred;
}

export type ResolvedMapLayer = {
  mode: "local_image" | "v2" | "v1" | "tactical" | "ingame" | "blueprint" | "svg";
  imageUrl: string | null;
  matrix: [number, number, number, number, number, number];
  /** True when smoothWarpAnchors apply (only on the tactical layer). */
  allowSmoothWarp: boolean;
};

type ResolvableMapLike = {
  worldToSvgMatrix: [number, number, number, number, number, number];
  blueprintUrl?: string;
  blueprintMatrix?: [number, number, number, number, number, number];
  tacticalMapUrl?: string;
  tacticalMapMatrix?: [number, number, number, number, number, number];
  ingameMapUrl?: string;
  ingameMapMatrix?: [number, number, number, number, number, number];
  v1MapUrl?: string;
  v1MapMatrix?: [number, number, number, number, number, number];
  v2MapUrl?: string;
  v2MapMatrix?: [number, number, number, number, number, number];
  userImageUrl?: string | null;
  calibration?: {
    mode?: string;
    worldToPixel?: [number, number, number, number, number, number];
  } | null;
};

function doubleSvgMatrix(
  m: [number, number, number, number, number, number],
): [number, number, number, number, number, number] {
  return [m[0] * 2, m[1] * 2, m[2] * 2, m[3] * 2, m[4] * 2, m[5] * 2];
}

/**
 * Resolves the active map image URL and its matching world-to-pixel affine matrix
 * atomically, so a calibration saved for one layer (e.g. ingame or v1) is never
 * misapplied to a different layer's PNG.
 */
export function resolvePreferredMapLayer(map: ResolvableMapLike | null | undefined): ResolvedMapLayer {
  if (!map) {
    return {
      mode: "svg",
      imageUrl: null,
      matrix: [5, 0, 500, 0, -5, 500],
      allowSmoothWarp: false,
    };
  }

  const calMode = map.calibration?.mode;
  const calMat = map.calibration?.worldToPixel;

  if (calMode === "local_image" && map.userImageUrl && calMat) {
    return { mode: "local_image", imageUrl: map.userImageUrl, matrix: calMat, allowSmoothWarp: false };
  }
  if (calMode === "v2" && map.v2MapUrl && calMat) {
    return { mode: "v2", imageUrl: map.v2MapUrl, matrix: calMat, allowSmoothWarp: false };
  }
  if (calMode === "v1" && map.v1MapUrl && calMat) {
    return { mode: "v1", imageUrl: map.v1MapUrl, matrix: calMat, allowSmoothWarp: false };
  }
  if (calMode === "tactical" && map.tacticalMapUrl && calMat) {
    return { mode: "tactical", imageUrl: map.tacticalMapUrl, matrix: calMat, allowSmoothWarp: true };
  }
  if (calMode === "ingame" && map.ingameMapUrl && calMat) {
    return { mode: "ingame", imageUrl: map.ingameMapUrl, matrix: calMat, allowSmoothWarp: false };
  }
  if (calMode === "blueprint" && map.blueprintUrl && calMat) {
    return { mode: "blueprint", imageUrl: map.blueprintUrl, matrix: calMat, allowSmoothWarp: false };
  }

  if (map.tacticalMapUrl) {
    return {
      mode: "tactical",
      imageUrl: map.tacticalMapUrl,
      matrix: map.tacticalMapMatrix ?? map.blueprintMatrix ?? doubleSvgMatrix(map.worldToSvgMatrix),
      allowSmoothWarp: true,
    };
  }
  if (map.v1MapUrl && map.v1MapMatrix) {
    return {
      mode: "v1",
      imageUrl: map.v1MapUrl,
      matrix: map.v1MapMatrix,
      allowSmoothWarp: false,
    };
  }
  if (map.ingameMapUrl) {
    return {
      mode: "ingame",
      imageUrl: map.ingameMapUrl,
      matrix:
        map.ingameMapMatrix ??
        map.tacticalMapMatrix ??
        map.blueprintMatrix ??
        doubleSvgMatrix(map.worldToSvgMatrix),
      allowSmoothWarp: false,
    };
  }
  if (map.blueprintUrl) {
    return {
      mode: "blueprint",
      imageUrl: map.blueprintUrl,
      matrix: map.blueprintMatrix ?? doubleSvgMatrix(map.worldToSvgMatrix),
      allowSmoothWarp: false,
    };
  }

  return {
    mode: "svg",
    imageUrl: null,
    matrix: map.worldToSvgMatrix,
    allowSmoothWarp: false,
  };
}

