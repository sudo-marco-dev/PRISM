import { z } from "zod";

const ALLOWED_DISCORD_HOSTS = new Set([
  "discord.com",
  "discordapp.com",
  "ptb.discord.com",
  "canary.discord.com",
]);

const WEBHOOK_PATH_RE = /^\/api(?:\/v\d+)?\/webhooks\/(\d{15,24})\/([A-Za-z0-9_-]{30,128})$/;
const THREAD_ID_RE = /^\d{15,24}$/;

export interface ValidatedWebhookResult {
  ok: true;
  url: string;
  webhookId: string;
}

export interface InvalidWebhookResult {
  ok: false;
  error: string;
}

/**
 * Strictly validates a Discord Webhook URL to prevent SSRF, open redirects,
 * credential smuggling, and arbitrary non-Discord outbound POSTs.
 */
export function validateDiscordWebhookUrl(
  raw: string,
): ValidatedWebhookResult | InvalidWebhookResult {
  if (typeof raw !== "string") {
    return { ok: false, error: "Webhook URL must be a string." };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "Webhook URL is required." };
  }
  if (trimmed.length > 320) {
    return { ok: false, error: "Webhook URL is too long." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Enter a valid Discord webhook URL." };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Discord webhook URL must use HTTPS." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Webhook URL must not include credentials." };
  }
  if (parsed.port) {
    return { ok: false, error: "Custom ports are not allowed on Discord webhook URLs." };
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_DISCORD_HOSTS.has(host)) {
    return {
      ok: false,
      error: "Only official Discord webhook URLs (https://discord.com/api/webhooks/...) are allowed.",
    };
  }

  const match = parsed.pathname.match(WEBHOOK_PATH_RE);
  if (!match) {
    return {
      ok: false,
      error: "Invalid Discord webhook path. Copy the full URL from Discord Channel Settings → Integrations → Webhooks.",
    };
  }

  const webhookId = match[1];
  const token = match[2];

  // Preserve optional numeric thread_id for Discord forum channels, drop everything else
  const threadId = parsed.searchParams.get("thread_id");
  const normalized = new URL(`https://${host}/api/webhooks/${webhookId}/${token}`);
  if (threadId !== null && threadId !== "") {
    if (!THREAD_ID_RE.test(threadId)) {
      return { ok: false, error: "Invalid Discord thread_id query parameter." };
    }
    normalized.searchParams.set("thread_id", threadId);
  }

  return { ok: true, url: normalized.toString(), webhookId };
}

/**
 * Masks the webhook secret token so raw credentials are never echoed back to clients.
 */
export function maskDiscordWebhookUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const check = validateDiscordWebhookUrl(raw);
  if (!check.ok) return null;
  const parsed = new URL(check.url);
  const parts = parsed.pathname.split("/").filter(Boolean);
  const id = parts[parts.length - 2] ?? "";
  const token = parts[parts.length - 1] ?? "";
  const maskedId = id.length > 8 ? `${id.slice(0, 4)}…${id.slice(-4)}` : id;
  const maskedToken = token.length > 6 ? `••••••${token.slice(-4)}` : "••••••";
  const threadSuffix = parsed.searchParams.get("thread_id")
    ? `?thread_id=${parsed.searchParams.get("thread_id")}`
    : "";
  return `https://${parsed.hostname}/api/webhooks/${maskedId}/${maskedToken}${threadSuffix}`;
}

export const discordEmbedFieldSchema = z.object({
  name: z.string().trim().min(1).max(120),
  value: z.string().trim().min(1).max(600),
  inline: z.boolean().optional(),
});

export const discordEmbedPayloadSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(1800).optional(),
  url: z
    .string()
    .trim()
    .max(500)
    .refine((u) => /^https?:\/\//i.test(u), "Embed URL must start with http:// or https://")
    .optional(),
  color: z.number().int().min(0).max(0xffffff).optional(),
  fields: z.array(discordEmbedFieldSchema).max(10).optional(),
  footer: z.string().trim().max(120).optional(),
});

export type DiscordEmbedPayload = z.infer<typeof discordEmbedPayloadSchema>;

export const DEFAULT_RESULTS_HEADER_TEMPLATE = [
  "**OPP NAME, TIER & MODE:** {opponent} | {tier} | {format}",
  "**DATE & TIME:** {date}; {time}",
  "**RESULT:** {result}",
].join("\n");

export const MAX_DISCORD_MULTIPART_FILES = 10;
export const MAX_DISCORD_PNG_BYTES = Math.floor(1.2 * 1024 * 1024);
export const MAX_DISCORD_MULTIPART_TOTAL_BYTES = 4 * 1024 * 1024;
export const MAX_DISCORD_CONTENT_CHARS = 1900;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

export function isValidPngBuffer(buf: Uint8Array): boolean {
  if (!(buf instanceof Uint8Array) || buf.byteLength < PNG_SIGNATURE.length) {
    return false;
  }
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (buf[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

export function sanitizeDiscordPngFilename(raw: string, fallbackIndex = 0): string {
  const leaf = String(raw ?? "")
    .split(/[\\/]/)
    .pop() ?? "";
  const cleaned = leaf
    .replace(/[^A-Za-z0-9_.-]+/g, "_")
    .replace(/\.{2,}/g, ".")
    .replace(/^[._-]+/, "");
  const withoutExt = cleaned.replace(/\.png$/i, "").replace(/\.+$/, "");
  const stem = withoutExt.slice(0, 96);
  const safeStem = stem && /[A-Za-z0-9]/.test(stem) ? stem : `scoreboard_${fallbackIndex + 1}`;
  return `${safeStem}.png`;
}

function neutralizeMentions(text: string): string {
  return text.replace(/@(everyone|here)/gi, "@\u200b$1");
}

function buildDiscordEmbedObject(parsedEmbed: DiscordEmbedPayload) {
  return {
    title: neutralizeMentions(parsedEmbed.title),
    ...(parsedEmbed.description ? { description: neutralizeMentions(parsedEmbed.description) } : {}),
    ...(parsedEmbed.url ? { url: parsedEmbed.url } : {}),
    color: parsedEmbed.color ?? 0xd4ff3b,
    ...(parsedEmbed.fields && parsedEmbed.fields.length > 0
      ? {
          fields: parsedEmbed.fields.map((f) => ({
            name: neutralizeMentions(f.name),
            value: neutralizeMentions(f.value),
            inline: Boolean(f.inline),
          })),
        }
      : {}),
    footer: {
      text: neutralizeMentions(parsedEmbed.footer ?? "PRISM · CODM Tactical Analytics"),
    },
    timestamp: new Date().toISOString(),
  };
}

function mapDiscordResponseStatus(
  res: Response,
): { ok: true } | { ok: false; status: number; error: string } {
  if (res.ok || res.status === 204) {
    return { ok: true };
  }
  if (res.status === 401 || res.status === 403 || res.status === 404) {
    return {
      ok: false,
      status: 400,
      error: "Discord rejected this webhook URL (invalid or deleted in Discord).",
    };
  }
  if (res.status === 429) {
    return {
      ok: false,
      status: 429,
      error: "Discord rate-limited this webhook. Wait a few seconds and retry.",
    };
  }
  return {
    ok: false,
    status: 502,
    error: `Discord returned HTTP ${res.status}.`,
  };
}

export async function postDiscordWebhookEmbed(
  webhookUrl: string,
  embed: DiscordEmbedPayload,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const validated = validateDiscordWebhookUrl(webhookUrl);
  if (!validated.ok) {
    return { ok: false, status: 400, error: validated.error };
  }

  const parsedEmbed = discordEmbedPayloadSchema.parse(embed);

  const discordBody = {
    username: "PRISM Tactical",
    allowed_mentions: { parse: [] },
    embeds: [buildDiscordEmbedObject(parsedEmbed)],
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetchImpl(validated.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "PRISM-CODM-Webhook/1.0",
      },
      body: JSON.stringify(discordBody),
      redirect: "error",
      signal: controller.signal,
    });

    return mapDiscordResponseStatus(res);
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return { ok: false, status: 504, error: "Timed out contacting Discord." };
    }
    return {
      ok: false,
      status: 502,
      error: "Could not reach Discord webhook endpoint.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export interface DiscordMultipartFile {
  filename: string;
  data: Uint8Array;
}

export interface DiscordWebhookMultipartInput {
  content?: string;
  embed?: DiscordEmbedPayload;
  files: DiscordMultipartFile[];
}

export async function postDiscordWebhookMultipart(
  webhookUrl: string,
  input: DiscordWebhookMultipartInput,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const validated = validateDiscordWebhookUrl(webhookUrl);
  if (!validated.ok) {
    return { ok: false, status: 400, error: validated.error };
  }

  if (!Array.isArray(input.files) || input.files.length < 1) {
    return { ok: false, status: 400, error: "At least one PNG image file is required." };
  }
  if (input.files.length > MAX_DISCORD_MULTIPART_FILES) {
    return {
      ok: false,
      status: 400,
      error: `Discord allows at most ${MAX_DISCORD_MULTIPART_FILES} image attachments per message.`,
    };
  }

  let totalBytes = 0;
  const usedNames = new Set<string>();
  const preparedFiles: Array<{ filename: string; data: Uint8Array }> = [];

  for (let idx = 0; idx < input.files.length; idx++) {
    const file = input.files[idx];
    if (!file || !isValidPngBuffer(file.data)) {
      return { ok: false, status: 400, error: "All attachments must be valid PNG images." };
    }
    if (file.data.byteLength > MAX_DISCORD_PNG_BYTES) {
      return {
        ok: false,
        status: 413,
        error: "Each PNG attachment must be 1.2 MiB or smaller.",
      };
    }
    totalBytes += file.data.byteLength;
    if (totalBytes > MAX_DISCORD_MULTIPART_TOTAL_BYTES) {
      return {
        ok: false,
        status: 413,
        error: "Combined PNG attachments exceed the 4.0 MiB Discord batch limit.",
      };
    }

    let safeName = sanitizeDiscordPngFilename(file.filename, idx);
    if (usedNames.has(safeName)) {
      const stem = safeName.slice(0, -4);
      safeName = `${stem}_${idx + 1}.png`;
    }
    usedNames.add(safeName);
    preparedFiles.push({ filename: safeName, data: file.data });
  }

  const rawContent = typeof input.content === "string" ? input.content.trim() : "";
  const safeContent = rawContent
    ? neutralizeMentions(rawContent).slice(0, MAX_DISCORD_CONTENT_CHARS)
    : undefined;

  let embedObj: ReturnType<typeof buildDiscordEmbedObject> | undefined;
  if (input.embed !== undefined) {
    const parsedEmbed = discordEmbedPayloadSchema.safeParse(input.embed);
    if (!parsedEmbed.success) {
      return { ok: false, status: 400, error: "Invalid Discord embed payload." };
    }
    embedObj = buildDiscordEmbedObject(parsedEmbed.data);
  }

  const payloadJson: Record<string, unknown> = {
    username: "PRISM Tactical",
    allowed_mentions: { parse: [] },
    ...(safeContent ? { content: safeContent } : {}),
    ...(embedObj ? { embeds: [embedObj] } : {}),
    attachments: preparedFiles.map((f, idx) => ({
      id: idx,
      filename: f.filename,
    })),
  };

  const form = new FormData();
  form.append("payload_json", JSON.stringify(payloadJson));
  for (let idx = 0; idx < preparedFiles.length; idx++) {
    const f = preparedFiles[idx];
    form.append(
      `files[${idx}]`,
      new Blob([new Uint8Array(f.data)], { type: "image/png" }),
      f.filename,
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetchImpl(validated.url, {
      method: "POST",
      headers: {
        "User-Agent": "PRISM-CODM-Webhook/1.0",
      },
      body: form,
      redirect: "error",
      signal: controller.signal,
    });

    return mapDiscordResponseStatus(res);
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return { ok: false, status: 504, error: "Timed out contacting Discord." };
    }
    return {
      ok: false,
      status: 502,
      error: "Could not reach Discord webhook endpoint.",
    };
  } finally {
    clearTimeout(timer);
  }
}
