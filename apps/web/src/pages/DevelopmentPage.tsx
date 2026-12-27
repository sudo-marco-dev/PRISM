import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OBJECTIVE_METRIC_DEFS } from "@codm/analytics";
import { Activity, Brain, CheckCircle2, Plus, Target, Trash2 } from "lucide-react";
import {
  InlineErrorBanner,
  isAbortError,
  SkeletonBlock,
  UpdatingBadge,
  useGlobalLoadingIndicator,
} from "../components/LoadingUI";
import {
  createObjective,
  deleteMentalLog,
  deleteObjective,
  fetchMentalDashboard,
  fetchObjectives,
  saveMentalLog,
  updateObjective,
  type EvaluatedObjective,
  type MentalDashboardResponse,
  type ObjectiveMetricKey,
} from "../lib/api";
import { PrismSelect } from "../components/PrismSelect";
import { PrismDatePicker } from "../components/PrismDatePicker";
import { usePrismDialog } from "../components/PrismDialog";

const MIN_MATCHED_DAYS_FOR_CORRELATION = 5;

const METRIC_LABELS: Record<ObjectiveMetricKey, string> = {
  untraded_isolated_pct: "Untraded Isolated Deaths (%)",
  utility_pressure_pct: "Utility Direct+Pressure (%)",
  no_gun_deaths: "No-Gun Deaths (/map)",
  hp_3rd_arrival_sec: "HP 3rd-Player Arrival (sec)",
  snd_first_blood_win_pct: "S&D First-Blood Win (%)",
  match_rating: "Match Rating (1.00 = Avg)",
  kd: "K/D Ratio",
  late_rotations_pct: "Late Rotations (%)",
  died_rotating_pct: "Died Rotating (%)",
  caught_sprinting_pct: "Caught Sprinting (%)",
  nade_void_pct: "Wasted Utility (%)",
  trades_per_map: "Trades (/map)",
  duel_close_pct: "Close-Range Duel Win (%)",
  duel_mid_pct: "Mid-Range Duel Win (%)",
  skill_wasted: "Operator Skill Zero-Value Uses",
};

export const DevelopmentPage: React.FC = () => {
  const { confirm } = usePrismDialog();
  const [objectives, setObjectives] = useState<EvaluatedObjective[]>([]);
  const [mental, setMental] = useState<MentalDashboardResponse | null>(null);

  // Objective creation state
  const [objTitle, setObjTitle] = useState("");
  const [metricKey, setMetricKey] = useState<ObjectiveMetricKey>("untraded_isolated_pct");
  const [comparator, setComparator] = useState<"lte" | "gte">("lte");
  const [targetValue, setTargetValue] = useState<string>("30");
  const [scopeMode, setScopeMode] = useState<"all" | "hardpoint" | "snd" | "control">("all");

  // Mental check-in state (local calendar YYYY-MM-DD for PrismDatePicker)
  const [loggedDate, setLoggedDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
  const [energy, setEnergy] = useState(7);
  const [sleep, setSleep] = useState(7);
  const [stress, setStress] = useState(4);
  const [mood, setMood] = useState(7);
  const [mentalNotes, setMentalNotes] = useState("");
  const [showAllLogs, setShowAllLogs] = useState(false);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submittingObj, setSubmittingObj] = useState(false);
  const [savingMental, setSavingMental] = useState(false);
  const [busyObjectiveId, setBusyObjectiveId] = useState<string | null>(null);
  const [busyMentalId, setBusyMentalId] = useState<string | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);

  useGlobalLoadingIndicator("development-fetch", initialLoading || isRefreshing);

  const loadAll = useCallback(async () => {
    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;

    setIsRefreshing(true);
    setLoadError(null);
    try {
      const [oRes, mRes] = await Promise.all([
        fetchObjectives({ signal: controller.signal }),
        fetchMentalDashboard({ signal: controller.signal }),
      ]);
      if (controller.signal.aborted) return;
      setObjectives(oRes.objectives);
      setMental(mRes);
      setInitialLoading(false);
    } catch (err) {
      if (isAbortError(err)) return;
      setLoadError(err instanceof Error ? err.message : "Failed to load objectives & mental logs");
      setInitialLoading(false);
    } finally {
      if (fetchAbortRef.current === controller) {
        setIsRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadAll();
    return () => fetchAbortRef.current?.abort();
  }, [loadAll]);

  const existingLogForDate = useMemo(
    () => (mental?.logs ?? []).find((l) => l.loggedDate === loggedDate) ?? null,
    [mental, loggedDate],
  );

  const matchedDaysCount = useMemo(
    () => (mental?.correlationSeries ?? []).filter((r) => r.avgMatchRating !== null).length,
    [mental],
  );

  const handleAddObjective = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTarget = targetValue.trim();
    const numTarget = Number(trimmedTarget);
    if (!objTitle.trim()) {
      setLoadError("Enter an objective title.");
      return;
    }
    if (trimmedTarget === "" || !Number.isFinite(numTarget)) {
      setLoadError("Enter a valid numeric target value.");
      return;
    }
    setSubmittingObj(true);
    setLoadError(null);
    try {
      await createObjective({
        title: objTitle.trim(),
        metricKey,
        comparator,
        targetValue: numTarget,
        scopeMode,
      });
      setObjTitle("");
      setStatusMsg("Created personal objective (evaluated automatically against your last 5 maps).");
      await loadAll();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to create objective");
    } finally {
      setSubmittingObj(false);
    }
  };

  const handleToggleObjective = async (obj: EvaluatedObjective) => {
    if (busyObjectiveId) return;
    setBusyObjectiveId(obj.id);
    setLoadError(null);
    try {
      await updateObjective(obj.id, { active: !obj.active });
      setStatusMsg(obj.active ? `Paused "${obj.title}".` : `Resumed "${obj.title}".`);
      await loadAll();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to update objective");
    } finally {
      setBusyObjectiveId((cur) => (cur === obj.id ? null : cur));
    }
  };

  const handleDeleteObjective = async (obj: EvaluatedObjective) => {
    if (busyObjectiveId) return;
    const ok = await confirm({
      title: "Delete objective",
      message: `Delete personal objective "${obj.title}"?`,
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!ok) return;
    setBusyObjectiveId(obj.id);
    setLoadError(null);
    try {
      await deleteObjective(obj.id);
      setStatusMsg(`Deleted objective "${obj.title}".`);
      await loadAll();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to delete objective");
    } finally {
      setBusyObjectiveId((cur) => (cur === obj.id ? null : cur));
    }
  };

  const handleSaveMental = async (e: React.FormEvent) => {
    e.preventDefault();
    if (existingLogForDate) {
      const ok = await confirm({
        title: "Overwrite existing check-in?",
        message: `You already logged a mental check-in for ${loggedDate}. Replace it with these values?`,
        confirmLabel: "Replace",
      });
      if (!ok) return;
    }
    setSavingMental(true);
    setLoadError(null);
    try {
      await saveMentalLog({
        loggedDate,
        energy,
        sleep,
        stress,
        mood,
        notes: mentalNotes.trim() || null,
      });
      setMentalNotes("");
      setStatusMsg(`Saved Mental Check-in for ${loggedDate}.`);
      await loadAll();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to save mental check-in");
    } finally {
      setSavingMental(false);
    }
  };

  const handleDeleteMentalLog = async (id: string, dateStr: string) => {
    if (busyMentalId) return;
    const ok = await confirm({
      title: "Delete mental check-in",
      message: `Delete your mental check-in for ${dateStr}?`,
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!ok) return;
    setBusyMentalId(id);
    setLoadError(null);
    try {
      await deleteMentalLog(id);
      setStatusMsg(`Deleted mental check-in for ${dateStr}.`);
      await loadAll();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to delete mental check-in");
    } finally {
      setBusyMentalId((cur) => (cur === id ? null : cur));
    }
  };

  const pairedSeries = (mental?.correlationSeries ?? []).slice(-12);
  const allLogs = mental?.logs ?? [];
  const visibleLogs = showAllLogs ? allLogs : allLogs.slice(0, 7);

  return (
    <div className="space-y-6">
      {statusMsg && (
        <div role="status" className="rounded border border-prism/35 bg-prism/10 px-3 py-2 text-xs text-prism-hi flex items-center justify-between gap-2">
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            aria-label="Dismiss status message"
            className="inline-flex items-center justify-center shrink-0 text-sm sm:text-xs text-prism-soft hover:text-white min-h-[38px] h-[38px] sm:h-7 sm:min-h-0 px-2.5 sm:px-2"
          >
            Dismiss
          </button>
        </div>
      )}

      {loadError && (
        <InlineErrorBanner
          message={loadError}
          onRetry={loadAll}
          onDismiss={() => setLoadError(null)}
        />
      )}

      {/* 1. Personal Objectives Rolling 5-Map Tracker */}
      <div className="rounded-lg border border-white/[0.08] bg-[#101214] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <Target className="w-4 h-4 text-prism" />
              Personal Objectives (Rolling 5-Map Tracker)
            </h1>
            <p className="text-xs text-slate-400">
              Goals are evaluated automatically from your decoded scrim replays after every import.
            </p>
          </div>
          {!initialLoading && isRefreshing && <UpdatingBadge />}
        </div>

        <form onSubmit={(e) => void handleAddObjective(e)} className="grid grid-cols-1 md:grid-cols-6 gap-2 text-xs">
          <input
            type="text"
            required
            maxLength={160}
            aria-label="Objective title"
            placeholder="Objective title (e.g. Stay tradeable)"
            value={objTitle}
            onChange={(e) => setObjTitle(e.target.value)}
            className="md:col-span-2 min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded border border-white/[0.08] bg-[#08090a] px-2.5 text-sm sm:text-xs text-slate-200"
          />
          <PrismSelect
            aria-label="Objective metric"
            value={metricKey}
            onChange={(e) => {
              const k = e.target.value as ObjectiveMetricKey;
              setMetricKey(k);
              const def = OBJECTIVE_METRIC_DEFS[k];
              if (def) {
                setComparator(def.comparator);
                setTargetValue(String(def.defaultTarget));
                setScopeMode(def.scopeMode);
              }
            }}
            className="w-full min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded border border-white/[0.08] bg-[#08090a] px-2.5 sm:px-2 text-sm sm:text-xs text-slate-200"
          >
            {Object.entries(METRIC_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </PrismSelect>
          <div className="flex gap-1.5 sm:gap-1">
            <PrismSelect
              aria-label="Comparator"
              value={comparator}
              onChange={(e) => setComparator(e.target.value as "lte" | "gte")}
              className="w-20 sm:w-16 shrink-0 min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded border border-white/[0.08] bg-[#08090a] px-2 sm:px-1.5 text-sm sm:text-xs text-slate-200 font-mono"
            >
              <option value="lte">&lt;=</option>
              <option value="gte">&gt;=</option>
            </PrismSelect>
            <input
              type="number"
              required
              step="0.1"
              aria-label="Target value"
              value={targetValue}
              onChange={(e) => setTargetValue(e.target.value)}
              className="flex-1 min-w-0 min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded border border-white/[0.08] bg-[#08090a] px-2.5 sm:px-2 text-sm sm:text-xs text-slate-200 font-mono"
            />
          </div>
          <PrismSelect
            aria-label="Scope mode"
            value={scopeMode}
            onChange={(e) => setScopeMode(e.target.value as typeof scopeMode)}
            className="w-full min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded border border-white/[0.08] bg-[#08090a] px-2.5 sm:px-2 text-sm sm:text-xs text-slate-200"
          >
            <option value="all">All Modes</option>
            <option value="hardpoint">Hardpoint</option>
            <option value="snd">S&amp;D</option>
            <option value="control">Control</option>
          </PrismSelect>
          <button
            type="submit"
            disabled={submittingObj || !objTitle.trim() || targetValue.trim() === ""}
            className="inline-flex items-center justify-center gap-1 min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded bg-prism text-[#08090a] text-sm sm:text-xs font-semibold px-3 hover:bg-prism-soft disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            {submittingObj ? "Adding..." : "Add Goal"}
          </button>
        </form>

        <div className={`grid grid-cols-1 md:grid-cols-2 gap-3 transition-opacity ${!initialLoading && isRefreshing ? "opacity-60" : ""}`}>
          {initialLoading ? (
            <>
              <SkeletonBlock className="h-24 w-full" />
              <SkeletonBlock className="h-24 w-full" />
            </>
          ) : objectives.length === 0 ? (
            <div className="md:col-span-2 text-xs text-slate-400 py-4 text-center border border-dashed border-white/[0.08] rounded">
              No personal objectives yet. Create one above to start tracking your last 5 maps automatically.
            </div>
          ) : (
            objectives.map((obj) => {
              const isBusy = busyObjectiveId === obj.id;
              return (
                <div
                  key={obj.id}
                  className="rounded border border-white/[0.08] bg-[#171a1f] p-3 space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-100 flex items-center gap-1.5 break-words">
                        <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${obj.active ? "text-prism" : "text-slate-500"}`} />
                        <span>{obj.title}</span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                        {METRIC_LABELS[obj.metricKey]} {obj.comparator === "lte" ? "<=" : ">="} {obj.targetValue} ·{" "}
                        {obj.scopeMode.toUpperCase()}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleObjective(obj)}
                        className="inline-flex items-center justify-center px-3 sm:px-2.5 min-h-[38px] h-[38px] sm:h-7 sm:min-h-0 rounded border border-white/[0.08] bg-[#08090a] text-sm sm:text-[11px] text-slate-300 hover:text-white disabled:opacity-50"
                      >
                        {obj.active ? "Pause" : "Resume"}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        aria-label={`Delete objective ${obj.title}`}
                        onClick={() => void handleDeleteObjective(obj)}
                        className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] h-11 w-11 sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0 rounded border border-transparent hover:border-rose-500/30 text-slate-400 hover:text-rose-400 disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Rolling 5-Map Dots */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/[0.08]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-slate-400">Last {obj.evaluatedMaps} maps:</span>
                      {obj.points.length === 0 ? (
                        <span className="text-[11px] text-slate-500">No matching maps yet</span>
                      ) : (
                        obj.points.map((pt) => (
                          <span
                            key={pt.replayId}
                            title={`${pt.mapName} (${pt.mode}): ${pt.value}`}
                            className={`inline-flex items-center px-1.5 py-0.5 rounded font-mono text-[10px] ${
                              pt.met
                                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                                : "bg-rose-500/20 text-rose-300 border border-rose-500/40"
                            }`}
                          >
                            {pt.value}
                          </span>
                        ))
                      )}
                    </div>
                    <span className="font-mono tabular-nums text-slate-200">
                      {obj.metCount}/{obj.evaluatedMaps} hit
                      {obj.currentAvg !== null ? ` · avg ${obj.currentAvg}` : ""}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* 2. Daily Mental Check-in & Readiness x Match Rating */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <form
          onSubmit={(e) => void handleSaveMental(e)}
          className="lg:col-span-5 rounded-lg border border-white/[0.08] bg-[#101214] p-4 space-y-3 text-xs"
        >
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Brain className="w-4 h-4 text-prism" />
              Daily Mental Check-in
            </h2>
            <PrismDatePicker
              aria-label="Check-in date"
              sheetTitle="Check-in date"
              allowClear={false}
              value={loggedDate}
              onChange={(e) => setLoggedDate(e.target.value)}
              className="w-full sm:w-auto min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded border border-white/[0.08] bg-[#08090a] px-2.5 text-sm sm:text-xs text-slate-200 font-mono min-w-[132px]"
            />
          </div>

          {existingLogForDate && (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs sm:text-[11px] text-amber-200">
              <span>Entry already exists for {loggedDate}. Saving will replace it.</span>
              <button
                type="button"
                onClick={() => {
                  setEnergy(existingLogForDate.energy);
                  setSleep(existingLogForDate.sleep);
                  setStress(existingLogForDate.stress);
                  setMood(existingLogForDate.mood);
                  setMentalNotes(existingLogForDate.notes ?? "");
                }}
                className="inline-flex items-center justify-center min-h-[38px] h-[38px] sm:h-7 sm:min-h-0 px-3 sm:px-1.5 rounded border border-amber-400/40 sm:border-transparent bg-amber-500/10 sm:bg-transparent text-sm sm:text-[11px] sm:underline hover:text-white font-medium shrink-0"
              >
                Load values
              </button>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="grid grid-cols-2 sm:grid-cols-1 gap-x-3 gap-y-2.5 sm:gap-y-3">
              {(
                [
                  { id: "mental-energy", label: "Energy", shortLabel: "Energy", val: energy, set: setEnergy, accent: "text-prism-soft" },
                  { id: "mental-sleep", label: "Sleep Quality", shortLabel: "Sleep", val: sleep, set: setSleep, accent: "text-emerald-300" },
                  { id: "mental-stress", label: "Stress (1=Calm, 10=Tilted)", shortLabel: "Stress", val: stress, set: setStress, accent: "text-rose-300" },
                  { id: "mental-mood", label: "Mood / Focus", shortLabel: "Mood", val: mood, set: setMood, accent: "text-amber-300" },
                ] as const
              ).map((slider) => (
                <div
                  key={slider.id}
                  className="rounded border border-white/[0.06] sm:border-0 bg-[#08090a]/60 sm:bg-transparent px-2.5 py-2 sm:p-0 space-y-1"
                >
                  <div className="flex items-center justify-between gap-1 font-mono text-xs">
                    <label htmlFor={slider.id} className="text-slate-300 leading-tight">
                      <span className="sm:hidden">{slider.shortLabel}</span>
                      <span className="hidden sm:inline">{slider.label}</span>
                    </label>
                    <span className={`${slider.accent} shrink-0 tabular-nums`}>{slider.val}/10</span>
                  </div>
                  <div className="flex items-center py-2 min-h-[44px] sm:min-h-[32px] sm:py-0">
                    <input
                      id={slider.id}
                      type="range"
                      aria-label={`${slider.label} (${slider.val} out of 10)`}
                      min={1}
                      max={10}
                      value={slider.val}
                      onChange={(e) => slider.set(Number(e.target.value))}
                      className="w-full accent-prism min-h-[38px] h-[38px] sm:min-h-0 sm:h-8 py-2 cursor-pointer"
                    />
                  </div>
                </div>
              ))}
            </div>
            <p className="sm:hidden text-[11px] text-slate-500">Stress: 1 = calm, 10 = tilted</p>
          </div>

          <input
            type="text"
            maxLength={500}
            aria-label="Mental check-in note"
            placeholder="Quick note (warmup, tilt trigger, focus cue)..."
            value={mentalNotes}
            onChange={(e) => setMentalNotes(e.target.value)}
            className="w-full min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded border border-white/[0.08] bg-[#08090a] px-2.5 text-sm sm:text-xs text-slate-200"
          />

          <button
            type="submit"
            disabled={savingMental}
            className="w-full min-h-[38px] h-[38px] sm:h-9 sm:min-h-0 rounded bg-prism text-[#08090a] text-sm sm:text-xs font-semibold hover:bg-prism-soft disabled:opacity-50"
          >
            {savingMental
              ? "Saving..."
              : existingLogForDate
                ? "Update Daily Check-in"
                : "Log Daily Check-in"}
          </button>
        </form>

        <div className={`lg:col-span-7 rounded-lg border border-white/[0.08] bg-[#101214] p-4 space-y-3 text-xs transition-opacity ${!initialLoading && isRefreshing ? "opacity-60" : ""}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Activity className="w-4 h-4 text-prism" />
              7-Day Rolling Readiness &times; Match Rating
            </h2>
            {matchedDaysCount >= MIN_MATCHED_DAYS_FOR_CORRELATION &&
            mental?.correlationR !== null &&
            mental?.correlationR !== undefined ? (
              <span className="px-2 py-0.5 rounded bg-prism/15 border border-prism/40 font-mono text-prism-soft">
                Pearson r = {mental.correlationR.toFixed(2)} (n={matchedDaysCount})
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded bg-white/[0.05] border border-white/10 font-mono text-[11px] text-slate-400">
                Need at least {MIN_MATCHED_DAYS_FOR_CORRELATION} matched days (currently {matchedDaysCount})
              </span>
            )}
          </div>

          {initialLoading ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                <SkeletonBlock className="col-span-2 sm:col-span-1 h-16 sm:h-14 w-full" />
                <SkeletonBlock className="h-14 w-full" />
                <SkeletonBlock className="h-14 w-full" />
                <SkeletonBlock className="h-14 w-full" />
                <SkeletonBlock className="h-14 w-full" />
              </div>
              <SkeletonBlock className="h-24 w-full" />
            </div>
          ) : mental?.rolling7d ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2 font-mono tabular-nums">
              <div className="col-span-2 sm:col-span-1 rounded bg-prism/[0.06] sm:bg-[#171a1f] border border-prism/30 sm:border-white/[0.08] p-3 sm:p-2 flex sm:block items-center justify-between">
                <div className="text-xs sm:text-[10px] uppercase tracking-wider sm:normal-case sm:tracking-normal text-prism-soft/80 sm:text-slate-400">Readiness</div>
                <div className="text-2xl sm:text-base font-bold text-prism-soft">{mental.rolling7d.avgReadiness}</div>
              </div>
              <div className="rounded bg-[#171a1f] border border-white/[0.08] p-2.5 sm:p-2">
                <div className="text-[10px] text-slate-400">Energy</div>
                <div className="text-base font-bold text-slate-100">{mental.rolling7d.avgEnergy}</div>
              </div>
              <div className="rounded bg-[#171a1f] border border-white/[0.08] p-2.5 sm:p-2">
                <div className="text-[10px] text-slate-400">Sleep</div>
                <div className="text-base font-bold text-emerald-300">{mental.rolling7d.avgSleep}</div>
              </div>
              <div className="rounded bg-[#171a1f] border border-white/[0.08] p-2.5 sm:p-2">
                <div className="text-[10px] text-slate-400">Stress</div>
                <div className="text-base font-bold text-rose-300">{mental.rolling7d.avgStress}</div>
              </div>
              <div className="rounded bg-[#171a1f] border border-white/[0.08] p-2.5 sm:p-2">
                <div className="text-[10px] text-slate-400">Mood</div>
                <div className="text-base font-bold text-amber-300">{mental.rolling7d.avgMood}</div>
              </div>
            </div>
          ) : (
            <div className="text-slate-400">Log your first check-in on the left to build your readiness baseline.</div>
          )}

          {pairedSeries.length > 0 && (
            <div className="space-y-1.5 max-h-60 overflow-y-auto pt-1">
              {pairedSeries.map((row) => (
                <div
                  key={row.loggedDate}
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded border border-white/[0.08] bg-[#171a1f] px-3 py-2 font-mono tabular-nums"
                >
                  <span className="text-slate-300">{row.loggedDate}</span>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] sm:text-xs">
                    <span className="text-prism-soft">Readiness {row.readiness.toFixed(1)}</span>
                    <span className="text-slate-400">
                      (E{row.energy}/S{row.sleep}/St{row.stress}/M{row.mood})
                    </span>
                    <span className={row.avgMatchRating !== null ? "text-amber-300" : "text-slate-500"}>
                      {row.avgMatchRating !== null
                        ? `MR ${row.avgMatchRating.toFixed(2)} (${row.matchCount})`
                        : "No matches logged"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {allLogs.length > 0 && (
            <div className="pt-2 border-t border-white/[0.08] space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {visibleLogs.map((l) => (
                  <span
                    key={l.id}
                    className="inline-flex items-center rounded border border-white/[0.08] bg-[#08090a] pl-0.5 pr-0.5 font-mono text-slate-300"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setLoggedDate(l.loggedDate);
                        setEnergy(l.energy);
                        setSleep(l.sleep);
                        setStress(l.stress);
                        setMood(l.mood);
                        setMentalNotes(l.notes ?? "");
                      }}
                      className="inline-flex items-center hover:text-prism-soft min-h-[38px] h-[38px] sm:h-6 sm:min-h-0 pl-2 pr-1.5 sm:px-1.5 text-sm sm:text-[11px]"
                      title={`Load ${l.loggedDate} into form`}
                    >
                      {l.loggedDate}
                    </button>
                    <button
                      type="button"
                      disabled={busyMentalId === l.id}
                      aria-label={`Delete mental check-in for ${l.loggedDate}`}
                      onClick={() => void handleDeleteMentalLog(l.id, l.loggedDate)}
                      className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] h-11 w-11 sm:h-6 sm:w-6 sm:min-h-0 sm:min-w-0 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 disabled:opacity-40 text-base sm:text-[11px]"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              {allLogs.length > 7 && (
                <button
                  type="button"
                  onClick={() => setShowAllLogs((v) => !v)}
                  className="inline-flex items-center text-sm sm:text-[11px] text-prism-soft hover:underline min-h-[38px] h-[38px] sm:h-6 sm:min-h-0 px-1"
                >
                  {showAllLogs ? "Show latest 7" : `Show all ${allLogs.length} check-ins`}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
