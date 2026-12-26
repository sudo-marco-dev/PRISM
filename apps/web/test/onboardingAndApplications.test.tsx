import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BinImportGuide } from "../src/components/BinImportGuide";
import { CountUpStat } from "../src/components/CountUpStat";
import { TeamDirectoryPanel } from "../src/components/TeamDirectoryPanel";
import { AuthGatePage } from "../src/pages/AuthGatePage";
import { JoinTeamPage } from "../src/pages/JoinTeamPage";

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

const mockFetchPublicStats = vi.fn();
const mockFetchTeamDirectory = vi.fn();
const mockFetchMyApps = vi.fn();
const mockSubmitApp = vi.fn();
const mockCancelApp = vi.fn();
const mockRefreshAuth = vi.fn(async () => {});
let mockAuthError: string | null = null;
let mockAuthProfile: {
  id: string;
  displayName: string;
  email: string;
  isPlatformAdmin: boolean;
} | null = { id: "u-1", displayName: "TestIGN", email: "test@team.gg", isPlatformAdmin: false };

vi.mock("motion/react", async () => {
  const actual = await vi.importActual<typeof import("motion/react")>("motion/react");
  return {
    ...actual,
    useReducedMotion: () => true,
  };
});

vi.mock("../src/context/AuthContext", () => ({
  useAuth: () => ({
    authEnabled: true,
    loading: false,
    session: null,
    user: null,
    profile: mockAuthProfile,
    teams: [],
    activeTeam: null,
    error: mockAuthError,
    clearError: vi.fn(),
    needsPasswordSetup: false,
    clearPasswordSetup: vi.fn(),
    setActiveTeam: vi.fn(),
    refreshAuth: mockRefreshAuth,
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
    fetchPublicPrismStats: (...args: unknown[]) => mockFetchPublicStats(...args),
    fetchTeamDirectory: (...args: unknown[]) => mockFetchTeamDirectory(...args),
    fetchMyTeamApplications: (...args: unknown[]) => mockFetchMyApps(...args),
    submitTeamApplication: (...args: unknown[]) => mockSubmitApp(...args),
    cancelTeamApplication: (...args: unknown[]) => mockCancelApp(...args),
  };
});

describe("Onboarding page, CountUpStat, JoinTeamPage, BinImportGuide, and TeamDirectoryPanel", () => {
  beforeEach(() => {
    mockFetchPublicStats.mockReset();
    mockFetchTeamDirectory.mockReset();
    mockFetchMyApps.mockReset();
    mockSubmitApp.mockReset();
    mockCancelApp.mockReset();
    mockRefreshAuth.mockClear();
    mockAuthError = null;
    mockAuthProfile = {
      id: "u-1",
      displayName: "TestIGN",
      email: "test@team.gg",
      isPlatformAdmin: false,
    };
    window.history.replaceState({}, "", "/");
  });

  it("renders onboarding hero, product preview tabs, password toggle, live stats, non-repeating 2-team roster, OAuth icons, and void credit links", async () => {
    mockFetchPublicStats.mockResolvedValue({
      replaysImported: 42,
      teamsCount: 3,
      playersTracked: 128,
      teams: [
        { name: "Nerius Main 5", clanTag: "NER", logoUrl: null },
        { name: "Lumi Squad", clanTag: "LUMI", logoUrl: null },
      ],
      updatedAt: "2026-12-23T17:55:00.000Z",
    });

    render(<AuthGatePage />);

    expect(screen.getByText(/Packet Replay Intel/i)).toBeInTheDocument();
    expect(screen.getByText(/How joining works/i)).toBeInTheDocument();
    expect(screen.getByText(/Sample preview · Standoff Hardpoint/i)).toBeInTheDocument();
    expect(screen.getByText(/Not affiliated with/i)).toBeInTheDocument();

    // Switch product preview tab
    fireEvent.click(screen.getByRole("tab", { name: /Debrief sheet/i }));
    expect(screen.getByText("250 – 218")).toBeInTheDocument();

    // Password show/hide toggle works
    const pwInput = screen.getByLabelText("Password");
    expect(pwInput).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(pwInput).toHaveAttribute("type", "text");

    await waitFor(() => {
      expect(screen.getByText("42")).toBeInTheDocument();
      expect(screen.getByText("3")).toBeInTheDocument();
      expect(screen.getByText("128")).toBeInTheDocument();
    });
    // Fewer than 5 teams renders once (no awkward marquee duplication)
    expect(screen.getAllByText("Nerius Main 5")).toHaveLength(1);

    // OAuth buttons contain SVG brand logos
    const discordBtn = screen.getByRole("button", { name: "Discord" });
    const googleBtn = screen.getByRole("button", { name: "Google" });
    expect(discordBtn.querySelector("svg")).not.toBeNull();
    expect(googleBtn.querySelector("svg")).not.toBeNull();

    // Developer credit links to both portfolio and GitHub, without real first name
    const portfolioLinks = screen
      .getAllByRole("link", { name: /void|Portfolio/i })
      .filter((el) => el.getAttribute("href") === "https://void-builds.vercel.app/");
    expect(portfolioLinks.length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /GitHub/i })).toHaveAttribute(
      "href",
      "https://github.com/sudo-marco-dev",
    );
    expect(screen.queryByText(/Marco/i)).not.toBeInTheDocument();
  });

  it("shows explicit join context banner when visiting /join unauthenticated", () => {
    window.history.replaceState({}, "", "/join");
    mockFetchPublicStats.mockResolvedValue({
      replaysImported: 0,
      teamsCount: 0,
      playersTracked: 0,
      teams: [],
      updatedAt: "2026-12-23T17:55:00.000Z",
    });

    render(<AuthGatePage />);
    expect(
      screen.getByText(/redeem your invite code and join your team/i),
    ).toBeInTheDocument();
  });

  it("renders error banner and Retry button in JoinTeamPage when AuthContext.error is set and profile is null", () => {
    mockAuthError = "Network request failed";
    mockAuthProfile = null;

    render(<JoinTeamPage />);
    expect(screen.getByRole("alert")).toHaveTextContent("Network request failed");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(mockRefreshAuth).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Signed in as ")).not.toBeInTheDocument();
  });

  it("shows accurate 25 MB limit and Shizuku official link in BinImportGuide", () => {
    render(<BinImportGuide />);
    expect(screen.getByText(/25 MB/i)).toBeInTheDocument();
    expect(screen.queryByText(/Max 50 MB/i)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Shizuku/i })).toHaveAttribute(
      "href",
      "https://shizuku.rikka.app/",
    );
    expect(screen.queryByText(/on the left/i)).not.toBeInTheDocument();
  });

  it("renders em-dash fallback when public stats fail", () => {
    render(<CountUpStat label="Teams Registered" value={null} loading={false} />);
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("displays team captains, shows submit errors inside modal, and submits application in TeamDirectoryPanel", async () => {
    mockFetchTeamDirectory.mockResolvedValue({
      teams: [
        {
          teamId: "team-1",
          name: "Nerius Main 5",
          slug: "nerius-main-5",
          clanTag: "NER",
          memberCount: 5,
          captainNames: ["void (prism dev)"],
          myRole: null,
          myApplication: null,
        },
      ],
    });
    mockFetchMyApps.mockResolvedValue({ applications: [] });
    mockSubmitApp.mockRejectedValueOnce(new Error("Already applied"));
    mockSubmitApp.mockResolvedValueOnce({
      application: {
        id: "app-1",
        teamId: "team-1",
        teamName: "Nerius Main 5",
        teamSlug: "nerius-main-5",
        teamClanTag: "NER",
        ign: "TestIGN",
        requestedRole: "player",
        note: "Main SMG",
        status: "pending",
        grantedRole: null,
        decisionNote: null,
        createdAt: "2026-12-23T17:55:00.000Z",
        reviewedAt: null,
      },
    });

    render(<TeamDirectoryPanel />);

    await waitFor(() => {
      expect(screen.getByText("Nerius Main 5")).toBeInTheDocument();
    });
    expect(screen.getByText("void (prism dev)")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    fireEvent.change(screen.getByLabelText(/Short note/i), { target: { value: "Main SMG" } });
    fireEvent.click(screen.getByRole("button", { name: /Submit application/i }));

    // Verify error renders INSIDE the modal dialog (above backdrop)
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => {
      expect(within(dialog).getByRole("alert")).toHaveTextContent("Already applied");
    });

    fireEvent.click(within(dialog).getByRole("button", { name: /Submit application/i }));
    await waitFor(() => {
      expect(mockSubmitApp).toHaveBeenCalledWith("team-1", {
        ign: "TestIGN",
        requestedRole: "player",
        note: "Main SMG",
      });
    });
  });
});
