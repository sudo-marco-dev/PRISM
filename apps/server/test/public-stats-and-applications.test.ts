import { beforeEach, describe, expect, it, vi } from "vitest";
import Fastify from "fastify";

const TEAM_ID = "22222222-2222-4222-8222-222222222222";
const TEAM_ID_2 = "33333333-3333-4333-8333-333333333333";
const APP_ID = "77777777-7777-4777-8777-777777777777";
const CAPTAIN_ID = "88888888-8888-4888-8888-888888888888";
const APPLICANT_ID = "99999999-9999-4999-8999-999999999999";

let mockUser = {
  userId: APPLICANT_ID,
  email: "applicant-secret@team.gg",
  jwt: "tok",
  isPlatformAdmin: false,
};
let mockRole: "captain" | "coach" | "player" | null = null;
let mockApplicantExistingRole: "captain" | "coach" | "player" | null = null;
let mockPendingAppExists = false;
let mockAppStatus: "pending" | "approved" | "rejected" | "cancelled" = "pending";
let mockRpcError: { message: string } | null = null;
let mockMemberUpsertError: { message: string } | null = null;
let mockCaptainDisplayName: string | null = "void (prism dev)";
let mockMyAppsRows: Array<Record<string, unknown>> | null = null;
const insertedAuditLogs: Array<Record<string, unknown>> = [];
const upsertedMembers: Array<Record<string, unknown>> = [];
const appUpdates: Array<Record<string, unknown>> = [];

function makeBuilder(table: string) {
  const eqFilters: Record<string, unknown> = {};
  let isUpdate = false;
  let updatePayload: Record<string, unknown> = {};

  const builder: Record<string, unknown> = {
    select: () => builder,
    eq: (col: string, val: unknown) => {
      eqFilters[col] = val;
      return builder;
    },
    in: () => builder,
    or: () => builder,
    order: () => builder,
    limit: () => builder,
    range: () => builder,
    insert: (row: Record<string, unknown>) => {
      if (table === "team_audit_logs") {
        insertedAuditLogs.push(row);
        return Promise.resolve({ error: null });
      }
      if (table === "team_applications") {
        return {
          select: () => ({
            single: async () => ({
              data: {
                id: APP_ID,
                team_id: row.team_id,
                user_id: row.user_id,
                ign: row.ign,
                requested_role: row.requested_role,
                note: row.note,
                status: "pending",
                granted_role: null,
                decision_note: null,
                reviewed_by: null,
                reviewed_at: null,
                created_at: "2026-12-23T17:55:00.000Z",
                updated_at: "2026-12-23T17:55:00.000Z",
              },
              error: null,
            }),
          }),
        };
      }
      return Promise.resolve({ error: null });
    },
    upsert: async (row: Record<string, unknown>) => {
      if (table === "team_members") {
        if (mockMemberUpsertError) return { error: mockMemberUpsertError };
        upsertedMembers.push(row);
      }
      return { error: null };
    },
    update: (payload: Record<string, unknown>) => {
      isUpdate = true;
      updatePayload = payload;
      if (table === "team_applications") {
        appUpdates.push(payload);
      }
      return builder;
    },
    maybeSingle: async () => {
      if (table === "teams") {
        return {
          data: { id: eqFilters.id ?? TEAM_ID, name: "Nerius Main 5", slug: "nerius-main-5", clan_tag: "NER" },
          error: null,
        };
      }
      if (table === "team_members") {
        if (eqFilters.user_id === APPLICANT_ID) {
          return {
            data: mockApplicantExistingRole ? { role: mockApplicantExistingRole } : null,
            error: null,
          };
        }
        if (mockUser.isPlatformAdmin || !mockRole) return { data: null, error: null };
        return { data: { role: mockRole }, error: null };
      }
      if (table === "profiles") {
        return { data: { display_name: "void", email: "applicant-secret@team.gg", default_team_id: TEAM_ID }, error: null };
      }
      if (table === "team_applications") {
        if (isUpdate) {
          if (eqFilters.status === "pending" && mockAppStatus !== "pending") {
            return { data: null, error: null };
          }
          mockAppStatus = (updatePayload.status as typeof mockAppStatus) ?? mockAppStatus;
          return {
            data: {
              id: APP_ID,
              team_id: TEAM_ID,
              user_id: APPLICANT_ID,
              ign: "NewFrag",
              requested_role: "player",
              note: "Main SMG",
              status: mockAppStatus,
              granted_role: (updatePayload.granted_role as string | null) ?? null,
              decision_note: (updatePayload.decision_note as string | null) ?? null,
              reviewed_by: (updatePayload.reviewed_by as string | null) ?? null,
              reviewed_at: (updatePayload.reviewed_at as string | null) ?? null,
              created_at: "2026-12-23T17:55:00.000Z",
              updated_at: "2026-12-23T17:56:00.000Z",
            },
            error: null,
          };
        }
        if (eqFilters.status === "pending") {
          return { data: mockPendingAppExists ? { id: APP_ID } : null, error: null };
        }
        return {
          data: {
            id: APP_ID,
            team_id: TEAM_ID,
            user_id: APPLICANT_ID,
            ign: "NewFrag",
            requested_role: "player",
            note: "Main SMG",
            status: mockAppStatus,
            granted_role: null,
            decision_note: null,
            reviewed_by: null,
            reviewed_at: null,
            created_at: "2026-12-23T17:55:00.000Z",
            updated_at: "2026-12-23T17:55:00.000Z",
          },
          error: null,
        };
      }
      return { data: null, error: null };
    },
    then: (resolve: (val: unknown) => void) => {
      if (table === "teams") {
        resolve({
          data: [{ id: TEAM_ID, name: "Nerius Main 5", slug: "nerius-main-5", clan_tag: "NER", logo_url: "https://cdn.example.com/ner.webp" }],
          error: null,
        });
        return;
      }
      if (table === "team_members") {
        resolve({
          data: [{ team_id: TEAM_ID, user_id: CAPTAIN_ID, role: "captain" }],
          error: null,
        });
        return;
      }
      if (table === "profiles") {
        resolve({
          data: [
            { id: CAPTAIN_ID, display_name: mockCaptainDisplayName, email: "cap-secret@team.gg" },
            { id: APPLICANT_ID, display_name: "NewFrag", email: "applicant-secret@team.gg" },
          ],
          error: null,
        });
        return;
      }
      if (table === "team_applications") {
        if (isUpdate) {
          mockAppStatus = (updatePayload.status as typeof mockAppStatus) ?? mockAppStatus;
          resolve({ data: null, error: null });
          return;
        }
        const rows = mockMyAppsRows ?? [
          {
            id: APP_ID,
            team_id: TEAM_ID,
            user_id: APPLICANT_ID,
            ign: "NewFrag",
            requested_role: "player",
            note: "Main SMG",
            status: mockAppStatus,
            granted_role: null,
            decision_note: null,
            reviewed_by: null,
            reviewed_at: null,
            created_at: "2026-12-23T17:55:00.000Z",
            updated_at: "2026-12-23T17:55:00.000Z",
          },
        ];
        resolve({
          data: rows,
          count: mockAppStatus === "pending" ? 1 : 0,
          error: null,
        });
        return;
      }
      resolve({ data: [], count: 0, error: null });
    },
  };
  return builder;
}

const mockAdmin = {
  rpc: async (fn: string) => {
    if (fn === "get_prism_public_stats") {
      if (mockRpcError) return { data: null, error: mockRpcError };
      return {
        data: {
          replaysImported: 42,
          teamsCount: 3,
          playersTracked: 128,
          teams: [
            { name: "Nerius Main 5", clanTag: "NER", logoUrl: "https://cdn.example.com/ner.webp" },
            { name: "Lumi Squad", clanTag: "LUMI", logoUrl: "javascript:alert(1)" },
          ],
        },
        error: null,
      };
    }
    return { data: null, error: null };
  },
  from: (table: string) => makeBuilder(table),
};

vi.mock("../src/services/supabase.js", () => ({
  isCloudSupabaseEnabled: () => true,
  verifySupabaseRequestUser: async () => mockUser,
  getAdminSupabaseClient: () => mockAdmin,
}));

import { publicStatsRoutes } from "../src/routes/public-stats.js";
import {
  __resetApplicationRateLimitsForTests,
  teamApplicationsRoutes,
} from "../src/routes/team-applications.js";

describe("public stats and team applications routes", () => {
  beforeEach(() => {
    __resetApplicationRateLimitsForTests();
    insertedAuditLogs.length = 0;
    upsertedMembers.length = 0;
    appUpdates.length = 0;
    mockUser = {
      userId: APPLICANT_ID,
      email: "applicant-secret@team.gg",
      jwt: "tok",
      isPlatformAdmin: false,
    };
    mockRole = null;
    mockApplicantExistingRole = null;
    mockPendingAppExists = false;
    mockAppStatus = "pending";
    mockRpcError = null;
    mockMemberUpsertError = null;
    mockCaptainDisplayName = "void (prism dev)";
    mockMyAppsRows = null;
  });

  it("serves cached public aggregate stats preserving https logoUrl, rejecting non-https, and hiding raw RPC errors", async () => {
    const app = Fastify();
    await app.register(publicStatsRoutes);
    await app.ready();

    const res = await app.inject({ method: "GET", url: "/api/public/stats" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toContain("s-maxage=60");
    const json = res.json();
    expect(json.replaysImported).toBe(42);
    expect(json.teamsCount).toBe(3);
    expect(json.playersTracked).toBe(128);
    expect(json.teams).toEqual([
      { name: "Nerius Main 5", clanTag: "NER", logoUrl: "https://cdn.example.com/ner.webp" },
      { name: "Lumi Squad", clanTag: "LUMI", logoUrl: null },
    ]);
    expect(JSON.stringify(json)).not.toContain("@");

    mockRpcError = { message: "postgres relation secret_internal missing" };
    const errRes = await app.inject({ method: "GET", url: "/api/public/stats" });
    expect(errRes.statusCode).toBe(500);
    expect(errRes.json().error).toBe("Unable to load public stats");
    expect(JSON.stringify(errRes.json())).not.toContain("secret_internal");
  });

  it("lists team directory without email fallback, skips cancelled rows, omits applicant email in audit logs, and rate-limits resubmit", async () => {
    const app = Fastify();
    await app.register(teamApplicationsRoutes);
    await app.ready();

    mockCaptainDisplayName = null;
    mockMyAppsRows = [
      {
        id: "app-cancelled",
        team_id: TEAM_ID,
        user_id: APPLICANT_ID,
        ign: "NewFrag",
        requested_role: "player",
        note: null,
        status: "cancelled",
        granted_role: null,
        decision_note: null,
        reviewed_by: null,
        reviewed_at: null,
        created_at: "2026-12-24T17:55:00.000Z",
        updated_at: "2026-12-24T17:55:00.000Z",
      },
      {
        id: "app-rejected",
        team_id: TEAM_ID,
        user_id: APPLICANT_ID,
        ign: "NewFrag",
        requested_role: "player",
        note: null,
        status: "rejected",
        granted_role: null,
        decision_note: "Full roster",
        reviewed_by: null,
        reviewed_at: "2026-12-23T18:00:00.000Z",
        created_at: "2026-12-23T17:55:00.000Z",
        updated_at: "2026-12-23T18:00:00.000Z",
      },
    ];

    const dirRes = await app.inject({
      method: "GET",
      url: "/api/teams/directory?q=NER",
      headers: { authorization: "Bearer tok" },
    });
    expect(dirRes.statusCode).toBe(200);
    expect(dirRes.json().teams[0]).toMatchObject({
      teamId: TEAM_ID,
      name: "Nerius Main 5",
      clanTag: "NER",
      logoUrl: "https://cdn.example.com/ner.webp",
      memberCount: 1,
      captainNames: ["Team Captain"],
      myApplication: {
        id: "app-rejected",
        status: "rejected",
        decisionNote: "Full roster",
      },
    });
    expect(JSON.stringify(dirRes.json())).not.toContain("cap-secret");

    const applyRes = await app.inject({
      method: "POST",
      url: `/api/teams/${TEAM_ID}/applications`,
      headers: { authorization: "Bearer tok" },
      payload: { ign: "NewFrag", requestedRole: "player", note: "Main SMG" },
    });
    expect(applyRes.statusCode).toBe(201);
    expect(insertedAuditLogs[0]?.action).toBe("application.submit");
    expect(insertedAuditLogs[0]?.actor_email).toBeNull();

    // Pending duplicate returns 409 before rate limit
    mockPendingAppExists = true;
    const dupRes = await app.inject({
      method: "POST",
      url: `/api/teams/${TEAM_ID}/applications`,
      headers: { authorization: "Bearer tok" },
      payload: { ign: "NewFrag", requestedRole: "player" },
    });
    expect(dupRes.statusCode).toBe(409);

    // After cancelling/clearing pending immediately, cooldown triggers 429
    mockPendingAppExists = false;
    const spamRes = await app.inject({
      method: "POST",
      url: `/api/teams/${TEAM_ID}/applications`,
      headers: { authorization: "Bearer tok" },
      payload: { ign: "NewFrag", requestedRole: "player" },
    });
    expect(spamRes.statusCode).toBe(429);

    // Distinct team succeeds
    const otherRes = await app.inject({
      method: "POST",
      url: `/api/teams/${TEAM_ID_2}/applications`,
      headers: { authorization: "Bearer tok" },
      payload: { ign: "NewFrag", requestedRole: "player" },
    });
    expect(otherRes.statusCode).toBe(201);
  });

  it("redacts applicant emails from Captains/Coaches, preserves higher role, rolls back on upsert failure, and validates status query", async () => {
    const app = Fastify();
    await app.register(teamApplicationsRoutes);
    await app.ready();

    mockUser = { ...mockUser, userId: CAPTAIN_ID, isPlatformAdmin: false };
    mockRole = "coach";

    // Invalid status enum rejected cleanly with 400
    const badStatus = await app.inject({
      method: "GET",
      url: `/api/teams/${TEAM_ID}/applications?status=bogus`,
      headers: { authorization: "Bearer tok" },
    });
    expect(badStatus.statusCode).toBe(400);

    const coachList = await app.inject({
      method: "GET",
      url: `/api/teams/${TEAM_ID}/applications`,
      headers: { authorization: "Bearer tok" },
    });
    expect(coachList.statusCode).toBe(200);
    expect(coachList.json().applications[0].applicantEmail).toBeNull();

    const coachCapAttempt = await app.inject({
      method: "POST",
      url: `/api/teams/${TEAM_ID}/applications/${APP_ID}/review`,
      headers: { authorization: "Bearer tok" },
      payload: { decision: "approve", grantedRole: "captain" },
    });
    expect(coachCapAttempt.statusCode).toBe(403);

    // Upsert failure rolls back application to pending
    mockRole = "captain";
    mockMemberUpsertError = { message: "transient db error" };
    const failApprove = await app.inject({
      method: "POST",
      url: `/api/teams/${TEAM_ID}/applications/${APP_ID}/review`,
      headers: { authorization: "Bearer tok" },
      payload: { decision: "approve", grantedRole: "player" },
    });
    expect(failApprove.statusCode).toBe(500);
    expect(mockAppStatus).toBe("pending");
    expect(failApprove.json().error).not.toContain("transient db error");

    // Successful approval writes member and null actor_email
    mockMemberUpsertError = null;
    const approveRes = await app.inject({
      method: "POST",
      url: `/api/teams/${TEAM_ID}/applications/${APP_ID}/review`,
      headers: { authorization: "Bearer tok" },
      payload: { decision: "approve", grantedRole: "player" },
    });
    expect(approveRes.statusCode).toBe(200);
    expect(upsertedMembers[0]).toEqual({
      team_id: TEAM_ID,
      user_id: APPLICANT_ID,
      role: "player",
    });
    expect(insertedAuditLogs[0]?.action).toBe("application.approve");
    expect(insertedAuditLogs[0]?.actor_email).toBeNull();

    // Second review attempt hits 409 conflict
    const secondReview = await app.inject({
      method: "POST",
      url: `/api/teams/${TEAM_ID}/applications/${APP_ID}/review`,
      headers: { authorization: "Bearer tok" },
      payload: { decision: "reject" },
    });
    expect(secondReview.statusCode).toBe(409);

    // Pre-existing captain role is never downgraded on approval
    mockAppStatus = "pending";
    mockApplicantExistingRole = "captain";
    upsertedMembers.length = 0;
    mockUser = { ...mockUser, isPlatformAdmin: true };
    const adminApprove = await app.inject({
      method: "POST",
      url: `/api/teams/${TEAM_ID}/applications/${APP_ID}/review`,
      headers: { authorization: "Bearer tok" },
      payload: { decision: "approve", grantedRole: "player" },
    });
    expect(adminApprove.statusCode).toBe(200);
    expect(adminApprove.json().application.grantedRole).toBe("captain");
    expect(adminApprove.json().application.applicantEmail).toBe("applicant-secret@team.gg");
    expect(upsertedMembers.length).toBe(0);

    // Platform Admin sees applicantEmail in list
    const adminList = await app.inject({
      method: "GET",
      url: `/api/teams/${TEAM_ID}/applications?status=all`,
      headers: { authorization: "Bearer tok" },
    });
    expect(adminList.statusCode).toBe(200);
    expect(adminList.json().applications[0].applicantEmail).toBe("applicant-secret@team.gg");
  });
});
