// @vitest-environment jsdom
import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReleaseFeatureDiagram } from "../src/components/ReleaseFeatureDiagram";
import { ReleaseSpotlightModal } from "../src/components/ReleaseSpotlightModal";
import {
  LATEST_RELEASE,
  PRISM_RELEASES,
  SEEN_RELEASE_STORAGE_KEY,
  getLastSeenReleaseId,
  hasUnseenUpdates,
  markReleaseSeen,
  shouldAutoShowSpotlight,
  type ReleaseActionTarget,
  type ReleaseCategory,
  type ReleaseStatsSubTab,
} from "../src/data/releases";
import { AuthGatePage } from "../src/pages/AuthGatePage";
import { UpdatesPage } from "../src/pages/UpdatesPage";

if (typeof globalThis.IntersectionObserver === "undefined") {
  globalThis.IntersectionObserver = class IntersectionObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  } as unknown as typeof globalThis.IntersectionObserver;
}

vi.mock("motion/react", async () => {
  const actual = await vi.importActual<typeof import("motion/react")>("motion/react");
  return {
    ...actual,
    useReducedMotion: () => true,
  };
});

vi.mock("../src/components/LandingReplayPreview", () => ({
  LandingReplayPreview: () => (
    <section aria-label="Live sample replay preview">
      <div>Live sample · Takeoff Hardpoint P3</div>
    </section>
  ),
}));

vi.mock("../src/context/AuthContext", () => ({
  useAuth: () => ({
    authEnabled: true,
    loading: false,
    session: null,
    user: null,
    profile: null,
    teams: [],
    activeTeam: null,
    error: null,
    clearError: vi.fn(),
    needsPasswordSetup: false,
    clearPasswordSetup: vi.fn(),
    setActiveTeam: vi.fn(),
    refreshAuth: vi.fn(async () => {}),
    signInWithEmail: vi.fn(async () => ({ error: null })),
    signUpWithEmail: vi.fn(async () => ({ error: null, needsEmailConfirmation: false })),
    sendPasswordReset: vi.fn(async () => ({ error: null })),
    updatePassword: vi.fn(async () => ({ error: null })),
    signInWithOAuth: vi.fn(async () => ({ error: null })),
    signOut: vi.fn(async () => {}),
    redeemInviteCode: vi.fn(async () => ({ error: null })),
    createTeamAsAdmin: vi.fn(async () => ({ error: null })),
  }),
}));

vi.mock("../src/lib/cloudApi", async () => {
  const actual = await vi.importActual<typeof import("../src/lib/cloudApi")>("../src/lib/cloudApi");
  return {
    ...actual,
    fetchPublicPrismStats: vi.fn(async () => ({
      replaysImported: 42,
      teamsCount: 3,
      playersTracked: 128,
      teams: [{ name: "Alpha Five", logoUrl: null }],
      updatedAt: "2027-01-01T00:00:00.000Z",
    })),
  };
});

const VALID_CATEGORIES = new Set<ReleaseCategory>(["replay", "analytics", "strategy", "fixes"]);
const VALID_STATS_TABS = new Set<ReleaseStatsSubTab>([
  "overview",
  "synergy",
  "heatmaps",
  "profile",
  "utility",
  "spawns",
  "scouting",
  "veto",
]);
const VALID_STANDARD_VIEWS = new Set(["playbook", "debrief", "library", "team"]);

function isValidTarget(target: ReleaseActionTarget): boolean {
  if (target.view === "replay") {
    return (
      target.replayTabMode === undefined ||
      target.replayTabMode === "replay" ||
      target.replayTabMode === "analysis"
    );
  }
  if (target.view === "stats") {
    const tabOk = target.statsTab === undefined || VALID_STATS_TABS.has(target.statsTab);
    const spawnOk =
      target.spawnView === undefined ||
      target.spawnView === "clusters" ||
      target.spawnView === "lab";
    return tabOk && spawnOk;
  }
  return VALID_STANDARD_VIEWS.has(target.view);
}

describe("PRISM Updates Board", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState({}, "", "/");
    window.scrollTo = vi.fn();
  });

  describe("PRISM_RELEASES data integrity", () => {
    it("is non-empty with unique release IDs, unique feature IDs, valid categories/targets, and flagship shipped features", () => {
      expect(PRISM_RELEASES.length).toBeGreaterThan(0);
      expect(LATEST_RELEASE).toBe(PRISM_RELEASES[0]);

      const releaseIds = new Set<string>();
      const featureIds = new Set<string>();

      for (const release of PRISM_RELEASES) {
        expect(release.id.trim().length).toBeGreaterThan(0);
        expect(releaseIds.has(release.id)).toBe(false);
        releaseIds.add(release.id);

        expect(release.features.length).toBeGreaterThan(0);
        for (const feature of release.features) {
          expect(feature.id.trim().length).toBeGreaterThan(0);
          expect(featureIds.has(feature.id)).toBe(false);
          featureIds.add(feature.id);

          expect(VALID_CATEGORIES.has(feature.category)).toBe(true);
          expect(isValidTarget(feature.target)).toBe(true);
          expect(feature.title.trim().length).toBeGreaterThan(0);
          expect(feature.summary.trim().length).toBeGreaterThan(0);
          expect(feature.whereToFind.trim().length).toBeGreaterThan(0);
          expect(feature.ctaLabel.trim().length).toBeGreaterThan(0);
        }
      }

      for (const requiredId of [
        "results-webhook",
        "strat-vs-reality",
        "spawn-flip-lab",
        "scout-cards",
        "veto-strategist",
      ]) {
        expect(featureIds.has(requiredId)).toBe(true);
      }

      const spotlightCount = LATEST_RELEASE.features.filter((f) => f.spotlight).length;
      expect(spotlightCount).toBe(4);
    });

    it("renders an accessible decorative SVG diagram for every feature diagramKey", () => {
      const seenKeys = new Set(
        PRISM_RELEASES.flatMap((r) => r.features.map((f) => f.diagramKey)),
      );
      expect(seenKeys.size).toBeGreaterThanOrEqual(16);

      for (const key of seenKeys) {
        const { container, unmount } = render(<ReleaseFeatureDiagram diagramKey={key} />);
        const svg = container.querySelector("svg");
        expect(svg).not.toBeNull();
        expect(svg).toHaveAttribute("viewBox", "0 0 240 120");
        expect(svg).toHaveAttribute("aria-hidden", "true");
        unmount();
      }
    });
  });

  describe("Persistence helpers", () => {
    it("tracks unseen updates and spotlight eligibility cleanly via localStorage", () => {
      expect(getLastSeenReleaseId()).toBeNull();
      expect(hasUnseenUpdates()).toBe(true);
      expect(shouldAutoShowSpotlight()).toBe(Boolean(LATEST_RELEASE.isMajor));

      markReleaseSeen();
      expect(getLastSeenReleaseId()).toBe(LATEST_RELEASE.id);
      expect(window.localStorage.getItem(SEEN_RELEASE_STORAGE_KEY)).toBe(LATEST_RELEASE.id);
      expect(hasUnseenUpdates()).toBe(false);
      expect(shouldAutoShowSpotlight()).toBe(false);

      // Older release seen -> latest release is still unseen
      markReleaseSeen("v2.5");
      expect(getLastSeenReleaseId()).toBe("v2.5");
      expect(hasUnseenUpdates()).toBe(true);
      expect(shouldAutoShowSpotlight()).toBe(true);
    });
  });

  describe("<UpdatesPage />", () => {
    it("renders v3.0 Spotlight, auto-marks release seen when signed in, and invokes onMarkedSeen", () => {
      const onMarkedSeen = vi.fn();
      const onNavigateTarget = vi.fn();

      render(<UpdatesPage onMarkedSeen={onMarkedSeen} onNavigateTarget={onNavigateTarget} />);

      expect(screen.getByTestId("updates-page")).toBeInTheDocument();
      expect(screen.getByText(`LATEST · ${LATEST_RELEASE.version}`)).toBeInTheDocument();
      expect(screen.getAllByText(LATEST_RELEASE.codename).length).toBeGreaterThanOrEqual(1);

      expect(onMarkedSeen).toHaveBeenCalledTimes(1);
      expect(getLastSeenReleaseId()).toBe(LATEST_RELEASE.id);
      expect(hasUnseenUpdates()).toBe(false);
    });

    it("filters by category and keyword search, shows empty state, and resets filters", () => {
      render(<UpdatesPage />);

      // Filter by Strategy
      fireEvent.click(screen.getByTestId("updates-filter-strategy"));
      expect(screen.getByTestId("updates-filter-strategy")).toHaveAttribute("aria-selected", "true");
      expect(screen.getByTestId("updates-cta-veto-strategist")).toBeInTheDocument();
      expect(screen.queryByTestId("updates-cta-map-alignment-13")).not.toBeInTheDocument();

      // Filter by Fixes
      fireEvent.click(screen.getByTestId("updates-filter-fixes"));
      expect(screen.getByTestId("updates-cta-map-alignment-13")).toBeInTheDocument();
      expect(screen.queryByTestId("updates-cta-veto-strategist")).not.toBeInTheDocument();

      // Back to All + keyword "OBS"
      fireEvent.click(screen.getByTestId("updates-filter-all"));
      const searchInput = screen.getByTestId("updates-search-input");
      fireEvent.change(searchInput, { target: { value: "OBS" } });
      expect(screen.getByTestId("updates-cta-caster-radar")).toBeInTheDocument();
      expect(screen.queryByTestId("updates-cta-veto-strategist")).not.toBeInTheDocument();

      // Keyword "Webhook"
      fireEvent.change(searchInput, { target: { value: "Webhook" } });
      expect(screen.getByTestId("updates-timeline-cta-results-webhook")).toBeInTheDocument();
      expect(screen.queryByTestId("updates-cta-caster-radar")).not.toBeInTheDocument();

      // Empty state + Reset filters
      fireEvent.change(searchInput, { target: { value: "zzzz-no-match-999" } });
      expect(screen.getByText(/No updates match your filters/i)).toBeInTheDocument();
      const resetButtons = screen.getAllByRole("button", { name: /Reset filters/i });
      fireEvent.click(resetButtons[resetButtons.length - 1]);

      expect(searchInput).toHaveValue("");
      expect(screen.getByTestId("updates-filter-all")).toHaveAttribute("aria-selected", "true");
      expect(screen.getByTestId("updates-cta-veto-strategist")).toBeInTheDocument();
      expect(screen.getByTestId("updates-cta-caster-radar")).toBeInTheDocument();
    });

    it("triggers onNavigateTarget with exact deep-link payload when signed in", () => {
      const onNavigateTarget = vi.fn();
      render(<UpdatesPage onNavigateTarget={onNavigateTarget} />);

      fireEvent.click(screen.getByTestId("updates-cta-spawn-flip-lab"));
      expect(onNavigateTarget).toHaveBeenCalledWith({
        view: "stats",
        statsTab: "spawns",
        spawnView: "lab",
      });

      fireEvent.click(screen.getByTestId("updates-cta-results-webhook"));
      expect(onNavigateTarget).toHaveBeenCalledWith({ view: "team" });

      fireEvent.click(screen.getByTestId("updates-cta-ult-tempo"));
      expect(onNavigateTarget).toHaveBeenCalledWith({
        view: "replay",
        replayTabMode: "analysis",
      });
    });

    it("in publicMode triggers onRequireAuth, does NOT mark release seen, and exposes Back to PRISM", () => {
      const onRequireAuth = vi.fn();
      const onNavigateTarget = vi.fn();
      const onMarkedSeen = vi.fn();
      const onBackToLanding = vi.fn();

      render(
        <UpdatesPage
          publicMode
          onRequireAuth={onRequireAuth}
          onNavigateTarget={onNavigateTarget}
          onMarkedSeen={onMarkedSeen}
          onBackToLanding={onBackToLanding}
        />,
      );

      expect(getLastSeenReleaseId()).toBeNull();
      expect(hasUnseenUpdates()).toBe(true);
      expect(onMarkedSeen).not.toHaveBeenCalled();

      const spawnCta = screen.getByTestId("updates-cta-spawn-flip-lab");
      expect(spawnCta).toHaveTextContent("Sign in to Try");
      fireEvent.click(spawnCta);
      expect(onRequireAuth).toHaveBeenCalledTimes(1);
      expect(onNavigateTarget).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: /Back to PRISM/i }));
      expect(onBackToLanding).toHaveBeenCalledTimes(1);
    });
  });

  describe("<ReleaseSpotlightModal />", () => {
    it("renders when open, marks seen and calls onDismiss on Got it", () => {
      const onDismiss = vi.fn();
      const onExploreAll = vi.fn();

      const { rerender } = render(
        <ReleaseSpotlightModal open={false} onDismiss={onDismiss} onExploreAll={onExploreAll} />,
      );
      expect(screen.queryByTestId("release-spotlight-modal")).not.toBeInTheDocument();

      rerender(
        <ReleaseSpotlightModal open={true} onDismiss={onDismiss} onExploreAll={onExploreAll} />,
      );
      const modal = screen.getByTestId("release-spotlight-modal");
      expect(modal).toBeInTheDocument();
      expect(within(modal).getByText(`WHAT'S NEW · ${LATEST_RELEASE.version}`)).toBeInTheDocument();

      fireEvent.click(screen.getByTestId("spotlight-dismiss-btn"));
      expect(getLastSeenReleaseId()).toBe(LATEST_RELEASE.id);
      expect(hasUnseenUpdates()).toBe(false);
      expect(onDismiss).toHaveBeenCalledTimes(1);
      expect(onExploreAll).not.toHaveBeenCalled();
    });

    it("marks seen and calls onExploreAll on Explore All Updates", () => {
      const onDismiss = vi.fn();
      const onExploreAll = vi.fn();

      render(
        <ReleaseSpotlightModal open={true} onDismiss={onDismiss} onExploreAll={onExploreAll} />,
      );

      fireEvent.click(screen.getByTestId("spotlight-explore-btn"));
      expect(getLastSeenReleaseId()).toBe(LATEST_RELEASE.id);
      expect(hasUnseenUpdates()).toBe(false);
      expect(onExploreAll).toHaveBeenCalledTimes(1);
      expect(onDismiss).not.toHaveBeenCalled();
    });
  });

  describe("AuthGatePage public /updates integration", () => {
    it("opens public UpdatesPage via landing-whats-new-btn without login and opens Sign-In modal on feature CTA", async () => {
      render(<AuthGatePage />);

      const whatsNewBtn = screen.getByTestId("landing-whats-new-btn");
      expect(whatsNewBtn).toBeInTheDocument();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

      fireEvent.click(whatsNewBtn);

      const updatesPage = await screen.findByTestId("updates-page");
      expect(updatesPage).toBeInTheDocument();
      expect(window.location.pathname).toBe("/updates");
      expect(getLastSeenReleaseId()).toBeNull();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

      // Clicking a feature CTA in public mode opens the Sign-In modal
      fireEvent.click(screen.getByTestId("updates-cta-spawn-flip-lab"));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByLabelText("Password")).toBeInTheDocument();

      // Close modal cleanly and return to landing
      fireEvent.click(within(dialog).getByRole("button", { name: "Close sign in dialog" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: /Back to PRISM/i }));
      expect(window.location.pathname).toBe("/");
      expect(screen.queryByTestId("updates-page")).not.toBeInTheDocument();
    });
  });
});
