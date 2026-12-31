import React, { useMemo, useState } from "react";
import {
  analyzeCrossfires,
  analyzeUltEconomy,
  askPrismCopilot,
  COPILOT_QUICK_PROMPTS,
  detectTurningPoints,
  type CopilotAnswer,
  type MatchDebrief,
} from "@codm/analytics";
import type { MatchReplayV1, TeamId } from "@codm/replay-parser";
import { Bot, Play, Send, Sparkles, X } from "lucide-react";

export interface AskPrismDrawerProps {
  open: boolean;
  replay: MatchReplayV1;
  focusTeam: TeamId;
  usLabel: string;
  oppLabel: string;
  debrief?: MatchDebrief | null;
  onJumpToMs: (tMs: number) => void;
  onClose: () => void;
}

interface ChatEntry {
  id: string;
  question: string;
  answer: CopilotAnswer;
}

export const AskPrismDrawer: React.FC<AskPrismDrawerProps> = ({
  open,
  replay,
  focusTeam,
  usLabel,
  oppLabel,
  debrief,
  onJumpToMs,
  onClose,
}) => {
  const [input, setInput] = useState("");
  const [history, setHistory] = useState<ChatEntry[]>([]);

  // Precompute deterministic telemetry snapshots once per replay so answers are instant (<5ms)
  const ultEconomy = useMemo(() => analyzeUltEconomy(replay, { focusTeam }), [replay, focusTeam]);
  const crossfire = useMemo(() => analyzeCrossfires(replay), [replay]);
  const turningPoints = useMemo(() => detectTurningPoints(replay, { focusTeam }), [replay, focusTeam]);

  const ask = (q: string) => {
    const clean = q.trim();
    if (!clean) return;
    const answer = askPrismCopilot(clean, {
      replay,
      focusTeam,
      usLabel,
      oppLabel,
      debrief,
      ultEconomy,
      crossfire,
      turningPoints,
    });
    setHistory((prev) => [
      ...prev,
      { id: `${Date.now()}-${prev.length}`, question: clean, answer },
    ]);
    setInput("");
  };

  if (!open) return null;

  return (
    <div
      data-testid="ask-prism-drawer"
      className="fixed inset-0 z-[85] bg-black/60 backdrop-blur-xs flex justify-end"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md h-dvh bg-[#0c0f14] border-l border-white/15 shadow-2xl flex flex-col">
        {/* Header */}
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between bg-[#08090a]">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-lg bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300">
              <Bot className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-white leading-tight">Ask PRISM Copilot</h2>
              <p className="text-[10px] text-slate-400">
                100% grounded in real .bin telemetry · Zero hallucination
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Ask PRISM"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Messages + Quick Prompts */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {history.length === 0 && (
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-400/25 text-slate-200 leading-relaxed">
                <div className="flex items-center gap-1.5 font-bold text-cyan-200 mb-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  Ready to analyze {replay.meta.mapName} ({replay.meta.mode.toUpperCase()})
                </div>
                Ask anything about why you won/lost, ult timing leaks, duo crossfires, turning points, or build a 30-min practice plan with clickable jump timestamps.
              </div>
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Quick Coaching Questions
                </div>
                {COPILOT_QUICK_PROMPTS.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    onClick={() => ask(qp)}
                    className="w-full text-left px-3 py-2 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-white/10 hover:border-cyan-400/40 text-slate-200 transition-colors"
                  >
                    {qp}
                  </button>
                ))}
              </div>
            </div>
          )}

          {history.map((item) => (
            <div key={item.id} className="space-y-2.5">
              <div className="flex justify-end">
                <div className="max-w-[85%] px-3 py-2 rounded-xl bg-prism/15 border border-prism/35 text-prism-hi font-medium">
                  {item.question}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-900/90 border border-white/10 space-y-2.5">
                <div className="text-xs font-bold text-cyan-300">{item.answer.title}</div>
                <p className="text-slate-200 leading-snug">{item.answer.summary}</p>
                <ul className="space-y-1.5 text-slate-300">
                  {item.answer.bullets.map((b, i) => (
                    <li key={i} className="leading-snug">
                      • {b}
                    </li>
                  ))}
                </ul>

                {item.answer.jumps.length > 0 && (
                  <div className="pt-2 border-t border-white/10 space-y-1.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Jump Directly To Proof Frames
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {item.answer.jumps.map((j, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            onJumpToMs(j.tMs);
                            onClose();
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-cyan-500/15 hover:bg-cyan-500/30 border border-cyan-400/35 text-cyan-200 font-mono text-[10px] transition-colors"
                        >
                          <Play className="w-2.5 h-2.5" />
                          <span>[{j.badge}]</span>
                          <span className="font-sans max-w-[160px] truncate">{j.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {item.answer.followUps.length > 0 && (
                  <div className="pt-1 flex flex-wrap gap-1">
                    {item.answer.followUps.map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => ask(f)}
                        className="px-2 py-0.5 rounded-full bg-slate-950 border border-white/10 hover:border-cyan-400/40 text-[10px] text-slate-400 hover:text-cyan-200 transition-colors"
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
          className="p-3 border-t border-white/10 bg-[#08090a] flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about leaks, ults, crossfires, practice plan..."
            aria-label="Ask PRISM tactical question"
            className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-slate-900 border border-white/15 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
          />
          <button
            type="submit"
            disabled={!input.trim()}
            aria-label="Send question"
            className="p-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 transition-colors"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
