import path from "node:path";
import { fileURLToPath } from "node:url";
import multipart from "@fastify/multipart";
import Fastify, { type FastifyInstance } from "fastify";
import { ZodError } from "zod";
import { ReplayDecodeError } from "@codm/replay-parser";
import { AppDatabase } from "./db.js";
import { adbRoutes } from "./routes/adb.js";
import { analyticsRoutes } from "./routes/analytics.js";
import { annotationsRoutes } from "./routes/annotations.js";
import { cloudReplaysRoutes } from "./routes/cloud-replays.js";
import { developmentRoutes } from "./routes/development.js";
import { driveRoutes } from "./routes/drive.js";
import { mapsRoutes } from "./routes/maps.js";
import { replaysRoutes } from "./routes/replays.js";
import { scrimsRoutes } from "./routes/scrims.js";
import { teamsRoutes } from "./routes/teams.js";
import { DefaultAdbRunner } from "./services/adb-runner.js";
import { DefaultDriveRunner } from "./services/drive-runner.js";
import { closeCloudConnections, isCloudSupabaseEnabled } from "./services/supabase.js";
import type { ServerOptions } from "./types.js";

const MAX_BODY_BYTES = 50 * 1024 * 1024; // 50 MiB per file / single upload
const MAX_BULK_BODY_BYTES = 128 * 1024 * 1024; // 128 MiB for local bulk multipart batches
const MAX_BULK_FILES = 200;

const LOCAL_LOOPBACK_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[\:\:1\])(:\d{1,5})?$/i;

function resolveLocalAllowedOrigin(rawOrigin: unknown): string | null {
  if (typeof rawOrigin !== "string" || !rawOrigin.trim()) return null;
  const origin = rawOrigin.trim().replace(/\/+$/, "");
  if (LOCAL_LOOPBACK_ORIGIN_RE.test(origin)) return origin;
  const extra = (process.env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  if (extra.includes(origin)) return origin;
  return null;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT_DIR = path.resolve(__dirname, "../../..");

export interface ServerInstance extends FastifyInstance {
  db: AppDatabase;
}

export async function buildServer(opts: ServerOptions = {}): Promise<ServerInstance> {
  const dataDir = opts.dataDir ?? path.resolve(DEFAULT_ROOT_DIR, "data");
  const dbPath = opts.dbPath ?? path.join(dataDir, "codm-analytics.db");
  const samplesDir = opts.samplesDir ?? path.resolve(DEFAULT_ROOT_DIR, "samples", "raw_replays");
  const adbRunner = opts.adbRunner ?? new DefaultAdbRunner();
  const driveRunner = opts.driveRunner ?? new DefaultDriveRunner();

  const db = new AppDatabase(dbPath);

  const app = Fastify({
    bodyLimit: MAX_BULK_BODY_BYTES,
    logger: false,
  }) as unknown as ServerInstance;

  app.decorate("db", db);

  await app.register(multipart, {
    limits: {
      fileSize: MAX_BODY_BYTES,
      files: MAX_BULK_FILES,
    },
  });

  app.addContentTypeParser(
    ["application/octet-stream", "image/png", "image/jpeg", "image/webp"],
    { parseAs: "buffer", bodyLimit: MAX_BODY_BYTES },
    (_request, payload, done) => {
      done(null, payload);
    },
  );

  // Strict loopback-only CORS & cross-origin mutation guard for local server
  app.addHook("onRequest", async (request, reply) => {
    const rawOrigin = request.headers.origin;
    const allowedOrigin = resolveLocalAllowedOrigin(rawOrigin);
    if (allowedOrigin) {
      reply.header("Access-Control-Allow-Origin", allowedOrigin);
      reply.header("Vary", "Origin");
    }
    reply.header("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    reply.header("Access-Control-Allow-Headers", "Content-Type,X-Filename,Authorization,X-Team-Id");
    reply.header("X-Content-Type-Options", "nosniff");
    if (request.method === "OPTIONS") {
      return reply.code(rawOrigin && !allowedOrigin ? 403 : 204).send();
    }
    if (
      rawOrigin &&
      !allowedOrigin &&
      request.method !== "GET" &&
      request.method !== "HEAD"
    ) {
      return reply.code(403).send({ error: "Cross-origin requests are blocked on local PRISM server" });
    }
  });

  app.setErrorHandler((err, _request, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({
        error: "Validation error",
        issues: err.issues,
      });
    }
    if (err instanceof ReplayDecodeError) {
      const status = err.code === "REPLAY_QUALITY_REJECTED" ? 422 : 400;
      return reply.code(status).send({
        error: err.message,
        code: err.code,
        ...(err.reasons ? { reasons: err.reasons } : {}),
      });
    }
    const statusCode =
      typeof (err as { statusCode?: unknown }).statusCode === "number"
        ? ((err as { statusCode: number }).statusCode >= 400
            ? (err as { statusCode: number }).statusCode
            : 500)
        : 500;
    if (statusCode >= 500) {
      console.error("[local-server] unhandled error:", err);
      return reply.code(statusCode).send({ error: "Internal server error" });
    }
    return reply.code(statusCode).send({
      error: err instanceof Error ? err.message : String(err),
    });
  });

  app.addHook("onClose", async () => {
    await closeCloudConnections();
    db.close();
  });

  app.get("/api/health", async () => ({
    ok: true,
    brand: "PRISM",
    runtime: process.env.VERCEL ? "cloud" : "local",
    cloudEnabled: isCloudSupabaseEnabled(),
    dbReady: db.isReady(),
  }));

  await app.register(teamsRoutes);
  await app.register(cloudReplaysRoutes);
  await app.register(replaysRoutes, { db, dataDir });
  await app.register(scrimsRoutes, { db });
  await app.register(analyticsRoutes, { db });
  await app.register(mapsRoutes, { db, dataDir });
  await app.register(annotationsRoutes, { db });
  await app.register(adbRoutes, { db, dataDir, adbRunner });
  await app.register(driveRoutes, { db, dataDir, samplesDir, driveRunner });
  await app.register(developmentRoutes, { db });

  return app;
}
