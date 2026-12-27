import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  lookupOperatorSkill,
  lookupScorestreak,
  lookupWeapon,
  type MatchReplayV1,
  type UtilityProjectile,
} from "@codm/replay-parser";
import {
  Crosshair,
  Flame,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Wind,
  Zap,
} from "lucide-react";
import type { ReplayCanvasHandle } from "./ReplayCanvas";

const LazyReplayCanvas = React.lazy(() =>
  import("./ReplayCanvas").then((mod) => ({ default: mod.ReplayCanvas })),
);

interface FeedItem {
  id: string;
  tMs: number;
  kind: "kill" | UtilityProjectile["kind"];
  team: 0 | 1;
  label: string;
  detail: string;
}

function formatClock(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function resolveUtilityLabel(u: UtilityProjectile): string {
  if (u.kind === "operator") {
    return lookupOperatorSkill(u.itemId).name;
  }
  if (u.kind === "scorestreak") {
    return lookupScorestreak(u.itemId).name;
  }
  if (u.kind === "trophy") return "Trophy System";
  if (u.kind === "smoke") return "Smoke Grenade";
  return lookupWeapon(u.itemId).name;
}

function feedBadgeStyle(kind: FeedItem["kind"], team: 0 | 1): {
  bg: string;
  border: string;
  text: string;
  Icon: React.ComponentType<{ className?: string }>;
  tag: string;
} {
  if (kind === "trophy") {
    return {
      bg: "bg-sky-500/10",
      border: "border-sky-400/30",
      text: "text-sky-300",
      Icon: Shield,
      tag: "Trophy",
    };
  }
  if (kind === "smoke") {
    return {
      bg: "bg-white/[0.06]",
      border: "border-white/15",
      text: "text-slate-200",
      Icon: Wind,
      tag: "Smoke",
    };
  }
  if (kind === "tactical") {
    return {
      bg: "bg-amber-500/10",
      border: "border-amber-400/30",
      text: "text-amber-300",
      Icon: Zap,
      tag: "Tac",
    };
  }
  if (kind === "lethal") {
    return {
      bg: "bg-orange-500/10",
      border: "border-orange-400/30",
      text: "text-orange-300",
      Icon: Flame,
      tag: "Lethal",
    };
  }
  if (kind === "operator" || kind === "scorestreak") {
    return {
      bg: "bg-prism/10",
      border: "border-prism/30",
      text: "text-prism-soft",
      Icon: Sparkles,
      tag: kind === "scorestreak" ? "Streak" : "Op",
    };
  }
  return {
    bg: team === 0 ? "bg-prism/10" : "bg-opp/10",
    border: team === 0 ? "border-prism/25" : "border-opp/25",
    text: team === 0 ? "text-prism-soft" : "text-opp",
    Icon: Crosshair,
    tag: "Elim",
  };
}

export const LandingReplayPreview: React.FC = () => {
  const [replay, setReplay] = useState<MatchReplayV1 | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [timeMs, setTimeMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [feedFilter, setFeedFilter] = useState<"all" | "utility" | "kills">("all");
  const canvasRef = useRef<ReplayCanvasHandle | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/samples/takeoff-p3.json", { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load sample replay");
        return res.json() as Promise<MatchReplayV1>;
      })
      .then((data) => {
        setReplay(data);
        setLoadError(false);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setLoadError(true);
      });
    return () => controller.abort();
  }, []);

  const durationMs = replay?.meta.durationMs ?? 55000;

  const summaryCounts = useMemo(() => {
    if (!replay) {
      return { kills: 0, trophies: 0, tacticals: 0, lethals: 0, operators: 0 };
    }
    const kills = replay.events.filter((e) => e.type === "kill").length;
    const utils = replay.utilityProjectiles ?? [];
    return {
      kills,
      trophies: utils.filter((u) => u.kind === "trophy").length,
      tacticals: utils.filter((u) => u.kind === "tactical" || u.kind === "smoke").length,
      lethals: utils.filter((u) => u.kind === "lethal").length,
      operators: utils.filter((u) => u.kind === "operator" || u.kind === "scorestreak").length,
    };
  }, [replay]);

  const feedItems = useMemo<FeedItem[]>(() => {
    if (!replay) return [];
    const byId = new Map(replay.players.map((p) => [p.id, p]));
    const items: FeedItem[] = [];

    for (const ev of replay.events) {
      if (ev.type !== "kill") continue;
      const actor = ev.actorId ? byId.get(ev.actorId) : undefined;
      const target = ev.targetId ? byId.get(ev.targetId) : undefined;
      const weapon = ev.weaponId ? lookupWeapon(ev.weaponId).name : "Elimination";
      items.push({
        id: `k-${ev.tMs}-${ev.actorId ?? ""}-${ev.targetId ?? ""}`,
        tMs: ev.tMs,
        kind: "kill",
        team: actor?.team === 1 ? 1 : 0,
        label: `${actor?.ign ?? "Player"} → ${target?.ign ?? "Player"}`,
        detail: weapon,
      });
    }

    for (const u of replay.utilityProjectiles ?? []) {
      const owner = u.ownerId ? byId.get(u.ownerId) : undefined;
      const utilName = resolveUtilityLabel(u);
      items.push({
        id: `u-${u.objectId}-${u.spawnMs}`,
        tMs: u.spawnMs,
        kind: u.kind,
        team: u.team === 1 ? 1 : 0,
        label: owner?.ign ?? (u.team === 1 ? "Opp" : "Player"),
        detail: utilName,
      });
    }

    return items.sort((a, b) => a.tMs - b.tMs);
  }, [replay]);

  const visibleFeed = useMemo(() => {
    const filtered = feedItems.filter((item) => {
      if (feedFilter === "kills") return item.kind === "kill";
      if (feedFilter === "utility") return item.kind !== "kill";
      return true;
    });
    const upToNow = filtered.filter((item) => item.tMs <= timeMs + 150);
    const active = upToNow.length > 0 ? upToNow.slice(-6).reverse() : filtered.slice(0, 6);
    return active;
  }, [feedItems, feedFilter, timeMs]);

  const handleRestart = () => {
    setTimeMs(0);
    canvasRef.current?.setPlaying(true);
  };

  return (
    <section
      id="preview"
      aria-label="Live sample replay preview"
      className="scroll-mt-20 rounded-[10px] border border-white/[0.1] bg-surface overflow-hidden"
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-4 py-2.5 border-b border-white/[0.08] bg-[#0c0e11]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2 h-2 rounded-full bg-prism shrink-0" aria-hidden="true" />
          <span className="text-xs font-semibold text-bone truncate">
            Live sample · Takeoff Hardpoint P3
          </span>
          <span className="hidden sm:inline font-mono text-[11px] text-[#9aa3b2] whitespace-nowrap">
            Anonymized .bin snippet
          </span>
        </div>
        <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums shrink-0">
          <span className="text-prism font-semibold">Team A 237</span>
          <span className="text-[#8a92a2]">–</span>
          <span className="text-opp font-semibold">250 Team B</span>
        </div>
      </div>

      {/* Main Preview Split */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.65fr_1fr] divide-y lg:divide-y-0 lg:divide-x divide-white/[0.08]">
        {/* Real 2D Replay Stage */}
        <div className="flex flex-col bg-[#08090a] min-w-0">
          <div className="relative w-full aspect-[16/10] sm:aspect-[16/9] max-h-[430px] overflow-hidden bg-[#08090a]">
            {loadError ? (
              <div className="h-full w-full flex items-center justify-center p-6 text-center text-xs text-[#9aa3b2]">
                Sample replay preview is temporarily unavailable. Sign in to inspect your team&apos;s matches.
              </div>
            ) : !replay ? (
              <div className="h-full w-full flex flex-col items-center justify-center gap-2 text-xs text-[#9aa3b2]">
                <Loader2 className="w-5 h-5 animate-spin text-prism" />
                <span>Loading Takeoff P3 snippet…</span>
              </div>
            ) : (
              <Suspense
                fallback={
                  <div className="h-full w-full flex flex-col items-center justify-center gap-2 text-xs text-[#9aa3b2]">
                    <Loader2 className="w-5 h-5 animate-spin text-prism" />
                    <span>Initializing 2D canvas…</span>
                  </div>
                }
              >
                <LazyReplayCanvas
                  ref={canvasRef}
                  replay={replay}
                  timeMs={timeMs}
                  onTimeChange={setTimeMs}
                  previewMode
                  autoPlay
                  loop
                  initialSpeed={1}
                  onPlayingChange={setPlaying}
                  allowMapAlign={false}
                  hideInternalScoreboard
                  usTeamName="Team A"
                  oppTeamName="Team B"
                  modeLabel="Hardpoint"
                />
              </Suspense>
            )}
          </div>

          {/* Minimal Transport Strip */}
          <div className="flex items-center gap-2 px-3 py-2.5 border-t border-white/[0.08] bg-[#0c0e11]">
            <button
              type="button"
              disabled={!replay}
              onClick={() => canvasRef.current?.togglePlay()}
              aria-label={playing ? "Pause sample replay" : "Play sample replay"}
              className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] rounded-md bg-bone hover:bg-white text-canvas inline-flex items-center justify-center shrink-0 transition-colors disabled:opacity-40"
            >
              {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>
            <button
              type="button"
              disabled={!replay}
              onClick={handleRestart}
              aria-label="Restart sample replay"
              title="Restart snippet"
              className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] rounded-md border border-white/10 bg-[#101214] hover:border-white/25 text-[#d4d8df] hover:text-white inline-flex items-center justify-center shrink-0 transition-colors disabled:opacity-40"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <input
              type="range"
              aria-label="Sample replay timeline"
              min={0}
              max={Math.max(1, durationMs)}
              value={Math.min(durationMs, Math.max(0, timeMs))}
              onChange={(e) => {
                const next = Number(e.target.value);
                setTimeMs(next);
              }}
              className="flex-1 min-w-0 accent-prism cursor-pointer h-8"
            />
            <span className="font-mono text-[11px] text-[#b5bcc9] tabular-nums shrink-0 whitespace-nowrap">
              {formatClock(timeMs)} / {formatClock(durationMs)}
            </span>
          </div>
        </div>

        {/* Live Utility & Kill Feed Sidebar */}
        <div className="flex flex-col bg-surface min-w-0">
          <div className="px-3.5 py-2.5 border-b border-white/[0.08] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-bone">Event feed</div>
              <span className="font-mono text-[11px] text-[#9aa3b2] tabular-nums">
                {summaryCounts.trophies} trophies · {summaryCounts.tacticals} tac · {summaryCounts.kills} kills
              </span>
            </div>

            <div
              role="tablist"
              aria-label="Filter sample event feed"
              className="grid grid-cols-3 rounded-md border border-white/10 bg-[#08090a] p-0.5 gap-0.5"
            >
              {(
                [
                  ["all", "All"],
                  ["utility", "Utility"],
                  ["kills", "Kills"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={feedFilter === id}
                  onClick={() => setFeedFilter(id)}
                  className={`min-h-[44px] sm:min-h-[30px] rounded text-sm sm:text-xs font-medium transition-colors ${
                    feedFilter === id
                      ? "bg-raised text-bone"
                      : "text-[#9aa3b2] hover:text-bone"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 divide-y divide-white/[0.06] overflow-y-auto max-h-[310px] lg:max-h-[420px]">
            {visibleFeed.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-[#9aa3b2]">
                Tap any moment on the timeline to inspect events.
              </div>
            ) : (
              visibleFeed.map((item) => {
                const style = feedBadgeStyle(item.kind, item.team);
                const Icon = style.Icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTimeMs(item.tMs)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center gap-2.5 text-left hover:bg-white/[0.03] transition-colors"
                  >
                    <span className="font-mono text-[11px] text-[#8a92a2] tabular-nums shrink-0 w-9">
                      {formatClock(item.tMs)}
                    </span>
                    <span
                      className={`inline-flex items-center justify-center w-6 h-6 rounded border shrink-0 ${style.bg} ${style.border} ${style.text}`}
                      aria-hidden="true"
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-bone truncate">{item.label}</div>
                      <div className="text-[11px] text-[#9aa3b2] truncate">{item.detail}</div>
                    </div>
                    <span
                      className={`font-mono text-[10px] px-1.5 py-0.5 rounded border shrink-0 ${style.bg} ${style.border} ${style.text}`}
                    >
                      {style.tag}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <div className="px-3.5 py-2.5 border-t border-white/[0.08] bg-[#0c0e11] text-[11px] text-[#9aa3b2]">
            Tap any event to jump straight to that play. Player names anonymized as Player 1–5 vs Opp 1–5.
          </div>
        </div>
      </div>
    </section>
  );
};
