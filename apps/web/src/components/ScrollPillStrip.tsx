import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

export interface ScrollPillStripProps {
  children: React.ReactNode;
  className?: string;
  listClassName?: string;
  /** CSS color matching the strip's surface background for edge fade gradients */
  fadeColor?: string;
  role?: React.AriaRole;
  "aria-label"?: string;
}

/**
 * Horizontal swipeable pill/tab strip with auto-hiding edge fade gradients
 * and tappable left/right chevron hints whenever items overflow horizontally.
 */
export const ScrollPillStrip: React.FC<ScrollPillStripProps> = ({
  children,
  className = "",
  listClassName = "",
  fadeColor = "#08090a",
  role,
  "aria-label": ariaLabel,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(maxScroll - el.scrollLeft > 4);
  }, []);

  useEffect(() => {
    updateScrollState();
    const el = scrollRef.current;
    if (!el) return;
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => updateScrollState())
        : null;
    ro?.observe(el);
    window.addEventListener("resize", updateScrollState);
    // Re-check after fonts/layout settle
    const t = window.setTimeout(updateScrollState, 120);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", updateScrollState);
      window.clearTimeout(t);
    };
  }, [updateScrollState, children]);

  const nudge = (dir: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({
      left: dir * Math.max(140, Math.round(el.clientWidth * 0.55)),
      behavior: reduced ? "auto" : "smooth",
    });
  };

  return (
    <div className={`relative isolate min-w-0 ${className}`}>
      <div
        ref={scrollRef}
        role={role}
        aria-label={ariaLabel}
        onScroll={updateScrollState}
        className={`relative z-0 isolate prism-scroll-pills ${listClassName}`}
      >
        {children}
      </div>

      {canLeft && (
        <div
          style={{
            background: `linear-gradient(to right, ${fadeColor} 64%, transparent)`,
          }}
          className="pointer-events-none absolute inset-y-0 left-0 z-20 w-14 flex items-center justify-start rounded-l-md"
        >
          <button
            type="button"
            onClick={() => nudge(-1)}
            aria-label="Scroll tabs left"
            className="pointer-events-auto min-w-[44px] h-full inline-flex items-center justify-start pl-1 text-prism hover:text-prism-soft transition-colors"
          >
            <span className="w-7 h-7 rounded-full border border-white/20 bg-[#16191d] shadow-[0_2px_10px_rgba(0,0,0,0.85)] inline-flex items-center justify-center">
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          </button>
        </div>
      )}

      {canRight && (
        <div
          style={{
            background: `linear-gradient(to left, ${fadeColor} 64%, transparent)`,
          }}
          className="pointer-events-none absolute inset-y-0 right-0 z-20 w-14 flex items-center justify-end rounded-r-md"
          data-testid="scroll-strip-right-hint"
        >
          <button
            type="button"
            onClick={() => nudge(1)}
            aria-label="Scroll tabs right"
            className="pointer-events-auto min-w-[44px] h-full inline-flex items-center justify-end pr-1 text-prism hover:text-prism-soft transition-colors"
          >
            <span className="w-7 h-7 rounded-full border border-prism/45 bg-[#16191d] shadow-[0_2px_10px_rgba(0,0,0,0.85)] inline-flex items-center justify-center">
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          </button>
        </div>
      )}
    </div>
  );
};
