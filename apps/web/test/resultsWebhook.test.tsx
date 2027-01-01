import { describe, expect, it, vi } from "vitest";
import {
  CloudHttpError,
  DEFAULT_RESULTS_HEADER_TEMPLATE,
  fetchTeamDiscordResultsHistory,
  postTeamDiscordResultsMultipart,
  prepareTeamDiscordResults,
  testTeamResultsWebhook,
  type ResultsMatchPlayerRow,
  type ResultsMatchScoreboard,
} from "../src/lib/cloudApi";
import {
  groupMatchesByOpponentSeries,
  inferOpponentFromMatch,
  inferScrimFormatCode,
  renderResultsHeaderText,
  SCRIM_FORMAT_PRESETS,
} from "../src/lib/resultsSeriesGrouper";
import {
  buildScoreboardFilename,
  formatHillTime,
  renderMatchScoreboardCanvas,
  renderMatchScoreboardPng,
  truncateText,
} from "../src/lib/scoreboardCardRenderer";

function makePlayer(overrides: Partial<ResultsMatchPlayerRow> & { playerUid: string; ign: string; team: 0 | 1 }): ResultsMatchPlayerRow {
  return {
    isBot: false,
    isSpectator: false,
    kills: 20,
    deaths: 15,
    assists: 8,
    score: 2500,
    damage: 3200,
    objectiveTicks: 20,
    hillTimeSec: null,
    firstBloods: 1,
    matchRating: 1.05,
    clan: null,
    ...overrides,
  };
}

function makeTeamPlayers(
  team: 0 | 1,
  prefix: string,
  opts?: { clan?: string | null; uidPrefix?: string; scores?: number[] },
): ResultsMatchPlayerRow[] {
  const uidBase = opts?.uidPrefix ?? prefix.toLowerCase();
  const scores = opts?.scores ?? [5200, 4400, 3900, 3200, 2700];
  return [1, 2, 3, 4, 5].map((i, idx) =>
    makePlayer({
      playerUid: `${uidBase}-uid-${i}`,
      ign: prefix ? `${prefix} Player${i}` : `SoloName${uidBase}${i}`,
      team,
      clan: opts?.clan ?? null,
      score: scores[idx] ?? 2000,
      kills: 30 - idx * 3,
      deaths: 18 + idx,
      assists: 10 - idx,
      damage: 4500 - idx * 400,
      objectiveTicks: 40 + idx * 10,
      hillTimeSec: 65 + idx * 15,
      firstBloods: Math.max(0, 3 - idx),
      matchRating: Number((1.35 - idx * 0.14).toFixed(2)),
    }),
  );
}

function makeMatch(overrides: Partial<ResultsMatchScoreboard> & { matchId: string; recordedAt: number }): ResultsMatchScoreboard {
  return {
    scrimId: null,
    scrimName: null,
    scrimOpponent: null,
    mapName: "Summit",
    mode: "hardpoint",
    durationMs: 8 * 60 * 1000,
    focusTeam: 0,
    finalScore: [250, 201],
    alreadyPostedAt: null,
    players: [
      ...makeTeamPlayers(0, "PRISM", { uidPrefix: "us" }),
      ...makeTeamPlayers(1, "AURA", { uidPrefix: "aura" }),
    ],
    ...overrides,
  };
}

function createRecordingCanvas() {
  const texts: string[] = [];
  const noop = () => {};
  const grad = { addColorStop: noop };
  const ctx: Record<string, unknown> = {
    fillStyle: "#000",
    strokeStyle: "#000",
    lineWidth: 1,
    font: "12px monospace",
    textAlign: "left",
    textBaseline: "alphabetic",
    fillRect: noop,
    strokeRect: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    arc: noop,
    roundRect: noop,
    clip: noop,
    fill: noop,
    stroke: noop,
    save: noop,
    restore: noop,
    drawImage: noop,
    createRadialGradient: () => grad,
    createLinearGradient: () => grad,
    measureText: (text: string) => ({ width: text.length * 7.5 }) as TextMetrics,
    fillText: (text: string) => {
      texts.push(String(text));
    },
  };

  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx as unknown as CanvasRenderingContext2D),
    toDataURL: vi.fn(() => "data:image/png;base64,iVBORw0KGgo="),
    toBlob: vi.fn((cb: (blob: Blob | null) => void) => cb(new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" }))),
  } as unknown as HTMLCanvasElement;

  return { canvas, ctx: ctx as unknown as CanvasRenderingContext2D, texts };
}

describe("resultsSeriesGrouper", () => {
  it("exports standard scrim format presets", () => {
    expect(SCRIM_FORMAT_PRESETS).toEqual(["311", "211", "PlayAll", "5HP", "Bo5", "Bo3"]);
  });

  it("splits a same-night 2-opponent batch (9 PM 311 vs AURA + 10 PM 211 vs VEX) accurately", () => {
    const t = (hour: number, minute: number) => new Date(2026, 11, 10, hour, minute, 0, 0).getTime();

    const oppAPlayers = makeTeamPlayers(1, "AURA", { uidPrefix: "aura" });
    const oppBPlayers = makeTeamPlayers(1, "VEX", { uidPrefix: "vex" });
    const usPlayers = makeTeamPlayers(0, "PRISM", { uidPrefix: "us" });

    // 9:03 PM 5-map 311 vs AURA (4-1)
    const auraMatches: ResultsMatchScoreboard[] = [
      makeMatch({
        matchId: "a1",
        mode: "hardpoint",
        mapName: "Summit",
        recordedAt: t(21, 3),
        finalScore: [250, 190],
        alreadyPostedAt: "2026-12-10T23:00:00Z",
        players: [...usPlayers, ...oppAPlayers],
      }),
      makeMatch({
        matchId: "a2",
        mode: "hardpoint",
        mapName: "Hacienda",
        recordedAt: t(21, 14),
        finalScore: [250, 210],
        players: [...usPlayers, ...oppAPlayers],
      }),
      makeMatch({
        matchId: "a3",
        mode: "hardpoint",
        mapName: "Takeoff",
        recordedAt: t(21, 25),
        finalScore: [198, 250],
        players: [...usPlayers, ...oppAPlayers],
      }),
      makeMatch({
        matchId: "a4",
        mode: "control",
        mapName: "Raid",
        recordedAt: t(21, 36),
        finalScore: [3, 1],
        players: [...usPlayers, ...oppAPlayers],
      }),
      makeMatch({
        matchId: "a5",
        mode: "snd",
        mapName: "Firing Range",
        recordedAt: t(21, 47),
        finalScore: [6, 3],
        players: [...usPlayers, ...oppAPlayers],
      }),
    ];

    // 10:05 PM 4-map 211 vs VEX (2-2) — only 10 min after AURA ended!
    const vexMatches: ResultsMatchScoreboard[] = [
      makeMatch({
        matchId: "v1",
        mode: "hardpoint",
        mapName: "Summit",
        recordedAt: t(22, 5),
        finalScore: [250, 175],
        players: [...usPlayers, ...oppBPlayers],
      }),
      makeMatch({
        matchId: "v2",
        mode: "hardpoint",
        mapName: "Apocalypse",
        recordedAt: t(22, 16),
        finalScore: [180, 250],
        players: [...usPlayers, ...oppBPlayers],
      }),
      makeMatch({
        matchId: "v3",
        mode: "control",
        mapName: "Standoff",
        recordedAt: t(22, 27),
        finalScore: [2, 3],
        players: [...usPlayers, ...oppBPlayers],
      }),
      makeMatch({
        matchId: "v4",
        mode: "snd",
        mapName: "Tunisia",
        recordedAt: t(22, 38),
        finalScore: [6, 4],
        players: [...usPlayers, ...oppBPlayers],
      }),
    ];

    // Intentionally pass out-of-order + duplicate a1 to verify dedupe & chronological sort
    const groups = groupMatchesByOpponentSeries(
      [...vexMatches.slice().reverse(), auraMatches[0], ...auraMatches.slice().reverse()],
      ["a2"],
    );

    expect(groups).toHaveLength(2);

    // 9 PM AURA series comes first chronologically
    expect(groups[0].inferredOpponent).toBe("AURA");
    expect(groups[0].inferredFormat).toBe("311");
    expect(groups[0].matchIds).toEqual(["a1", "a2", "a3", "a4", "a5"]);
    expect(groups[0].wins).toBe(4);
    expect(groups[0].losses).toBe(1);
    expect(groups[0].draws).toBe(0);
    expect(groups[0].seriesResult).toBe("4-1");
    expect(groups[0].formattedDate).toBe("DEC 10");
    expect(groups[0].formattedTime).toBe("9PM");
    expect(groups[0].alreadyPostedCount).toBe(2); // a1 via alreadyPostedAt + a2 via postedMatchIds
    expect(groups[0].allPosted).toBe(false);

    // 10 PM VEX series comes second
    expect(groups[1].inferredOpponent).toBe("VEX");
    expect(groups[1].inferredFormat).toBe("211");
    expect(groups[1].matchIds).toEqual(["v1", "v2", "v3", "v4"]);
    expect(groups[1].wins).toBe(2);
    expect(groups[1].losses).toBe(2);
    expect(groups[1].seriesResult).toBe("2-2");
    expect(groups[1].formattedDate).toBe("DEC 10");
    expect(groups[1].formattedTime).toBe("10PM");
    expect(groups[1].alreadyPostedCount).toBe(0);
    expect(groups[1].allPosted).toBe(false);
  });

  it("keeps explicitly linked scrimId matches together and splits >75m gaps even vs same opponent", () => {
    const t = (hour: number, minute: number) => new Date(2026, 11, 10, hour, minute, 0, 0).getTime();

    const linked1 = makeMatch({
      matchId: "s1",
      scrimId: "scrim-uuid-1",
      scrimOpponent: "Aura Raijin",
      recordedAt: t(18, 0),
      finalScore: [250, 200],
    });
    const linked2 = makeMatch({
      matchId: "s2",
      scrimId: "scrim-uuid-1",
      scrimOpponent: "Aura Raijin",
      recordedAt: t(20, 30), // 2.5h later, still same scrimId!
      finalScore: [200, 200], // draw
    });

    // Unlinked matches vs same AURA roster, separated by 90 minutes (rematch)
    const rematch1 = makeMatch({
      matchId: "r1",
      recordedAt: t(21, 0),
      durationMs: 8 * 60 * 1000,
      finalScore: [250, 180],
    });
    const rematch2 = makeMatch({
      matchId: "r2",
      recordedAt: t(22, 30), // gap from 21:08 is 82m > 75m
      durationMs: 8 * 60 * 1000,
      finalScore: [190, 250],
    });

    const groups = groupMatchesByOpponentSeries([linked1, linked2, rematch1, rematch2], ["r1"]);
    expect(groups).toHaveLength(3);

    expect(groups[0].scrimId).toBe("scrim-uuid-1");
    expect(groups[0].matchIds).toEqual(["s1", "s2"]);
    expect(groups[0].inferredOpponent).toBe("Aura Raijin");
    expect(groups[0].seriesResult).toBe("1-0-1");

    expect(groups[1].scrimId).toBeNull();
    expect(groups[1].matchIds).toEqual(["r1"]);
    expect(groups[1].formattedTime).toBe("9PM");
    expect(groups[1].allPosted).toBe(true);

    expect(groups[2].scrimId).toBeNull();
    expect(groups[2].matchIds).toEqual(["r2"]);
    expect(groups[2].formattedTime).toBe("10:30PM");
    expect(groups[2].allPosted).toBe(false);
  });

  it("infers opponent from explicit scrimOpponent, clan tags, IGN prefixes, or top enemy IGN", () => {
    const baseTime = new Date(2026, 11, 10, 21, 0).getTime();

    const withExplicit = makeMatch({
      matchId: "m1",
      recordedAt: baseTime,
      scrimOpponent: "Nova Esports",
    });
    expect(inferOpponentFromMatch(withExplicit)).toBe("Nova Esports");

    const withClan = makeMatch({
      matchId: "m2",
      recordedAt: baseTime,
      players: [
        ...makeTeamPlayers(0, "US"),
        makePlayer({ playerUid: "e1", ign: "Alpha", team: 1, clan: "OMEGA", score: 5000 }),
        makePlayer({ playerUid: "e2", ign: "Beta", team: 1, clan: "omega", score: 4200 }),
        makePlayer({ playerUid: "e3", ign: "Gamma", team: 1, clan: "OMEGA", score: 3800 }),
      ],
    });
    expect(inferOpponentFromMatch(withClan)).toBe("OMEGA");

    const withDotPrefix = makeMatch({
      matchId: "m3",
      recordedAt: baseTime,
      players: [
        ...makeTeamPlayers(0, "US"),
        makePlayer({ playerUid: "e1", ign: "NX.Zeph", team: 1, score: 5000 }),
        makePlayer({ playerUid: "e2", ign: "NX.Kuro", team: 1, score: 4200 }),
        makePlayer({ playerUid: "e3", ign: "RandomSolo", team: 1, score: 3800 }),
      ],
    });
    expect(inferOpponentFromMatch(withDotPrefix)).toBe("NX");

    const withFallbackTopIgn = makeMatch({
      matchId: "m4",
      recordedAt: baseTime,
      players: [
        ...makeTeamPlayers(0, "US"),
        makePlayer({ playerUid: "e1", ign: "ShadowKing", team: 1, score: 6200 }),
        makePlayer({ playerUid: "e2", ign: "ViperX", team: 1, score: 3100 }),
      ],
    });
    expect(inferOpponentFromMatch(withFallbackTopIgn)).toBe("ShadowKing");
  });

  it("infers scrim format codes accurately", () => {
    expect(
      inferScrimFormatCode([
        { mode: "hardpoint" },
        { mode: "hardpoint" },
        { mode: "hardpoint" },
        { mode: "control" },
        { mode: "snd" },
      ]),
    ).toBe("311");

    expect(
      inferScrimFormatCode([
        { mode: "hardpoint" },
        { mode: "hardpoint" },
        { mode: "control" },
        { mode: "snd" },
      ]),
    ).toBe("211");

    expect(
      inferScrimFormatCode([
        { mode: "hardpoint" },
        { mode: "hardpoint" },
        { mode: "hardpoint" },
        { mode: "hardpoint" },
        { mode: "hardpoint" },
      ]),
    ).toBe("5HP");

    expect(inferScrimFormatCode([{ mode: "snd" }, { mode: "snd" }, { mode: "snd" }])).toBe("3SnD");
    expect(inferScrimFormatCode([{ mode: "control" }, { mode: "control" }])).toBe("2Ctrl");
    expect(inferScrimFormatCode([{ mode: "hardpoint" }])).toBe("HP");
    expect(inferScrimFormatCode([{ mode: "snd" }])).toBe("SnD");
    expect(inferScrimFormatCode([{ mode: "control" }])).toBe("Control");
    expect(
      inferScrimFormatCode([
        { mode: "hardpoint" },
        { mode: "hardpoint" },
        { mode: "snd" },
      ]),
    ).toBe("2HP-1SnD");
  });

  it("renders org header templates and cleanly collapses empty pipes when tier is omitted", () => {
    const full = renderResultsHeaderText(DEFAULT_RESULTS_HEADER_TEMPLATE, {
      opponent: "aura raijin",
      tier: "T1",
      format: "311",
      date: "DEC 10",
      time: "9PM",
      result: "4-1",
    });
    expect(full).toBe(
      [
        "**OPP NAME, TIER & MODE:** aura raijin | T1 | 311",
        "**DATE & TIME:** DEC 10; 9PM",
        "**RESULT:** 4-1",
      ].join("\n"),
    );

    const noTier = renderResultsHeaderText(DEFAULT_RESULTS_HEADER_TEMPLATE, {
      opponent: "aura raijin",
      tier: "",
      format: "311",
      date: "DEC 10",
      time: "9PM",
      result: "4-1",
    });
    expect(noTier).toBe(
      [
        "**OPP NAME, TIER & MODE:** aura raijin | 311",
        "**DATE & TIME:** DEC 10; 9PM",
        "**RESULT:** 4-1",
      ].join("\n"),
    );

    const customWithTeamAndMaps = renderResultsHeaderText(
      "{team} vs {opponent} | {tier} | ({maps} maps)",
      {
        team: "PRISM",
        opponent: "VEX",
        tier: null,
        format: "211",
        date: "DEC 10",
        time: "10PM",
        result: "3-1",
        maps: 4,
      },
    );
    expect(customWithTeamAndMaps).toBe("PRISM vs VEX | (4 maps)");
  });
});

describe("scoreboardCardRenderer", () => {
  it("renders Hardpoint 5v5 scoreboard with MVP badges, TIME (01:35), RTG pills, and totals", () => {
    const recordedAt = new Date(2026, 11, 10, 22, 43, 0, 0).getTime();
    const match = makeMatch({
      matchId: "hp-1",
      mapName: "Summit",
      mode: "hardpoint",
      recordedAt,
      focusTeam: 0,
      finalScore: [250, 201],
      players: [
        makePlayer({
          playerUid: "u1",
          ign: "PRISM_Ace",
          team: 0,
          score: 6662,
          kills: 53,
          deaths: 30,
          assists: 18,
          damage: 6420,
          objectiveTicks: 80,
          hillTimeSec: 95, // 01:35
          matchRating: 1.35,
        }),
        makePlayer({
          playerUid: "u2",
          ign: "PRISM_Anchor",
          team: 0,
          score: 4810,
          kills: 31,
          deaths: 26,
          assists: 12,
          damage: 4100,
          objectiveTicks: 45,
          hillTimeSec: null, // fallback to objectiveTicks -> 00:45
          matchRating: null, // -> "—"
        }),
        makePlayer({
          playerUid: "spec",
          ign: "CoachSpec",
          team: 0,
          isSpectator: true,
          score: 99999,
        }),
        ...makeTeamPlayers(1, "AURA", { uidPrefix: "aura" }),
      ],
    });

    const { canvas, texts } = createRecordingCanvas();
    expect(() =>
      renderMatchScoreboardCanvas(canvas, match, {
        teamName: "PRISM Esports",
        opponentName: "AURA Raijin",
        mapIndex: 1,
        mapTotal: 5,
      }),
    ).not.toThrow();

    expect(canvas.width).toBe(1200);
    expect(canvas.height).toBe(675);
    expect(texts).toContain("VICTORY");
    expect(texts).toContain("250");
    expect(texts).toContain("201");
    expect(texts).toContain("HARDPOINT · SUMMIT");
    expect(texts).toContain("MAP 1 OF 5");
    expect(texts).toContain("PRISM ESPORTS");
    expect(texts).toContain("AURA RAIJIN");
    expect(texts).toContain("TIME");
    expect(texts).toContain("01:35");
    expect(texts).toContain("00:45");
    expect(texts).toContain("6662");
    expect(texts).toContain("53/30/18");
    expect(texts).toContain("1.35");
    expect(texts).toContain("—");
    // Spectators must never be rendered on scoreboard
    expect(texts).not.toContain("CoachSpec");
    // Both teams' #1 players get MVP badges
    expect(texts.filter((t) => t === "MVP")).toHaveLength(2);
    // Totals footer labels drawn for both sides
    expect(texts.filter((t) => t === "TOTAL KILLS")).toHaveLength(2);
    expect(texts.filter((t) => t === "AVG RTG")).toHaveLength(2);
  });

  it("renders mode-aware FB column for S&D and OBJ column for Control", () => {
    const baseTime = new Date(2026, 11, 10, 21, 30).getTime();

    const sndMatch = makeMatch({
      matchId: "snd-1",
      mode: "snd",
      mapName: "Firing Range",
      recordedAt: baseTime,
      finalScore: [4, 6],
      players: [
        makePlayer({ playerUid: "u1", ign: "SniperOne", team: 0, score: 2100, kills: 12, deaths: 7, assists: 2, firstBloods: 4, matchRating: 1.42 }),
        makePlayer({ playerUid: "e1", ign: "OppClutch", team: 1, score: 2300, kills: 14, deaths: 6, assists: 3, firstBloods: 3, matchRating: 1.51 }),
      ],
    });
    const sndRec = createRecordingCanvas();
    renderMatchScoreboardCanvas(sndRec.canvas, sndMatch);
    expect(sndRec.texts).toContain("DEFEAT");
    expect(sndRec.texts).toContain("FB");
    expect(sndRec.texts).toContain("4");
    expect(sndRec.texts).not.toContain("TIME");

    const ctrlMatch = makeMatch({
      matchId: "ctrl-1",
      mode: "control",
      mapName: "Raid",
      recordedAt: baseTime,
      finalScore: [2, 2],
      players: [
        makePlayer({ playerUid: "u1", ign: "CapMaster", team: 0, score: 3100, objectiveTicks: 17, matchRating: 0.85 }),
        makePlayer({ playerUid: "e1", ign: "OppAnchor", team: 1, score: 2900, objectiveTicks: 14, matchRating: 0.99 }),
      ],
    });
    const ctrlRec = createRecordingCanvas();
    renderMatchScoreboardCanvas(ctrlRec.canvas, ctrlMatch);
    expect(ctrlRec.texts).toContain("DRAW");
    expect(ctrlRec.texts).toContain("OBJ");
    expect(ctrlRec.texts).toContain("17");
  });

  it("safely truncates long Unicode IGNs and generates clean PNG filenames", async () => {
    const { ctx } = createRecordingCanvas();
    const longUnicode = "꧁⚡SUPER_LONG_CODM_CLAN_IGN_ツ_2026⚡꧂";
    const truncated = truncateText(ctx, longUnicode, 120);
    expect(truncated.endsWith("…")).toBe(true);
    expect(ctx.measureText(truncated).width).toBeLessThanOrEqual(120);
    expect(formatHillTime(95)).toBe("01:35");
    expect(formatHillTime(null)).toBe("00:00");

    const match = makeMatch({
      matchId: "png-1",
      mapName: "Firing Range",
      mode: "hardpoint",
      recordedAt: Date.now(),
      focusTeam: 0,
      finalScore: [250, 201],
    });
    expect(buildScoreboardFilename(match)).toBe("prism_firing_range_hardpoint_250-201.png");

    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
      "data:image/png;base64,iVBORw0KGgo=",
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb) => {
      cb(new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" }));
    });

    const rendered = await renderMatchScoreboardPng(match, {
      teamName: "PRISM",
      opponentName: "AURA",
    });
    expect(rendered.filename).toBe("prism_firing_range_hardpoint_250-201.png");
    expect(rendered.dataUrl).toBe("data:image/png;base64,iVBORw0KGgo=");
    expect(rendered.blob).toBeInstanceOf(Blob);
    expect(rendered.blob.type).toBe("image/png");
    expect(rendered.blob.size).toBe(4);
  });
});

describe("cloudApi Discord Results Webhook client", () => {
  it("posts multipart FormData without manual Content-Type and preserves 409 alreadyPostedMatchIds", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.has("Content-Type")).toBe(false);
      expect(init?.body).toBeInstanceOf(FormData);
      const fd = init?.body as FormData;
      const meta = JSON.parse(String(fd.get("metadata")));
      expect(meta).toMatchObject({
        matchIds: ["m1", "m2"],
        opponent: "AURA",
        tier: "T1",
        formatLabel: "311",
        seriesResult: "4-1",
      });
      expect(fd.getAll("files")).toHaveLength(1);

      return new Response(
        JSON.stringify({
          error: "One or more matches were already posted to Results Discord.",
          code: "RESULTS_ALREADY_POSTED",
          alreadyPostedMatchIds: ["m1"],
        }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    let caught: unknown;
    try {
      await postTeamDiscordResultsMultipart("team-123", {
        matchIds: ["m1", "m2"],
        opponent: "AURA",
        tier: "T1",
        formatLabel: "311",
        seriesResult: "4-1",
        content: "**RESULT:** 4-1",
        files: [
          {
            filename: "prism_summit_hardpoint_250-201.png",
            blob: new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" }),
          },
        ],
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(CloudHttpError);
    const httpErr = caught as CloudHttpError;
    expect(httpErr.status).toBe(409);
    expect(httpErr.code).toBe("RESULTS_ALREADY_POSTED");
    expect(httpErr.alreadyPostedMatchIds).toEqual(["m1"]);
  });

  it("calls prepare, history, and test Results Webhook endpoints with expected routes", async () => {
    const urls: Array<{ url: string; method: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        urls.push({ url: String(input), method: init?.method ?? "GET" });
        return new Response(JSON.stringify({ ok: true, postedMatchIds: [], recentPosts: [], matches: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    await testTeamResultsWebhook("team-1");
    await prepareTeamDiscordResults("team-1", ["m1"]);
    await fetchTeamDiscordResultsHistory("team-1");

    expect(urls).toEqual([
      { url: "/api/teams/team-1/discord-webhook/results/test", method: "POST" },
      { url: "/api/teams/team-1/discord-webhook/results/prepare", method: "POST" },
      { url: "/api/teams/team-1/discord-webhook/results/history", method: "GET" },
    ]);
  });
});
