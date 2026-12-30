import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { invalidateClientCache } from "../lib/clientCache";
import { clearCrepClientCache } from "../lib/crepClient";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";

export type TeamRole = "captain" | "coach" | "player";

export interface UserProfile {
  id: string;
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
  codmPlayerUid: string | null;
  isPlatformAdmin: boolean;
  defaultTeamId: string | null;
}

export interface TeamMembership {
  teamId: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  defaultRosterId: string | null;
  role: TeamRole;
}

interface AuthContextValue {
  authEnabled: boolean;
  loading: boolean;
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  teams: TeamMembership[];
  activeTeam: TeamMembership | null;
  error: string | null;
  clearError?: () => void;
  needsPasswordSetup: boolean;
  clearPasswordSetup: () => void;
  setActiveTeam: (teamId: string) => void;
  refreshAuth: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<{ error: string | null }>;
  signUpWithEmail: (
    email: string,
    password: string,
    displayName: string,
  ) => Promise<{ error: string | null; needsEmailConfirmation: boolean }>;
  resendConfirmationEmail?: (email: string) => Promise<{ error: string | null }>;
  sendPasswordReset: (email: string) => Promise<{ error: string | null }>;
  updatePassword: (newPassword: string) => Promise<{ error: string | null }>;
  signInWithOAuth: (provider: "discord" | "google") => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  redeemInviteCode: (code: string) => Promise<{ error: string | null; teamId?: string; teamName?: string; alreadyMember?: boolean }>;
  createTeamAsAdmin: (input: {
    name: string;
    slug: string;
  }) => Promise<{ error: string | null; teamId?: string }>;
}

const ACTIVE_TEAM_STORAGE_KEY = "prism:active-team-id";

function hasInviteOrRecoveryHash(): boolean {
  if (typeof window === "undefined") return false;
  const hash = window.location.hash;
  if (!hash) return false;
  const params = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const type = params.get("type");
  return type === "invite" || type === "recovery";
}

function consumeUrlAuthError(): string | null {
  if (typeof window === "undefined") return null;
  const hashParams = new URLSearchParams(
    window.location.hash.startsWith("#") ? window.location.hash.slice(1) : window.location.hash,
  );
  const searchParams = new URLSearchParams(window.location.search);
  const code = hashParams.get("error_code") ?? searchParams.get("error_code");
  const err = hashParams.get("error") ?? searchParams.get("error");
  const desc = hashParams.get("error_description") ?? searchParams.get("error_description");
  if (!err && !code && !desc) return null;

  try {
    const url = new URL(window.location.href);
    for (const key of ["error", "error_code", "error_description"]) {
      url.searchParams.delete(key);
    }
    const nextHash = url.hash.includes("error") ? "" : url.hash;
    window.history.replaceState({}, document.title, `${url.pathname}${url.search}${nextHash}`);
  } catch {
    // ignore history errors
  }

  if (code === "otp_expired") {
    return "That sign-in or reset link has expired. Request a new link and try again.";
  }
  if (err === "access_denied") {
    return desc ? desc.replace(/\+/g, " ") : "Sign-in was cancelled or denied.";
  }
  return (desc ?? err ?? "Authentication failed.").replace(/\+/g, " ");
}

function getSafeRedirectUrl(): string | undefined {
  if (typeof window === "undefined") return undefined;
  const { origin, pathname, search } = window.location;
  const safePath = pathname.startsWith("/") && !pathname.startsWith("//") ? pathname : "/";
  const searchParams = new URLSearchParams(search);
  for (const key of ["error", "error_code", "error_description"]) {
    searchParams.delete(key);
  }
  const cleanSearch = searchParams.toString();
  return `${origin}${safePath}${cleanSearch ? `?${cleanSearch}` : ""}`;
}

// Capture before Supabase's detectSessionInUrl clears the URL hash asynchronously.
const INITIAL_NEEDS_PASSWORD_SETUP = hasInviteOrRecoveryHash();
const INITIAL_URL_AUTH_ERROR = consumeUrlAuthError();

let currentAuthToken: string | null = null;
let currentActiveTeamId: string | null = null;

/** Synchronous header builder used by api.ts for authenticated team-scoped API calls. */
export function getPrismAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  if (currentAuthToken) {
    headers.Authorization = `Bearer ${currentAuthToken}`;
  }
  if (currentActiveTeamId) {
    headers["X-Team-Id"] = currentActiveTeamId;
  }
  return headers;
}

let inFlightRefresh: Promise<string | null> | null = null;
let onPermanentSessionExpired: ((reason: string) => void) | null = null;

function isPermanentRefreshError(error: { status?: number; message?: string; code?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.status === 400) return true;
  const code = (error.code ?? "").toLowerCase();
  const msg = (error.message ?? "").toLowerCase();
  return (
    code.includes("refresh_token") ||
    code.includes("invalid_grant") ||
    msg.includes("refresh token") ||
    msg.includes("invalid_grant") ||
    msg.includes("already used") ||
    msg.includes("session not found")
  );
}

function isTokenFresh(session: Session | null | undefined): boolean {
  if (!session?.access_token) return false;
  if (typeof session.expires_at !== "number") return true;
  return session.expires_at * 1000 > Date.now() + 10_000;
}

/**
 * Refreshes the Supabase access token when an idle tab receives HTTP 401.
 * Coalesces concurrent 401 retries, avoids racing with Supabase's own visibilitychange
 * auto-refresh or another tab's rotation, and cleanly signs out locally if the refresh
 * token was permanently revoked/expired (HTTP 400) instead of trapping the user in 401 loops.
 */
export async function refreshPrismAuthToken(): Promise<string | null> {
  if (!supabase) return null;
  if (!inFlightRefresh) {
    const failedToken = currentAuthToken;
    inFlightRefresh = (async () => {
      try {
        // 1. Check if Supabase auto-refresh or another tab already stored a fresh access token.
        const { data: sessData } = await supabase.auth.getSession();
        const curSession = sessData.session;
        if (curSession?.access_token && curSession.access_token !== failedToken && isTokenFresh(curSession)) {
          currentAuthToken = curSession.access_token;
          return curSession.access_token;
        }

        // 2. Give an in-flight visibilitychange autoRefreshToken a brief moment before manually refreshing.
        await new Promise((r) => setTimeout(r, 150));
        const { data: recheckData } = await supabase.auth.getSession();
        const recheckSession = recheckData.session;
        if (
          recheckSession?.access_token &&
          recheckSession.access_token !== failedToken &&
          isTokenFresh(recheckSession)
        ) {
          currentAuthToken = recheckSession.access_token;
          return recheckSession.access_token;
        }

        // 3. No fresh token in storage — perform a single coalesced refreshSession().
        const { data: refData, error } = await supabase.auth.refreshSession();
        if (!error && refData.session?.access_token) {
          currentAuthToken = refData.session.access_token;
          return currentAuthToken;
        }

        // 4. Permanent refresh failure (HTTP 400 / rotated or revoked refresh token):
        // clear the dead local session cleanly so the user gets a sign-in prompt instead of endless 401s.
        if (isPermanentRefreshError(error)) {
          currentAuthToken = null;
          await supabase.auth.signOut({ scope: "local" }).catch(() => {});
          onPermanentSessionExpired?.("Your session expired while this tab was idle. Please sign in again.");
        }
        return null;
      } catch {
        return null;
      } finally {
        inFlightRefresh = null;
      }
    })();
  }
  return inFlightRefresh;
}

export function getActiveTeamIdSync(): string | null {
  return currentActiveTeamId;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function normalizeSlug(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [teams, setTeams] = useState<TeamMembership[]>([]);
  const [activeTeamId, setActiveTeamIdState] = useState<string | null>(() => {
    try {
      return typeof window !== "undefined" ? window.localStorage.getItem(ACTIVE_TEAM_STORAGE_KEY) : null;
    } catch {
      return null;
    }
  });
  const [error, setError] = useState<string | null>(INITIAL_URL_AUTH_ERROR);
  const [needsPasswordSetup, setNeedsPasswordSetup] = useState<boolean>(
    () => INITIAL_NEEDS_PASSWORD_SETUP || hasInviteOrRecoveryHash(),
  );
  const prevTeamIdRef = useRef<string | null>(null);
  const loadedUserIdRef = useRef<string | null>(null);
  const loadSeqRef = useRef(0);
  const initialUrlErrorPendingRef = useRef<boolean>(Boolean(INITIAL_URL_AUTH_ERROR));

  const clearError = useCallback(() => {
    initialUrlErrorPendingRef.current = false;
    setError(null);
  }, []);

  const clearPasswordSetup = useCallback(() => {
    setNeedsPasswordSetup(false);
  }, []);

  const applyActiveTeam = useCallback((nextTeamId: string | null) => {
    if (prevTeamIdRef.current !== null && prevTeamIdRef.current !== nextTeamId) {
      invalidateClientCache("all");
      void clearCrepClientCache();
    }
    prevTeamIdRef.current = nextTeamId;
    currentActiveTeamId = nextTeamId;
    setActiveTeamIdState((prev) => (prev === nextTeamId ? prev : nextTeamId));
    try {
      if (typeof window !== "undefined") {
        if (nextTeamId) {
          window.localStorage.setItem(ACTIVE_TEAM_STORAGE_KEY, nextTeamId);
        } else {
          window.localStorage.removeItem(ACTIVE_TEAM_STORAGE_KEY);
        }
      }
    } catch {
      // ignore storage failure
    }
  }, []);

  const loadAccountState = useCallback(
    async (activeSession: Session | null) => {
      const seq = ++loadSeqRef.current;
      currentAuthToken = activeSession?.access_token ?? null;
      if (!supabase || !activeSession?.user) {
        loadedUserIdRef.current = null;
        setProfile(null);
        setTeams((prev) => (prev.length === 0 ? prev : []));
        applyActiveTeam(null);
        if (!initialUrlErrorPendingRef.current) {
          setError(null);
        }
        setLoading(false);
        return;
      }

      initialUrlErrorPendingRef.current = false;
      const uid = activeSession.user.id;
      try {
        setError(null);
        const [profileRes, memberRes] = await Promise.all([
          supabase
            .from("profiles")
            .select("id, email, display_name, avatar_url, codm_player_uid, is_platform_admin, default_team_id")
            .eq("id", uid)
            .maybeSingle(),
          supabase
            .from("team_members")
            .select("role, team_id, teams!inner(id, slug, name, logo_url, default_roster_id)")
            .eq("user_id", uid),
        ]);

        if (seq !== loadSeqRef.current) return;

        if (profileRes.error) {
          throw profileRes.error;
        }
        if (memberRes.error) {
          throw memberRes.error;
        }

        const pRow = profileRes.data;
        const resolvedProfile: UserProfile = {
          id: uid,
          email: pRow?.email ?? activeSession.user.email ?? null,
          displayName:
            (pRow?.display_name && pRow.display_name.trim()) ||
            activeSession.user.email?.split("@")[0] ||
            "Player",
          avatarUrl: pRow?.avatar_url ?? null,
          codmPlayerUid: pRow?.codm_player_uid ?? null,
          isPlatformAdmin: Boolean(pRow?.is_platform_admin),
          defaultTeamId: pRow?.default_team_id ?? null,
        };
        setProfile((prev) =>
          prev && JSON.stringify(prev) === JSON.stringify(resolvedProfile) ? prev : resolvedProfile,
        );

        const memberships: TeamMembership[] = [];
        for (const row of (memberRes.data ?? []) as Array<{
          role: string;
          team_id: string;
          teams:
            | { id: string; slug: string; name: string; logo_url: string | null; default_roster_id: string | null }
            | Array<{ id: string; slug: string; name: string; logo_url: string | null; default_roster_id: string | null }>;
        }>) {
          const team = Array.isArray(row.teams) ? row.teams[0] : row.teams;
          if (!team) continue;
          const role: TeamRole =
            row.role === "captain" || row.role === "coach" ? row.role : "player";
          memberships.push({
            teamId: team.id,
            slug: team.slug,
            name: team.name,
            logoUrl: team.logo_url ?? null,
            defaultRosterId: team.default_roster_id ?? null,
            role,
          });
        }

        memberships.sort((a, b) => a.name.localeCompare(b.name));
        setTeams((prev) =>
          JSON.stringify(prev) === JSON.stringify(memberships) ? prev : memberships,
        );

        const savedId =
          typeof window !== "undefined" ? window.localStorage.getItem(ACTIVE_TEAM_STORAGE_KEY) : null;
        const candidate =
          memberships.find((m) => m.teamId === savedId)?.teamId ??
          memberships.find((m) => m.teamId === resolvedProfile.defaultTeamId)?.teamId ??
          memberships[0]?.teamId ??
          null;
        applyActiveTeam(candidate);
        loadedUserIdRef.current = uid;
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        setError(err instanceof Error ? err.message : "Failed to load PRISM account");
      } finally {
        if (seq === loadSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [applyActiveTeam],
  );

  useEffect(() => {
    onPermanentSessionExpired = (reason: string) => {
      loadSeqRef.current += 1;
      loadedUserIdRef.current = null;
      currentAuthToken = null;
      setSession(null);
      setProfile(null);
      setTeams([]);
      applyActiveTeam(null);
      setNeedsPasswordSetup(false);
      setError(reason);
      setLoading(false);
    };
    return () => {
      onPermanentSessionExpired = null;
    };
  }, [applyActiveTeam]);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    let initialSessionReceived = false;

    const { data: sub } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (cancelled) return;
      if (event === "INITIAL_SESSION") {
        initialSessionReceived = true;
      }
      if (event === "PASSWORD_RECOVERY") {
        setNeedsPasswordSetup(true);
      } else if (event === "SIGNED_OUT") {
        loadedUserIdRef.current = null;
        setNeedsPasswordSetup(false);
      }

      const nextToken = nextSession?.access_token ?? null;
      currentAuthToken = nextToken;

      // Avoid replacing React state or re-fetching profile/teams on routine background token refreshes
      // or duplicate SIGNED_IN events that Supabase JS emits on window focus / Alt-Tab.
      const nextUid = nextSession?.user?.id ?? null;
      if (
        (event === "TOKEN_REFRESHED" || event === "SIGNED_IN") &&
        nextUid &&
        loadedUserIdRef.current === nextUid
      ) {
        setSession((prev) => (prev?.access_token === nextToken ? prev : nextSession ?? null));
        return;
      }

      setSession(nextSession ?? null);
      void loadAccountState(nextSession ?? null);
    });

    // Silently sync the latest access token from storage when returning to a tab (e.g. after Alt-Tab
    // or token rotation in another tab) without disturbing component state or triggering animations.
    const onVisibilityChange = () => {
      if (cancelled || !supabase || document.visibilityState !== "visible") return;
      void supabase.auth.getSession().then(({ data }) => {
        if (cancelled) return;
        const fresh = data.session?.access_token ?? null;
        if (fresh && fresh !== currentAuthToken) {
          currentAuthToken = fresh;
        }
      }).catch(() => {});
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }

    // Fallback in case a mock or older client does not emit INITIAL_SESSION immediately
    void supabase.auth.getSession().then(({ data }) => {
      if (cancelled || initialSessionReceived) return;
      setSession(data.session ?? null);
      void loadAccountState(data.session ?? null);
    });

    return () => {
      cancelled = true;
      loadSeqRef.current += 1;
      sub.subscription.unsubscribe();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
    };
  }, [loadAccountState]);

  const refreshAuth = useCallback(async () => {
    if (!supabase) return;
    try {
      const { data, error: sessErr } = await supabase.auth.getSession();
      if (sessErr) {
        setError(sessErr.message);
        return;
      }
      setSession(data.session ?? null);
      await loadAccountState(data.session ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to refresh session");
    }
  }, [loadAccountState]);

  const setActiveTeam = useCallback(
    (teamId: string) => {
      if (!teams.some((t) => t.teamId === teamId)) return;
      applyActiveTeam(teamId);
    },
    [applyActiveTeam, teams],
  );

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    if (!supabase) return { error: "Supabase is not configured" };
    initialUrlErrorPendingRef.current = false;
    setError(null);
    const { error: err } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    return { error: err ? err.message : null };
  }, []);

  const signUpWithEmail = useCallback(
    async (email: string, password: string, displayName: string) => {
      if (!supabase) {
        return { error: "Supabase is not configured", needsEmailConfirmation: false };
      }
      initialUrlErrorPendingRef.current = false;
      setError(null);
      const { data, error: err } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: { full_name: displayName.trim() },
          emailRedirectTo: getSafeRedirectUrl(),
        },
      });
      if (err) return { error: err.message, needsEmailConfirmation: false };
      return {
        error: null,
        needsEmailConfirmation: Boolean(data.user && !data.session),
      };
    },
    [],
  );

  const resendConfirmationEmail = useCallback(async (email: string) => {
    if (!supabase) return { error: "Supabase is not configured" };
    const trimmed = email.trim();
    if (!trimmed) return { error: "Enter your email address." };
    try {
      const { error: err } = await supabase.auth.resend({
        type: "signup",
        email: trimmed,
        options: {
          emailRedirectTo: getSafeRedirectUrl(),
        },
      });
      return { error: err ? err.message : null };
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Failed to resend email" };
    }
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    if (!supabase) return { error: "Supabase is not configured" };
    const trimmed = email.trim();
    if (!trimmed) return { error: "Enter your email address." };
    const { error: err } = await supabase.auth.resetPasswordForEmail(trimmed, {
      redirectTo: getSafeRedirectUrl(),
    });
    return { error: err ? err.message : null };
  }, []);

  const updatePassword = useCallback(async (newPassword: string) => {
    if (!supabase) return { error: "Supabase is not configured" };
    if (newPassword.length < 8) {
      return { error: "Password must be at least 8 characters." };
    }
    const { error: err } = await supabase.auth.updateUser({ password: newPassword });
    if (err) return { error: err.message };
    setNeedsPasswordSetup(false);
    return { error: null };
  }, []);

  const signInWithOAuth = useCallback(async (provider: "discord" | "google") => {
    if (!supabase) return { error: "Supabase is not configured" };
    initialUrlErrorPendingRef.current = false;
    setError(null);
    const { error: err } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: getSafeRedirectUrl(),
      },
    });
    return { error: err ? err.message : null };
  }, []);

  const signOut = useCallback(async () => {
    loadSeqRef.current += 1;
    initialUrlErrorPendingRef.current = false;
    invalidateClientCache("all");
    void clearCrepClientCache();
    currentAuthToken = null;
    applyActiveTeam(null);
    try {
      if (supabase) {
        await supabase.auth.signOut();
      }
    } catch {
      // Ensure local session clears even when offline or signOut fails remotely
    } finally {
      setSession(null);
      setProfile(null);
      setTeams([]);
      setNeedsPasswordSetup(false);
      setError(null);
    }
  }, [applyActiveTeam]);

  const redeemInviteCode = useCallback(
    async (code: string) => {
      if (!supabase) return { error: "Supabase is not configured" };
      const trimmed = code.trim();
      if (!trimmed) return { error: "Enter an invite code." };
      const { data, error: err } = await supabase.rpc("redeem_team_invite", {
        invite_code: trimmed,
      });
      if (err) return { error: err.message };
      const row = Array.isArray(data) ? data[0] : data;
      const joinedTeamId = row?.team_id as string | undefined;
      const joinedName = row?.name as string | undefined;
      const alreadyMember = Boolean(row?.already_member);
      if (joinedTeamId) {
        try {
          window.localStorage.setItem(ACTIVE_TEAM_STORAGE_KEY, joinedTeamId);
        } catch {
          // ignore
        }
      }
      await refreshAuth();
      return { error: null, teamId: joinedTeamId, teamName: joinedName, alreadyMember };
    },
    [refreshAuth],
  );

  const createTeamAsAdmin = useCallback(
    async (input: { name: string; slug: string }) => {
      if (!supabase || !profile?.isPlatformAdmin) {
        return { error: "Platform Admin permission required." };
      }
      const cleanName = input.name.trim();
      const cleanSlug = normalizeSlug(input.slug || input.name);
      if (cleanName.length < 2 || cleanSlug.length < 3) {
        return { error: "Team name must be at least 2 characters." };
      }
      const { data: teamRow, error: tErr } = await supabase
        .from("teams")
        .insert({
          name: cleanName,
          slug: cleanSlug,
          created_by: profile.id,
        })
        .select("id")
        .single();
      if (tErr || !teamRow) {
        return { error: tErr?.message ?? "Failed to create team" };
      }
      const { error: mErr } = await supabase.from("team_members").insert({
        team_id: teamRow.id,
        user_id: profile.id,
        role: "captain",
      });
      if (mErr) {
        // Compensating delete avoids leaving an orphan zero-member team row
        await supabase.from("teams").delete().eq("id", teamRow.id);
        return { error: mErr.message };
      }
      applyActiveTeam(teamRow.id);
      await refreshAuth();
      return { error: null, teamId: teamRow.id };
    },
    [applyActiveTeam, profile, refreshAuth],
  );

  const activeTeam = useMemo(
    () => teams.find((t) => t.teamId === activeTeamId) ?? teams[0] ?? null,
    [teams, activeTeamId],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      authEnabled: isSupabaseConfigured,
      loading,
      session,
      user: session?.user ?? null,
      profile,
      teams,
      activeTeam,
      error,
      clearError,
      needsPasswordSetup,
      clearPasswordSetup,
      setActiveTeam,
      refreshAuth,
      signInWithEmail,
      signUpWithEmail,
      resendConfirmationEmail,
      sendPasswordReset,
      updatePassword,
      signInWithOAuth,
      signOut,
      redeemInviteCode,
      createTeamAsAdmin,
    }),
    [
      loading,
      session,
      profile,
      teams,
      activeTeam,
      error,
      clearError,
      needsPasswordSetup,
      clearPasswordSetup,
      setActiveTeam,
      refreshAuth,
      signInWithEmail,
      signUpWithEmail,
      resendConfirmationEmail,
      sendPasswordReset,
      updatePassword,
      signInWithOAuth,
      signOut,
      redeemInviteCode,
      createTeamAsAdmin,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
