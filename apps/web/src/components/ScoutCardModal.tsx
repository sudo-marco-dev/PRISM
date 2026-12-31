import React, { useEffect, useRef, useState } from "react";
import type { MatchDebrief, MatchRatingAnalysis } from "@codm/analytics";
import type { MatchReplayV1, TeamId } from "@codm/replay-parser";
import { Check, Copy, Download, Image as ImageIcon, Sparkles, X } from "lucide-react";
import { renderScoutCardToCanvas, type ScoutCardKind } from "../lib/scoutCardRenderer";

export interface ScoutCardModalProps {
  open: boolean;
  replay: MatchReplayV1;
  focusTeam: TeamId;
  usTeamName: string;
  oppTeamName: string;
  debrief?: MatchDebrief | null;
  rating?: MatchRatingAnalysis | null;
  onClose: () => void;
}

export const ScoutCardModal: React.FC<ScoutCardModalProps> = ({
  open,
  replay,
  focusTeam,
  usTeamName,
  oppTeamName,
  debrief,
  rating,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const combatants = replay.players.filter((p) => !p.isSpectator && !p.isBot);
  const usFirst = combatants.find((p) => p.team === focusTeam) ?? combatants[0];

  const [kind, setKind] = useState<ScoutCardKind>("match_16x9");
  const [playerId, setPlayerId] = useState<string>(usFirst?.id ?? "");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    renderScoutCardToCanvas(canvasRef.current, {
      kind,
      replay,
      focusTeam,
      usTeamName,
      oppTeamName,
      playerId: playerId || usFirst?.id,
      debrief,
      rating,
    });
  }, [open, kind, replay, focusTeam, usTeamName, oppTeamName, playerId, usFirst?.id, debrief, rating]);

  if (!open) return null;

  const handleDownload = () => {
    const c = canvasRef.current;
    if (!c) return;
    const url = c.toDataURL("image/png");
    const a = document.createElement("a");
    const suffix = kind === "player_4x5" ? `player-${playerId || "mvp"}` : "match";
    a.href = url;
    a.download = `prism-scout-card-${replay.meta.mapName.toLowerCase().replace(/\s+/g, "-")}-${suffix}.png`;
    a.click();
  };

  const handleCopyPng = async () => {
    const c = canvasRef.current;
    if (!c || typeof ClipboardItem === "undefined") return;
    try {
      const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, "image/png"));
      if (!blob) return;
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback: download instead if clipboard image write blocked
      handleDownload();
    }
  };

  return (
    <div
      data-testid="scout-card-modal"
      className="fixed inset-0 z-[85] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[92dvh] rounded-2xl border border-white/15 bg-[#0c0f14] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-prism" />
            <h2 className="text-sm font-bold text-white">PRISM Scout Card Studio</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scout card studio"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Controls */}
        <div className="px-4 py-3 border-b border-white/10 bg-[#08090a] flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-900 p-0.5 border border-white/10">
              <button
                type="button"
                onClick={() => setKind("match_16x9")}
                className={`px-3 py-1 rounded-md font-semibold transition-colors ${
                  kind === "match_16x9"
                    ? "bg-prism/20 text-prism-soft border border-prism/40"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Match Card (16:9)
              </button>
              <button
                type="button"
                onClick={() => setKind("player_4x5")}
                className={`px-3 py-1 rounded-md font-semibold transition-colors ${
                  kind === "player_4x5"
                    ? "bg-cyan-500/20 text-cyan-200 border border-cyan-400/40"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Player Flex Card (4:5)
              </button>
            </div>

            {kind === "player_4x5" && (
              <select
                aria-label="Select player for scout card"
                value={playerId}
                onChange={(e) => setPlayerId(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-slate-100 text-xs"
              >
                {combatants.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.ign} ({p.team === focusTeam ? usTeamName : oppTeamName})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyPng()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? "Copied PNG!" : "Copy Image"}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              data-testid="scout-card-download-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-prism hover:bg-prism-soft text-slate-950 font-bold"
            >
              <Download className="w-3.5 h-3.5" />
              Download PNG
            </button>
          </div>
        </div>

        {/* Live Preview Canvas */}
        <div className="flex-1 overflow-y-auto p-4 flex items-center justify-center bg-[#06070a]">
          <canvas
            ref={canvasRef}
            data-testid="scout-card-canvas"
            className={`rounded-xl shadow-2xl border border-white/10 ${
              kind === "player_4x5" ? "max-h-[64dvh] w-auto" : "w-full max-w-2xl h-auto"
            }`}
          />
        </div>

        <div className="px-4 py-2 border-t border-white/10 bg-[#08090a] text-[11px] text-slate-400 flex items-center gap-1.5">
          <ImageIcon className="w-3.5 h-3.5 text-cyan-400" />
          Rendered 100% client-side with real .bin combat heatmap — ready to drop in Discord, Messenger, or IG Stories.
        </div>
      </div>
    </div>
  );
};
