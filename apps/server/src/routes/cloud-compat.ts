import crypto from "node:crypto";
import zlib from "node:zlib";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { getTacticalMapById, listTacticalMaps } from "@codm/maps";
import { decodeCrepV1 } from "@codm/replay-parser/crep";
import type { ReplayFlagOverride } from "@codm/replay-parser";
import type { MapCalibrationRecord, ReplaySummary } from "../types.js";
import { recordTeamAuditLog, resolveProfileNameMap } from "../services/audit-log.js";
import { ingestRawBufferToTeam, mergeExistingCloudMatches } from "../services/cloud-ingest.js";
import { sanitizeFilename } from "../services/replay-ingest.js";
import {
  applyAliasesToSummary,
  computeMentalStats,
  evaluateObjectiveFromRows,
  filterCloudMatchRows,
  loadTeamAliasMap,
  loadUserPerspective,
  normalizeCloudSummary,
  resolveCloudFocusContext,
  resolveSummaryFocusTeam,
  saveUserPerspective,
  type CloudMatchRow,
  type CloudScrimRow,
} from "../services/cloud-analytics.js";
import {
  getAdminSupabaseClient,
  isCloudSupabaseEnabled,
  verifySupabaseRequestUser,
  type AuthenticatedUser,
} from "../services/supabase.js";

const uuidSchema = z.string().uuid();

interface TeamCtx {
  user: AuthenticatedUser;
  teamId: string;
  role: "captain" | "coach" | "player" | "admin";
}

async function resolveUser(authHeader: unknown): Promise<AuthenticatedUser | null> {
  if (!isCloudSupabaseEnabled()) return null;
  return verifySupabaseRequestUser(authHeader);
}

async function resolveTeamCtx(
  authHeader: unknown,
  teamIdHeader: unknown,
  allowedRoles?: Array<"captain" | "coach" | "player">,
): Promise<TeamCtx | { status: number; error: string }> {
  if (!isCloudSupabaseEnabled()) {
    return { status: 503, error: "Supabase cloud backend is not configured" };
  }
  const user = await verifySupabaseRequestUser(authHeader);
  if (!user) return { status: 401, error: "Authentication required" };

  const admin = getAdminSupabaseClient();
  let teamId = uuidSchema.safeParse(teamIdHeader).success ? String(teamIdHeader) : "";

  if (!teamId) {
    const { data: firstMembership } = await admin
      .from("team_members")
      .select("team_id")
      .eq("user_id", user.userId)
      .limit(1)
      .maybeSingle();
    if (firstMembership?.team_id) {
      teamId = String(firstMembership.team_id);
    } else if (user.isPlatformAdmin) {
      const { data: firstTeam } = await admin.from("teams").select("id").limit(1).maybeSingle();
      if (firstTeam?.id) teamId = String(firstTeam.id);
    }
  }
  if (!teamId) return { status: 400, error: "No active team workspace selected" };

  const { data: membership } = await admin
    .from("team_members")
    .select("role")
    .eq("team_id", teamId)
    .eq("user_id", user.userId)
    .maybeSingle();

  if (!membership && !user.isPlatformAdmin) {
    return { status: 403, error: "Forbidden: not a member of this team" };
  }
  const role = (membership?.role as "captain" | "coach" | "player" | undefined) ?? "admin";
  if (allowedRoles && !user.isPlatformAdmin && !allowedRoles.includes(role as "captain" | "coach" | "player")) {
    return { status: 403, error: `Forbidden: requires role ${allowedRoles.join(" or ")}` };
  }
  return { user, teamId, role };
}

function mapCalibrationRow(row: {
  map_id: string;
  mode: string;
  world_to_pixel: unknown;
  reflect_z: boolean;
  p1: unknown;
  p2: unknown;
  w1: unknown;
  w2: unknown;
  image_storage_path: string | null;
  transform: unknown;
  notes: string | null;
  updated_at: string;
}): MapCalibrationRecord {
  return {
    mapId: row.map_id,
    mode:
      row.mode === "local_image" ||
      row.mode === "blueprint" ||
      row.mode === "tactical" ||
      row.mode === "ingame" ||
      row.mode === "v1" ||
      row.mode === "v2"
        ? row.mode
        : "svg",
    worldToPixel: row.world_to_pixel as MapCalibrationRecord["worldToPixel"],
    reflectZ: Boolean(row.reflect_z),
    p1: (row.p1 as MapCalibrationRecord["p1"]) ?? null,
    p2: (row.p2 as MapCalibrationRecord["p2"]) ?? null,
    w1: (row.w1 as MapCalibrationRecord["w1"]) ?? null,
    w2: (row.w2 as MapCalibrationRecord["w2"]) ?? null,
    imageFilename: row.image_storage_path ?? null,
    notes: row.notes ?? null,
    transform: (row.transform as MapCalibrationRecord["transform"]) ?? null,
    updatedAt: Date.parse(row.updated_at) || Date.now(),
  };
}

function formatRosterRow(r: {
  id: string;
  name: string;
  anchor_player_id: string | null;
  member_ids: string[] | null;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}) {
  return {
    id: r.id,
    name: r.name,
    anchorPlayerId: r.anchor_player_id ?? null,
    memberIds: r.member_ids ?? [],
    isDefault: Boolean(r.is_default),
    createdAt: Date.parse(r.created_at) || Date.now(),
    updatedAt: Date.parse(r.updated_at) || Date.now(),
  };
}

const ALL_OBJECTIVE_METRICS = [
  "untraded_isolated_pct",
  "utility_pressure_pct",
  "no_gun_deaths",
  "hp_3rd_arrival_sec",
  "snd_first_blood_win_pct",
  "match_rating",
  "kd",
  "late_rotations_pct",
  "died_rotating_pct",
  "caught_sprinting_pct",
  "nade_void_pct",
  "trades_per_map",
  "duel_close_pct",
  "duel_mid_pct",
  "skill_wasted",
] as const;

const OBJECTIVE_MATCH_COLS = [
  "id, scrim_id, room_type, mode, map_id, map_name, score_team0, score_team1, focus_team, team_tag, recorded_at, created_at, summary_json",
  "gfPlayers:analytics_json->gunfights->players",
  "gfTeams:analytics_json->gunfights->teams",
  "rtPlayers:analytics_json->rating->players",
  "utilPlayers:analytics_json->utility->players",
  "utilTeams:analytics_json->utility->teams",
  "hpFull:analytics_json->hardpoint",
  "sndFull:analytics_json->snd",
  "ctrlFull:analytics_json->control",
].join(", ");

function hydrateObjectiveRows(data: unknown[] | null): CloudMatchRow[] {
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    ...(r as unknown as CloudMatchRow),
    analytics_json: {
      gunfights: { players: (r.gfPlayers as unknown[]) ?? [], teams: (r.gfTeams as unknown[]) ?? [{}, {}] },
      rating: { players: (r.rtPlayers as unknown[]) ?? [] },
      utility: { players: (r.utilPlayers as unknown[]) ?? [], teams: (r.utilTeams as unknown[]) ?? [{}, {}] },
      hardpoint: (r.hpFull as Record<string, unknown>) ?? null,
      snd: (r.sndFull as Record<string, unknown>) ?? null,
      control: (r.ctrlFull as Record<string, unknown>) ?? null,
    } as never,
  }));
}

export const cloudCompatRoutes: FastifyPluginAsync = async (fastify) => {
  // --- Global Maps & Calibrations (Developer writes, everyone reads) ---
  fastify.get("/api/maps", async () => {
    const admin = getAdminSupabaseClient();
    const [calRes, nameRes] = await Promise.all([
      admin.from("global_map_calibrations").select("*"),
      admin.from("global_map_names").select("map_id, display_name"),
    ]);
    const calibrations = (calRes.data ?? []).map(mapCalibrationRow);
    const customNames = new Map<number, string>();
    for (const r of nameRes.data ?? []) {
      customNames.set(Number(r.map_id), String(r.display_name));
    }
    const calById = new Map(calibrations.map((c) => [c.mapId, c]));
    const maps = listTacticalMaps().map((m) => {
      const cal = calById.get(String(m.mapId)) ?? calById.get(m.slug) ?? null;
      return {
        ...m,
        displayName: customNames.get(m.mapId) ?? m.displayName,
        calibration: cal,
        userImageUrl: cal?.imageFilename ?? null,
      };
    });
    return {
      maps,
      calibrations,
      customNames: Object.fromEntries(customNames.entries()),
    };
  });

  fastify.get("/api/maps/point-geometry", async () => {
    const admin = getAdminSupabaseClient();
    const { data } = await admin
      .from("platform_settings")
      .select("key, value_json")
      .like("key", "map_point_geometry:%");
    const records: Record<string, unknown> = {};
    for (const r of data ?? []) {
      const slug = String(r.key).slice("map_point_geometry:".length);
      if (slug) records[slug] = r.value_json;
    }
    return { records };
  });

  fastify.get<{ Params: { slug: string } }>("/api/maps/:slug/point-geometry", async (request) => {
    const admin = getAdminSupabaseClient();
    const { data } = await admin
      .from("platform_settings")
      .select("value_json")
      .eq("key", `map_point_geometry:${request.params.slug}`)
      .maybeSingle();
    return { slug: request.params.slug, record: data?.value_json ?? null };
  });

  fastify.put<{ Params: { slug: string } }>("/api/maps/:slug/point-geometry", async (request, reply) => {
    const user = await resolveUser(request.headers.authorization);
    if (!user?.isPlatformAdmin) return reply.code(403).send({ error: "Platform Admin required" });
    const admin = getAdminSupabaseClient();
    const body = request.body as Record<string, unknown>;
    const record = { ...body, slug: request.params.slug, updatedAt: Date.now() };
    await admin.from("platform_settings").upsert({
      key: `map_point_geometry:${request.params.slug}`,
      value_json: record,
    });
    return { slug: request.params.slug, record };
  });

  fastify.get<{ Params: { slug: string } }>("/api/maps/:slug/guide-cloud", async (request, reply) => {
    const slug = request.params.slug.trim().toLowerCase();
    const mapEntry = getTacticalMapById(slug);
    if (!mapEntry) return reply.code(404).send({ error: "Unknown map slug" });
    const admin = getAdminSupabaseClient();
    const { data } = await admin
      .from("platform_settings")
      .select("value_json")
      .eq("key", `map_guide_cloud:${mapEntry.slug}`)
      .maybeSingle();
    if (data?.value_json && typeof data.value_json === "object") {
      return data.value_json;
    }
    return {
      slug: mapEntry.slug,
      hasTelemetry: false,
      pts: [],
      hills: [],
      plants: [],
      spawns: [],
      anchors: [],
    };
  });

  fastify.patch<{ Params: { mapId: string } }>("/api/maps/:mapId", async (request, reply) => {
    const user = await resolveUser(request.headers.authorization);
    if (!user?.isPlatformAdmin) return reply.code(403).send({ error: "Platform Admin required" });
    const idNum = Number(request.params.mapId);
    if (!Number.isInteger(idNum) || idNum <= 0) {
      return reply.code(400).send({ error: "Invalid numeric mapId" });
    }
    const body = z
      .object({ displayName: z.string().trim().max(80).nullable() })
      .parse(request.body ?? {});
    const admin = getAdminSupabaseClient();
    const trimmed = body.displayName?.trim() || "";
    if (!trimmed) {
      await admin.from("global_map_names").delete().eq("map_id", idNum);
    } else {
      await admin.from("global_map_names").upsert({
        map_id: idNum,
        display_name: trimmed,
        updated_by: user.userId,
      });
    }
    return {
      mapId: idNum,
      displayName: trimmed || getTacticalMapById(idNum)?.displayName || `Map #${idNum}`,
    };
  });

  fastify.get<{ Params: { mapId: string } }>("/api/maps/:mapId", async (request, reply) => {
    const mapId = request.params.mapId;
    const tacticalMap = getTacticalMapById(mapId) ?? null;
    const admin = getAdminSupabaseClient();
    const { data } = await admin
      .from("global_map_calibrations")
      .select("*")
      .in("map_id", tacticalMap ? [mapId, String(tacticalMap.mapId), tacticalMap.slug] : [mapId])
      .limit(1);
    const cal = data?.[0] ? mapCalibrationRow(data[0]) : null;
    if (!tacticalMap && !cal) return reply.code(404).send({ error: "Map not found" });
    return {
      map: tacticalMap,
      calibration: cal,
      userImageUrl: cal?.imageFilename ?? null,
    };
  });

  fastify.put<{ Params: { mapId: string } }>("/api/maps/:mapId/calibration", async (request, reply) => {
    const user = await resolveUser(request.headers.authorization);
    if (!user?.isPlatformAdmin) return reply.code(403).send({ error: "Platform Admin required" });
    const body = z
      .object({
        mode: z.enum(["svg", "local_image", "blueprint", "tactical", "ingame", "v1", "v2"]),
        worldToPixel: z.array(z.number()).length(6),
        reflectZ: z.boolean().optional().default(true),
        p1: z.any().nullable().optional(),
        p2: z.any().nullable().optional(),
        w1: z.any().nullable().optional(),
        w2: z.any().nullable().optional(),
        notes: z.string().nullable().optional(),
        transform: z.any().nullable().optional(),
      })
      .parse(request.body);
    const admin = getAdminSupabaseClient();
    const { data, error } = await admin
      .from("global_map_calibrations")
      .upsert({
        map_id: request.params.mapId,
        mode: body.mode,
        world_to_pixel: body.worldToPixel,
        reflect_z: body.reflectZ,
        p1: body.p1 ?? null,
        p2: body.p2 ?? null,
        w1: body.w1 ?? null,
        w2: body.w2 ?? null,
        notes: body.notes ?? null,
        transform: body.transform ?? null,
        updated_by: user.userId,
      })
      .select("*")
      .single();
    if (error) return reply.code(500).send({ error: error.message });
    return { calibration: mapCalibrationRow(data) };
  });

  // --- Team-Scoped Replays ---
  fastify.get("/api/replays", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const q = z
      .object({
        scrimId: z.string().min(1).optional(),
        teamTag: z.string().trim().min(1).optional(),
        mode: z.enum(["hardpoint", "snd", "control", "training", "unknown"]).optional(),
        roomType: z.enum(["custom", "ranked", "training", "all"]).optional(),
        mapId: z.coerce.number().int().optional(),
        includeTraining: z
          .enum(["true", "false", "1", "0"])
          .optional()
          .transform((v) => (v === undefined ? true : v === "true" || v === "1")),
        includeFlagged: z
          .enum(["true", "false", "1", "0"])
          .optional()
          .transform((v) => v === "true" || v === "1"),
        onlyFlagged: z
          .enum(["true", "false", "1", "0"])
          .optional()
          .transform((v) => v === "true" || v === "1"),
      })
      .parse(request.query ?? {});

    const admin = getAdminSupabaseClient();
    const [mRes, flaggedCountRes, focusCtx, aliasMap] = await Promise.all([
      admin
        .from("matches")
        .select(
          "id, scrim_id, room_type, mode, map_id, map_name, score_team0, score_team1, focus_team, team_tag, recorded_at, created_at, crep_version, pov_count, notes, duration_ms, quality_flags, flag_override, is_flagged_effective, uploaded_by, summary_json",
        )
        .eq("team_id", ctx.teamId)
        .order("recorded_at", { ascending: false })
        .limit(250),
      admin
        .from("matches")
        .select("id", { count: "exact", head: true })
        .eq("team_id", ctx.teamId)
        .eq("is_flagged_effective", true),
      resolveCloudFocusContext(admin, ctx.teamId, ctx.user.userId, { teamTag: q.teamTag }),
      loadTeamAliasMap(admin, ctx.teamId),
    ]);
    if (mRes.error) return reply.code(500).send({ error: mRes.error.message });

    const filtered = filterCloudMatchRows(
      (mRes.data ?? []) as CloudMatchRow[],
      {
        scrimId: q.scrimId,
        teamTag: q.teamTag,
        mode: q.mode,
        roomType: q.roomType,
        mapId: q.mapId,
        includeTraining: q.includeTraining,
        includeFlagged: q.includeFlagged,
        onlyFlagged: q.onlyFlagged,
      },
      { rosters: focusCtx.rosters },
    );

    const nameMap = await resolveProfileNameMap(
      admin,
      filtered.map((r) => r.uploaded_by ?? null),
    );

    return {
      flaggedCount: flaggedCountRes.count ?? 0,
      replays: filtered.map((r) => {
        const s = applyAliasesToSummary(normalizeCloudSummary(r), aliasMap);
        return {
          ...s,
          uploadedByName: r.uploaded_by ? nameMap.get(String(r.uploaded_by)) ?? null : null,
          focusTeam: resolveSummaryFocusTeam(s, focusCtx.focusPlayerIds, focusCtx.focusClanTag),
        };
      }),
    };
  });

  // Member-visible replay Import History (emails strictly hidden unless Platform Admin)
  fastify.get("/api/replays/import-history", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });

    const q = z
      .object({
        action: z.string().trim().max(40).optional(),
        actorUserId: z.string().uuid().optional(),
        batchId: z.string().uuid().optional(),
        search: z.string().trim().max(120).optional(),
        limit: z.coerce.number().int().min(1).max(200).optional().default(100),
        offset: z.coerce.number().int().min(0).optional().default(0),
      })
      .parse(request.query ?? {});

    const admin = getAdminSupabaseClient();
    let query = admin
      .from("team_audit_logs")
      .select(
        "id, team_id, actor_user_id, actor_name, actor_email, actor_role, action, entity_type, entity_id, summary, metadata_json, created_at",
        { count: "exact" },
      )
      .eq("team_id", ctx.teamId)
      .eq("entity_type", "replay")
      .order("created_at", { ascending: false })
      .range(q.offset, q.offset + q.limit - 1);

    if (q.action) query = query.eq("action", q.action);
    if (q.actorUserId) query = query.eq("actor_user_id", q.actorUserId);
    if (q.batchId) query = query.contains("metadata_json", { batchId: q.batchId });
    if (q.search) {
      const safe = q.search.replace(/[,()%]/g, " ").trim();
      if (safe) {
        query = ctx.user.isPlatformAdmin
          ? query.or(`summary.ilike.%${safe}%,actor_name.ilike.%${safe}%,actor_email.ilike.%${safe}%`)
          : query.or(`summary.ilike.%${safe}%,actor_name.ilike.%${safe}%`);
      }
    }

    const [{ data, error, count }, actorsRes] = await Promise.all([
      query,
      admin
        .from("team_audit_logs")
        .select("actor_user_id, actor_name, actor_role")
        .eq("team_id", ctx.teamId)
        .eq("entity_type", "replay")
        .order("created_at", { ascending: false })
        .limit(500),
    ]);
    if (error) return reply.code(500).send({ error: error.message });

    const actorMap = new Map<string, { userId: string; name: string; role: string }>();
    for (const a of actorsRes.data ?? []) {
      const uid = a.actor_user_id ? String(a.actor_user_id) : "";
      if (!uid || actorMap.has(uid)) continue;
      actorMap.set(uid, {
        userId: uid,
        name: String(a.actor_name ?? "Member"),
        role: String(a.actor_role ?? "member"),
      });
    }

    return {
      logs: (data ?? []).map((r) => ({
        id: r.id,
        teamId: r.team_id,
        actorUserId: r.actor_user_id,
        actorName: r.actor_name,
        actorEmail: ctx.user.isPlatformAdmin ? r.actor_email : null,
        actorRole: r.actor_role,
        action: r.action,
        entityType: r.entity_type,
        entityId: r.entity_id,
        summary: r.summary,
        metadata: r.metadata_json ?? {},
        createdAt: r.created_at,
      })),
      total: count ?? 0,
      actors: Array.from(actorMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
    };
  });

  // Bulk delete replays (Captain, Coach, or Platform Admin only)
  fastify.post("/api/replays/bulk-delete", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"], ["captain", "coach"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const body = z
      .object({
        ids: z.array(z.string().uuid()).min(1).max(100),
      })
      .parse(request.body ?? {});

    const uniqueIds = Array.from(new Set(body.ids));
    const batchId = crypto.randomUUID();
    const admin = getAdminSupabaseClient();

    const { data: matches, error: fetchErr } = await admin
      .from("matches")
      .select("id, crep_storage_path, map_name, mode, filename, quality_flags")
      .eq("team_id", ctx.teamId)
      .in("id", uniqueIds);
    if (fetchErr) return reply.code(500).send({ error: fetchErr.message });
    if (!matches || matches.length === 0) {
      return { deletedCount: 0, deletedIds: [] };
    }

    const matchIds = matches.map((m) => String(m.id));
    const { data: povs } = await admin
      .from("match_povs")
      .select("raw_storage_path")
      .eq("team_id", ctx.teamId)
      .in("match_id", matchIds);

    const { error: delErr } = await admin
      .from("matches")
      .delete()
      .eq("team_id", ctx.teamId)
      .in("id", matchIds);
    if (delErr) return reply.code(500).send({ error: delErr.message });

    const crepPaths = matches.map((m) => String(m.crep_storage_path)).filter(Boolean);
    if (crepPaths.length > 0) {
      await admin.storage.from("replays-crep").remove(crepPaths).catch(() => {});
    }
    const rawPaths = (povs ?? []).map((p) => p.raw_storage_path).filter((p): p is string => Boolean(p));
    if (rawPaths.length > 0) {
      await admin.storage.from("replays-raw").remove(rawPaths).catch(() => {});
    }

    await Promise.all(
      matches.map((match) =>
        recordTeamAuditLog(admin, {
          teamId: ctx.teamId,
          user: ctx.user,
          actorRole: ctx.role,
          action: "replay.delete",
          entityType: "replay",
          entityId: String(match.id),
          summary: `Deleted replay ${match.map_name ?? match.filename ?? match.id} (${String(match.mode ?? "").toUpperCase()})`,
          metadata: {
            batchId,
            bulkDelete: true,
            filename: match.filename,
            mapName: match.map_name,
            mode: match.mode,
            qualityFlags: match.quality_flags ?? [],
          },
        }),
      ),
    );

    return { deletedCount: matchIds.length, deletedIds: matchIds, batchId };
  });

  fastify.get<{ Params: { id: string } }>("/api/replays/:id", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const matchId = uuidSchema.safeParse(request.params.id);
    if (!matchId.success) return reply.code(400).send({ error: "Invalid replay ID" });

    const admin = getAdminSupabaseClient();
    const { data: match, error } = await admin
      .from("matches")
      .select(
        "id, team_id, scrim_id, match_session_id, primary_sha256, filename, crep_storage_path, crep_version, pov_count, region, package_name, recorded_at, map_id, map_name, mode, room_type, duration_ms, score_team0, score_team1, focus_team, team_tag, notes, quality_flags, flag_override, is_flagged_effective, uploaded_by, summary_json, created_at",
      )
      .eq("id", matchId.data)
      .eq("team_id", ctx.teamId)
      .maybeSingle();
    if (error) return reply.code(500).send({ error: error.message });
    if (!match) return reply.code(404).send({ error: "Replay not found" });

    const [povRes, dlRes] = await Promise.all([
      admin
        .from("match_povs")
        .select("id, match_id, sha256, filename, pov_player_uid, uploaded_by, created_at")
        .eq("match_id", match.id)
        .eq("team_id", ctx.teamId)
        .order("created_at", { ascending: true }),
      admin.storage.from("replays-crep").download(match.crep_storage_path),
    ]);
    if (dlRes.error || !dlRes.data) {
      return reply.code(500).send({ error: "Failed to load replay .crep from storage" });
    }
    const nameMap = await resolveProfileNameMap(admin, [
      match.uploaded_by as string | null,
      ...(povRes.data ?? []).map((p) => p.uploaded_by as string | null),
    ]);
    const bytes = new Uint8Array(await dlRes.data.arrayBuffer());
    const replay = decodeCrepV1(
      bytes,
      (c) => new Uint8Array(zlib.gunzipSync(c, { maxOutputLength: 64 * 1024 * 1024 })),
    );
    const summary = {
      ...normalizeCloudSummary(match as unknown as CloudMatchRow),
      uploadedByName: match.uploaded_by ? nameMap.get(String(match.uploaded_by)) ?? null : null,
    };
    const body = {
      replay,
      metaRow: {
        id: summary.id,
        sha256: summary.sha256,
        filename: summary.filename,
        rawPath: "",
        region: summary.region,
        packageName: summary.packageName,
        matchSessionId: summary.matchSessionId,
        recordedAt: summary.recordedAt,
        mapId: summary.mapId,
        mapName: summary.mapName,
        mode: summary.mode,
        roomType: summary.roomType,
        durationMs: summary.durationMs,
        scoreTeam0: summary.finalScore[0],
        scoreTeam1: summary.finalScore[1],
        scrimId: summary.scrimId,
        teamTag: summary.teamTag ?? null,
        notes: summary.notes,
        qualityFlags: summary.qualityFlags ?? [],
        flagOverride: summary.flagOverride ?? null,
        isFlagged: Boolean(summary.isFlagged),
        uploadedByUserId: summary.uploadedByUserId ?? null,
        uploadedByName: summary.uploadedByName ?? null,
        createdAt: summary.createdAt,
      },
      summary,
      povs: (povRes.data ?? []).map((p) => ({
        id: p.id,
        replayId: p.match_id,
        sha256: p.sha256,
        filename: p.filename,
        povPlayerId: p.pov_player_uid,
        rawPath: "",
        uploadedByUserId: p.uploaded_by ?? null,
        uploadedByName: p.uploaded_by ? nameMap.get(String(p.uploaded_by)) ?? null : null,
        createdAt: Date.parse(String(p.created_at)) || summary.createdAt,
      })),
    };

    const acceptEnc = String(request.headers["accept-encoding"] ?? "").toLowerCase();
    const wantsGzip = acceptEnc
      .split(",")
      .some((part) => {
        const [enc, ...params] = part.trim().split(";");
        if (enc.trim() !== "gzip") return false;
        const qParam = params.find((p) => p.trim().startsWith("q="));
        if (!qParam) return true;
        const qVal = Number(qParam.trim().slice(2));
        return Number.isFinite(qVal) && qVal > 0;
      });
    if (wantsGzip) {
      const jsonStr = JSON.stringify(body);
      if (jsonStr.length > 65_536) {
        const gz = zlib.gzipSync(Buffer.from(jsonStr, "utf8"));
        return reply
          .header("Content-Type", "application/json; charset=utf-8")
          .header("Content-Encoding", "gzip")
          .header("Vary", "Accept-Encoding")
          .send(gz);
      }
    }
    return body;
  });

  fastify.patch<{ Params: { id: string } }>("/api/replays/:id", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"], ["captain", "coach"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const parsedId = uuidSchema.safeParse(request.params.id);
    if (!parsedId.success) return reply.code(400).send({ error: "Invalid replay ID" });
    const body = z
      .object({
        scrimId: z.string().uuid().nullable().optional(),
        teamTag: z.string().trim().max(80).nullable().optional(),
        mapName: z.string().min(1).max(200).optional(),
        notes: z.string().max(4000).nullable().optional(),
        flagOverride: z.enum(["keep", "flagged"]).nullable().optional(),
      })
      .parse(request.body ?? {});
    const admin = getAdminSupabaseClient();
    if (body.scrimId) {
      const { data: scrim } = await admin
        .from("scrims")
        .select("id")
        .eq("id", body.scrimId)
        .eq("team_id", ctx.teamId)
        .maybeSingle();
      if (!scrim) return reply.code(400).send({ error: "Unknown scrimId for active team" });
    }
    const { data: existing } = await admin
      .from("matches")
      .select("quality_flags, flag_override, summary_json")
      .eq("id", parsedId.data)
      .eq("team_id", ctx.teamId)
      .maybeSingle();
    if (!existing) return reply.code(404).send({ error: "Replay not found" });

    const prevOverride = (existing.flag_override ?? null) as ReplayFlagOverride | null;
    const nextSummary: ReplaySummary = {
      ...(existing.summary_json as ReplaySummary),
      ...(body.scrimId !== undefined ? { scrimId: body.scrimId } : {}),
      ...(body.teamTag !== undefined ? { teamTag: body.teamTag } : {}),
      ...(body.mapName !== undefined ? { mapName: body.mapName } : {}),
      ...(body.notes !== undefined ? { notes: body.notes } : {}),
      ...(body.flagOverride !== undefined ? { flagOverride: body.flagOverride } : {}),
    };
    const patch: Record<string, unknown> = { summary_json: nextSummary };
    if (body.scrimId !== undefined) patch.scrim_id = body.scrimId;
    if (body.teamTag !== undefined) patch.team_tag = body.teamTag;
    if (body.mapName !== undefined) patch.map_name = body.mapName;
    if (body.notes !== undefined) patch.notes = body.notes;
    if (body.flagOverride !== undefined) patch.flag_override = body.flagOverride;

    const { data, error } = await admin
      .from("matches")
      .update(patch)
      .eq("id", parsedId.data)
      .eq("team_id", ctx.teamId)
      .select(
        "id, scrim_id, room_type, mode, map_id, map_name, score_team0, score_team1, focus_team, team_tag, recorded_at, created_at, crep_version, pov_count, notes, duration_ms, quality_flags, flag_override, is_flagged_effective, uploaded_by, summary_json",
      )
      .maybeSingle();
    if (error) return reply.code(500).send({ error: "Failed to update replay" });
    if (!data) return reply.code(404).send({ error: "Replay not found" });

    const isFlagOverrideOnly =
      body.flagOverride !== undefined &&
      body.flagOverride !== prevOverride &&
      body.scrimId === undefined &&
      body.teamTag === undefined &&
      body.mapName === undefined &&
      body.notes === undefined;

    if (body.flagOverride !== undefined && body.flagOverride !== prevOverride) {
      const overrideLabel =
        body.flagOverride === "keep"
          ? "Kept as valid scrim"
          : body.flagOverride === "flagged"
            ? "Marked as flagged/non-scrim"
            : "Reset flag override to auto";
      await recordTeamAuditLog(admin, {
        teamId: ctx.teamId,
        user: ctx.user,
        actorRole: ctx.role,
        action: "replay.flag_override",
        entityType: "replay",
        entityId: parsedId.data,
        summary: `${overrideLabel}: ${nextSummary.mapName ?? parsedId.data}`,
        metadata: {
          previous: prevOverride,
          next: body.flagOverride,
          qualityFlags: existing.quality_flags ?? [],
        },
      });
    }

    if (!isFlagOverrideOnly && (body.scrimId !== undefined || body.teamTag !== undefined || body.mapName !== undefined || body.notes !== undefined)) {
      await recordTeamAuditLog(admin, {
        teamId: ctx.teamId,
        user: ctx.user,
        actorRole: ctx.role,
        action: "replay.update",
        entityType: "replay",
        entityId: parsedId.data,
        summary: `Updated replay metadata for ${nextSummary.mapName ?? parsedId.data}`,
        metadata: { fields: Object.keys(body) },
      });
    }
    const nameMap = await resolveProfileNameMap(admin, [data.uploaded_by as string | null]);
    return {
      summary: {
        ...normalizeCloudSummary(data as CloudMatchRow),
        uploadedByName: data.uploaded_by ? nameMap.get(String(data.uploaded_by)) ?? null : null,
      },
    };
  });

  fastify.delete<{ Params: { id: string } }>("/api/replays/:id", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"], ["captain", "coach"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const parsedId = uuidSchema.safeParse(request.params.id);
    if (!parsedId.success) return reply.code(400).send({ error: "Invalid replay ID" });
    const admin = getAdminSupabaseClient();
    const { data: match } = await admin
      .from("matches")
      .select("id, crep_storage_path, map_name, mode, filename, quality_flags")
      .eq("id", parsedId.data)
      .eq("team_id", ctx.teamId)
      .maybeSingle();
    if (!match) return reply.code(404).send({ error: "Replay not found" });
    const { data: povs } = await admin
      .from("match_povs")
      .select("raw_storage_path")
      .eq("match_id", match.id)
      .eq("team_id", ctx.teamId);
    const { error: delErr } = await admin
      .from("matches")
      .delete()
      .eq("id", match.id)
      .eq("team_id", ctx.teamId);
    if (delErr) return reply.code(500).send({ error: "Failed to delete replay" });
    await admin.storage.from("replays-crep").remove([match.crep_storage_path]).catch(() => {});
    const rawPaths = (povs ?? [])
      .map((p) => p.raw_storage_path)
      .filter((p): p is string => Boolean(p));
    if (rawPaths.length > 0) {
      await admin.storage.from("replays-raw").remove(rawPaths).catch(() => {});
    }
    await recordTeamAuditLog(admin, {
      teamId: ctx.teamId,
      user: ctx.user,
      actorRole: ctx.role,
      action: "replay.delete",
      entityType: "replay",
      entityId: match.id,
      summary: `Deleted replay ${match.map_name ?? match.filename ?? match.id} (${String(match.mode ?? "").toUpperCase()})`,
      metadata: { filename: match.filename, mapName: match.map_name, mode: match.mode, qualityFlags: match.quality_flags ?? [] },
    });
    return { deleted: true, id: match.id };
  });

  fastify.post<{ Params: { id: string } }>("/api/replays/:id/merge-pov", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });

    const primaryId = uuidSchema.safeParse(request.params.id);
    if (!primaryId.success) return reply.code(400).send({ error: "Invalid primary replay ID" });

    try {
      if (request.isMultipart()) {
        const part = await request.file();
        if (!part) return reply.code(400).send({ error: "No POV file uploaded" });
        const buf = await part.toBuffer();
        const res = await ingestRawBufferToTeam({
          teamId: ctx.teamId,
          buffer: new Uint8Array(buf),
          filename: sanitizeFilename(part.filename || "pov.bin"),
          uploadedBy: ctx.user.userId,
        });
        return {
          ok: true,
          merged: res.merged,
          matchId: res.matchId,
          povCount: res.povCount,
          summary: res.summary,
        };
      }

      const bodySchema = z.object({ secondaryReplayId: z.string().uuid() });
      const parsedBody = bodySchema.safeParse(request.body);
      if (!parsedBody.success) {
        return reply.code(400).send({ error: "Valid secondaryReplayId UUID is required" });
      }

      const out = await mergeExistingCloudMatches({
        teamId: ctx.teamId,
        primaryMatchId: primaryId.data,
        secondaryMatchId: parsedBody.data.secondaryReplayId,
        actorUserId: ctx.user.userId,
      });

      return {
        ok: true,
        merged: true,
        id: out.matchId,
        removedSecondaryId: out.removedSecondaryId,
        povCount: out.povCount,
        replay: out.replay,
        summary: out.summary,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to merge POV replays";
      const status = msg.includes("not found") ? 404 : 400;
      return reply.code(status).send({ error: msg });
    }
  });

  // --- Scrims / Teams / Rosters / Players / Perspective ---
  fastify.get("/api/scrims", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const q = z.object({ teamTag: z.string().trim().min(1).optional() }).parse(request.query ?? {});
    const admin = getAdminSupabaseClient();

    const [scrimRes, matchRes, focusCtx] = await Promise.all([
      admin
        .from("scrims")
        .select("id, name, opponent, team_tag, played_at, notes, created_at")
        .eq("team_id", ctx.teamId)
        .order("played_at", { ascending: false, nullsFirst: false }),
      admin
        .from("matches")
        .select("id, scrim_id, room_type, mode, map_id, map_name, score_team0, score_team1, focus_team, team_tag, recorded_at, created_at, quality_flags, flag_override, is_flagged_effective, summary_json")
        .eq("team_id", ctx.teamId),
      resolveCloudFocusContext(admin, ctx.teamId, ctx.user.userId, { teamTag: q.teamTag }),
    ]);
    if (scrimRes.error) return reply.code(500).send({ error: scrimRes.error.message });

    const isRosterFilter = Boolean(q.teamTag?.startsWith("roster:"));
    const scrims = ((scrimRes.data ?? []) as CloudScrimRow[]).filter(
      (s) => !q.teamTag || isRosterFilter || (s.team_tag ?? "").toLowerCase() === q.teamTag.toLowerCase(),
    );
    const replays = filterCloudMatchRows(
      (matchRes.data ?? []) as CloudMatchRow[],
      { includeTraining: false, includeFlagged: false, teamTag: q.teamTag },
      { rosters: focusCtx.rosters },
    ).map((r) => normalizeCloudSummary(r));

    return {
      scrims: scrims.map((s) => {
        const linked = replays.filter((r) => r.scrimId === s.id);
        let wins = 0;
        let losses = 0;
        for (const r of linked) {
          const ft = resolveSummaryFocusTeam(r, focusCtx.focusPlayerIds, focusCtx.focusClanTag);
          const opp = ft === 0 ? 1 : 0;
          if (r.finalScore[ft] > r.finalScore[opp]) wins += 1;
          else if (r.finalScore[ft] < r.finalScore[opp]) losses += 1;
        }
        return {
          id: s.id,
          name: s.name,
          opponent: s.opponent,
          teamTag: s.team_tag,
          playedAt: s.played_at,
          notes: s.notes,
          createdAt: Date.parse(s.created_at) || Date.now(),
          replayCount: linked.length,
          wins,
          losses,
        };
      }),
    };
  });

  fastify.post("/api/scrims", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"], ["captain", "coach"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const body = z
      .object({
        name: z.string().trim().min(1).max(200),
        opponent: z.string().trim().max(200).nullable().optional(),
        teamTag: z.string().trim().max(80).nullable().optional(),
        playedAt: z.number().int().nullable().optional(),
        notes: z.string().max(4000).nullable().optional(),
      })
      .parse(request.body);
    const admin = getAdminSupabaseClient();
    const { data, error } = await admin
      .from("scrims")
      .insert({
        team_id: ctx.teamId,
        name: body.name,
        opponent: body.opponent ?? null,
        team_tag: body.teamTag ?? null,
        played_at: body.playedAt ?? Date.now(),
        notes: body.notes ?? null,
        created_by: ctx.user.userId,
      })
      .select("id, name, opponent, team_tag, played_at, notes, created_at")
      .single();
    if (error) return reply.code(500).send({ error: "Failed to create scrim" });
    await recordTeamAuditLog(admin, {
      teamId: ctx.teamId,
      user: ctx.user,
      actorRole: ctx.role,
      action: "scrim.create",
      entityType: "scrim",
      entityId: data.id,
      summary: `Created scrim "${data.name}"${data.opponent ? ` vs ${data.opponent}` : ""}`,
      metadata: { name: data.name, opponent: data.opponent, teamTag: data.team_tag },
    });
    return reply.code(201).send({
      scrim: {
        id: data.id,
        name: data.name,
        opponent: data.opponent,
        teamTag: data.team_tag,
        playedAt: data.played_at,
        notes: data.notes,
        createdAt: Date.parse(data.created_at) || Date.now(),
      },
    });
  });

  fastify.patch<{ Params: { id: string } }>("/api/scrims/:id", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"], ["captain", "coach"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const parsedId = uuidSchema.safeParse(request.params.id);
    if (!parsedId.success) return reply.code(400).send({ error: "Invalid scrim ID" });
    const body = z
      .object({
        name: z.string().trim().min(1).max(200).optional(),
        opponent: z.string().trim().max(200).nullable().optional(),
        teamTag: z.string().trim().max(80).nullable().optional(),
        playedAt: z.number().int().nullable().optional(),
        notes: z.string().max(4000).nullable().optional(),
      })
      .parse(request.body ?? {});
    const patch: Record<string, unknown> = {};
    if (body.name !== undefined) patch.name = body.name;
    if (body.opponent !== undefined) patch.opponent = body.opponent;
    if (body.teamTag !== undefined) patch.team_tag = body.teamTag;
    if (body.playedAt !== undefined) patch.played_at = body.playedAt;
    if (body.notes !== undefined) patch.notes = body.notes;
    const admin = getAdminSupabaseClient();
    const { data, error } = await admin
      .from("scrims")
      .update(patch)
      .eq("id", parsedId.data)
      .eq("team_id", ctx.teamId)
      .select("id, name, opponent, team_tag, played_at, notes, created_at")
      .maybeSingle();
    if (error) return reply.code(500).send({ error: "Failed to update scrim" });
    if (!data) return reply.code(404).send({ error: "Scrim not found" });
    await recordTeamAuditLog(admin, {
      teamId: ctx.teamId,
      user: ctx.user,
      actorRole: ctx.role,
      action: "scrim.update",
      entityType: "scrim",
      entityId: data.id,
      summary: `Updated scrim "${data.name}"`,
      metadata: { fields: Object.keys(body) },
    });
    return {
      scrim: {
        id: data.id,
        name: data.name,
        opponent: data.opponent,
        teamTag: data.team_tag,
        playedAt: data.played_at,
        notes: data.notes,
        createdAt: Date.parse(data.created_at) || Date.now(),
      },
    };
  });

  fastify.delete<{ Params: { id: string } }>("/api/scrims/:id", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"], ["captain", "coach"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const parsedId = uuidSchema.safeParse(request.params.id);
    if (!parsedId.success) return reply.code(400).send({ error: "Invalid scrim ID" });
    const admin = getAdminSupabaseClient();
    const { data: scRow, error } = await admin
      .from("scrims")
      .delete()
      .eq("id", parsedId.data)
      .eq("team_id", ctx.teamId)
      .select("id, name")
      .maybeSingle();
    if (error) return reply.code(500).send({ error: "Failed to delete scrim" });
    if (!scRow) return reply.code(404).send({ error: "Scrim not found" });
    await recordTeamAuditLog(admin, {
      teamId: ctx.teamId,
      user: ctx.user,
      actorRole: ctx.role,
      action: "scrim.delete",
      entityType: "scrim",
      entityId: scRow.id,
      summary: `Deleted scrim "${scRow.name}"`,
    });
    return { deleted: true, id: scRow.id };
  });

  fastify.get("/api/teams", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const admin = getAdminSupabaseClient();
    const [rostersRes, tagRes, perspective] = await Promise.all([
      admin.from("team_rosters").select("*").eq("team_id", ctx.teamId).order("is_default", { ascending: false }),
      admin.from("matches").select("team_tag").eq("team_id", ctx.teamId).not("team_tag", "is", null).limit(5000),
      loadUserPerspective(admin, ctx.teamId, ctx.user.userId),
    ]);
    const tags = Array.from(
      new Set((tagRes.data ?? []).map((t) => String(t.team_tag ?? "").trim()).filter(Boolean)),
    ).sort();
    return {
      teams: tags,
      rosters: (rostersRes.data ?? []).map(formatRosterRow),
      perspective,
    };
  });

  fastify.get("/api/players", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const admin = getAdminSupabaseClient();
    const loadAllPlayers = async () => {
      const rows: Array<{
        player_uid: string;
        ign: string;
        matches: { recorded_at?: number | string } | Array<{ recorded_at?: number | string }> | null;
      }> = [];
      for (let from = 0; from < 50_000; from += 1000) {
        const { data, error } = await admin
          .from("match_players")
          .select("player_uid, ign, matches!inner(recorded_at)")
          .eq("team_id", ctx.teamId)
          .eq("is_bot", false)
          .eq("is_spectator", false)
          .range(from, from + 999);
        if (error) return { data: rows, error };
        const chunk = (data ?? []) as typeof rows;
        rows.push(...chunk);
        if (chunk.length < 1000) break;
      }
      return { data: rows, error: null };
    };
    const [pRes, aRes] = await Promise.all([
      loadAllPlayers(),
      admin
        .from("player_aliases")
        .select("player_key, canonical_name, alias, notes, created_at")
        .eq("team_id", ctx.teamId),
    ]);

    const aliasByUid = new Map<string, { canonicalName: string | null; notes: string | null }>();
    for (const a of aRes.data ?? []) {
      aliasByUid.set(String(a.player_key), {
        canonicalName: a.canonical_name ? String(a.canonical_name).trim() : null,
        notes: a.notes ? String(a.notes) : null,
      });
    }

    const map = new Map<
      string,
      { id: string; latestIgn: string; latestAt: number; allIgns: Set<string>; matchesCount: number }
    >();
    for (const r of pRes.data ?? []) {
      const uid = String(r.player_uid);
      const clean = String(r.ign || uid).trim();
      const matchObj = Array.isArray(r.matches) ? r.matches[0] : r.matches;
      const recordedAt = Number((matchObj as { recorded_at?: number | string } | null)?.recorded_at ?? 0);
      const cur = map.get(uid);
      if (!cur) {
        map.set(uid, {
          id: uid,
          latestIgn: clean,
          latestAt: recordedAt,
          allIgns: new Set([clean]),
          matchesCount: 1,
        });
      } else {
        cur.matchesCount += 1;
        cur.allIgns.add(clean);
        if (recordedAt >= cur.latestAt) {
          cur.latestAt = recordedAt;
          cur.latestIgn = clean;
        }
      }
    }

    return {
      players: Array.from(map.values())
        .map((p) => {
          const ov = aliasByUid.get(p.id);
          const canonical = ov?.canonicalName || null;
          return {
            id: p.id,
            ign: canonical ?? p.latestIgn,
            latestIgn: p.latestIgn,
            canonicalName: canonical,
            aliasOverride: Boolean(canonical),
            notes: ov?.notes ?? null,
            allIgns: Array.from(p.allIgns).sort(),
            matchesCount: p.matchesCount,
            customCount: p.matchesCount,
            lastSeenAt: p.latestAt || Date.now(),
          };
        })
        .sort((a, b) => b.matchesCount - a.matchesCount),
    };
  });

  fastify.get("/api/players/aliases", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const admin = getAdminSupabaseClient();
    const { data, error } = await admin
      .from("player_aliases")
      .select("id, player_key, alias, canonical_name, team_tag, notes, created_at")
      .eq("team_id", ctx.teamId)
      .order("created_at", { ascending: false });
    if (error) return reply.code(500).send({ error: error.message });
    return {
      aliases: (data ?? []).map((a) => ({
        id: a.id,
        playerUid: a.player_key,
        alias: a.alias,
        canonicalName: a.canonical_name,
        teamTag: a.team_tag,
        notes: a.notes,
        createdAt: a.created_at,
      })),
    };
  });

  fastify.put<{ Params: { playerUid: string } }>(
    "/api/players/:playerUid/alias",
    async (request, reply) => {
      const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
      if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
      const playerUid = z.string().trim().min(1).max(64).parse(request.params.playerUid);
      const body = z
        .object({
          canonicalName: z.string().trim().min(1).max(64),
          alias: z.string().trim().max(64).optional(),
          notes: z.string().trim().max(240).nullable().optional(),
        })
        .parse(request.body ?? {});

      const admin = getAdminSupabaseClient();
      const isStaff = ctx.user.isPlatformAdmin || ctx.role === "captain" || ctx.role === "coach";
      if (!isStaff) {
        const { data: prof } = await admin
          .from("profiles")
          .select("codm_player_uid")
          .eq("id", ctx.user.userId)
          .maybeSingle();
        if (!prof?.codm_player_uid || String(prof.codm_player_uid) !== playerUid) {
          return reply.code(403).send({ error: "Only Captains, Coaches, or the linked player can rename this UID" });
        }
      }

      const { data: prev } = await admin
        .from("player_aliases")
        .select("canonical_name")
        .eq("team_id", ctx.teamId)
        .eq("player_key", playerUid)
        .maybeSingle();

      const { data, error } = await admin
        .from("player_aliases")
        .upsert(
          {
            team_id: ctx.teamId,
            player_key: playerUid,
            alias: body.alias?.trim() || body.canonicalName,
            canonical_name: body.canonicalName,
            notes: body.notes ?? null,
          },
          { onConflict: "team_id,player_key" },
        )
        .select("id, player_key, alias, canonical_name, notes, created_at")
        .single();
      if (error) return reply.code(500).send({ error: error.message });

      await recordTeamAuditLog(admin, {
        teamId: ctx.teamId,
        user: ctx.user,
        actorRole: ctx.role,
        action: "player.alias_update",
        entityType: "player",
        entityId: playerUid,
        summary: `Set IGN for UID ${playerUid} to "${body.canonicalName}"${prev?.canonical_name ? ` (was "${prev.canonical_name}")` : ""}`,
        metadata: {
          playerUid,
          fromName: prev?.canonical_name ?? null,
          toName: body.canonicalName,
        },
      });

      return {
        alias: {
          id: data.id,
          playerUid: data.player_key,
          alias: data.alias,
          canonicalName: data.canonical_name,
          notes: data.notes,
          createdAt: data.created_at,
        },
      };
    },
  );

  fastify.delete<{ Params: { playerUid: string } }>(
    "/api/players/:playerUid/alias",
    async (request, reply) => {
      const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
      if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
      const playerUid = z.string().trim().min(1).max(64).parse(request.params.playerUid);
      const admin = getAdminSupabaseClient();
      const isStaff = ctx.user.isPlatformAdmin || ctx.role === "captain" || ctx.role === "coach";
      if (!isStaff) {
        const { data: prof } = await admin
          .from("profiles")
          .select("codm_player_uid")
          .eq("id", ctx.user.userId)
          .maybeSingle();
        if (!prof?.codm_player_uid || String(prof.codm_player_uid) !== playerUid) {
          return reply.code(403).send({ error: "Only Captains, Coaches, or the linked player can reset this UID" });
        }
      }
      const { data: prev } = await admin
        .from("player_aliases")
        .select("canonical_name")
        .eq("team_id", ctx.teamId)
        .eq("player_key", playerUid)
        .maybeSingle();
      await admin.from("player_aliases").delete().eq("team_id", ctx.teamId).eq("player_key", playerUid);
      if (prev) {
        await recordTeamAuditLog(admin, {
          teamId: ctx.teamId,
          user: ctx.user,
          actorRole: ctx.role,
          action: "player.alias_reset",
          entityType: "player",
          entityId: playerUid,
          summary: `Reset custom IGN for UID ${playerUid} (was "${prev.canonical_name}")`,
          metadata: { playerUid, prevName: prev.canonical_name },
        });
      }
      return { deleted: true, playerUid };
    },
  );

  fastify.get("/api/perspective", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const admin = getAdminSupabaseClient();
    const perspective = await loadUserPerspective(admin, ctx.teamId, ctx.user.userId);
    return { perspective };
  });

  fastify.put("/api/perspective", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const body = z
      .object({
        playerId: z.string().nullable().optional(),
        rosterId: z.string().uuid().nullable().optional(),
      })
      .parse(request.body ?? {});
    const admin = getAdminSupabaseClient();
    const canSetDefault = ctx.role === "captain" || ctx.role === "coach" || ctx.role === "admin";
    const perspective = await saveUserPerspective(admin, ctx.teamId, ctx.user.userId, body, canSetDefault);
    return { perspective };
  });

  fastify.get("/api/rosters", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const admin = getAdminSupabaseClient();
    const [rostersRes, perspective] = await Promise.all([
      admin.from("team_rosters").select("*").eq("team_id", ctx.teamId).order("is_default", { ascending: false }),
      loadUserPerspective(admin, ctx.teamId, ctx.user.userId),
    ]);
    return {
      rosters: (rostersRes.data ?? []).map(formatRosterRow),
      perspective,
    };
  });

  fastify.post("/api/rosters", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"], ["captain", "coach"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const body = z
      .object({
        id: z.string().uuid().optional(),
        name: z.string().trim().min(1).max(120),
        anchorPlayerId: z.string().trim().min(1).nullable().optional(),
        memberIds: z.array(z.string().trim().min(1)).max(50).default([]),
        isDefault: z.boolean().optional().default(false),
      })
      .parse(request.body ?? {});
    const admin = getAdminSupabaseClient();
    if (body.id) {
      const { data: existing } = await admin
        .from("team_rosters")
        .select("id, team_id")
        .eq("id", body.id)
        .maybeSingle();
      if (existing && existing.team_id !== ctx.teamId) {
        return reply.code(404).send({ error: "Roster not found" });
      }
      if (body.isDefault) {
        await admin.from("team_rosters").update({ is_default: false }).eq("team_id", ctx.teamId);
      }
      const { data, error } = existing
        ? await admin
            .from("team_rosters")
            .update({
              name: body.name,
              anchor_player_id: body.anchorPlayerId ?? null,
              member_ids: body.memberIds,
              is_default: body.isDefault,
              updated_at: new Date().toISOString(),
            })
            .eq("id", body.id)
            .eq("team_id", ctx.teamId)
            .select("*")
            .single()
        : await admin
            .from("team_rosters")
            .insert({
              id: body.id,
              team_id: ctx.teamId,
              name: body.name,
              anchor_player_id: body.anchorPlayerId ?? null,
              member_ids: body.memberIds,
              is_default: body.isDefault,
            })
            .select("*")
            .single();
      if (error || !data) return reply.code(500).send({ error: "Failed to save roster" });
      if (body.isDefault) {
        await admin.from("teams").update({ default_roster_id: data.id }).eq("id", ctx.teamId);
      }
      await recordTeamAuditLog(admin, {
        teamId: ctx.teamId,
        user: ctx.user,
        actorRole: ctx.role,
        action: existing ? "roster.update" : "roster.create",
        entityType: "roster",
        entityId: data.id,
        summary: `Saved roster "${data.name}" (${body.memberIds.length} members)`,
        metadata: { name: data.name, memberCount: body.memberIds.length, isDefault: body.isDefault },
      });
      return reply.code(existing ? 200 : 201).send({ roster: formatRosterRow(data) });
    }
    if (body.isDefault) {
      await admin.from("team_rosters").update({ is_default: false }).eq("team_id", ctx.teamId);
    }
    const { data, error } = await admin
      .from("team_rosters")
      .insert({
        id: crypto.randomUUID(),
        team_id: ctx.teamId,
        name: body.name,
        anchor_player_id: body.anchorPlayerId ?? null,
        member_ids: body.memberIds,
        is_default: body.isDefault,
      })
      .select("*")
      .single();
    if (error || !data) return reply.code(500).send({ error: "Failed to save roster" });
    if (body.isDefault) {
      await admin.from("teams").update({ default_roster_id: data.id }).eq("id", ctx.teamId);
    }
    await recordTeamAuditLog(admin, {
      teamId: ctx.teamId,
      user: ctx.user,
      actorRole: ctx.role,
      action: "roster.create",
      entityType: "roster",
      entityId: data.id,
      summary: `Saved roster "${data.name}" (${body.memberIds.length} members)`,
      metadata: { name: data.name, memberCount: body.memberIds.length, isDefault: body.isDefault },
    });
    return reply.code(201).send({ roster: formatRosterRow(data) });
  });

  fastify.patch<{ Params: { id: string } }>("/api/rosters/:id", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"], ["captain", "coach"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const parsedId = uuidSchema.safeParse(request.params.id);
    if (!parsedId.success) return reply.code(400).send({ error: "Invalid roster ID" });
    const body = z
      .object({
        name: z.string().trim().min(1).max(120).optional(),
        anchorPlayerId: z.string().trim().min(1).nullable().optional(),
        memberIds: z.array(z.string().trim().min(1)).max(50).optional(),
        isDefault: z.boolean().optional(),
      })
      .parse(request.body ?? {});
    const admin = getAdminSupabaseClient();
    if (body.isDefault) {
      await admin.from("team_rosters").update({ is_default: false }).eq("team_id", ctx.teamId);
    }
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (body.name !== undefined) patch.name = body.name;
    if (body.anchorPlayerId !== undefined) patch.anchor_player_id = body.anchorPlayerId;
    if (body.memberIds !== undefined) patch.member_ids = body.memberIds;
    if (body.isDefault !== undefined) patch.is_default = body.isDefault;

    const { data, error } = await admin
      .from("team_rosters")
      .update(patch)
      .eq("id", parsedId.data)
      .eq("team_id", ctx.teamId)
      .select("*")
      .maybeSingle();
    if (error) return reply.code(500).send({ error: "Failed to update roster" });
    if (!data) return reply.code(404).send({ error: "Roster not found" });
    if (body.isDefault) {
      await admin.from("teams").update({ default_roster_id: data.id }).eq("id", ctx.teamId);
    }
    await recordTeamAuditLog(admin, {
      teamId: ctx.teamId,
      user: ctx.user,
      actorRole: ctx.role,
      action: "roster.update",
      entityType: "roster",
      entityId: data.id,
      summary: `Updated roster "${data.name}"`,
      metadata: { fields: Object.keys(body) },
    });
    return { roster: formatRosterRow(data) };
  });

  fastify.delete<{ Params: { id: string } }>("/api/rosters/:id", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"], ["captain", "coach"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const parsedId = uuidSchema.safeParse(request.params.id);
    if (!parsedId.success) return reply.code(400).send({ error: "Invalid roster ID" });
    const admin = getAdminSupabaseClient();
    const { data: rRow, error } = await admin
      .from("team_rosters")
      .delete()
      .eq("id", parsedId.data)
      .eq("team_id", ctx.teamId)
      .select("id, name")
      .maybeSingle();
    if (error) return reply.code(500).send({ error: "Failed to delete roster" });
    if (!rRow) return reply.code(404).send({ error: "Roster not found" });
    await recordTeamAuditLog(admin, {
      teamId: ctx.teamId,
      user: ctx.user,
      actorRole: ctx.role,
      action: "roster.delete",
      entityType: "roster",
      entityId: rRow.id,
      summary: `Deleted roster "${rRow.name}"`,
    });
    return { deleted: true, id: rRow.id };
  });

  // --- Annotations ---
  fastify.get<{ Params: { replayId: string } }>("/api/annotations/:replayId", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const admin = getAdminSupabaseClient();
    const { data } = await admin
      .from("annotations")
      .select("*")
      .eq("team_id", ctx.teamId)
      .eq("match_id", request.params.replayId)
      .order("created_at", { ascending: true });
    return {
      replayId: request.params.replayId,
      annotations: (data ?? []).map((a) => ({
        id: a.id,
        replayId: a.match_id,
        roundLabel: a.round_label,
        tMs: a.t_ms,
        kind: a.kind,
        geometry: a.geometry_json,
        label: a.label,
        color: a.color,
        createdAt: Date.parse(a.created_at) || Date.now(),
      })),
    };
  });

  const createAnnotationSchema = z.object({
    replayId: z.string().uuid().optional(),
    roundLabel: z.string().nullable().optional(),
    tMs: z.number().nullable().optional(),
    kind: z.string().default("stroke"),
    geometry: z.any(),
    label: z.string().max(240).nullable().optional(),
    color: z.string().max(32).nullable().optional(),
  });

  const insertAnnotation = async (
    teamId: string,
    userId: string,
    matchId: string,
    body: z.infer<typeof createAnnotationSchema>,
  ) => {
    const admin = getAdminSupabaseClient();
    return admin
      .from("annotations")
      .insert({
        team_id: teamId,
        match_id: matchId,
        round_label: body.roundLabel ?? null,
        t_ms: body.tMs ?? null,
        kind: body.kind,
        geometry_json: body.geometry,
        label: body.label ?? null,
        color: body.color ?? null,
        created_by: userId,
      })
      .select("*")
      .single();
  };

  fastify.post("/api/annotations", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const body = createAnnotationSchema.extend({ replayId: z.string().uuid() }).parse(request.body);
    const { data, error } = await insertAnnotation(ctx.teamId, ctx.user.userId, body.replayId, body);
    if (error) return reply.code(500).send({ error: error.message });
    return reply.code(201).send({
      annotation: {
        id: data.id,
        replayId: data.match_id,
        roundLabel: data.round_label,
        tMs: data.t_ms,
        kind: data.kind,
        geometry: data.geometry_json,
        label: data.label,
        color: data.color,
        createdAt: Date.parse(data.created_at) || Date.now(),
      },
    });
  });

  fastify.post<{ Params: { replayId: string } }>("/api/annotations/:replayId", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const body = createAnnotationSchema.parse(request.body);
    const { data, error } = await insertAnnotation(ctx.teamId, ctx.user.userId, request.params.replayId, body);
    if (error) return reply.code(500).send({ error: error.message });
    return reply.code(201).send({
      annotation: {
        id: data.id,
        replayId: data.match_id,
        roundLabel: data.round_label,
        tMs: data.t_ms,
        kind: data.kind,
        geometry: data.geometry_json,
        label: data.label,
        color: data.color,
        createdAt: Date.parse(data.created_at) || Date.now(),
      },
    });
  });

  const patchAnnotationHandler = async (
    authHeader: string | undefined,
    teamHeader: string | string[] | undefined,
    annotationId: string,
    rawBody: unknown,
    reply: { code: (s: number) => { send: (v: unknown) => unknown } },
  ) => {
    const ctx = await resolveTeamCtx(authHeader, teamHeader);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const body = z
      .object({
        label: z.string().trim().max(240).nullable().optional(),
        color: z.string().trim().max(32).nullable().optional(),
        roundLabel: z.string().trim().max(80).nullable().optional(),
        tMs: z.number().nullable().optional(),
      })
      .parse(rawBody ?? {});
    const patch: Record<string, unknown> = {};
    if (body.label !== undefined) patch.label = body.label;
    if (body.color !== undefined) patch.color = body.color;
    if (body.roundLabel !== undefined) patch.round_label = body.roundLabel;
    if (body.tMs !== undefined) patch.t_ms = body.tMs;
    const admin = getAdminSupabaseClient();
    const { data, error } = await admin
      .from("annotations")
      .update(patch)
      .eq("id", annotationId)
      .eq("team_id", ctx.teamId)
      .select("*")
      .maybeSingle();
    if (error) return reply.code(500).send({ error: error.message });
    if (!data) return reply.code(404).send({ error: "Annotation not found" });
    return {
      annotation: {
        id: data.id,
        replayId: data.match_id,
        roundLabel: data.round_label,
        tMs: data.t_ms,
        kind: data.kind,
        geometry: data.geometry_json,
        label: data.label,
        color: data.color,
        createdAt: Date.parse(data.created_at) || Date.now(),
      },
    };
  };

  fastify.patch<{ Params: { id: string } }>("/api/annotations/:id", async (request, reply) =>
    patchAnnotationHandler(
      request.headers.authorization,
      request.headers["x-team-id"],
      request.params.id,
      request.body,
      reply,
    ),
  );

  fastify.patch<{ Params: { replayId: string; annotationId: string } }>(
    "/api/annotations/:replayId/:annotationId",
    async (request, reply) =>
      patchAnnotationHandler(
        request.headers.authorization,
        request.headers["x-team-id"],
        request.params.annotationId,
        request.body,
        reply,
      ),
  );

  fastify.delete<{ Params: { id: string } }>("/api/annotations/:id", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const parsedId = uuidSchema.safeParse(request.params.id);
    if (!parsedId.success) return reply.code(400).send({ error: "Invalid annotation ID" });
    const admin = getAdminSupabaseClient();
    const { data: existing } = await admin
      .from("annotations")
      .select("id, created_by")
      .eq("id", parsedId.data)
      .eq("team_id", ctx.teamId)
      .maybeSingle();
    if (!existing) return reply.code(404).send({ error: "Annotation not found" });
    if (
      existing.created_by !== ctx.user.userId &&
      !ctx.user.isPlatformAdmin &&
      ctx.role !== "captain" &&
      ctx.role !== "coach"
    ) {
      return reply.code(403).send({ error: "Only the author or team staff can delete this annotation" });
    }
    const { error } = await admin
      .from("annotations")
      .delete()
      .eq("id", parsedId.data)
      .eq("team_id", ctx.teamId);
    if (error) return reply.code(500).send({ error: "Failed to delete annotation" });
    return { deleted: true, id: parsedId.data };
  });

  fastify.delete<{ Params: { replayId: string; annotationId: string } }>(
    "/api/annotations/:replayId/:annotationId",
    async (request, reply) => {
      const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
      if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
      const parsedId = uuidSchema.safeParse(request.params.annotationId);
      if (!parsedId.success) return reply.code(400).send({ error: "Invalid annotation ID" });
      const admin = getAdminSupabaseClient();
      const { data: existing } = await admin
        .from("annotations")
        .select("id, created_by")
        .eq("id", parsedId.data)
        .eq("team_id", ctx.teamId)
        .maybeSingle();
      if (!existing) return reply.code(404).send({ error: "Annotation not found" });
      if (
        existing.created_by !== ctx.user.userId &&
        !ctx.user.isPlatformAdmin &&
        ctx.role !== "captain" &&
        ctx.role !== "coach"
      ) {
        return reply.code(403).send({ error: "Only the author or team staff can delete this annotation" });
      }
      const { error } = await admin
        .from("annotations")
        .delete()
        .eq("id", parsedId.data)
        .eq("team_id", ctx.teamId);
      if (error) return reply.code(500).send({ error: "Failed to delete annotation" });
      return { deleted: true, id: parsedId.data };
    },
  );

  // --- Playbook Strats & Callouts ---
  fastify.get("/api/strats", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const q = z.object({ mapId: z.string().optional() }).parse(request.query);
    const admin = getAdminSupabaseClient();
    let query = admin.from("strats").select("*").eq("team_id", ctx.teamId).order("updated_at", { ascending: false });
    if (q.mapId) query = query.eq("map_id", q.mapId);
    const { data } = await query;
    return {
      strats: (data ?? []).map((s) => ({
        id: s.id,
        mapId: s.map_id,
        mode: s.mode,
        title: s.title,
        side: s.side,
        tags: s.tags ?? [],
        strokes: s.strokes_json ?? [],
        notes: s.notes,
        updatedAt: Date.parse(s.updated_at) || Date.now(),
      })),
    };
  });

  fastify.post("/api/strats", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const body = z
      .object({
        id: z.string().uuid().optional(),
        mapId: z.string().min(1).max(64),
        mode: z.string().min(1).max(40).default("hardpoint"),
        title: z.string().trim().min(1).max(160),
        side: z.string().max(40).nullable().optional(),
        tags: z.array(z.string().max(40)).max(20).default([]),
        strokes: z.array(z.record(z.unknown())).max(1000).default([]),
        notes: z.string().max(4000).nullable().optional(),
      })
      .parse(request.body);
    const admin = getAdminSupabaseClient();
    const payload = {
      team_id: ctx.teamId,
      map_id: body.mapId,
      mode: body.mode,
      title: body.title,
      side: body.side ?? null,
      tags: body.tags,
      strokes_json: body.strokes,
      notes: body.notes ?? null,
      updated_at: new Date().toISOString(),
    };
    let data;
    let error;
    if (body.id) {
      const { data: existing } = await admin
        .from("strats")
        .select("id, team_id, created_by")
        .eq("id", body.id)
        .maybeSingle();
      if (existing) {
        if (existing.team_id !== ctx.teamId) {
          return reply.code(404).send({ error: "Strat not found" });
        }
        if (
          existing.created_by !== ctx.user.userId &&
          !ctx.user.isPlatformAdmin &&
          ctx.role !== "captain" &&
          ctx.role !== "coach"
        ) {
          return reply.code(403).send({ error: "Only the author or team staff can edit this strat" });
        }
        ({ data, error } = await admin
          .from("strats")
          .update(payload)
          .eq("id", body.id)
          .eq("team_id", ctx.teamId)
          .select("*")
          .single());
      } else {
        ({ data, error } = await admin
          .from("strats")
          .insert({ id: body.id, ...payload, created_by: ctx.user.userId })
          .select("*")
          .single());
      }
    } else {
      ({ data, error } = await admin
        .from("strats")
        .insert({ id: crypto.randomUUID(), ...payload, created_by: ctx.user.userId })
        .select("*")
        .single());
    }
    if (error || !data) return reply.code(500).send({ error: "Failed to save strat" });
    return reply.code(201).send({
      strat: {
        id: data.id,
        mapId: data.map_id,
        mode: data.mode,
        title: data.title,
        side: data.side,
        tags: data.tags ?? [],
        strokes: data.strokes_json ?? [],
        notes: data.notes,
        updatedAt: Date.parse(data.updated_at) || Date.now(),
      },
    });
  });

  fastify.patch<{ Params: { id: string } }>("/api/strats/:id", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const parsedId = uuidSchema.safeParse(request.params.id);
    if (!parsedId.success) return reply.code(400).send({ error: "Invalid strat ID" });
    const body = z
      .object({
        title: z.string().trim().min(1).max(160).optional(),
        mode: z.string().min(1).max(40).optional(),
        side: z.string().trim().max(40).nullable().optional(),
        tags: z.array(z.string().max(40)).max(20).optional(),
        strokes: z.array(z.record(z.unknown())).max(1000).optional(),
        notes: z.string().max(4000).nullable().optional(),
      })
      .parse(request.body ?? {});
    const admin = getAdminSupabaseClient();
    const { data: existing } = await admin
      .from("strats")
      .select("id, created_by")
      .eq("id", parsedId.data)
      .eq("team_id", ctx.teamId)
      .maybeSingle();
    if (!existing) return reply.code(404).send({ error: "Strat not found" });
    if (
      existing.created_by !== ctx.user.userId &&
      !ctx.user.isPlatformAdmin &&
      ctx.role !== "captain" &&
      ctx.role !== "coach"
    ) {
      return reply.code(403).send({ error: "Only the author or team staff can edit this strat" });
    }
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (body.title !== undefined) patch.title = body.title;
    if (body.mode !== undefined) patch.mode = body.mode;
    if (body.side !== undefined) patch.side = body.side;
    if (body.tags !== undefined) patch.tags = body.tags;
    if (body.strokes !== undefined) patch.strokes_json = body.strokes;
    if (body.notes !== undefined) patch.notes = body.notes;
    const { data, error } = await admin
      .from("strats")
      .update(patch)
      .eq("id", parsedId.data)
      .eq("team_id", ctx.teamId)
      .select("*")
      .maybeSingle();
    if (error) return reply.code(500).send({ error: "Failed to update strat" });
    if (!data) return reply.code(404).send({ error: "Strat not found" });
    return {
      strat: {
        id: data.id,
        mapId: data.map_id,
        mode: data.mode,
        title: data.title,
        side: data.side,
        tags: data.tags ?? [],
        strokes: data.strokes_json ?? [],
        notes: data.notes,
        updatedAt: Date.parse(data.updated_at) || Date.now(),
      },
    };
  });

  fastify.delete<{ Params: { id: string } }>("/api/strats/:id", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const parsedId = uuidSchema.safeParse(request.params.id);
    if (!parsedId.success) return reply.code(400).send({ error: "Invalid strat ID" });
    const admin = getAdminSupabaseClient();
    const { data: existing } = await admin
      .from("strats")
      .select("id, created_by")
      .eq("id", parsedId.data)
      .eq("team_id", ctx.teamId)
      .maybeSingle();
    if (!existing) return reply.code(404).send({ error: "Strat not found" });
    if (
      existing.created_by !== ctx.user.userId &&
      !ctx.user.isPlatformAdmin &&
      ctx.role !== "captain" &&
      ctx.role !== "coach"
    ) {
      return reply.code(403).send({ error: "Only the author or team staff can delete this strat" });
    }
    const { error } = await admin
      .from("strats")
      .delete()
      .eq("id", parsedId.data)
      .eq("team_id", ctx.teamId);
    if (error) return reply.code(500).send({ error: "Failed to delete strat" });
    return { deleted: true, id: parsedId.data };
  });

  fastify.get("/api/callouts", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const q = z.object({ mapId: z.string().optional() }).parse(request.query);
    const admin = getAdminSupabaseClient();
    let query = admin.from("callouts").select("*").eq("team_id", ctx.teamId).order("created_at", { ascending: true });
    if (q.mapId) query = query.eq("map_id", q.mapId);
    const { data } = await query;
    return {
      callouts: (data ?? []).map((c) => ({
        id: c.id,
        mapId: c.map_id,
        name: c.name,
        x: c.x,
        z: c.z,
        color: c.color,
        createdAt: Date.parse(c.created_at) || Date.now(),
      })),
    };
  });

  fastify.post("/api/callouts", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const body = z
      .object({
        mapId: z.string().min(1).max(64),
        name: z.string().trim().min(1).max(80),
        x: z.number().finite(),
        z: z.number().finite(),
        color: z.string().max(32).nullable().optional(),
      })
      .parse(request.body);
    const admin = getAdminSupabaseClient();
    const { data, error } = await admin
      .from("callouts")
      .insert({
        team_id: ctx.teamId,
        map_id: body.mapId,
        name: body.name,
        x: body.x,
        z: body.z,
        color: body.color ?? null,
        created_by: ctx.user.userId,
      })
      .select("*")
      .single();
    if (error) return reply.code(500).send({ error: "Failed to save callout" });
    return reply.code(201).send({
      callout: {
        id: data.id,
        mapId: data.map_id,
        name: data.name,
        x: data.x,
        z: data.z,
        color: data.color,
        createdAt: Date.parse(data.created_at) || Date.now(),
      },
    });
  });

  fastify.patch<{ Params: { id: string } }>("/api/callouts/:id", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const parsedId = uuidSchema.safeParse(request.params.id);
    if (!parsedId.success) return reply.code(400).send({ error: "Invalid callout ID" });
    const body = z
      .object({
        name: z.string().trim().min(1).max(80).optional(),
        x: z.number().finite().optional(),
        z: z.number().finite().optional(),
        color: z.string().trim().max(32).nullable().optional(),
      })
      .parse(request.body ?? {});
    const admin = getAdminSupabaseClient();
    const { data: existing } = await admin
      .from("callouts")
      .select("id, created_by")
      .eq("id", parsedId.data)
      .eq("team_id", ctx.teamId)
      .maybeSingle();
    if (!existing) return reply.code(404).send({ error: "Callout not found" });
    if (
      existing.created_by !== ctx.user.userId &&
      !ctx.user.isPlatformAdmin &&
      ctx.role !== "captain" &&
      ctx.role !== "coach"
    ) {
      return reply.code(403).send({ error: "Only the author or team staff can edit this callout" });
    }
    const patch: Record<string, unknown> = {};
    if (body.name !== undefined) patch.name = body.name;
    if (body.x !== undefined) patch.x = body.x;
    if (body.z !== undefined) patch.z = body.z;
    if (body.color !== undefined) patch.color = body.color;
    const { data, error } = await admin
      .from("callouts")
      .update(patch)
      .eq("id", parsedId.data)
      .eq("team_id", ctx.teamId)
      .select("*")
      .maybeSingle();
    if (error) return reply.code(500).send({ error: "Failed to update callout" });
    if (!data) return reply.code(404).send({ error: "Callout not found" });
    return {
      callout: {
        id: data.id,
        mapId: data.map_id,
        name: data.name,
        x: data.x,
        z: data.z,
        color: data.color,
        createdAt: Date.parse(data.created_at) || Date.now(),
      },
    };
  });

  fastify.delete<{ Params: { id: string } }>("/api/callouts/:id", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const parsedId = uuidSchema.safeParse(request.params.id);
    if (!parsedId.success) return reply.code(400).send({ error: "Invalid callout ID" });
    const admin = getAdminSupabaseClient();
    const { data: existing } = await admin
      .from("callouts")
      .select("id, created_by")
      .eq("id", parsedId.data)
      .eq("team_id", ctx.teamId)
      .maybeSingle();
    if (!existing) return reply.code(404).send({ error: "Callout not found" });
    if (
      existing.created_by !== ctx.user.userId &&
      !ctx.user.isPlatformAdmin &&
      ctx.role !== "captain" &&
      ctx.role !== "coach"
    ) {
      return reply.code(403).send({ error: "Only the author or team staff can delete this callout" });
    }
    const { error } = await admin
      .from("callouts")
      .delete()
      .eq("id", parsedId.data)
      .eq("team_id", ctx.teamId);
    if (error) return reply.code(500).send({ error: "Failed to delete callout" });
    return { deleted: true, id: parsedId.data };
  });

  // --- Objectives, Mental Logs & Reviews ---
  fastify.get("/api/objectives", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const admin = getAdminSupabaseClient();
    const [objRes, matchRes, focusCtx] = await Promise.all([
      admin
        .from("objectives")
        .select("*")
        .eq("team_id", ctx.teamId)
        .eq("user_id", ctx.user.userId)
        .order("created_at", { ascending: false }),
      admin
        .from("matches")
        .select(OBJECTIVE_MATCH_COLS)
        .eq("team_id", ctx.teamId)
        .neq("mode", "training")
        .eq("is_flagged_effective", false)
        .order("recorded_at", { ascending: false })
        .limit(30),
      resolveCloudFocusContext(admin, ctx.teamId, ctx.user.userId),
    ]);
    const rows = hydrateObjectiveRows(matchRes.data);
    const perspId = focusCtx.perspectivePlayerId ?? undefined;
    return {
      objectives: (objRes.data ?? []).map((o) => evaluateObjectiveFromRows(o, rows, perspId)),
    };
  });

  fastify.post("/api/objectives", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const body = z
      .object({
        title: z.string().trim().min(1).max(160),
        metricKey: z.enum(ALL_OBJECTIVE_METRICS),
        targetValue: z.number().finite(),
        comparator: z.enum(["lte", "gte"]),
        scopeMode: z.enum(["all", "hardpoint", "snd", "control"]).default("all"),
        notes: z.string().max(500).nullable().optional(),
      })
      .parse(request.body);
    const admin = getAdminSupabaseClient();
    const [insRes, matchRes, focusCtx] = await Promise.all([
      admin
        .from("objectives")
        .insert({
          team_id: ctx.teamId,
          user_id: ctx.user.userId,
          title: body.title,
          metric_key: body.metricKey,
          target_value: body.targetValue,
          comparator: body.comparator,
          scope_mode: body.scopeMode,
          notes: body.notes ?? null,
          active: true,
        })
        .select("*")
        .single(),
      admin
        .from("matches")
        .select(OBJECTIVE_MATCH_COLS)
        .eq("team_id", ctx.teamId)
        .neq("mode", "training")
        .eq("is_flagged_effective", false)
        .order("recorded_at", { ascending: false })
        .limit(30),
      resolveCloudFocusContext(admin, ctx.teamId, ctx.user.userId),
    ]);
    if (insRes.error) return reply.code(500).send({ error: insRes.error.message });
    return reply.code(201).send({
      objective: evaluateObjectiveFromRows(
        insRes.data,
        hydrateObjectiveRows(matchRes.data),
        focusCtx.perspectivePlayerId ?? undefined,
      ),
    });
  });

  fastify.patch<{ Params: { id: string } }>("/api/objectives/:id", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const body = z
      .object({
        active: z.boolean().optional(),
        targetValue: z.number().finite().optional(),
        title: z.string().trim().min(1).max(160).optional(),
        notes: z.string().max(500).nullable().optional(),
      })
      .parse(request.body ?? {});
    const patch: Record<string, unknown> = {};
    if (body.active !== undefined) patch.active = body.active;
    if (body.targetValue !== undefined) patch.target_value = body.targetValue;
    if (body.title !== undefined) patch.title = body.title;
    if (body.notes !== undefined) patch.notes = body.notes;
    const admin = getAdminSupabaseClient();
    const [updRes, matchRes, focusCtx] = await Promise.all([
      admin
        .from("objectives")
        .update(patch)
        .eq("id", request.params.id)
        .eq("team_id", ctx.teamId)
        .eq("user_id", ctx.user.userId)
        .select("*")
        .maybeSingle(),
      admin
        .from("matches")
        .select(OBJECTIVE_MATCH_COLS)
        .eq("team_id", ctx.teamId)
        .neq("mode", "training")
        .eq("is_flagged_effective", false)
        .order("recorded_at", { ascending: false })
        .limit(30),
      resolveCloudFocusContext(admin, ctx.teamId, ctx.user.userId),
    ]);
    if (updRes.error) return reply.code(500).send({ error: updRes.error.message });
    if (!updRes.data) return reply.code(404).send({ error: "Objective not found" });
    return {
      objective: evaluateObjectiveFromRows(
        updRes.data,
        hydrateObjectiveRows(matchRes.data),
        focusCtx.perspectivePlayerId ?? undefined,
      ),
    };
  });

  fastify.delete<{ Params: { id: string } }>("/api/objectives/:id", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const admin = getAdminSupabaseClient();
    await admin
      .from("objectives")
      .delete()
      .eq("id", request.params.id)
      .eq("team_id", ctx.teamId)
      .eq("user_id", ctx.user.userId);
    return { deleted: true, id: request.params.id };
  });

  fastify.get("/api/mental", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const admin = getAdminSupabaseClient();
    const [logsRes, matchRes, perspective] = await Promise.all([
      admin
        .from("mental_logs")
        .select("*")
        .eq("team_id", ctx.teamId)
        .eq("user_id", ctx.user.userId)
        .order("logged_date", { ascending: false }),
      admin
        .from("matches")
        .select("id, mode, recorded_at, created_at, focus_team, summary_json, rtPlayers:analytics_json->rating->players")
        .eq("team_id", ctx.teamId)
        .neq("mode", "training")
        .eq("is_flagged_effective", false),
      loadUserPerspective(admin, ctx.teamId, ctx.user.userId),
    ]);
    const logs = (logsRes.data ?? []).map((l) => ({
      id: l.id,
      loggedDate: l.logged_date,
      energy: l.energy,
      sleep: l.sleep,
      stress: l.stress,
      mood: l.mood,
      notes: l.notes,
      createdAt: Date.parse(l.created_at) || Date.now(),
    }));
    const ratingRows = ((matchRes.data ?? []) as unknown as Record<string, unknown>[]).map((r) => ({
      ...(r as unknown as CloudMatchRow),
      analytics_json: { rating: { players: (r.rtPlayers as unknown[]) ?? [] } } as never,
    }));
    return computeMentalStats(logs, ratingRows, perspective.playerId);
  });

  fastify.post("/api/mental", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const body = z
      .object({
        loggedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        energy: z.number().int().min(1).max(10),
        sleep: z.number().int().min(1).max(10),
        stress: z.number().int().min(1).max(10),
        mood: z.number().int().min(1).max(10),
        notes: z.string().max(500).nullable().optional(),
      })
      .parse(request.body);
    const loggedDate = body.loggedDate ?? new Date().toISOString().slice(0, 10);
    const admin = getAdminSupabaseClient();
    const { data, error } = await admin
      .from("mental_logs")
      .upsert(
        {
          team_id: ctx.teamId,
          user_id: ctx.user.userId,
          logged_date: loggedDate,
          energy: body.energy,
          sleep: body.sleep,
          stress: body.stress,
          mood: body.mood,
          notes: body.notes ?? null,
        },
        { onConflict: "team_id,user_id,logged_date" },
      )
      .select("*")
      .single();
    if (error) return reply.code(500).send({ error: error.message });
    return reply.code(201).send({
      log: {
        id: data.id,
        loggedDate: data.logged_date,
        energy: data.energy,
        sleep: data.sleep,
        stress: data.stress,
        mood: data.mood,
        notes: data.notes,
        createdAt: Date.parse(data.created_at) || Date.now(),
      },
    });
  });

  fastify.delete<{ Params: { id: string } }>("/api/mental/:id", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const admin = getAdminSupabaseClient();
    await admin
      .from("mental_logs")
      .delete()
      .eq("id", request.params.id)
      .eq("team_id", ctx.teamId)
      .eq("user_id", ctx.user.userId);
    return { deleted: true, id: request.params.id };
  });

  fastify.get("/api/reviews", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const q = z.object({ sessionKey: z.string().optional() }).parse(request.query);
    const admin = getAdminSupabaseClient();
    let query = admin.from("session_reviews").select("*").eq("team_id", ctx.teamId);
    if (q.sessionKey) query = query.eq("session_key", q.sessionKey);
    const { data } = await query;
    return {
      reviews: (data ?? []).map((r) => ({
        id: r.id,
        sessionKey: r.session_key,
        scrimId: r.scrim_id,
        reviewerName: r.reviewer_name,
        focusPlayerId: r.focus_player_id,
        stars: r.stars,
        comms: r.comms,
        teamwork: r.teamwork,
        mental: r.mental,
        aim: r.aim,
        notes: r.notes,
        createdAt: Date.parse(r.created_at) || Date.now(),
        updatedAt: Date.parse(r.updated_at) || Date.now(),
      })),
    };
  });

  fastify.post("/api/reviews", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const body = z
      .object({
        id: z.string().uuid().optional(),
        sessionKey: z.string().trim().min(1).max(160),
        scrimId: z.string().uuid().nullable().optional(),
        reviewerName: z.string().trim().min(1).max(80),
        focusPlayerId: z.string().trim().min(1).nullable().optional(),
        stars: z.number().int().min(1).max(5),
        comms: z.number().int().min(1).max(5),
        teamwork: z.number().int().min(1).max(5),
        mental: z.number().int().min(1).max(5),
        aim: z.number().int().min(1).max(5),
        notes: z.string().max(2000).nullable().optional(),
      })
      .parse(request.body);
    const admin = getAdminSupabaseClient();
    if (body.scrimId) {
      const { data: scrim } = await admin
        .from("scrims")
        .select("id")
        .eq("id", body.scrimId)
        .eq("team_id", ctx.teamId)
        .maybeSingle();
      if (!scrim) return reply.code(400).send({ error: "Unknown scrimId for active team" });
    }
    const payload = {
      team_id: ctx.teamId,
      session_key: body.sessionKey,
      scrim_id: body.scrimId ?? null,
      reviewer_name: body.reviewerName,
      focus_player_id: body.focusPlayerId ?? null,
      stars: body.stars,
      comms: body.comms,
      teamwork: body.teamwork,
      mental: body.mental,
      aim: body.aim,
      notes: body.notes ?? null,
      updated_at: new Date().toISOString(),
    };
    let data;
    let error;
    if (body.id) {
      const { data: existing } = await admin
        .from("session_reviews")
        .select("id, team_id, created_by")
        .eq("id", body.id)
        .maybeSingle();
      if (existing) {
        if (existing.team_id !== ctx.teamId) {
          return reply.code(404).send({ error: "Review not found" });
        }
        if (
          existing.created_by !== ctx.user.userId &&
          !ctx.user.isPlatformAdmin &&
          ctx.role !== "captain" &&
          ctx.role !== "coach"
        ) {
          return reply.code(403).send({ error: "Only the author or team staff can edit this review" });
        }
        ({ data, error } = await admin
          .from("session_reviews")
          .update(payload)
          .eq("id", body.id)
          .eq("team_id", ctx.teamId)
          .select("*")
          .single());
      } else {
        ({ data, error } = await admin
          .from("session_reviews")
          .insert({ id: body.id, ...payload, created_by: ctx.user.userId })
          .select("*")
          .single());
      }
    } else {
      ({ data, error } = await admin
        .from("session_reviews")
        .insert({ id: crypto.randomUUID(), ...payload, created_by: ctx.user.userId })
        .select("*")
        .single());
    }
    if (error || !data) return reply.code(500).send({ error: "Failed to save review" });
    return reply.code(201).send({
      review: {
        id: data.id,
        sessionKey: data.session_key,
        scrimId: data.scrim_id,
        reviewerName: data.reviewer_name,
        focusPlayerId: data.focus_player_id,
        stars: data.stars,
        comms: data.comms,
        teamwork: data.teamwork,
        mental: data.mental,
        aim: data.aim,
        notes: data.notes,
        createdAt: Date.parse(data.created_at) || Date.now(),
        updatedAt: Date.parse(data.updated_at) || Date.now(),
      },
    });
  });

  fastify.delete<{ Params: { id: string } }>("/api/reviews/:id", async (request, reply) => {
    const ctx = await resolveTeamCtx(request.headers.authorization, request.headers["x-team-id"]);
    if ("status" in ctx) return reply.code(ctx.status).send({ error: ctx.error });
    const parsedId = uuidSchema.safeParse(request.params.id);
    if (!parsedId.success) return reply.code(400).send({ error: "Invalid review ID" });
    const admin = getAdminSupabaseClient();
    const { data: existing } = await admin
      .from("session_reviews")
      .select("id, created_by")
      .eq("id", parsedId.data)
      .eq("team_id", ctx.teamId)
      .maybeSingle();
    if (!existing) return reply.code(404).send({ error: "Review not found" });
    if (
      existing.created_by !== ctx.user.userId &&
      !ctx.user.isPlatformAdmin &&
      ctx.role !== "captain" &&
      ctx.role !== "coach"
    ) {
      return reply.code(403).send({ error: "Only the author or team staff can delete this review" });
    }
    const { error } = await admin
      .from("session_reviews")
      .delete()
      .eq("id", parsedId.data)
      .eq("team_id", ctx.teamId);
    if (error) return reply.code(500).send({ error: "Failed to delete review" });
    return { deleted: true, id: parsedId.data };
  });
};
