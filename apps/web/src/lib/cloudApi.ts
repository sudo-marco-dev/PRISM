import type { MatchReplayV1, ReplayRegion } from "@codm/replay-parser";
import { getPrismAuthHeaders, refreshPrismAuthToken } from "../context/AuthContext";
import type { ReplaySummary } from "./api";
import { computeFileSha256Hex, fetchAndDecodeCrep } from "./crepClient";
import { supabase } from "./supabaseClient";

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const UPLOAD_INGEST_TIMEOUT_MS = 120_000;

export interface HealthResponse {
  ok: boolean;
  brand?: string;
  runtime?: "cloud" | "local";
  cloudEnabled?: boolean;
  nodeVersion?: string;
  dbReady: boolean;
}

export interface CloudUploadFileResult {
  filename: string;
  status: "imported" | "merged" | "duplicate" | "rejected" | "error";
  matchId?: string;
  crepVersion?: number;
  povCount?: number;
  qualityFlags?: string[];
  reasons?: string[];
  error?: string;
}

export class CloudHttpError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly reasons?: string[];
  public readonly alreadyPostedMatchIds?: string[];

  constructor(
    message: string,
    status: number,
    code?: string,
    reasons?: string[],
    alreadyPostedMatchIds?: string[],
  ) {
    super(message);
    this.name = "CloudHttpError";
    this.status = status;
    this.code = code;
    this.reasons = reasons;
    this.alreadyPostedMatchIds = alreadyPostedMatchIds;
  }
}

export interface CloudPlayerStatRow {
  playerUid: string;
  ign: string;
  matches: number;
  kills: number;
  deaths: number;
  assists: number;
  kd: number;
  adr: number;
  shotsHit: number;
  headshots: number;
  headshotPct: number;
  avgRating: number | null;
  tradesMade: number;
  untradedDeaths: number;
  noGunDeaths: number;
  slidesPerMatch: number;
  jumpsPerMatch: number;
  avgPingMs: number | null;
  ispCarrier: string | null;
  deviceModel: string | null;
}

export interface CloudEventRow {
  id: number;
  match_id: string;
  t_ms: number;
  round_index: number | null;
  event_type: string;
  actor_uid: string | null;
  target_uid: string | null;
  weapon_id: number | null;
  is_headshot: boolean;
  damage_amount: number | null;
  distance_m: number | null;
  death_reason: string | null;
  x: number | null;
  y: number | null;
  z: number | null;
}

export interface CloudTeamRecord {
  id: string;
  slug: string;
  name: string;
  logo_url?: string | null;
  created_at: string;
  member_count?: number;
  match_count?: number;
  active_invite_count?: number;
}

export interface CloudInviteRecord {
  id: string;
  team_id: string;
  code: string;
  role: "captain" | "coach" | "player";
  max_uses: number | null;
  uses_count: number;
  expires_at: string | null;
  revoked: boolean;
  created_at: string;
}

function makeAbortError(): Error {
  if (typeof DOMException !== "undefined") {
    return new DOMException("The operation was aborted.", "AbortError");
  }
  const err = new Error("The operation was aborted.");
  err.name = "AbortError";
  return err;
}

function extractApiErrorMessage(parsed: unknown, status: number): string {
  if (typeof parsed === "object" && parsed !== null) {
    if ("error" in parsed && (parsed as { error: unknown }).error) {
      return String((parsed as { error: unknown }).error);
    }
    if ("message" in parsed && (parsed as { message: unknown }).message) {
      return String((parsed as { message: unknown }).message);
    }
    if ("issues" in parsed && Array.isArray((parsed as { issues: unknown[] }).issues)) {
      const first = (parsed as { issues: Array<{ message?: unknown; path?: unknown[] }> }).issues[0];
      if (first?.message) {
        const field = Array.isArray(first.path) && first.path.length > 0 ? `${first.path.join(".")}: ` : "";
        return `${field}${String(first.message)}`;
      }
    }
  }
  return `HTTP ${status}`;
}

async function cloudJson<T>(
  url: string,
  init?: RequestInit & { timeoutMs?: number },
): Promise<T> {
  const timeoutMs = init?.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const externalSignal = init?.signal ?? undefined;
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) throw makeAbortError();
    externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }
  const timer =
    timeoutMs > 0
      ? globalThis.setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  try {
    const buildHeaders = (overrideToken?: string) => {
      const headers = new Headers(init?.headers);
      const auth = getPrismAuthHeaders();
      for (const [k, v] of Object.entries(auth)) {
        if (!headers.has(k)) headers.set(k, v);
      }
      if (overrideToken) {
        headers.set("Authorization", `Bearer ${overrideToken}`);
      }
      return headers;
    };

    const { timeoutMs: _t, signal: _s, ...fetchInit } = init ?? {};
    let res = await fetch(url, { ...fetchInit, signal: controller.signal, headers: buildHeaders() });
    if (res.status === 401) {
      const freshToken = await refreshPrismAuthToken();
      if (freshToken) {
        res = await fetch(url, {
          ...fetchInit,
          signal: controller.signal,
          headers: buildHeaders(freshToken),
        });
      }
    }
    const text = await res.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }
    if (!res.ok) {
      const msg = extractApiErrorMessage(parsed, res.status);
      const errCode =
        parsed && typeof parsed === "object" && "code" in parsed && typeof (parsed as { code: unknown }).code === "string"
          ? (parsed as { code: string }).code
          : undefined;
      const errReasons =
        parsed && typeof parsed === "object" && "reasons" in parsed && Array.isArray((parsed as { reasons: unknown }).reasons)
          ? (parsed as { reasons: unknown[] }).reasons.filter((x): x is string => typeof x === "string")
          : undefined;
      const errAlreadyPostedMatchIds =
        parsed &&
        typeof parsed === "object" &&
        "alreadyPostedMatchIds" in parsed &&
        Array.isArray((parsed as { alreadyPostedMatchIds: unknown }).alreadyPostedMatchIds)
          ? (parsed as { alreadyPostedMatchIds: unknown[] }).alreadyPostedMatchIds.filter(
              (x): x is string => typeof x === "string",
            )
          : undefined;
      throw new CloudHttpError(msg, res.status, errCode, errReasons, errAlreadyPostedMatchIds);
    }
    return parsed as T;
  } catch (err) {
    if (timedOut) {
      throw new Error("Request timed out. Check your connection and try again.");
    }
    throw err;
  } finally {
    if (timer !== null) globalThis.clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener("abort", onExternalAbort);
  }
}

export async function fetchHealthStatus(signal?: AbortSignal): Promise<HealthResponse> {
  return cloudJson<HealthResponse>("/api/health", signal ? { signal } : undefined);
}

/**
 * Direct-to-Supabase-Storage signed upload + decode-once ingest (bypasses Vercel's 4.5 MB limit).
 * Automatically skips exact SHA-256 duplicates, supports AbortSignal cancellation,
 * matches signed slots by sha256/filename rather than raw index, and merges teammate POVs server-side.
 */
export async function uploadCloudReplaysDirect(
  files: File[],
  opts?: {
    scrimId?: string | null;
    teamTag?: string | null;
    targetTeamId?: string | null;
    region?: ReplayRegion;
    packageName?: string | null;
    signal?: AbortSignal;
    onProgress?: (done: number, total: number, currentFile: string) => void;
  },
): Promise<CloudUploadFileResult[]> {
  if (!supabase) {
    throw new Error("Supabase client is not configured");
  }
  if (files.length === 0) return [];
  const signal = opts?.signal;
  if (signal?.aborted) throw makeAbortError();

  const batchId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : undefined;

  const teamHeaders: Record<string, string> = opts?.targetTeamId
    ? { "X-Team-Id": opts.targetTeamId }
    : {};

  // Hash sequentially so mobile browsers don't spike RAM by reading 20 full .bin files at once.
  const fileMeta: Array<{ file: File; filename: string; sizeBytes: number; sha256: string }> = [];
  for (const file of files) {
    if (signal?.aborted) throw makeAbortError();
    fileMeta.push({
      file,
      filename: file.name,
      sizeBytes: file.size,
      sha256: await computeFileSha256Hex(file),
    });
  }
  if (signal?.aborted) throw makeAbortError();

  const { uploads } = await cloudJson<{
    batchId?: string;
    uploads: Array<{
      filename: string;
      sha256: string;
      duplicate: boolean;
      matchId?: string;
      storagePath?: string;
      signedUrl?: string;
      token?: string;
    }>;
  }>("/api/cloud/replays/upload-urls", {
    method: "POST",
    signal,
    timeoutMs: UPLOAD_INGEST_TIMEOUT_MS,
    headers: { "Content-Type": "application/json", ...teamHeaders },
    body: JSON.stringify({
      ...(batchId ? { batchId } : {}),
      files: fileMeta.map((f) => ({
        filename: f.filename,
        sha256: f.sha256,
        sizeBytes: f.sizeBytes,
      })),
    }),
  });

  const metaBySha = new Map<string, (typeof fileMeta)[number]>();
  const metaByName = new Map<string, (typeof fileMeta)[number]>();
  for (const meta of fileMeta) {
    if (!metaBySha.has(meta.sha256)) metaBySha.set(meta.sha256, meta);
    if (!metaByName.has(meta.filename)) metaByName.set(meta.filename, meta);
  }

  const results: CloudUploadFileResult[] = [];
  let done = 0;

  for (let i = 0; i < uploads.length; i++) {
    if (signal?.aborted) throw makeAbortError();
    const slot = uploads[i];
    const meta =
      metaBySha.get(slot.sha256) ??
      metaByName.get(slot.filename) ??
      fileMeta[i];
    opts?.onProgress?.(done, uploads.length, slot.filename);

    if (slot.duplicate) {
      results.push({
        filename: slot.filename,
        status: "duplicate",
        matchId: slot.matchId,
      });
      done += 1;
      continue;
    }

    try {
      if (!meta) {
        throw new Error(`Could not match upload slot for ${slot.filename}`);
      }
      if (!slot.storagePath || !slot.token) {
        throw new Error("Server did not return a signed upload token");
      }
      const { error: upErr } = await supabase.storage
        .from("raw-uploads")
        .uploadToSignedUrl(slot.storagePath, slot.token, meta.file, {
          contentType: "application/octet-stream",
        });
      if (signal?.aborted) throw makeAbortError();
      if (upErr) throw new Error(upErr.message);

      const ingested = await cloudJson<{
        duplicate: boolean;
        merged: boolean;
        matchId: string;
        crepVersion: number;
        povCount: number;
        qualityFlags?: string[];
      }>("/api/cloud/replays/ingest-uploaded", {
        method: "POST",
        signal,
        timeoutMs: UPLOAD_INGEST_TIMEOUT_MS,
        headers: { "Content-Type": "application/json", ...teamHeaders },
        body: JSON.stringify({
          ...(batchId ? { batchId } : {}),
          storagePath: slot.storagePath,
          filename: slot.filename,
          sha256: slot.sha256,
          scrimId: opts?.scrimId ?? null,
          teamTag: opts?.teamTag ?? null,
          region: opts?.region,
          packageName: opts?.packageName ?? null,
        }),
      });

      results.push({
        filename: slot.filename,
        status: ingested.duplicate ? "duplicate" : ingested.merged ? "merged" : "imported",
        matchId: ingested.matchId,
        crepVersion: ingested.crepVersion,
        povCount: ingested.povCount,
        qualityFlags: ingested.qualityFlags,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw err;
      }
      if (
        err instanceof CloudHttpError &&
        (err.code === "REPLAY_QUALITY_REJECTED" || err.code === "NON_CUSTOM_ROOM_REJECTED")
      ) {
        results.push({
          filename: slot.filename,
          status: "rejected",
          reasons: err.reasons,
          error: err.message,
        });
      } else {
        results.push({
          filename: slot.filename,
          status: "error",
          error: err instanceof Error ? err.message : String(err),
        });
      }
    } finally {
      done += 1;
    }
  }

  opts?.onProgress?.(uploads.length, uploads.length, "Done");
  return results;
}

export async function fetchCloudReplays(signal?: AbortSignal): Promise<{
  flaggedCount?: number;
  replays: Array<ReplaySummary & { crepVersion?: number; povCount?: number }>;
}> {
  return cloudJson("/api/cloud/replays", signal ? { signal } : undefined);
}

export async function fetchCloudReplayInstant(
  matchId: string,
  signal?: AbortSignal,
): Promise<{
  replay: MatchReplayV1;
  cacheHit: boolean;
  crepVersion: number;
  povCount: number;
  summary: ReplaySummary;
  analytics: unknown;
  forensics?: unknown;
  povs: Array<{
    id: string;
    sha256: string;
    filename: string;
    pov_player_uid: string | null;
    uploadedByUserId?: string | null;
    uploadedByName?: string | null;
    created_at?: string;
  }>;
}> {
  const meta = await cloudJson<{
    matchId: string;
    teamId: string;
    crepVersion: number;
    povCount: number;
    crepSignedUrl: string;
    summary: ReplaySummary;
    analytics: unknown;
    forensics?: unknown;
    povs: Array<{
      id: string;
      sha256: string;
      filename: string;
      pov_player_uid: string | null;
      uploadedByUserId?: string | null;
      uploadedByName?: string | null;
      created_at?: string;
    }>;
  }>(`/api/cloud/replays/${encodeURIComponent(matchId)}`, signal ? { signal } : undefined);

  const { replay, cacheHit } = await fetchAndDecodeCrep({
    teamId: meta.teamId,
    matchId: meta.matchId,
    crepVersion: meta.crepVersion,
    crepSignedUrl: meta.crepSignedUrl,
    signal,
  });

  return {
    replay,
    cacheHit,
    crepVersion: meta.crepVersion,
    povCount: meta.povCount,
    summary: meta.summary,
    analytics: meta.analytics,
    forensics: meta.forensics,
    povs: meta.povs,
  };
}

export async function deleteCloudReplay(matchId: string): Promise<{ ok: boolean; id: string }> {
  return cloudJson(`/api/cloud/replays/${encodeURIComponent(matchId)}`, { method: "DELETE" });
}

export async function fetchCloudPlayerStats(): Promise<{ players: CloudPlayerStatRow[] }> {
  return cloudJson("/api/cloud/stats/players");
}

export async function fetchCloudEvents(params?: {
  matchId?: string;
  eventType?: string;
  actorUid?: string;
  targetUid?: string;
  deathReason?: string;
  headshotOnly?: boolean;
  limit?: number;
}): Promise<{ events: CloudEventRow[] }> {
  const sp = new URLSearchParams();
  if (params?.matchId) sp.set("matchId", params.matchId);
  if (params?.eventType) sp.set("eventType", params.eventType);
  if (params?.actorUid) sp.set("actorUid", params.actorUid);
  if (params?.targetUid) sp.set("targetUid", params.targetUid);
  if (params?.deathReason) sp.set("deathReason", params.deathReason);
  if (params?.headshotOnly) sp.set("headshotOnly", "true");
  if (params?.limit) sp.set("limit", String(params.limit));
  const qs = sp.toString();
  return cloudJson(`/api/cloud/stats/events${qs ? `?${qs}` : ""}`);
}

export async function fetchAdminTeams(): Promise<{ teams: CloudTeamRecord[] }> {
  return cloudJson("/api/admin/teams");
}

export async function createAdminTeam(input: {
  name: string;
  slug: string;
}): Promise<{ team: CloudTeamRecord; initialCaptainInviteCode: string }> {
  return cloudJson("/api/admin/teams", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function fetchPlatformSettings(): Promise<{
  retainRawBinArchive: boolean;
  totalMatches: number;
}> {
  return cloudJson("/api/admin/platform-settings");
}

export async function updatePlatformSettings(retainRawBinArchive: boolean): Promise<{
  retainRawBinArchive: boolean;
}> {
  return cloudJson("/api/admin/platform-settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ retainRawBinArchive }),
  });
}

export async function fetchTeamInvites(
  teamId: string,
  opts?: { signal?: AbortSignal },
): Promise<{ invites: CloudInviteRecord[] }> {
  return cloudJson(
    `/api/teams/${encodeURIComponent(teamId)}/invites`,
    opts?.signal ? { signal: opts.signal } : undefined,
  );
}

export async function createTeamInvite(
  teamId: string,
  input: { role: "captain" | "coach" | "player"; maxUses?: number | null; expiresInDays?: number | null },
): Promise<{ invite: CloudInviteRecord }> {
  return cloudJson(`/api/teams/${encodeURIComponent(teamId)}/invites`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function revokeTeamInvite(teamId: string, inviteId: string): Promise<{ ok: boolean }> {
  return cloudJson(`/api/teams/${encodeURIComponent(teamId)}/invites/${encodeURIComponent(inviteId)}`, {
    method: "DELETE",
  });
}

export interface TeamAuditLogEntry {
  id: string;
  teamId: string;
  actorUserId: string | null;
  actorName: string;
  actorEmail: string | null;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string | null;
  summary: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export async function fetchTeamAuditLogs(
  teamId: string,
  params?: {
    actionPrefix?: string;
    entityType?: string;
    search?: string;
    limit?: number;
    offset?: number;
    signal?: AbortSignal;
  },
): Promise<{ logs: TeamAuditLogEntry[]; total: number }> {
  const sp = new URLSearchParams();
  if (params?.actionPrefix) sp.set("actionPrefix", params.actionPrefix);
  if (params?.entityType) sp.set("entityType", params.entityType);
  if (params?.search) sp.set("search", params.search);
  if (params?.limit) sp.set("limit", String(params.limit));
  if (params?.offset) sp.set("offset", String(params.offset));
  const qs = sp.toString();
  return cloudJson(
    `/api/teams/${encodeURIComponent(teamId)}/audit-logs${qs ? `?${qs}` : ""}`,
    params?.signal ? { signal: params.signal } : undefined,
  );
}

export interface ImportHistoryActor {
  userId: string;
  name: string;
  role: string;
}

export async function fetchReplayImportHistory(params?: {
  action?: string;
  actorUserId?: string;
  batchId?: string;
  search?: string;
  limit?: number;
  offset?: number;
  signal?: AbortSignal;
}): Promise<{ logs: TeamAuditLogEntry[]; total: number; actors: ImportHistoryActor[] }> {
  const sp = new URLSearchParams();
  if (params?.action) sp.set("action", params.action);
  if (params?.actorUserId) sp.set("actorUserId", params.actorUserId);
  if (params?.batchId) sp.set("batchId", params.batchId);
  if (params?.search) sp.set("search", params.search);
  if (params?.limit) sp.set("limit", String(params.limit));
  if (params?.offset) sp.set("offset", String(params.offset));
  const qs = sp.toString();
  return cloudJson(
    `/api/replays/import-history${qs ? `?${qs}` : ""}`,
    params?.signal ? { signal: params.signal } : undefined,
  );
}

export async function updateTeamMemberRole(
  teamId: string,
  userId: string,
  role: "captain" | "coach" | "player",
): Promise<{ ok: boolean; role: string }> {
  return cloudJson(`/api/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role }),
  });
}

export async function removeTeamMember(teamId: string, userId: string): Promise<{ ok: boolean }> {
  return cloudJson(`/api/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}`, {
    method: "DELETE",
  });
}

export async function linkOwnCodmUid(codmPlayerUid: string | null): Promise<{ profile: unknown }> {
  return cloudJson("/api/me", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ codmPlayerUid }),
  });
}

export async function setPlayerAlias(
  playerUid: string,
  input: { canonicalName: string; alias?: string; notes?: string | null },
): Promise<{ alias: { id: string; playerUid: string; canonicalName: string } }> {
  return cloudJson(`/api/players/${encodeURIComponent(playerUid)}/alias`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function resetPlayerAlias(playerUid: string): Promise<{ deleted: boolean; playerUid: string }> {
  return cloudJson(`/api/players/${encodeURIComponent(playerUid)}/alias`, {
    method: "DELETE",
  });
}

export async function updateTeamWorkspace(
  teamId: string,
  input: { name?: string },
): Promise<{
  team: { teamId: string; slug: string; name: string; logoUrl: string | null };
}> {
  return cloudJson(`/api/teams/${encodeURIComponent(teamId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function uploadTeamLogo(
  teamId: string,
  input: { mimeType: "image/png" | "image/jpeg" | "image/webp"; dataBase64: string },
): Promise<{ logoUrl: string }> {
  return cloudJson(`/api/teams/${encodeURIComponent(teamId)}/logo`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function removeTeamLogo(
  teamId: string,
): Promise<{ ok: boolean; logoUrl: null }> {
  return cloudJson(`/api/teams/${encodeURIComponent(teamId)}/logo`, {
    method: "DELETE",
  });
}

export async function deleteAdminTeam(
  teamId: string,
): Promise<{ ok: boolean; deletedTeamId: string; deletedName: string }> {
  return cloudJson(`/api/teams/${encodeURIComponent(teamId)}`, {
    method: "DELETE",
  });
}

export interface PublicPrismStats {
  replaysImported: number;
  teamsCount: number;
  playersTracked: number;
  teams: Array<{ name: string; logoUrl?: string | null }>;
  updatedAt: string;
}

/** Unauthenticated public stats for onboarding page (cached 60s at edge). */
export async function fetchPublicPrismStats(): Promise<PublicPrismStats> {
  const res = await fetch("/api/public/stats", {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.json()) as PublicPrismStats;
}

export type TeamApplicationStatus = "pending" | "approved" | "rejected" | "cancelled";

export interface TeamApplicationSummary {
  id: string;
  status: TeamApplicationStatus;
  requestedRole: "player" | "coach";
  grantedRole: "player" | "coach" | "captain" | null;
  ign: string;
  note: string | null;
  decisionNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export interface TeamDirectoryEntry {
  teamId: string;
  name: string;
  slug: string;
  logoUrl?: string | null;
  memberCount: number;
  captainNames: string[];
  myRole: "captain" | "coach" | "player" | null;
  myApplication: TeamApplicationSummary | null;
}

export interface MyTeamApplicationRecord extends TeamApplicationSummary {
  teamId: string;
  teamName: string;
  teamSlug: string;
}

export interface TeamApplicationRecord extends TeamApplicationSummary {
  teamId: string;
  userId: string;
  applicantName: string;
  applicantEmail: string | null;
  reviewedByName: string | null;
}

export async function fetchTeamDirectory(query = ""): Promise<{ teams: TeamDirectoryEntry[] }> {
  const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : "";
  return cloudJson(`/api/teams/directory${qs}`);
}

export async function fetchMyTeamApplications(): Promise<{ applications: MyTeamApplicationRecord[] }> {
  return cloudJson("/api/team-applications/mine");
}

export async function submitTeamApplication(
  teamId: string,
  input: { ign: string; requestedRole: "player" | "coach"; note?: string | null },
): Promise<{ application: MyTeamApplicationRecord }> {
  return cloudJson(`/api/teams/${encodeURIComponent(teamId)}/applications`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function cancelTeamApplication(
  applicationId: string,
): Promise<{ ok: boolean; id: string; status: "cancelled" }> {
  return cloudJson(`/api/team-applications/${encodeURIComponent(applicationId)}`, {
    method: "DELETE",
  });
}

export async function fetchTeamApplications(
  teamId: string,
  status: "pending" | "all" = "pending",
  opts?: { signal?: AbortSignal },
): Promise<{ pendingCount: number; applications: TeamApplicationRecord[] }> {
  return cloudJson(
    `/api/teams/${encodeURIComponent(teamId)}/applications?status=${status}`,
    opts?.signal ? { signal: opts.signal } : undefined,
  );
}

export async function reviewTeamApplication(
  teamId: string,
  applicationId: string,
  input: {
    decision: "approve" | "reject";
    grantedRole?: "player" | "coach" | "captain";
    decisionNote?: string | null;
  },
): Promise<{ application: TeamApplicationRecord }> {
  return cloudJson(
    `/api/teams/${encodeURIComponent(teamId)}/applications/${encodeURIComponent(applicationId)}/review`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
}

export const DEFAULT_RESULTS_HEADER_TEMPLATE = [
  "**OPP NAME, TIER & MODE:** {opponent} | {tier} | {format}",
  "**DATE & TIME:** {date}; {time}",
  "**RESULT:** {result}",
].join("\n");

export interface TeamDiscordWebhookStatus {
  configured: boolean;
  maskedUrl: string | null;
  autoPostImports: boolean;
  resultsConfigured?: boolean;
  resultsMaskedUrl?: string | null;
  resultsAutoPost?: boolean;
  resultsTemplate?: string;
  resultsDefaultTier?: string | null;
  updatedAt: string | null;
}

export interface ResultsMatchPlayerRow {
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

export interface ResultsMatchScoreboard {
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

export interface PrepareDiscordResultsResponse {
  teamName: string;
  teamLogoUrl: string | null;
  resultsConfig: {
    configured: boolean;
    maskedUrl: string | null;
    autoPost: boolean;
    template: string;
    defaultTier: string | null;
  };
  postedMatchIds: string[];
  matches: ResultsMatchScoreboard[];
}

export interface DiscordResultsHistoryResponse {
  postedMatchIds: string[];
  recentPosts: Array<{
    id: string;
    matchIds: string[];
    opponent: string | null;
    tier: string | null;
    formatLabel: string | null;
    seriesResult: string | null;
    matchCount: number;
    postedAt: string;
  }>;
}

export async function fetchTeamDiscordWebhook(
  teamId: string,
  opts?: { signal?: AbortSignal },
): Promise<TeamDiscordWebhookStatus> {
  return cloudJson(
    `/api/teams/${encodeURIComponent(teamId)}/discord-webhook`,
    opts?.signal ? { signal: opts.signal } : undefined,
  );
}

export async function updateTeamDiscordWebhook(
  teamId: string,
  input: {
    webhookUrl?: string | null;
    autoPostImports?: boolean;
    resultsWebhookUrl?: string | null;
    resultsAutoPost?: boolean;
    resultsTemplate?: string | null;
    resultsDefaultTier?: string | null;
  },
): Promise<TeamDiscordWebhookStatus> {
  return cloudJson(`/api/teams/${encodeURIComponent(teamId)}/discord-webhook`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function testTeamDiscordWebhook(teamId: string): Promise<{ ok: boolean }> {
  return cloudJson(`/api/teams/${encodeURIComponent(teamId)}/discord-webhook/test`, {
    method: "POST",
  });
}

export async function postTeamDiscordEmbed(
  teamId: string,
  embed: {
    title: string;
    description?: string;
    url?: string;
    color?: number;
    fields?: Array<{ name: string; value: string; inline?: boolean }>;
    footer?: string;
  },
): Promise<{ ok: boolean }> {
  return cloudJson(`/api/teams/${encodeURIComponent(teamId)}/discord-webhook/post`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ embed }),
  });
}

export async function testTeamResultsWebhook(teamId: string): Promise<{ ok: boolean }> {
  return cloudJson(`/api/teams/${encodeURIComponent(teamId)}/discord-webhook/results/test`, {
    method: "POST",
  });
}

export async function prepareTeamDiscordResults(
  teamId: string,
  matchIds: string[],
  opts?: { signal?: AbortSignal },
): Promise<PrepareDiscordResultsResponse> {
  return cloudJson(`/api/teams/${encodeURIComponent(teamId)}/discord-webhook/results/prepare`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ matchIds }),
    ...(opts?.signal ? { signal: opts.signal } : {}),
  });
}

export async function fetchTeamDiscordResultsHistory(
  teamId: string,
  opts?: { signal?: AbortSignal },
): Promise<DiscordResultsHistoryResponse> {
  return cloudJson(
    `/api/teams/${encodeURIComponent(teamId)}/discord-webhook/results/history`,
    opts?.signal ? { signal: opts.signal } : undefined,
  );
}

export async function postTeamDiscordResultsMultipart(
  teamId: string,
  input: {
    matchIds: string[];
    opponent?: string | null;
    tier?: string | null;
    formatLabel?: string | null;
    seriesResult?: string | null;
    content: string;
    forceRepost?: boolean;
    files: Array<{ filename: string; blob: Blob }>;
  },
  opts?: { signal?: AbortSignal },
): Promise<{ ok: boolean; postedMatchIds: string[]; postedAt: string }> {
  const formData = new FormData();
  formData.append(
    "metadata",
    JSON.stringify({
      matchIds: input.matchIds,
      opponent: input.opponent ?? null,
      tier: input.tier ?? null,
      formatLabel: input.formatLabel ?? null,
      seriesResult: input.seriesResult ?? null,
      content: input.content,
      ...(input.forceRepost ? { forceRepost: true } : {}),
    }),
  );
  for (const file of input.files) {
    formData.append("files", file.blob, file.filename);
  }
  return cloudJson(`/api/teams/${encodeURIComponent(teamId)}/discord-webhook/results/post`, {
    method: "POST",
    body: formData,
    timeoutMs: UPLOAD_INGEST_TIMEOUT_MS,
    ...(opts?.signal ? { signal: opts.signal } : {}),
  });
}
