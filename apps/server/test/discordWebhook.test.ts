import { describe, expect, it, vi } from "vitest";
import {
  maskDiscordWebhookUrl,
  postDiscordWebhookEmbed,
  validateDiscordWebhookUrl,
} from "../src/services/discord-webhook.js";

const VALID_URL =
  "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-";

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
