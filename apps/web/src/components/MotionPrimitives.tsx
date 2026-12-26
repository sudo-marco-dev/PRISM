import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { AnimatePresence, motion, useScroll, useSpring } from "motion/react";
import { X } from "lucide-react";

/** Obsidian Zero (O3 Classic) Tactical Snap easing — crisp, zero overshoot */
export const TACTICAL_EASE = [0.2, 0, 0, 1] as const;

export const SNAP_TRANSITION = {
  fast: { duration: 0.14, ease: TACTICAL_EASE },
  base: { duration: 0.22, ease: TACTICAL_EASE },
  slow: { duration: 0.28, ease: TACTICAL_EASE },
};

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

// Shared LIFO stack so Escape closes only the top-most open overlay
const escapeStack: Array<{ id: symbol; onEscape: () => void }> = [];
let escapeListenerAttached = false;

function handleGlobalEscape(e: KeyboardEvent) {
  if (e.key !== "Escape") return;
  const top = escapeStack[escapeStack.length - 1];
  if (!top) return;
  e.preventDefault();
  e.stopPropagation();
  top.onEscape();
}

export function useEscapeTopmost(active: boolean, onEscape?: () => void): void {
  const cbRef = useRef(onEscape);
  cbRef.current = onEscape;

  useEffect(() => {
    if (!active || !cbRef.current || typeof window === "undefined") return;
    const id = Symbol("prism-overlay");
    escapeStack.push({ id, onEscape: () => cbRef.current?.() });
    if (!escapeListenerAttached) {
      window.addEventListener("keydown", handleGlobalEscape, true);
      escapeListenerAttached = true;
    }
    return () => {
      const idx = escapeStack.findIndex((entry) => entry.id === id);
      if (idx >= 0) escapeStack.splice(idx, 1);
      if (escapeStack.length === 0 && escapeListenerAttached) {
        window.removeEventListener("keydown", handleGlobalEscape, true);
        escapeListenerAttached = false;
      }
    };
  }, [active]);
}

let scrollLockCount = 0;
let previousBodyOverflow = "";

export function useBodyScrollLock(active: boolean): void {
  useEffect(() => {
    if (!active || typeof document === "undefined") return;
    if (scrollLockCount === 0) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    scrollLockCount += 1;
    return () => {
      scrollLockCount = Math.max(0, scrollLockCount - 1);
      if (scrollLockCount === 0) {
        document.body.style.overflow = previousBodyOverflow;
      }
    };
  }, [active]);
}

export function useFocusTrap(
  active: boolean,
  containerRef: React.RefObject<HTMLElement | null>,
  opts?: { initialFocusRef?: React.RefObject<HTMLElement | null>; skipInitialFocus?: boolean },
): void {
  const initialFocusRef = opts?.initialFocusRef;
  const skipInitialFocus = opts?.skipInitialFocus ?? false;

  useEffect(() => {
    if (!active || typeof document === "undefined") return;
    const prevFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const container = containerRef.current;

    const focusTimer = window.setTimeout(() => {
      if (skipInitialFocus) return;
      const root = containerRef.current;
      if (!root) return;
      if (initialFocusRef?.current && root.contains(initialFocusRef.current)) {
        initialFocusRef.current.focus();
        return;
      }
      if (root.contains(document.activeElement)) return;
      const first = root.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      if (first) first.focus();
      else root.focus({ preventScroll: true });
    }, 0);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const root = containerRef.current;
      if (!root) return;
      const focusables = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const current = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (!current || !root.contains(current) || current === first) {
          e.preventDefault();
          last.focus();
        }
      } else if (!current || !root.contains(current) || current === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown, true);
      if (prevFocused && prevFocused.isConnected && (!container || !container.contains(prevFocused))) {
        prevFocused.focus({ preventScroll: true });
      }
    };
  }, [active, containerRef, initialFocusRef, skipInitialFocus]);
}

/** 2px fixed top acid-lime scroll-progress hairline driven by real scroll position */
export const PrismScrollRail: React.FC = () => {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 420,
    damping: 44,
    restDelta: 0.001,
  });

  return (
    <motion.div
      aria-hidden="true"
      className="no-print fixed top-[env(safe-area-inset-top)] left-0 right-0 h-[2px] z-[60] origin-left bg-prism pointer-events-none"
      style={{ scaleX }}
    />
  );
};

/** Crisp page transition wrapper for route switches */
export const PageTransition: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className }) => (
  <motion.div
    initial={{ opacity: 0, y: 8 }}
    animate={{ opacity: 1, y: 0 }}
    exit={{ opacity: 0, y: -4 }}
    transition={SNAP_TRANSITION.base}
    className={className}
  >
    {children}
  </motion.div>
);

/** Scroll-triggered detent reveal (never hides below-fold copy at opacity: 0) */
export const RevealBlock: React.FC<{
  children: React.ReactNode;
  delay?: number;
  className?: string;
}> = ({ children, delay = 0, className }) => (
  <motion.div
    initial={{ opacity: 0.94, y: 8 }}
    whileInView={{ opacity: 1, y: 0 }}
    viewport={{ once: true, amount: "some" }}
    transition={{ duration: 0.24, delay, ease: TACTICAL_EASE }}
    className={className}
  >
    {children}
  </motion.div>
);

/** Animated modal backdrop + Obsidian detent panel with focus trap, Escape close & scroll lock */
export const ModalDetent: React.FC<{
  open: boolean;
  onBackdropClick?: () => void;
  onClose?: () => void;
  ariaLabelledBy?: string;
  children: React.ReactNode;
  maxWidthClass?: string;
  paddingClass?: string;
}> = ({
  open,
  onBackdropClick,
  onClose,
  ariaLabelledBy,
  children,
  maxWidthClass = "max-w-sm",
  paddingClass = "p-5 md:p-6",
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const dismiss = onClose ?? onBackdropClick;
  useEscapeTopmost(open && Boolean(dismiss), dismiss);
  useBodyScrollLock(open);
  useFocusTrap(open, panelRef);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="prism-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby={ariaLabelledBy}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={SNAP_TRANSITION.fast}
          className="no-print fixed inset-0 z-50 bg-black/72 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && dismiss) dismiss();
          }}
        >
          <motion.div
            ref={panelRef}
            tabIndex={-1}
            key="prism-modal-card"
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={SNAP_TRANSITION.base}
            className={`prism-ticks w-full ${maxWidthClass} max-h-[90dvh] overflow-y-auto overscroll-contain rounded-t-[14px] md:rounded-[10px] border-t border-x md:border border-white/15 bg-surface ${paddingClass} pb-[max(1.25rem,env(safe-area-inset-bottom))] md:pb-6 shadow-2xl focus:outline-none`}
          >
            <div className="md:hidden pb-3 -mt-2 flex justify-center" aria-hidden="true">
              <div className="w-9 h-1 rounded-full bg-white/20" />
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

/** Slide-up Obsidian Zero mobile bottom sheet with swipe-down dismiss, focus trap & Escape stack */
export const MobileSheet: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxHeightClass?: string;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
  testId?: string;
  hideAbove?: "md" | "lg" | "never";
}> = ({
  open,
  onClose,
  title,
  subtitle,
  maxHeightClass = "max-h-[82dvh]",
  headerRight,
  children,
  testId,
  hideAbove = "lg",
}) => {
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartRef = useRef<{ y: number; t: number } | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      setDragOffsetY(0);
      dragStartRef.current = null;
    }
  }, [open]);

  useEscapeTopmost(open, onClose);
  useBodyScrollLock(open);
  useFocusTrap(open, panelRef);

  const hideClass =
    hideAbove === "never" ? "" : hideAbove === "md" ? "md:hidden" : "lg:hidden";

  const onDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement)?.closest?.("button, a, input, select, textarea")) return;
    dragStartRef.current = { y: e.clientY, t: Date.now() };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const onDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const dy = Math.max(0, e.clientY - dragStartRef.current.y);
    setDragOffsetY(dy);
  };

  const onDragEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const dy = Math.max(0, e.clientY - dragStartRef.current.y);
    const dt = Math.max(1, Date.now() - dragStartRef.current.t);
    const velocity = dy / dt;
    dragStartRef.current = null;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    }
    if (dy > 80 || (dy > 32 && velocity > 0.45)) {
      setDragOffsetY(0);
      onClose();
    } else {
      setDragOffsetY(0);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="prism-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          data-testid={testId}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={SNAP_TRANSITION.fast}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className={`no-print fixed inset-0 z-[65] bg-black/70 backdrop-blur-[2px] flex items-end ${
            hideAbove === "never" ? "md:items-center md:p-4" : ""
          } justify-center ${hideClass}`}
        >
          <motion.div
            ref={panelRef}
            tabIndex={-1}
            key="prism-sheet-panel"
            initial={{ y: "100%" }}
            animate={{ y: dragOffsetY }}
            exit={{ y: "100%" }}
            transition={
              dragStartRef.current
                ? { duration: 0 }
                : { duration: 0.24, ease: TACTICAL_EASE }
            }
            onClick={(e) => e.stopPropagation()}
            className={`w-full ${
              hideAbove === "never" ? "md:max-w-md md:rounded-[12px] md:border" : ""
            } ${maxHeightClass} flex flex-col rounded-t-[14px] border-t border-x border-white/15 bg-surface shadow-2xl overflow-hidden prism-safe-bottom focus:outline-none`}
          >
            <div
              className="shrink-0 touch-none cursor-grab active:cursor-grabbing"
              onPointerDown={onDragStart}
              onPointerMove={onDragMove}
              onPointerUp={onDragEnd}
              onPointerCancel={onDragEnd}
            >
              <div
                className={`pt-2.5 pb-1 flex justify-center ${
                  hideAbove === "never" ? "md:hidden" : ""
                }`}
                aria-hidden="true"
              >
                <div className="w-9 h-1 rounded-full bg-white/20" />
              </div>
              <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-white/[0.08]">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-bone truncate leading-tight">{title}</h2>
                  {subtitle && (
                    <p className="text-[11px] font-mono text-ink-3 truncate mt-0.5">{subtitle}</p>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {headerRight}
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label={`Close ${title}`}
                    className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-[6px] border border-white/[0.08] bg-raised text-ink-2 hover:text-bone"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3">
              {children}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

/** Subtle optical reticle SVG backdrop for Auth / Onboarding gates */
export const TacticalReticleBg: React.FC = () => (
  <svg
    aria-hidden="true"
    viewBox="0 0 1280 760"
    preserveAspectRatio="xMidYMid slice"
    className="pointer-events-none fixed inset-0 w-full h-full opacity-90"
  >
    <circle
      cx="920"
      cy="360"
      r="210"
      fill="none"
      stroke="rgba(212,255,59,0.14)"
      strokeWidth="1"
      strokeDasharray="4 8"
    />
    <circle
      cx="920"
      cy="360"
      r="315"
      fill="none"
      stroke="rgba(244,245,247,0.05)"
      strokeWidth="1"
    />
    <line x1="0" y1="360" x2="1280" y2="360" stroke="rgba(244,245,247,0.045)" strokeWidth="1" />
    <line x1="920" y1="0" x2="920" y2="760" stroke="rgba(212,255,59,0.09)" strokeWidth="1" />
    <circle cx="920" cy="360" r="3" fill="rgba(212,255,59,0.55)" />
  </svg>
);

export interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastItem {
  id: number;
  message: string;
  action?: ToastAction;
  sticky?: boolean;
}

interface ToastContextValue {
  pushToast: (message: string, opts?: { action?: ToastAction; sticky?: boolean }) => void;
}

const ToastContext = createContext<ToastContextValue>({ pushToast: () => {} });

export const PrismToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<number, number>>(new Map());

  const dismissToast = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const pushToast = useCallback(
    (message: string, opts?: { action?: ToastAction; sticky?: boolean }) => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((prev) => [...prev.slice(-2), { id, message, action: opts?.action, sticky: opts?.sticky }]);
      if (!opts?.sticky) {
        const timer = window.setTimeout(() => {
          timersRef.current.delete(id);
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, 3200);
        timersRef.current.set(id, timer);
      }
    },
    [],
  );

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        aria-live="polite"
        className="no-print fixed z-[85] bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-5 inset-x-3 md:inset-x-auto md:right-5 flex flex-col gap-2 pointer-events-none max-w-full md:max-w-sm"
      >
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              role="status"
              aria-atomic="true"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              transition={SNAP_TRANSITION.base}
              className="pointer-events-auto flex items-center justify-between gap-2.5 px-3.5 py-2.5 min-w-[230px] rounded-[6px] border border-white/15 border-l-2 border-l-prism bg-raised text-xs text-bone shadow-2xl"
            >
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <span className="w-1.5 h-1.5 rounded-full bg-prism shrink-0 mt-1.5" />
                <span className="break-words leading-snug">{t.message}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {t.action && (
                  <button
                    type="button"
                    onClick={() => {
                      t.action?.onClick();
                      dismissToast(t.id);
                    }}
                    className="shrink-0 min-h-[36px] px-2.5 rounded-[5px] bg-prism text-canvas font-semibold text-xs"
                  >
                    {t.action.label}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => dismissToast(t.id)}
                  aria-label="Dismiss notification"
                  className="shrink-0 min-w-[32px] min-h-[32px] inline-flex items-center justify-center rounded-[5px] text-ink-3 hover:text-bone hover:bg-white/[0.06]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
};

export function usePrismToast(): (
  message: string,
  opts?: { action?: ToastAction; sticky?: boolean },
) => void {
  return useContext(ToastContext).pushToast;
}
