import React, { useEffect, useRef, useState } from "react";
import type { MatchDebrief, MatchRatingAnalysis } from "@codm/analytics";
import type { MatchReplayV1, TeamId } from "@codm/replay-parser";
import { Check, Copy, Download, Image as ImageIcon, Sparkles, X } from "lucide-react";
import { renderScoutCardToCanvas, type ScoutCardKind } from "../lib/scoutCardRenderer";
import { PrismSelect } from "./PrismSelect";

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
      <div className="prism-ticks w-full max-w-3xl max-h-[92dvh] rounded-[10px] border border-white/[0.12] bg-surface shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.08]">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-prism" />
            <h2 className="text-sm font-semibold text-bone">PRISM Scout Card Studio</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scout card studio"
            className="p-1.5 rounded-[6px] text-ink-3 hover:text-bone hover:bg-white/[0.06]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Controls */}
        <div className="px-4 py-3 border-b border-white/[0.08] bg-canvas flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-[6px] bg-surface p-0.5 border border-white/[0.08]">
              <button
                type="button"
                onClick={() => setKind("match_16x9")}
                className={`px-3 py-1 rounded-[5px] font-medium transition-colors ${
                  kind === "match_16x9"
                    ? "bg-prism/15 text-prism-hi border border-prism/40"
                    : "text-ink-3 hover:text-bone border border-transparent"
                }`}
              >
                Match Card (16:9)
              </button>
              <button
                type="button"
                onClick={() => setKind("player_4x5")}
                className={`px-3 py-1 rounded-[5px] font-medium transition-colors ${
                  kind === "player_4x5"
                    ? "bg-prism/15 text-prism-hi border border-prism/40"
                    : "text-ink-3 hover:text-bone border border-transparent"
                }`}
              >
                Player Flex Card (4:5)
              </button>
            </div>

            {kind === "player_4x5" && (
              <PrismSelect
                aria-label="Select player for scout card"
                sheetTitle="Select player"
                value={playerId}
                onChange={(e) => setPlayerId(e.target.value)}
                className="min-h-[36px] h-[36px] sm:min-h-0 sm:h-8 rounded-[6px] bg-surface border border-white/[0.10] px-2.5 text-bone text-xs"
              >
                {combatants.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.ign} ({p.team === focusTeam ? usTeamName : oppTeamName})
                  </option>
                ))}
              </PrismSelect>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyPng()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-surface hover:bg-raised border border-white/[0.10] text-bone font-medium transition-colors"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-prism" /> : <Copy className="w-3.5 h-3.5 text-ink-2" />}
              {copied ? "Copied PNG!" : "Copy Image"}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              data-testid="scout-card-download-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[6px] bg-prism hover:bg-prism-soft text-prism-ink font-semibold transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Download PNG
            </button>
          </div>
        </div>

        {/* Live Preview Canvas */}
        <div className="flex-1 overflow-y-auto p-4 flex items-center justify-center bg-inset">
          <canvas
            ref={canvasRef}
            data-testid="scout-card-canvas"
            className={`rounded-lg shadow-2xl border border-white/[0.08] ${
              kind === "player_4x5" ? "max-h-[64dvh] w-auto" : "w-full max-w-2xl h-auto"
            }`}
          />
        </div>

        <div className="px-4 py-2 border-t border-white/[0.08] bg-canvas text-[11px] text-ink-3 flex items-center gap-1.5">
          <ImageIcon className="w-3.5 h-3.5 text-prism" />
          Rendered 100% client-side with real .bin combat heatmap — ready to drop in Discord, Messenger, or IG Stories.
        </div>
      </div>
    </div>
  );
};
