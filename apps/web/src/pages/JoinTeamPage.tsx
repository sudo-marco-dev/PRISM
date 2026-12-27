import React, { useState } from "react";
import { MotionConfig, motion } from "motion/react";
import { AlertCircle, KeyRound, Loader2, LogOut, Plus, RefreshCw, Search } from "lucide-react";
import { TACTICAL_EASE, TacticalReticleBg } from "../components/MotionPrimitives";
import { TeamDirectoryPanel } from "../components/TeamDirectoryPanel";
import { useAuth } from "../context/AuthContext";
import { PrismLogoMark } from "./AuthGatePage";

type JoinTab = "invite" | "apply";

export const JoinTeamPage: React.FC = () => {
  const { profile, error: authError, refreshAuth, redeemInviteCode, createTeamAsAdmin, signOut } = useAuth();
  const [tab, setTab] = useState<JoinTab>("invite");
  const [inviteCode, setInviteCode] = useState("");
  const [teamName, setTeamName] = useState("");
  const [clanTag, setClanTag] = useState("");
  const [busy, setBusy] = useState<"invite" | "create" | "retry" | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const switchTab = (next: JoinTab) => {
    setTab(next);
    setErrorMsg(null);
    setInfoMsg(null);
  };

  const handleRetryAuth = async () => {
    setBusy("retry");
    setErrorMsg(null);
    try {
      await refreshAuth();
    } finally {
      setBusy(null);
    }
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    const normalized = inviteCode.trim().toUpperCase();
    if (!normalized) {
      setErrorMsg("Enter an invite code.");
      return;
    }
    setBusy("invite");
    try {
      const res = await redeemInviteCode(normalized);
      if (res.error) {
        setErrorMsg(res.error);
      } else if (res.alreadyMember) {
        setInfoMsg(
          res.teamName
            ? `You are already a member of ${res.teamName}. Refreshing workspace access…`
            : "You are already on this team. Refreshing workspace access…",
        );
      }
    } finally {
      setBusy(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    const trimmedName = teamName.trim();
    if (trimmedName.length < 2) {
      setErrorMsg("Team name must be at least 2 characters.");
      return;
    }
    setBusy("create");
    try {
      const res = await createTeamAsAdmin({
        name: trimmedName,
        slug: trimmedName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 64),
        clanTag: clanTag.trim(),
      });
      if (res.error) setErrorMsg(res.error);
    } finally {
      setBusy(null);
    }
  };

  const accountLabel = profile?.displayName ?? profile?.email ?? null;
  const accountLoadFailed = Boolean(authError && !profile);

  return (
    <MotionConfig reducedMotion="user">
      <div className="prism-grid-bg relative min-h-screen text-bone flex items-start sm:items-center justify-center p-4 sm:p-6 pt-8 sm:pt-6 overflow-x-clip">
        <TacticalReticleBg />
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.26, ease: TACTICAL_EASE }}
          className="prism-ticks relative z-10 w-full max-w-2xl rounded-[10px] border border-white/[0.12] bg-surface p-5 sm:p-7 space-y-5 shadow-2xl"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg border border-white/12 bg-[#08090a] p-1.5 flex items-center justify-center shrink-0">
                <PrismLogoMark className="w-full h-full" />
              </div>
              <div className="min-w-0">
                <h1 className="text-base font-semibold text-white leading-none">Join a PRISM Team</h1>
                <p className="text-xs text-[#9aa3b2] mt-1 leading-none truncate">
                  {accountLabel ? `Signed in as ${accountLabel}` : "Account loaded — workspace unavailable"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              className="min-h-[44px] px-3 rounded-md border border-white/10 text-[#d4d8df] hover:text-white hover:border-white/25 inline-flex items-center gap-1.5 text-xs font-medium shrink-0 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          </div>

          {authError && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-3.5 space-y-3 text-xs text-rose-100"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                <div className="space-y-1 min-w-0">
                  <div className="font-semibold text-rose-100">
                    {accountLoadFailed
                      ? "Could not load your PRISM account"
                      : "Account sync issue"}
                  </div>
                  <p className="text-rose-200/95 leading-relaxed break-words">{authError}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void handleRetryAuth()}
                  className="min-h-[44px] px-4 rounded-md bg-bone text-canvas text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-white transition-colors disabled:opacity-50"
                >
                  {busy === "retry" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="min-h-[44px] px-4 rounded-md border border-white/15 text-xs font-medium text-bone hover:border-white/30 transition-colors"
                >
                  Sign out
                </button>
              </div>
            </div>
          )}

          {!accountLoadFailed && (
            <>
              {/* Mode Switcher */}
              <div
                role="tablist"
                aria-label="How to join a team"
                className="grid grid-cols-2 rounded-md border border-white/10 bg-[#0c0e11] p-1 text-xs gap-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "invite"}
                  onClick={() => switchTab("invite")}
                  className={`min-h-[44px] rounded inline-flex items-center justify-center gap-1.5 font-medium transition-colors ${
                    tab === "invite"
                      ? "prism-active-surface text-[#f4f5f7]"
                      : "text-[#9aa3b2] hover:text-[#f4f5f7]"
                  }`}
                >
                  <KeyRound className={`w-3.5 h-3.5 ${tab === "invite" ? "text-prism" : "text-[#9aa3b2]"}`} />
                  Invite Code
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "apply"}
                  onClick={() => switchTab("apply")}
                  className={`min-h-[44px] rounded inline-flex items-center justify-center gap-1.5 font-medium transition-colors ${
                    tab === "apply"
                      ? "prism-active-surface text-[#f4f5f7]"
                      : "text-[#9aa3b2] hover:text-[#f4f5f7]"
                  }`}
                >
                  <Search className={`w-3.5 h-3.5 ${tab === "apply" ? "text-prism" : "text-[#9aa3b2]"}`} />
                  Find &amp; Apply
                </button>
              </div>

              {tab === "invite" ? (
                <form onSubmit={(e) => void handleRedeem(e)} className="space-y-3">
                  <div className="space-y-1.5">
                    <label htmlFor="invite-code" className="text-xs text-slate-200">
                      Team Invite Code
                    </label>
                    <input
                      id="invite-code"
                      type="text"
                      required
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                      value={inviteCode}
                      onChange={(e) => setInviteCode(e.target.value)}
                      placeholder="e.g. TEAM-CODE-1234"
                      className="w-full min-h-[44px] h-11 rounded-md border border-white/12 bg-[#08090a] px-3 text-xs font-mono uppercase tracking-wider text-slate-100 placeholder:normal-case placeholder:tracking-normal placeholder:text-[#8891a0] focus:outline-none focus:border-prism/60"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy !== null}
                    className="w-full min-h-[44px] h-11 rounded-md bg-bone hover:bg-white text-canvas text-xs font-semibold flex items-center justify-center gap-2 transition-colors active:scale-[0.98] disabled:opacity-50"
                  >
                    {busy === "invite" ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <KeyRound className="w-4 h-4" />
                    )}
                    Redeem invite code
                  </button>
                  <div className="text-xs text-[#9aa3b2] text-center pt-1">
                    No invite code yet?{" "}
                    <button
                      type="button"
                      onClick={() => switchTab("apply")}
                      className="min-h-[44px] px-1.5 text-prism hover:text-prism-soft underline underline-offset-2 font-medium"
                    >
                      Find &amp; Apply
                    </button>{" "}
                    to search your team and ask the captain for access.
                  </div>
                </form>
              ) : (
                <TeamDirectoryPanel />
              )}

              {profile?.isPlatformAdmin && (
                <div className="pt-4 border-t border-white/10 space-y-3">
                  <div className="text-xs font-medium text-prism-soft">
                    Platform Admin · Create Team Workspace
                  </div>
                  <form onSubmit={(e) => void handleCreate(e)} className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="sm:col-span-2 space-y-1">
                        <label htmlFor="admin-team-name" className="text-xs text-slate-200">
                          Team name
                        </label>
                        <input
                          id="admin-team-name"
                          type="text"
                          required
                          value={teamName}
                          onChange={(e) => setTeamName(e.target.value)}
                          placeholder="e.g. Alpha Squad"
                          className="w-full min-h-[44px] h-11 rounded-md border border-white/12 bg-[#08090a] px-3 text-xs text-slate-100 placeholder:text-[#8891a0] focus:outline-none focus:border-prism/60"
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="admin-clan-tag" className="text-xs text-slate-200">
                          Clan tag
                        </label>
                        <input
                          id="admin-clan-tag"
                          type="text"
                          value={clanTag}
                          onChange={(e) => setClanTag(e.target.value)}
                          placeholder="e.g. ALP"
                          maxLength={16}
                          className="w-full min-h-[44px] h-11 rounded-md border border-white/12 bg-[#08090a] px-3 text-xs text-slate-100 placeholder:text-[#8891a0] focus:outline-none focus:border-prism/60"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={busy !== null}
                      className="w-full min-h-[44px] h-11 rounded-md border border-prism/40 bg-prism/15 hover:bg-prism/25 text-prism-hi text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                    >
                      {busy === "create" ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Plus className="w-4 h-4" />
                      )}
                      Create workspace &amp; enter
                    </button>
                  </form>
                </div>
              )}

              {infoMsg && (
                <div
                  role="status"
                  aria-live="polite"
                  className="rounded-md border border-prism/30 bg-prism/10 px-3 py-2.5 text-xs text-prism-hi"
                >
                  {infoMsg}
                </div>
              )}

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200"
                >
                  {errorMsg}
                </div>
              )}
            </>
          )}
        </motion.div>
      </div>
    </MotionConfig>
  );
};
