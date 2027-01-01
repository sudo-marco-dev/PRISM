import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import {
  ArrowDown,
  BarChart3,
  ExternalLink,
  Eye,
  EyeOff,
  Heart,
  KeyRound,
  Layers,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  Play,
  UserPlus,
  X,
} from "lucide-react";
import { CountUpStat } from "../components/CountUpStat";
import { LandingReplayPreview } from "../components/LandingReplayPreview";
import {
  RevealBlock,
  TACTICAL_EASE,
  TacticalReticleBg,
  useBodyScrollLock,
  useEscapeTopmost,
  useFocusTrap,
} from "../components/MotionPrimitives";
import { DiscordBrandIcon, GoogleBrandIcon } from "../components/OAuthIcons";
import { TeamMarquee } from "../components/TeamMarquee";
import { useAuth } from "../context/AuthContext";
import { fetchPublicPrismStats, type PublicPrismStats } from "../lib/cloudApi";
import { detectIosDevice, detectStandalone } from "../lib/pwa";

const UpdatesPage = lazy(() =>
  import("./UpdatesPage").then((m) => ({ default: m.UpdatesPage })),
);

const VOID_PORTFOLIO_URL = "https://void-builds.vercel.app/";
const VOID_GITHUB_URL = "https://github.com/sudo-marco-dev";

/** Snell's Core (Obsidian Lime) optical refraction prism mark */
export const PrismLogoMark: React.FC<{ className?: string }> = ({ className = "w-5 h-5" }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <path d="M32 10L19.6 32.5H30.8L41.8 27.8L32 10Z" fill="#f4f5f7" />
    <path d="M14.3 42.2L10 50H54L46.3 36.0L32.4 42.2H14.3Z" fill="#9ca4b4" />
    <path d="M6 35.4H31.0L57.5 23.6V27.9L31.9 39.3H6V35.4Z" fill="#d4ff3b" />
  </svg>
);

function detectInAppBrowser(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent || "";
  return /Discord|FBAN|FBAV|Instagram|Line\/|MicroMessenger|wv\)/i.test(ua);
}

function detectJoinRouteIntent(): boolean {
  if (typeof window === "undefined") return false;
  const path = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  return path.startsWith("/join") || params.has("code") || params.has("invite");
}

function detectAutoOpenAuthModal(): boolean {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  const path = window.location.pathname.toLowerCase();
  return (path.startsWith("/join") && (params.has("code") || params.has("invite"))) || params.has("code") || params.has("invite");
}

function detectPublicUpdatesRoute(): boolean {
  if (typeof window === "undefined") return false;
  return /^\/(updates|whats-new)(\/|$)/.test(window.location.pathname);
}

export const AuthGatePage: React.FC = () => {
  const {
    signInWithEmail,
    signUpWithEmail,
    resendConfirmationEmail,
    signInWithOAuth,
    sendPasswordReset,
    updatePassword,
    signOut,
    needsPasswordSetup,
    clearPasswordSetup,
    error: authError,
    clearError,
    profile,
    user,
  } = useAuth();

  const isJoinIntent = detectJoinRouteIntent();
  const isInAppWebView = detectInAppBrowser();
  const isIosStandalone = detectIosDevice() && detectStandalone();

  const [publicView, setPublicView] = useState<"landing" | "updates">(() =>
    detectPublicUpdatesRoute() ? "updates" : "landing",
  );
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(() => detectAutoOpenAuthModal());
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">("signin");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [showResendEmail, setShowResendEmail] = useState(false);

  const [publicStats, setPublicStats] = useState<PublicPrismStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const modalRef = useRef<HTMLDivElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const openBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const onPopState = () => {
      setPublicView(detectPublicUpdatesRoute() ? "updates" : "landing");
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const openPublicUpdates = useCallback(() => {
    if (typeof window !== "undefined") {
      if (!detectPublicUpdatesRoute()) {
        window.history.pushState({}, "", "/updates");
      }
      try {
        window.scrollTo({ top: 0, behavior: "auto" });
      } catch {
        // jsdom fallback
      }
    }
    setPublicView("updates");
  }, []);

  const backToLanding = useCallback(() => {
    if (typeof window !== "undefined") {
      if (window.location.pathname !== "/") {
        window.history.pushState({}, "", "/");
      }
      try {
        window.scrollTo({ top: 0, behavior: "auto" });
      } catch {
        // jsdom fallback
      }
    }
    setPublicView("landing");
  }, []);

  const closeAuthModal = useCallback(() => {
    if (busy !== null) return;
    setAuthModalOpen(false);
    setErrorMsg(null);
    setInfoMsg(null);
    window.setTimeout(() => openBtnRef.current?.focus(), 0);
  }, [busy]);

  const openAuthModal = useCallback((initialMode: "signin" | "signup" = "signin") => {
    setMode(initialMode);
    setErrorMsg(null);
    setInfoMsg(null);
    setShowResendEmail(false);
    clearError?.();
    setAuthModalOpen(true);
  }, [clearError]);

  useBodyScrollLock(authModalOpen && !needsPasswordSetup);
  useFocusTrap(authModalOpen && !needsPasswordSetup, modalRef, { skipInitialFocus: true });
  useEscapeTopmost(authModalOpen && !needsPasswordSetup, closeAuthModal);

  // Focus email input cleanly when opening the modal (on desktop) or switching auth modes
  useEffect(() => {
    if (!authModalOpen || needsPasswordSetup) return;
    const id = window.setTimeout(() => {
      if (window.innerWidth >= 640) {
        emailInputRef.current?.focus({ preventScroll: true });
      }
    }, 120);
    return () => window.clearTimeout(id);
  }, [authModalOpen, needsPasswordSetup]);

  // Surface OAuth or Supabase callback auth errors automatically inside the modal
  useEffect(() => {
    if (authError && !needsPasswordSetup) {
      setAuthModalOpen(true);
    }
  }, [authError, needsPasswordSetup]);

  // Clear local banners when switching between password-setup and standard auth views
  useEffect(() => {
    setErrorMsg(null);
    setInfoMsg(null);
  }, [needsPasswordSetup]);

  useEffect(() => {
    if (needsPasswordSetup) return;
    let active = true;
    setStatsLoading(true);
    fetchPublicPrismStats()
      .then((data) => {
        if (active) setPublicStats(data);
      })
      .catch(() => {
        if (active) setPublicStats(null);
      })
      .finally(() => {
        if (active) setStatsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [needsPasswordSetup]);

  const handlePasswordSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    if (newPassword.length < 8) {
      setErrorMsg("Password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg("Passwords do not match.");
      return;
    }
    setBusy("password");
    try {
      const res = await updatePassword(newPassword);
      if (res.error) {
        setErrorMsg(res.error);
      } else {
        setNewPassword("");
        setConfirmPassword("");
      }
    } finally {
      setBusy(null);
    }
  };

  if (needsPasswordSetup) {
    const accountEmail = profile?.email ?? user?.email ?? null;
    return (
      <MotionConfig reducedMotion="user">
        <div className="prism-grid-bg relative min-h-screen text-bone flex items-center justify-center p-4 overflow-x-clip">
          <TacticalReticleBg />
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, ease: TACTICAL_EASE }}
            className="prism-ticks relative z-10 w-full max-w-md rounded-[10px] border border-white/[0.12] bg-surface p-6 sm:p-7 space-y-5 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-lg border border-white/12 bg-[#08090a] p-1.5 flex items-center justify-center shrink-0">
                  <PrismLogoMark className="w-full h-full" />
                </div>
                <div className="min-w-0">
                  <h1 className="text-lg font-bold tracking-[-0.04em] text-white leading-none">prism</h1>
                  <p className="text-xs text-[#9aa3b2] mt-1 leading-none truncate">
                    Packet Replay Intel &amp; Scrim Metrics
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void signOut()}
                className="min-h-[44px] h-11 sm:h-9 sm:min-h-0 px-3 rounded-md border border-white/10 text-sm sm:text-xs font-medium text-[#d4d8df] hover:text-white inline-flex items-center gap-1.5 shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            </div>

            <div className="rounded-lg border border-prism/25 bg-[#08090a] px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-slate-200">
              <KeyRound className="w-4 h-4 text-prism shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-medium text-white">Set your new password</div>
                <div className="text-[#9aa3b2]">
                  {accountEmail
                    ? `Create a password for ${accountEmail} so you can sign in directly next time.`
                    : "Choose a strong password for your PRISM account (minimum 8 characters)."}
                </div>
              </div>
            </div>

            <form onSubmit={(e) => void handlePasswordSetupSubmit(e)} className="space-y-3.5">
              <div className="space-y-1.5">
                <label htmlFor="prism-new-password" className="text-xs font-medium text-slate-200">
                  New password
                </label>
                <div className="relative">
                  <input
                    id="prism-new-password"
                    type={showNewPassword ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full min-h-[40px] h-10 rounded-md border border-white/12 bg-[#08090a] pl-3 pr-12 text-sm sm:text-xs text-slate-100 placeholder:text-[#8891a0] focus:outline-none focus:border-prism/60"
                  />
                  <button
                    type="button"
                    aria-label={showNewPassword ? "Hide new password" : "Show new password"}
                    onClick={() => setShowNewPassword((v) => !v)}
                    className="absolute right-0 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-[#9aa3b2] hover:text-bone"
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="prism-confirm-password" className="text-xs font-medium text-slate-200">
                  Confirm password
                </label>
                <div className="relative">
                  <input
                    id="prism-confirm-password"
                    type={showConfirmPassword ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your new password"
                    className="w-full min-h-[40px] h-10 rounded-md border border-white/12 bg-[#08090a] pl-3 pr-12 text-sm sm:text-xs text-slate-100 placeholder:text-[#8891a0] focus:outline-none focus:border-prism/60"
                  />
                  <button
                    type="button"
                    aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    className="absolute right-0 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-[#9aa3b2] hover:text-bone"
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200"
                >
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={busy !== null}
                className="w-full min-h-[40px] h-10 rounded-md bg-[#f4f5f7] hover:bg-white text-[#08090a] text-sm sm:text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                {busy === "password" ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <KeyRound className="w-4 h-4" />
                )}
                Save password
              </button>
            </form>

            <div className="space-y-1 text-center text-xs text-[#9aa3b2]">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  setErrorMsg(null);
                  clearPasswordSetup();
                }}
                className="min-h-[44px] px-4 rounded-md text-sm sm:text-xs text-[#d4d8df] hover:text-prism-soft transition-colors disabled:opacity-50 font-medium"
              >
                Skip for now
              </button>
              <p className="text-[11px] text-[#9aa3b2]">
                You can set or change your password later from the account menu.
              </p>
            </div>
          </motion.div>
        </div>
      </MotionConfig>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setShowResendEmail(false);
    clearError?.();

    if (mode === "forgot") {
      if (!email.trim()) {
        setErrorMsg("Enter your email address.");
        return;
      }
      setBusy("forgot");
      try {
        const res = await sendPasswordReset(email);
        if (res.error) {
          setErrorMsg(res.error);
        } else {
          setInfoMsg(
            "Password reset link sent. Check your inbox and open the link to set a new password.",
          );
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Failed to send reset link.");
      } finally {
        setBusy(null);
      }
      return;
    }

    if (!email.trim() || !password) {
      setErrorMsg("Enter your email and password.");
      return;
    }
    setBusy("email");
    try {
      if (mode === "signin") {
        const res = await signInWithEmail(email, password);
        if (res.error) setErrorMsg(res.error);
      } else {
        if (password.length < 8) {
          setErrorMsg("Password must be at least 8 characters.");
          return;
        }
        const res = await signUpWithEmail(email, password, displayName || email.split("@")[0]);
        if (res.error) {
          setErrorMsg(res.error);
        } else if (res.needsEmailConfirmation) {
          setPassword("");
          setShowResendEmail(Boolean(resendConfirmationEmail));
          setInfoMsg("Check your inbox to confirm your email address, then sign in.");
          setMode("signin");
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Authentication request failed.");
    } finally {
      setBusy(null);
    }
  };

  const handleResendConfirmation = async () => {
    if (!resendConfirmationEmail || !email.trim()) return;
    setErrorMsg(null);
    setBusy("resend");
    try {
      const res = await resendConfirmationEmail(email);
      if (res.error) setErrorMsg(res.error);
      else setInfoMsg("Confirmation email resent. Check your inbox and spam folder.");
    } finally {
      setBusy(null);
    }
  };

  const handleOAuth = async (provider: "discord" | "google") => {
    setErrorMsg(null);
    setInfoMsg(null);
    clearError?.();
    setBusy(provider);
    try {
      const res = await signInWithOAuth(provider);
      if (res.error) {
        setErrorMsg(res.error);
        setBusy(null);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to start sign-in.");
      setBusy(null);
    }
  };

  const activeError = errorMsg ?? authError;

  return (
    <MotionConfig reducedMotion="user">
      <div className="prism-grid-bg relative min-h-screen text-bone overflow-x-clip">
        <TacticalReticleBg />

        {/* Sticky Top Header with single primary Sign in trigger */}
        <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-canvas/85 backdrop-blur-md pt-[env(safe-area-inset-top)]">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 min-h-[56px] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-[6px] border border-white/12 bg-[#08090a] p-1 flex items-center justify-center shrink-0">
                <PrismLogoMark className="w-full h-full" />
              </div>
              <div className="flex items-baseline gap-2 min-w-0">
                <span className="text-sm font-bold tracking-[-0.04em] text-bone">prism</span>
                <span className="hidden sm:inline text-xs text-[#9aa3b2] truncate">
                  CODM replay intel
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {publicView === "landing" && (
                <>
                  <a
                    href="#preview"
                    className="hidden sm:inline-flex items-center min-h-[44px] sm:min-h-[36px] px-3 rounded-md text-xs text-ink-2 hover:text-bone transition-colors"
                  >
                    Live preview
                  </a>
                  <a
                    href="#how-it-works"
                    className="hidden sm:inline-flex items-center min-h-[44px] sm:min-h-[36px] px-3 rounded-md text-xs text-ink-2 hover:text-bone transition-colors"
                  >
                    How it works
                  </a>
                </>
              )}
              <button
                type="button"
                data-testid="landing-whats-new-btn"
                onClick={openPublicUpdates}
                aria-current={publicView === "updates" ? "page" : undefined}
                className={`inline-flex items-center gap-1.5 min-h-[40px] h-10 sm:h-9 sm:min-h-0 px-2.5 sm:px-3 rounded-md border text-xs font-medium transition-colors whitespace-nowrap ${
                  publicView === "updates"
                    ? "border-prism/45 bg-prism/12 text-prism"
                    : "border-white/[0.10] bg-surface/80 text-ink-2 hover:text-bone hover:border-white/[0.18]"
                }`}
              >
                <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-prism shrink-0" />
                <span>What&apos;s New</span>
              </button>
              <button
                ref={openBtnRef}
                type="button"
                onClick={() => openAuthModal("signin")}
                className="inline-flex items-center gap-1.5 min-h-[40px] h-10 sm:h-9 sm:min-h-0 px-3 sm:px-4 rounded-md border border-prism/45 bg-prism/12 hover:bg-prism/20 text-prism-hi text-sm sm:text-xs font-medium transition-colors whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign in
              </button>
            </div>
          </div>
        </header>

        <main className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 pt-7 pb-[max(4rem,env(safe-area-inset-bottom))] sm:pt-11 lg:pt-14 space-y-10 sm:space-y-14">
          {publicView === "updates" ? (
            <Suspense
              fallback={
                <div className="flex items-center justify-center min-h-[40vh] text-xs text-ink-2 gap-2">
                  <Loader2 className="w-4 h-4 text-prism animate-spin" />
                  <span>Loading updates...</span>
                </div>
              }
            >
              <UpdatesPage
                publicMode
                onBackToLanding={backToLanding}
                onRequireAuth={() => openAuthModal("signin")}
              />
            </Suspense>
          ) : (
            <>
          {/* Calm Product-First Hero */}
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, ease: TACTICAL_EASE }}
            className="space-y-5 max-w-3xl"
          >
            {isJoinIntent && (
              <div
                role="status"
                className="rounded-lg border border-prism/35 bg-prism/10 px-3.5 py-2.5 text-xs text-prism-hi flex flex-wrap items-center justify-between gap-2"
              >
                <span>Sign in or create an account to redeem your invite code and join your team.</span>
                <button
                  type="button"
                  onClick={() => openAuthModal("signin")}
                  className="min-h-[44px] sm:min-h-[32px] px-3 rounded-md bg-prism text-prism-ink text-sm sm:text-xs font-semibold hover:bg-prism-soft transition-colors"
                >
                  Open sign in
                </button>
              </div>
            )}

            <div className="space-y-3">
              <h1 className="text-3xl sm:text-5xl lg:text-[54px] font-bold tracking-[-0.035em] leading-[1.04] text-bone">
                Turn CODM replay files into{" "}
                <span className="text-prism">scrim intel</span>
              </h1>
              <p className="text-sm sm:text-base leading-relaxed text-ink-2 max-w-[58ch]">
                <strong className="text-bone font-semibold">PRISM</strong> (Packet Replay Intel &amp; Scrim Metrics) converts Call of Duty: Mobile{" "}
                <span className="font-mono text-bone">.bin</span> match files into top-down 2D replays, synced teammate POVs, and coach debrief sheets for Garena and Global teams.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <a
                href="#preview"
                className="inline-flex items-center justify-center gap-2 min-h-[40px] h-10 px-5 rounded-md bg-bone hover:bg-white text-canvas text-sm font-semibold transition-colors active:scale-[0.98]"
              >
                Watch live preview
                <ArrowDown className="w-4 h-4" />
              </a>
              <a
                href="#how-it-works"
                className="inline-flex items-center justify-center min-h-[40px] h-10 px-4 rounded-md border border-white/12 bg-surface/80 text-sm font-medium text-[#d4d8df] hover:text-bone hover:border-white/25 transition-colors"
              >
                How it works
              </a>
            </div>

            <div className="grid grid-cols-3 gap-3 sm:gap-5 pt-4 border-t border-white/[0.08] max-w-xl">
              <div className="min-w-0">
                <div className="text-[11px] text-[#9aa3b2]">Engine</div>
                <div className="font-mono text-[11px] sm:text-xs text-bone mt-1 whitespace-nowrap">
                  <span className="sm:hidden">60fps 2D</span>
                  <span className="hidden sm:inline">60fps 2D canvas</span>
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[11px] text-[#9aa3b2]">Access</div>
                <div className="font-mono text-[11px] sm:text-xs text-bone mt-1 whitespace-nowrap">
                  <span className="sm:hidden">Team-private</span>
                  <span className="hidden sm:inline">Private per team</span>
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[11px] text-[#9aa3b2]">Exports</div>
                <div className="font-mono text-[11px] sm:text-xs text-bone mt-1 whitespace-nowrap">
                  <span className="sm:hidden">PDF · PNG</span>
                  <span className="hidden sm:inline">PDF · PNG · Brief</span>
                </div>
              </div>
            </div>
          </motion.section>

          {/* Real Anonymized Takeoff P3 Live Replay Preview */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.06, ease: TACTICAL_EASE }}
            className="space-y-5"
          >
            <LandingReplayPreview />

            {/* Compact 3-column live stats strip on mobile & desktop */}
            <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
              <CountUpStat
                label="Replays imported"
                mobileLabel="Replays"
                value={publicStats?.replaysImported ?? null}
                loading={statsLoading}
                helper="Verified scrim maps"
              />
              <CountUpStat
                label="Teams registered"
                mobileLabel="Teams"
                value={publicStats?.teamsCount ?? null}
                loading={statsLoading}
                helper="Isolated workspaces"
              />
              <CountUpStat
                label="Players tracked"
                mobileLabel="Players"
                value={publicStats?.playersTracked ?? null}
                loading={statsLoading}
                helper="Non-bot players"
              />
            </div>

            <TeamMarquee teams={publicStats?.teams ?? []} loading={statsLoading} />
          </motion.div>

          {/* Feature Highlights */}
          <RevealBlock className="space-y-5">
            <div className="space-y-1">
              <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-bone">
                Everything your roster needs after a scrim block
              </h2>
              <p className="text-sm text-[#9aa3b2] max-w-[60ch]">
                Built for competitive CODM teams reviewing custom rooms on both phones and laptops.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[1.2fr_1fr_1fr] gap-4">
              <div className="rounded-lg border border-white/[0.09] bg-surface p-5 space-y-2">
                <Play className="w-4 h-4 text-prism" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-bone">2D tactical playback</h3>
                <p className="text-xs leading-relaxed text-[#b5bcc9]">
                  Scrub through smooth 2D top-down minimaps with live kill lines, utility paths, round control, and team rotation timings across mobile and desktop.
                </p>
              </div>

              <div className="rounded-lg border border-white/[0.09] bg-surface p-5 space-y-2">
                <Layers className="w-4 h-4 text-prism" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-bone">Multi-POV merging</h3>
                <p className="text-xs leading-relaxed text-[#b5bcc9]">
                  Upload multiple teammate <span className="font-mono text-bone">.bin</span> files and PRISM merges POVs automatically while flagging 0–0 draws and short lobbies.
                </p>
              </div>

              <div className="rounded-lg border border-white/[0.09] bg-surface p-5 space-y-2">
                <BarChart3 className="w-4 h-4 text-prism" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-bone">Scrim debriefs</h3>
                <p className="text-xs leading-relaxed text-[#b5bcc9]">
                  Track player IGNs, map win rates, and heatmaps across scrims, then export PDF briefs or PNG review sheets.
                </p>
              </div>
            </div>
          </RevealBlock>

          {/* How Joining Works */}
          <RevealBlock delay={0.05}>
            <div
              id="how-it-works"
              className="scroll-mt-20 rounded-[10px] border border-white/[0.09] bg-surface/80 p-5 sm:p-7 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-bone">
                  How joining works
                </h2>
                <button
                  type="button"
                  onClick={() => openAuthModal("signin")}
                  className="inline-flex items-center gap-1.5 min-h-[40px] h-10 sm:h-9 sm:min-h-0 px-4 rounded-md border border-prism/40 bg-prism/10 hover:bg-prism/20 text-prism-hi text-sm sm:text-xs font-medium transition-colors"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Sign in to get started
                </button>
              </div>

              <ol className="grid grid-cols-1 md:grid-cols-3 gap-4 list-none">
                <li className="rounded-lg border border-white/[0.07] bg-canvas/80 p-4 space-y-1.5">
                  <div className="text-sm font-semibold text-bone">1. Sign in</div>
                  <p className="text-xs leading-relaxed text-[#b5bcc9]">
                    Continue with Discord, Google, or email
                  </p>
                </li>
                <li className="rounded-lg border border-white/[0.07] bg-canvas/80 p-4 space-y-1.5">
                  <div className="text-sm font-semibold text-bone">2. Join your team</div>
                  <p className="text-xs leading-relaxed text-[#b5bcc9]">
                    Redeem your captain&apos;s invite code or search your team and apply for approval
                  </p>
                </li>
                <li className="rounded-lg border border-white/[0.07] bg-canvas/80 p-4 space-y-1.5">
                  <div className="text-sm font-semibold text-bone">3. Upload .bin &amp; review</div>
                  <p className="text-xs leading-relaxed text-[#b5bcc9]">
                    Import scrim replays, watch 2D reviews, and track team stats together
                  </p>
                </li>
              </ol>

              <p className="text-xs text-[#9aa3b2] pt-1">
                Don&apos;t see your team yet or need a workspace set up? Ask your captain or reach out to{" "}
                <a
                  href={VOID_PORTFOLIO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-prism hover:text-prism-soft underline underline-offset-2 transition-colors"
                >
                  void
                </a>
                .
              </p>
            </div>
          </RevealBlock>

          {/* Developer Footer + Non-Affiliation Notice */}
          <footer className="border-t border-white/[0.08] pt-6 space-y-4 text-xs text-[#9aa3b2]">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-1.5 flex-wrap justify-center">
                <span>Made with</span>
                <Heart className="w-3.5 h-3.5 text-opp fill-opp" aria-label="love" />
                <span>by</span>
                <a
                  href={VOID_PORTFOLIO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono font-semibold text-bone hover:text-prism transition-colors"
                >
                  void
                </a>
                <span className="text-white/20 px-1">·</span>
                <span className="font-mono text-[11px] font-semibold tracking-tight text-[#b5bcc9]">prism</span>
              </div>

              <div className="flex items-center gap-2">
                <a
                  href={VOID_PORTFOLIO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 min-h-[40px] h-10 sm:h-9 sm:min-h-0 px-4 rounded-md border border-white/12 bg-surface hover:border-prism/40 hover:text-bone text-sm sm:text-xs text-[#d4d8df] transition-colors"
                >
                  <span>Portfolio</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <a
                  href={VOID_GITHUB_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 min-h-[40px] h-10 sm:h-9 sm:min-h-0 px-4 rounded-md border border-white/12 bg-surface hover:border-prism/40 hover:text-bone text-sm sm:text-xs text-[#d4d8df] transition-colors"
                >
                  <span>GitHub</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
            <p className="text-[11px] text-[#9aa3b2] text-center sm:text-left">
              Independent community tool · Not affiliated with, endorsed by, or sponsored by Activision or Garena.
            </p>
          </footer>
            </>
          )}
        </main>

        {/* Obsidian Zero Auth Modal — centered dialog on sm+, bottom sheet on mobile */}
        <AnimatePresence>
          {authModalOpen && (
            <motion.div
              key="auth-modal-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={(e) => {
                if (e.target === e.currentTarget) closeAuthModal();
              }}
              className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            >
              <motion.div
                ref={modalRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="prism-auth-modal-title"
                initial={{ opacity: 0, y: 24, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 24, scale: 0.98 }}
                transition={{ duration: 0.2, ease: TACTICAL_EASE }}
                className="prism-ticks w-full sm:max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-[16px] sm:rounded-[12px] border-t border-x sm:border border-white/[0.14] bg-surface p-5 sm:p-7 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-7 space-y-5 shadow-2xl"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg border border-white/12 bg-[#08090a] p-1.5 flex items-center justify-center shrink-0">
                      <PrismLogoMark className="w-full h-full" />
                    </div>
                    <div className="min-w-0">
                      <h2
                        id="prism-auth-modal-title"
                        className="text-lg font-semibold tracking-tight text-white leading-tight"
                      >
                        {mode === "signin"
                          ? "Sign in to PRISM"
                          : mode === "signup"
                            ? "Create your account"
                            : "Reset password"}
                      </h2>
                      <p className="text-xs text-[#9aa3b2] mt-0.5 leading-snug">
                        {mode === "forgot"
                          ? "We'll email you a link to pick a new password"
                          : isJoinIntent
                            ? "Sign in to continue joining your team"
                            : "Enter with your team invite or apply inside"}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={closeAuthModal}
                    aria-label="Close sign in dialog"
                    className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 inline-flex items-center justify-center rounded-md text-[#9aa3b2] hover:text-bone transition-colors disabled:opacity-40 shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {mode !== "forgot" && (
                  <>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void handleOAuth("discord")}
                        className="min-h-[40px] h-10 rounded-md border border-white/12 bg-[#171a1f] hover:bg-[#1e2229] hover:border-white/25 text-sm sm:text-xs font-medium text-slate-100 flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                      >
                        {busy === "discord" ? (
                          <Loader2 className="w-4 h-4 animate-spin text-slate-300" />
                        ) : (
                          <DiscordBrandIcon className="w-4 h-4 shrink-0" />
                        )}
                        <span>Discord</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void handleOAuth("google")}
                        className="min-h-[40px] h-10 rounded-md border border-white/12 bg-[#171a1f] hover:bg-[#1e2229] hover:border-white/25 text-sm sm:text-xs font-medium text-slate-100 flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                      >
                        {busy === "google" ? (
                          <Loader2 className="w-4 h-4 animate-spin text-slate-300" />
                        ) : (
                          <GoogleBrandIcon className="w-4 h-4 shrink-0" />
                        )}
                        <span>Google</span>
                      </button>
                    </div>

                    {isIosStandalone && (
                      <p className="text-[11px] leading-snug text-[#9aa3b2] text-center">
                        On Home Screen app, use email login if Discord or Google opens in Safari.
                      </p>
                    )}

                    {isInAppWebView && (
                      <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] leading-snug text-amber-100 text-center">
                        Opening inside an in-app browser? Use email sign-in or open PRISM in Chrome/Safari if Google login is blocked.
                      </p>
                    )}

                    <div className="relative flex items-center">
                      <div className="flex-1 border-t border-white/10" />
                      <span className="px-3 text-[11px] text-[#9aa3b2]">or email</span>
                      <div className="flex-1 border-t border-white/10" />
                    </div>
                  </>
                )}

                <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
                  {mode === "forgot" && (
                    <p className="text-xs text-[#b5bcc9]">
                      Enter your account email and we&apos;ll send you a password reset link.
                    </p>
                  )}

                  {mode === "signup" && (
                    <div className="space-y-1.5">
                      <label htmlFor="prism-name" className="text-xs font-medium text-slate-200">
                        Player / IGN Name
                      </label>
                      <input
                        id="prism-name"
                        type="text"
                        autoComplete="name"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Your in-game name"
                        className="w-full min-h-[40px] h-10 rounded-md border border-white/12 bg-[#08090a] px-3 text-sm sm:text-xs text-slate-100 placeholder:text-[#8891a0] focus:outline-none focus:border-prism/60"
                      />
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label htmlFor="prism-email" className="text-xs font-medium text-slate-200">
                      Email
                    </label>
                    <input
                      ref={emailInputRef}
                      id="prism-email"
                      type="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@team.gg"
                      className="w-full min-h-[40px] h-10 rounded-md border border-white/12 bg-[#08090a] px-3 text-sm sm:text-xs text-slate-100 placeholder:text-[#8891a0] focus:outline-none focus:border-prism/60"
                    />
                  </div>

                  {mode !== "forgot" && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="prism-password" className="text-xs font-medium text-slate-200">
                          Password
                        </label>
                        {mode === "signin" && (
                          <button
                            type="button"
                            onClick={() => {
                              setMode("forgot");
                              setErrorMsg(null);
                              setInfoMsg(null);
                              clearError?.();
                            }}
                            className="min-h-[44px] -my-3 px-2 -mr-2 inline-flex items-center text-xs text-prism hover:text-prism-soft transition-colors"
                          >
                            Forgot password?
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <input
                          id="prism-password"
                          type={showPassword ? "text" : "password"}
                          autoComplete={mode === "signin" ? "current-password" : "new-password"}
                          minLength={mode === "signup" ? 8 : undefined}
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder={mode === "signup" ? "At least 8 characters" : "Enter password"}
                          className="w-full min-h-[40px] h-10 rounded-md border border-white/12 bg-[#08090a] pl-3 pr-12 text-sm sm:text-xs text-slate-100 placeholder:text-[#8891a0] focus:outline-none focus:border-prism/60"
                        />
                        <button
                          type="button"
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          onClick={() => setShowPassword((v) => !v)}
                          className="absolute right-0 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-[#9aa3b2] hover:text-bone"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      {mode === "signup" && (
                        <p className="text-[11px] text-[#9aa3b2]">
                          Use at least 8 characters.
                        </p>
                      )}
                    </div>
                  )}

                  {activeError && (
                    <div
                      role="alert"
                      className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200 flex items-start justify-between gap-2"
                    >
                      <span>{activeError}</span>
                      {authError && !errorMsg && clearError && (
                        <button
                          type="button"
                          aria-label="Dismiss error"
                          onClick={clearError}
                          className="shrink-0 p-1 -m-1 text-rose-200 hover:text-white"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                  {infoMsg && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="rounded-md border border-prism/30 bg-prism/10 px-3 py-2.5 text-xs text-prism-hi space-y-2"
                    >
                      <div>{infoMsg}</div>
                      {showResendEmail && resendConfirmationEmail && email.trim() && (
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => void handleResendConfirmation()}
                          className="min-h-[40px] h-10 sm:h-9 sm:min-h-0 px-3 rounded border border-prism/40 bg-prism/10 hover:bg-prism/20 text-sm sm:text-xs font-medium text-prism-hi transition-colors disabled:opacity-50"
                        >
                          {busy === "resend" ? "Sending…" : "Resend confirmation email"}
                        </button>
                      )}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy !== null}
                    className="w-full min-h-[40px] h-10 rounded-md bg-[#f4f5f7] hover:bg-white text-[#08090a] text-sm sm:text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                  >
                    {busy === "email" || busy === "forgot" ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : mode === "signin" ? (
                      <LogIn className="w-4 h-4" />
                    ) : mode === "forgot" ? (
                      <Mail className="w-4 h-4" />
                    ) : (
                      <UserPlus className="w-4 h-4" />
                    )}
                    {mode === "signin"
                      ? "Sign in to PRISM"
                      : mode === "forgot"
                        ? "Send reset link"
                        : "Create account"}
                  </button>
                </form>

                <div className="flex items-center justify-center text-xs text-[#b5bcc9]">
                  <button
                    type="button"
                    onClick={() => {
                      setMode((m) => (m === "signin" ? "signup" : "signin"));
                      setErrorMsg(null);
                      setInfoMsg(null);
                      setShowResendEmail(false);
                      clearError?.();
                    }}
                    className="min-h-[44px] px-3 rounded-md hover:text-prism-soft transition-colors text-center text-sm sm:text-xs"
                  >
                    {mode === "signin"
                      ? "Need an account? Sign up to redeem a code or apply"
                      : mode === "forgot"
                        ? "Back to sign in"
                        : "Already have an account? Sign in"}
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
};
