import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import type { MatchReplayV1 } from "@codm/replay-parser";
import { decodeCrepV1, encodeCrepV1 } from "@codm/replay-parser/crep";

const MAX_CREP_DECOMPRESSED_BYTES = 64 * 1024 * 1024;
const SAFE_CREP_ID_RE = /^[A-Za-z0-9._-]{1,128}$/;

export function getCrepFilePath(dataDir: string, id: string): string {
  const safeId = String(id ?? "").trim();
  if (!SAFE_CREP_ID_RE.test(safeId) || safeId.includes("..")) {
    throw new Error(`Invalid replay ID for .crep path: ${id}`);
  }
  const baseDir = path.resolve(dataDir, "parsed");
  const target = path.resolve(baseDir, `${safeId}.crep`);
  if (!target.startsWith(baseDir + path.sep)) {
    throw new Error(`Replay .crep path escapes parsed directory: ${id}`);
  }
  return target;
}

export function saveCrepFile(dataDir: string, id: string, replay: MatchReplayV1): string {
  const targetPath = getCrepFilePath(dataDir, id);
  return saveCrepToPath(targetPath, replay);
}

export function saveCrepToPath(crepPath: string, replay: MatchReplayV1): string {
  const dir = path.dirname(crepPath);
  fs.mkdirSync(dir, { recursive: true });
  const encoded = encodeCrepV1(replay, (raw) =>
    new Uint8Array(zlib.gzipSync(raw, { level: 6 })),
  );
  const tmpPath = `${crepPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, encoded);
  fs.renameSync(tmpPath, crepPath);
  return crepPath;
}

export function loadCrepFile(crepPath: string): MatchReplayV1 {
  const bytes = fs.readFileSync(crepPath);
  return decodeCrepV1(
    new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    (compressed) =>
      new Uint8Array(zlib.gunzipSync(compressed, { maxOutputLength: MAX_CREP_DECOMPRESSED_BYTES })),
  );
}

export function deleteCrepFile(crepPath: string | null | undefined): void {
  if (!crepPath) return;
  try {
    if (fs.existsSync(crepPath)) {
      fs.unlinkSync(crepPath);
    }
  } catch {
    // Best-effort cleanup
  }
}
