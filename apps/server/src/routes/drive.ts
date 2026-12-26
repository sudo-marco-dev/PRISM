import fs from "node:fs";
import path from "node:path";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import type { AppDatabase } from "../db.js";
import { DefaultDriveRunner } from "../services/drive-runner.js";
import { parseBuffersParallel } from "../services/parse-worker.js";
import { computeSha256Hex, ingestParsedReplay } from "../services/replay-ingest.js";
import type { DriveRunner, ReplaySummary } from "../types.js";

const DRIVE_FOLDER_ID_RE = /^[a-zA-Z0-9_-]{10,128}$/;

function getConfiguredDriveFolderId(): string {
  return (process.env.PRISM_DRIVE_FOLDER_ID ?? process.env.GAL_DRIVE_FOLDER_ID ?? "").trim();
}

export const DRIVE_FOLDER_ID = getConfiguredDriveFolderId();
export const DRIVE_FOLDER_URL = DRIVE_FOLDER_ID
  ? `https://drive.google.com/drive/folders/${DRIVE_FOLDER_ID}`
  : "";

export interface DriveRouteDeps {
  db: AppDatabase;
  dataDir: string;
  samplesDir: string;
  driveRunner?: DriveRunner;
}

const importLocalBodySchema = z
  .object({
    dir: z.string().min(1).optional(),
    scrimId: z.string().min(1).nullable().optional(),
    teamTag: z.string().trim().max(80).nullable().optional(),
    region: z.enum(["garena", "global"]).optional(),
    filenames: z.array(z.string().min(1)).optional(),
    recursive: z.boolean().optional().default(true),
  })
  .optional()
  .default({});

export function extractDriveFolderId(rawInput: string): string {
  const trimmed = rawInput.trim();
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch) return folderMatch[1];
  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParamMatch) return idParamMatch[1];
  return trimmed;
}

function isWithinRoots(candidateRealPath: string, realRoots: string[]): boolean {
  return realRoots.some(
    (root) => candidateRealPath === root || candidateRealPath.startsWith(root + path.sep),
  );
}

function resolveAllowedRealRoots(samplesDir: string, dataDir: string): string[] {
  const extraRoots = (process.env.GAL_ALLOWED_IMPORT_DIRS ?? "")
    .split(/[;,]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const candidates = [
    path.resolve(samplesDir),
    path.resolve(dataDir),
    ...extraRoots.map((r) => path.resolve(r)),
  ];
  const realRoots: string[] = [];
  for (const dir of candidates) {
    try {
      realRoots.push(fs.realpathSync(dir));
    } catch {
      realRoots.push(dir);
    }
  }
  return realRoots;
}

function listBinFilesInDir(
  dirPath: string,
  realRoots: string[],
  recursive = true,
  rootDir = dirPath,
): Array<{ filename: string; fullPath: string; sizeBytes: number }> {
  if (!fs.existsSync(dirPath)) return [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const results: Array<{ filename: string; fullPath: string; sizeBytes: number }> = [];
  for (const e of entries) {
    const fullPath = path.join(dirPath, e.name);
    let realPath: string;
    try {
      realPath = fs.realpathSync(fullPath);
    } catch {
      continue;
    }
    // Reject symlinks or entries resolving outside allowed roots.
    if (!isWithinRoots(realPath, realRoots)) continue;

    let stat: fs.Stats;
    try {
      stat = fs.statSync(realPath);
    } catch {
      continue;
    }
    if (stat.isDirectory()) {
      if (recursive && !e.isSymbolicLink()) {
        results.push(...listBinFilesInDir(realPath, realRoots, true, rootDir));
      }
      continue;
    }
    if (stat.isFile() && e.name.toLowerCase().endsWith(".bin")) {
      const rel = path.relative(rootDir, fullPath).split(path.sep).join("/");
      results.push({ filename: rel || e.name, fullPath: realPath, sizeBytes: stat.size });
    }
  }
  return results.sort((a, b) => a.filename.localeCompare(b.filename));
}

export const driveRoutes: FastifyPluginAsync<DriveRouteDeps> = async (fastify, opts) => {
  const { db, dataDir, samplesDir } = opts;
  const driveRunner = opts.driveRunner ?? new DefaultDriveRunner();

  fastify.get("/api/drive/status", async () => {
    const configuredId = getConfiguredDriveFolderId();
    const resolvedSamples = path.resolve(samplesDir);
    const realRoots = resolveAllowedRealRoots(samplesDir, dataDir);
    return {
      folderId: configuredId || null,
      folderUrl: configuredId ? `https://drive.google.com/drive/folders/${configuredId}` : null,
      localSamplesDir: path.basename(resolvedSamples),
      exists: fs.existsSync(resolvedSamples),
      availableFiles: listBinFilesInDir(resolvedSamples, realRoots, true).map(({ filename, sizeBytes }) => ({
        filename,
        sizeBytes,
      })),
    };
  });

  fastify.post("/api/drive/import-local", async (request, reply) => {
    const body = importLocalBodySchema.parse(request.body);
    const targetDir = body.dir ? path.resolve(body.dir) : path.resolve(samplesDir);
    const realRoots = resolveAllowedRealRoots(samplesDir, dataDir);

    if (!fs.existsSync(targetDir)) {
      return reply.code(400).send({ error: "Directory does not exist" });
    }
    let realTargetDir: string;
    try {
      realTargetDir = fs.realpathSync(targetDir);
    } catch {
      return reply.code(400).send({ error: "Directory is not accessible" });
    }
    if (!isWithinRoots(realTargetDir, realRoots)) {
      return reply.code(403).send({
        error: "Directory is outside allowed import roots (samples/, data/, or GAL_ALLOWED_IMPORT_DIRS)",
      });
    }
    if (!fs.statSync(realTargetDir).isDirectory()) {
      return reply.code(400).send({ error: "Target path is not a directory" });
    }

    const scrimId = body.scrimId ?? null;
    if (scrimId && !db.getScrimById(scrimId)) {
      return reply.code(400).send({ error: `Unknown scrimId: ${scrimId}` });
    }

    let files = listBinFilesInDir(realTargetDir, realRoots, body.recursive, realTargetDir);
    if (body.filenames && body.filenames.length > 0) {
      const wantedNormalized = new Set(
        body.filenames.map((f) => path.posix.normalize(f.replace(/\\/g, "/")).replace(/^\.\//, "")),
      );
      files = files.filter((f) => {
        const relNorm = path.posix.normalize(f.filename.replace(/\\/g, "/"));
        return wantedNormalized.has(relNorm) || (!relNorm.includes("/") && wantedNormalized.has(path.basename(relNorm)));
      });
    }

    const MAX_IMPORT_FILES = 200;
    const MAX_IMPORT_BYTES = 256 * 1024 * 1024;
    let totalBytes = 0;

    let imported = 0;
    let merged = 0;
    let duplicates = 0;
    const replays: ReplaySummary[] = [];
    const errors: Array<{ file: string; error: string }> = [];

    const pending: Array<{
      filename: string;
      relName: string;
      buffer: Uint8Array;
      sha256: string;
    }> = [];

    for (const file of files.slice(0, MAX_IMPORT_FILES)) {
      const fullPath = file.fullPath;
      const baseName = path.basename(file.filename);
      try {
        // Re-verify realpath before reading in case of concurrent symlink swap.
        const realFile = fs.realpathSync(fullPath);
        if (!isWithinRoots(realFile, realRoots)) {
          errors.push({ file: file.filename, error: "File resolves outside allowed import roots" });
          continue;
        }
        const st = fs.statSync(realFile);
        if (totalBytes + st.size > MAX_IMPORT_BYTES) {
          errors.push({ file: file.filename, error: "Batch exceeds 256 MB RAM safety limit" });
          break;
        }
        const buf = fs.readFileSync(realFile);
        totalBytes += buf.byteLength;
        const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
        const sha256 = computeSha256Hex(bytes);
        const existing = db.findReplayBySha256(sha256);
        if (existing) {
          duplicates++;
          replays.push(existing.summary);
        } else {
          pending.push({
            filename: baseName,
            relName: file.filename,
            buffer: bytes,
            sha256,
          });
        }
      } catch (err) {
        errors.push({
          file: file.filename,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (pending.length > 0) {
      const parsedResults = await parseBuffersParallel(
        pending.map((item, idx) => ({
          id: String(idx),
          buffer: item.buffer,
          region: body.region,
        })),
      );

      for (let i = 0; i < pending.length; i++) {
        const item = pending[i];
        const parsedRes = parsedResults[i];
        if (!parsedRes?.replay || parsedRes.error) {
          errors.push({
            file: item.relName,
            error: parsedRes?.error ?? "Unknown parse error",
          });
          continue;
        }
        try {
          const res = ingestParsedReplay(db, dataDir, item.buffer, parsedRes.replay, {
            filename: item.filename,
            scrimId,
            teamTag: body.teamTag?.trim() || null,
            region: body.region,
            sha256: item.sha256,
          });
          if (res.duplicate) {
            duplicates++;
          } else if (res.merged) {
            merged++;
          } else {
            imported++;
          }
          replays.push(res.summary);
        } catch (err) {
          errors.push({
            file: item.relName,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }

    const configuredId = getConfiguredDriveFolderId();
    return {
      folderId: configuredId || null,
      folderUrl: configuredId ? `https://drive.google.com/drive/folders/${configuredId}` : null,
      dir: path.basename(realTargetDir),
      found: files.length,
      imported,
      merged,
      duplicates,
      errors,
      replays,
    };
  });

  fastify.post("/api/drive/sync", async (request, reply) => {
    const body = z
      .object({
        folderId: z.string().min(1).optional(),
        scrimId: z.string().min(1).nullable().optional(),
        teamTag: z.string().trim().max(80).nullable().optional(),
        region: z.enum(["garena", "global"]).optional(),
        filenames: z.array(z.string().min(1)).optional(),
        limit: z.coerce.number().int().min(1).max(200).optional(),
      })
      .optional()
      .default({})
      .parse(request.body);

    const configuredId = getConfiguredDriveFolderId();
    const rawFolderId = body.folderId ? extractDriveFolderId(body.folderId) : configuredId;
    if (!rawFolderId || !DRIVE_FOLDER_ID_RE.test(rawFolderId)) {
      return reply.code(400).send({
        error: rawFolderId
          ? "Invalid Google Drive folder ID format"
          : "No Google Drive folder ID configured. Pass a folder URL/ID or set PRISM_DRIVE_FOLDER_ID.",
      });
    }
    const folderId = rawFolderId;
    const scrimId = body.scrimId ?? null;
    if (scrimId && !db.getScrimById(scrimId)) {
      return reply.code(400).send({ error: `Unknown scrimId: ${scrimId}` });
    }

    let remoteFiles;
    try {
      remoteFiles = await driveRunner.listBinFiles(folderId);
    } catch (err) {
      return reply.code(503).send({
        error: err instanceof Error ? err.message : String(err),
        hint: "Ensure Google Drive CLI ('gdrive') is authenticated, or pull .bin files locally and call POST /api/drive/import-local.",
      });
    }

    if (body.filenames && body.filenames.length > 0) {
      const wanted = new Set(body.filenames.map((f) => path.basename(f)));
      remoteFiles = remoteFiles.filter((f) => wanted.has(f.name));
    }
    if (body.limit !== undefined) {
      remoteFiles = remoteFiles.slice(0, body.limit);
    }

    let imported = 0;
    let merged = 0;
    let duplicates = 0;
    const replays: ReplaySummary[] = [];
    const errors: Array<{ file: string; error: string }> = [];

    const pending: Array<{
      filename: string;
      buffer: Uint8Array;
      sha256: string;
    }> = [];

    for (const file of remoteFiles) {
      try {
        const bytes = await driveRunner.downloadFile(file.id);
        const sha256 = computeSha256Hex(bytes);
        const existing = db.findReplayBySha256(sha256);
        if (existing) {
          duplicates++;
          replays.push(existing.summary);
        } else {
          pending.push({
            filename: file.name,
            buffer: bytes,
            sha256,
          });
        }
      } catch (err) {
        errors.push({
          file: file.name,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (pending.length > 0) {
      const parsedResults = await parseBuffersParallel(
        pending.map((item, idx) => ({
          id: String(idx),
          buffer: item.buffer,
          region: body.region,
        })),
      );

      for (let i = 0; i < pending.length; i++) {
        const item = pending[i];
        const parsedRes = parsedResults[i];
        if (!parsedRes?.replay || parsedRes.error) {
          errors.push({
            file: item.filename,
            error: parsedRes?.error ?? "Unknown parse error",
          });
          continue;
        }
        try {
          const res = ingestParsedReplay(db, dataDir, item.buffer, parsedRes.replay, {
            filename: item.filename,
            scrimId,
            teamTag: body.teamTag?.trim() || null,
            region: body.region,
            sha256: item.sha256,
          });
          if (res.duplicate) {
            duplicates++;
          } else if (res.merged) {
            merged++;
          } else {
            imported++;
          }
          replays.push(res.summary);
        } catch (err) {
          errors.push({
            file: item.filename,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }

    return {
      folderId,
      folderUrl: `https://drive.google.com/drive/folders/${folderId}`,
      found: remoteFiles.length,
      imported,
      merged,
      duplicates,
      errors,
      replays,
    };
  });
};
