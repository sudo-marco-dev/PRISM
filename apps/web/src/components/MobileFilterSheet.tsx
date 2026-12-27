import React, { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { Filter, X } from "lucide-react";
import { useFocusTrap } from "./MotionPrimitives";

export interface ActiveFilterChip {
  key: string;
  label: string;
  onRemove?: () => void;
}

export interface FloatingFilterButtonProps {
  onClick: () => void;
  activeCount?: number;
  dirty?: boolean;
  label?: string;
  className?: string;
  "aria-label"?: string;
}

/**
 * Mobile-only floating bottom-right trigger pill docked cleanly above the bottom tab bar.
 * Opens the page's MobileFilterSheet drawer so screens lead with data instead of filter walls.
 */
export const FloatingFilterButton: React.FC<FloatingFilterButtonProps> = ({
  onClick,
  activeCount = 0,
  dirty = false,
  label = "Filters",
  className = "",
  "aria-label": ariaLabel,
}) => {
  if (typeof document === "undefined") return null;
  const computedLabel =
    ariaLabel ?? (activeCount > 0 ? `${label} (${activeCount} active)` : label);

  return createPortal(
    <button
      type="button"
      onClick={onClick}
      aria-label={computedLabel}
      data-testid="floating-filter-button"
      style={{
        bottom: "calc(4.85rem + env(safe-area-inset-bottom))",
      }}
      className={`no-print md:hidden fixed right-3 z-30 h-10 px-3.5 rounded-full border bg-[#14171b]/95 backdrop-blur-md shadow-[0_8px_24px_rgba(0,0,0,0.72)] inline-flex items-center gap-2 text-sm font-medium transition-colors active:scale-[0.98] ${
        dirty
          ? "border-amber-400/60 text-amber-200"
          : activeCount > 0
            ? "border-prism/55 text-prism-hi"
            : "border-white/15 text-slate-100 hover:border-prism/45"
      } ${className}`}
    >
      <Filter
        className={`w-3.5 h-3.5 shrink-0 ${
          dirty ? "text-amber-300" : activeCount > 0 ? "text-prism" : "text-prism-soft"
        }`}
        aria-hidden="true"
      />
      <span>{label}</span>
      {activeCount > 0 && (
        <span
          className={`min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-mono font-semibold tabular-nums inline-flex items-center justify-center ${
            dirty ? "bg-amber-400 text-slate-950" : "bg-prism text-prism-ink"
          }`}
        >
          {activeCount}
        </span>
      )}
    </button>,
    document.body,
  );
};

export interface MobileFilterSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  mode?: "apply" | "instant";
  applyLabel?: string;
  resetLabel?: string;
  onApply?: () => void;
  onReset?: () => void;
  canReset?: boolean;
  dirty?: boolean;
}

/**
 * Reusable mobile bottom-sheet drawer for secondary controls and filter forms.
 * Renders via portal into document.body with focus trap, Escape-to-close, and safe-area padding.
 */
export const MobileFilterSheet: React.FC<MobileFilterSheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  children,
  mode = "instant",
  applyLabel = "Apply",
  resetLabel = "Reset",
  onApply,
  onReset,
  canReset = false,
  dirty = false,
}) => {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(open, panelRef, { skipInitialFocus: true });

  useEffect(() => {
    if (!open || typeof document === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="no-print md:hidden fixed inset-0 z-50 flex items-end justify-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        className="relative z-10 w-full max-w-lg rounded-t-2xl border-t border-x border-white/12 bg-[#101214] shadow-[0_-12px_40px_rgba(0,0,0,0.75)] flex flex-col max-h-[82dvh]"
        style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      >
        <div className="pt-2.5 pb-1 flex justify-center shrink-0" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-white/20" />
        </div>

        <div className="px-4 pb-2.5 pt-1 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 id={titleId} className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Filter className="w-3.5 h-3.5 text-prism shrink-0" aria-hidden="true" />
              <span className="truncate">{title}</span>
              {dirty && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/40 text-[10px] font-medium text-amber-200">
                  Edited
                </span>
              )}
            </h2>
            {subtitle && (
              <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="w-9 h-9 shrink-0 rounded-md border border-white/10 bg-[#171a1f] text-slate-300 hover:text-white inline-flex items-center justify-center"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="px-4 py-3.5 overflow-y-auto overscroll-contain space-y-3 text-sm">
          {children}
        </div>

        <div className="px-4 pt-2.5 border-t border-white/[0.08] flex items-center gap-2 shrink-0 bg-[#101214]">
          {onReset && (
            <button
              type="button"
              disabled={!canReset}
              onClick={onReset}
              className="h-[38px] px-3.5 rounded-md border border-white/12 bg-[#08090a] text-sm font-medium text-slate-200 hover:text-white disabled:opacity-40 whitespace-nowrap"
            >
              {resetLabel}
            </button>
          )}
          {mode === "apply" ? (
            <button
              type="button"
              onClick={() => {
                onApply?.();
                onClose();
              }}
              className="flex-1 h-[38px] px-4 rounded-md bg-prism hover:bg-prism-soft text-prism-ink text-sm font-semibold whitespace-nowrap"
            >
              {applyLabel}
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="flex-1 h-[38px] px-4 rounded-md bg-prism hover:bg-prism-soft text-prism-ink text-sm font-semibold whitespace-nowrap"
            >
              Done
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export interface ActiveFilterChipsProps {
  chips: ActiveFilterChip[];
  onClearAll?: () => void;
  className?: string;
}

/**
 * Compact removable active-filter chip strip. Returns null (0px height) when no filters are active.
 */
export const ActiveFilterChips: React.FC<ActiveFilterChipsProps> = ({
  chips,
  onClearAll,
  className = "",
}) => {
  if (chips.length === 0) return null;
  return (
    <div
      className={`md:hidden flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}
      aria-label="Active filters"
    >
      {chips.map((chip) => (
        <span
          key={chip.key}
          className="shrink-0 inline-flex items-center gap-1 h-7 pl-2.5 pr-1.5 rounded-full border border-prism/35 bg-prism/10 text-xs font-medium text-prism-hi whitespace-nowrap"
        >
          <span>{chip.label}</span>
          {chip.onRemove && (
            <button
              type="button"
              onClick={chip.onRemove}
              aria-label={`Remove filter ${chip.label}`}
              className="w-5 h-5 rounded-full inline-flex items-center justify-center text-prism-soft hover:bg-white/10 hover:text-white"
            >
              <X className="w-3 h-3" aria-hidden="true" />
            </button>
          )}
        </span>
      ))}
      {onClearAll && (
        <button
          type="button"
          onClick={onClearAll}
          className="shrink-0 h-7 px-2.5 rounded-full border border-white/12 bg-[#14171b] text-xs font-medium text-slate-300 hover:text-white whitespace-nowrap"
        >
          Clear
        </button>
      )}
    </div>
  );
};
