import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  Send,
  Trash2,
} from "lucide-react";
import {
  DEFAULT_RESULTS_HEADER_TEMPLATE,
  fetchTeamDiscordWebhook,
  testTeamDiscordWebhook,
  testTeamResultsWebhook,
  updateTeamDiscordWebhook,
  type TeamDiscordWebhookStatus,
} from "../lib/cloudApi";
import { renderResultsHeaderText } from "../lib/resultsSeriesGrouper";

export interface DiscordWebhookManagerProps {
  teamId: string;
  onStatusMessage?: (msg: string) => void;
  onAuditChanged?: () => void;
}

const DISCORD_WEBHOOK_RE =
  /^https:\/\/(discord\.com|discordapp\.com|ptb\.discord\.com|canary\.discord\.com)\/api(\/v\d+)?\/webhooks\/\d+\/[A-Za-z0-9_-]+/i;

const TEMPLATE_TOKENS = [
  "{opponent}",
  "{tier}",
  "{format}",
  "{date}",
  "{time}",
  "{result}",
  "{team}",
  "{maps}",
] as const;

type WebhookTab = "debrief" | "results";

export const DiscordWebhookManager: React.FC<DiscordWebhookManagerProps> = ({
  teamId,
  onStatusMessage,
  onAuditChanged,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<WebhookTab>("debrief");
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<TeamDiscordWebhookStatus>({
    configured: false,
    maskedUrl: null,
    autoPostImports: false,
    resultsConfigured: false,
    resultsMaskedUrl: null,
    resultsAutoPost: false,
    resultsTemplate: DEFAULT_RESULTS_HEADER_TEMPLATE,
    resultsDefaultTier: null,
    updatedAt: null,
  });

  // Debrief webhook form state
  const [urlInput, setUrlInput] = useState("");
  const [autoPost, setAutoPost] = useState(false);

  // Scrim Results webhook form state
  const [resultsUrlInput, setResultsUrlInput] = useState("");
  const [resultsAutoPost, setResultsAutoPost] = useState(false);
  const [resultsDefaultTier, setResultsDefaultTier] = useState("");
  const [resultsTemplate, setResultsTemplate] = useState(DEFAULT_RESULTS_HEADER_TEMPLATE);
  const templateRef = useRef<HTMLTextAreaElement | null>(null);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);

  const syncFromStatus = useCallback((res: TeamDiscordWebhookStatus) => {
    setStatus(res);
    setAutoPost(Boolean(res.autoPostImports));
    setResultsAutoPost(Boolean(res.resultsAutoPost));
    setResultsDefaultTier(res.resultsDefaultTier ?? "");
    setResultsTemplate(
      res.resultsTemplate && res.resultsTemplate.trim().length > 0
        ? res.resultsTemplate
        : DEFAULT_RESULTS_HEADER_TEMPLATE,
    );
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchTeamDiscordWebhook(teamId);
      syncFromStatus(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not load Discord settings");
    } finally {
      setLoading(false);
    }
  }, [syncFromStatus, teamId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleTabSwitch = (nextTab: WebhookTab) => {
    setActiveTab(nextTab);
    setErrorMsg(null);
    setLocalSuccess(null);
  };

  const handleSaveDebrief = async (e: React.FormEvent) => {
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
        if (!DISCORD_WEBHOOK_RE.test(trimmed)) {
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
      syncFromStatus(next);
      setUrlInput("");
      const msg = trimmed ? "Debrief Discord webhook saved." : "Debrief webhook settings updated.";
      setLocalSuccess(msg);
      onStatusMessage?.(msg);
      onAuditChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save Discord webhook");
    } finally {
      setSaving(false);
    }
  };

  const handleTestDebrief = async () => {
    setTesting(true);
    setErrorMsg(null);
    setLocalSuccess(null);
    try {
      await testTeamDiscordWebhook(teamId);
      setLocalSuccess("Test message posted to your Debrief Discord channel!");
      onStatusMessage?.("Sent test message to team Debrief Discord.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to send test Discord message");
    } finally {
      setTesting(false);
    }
  };

  const handleRemoveDebrief = async () => {
    setSaving(true);
    setErrorMsg(null);
    setLocalSuccess(null);
    try {
      const next = await updateTeamDiscordWebhook(teamId, {
        webhookUrl: null,
        autoPostImports: false,
      });
      syncFromStatus(next);
      setUrlInput("");
      setLocalSuccess("Debrief Discord webhook removed.");
      onStatusMessage?.("Removed team Debrief Discord webhook.");
      onAuditChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to remove Discord webhook");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveResults = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setLocalSuccess(null);
    try {
      const trimmedUrl = resultsUrlInput.trim();
      const trimmedTier = resultsDefaultTier.trim();
      const trimmedTemplate = resultsTemplate.trim();

      const payload: {
        resultsWebhookUrl?: string | null;
        resultsAutoPost: boolean;
        resultsDefaultTier: string | null;
        resultsTemplate: string | null;
      } = {
        resultsAutoPost,
        resultsDefaultTier: trimmedTier || null,
        resultsTemplate: trimmedTemplate || null,
      };

      if (trimmedUrl) {
        if (!DISCORD_WEBHOOK_RE.test(trimmedUrl)) {
          setErrorMsg("Enter an official Discord webhook URL (https://discord.com/api/webhooks/...).");
          setSaving(false);
          return;
        }
        payload.resultsWebhookUrl = trimmedUrl;
      } else if (!status.resultsConfigured) {
        setErrorMsg("Paste your Scrim Results Discord webhook URL first.");
        setSaving(false);
        return;
      }

      const next = await updateTeamDiscordWebhook(teamId, payload);
      syncFromStatus(next);
      setResultsUrlInput("");
      const msg = trimmedUrl
        ? "Scrim Results webhook saved."
        : "Scrim Results webhook settings updated.";
      setLocalSuccess(msg);
      onStatusMessage?.(msg);
      onAuditChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save Results webhook");
    } finally {
      setSaving(false);
    }
  };

  const handleTestResults = async () => {
    setTesting(true);
    setErrorMsg(null);
    setLocalSuccess(null);
    try {
      await testTeamResultsWebhook(teamId);
      setLocalSuccess("Test message posted to your Scrim Results Discord channel/thread!");
      onStatusMessage?.("Sent test message to team Results Discord.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to send test Results message");
    } finally {
      setTesting(false);
    }
  };

  const handleRemoveResults = async () => {
    setSaving(true);
    setErrorMsg(null);
    setLocalSuccess(null);
    try {
      const next = await updateTeamDiscordWebhook(teamId, {
        resultsWebhookUrl: null,
        resultsAutoPost: false,
      });
      syncFromStatus(next);
      setResultsUrlInput("");
      setLocalSuccess("Scrim Results webhook removed.");
      onStatusMessage?.("Removed team Scrim Results webhook.");
      onAuditChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to remove Results webhook");
    } finally {
      setSaving(false);
    }
  };

  const insertToken = (token: string) => {
    const el = templateRef.current;
    if (!el) {
      setResultsTemplate((prev) => `${prev}${prev.endsWith(" ") || prev.endsWith("\n") ? "" : " "}${token}`);
      return;
    }
    const start = el.selectionStart ?? resultsTemplate.length;
    const end = el.selectionEnd ?? resultsTemplate.length;
    const next = `${resultsTemplate.slice(0, start)}${token}${resultsTemplate.slice(end)}`;
    setResultsTemplate(next);
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const templatePreview = useMemo(() => {
    return renderResultsHeaderText(resultsTemplate || DEFAULT_RESULTS_HEADER_TEMPLATE, {
      opponent: "aura raijin",
      tier: resultsDefaultTier.trim() || "c/thbt",
      format: "311",
      date: "DEC 10",
      time: "9PM",
      result: "4-1",
      team: "Your Roster",
      maps: 5,
    });
  }, [resultsDefaultTier, resultsTemplate]);

  const anyConfigured = status.configured || Boolean(status.resultsConfigured);

  return (
    <div
      data-testid="discord-webhook-manager"
      className="rounded-lg border border-white/[0.08] bg-surface overflow-hidden text-xs"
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
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-semibold text-bone">Discord Webhooks</span>
              {loading ? (
                <span className="text-[10px] text-ink-3">Checking…</span>
              ) : (
                <>
                  {status.configured && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                      <CheckCircle2 className="w-2.5 h-2.5" aria-hidden="true" />
                      Debrief
                    </span>
                  )}
                  {status.resultsConfigured && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-prism/35 bg-prism/12 px-2 py-0.5 text-[10px] font-medium text-prism">
                      <ImageIcon className="w-2.5 h-2.5" aria-hidden="true" />
                      Results
                    </span>
                  )}
                  {!anyConfigured && (
                    <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-ink-3">
                      Not configured
                    </span>
                  )}
                </>
              )}
            </div>
            <p className="text-[11px] text-ink-2 truncate mt-0.5">
              {anyConfigured
                ? [
                    status.configured && status.maskedUrl ? `Debrief: ${status.maskedUrl}` : null,
                    status.resultsConfigured && status.resultsMaskedUrl
                      ? `Results: ${status.resultsMaskedUrl}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : "Post Debrief coaching embeds & automated HD Match Results scoreboards to Discord"}
            </p>
          </div>
        </div>
        {expanded ? (
          <ChevronUp className="w-4 h-4 text-ink-3 shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-ink-3 shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="px-3.5 pb-3.5 pt-2.5 border-t border-white/[0.08] space-y-3">
          {/* 2-Slot Webhook Switcher */}
          <div
            role="tablist"
            aria-label="Discord webhook slots"
            className="grid grid-cols-2 gap-1.5 rounded-[6px] border border-white/[0.08] bg-canvas p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "debrief"}
              data-testid="discord-tab-debrief"
              onClick={() => handleTabSwitch("debrief")}
              className={`h-[34px] rounded-[5px] px-2.5 text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                activeTab === "debrief"
                  ? "bg-raised text-bone border border-white/[0.12]"
                  : "text-ink-2 hover:text-bone border border-transparent"
              }`}
            >
              <Bell className="w-3.5 h-3.5 text-prism shrink-0" aria-hidden="true" />
              <span className="truncate">Debrief & Coaching</span>
              {status.configured && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "results"}
              data-testid="discord-tab-results"
              onClick={() => handleTabSwitch("results")}
              className={`h-[34px] rounded-[5px] px-2.5 text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                activeTab === "results"
                  ? "bg-raised text-bone border border-white/[0.12]"
                  : "text-ink-2 hover:text-bone border border-transparent"
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5 text-prism shrink-0" aria-hidden="true" />
              <span className="truncate">Scrim Results</span>
              {status.resultsConfigured && (
                <span className="w-1.5 h-1.5 rounded-full bg-prism shrink-0" aria-hidden="true" />
              )}
            </button>
          </div>

          {activeTab === "debrief" ? (
            <form onSubmit={(e) => void handleSaveDebrief(e)} className="space-y-3">
              <div className="space-y-1">
                <label htmlFor="team-discord-webhook-input" className="text-[11px] text-bone font-medium">
                  {status.configured ? "Replace Debrief Webhook URL" : "Debrief Channel Webhook URL"}
                </label>
                {status.configured && status.maskedUrl && (
                  <p className="text-[10.5px] text-ink-3 font-mono truncate">
                    Active: {status.maskedUrl}
                  </p>
                )}
                <input
                  id="team-discord-webhook-input"
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://discord.com/api/webhooks/..."
                  autoComplete="off"
                  className="w-full h-[38px] rounded-[6px] border border-white/12 bg-canvas px-3 text-xs text-bone placeholder:text-ink-3 focus:outline-none focus:border-prism/60"
                />
                <p className="text-[10.5px] text-ink-3">
                  For private team channels (e.g. #scrims): receives Debrief cards & Team Stats embeds. Stored server-side only.
                </p>
              </div>

              <label className="flex items-center justify-between gap-2 rounded-[6px] border border-white/[0.07] bg-canvas px-3 py-2 cursor-pointer">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-bone">Auto-post summary on scrim import</div>
                  <div className="text-[10.5px] text-ink-3">
                    Send a quick debrief ping when individual replays finish importing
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
                  className="h-[36px] px-3.5 rounded-[6px] bg-prism text-prism-ink font-semibold inline-flex items-center gap-1.5 hover:brightness-110 disabled:opacity-45"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {status.configured && !urlInput.trim() ? "Save Settings" : "Save Webhook"}
                </button>

                {status.configured && (
                  <>
                    <button
                      type="button"
                      disabled={saving || testing}
                      onClick={() => void handleTestDebrief()}
                      className="h-[36px] px-3 rounded-[6px] border border-white/[0.12] bg-canvas text-bone font-medium inline-flex items-center gap-1.5 hover:bg-raised hover:border-prism/40 disabled:opacity-45 transition-colors"
                    >
                      {testing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      Send Test
                    </button>
                    <button
                      type="button"
                      disabled={saving || testing}
                      onClick={() => void handleRemoveDebrief()}
                      className="h-[36px] px-3 rounded-[6px] border border-rose-500/35 bg-rose-500/10 text-rose-200 font-medium inline-flex items-center gap-1.5 hover:bg-rose-500/20 disabled:opacity-45"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  </>
                )}
              </div>
            </form>
          ) : (
            <form onSubmit={(e) => void handleSaveResults(e)} className="space-y-3">
              <div className="space-y-1">
                <label htmlFor="team-discord-results-webhook-input" className="text-[11px] text-bone font-medium">
                  {status.resultsConfigured
                    ? "Replace Scrim Results Webhook URL"
                    : "Scrim Results Channel / Forum Thread Webhook URL"}
                </label>
                {status.resultsConfigured && status.resultsMaskedUrl && (
                  <p className="text-[10.5px] text-ink-3 font-mono truncate">
                    Active: {status.resultsMaskedUrl}
                  </p>
                )}
                <input
                  id="team-discord-results-webhook-input"
                  data-testid="discord-results-url-input"
                  type="url"
                  value={resultsUrlInput}
                  onChange={(e) => setResultsUrlInput(e.target.value)}
                  placeholder="https://discord.com/api/webhooks/...?thread_id=..."
                  autoComplete="off"
                  className="w-full h-[38px] rounded-[6px] border border-white/12 bg-canvas px-3 text-xs text-bone placeholder:text-ink-3 focus:outline-none focus:border-prism/60"
                />
                <p className="text-[10.5px] text-ink-3">
                  Posts your org header + HD 5v5 Scoreboard PNG cards as a gallery grid. For a Forum thread (e.g. #scrim-results), append <code className="text-bone">?thread_id=THREAD_ID</code>.
                </p>
              </div>

              <div className="space-y-1">
                <label htmlFor="team-discord-results-tier-input" className="text-[11px] text-bone font-medium">
                  Default Tier / Division
                </label>
                <input
                  id="team-discord-results-tier-input"
                  data-testid="discord-results-tier-input"
                  type="text"
                  maxLength={60}
                  value={resultsDefaultTier}
                  onChange={(e) => setResultsDefaultTier(e.target.value)}
                  placeholder="e.g. c/thbt, T1, Garena Open"
                  className="w-full h-[36px] rounded-[6px] border border-white/12 bg-canvas px-3 text-xs text-bone placeholder:text-ink-3 focus:outline-none focus:border-prism/60"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="team-discord-results-template" className="text-[11px] text-bone font-medium">
                    Org Header Template
                  </label>
                  <button
                    type="button"
                    onClick={() => setResultsTemplate(DEFAULT_RESULTS_HEADER_TEMPLATE)}
                    className="inline-flex items-center gap-1 text-[10.5px] text-ink-2 hover:text-prism transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    Reset default
                  </button>
                </div>
                <textarea
                  ref={templateRef}
                  id="team-discord-results-template"
                  data-testid="discord-results-template-input"
                  rows={3}
                  maxLength={600}
                  value={resultsTemplate}
                  onChange={(e) => setResultsTemplate(e.target.value)}
                  className="w-full rounded-[6px] border border-white/12 bg-canvas px-3 py-2 text-xs font-mono text-bone placeholder:text-ink-3 focus:outline-none focus:border-prism/60 resize-y"
                />
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-[10px] text-ink-3 mr-1">Insert:</span>
                  {TEMPLATE_TOKENS.map((token) => (
                    <button
                      key={token}
                      type="button"
                      onClick={() => insertToken(token)}
                      className="rounded border border-white/[0.10] bg-canvas px-1.5 py-0.5 text-[10px] font-mono text-ink-2 hover:text-prism hover:border-prism/40 transition-colors"
                    >
                      {token}
                    </button>
                  ))}
                </div>
                <div className="rounded-[6px] border border-white/[0.07] bg-inset px-3 py-2 space-y-1">
                  <div className="text-[10px] uppercase tracking-wider text-ink-3 font-medium">
                    Live Discord Header Preview
                  </div>
                  <pre className="text-[11px] text-bone font-sans whitespace-pre-wrap break-words leading-relaxed">
                    {templatePreview}
                  </pre>
                </div>
              </div>

              <label className="flex items-center justify-between gap-2 rounded-[6px] border border-white/[0.07] bg-canvas px-3 py-2 cursor-pointer">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-bone">
                    Zero-click auto-post after batch upload
                  </div>
                  <div className="text-[10.5px] text-ink-3">
                    Off = opens Smart Review popup to confirm Opponent, Tier & Format before posting. On = posts immediately using auto-detected values.
                  </div>
                </div>
                <input
                  type="checkbox"
                  data-testid="discord-results-autopost-toggle"
                  checked={resultsAutoPost}
                  onChange={(e) => setResultsAutoPost(e.target.checked)}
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
                  data-testid="discord-results-save-btn"
                  disabled={saving || testing}
                  className="h-[36px] px-3.5 rounded-[6px] bg-prism text-prism-ink font-semibold inline-flex items-center gap-1.5 hover:brightness-110 disabled:opacity-45"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {status.resultsConfigured && !resultsUrlInput.trim()
                    ? "Save Results Settings"
                    : "Save Results Hook"}
                </button>

                {status.resultsConfigured && (
                  <>
                    <button
                      type="button"
                      data-testid="discord-results-test-btn"
                      disabled={saving || testing}
                      onClick={() => void handleTestResults()}
                      className="h-[36px] px-3 rounded-[6px] border border-white/[0.12] bg-canvas text-bone font-medium inline-flex items-center gap-1.5 hover:bg-raised hover:border-prism/40 disabled:opacity-45 transition-colors"
                    >
                      {testing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      Send Test
                    </button>
                    <button
                      type="button"
                      disabled={saving || testing}
                      onClick={() => void handleRemoveResults()}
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
      )}
    </div>
  );
};
