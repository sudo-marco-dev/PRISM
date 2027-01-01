import crypto from "node:crypto";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_RESULTS_HEADER_TEMPLATE,
  isValidPngBuffer,
  maskDiscordWebhookUrl,
  MAX_DISCORD_PNG_BYTES,
  postDiscordWebhookEmbed,
  postDiscordWebhookMultipart,
  sanitizeDiscordPngFilename,
  validateDiscordWebhookUrl,
} from "../src/services/discord-webhook.js";

const VALID_URL =
  "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-";
const RESULTS_URL =
  "https://discord.com/api/webhooks/987654321098765432/zyxwvutsrqponmlkjihgfedcbaZYXWVUTSRQPONMLKJIHGFEDCBA9876543210_-?thread_id=112233445566778899";

const PNG_HEADER = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function makePngBytes(extraLen = 16, fill = 0x42): Uint8Array {
  const buf = new Uint8Array(PNG_HEADER.length + extraLen);
  buf.set(PNG_HEADER, 0);
  buf.fill(fill, PNG_HEADER.length);
  return buf;
}

const TEAM_ID = "11111111-1111-4111-8111-111111111111";
const MATCH_1 = "22222222-2222-4222-8222-222222222222";
const MATCH_2 = "33333333-3333-4333-8333-333333333333";
const SCRIM_1 = "44444444-4444-4444-8444-444444444444";

interface MockDbState {
  role: "captain" | "coach" | "player" | null;
  isPlatformAdmin: boolean;
  integrationRow: Record<string, unknown> | null;
  integrationSelectError: { code: string; message: string } | null;
  postsRows: Array<Record<string, unknown>>;
  postsSelectError: { code: string; message: string } | null;
  matchesRows: Array<Record<string, unknown>>;
  matchPlayersRows: Array<Record<string, unknown>>;
  scrimsRows: Array<Record<string, unknown>>;
  teamRow: { name: string; logo_url: string | null };
  insertedPosts: Array<Record<string, unknown>>;
  insertedAuditLogs: Array<Record<string, unknown>>;
}

const dbState: MockDbState = {
  role: "coach",
  isPlatformAdmin: false,
  integrationRow: null,
  integrationSelectError: null,
  postsRows: [],
  postsSelectError: null,
  matchesRows: [],
  matchPlayersRows: [],
  scrimsRows: [],
  teamRow: { name: "PRISM Esports", logo_url: "https://cdn.example.com/logo.png" },
  insertedPosts: [],
  insertedAuditLogs: [],
};

function makeMockQueryBuilder(table: string) {
  let selectCols = "*";
  let pendingUpsert: Record<string, unknown> | null = null;
  let pendingInsert: Record<string, unknown> | null = null;
  let overlapsFilter: { col: string; values: string[] } | null = null;
  let inFilter: { col: string; values: string[] } | null = null;
  let eqFilters: Record<string, unknown> = {};

  const resolveRows = () => {
    if (table === "matches") {
      return dbState.matchesRows.filter((r) => {
        if (eqFilters.team_id && r.team_id !== eqFilters.team_id) return false;
        if (inFilter && !inFilter.values.includes(String(r[inFilter.col]))) return false;
        return true;
      });
    }
    if (table === "match_players") {
      return dbState.matchPlayersRows.filter((r) => {
        if (eqFilters.team_id && r.team_id !== eqFilters.team_id) return false;
        if (inFilter && !inFilter.values.includes(String(r[inFilter.col]))) return false;
        return true;
      });
    }
    if (table === "scrims") {
      return dbState.scrimsRows.filter((r) => {
        if (inFilter && !inFilter.values.includes(String(r[inFilter.col]))) return false;
        return true;
      });
    }
    if (table === "discord_results_posts") {
      return dbState.postsRows.filter((r) => {
        if (eqFilters.team_id && r.team_id !== eqFilters.team_id) return false;
        if (overlapsFilter) {
          const arr = Array.isArray(r[overlapsFilter.col]) ? (r[overlapsFilter.col] as string[]) : [];
          if (!arr.some((id) => overlapsFilter!.values.includes(id))) return false;
        }
        return true;
      });
    }
    return [];
  };

  const builder: Record<string, unknown> = {
    select: (cols = "*") => {
      selectCols = cols;
      return builder;
    },
    eq: (col: string, val: unknown) => {
      eqFilters[col] = val;
      return builder;
    },
    in: (col: string, vals: string[]) => {
      inFilter = { col, values: vals };
      return builder;
    },
    overlaps: (col: string, vals: string[]) => {
      overlapsFilter = { col, values: vals };
      return builder;
    },
    order: () => builder,
    limit: () => builder,
    range: () => builder,
    upsert: (row: Record<string, unknown>) => {
      pendingUpsert = row;
      return builder;
    },
    insert: (row: Record<string, unknown>) => {
      pendingInsert = row;
      if (table === "team_audit_logs") {
        dbState.insertedAuditLogs.push(row);
      } else if (table === "discord_results_posts") {
        dbState.insertedPosts.push(row);
        dbState.postsRows.unshift({ id: `post-${dbState.insertedPosts.length}`, ...row });
      }
      return builder;
    },
    maybeSingle: async () => {
      if (table === "team_members") {
        return { data: dbState.role ? { role: dbState.role } : null, error: null };
      }
      if (table === "teams") {
        return { data: dbState.teamRow, error: null };
      }
      if (table === "profiles") {
        return { data: { display_name: "CoachMarco", email: "coach@prism.gg" }, error: null };
      }
      if (table === "team_integrations") {
        if (pendingUpsert) {
          dbState.integrationRow = { ...(dbState.integrationRow ?? {}), ...pendingUpsert };
          return { data: dbState.integrationRow, error: null };
        }
        if (
          dbState.integrationSelectError &&
          (dbState.integrationSelectError.code === "42P01" ||
            selectCols.includes("discord_results_"))
        ) {
          return { data: null, error: dbState.integrationSelectError };
        }
        if (!dbState.integrationRow) return { data: null, error: null };
        if (selectCols === "*") return { data: dbState.integrationRow, error: null };
        const cols = selectCols.split(",").map((c) => c.trim()).filter(Boolean);
        const projected: Record<string, unknown> = {};
        for (const c of cols) {
          if (c in dbState.integrationRow) projected[c] = dbState.integrationRow[c];
        }
        return { data: projected, error: null };
      }
      if (table === "discord_results_posts" && pendingInsert) {
        return { data: { posted_at: pendingInsert.posted_at }, error: null };
      }
      return { data: null, error: null };
    },
    then: (resolve: (val: unknown) => void) => {
      if (table === "team_audit_logs" && pendingInsert) {
        resolve({ data: null, error: null });
        return;
      }
      if (table === "discord_results_posts" && dbState.postsSelectError) {
        resolve({ data: null, error: dbState.postsSelectError });
        return;
      }
      resolve({ data: resolveRows(), error: null });
    },
  };
  return builder;
}

vi.mock("../src/services/supabase.js", () => ({
  isCloudSupabaseEnabled: () => true,
  verifySupabaseRequestUser: async (authHeader?: string) => {
    if (!authHeader) return null;
    return {
      userId: "99999999-9999-4999-8999-999999999999",
      email: "coach@prism.gg",
      jwt: "test-jwt",
      isPlatformAdmin: dbState.isPlatformAdmin,
    };
  },
  getAdminSupabaseClient: () => ({
    from: (table: string) => makeMockQueryBuilder(table),
  }),
  closeCloudConnections: async () => {},
}));

import { buildCloudServer } from "../src/cloud-app.js";
import { teamsRoutes } from "../src/routes/teams.js";

function buildRawMultipartPayload(
  fields: Record<string, string>,
  files: Array<{ fieldname?: string; filename: string; contentType?: string; data: Uint8Array }>,
): { boundary: string; payload: Buffer } {
  const boundary = "----PrismTestBoundary7MA4YWxkTrZu0gW";
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`,
        "utf8",
      ),
    );
  }
  for (const f of files) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${f.fieldname ?? "files"}"; filename="${f.filename}"\r\nContent-Type: ${f.contentType ?? "image/png"}\r\n\r\n`,
        "utf8",
      ),
    );
    parts.push(Buffer.from(f.data));
    parts.push(Buffer.from("\r\n", "utf8"));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`, "utf8"));
  return { boundary, payload: Buffer.concat(parts) };
}

describe("discord-webhook SSRF validation & masking", () => {
  it("accepts valid official Discord webhook URLs and optional numeric thread_id", () => {
    const res = validateDiscordWebhookUrl(VALID_URL);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.url).toBe(VALID_URL);
      expect(res.webhookId).toBe("123456789012345678");
    }

    const withThread = validateDiscordWebhookUrl(`${VALID_URL}?thread_id=987654321098765432&extra=ignored`);
    expect(withThread.ok).toBe(true);
    if (withThread.ok) {
      expect(withThread.url).toBe(`${VALID_URL}?thread_id=987654321098765432`);
    }
  });

  it("rejects SSRF vectors: non-HTTPS, localhost, private IPs, arbitrary hosts, ports, credentials, path traversal", () => {
    const badUrls = [
      "http://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789",
      "https://127.0.0.1/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789",
      "https://169.254.169.254/latest/meta-data/",
      "https://evil-discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789",
      "https://discord.com.evil.org/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789",
      "https://discord.com:8443/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789",
      "https://user:pass@discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789",
      "https://discord.com/api/webhooks/123456789012345678/../other",
      `${VALID_URL}?thread_id=not-a-number`,
    ];

    for (const u of badUrls) {
      expect(validateDiscordWebhookUrl(u).ok, `Expected rejection for ${u}`).toBe(false);
    }
  });

  it("masks webhook tokens so secrets are never leaked back to clients", () => {
    const masked = maskDiscordWebhookUrl(VALID_URL);
    expect(masked).toBe("https://discord.com/api/webhooks/1234…5678/••••••89_-");
    expect(masked).not.toContain("abcdef");
    expect(maskDiscordWebhookUrl("https://evil.com/hook")).toBeNull();
  });

  it("posts embed with redirect=error and neutralizes @everyone/@here mentions", async () => {
    const fakeFetch = vi.fn(async () => new Response(null, { status: 204 })) as unknown as typeof fetch;
    const res = await postDiscordWebhookEmbed(
      VALID_URL,
      {
        title: "Scrim Debrief @everyone",
        description: "Check @here results",
        fields: [{ name: "Record", value: "3W–1L", inline: true }],
      },
      fakeFetch,
    );

    expect(res).toEqual({ ok: true });
    expect(fakeFetch).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = (fakeFetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(calledUrl).toBe(VALID_URL);
    expect(init.redirect).toBe("error");
    const parsedBody = JSON.parse(init.body as string);
    expect(parsedBody.allowed_mentions).toEqual({ parse: [] });
    expect(parsedBody.embeds[0].title).not.toContain("@everyone");
    expect(parsedBody.embeds[0].description).not.toContain("@here");
  });
});

describe("discord-webhook Results PNG validation & multipart posting", () => {
  it("exports the expected DEFAULT_RESULTS_HEADER_TEMPLATE", () => {
    expect(DEFAULT_RESULTS_HEADER_TEMPLATE).toBe(
      [
        "**OPP NAME, TIER & MODE:** {opponent} | {tier} | {format}",
        "**DATE & TIME:** {date}; {time}",
        "**RESULT:** {result}",
      ].join("\n"),
    );
  });

  it("validates 8-byte PNG magic signature strictly via isValidPngBuffer", () => {
    expect(isValidPngBuffer(PNG_HEADER)).toBe(true);
    expect(isValidPngBuffer(makePngBytes(64))).toBe(true);

    expect(isValidPngBuffer(new Uint8Array(0))).toBe(false);
    expect(isValidPngBuffer(PNG_HEADER.slice(0, 7))).toBe(false);

    const flipped = new Uint8Array(PNG_HEADER);
    flipped[7] = 0x0b;
    expect(isValidPngBuffer(flipped)).toBe(false);

    expect(isValidPngBuffer(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]))).toBe(false);
    expect(isValidPngBuffer(new TextEncoder().encode("RIFF1234WEBP"))).toBe(false);
    expect(isValidPngBuffer(new TextEncoder().encode("<html>not a png</html>"))).toBe(false);
  });

  it("sanitizes PNG filenames against path traversal and unsafe characters", () => {
    expect(sanitizeDiscordPngFilename("prism_summit_hardpoint_250-201.png")).toBe(
      "prism_summit_hardpoint_250-201.png",
    );
    expect(sanitizeDiscordPngFilename("../../etc/passwd.PNG")).toBe("passwd.png");
    expect(sanitizeDiscordPngFilename("map 1/summit?.jpg", 2)).toMatch(/^[A-Za-z0-9_.-]+\.png$/);
    expect(sanitizeDiscordPngFilename("...", 0)).toBe("scoreboard_1.png");
    expect(sanitizeDiscordPngFilename("", 3)).toBe("scoreboard_4.png");
  });

  it("builds valid multipart FormData with payload_json, image/png files, redirect=error, no manual Content-Type, and preserves ?thread_id=", async () => {
    const fakeFetch = vi.fn(async () => new Response(JSON.stringify({ id: "msg_1" }), { status: 200 })) as unknown as typeof fetch;
    const png1 = makePngBytes(32, 0x11);
    const png2 = makePngBytes(48, 0x22);
    const threadUrl = `${VALID_URL}?thread_id=987654321098765432&ignored=1`;

    const res = await postDiscordWebhookMultipart(
      threadUrl,
      {
        content: "**OPP NAME, TIER & MODE:** Aura Raijin | T2 | 311\n**RESULT:** 4-1",
        files: [
          { filename: "prism_summit_hp_250-201.png", data: png1 },
          { filename: "../../bad name/standoff snd?.PNG", data: png2 },
        ],
      },
      fakeFetch,
    );

    expect(res).toEqual({ ok: true });
    expect(fakeFetch).toHaveBeenCalledTimes(1);

    const [calledUrl, init] = (fakeFetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(calledUrl).toBe(`${VALID_URL}?thread_id=987654321098765432`);
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("error");
    expect(init.headers["User-Agent"]).toBe("PRISM-CODM-Webhook/1.0");
    expect(init.headers["Content-Type"]).toBeUndefined();
    expect(init.headers["content-type"]).toBeUndefined();

    expect(init.body).toBeInstanceOf(FormData);
    const form = init.body as FormData;

    const payloadRaw = form.get("payload_json");
    expect(typeof payloadRaw).toBe("string");
    const payload = JSON.parse(payloadRaw as string);
    expect(payload.username).toBe("PRISM Tactical");
    expect(payload.allowed_mentions).toEqual({ parse: [] });
    expect(payload.content).toContain("Aura Raijin | T2 | 311");
    expect(payload.attachments).toEqual([
      { id: 0, filename: "prism_summit_hp_250-201.png" },
      { id: 1, filename: "standoff_snd_.png" },
    ]);

    const file0 = form.get("files[0]") as File;
    const file1 = form.get("files[1]") as File;
    expect(file0.type).toBe("image/png");
    expect(file0.name).toBe("prism_summit_hp_250-201.png");
    expect(new Uint8Array(await file0.arrayBuffer())).toEqual(png1);
    expect(file1.type).toBe("image/png");
    expect(file1.name).toBe("standoff_snd_.png");
    expect(new Uint8Array(await file1.arrayBuffer())).toEqual(png2);
  });

  it("neutralizes @everyone and @here in multipart content and optional embed, and caps content at 1900 chars", async () => {
    const fakeFetch = vi.fn(async () => new Response(null, { status: 204 })) as unknown as typeof fetch;
    const longPrefix = "A".repeat(1950);
    const res = await postDiscordWebhookMultipart(
      VALID_URL,
      {
        content: `Ping @everyone and @HeRe ${longPrefix}`,
        embed: {
          title: "Result @EVERYONE",
          description: "Look @here",
          fields: [{ name: "Tag @everyone", value: "Value @here" }],
        },
        files: [{ filename: "map1.png", data: makePngBytes(16) }],
      },
      fakeFetch,
    );

    expect(res).toEqual({ ok: true });
    const [, init] = (fakeFetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    const form = init.body as FormData;
    const payload = JSON.parse(form.get("payload_json") as string);

    expect(payload.content.length).toBeLessThanOrEqual(1900);
    expect(payload.content).not.toMatch(/@everyone/i);
    expect(payload.content).not.toMatch(/@here/i);
    expect(payload.content).toContain("@\u200beveryone");
    expect(payload.content).toContain("@\u200bHeRe");

    expect(payload.embeds).toHaveLength(1);
    expect(payload.embeds[0].title).not.toMatch(/@everyone/i);
    expect(payload.embeds[0].description).not.toMatch(/@here/i);
    expect(payload.embeds[0].fields[0].name).not.toMatch(/@everyone/i);
    expect(payload.embeds[0].fields[0].value).not.toMatch(/@here/i);
  });

  it("rejects non-PNG magic bytes without issuing a network request", async () => {
    const fakeFetch = vi.fn() as unknown as typeof fetch;
    const res = await postDiscordWebhookMultipart(
      VALID_URL,
      {
        content: "Results",
        files: [{ filename: "fake.png", data: new TextEncoder().encode("not really a png file") }],
      },
      fakeFetch,
    );

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.status).toBe(400);
    expect(fakeFetch).not.toHaveBeenCalled();
  });

  it("rejects 0 files and >10 files without issuing a network request", async () => {
    const fakeFetch = vi.fn() as unknown as typeof fetch;

    const emptyRes = await postDiscordWebhookMultipart(
      VALID_URL,
      { content: "Empty", files: [] },
      fakeFetch,
    );
    expect(emptyRes.ok).toBe(false);
    if (!emptyRes.ok) expect(emptyRes.status).toBe(400);

    const elevenFiles = Array.from({ length: 11 }, (_, i) => ({
      filename: `map_${i + 1}.png`,
      data: makePngBytes(16),
    }));
    const tooManyRes = await postDiscordWebhookMultipart(
      VALID_URL,
      { content: "Too many", files: elevenFiles },
      fakeFetch,
    );
    expect(tooManyRes.ok).toBe(false);
    if (!tooManyRes.ok) expect(tooManyRes.status).toBe(400);

    expect(fakeFetch).not.toHaveBeenCalled();
  });

  it("rejects single PNG > 1.2 MiB and combined batch > 4.0 MiB", async () => {
    const fakeFetch = vi.fn() as unknown as typeof fetch;

    const oversizedSingle = makePngBytes(MAX_DISCORD_PNG_BYTES + 1);
    const singleRes = await postDiscordWebhookMultipart(
      VALID_URL,
      { content: "Big file", files: [{ filename: "huge.png", data: oversizedSingle }] },
      fakeFetch,
    );
    expect(singleRes.ok).toBe(false);
    if (!singleRes.ok) expect(singleRes.status).toBe(413);

    const each1050Kb = makePngBytes(Math.floor(1.05 * 1024 * 1024) - PNG_HEADER.length);
    const batchRes = await postDiscordWebhookMultipart(
      VALID_URL,
      {
        content: "Big batch",
        files: [
          { filename: "m1.png", data: each1050Kb },
          { filename: "m2.png", data: each1050Kb },
          { filename: "m3.png", data: each1050Kb },
          { filename: "m4.png", data: each1050Kb },
        ],
      },
      fakeFetch,
    );
    expect(batchRes.ok).toBe(false);
    if (!batchRes.ok) expect(batchRes.status).toBe(413);
    expect(fakeFetch).not.toHaveBeenCalled();
  });

  it("rejects SSRF hosts without calling fetch", async () => {
    const fakeFetch = vi.fn() as unknown as typeof fetch;
    const ssrfHosts = [
      "http://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789",
      "https://127.0.0.1/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789",
      "https://169.254.169.254/latest/meta-data/",
      "https://evil-discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789",
    ];

    for (const url of ssrfHosts) {
      const res = await postDiscordWebhookMultipart(
        url,
        { content: "SSRF test", files: [{ filename: "m1.png", data: makePngBytes(16) }] },
        fakeFetch,
      );
      expect(res.ok, `Expected SSRF rejection for ${url}`).toBe(false);
      if (!res.ok) expect(res.status).toBe(400);
    }
    expect(fakeFetch).not.toHaveBeenCalled();
  });

  it("maps Discord HTTP 401/403/404, 429, 5xx, and AbortError cleanly", async () => {
    const png = [{ filename: "map1.png", data: makePngBytes(16) }];

    for (const invalidStatus of [401, 403, 404]) {
      const fetchInvalid = vi.fn(async () => new Response(null, { status: invalidStatus })) as unknown as typeof fetch;
      const res = await postDiscordWebhookMultipart(VALID_URL, { content: "x", files: png }, fetchInvalid);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.status).toBe(400);
        expect(res.error).toMatch(/invalid or deleted/i);
      }
    }

    const fetch429 = vi.fn(async () => new Response(null, { status: 429 })) as unknown as typeof fetch;
    const res429 = await postDiscordWebhookMultipart(VALID_URL, { content: "x", files: png }, fetch429);
    expect(res429.ok).toBe(false);
    if (!res429.ok) {
      expect(res429.status).toBe(429);
      expect(res429.error).toMatch(/rate-limited/i);
    }

    const fetch500 = vi.fn(async () => new Response(null, { status: 500 })) as unknown as typeof fetch;
    const res500 = await postDiscordWebhookMultipart(VALID_URL, { content: "x", files: png }, fetch500);
    expect(res500.ok).toBe(false);
    if (!res500.ok) expect(res500.status).toBe(502);

    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    const fetchAbort = vi.fn(async () => {
      throw abortErr;
    }) as unknown as typeof fetch;
    const resAbort = await postDiscordWebhookMultipart(VALID_URL, { content: "x", files: png }, fetchAbort);
    expect(resAbort.ok).toBe(false);
    if (!resAbort.ok) {
      expect(resAbort.status).toBe(504);
      expect(resAbort.error).toMatch(/timed out/i);
    }
  });
});

describe("teamsRoutes Discord Results endpoints", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    dbState.role = "coach";
    dbState.isPlatformAdmin = false;
    dbState.integrationRow = {
      discord_webhook_url: VALID_URL,
      discord_auto_post_imports: true,
      discord_results_webhook_url: RESULTS_URL,
      discord_results_auto_post: true,
      discord_results_template: null,
      discord_results_default_tier: "T2",
      updated_at: "2026-12-31T10:00:00.000Z",
    };
    dbState.integrationSelectError = null;
    dbState.postsRows = [];
    dbState.postsSelectError = null;
    dbState.matchesRows = [
      {
        id: MATCH_1,
        team_id: TEAM_ID,
        scrim_id: SCRIM_1,
        map_name: "Summit",
        mode: "hardpoint",
        recorded_at: "2026-12-10T21:00:00.000Z",
        duration_ms: 480000,
        score_team0: 250,
        score_team1: 201,
        focus_team: 0,
        analytics_json: {
          hardpoint: {
            playerZonePresence: [
              { playerId: "p1", onHillMs: 95400 },
              { playerId: "p2", onHillMs: 0 },
            ],
          },
        },
        summary_json: {},
      },
      {
        id: MATCH_2,
        team_id: TEAM_ID,
        scrim_id: null,
        map_name: "Standoff",
        mode: "snd",
        recorded_at: "1733868000000",
        duration_ms: 610000,
        score_team0: 6,
        score_team1: 4,
        focus_team: 1,
        analytics_json: null,
        summary_json: {},
      },
    ];
    dbState.matchPlayersRows = [
      {
        match_id: MATCH_1,
        team_id: TEAM_ID,
        player_uid: "p1",
        ign: "PRISM_Alpha",
        team_slot: 0,
        is_bot: false,
        is_spectator: false,
        is_pov: true,
        kills: 35,
        deaths: 20,
        assists: 10,
        score: 5200,
        damage: 4100,
        objective_ticks: 40,
        first_bloods: 2,
        match_rating: "1.340",
        clan: "PRISM",
      },
      {
        match_id: MATCH_1,
        team_id: TEAM_ID,
        player_uid: "p2",
        ign: "PRISM_Beta",
        team_slot: 0,
        is_bot: false,
        is_spectator: false,
        is_pov: false,
        kills: 28,
        deaths: 24,
        assists: 14,
        score: 4100,
        damage: 3200,
        objective_ticks: 62,
        first_bloods: 1,
        match_rating: 1.05,
        clan: "PRISM",
      },
      {
        match_id: MATCH_2,
        team_id: TEAM_ID,
        player_uid: "p1",
        ign: "PRISM_Alpha",
        team_slot: 1,
        is_bot: false,
        is_spectator: false,
        is_pov: true,
        kills: 11,
        deaths: 5,
        assists: 3,
        score: 1850,
        damage: 1400,
        objective_ticks: 2,
        first_bloods: 4,
        match_rating: 1.48,
        clan: "PRISM",
      },
    ];
    dbState.scrimsRows = [{ id: SCRIM_1, name: "Dec 10 Block", opponent: "Aura Raijin" }];
    dbState.insertedPosts = [];
    dbState.insertedAuditLogs = [];
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("extends GET/PUT /api/teams/:teamId/discord-webhook with Results fields, migration fallback, and auto-post reset on clear", async () => {
    const app = Fastify();
    await app.register(teamsRoutes);
    await app.ready();

    // 1. GET returns extended status with default template fallback
    const getRes = await app.inject({
      method: "GET",
      url: `/api/teams/${TEAM_ID}/discord-webhook`,
      headers: { authorization: "Bearer tok" },
    });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json()).toMatchObject({
      configured: true,
      autoPostImports: true,
      resultsConfigured: true,
      resultsAutoPost: true,
      resultsTemplate: DEFAULT_RESULTS_HEADER_TEMPLATE,
      resultsDefaultTier: "T2",
    });
    expect(getRes.json().resultsMaskedUrl).toContain("?thread_id=112233445566778899");

    // 2. PUT updates only template/tier while preserving existing debrief & results URLs
    const putPartial = await app.inject({
      method: "PUT",
      url: `/api/teams/${TEAM_ID}/discord-webhook`,
      headers: { authorization: "Bearer tok" },
      payload: { resultsTemplate: "**VS {opponent}** ({result})", resultsDefaultTier: "T1" },
    });
    expect(putPartial.statusCode).toBe(200);
    expect(putPartial.json()).toMatchObject({
      configured: true,
      resultsConfigured: true,
      resultsAutoPost: true,
      resultsTemplate: "**VS {opponent}** ({result})",
      resultsDefaultTier: "T1",
    });

    // 3. Clearing resultsWebhookUrl forces resultsAutoPost to false while preserving debrief webhook
    const putClear = await app.inject({
      method: "PUT",
      url: `/api/teams/${TEAM_ID}/discord-webhook`,
      headers: { authorization: "Bearer tok" },
      payload: { resultsWebhookUrl: null },
    });
    expect(putClear.statusCode).toBe(200);
    expect(putClear.json()).toMatchObject({
      configured: true,
      autoPostImports: true,
      resultsConfigured: false,
      resultsMaskedUrl: null,
      resultsAutoPost: false,
    });

    // 4. Graceful degradation when results columns are missing (Postgres 42703)
    dbState.integrationSelectError = { code: "42703", message: "undefined column" };
    const getLegacy = await app.inject({
      method: "GET",
      url: `/api/teams/${TEAM_ID}/discord-webhook`,
      headers: { authorization: "Bearer tok" },
    });
    expect(getLegacy.statusCode).toBe(200);
    expect(getLegacy.json()).toMatchObject({
      configured: true,
      resultsConfigured: false,
      resultsTemplate: DEFAULT_RESULTS_HEADER_TEMPLATE,
    });

    // 5. Player role denied
    dbState.role = "player";
    const forbidden = await app.inject({
      method: "GET",
      url: `/api/teams/${TEAM_ID}/discord-webhook`,
      headers: { authorization: "Bearer tok" },
    });
    expect(forbidden.statusCode).toBe(403);

    await app.close();
  });

  it("tests Results webhook and prepares scoreboards with numeric recordedAt, hillTimeSec, and postedMatchIds", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 })) as unknown as typeof fetch;
    globalThis.fetch = fetchMock;

    dbState.postsRows = [
      {
        id: "post-existing",
        team_id: TEAM_ID,
        match_ids: [MATCH_1],
        opponent: "Aura Raijin",
        tier: "T2",
        format_label: "311",
        series_result: "4-1",
        match_count: 1,
        posted_at: "2026-12-10T23:00:00.000Z",
      },
    ];

    const app = Fastify();
    await app.register(teamsRoutes);
    await app.ready();

    // 1. Test Results webhook
    const testRes = await app.inject({
      method: "POST",
      url: `/api/teams/${TEAM_ID}/discord-webhook/results/test`,
      headers: { authorization: "Bearer tok" },
    });
    expect(testRes.statusCode).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [testUrl, testInit] = (fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(testUrl).toBe(RESULTS_URL);
    expect(JSON.parse(testInit.body as string).embeds[0].title).toBe(
      "PRISM Results Connected · PRISM Esports",
    );

    // 2. Prepare scoreboards
    const prepRes = await app.inject({
      method: "POST",
      url: `/api/teams/${TEAM_ID}/discord-webhook/results/prepare`,
      headers: { authorization: "Bearer tok" },
      payload: { matchIds: [MATCH_1, MATCH_2] },
    });
    expect(prepRes.statusCode).toBe(200);
    const prep = prepRes.json();
    expect(prep.teamName).toBe("PRISM Esports");
    expect(prep.teamLogoUrl).toBe("https://cdn.example.com/logo.png");
    expect(prep.resultsConfig).toMatchObject({
      configured: true,
      autoPost: true,
      template: DEFAULT_RESULTS_HEADER_TEMPLATE,
      defaultTier: "T2",
    });
    expect(prep.postedMatchIds).toEqual([MATCH_1]);
    expect(prep.matches).toHaveLength(2);

    const hpMatch = prep.matches.find((m: { matchId: string }) => m.matchId === MATCH_1);
    expect(hpMatch.recordedAt).toBe(Date.parse("2026-12-10T21:00:00.000Z"));
    expect(hpMatch.scrimOpponent).toBe("Aura Raijin");
    expect(hpMatch.alreadyPostedAt).toBe("2026-12-10T23:00:00.000Z");
    expect(hpMatch.players[0].hillTimeSec).toBe(95); // 95400ms / 1000 rounded
    expect(hpMatch.players[0].matchRating).toBe(1.34);
    expect(hpMatch.players[1].hillTimeSec).toBe(62); // fallback to objective_ticks when onHillMs=0

    const sndMatch = prep.matches.find((m: { matchId: string }) => m.matchId === MATCH_2);
    expect(sndMatch.recordedAt).toBe(1733868000000);
    expect(sndMatch.alreadyPostedAt).toBeNull();
    expect(sndMatch.players[0].hillTimeSec).toBeNull();
    expect(sndMatch.players[0].firstBloods).toBe(4);

    // 3. History endpoint + graceful 42P01
    const histRes = await app.inject({
      method: "GET",
      url: `/api/teams/${TEAM_ID}/discord-webhook/results/history`,
      headers: { authorization: "Bearer tok" },
    });
    expect(histRes.statusCode).toBe(200);
    expect(histRes.json().postedMatchIds).toEqual([MATCH_1]);
    expect(histRes.json().recentPosts[0]).toMatchObject({
      opponent: "Aura Raijin",
      tier: "T2",
      formatLabel: "311",
      seriesResult: "4-1",
    });

    dbState.postsSelectError = { code: "42P01", message: "missing table" };
    const histMissing = await app.inject({
      method: "GET",
      url: `/api/teams/${TEAM_ID}/discord-webhook/results/history`,
      headers: { authorization: "Bearer tok" },
    });
    expect(histMissing.statusCode).toBe(200);
    expect(histMissing.json()).toEqual({ postedMatchIds: [], recentPosts: [] });

    await app.close();
  });

  it("posts multipart Results PNGs with 409 dedupe guard, forceRepost override, >10 file chunking, SHA-256 fingerprint, and audit log", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 })) as unknown as typeof fetch;
    globalThis.fetch = fetchMock;

    dbState.postsRows = [
      {
        id: "post-dup",
        team_id: TEAM_ID,
        match_ids: [MATCH_1],
        posted_at: "2026-12-10T23:00:00.000Z",
      },
    ];

    const app = await buildCloudServer();
    try {
      const metadata = {
        matchIds: [MATCH_2, MATCH_1],
        opponent: "Aura Raijin",
        tier: "T2",
        formatLabel: "311",
        seriesResult: "4-1",
        content: "**OPP NAME, TIER & MODE:** Aura Raijin | T2 | 311\n**RESULT:** 4-1",
      };

      // 1. Rejects duplicate post with 409 RESULTS_ALREADY_POSTED
      const dupPayload = buildRawMultipartPayload(
        { metadata: JSON.stringify(metadata) },
        [{ filename: "map1.png", data: makePngBytes(32) }],
      );
      const dupRes = await app.inject({
        method: "POST",
        url: `/api/teams/${TEAM_ID}/discord-webhook/results/post`,
        headers: {
          authorization: "Bearer tok",
          "content-type": `multipart/form-data; boundary=${dupPayload.boundary}`,
        },
        payload: dupPayload.payload,
      });
      expect(dupRes.statusCode).toBe(409);
      expect(dupRes.json()).toMatchObject({
        code: "RESULTS_ALREADY_POSTED",
        alreadyPostedMatchIds: [MATCH_1],
      });
      expect(fetchMock).not.toHaveBeenCalled();

      // 2. Rejects non-PNG attachment
      const badPngPayload = buildRawMultipartPayload(
        { metadata: JSON.stringify({ ...metadata, forceRepost: true }) },
        [{ filename: "fake.png", data: new TextEncoder().encode("plain text not png") }],
      );
      const badPngRes = await app.inject({
        method: "POST",
        url: `/api/teams/${TEAM_ID}/discord-webhook/results/post`,
        headers: {
          authorization: "Bearer tok",
          "content-type": `multipart/form-data; boundary=${badPngPayload.boundary}`,
        },
        payload: badPngPayload.payload,
      });
      expect(badPngRes.statusCode).toBe(400);

      // 2b. Rejects matchIds that do not belong to teamId
      const foreignPayload = buildRawMultipartPayload(
        {
          metadata: JSON.stringify({
            ...metadata,
            matchIds: ["77777777-7777-4777-8777-777777777777"],
            forceRepost: true,
          }),
        },
        [{ filename: "map1.png", data: makePngBytes(24) }],
      );
      const foreignRes = await app.inject({
        method: "POST",
        url: `/api/teams/${TEAM_ID}/discord-webhook/results/post`,
        headers: {
          authorization: "Bearer tok",
          "content-type": `multipart/form-data; boundary=${foreignPayload.boundary}`,
        },
        payload: foreignPayload.payload,
      });
      expect(foreignRes.statusCode).toBe(403);
      expect(foreignRes.json().code).toBe("MATCH_TEAM_MISMATCH");

      // 3. forceRepost with 12 PNGs chunks into 10 + 2 Discord multipart calls, logs fingerprint & audit
      const twelvePngs = Array.from({ length: 12 }, (_, idx) => ({
        filename: `map_${idx + 1}.png`,
        data: makePngBytes(24, idx + 1),
      }));
      const okPayload = buildRawMultipartPayload(
        { metadata: JSON.stringify({ ...metadata, forceRepost: true }) },
        twelvePngs,
      );
      const okRes = await app.inject({
        method: "POST",
        url: `/api/teams/${TEAM_ID}/discord-webhook/results/post`,
        headers: {
          authorization: "Bearer tok",
          "content-type": `multipart/form-data; boundary=${okPayload.boundary}`,
        },
        payload: okPayload.payload,
      });

      expect(okRes.statusCode).toBe(200);
      expect(okRes.json().ok).toBe(true);
      expect(okRes.json().postedMatchIds).toEqual([MATCH_2, MATCH_1]);

      expect(fetchMock).toHaveBeenCalledTimes(2);
      const chunk1Form = (fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1].body as FormData;
      const chunk2Form = (fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls[1][1].body as FormData;
      const chunk1Json = JSON.parse(chunk1Form.get("payload_json") as string);
      const chunk2Json = JSON.parse(chunk2Form.get("payload_json") as string);
      expect(chunk1Json.attachments).toHaveLength(10);
      expect(chunk1Json.content).toContain("Aura Raijin | T2 | 311");
      expect(chunk2Json.attachments).toHaveLength(2);
      expect(chunk2Json.content).toBe("(continued — maps 11–12)");

      // Verify deterministic SHA-256 seriesFingerprint over sorted unique matchIds
      const expectedFingerprint = crypto
        .createHash("sha256")
        .update([MATCH_1, MATCH_2].sort().join(","))
        .digest("hex");
      expect(dbState.insertedPosts).toHaveLength(1);
      expect(dbState.insertedPosts[0].series_fingerprint).toBe(expectedFingerprint);
      expect(dbState.insertedPosts[0].match_count).toBe(2);

      // Verify audit log
      expect(dbState.insertedAuditLogs).toHaveLength(1);
      expect(dbState.insertedAuditLogs[0].action).toBe("team.discord_results_post");
    } finally {
      await app.close();
    }
  });
});
