import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, X } from "lucide-react";
import {
  TACTICAL_EASE,
  useBodyScrollLock,
  useEscapeTopmost,
  useFocusTrap,
} from "./MotionPrimitives";

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "default";
}

export interface PromptOptions {
  title?: string;
  message: string;
  defaultValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

type ActiveDialog =
  | {
      kind: "confirm";
      opts: ConfirmOptions;
      resolve: (ok: boolean) => void;
    }
  | {
      kind: "prompt";
      opts: PromptOptions;
      resolve: (value: string | null) => void;
    };

interface PrismDialogContextValue {
  confirm: (messageOrOpts: string | ConfirmOptions) => Promise<boolean>;
  prompt: (opts: PromptOptions) => Promise<string | null>;
}

const PrismDialogContext = createContext<PrismDialogContextValue>({
  confirm: async () => {
    if (typeof console !== "undefined") {
      console.warn("usePrismDialog().confirm called outside PrismDialogProvider");
    }
    return false;
  },
  prompt: async () => {
    if (typeof console !== "undefined") {
      console.warn("usePrismDialog().prompt called outside PrismDialogProvider");
    }
    return null;
  },
});

export const PrismDialogProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [queue, setQueue] = useState<ActiveDialog[]>([]);
  const [promptValue, setPromptValue] = useState("");
  const dialog = queue[0] ?? null;

  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const confirmBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (dialog?.kind === "prompt") {
      setPromptValue(dialog.opts.defaultValue ?? "");
    }
  }, [dialog]);

  const confirm = useCallback((messageOrOpts: string | ConfirmOptions) => {
    const opts: ConfirmOptions =
      typeof messageOrOpts === "string" ? { message: messageOrOpts } : messageOrOpts;
    return new Promise<boolean>((resolve) => {
      setQueue((prev) => [...prev, { kind: "confirm", opts, resolve }]);
    });
  }, []);

  const prompt = useCallback((opts: PromptOptions) => {
    return new Promise<string | null>((resolve) => {
      setQueue((prev) => [...prev, { kind: "prompt", opts, resolve }]);
    });
  }, []);

  const handleCancel = useCallback(() => {
    setQueue((prev) => {
      const current = prev[0];
      if (!current) return prev;
      if (current.kind === "confirm") current.resolve(false);
      else current.resolve(null);
      return prev.slice(1);
    });
  }, []);

  const handleConfirm = useCallback(() => {
    setQueue((prev) => {
      const current = prev[0];
      if (!current) return prev;
      if (current.kind === "confirm") current.resolve(true);
      else current.resolve(promptValue);
      return prev.slice(1);
    });
  }, [promptValue]);

  const isDanger = dialog?.kind === "confirm" && dialog.opts.tone === "danger";
  const initialFocusRef =
    dialog?.kind === "prompt"
      ? inputRef
      : isDanger
        ? cancelBtnRef
        : confirmBtnRef;

  useEscapeTopmost(Boolean(dialog), handleCancel);
  useBodyScrollLock(Boolean(dialog));
  useFocusTrap(Boolean(dialog), panelRef, { initialFocusRef });

  useEffect(() => {
    if (dialog?.kind === "prompt") {
      const id = window.setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 20);
      return () => window.clearTimeout(id);
    }
  }, [dialog]);

  return (
    <PrismDialogContext.Provider value={{ confirm, prompt }}>
      {children}
      <AnimatePresence>
        {dialog && (
          <motion.div
            key="prism-dialog-backdrop"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="prism-dialog-title"
            aria-describedby="prism-dialog-message"
            data-testid="prism-dialog"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14, ease: TACTICAL_EASE }}
            onClick={(e) => {
              if (e.target === e.currentTarget) handleCancel();
            }}
            className="no-print fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-4"
          >
            <motion.div
              ref={panelRef}
              tabIndex={-1}
              key="prism-dialog-panel"
              initial={{ opacity: 0, y: 18, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.98 }}
              transition={{ duration: 0.2, ease: TACTICAL_EASE }}
              className="prism-ticks w-full max-w-sm rounded-t-[14px] md:rounded-[10px] border-t border-x md:border border-white/15 bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] md:pb-5 shadow-2xl space-y-4 focus:outline-none"
            >
              <div className="md:hidden -mt-2 pb-1 flex justify-center" aria-hidden="true">
                <div className="w-9 h-1 rounded-full bg-white/20" />
              </div>

              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  {isDanger && (
                    <span className="w-8 h-8 rounded-[6px] border border-rose-500/35 bg-rose-500/12 flex items-center justify-center text-rose-300 shrink-0">
                      <AlertTriangle className="w-4 h-4" />
                    </span>
                  )}
                  <div className="min-w-0">
                    <h2 id="prism-dialog-title" className="text-sm font-semibold text-bone">
                      {dialog.opts.title ??
                        (dialog.kind === "prompt"
                          ? "Enter value"
                          : isDanger
                            ? "Confirm action"
                            : "Confirm")}
                    </h2>
                    <p id="prism-dialog-message" className="text-xs text-ink-2 mt-1 leading-relaxed break-words">
                      {dialog.opts.message}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCancel}
                  aria-label="Close dialog"
                  className="min-w-[44px] min-h-[44px] md:min-w-[34px] md:min-h-[34px] inline-flex items-center justify-center rounded-md text-ink-3 hover:text-bone shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {dialog.kind === "prompt" && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleConfirm();
                  }}
                  className="space-y-4"
                >
                  <input
                    ref={inputRef}
                    type="text"
                    aria-label={dialog.opts.title ?? dialog.opts.message}
                    value={promptValue}
                    onChange={(e) => setPromptValue(e.target.value)}
                    placeholder={dialog.opts.placeholder}
                    className="w-full h-11 md:h-9 rounded-[6px] border border-white/12 bg-canvas px-3 text-base md:text-xs text-bone placeholder:text-ink-3 focus:outline-none focus:border-prism/60"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleCancel}
                      className="h-11 md:h-9 rounded-[6px] border border-white/12 bg-raised text-xs font-medium text-ink-2 hover:text-bone"
                    >
                      {dialog.opts.cancelLabel ?? "Cancel"}
                    </button>
                    <button
                      type="submit"
                      className="h-11 md:h-9 rounded-[6px] bg-prism hover:bg-prism-soft text-canvas text-xs font-semibold"
                    >
                      {dialog.opts.confirmLabel ?? "Save"}
                    </button>
                  </div>
                </form>
              )}

              {dialog.kind === "confirm" && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    ref={cancelBtnRef}
                    type="button"
                    onClick={handleCancel}
                    className="h-11 md:h-9 rounded-[6px] border border-white/12 bg-raised text-xs font-medium text-ink-2 hover:text-bone"
                  >
                    {dialog.opts.cancelLabel ?? "Cancel"}
                  </button>
                  <button
                    ref={confirmBtnRef}
                    type="button"
                    onClick={handleConfirm}
                    className={`h-11 md:h-9 rounded-[6px] text-xs font-semibold transition-colors ${
                      isDanger
                        ? "bg-rose-600 hover:bg-rose-500 text-white"
                        : "bg-bone hover:bg-white text-canvas"
                    }`}
                  >
                    {dialog.opts.confirmLabel ?? (isDanger ? "Delete" : "Confirm")}
                  </button>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </PrismDialogContext.Provider>
  );
};

export function usePrismDialog(): PrismDialogContextValue {
  return useContext(PrismDialogContext);
}
