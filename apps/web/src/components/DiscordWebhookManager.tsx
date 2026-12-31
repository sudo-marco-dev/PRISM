import React, { useCallback, useEffect, useState } from "react";
import {
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Send,
  Trash2,
} from "lucide-react";
import {
  fetchTeamDiscordWebhook,
  testTeamDiscordWebhook,
  updateTeamDiscordWebhook,
  type TeamDiscordWebhookStatus,
} from "../lib/cloudApi";

export interface DiscordWebhookManagerProps {
  teamId: string;
  onStatusMessage?: (msg: string) => void;
  onAuditChanged?: () => void;
}

export const DiscordWebhookManager: React.FC<DiscordWebhookManagerProps> = ({
  teamId,
  onStatusMessage,
  onAuditChanged,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<TeamDiscordWebhookStatus>({
    configured: false,
    maskedUrl: null,
    autoPostImports: false,
    updatedAt: null,
  });
  const [urlInput, setUrlInput] = useState("");
  const [autoPost, setAutoPost] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchTeamDiscordWebhook(teamId);
      setStatus(res);
      setAutoPost(res.autoPostImports);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not load Discord settings");
    } finally {
      setLoading(false);
    }
  }, [teamId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setLocalSuccess(null);
    try {
      const trimmed = urlInput.trim();
      const payload: { webhookUrl?: string | null; autoPostImports: boolean } = {
        autoPostImports: autoPost,
      };
      if (trimmed) {
        if (!/^https:\/\/(discord\.com|discordapp\.com|ptb\.discord\.com|canary\.discord\.com)\/api(\/v\d+)?\/webhooks\/\d+\/[A-Za-z0-9_-]+/i.test(trimmed)) {
          setErrorMsg("Enter an official Discord webhook URL (https://discord.com/api/webhooks/...).");
          setSaving(false);
          return;
        }
        payload.webhookUrl = trimmed;
      } else if (!status.configured) {
        setErrorMsg("Paste your Discord webhook URL first.");
        setSaving(false);
        return;
      }
      const next = await updateTeamDiscordWebhook(teamId, payload);
      setStatus(next);
      setAutoPost(next.autoPostImports);
      setUrlInput("");
      const msg = trimmed ? "Discord webhook saved." : "Discord webhook settings updated.";
      setLocalSuccess(msg);
      onStatusMessage?.(msg);
      onAuditChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save Discord webhook");
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setErrorMsg(null);
    setLocalSuccess(null);
    try {
      await testTeamDiscordWebhook(teamId);
      setLocalSuccess("Test message posted to your Discord channel!");
      onStatusMessage?.("Sent test message to team Discord.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to send test Discord message");
    } finally {
      setTesting(false);
    }
  };

  const handleRemove = async () => {
    setSaving(true);
    setErrorMsg(null);
    setLocalSuccess(null);
    try {
      const next = await updateTeamDiscordWebhook(teamId, {
        webhookUrl: null,
        autoPostImports: false,
      });
      setStatus(next);
      setAutoPost(false);
      setUrlInput("");
      setLocalSuccess("Discord webhook removed.");
      onStatusMessage?.("Removed team Discord webhook.");
      onAuditChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to remove Discord webhook");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      data-testid="discord-webhook-manager"
      className="rounded-lg border border-white/[0.08] bg-[#101214] overflow-hidden text-xs"
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-white/[0.02] transition-colors text-left"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-7 h-7 rounded-[6px] border border-white/[0.10] bg-canvas text-prism flex items-center justify-center shrink-0">
            <Bell className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-[#f4f5f7]">Discord Webhook</span>
              {loading ? (
                <span className="text-[10px] text-[#949ca8]">Checking…</span>
              ) : status.configured ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                  <CheckCircle2 className="w-2.5 h-2.5" aria-hidden="true" />
                  Connected
                </span>
              ) : (
                <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-[#949ca8]">
                  Not configured
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#949ca8] truncate mt-0.5">
              {status.configured && status.maskedUrl
                ? status.maskedUrl
                : "Post 1-click Scrim Debrief & Team Stats embeds straight to your team Discord"}
            </p>
          </div>
        </div>
        {expanded ? (
          <ChevronUp className="w-4 h-4 text-[#949ca8] shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-[#949ca8] shrink-0" />
        )}
      </button>

      {expanded && (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="px-3.5 pb-3.5 pt-2.5 border-t border-white/[0.08] space-y-3"
        >
          <div className="space-y-1">
            <label htmlFor="team-discord-webhook-input" className="text-[11px] text-[#c7ccd6] font-medium">
              {status.configured ? "Replace Discord Webhook URL" : "Discord Channel Webhook URL"}
            </label>
            <input
              id="team-discord-webhook-input"
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://discord.com/api/webhooks/..."
              autoComplete="off"
              className="w-full h-[38px] rounded-[6px] border border-white/12 bg-[#08090a] px-3 text-sm sm:text-xs text-[#f4f5f7] placeholder:text-[#666d7a] focus:outline-none focus:border-prism/60"
            />
            <p className="text-[10.5px] text-[#8b93a2]">
              In Discord: Channel Settings → Integrations → Webhooks → Copy Webhook URL. Stored securely server-side (never exposed to players).
            </p>
          </div>

          <label className="flex items-center justify-between gap-2 rounded-[6px] border border-white/[0.07] bg-[#0b0d10] px-3 py-2 cursor-pointer">
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-[#f4f5f7]">Auto-post summary on scrim import</div>
              <div className="text-[10.5px] text-[#8b93a2]">
                Enable automated debrief reminders when new scrim sessions finish importing
              </div>
            </div>
            <input
              type="checkbox"
              checked={autoPost}
              onChange={(e) => setAutoPost(e.target.checked)}
              className="accent-prism shrink-0"
            />
          </label>

          {errorMsg && (
            <div className="rounded-[6px] border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
              {errorMsg}
            </div>
          )}

          {localSuccess && (
            <div className="rounded-[6px] border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200">
              {localSuccess}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={saving || testing}
              className="h-[36px] px-3.5 rounded-[6px] bg-prism text-[#08090a] font-semibold inline-flex items-center gap-1.5 hover:brightness-110 disabled:opacity-45"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {status.configured && !urlInput.trim() ? "Save Settings" : "Save Webhook"}
            </button>

            {status.configured && (
              <>
                <button
                  type="button"
                  disabled={saving || testing}
                  onClick={() => void handleTest()}
                  className="h-[36px] px-3 rounded-[6px] border border-white/[0.12] bg-canvas text-bone font-medium inline-flex items-center gap-1.5 hover:bg-raised hover:border-prism/40 disabled:opacity-45 transition-colors"
                >
                  {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  Send Test
                </button>
                <button
                  type="button"
                  disabled={saving || testing}
                  onClick={() => void handleRemove()}
                  className="h-[36px] px-3 rounded-[6px] border border-rose-500/35 bg-rose-500/10 text-rose-200 font-medium inline-flex items-center gap-1.5 hover:bg-rose-500/20 disabled:opacity-45"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove
                </button>
              </>
            )}
          </div>
        </form>
      )}
    </div>
  );
};
