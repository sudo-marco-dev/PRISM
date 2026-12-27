import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { DriveRemoteFile, DriveRunner } from "../types.js";

const execFileAsync = promisify(execFile);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? `${err.message} ${String((err as { stderr?: unknown }).stderr ?? "")}` : String(err);
  return /rateLimitExceeded|RATE_LIMIT_EXCEEDED|Quota exceeded/i.test(msg);
}

const SAFE_DRIVE_ID_RE = /^[A-Za-z0-9_-]{10,128}$/;
const MAX_DRIVE_FILE_BYTES = 50 * 1024 * 1024;

function assertSafeDriveId(rawId: string, label: string): string {
  const trimmed = rawId.trim();
  if (!SAFE_DRIVE_ID_RE.test(trimmed)) {
    throw new Error(`Invalid Google Drive ${label}`);
  }
  return trimmed;
}

export class DefaultDriveRunner implements DriveRunner {
  private readonly gdriveBin: string;

  constructor(gdriveBin = "gdrive") {
    this.gdriveBin = gdriveBin;
  }

  private async runWithRetry(args: string[], timeoutMs: number): Promise<string> {
    let lastErr: unknown;
    const retryDelaysMs = [5_000, 15_000, 25_000];
    for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
      try {
        const { stdout } = await execFileAsync(this.gdriveBin, args, {
          timeout: timeoutMs,
          maxBuffer: 8 * 1024 * 1024,
        });
        return stdout;
      } catch (err) {
        lastErr = err;
        if (!isRateLimitError(err) || attempt === retryDelaysMs.length) {
          throw err;
        }
        await sleep(retryDelaysMs[attempt]);
      }
    }
    throw lastErr;
  }

  async listBinFiles(folderId: string): Promise<DriveRemoteFile[]> {
    const safeFolderId = assertSafeDriveId(folderId, "folderId");
    const stdout = await this.runWithRetry(
      ["readonly", "ls", "--max", "200", "--json", "--", safeFolderId],
      30_000,
    );

    const parsed = JSON.parse(stdout) as Array<{
      id?: string;
      name?: string;
      mimeType?: string;
      size?: string | number;
    }>;

    const files: DriveRemoteFile[] = [];
    for (const item of parsed) {
      if (!item.id || !item.name) continue;
      if (!item.name.toLowerCase().endsWith(".bin")) continue;
      if (!SAFE_DRIVE_ID_RE.test(item.id.trim())) continue;
      const parsedSize =
        typeof item.size === "number"
          ? item.size
          : typeof item.size === "string" && item.size.trim().length > 0
            ? Number(item.size)
            : undefined;
      files.push({
        id: item.id.trim(),
        name: item.name,
        mimeType: item.mimeType,
        sizeBytes: Number.isFinite(parsedSize) ? parsedSize : undefined,
      });
    }
    return files;
  }

  async downloadFile(fileId: string): Promise<Uint8Array> {
    const safeFileId = assertSafeDriveId(fileId, "fileId");
    // Pace consecutive downloads gently to respect Drive API per-minute quotas
    await sleep(500);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codm-gdrive-dl-"));
    const resolvedTmp = path.resolve(tmpDir);
    const outPath = path.resolve(resolvedTmp, `${safeFileId}.bin`);
    if (!outPath.startsWith(resolvedTmp + path.sep)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      throw new Error("Invalid Drive download target path");
    }
    try {
      await this.runWithRetry(
        ["readonly", "download", "--out", outPath, "--", safeFileId],
        90_000,
      );
      if (!fs.existsSync(outPath)) {
        throw new Error(`gdrive download produced no file for id ${safeFileId}`);
      }
      const stat = fs.statSync(outPath);
      if (stat.size > MAX_DRIVE_FILE_BYTES) {
        throw new Error(`gdrive file exceeds ${MAX_DRIVE_FILE_BYTES} byte limit`);
      }
      const buf = fs.readFileSync(outPath);
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
}
