import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { Calendar, ChevronLeft, ChevronRight, X } from "lucide-react";
import {
  TACTICAL_EASE,
  useBodyScrollLock,
  useEscapeTopmost,
  useFocusTrap,
} from "./MotionPrimitives";

export interface PrismDateChangeEvent {
  target: {
    value: string;
    name?: string;
  };
}

export interface PrismDatePickerProps {
  id?: string;
  name?: string;
  value?: string;
  onChange?: (e: PrismDateChangeEvent) => void;
  disabled?: boolean;
  required?: boolean;
  min?: string;
  max?: string;
  placeholder?: string;
  sheetTitle?: string;
  allowClear?: boolean;
  className?: string;
  "aria-label"?: string;
  "data-testid"?: string;
}

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function toIsoDate(year: number, monthIdx: number, day: number): string {
  return `${year}-${pad2(monthIdx + 1)}-${pad2(day)}`;
}

function parseIsoDate(raw?: string): { year: number; month: number; day: number } | null {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const [y, m, d] = raw.split("-").map(Number);
  if (!y || !m || !d) return null;
  const check = new Date(y, m - 1, d);
  if (
    check.getFullYear() !== y ||
    check.getMonth() !== m - 1 ||
    check.getDate() !== d
  ) {
    return null;
  }
  return { year: y, month: m - 1, day: d };
}

function formatReadable(raw?: string): string {
  const parsed = parseIsoDate(raw);
  if (!parsed) return "";
  return `${MONTHS[parsed.month].slice(0, 3)} ${parsed.day}, ${parsed.year}`;
}

export const PrismDatePicker: React.FC<PrismDatePickerProps> = ({
  id,
  name,
  value = "",
  onChange,
  disabled = false,
  required = false,
  min,
  max,
  placeholder = "Select date",
  sheetTitle,
  allowClear = true,
  className = "",
  "aria-label": ariaLabel,
  "data-testid": dataTestId,
}) => {
  const parsedVal = parseIsoDate(value);
  const today = useMemo(() => {
    const d = new Date();
    return {
      year: d.getFullYear(),
      month: d.getMonth(),
      day: d.getDate(),
      iso: toIsoDate(d.getFullYear(), d.getMonth(), d.getDate()),
    };
  }, []);

  const [open, setOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [viewYear, setViewYear] = useState(parsedVal?.year ?? today.year);
  const [viewMonth, setViewMonth] = useState(parsedVal?.month ?? today.month);
  const [focusedDay, setFocusedDay] = useState<number>(parsedVal?.day ?? today.day);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number; maxHeight: number }>({
    top: 0,
    left: 0,
    maxHeight: 360,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const dayBtnRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  const closePicker = useCallback((returnFocus = false) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // Use bottom sheet on narrow OR short landscape phone viewports to prevent vertical clipping
    const mobile = vw < 768 || vh < 520;
    setIsMobile(mobile);
    if (mobile) return;
    const rect = trigger.getBoundingClientRect();
    const width = 280;
    const estHeight = 350;
    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp = spaceBelow < estHeight && spaceAbove > spaceBelow;
    const maxHeight = Math.max(220, Math.min(400, openUp ? spaceAbove : spaceBelow));
    const left = Math.max(12, Math.min(rect.left, vw - width - 12));
    setPos(
      openUp
        ? { bottom: vh - rect.top + 6, left, maxHeight }
        : { top: rect.bottom + 6, left, maxHeight },
    );
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEscapeTopmost(open, () => closePicker(true));
  useBodyScrollLock(open && isMobile);
  useFocusTrap(open, panelRef);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!triggerRef.current?.contains(target) && !panelRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const onScroll = (e: Event) => {
      if (panelRef.current?.contains(e.target as Node)) return;
      if (!isMobile) updatePosition();
    };
    const onResize = () => updatePosition();
    document.addEventListener("pointerdown", onOutside, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("pointerdown", onOutside, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open, isMobile, updatePosition]);

  const handleOpen = () => {
    if (disabled) return;
    const p = parseIsoDate(value);
    setViewYear(p?.year ?? today.year);
    setViewMonth(p?.month ?? today.month);
    setFocusedDay(p?.day ?? today.day);
    updatePosition();
    setOpen((prev) => !prev);
  };

  const isDisabledIso = (iso: string) => {
    if (min && parseIsoDate(min) && iso < min) return true;
    if (max && parseIsoDate(max) && iso > max) return true;
    return false;
  };

  const commitDate = (iso: string) => {
    if (iso && isDisabledIso(iso)) return;
    onChange?.({ target: { value: iso, name } });
    closePicker(true);
  };

  const stepMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
    const maxDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    setFocusedDay((prev) => Math.min(prev, maxDay));
  };

  const moveFocusByDays = (deltaDays: number) => {
    const next = new Date(viewYear, viewMonth, focusedDay + deltaDays);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
    setFocusedDay(next.getDate());
    window.setTimeout(() => {
      dayBtnRefs.current.get(next.getDate())?.focus();
    }, 0);
  };

  const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const cells: Array<number | null> = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  const weeks: Array<Array<number | null>> = [];
  for (let i = 0; i < cells.length; i += 7) {
    const slice = cells.slice(i, i + 7);
    while (slice.length < 7) slice.push(null);
    weeks.push(slice);
  }

  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      moveFocusByDays(-1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      moveFocusByDays(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      moveFocusByDays(-7);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      moveFocusByDays(7);
    } else if (e.key === "Home") {
      e.preventDefault();
      setFocusedDay(1);
      dayBtnRefs.current.get(1)?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      setFocusedDay(daysInMonth);
      dayBtnRefs.current.get(daysInMonth)?.focus();
    } else if (e.key === "PageUp") {
      e.preventDefault();
      stepMonth(-1);
    } else if (e.key === "PageDown") {
      e.preventDefault();
      stepMonth(1);
    }
  };

  const titleLabel = sheetTitle ?? ariaLabel ?? "Select date";
  const displayValue = parsedVal ? formatReadable(value) : "";

  const calendarBody = (
    <div className="p-3 space-y-3 select-none">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => stepMonth(-1)}
          aria-label="Previous month"
          className="w-11 h-11 md:w-8 md:h-8 inline-flex items-center justify-center rounded-[6px] border border-white/10 bg-canvas text-ink-2 hover:text-bone"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div className="text-sm md:text-xs font-semibold text-bone">
          {MONTHS[viewMonth]} {viewYear}
        </div>
        <button
          type="button"
          onClick={() => stepMonth(1)}
          aria-label="Next month"
          className="w-11 h-11 md:w-8 md:h-8 inline-flex items-center justify-center rounded-[6px] border border-white/10 bg-canvas text-ink-2 hover:text-bone"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <div role="grid" aria-label={`${MONTHS[viewMonth]} ${viewYear}`} onKeyDown={handleGridKeyDown} className="space-y-1">
        <div role="row" className="grid grid-cols-7 gap-1 text-center text-[11px] font-mono text-ink-3">
          {WEEKDAYS.map((wd) => (
            <div key={wd} role="columnheader" className="py-1">
              {wd}
            </div>
          ))}
        </div>

        {weeks.map((week, wIdx) => (
          <div key={`wk-${wIdx}`} role="row" className="grid grid-cols-7 gap-1">
            {week.map((day, dIdx) => {
              if (day === null) return <div key={`empty-${wIdx}-${dIdx}`} role="gridcell" />;
              const iso = toIsoDate(viewYear, viewMonth, day);
              const isSelected = iso === value;
              const isToday = iso === today.iso;
              const isDisabled = isDisabledIso(iso);
              return (
                <div key={iso} role="gridcell" aria-selected={isSelected}>
                  <button
                    ref={(el) => {
                      if (el) dayBtnRefs.current.set(day, el);
                      else dayBtnRefs.current.delete(day);
                    }}
                    type="button"
                    tabIndex={day === Math.min(focusedDay, daysInMonth) ? 0 : -1}
                    disabled={isDisabled}
                    aria-label={formatReadable(iso)}
                    aria-pressed={isSelected}
                    onFocus={() => setFocusedDay(day)}
                    onClick={() => commitDate(iso)}
                    className={`w-full h-11 md:h-8 rounded-[6px] font-mono tabular-nums text-xs transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
                      isSelected
                        ? "bg-prism text-canvas font-semibold"
                        : isToday
                          ? "border border-prism/50 bg-prism/10 text-prism-hi font-medium"
                          : "text-ink-2 hover:bg-white/[0.06] hover:text-bone"
                    }`}
                  >
                    {day}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.08]">
        {allowClear ? (
          <button
            type="button"
            onClick={() => commitDate("")}
            className="h-11 md:h-7 px-3 rounded-[6px] border border-white/10 bg-canvas text-xs text-ink-2 hover:text-bone"
          >
            Clear
          </button>
        ) : (
          <span />
        )}
        <button
          type="button"
          disabled={isDisabledIso(today.iso)}
          onClick={() => commitDate(today.iso)}
          className="h-11 md:h-7 px-3 rounded-[6px] border border-prism/35 bg-prism/10 text-xs font-medium text-prism-hi hover:bg-prism/20 disabled:opacity-40"
        >
          Today
        </button>
      </div>
    </div>
  );

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        data-prism-field="true"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-required={required || undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid={dataTestId}
        onClick={handleOpen}
        className={`inline-flex items-center justify-between gap-1.5 text-left cursor-pointer disabled:opacity-50 focus:outline-none focus-visible:border-prism/70 focus-visible:ring-1 focus-visible:ring-prism/35 ${
          open ? "!border-prism/60" : ""
        } ${className}`}
      >
        <span className={`truncate min-w-0 font-mono tabular-nums ${displayValue ? "text-bone" : "text-ink-3"}`}>
          {displayValue || placeholder}
        </span>
        <Calendar className="w-3.5 h-3.5 shrink-0 text-ink-3" />
      </button>

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open &&
              (isMobile ? (
                <motion.div
                  key="prism-date-sheet-backdrop"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14, ease: TACTICAL_EASE }}
                  onClick={() => closePicker(true)}
                  className="no-print fixed inset-0 z-[90] bg-black/72 backdrop-blur-[2px] flex items-end justify-center"
                >
                  <motion.div
                    ref={panelRef}
                    tabIndex={-1}
                    key="prism-date-sheet"
                    role="dialog"
                    aria-modal="true"
                    aria-label={titleLabel}
                    initial={{ y: "100%" }}
                    animate={{ y: 0 }}
                    exit={{ y: "100%" }}
                    transition={{ duration: 0.22, ease: TACTICAL_EASE }}
                    onClick={(e) => e.stopPropagation()}
                    className="w-full max-h-[88dvh] overflow-y-auto overscroll-contain rounded-t-[14px] border-t border-x border-white/15 bg-surface shadow-2xl prism-safe-bottom focus:outline-none"
                  >
                    <div className="pt-2.5 pb-1 flex justify-center" aria-hidden="true">
                      <div className="w-9 h-1 rounded-full bg-white/20" />
                    </div>
                    <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-white/[0.08]">
                      <span className="text-sm font-semibold text-bone truncate">{titleLabel}</span>
                      <button
                        type="button"
                        onClick={() => closePicker(true)}
                        aria-label={`Close ${titleLabel}`}
                        className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-[6px] border border-white/[0.08] bg-raised text-ink-2 hover:text-bone"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    {calendarBody}
                  </motion.div>
                </motion.div>
              ) : (
                <motion.div
                  ref={panelRef}
                  tabIndex={-1}
                  key="prism-date-popover"
                  role="dialog"
                  aria-label={titleLabel}
                  initial={{ opacity: 0, y: -4, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -3, scale: 0.98 }}
                  transition={{ duration: 0.14, ease: TACTICAL_EASE }}
                  style={{
                    position: "fixed",
                    top: pos.top,
                    bottom: pos.bottom,
                    left: pos.left,
                    width: 280,
                    maxHeight: pos.maxHeight,
                  }}
                  className="no-print z-[90] overflow-y-auto overscroll-contain rounded-[8px] border border-white/15 bg-surface/98 backdrop-blur-md shadow-2xl focus:outline-none"
                >
                  {calendarBody}
                </motion.div>
              ))}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
};
