import type { FastifyPluginAsync } from "fastify";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { recordTeamAuditLog } from "../services/audit-log.js";
import {
  getAdminSupabaseClient,
  isCloudSupabaseEnabled,
  verifySupabaseRequestUser,
} from "../services/supabase.js";

const submitApplicationSchema = z.object({
  ign: z
    .string()
    .trim()
    .min(1, "Enter your IGN")
    .max(64)
    .regex(/^[^\x00-\x1f\x7f]+$/, "IGN contains invalid characters"),
  requestedRole: z.enum(["player", "coach"]).default("player"),
  note: z
    .string()
    .trim()
    .max(300)
    .nullable()
    .optional(),
});

const reviewApplicationSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  grantedRole: z.enum(["player", "coach", "captain"]).optional(),
  decisionNote: z
    .string()
    .trim()
    .max(300)
    .nullable()
    .optional(),
});

const directoryQuerySchema = z.object({
  q: z.string().optional(),
  offset: z.coerce.number().int().min(0).max(5_000).default(0),
});

const teamApplicationsQuerySchema = z.object({
  status: z.enum(["pending", "all"]).default("pending"),
});

type TeamRole = "player" | "coach" | "captain";

const ROLE_RANK: Record<TeamRole, number> = {
  player: 1,
  coach: 2,
  captain: 3,
};

const SUBMIT_WINDOW_MS = 60 * 60_000;
const SUBMIT_MAX_PER_WINDOW = 5;
const RESUBMIT_COOLDOWN_MS = 2 * 60_000;
const MAX_RATE_ENTRIES = 5_000;

const userSubmitTimestamps = new Map<string, number[]>();
const teamCancelOrSubmitAt = new Map<string, number>();

export function __resetApplicationRateLimitsForTests(): void {
  userSubmitTimestamps.clear();
  teamCancelOrSubmitAt.clear();
}

function pruneRateMaps(now: number): void {
  if (userSubmitTimestamps.size > MAX_RATE_ENTRIES) {
    for (const [k, list] of userSubmitTimestamps) {
      const fresh = list.filter((ts) => now - ts < SUBMIT_WINDOW_MS);
      if (fresh.length === 0) userSubmitTimestamps.delete(k);
      else userSubmitTimestamps.set(k, fresh);
    }
  }
  if (teamCancelOrSubmitAt.size > MAX_RATE_ENTRIES) {
    for (const [k, ts] of teamCancelOrSubmitAt) {
      if (now - ts >= RESUBMIT_COOLDOWN_MS) teamCancelOrSubmitAt.delete(k);
    }
  }
}

function checkApplicationRateLimit(userId: string, teamId: string): string | null {
  const now = Date.now();
  pruneRateMaps(now);

  const pairKey = `${userId}:${teamId}`;
  const lastTeamAction = teamCancelOrSubmitAt.get(pairKey);
  if (lastTeamAction && now - lastTeamAction < RESUBMIT_COOLDOWN_MS) {
    return "Please wait a couple of minutes before re-applying to this team.";
  }

  const recent = (userSubmitTimestamps.get(userId) ?? []).filter((ts) => now - ts < SUBMIT_WINDOW_MS);
  if (recent.length >= SUBMIT_MAX_PER_WINDOW) {
    return "Too many applications submitted this hour. Please try again later.";
  }
  return null;
}

function recordApplicationSubmitTimestamp(userId: string, teamId: string): void {
  const now = Date.now();
  const recent = (userSubmitTimestamps.get(userId) ?? []).filter((ts) => now - ts < SUBMIT_WINDOW_MS);
  recent.push(now);
  userSubmitTimestamps.set(userId, recent);
  teamCancelOrSubmitAt.set(`${userId}:${teamId}`, now);
}

function sanitizeIlike(raw: string): string {
  return raw.replace(/[,()*%\\_]/g, " ").trim().slice(0, 64);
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

/**
 * Resolves profile IDs strictly to explicit display_name values —
 * NEVER falls back to email local-parts so captain/applicant email prefixes are never leaked.
 */
async function resolveDisplayNamesOnly(
  admin: SupabaseClient,
  userIds: Array<string | null | undefined>,
): Promise<Map<string, string>> {
  const unique = Array.from(new Set(userIds.filter((id): id is string => Boolean(id && id.trim()))));
  const map = new Map<string, string>();
  if (unique.length === 0) return map;

  const { data } = await admin
    .from("profiles")
    .select("id, display_name")
    .in("id", unique);

  for (const row of data ?? []) {
    const id = String(row.id ?? "");
    const display = row.display_name ? String(row.display_name).trim() : "";
    if (id && display) {
      map.set(id, display);
    }
  }
  return map;
}

interface ApplicationDbRow {
  id: string;
  team_id: string;
  user_id: string;
  ign: string;
  requested_role: "player" | "coach";
  note: string | null;
  status: "pending" | "approved" | "rejected" | "cancelled";
  granted_role: TeamRole | null;
  decision_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

const DIRECTORY_PAGE_SIZE = 50;
const MINE_PAGE_LIMIT = 50;
const ADMIN_LIST_LIMIT = 100;

export const teamApplicationsRoutes: FastifyPluginAsync = async (fastify) => {
  // Searchable authenticated team directory (returns captain display names only, never emails/UIDs)
  fastify.get<{ Querystring: { q?: string; offset?: string } }>("/api/teams/directory", async (request, reply) => {
    if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
    const user = await verifySupabaseRequestUser(request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "Authentication required" });

    const parsedQuery = directoryQuerySchema.safeParse(request.query);
    if (!parsedQuery.success) {
      return reply.code(400).send({ error: "Invalid directory query parameters" });
    }
    const { q, offset } = parsedQuery.data;
    const rawQ = String(q ?? "").trim();
    const safeQ = sanitizeIlike(rawQ);
    if (rawQ.length > 0 && safeQ.length === 0) {
      return { teams: [], truncated: false, hasMore: false };
    }

    const admin = getAdminSupabaseClient();

    let teamsQuery = admin
      .from("teams")
      .select("id, name, slug, clan_tag, logo_url")
      .order("name", { ascending: true });

    if (offset > 0 && typeof (teamsQuery as { range?: unknown }).range === "function") {
      teamsQuery = teamsQuery.range(offset, offset + DIRECTORY_PAGE_SIZE);
    } else {
      teamsQuery = teamsQuery.limit(DIRECTORY_PAGE_SIZE + 1);
    }

    if (safeQ) {
      teamsQuery = teamsQuery.or(`name.ilike.%${safeQ}%,slug.ilike.%${safeQ}%,clan_tag.ilike.%${safeQ}%`);
    }

    const { data: teams, error: teamsErr } = await teamsQuery;
    if (teamsErr) {
      request.log.error({ err: teamsErr }, "teams directory query failed");
      return reply.code(500).send({ error: "Unable to load teams directory" });
    }

    const rawTeamRows = (teams ?? []) as Array<{
      id: string;
      name: string;
      slug: string;
      clan_tag: string | null;
      logo_url: string | null;
    }>;
    const truncated = rawTeamRows.length > DIRECTORY_PAGE_SIZE;
    const teamRows = truncated ? rawTeamRows.slice(0, DIRECTORY_PAGE_SIZE) : rawTeamRows;

    if (teamRows.length === 0) {
      return { teams: [], truncated: false, hasMore: false };
    }

    const teamIds = teamRows.map((t) => t.id);

    const [membersRes, myAppsRes] = await Promise.all([
      admin
        .from("team_members")
        .select("team_id, user_id, role")
        .in("team_id", teamIds),
      admin
        .from("team_applications")
        .select(
          "id, team_id, user_id, ign, requested_role, note, status, granted_role, decision_note, reviewed_by, reviewed_at, created_at, updated_at",
        )
        .eq("user_id", user.userId)
        .in("team_id", teamIds)
        .order("created_at", { ascending: false }),
    ]);

    if (membersRes.error) {
      request.log.error({ err: membersRes.error }, "team_members lookup failed in directory");
      return reply.code(500).send({ error: "Unable to load team details" });
    }
    if (myAppsRes.error) {
      request.log.error({ err: myAppsRes.error }, "team_applications lookup failed in directory");
      return reply.code(500).send({ error: "Unable to load application status" });
    }

    const memberRows = (membersRes.data ?? []) as Array<{
      team_id: string;
      user_id: string;
      role: TeamRole;
    }>;

    const captainUserIds = memberRows
      .filter((m) => m.role === "captain")
      .map((m) => m.user_id);

    const nameMap = await resolveDisplayNamesOnly(admin, captainUserIds);

    const memberCountByTeam = new Map<string, number>();
    const captainsByTeam = new Map<string, string[]>();
    const myRoleByTeam = new Map<string, TeamRole>();

    for (const m of memberRows) {
      memberCountByTeam.set(m.team_id, (memberCountByTeam.get(m.team_id) ?? 0) + 1);
      if (m.user_id === user.userId) {
        myRoleByTeam.set(m.team_id, m.role);
      }
      if (m.role === "captain") {
        const list = captainsByTeam.get(m.team_id) ?? [];
        const label = nameMap.get(m.user_id) ?? "Team Captain";
        if (!list.includes(label)) list.push(label);
        captainsByTeam.set(m.team_id, list);
      }
    }

    const latestAppByTeam = new Map<string, ApplicationDbRow>();
    for (const app of (myAppsRes.data ?? []) as ApplicationDbRow[]) {
      // Skip cancelled rows so a prior rejection or pending note remains visible
      if (app.status === "cancelled") continue;
      const existing = latestAppByTeam.get(app.team_id);
      if (!existing) {
        latestAppByTeam.set(app.team_id, app);
      } else if (existing.status !== "pending" && app.status === "pending") {
        latestAppByTeam.set(app.team_id, app);
      }
    }

    return {
      truncated,
      hasMore: truncated,
      teams: teamRows.map((t) => {
        const app = latestAppByTeam.get(t.id) ?? null;
        return {
          teamId: t.id,
          name: t.name,
          slug: t.slug,
          clanTag: t.clan_tag,
          logoUrl: sanitizeLogoUrl(t.logo_url),
          memberCount: memberCountByTeam.get(t.id) ?? 0,
          captainNames: captainsByTeam.get(t.id) ?? [],
          myRole: myRoleByTeam.get(t.id) ?? null,
          myApplication: app
            ? {
                id: app.id,
                status: app.status,
                requestedRole: app.requested_role,
                grantedRole: app.granted_role,
                ign: app.ign,
                note: app.note,
                decisionNote: app.decision_note,
                createdAt: app.created_at,
                reviewedAt: app.reviewed_at,
              }
            : null,
        };
      }),
    };
  });

  // Signed-in user's own applications across teams
  fastify.get("/api/team-applications/mine", async (request, reply) => {
    if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
    const user = await verifySupabaseRequestUser(request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "Authentication required" });

    const admin = getAdminSupabaseClient();
    const { data, error } = await admin
      .from("team_applications")
      .select(
        "id, team_id, user_id, ign, requested_role, note, status, granted_role, decision_note, reviewed_by, reviewed_at, created_at, updated_at",
      )
      .eq("user_id", user.userId)
      .order("created_at", { ascending: false })
      .limit(MINE_PAGE_LIMIT + 1);

    if (error) {
      request.log.error({ err: error }, "fetch my applications failed");
      return reply.code(500).send({ error: "Unable to load your applications" });
    }

    const rawApps = (data ?? []) as ApplicationDbRow[];
    const truncated = rawApps.length > MINE_PAGE_LIMIT;
    const apps = truncated ? rawApps.slice(0, MINE_PAGE_LIMIT) : rawApps;
    const teamIds = Array.from(new Set(apps.map((a) => a.team_id)));
    const teamMap = new Map<string, { name: string; slug: string; clan_tag: string | null; logo_url: string | null }>();

    if (teamIds.length > 0) {
      const { data: teams } = await admin
        .from("teams")
        .select("id, name, slug, clan_tag, logo_url")
        .in("id", teamIds);
      for (const t of (teams ?? []) as Array<{ id: string; name: string; slug: string; clan_tag: string | null; logo_url?: string | null }>) {
        teamMap.set(t.id, { name: t.name, slug: t.slug, clan_tag: t.clan_tag, logo_url: t.logo_url ?? null });
      }
    }

    return {
      truncated,
      applications: apps.map((a) => {
        const team = teamMap.get(a.team_id);
        return {
          id: a.id,
          teamId: a.team_id,
          teamName: team?.name ?? "Team",
          teamSlug: team?.slug ?? "",
          teamClanTag: team?.clan_tag ?? null,
          teamLogoUrl: sanitizeLogoUrl(team?.logo_url ?? null),
          ign: a.ign,
          requestedRole: a.requested_role,
          note: a.note,
          status: a.status,
          grantedRole: a.granted_role,
          decisionNote: a.decision_note,
          createdAt: a.created_at,
          reviewedAt: a.reviewed_at,
        };
      }),
    };
  });

  // Submit application to join a team
  fastify.post<{ Params: { teamId: string } }>("/api/teams/:teamId/applications", async (request, reply) => {
    if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
    const user = await verifySupabaseRequestUser(request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "Authentication required" });

    const teamId = z.string().uuid().parse(request.params.teamId);
    const body = submitApplicationSchema.parse(request.body);
    const admin = getAdminSupabaseClient();

    const { data: team } = await admin
      .from("teams")
      .select("id, name, slug, clan_tag")
      .eq("id", teamId)
      .maybeSingle();
    if (!team) return reply.code(404).send({ error: "Team not found" });

    const { data: existingMember } = await admin
      .from("team_members")
      .select("role")
      .eq("team_id", teamId)
      .eq("user_id", user.userId)
      .maybeSingle();
    if (existingMember) {
      return reply.code(409).send({ error: `You are already a ${existingMember.role} on ${team.name}.` });
    }

    const { data: pendingApp } = await admin
      .from("team_applications")
      .select("id")
      .eq("team_id", teamId)
      .eq("user_id", user.userId)
      .eq("status", "pending")
      .maybeSingle();
    if (pendingApp) {
      return reply.code(409).send({ error: "You already have a pending application for this team." });
    }

    const rateLimitError = checkApplicationRateLimit(user.userId, teamId);
    if (rateLimitError) {
      return reply.code(429).send({ error: rateLimitError });
    }

    const noteClean = body.note && body.note.length > 0 ? body.note : null;

    const { data: inserted, error: insertErr } = await admin
      .from("team_applications")
      .insert({
        team_id: teamId,
        user_id: user.userId,
        ign: body.ign,
        requested_role: body.requestedRole,
        note: noteClean,
        status: "pending",
      })
      .select(
        "id, team_id, user_id, ign, requested_role, note, status, granted_role, decision_note, reviewed_by, reviewed_at, created_at, updated_at",
      )
      .single();

    if (insertErr) {
      if (insertErr.code === "23505") {
        return reply.code(409).send({ error: "You already have a pending application for this team." });
      }
      request.log.error({ err: insertErr }, "insert team_application failed");
      return reply.code(500).send({ error: "Unable to submit application" });
    }

    recordApplicationSubmitTimestamp(user.userId, teamId);
    const row = inserted as ApplicationDbRow;
    // Omit `user` and force actorEmail: null so applicant raw email never enters team_audit_logs
    await recordTeamAuditLog(admin, {
      teamId,
      actorUserId: user.userId,
      actorName: body.ign,
      actorEmail: null,
      actorRole: "applicant",
      action: "application.submit",
      entityType: "application",
      entityId: row.id,
      summary: `${body.ign} applied to join as ${body.requestedRole}`,
      metadata: {
        requestedRole: body.requestedRole,
        ign: body.ign,
        hasNote: Boolean(noteClean),
      },
    });

    return reply.code(201).send({
      application: {
        id: row.id,
        teamId: row.team_id,
        teamName: team.name,
        teamSlug: team.slug,
        teamClanTag: team.clan_tag,
        ign: row.ign,
        requestedRole: row.requested_role,
        note: row.note,
        status: row.status,
        grantedRole: row.granted_role,
        decisionNote: row.decision_note,
        createdAt: row.created_at,
        reviewedAt: row.reviewed_at,
      },
    });
  });

  // Applicant cancels own pending application
  fastify.delete<{ Params: { applicationId: string } }>(
    "/api/team-applications/:applicationId",
    async (request, reply) => {
      if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
      const user = await verifySupabaseRequestUser(request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "Authentication required" });

      const applicationId = z.string().uuid().parse(request.params.applicationId);
      const admin = getAdminSupabaseClient();

      const { data: existing } = await admin
        .from("team_applications")
        .select("id, team_id, user_id, ign, status")
        .eq("id", applicationId)
        .maybeSingle();

      if (!existing) return reply.code(404).send({ error: "Application not found" });
      if (existing.user_id !== user.userId) {
        return reply.code(403).send({ error: "You can only cancel your own application" });
      }
      if (existing.status !== "pending") {
        return reply.code(409).send({ error: "Only pending applications can be cancelled" });
      }

      const { data: updated, error } = await admin
        .from("team_applications")
        .update({ status: "cancelled" })
        .eq("id", applicationId)
        .eq("user_id", user.userId)
        .eq("status", "pending")
        .select("id, status")
        .maybeSingle();

      if (error) {
        request.log.error({ err: error }, "cancel team_application failed");
        return reply.code(500).send({ error: "Unable to cancel application" });
      }
      if (!updated) return reply.code(409).send({ error: "Application is no longer pending" });

      teamCancelOrSubmitAt.set(`${user.userId}:${existing.team_id}`, Date.now());

      // Omit `user` and force actorEmail: null so applicant raw email never enters team_audit_logs
      await recordTeamAuditLog(admin, {
        teamId: existing.team_id,
        actorUserId: user.userId,
        actorName: existing.ign,
        actorEmail: null,
        actorRole: "applicant",
        action: "application.cancel",
        entityType: "application",
        entityId: applicationId,
        summary: `${existing.ign} cancelled their join application`,
        metadata: { ign: existing.ign },
      });

      return { ok: true, id: applicationId, status: "cancelled" };
    },
  );

  // Team staff (Captain, Coach, Platform Admin) list applications
  fastify.get<{ Params: { teamId: string }; Querystring: { status?: string } }>(
    "/api/teams/:teamId/applications",
    async (request, reply) => {
      if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
      const user = await verifySupabaseRequestUser(request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "Authentication required" });

      const teamId = z.string().uuid().parse(request.params.teamId);
      const parsedQuery = teamApplicationsQuerySchema.safeParse(request.query);
      if (!parsedQuery.success) {
        return reply.code(400).send({ error: "Invalid status filter. Use 'pending' or 'all'." });
      }
      const { status: statusFilter } = parsedQuery.data;
      const admin = getAdminSupabaseClient();

      const { data: membership } = await admin
        .from("team_members")
        .select("role")
        .eq("team_id", teamId)
        .eq("user_id", user.userId)
        .maybeSingle();

      if (!user.isPlatformAdmin && membership?.role !== "captain" && membership?.role !== "coach") {
        return reply.code(403).send({ error: "Captain, Coach, or Admin role required" });
      }

      const [listRes, pendingCountRes] = await Promise.all([
        (() => {
          let q = admin
            .from("team_applications")
            .select(
              "id, team_id, user_id, ign, requested_role, note, status, granted_role, decision_note, reviewed_by, reviewed_at, created_at, updated_at",
            )
            .eq("team_id", teamId)
            .order("created_at", { ascending: false })
            .limit(ADMIN_LIST_LIMIT + 1);
          if (statusFilter === "pending") {
            q = q.eq("status", "pending");
          }
          return q;
        })(),
        admin
          .from("team_applications")
          .select("id", { head: true, count: "exact" })
          .eq("team_id", teamId)
          .eq("status", "pending"),
      ]);

      if (listRes.error) {
        request.log.error({ err: listRes.error }, "list team_applications failed");
        return reply.code(500).send({ error: "Unable to load applications" });
      }
      if (pendingCountRes.error) {
        request.log.error({ err: pendingCountRes.error }, "count pending team_applications failed");
        return reply.code(500).send({ error: "Unable to count pending applications" });
      }

      const rawRows = (listRes.data ?? []) as ApplicationDbRow[];
      const truncated = rawRows.length > ADMIN_LIST_LIMIT;
      const rows = truncated ? rawRows.slice(0, ADMIN_LIST_LIMIT) : rawRows;
      const userIds = Array.from(
        new Set(
          rows
            .flatMap((r) => [r.user_id, r.reviewed_by])
            .filter((id): id is string => Boolean(id)),
        ),
      );

      const profileNameMap = await resolveDisplayNamesOnly(admin, userIds);
      const emailMap = new Map<string, string | null>();
      if (user.isPlatformAdmin && rows.length > 0) {
        const applicantIds = Array.from(new Set(rows.map((r) => r.user_id)));
        const { data: profs } = await admin
          .from("profiles")
          .select("id, email")
          .in("id", applicantIds);
        for (const p of (profs ?? []) as Array<{ id: string; email: string | null }>) {
          emailMap.set(p.id, p.email ?? null);
        }
      }

      return {
        pendingCount: pendingCountRes.count ?? 0,
        truncated,
        applications: rows.map((r) => ({
          id: r.id,
          teamId: r.team_id,
          userId: r.user_id,
          applicantName: profileNameMap.get(r.user_id) ?? r.ign,
          applicantEmail: user.isPlatformAdmin ? (emailMap.get(r.user_id) ?? null) : null,
          ign: r.ign,
          requestedRole: r.requested_role,
          note: r.note,
          status: r.status,
          grantedRole: r.granted_role,
          decisionNote: r.decision_note,
          reviewedByName: r.reviewed_by ? (profileNameMap.get(r.reviewed_by) ?? "Staff") : null,
          reviewedAt: r.reviewed_at,
          createdAt: r.created_at,
        })),
      };
    },
  );

  // Team staff (Captain, Coach, Platform Admin) approve or reject a pending application
  fastify.post<{ Params: { teamId: string; applicationId: string } }>(
    "/api/teams/:teamId/applications/:applicationId/review",
    async (request, reply) => {
      if (!isCloudSupabaseEnabled()) return reply.code(503).send({ error: "Supabase not configured" });
      const user = await verifySupabaseRequestUser(request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "Authentication required" });

      const teamId = z.string().uuid().parse(request.params.teamId);
      const applicationId = z.string().uuid().parse(request.params.applicationId);
      const body = reviewApplicationSchema.parse(request.body);
      const admin = getAdminSupabaseClient();

      const { data: membership } = await admin
        .from("team_members")
        .select("role")
        .eq("team_id", teamId)
        .eq("user_id", user.userId)
        .maybeSingle();

      if (!user.isPlatformAdmin && membership?.role !== "captain" && membership?.role !== "coach") {
        return reply.code(403).send({ error: "Captain, Coach, or Admin role required" });
      }

      const { data: existing } = await admin
        .from("team_applications")
        .select(
          "id, team_id, user_id, ign, requested_role, note, status, granted_role, decision_note, reviewed_by, reviewed_at, created_at, updated_at",
        )
        .eq("id", applicationId)
        .eq("team_id", teamId)
        .maybeSingle();

      if (!existing) return reply.code(404).send({ error: "Application not found" });
      if (existing.status !== "pending") {
        return reply.code(409).send({ error: `Application has already been ${existing.status}.` });
      }

      const isCaptainOrAdmin = user.isPlatformAdmin || membership?.role === "captain";
      const requestedGrantRole: TeamRole | null =
        body.decision === "approve"
          ? (body.grantedRole ?? existing.requested_role)
          : null;

      if (requestedGrantRole === "captain" && !isCaptainOrAdmin) {
        return reply.code(403).send({ error: "Only Captains or Platform Admins can grant the Captain role" });
      }

      // Resolve any pre-existing membership role before transition so granted_role matches reality
      let existingApplicantRole: TeamRole | null = null;
      let effectiveGrantedRole: TeamRole | null = requestedGrantRole;
      if (body.decision === "approve" && requestedGrantRole) {
        const { data: existingApplicantMember } = await admin
          .from("team_members")
          .select("role")
          .eq("team_id", teamId)
          .eq("user_id", existing.user_id)
          .maybeSingle();
        if (existingApplicantMember?.role && existingApplicantMember.role in ROLE_RANK) {
          existingApplicantRole = existingApplicantMember.role as TeamRole;
          if (ROLE_RANK[existingApplicantRole] >= ROLE_RANK[requestedGrantRole]) {
            effectiveGrantedRole = existingApplicantRole;
          }
        }
      }

      const decisionNoteClean =
        body.decisionNote && body.decisionNote.length > 0 ? body.decisionNote : null;
      const nextStatus = body.decision === "approve" ? "approved" : "rejected";
      const nowIso = new Date().toISOString();

      // Conditional atomic transition prevents concurrent double-review races
      const { data: updated, error: updateErr } = await admin
        .from("team_applications")
        .update({
          status: nextStatus,
          granted_role: effectiveGrantedRole,
          decision_note: decisionNoteClean,
          reviewed_by: user.userId,
          reviewed_at: nowIso,
        })
        .eq("id", applicationId)
        .eq("team_id", teamId)
        .eq("status", "pending")
        .select(
          "id, team_id, user_id, ign, requested_role, note, status, granted_role, decision_note, reviewed_by, reviewed_at, created_at, updated_at",
        )
        .maybeSingle();

      if (updateErr) {
        request.log.error({ err: updateErr }, "update team_application failed during review");
        return reply.code(500).send({ error: "Unable to review application" });
      }
      if (!updated) {
        return reply.code(409).send({ error: "Application was already reviewed by someone else." });
      }

      const actorRole = user.isPlatformAdmin ? "admin" : (membership?.role ?? "captain");
      const reviewerNames = await resolveDisplayNamesOnly(admin, [user.userId, existing.user_id]);

      if (body.decision === "approve" && effectiveGrantedRole) {
        // Only write team_members when inserting a new member or promoting an existing lower role
        if (!existingApplicantRole || ROLE_RANK[effectiveGrantedRole] > ROLE_RANK[existingApplicantRole]) {
          const { error: memberErr } = await admin
            .from("team_members")
            .upsert(
              {
                team_id: teamId,
                user_id: existing.user_id,
                role: effectiveGrantedRole,
              },
              { onConflict: "team_id,user_id", ignoreDuplicates: false },
            );
          if (memberErr) {
            // Compensating rollback so application is never stuck 'approved' without membership
            const { error: rollbackErr } = await admin
              .from("team_applications")
              .update({
                status: "pending",
                granted_role: null,
                decision_note: null,
                reviewed_by: null,
                reviewed_at: null,
              })
              .eq("id", applicationId)
              .eq("team_id", teamId);
            if (rollbackErr) {
              request.log.error({ err: rollbackErr, applicationId }, "rollback of approved application failed");
            }
            request.log.error({ err: memberErr, applicationId }, "team_members upsert failed during approval");
            return reply.code(500).send({ error: "Unable to add member to team. Application remains pending." });
          }
        }

        const { data: prof } = await admin
          .from("profiles")
          .select("default_team_id")
          .eq("id", existing.user_id)
          .maybeSingle();
        if (prof && !prof.default_team_id) {
          const { error: defErr } = await admin
            .from("profiles")
            .update({ default_team_id: teamId })
            .eq("id", existing.user_id);
          if (defErr) {
            request.log.warn({ err: defErr, userId: existing.user_id }, "failed setting default_team_id");
          }
        }

        await recordTeamAuditLog(admin, {
          teamId,
          actorUserId: user.userId,
          actorName: reviewerNames.get(user.userId) ?? "Staff",
          actorEmail: null,
          actorRole,
          action: "application.approve",
          entityType: "application",
          entityId: applicationId,
          summary: `Approved ${existing.ign} as ${effectiveGrantedRole}`,
          metadata: {
            applicantUserId: existing.user_id,
            ign: existing.ign,
            requestedRole: existing.requested_role,
            grantedRole: effectiveGrantedRole,
            decisionNote: decisionNoteClean,
          },
        });
      } else {
        await recordTeamAuditLog(admin, {
          teamId,
          actorUserId: user.userId,
          actorName: reviewerNames.get(user.userId) ?? "Staff",
          actorEmail: null,
          actorRole,
          action: "application.reject",
          entityType: "application",
          entityId: applicationId,
          summary: `Rejected application from ${existing.ign}`,
          metadata: {
            applicantUserId: existing.user_id,
            ign: existing.ign,
            requestedRole: existing.requested_role,
            decisionNote: decisionNoteClean,
          },
        });
      }
      let adminApplicantEmail: string | null = null;
      if (user.isPlatformAdmin) {
        const { data: appProf } = await admin
          .from("profiles")
          .select("email")
          .eq("id", existing.user_id)
          .maybeSingle();
        adminApplicantEmail = appProf?.email ?? null;
      }

      const row = updated as ApplicationDbRow;
      return {
        application: {
          id: row.id,
          teamId: row.team_id,
          userId: row.user_id,
          applicantName: reviewerNames.get(row.user_id) ?? row.ign,
          applicantEmail: user.isPlatformAdmin ? adminApplicantEmail : null,
          ign: row.ign,
          requestedRole: row.requested_role,
          note: row.note,
          status: row.status,
          grantedRole: row.granted_role,
          decisionNote: row.decision_note,
          reviewedByName: reviewerNames.get(user.userId) ?? "Staff",
          reviewedAt: row.reviewed_at,
          createdAt: row.created_at,
        },
      };
    },
  );
};
