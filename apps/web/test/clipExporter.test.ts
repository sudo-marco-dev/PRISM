import { describe, expect, it } from "vitest";
import {
  buildClipFilename,
  clampClipRange,
  computeCoverCropRect,
  MAX_TACTICAL_CLIP_MS,
  MIN_TACTICAL_CLIP_MS,
  pickSupportedClipMimeType,
  resolveClipDimensions,
} from "../src/lib/clipExporter";

describe("clipExporter helpers", () => {
  it("prefers mp4 H.264 when supported, otherwise falls back to webm vp9/vp8", () => {
    expect(pickSupportedClipMimeType((m) => m === "video/mp4;codecs=avc1.42E01E")).toEqual({
      mimeType: "video/mp4;codecs=avc1.42E01E",
      ext: "mp4",
    });
    expect(pickSupportedClipMimeType((m) => m === "video/webm;codecs=vp9")).toEqual({
      mimeType: "video/webm;codecs=vp9",
      ext: "webm",
    });
    expect(pickSupportedClipMimeType(() => false)).toBeNull();
  });

  it("clamps clip start/end inside match bounds and max 60s length", () => {
    const tooLong = clampClipRange(10_000, 120_000, 5_000, 180_000);
    expect(tooLong.startMs).toBe(10_000);
    expect(tooLong.endMs - tooLong.startMs).toBe(MAX_TACTICAL_CLIP_MS);

    const tooShort = clampClipRange(20_000, 20_100, 0, 60_000);
    expect(tooShort.endMs - tooShort.startMs).toBe(MIN_TACTICAL_CLIP_MS);

    const belowFloor = clampClipRange(-5_000, 2_000, 4_000, 60_000);
    expect(belowFloor.startMs).toBe(4_000);
    expect(belowFloor.endMs).toBeGreaterThanOrEqual(4_000 + MIN_TACTICAL_CLIP_MS);
  });

  it("builds sanitized filenames with match clock bounds", () => {
    const name = buildClipFilename({
      mapName: "Firing Range",
      modeLabel: "Hardpoint",
      label: "P2 Break · 3K!",
      startMs: 74_000,
      endMs: 86_000,
      ext: "webm",
    });
    expect(name).toBe("prism-firing-range-hardpoint-p2-break-3k-01m14s-01m26s.webm");
  });

  it("resolves even dimensions and computes aspect-preserving cover crop rectangles", () => {
    expect(resolveClipDimensions("1:1")).toEqual({ width: 960, height: 960 });
    expect(resolveClipDimensions("16:9")).toEqual({ width: 1280, height: 720 });
    expect(resolveClipDimensions("9:16")).toEqual({ width: 720, height: 1280 });

    // Wide 1600x800 canvas cropped to 1:1 square -> keeps center 800x800 without stretching
    const cropWideToSq = computeCoverCropRect(1600, 800, 960, 960);
    expect(cropWideToSq).toEqual({ sx: 400, sy: 0, sw: 800, sh: 800 });

    // Tall 800x1600 canvas cropped to 16:9 -> keeps center 800x450 without stretching
    const cropTallToWide = computeCoverCropRect(800, 1600, 1280, 720);
    expect(cropTallToWide.sx).toBe(0);
    expect(cropTallToWide.sw).toBe(800);
    expect(Math.round(cropTallToWide.sh)).toBe(450);
    expect(Math.round(cropTallToWide.sy)).toBe(575);
  });
});
