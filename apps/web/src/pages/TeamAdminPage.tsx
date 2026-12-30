import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  History,
  Inbox,
  KeyRound,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Search,
  Shield,
  Tag,
  Trash2,
  UserMinus,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { PlayerAliasModal } from "../components/PlayerAliasModal";
import { ScrollPillStrip } from "../components/ScrollPillStrip";
import { TeamDirectoryPanel } from "../components/TeamDirectoryPanel";
import { useAuth } from "../context/AuthContext";
import { fetchKnownPlayers, type KnownPlayerRecord } from "../lib/api";
import {
  createTeamInvite,
  fetchTeamApplications,
  fetchTeamAuditLogs,
  fetchTeamInvites,
  linkOwnCodmUid,
  removeTeamMember,
  reviewTeamApplication,
  revokeTeamInvite,
  updateTeamMemberRole,
  updateTeamWorkspace,
  type CloudInviteRecord,
  type TeamApplicationRecord,
  type TeamAuditLogEntry,
} from "../lib/cloudApi";
import { supabase } from "../lib/supabaseClient";
import { PrismSelect } from "../components/PrismSelect";
import { usePrismDialog } from "../components/PrismDialog";
import { TeamLogoBadge } from "../components/TeamLogoBadge";
import { TeamLogoManager } from "../components/TeamLogoManager";
import { DiscordWebhookManager } from "../components/DiscordWebhookManager";

interface RosterMemberRow {
  user_id: string;
  role: "captain" | "coach" | "player";
  joined_at: string;
  display_name: string;
  codm_player_uid: string | null;
}

type TeamTab = "roster" | "applications" | "igns" | "audit";

const ACTION_GROUP_LABELS: Record<string, string> = {
  replay: "Imports & Replays",
  scrim: "Scrims",
  roster: "Rosters",
  player: "IGN Changes",
  invite: "Invites",
  application: "Applications",
  member: "Members",
  team: "Team Settings",
};

const AUDIT_ACTION_LABELS: Record<string, string> = {
  "replay.import": "Match Added",
  "replay.merge_pov": "Merged POV",
  "replay.duplicate": "Duplicate Skipped",
  "replay.rejected": "File Rejected",
  "replay.flag_override": "Flag Override",
  "replay.update": "Match Updated",
  "replay.delete": "Match Deleted",
  "scrim.create": "Scrim Created",
  "scrim.update": "Scrim Updated",
  "scrim.delete": "Scrim Deleted",
  "roster.create": "Roster Saved",
  "roster.update": "Roster Updated",
  "roster.delete": "Roster Deleted",
  "player.alias_update": "IGN Updated",
  "player.alias_reset": "IGN Reset",
  "invite.create": "Invite Created",
  "invite.revoke": "Invite Revoked",
  "invite.redeem": "Invite Redeemed",
  "application.submit": "Application Submitted",
  "application.approve": "Application Approved",
  "application.reject": "Application Rejected",
  "application.cancel": "Application Cancelled",
  "member.role_update": "Role Changed",
  "member.remove": "Member Removed",
  "member.join": "Member Joined",
  "team.update": "Team Updated",
  "team.logo_update": "Logo Updated",
  "team.logo_remove": "Logo Removed",
  "team.discord_webhook_update": "Discord Webhook Updated",
  "team.discord_webhook_remove": "Discord Webhook Removed",
  "team.discord_post": "Posted to Discord",
};

const HIDDEN_AUDIT_META = new Set(["batchId", "targetUserId", "storagePath", "rawPath", "crepPath", "sha256", "code"]);

function formatAuditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? action.replace(/[._]/g, " ");
}

function formatAuditMetadataEntries(meta: Record<string, unknown>): Array<{ label: string; value: string }> {
  const out: Array<{ label: string; value: string }> = [];
  for (const [k, raw] of Object.entries(meta)) {
    if (HIDDEN_AUDIT_META.has(k) || raw === null || raw === undefined || raw === "") continue;
    const label = k.replace(/([A-Z])/g, " $1").replace(/_/g, " ").trim();
    let value: string;
    if (typeof raw === "boolean") value = raw ? "Yes" : "No";
    else if (Array.isArray(raw)) value = raw.map((v) => String(v).replace(/_/g, " ")).join(", ");
    else if (k === "sizeBytes" && typeof raw === "number") {
      value = raw >= 1024 * 1024 ? `${(raw / (1024 * 1024)).toFixed(1)} MB` : `${Math.round(raw / 1024)} KB`;
    } else if (typeof raw === "object") value = Object.keys(raw as Record<string, unknown>).join(", ");
    else value = String(raw);
    if (value) out.push({ label, value });
  }
  return out;
}

function actionTone(action: string): string {
  if (
    action.endsWith(".delete") ||
    action.endsWith(".revoke") ||
    action.endsWith(".remove") ||
    action.endsWith(".rejected") ||
    action.endsWith(".reject") ||
    action.endsWith(".cancel")
  ) {
    return "border-rose-500/30 bg-rose-500/10 text-rose-200";
  }
  if (action.endsWith(".duplicate") || action.endsWith(".submit")) {
    return "border-amber-500/30 bg-amber-500/10 text-amber-200";
  }
  if (action.endsWith(".flag_override")) {
    return "border-prism/30 bg-prism/10 text-prism-soft";
  }
  if (
    action.endsWith(".import") ||
    action.endsWith(".merge_pov") ||
    action.endsWith(".join") ||
    action.endsWith(".approve")
  ) {
    return "border-prism/30 bg-prism/10 text-prism-hi";
  }
  if (action.includes("alias")) {
    return "border-amber-500/30 bg-amber-500/10 text-amber-200";
  }
  return "border-white/10 bg-[#171a1f] text-[#a0a6b2]";
}

export const TeamAdminPage: React.FC = () => {
  const { authEnabled, activeTeam, profile, redeemInviteCode, refreshAuth } = useAuth();
  const { confirm } = usePrismDialog();
  const canManage =
    !authEnabled ||
    Boolean(profile?.isPlatformAdmin) ||
    activeTeam?.role === "captain" ||
    activeTeam?.role === "coach";
  const isCaptainOrAdmin =
    !authEnabled || Boolean(profile?.isPlatformAdmin) || activeTeam?.role === "captain";

  const [tab, setTab] = useState<TeamTab>("roster");
  const [members, setMembers] = useState<RosterMemberRow[]>([]);
  const [memberSearch, setMemberSearch] = useState("");
  const [invites, setInvites] = useState<CloudInviteRecord[]>([]);
  const [players, setPlayers] = useState<KnownPlayerRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<TeamAuditLogEntry[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditLoadingMore, setAuditLoadingMore] = useState(false);
  const [auditEntityFilter, setAuditEntityFilter] = useState("");
  const [auditSearch, setAuditSearch] = useState("");
  const [debouncedAuditSearch, setDebouncedAuditSearch] = useState("");
  const [ignSearch, setIgnSearch] = useState("");
  const [aliasTarget, setAliasTarget] = useState<KnownPlayerRecord | null>(null);
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);
  const [editTeamOpen, setEditTeamOpen] = useState(false);
  const [teamNameDraft, setTeamNameDraft] = useState("");
  const [editTeamError, setEditTeamError] = useState<string | null>(null);
  const [savingTeam, setSavingTeam] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const [newRole, setNewRole] = useState<"player" | "coach" | "captain">("player");
  const [newMaxUses, setNewMaxUses] = useState<string>("5");
  const [newDays, setNewDays] = useState<string>("14");
  const [creating, setCreating] = useState(false);
  const [busyInviteId, setBusyInviteId] = useState<string | null>(null);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);

  const [joinCode, setJoinCode] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinFeedback, setJoinFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [browseTeamsOpen, setBrowseTeamsOpen] = useState(false);

  const [applications, setApplications] = useState<TeamApplicationRecord[]>([]);
  const [pendingAppCount, setPendingAppCount] = useState(0);
  const [appStatusFilter, setAppStatusFilter] = useState<"pending" | "all">("pending");
  const [appsLoading, setAppsLoading] = useState(false);
  const [reviewBusyId, setReviewBusyId] = useState<string | null>(null);
  const [approveRoleDrafts, setApproveRoleDrafts] = useState<Record<string, "player" | "coach" | "captain">>({});
  const [rejectingAppId, setRejectingAppId] = useState<string | null>(null);
  const [rejectNoteDraft, setRejectNoteDraft] = useState("");

  const [linkingUid, setLinkingUid] = useState(false);
  const [selectedOwnUid, setSelectedOwnUid] = useState<string>(profile?.codmPlayerUid ?? "");

  const dataSeqRef = useRef(0);
  const dataAbortRef = useRef<AbortController | null>(null);
  const appsAbortRef = useRef<AbortController | null>(null);
  const appsSeqRef = useRef(0);
  const auditAbortRef = useRef<AbortController | null>(null);
  const auditSeqRef = useRef(0);

  useEffect(() => {
    setSelectedOwnUid(profile?.codmPlayerUid ?? "");
  }, [profile?.codmPlayerUid]);

  // Reset restricted tabs when switching to a team where the user is only a player.
  useEffect(() => {
    if (!canManage && (tab === "applications" || tab === "audit")) {
      setTab("roster");
    }
    if (!isCaptainOrAdmin && newRole === "captain") {
      setNewRole("player");
    }
  }, [activeTeam?.teamId, canManage, isCaptainOrAdmin, tab, newRole]);

  useEffect(() => {
    const trimmed = auditSearch.trim();
    if (!trimmed) {
      setDebouncedAuditSearch("");
      return;
    }
    const timer = window.setTimeout(() => setDebouncedAuditSearch(trimmed), 250);
    return () => window.clearTimeout(timer);
  }, [auditSearch]);

  useEffect(() => {
    if (!editTeamOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !savingTeam) setEditTeamOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editTeamOpen, savingTeam]);

  const loadApplications = useCallback(async () => {
    if (!authEnabled || !activeTeam || !canManage) return;
    appsAbortRef.current?.abort();
    const controller = new AbortController();
    appsAbortRef.current = controller;
    const reqId = ++appsSeqRef.current;

    setAppsLoading(true);
    try {
      const res = await fetchTeamApplications(activeTeam.teamId, appStatusFilter, {
        signal: controller.signal,
      });
      if (controller.signal.aborted || reqId !== appsSeqRef.current) return;
      setApplications(res.applications);
      setPendingAppCount(res.pendingCount);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      if (reqId !== appsSeqRef.current) return;
      setErrorMsg(err instanceof Error ? err.message : "Failed to load team applications");
    } finally {
      if (reqId === appsSeqRef.current) setAppsLoading(false);
    }
  }, [authEnabled, activeTeam?.teamId, canManage, appStatusFilter]);

  const loadData = useCallback(async () => {
    if (!authEnabled || !activeTeam || !supabase) return;
    dataAbortRef.current?.abort();
    const controller = new AbortController();
    dataAbortRef.current = controller;
    const reqId = ++dataSeqRef.current;

    setLoading(true);
    setErrorMsg(null);
    const warnings: string[] = [];
    try {
      // Do not query or render teammate email addresses to clients on Team Members view.
      const [mRes, pRes] = await Promise.all([
        supabase
          .from("team_members")
          .select("user_id, role, joined_at, profiles!inner(display_name, codm_player_uid)")
          .eq("team_id", activeTeam.teamId),
        fetchKnownPlayers({ signal: controller.signal }).catch((e) => {
          if (e instanceof Error && e.name === "AbortError") throw e;
          warnings.push("Could not load parsed player UIDs.");
          return { players: [] as KnownPlayerRecord[] };
        }),
      ]);

      if (controller.signal.aborted || reqId !== dataSeqRef.current) return;
      if (mRes.error) throw mRes.error;
      const mapped: RosterMemberRow[] = ((mRes.data ?? []) as Array<{
        user_id: string;
        role: string;
        joined_at: string;
        profiles:
          | { display_name: string | null; codm_player_uid: string | null }
          | Array<{ display_name: string | null; codm_player_uid: string | null }>;
      }>).map((row) => {
        const p = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
        return {
          user_id: row.user_id,
          role: row.role === "captain" || row.role === "coach" ? row.role : "player",
          joined_at: row.joined_at,
          display_name: p?.display_name || "Team member",
          codm_player_uid: p?.codm_player_uid ?? null,
        };
      });
      setMembers(mapped);
      setPlayers(pRes.players ?? []);

      if (canManage) {
        const [invRes, appRes] = await Promise.all([
          fetchTeamInvites(activeTeam.teamId, { signal: controller.signal }),
          fetchTeamApplications(activeTeam.teamId, "pending", { signal: controller.signal }).catch((e) => {
            if (e instanceof Error && e.name === "AbortError") throw e;
            warnings.push("Could not refresh pending applications count.");
            return {
              pendingCount: 0,
              applications: [] as TeamApplicationRecord[],
            };
          }),
        ]);
        if (controller.signal.aborted || reqId !== dataSeqRef.current) return;
        setInvites(invRes.invites);
        setPendingAppCount(appRes.pendingCount);
      } else {
        setInvites([]);
        setPendingAppCount(0);
      }

      if (warnings.length > 0 && reqId === dataSeqRef.current) {
        setErrorMsg(warnings.join(" "));
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      if (reqId !== dataSeqRef.current) return;
      setErrorMsg(err instanceof Error ? err.message : "Failed to load team roster");
    } finally {
      if (reqId === dataSeqRef.current) setLoading(false);
    }
  }, [authEnabled, activeTeam?.teamId, canManage]);

  const loadAuditLogs = useCallback(
    async (offset = 0, append = false) => {
      if (!authEnabled || !activeTeam || !canManage) return;
      if (!append) auditAbortRef.current?.abort();
      const controller = new AbortController();
      if (!append) auditAbortRef.current = controller;
      const reqId = ++auditSeqRef.current;

      if (append) setAuditLoadingMore(true);
      else setAuditLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetchTeamAuditLogs(activeTeam.teamId, {
          entityType: auditEntityFilter || undefined,
          search: debouncedAuditSearch || undefined,
          limit: 100,
          offset,
          signal: controller.signal,
        });
        if (controller.signal.aborted || reqId !== auditSeqRef.current) return;
        setAuditLogs((prev) => (append ? [...prev, ...res.logs] : res.logs));
        setAuditTotal(res.total);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        if (reqId !== auditSeqRef.current) return;
        setErrorMsg(err instanceof Error ? err.message : "Failed to load audit log");
      } finally {
        if (reqId === auditSeqRef.current) {
          setAuditLoading(false);
          setAuditLoadingMore(false);
        }
      }
    },
    [authEnabled, activeTeam?.teamId, canManage, auditEntityFilter, debouncedAuditSearch],
  );

  useEffect(() => {
    void loadData();
    return () => dataAbortRef.current?.abort();
  }, [loadData]);

  useEffect(() => {
    if (tab === "audit" && canManage) {
      void loadAuditLogs(0, false);
    }
    return () => auditAbortRef.current?.abort();
  }, [tab, canManage, loadAuditLogs]);

  useEffect(() => {
    if (tab === "applications" && canManage) {
      void loadApplications();
    }
    return () => appsAbortRef.current?.abort();
  }, [tab, canManage, loadApplications]);

  const captainCount = useMemo(
    () => members.filter((m) => m.role === "captain").length,
    [members],
  );

  const visibleMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        m.display_name.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q) ||
        (m.codm_player_uid ? m.codm_player_uid.includes(q) : false),
    );
  }, [members, memberSearch]);

  const handleApproveApplication = async (app: TeamApplicationRecord) => {
    if (!activeTeam) return;
    const role = approveRoleDrafts[app.id] ?? app.requestedRole;
    if (role === "captain") {
      const ok = await confirm({
        title: "Approve as Captain",
        message: `Grant full Captain admin permissions to ${app.ign}? Captains can manage members, invites, and team settings.`,
        confirmLabel: "Approve as Captain",
        tone: "danger",
      });
      if (!ok) return;
    }
    setReviewBusyId(app.id);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await reviewTeamApplication(activeTeam.teamId, app.id, {
        decision: "approve",
        grantedRole: role,
      });
      setStatusMsg(`Approved ${app.ign} as ${role}.`);
      await Promise.all([loadApplications(), loadData()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to approve application");
    } finally {
      setReviewBusyId(null);
    }
  };

  const handleRejectApplication = async (app: TeamApplicationRecord) => {
    if (!activeTeam) return;
    setReviewBusyId(app.id);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await reviewTeamApplication(activeTeam.teamId, app.id, {
        decision: "reject",
        decisionNote: rejectNoteDraft.trim() || null,
      });
      setStatusMsg(`Rejected application from ${app.ign}.`);
      setRejectingAppId(null);
      setRejectNoteDraft("");
      await loadApplications();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to reject application");
    } finally {
      setReviewBusyId(null);
    }
  };

  const sortedPlayersForIgn = useMemo(() => {
    const q = ignSearch.trim().toLowerCase();
    const list = q
      ? players.filter(
          (p) =>
            p.ign.toLowerCase().includes(q) ||
            p.allIgns.some((a) => a.toLowerCase().includes(q)) ||
            p.id.includes(q),
        )
      : players;
    return [...list].sort((a, b) => {
      const multiDiff = (b.allIgns.length > 1 ? 1 : 0) - (a.allIgns.length > 1 ? 1 : 0);
      if (multiDiff !== 0) return multiDiff;
      return b.matchesCount - a.matchesCount;
    });
  }, [players, ignSearch]);

  const multiIgnCount = useMemo(
    () => players.filter((p) => p.allIgns.length > 1).length,
    [players],
  );

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTeam) return;
    setErrorMsg(null);
    let maxUses: number | null = null;
    if (newMaxUses.trim()) {
      const parsed = Number(newMaxUses.trim());
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
        setErrorMsg("Max Uses must be a whole number between 1 and 100 (or leave blank for unlimited).");
        return;
      }
      maxUses = parsed;
    }
    let expiresInDays: number | null = null;
    if (newDays.trim()) {
      const parsed = Number(newDays.trim());
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 365) {
        setErrorMsg("Expires (days) must be a whole number between 1 and 365 (or leave blank for no expiry).");
        return;
      }
      expiresInDays = parsed;
    }
    setCreating(true);
    try {
      const { invite } = await createTeamInvite(activeTeam.teamId, {
        role: isCaptainOrAdmin ? newRole : newRole === "captain" ? "player" : newRole,
        maxUses,
        expiresInDays,
      });
      setInvites((prev) => [invite, ...prev]);
      setStatusMsg(`Invite ${invite.code} created.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create invite code");
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (inv: CloudInviteRecord) => {
    if (!activeTeam || busyInviteId) return;
    const ok = await confirm({
      title: "Revoke invite code",
      message: `Revoke invite code ${inv.code}? Anyone who has not redeemed it yet will be blocked from joining.`,
      confirmLabel: "Revoke",
      tone: "danger",
    });
    if (!ok) return;
    setBusyInviteId(inv.id);
    setErrorMsg(null);
    try {
      await revokeTeamInvite(activeTeam.teamId, inv.id);
      setInvites((prev) => prev.map((i) => (i.id === inv.id ? { ...i, revoked: true } : i)));
      setStatusMsg(`Revoked invite ${inv.code}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to revoke invite");
    } finally {
      setBusyInviteId(null);
    }
  };

  const handleRoleChange = async (member: RosterMemberRow, nextRole: "captain" | "coach" | "player") => {
    if (!activeTeam || busyMemberId || nextRole === member.role) return;
    if (member.role === "captain" && nextRole !== "captain" && captainCount <= 1) {
      setErrorMsg("Cannot demote the last remaining captain. Promote another member first.");
      return;
    }
    if (nextRole === "captain" || member.role === "captain") {
      const ok = await confirm({
        title: nextRole === "captain" ? "Promote to Captain" : "Demote Captain",
        message:
          nextRole === "captain"
            ? `Promote ${member.display_name} to Captain? They will have full control over members, roles, invites, and workspace settings.`
            : `Demote ${member.display_name} from Captain to ${nextRole}?`,
        confirmLabel: nextRole === "captain" ? "Promote" : "Demote",
        tone: "danger",
      });
      if (!ok) return;
    }
    setBusyMemberId(member.user_id);
    setErrorMsg(null);
    try {
      await updateTeamMemberRole(activeTeam.teamId, member.user_id, nextRole);
      setMembers((prev) => prev.map((m) => (m.user_id === member.user_id ? { ...m, role: nextRole } : m)));
      setStatusMsg(`Updated ${member.display_name}'s role to ${nextRole}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to update role");
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleRemoveMember = async (member: RosterMemberRow) => {
    if (!activeTeam || busyMemberId) return;
    if (member.role === "captain" && captainCount <= 1) {
      setErrorMsg("Cannot remove the last remaining captain. Promote another member first.");
      return;
    }
    const captainWarning =
      member.role === "captain"
        ? " This member is currently a Captain."
        : "";
    const ok = await confirm({
      title: "Remove member",
      message: `Remove ${member.display_name} from ${activeTeam.name}?${captainWarning} Note: active invite codes can still allow rejoining until revoked.`,
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!ok) return;
    setBusyMemberId(member.user_id);
    setErrorMsg(null);
    try {
      await removeTeamMember(activeTeam.teamId, member.user_id);
      setMembers((prev) => prev.filter((m) => m.user_id !== member.user_id));
      setStatusMsg(`${member.display_name} removed from team.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to remove member");
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleSaveOwnUid = async () => {
    if (!selectedOwnUid && profile?.codmPlayerUid) {
      const ok = await confirm({
        title: "Unlink CODM UID",
        message: "Unlink your account from your CODM UID? My Stats will stop opening directly to your profile.",
        confirmLabel: "Unlink",
        tone: "danger",
      });
      if (!ok) return;
    }
    setLinkingUid(true);
    setErrorMsg(null);
    try {
      await linkOwnCodmUid(selectedOwnUid || null);
      await refreshAuth();
      setStatusMsg(selectedOwnUid ? `Linked account to UID ${selectedOwnUid}.` : "Unlinked CODM UID.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to link CODM UID");
    } finally {
      setLinkingUid(false);
    }
  };

  const handleCopy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode(null), 1500);
    } catch {
      setErrorMsg("Clipboard copy unavailable in this browser context. Select and copy the code manually.");
    }
  };

  const handleJoinAnother = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinFeedback(null);
    setJoining(true);
    try {
      const res = await redeemInviteCode(joinCode);
      if (res.error) {
        setJoinFeedback({ kind: "err", text: res.error });
      } else {
        setJoinFeedback({ kind: "ok", text: `Joined ${res.teamName ?? "team"}.` });
        setJoinCode("");
      }
    } finally {
      setJoining(false);
    }
  };

  if (!authEnabled || !activeTeam) {
    return (
      <div className="rounded-lg border border-white/[0.08] bg-[#101214] p-6 text-xs text-[#a0a6b2]">
        Team accounts and invite codes are active when connected to Supabase cloud mode.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-3">
            <TeamLogoBadge
              name={activeTeam.name}
              logoUrl={activeTeam.logoUrl}
              size="lg"
            />
            <div className="min-w-0">
              <h1 className="text-lg font-semibold tracking-tight text-[#f4f5f7] flex items-center gap-2 flex-wrap">
                <span className="break-words">{activeTeam.name}</span>
                {isCaptainOrAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setTeamNameDraft(activeTeam.name);
                      setEditTeamError(null);
                      setEditTeamOpen(true);
                    }}
                    aria-label="Edit team name"
                    title="Edit team name"
                    className="inline-flex items-center justify-center gap-1 min-h-[38px] h-[38px] sm:h-7 sm:min-h-0 px-3 sm:px-2.5 rounded border border-white/10 bg-[#101214] text-sm sm:text-[11px] font-medium text-[#a0a6b2] hover:text-prism-soft"
                  >
                    <Pencil className="w-3 h-3" />
                    Edit
                  </button>
                )}
              </h1>
              <p className="text-xs text-[#a0a6b2] mt-1">
                Role: <span className="text-prism-soft font-medium capitalize">{activeTeam.role}</span> · Manage members, canonical player IGNs, and immutable audit trail
              </p>
            </div>
          </div>
        </div>

        {canManage && (
          <div className="space-y-2.5">
            <TeamLogoManager
              teamId={activeTeam.teamId}
              teamName={activeTeam.name}
              logoUrl={activeTeam.logoUrl}
              onChanged={async (nextLogoUrl) => {
                await refreshAuth();
                setStatusMsg(nextLogoUrl ? "Team logo updated." : "Team logo removed.");
                if (tab === "audit") {
                  void loadAuditLogs(0, false);
                }
              }}
            />
            <DiscordWebhookManager
              teamId={activeTeam.teamId}
              onStatusMessage={(msg) => setStatusMsg(msg)}
              onAuditChanged={() => {
                if (tab === "audit") {
                  void loadAuditLogs(0, false);
                }
              }}
            />
          </div>
        )}
      </div>

      <ScrollPillStrip
        role="tablist"
        aria-label="Team admin sections"
        fadeColor="#0c0e11"
        className="rounded-md border border-white/10 bg-[#0c0e11] p-1 sm:p-0.5"
        listClassName="sm:flex-wrap gap-1 sm:gap-0.5"
      >
        {[
          { id: "roster" as TeamTab, label: "Roster & Invites", Icon: Users, badge: 0 },
          ...(canManage
            ? [
                {
                  id: "applications" as TeamTab,
                  label: "Applications",
                  Icon: Inbox,
                  badge: pendingAppCount,
                },
              ]
            : []),
          {
            id: "igns" as TeamTab,
            label: multiIgnCount > 0 ? `Player IGNs (${multiIgnCount} changed)` : "Player IGNs",
            Icon: Tag,
            badge: 0,
          },
          ...(canManage ? [{ id: "audit" as TeamTab, label: "Audit Log", Icon: History, badge: 0 }] : []),
        ].map(({ id, label, Icon, badge }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(id)}
              className={`min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-3 rounded text-sm sm:text-xs font-medium whitespace-nowrap transition-colors ${
                active
                  ? "prism-active-surface text-[#f4f5f7]"
                  : "text-[#a0a6b2] hover:text-[#f4f5f7]"
              }`}
            >
              <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? "text-prism" : "text-[#949ca8]"}`} />
              <span>{label}</span>
              {badge > 0 && (
                <span className="ml-0.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-prism text-prism-ink font-mono text-[10px] font-bold tabular-nums">
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </ScrollPillStrip>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200 flex items-center justify-between gap-2"
        >
          <span className="break-words">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="inline-flex items-center justify-center shrink-0 min-h-[38px] h-[38px] sm:h-7 sm:min-h-0 px-2.5 sm:px-2 text-rose-200/80 hover:text-white text-sm sm:text-[11px]"
          >
            Dismiss
          </button>
        </div>
      )}
      {statusMsg && (
        <div
          role="status"
          className="rounded-md border border-prism/30 bg-prism/10 px-3 py-2 text-xs text-prism-hi flex items-center justify-between gap-2"
        >
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="inline-flex items-center justify-center shrink-0 min-h-[38px] h-[38px] sm:h-7 sm:min-h-0 px-2.5 sm:px-2 text-prism-soft/80 hover:text-prism-hi text-sm sm:text-[11px]"
          >
            Dismiss
          </button>
        </div>
      )}

      {tab === "roster" && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 rounded-lg border border-white/[0.08] bg-[#101214] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-medium text-[#f4f5f7]">
                  Team Members ({members.length})
                </h2>
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  {loading && <Loader2 className="w-3.5 h-3.5 text-prism animate-spin shrink-0" />}
                  {members.length > 6 && (
                    <div className="relative w-full sm:w-44">
                      <Search className="w-3.5 h-3.5 text-[#949ca8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        aria-label="Filter team members"
                        value={memberSearch}
                        onChange={(e) => setMemberSearch(e.target.value)}
                        placeholder="Filter members"
                        className="w-full min-h-[38px] h-[38px] sm:h-8 sm:min-h-0 rounded border border-white/10 bg-[#08090a] pl-8 pr-2.5 text-sm sm:text-xs text-[#f4f5f7] placeholder:text-[#6c7382]"
                      />
                    </div>
                  )}
                </div>
              </div>
              {visibleMembers.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#949ca8]">
                  {loading
                    ? "Loading team members..."
                    : memberSearch.trim()
                      ? `No members match “${memberSearch.trim()}”.`
                      : "No team members loaded yet."}
                </div>
              ) : (
                <div className="divide-y divide-white/[0.06]">
                  {visibleMembers.map((m) => {
                    const isSelf = m.user_id === profile?.id;
                    const rowBusy = busyMemberId === m.user_id;
                    const joinedLabel = m.joined_at
                      ? new Date(m.joined_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
                      : null;
                    return (
                      <div key={m.user_id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-[#f4f5f7] flex items-center gap-1.5 flex-wrap">
                            <span className="truncate">{m.display_name}</span>
                            {isSelf && (
                              <span className="px-1.5 py-0.5 rounded bg-prism/15 border border-prism/30 text-[10px] font-mono text-prism-soft">
                                You
                              </span>
                            )}
                            {m.codm_player_uid && (
                              <span className="font-mono text-[10px] text-[#949ca8] px-1.5 py-0.5 rounded bg-[#08090a] border border-white/[0.06]">
                                UID …{m.codm_player_uid.slice(-6)}
                              </span>
                            )}
                          </div>
                          {joinedLabel && (
                            <div className="text-[11px] text-[#949ca8] mt-0.5">
                              Joined {joinedLabel}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isCaptainOrAdmin && !isSelf ? (
                            <>
                              <PrismSelect
                                aria-label={`Role for ${m.display_name}`}
                                disabled={rowBusy}
                                value={m.role}
                                onChange={(e) =>
                                  void handleRoleChange(m, e.target.value as "captain" | "coach" | "player")
                                }
                                className="min-h-[38px] h-[38px] sm:h-8 sm:min-h-0 rounded border border-white/10 bg-[#08090a] px-2.5 sm:px-2 text-sm sm:text-xs text-[#f4f5f7] disabled:opacity-50"
                              >
                                <option value="player">Player</option>
                                <option value="coach">Coach</option>
                                <option value="captain">Captain</option>
                              </PrismSelect>
                              <button
                                type="button"
                                disabled={rowBusy}
                                onClick={() => void handleRemoveMember(m)}
                                aria-label={`Remove ${m.display_name}`}
                                title={`Remove ${m.display_name}`}
                                className="min-w-[44px] min-h-[38px] h-[38px] w-11 sm:h-8 sm:w-8 sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center rounded border border-white/10 text-[#949ca8] hover:text-rose-300 hover:border-rose-500/40 transition-colors disabled:opacity-50"
                              >
                                <UserMinus className="w-3.5 h-3.5" />
                              </button>
                            </>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded border border-white/10 bg-[#08090a] px-2 py-1 text-[11px] text-[#a0a6b2] capitalize">
                              {m.role === "captain" && <Shield className="w-3 h-3 text-prism" />}
                              {m.role}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="lg:col-span-5 space-y-4">
              <div className="rounded-lg border border-white/[0.08] bg-[#101214] p-4 space-y-3">
                <h2 className="text-sm font-medium text-[#f4f5f7] flex items-center gap-1.5">
                  <Link2 className="w-4 h-4 text-prism" />
                  Link My CODM Player UID
                </h2>
                <p className="text-xs text-[#a0a6b2]">
                  Links your account to your permanent in-game UID so My Stats opens straight to you and you can update your own current IGN.
                </p>
                <div className="flex gap-2">
                  <PrismSelect
                    aria-label="My CODM player UID"
                    value={selectedOwnUid}
                    onChange={(e) => setSelectedOwnUid(e.target.value)}
                    className="flex-1 min-w-0 min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded-md border border-white/10 bg-[#08090a] px-2.5 text-sm sm:text-xs text-[#f4f5f7]"
                  >
                    <option value="">Not linked</option>
                    {players.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.ign} (UID …{p.id.slice(-6)} · {p.matchesCount}m)
                      </option>
                    ))}
                  </PrismSelect>
                  <button
                    type="button"
                    disabled={linkingUid}
                    onClick={() => void handleSaveOwnUid()}
                    className="min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-4 sm:px-3.5 rounded-md bg-[#f4f5f7] hover:bg-white text-[#08090a] text-sm sm:text-xs font-semibold shrink-0 disabled:opacity-50"
                  >
                    {linkingUid ? "Saving..." : "Save"}
                  </button>
                </div>
              </div>

              <div className="rounded-lg border border-white/[0.08] bg-[#101214] p-4 space-y-3">
                <h2 className="text-sm font-medium text-[#f4f5f7] flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-prism" />
                  Join Another Team
                </h2>
                <form onSubmit={(e) => void handleJoinAnother(e)} className="flex gap-2">
                  <input
                    type="text"
                    aria-label="Invite code to join another team"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="CLAN-XXXX-XXXX-XXXX"
                    className="flex-1 min-w-0 min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded-md border border-white/10 bg-[#08090a] px-2.5 text-sm sm:text-xs font-mono text-[#f4f5f7] placeholder:text-[#6c7382] focus:outline-none focus:border-prism/60"
                  />
                  <button
                    type="submit"
                    disabled={joining || !joinCode.trim()}
                    className="min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-4 sm:px-3.5 rounded-md border border-white/10 bg-[#171a1f] hover:bg-[#252b38] text-[#f4f5f7] text-sm sm:text-xs font-medium shrink-0 disabled:opacity-50"
                  >
                    {joining ? "Joining..." : "Join"}
                  </button>
                </form>
                {joinFeedback && (
                  <div
                    role={joinFeedback.kind === "err" ? "alert" : "status"}
                    className={`text-xs ${joinFeedback.kind === "ok" ? "text-prism-soft" : "text-rose-300"}`}
                  >
                    {joinFeedback.text}
                  </div>
                )}
                <div className="pt-2 border-t border-white/[0.06] space-y-3">
                  <button
                    type="button"
                    aria-expanded={browseTeamsOpen}
                    onClick={() => setBrowseTeamsOpen((v) => !v)}
                    className="w-full min-h-[38px] h-[38px] sm:h-8 sm:min-h-0 flex items-center justify-between text-sm sm:text-xs text-prism hover:text-prism-soft transition-colors"
                  >
                    <span>Browse &amp; apply to another team</span>
                    {browseTeamsOpen ? (
                      <ChevronUp className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                    ) : (
                      <ChevronDown className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                    )}
                  </button>
                  {browseTeamsOpen && <TeamDirectoryPanel compact />}
                </div>
              </div>
            </div>
          </div>

          {canManage && (
            <div className="rounded-lg border border-white/[0.08] bg-[#101214] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-medium text-[#f4f5f7]">Team Invite Codes</h2>
                  <p className="text-xs text-[#a0a6b2]">
                    Share an invite code with teammates or coaches to grant scoped access to this team only.
                  </p>
                </div>
              </div>

              <form onSubmit={(e) => void handleCreateInvite(e)} className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-end gap-2.5">
                <div className="col-span-2 sm:col-auto space-y-1">
                  <label htmlFor="prism-invite-role" className="text-[11px] text-[#a0a6b2] block">
                    Role
                  </label>
                  <PrismSelect
                    id="prism-invite-role"
                    aria-label="Invite role"
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as "player" | "coach" | "captain")}
                    className="w-full sm:w-auto min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded-md border border-white/10 bg-[#08090a] px-2.5 text-sm sm:text-xs text-[#f4f5f7]"
                  >
                    <option value="player">Player</option>
                    <option value="coach">Coach</option>
                    {isCaptainOrAdmin && <option value="captain">Captain</option>}
                  </PrismSelect>
                </div>
                <div className="space-y-1">
                  <label htmlFor="prism-invite-max-uses" className="text-[11px] text-[#a0a6b2] block">
                    Max Uses <span className="text-[#949ca8] hidden sm:inline">(blank = unlimited)</span>
                  </label>
                  <input
                    id="prism-invite-max-uses"
                    type="number"
                    min={1}
                    max={100}
                    step={1}
                    placeholder="∞"
                    value={newMaxUses}
                    onChange={(e) => setNewMaxUses(e.target.value)}
                    className="w-full sm:w-24 min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded-md border border-white/10 bg-[#08090a] px-2.5 text-sm sm:text-xs font-mono text-[#f4f5f7]"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="prism-invite-days" className="text-[11px] text-[#a0a6b2] block">
                    Expires (days) <span className="text-[#949ca8] hidden sm:inline">(blank = never)</span>
                  </label>
                  <input
                    id="prism-invite-days"
                    type="number"
                    min={1}
                    max={365}
                    step={1}
                    placeholder="Never"
                    value={newDays}
                    onChange={(e) => setNewDays(e.target.value)}
                    className="w-full sm:w-24 min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded-md border border-white/10 bg-[#08090a] px-2.5 text-sm sm:text-xs font-mono text-[#f4f5f7]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={creating}
                  className="col-span-2 sm:col-auto min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-3.5 rounded-md bg-[#f4f5f7] hover:bg-white text-[#08090a] text-sm sm:text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  Generate Code
                </button>
              </form>

              <div className="sm:hidden divide-y divide-white/[0.06]">
                {invites.length === 0 ? (
                  <div className="py-4 text-xs text-[#949ca8]">No invite codes yet.</div>
                ) : (
                  invites.map((inv) => {
                    const expired = Boolean(inv.expires_at && new Date(inv.expires_at) <= new Date());
                    const exhausted = inv.max_uses !== null && inv.uses_count >= inv.max_uses;
                    const active = !inv.revoked && !expired && !exhausted;
                    const invBusy = busyInviteId === inv.id;
                    const canRevoke = !inv.revoked && (isCaptainOrAdmin || inv.role !== "captain");
                    return (
                      <div key={inv.id} className="py-3 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[#f4f5f7] font-medium truncate">{inv.code}</span>
                          <span
                            className={`inline-flex rounded px-1.5 py-0.5 text-[11px] font-medium border shrink-0 ${
                              active
                                ? "bg-prism/10 border-prism/30 text-prism-soft"
                                : "bg-white/5 border-white/10 text-[#949ca8]"
                            }`}
                          >
                            {inv.revoked ? "Revoked" : expired ? "Expired" : exhausted ? "Full" : "Active"}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#a0a6b2] capitalize">
                          {inv.role} · <span className="font-mono tabular-nums">{inv.uses_count}{inv.max_uses !== null ? `/${inv.max_uses}` : ""} uses</span>
                        </div>
                        <div className={canRevoke ? "grid grid-cols-2 gap-2" : "flex"}>
                          <button
                            type="button"
                            onClick={() => void handleCopy(inv.code)}
                            className="inline-flex items-center justify-center gap-1.5 min-h-[38px] h-[38px] w-full rounded border border-white/10 bg-[#171a1f] px-3 text-sm text-[#f4f5f7]"
                          >
                            {copiedCode === inv.code ? <Check className="w-3.5 h-3.5 text-prism" /> : <Copy className="w-3.5 h-3.5" />}
                            {copiedCode === inv.code ? "Copied" : "Copy"}
                          </button>
                          {canRevoke && (
                            <button
                              type="button"
                              disabled={invBusy}
                              aria-label={`Revoke invite ${inv.code}`}
                              onClick={() => void handleRevoke(inv)}
                              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] h-[38px] w-full rounded border border-rose-500/30 bg-rose-500/10 px-3 text-sm text-rose-200 disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Revoke
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-[11px] text-[#a0a6b2] border-b border-white/[0.08]">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Code</th>
                      <th className="py-2 pr-3 font-medium">Role</th>
                      <th className="py-2 pr-3 font-medium">Uses</th>
                      <th className="py-2 pr-3 font-medium">Status</th>
                      <th className="py-2 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {invites.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-4 text-[#949ca8]">
                          No invite codes yet.
                        </td>
                      </tr>
                    ) : (
                      invites.map((inv) => {
                        const expired = Boolean(inv.expires_at && new Date(inv.expires_at) <= new Date());
                        const exhausted = inv.max_uses !== null && inv.uses_count >= inv.max_uses;
                        const active = !inv.revoked && !expired && !exhausted;
                        const invBusy = busyInviteId === inv.id;
                        return (
                          <tr key={inv.id}>
                            <td className="py-2 pr-3 font-mono text-[#f4f5f7]">{inv.code}</td>
                            <td className="py-2 pr-3 capitalize text-[#a0a6b2]">{inv.role}</td>
                            <td className="py-2 pr-3 font-mono tabular-nums text-[#a0a6b2]">
                              {inv.uses_count}
                              {inv.max_uses !== null ? `/${inv.max_uses}` : ""}
                            </td>
                            <td className="py-2 pr-3">
                              <span
                                className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-medium border ${
                                  active
                                    ? "bg-prism/10 border-prism/30 text-prism-soft"
                                    : "bg-white/5 border-white/10 text-[#949ca8]"
                                }`}
                              >
                                {inv.revoked ? "Revoked" : expired ? "Expired" : exhausted ? "Full" : "Active"}
                              </span>
                            </td>
                            <td className="py-2 text-right space-x-1.5 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => void handleCopy(inv.code)}
                                className="inline-flex items-center gap-1 rounded border border-white/10 bg-[#171a1f] px-2.5 py-1.5 text-[11px] text-[#f4f5f7] hover:bg-[#252b38]"
                              >
                                {copiedCode === inv.code ? <Check className="w-3 h-3 text-prism" /> : <Copy className="w-3 h-3" />}
                                {copiedCode === inv.code ? "Copied" : "Copy"}
                              </button>
                              {!inv.revoked && (isCaptainOrAdmin || inv.role !== "captain") && (
                                <button
                                  type="button"
                                  disabled={invBusy}
                                  aria-label={`Revoke invite ${inv.code}`}
                                  title={`Revoke invite ${inv.code}`}
                                  onClick={() => void handleRevoke(inv)}
                                  className="inline-flex items-center rounded border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {tab === "applications" && canManage && (
        <div className="rounded-lg border border-white/[0.08] bg-[#101214] overflow-hidden">
          <div className="border-b border-white/[0.08] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-medium text-[#f4f5f7] flex items-center gap-2">
                <span>Join Applications</span>
                {pendingAppCount > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-prism text-prism-ink font-mono text-[10px] font-bold tabular-nums">
                    {pendingAppCount} pending
                  </span>
                )}
              </h2>
              <p className="text-xs text-[#a0a6b2]">
                Approve applicants directly into your roster or reject with an optional note.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:flex w-full sm:w-auto items-center gap-1 rounded-md border border-white/10 bg-[#08090a] p-0.5">
              {(["pending", "all"] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setAppStatusFilter(status)}
                  className={`min-h-[38px] h-[38px] sm:h-7 sm:min-h-0 px-3 rounded capitalize text-sm sm:text-[11px] transition-colors ${
                    appStatusFilter === status
                      ? "bg-[#171a1f] text-bone font-medium"
                      : "text-ink-3 hover:text-bone"
                  }`}
                >
                  {status === "pending" ? "Pending" : "All"}
                </button>
              ))}
            </div>
          </div>

          {appsLoading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-ink-3">
              <Loader2 className="w-4 h-4 text-prism animate-spin" />
              Loading applications…
            </div>
          ) : applications.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-[#949ca8]">
              {appStatusFilter === "pending"
                ? "No pending applications right now."
                : "No applications submitted yet."}
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {applications.map((app) => {
                const isPending = app.status === "pending";
                const isBusy = reviewBusyId === app.id;
                const isRejecting = rejectingAppId === app.id;
                const roleValue = approveRoleDrafts[app.id] ?? app.requestedRole;
                return (
                  <div key={app.id} className="px-4 py-3.5 space-y-2.5 text-xs">
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-bone">{app.ign}</span>
                          {app.applicantName && app.applicantName !== app.ign && (
                            <span className="text-[11px] text-ink-3">({app.applicantName})</span>
                          )}
                          <span className="px-1.5 py-0.5 rounded border border-white/10 bg-[#08090a] font-mono text-[10px] text-ink-2 capitalize">
                            Requested: {app.requestedRole}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded border font-mono text-[10px] uppercase ${
                              app.status === "approved"
                                ? "border-prism/35 bg-prism/10 text-prism-hi"
                                : app.status === "rejected" || app.status === "cancelled"
                                  ? "border-rose-500/35 bg-rose-500/10 text-rose-200"
                                  : "border-amber-500/35 bg-amber-500/10 text-amber-200"
                            }`}
                          >
                            {app.status}
                          </span>
                        </div>
                        {app.applicantEmail && (
                          <div className="text-[11px] font-mono text-ink-3">{app.applicantEmail}</div>
                        )}
                        {app.note && (
                          <div className="text-xs text-ink-2 bg-[#08090a] border border-white/[0.06] rounded px-2.5 py-1.5 max-w-xl break-words">
                            “{app.note}”
                          </div>
                        )}
                        <div className="text-[11px] text-ink-3">
                          Applied {new Date(app.createdAt).toLocaleString()}
                          {app.reviewedByName && app.reviewedAt && (
                            <span>
                              {" "}· Reviewed by {app.reviewedByName}
                              {app.grantedRole ? ` as ${app.grantedRole}` : ""}
                            </span>
                          )}
                        </div>
                        {app.decisionNote && (
                          <div className="text-[11px] text-ink-2">
                            Decision note: “{app.decisionNote}”
                          </div>
                        )}
                      </div>

                      {isPending && !isRejecting && (
                        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0 w-full sm:w-auto">
                          <PrismSelect
                            aria-label={`Approve role for ${app.ign}`}
                            value={roleValue}
                            disabled={isBusy}
                            onChange={(e) =>
                              setApproveRoleDrafts((prev) => ({
                                ...prev,
                                [app.id]: e.target.value as "player" | "coach" | "captain",
                              }))
                            }
                            className="col-span-2 sm:col-auto w-full sm:w-auto min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded-md border border-white/10 bg-[#08090a] px-2.5 sm:px-2 text-sm sm:text-xs text-bone"
                          >
                            <option value="player">Player</option>
                            <option value="coach">Coach</option>
                            {isCaptainOrAdmin && <option value="captain">Captain</option>}
                          </PrismSelect>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleApproveApplication(app)}
                            className="min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-3 rounded-md bg-prism text-prism-ink font-semibold text-sm sm:text-xs inline-flex items-center justify-center gap-1 hover:bg-prism-soft disabled:opacity-50"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            )}
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setRejectingAppId(app.id);
                              setRejectNoteDraft("");
                            }}
                            className="min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-3 rounded-md border border-rose-500/35 bg-rose-500/10 text-rose-200 font-medium text-sm sm:text-xs inline-flex items-center justify-center gap-1 hover:bg-rose-500/20 disabled:opacity-50"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        </div>
                      )}
                    </div>

                    {isPending && isRejecting && (
                      <div className="rounded-md border border-rose-500/25 bg-[#08090a] p-3 flex flex-col sm:flex-row sm:items-center gap-2">
                        <input
                          type="text"
                          aria-label="Optional rejection reason"
                          maxLength={300}
                          value={rejectNoteDraft}
                          onChange={(e) => setRejectNoteDraft(e.target.value)}
                          placeholder="Optional reason note shown to applicant…"
                          className="flex-1 min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded border border-white/10 bg-surface px-2.5 text-sm sm:text-xs text-bone placeholder:text-slate-500 focus:outline-none focus:border-rose-400/50"
                        />
                        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleRejectApplication(app)}
                            className="inline-flex items-center justify-center min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-3 rounded bg-rose-500/90 hover:bg-rose-500 text-white text-sm sm:text-xs font-semibold disabled:opacity-50"
                          >
                            {isBusy ? "Rejecting…" : "Confirm reject"}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setRejectingAppId(null);
                              setRejectNoteDraft("");
                            }}
                            className="inline-flex items-center justify-center min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-3 sm:px-2.5 rounded border border-white/10 text-sm sm:text-xs text-ink-2 hover:text-bone disabled:opacity-50"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === "igns" && (
        <div className="rounded-lg border border-white/[0.08] bg-[#101214] overflow-hidden">
          <div className="border-b border-white/[0.08] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-medium text-[#f4f5f7]">
                Player UIDs &amp; Current IGNs ({players.length})
              </h2>
              <p className="text-xs text-[#a0a6b2]">
                Every player has a permanent 64-bit CODM UID. Players with multiple names appear first so you can pick their current IGN.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-[#949ca8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search player IGN or UID"
                value={ignSearch}
                onChange={(e) => setIgnSearch(e.target.value)}
                placeholder="Search IGN or UID"
                className="w-full min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded-md border border-white/10 bg-[#08090a] pl-8 pr-2.5 text-sm sm:text-xs text-[#f4f5f7] placeholder:text-[#6c7382] focus:outline-none focus:border-prism/60"
              />
            </div>
          </div>

          <div className="sm:hidden divide-y divide-white/[0.06]">
            {sortedPlayersForIgn.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-[#949ca8]">
                {ignSearch.trim()
                  ? `No players match “${ignSearch.trim()}”.`
                  : "No players parsed yet. Import scrim replays to populate UIDs."}
              </div>
            ) : (
              sortedPlayersForIgn.map((p) => {
                const canEdit =
                  canManage || Boolean(profile?.codmPlayerUid && profile.codmPlayerUid === p.id);
                const hasMultiple = p.allIgns.length > 1;
                return (
                  <div key={p.id} className="px-4 py-3 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-[#f4f5f7]">{p.ign}</span>
                          {p.aliasOverride && (
                            <span className="px-1.5 py-0.5 rounded bg-prism/10 border border-prism/30 text-[11px] font-mono text-prism-soft">
                              Custom
                            </span>
                          )}
                          {hasMultiple && !p.aliasOverride && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-[11px] font-mono text-amber-300">
                              {p.allIgns.length} IGNs
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-[#949ca8] mt-0.5">UID {p.id}</div>
                      </div>
                      <span className="font-mono text-[11px] text-[#a0a6b2] tabular-nums shrink-0">
                        {p.matchesCount}m
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[11px] text-[#a0a6b2] truncate">{p.allIgns.join(" · ")}</div>
                      {canEdit ? (
                        <button
                          type="button"
                          onClick={() => setAliasTarget(p)}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[38px] h-[38px] px-3.5 rounded border border-white/10 bg-[#171a1f] text-sm text-[#f4f5f7] shrink-0"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          Edit
                        </button>
                      ) : (
                        <span className="text-[11px] text-[#949ca8] shrink-0">Staff only</span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.08] bg-[#0c0e11] text-[#a0a6b2]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Current IGN</th>
                  <th className="px-3 py-2.5 font-medium">Permanent UID</th>
                  <th className="px-3 py-2.5 font-medium">Seen IGN History</th>
                  <th className="px-3 py-2.5 text-right font-medium">Matches</th>
                  <th className="px-4 py-2.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {sortedPlayersForIgn.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-[#949ca8]">
                      {ignSearch.trim()
                        ? `No players match “${ignSearch.trim()}”.`
                        : "No players parsed yet. Import scrim replays to populate UIDs."}
                    </td>
                  </tr>
                ) : (
                  sortedPlayersForIgn.map((p) => {
                    const canEdit =
                      canManage || Boolean(profile?.codmPlayerUid && profile.codmPlayerUid === p.id);
                    const hasMultiple = p.allIgns.length > 1;
                    return (
                      <tr key={p.id} className="hover:bg-white/[0.02]">
                        <td className="px-4 py-2.5 font-medium text-[#f4f5f7]">
                          <div className="flex items-center gap-2">
                            <span>{p.ign}</span>
                            {p.aliasOverride && (
                              <span className="px-1.5 py-0.5 rounded bg-prism/10 border border-prism/30 text-[10px] font-mono text-prism-soft">
                                Custom
                              </span>
                            )}
                            {hasMultiple && !p.aliasOverride && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-[10px] font-mono text-amber-300">
                                {p.allIgns.length} IGNs
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-[#949ca8]">{p.id}</td>
                        <td className="px-3 py-2.5 text-[#a0a6b2]">
                          {p.allIgns.join(" · ")}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#a0a6b2]">
                          {p.matchesCount}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {canEdit ? (
                            <button
                              type="button"
                              onClick={() => setAliasTarget(p)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-white/10 bg-[#171a1f] hover:bg-[#252b38] text-[11px] text-[#f4f5f7] transition-colors"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit IGN
                            </button>
                          ) : (
                            <span className="text-[11px] text-[#949ca8]">Staff only</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "audit" && canManage && (
        <div className="rounded-lg border border-white/[0.08] bg-[#101214] overflow-hidden">
          <div className="border-b border-white/[0.08] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-medium text-[#f4f5f7] flex items-center gap-2">
                <History className="w-4 h-4 text-prism" />
                Immutable Team Audit Trail ({auditTotal})
              </h2>
              <p className="text-xs text-[#a0a6b2]">
                Append-only log of imports, POV merges, duplicates, rejected files, flag overrides, deletions, edits, IGN changes, invites, and roster changes.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2 w-full sm:w-auto">
              <PrismSelect
                aria-label="Filter audit category"
                value={auditEntityFilter}
                onChange={(e) => setAuditEntityFilter(e.target.value)}
                className="w-full sm:w-auto min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded-md border border-white/10 bg-[#08090a] px-2.5 text-sm sm:text-xs text-[#f4f5f7]"
              >
                <option value="">All Actions</option>
                {Object.entries(ACTION_GROUP_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </PrismSelect>
              <div className="relative col-span-2 sm:col-auto sm:w-48 order-first sm:order-none">
                <Search className="w-3.5 h-3.5 text-[#949ca8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  aria-label="Search audit log"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Search user or event"
                  className="w-full min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded-md border border-white/10 bg-[#08090a] pl-8 pr-2.5 text-sm sm:text-xs text-[#f4f5f7] placeholder:text-[#6c7382]"
                />
              </div>
              <button
                type="button"
                disabled={auditLoading}
                onClick={() => void loadAuditLogs(0, false)}
                className="inline-flex items-center justify-center min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-3 rounded-md border border-white/10 bg-[#171a1f] hover:bg-[#252b38] text-sm sm:text-xs text-[#f4f5f7] disabled:opacity-50"
              >
                Refresh
              </button>
            </div>
          </div>

          <div className="divide-y divide-white/[0.06]">
            {auditLoading && auditLogs.length === 0 ? (
              <div className="p-6 flex items-center justify-center gap-2 text-xs text-[#a0a6b2]">
                <Loader2 className="w-4 h-4 animate-spin text-prism" />
                Loading audit history...
              </div>
            ) : auditLogs.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#949ca8]">
                No audit events recorded yet for this filter.
              </div>
            ) : (
              auditLogs.map((log) => {
                const expanded = expandedAuditId === log.id;
                const metaEntries = log.metadata ? formatAuditMetadataEntries(log.metadata) : [];
                return (
                  <div key={log.id} className="px-4 py-3 text-xs hover:bg-white/[0.02]">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`px-1.5 py-0.5 rounded border font-mono text-[10px] ${actionTone(log.action)}`}>
                            {formatAuditActionLabel(log.action)}
                          </span>
                          <span className="font-medium text-[#f4f5f7] break-words min-w-0">{log.summary}</span>
                        </div>
                        <div className="text-[11px] text-[#949ca8]">
                          By <span className="text-[#a0a6b2]">{log.actorName}</span>
                          {log.actorEmail ? ` (${log.actorEmail})` : ""} · role:{" "}
                          <span className="capitalize">{log.actorRole}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono text-[11px] text-[#949ca8] tabular-nums">
                          {new Date(log.createdAt).toLocaleString()}
                        </span>
                        {metaEntries.length > 0 && (
                          <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={() => setExpandedAuditId(expanded ? null : log.id)}
                            className="inline-flex items-center justify-center min-h-[38px] h-[38px] sm:h-7 sm:min-h-0 px-2.5 sm:px-1.5 text-sm sm:text-[11px] text-prism hover:text-prism-soft"
                          >
                            {expanded ? "Hide" : "Details"}
                          </button>
                        )}
                      </div>
                    </div>
                    {expanded && metaEntries.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {metaEntries.map((m) => (
                          <span
                            key={`${m.label}:${m.value}`}
                            className="px-2 py-1 rounded border border-white/[0.08] bg-[#08090a] text-[11px] text-[#a0a6b2]"
                          >
                            <span className="text-[#6c7382]">{m.label}: </span>
                            <span className="text-[#f4f5f7] font-mono break-all">{m.value}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {auditLogs.length < auditTotal && (
            <div className="border-t border-white/[0.06] p-3 text-center">
              <button
                type="button"
                disabled={auditLoadingMore}
                onClick={() => void loadAuditLogs(auditLogs.length, true)}
                className="inline-flex items-center justify-center gap-1.5 w-full sm:w-auto min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-4 rounded border border-white/10 bg-[#08090a] hover:bg-[#171a1f] text-sm sm:text-xs text-slate-200 disabled:opacity-50"
              >
                {auditLoadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Load more ({auditTotal - auditLogs.length} remaining)
              </button>
            </div>
          )}
        </div>
      )}

      {editTeamOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="prism-edit-team-title"
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingTeam) setEditTeamOpen(false);
          }}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!teamNameDraft.trim()) return;
              setSavingTeam(true);
              setEditTeamError(null);
              try {
                await updateTeamWorkspace(activeTeam.teamId, {
                  name: teamNameDraft.trim(),
                });
                await refreshAuth();
                setEditTeamOpen(false);
                setStatusMsg("Updated team name.");
                if (tab === "audit") {
                  void loadAuditLogs(0, false);
                }
              } catch (err) {
                setEditTeamError(err instanceof Error ? err.message : "Failed to update team");
              } finally {
                setSavingTeam(false);
              }
            }}
            className="w-full max-w-sm rounded-t-[14px] md:rounded-xl border-t border-x md:border border-white/10 bg-[#101214] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] md:pb-5 space-y-4 shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="prism-edit-team-title" className="text-sm font-semibold text-[#f4f5f7]">
                Edit team workspace
              </h2>
              <button
                type="button"
                disabled={savingTeam}
                aria-label="Close edit team dialog"
                onClick={() => setEditTeamOpen(false)}
                className="min-w-[44px] min-h-[38px] h-[38px] w-11 sm:h-8 sm:w-8 sm:min-w-0 sm:min-h-0 -mr-2 -my-2 inline-flex items-center justify-center text-[#949ca8] hover:text-[#f4f5f7] disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block space-y-1.5">
              <span className="text-[#a0a6b2]">Team name</span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={teamNameDraft}
                onChange={(e) => setTeamNameDraft(e.target.value)}
                className="w-full min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded border border-white/10 bg-[#08090a] px-3 text-sm sm:text-xs text-[#f4f5f7]"
              />
            </label>
            {editTeamError && (
              <div role="alert" className="rounded border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-rose-200">
                {editTeamError}
              </div>
            )}
            <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2">
              <button
                type="button"
                disabled={savingTeam}
                onClick={() => setEditTeamOpen(false)}
                className="min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-3 rounded border border-white/10 text-sm sm:text-xs text-[#a0a6b2] hover:text-[#f4f5f7] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingTeam || teamNameDraft.trim().length < 2}
                className="min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 px-4 rounded bg-[#f4f5f7] text-[#08090a] text-sm sm:text-xs font-semibold disabled:opacity-50"
              >
                {savingTeam ? "Saving..." : "Save changes"}
              </button>
            </div>
          </form>
        </div>
      )}

      {aliasTarget && (
        <PlayerAliasModal
          open={Boolean(aliasTarget)}
          playerUid={aliasTarget.id}
          currentIgn={aliasTarget.ign}
          latestIgn={aliasTarget.latestIgn}
          allIgns={aliasTarget.allIgns}
          aliasOverride={aliasTarget.aliasOverride}
          onClose={() => setAliasTarget(null)}
          onSaved={(nextIgn) => {
            setStatusMsg(
              nextIgn === null
                ? `Reset IGN override for UID ${aliasTarget.id}.`
                : `Updated IGN for UID ${aliasTarget.id} to "${nextIgn}".`,
            );
            void loadData();
          }}
        />
      )}
    </div>
  );
};
