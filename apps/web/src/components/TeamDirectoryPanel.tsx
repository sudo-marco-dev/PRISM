import React, { useCallback, useEffect, useRef, useState } from "react";
import { TeamLogoBadge } from "./TeamLogoBadge";
import {
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  Search,
  Send,
  Shield,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { ModalDetent } from "./MotionPrimitives";
import { useAuth } from "../context/AuthContext";
import {
  cancelTeamApplication,
  fetchMyTeamApplications,
  fetchTeamDirectory,
  submitTeamApplication,
  type MyTeamApplicationRecord,
  type TeamDirectoryEntry,
} from "../lib/cloudApi";
import { PrismSelect } from "./PrismSelect";

interface TeamDirectoryPanelProps {
  /** Compact mode when embedded inside TeamAdminPage */
  compact?: boolean;
  onApplicationChanged?: () => void;
}

function statusPill(status: string): string {
  if (status === "approved") return "border-prism/35 bg-prism/10 text-prism-hi";
  if (status === "rejected") return "border-rose-500/35 bg-rose-500/10 text-rose-200";
  if (status === "cancelled") return "border-white/10 bg-white/[0.04] text-[#9aa3b2]";
  return "border-amber-500/35 bg-amber-500/10 text-amber-200";
}

export const TeamDirectoryPanel: React.FC<TeamDirectoryPanelProps> = ({
  compact = false,
  onApplicationChanged,
}) => {
  const { profile, refreshAuth } = useAuth();
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [teams, setTeams] = useState<TeamDirectoryEntry[]>([]);
  const [directoryTruncated, setDirectoryTruncated] = useState(false);
  const [myApps, setMyApps] = useState<MyTeamApplicationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const [applyTarget, setApplyTarget] = useState<TeamDirectoryEntry | null>(null);
  const [ignDraft, setIgnDraft] = useState(profile?.displayName ?? "");
  const [ignFromEmailFallback, setIgnFromEmailFallback] = useState(false);
  const [roleDraft, setRoleDraft] = useState<"player" | "coach">("player");
  const [noteDraft, setNoteDraft] = useState("");
  const [modalError, setModalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadSeqRef = useRef(0);
  const lastApplyBtnRef = useRef<HTMLButtonElement | null>(null);
  const ignInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(searchInput.trim()), 250);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const loadDirectory = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [dirRes, appsRes] = await Promise.all([
        fetchTeamDirectory(debouncedQuery),
        fetchMyTeamApplications(),
      ]);
      if (seq !== loadSeqRef.current) return;
      setTeams(dirRes.teams);
      setDirectoryTruncated(Boolean((dirRes as { truncated?: boolean }).truncated));
      setMyApps(appsRes.applications);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setErrorMsg(err instanceof Error ? err.message : "Failed to load teams");
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [debouncedQuery]);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  // Refetch application status when the user returns to this tab after a captain approves them
  useEffect(() => {
    const onFocus = () => {
      if (!applyTarget && !submitting) {
        void loadDirectory();
      }
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [applyTarget, loadDirectory, submitting]);

  const closeApplyModal = useCallback(() => {
    if (submitting) return;
    setApplyTarget(null);
    setModalError(null);
    window.setTimeout(() => lastApplyBtnRef.current?.focus(), 0);
  }, [submitting]);

  useEffect(() => {
    if (!applyTarget) return;
    window.setTimeout(() => ignInputRef.current?.focus(), 40);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeApplyModal();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [applyTarget, closeApplyModal]);

  const openApplyModal = (team: TeamDirectoryEntry, triggerEl?: HTMLButtonElement | null) => {
    lastApplyBtnRef.current = triggerEl ?? null;
    setErrorMsg(null);
    setStatusMsg(null);
    setModalError(null);
    setConfirmCancelId(null);
    setApplyTarget(team);
    const emailLocal = profile?.email ? profile.email.split("@")[0].trim().toLowerCase() : "";
    const disp = profile?.displayName?.trim() || "";
    const looksLikeEmailPrefix = Boolean(emailLocal && disp.toLowerCase() === emailLocal);
    setIgnFromEmailFallback(looksLikeEmailPrefix);
    setIgnDraft(disp);
    setRoleDraft("player");
    setNoteDraft("");
  };

  const handleSubmitApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!applyTarget) return;
    if (!ignDraft.trim()) {
      setModalError("Enter your IGN so the captain knows who you are.");
      ignInputRef.current?.focus();
      return;
    }
    setSubmitting(true);
    setModalError(null);
    setErrorMsg(null);
    try {
      await submitTeamApplication(applyTarget.teamId, {
        ign: ignDraft.trim(),
        requestedRole: roleDraft,
        note: noteDraft.trim() || null,
      });
      setStatusMsg(`Application sent to ${applyTarget.name}. Waiting for captain or coach approval.`);
      setApplyTarget(null);
      setModalError(null);
      await loadDirectory();
      onApplicationChanged?.();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Failed to submit application");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (applicationId: string, teamName: string) => {
    if (confirmCancelId !== applicationId) {
      setConfirmCancelId(applicationId);
      return;
    }
    setConfirmCancelId(null);
    setBusyId(applicationId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await cancelTeamApplication(applicationId);
      setStatusMsg(`Cancelled your application to ${teamName}.`);
      await loadDirectory();
      onApplicationChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to cancel application");
    } finally {
      setBusyId(null);
    }
  };

  const nonCancelledApps = myApps.filter((a) => a.status !== "cancelled");
  const hasApprovedApp = nonCancelledApps.some((a) => a.status === "approved");
  const hasPendingApp = nonCancelledApps.some((a) => a.status === "pending");
  const pendingOrRecentApps = nonCancelledApps.slice(0, 4);

  return (
    <div className="space-y-4">
      {(pendingOrRecentApps.length > 0 || hasApprovedApp) && !compact && (
        <div className="rounded-lg border border-white/[0.08] bg-canvas/80 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#b5bcc9]">
              My applications
            </span>
            <div className="flex items-center gap-2">
              {hasPendingApp && (
                <button
                  type="button"
                  onClick={() => void loadDirectory()}
                  className="min-h-[44px] px-2.5 -my-2 inline-flex items-center gap-1.5 rounded-md text-xs font-medium text-[#b5bcc9] hover:text-bone hover:bg-white/[0.06] transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh status
                </button>
              )}
              {hasApprovedApp && (
                <button
                  type="button"
                  onClick={() => void refreshAuth()}
                  className="min-h-[44px] px-3 -my-2 rounded-md border border-prism/35 bg-prism/10 text-xs font-medium text-prism-hi hover:bg-prism/20 transition-colors"
                >
                  Refresh team access
                </button>
              )}
            </div>
          </div>
          <div className="space-y-2">
            {pendingOrRecentApps.map((app) => (
              <div
                key={app.id}
                className="rounded-md border border-white/[0.07] bg-surface px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    {app.teamClanTag && (
                      <span className="font-mono text-[11px] text-prism font-semibold">
                        [{app.teamClanTag}]
                      </span>
                    )}
                    <span className="font-medium text-bone truncate">{app.teamName}</span>
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[11px] font-medium capitalize ${statusPill(
                        app.status,
                      )}`}
                    >
                      {app.status === "pending" && <Clock className="w-3 h-3" />}
                      {app.status === "approved" && <CheckCircle2 className="w-3 h-3" />}
                      {app.status === "rejected" && <XCircle className="w-3 h-3" />}
                      {app.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#9aa3b2]">
                    IGN: <span className="text-[#d4d8df]">{app.ign}</span> · Role:{" "}
                    <span className="capitalize text-[#d4d8df]">
                      {app.grantedRole ?? app.requestedRole}
                    </span>
                    {app.decisionNote && (
                      <span className="text-[#d4d8df]"> · Note: “{app.decisionNote}”</span>
                    )}
                  </div>
                </div>
                {app.status === "pending" && (
                  <div className="flex items-center gap-1.5">
                    {confirmCancelId === app.id && (
                      <button
                        type="button"
                        onClick={() => setConfirmCancelId(null)}
                        className="min-h-[44px] px-2.5 rounded-md border border-white/10 text-xs text-[#9aa3b2] hover:text-bone"
                      >
                        Keep
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyId === app.id}
                      onClick={() => void handleCancel(app.id, app.teamName)}
                      className={`min-h-[44px] px-3 rounded-md border text-xs font-medium disabled:opacity-50 transition-colors ${
                        confirmCancelId === app.id
                          ? "border-rose-500/50 bg-rose-500/15 text-rose-200"
                          : "border-white/10 text-[#b5bcc9] hover:text-rose-200 hover:border-rose-500/40"
                      }`}
                    >
                      {busyId === app.id
                        ? "Cancelling…"
                        : confirmCancelId === app.id
                          ? "Confirm cancel"
                          : "Cancel"}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
          {nonCancelledApps.length > 4 && (
            <p className="text-[11px] text-[#9aa3b2]">
              Showing your 4 most recent applications ({nonCancelledApps.length} total).
            </p>
          )}
        </div>
      )}

      <div className="relative">
        <Search className="w-4 h-4 text-[#9aa3b2] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          aria-label="Search teams by name or clan tag"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Search team or clan tag"
          className="w-full min-h-[44px] h-11 rounded-md border border-white/12 bg-[#08090a] pl-9 pr-12 text-xs text-slate-100 placeholder:text-[#8891a0] focus:outline-none focus:border-prism/60"
        />
        {searchInput && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => setSearchInput("")}
            className="absolute right-0 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-md text-[#9aa3b2] hover:text-bone"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200"
        >
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-md border border-prism/30 bg-prism/10 px-3 py-2.5 text-xs text-prism-hi"
        >
          {statusMsg}
        </div>
      )}

      {loading ? (
        <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#9aa3b2]">
          <Loader2 className="w-4 h-4 text-prism animate-spin" />
          Loading teams…
        </div>
      ) : teams.length === 0 ? (
        <div className="rounded-lg border border-white/[0.07] bg-canvas/60 px-4 py-7 text-center text-xs text-[#9aa3b2]">
          {debouncedQuery
            ? `No teams match “${debouncedQuery}”.`
            : "No teams found yet."}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
            {teams.map((team) => {
              const app = team.myApplication;
              const isPending = app?.status === "pending";
              const isRejected = app?.status === "rejected";
              return (
                <div
                  key={team.teamId}
                  className="rounded-lg border border-white/[0.09] bg-[#08090a] px-3.5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <TeamLogoBadge
                        name={team.name}
                        clanTag={team.clanTag}
                        logoUrl={team.logoUrl}
                        size="sm"
                      />
                      {team.clanTag && (
                        <span className="font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded border border-prism/30 bg-prism/10 text-prism">
                          {team.clanTag}
                        </span>
                      )}
                      <span className="text-xs sm:text-sm font-semibold text-bone truncate">
                        {team.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 flex-wrap text-[11px] text-[#9aa3b2]">
                      <span className="inline-flex items-center gap-1 min-w-0">
                        <Shield className="w-3.5 h-3.5 text-prism/80 shrink-0" />
                        <span className="truncate">
                          Captain:{" "}
                          <span className="text-[#d4d8df]">
                            {team.captainNames.length > 0
                              ? team.captainNames.join(", ")
                              : "Unassigned"}
                          </span>
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Users className="w-3.5 h-3.5 shrink-0" />
                        {team.memberCount}
                      </span>
                    </div>
                    {isRejected && app?.decisionNote && (
                      <div className="text-[11px] text-rose-200/95">
                        Rejected: “{app.decisionNote}”
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {team.myRole ? (
                      <span className="px-2.5 py-1.5 rounded border border-prism/30 bg-prism/10 text-[11px] font-medium text-prism-hi capitalize">
                        Member · {team.myRole}
                      </span>
                    ) : isPending && app ? (
                      <>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-amber-500/35 bg-amber-500/10 text-[11px] font-medium text-amber-200">
                          <Clock className="w-3 h-3" />
                          Pending
                        </span>
                        {confirmCancelId === app.id && (
                          <button
                            type="button"
                            onClick={() => setConfirmCancelId(null)}
                            className="min-h-[44px] px-2.5 rounded-md border border-white/10 text-xs text-[#9aa3b2] hover:text-bone"
                          >
                            Keep
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === app.id}
                          onClick={() => void handleCancel(app.id, team.name)}
                          className={`min-h-[44px] px-3 rounded-md border text-xs font-medium disabled:opacity-50 transition-colors ${
                            confirmCancelId === app.id
                              ? "border-rose-500/50 bg-rose-500/15 text-rose-200"
                              : "border-white/10 text-[#b5bcc9] hover:text-rose-200 hover:border-rose-500/40"
                          }`}
                        >
                          {busyId === app.id
                            ? "Cancelling…"
                            : confirmCancelId === app.id
                              ? "Confirm cancel"
                              : "Cancel"}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => openApplyModal(team, e.currentTarget)}
                        className="min-h-[44px] px-4 rounded-md bg-bone hover:bg-white text-canvas text-xs font-semibold inline-flex items-center gap-1.5 transition-colors active:scale-[0.98]"
                      >
                        <Send className="w-3.5 h-3.5" />
                        {isRejected ? "Re-apply" : "Apply"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {directoryTruncated && (
            <p className="text-[11px] text-[#9aa3b2] px-1">
              Showing the first 50 teams alphabetically. Refine your search to find other teams.
            </p>
          )}
        </div>
      )}

      <ModalDetent
        open={applyTarget !== null}
        onBackdropClick={closeApplyModal}
        ariaLabelledBy="apply-team-modal-title"
        maxWidthClass="max-w-md"
      >
        {applyTarget && (
          <form onSubmit={(e) => void handleSubmitApplication(e)} className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="apply-team-modal-title" className="text-base font-semibold text-bone">
                  Apply to {applyTarget.clanTag ? `[${applyTarget.clanTag}] ` : ""}
                  {applyTarget.name}
                </h3>
                <p className="text-xs text-[#9aa3b2] mt-1">
                  Captain:{" "}
                  {applyTarget.captainNames.length > 0
                    ? applyTarget.captainNames.join(", ")
                    : "Team staff"}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                disabled={submitting}
                onClick={closeApplyModal}
                className="min-w-[44px] min-h-[44px] -mt-2 -mr-2 inline-flex items-center justify-center rounded-md text-[#9aa3b2] hover:text-bone hover:bg-white/[0.06]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalError && (
              <div
                role="alert"
                className="rounded-md border border-rose-500/35 bg-rose-500/12 px-3 py-2.5 text-xs text-rose-200"
              >
                {modalError}
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="apply-ign" className="text-xs text-slate-200">
                Your IGN
              </label>
              <input
                ref={ignInputRef}
                id="apply-ign"
                type="text"
                required
                maxLength={64}
                value={ignDraft}
                onChange={(e) => {
                  setIgnDraft(e.target.value);
                  setIgnFromEmailFallback(false);
                  if (modalError) setModalError(null);
                }}
                placeholder="Your in-game name"
                className="w-full min-h-[44px] h-11 rounded-md border border-white/12 bg-[#08090a] px-3 text-xs text-slate-100 placeholder:text-[#8891a0] focus:outline-none focus:border-prism/60"
              />
              {ignFromEmailFallback && (
                <p className="text-[11px] text-amber-200/90">
                  Pre-filled from your email prefix — replace this with your CODM in-game name before sending.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="apply-role" className="text-xs text-slate-200">
                Requested role
              </label>
              <PrismSelect
                id="apply-role"
                value={roleDraft}
                onChange={(e) => setRoleDraft(e.target.value === "coach" ? "coach" : "player")}
                className="w-full min-h-[44px] h-11 rounded-md border border-white/12 bg-[#08090a] px-3 text-xs text-slate-100 focus:outline-none focus:border-prism/60"
              >
                <option value="player">Player</option>
                <option value="coach">Coach / Analyst</option>
              </PrismSelect>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="apply-note" className="text-slate-200">
                  Short note (optional)
                </label>
                <span className="font-mono text-[11px] text-[#9aa3b2] tabular-nums">
                  {noteDraft.length}/300
                </span>
              </div>
              <textarea
                id="apply-note"
                rows={3}
                maxLength={300}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="e.g. Main SMG / sub for weekend scrims"
                className="w-full rounded-md border border-white/12 bg-[#08090a] px-3 py-2.5 text-xs text-slate-100 placeholder:text-[#8891a0] focus:outline-none focus:border-prism/60 resize-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={closeApplyModal}
                className="min-h-[44px] px-4 rounded-md border border-white/12 text-xs font-medium text-[#d4d8df] hover:text-bone disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] px-4 rounded-md bg-prism text-prism-ink text-xs font-semibold hover:bg-prism-soft inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                Submit application
              </button>
            </div>
          </form>
        )}
      </ModalDetent>
    </div>
  );
};
