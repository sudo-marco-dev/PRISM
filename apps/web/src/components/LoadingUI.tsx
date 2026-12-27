import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AlertTriangle, Loader2, RefreshCw, X } from "lucide-react";
import { useBodyScrollLock, useEscapeTopmost, useFocusTrap } from "./MotionPrimitives";

interface GlobalLoadingContextValue {
  activeCount: number;
  setBusy: (key: string, busy: boolean) => void;
}

const GlobalLoadingContext = createContext<GlobalLoadingContextValue>({
  activeCount: 0,
  setBusy: () => {},
});

export const GlobalLoadingProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [busyKeys, setBusyKeys] = useState<Set<string>>(() => new Set());

  const setBusy = useCallback((key: string, busy: boolean) => {
    setBusyKeys((prev) => {
      const has = prev.has(key);
      if (has === busy) return prev;
      const next = new Set(prev);
      if (busy) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({ activeCount: busyKeys.size, setBusy }),
    [busyKeys.size, setBusy],
  );

  return (
    <GlobalLoadingContext.Provider value={value}>
      {children}
    </GlobalLoadingContext.Provider>
  );
};

export function useGlobalLoadingIndicator(key: string, busy: boolean): void {
  const { setBusy } = useContext(GlobalLoadingContext);
  useEffect(() => {
    setBusy(key, busy);
    return () => setBusy(key, false);
  }, [key, busy, setBusy]);
}

export function useGlobalLoadingActive(): boolean {
  return useContext(GlobalLoadingContext).activeCount > 0;
}

export function isAbortError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof DOMException && err.name === "AbortError") return true;
  if (typeof err === "object" && "name" in err && (err as { name: unknown }).name === "AbortError") {
    return true;
  }
  return false;
}

export const TopProgressBar: React.FC<{ active: boolean }> = ({ active }) => {
  if (!active) return null;
  return (
    <div
      role="progressbar"
      aria-label="Loading content"
      aria-busy="true"
      className="no-print fixed top-0 left-0 right-0 z-50 h-0.5 bg-prism/20 overflow-hidden pointer-events-none"
    >
      <div className="h-full w-1/3 bg-gradient-to-r from-prism/0 via-prism to-prism-soft loading-bar-slide" />
    </div>
  );
};

export const SkeletonBlock: React.FC<{ className?: string }> = ({ className = "" }) => (
  <div
    aria-hidden="true"
    className={`rounded bg-white/[0.06] animate-pulse ${className}`}
  />
);

export const TableSkeletonRows: React.FC<{ rows?: number; cols?: number }> = ({
  rows = 6,
  cols = 6,
}) => (
  <>
    {Array.from({ length: rows }).map((_, rIdx) => (
      <tr key={rIdx} aria-hidden="true" className="border-b border-white/5">
        {Array.from({ length: cols }).map((__, cIdx) => (
          <td key={cIdx} className="px-4 py-3">
            <SkeletonBlock
              className={
                cIdx === 0
                  ? "h-4 w-40"
                  : cIdx === cols - 1
                    ? "h-4 w-20 ml-auto"
                    : "h-4 w-20"
              }
            />
          </td>
        ))}
      </tr>
    ))}
  </>
);

export const UpdatingBadge: React.FC<{ label?: string }> = ({ label = "Updating..." }) => (
  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-prism/30 bg-prism/10 text-[11px] font-medium text-prism-soft">
    <Loader2 className="w-3 h-3 animate-spin" />
    {label}
  </span>
);

export const InlineErrorBanner: React.FC<{
  message: string;
  onRetry?: () => void;
  onDismiss?: () => void;
}> = ({ message, onRetry, onDismiss }) => (
  <div
    role="alert"
    className="rounded-md border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-3"
  >
    <div className="flex items-start gap-2 min-w-0 flex-1">
      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
      <span className="break-words leading-snug">{message}</span>
    </div>
    <div className="flex items-center gap-2 shrink-0">
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1 min-h-[36px] sm:min-h-[28px] px-2.5 py-1 rounded border border-rose-400/40 bg-rose-500/20 text-rose-100 hover:bg-rose-500/30 font-medium"
        >
          <RefreshCw className="w-3 h-3" />
          Retry
        </button>
      )}
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="min-h-[36px] sm:min-h-[28px] px-2 text-ink-2 hover:text-bone"
        >
          Dismiss
        </button>
      )}
    </div>
  </div>
);

export interface OperationProgressModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  progress?: { done: number; total: number } | null;
  cancellable?: boolean;
  onCancel?: () => void;
}

export const OperationProgressModal: React.FC<OperationProgressModalProps> = ({
  open,
  title,
  subtitle,
  progress,
  cancellable = true,
  onCancel,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const canDismiss = open && cancellable && Boolean(onCancel);
  useEscapeTopmost(canDismiss, onCancel);
  useBodyScrollLock(open);
  useFocusTrap(open, panelRef);

  if (!open) return null;

  const hasDeterminate = Boolean(progress && progress.total > 0);
  const pct =
    hasDeterminate && progress
      ? Math.min(100, Math.max(0, Math.round((progress.done / progress.total) * 100)))
      : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="operation-progress-title"
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="prism-ticks w-full max-w-md rounded-[10px] border border-white/15 bg-surface p-5 shadow-2xl space-y-4 focus:outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg border border-prism/30 bg-prism/15 flex items-center justify-center shrink-0">
              <Loader2 className="w-4 h-4 text-prism animate-spin" />
            </div>
            <div className="min-w-0">
              <h2
                id="operation-progress-title"
                className="text-sm font-semibold text-bone truncate"
              >
                {title}
              </h2>
              {subtitle && (
                <p className="text-xs text-ink-2 mt-0.5 break-words">{subtitle}</p>
              )}
            </div>
          </div>
          {cancellable && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="Cancel operation"
              className="min-w-[44px] min-h-[44px] md:min-w-[32px] md:min-h-[32px] inline-flex items-center justify-center rounded-md text-ink-3 hover:text-bone shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="h-2 w-full rounded-full bg-canvas border border-white/10 overflow-hidden">
            {pct !== null ? (
              <div
                className="h-full bg-prism transition-[width] duration-200"
                style={{ width: `${pct}%` }}
              />
            ) : (
              <div className="h-full w-2/5 bg-prism rounded-full loading-bar-slide" />
            )}
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-ink-2">
            <span>
              {hasDeterminate && progress
                ? `${progress.done} of ${progress.total} processed`
                : "Processing request..."}
            </span>
            {pct !== null && <span className="text-prism-soft">{pct}%</span>}
          </div>
        </div>

        {cancellable && onCancel && (
          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[44px] md:min-h-[32px] px-3.5 py-1.5 rounded-md border border-white/10 bg-canvas text-xs font-medium text-ink-2 hover:text-bone hover:border-rose-500/50"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
