import React, { useMemo, useState } from "react";
import {
  buildVetoSequence,
  evaluateVetoCandidates,
  formatDiscordVetoPlan,
  formatVetoModeShort,
  resolveVetoMapPool,
  simulateRemainingVeto,
  type OpponentScoutingReport,
  type VetoDecision,
  type VetoMapStatInput,
  type VetoMode,
  type VetoSeriesFormat,
  type VetoSide,
} from "@codm/analytics";
import {
  Ban,
  Check,
  CheckCircle2,
  Copy,
  RotateCcw,
  Shield,
  Sparkles,
  Swords,
  Undo2,
} from "lucide-react";

export interface VetoStrategistPanelProps {
  teamName: string;
  ourMapStats: VetoMapStatInput[];
  opponents: OpponentScoutingReport[];
}

export const VetoStrategistPanel: React.FC<VetoStrategistPanelProps> = ({
  teamName,
  ourMapStats,
  opponents,
}) => {
  const [format, setFormat] = useState<VetoSeriesFormat>("bo5");
  const [teamA, setTeamA] = useState<VetoSide>("us");
  const [selectedOppKey, setSelectedOppKey] = useState<string>(
    opponents[0]?.opponentKey ?? "__generic__",
  );
  const [decisions, setDecisions] = useState<VetoDecision[]>([]);
  const [copied, setCopied] = useState(false);

  const selectedOpponent = useMemo(
    () => opponents.find((o) => o.opponentKey === selectedOppKey) ?? null,
    [opponents, selectedOppKey],
  );
  const opponentName = selectedOpponent?.displayName ?? "Opponent";

  // Convert OpponentScoutingReport mapBreakdown (where focusWins = OUR wins vs them)
  // into oppMapStats (where wins = OPPONENT wins!)
  const oppMapStats = useMemo<VetoMapStatInput[]>(() => {
    if (!selectedOpponent) return [];
    return selectedOpponent.mapBreakdown.map((m) => ({
      mapId: m.mapId,
      mapName: m.mapName,
      mode: m.mode,
      matches: m.matches,
      wins: m.focusLosses,
      losses: m.focusWins,
      winRatePct: m.matches > 0 ? (m.focusLosses / m.matches) * 100 : 50,
    }));
  }, [selectedOpponent]);

  const pool = useMemo(
    () => resolveVetoMapPool(ourMapStats, oppMapStats),
    [ourMapStats, oppMapStats],
  );

  const sequence = useMemo(() => buildVetoSequence(format, teamA), [format, teamA]);
  const takenKeys = useMemo(() => new Set(decisions.map((d) => d.mapKey)), [decisions]);
  const currentStep = sequence[decisions.length] ?? null;

  const currentCandidates = useMemo(() => {
    if (!currentStep) return [];
    return evaluateVetoCandidates({
      pool,
      mode: currentStep.mode,
      takenKeys,
      ourMapStats,
      oppMapStats,
      actor: currentStep.actor,
      action: currentStep.action,
    });
  }, [currentStep, pool, takenKeys, ourMapStats, oppMapStats]);

  const topRecommendation = currentCandidates[0] ?? null;

  // All-mode overview evaluations for displaying edge badges on the map pool board
  const edgeByMapKey = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluateVetoCandidates>[number]>();
    for (const mode of ["hardpoint", "snd", "control"] as VetoMode[]) {
      const list = evaluateVetoCandidates({
        pool,
        mode,
        takenKeys: new Set(),
        ourMapStats,
        oppMapStats,
        actor: "us",
        action: "pick",
      });
      for (const item of list) map.set(item.entry.key, item);
    }
    return map;
  }, [pool, ourMapStats, oppMapStats]);

  const handleSelectMap = (mapKey: string) => {
    if (!currentStep || takenKeys.has(mapKey)) return;
    const entry = pool.find((p) => p.key === mapKey);
    if (!entry || entry.mode !== currentStep.mode) return;
    const next: VetoDecision[] = [
      ...decisions,
      {
        stepIndex: currentStep.stepIndex,
        action: currentStep.action,
        actor: currentStep.actor,
        mode: currentStep.mode,
        mapKey: entry.key,
        mapId: entry.mapId,
        mapName: entry.mapName,
      },
    ];
    // Auto-resolve "decider" step if the next step is automatic
    const upcoming = sequence[next.length];
    if (upcoming && upcoming.action === "decider") {
      const nextTaken = new Set(next.map((d) => d.mapKey));
      const deciderCand = evaluateVetoCandidates({
        pool,
        mode: upcoming.mode,
        takenKeys: nextTaken,
        ourMapStats,
        oppMapStats,
        actor: "auto",
        action: "decider",
      })[0];
      if (deciderCand) {
        next.push({
          stepIndex: upcoming.stepIndex,
          action: "decider",
          actor: "auto",
          mode: upcoming.mode,
          mapKey: deciderCand.entry.key,
          mapId: deciderCand.entry.mapId,
          mapName: deciderCand.entry.mapName,
        });
      }
    }
    setDecisions(next);
  };

  const handleAutoSimulate = () => {
    setDecisions(
      simulateRemainingVeto({
        sequence,
        existingDecisions: decisions,
        pool,
        ourMapStats,
        oppMapStats,
      }),
    );
  };

  const handleCopyPlan = async () => {
    const text = formatDiscordVetoPlan({
      teamName,
      opponentName,
      format,
      decisions,
      sequence,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  // Projected series win edge across picked maps
  const seriesProjection = useMemo(() => {
    const picked = decisions.filter((d) => d.action !== "ban");
    if (picked.length === 0) return null;
    const avgPct =
      picked.reduce((acc, d) => acc + (edgeByMapKey.get(d.mapKey)?.ourExpectedWinPct ?? 50), 0) /
      picked.length;
    return Math.round(avgPct);
  }, [decisions, edgeByMapKey]);

  const modes: Array<{ id: VetoMode; label: string }> = [
    { id: "hardpoint", label: "Hardpoint (HP)" },
    { id: "snd", label: "Search & Destroy (S&D)" },
    { id: "control", label: "Control (CTL)" },
  ];

  return (
    <div className="space-y-4" data-testid="veto-strategist-panel">
      {/* Header & Series Configuration */}
      <div className="p-3.5 rounded-xl bg-slate-900/70 border border-white/10 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 text-sm font-bold text-slate-100">
            <Swords className="w-4 h-4 text-cyan-400" />
            <span>Pre-Match Veto Strategist</span>
          </div>

          <select
            aria-label="Opponent for veto"
            value={selectedOppKey}
            onChange={(e) => {
              setSelectedOppKey(e.target.value);
              setDecisions([]);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/15 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
          >
            <option value="__generic__">Generic Opponent (Our Map Pool Only)</option>
            {opponents.map((o) => (
              <option key={o.opponentKey} value={o.opponentKey}>
                vs {o.displayName} ({o.matchesAnalyzed} maps scouted)
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-lg bg-slate-950 p-0.5 border border-white/10 text-xs">
            {(["bo5", "bo7"] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => {
                  setFormat(fmt);
                  setDecisions([]);
                }}
                className={`px-2.5 py-1 rounded-md font-semibold uppercase transition-colors ${
                  format === fmt
                    ? "bg-cyan-500/20 text-cyan-200 border border-cyan-400/40"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {fmt}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-lg bg-slate-950 p-0.5 border border-white/10 text-xs">
            {(
              [
                ["us", `${teamName} = Team A`],
                ["opp", `${opponentName} = Team A`],
              ] as const
            ).map(([side, lbl]) => (
              <button
                key={side}
                type="button"
                onClick={() => {
                  setTeamA(side);
                  setDecisions([]);
                }}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                  teamA === side
                    ? "bg-slate-800 text-slate-100"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleAutoSimulate}
            disabled={!currentStep}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 disabled:opacity-40 text-cyan-200 border border-cyan-400/40 text-xs font-semibold transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Auto-Simulate
          </button>
          <button
            type="button"
            onClick={() => setDecisions((prev) => prev.slice(0, -1))}
            disabled={decisions.length === 0}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-xs transition-colors"
          >
            <Undo2 className="w-3.5 h-3.5" />
            Undo
          </button>
          <button
            type="button"
            onClick={() => setDecisions([])}
            disabled={decisions.length === 0}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-xs transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={handleCopyPlan}
            disabled={decisions.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 disabled:opacity-40 text-indigo-200 border border-indigo-400/40 text-xs font-semibold transition-colors"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? "Copied!" : "Copy Discord Plan"}
          </button>
        </div>
      </div>

      {/* Live Recommendation Banner */}
      {currentStep && topRecommendation ? (
        <div className="p-3.5 rounded-xl bg-gradient-to-r from-cyan-500/10 via-slate-900/90 to-slate-900/90 border border-cyan-400/30 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-xs">
              <span className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-200 font-bold uppercase">
                Step {currentStep.stepIndex + 1}/{sequence.length} · {currentStep.label}
              </span>
              <span className="text-slate-300 font-semibold">
                {currentStep.actor === "us"
                  ? `${teamName}'s Turn to ${currentStep.action.toUpperCase()}`
                  : currentStep.actor === "opp"
                    ? `${opponentName}'s Turn to ${currentStep.action.toUpperCase()}`
                    : "Automatic Decider"}
              </span>
            </div>
            <div className="text-sm font-bold text-slate-100">
              Recommended {currentStep.action === "ban" ? "Ban" : "Pick"}:{" "}
              <span className={currentStep.action === "ban" ? "text-rose-300" : "text-emerald-300"}>
                {topRecommendation.entry.mapName} {formatVetoModeShort(topRecommendation.entry.mode)}
              </span>
            </div>
            <div className="text-xs text-slate-400">{topRecommendation.rationale}</div>
          </div>
          <button
            type="button"
            onClick={() => handleSelectMap(topRecommendation.entry.key)}
            className="px-3.5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs transition-colors shrink-0"
          >
            Lock {topRecommendation.entry.mapName}
          </button>
        </div>
      ) : (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-400/30 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-bold text-emerald-200">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span>
              Veto Draft Complete!{" "}
              {seriesProjection !== null && (
                <span className="text-slate-200 font-normal">
                  Projected Series Map Win Expectation:{" "}
                  <strong className="text-emerald-300">{seriesProjection}%</strong>
                </span>
              )}
            </span>
          </div>
        </div>
      )}

      {/* Main Split: 2026 Map Pool Board + Live Series Order */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-4">
        {/* Map Pool Board */}
        <div className="space-y-3">
          {modes.map(({ id: mode, label }) => {
            const entries = pool.filter((e) => e.mode === mode);
            const isModeActive = currentStep?.mode === mode;
            return (
              <div
                key={mode}
                className={`p-3 rounded-xl border transition-colors ${
                  isModeActive
                    ? "bg-slate-900/80 border-cyan-400/40"
                    : "bg-slate-900/40 border-white/10"
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
                    {label}
                  </span>
                  {isModeActive && (
                    <span className="text-[10px] font-semibold text-cyan-300">
                      Select a map below
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                  {entries.map((entry) => {
                    const dec = decisions.find((d) => d.mapKey === entry.key);
                    const ev = edgeByMapKey.get(entry.key);
                    const isRecommended = topRecommendation?.entry.key === entry.key;
                    const clickable = isModeActive && !dec;
                    return (
                      <button
                        key={entry.key}
                        type="button"
                        disabled={!clickable}
                        onClick={() => handleSelectMap(entry.key)}
                        className={`p-2.5 rounded-lg border text-left transition-all ${
                          dec?.action === "ban"
                            ? "bg-rose-950/30 border-rose-500/30 opacity-60 line-through"
                            : dec
                              ? "bg-emerald-950/30 border-emerald-400/40"
                              : isRecommended
                                ? "bg-cyan-500/15 border-cyan-400 shadow-[0_0_12px_rgba(34,211,238,0.18)] cursor-pointer"
                                : clickable
                                  ? "bg-slate-950/70 border-white/15 hover:border-cyan-400/60 cursor-pointer"
                                  : "bg-slate-950/40 border-white/5 opacity-70 cursor-default"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-xs font-bold text-slate-100 truncate">
                            {entry.mapName}
                          </span>
                          {dec ? (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                dec.action === "ban"
                                  ? "bg-rose-500/25 text-rose-200"
                                  : "bg-emerald-500/25 text-emerald-200"
                              }`}
                            >
                              {dec.action === "ban" ? "BAN" : "PICK"}
                            </span>
                          ) : ev ? (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                                ev.edgePct >= 6
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : ev.edgePct <= -6
                                    ? "bg-rose-500/20 text-rose-300"
                                    : "bg-slate-800 text-slate-300"
                              }`}
                            >
                              {ev.edgePct >= 0 ? "+" : ""}
                              {Math.round(ev.edgePct)}%
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-1 text-[10px] text-slate-400 font-mono flex items-center justify-between">
                          <span>
                            Us:{" "}
                            {ev?.ourWinRatePct !== null && ev?.ourWinRatePct !== undefined
                              ? `${Math.round(ev.ourWinRatePct)}% (${ev.ourMatches})`
                              : "—"}
                          </span>
                          {selectedOpponent && (
                            <span>
                              Opp:{" "}
                              {ev?.oppWinRatePct !== null && ev?.oppWinRatePct !== undefined
                                ? `${Math.round(ev.oppWinRatePct)}% (${ev.oppMatches})`
                                : "—"}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Series Draft Timeline */}
        <div className="p-3 rounded-xl bg-slate-900/60 border border-white/10 space-y-2 h-fit">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-cyan-400" />
              {format.toUpperCase()} Draft Log
            </span>
            <span className="text-[10px] font-mono text-slate-400">
              {decisions.length}/{sequence.length}
            </span>
          </div>
          <div className="space-y-1.5">
            {sequence.map((step) => {
              const dec = decisions.find((d) => d.stepIndex === step.stepIndex);
              const isActive = currentStep?.stepIndex === step.stepIndex;
              const actorName =
                step.actor === "us"
                  ? teamName
                  : step.actor === "opp"
                    ? opponentName
                    : "Decider";
              return (
                <div
                  key={step.stepIndex}
                  className={`px-2.5 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                    isActive
                      ? "bg-cyan-500/15 border-cyan-400/60"
                      : dec
                        ? "bg-slate-950/70 border-white/10"
                        : "bg-slate-950/30 border-white/5 opacity-60"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[10px] text-slate-400 flex items-center gap-1">
                      {step.action === "ban" ? (
                        <Ban className="w-3 h-3 text-rose-400 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                      )}
                      <span className="truncate">
                        {step.label} · {actorName}
                      </span>
                    </div>
                    <div className="font-semibold text-slate-100 truncate">
                      {dec ? dec.mapName : isActive ? "Waiting for pick…" : "—"}
                    </div>
                  </div>
                  {dec && (
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">
                      {edgeByMapKey.get(dec.mapKey)?.ourExpectedWinPct !== undefined
                        ? `${Math.round(edgeByMapKey.get(dec.mapKey)!.ourExpectedWinPct)}%`
                        : ""}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
