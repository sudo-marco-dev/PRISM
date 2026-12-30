import { describe, expect, it } from "vitest";
import {
  buildClipFilename,
  clampClipRange,
  MAX_TACTICAL_CLIP_MS,
  MIN_TACTICAL_CLIP_MS,
  pickSupportedClipMimeType,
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
});
