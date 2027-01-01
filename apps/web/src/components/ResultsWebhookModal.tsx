import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Send,
  X,
} from "lucide-react";
import {
  DEFAULT_RESULTS_HEADER_TEMPLATE,
  postTeamDiscordResultsMultipart,
  type PrepareDiscordResultsResponse,
  type ResultsMatchScoreboard,
} from "../lib/cloudApi";
import {
  groupMatchesByOpponentSeries,
  inferScrimFormatCode,
  renderResultsHeaderText,
  SCRIM_FORMAT_PRESETS,
  type OpponentSeriesGroup,
} from "../lib/resultsSeriesGrouper";
import { renderMatchScoreboardPng } from "../lib/scoreboardCardRenderer";
import { ModalDetent } from "./MotionPrimitives";

export interface ResultsWebhookModalProps {
  open: boolean;
  teamId: string;
  prepared: PrepareDiscordResultsResponse | null;
  loading?: boolean;
  initialError?: string | null;
  onClose: () => void;
  onPosted?: (result: {
    postedMatchIds: string[];
    seriesCount: number;
    message: string;
  }) => void;
}

interface SeriesDraft {
  seriesKey: string;
  opponent: string;
  tier: string;
  format: string;
  formatCustomTouched: boolean;
  date: string;
  time: string;
  includedMatchIds: string[];
  forceRepost: boolean;
  postedSuccess: boolean;
}

interface RenderedCardAsset {
  blob: Blob;
  dataUrl: string;
  filename: string;
}

function computeRecord(matches: ResultsMatchScoreboard[]): {
  wins: number;
  losses: number;
  draws: number;
  seriesResult: string;
} {
  let wins = 0;
  let losses = 0;
  let draws = 0;
  for (const m of matches) {
    const us = m.finalScore[m.focusTeam] ?? 0;
    const opp = m.finalScore[m.focusTeam === 0 ? 1 : 0] ?? 0;
    if (us > opp) wins += 1;
    else if (us < opp) losses += 1;
    else draws += 1;
  }
  const seriesResult = draws > 0 ? `${wins}-${losses}-${draws}` : `${wins}-${losses}`;
  return { wins, losses, draws, seriesResult };
}

function formatModeShort(mode: string): string {
  const low = mode.toLowerCase();
  if (low === "hardpoint") return "HP";
  if (low === "snd") return "S&D";
  if (low === "control") return "CTRL";
  return mode.toUpperCase();
}

/**
 * Headless helper used when a team enables Zero-Click Auto-Post after batch upload.
 * Renders HD scoreboard PNGs for each unposted Opponent Series and posts them sequentially.
 */
export async function autoPostPreparedResults(
  teamId: string,
  prepared: PrepareDiscordResultsResponse,
  opts?: { skipAlreadyPosted?: boolean },
): Promise<{ postedSeries: number; postedMatchIds: string[]; skippedCount: number }> {
  if (!prepared.resultsConfig.configured) {
    return { postedSeries: 0, postedMatchIds: [], skippedCount: prepared.matches.length };
  }
  const postedSet = new Set(prepared.postedMatchIds);
  const skipAlready = opts?.skipAlreadyPosted ?? true;
  const eligibleMatches = skipAlready
    ? prepared.matches.filter((m) => !postedSet.has(m.matchId) && !m.alreadyPostedAt)
    : prepared.matches;

  const skippedCount = prepared.matches.length - eligibleMatches.length;
  if (eligibleMatches.length === 0) {
    return { postedSeries: 0, postedMatchIds: [], skippedCount };
  }

  const groups = groupMatchesByOpponentSeries(eligibleMatches, postedSet);
  const template = prepared.resultsConfig.template || DEFAULT_RESULTS_HEADER_TEMPLATE;
  const defaultTier = prepared.resultsConfig.defaultTier ?? "";
  const allPostedIds: string[] = [];
  let postedSeries = 0;

  for (const group of groups) {
    const files: Array<{ filename: string; blob: Blob }> = [];
    for (let idx = 0; idx < group.matches.length; idx++) {
      const m = group.matches[idx];
      const rendered = await renderMatchScoreboardPng(m, {
        teamName: prepared.teamName,
        opponentName: group.inferredOpponent,
        mapIndex: idx + 1,
        mapTotal: group.matches.length,
        teamLogoUrl: prepared.teamLogoUrl,
      });
      files.push({ filename: rendered.filename, blob: rendered.blob });
    }

    const content = renderResultsHeaderText(template, {
      opponent: group.inferredOpponent,
      tier: defaultTier,
      format: group.inferredFormat,
      date: group.formattedDate,
      time: group.formattedTime,
      result: group.seriesResult,
      team: prepared.teamName,
      maps: group.matches.length,
    });

    const res = await postTeamDiscordResultsMultipart(teamId, {
      matchIds: group.matchIds,
      opponent: group.inferredOpponent,
      tier: defaultTier || null,
      formatLabel: group.inferredFormat,
      seriesResult: group.seriesResult,
      content,
      forceRepost: !skipAlready,
      files,
    });
    postedSeries += 1;
    allPostedIds.push(...res.postedMatchIds);
  }

  return { postedSeries, postedMatchIds: allPostedIds, skippedCount };
}

export const ResultsWebhookModal: React.FC<ResultsWebhookModalProps> = ({
  open,
  teamId,
  prepared,
  loading = false,
  initialError = null,
  onClose,
  onPosted,
}) => {
  const postedSet = useMemo(
    () => new Set(prepared?.postedMatchIds ?? []),
    [prepared?.postedMatchIds],
  );

  const seriesGroups: OpponentSeriesGroup[] = useMemo(() => {
    if (!prepared || prepared.matches.length === 0) return [];
    return groupMatchesByOpponentSeries(prepared.matches, postedSet);
  }, [prepared, postedSet]);

  const [drafts, setDrafts] = useState<Record<string, SeriesDraft>>({});
  const [activeKey, setActiveKey] = useState<string>("");
  const [renderedCards, setRenderedCards] = useState<Record<string, RenderedCardAsset>>({});
  const [renderingActive, setRenderingActive] = useState(false);
  const [lightboxMatchId, setLightboxMatchId] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);
  const [postingStatus, setPostingStatus] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Initialize drafts whenever a new prepared payload loads
  useEffect(() => {
    if (!open || !prepared || seriesGroups.length === 0) return;
    const defaultTier = prepared.resultsConfig.defaultTier ?? "";
    const nextDrafts: Record<string, SeriesDraft> = {};
    for (const g of seriesGroups) {
      nextDrafts[g.seriesKey] = {
        seriesKey: g.seriesKey,
        opponent: g.inferredOpponent,
        tier: defaultTier,
        format: g.inferredFormat,
        formatCustomTouched: false,
        date: g.formattedDate,
        time: g.formattedTime,
        includedMatchIds: [...g.matchIds],
        forceRepost: false,
        postedSuccess: false,
      };
    }
    setDrafts(nextDrafts);
    setActiveKey(seriesGroups[0].seriesKey);
    setRenderedCards({});
    setLightboxMatchId(null);
    setErrorMsg(initialError);
    setSuccessMsg(null);
    setPostingStatus(null);
  }, [initialError, open, prepared, seriesGroups]);

  const activeGroup = useMemo(
    () => seriesGroups.find((g) => g.seriesKey === activeKey) ?? seriesGroups[0] ?? null,
    [activeKey, seriesGroups],
  );

  const activeDraft = activeGroup ? drafts[activeGroup.seriesKey] ?? null : null;

  const updateActiveDraft = useCallback(
    (updater: (prev: SeriesDraft) => SeriesDraft) => {
      if (!activeGroup) return;
      const key = activeGroup.seriesKey;
      setDrafts((prev) => {
        const current = prev[key];
        if (!current) return prev;
        return { ...prev, [key]: updater(current) };
      });
    },
    [activeGroup],
  );

  const activeIncludedMatches = useMemo(() => {
    if (!activeGroup || !activeDraft) return [];
    const inc = new Set(activeDraft.includedMatchIds);
    return activeGroup.matches.filter((m) => inc.has(m.matchId));
  }, [activeDraft, activeGroup]);

  const activeRecord = useMemo(
    () => computeRecord(activeIncludedMatches),
    [activeIncludedMatches],
  );

  const activeOverlapIds = useMemo(() => {
    if (!activeDraft) return [];
    return activeDraft.includedMatchIds.filter((id) => postedSet.has(id));
  }, [activeDraft, postedSet]);

  const template = prepared?.resultsConfig.template || DEFAULT_RESULTS_HEADER_TEMPLATE;

  const activeHeaderText = useMemo(() => {
    if (!activeDraft) return "";
    return renderResultsHeaderText(template, {
      opponent: activeDraft.opponent.trim() || "Unknown Opponent",
      tier: activeDraft.tier.trim(),
      format: activeDraft.format.trim() || inferScrimFormatCode(activeIncludedMatches),
      date: activeDraft.date.trim(),
      time: activeDraft.time.trim(),
      result: activeRecord.seriesResult,
      team: prepared?.teamName ?? "Team",
      maps: activeIncludedMatches.length,
    });
  }, [activeDraft, activeIncludedMatches, activeRecord.seriesResult, prepared?.teamName, template]);

  // Render crisp HD 1200x675 PNG cards for the currently active series
  const activeOpponentForRender = activeDraft?.opponent ?? "";
  useEffect(() => {
    if (!open || !prepared || !activeGroup) return;
    let cancelled = false;
    setRenderingActive(true);

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const nextMap: Record<string, RenderedCardAsset> = {};
          const total = activeGroup.matches.length;
          for (let i = 0; i < total; i++) {
            if (cancelled) return;
            const m = activeGroup.matches[i];
            const asset = await renderMatchScoreboardPng(m, {
              teamName: prepared.teamName,
              opponentName: activeOpponentForRender.trim() || activeGroup.inferredOpponent,
              mapIndex: i + 1,
              mapTotal: total,
              teamLogoUrl: prepared.teamLogoUrl,
            });
            nextMap[m.matchId] = asset;
          }
          if (!cancelled) {
            setRenderedCards((prev) => ({ ...prev, ...nextMap }));
          }
        } catch {
          // Individual preview fallback handled gracefully in UI
        } finally {
          if (!cancelled) setRenderingActive(false);
        }
      })();
    }, 140);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeGroup, activeOpponentForRender, open, prepared]);

  const toggleMatchIncluded = (matchId: string) => {
    if (!activeGroup) return;
    updateActiveDraft((prev) => {
      const exists = prev.includedMatchIds.includes(matchId);
      const nextIds = exists
        ? prev.includedMatchIds.filter((id) => id !== matchId)
        : activeGroup.matches
            .map((m) => m.matchId)
            .filter((id) => prev.includedMatchIds.includes(id) || id === matchId);
      const nextMatches = activeGroup.matches.filter((m) => nextIds.includes(m.matchId));
      return {
        ...prev,
        includedMatchIds: nextIds,
        format: prev.formatCustomTouched ? prev.format : inferScrimFormatCode(nextMatches),
      };
    });
  };

  const postSingleSeries = async (group: OpponentSeriesGroup, draft: SeriesDraft) => {
    if (!prepared) return [];
    const inc = new Set(draft.includedMatchIds);
    const chosen = group.matches.filter((m) => inc.has(m.matchId));
    if (chosen.length === 0) {
      throw new Error(`Select at least one map for vs ${draft.opponent || "Opponent"}.`);
    }
    const overlap = draft.includedMatchIds.filter((id) => postedSet.has(id));
    if (overlap.length > 0 && !draft.forceRepost) {
      throw new Error(
        `Match(es) vs ${draft.opponent || "Opponent"} were already posted. Check "Re-post already posted matches" to send again.`,
      );
    }

    const files: Array<{ filename: string; blob: Blob }> = [];
    for (let i = 0; i < chosen.length; i++) {
      const m = chosen[i];
      setPostingStatus(`Rendering map ${i + 1}/${chosen.length} (${m.mapName})…`);
      const rendered = await renderMatchScoreboardPng(m, {
        teamName: prepared.teamName,
        opponentName: draft.opponent.trim() || group.inferredOpponent,
        mapIndex: i + 1,
        mapTotal: chosen.length,
        teamLogoUrl: prepared.teamLogoUrl,
      });
      files.push({ filename: rendered.filename, blob: rendered.blob });
    }

    const rec = computeRecord(chosen);
    const formatLabel = draft.format.trim() || inferScrimFormatCode(chosen);
    const content = renderResultsHeaderText(template, {
      opponent: draft.opponent.trim() || group.inferredOpponent,
      tier: draft.tier.trim(),
      format: formatLabel,
      date: draft.date.trim(),
      time: draft.time.trim(),
      result: rec.seriesResult,
      team: prepared.teamName,
      maps: chosen.length,
    });

    setPostingStatus(`Uploading ${files.length} scoreboard PNG(s) to Discord…`);
    const res = await postTeamDiscordResultsMultipart(teamId, {
      matchIds: chosen.map((m) => m.matchId),
      opponent: draft.opponent.trim() || null,
      tier: draft.tier.trim() || null,
      formatLabel,
      seriesResult: rec.seriesResult,
      content,
      forceRepost: draft.forceRepost,
      files,
    });

    setDrafts((prev) => ({
      ...prev,
      [group.seriesKey]: { ...prev[group.seriesKey], postedSuccess: true },
    }));

    return res.postedMatchIds;
  };

  const handlePostActive = async () => {
    if (!activeGroup || !activeDraft) return;
    setPosting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const ids = await postSingleSeries(activeGroup, activeDraft);
      const msg = `Posted ${ids.length} map scoreboard(s) vs ${activeDraft.opponent || "Opponent"} to Discord.`;
      setSuccessMsg(msg);
      onPosted?.({ postedMatchIds: ids, seriesCount: 1, message: msg });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to post results to Discord");
    } finally {
      setPosting(false);
      setPostingStatus(null);
    }
  };

  const unpostedSeriesList = useMemo(
    () =>
      seriesGroups.filter((g) => {
        const d = drafts[g.seriesKey];
        return d && !d.postedSuccess && d.includedMatchIds.length > 0;
      }),
    [drafts, seriesGroups],
  );

  const handlePostAll = async () => {
    if (unpostedSeriesList.length === 0) return;
    setPosting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    const allIds: string[] = [];
    let count = 0;
    try {
      for (const group of unpostedSeriesList) {
        const draft = drafts[group.seriesKey];
        if (!draft) continue;
        const ids = await postSingleSeries(group, draft);
        allIds.push(...ids);
        count += 1;
      }
      const msg = `Posted ${count} opponent series (${allIds.length} maps) to Discord.`;
      setSuccessMsg(msg);
      onPosted?.({ postedMatchIds: allIds, seriesCount: count, message: msg });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to post all series to Discord");
      if (count > 0) {
        onPosted?.({
          postedMatchIds: allIds,
          seriesCount: count,
          message: `Posted ${count} series before an error occurred.`,
        });
      }
    } finally {
      setPosting(false);
      setPostingStatus(null);
    }
  };

  const handleDownloadActivePngs = async () => {
    if (!prepared || !activeGroup || !activeDraft) return;
    const inc = new Set(activeDraft.includedMatchIds);
    const chosen = activeGroup.matches.filter((m) => inc.has(m.matchId));
    for (let i = 0; i < chosen.length; i++) {
      const m = chosen[i];
      const existing = renderedCards[m.matchId];
      const asset =
        existing ??
        (await renderMatchScoreboardPng(m, {
          teamName: prepared.teamName,
          opponentName: activeDraft.opponent.trim() || activeGroup.inferredOpponent,
          mapIndex: i + 1,
          mapTotal: chosen.length,
          teamLogoUrl: prepared.teamLogoUrl,
        }));
      const url = URL.createObjectURL(asset.blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = asset.filename;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };

  const resultsConfigured = Boolean(prepared?.resultsConfig.configured);
  const canPostActive =
    resultsConfigured &&
    Boolean(activeDraft) &&
    activeIncludedMatches.length > 0 &&
    !posting &&
    (activeOverlapIds.length === 0 || Boolean(activeDraft?.forceRepost));

  const lightboxAsset = lightboxMatchId ? renderedCards[lightboxMatchId] : null;
  const lightboxMatch = lightboxMatchId
    ? activeGroup?.matches.find((m) => m.matchId === lightboxMatchId) ?? null
    : null;

  return (
    <ModalDetent
      open={open}
      onClose={posting ? undefined : onClose}
      ariaLabelledBy="results-webhook-modal-title"
      maxWidthClass="max-w-3xl"
      paddingClass="p-4 sm:p-5"
    >
      <div data-testid="results-webhook-modal" className="space-y-3.5 text-xs">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="results-webhook-modal-title"
              className="text-sm sm:text-base font-semibold text-bone flex items-center gap-2"
            >
              <ImageIcon className="w-4 h-4 text-prism shrink-0" aria-hidden="true" />
              <span className="truncate">Post Scrim Results to Discord</span>
            </h2>
            <p className="text-[11px] text-ink-2 mt-0.5 truncate">
              {prepared?.resultsConfig.configured && prepared.resultsConfig.maskedUrl
                ? `Target: ${prepared.resultsConfig.maskedUrl}`
                : "Auto-split by opponent series with HD 5v5 CODM-style Scoreboard PNG cards"}
            </p>
          </div>
          <button
            type="button"
            disabled={posting}
            onClick={onClose}
            aria-label="Close results modal"
            className="w-8 h-8 rounded-[6px] border border-white/10 bg-canvas text-ink-2 hover:text-bone hover:border-white/20 inline-flex items-center justify-center shrink-0 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Loading state */}
        {loading && (
          <div className="rounded-[8px] border border-white/[0.08] bg-canvas p-8 flex flex-col items-center justify-center gap-2 text-ink-2">
            <Loader2 className="w-5 h-5 animate-spin text-prism" />
            <span>Loading match scoreboards & opponent series…</span>
          </div>
        )}

        {/* Missing webhook warning */}
        {!loading && prepared && !resultsConfigured && (
          <div className="rounded-[6px] border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-200">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
              <span>
                No Scrim Results Webhook configured yet. Add your channel or Forum thread URL under{" "}
                <strong>Team & Invites → Discord Webhooks → Scrim Results</strong> (you can still preview & download PNGs below).
              </span>
            </div>
            <a
              href="/team"
              onClick={onClose}
              className="inline-flex items-center gap-1 rounded-[5px] border border-amber-400/40 bg-canvas px-2.5 py-1 text-[11px] font-medium text-bone hover:border-prism/50 shrink-0"
            >
              Configure
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}

        {/* Multi-opponent Series Tabs (e.g. 9PM Opp A vs 10PM Opp B) */}
        {!loading && seriesGroups.length > 1 && (
          <div className="space-y-1">
            <div className="text-[10.5px] uppercase tracking-wider text-ink-3 font-medium">
              Detected Opponent Series ({seriesGroups.length})
            </div>
            <div
              role="tablist"
              aria-label="Detected opponent series"
              className="flex flex-wrap gap-1.5"
            >
              {seriesGroups.map((g) => {
                const d = drafts[g.seriesKey];
                const isSelected = activeGroup?.seriesKey === g.seriesKey;
                const incMatches = d
                  ? g.matches.filter((m) => d.includedMatchIds.includes(m.matchId))
                  : g.matches;
                const rec = computeRecord(incMatches);
                return (
                  <button
                    key={g.seriesKey}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    data-testid={`series-tab-${g.seriesKey}`}
                    onClick={() => {
                      setActiveKey(g.seriesKey);
                      setErrorMsg(null);
                    }}
                    className={`rounded-[6px] px-2.5 py-1.5 text-[11px] font-medium border inline-flex items-center gap-1.5 transition-colors ${
                      isSelected
                        ? "border-prism/50 bg-prism/12 text-bone"
                        : "border-white/[0.10] bg-canvas text-ink-2 hover:text-bone hover:border-white/20"
                    }`}
                  >
                    {d?.postedSuccess && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                    )}
                    <span className="font-mono text-ink-3">{d?.time || g.formattedTime}</span>
                    <span className="truncate max-w-[140px]">vs {d?.opponent || g.inferredOpponent}</span>
                    <span className="font-mono text-prism">{rec.seriesResult}</span>
                    <span className="text-[10px] text-ink-3">({incMatches.length}m)</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Active Series Form + Preview */}
        {!loading && activeGroup && activeDraft && (
          <div className="space-y-3">
            {/* Compact 3-field metadata bar */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="space-y-1">
                <label htmlFor="results-opp-input" className="text-[10.5px] uppercase tracking-wider text-ink-3 font-medium">
                  Opponent Name
                </label>
                <input
                  id="results-opp-input"
                  data-testid="results-opponent-input"
                  type="text"
                  maxLength={120}
                  value={activeDraft.opponent}
                  onChange={(e) =>
                    updateActiveDraft((prev) => ({ ...prev, opponent: e.target.value }))
                  }
                  placeholder="e.g. aura raijin"
                  className="w-full h-[36px] rounded-[6px] border border-white/12 bg-canvas px-2.5 text-xs text-bone placeholder:text-ink-3 focus:outline-none focus:border-prism/60"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="results-tier-input" className="text-[10.5px] uppercase tracking-wider text-ink-3 font-medium">
                  Tier / Division
                </label>
                <input
                  id="results-tier-input"
                  data-testid="results-tier-input"
                  type="text"
                  maxLength={60}
                  value={activeDraft.tier}
                  onChange={(e) =>
                    updateActiveDraft((prev) => ({ ...prev, tier: e.target.value }))
                  }
                  placeholder="e.g. c/thbt"
                  className="w-full h-[36px] rounded-[6px] border border-white/12 bg-canvas px-2.5 text-xs text-bone placeholder:text-ink-3 focus:outline-none focus:border-prism/60"
                />
              </div>

              <div className="space-y-1">
                <span className="text-[10.5px] uppercase tracking-wider text-ink-3 font-medium block">
                  Date & Time
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    aria-label="Scrim date"
                    type="text"
                    maxLength={24}
                    value={activeDraft.date}
                    onChange={(e) =>
                      updateActiveDraft((prev) => ({ ...prev, date: e.target.value }))
                    }
                    placeholder="DEC 10"
                    className="w-full h-[36px] rounded-[6px] border border-white/12 bg-canvas px-2 text-xs font-mono text-bone placeholder:text-ink-3 focus:outline-none focus:border-prism/60"
                  />
                  <input
                    aria-label="Scrim time"
                    type="text"
                    maxLength={24}
                    value={activeDraft.time}
                    onChange={(e) =>
                      updateActiveDraft((prev) => ({ ...prev, time: e.target.value }))
                    }
                    placeholder="9PM"
                    className="w-full h-[36px] rounded-[6px] border border-white/12 bg-canvas px-2 text-xs font-mono text-bone placeholder:text-ink-3 focus:outline-none focus:border-prism/60"
                  />
                </div>
              </div>
            </div>

            {/* Format Presets + Custom Override */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10.5px] uppercase tracking-wider text-ink-3 font-medium mr-1">
                Format:
              </span>
              {SCRIM_FORMAT_PRESETS.map((preset) => {
                const active = activeDraft.format.trim().toLowerCase() === preset.toLowerCase();
                return (
                  <button
                    key={preset}
                    type="button"
                    data-testid={`format-preset-${preset}`}
                    onClick={() =>
                      updateActiveDraft((prev) => ({
                        ...prev,
                        format: preset,
                        formatCustomTouched: true,
                      }))
                    }
                    className={`h-[28px] px-2.5 rounded-[5px] text-[11px] font-mono font-medium border transition-colors ${
                      active
                        ? "border-prism bg-prism/15 text-prism"
                        : "border-white/10 bg-canvas text-ink-2 hover:text-bone hover:border-white/20"
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
              <input
                aria-label="Custom scrim format"
                data-testid="results-format-input"
                type="text"
                maxLength={40}
                value={activeDraft.format}
                onChange={(e) =>
                  updateActiveDraft((prev) => ({
                    ...prev,
                    format: e.target.value,
                    formatCustomTouched: true,
                  }))
                }
                placeholder="Custom…"
                className="h-[28px] w-24 rounded-[5px] border border-white/12 bg-canvas px-2 text-[11px] font-mono text-bone placeholder:text-ink-3 focus:outline-none focus:border-prism/60"
              />
            </div>

            {/* Live Discord Header Preview */}
            <div className="rounded-[6px] border border-white/[0.08] bg-inset px-3 py-2.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] uppercase tracking-wider text-ink-3 font-medium">
                  Discord Message Header
                </span>
                <span className="text-[10px] font-mono text-prism">
                  RESULT: {activeRecord.seriesResult} · {activeIncludedMatches.length} PNG
                  {activeIncludedMatches.length === 1 ? "" : "s"}
                </span>
              </div>
              <pre
                data-testid="results-header-preview"
                className="text-[11.5px] text-bone font-sans whitespace-pre-wrap break-words leading-relaxed"
              >
                {activeHeaderText}
              </pre>
            </div>

            {/* Duplicate-Post Guard Banner */}
            {activeOverlapIds.length > 0 && (
              <div
                data-testid="results-duplicate-warning"
                className="rounded-[6px] border border-amber-500/35 bg-amber-500/10 px-3 py-2 space-y-1.5"
              >
                <div className="flex items-center gap-2 text-[11px] text-amber-200 font-medium">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
                  <span>
                    {activeOverlapIds.length} of {activeIncludedMatches.length} selected match
                    {activeOverlapIds.length === 1 ? " was" : "es were"} already posted to Results Discord.
                  </span>
                </div>
                <label className="inline-flex items-center gap-2 text-[11px] text-bone cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="results-force-repost-checkbox"
                    checked={activeDraft.forceRepost}
                    onChange={(e) =>
                      updateActiveDraft((prev) => ({ ...prev, forceRepost: e.target.checked }))
                    }
                    className="accent-prism"
                  />
                  <span>Re-post already posted matches anyway</span>
                </label>
              </div>
            )}

            {/* 2x2 HD Scoreboard PNG Grid */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] uppercase tracking-wider text-ink-3 font-medium">
                  Scoreboard Cards Preview ({activeIncludedMatches.length}/{activeGroup.matches.length} selected)
                </span>
                {renderingActive && (
                  <span className="inline-flex items-center gap-1 text-[10.5px] text-ink-3">
                    <Loader2 className="w-3 h-3 animate-spin text-prism" />
                    Rendering HD PNGs…
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[340px] sm:max-h-[380px] overflow-y-auto pr-0.5">
                {activeGroup.matches.map((m, idx) => {
                  const included = activeDraft.includedMatchIds.includes(m.matchId);
                  const alreadyPosted = postedSet.has(m.matchId) || Boolean(m.alreadyPostedAt);
                  const asset = renderedCards[m.matchId];
                  const us = m.finalScore[m.focusTeam] ?? 0;
                  const opp = m.finalScore[m.focusTeam === 0 ? 1 : 0] ?? 0;
                  const won = us > opp;

                  return (
                    <div
                      key={m.matchId}
                      className={`rounded-[6px] border overflow-hidden transition-opacity ${
                        included
                          ? "border-white/[0.12] bg-canvas"
                          : "border-white/[0.06] bg-inset opacity-45"
                      }`}
                    >
                      <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 border-b border-white/[0.06]">
                        <label className="inline-flex items-center gap-2 min-w-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={included}
                            onChange={() => toggleMatchIncluded(m.matchId)}
                            className="accent-prism shrink-0"
                          />
                          <span className="font-medium text-bone truncate">
                            M{idx + 1} · {m.mapName}
                          </span>
                          <span className="text-[10px] font-mono text-ink-3 shrink-0">
                            {formatModeShort(m.mode)}
                          </span>
                        </label>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {alreadyPosted && (
                            <span className="rounded px-1.5 py-0.5 text-[9.5px] font-medium border border-amber-500/35 bg-amber-500/15 text-amber-200">
                              Posted
                            </span>
                          )}
                          <span
                            className={`font-mono text-[11px] font-semibold ${
                              won ? "text-prism" : us < opp ? "text-rose-400" : "text-ink-2"
                            }`}
                          >
                            {us}:{opp}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => asset && setLightboxMatchId(m.matchId)}
                        className="w-full aspect-video bg-inset flex items-center justify-center relative group overflow-hidden"
                        title="Click to inspect full 1200×675 scoreboard PNG"
                      >
                        {asset?.dataUrl ? (
                          <>
                            <img
                              src={asset.dataUrl}
                              alt={`${m.mapName} ${formatModeShort(m.mode)} ${us}-${opp} scoreboard`}
                              className="w-full h-full object-contain"
                            />
                            <span className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-1.5 right-1.5 rounded bg-canvas/90 border border-white/15 px-1.5 py-0.5 text-[10px] text-bone">
                              Inspect 1200×675
                            </span>
                          </>
                        ) : (
                          <div className="flex items-center gap-1.5 text-[11px] text-ink-3">
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-prism" />
                            <span>Generating card…</span>
                          </div>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Lightbox full-res inspection */}
        {lightboxAsset && lightboxMatch && (
          <div className="rounded-[8px] border border-prism/35 bg-inset p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-bone">
                Full-Res Preview · {lightboxMatch.mapName} ({formatModeShort(lightboxMatch.mode)}) · 1200×675 PNG
              </span>
              <button
                type="button"
                onClick={() => setLightboxMatchId(null)}
                className="text-[11px] text-ink-2 hover:text-bone inline-flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" />
                Close preview
              </button>
            </div>
            <img
              src={lightboxAsset.dataUrl}
              alt={`${lightboxMatch.mapName} full resolution scoreboard`}
              className="w-full rounded border border-white/10"
            />
          </div>
        )}

        {/* Status / Errors */}
        {postingStatus && (
          <div className="rounded-[6px] border border-white/12 bg-canvas px-3 py-2 text-[11px] text-bone flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-prism shrink-0" />
            <span>{postingStatus}</span>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-[6px] border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
            {errorMsg}
          </div>
        )}

        {successMsg && (
          <div className="rounded-[6px] border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200 flex items-center gap-2">
            <Check className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Footer Actions */}
        <div className="pt-2 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={posting || !activeDraft || activeIncludedMatches.length === 0}
            onClick={() => void handleDownloadActivePngs()}
            className="h-[36px] px-3 rounded-[6px] border border-white/[0.12] bg-canvas text-bone font-medium inline-flex items-center gap-1.5 hover:bg-raised hover:border-prism/40 disabled:opacity-40 transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-ink-2" />
            <span>Download PNGs</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={posting}
              onClick={onClose}
              className="h-[36px] px-3 rounded-[6px] border border-white/[0.12] bg-canvas text-ink-2 hover:text-bone font-medium disabled:opacity-40"
            >
              {activeDraft?.postedSuccess ? "Done" : "Cancel"}
            </button>

            {seriesGroups.length > 1 && unpostedSeriesList.length > 1 && resultsConfigured && (
              <button
                type="button"
                data-testid="results-post-all-btn"
                disabled={posting}
                onClick={() => void handlePostAll()}
                className="h-[36px] px-3.5 rounded-[6px] border border-prism/50 bg-prism/15 text-prism font-semibold inline-flex items-center gap-1.5 hover:bg-prism/25 disabled:opacity-45"
              >
                {posting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>Post All ({unpostedSeriesList.length} Series)</span>
              </button>
            )}

            <button
              type="button"
              data-testid="results-post-active-btn"
              disabled={!canPostActive}
              onClick={() => void handlePostActive()}
              className="h-[36px] px-4 rounded-[6px] bg-prism text-prism-ink font-semibold inline-flex items-center gap-1.5 hover:brightness-110 disabled:opacity-40 transition-all"
            >
              {posting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : activeDraft?.postedSuccess ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>
                {activeDraft?.postedSuccess
                  ? "Posted to Discord"
                  : seriesGroups.length > 1
                    ? `Post Series (${activeIncludedMatches.length})`
                    : `Post to Discord (${activeIncludedMatches.length})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </ModalDetent>
  );
};
