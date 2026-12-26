import type { FastifyPluginAsync } from "fastify";
import { getAdminSupabaseClient, isCloudSupabaseEnabled } from "../services/supabase.js";

export interface PublicPrismStatsResponse {
  replaysImported: number;
  teamsCount: number;
  playersTracked: number;
  teams: Array<{ name: string; clanTag: string | null; logoUrl: string | null }>;
  updatedAt: string;
}

const MAX_PUBLIC_TEAMS = 200;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_PER_IP = 60;
const MAX_TRACKED_IPS = 2_000;
const ipHits = new Map<string, { count: number; resetAt: number }>();

function checkPublicStatsRateLimit(ip: string): boolean {
  const now = Date.now();
  if (ipHits.size > MAX_TRACKED_IPS) {
    for (const [k, v] of ipHits) {
      if (v.resetAt <= now) ipHits.delete(k);
    }
    if (ipHits.size > MAX_TRACKED_IPS) {
      const oldestKey = ipHits.keys().next().value;
      if (oldestKey !== undefined) ipHits.delete(oldestKey);
    }
  }
  const entry = ipHits.get(ip);
  if (!entry || entry.resetAt <= now) {
    ipHits.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_LIMIT_MAX_PER_IP) return false;
  entry.count += 1;
  return true;
}

function sanitizeLogoUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512 || !trimmed.startsWith("https://")) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" ? trimmed : null;
  } catch {
    return null;
  }
}

export const publicStatsRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get("/api/public/stats", async (request, reply) => {
    const clientIp = request.ip || "unknown";
    if (!checkPublicStatsRateLimit(clientIp)) {
      return reply.code(429).send({ error: "Too many requests. Please try again shortly." });
    }

    if (!isCloudSupabaseEnabled()) {
      return reply.code(503).send({ error: "Public stats unavailable in local mode" });
    }

    const admin = getAdminSupabaseClient();
    const { data, error } = await admin.rpc("get_prism_public_stats");
    if (error) {
      request.log.error({ err: error }, "get_prism_public_stats failed");
      return reply.code(500).send({ error: "Unable to load public stats" });
    }

    const raw = (data ?? {}) as {
      replaysImported?: unknown;
      teamsCount?: unknown;
      playersTracked?: unknown;
      teams?: unknown;
    };

    const teams = Array.isArray(raw.teams)
      ? raw.teams
          .map((item) => {
            const row = (item ?? {}) as { name?: unknown; clanTag?: unknown; logoUrl?: unknown };
            const name = typeof row.name === "string" ? row.name.trim() : "";
            const clanTag =
              typeof row.clanTag === "string" && row.clanTag.trim() ? row.clanTag.trim() : null;
            const logoUrl = sanitizeLogoUrl(row.logoUrl);
            return name ? { name, clanTag, logoUrl } : null;
          })
          .filter((t): t is { name: string; clanTag: string | null; logoUrl: string | null } => t !== null)
          .slice(0, MAX_PUBLIC_TEAMS)
      : [];

    const payload: PublicPrismStatsResponse = {
      replaysImported: Number.isFinite(Number(raw.replaysImported)) ? Math.max(0, Number(raw.replaysImported)) : 0,
      teamsCount: Number.isFinite(Number(raw.teamsCount)) ? Math.max(0, Number(raw.teamsCount)) : teams.length,
      playersTracked: Number.isFinite(Number(raw.playersTracked)) ? Math.max(0, Number(raw.playersTracked)) : 0,
      teams,
      updatedAt: new Date().toISOString(),
    };

    reply.header("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
    return payload;
  });
};
