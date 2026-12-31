import React, { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Circle,
  Eraser,
  Mic,
  MicOff,
  MoveUpRight,
  Pencil,
  Redo2,
  Save,
  StickyNote,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { isVoiceNotesSupported, startVoiceNoteCapture, type VoiceNoteSession } from "../lib/voiceNotes";
import { MobileSheet } from "./MotionPrimitives";

export type DrawToolMode = "select" | "stroke" | "arrow" | "circle" | "eraser";

export const TELESTRATOR_COLORS = [
  "#facc15", // Tactical yellow
  "#f8fafc", // Chalk white
  "#d4ff3b", // Acid lime
  "#ef4444", // Coral red
  "#38bdf8", // Sky blue
] as const;

const COLOR_LABELS: Record<string, string> = {
  "#facc15": "Tactical yellow",
  "#f8fafc": "Chalk white",
  "#d4ff3b": "Acid lime",
  "#ef4444": "Coral red",
  "#38bdf8": "Sky blue",
};

export interface TelestratorToolbarProps {
  open: boolean;
  tool: DrawToolMode;
  color: string;
  canUndo: boolean;
  canRedo: boolean;
  strokeCount: number;
  savedCount?: number;
  timeLabel: string;
  noteText: string;
  saving?: boolean;
  saveError?: string | null;
  onSelectTool: (tool: DrawToolMode) => void;
  onSelectColor: (color: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
  onClearSavedRound?: () => void;
  onNoteTextChange: (next: string) => void;
  onSaveAsNote: () => Promise<boolean | void> | boolean | void;
  onClose: () => void;
}

export const TelestratorToolbar: React.FC<TelestratorToolbarProps> = ({
  open,
  tool,
  color,
  canUndo,
  canRedo,
  strokeCount,
  savedCount = 0,
  timeLabel,
  noteText,
  saving = false,
  saveError = null,
  onSelectTool,
  onSelectColor,
  onUndo,
  onRedo,
  onClear,
  onClearSavedRound,
  onNoteTextChange,
  onSaveAsNote,
  onClose,
}) => {
  const [noteSheetOpen, setNoteSheetOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const voiceSessionRef = useRef<VoiceNoteSession | null>(null);
  const voiceSupported = isVoiceNotesSupported();

  useEffect(() => {
    if (!open) {
      setNoteSheetOpen(false);
      voiceSessionRef.current?.stop();
      voiceSessionRef.current = null;
      setListening(false);
    }
  }, [open]);

  const toggleVoiceCapture = () => {
    setVoiceError(null);
    if (listening) {
      voiceSessionRef.current?.stop();
      voiceSessionRef.current = null;
      setListening(false);
      return;
    }
    const baseText = noteText.trim();
    const session = startVoiceNoteCapture({
      onTranscript: (spoken) => {
        onNoteTextChange(baseText ? `${baseText} ${spoken}` : spoken);
      },
      onError: (msg) => {
        setVoiceError(msg);
        setListening(false);
      },
      onEnd: () => {
        setListening(false);
        voiceSessionRef.current = null;
      },
    });
    if (session) {
      voiceSessionRef.current = session;
      setListening(true);
    }
  };

  if (!open) return null;

  const toolItems: Array<{ id: DrawToolMode; label: string; aria: string; Icon: React.ComponentType<{ className?: string }> }> = [
    { id: "stroke", label: "Pen", aria: "Pen draw tool", Icon: Pencil },
    { id: "arrow", label: "Arrow", aria: "Arrow draw tool", Icon: MoveUpRight },
    { id: "circle", label: "Zone", aria: "Zone draw tool", Icon: Circle },
    { id: "eraser", label: "Erase", aria: "Eraser tool", Icon: Eraser },
  ];

  const cycleColor = () => {
    const idx = TELESTRATOR_COLORS.indexOf(color as (typeof TELESTRATOR_COLORS)[number]);
    const next = TELESTRATOR_COLORS[(idx + 1) % TELESTRATOR_COLORS.length];
    onSelectColor(next);
  };

  const activeColorName = COLOR_LABELS[color] ?? color;

  const handleSave = async () => {
    const res = await onSaveAsNote();
    if (res !== false) {
      setNoteSheetOpen(false);
    }
  };

  return (
    <>
      {/* Mobile & short landscape phone compact bottom-docked pill (>=44px targets, keeps canvas clear) */}
      <div
        data-testid="telestrator-mobile-pill"
        className="lg:hidden fixed inset-x-2 bottom-[calc(5.2rem+env(safe-area-inset-bottom))] max-[1023px]:[@media(max-height:520px)]:bottom-2 z-[62] flex items-center justify-between gap-1 rounded-xl border border-white/15 bg-[#101214]/95 p-1 shadow-2xl backdrop-blur-md overflow-x-auto"
      >
        <div className="flex items-center gap-0.5 shrink-0">
          {toolItems.map(({ id, aria, Icon }) => {
            const active = tool === id;
            const activeCls =
              id === "eraser"
                ? "bg-rose-500/20 text-rose-300 border border-rose-500/40"
                : "bg-prism/20 text-prism-soft border border-prism/40";
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectTool(id)}
                aria-label={`${aria} (mobile)`}
                className={`min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg transition-colors ${
                  active ? activeCls : "text-slate-300 hover:text-white"
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}
          <button
            type="button"
            onClick={cycleColor}
            aria-label={`Cycle telestrator color (current: ${activeColorName})`}
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg"
          >
            <span
              className="w-5 h-5 rounded-full border-2 border-white/80"
              style={{ backgroundColor: color }}
            />
          </button>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            aria-label="Undo stroke (mobile)"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-slate-200 disabled:opacity-35"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            aria-label="Redo stroke (mobile)"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-slate-200 disabled:opacity-35"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={strokeCount === 0}
            onClick={onClear}
            aria-label="Clear draft strokes (mobile)"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-rose-300 disabled:opacity-35"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setNoteSheetOpen(true)}
            aria-label="Open note and save options"
            data-testid="telestrator-mobile-note-btn"
            className="min-h-[44px] px-3 inline-flex items-center gap-1 rounded-lg bg-rose-500 text-white text-xs font-semibold shrink-0"
          >
            <StickyNote className="w-3.5 h-3.5" />
            <span>Note{strokeCount > 0 ? ` (${strokeCount})` : ""}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close telestrator"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-slate-300 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <MobileSheet
        open={noteSheetOpen}
        onClose={() => setNoteSheetOpen(false)}
        title="Telestrator Note"
        subtitle={`${strokeCount} draft stroke${strokeCount === 1 ? "" : "s"} · ${timeLabel}`}
        hideAbove="lg"
        testId="telestrator-note-sheet"
      >
        <div className="space-y-4 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-ink-2 font-medium">Ink color</span>
            <div className="flex items-center gap-1">
              {TELESTRATOR_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={color === c}
                  onClick={() => onSelectColor(c)}
                  aria-label={`Telestrator sheet color ${COLOR_LABELS[c] ?? c}`}
                  className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-full"
                >
                  <span
                    className={`w-7 h-7 rounded-full border-2 transition-transform ${
                      color === c ? "border-white scale-110" : "border-white/25 opacity-85"
                    }`}
                    style={{ backgroundColor: c }}
                  />
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              className="flex-1 h-11 inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-[#08090a] text-bone disabled:opacity-35"
            >
              <Undo2 className="w-4 h-4" />
              Undo
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={onRedo}
              className="flex-1 h-11 inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-[#08090a] text-bone disabled:opacity-35"
            >
              <Redo2 className="w-4 h-4" />
              Redo
            </button>
            <button
              type="button"
              disabled={strokeCount === 0}
              onClick={onClear}
              className="flex-1 h-11 inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-200 disabled:opacity-35"
            >
              <Trash2 className="w-4 h-4" />
              Clear draft
            </button>
          </div>

          {onClearSavedRound && savedCount > 0 && (
            <button
              type="button"
              onClick={onClearSavedRound}
              className="w-full h-11 inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-200 text-xs font-medium"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear {savedCount} saved note{savedCount === 1 ? "" : "s"} in this round
            </button>
          )}

          <textarea
            rows={3}
            value={noteText}
            onChange={(e) => onNoteTextChange(e.target.value)}
            placeholder="Note for the team (optional)..."
            aria-label="Telestrator note text"
            className="w-full rounded-lg border border-white/12 bg-[#08090a] px-3 py-2 text-sm text-bone placeholder:text-slate-500 focus:outline-none focus:border-prism/60"
          />

          {saveError && (
            <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
              {saveError}
            </div>
          )}

          <button
            type="button"
            disabled={saving || (strokeCount === 0 && !noteText.trim())}
            onClick={() => void handleSave()}
            className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-lg bg-rose-600 text-white text-sm font-semibold hover:bg-rose-500 disabled:opacity-40"
          >
            <Save className="w-4 h-4" />
            {saving ? "Saving..." : `Save note at ${timeLabel}`}
          </button>
        </div>
      </MobileSheet>

      {/* Desktop (lg+) collapsible floating popover */}
      <div
        data-testid="telestrator-popover"
        className="hidden lg:block absolute top-3 left-3 z-30 w-72 rounded-lg border border-white/10 bg-[#101214]/95 p-2.5 shadow-2xl backdrop-blur-md space-y-2.5 text-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-expanded={!collapsed}
            className="inline-flex items-center gap-1 font-medium text-slate-200 hover:text-white"
          >
            <span>Telestrator</span>
            {strokeCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-prism/15 text-prism font-mono text-[10px]">
                {strokeCount}
              </span>
            )}
            {collapsed ? <ChevronDown className="w-3.5 h-3.5 text-slate-400" /> : <ChevronUp className="w-3.5 h-3.5 text-slate-400" />}
          </button>
          <div className="flex items-center gap-1">
            {TELESTRATOR_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={color === c}
                onClick={() => onSelectColor(c)}
                aria-label={`Telestrator color ${COLOR_LABELS[c] ?? c}`}
                title={COLOR_LABELS[c] ?? c}
                className={`w-5 h-5 rounded-full border transition-transform ${
                  color === c ? "border-white scale-110" : "border-white/25 opacity-80 hover:opacity-100"
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </div>

        {!collapsed && (
          <>
            {/* Tool Row */}
            <div className="grid grid-cols-4 gap-1 rounded-md border border-white/10 bg-[#08090a] p-1">
              {toolItems.map(({ id, label, aria, Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={tool === id}
                  onClick={() => onSelectTool(id)}
                  aria-label={aria}
                  className={`flex items-center justify-center gap-1 py-1.5 rounded text-[11px] font-medium transition-colors ${
                    tool === id
                      ? id === "eraser"
                        ? "bg-rose-500/20 text-rose-300"
                        : "bg-prism/20 text-prism-soft"
                      : "text-slate-400 hover:text-slate-100"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {/* Undo / Redo / Clear Row */}
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!canUndo}
                  onClick={onUndo}
                  aria-label="Undo stroke"
                  title="Undo (Ctrl/Cmd+Z)"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-white/10 bg-[#08090a] text-slate-200 hover:border-white/25 disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  Undo
                </button>
                <button
                  type="button"
                  disabled={!canRedo}
                  onClick={onRedo}
                  aria-label="Redo stroke"
                  title="Redo (Ctrl/Cmd+Y or Ctrl/Cmd+Shift+Z)"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-white/10 bg-[#08090a] text-slate-200 hover:border-white/25 disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={strokeCount === 0}
                  onClick={onClear}
                  aria-label="Clear draft drawings"
                  title="Clear unsaved draft strokes"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-white/10 bg-[#08090a] text-slate-300 hover:text-rose-300 disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear
                </button>
              </div>
            </div>

            {onClearSavedRound && savedCount > 0 && (
              <button
                type="button"
                onClick={onClearSavedRound}
                className="w-full py-1 px-2 rounded border border-rose-500/25 bg-rose-500/10 text-[11px] text-rose-200 hover:bg-rose-500/20"
              >
                Clear {savedCount} saved note{savedCount === 1 ? "" : "s"} in round
              </button>
            )}

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-slate-400">Coach note at {timeLabel}</span>
                {voiceSupported && (
                  <button
                    type="button"
                    onClick={toggleVoiceCapture}
                    data-testid="voice-note-mic-btn"
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border transition-colors ${
                      listening
                        ? "bg-rose-500/25 border-rose-400 text-rose-200 animate-pulse"
                        : "bg-slate-900 border-white/15 text-slate-300 hover:border-cyan-400/50 hover:text-cyan-200"
                    }`}
                    title={listening ? "Stop voice dictation" : "Dictate timestamped voice note"}
                  >
                    {listening ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
                    {listening ? "Listening…" : "Voice Note"}
                  </button>
                )}
              </div>
              <textarea
                rows={2}
                value={noteText}
                onChange={(e) => onNoteTextChange(e.target.value)}
                placeholder="Note for the team (or click Voice Note to dictate)..."
                aria-label="Telestrator note text"
                className="w-full rounded border border-white/10 bg-[#08090a] px-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-prism/60"
              />
            </div>

            {(saveError || voiceError) && (
              <div role="alert" className="rounded border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-[11px] text-rose-200">
                {saveError ?? voiceError}
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={saving || (strokeCount === 0 && !noteText.trim())}
                onClick={() => void handleSave()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded bg-rose-600 text-white font-medium hover:bg-rose-500 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? "Saving..." : `Save note at ${timeLabel}`}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-2.5 py-1.5 rounded border border-white/10 bg-[#08090a] text-slate-300 hover:text-white"
              >
                Done
              </button>
            </div>
          </>
        )}
      </div>
    </>
  );
};
