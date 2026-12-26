export type TeamLogoMimeType = "image/png" | "image/jpeg" | "image/webp";

const ALLOWED_INPUT_TYPES = new Set<string>(["image/png", "image/jpeg", "image/webp"]);
const EXT_TO_MIME: Record<string, TeamLogoMimeType> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};
const MAX_RAW_INPUT_BYTES = 10 * 1024 * 1024; // 10 MB before resize
const MAX_ENCODED_BYTES = 2 * 1024 * 1024; // 2 MB after resize
const MAX_SOURCE_DIMENSION = 8192;
const MAX_SOURCE_PIXELS = 32_000_000;
const TARGET_SIZE = 512;

export interface TeamLogoCropOptions {
  /** Normalized pan offset in [-1, 1] along the cropped overflow axis. */
  offsetX?: number;
  offsetY?: number;
  /** Zoom multiplier >= 1. */
  zoom?: number;
}

export interface PreparedTeamLogoPayload {
  mimeType: TeamLogoMimeType;
  dataBase64: string;
  previewDataUrl: string;
  sizeBytes: number;
  wasCropped?: boolean;
  sourceWidth?: number;
  sourceHeight?: number;
}

function inferImageMime(file: File): TeamLogoMimeType | null {
  if (file.type && ALLOWED_INPUT_TYPES.has(file.type.toLowerCase())) {
    return file.type.toLowerCase() as TeamLogoMimeType;
  }
  const lower = file.name.toLowerCase();
  for (const [ext, mime] of Object.entries(EXT_TO_MIME)) {
    if (lower.endsWith(ext)) return mime;
  }
  return null;
}

function loadHtmlImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not decode image file"));
    };
    img.src = url;
  });
}

function dataUrlToBase64(dataUrl: string): { mimeType: TeamLogoMimeType; base64: string } {
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/i);
  if (!match) {
    throw new Error("Encoded image format is unsupported");
  }
  return {
    mimeType: match[1].toLowerCase() as TeamLogoMimeType,
    base64: match[2],
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Validates a PNG/JPEG/WebP file (with extension fallback for mobile pickers that omit MIME),
 * guards against decompression-bomb dimensions, crops to a 1:1 square, resizes to 512x512,
 * and encodes as WebP (falling back to PNG if unsupported).
 */
export async function prepareTeamLogoPayload(
  file: File,
  crop?: TeamLogoCropOptions,
): Promise<PreparedTeamLogoPayload> {
  if (!inferImageMime(file)) {
    throw new Error("Please select a PNG, JPEG, or WebP image.");
  }
  if (file.size === 0) {
    throw new Error("The selected image file is empty.");
  }
  if (file.size > MAX_RAW_INPUT_BYTES) {
    throw new Error("Image must be 10 MB or smaller before cropping.");
  }

  let source: CanvasImageSource;
  let width = 0;
  let height = 0;
  let cleanup: (() => void) | undefined;

  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    source = bitmap;
    width = bitmap.width;
    height = bitmap.height;
    cleanup = () => bitmap.close?.();
  } else {
    const img = await loadHtmlImage(file);
    source = img;
    width = img.naturalWidth || img.width;
    height = img.naturalHeight || img.height;
  }

  try {
    if (!width || !height) {
      throw new Error("Could not read image dimensions.");
    }
    if (width > MAX_SOURCE_DIMENSION || height > MAX_SOURCE_DIMENSION || width * height > MAX_SOURCE_PIXELS) {
      throw new Error("Image dimensions are too large. Resize below 8192×8192 px first.");
    }

    const zoom = clamp(crop?.zoom ?? 1, 1, 3);
    const baseSide = Math.min(width, height);
    const side = baseSide / zoom;
    const maxOffsetX = Math.max(0, width - side);
    const maxOffsetY = Math.max(0, height - side);
    const normX = (clamp(crop?.offsetX ?? 0, -1, 1) + 1) / 2;
    const normY = (clamp(crop?.offsetY ?? 0, -1, 1) + 1) / 2;
    const sx = Math.floor(maxOffsetX * normX);
    const sy = Math.floor(maxOffsetY * normY);

    const aspectDiff = Math.abs(width - height) / Math.max(width, height);
    const wasCropped = aspectDiff > 0.08;

    const canvas = document.createElement("canvas");
    canvas.width = TARGET_SIZE;
    canvas.height = TARGET_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas image processing is unavailable in this browser.");
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, sx, sy, side, side, 0, 0, TARGET_SIZE, TARGET_SIZE);

    let dataUrl = canvas.toDataURL("image/webp", 0.88);
    if (!dataUrl.startsWith("data:image/webp")) {
      dataUrl = canvas.toDataURL("image/png");
    }

    const { mimeType, base64 } = dataUrlToBase64(dataUrl);
    const sizeBytes = Math.floor((base64.length * 3) / 4);
    if (sizeBytes > MAX_ENCODED_BYTES) {
      throw new Error("Processed logo exceeds 2 MB. Try a simpler image.");
    }

    return {
      mimeType,
      dataBase64: base64,
      previewDataUrl: dataUrl,
      sizeBytes,
      wasCropped,
      sourceWidth: width,
      sourceHeight: height,
    };
  } finally {
    cleanup?.();
  }
}
