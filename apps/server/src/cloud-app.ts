import Fastify, { type FastifyInstance } from "fastify";
import { ZodError } from "zod";
import { ReplayDecodeError } from "@codm/replay-parser";
import { cloudCompatAnalyticsRoutes } from "./routes/cloud-compat-analytics.js";
import { cloudCompatRoutes } from "./routes/cloud-compat.js";
import { cloudReplaysRoutes } from "./routes/cloud-replays.js";
import { publicStatsRoutes } from "./routes/public-stats.js";
import { teamApplicationsRoutes } from "./routes/team-applications.js";
import { teamsRoutes } from "./routes/teams.js";
import { isCloudSupabaseEnabled } from "./services/supabase.js";

const DEFAULT_ALLOWED_ORIGINS = new Set([
  "https://prism-codm.vercel.app",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);

function resolveAllowedOrigin(rawOrigin: unknown): string | null {
  if (typeof rawOrigin !== "string" || !rawOrigin.trim()) return null;
  const origin = rawOrigin.trim().replace(/\/+$/, "");
  if (DEFAULT_ALLOWED_ORIGINS.has(origin)) return origin;
  const vercelOrigins = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL]
    .filter((v): v is string => Boolean(v && v.trim()))
    .map((v) => `https://${v.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "")}`);
  if (vercelOrigins.includes(origin)) return origin;
  const extra = (process.env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  if (extra.includes(origin)) return origin;
  // Allow Vercel git-branch preview deploys strictly scoped to sudo-marco-dev's prism-codm project
  if (/^https:\/\/prism-codm-git-[a-z0-9-]+-sudo-marco-dev\.vercel\.app$/i.test(origin)) {
    return origin;
  }
  return null;
}

/**
 * Serverless Fastify application for Vercel Fluid Compute (`api/index.ts`).
 * Uses 100% Supabase Postgres + Storage with ZERO local SQLite or filesystem dependency.
 */
export async function buildCloudServer(): Promise<FastifyInstance> {
  const app = Fastify({
    bodyLimit: 4 * 1024 * 1024, // Raw .bin files bypass Vercel via signed Storage URLs
    logger: false,
  });

  app.addHook("onRequest", async (request, reply) => {
    const allowedOrigin = resolveAllowedOrigin(request.headers.origin);
    if (allowedOrigin) {
      reply.header("Access-Control-Allow-Origin", allowedOrigin);
      reply.header("Vary", "Origin");
    }
    reply.header("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    reply.header("Access-Control-Allow-Headers", "Content-Type,X-Filename,Authorization,X-Team-Id");
    reply.header("X-Content-Type-Options", "nosniff");
    if (request.method === "OPTIONS") {
      return reply.code(204).send();
    }
  });

  app.setErrorHandler((err, _request, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: "Validation error", issues: err.issues });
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
        ? (err as { statusCode: number }).statusCode >= 400
          ? (err as { statusCode: number }).statusCode
          : 500
        : 500;
    if (statusCode >= 500) {
      console.error("[cloud-server] unhandled error:", err);
      return reply.code(statusCode).send({ error: "Internal server error" });
    }
    return reply.code(statusCode).send({
      error: err instanceof Error ? err.message : String(err),
    });
  });

  app.get("/api/health", async () => ({
    ok: true,
    brand: "PRISM",
    runtime: "cloud",
    cloudEnabled: isCloudSupabaseEnabled(),
    dbReady: isCloudSupabaseEnabled(),
  }));

  await app.register(publicStatsRoutes);
  await app.register(teamsRoutes);
  await app.register(teamApplicationsRoutes);
  await app.register(cloudReplaysRoutes);
  await app.register(cloudCompatRoutes);
  await app.register(cloudCompatAnalyticsRoutes);

  await app.ready();
  return app;
}
