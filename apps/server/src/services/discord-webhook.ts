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

function neutralizeMentions(text: string): string {
  return text.replace(/@(everyone|here)/gi, "@\u200b$1");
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
    embeds: [
      {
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
          text: parsedEmbed.footer ?? "PRISM · CODM Tactical Analytics",
        },
        timestamp: new Date().toISOString(),
      },
    ],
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
