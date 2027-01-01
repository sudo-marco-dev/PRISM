// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DiscordWebhookManager } from "../src/components/DiscordWebhookManager";
import { ResultsWebhookModal } from "../src/components/ResultsWebhookModal";
import {
  DEFAULT_RESULTS_HEADER_TEMPLATE,
  type PrepareDiscordResultsResponse,
  type ResultsMatchScoreboard,
} from "../src/lib/cloudApi";

function makePlayer(uid: string, ign: string, team: 0 | 1, score: number) {
  return {
    playerUid: uid,
    ign,
    team,
    isBot: false,
    isSpectator: false,
    kills: 28,
    deaths: 18,
    assists: 9,
    score,
    damage: 3400,
    objectiveTicks: 60,
    hillTimeSec: 65,
    firstBloods: 2,
    matchRating: 1.24,
    clan: null,
  };
}

function makeScoreboard(opts: {
  matchId: string;
  mapName: string;
  mode: string;
  recordedAt: number;
  finalScore: [number, number];
  oppPrefix: string;
  oppUidPrefix: string;
  alreadyPostedAt?: string | null;
}): ResultsMatchScoreboard {
  return {
    matchId: opts.matchId,
    scrimId: null,
    scrimName: null,
    scrimOpponent: null,
    mapName: opts.mapName,
    mode: opts.mode,
    recordedAt: opts.recordedAt,
    durationMs: 420_000,
    focusTeam: 0,
    finalScore: opts.finalScore,
    alreadyPostedAt: opts.alreadyPostedAt ?? null,
    players: [
      makePlayer("us-1", "AE zyor", 0, 5600),
      makePlayer("us-2", "AE kaizu", 0, 4800),
      makePlayer(`${opts.oppUidPrefix}-1`, `${opts.oppPrefix} Ace`, 1, 5100),
      makePlayer(`${opts.oppUidPrefix}-2`, `${opts.oppPrefix} Flex`, 1, 4400),
    ],
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("DiscordWebhookManager 2-slot UI", () => {
  it("switches to Scrim Results tab, renders live header preview, and saves results webhook with thread_id", async () => {
    const putBodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url.endsWith("/discord-webhook") && method === "GET") {
          return new Response(
            JSON.stringify({
              configured: true,
              maskedUrl: "https://discord.com/api/webhooks/1111…2222/••••••abcd",
              autoPostImports: false,
              resultsConfigured: false,
              resultsMaskedUrl: null,
              resultsAutoPost: false,
              resultsTemplate: DEFAULT_RESULTS_HEADER_TEMPLATE,
              resultsDefaultTier: null,
              updatedAt: null,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.endsWith("/discord-webhook") && method === "PUT") {
          putBodies.push(JSON.parse(String(init?.body ?? "{}")));
          return new Response(
            JSON.stringify({
              configured: true,
              maskedUrl: "https://discord.com/api/webhooks/1111…2222/••••••abcd",
              autoPostImports: false,
              resultsConfigured: true,
              resultsMaskedUrl:
                "https://discord.com/api/webhooks/9999…8888/••••••zzzz?thread_id=123456789012345678",
              resultsAutoPost: true,
              resultsTemplate: DEFAULT_RESULTS_HEADER_TEMPLATE,
              resultsDefaultTier: "c/thbt",
              updatedAt: new Date().toISOString(),
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    render(<DiscordWebhookManager teamId="team-1" />);

    // Expand accordion
    fireEvent.click(await screen.findByRole("button", { name: /Discord Webhooks/i }));

    // Switch to Scrim Results tab
    fireEvent.click(screen.getByTestId("discord-tab-results"));

    const urlInput = screen.getByTestId("discord-results-url-input");
    const tierInput = screen.getByTestId("discord-results-tier-input");
    const autoToggle = screen.getByTestId("discord-results-autopost-toggle");

    fireEvent.change(urlInput, {
      target: {
        value:
          "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789?thread_id=987654321098765432",
      },
    });
    fireEvent.change(tierInput, { target: { value: "c/thbt" } });
    fireEvent.click(autoToggle);
    fireEvent.click(screen.getByTestId("discord-results-save-btn"));

    await waitFor(() => {
      expect(putBodies).toHaveLength(1);
    });
    expect(putBodies[0]).toMatchObject({
      resultsAutoPost: true,
      resultsDefaultTier: "c/thbt",
    });
    expect(await screen.findByTestId("discord-results-test-btn")).toBeTruthy();
  });
});

describe("ResultsWebhookModal Smart Review UI", () => {
  it("renders auto-split same-night Opponent Series tabs, switches format presets, and enforces duplicate-post guard", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      font: "",
      textAlign: "left",
      textBaseline: "alphabetic",
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      roundRect: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      fillText: vi.fn(),
      clip: vi.fn(),
      drawImage: vi.fn(),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      measureText: vi.fn((s: string) => ({ width: s.length * 7 })),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
      "data:image/png;base64,iVBORw0KGgo=",
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb) => {
      cb(new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], { type: "image/png" }));
    });

    const t9pm = new Date(2026, 11, 10, 21, 0).getTime();
    const t10pm = new Date(2026, 11, 10, 22, 0).getTime();

    const prepared: PrepareDiscordResultsResponse = {
      teamName: "NERIOUS",
      teamLogoUrl: null,
      resultsConfig: {
        configured: true,
        maskedUrl: "https://discord.com/api/webhooks/1234…5678/••••••abcd?thread_id=111222333444555666",
        autoPost: false,
        template: DEFAULT_RESULTS_HEADER_TEMPLATE,
        defaultTier: "c/thbt",
      },
      postedMatchIds: ["m1"],
      matches: [
        makeScoreboard({
          matchId: "m1",
          mapName: "Summit",
          mode: "hardpoint",
          recordedAt: t9pm,
          finalScore: [250, 201],
          oppPrefix: "AURA",
          oppUidPrefix: "aura",
          alreadyPostedAt: "2026-12-10T14:00:00Z",
        }),
        makeScoreboard({
          matchId: "m2",
          mapName: "Raid",
          mode: "control",
          recordedAt: t9pm + 10 * 60_000,
          finalScore: [3, 1],
          oppPrefix: "AURA",
          oppUidPrefix: "aura",
        }),
        makeScoreboard({
          matchId: "m3",
          mapName: "Standoff",
          mode: "snd",
          recordedAt: t10pm,
          finalScore: [6, 4],
          oppPrefix: "ONG",
          oppUidPrefix: "ong",
        }),
      ],
    };

    render(
      <ResultsWebhookModal
        open
        teamId="team-1"
        prepared={prepared}
        onClose={vi.fn()}
      />,
    );

    // Both same-night opponent series tabs should render
    const tabs = await screen.findAllByRole("tab");
    expect(tabs).toHaveLength(2);

    // Series 1 contains already-posted m1 -> warning shown and Post button disabled until force-repost checked
    expect(screen.getByTestId("results-duplicate-warning")).toBeTruthy();
    const postBtn = screen.getByTestId("results-post-active-btn") as HTMLButtonElement;
    expect(postBtn.disabled).toBe(true);

    // Clicking PlayAll format preset updates live header preview
    fireEvent.click(screen.getByTestId("format-preset-PlayAll"));
    expect(screen.getByTestId("results-header-preview").textContent).toContain("PlayAll");
    expect(screen.getByTestId("results-header-preview").textContent).toContain("c/thbt");
    expect(screen.getByTestId("results-header-preview").textContent).toContain("2-0");

    // Checking force-repost unlocks the Post button
    fireEvent.click(screen.getByTestId("results-force-repost-checkbox"));
    expect(postBtn.disabled).toBe(false);

    // Switching to Series 2 (10PM vs ONG) clears duplicate warning and shows 1-0
    fireEvent.click(tabs[1]);
    expect(screen.queryByTestId("results-duplicate-warning")).toBeNull();
    expect(screen.getByTestId("results-header-preview").textContent).toContain("ONG");
    expect(screen.getByTestId("results-header-preview").textContent).toContain("1-0");
  });
});
