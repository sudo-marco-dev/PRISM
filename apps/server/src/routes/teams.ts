import crypto from "node:crypto";
import multipart from "@fastify/multipart";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { recordTeamAuditLog, type AuditAction } from "../services/audit-log.js";
import {
  DEFAULT_RESULTS_HEADER_TEMPLATE,
  discordEmbedPayloadSchema,
  isValidPngBuffer,
  maskDiscordWebhookUrl,
  MAX_DISCORD_MULTIPART_FILES,
  MAX_DISCORD_MULTIPART_TOTAL_BYTES,
  MAX_DISCORD_PNG_BYTES,
  postDiscordWebhookEmbed,
  postDiscordWebhookMultipart,
  validateDiscordWebhookUrl,
} from "../services/discord-webhook.js";
import { decodeAndValidateTeamLogo } from "../services/team-logo.js";
import {
  getAdminSupabaseClient,
  isCloudSupabaseEnabled,
  verifySupabaseRequestUser,
} from "../services/supabase.js";

const TEAM_LOGOS_BUCKET = "team-logos";
const PAGE_SIZE = 1000;
const EMAIL_REDACTION_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

const createTeamSchema = z.object({
  name: z.string().trim().min(2).max(100),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/),
});

const createInviteSchema = z.object({
  role: z.enum(["captain", "coach", "player"]).default("player"),
  maxUses: z.number().int().min(1).max(100).nullable().optional(),
  expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
  codePrefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,12}$/).optional(),
});

const updateSettingsSchema = z.object({
  retainRawBinArchive: z.boolean(),
});

const uploadTeamLogoSchema = z.object({
  mimeType: z.enum(["image/png", "image/jpeg", "image/webp"]),
  dataBase64: z.string().min(1).max(3_000_000),
});

function generateInviteCode(prefix: string): string {
  const token = crypto.randomBytes(8).toString("hex").toUpperCase();
  return `${prefix}-${token.slice(0, 4)}-${token.slice(4, 8)}-${token.slice(8, 12)}-${token.slice(12, 16)}`;
}

function maskInviteCode(code: string): string {
  const parts = code.split("-");
  if (parts.length >= 2) {
    return `${parts[0]}-****-${parts[parts.length - 1]}`;
  }
  return `****-${code.slice(-4)}`;
}

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function sanitizeAuditSummary(summary: string, isPlatformAdmin: boolean): string {
  if (isPlatformAdmin) return summary;
  return summary
    .replace(EMAIL_REDACTION_RE, "[redacted]")
    .replace(/\b([A-Z0-9]{2,12})-([A-F0-9]{4}(?:-[A-F0-9]{4}){1,3})\b/g, (_m, prefix: string, body: string) => {
      const segs = body.split("-");
      return `${prefix}-****-${segs[segs.length - 1]}`;
    });
}

function sanitizeAuditMetadata(
  meta: Record<string, unknown> | null | undefined,
  isPlatformAdmin: boolean,
): Record<string, unknown> {
  if (!meta || typeof meta !== "object") return {};
  if (isPlatformAdmin) return meta;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    const lower = k.toLowerCase();
    if (lower.includes("email")) continue;
    if (lower === "code" && typeof v === "string") {
      out.codeHint = maskInviteCode(v);
      continue;
    }
    out[k] = v;
  }
  return out;
}

async function fetchAllRows<T>(
  queryPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await queryPage(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return rows;
}

async function listAllBucketPaths(
  admin: ReturnType<typeof getAdminSupabaseClient>,
  bucket: string,
  prefix: string,
): Promise<string[]> {
  const paths: string[] = [];
  const pageSize = 100;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: pageSize, offset });
    if (error || !data || data.length === 0) break;
    for (const obj of data) {
      if (obj.name) paths.push(`${prefix}/${obj.name}`);
    }
    if (data.length < pageSize) break;
  }
  return paths;
}

function isUniqueConflict(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return err.code === "23505" || /duplicate key|unique constraint/i.test(err.message ?? "");
}

async function insertInviteWithRetry(
  admin: ReturnType<typeof getAdminSupabaseClient>,
  prefix: string,
  payload: {
    team_id: string;
    role: "captain" | "coach" | "player";
    max_uses: number | null;
    expires_at?: string | null;
    created_by: string;
  },
) {
  let lastError: { message: string; code?: string } | null = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateInviteCode(prefix);
    const { data, error } = await admin
      .from("team_invites")
      .insert({ ...payload, code })
      .select("id, team_id, code, role, max_uses, uses_count, expires_at, revoked, created_at")
      .single();
    if (!error && data) return { invite: data, error: null };
    lastError = error;
    if (!isUniqueConflict(error)) break;
  }
  return { invite: null, error: lastError };
}

async function countTeamCaptains(
  admin: ReturnType<typeof getAdminSupabaseClient>,
  teamId: string,
): Promise<{ count: number; error: { message: string } | null }> {
  const { count, error } = await admin
    .from("team_members")
    .select("user_id", { count: "exact", head: true })
    .eq("team_id", teamId)
    .eq("role", "captain");
  return { count: count ?? 0, error };
}

const updateDiscordWebhookSchema = z.object({
  webhookUrl: z.string().nullable().optional(),
  autoPostImports: z.boolean().optional(),
  resultsWebhookUrl: z.string().nullable().optional(),
  resultsAutoPost: z.boolean().optional(),
  resultsTemplate: z.string().trim().max(600).nullable().optional(),
  resultsDefaultTier: z.string().trim().max(60).nullable().optional(),
});

const prepareDiscordResultsSchema = z.object({
  matchIds: z.array(z.string().uuid()).min(1).max(40),
});

const postDiscordResultsMetadataSchema = z.object({
  matchIds: z.array(z.string().uuid()).min(1).max(30),
  opponent: z.string().trim().max(120).optional().nullable(),
  tier: z.string().trim().max(60).optional().nullable(),
  formatLabel: z.string().trim().max(40).optional().nullable(),
  seriesResult: z.string().trim().max(24).optional().nullable(),
  content: z.string().trim().min(1).max(1900),
  forceRepost: z.boolean().optional(),
});

interface ResultsMatchPlayerRow {
  playerUid: string;
  ign: string;
  team: 0 | 1;
  isBot: boolean;
  isSpectator: boolean;
  kills: number;
  deaths: number;
  assists: number;
  score: number;
  damage: number;
  objectiveTicks: number;
  hillTimeSec: number | null;
  firstBloods: number;
  matchRating: number | null;
  clan: string | null;
}

interface ResultsMatchScoreboard {
  matchId: string;
  scrimId: string | null;
  scrimName: string | null;
  scrimOpponent: string | null;
  mapName: string;
  mode: string;
  recordedAt: number;
  durationMs: number;
  focusTeam: 0 | 1;
  finalScore: [number, number];
  alreadyPostedAt: string | null;
  players: ResultsMatchPlayerRow[];
}

function isMissingTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  return err?.code === "42P01" || err?.code === "PGRST205";
}

function isMissingColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  return err?.code === "42703" || err?.code === "PGRST204";
}

function isMissingSchemaError(err: { code?: string; message?: string } | null | undefined): boolean {
  return isMissingTableError(err) || isMissingColumnError(err);
}

function resolveResultsTemplate(raw: unknown): string {
  return typeof raw === "string" && raw.trim().length > 0
    ? raw
    : DEFAULT_RESULTS_HEADER_TEMPLATE;
}

function toEpochMs(raw: unknown, fallback?: unknown): number {
  const parseOne = (val: unknown): number => {
    if (typeof val === "number") {
      if (!Number.isFinite(val) || val <= 0) return 0;
      return val < 1e11 ? Math.round(val * 1000) : Math.round(val);
    }
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (!trimmed) return 0;
      if (/^\d+(\.\d+)?$/.test(trimmed)) {
        const n = Number(trimmed);
        if (!Number.isFinite(n) || n <= 0) return 0;
        return n < 1e11 ? Math.round(n * 1000) : Math.round(n);
      }
      const parsed = Date.parse(trimmed);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    }
    return 0;
  };
  return parseOne(raw) || parseOne(fallback);
}

function buildDiscordWebhookStatusResponse(row?: {
  discord_webhook_url?: unknown;
  discord_auto_post_imports?: unknown;
  discord_results_webhook_url?: unknown;
  discord_results_auto_post?: unknown;
  discord_results_template?: unknown;
  discord_results_default_tier?: unknown;
  updated_at?: unknown;
} | null) {
  const rawUrl = typeof row?.discord_webhook_url === "string" ? row.discord_webhook_url : null;
  const rawResultsUrl =
    typeof row?.discord_results_webhook_url === "string" ? row.discord_results_webhook_url : null;
  const rawDefaultTier =
    typeof row?.discord_results_default_tier === "string" && row.discord_results_default_tier.trim()
      ? row.discord_results_default_tier.trim()
      : null;

  return {
    configured: Boolean(rawUrl),
    maskedUrl: maskDiscordWebhookUrl(rawUrl),
    autoPostImports: Boolean(row?.discord_auto_post_imports),
    resultsConfigured: Boolean(rawResultsUrl),
    resultsMaskedUrl: maskDiscordWebhookUrl(rawResultsUrl),
    resultsAutoPost: Boolean(row?.discord_results_auto_post),
    resultsTemplate: resolveResultsTemplate(row?.discord_results_template),
    resultsDefaultTier: rawDefaultTier,
    updatedAt: typeof row?.updated_at === "string" ? row.updated_at : null,
  };
}

export const teamsRoutes: FastifyPluginAsync = async (fastify) => {
  if (!fastify.hasRequestDecorator("parts") && !fastify.hasContentTypeParser("multipart/form-data")) {
    await fastify.register(multipart, {
      limits: {
        fileSize: 5 * 1024 * 1024,
        files: 30,
        fields: 20,
        fieldSize: 64 * 1024,
      },
    });
  }

  fastify.get("/api/me", async (request, reply) => {
    if (!isCloudSupabaseEnabled()) {
      return reply.code(503).send({ error: "Supabase cloud backend is not configured" });
    }
    const user = await verifySupabaseRequestUser(request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "Authentication required" });

    const admin = getAdminSupabaseClient();
    const [profileRes, membershipsRes] = await Promise.all([
      admin
        .from("profiles")
        .select("id, email, display_name, avatar_url, codm_player_uid, is_platform_admin, default_team_id")
        .eq("id", user.userId)
        .maybeSingle(),
      admin
        .from("team_members")
        .select("role, team_id, teams!inner(id, slug, name, logo_url, default_roster_id)")
        .eq("user_id", user.userId),
    ]);

    if (profileRes.error || membershipsRes.error) {
      return reply.code(500).send({ error: "Failed to load account profile" });
    }

    return {
      profile: profileRes.data,
      teams: (membershipsRes.data ?? []).map((row) => {
        const team = Array.isArray(row.teams) ? row.teams[0] : row.teams;
        return { ...team, role: row.role };
      }),
    };
  });

  fastify.patch("/api/me", async (request, reply) => {
    if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
    const user = await verifySupabaseRequestUser(request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "Authentication required" });
    const body = z
      .object({
        displayName: z.string().trim().min(1).max(80).optional(),
        codmPlayerUid: z.string().trim().regex(/^\d{5,30}$/).nullable().optional(),
      })
      .parse(request.body ?? {});
    const patch: Record<string, unknown> = {};
    if (body.displayName !== undefined) patch.display_name = body.displayName;
    if (body.codmPlayerUid !== undefined) patch.codm_player_uid = body.codmPlayerUid;
    if (Object.keys(patch).length === 0) return reply.code(400).send({ error: "No updates provided" });
    const admin = getAdminSupabaseClient();
    const { data, error } = await admin
      .from("profiles")
      .update(patch)
      .eq("id", user.userId)
      .select("id, email, display_name, avatar_url, codm_player_uid, is_platform_admin, default_team_id")
      .single();
    if (error) return reply.code(500).send({ error: "Failed to update profile" });
    return { profile: data };
  });

  fastify.get("/api/admin/teams", async (request, reply) => {
    if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
    const user = await verifySupabaseRequestUser(request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "Authentication required" });
    if (!user.isPlatformAdmin) return reply.code(403).send({ error: "Platform Admin required" });

    const admin = getAdminSupabaseClient();
    try {
      const [teamsData, membersData, matchesData, invitesData] = await Promise.all([
        fetchAllRows<{ id: string; slug: string; name: string; logo_url: string | null; created_at: string }>((from, to) =>
          admin.from("teams").select("id, slug, name, logo_url, created_at").order("created_at", { ascending: true }).range(from, to),
        ),
        fetchAllRows<{ team_id: string }>((from, to) =>
          admin.from("team_members").select("team_id").range(from, to),
        ),
        fetchAllRows<{ team_id: string }>((from, to) =>
          admin.from("matches").select("team_id").range(from, to),
        ),
        fetchAllRows<{ team_id: string; revoked: boolean; max_uses: number | null; uses_count: number; expires_at: string | null }>((from, to) =>
          admin.from("team_invites").select("team_id, revoked, max_uses, uses_count, expires_at").range(from, to),
        ),
      ]);

      const nowMs = Date.now();
      const memberCounts = new Map<string, number>();
      for (const r of membersData) {
        memberCounts.set(r.team_id, (memberCounts.get(r.team_id) ?? 0) + 1);
      }
      const matchCounts = new Map<string, number>();
      for (const r of matchesData) {
        matchCounts.set(r.team_id, (matchCounts.get(r.team_id) ?? 0) + 1);
      }
      const activeInviteCounts = new Map<string, number>();
      for (const inv of invitesData) {
        const expired = inv.expires_at ? Date.parse(inv.expires_at) < nowMs : false;
        const exhausted = inv.max_uses !== null && inv.uses_count >= inv.max_uses;
        if (!inv.revoked && !expired && !exhausted) {
          activeInviteCounts.set(inv.team_id, (activeInviteCounts.get(inv.team_id) ?? 0) + 1);
        }
      }
      const teams = teamsData.map((t) => ({
        ...t,
        member_count: memberCounts.get(t.id) ?? 0,
        match_count: matchCounts.get(t.id) ?? 0,
        active_invite_count: activeInviteCounts.get(t.id) ?? 0,
      }));
      return { teams };
    } catch {
      return reply.code(500).send({ error: "Failed to load teams" });
    }
  });

  fastify.post("/api/admin/teams", async (request, reply) => {
    if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
    const user = await verifySupabaseRequestUser(request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "Authentication required" });
    if (!user.isPlatformAdmin) return reply.code(403).send({ error: "Platform Admin required" });

    const body = createTeamSchema.parse(request.body);
    const admin = getAdminSupabaseClient();

    const { data: team, error: tErr } = await admin
      .from("teams")
      .insert({
        name: body.name,
        slug: body.slug,
        created_by: user.userId,
      })
      .select("id, slug, name, logo_url, created_at")
      .single();

    if (tErr || !team) {
      return reply.code(isUniqueConflict(tErr) ? 409 : 400).send({
        error: isUniqueConflict(tErr) ? "A team with that slug already exists" : "Failed to create team",
      });
    }

    const prefix = body.slug.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || "PRISM";

    const [memberRes, inviteRes] = await Promise.all([
      admin.from("team_members").upsert({ team_id: team.id, user_id: user.userId, role: "captain" }),
      insertInviteWithRetry(admin, prefix, {
        team_id: team.id,
        role: "captain",
        max_uses: 1,
        created_by: user.userId,
      }),
    ]);

    if (memberRes.error || inviteRes.error || !inviteRes.invite) {
      await admin.from("teams").delete().eq("id", team.id);
      return reply.code(500).send({ error: "Failed to initialize team ownership and captain invite" });
    }

    return reply.code(201).send({ team, initialCaptainInviteCode: inviteRes.invite.code });
  });

  fastify.get("/api/admin/platform-settings", async (request, reply) => {
    if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
    const user = await verifySupabaseRequestUser(request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "Authentication required" });
    if (!user.isPlatformAdmin) return reply.code(403).send({ error: "Platform Admin required" });

    const admin = getAdminSupabaseClient();
    const [settingsRes, matchCountRes] = await Promise.all([
      admin.from("platform_settings").select("key, value_json"),
      admin.from("matches").select("id", { count: "exact", head: true }),
    ]);

    const retainSetting = (settingsRes.data ?? []).find((s) => s.key === "retain_raw_bin_archive");
    return {
      retainRawBinArchive: retainSetting?.value_json === true,
      totalMatches: matchCountRes.count ?? 0,
    };
  });

  fastify.patch("/api/admin/platform-settings", async (request, reply) => {
    if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
    const user = await verifySupabaseRequestUser(request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "Authentication required" });
    if (!user.isPlatformAdmin) return reply.code(403).send({ error: "Platform Admin required" });

    const body = updateSettingsSchema.parse(request.body);
    const admin = getAdminSupabaseClient();
    const { error } = await admin.from("platform_settings").upsert({
      key: "retain_raw_bin_archive",
      value_json: body.retainRawBinArchive,
    });
    if (error) return reply.code(500).send({ error: "Failed to update platform settings" });
    return { retainRawBinArchive: body.retainRawBinArchive };
  });

  fastify.get<{ Params: { teamId: string } }>("/api/teams/:teamId/invites", async (request, reply) => {
    if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
    const user = await verifySupabaseRequestUser(request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "Authentication required" });

    const teamId = z.string().uuid().parse(request.params.teamId);
    const admin = getAdminSupabaseClient();
    const { data: membership } = await admin
      .from("team_members")
      .select("role")
      .eq("team_id", teamId)
      .eq("user_id", user.userId)
      .maybeSingle();

    if (!user.isPlatformAdmin && membership?.role !== "captain" && membership?.role !== "coach") {
      return reply.code(403).send({ error: "Captain or Coach role required" });
    }

    const { data, error } = await admin
      .from("team_invites")
      .select("id, team_id, code, role, max_uses, uses_count, expires_at, revoked, created_at")
      .eq("team_id", teamId)
      .order("created_at", { ascending: false });
    if (error) return reply.code(500).send({ error: "Failed to load invite codes" });
    return { invites: data ?? [] };
  });

  fastify.post<{ Params: { teamId: string } }>("/api/teams/:teamId/invites", async (request, reply) => {
    if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
    const user = await verifySupabaseRequestUser(request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "Authentication required" });

    const teamId = z.string().uuid().parse(request.params.teamId);
    const body = createInviteSchema.parse(request.body);
    const admin = getAdminSupabaseClient();
    const { data: membership } = await admin
      .from("team_members")
      .select("role")
      .eq("team_id", teamId)
      .eq("user_id", user.userId)
      .maybeSingle();

    if (!user.isPlatformAdmin && membership?.role !== "captain" && membership?.role !== "coach") {
      return reply.code(403).send({ error: "Captain or Coach role required" });
    }
    if (!user.isPlatformAdmin && membership?.role === "coach" && body.role === "captain") {
      return reply.code(403).send({ error: "Only Captains or Platform Admins can create Captain invite codes" });
    }

    const { data: team } = await admin.from("teams").select("slug").eq("id", teamId).maybeSingle();
    const prefix =
      body.codePrefix ||
      (team?.slug ? String(team.slug).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) : "") ||
      "PRISM";
    const expiresAt = body.expiresInDays
      ? new Date(Date.now() + body.expiresInDays * 86_400_000).toISOString()
      : null;

    const { invite, error } = await insertInviteWithRetry(admin, prefix, {
      team_id: teamId,
      role: body.role,
      max_uses: body.maxUses ?? null,
      expires_at: expiresAt,
      created_by: user.userId,
    });

    if (error || !invite) return reply.code(500).send({ error: "Failed to create invite code" });

    const codeHint = maskInviteCode(invite.code);
    await recordTeamAuditLog(admin, {
      teamId,
      user,
      actorRole: user.isPlatformAdmin ? "admin" : membership?.role ?? "staff",
      action: "invite.create",
      entityType: "invite",
      entityId: invite.id,
      summary: `Created ${body.role} invite code ${codeHint}`,
      metadata: { codeHint, role: body.role, maxUses: body.maxUses ?? null, expiresAt },
    });
    return reply.code(201).send({ invite });
  });

  fastify.delete<{ Params: { teamId: string; id: string } }>(
    "/api/teams/:teamId/invites/:id",
    async (request, reply) => {
      if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
      const user = await verifySupabaseRequestUser(request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "Authentication required" });

      const teamId = z.string().uuid().parse(request.params.teamId);
      const inviteId = z.string().uuid().parse(request.params.id);
      const admin = getAdminSupabaseClient();
      const { data: membership } = await admin
        .from("team_members")
        .select("role")
        .eq("team_id", teamId)
        .eq("user_id", user.userId)
        .maybeSingle();

      if (!user.isPlatformAdmin && membership?.role !== "captain" && membership?.role !== "coach") {
        return reply.code(403).send({ error: "Captain or Coach role required" });
      }

      const { data: invRow } = await admin
        .from("team_invites")
        .select("code, role, revoked")
        .eq("id", inviteId)
        .eq("team_id", teamId)
        .maybeSingle();

      if (!invRow) {
        return reply.code(404).send({ error: "Invite code not found" });
      }
      if (!user.isPlatformAdmin && membership?.role === "coach" && invRow.role === "captain") {
        return reply.code(403).send({ error: "Only Captains or Platform Admins can revoke Captain invite codes" });
      }
      if (invRow.revoked) {
        return { ok: true, alreadyRevoked: true };
      }

      const { error } = await admin
        .from("team_invites")
        .update({ revoked: true })
        .eq("id", inviteId)
        .eq("team_id", teamId);
      if (error) return reply.code(500).send({ error: "Failed to revoke invite code" });

      const codeHint = maskInviteCode(String(invRow.code));
      await recordTeamAuditLog(admin, {
        teamId,
        user,
        actorRole: user.isPlatformAdmin ? "admin" : membership?.role ?? "staff",
        action: "invite.revoke",
        entityType: "invite",
        entityId: inviteId,
        summary: `Revoked invite code ${codeHint}`,
        metadata: { codeHint },
      });
      return { ok: true };
    },
  );

  fastify.get<{ Params: { teamId: string } }>("/api/teams/:teamId/audit-logs", async (request, reply) => {
    if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
    const user = await verifySupabaseRequestUser(request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "Authentication required" });

    const teamId = z.string().uuid().parse(request.params.teamId);
    const q = z
      .object({
        actionPrefix: z.string().trim().max(40).optional(),
        entityType: z.string().trim().max(32).optional(),
        search: z.string().trim().max(120).optional(),
        limit: z.coerce.number().int().min(1).max(200).optional().default(100),
        offset: z.coerce.number().int().min(0).optional().default(0),
      })
      .parse(request.query ?? {});

    const admin = getAdminSupabaseClient();
    const { data: membership } = await admin
      .from("team_members")
      .select("role")
      .eq("team_id", teamId)
      .eq("user_id", user.userId)
      .maybeSingle();

    if (!user.isPlatformAdmin && membership?.role !== "captain" && membership?.role !== "coach") {
      return reply.code(403).send({ error: "Captain or Coach role required" });
    }

    let query = admin
      .from("team_audit_logs")
      .select(
        "id, team_id, actor_user_id, actor_name, actor_email, actor_role, action, entity_type, entity_id, summary, metadata_json, created_at",
        { count: "exact" },
      )
      .eq("team_id", teamId)
      .order("created_at", { ascending: false })
      .range(q.offset, q.offset + q.limit - 1);

    if (q.actionPrefix) {
      query = query.like("action", `${escapeLikePattern(q.actionPrefix)}%`);
    }
    if (q.entityType) query = query.eq("entity_type", q.entityType);
    if (q.search) {
      const safe = escapeLikePattern(q.search.replace(/[,()%*]/g, " ").trim());
      if (safe) {
        query = user.isPlatformAdmin
          ? query.or(`summary.ilike.%${safe}%,actor_name.ilike.%${safe}%,actor_email.ilike.%${safe}%`)
          : query.or(`summary.ilike.%${safe}%,actor_name.ilike.%${safe}%`);
      }
    }

    const { data, error, count } = await query;
    if (error) return reply.code(500).send({ error: "Failed to load audit logs" });
    return {
      logs: (data ?? []).map((r) => ({
        id: r.id,
        teamId: r.team_id,
        actorUserId: r.actor_user_id,
        actorName: r.actor_name,
        actorEmail: user.isPlatformAdmin ? r.actor_email : null,
        actorRole: r.actor_role,
        action: r.action,
        entityType: r.entity_type,
        entityId: r.entity_id,
        summary: sanitizeAuditSummary(String(r.summary ?? ""), user.isPlatformAdmin),
        metadata: sanitizeAuditMetadata(r.metadata_json as Record<string, unknown> | null, user.isPlatformAdmin),
        createdAt: r.created_at,
      })),
      total: count ?? 0,
    };
  });

  fastify.patch<{ Params: { teamId: string; userId: string } }>(
    "/api/teams/:teamId/members/:userId",
    async (request, reply) => {
      if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
      const user = await verifySupabaseRequestUser(request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "Authentication required" });
      const teamId = z.string().uuid().parse(request.params.teamId);
      const targetUserId = z.string().uuid().parse(request.params.userId);
      const body = z.object({ role: z.enum(["captain", "coach", "player"]) }).parse(request.body);
      const admin = getAdminSupabaseClient();
      const { data: membership } = await admin
        .from("team_members")
        .select("role")
        .eq("team_id", teamId)
        .eq("user_id", user.userId)
        .maybeSingle();
      if (!user.isPlatformAdmin && membership?.role !== "captain") {
        return reply.code(403).send({ error: "Captain role required to change member roles" });
      }
      const { data: prev } = await admin
        .from("team_members")
        .select("role, profiles(display_name)")
        .eq("team_id", teamId)
        .eq("user_id", targetUserId)
        .maybeSingle();
      if (!prev) return reply.code(404).send({ error: "Member not found" });

      if (prev.role === "captain" && body.role !== "captain") {
        const { count: captainCount, error: countErr } = await countTeamCaptains(admin, teamId);
        if (countErr) return reply.code(500).send({ error: "Failed to verify team captain count" });
        if (captainCount <= 1) {
          return reply.code(400).send({
            error: "Cannot demote the last remaining captain. Promote another member to captain first.",
          });
        }
      }

      const { error } = await admin
        .from("team_members")
        .update({ role: body.role })
        .eq("team_id", teamId)
        .eq("user_id", targetUserId);
      if (error) return reply.code(500).send({ error: "Failed to update member role" });

      const prof = Array.isArray(prev.profiles) ? prev.profiles[0] : prev.profiles;
      const targetLabel = prof?.display_name || "Member";
      await recordTeamAuditLog(admin, {
        teamId,
        user,
        actorRole: user.isPlatformAdmin ? "admin" : membership?.role ?? "captain",
        action: "member.role_update",
        entityType: "member",
        entityId: targetUserId,
        summary: `Changed ${targetLabel}'s role from ${prev.role} to ${body.role}`,
        metadata: { targetUserId, fromRole: prev.role, toRole: body.role },
      });
      return { ok: true, role: body.role };
    },
  );

  fastify.delete<{ Params: { teamId: string; userId: string } }>(
    "/api/teams/:teamId/members/:userId",
    async (request, reply) => {
      if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
      const user = await verifySupabaseRequestUser(request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "Authentication required" });
      const teamId = z.string().uuid().parse(request.params.teamId);
      const targetUserId = z.string().uuid().parse(request.params.userId);
      const admin = getAdminSupabaseClient();
      const { data: membership } = await admin
        .from("team_members")
        .select("role")
        .eq("team_id", teamId)
        .eq("user_id", user.userId)
        .maybeSingle();
      if (!user.isPlatformAdmin && membership?.role !== "captain") {
        return reply.code(403).send({ error: "Captain role required to remove members" });
      }
      const { data: prev } = await admin
        .from("team_members")
        .select("role, profiles(display_name)")
        .eq("team_id", teamId)
        .eq("user_id", targetUserId)
        .maybeSingle();
      if (!prev) return reply.code(404).send({ error: "Member not found" });

      if (prev.role === "captain") {
        const { count: captainCount, error: countErr } = await countTeamCaptains(admin, teamId);
        if (countErr) return reply.code(500).send({ error: "Failed to verify team captain count" });
        if (captainCount <= 1) {
          return reply.code(400).send({
            error: "Cannot remove the last remaining captain. Promote another member to captain first.",
          });
        }
      }

      const { error: deleteErr } = await admin
        .from("team_members")
        .delete()
        .eq("team_id", teamId)
        .eq("user_id", targetUserId);
      if (deleteErr) return reply.code(500).send({ error: "Failed to remove team member" });

      const prof = Array.isArray(prev.profiles) ? prev.profiles[0] : prev.profiles;
      const targetLabel = prof?.display_name || "Member";
      await recordTeamAuditLog(admin, {
        teamId,
        user,
        actorRole: user.isPlatformAdmin ? "admin" : membership?.role ?? "captain",
        action: "member.remove",
        entityType: "member",
        entityId: targetUserId,
        summary: `Removed ${targetLabel} (${prev.role}) from team`,
        metadata: { targetUserId, prevRole: prev.role },
      });
      return { ok: true };
    },
  );

  fastify.patch<{ Params: { teamId: string } }>("/api/teams/:teamId", async (request, reply) => {
    if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
    const user = await verifySupabaseRequestUser(request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "Authentication required" });
    const teamId = z.string().uuid().parse(request.params.teamId);
    const body = z
      .object({
        name: z.string().trim().min(2).max(80).optional(),
      })
      .parse(request.body ?? {});
    const admin = getAdminSupabaseClient();
    const { data: membership } = await admin
      .from("team_members")
      .select("role")
      .eq("team_id", teamId)
      .eq("user_id", user.userId)
      .maybeSingle();
    if (!user.isPlatformAdmin && membership?.role !== "captain") {
      return reply.code(403).send({ error: "Captain role required to update team details" });
    }
    const patch: Record<string, unknown> = {};
    if (body.name !== undefined) patch.name = body.name;
    if (Object.keys(patch).length === 0) {
      return reply.code(400).send({ error: "No fields provided to update" });
    }
    const { data, error } = await admin
      .from("teams")
      .update(patch)
      .eq("id", teamId)
      .select("id, slug, name, logo_url")
      .maybeSingle();
    if (error) return reply.code(500).send({ error: "Failed to update team details" });
    if (!data) return reply.code(404).send({ error: "Team not found" });
    await recordTeamAuditLog(admin, {
      teamId,
      user,
      actorRole: user.isPlatformAdmin ? "admin" : membership?.role ?? "captain",
      action: "team.update",
      entityType: "team",
      entityId: teamId,
      summary: `Updated team workspace to ${data.name}`,
      metadata: { fields: Object.keys(patch), name: data.name },
    });
    return {
      team: {
        teamId: data.id,
        slug: data.slug,
        name: data.name,
        logoUrl: data.logo_url ?? null,
      },
    };
  });

  fastify.post<{ Params: { teamId: string } }>("/api/teams/:teamId/logo", async (request, reply) => {
    if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
    const user = await verifySupabaseRequestUser(request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "Authentication required" });
    const teamId = z.string().uuid().parse(request.params.teamId);
    const body = uploadTeamLogoSchema.parse(request.body ?? {});

    const admin = getAdminSupabaseClient();
    const { data: membership } = await admin
      .from("team_members")
      .select("role")
      .eq("team_id", teamId)
      .eq("user_id", user.userId)
      .maybeSingle();
    const canManageLogo =
      user.isPlatformAdmin || membership?.role === "captain" || membership?.role === "coach";
    if (!canManageLogo) {
      return reply.code(403).send({ error: "Captain or coach role required to update team logo" });
    }

    let decoded;
    try {
      decoded = decodeAndValidateTeamLogo(body.mimeType, body.dataBase64);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : "Invalid logo image" });
    }

    const { data: existingTeam } = await admin
      .from("teams")
      .select("id, name")
      .eq("id", teamId)
      .maybeSingle();
    if (!existingTeam) return reply.code(404).send({ error: "Team not found" });

    const priorPaths = await listAllBucketPaths(admin, TEAM_LOGOS_BUCKET, teamId);

    const storagePath = `${teamId}/logo-${crypto.randomUUID()}.${decoded.ext}`;
    const { error: uploadErr } = await admin.storage
      .from(TEAM_LOGOS_BUCKET)
      .upload(storagePath, decoded.buffer, {
        contentType: decoded.mimeType,
        cacheControl: "31536000",
        upsert: false,
      });
    if (uploadErr) return reply.code(500).send({ error: "Failed to upload team logo" });

    const { data: publicUrlData } = admin.storage.from(TEAM_LOGOS_BUCKET).getPublicUrl(storagePath);
    const logoUrl = publicUrlData.publicUrl;

    const { error: updateErr } = await admin
      .from("teams")
      .update({ logo_url: logoUrl })
      .eq("id", teamId);
    if (updateErr) {
      await admin.storage.from(TEAM_LOGOS_BUCKET).remove([storagePath]).catch(() => {});
      return reply.code(500).send({ error: "Failed to save team logo reference" });
    }

    const stalePaths = priorPaths.filter((p) => p !== storagePath);
    for (let i = 0; i < stalePaths.length; i += 100) {
      await admin.storage.from(TEAM_LOGOS_BUCKET).remove(stalePaths.slice(i, i + 100)).catch(() => {});
    }

    await recordTeamAuditLog(admin, {
      teamId,
      user,
      actorRole: user.isPlatformAdmin ? "admin" : membership?.role ?? "captain",
      action: "team.logo_update",
      entityType: "team",
      entityId: teamId,
      summary: `Updated logo for ${existingTeam.name}`,
      metadata: { mimeType: decoded.mimeType, sizeBytes: decoded.buffer.length },
    });

    return { logoUrl };
  });

  fastify.delete<{ Params: { teamId: string } }>("/api/teams/:teamId/logo", async (request, reply) => {
    if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
    const user = await verifySupabaseRequestUser(request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "Authentication required" });
    const teamId = z.string().uuid().parse(request.params.teamId);

    const admin = getAdminSupabaseClient();
    const { data: membership } = await admin
      .from("team_members")
      .select("role")
      .eq("team_id", teamId)
      .eq("user_id", user.userId)
      .maybeSingle();
    const canManageLogo =
      user.isPlatformAdmin || membership?.role === "captain" || membership?.role === "coach";
    if (!canManageLogo) {
      return reply.code(403).send({ error: "Captain or coach role required to remove team logo" });
    }

    const { data: existingTeam } = await admin
      .from("teams")
      .select("id, name")
      .eq("id", teamId)
      .maybeSingle();
    if (!existingTeam) return reply.code(404).send({ error: "Team not found" });

    // Clear DB reference first so a DB failure never leaves a broken dangling logo_url.
    const { error: updateErr } = await admin
      .from("teams")
      .update({ logo_url: null })
      .eq("id", teamId);
    if (updateErr) return reply.code(500).send({ error: "Failed to clear team logo" });

    const objectPaths = await listAllBucketPaths(admin, TEAM_LOGOS_BUCKET, teamId);
    for (let i = 0; i < objectPaths.length; i += 100) {
      await admin.storage.from(TEAM_LOGOS_BUCKET).remove(objectPaths.slice(i, i + 100)).catch(() => {});
    }

    await recordTeamAuditLog(admin, {
      teamId,
      user,
      actorRole: user.isPlatformAdmin ? "admin" : membership?.role ?? "captain",
      action: "team.logo_remove",
      entityType: "team",
      entityId: teamId,
      summary: `Removed logo for ${existingTeam.name}`,
      metadata: { removedObjects: objectPaths.length },
    });

    return { ok: true, logoUrl: null };
  });

  fastify.delete<{ Params: { teamId: string } }>("/api/teams/:teamId", async (request, reply) => {
    if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
    const user = await verifySupabaseRequestUser(request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "Authentication required" });
    if (!user.isPlatformAdmin) return reply.code(403).send({ error: "Platform Admin required to delete teams" });

    const teamId = z.string().uuid().parse(request.params.teamId);
    const admin = getAdminSupabaseClient();
    const { data: existing } = await admin
      .from("teams")
      .select("id, name, slug")
      .eq("id", teamId)
      .maybeSingle();
    if (!existing) return reply.code(404).send({ error: "Team not found" });

    let crepPaths: string[] = [];
    let rawPaths: string[] = [];
    let logoPaths: string[] = [];
    try {
      const [matchesData, povsData, logos] = await Promise.all([
        fetchAllRows<{ crep_storage_path: string | null }>((from, to) =>
          admin.from("matches").select("crep_storage_path").eq("team_id", teamId).range(from, to),
        ),
        fetchAllRows<{ raw_storage_path: string | null }>((from, to) =>
          admin.from("match_povs").select("raw_storage_path").eq("team_id", teamId).range(from, to),
        ),
        listAllBucketPaths(admin, TEAM_LOGOS_BUCKET, teamId),
      ]);
      crepPaths = matchesData.map((m) => m.crep_storage_path).filter((p): p is string => Boolean(p));
      rawPaths = povsData.map((p) => p.raw_storage_path).filter((p): p is string => Boolean(p));
      logoPaths = logos;
    } catch {
      return reply.code(500).send({ error: "Failed to gather team storage objects before deletion" });
    }

    const { error } = await admin.from("teams").delete().eq("id", teamId);
    if (error) return reply.code(500).send({ error: "Failed to delete team" });

    for (let i = 0; i < crepPaths.length; i += 100) {
      await admin.storage.from("replays-crep").remove(crepPaths.slice(i, i + 100)).catch(() => {});
    }
    for (let i = 0; i < rawPaths.length; i += 100) {
      await admin.storage.from("replays-raw").remove(rawPaths.slice(i, i + 100)).catch(() => {});
    }
    for (let i = 0; i < logoPaths.length; i += 100) {
      await admin.storage.from(TEAM_LOGOS_BUCKET).remove(logoPaths.slice(i, i + 100)).catch(() => {});
    }

    return { ok: true, deletedTeamId: teamId, deletedName: existing.name };
  });

  // --- Team Discord Webhook Integrations (captain / coach / platform admin only) ---

  fastify.get<{ Params: { teamId: string } }>(
    "/api/teams/:teamId/discord-webhook",
    async (request, reply) => {
      if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
      const user = await verifySupabaseRequestUser(request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "Authentication required" });
      const teamId = z.string().uuid().parse(request.params.teamId);

      const admin = getAdminSupabaseClient();
      const { data: membership } = await admin
        .from("team_members")
        .select("role")
        .eq("team_id", teamId)
        .eq("user_id", user.userId)
        .maybeSingle();
      const canManage =
        user.isPlatformAdmin || membership?.role === "captain" || membership?.role === "coach";
      if (!canManage) {
        return reply.code(403).send({ error: "Captain or coach role required to view Discord integration" });
      }

      const { data, error } = await admin
        .from("team_integrations")
        .select(
          "discord_webhook_url, discord_auto_post_imports, discord_results_webhook_url, discord_results_auto_post, discord_results_template, discord_results_default_tier, updated_at",
        )
        .eq("team_id", teamId)
        .maybeSingle();

      if (error) {
        if (isMissingTableError(error)) {
          return buildDiscordWebhookStatusResponse(null);
        }
        if (isMissingColumnError(error)) {
          const legacyRes = await admin
            .from("team_integrations")
            .select("discord_webhook_url, discord_auto_post_imports, updated_at")
            .eq("team_id", teamId)
            .maybeSingle();
          if (legacyRes.error) {
            if (isMissingTableError(legacyRes.error)) {
              return buildDiscordWebhookStatusResponse(null);
            }
            return reply.code(500).send({ error: "Failed to load Discord webhook settings" });
          }
          return buildDiscordWebhookStatusResponse(legacyRes.data);
        }
        return reply.code(500).send({ error: "Failed to load Discord webhook settings" });
      }

      return buildDiscordWebhookStatusResponse(data);
    },
  );

  fastify.put<{ Params: { teamId: string } }>(
    "/api/teams/:teamId/discord-webhook",
    async (request, reply) => {
      if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
      const user = await verifySupabaseRequestUser(request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "Authentication required" });
      const teamId = z.string().uuid().parse(request.params.teamId);
      const body = updateDiscordWebhookSchema.parse(request.body ?? {});

      const admin = getAdminSupabaseClient();
      const { data: membership } = await admin
        .from("team_members")
        .select("role")
        .eq("team_id", teamId)
        .eq("user_id", user.userId)
        .maybeSingle();
      const canManage =
        user.isPlatformAdmin || membership?.role === "captain" || membership?.role === "coach";
      if (!canManage) {
        return reply.code(403).send({ error: "Captain or coach role required to configure Discord webhook" });
      }

      let validatedDebriefUrl: string | null | undefined;
      if (body.webhookUrl !== undefined) {
        const trimmed = body.webhookUrl?.trim() ?? "";
        if (!trimmed) {
          validatedDebriefUrl = null;
        } else {
          const check = validateDiscordWebhookUrl(trimmed);
          if (!check.ok) {
            return reply.code(400).send({ error: check.error });
          }
          validatedDebriefUrl = check.url;
        }
      }

      let validatedResultsUrl: string | null | undefined;
      if (body.resultsWebhookUrl !== undefined) {
        const trimmed = body.resultsWebhookUrl?.trim() ?? "";
        if (!trimmed) {
          validatedResultsUrl = null;
        } else {
          const check = validateDiscordWebhookUrl(trimmed);
          if (!check.ok) {
            return reply.code(400).send({ error: check.error });
          }
          validatedResultsUrl = check.url;
        }
      }

      const touchedDebrief = body.webhookUrl !== undefined || body.autoPostImports !== undefined;
      const touchedResults =
        body.resultsWebhookUrl !== undefined ||
        body.resultsAutoPost !== undefined ||
        body.resultsTemplate !== undefined ||
        body.resultsDefaultTier !== undefined;

      const { data: existing, error: existingErr } = await admin
        .from("team_integrations")
        .select(
          "discord_webhook_url, discord_auto_post_imports, discord_results_webhook_url, discord_results_auto_post, discord_results_template, discord_results_default_tier",
        )
        .eq("team_id", teamId)
        .maybeSingle();

      if (existingErr) {
        if (isMissingTableError(existingErr)) {
          return reply.code(503).send({
            error: "Discord webhook database migration has not been applied yet.",
            code: "MIGRATION_REQUIRED",
          });
        }
        if (isMissingColumnError(existingErr)) {
          if (touchedResults) {
            return reply.code(503).send({
              error: "Results Discord webhook database migration has not been applied yet.",
              code: "MIGRATION_REQUIRED",
            });
          }

          const { data: legacyExisting, error: legacyErr } = await admin
            .from("team_integrations")
            .select("discord_webhook_url, discord_auto_post_imports")
            .eq("team_id", teamId)
            .maybeSingle();
          if (legacyErr) {
            return reply.code(500).send({ error: "Failed to load Discord webhook settings" });
          }

          const nextLegacyUrl =
            validatedDebriefUrl !== undefined
              ? validatedDebriefUrl
              : ((legacyExisting?.discord_webhook_url as string | null) ?? null);
          const nextLegacyAutoPost =
            body.autoPostImports !== undefined
              ? body.autoPostImports
              : Boolean(legacyExisting?.discord_auto_post_imports);

          const { data: legacySaved, error: legacySaveErr } = await admin
            .from("team_integrations")
            .upsert(
              {
                team_id: teamId,
                discord_webhook_url: nextLegacyUrl,
                discord_auto_post_imports: nextLegacyUrl ? nextLegacyAutoPost : false,
                updated_at: new Date().toISOString(),
                updated_by: user.userId,
              },
              { onConflict: "team_id" },
            )
            .select("discord_webhook_url, discord_auto_post_imports, updated_at")
            .maybeSingle();

          if (legacySaveErr) {
            return reply.code(500).send({ error: "Failed to save Discord webhook settings" });
          }

          await recordTeamAuditLog(admin, {
            teamId,
            user,
            actorRole: user.isPlatformAdmin ? "admin" : membership?.role ?? "coach",
            action: nextLegacyUrl ? "team.discord_webhook_update" : "team.discord_webhook_remove",
            entityType: "team",
            entityId: teamId,
            summary: nextLegacyUrl
              ? body.webhookUrl !== undefined
                ? "Updated team Discord webhook integration"
                : `Updated Discord auto-post setting (${nextLegacyAutoPost ? "enabled" : "disabled"})`
              : "Removed team Discord webhook integration",
            metadata: {
              configured: Boolean(nextLegacyUrl),
              autoPostImports: Boolean(legacySaved?.discord_auto_post_imports),
            },
          });

          return buildDiscordWebhookStatusResponse(legacySaved);
        }
        return reply.code(500).send({ error: "Failed to load Discord webhook settings" });
      }

      const nextUrl: string | null =
        validatedDebriefUrl !== undefined
          ? validatedDebriefUrl
          : ((existing?.discord_webhook_url as string | null) ?? null);
      const nextAutoPost =
        body.autoPostImports !== undefined
          ? body.autoPostImports
          : Boolean(existing?.discord_auto_post_imports);

      const nextResultsUrl: string | null =
        validatedResultsUrl !== undefined
          ? validatedResultsUrl
          : ((existing?.discord_results_webhook_url as string | null) ?? null);
      const nextResultsAutoPost =
        body.resultsAutoPost !== undefined
          ? body.resultsAutoPost
          : Boolean(existing?.discord_results_auto_post);

      const nextResultsTemplate: string | null =
        body.resultsTemplate !== undefined
          ? body.resultsTemplate && body.resultsTemplate.length > 0
            ? body.resultsTemplate
            : null
          : ((existing?.discord_results_template as string | null) ?? null);

      const nextResultsDefaultTier: string | null =
        body.resultsDefaultTier !== undefined
          ? body.resultsDefaultTier && body.resultsDefaultTier.length > 0
            ? body.resultsDefaultTier
            : null
          : ((existing?.discord_results_default_tier as string | null) ?? null);

      const { data, error } = await admin
        .from("team_integrations")
        .upsert(
          {
            team_id: teamId,
            discord_webhook_url: nextUrl,
            discord_auto_post_imports: nextUrl ? nextAutoPost : false,
            discord_results_webhook_url: nextResultsUrl,
            discord_results_auto_post: nextResultsUrl ? nextResultsAutoPost : false,
            discord_results_template: nextResultsTemplate,
            discord_results_default_tier: nextResultsDefaultTier,
            updated_at: new Date().toISOString(),
            updated_by: user.userId,
          },
          { onConflict: "team_id" },
        )
        .select(
          "discord_webhook_url, discord_auto_post_imports, discord_results_webhook_url, discord_results_auto_post, discord_results_template, discord_results_default_tier, updated_at",
        )
        .maybeSingle();

      if (error) {
        if (isMissingSchemaError(error)) {
          return reply.code(503).send({
            error: "Results Discord webhook database migration has not been applied yet.",
            code: "MIGRATION_REQUIRED",
          });
        }
        return reply.code(500).send({ error: "Failed to save Discord webhook settings" });
      }

      const removedOnly =
        (body.webhookUrl !== undefined && !nextUrl && !touchedResults) ||
        (body.resultsWebhookUrl !== undefined && !nextResultsUrl && !touchedDebrief) ||
        (!nextUrl && !nextResultsUrl);

      let auditSummary = "Updated team Discord webhook integrations";
      if (touchedResults && !touchedDebrief) {
        if (body.resultsWebhookUrl !== undefined && !nextResultsUrl) {
          auditSummary = "Removed team Results Discord webhook integration";
        } else if (body.resultsWebhookUrl !== undefined) {
          auditSummary = "Updated team Results Discord webhook integration";
        } else {
          auditSummary = `Updated Results Discord settings (auto-post ${data?.discord_results_auto_post ? "enabled" : "disabled"})`;
        }
      } else if (touchedDebrief && !touchedResults) {
        auditSummary = nextUrl
          ? body.webhookUrl !== undefined
            ? "Updated team Discord webhook integration"
            : `Updated Discord auto-post setting (${data?.discord_auto_post_imports ? "enabled" : "disabled"})`
          : "Removed team Discord webhook integration";
      }

      await recordTeamAuditLog(admin, {
        teamId,
        user,
        actorRole: user.isPlatformAdmin ? "admin" : membership?.role ?? "coach",
        action: removedOnly ? "team.discord_webhook_remove" : "team.discord_webhook_update",
        entityType: "team",
        entityId: teamId,
        summary: auditSummary,
        metadata: {
          configured: Boolean(data?.discord_webhook_url),
          autoPostImports: Boolean(data?.discord_auto_post_imports),
          resultsConfigured: Boolean(data?.discord_results_webhook_url),
          resultsAutoPost: Boolean(data?.discord_results_auto_post),
        },
      });

      return buildDiscordWebhookStatusResponse(data);
    },
  );

  fastify.post<{ Params: { teamId: string } }>(
    "/api/teams/:teamId/discord-webhook/test",
    async (request, reply) => {
      if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
      const user = await verifySupabaseRequestUser(request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "Authentication required" });
      const teamId = z.string().uuid().parse(request.params.teamId);

      const admin = getAdminSupabaseClient();
      const { data: membership } = await admin
        .from("team_members")
        .select("role")
        .eq("team_id", teamId)
        .eq("user_id", user.userId)
        .maybeSingle();
      const canManage =
        user.isPlatformAdmin || membership?.role === "captain" || membership?.role === "coach";
      if (!canManage) {
        return reply.code(403).send({ error: "Captain or coach role required to test Discord webhook" });
      }

      const [teamRes, intRes] = await Promise.all([
        admin.from("teams").select("name").eq("id", teamId).maybeSingle(),
        admin.from("team_integrations").select("discord_webhook_url").eq("team_id", teamId).maybeSingle(),
      ]);
      const webhookUrl = (intRes.data?.discord_webhook_url as string | null) ?? null;
      if (!webhookUrl) {
        return reply.code(400).send({ error: "Save a Discord webhook URL before sending a test message." });
      }

      const teamName = (teamRes.data?.name as string | null) ?? "PRISM Team";
      const result = await postDiscordWebhookEmbed(webhookUrl, {
        title: `PRISM Connected · ${teamName}`,
        description:
          "Your team Discord webhook is active. Coaches can now post 1-click Scrim Debrief cards and Team Stats directly to this channel.",
        color: 0xd4ff3b,
        fields: [
          { name: "Status", value: "Verified", inline: true },
          { name: "Triggered By", value: user.email ? user.email.split("@")[0] : "Coach", inline: true },
        ],
      });
      if (!result.ok) {
        return reply.code(result.status).send({ error: result.error });
      }
      return { ok: true };
    },
  );

  fastify.post<{ Params: { teamId: string } }>(
    "/api/teams/:teamId/discord-webhook/post",
    async (request, reply) => {
      if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
      const user = await verifySupabaseRequestUser(request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "Authentication required" });
      const teamId = z.string().uuid().parse(request.params.teamId);
      const body = z
        .object({
          embed: discordEmbedPayloadSchema,
        })
        .parse(request.body ?? {});

      const admin = getAdminSupabaseClient();
      const { data: membership } = await admin
        .from("team_members")
        .select("role")
        .eq("team_id", teamId)
        .eq("user_id", user.userId)
        .maybeSingle();
      const canManage =
        user.isPlatformAdmin || membership?.role === "captain" || membership?.role === "coach";
      if (!canManage) {
        return reply.code(403).send({ error: "Captain or coach role required to post to Discord" });
      }

      const { data: integration } = await admin
        .from("team_integrations")
        .select("discord_webhook_url")
        .eq("team_id", teamId)
        .maybeSingle();
      const webhookUrl = (integration?.discord_webhook_url as string | null) ?? null;
      if (!webhookUrl) {
        return reply.code(400).send({
          error: "No Discord webhook configured for this team. Add one under Team Admin → Discord Webhook.",
          code: "DISCORD_WEBHOOK_NOT_CONFIGURED",
        });
      }

      const result = await postDiscordWebhookEmbed(webhookUrl, body.embed);
      if (!result.ok) {
        return reply.code(result.status).send({ error: result.error });
      }

      await recordTeamAuditLog(admin, {
        teamId,
        user,
        actorRole: user.isPlatformAdmin ? "admin" : membership?.role ?? "coach",
        action: "team.discord_post",
        entityType: "team",
        entityId: teamId,
        summary: `Posted "${body.embed.title}" to team Discord`,
        metadata: { title: body.embed.title },
      });

      return { ok: true };
    },
  );

  fastify.post<{ Params: { teamId: string } }>(
    "/api/teams/:teamId/discord-webhook/results/test",
    async (request, reply) => {
      if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
      const user = await verifySupabaseRequestUser(request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "Authentication required" });
      const teamId = z.string().uuid().parse(request.params.teamId);

      const admin = getAdminSupabaseClient();
      const { data: membership } = await admin
        .from("team_members")
        .select("role")
        .eq("team_id", teamId)
        .eq("user_id", user.userId)
        .maybeSingle();
      const canManage =
        user.isPlatformAdmin || membership?.role === "captain" || membership?.role === "coach";
      if (!canManage) {
        return reply
          .code(403)
          .send({ error: "Captain or coach role required to test Results Discord webhook" });
      }

      const [teamRes, intRes] = await Promise.all([
        admin.from("teams").select("name").eq("id", teamId).maybeSingle(),
        admin
          .from("team_integrations")
          .select("discord_results_webhook_url")
          .eq("team_id", teamId)
          .maybeSingle(),
      ]);

      if (intRes.error) {
        if (isMissingSchemaError(intRes.error)) {
          return reply.code(503).send({
            error: "Results Discord webhook database migration has not been applied yet.",
            code: "MIGRATION_REQUIRED",
          });
        }
        return reply.code(500).send({ error: "Failed to load Results Discord webhook settings" });
      }

      const webhookUrl = (intRes.data?.discord_results_webhook_url as string | null) ?? null;
      if (!webhookUrl) {
        return reply
          .code(400)
          .send({ error: "Save a Results Discord webhook URL before sending a test message." });
      }

      const teamName = (teamRes.data?.name as string | null) ?? "PRISM Team";
      const result = await postDiscordWebhookEmbed(webhookUrl, {
        title: `PRISM Results Connected · ${teamName}`,
        description:
          "Your Scrim Results webhook is active. Scoreboard PNG cards and org-formatted result headers will post directly to this channel/thread.",
        color: 0xd4ff3b,
        fields: [
          { name: "Channel Slot", value: "Scrim Results", inline: true },
          { name: "Status", value: "Verified", inline: true },
          { name: "Triggered By", value: user.email ? user.email.split("@")[0] : "Coach", inline: true },
        ],
      });
      if (!result.ok) {
        return reply.code(result.status).send({ error: result.error });
      }
      return { ok: true };
    },
  );

  fastify.post<{ Params: { teamId: string } }>(
    "/api/teams/:teamId/discord-webhook/results/prepare",
    async (request, reply) => {
      if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
      const user = await verifySupabaseRequestUser(request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "Authentication required" });
      const teamId = z.string().uuid().parse(request.params.teamId);
      const body = prepareDiscordResultsSchema.parse(request.body ?? {});

      const admin = getAdminSupabaseClient();
      const { data: membership } = await admin
        .from("team_members")
        .select("role")
        .eq("team_id", teamId)
        .eq("user_id", user.userId)
        .maybeSingle();
      const canManage =
        user.isPlatformAdmin || membership?.role === "captain" || membership?.role === "coach";
      if (!canManage) {
        return reply
          .code(403)
          .send({ error: "Captain or coach role required to prepare Discord results" });
      }

      const uniqueMatchIds = Array.from(new Set(body.matchIds));
      const orderIndex = new Map<string, number>();
      uniqueMatchIds.forEach((id, idx) => orderIndex.set(id, idx));

      type RawMatchRow = {
        id: string;
        scrim_id: string | null;
        map_name: string | null;
        mode: string | null;
        recorded_at: number | string | null;
        duration_ms: number | null;
        score_team0: number | null;
        score_team1: number | null;
        focus_team: number | null;
        analytics_json: Record<string, unknown> | null;
        summary_json: Record<string, unknown> | null;
      };

      type RawMatchPlayerRow = {
        match_id: string;
        player_uid: string;
        ign: string;
        team_slot: number;
        is_bot: boolean;
        is_spectator: boolean;
        is_pov: boolean;
        kills: number;
        deaths: number;
        assists: number;
        score: number;
        damage: number;
        objective_ticks: number;
        first_bloods: number;
        match_rating: number | string | null;
        clan: string | null;
      };

      const [matchesRes, playerRows, teamRes, intRes, postsRes] = await Promise.all([
        admin
          .from("matches")
          .select(
            "id, scrim_id, map_name, mode, recorded_at, duration_ms, score_team0, score_team1, focus_team, analytics_json, summary_json",
          )
          .eq("team_id", teamId)
          .in("id", uniqueMatchIds),
        fetchAllRows<RawMatchPlayerRow>((from, to) =>
          admin
            .from("match_players")
            .select(
              "match_id, player_uid, ign, team_slot, is_bot, is_spectator, is_pov, kills, deaths, assists, score, damage, objective_ticks, first_bloods, match_rating, clan",
            )
            .eq("team_id", teamId)
            .in("match_id", uniqueMatchIds)
            .range(from, to),
        ).catch(() => null),
        admin.from("teams").select("name, logo_url").eq("id", teamId).maybeSingle(),
        admin
          .from("team_integrations")
          .select(
            "discord_results_webhook_url, discord_results_auto_post, discord_results_template, discord_results_default_tier",
          )
          .eq("team_id", teamId)
          .maybeSingle(),
        admin
          .from("discord_results_posts")
          .select("match_ids, posted_at")
          .eq("team_id", teamId)
          .order("posted_at", { ascending: false })
          .limit(200),
      ]);

      if (matchesRes.error || playerRows === null) {
        return reply.code(500).send({ error: "Failed to load matches for Discord results" });
      }
      if (intRes.error && !isMissingSchemaError(intRes.error)) {
        return reply.code(500).send({ error: "Failed to load Results Discord settings" });
      }
      if (postsRes.error && !isMissingTableError(postsRes.error)) {
        return reply.code(500).send({ error: "Failed to load Results Discord history" });
      }

      const matchRows = (matchesRes.data ?? []) as RawMatchRow[];
      const scrimIds = Array.from(
        new Set(
          matchRows
            .map((m) => m.scrim_id)
            .filter((id): id is string => typeof id === "string" && id.length > 0),
        ),
      );

      const scrimMap = new Map<string, { name: string | null; opponent: string | null }>();
      if (scrimIds.length > 0) {
        const { data: scrimRows, error: scrimErr } = await admin
          .from("scrims")
          .select("id, name, opponent")
          .eq("team_id", teamId)
          .in("id", scrimIds);
        if (scrimErr) {
          return reply.code(500).send({ error: "Failed to load scrim metadata" });
        }
        for (const s of scrimRows ?? []) {
          scrimMap.set(String(s.id), {
            name: typeof s.name === "string" ? s.name : null,
            opponent: typeof s.opponent === "string" ? s.opponent : null,
          });
        }
      }

      const playersByMatch = new Map<string, RawMatchPlayerRow[]>();
      for (const p of playerRows) {
        const list = playersByMatch.get(p.match_id) ?? [];
        list.push(p);
        playersByMatch.set(p.match_id, list);
      }

      const requestedSet = new Set(uniqueMatchIds);
      const postedAtByMatchId = new Map<string, string>();
      if (!postsRes.error) {
        for (const row of postsRes.data ?? []) {
          const postedAt = typeof row.posted_at === "string" ? row.posted_at : null;
          if (!postedAt) continue;
          const ids = Array.isArray(row.match_ids) ? row.match_ids : [];
          for (const mid of ids) {
            if (typeof mid === "string" && requestedSet.has(mid) && !postedAtByMatchId.has(mid)) {
              postedAtByMatchId.set(mid, postedAt);
            }
          }
        }
      }
      const postedMatchIds = uniqueMatchIds.filter((id) => postedAtByMatchId.has(id));

      const matches: ResultsMatchScoreboard[] = matchRows.map((m) => {
        const summaryObj = (m.summary_json ?? {}) as {
          recordedAt?: unknown;
          durationMs?: unknown;
          finalScore?: [unknown, unknown];
          focusTeam?: unknown;
          mapName?: unknown;
          mode?: unknown;
          players?: Array<Record<string, unknown>>;
        };

        const mode = String(m.mode ?? summaryObj.mode ?? "unknown");
        const mapName = String(m.map_name ?? summaryObj.mapName ?? "Unknown");
        const focusTeam: 0 | 1 =
          m.focus_team === 1
            ? 1
            : m.focus_team === 0
              ? 0
              : summaryObj.focusTeam === 1
                ? 1
                : 0;
        const score0 = Number(m.score_team0 ?? summaryObj.finalScore?.[0] ?? 0) || 0;
        const score1 = Number(m.score_team1 ?? summaryObj.finalScore?.[1] ?? 0) || 0;
        const recordedAt = toEpochMs(m.recorded_at, summaryObj.recordedAt);
        const durationMs = Number(m.duration_ms ?? summaryObj.durationMs ?? 0) || 0;
        const scrim = m.scrim_id ? scrimMap.get(m.scrim_id) : undefined;

        const hpZoneByPlayer = new Map<string, number>();
        if (mode === "hardpoint") {
          const presence = (
            m.analytics_json as {
              hardpoint?: {
                playerZonePresence?: Array<{ playerId?: unknown; onHillMs?: unknown }>;
              } | null;
            } | null
          )?.hardpoint?.playerZonePresence;
          if (Array.isArray(presence)) {
            for (const pz of presence) {
              if (
                typeof pz?.playerId === "string" &&
                typeof pz?.onHillMs === "number" &&
                Number.isFinite(pz.onHillMs)
              ) {
                hpZoneByPlayer.set(pz.playerId, Math.round(pz.onHillMs / 1000));
              }
            }
          }
        }

        const ratingByPlayer = new Map<string, number>();
        const ratingList = (
          m.analytics_json as {
            rating?: { players?: Array<{ playerId?: unknown; rating?: unknown }> } | null;
          } | null
        )?.rating?.players;
        if (Array.isArray(ratingList)) {
          for (const rp of ratingList) {
            if (
              typeof rp?.playerId === "string" &&
              typeof rp?.rating === "number" &&
              Number.isFinite(rp.rating)
            ) {
              ratingByPlayer.set(rp.playerId, rp.rating);
            }
          }
        }

        const resolveHillTimeSec = (playerUid: string, objectiveTicks: number): number | null => {
          if (mode !== "hardpoint") return null;
          const fromAnalytics = hpZoneByPlayer.get(playerUid);
          if (fromAnalytics !== undefined) {
            return fromAnalytics > 0 ? fromAnalytics : objectiveTicks > 0 ? objectiveTicks : fromAnalytics;
          }
          return objectiveTicks > 0 ? objectiveTicks : null;
        };

        const dbPlayers = playersByMatch.get(m.id) ?? [];
        const players: ResultsMatchPlayerRow[] =
          dbPlayers.length > 0
            ? dbPlayers.map((p) => {
                const playerUid = String(p.player_uid);
                const objectiveTicks = Number(p.objective_ticks ?? 0) || 0;
                const rawRating = p.match_rating;
                const parsedRating =
                  rawRating !== null &&
                  rawRating !== undefined &&
                  rawRating !== "" &&
                  Number.isFinite(Number(rawRating))
                    ? Number(rawRating)
                    : (ratingByPlayer.get(playerUid) ?? null);
                return {
                  playerUid,
                  ign: String(p.ign ?? ""),
                  team: p.team_slot === 1 ? 1 : 0,
                  isBot: Boolean(p.is_bot),
                  isSpectator: Boolean(p.is_spectator),
                  kills: Number(p.kills ?? 0) || 0,
                  deaths: Number(p.deaths ?? 0) || 0,
                  assists: Number(p.assists ?? 0) || 0,
                  score: Number(p.score ?? 0) || 0,
                  damage: Number(p.damage ?? 0) || 0,
                  objectiveTicks,
                  hillTimeSec: resolveHillTimeSec(playerUid, objectiveTicks),
                  firstBloods: Number(p.first_bloods ?? 0) || 0,
                  matchRating: parsedRating,
                  clan: typeof p.clan === "string" && p.clan.trim() ? p.clan.trim() : null,
                };
              })
            : (Array.isArray(summaryObj.players) ? summaryObj.players : []).map((sp) => {
                const playerUid = String(sp.id ?? sp.playerUid ?? "");
                const objectiveTicks = Number(sp.objectiveTicks ?? 0) || 0;
                return {
                  playerUid,
                  ign: String(sp.ign ?? ""),
                  team: sp.team === 1 ? 1 : 0,
                  isBot: Boolean(sp.isBot),
                  isSpectator: Boolean(sp.isSpectator),
                  kills: Number(sp.kills ?? 0) || 0,
                  deaths: Number(sp.deaths ?? 0) || 0,
                  assists: Number(sp.assists ?? 0) || 0,
                  score: Number(sp.score ?? 0) || 0,
                  damage: Number(sp.damage ?? 0) || 0,
                  objectiveTicks,
                  hillTimeSec: resolveHillTimeSec(playerUid, objectiveTicks),
                  firstBloods: Number(sp.firstBloods ?? 0) || 0,
                  matchRating: ratingByPlayer.get(playerUid) ?? null,
                  clan: typeof sp.clan === "string" && sp.clan.trim() ? sp.clan.trim() : null,
                };
              });

        return {
          matchId: m.id,
          scrimId: m.scrim_id ?? null,
          scrimName: scrim?.name ?? null,
          scrimOpponent: scrim?.opponent ?? null,
          mapName,
          mode,
          recordedAt,
          durationMs,
          focusTeam,
          finalScore: [score0, score1],
          alreadyPostedAt: postedAtByMatchId.get(m.id) ?? null,
          players,
        };
      });

      matches.sort(
        (a, b) =>
          a.recordedAt - b.recordedAt ||
          (orderIndex.get(a.matchId) ?? 0) - (orderIndex.get(b.matchId) ?? 0),
      );

      const intRow = intRes.error ? null : intRes.data;
      const rawResultsUrl =
        typeof intRow?.discord_results_webhook_url === "string"
          ? intRow.discord_results_webhook_url
          : null;
      const rawDefaultTier =
        typeof intRow?.discord_results_default_tier === "string" &&
        intRow.discord_results_default_tier.trim()
          ? intRow.discord_results_default_tier.trim()
          : null;

      return {
        teamName: (teamRes.data?.name as string | null) ?? "PRISM Team",
        teamLogoUrl: (teamRes.data?.logo_url as string | null) ?? null,
        resultsConfig: {
          configured: Boolean(rawResultsUrl),
          maskedUrl: maskDiscordWebhookUrl(rawResultsUrl),
          autoPost: Boolean(intRow?.discord_results_auto_post),
          template: resolveResultsTemplate(intRow?.discord_results_template),
          defaultTier: rawDefaultTier,
        },
        postedMatchIds,
        matches,
      };
    },
  );

  fastify.get<{ Params: { teamId: string } }>(
    "/api/teams/:teamId/discord-webhook/results/history",
    async (request, reply) => {
      if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
      const user = await verifySupabaseRequestUser(request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "Authentication required" });
      const teamId = z.string().uuid().parse(request.params.teamId);

      const admin = getAdminSupabaseClient();
      const { data: membership } = await admin
        .from("team_members")
        .select("role")
        .eq("team_id", teamId)
        .eq("user_id", user.userId)
        .maybeSingle();
      const canManage =
        user.isPlatformAdmin || membership?.role === "captain" || membership?.role === "coach";
      if (!canManage) {
        return reply
          .code(403)
          .send({ error: "Captain or coach role required to view Discord results history" });
      }

      const { data, error } = await admin
        .from("discord_results_posts")
        .select("id, match_ids, opponent, tier, format_label, series_result, match_count, posted_at")
        .eq("team_id", teamId)
        .order("posted_at", { ascending: false })
        .limit(100);

      if (error) {
        if (isMissingTableError(error)) {
          return { postedMatchIds: [], recentPosts: [] };
        }
        return reply.code(500).send({ error: "Failed to load Discord results history" });
      }

      const postedSet = new Set<string>();
      const recentPosts = (data ?? []).map((row) => {
        const matchIds = Array.isArray(row.match_ids)
          ? row.match_ids.filter((id): id is string => typeof id === "string")
          : [];
        for (const id of matchIds) postedSet.add(id);
        return {
          id: String(row.id),
          matchIds,
          opponent: (row.opponent as string | null) ?? null,
          tier: (row.tier as string | null) ?? null,
          formatLabel: (row.format_label as string | null) ?? null,
          seriesResult: (row.series_result as string | null) ?? null,
          matchCount: Number(row.match_count ?? matchIds.length),
          postedAt: String(row.posted_at),
        };
      });

      return {
        postedMatchIds: Array.from(postedSet),
        recentPosts,
      };
    },
  );

  fastify.post<{ Params: { teamId: string } }>(
    "/api/teams/:teamId/discord-webhook/results/post",
    async (request, reply) => {
      if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
      const user = await verifySupabaseRequestUser(request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "Authentication required" });
      const teamId = z.string().uuid().parse(request.params.teamId);

      const admin = getAdminSupabaseClient();
      const { data: membership } = await admin
        .from("team_members")
        .select("role")
        .eq("team_id", teamId)
        .eq("user_id", user.userId)
        .maybeSingle();
      const canManage =
        user.isPlatformAdmin || membership?.role === "captain" || membership?.role === "coach";
      if (!canManage) {
        return reply
          .code(403)
          .send({ error: "Captain or coach role required to post scrim results to Discord" });
      }

      if (!request.isMultipart()) {
        return reply.code(400).send({ error: "Expected multipart/form-data payload." });
      }

      let rawMetadata: string | null = null;
      const files: Array<{ filename: string; data: Uint8Array }> = [];
      let multipartError: { status: number; error: string } | null = null;

      for await (const part of request.parts()) {
        if (part.type === "field") {
          if (part.fieldname === "metadata") {
            rawMetadata = String(part.value ?? "");
          }
          continue;
        }

        const isAcceptedFileField =
          part.fieldname === "files" ||
          part.fieldname === "file" ||
          /^files\[\d+\]$/.test(part.fieldname);
        if (multipartError || !isAcceptedFileField) {
          part.file.resume();
          continue;
        }

        if (files.length >= 30) {
          multipartError = {
            status: 400,
            error: "At most 30 scoreboard PNG files are allowed per request.",
          };
          part.file.resume();
          continue;
        }

        const buf = await part.toBuffer();
        const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
        if (bytes.byteLength === 0 || !isValidPngBuffer(bytes)) {
          multipartError = {
            status: 400,
            error: "All uploaded attachments must be valid PNG images.",
          };
          continue;
        }
        if (bytes.byteLength > MAX_DISCORD_PNG_BYTES) {
          multipartError = {
            status: 413,
            error: "Each scoreboard PNG must be 1.2 MiB or smaller.",
          };
          continue;
        }

        files.push({
          filename: part.filename || `scoreboard_${files.length + 1}.png`,
          data: bytes,
        });
      }

      if (multipartError) {
        return reply.code(multipartError.status).send({ error: multipartError.error });
      }
      if (!rawMetadata) {
        return reply.code(400).send({ error: "Missing metadata field in multipart payload." });
      }

      let parsedMetadataJson: unknown;
      try {
        parsedMetadataJson = JSON.parse(rawMetadata);
      } catch {
        return reply.code(400).send({ error: "Invalid JSON in metadata field." });
      }
      const metadata = postDiscordResultsMetadataSchema.parse(parsedMetadataJson);

      if (files.length === 0) {
        return reply.code(400).send({ error: "At least one scoreboard PNG image is required." });
      }

      const chunks: Array<Array<{ filename: string; data: Uint8Array }>> = [];
      for (let i = 0; i < files.length; i += MAX_DISCORD_MULTIPART_FILES) {
        const slice = files.slice(i, i + MAX_DISCORD_MULTIPART_FILES);
        const chunkBytes = slice.reduce((sum, f) => sum + f.data.byteLength, 0);
        if (chunkBytes > MAX_DISCORD_MULTIPART_TOTAL_BYTES) {
          return reply.code(413).send({
            error: "Combined scoreboard PNG size exceeds the 4.0 MiB Discord batch limit.",
          });
        }
        chunks.push(slice);
      }

      const { data: integration, error: intErr } = await admin
        .from("team_integrations")
        .select("discord_results_webhook_url")
        .eq("team_id", teamId)
        .maybeSingle();

      if (intErr) {
        if (isMissingSchemaError(intErr)) {
          return reply.code(503).send({
            error: "Results Discord webhook database migration has not been applied yet.",
            code: "MIGRATION_REQUIRED",
          });
        }
        return reply.code(500).send({ error: "Failed to load Results Discord webhook settings" });
      }

      const webhookUrl = (integration?.discord_results_webhook_url as string | null) ?? null;
      if (!webhookUrl) {
        return reply.code(400).send({
          error:
            "No Results Discord webhook configured for this team. Add one under Team Admin → Discord Webhook.",
          code: "DISCORD_RESULTS_WEBHOOK_NOT_CONFIGURED",
        });
      }

      const uniqueMatchIds = Array.from(new Set(metadata.matchIds));
      const { data: ownedMatches, error: ownedErr } = await admin
        .from("matches")
        .select("id")
        .eq("team_id", teamId)
        .in("id", uniqueMatchIds);
      if (ownedErr) {
        return reply.code(500).send({ error: "Failed to verify team match ownership" });
      }
      const ownedSet = new Set((ownedMatches ?? []).map((m) => String(m.id)));
      const unowned = uniqueMatchIds.filter((id) => !ownedSet.has(id));
      if (unowned.length > 0) {
        return reply.code(403).send({
          error: "One or more selected matches do not belong to this team.",
          code: "MATCH_TEAM_MISMATCH",
        });
      }

      if (metadata.forceRepost !== true) {
        const { data: priorPosts, error: priorErr } = await admin
          .from("discord_results_posts")
          .select("match_ids")
          .eq("team_id", teamId)
          .overlaps("match_ids", uniqueMatchIds)
          .limit(50);

        if (priorErr && !isMissingTableError(priorErr)) {
          return reply.code(500).send({ error: "Failed to verify prior Discord results posts" });
        }

        if (!priorErr && priorPosts && priorPosts.length > 0) {
          const requestedSet = new Set(uniqueMatchIds);
          const overlapSet = new Set<string>();
          for (const row of priorPosts) {
            const ids = Array.isArray(row.match_ids) ? row.match_ids : [];
            for (const mid of ids) {
              if (typeof mid === "string" && requestedSet.has(mid)) {
                overlapSet.add(mid);
              }
            }
          }
          if (overlapSet.size > 0) {
            const alreadyPostedMatchIds = uniqueMatchIds.filter((id) => overlapSet.has(id));
            return reply.code(409).send({
              error: "One or more matches were already posted to Results Discord.",
              code: "RESULTS_ALREADY_POSTED",
              alreadyPostedMatchIds,
            });
          }
        }
      }

      for (let chunkIdx = 0; chunkIdx < chunks.length; chunkIdx++) {
        const chunk = chunks[chunkIdx];
        const startMap = chunkIdx * MAX_DISCORD_MULTIPART_FILES + 1;
        const endMap = startMap + chunk.length - 1;
        const chunkContent =
          chunkIdx === 0 ? metadata.content : `(continued — maps ${startMap}–${endMap})`;

        const sendRes = await postDiscordWebhookMultipart(webhookUrl, {
          content: chunkContent,
          files: chunk,
        });
        if (!sendRes.ok) {
          return reply.code(sendRes.status).send({ error: sendRes.error });
        }
      }

      const sortedUniqueIds = [...uniqueMatchIds].sort();
      const seriesFingerprint = crypto
        .createHash("sha256")
        .update(sortedUniqueIds.join(","))
        .digest("hex");
      const nowIso = new Date().toISOString();

      const { data: insertedPost, error: insertErr } = await admin
        .from("discord_results_posts")
        .insert({
          team_id: teamId,
          series_fingerprint: seriesFingerprint,
          match_ids: uniqueMatchIds,
          opponent: metadata.opponent || null,
          tier: metadata.tier || null,
          format_label: metadata.formatLabel || null,
          series_result: metadata.seriesResult || null,
          match_count: uniqueMatchIds.length,
          posted_by: user.userId,
          posted_at: nowIso,
        })
        .select("posted_at")
        .maybeSingle();

      if (insertErr && !isMissingTableError(insertErr)) {
        console.error("[discord-results] failed to record post log:", insertErr.message);
      }

      const postedAt =
        typeof insertedPost?.posted_at === "string" ? insertedPost.posted_at : nowIso;

      await recordTeamAuditLog(admin, {
        teamId,
        user,
        actorRole: user.isPlatformAdmin ? "admin" : membership?.role ?? "coach",
        action: "team.discord_results_post" as AuditAction,
        entityType: "team",
        entityId: teamId,
        summary: `Posted ${uniqueMatchIds.length} scrim result scoreboard${uniqueMatchIds.length === 1 ? "" : "s"}${metadata.opponent ? ` vs ${metadata.opponent}` : ""}${metadata.seriesResult ? ` (${metadata.seriesResult})` : ""} to Results Discord`,
        metadata: {
          matchCount: uniqueMatchIds.length,
          fileCount: files.length,
          opponent: metadata.opponent ?? null,
          tier: metadata.tier ?? null,
          formatLabel: metadata.formatLabel ?? null,
          seriesResult: metadata.seriesResult ?? null,
          forceRepost: Boolean(metadata.forceRepost),
        },
      });

      return {
        ok: true,
        postedMatchIds: uniqueMatchIds,
        postedAt,
      };
    },
  );
};
