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
      <div className="w-full max-w-md h-dvh bg-sidebar border-l border-white/[0.10] shadow-2xl flex flex-col">
        {/* Header */}
        <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between bg-canvas">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-[6px] bg-prism/12 border border-prism/35 flex items-center justify-center text-prism">
              <Bot className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-bone leading-tight">Ask PRISM Copilot</h2>
              <p className="text-[10px] text-ink-3">
                100% grounded in real .bin telemetry · Zero hallucination
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Ask PRISM"
            className="p-1.5 rounded-[6px] text-ink-3 hover:text-bone hover:bg-white/[0.06]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Messages + Quick Prompts */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {history.length === 0 && (
            <div className="space-y-3">
              <div className="p-3 rounded-lg bg-surface border border-white/[0.08] border-l-2 border-l-prism text-ink-2 leading-relaxed">
                <div className="flex items-center gap-1.5 font-semibold text-bone mb-1">
                  <Sparkles className="w-3.5 h-3.5 text-prism" />
                  Ready to analyze {replay.meta.mapName} ({replay.meta.mode.toUpperCase()})
                </div>
                Ask anything about why you won/lost, ult timing leaks, duo crossfires, turning points, or build a 30-min practice plan with clickable jump timestamps.
              </div>
              <div className="space-y-1.5">
                <div className="text-[10px] font-mono font-semibold uppercase tracking-wider text-ink-3">
                  Quick Coaching Questions
                </div>
                {COPILOT_QUICK_PROMPTS.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    onClick={() => ask(qp)}
                    className="w-full text-left px-3 py-2 rounded-[6px] bg-surface hover:bg-raised border border-white/[0.08] hover:border-prism/40 text-bone transition-colors"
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
                <div className="max-w-[85%] px-3 py-2 rounded-lg bg-prism/12 border border-prism/35 text-prism-hi font-medium">
                  {item.question}
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-surface border border-white/[0.08] space-y-2.5">
                <div className="text-xs font-semibold text-prism">{item.answer.title}</div>
                <p className="text-bone leading-snug">{item.answer.summary}</p>
                <ul className="space-y-1.5 text-ink-2">
                  {item.answer.bullets.map((b, i) => (
                    <li key={i} className="leading-snug">
                      • {b}
                    </li>
                  ))}
                </ul>

                {item.answer.jumps.length > 0 && (
                  <div className="pt-2 border-t border-white/[0.08] space-y-1.5">
                    <div className="text-[10px] font-mono font-semibold uppercase tracking-wider text-ink-3">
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
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-[5px] bg-prism/12 hover:bg-prism/20 border border-prism/35 text-prism-hi font-mono text-[10px] transition-colors"
                        >
                          <Play className="w-2.5 h-2.5 text-prism" />
                          <span>[{j.badge}]</span>
                          <span className="font-sans max-w-[160px] truncate">{j.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {item.answer.followUps.length > 0 && (
                  <div className="pt-1 flex flex-wrap gap-1.5">
                    {item.answer.followUps.map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => ask(f)}
                        className="px-2 py-0.5 rounded-[5px] bg-canvas border border-white/[0.08] hover:border-prism/40 text-[10px] text-ink-2 hover:text-bone transition-colors"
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
          className="p-3 border-t border-white/[0.08] bg-canvas flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about leaks, ults, crossfires, practice plan..."
            aria-label="Ask PRISM tactical question"
            className="flex-1 min-w-0 px-3 py-2 rounded-[6px] bg-surface border border-white/[0.10] text-xs text-bone placeholder:text-ink-3 focus:outline-none focus:border-prism/50"
          />
          <button
            type="submit"
            disabled={!input.trim()}
            aria-label="Send question"
            className="p-2 rounded-[6px] bg-prism hover:bg-prism-soft disabled:opacity-40 text-prism-ink transition-colors"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
