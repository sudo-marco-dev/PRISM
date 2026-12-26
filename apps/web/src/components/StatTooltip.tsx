import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Info } from "lucide-react";

export const STAT_HELP: Record<string, string> = {
  matches: "Total competitive maps recorded with this player",
  rating: "Overall impact score across kills, damage, survival, trades, and objective play (1.00 = lobby average)",
  kda: "Kills / Deaths / Assists summed across selected matches",
  kd: "Kills divided by deaths (1.00 = even)",
  adr: "Mode-normalized damage pace: damage per round in S&D and Control, damage per minute in Hardpoint (filter by one mode to compare directly)",
  dmgPerMap: "Total damage dealt divided by maps played",
  sndAdr: "Average damage dealt per S&D round",
  hs: "Bullets landed on head as a percentage of all shots hit",
  hill: "Total minutes spent physically inside the active Hardpoint zone across filtered maps",
  ctrl: "Average share of lanes/zones controlled by the player's team",
  trades: "Trade kills: eliminating an enemy who just killed a teammate within the trade window",
  tradedDeaths: "Share of your deaths that a teammate avenged within the trade window",
  untraded: "Isolated deaths with no nearby teammate able to trade (lower is better)",
  throws: "Total lethals, tacticals, and utility pieces thrown",
  pressure: "Share of utility throws that hit, blocked, or forced enemies off an angle/zone",
  wasted: "Utility throws with zero contact or map pressure",
};

export interface StatTooltipProps {
  label: string;
  tip: string;
  className?: string;
  /** When true, renders only a compact info icon button suitable next to another button (avoids nested buttons). */
  iconOnly?: boolean;
}

export const StatTooltip: React.FC<StatTooltipProps> = ({
  label,
  tip,
  className = "",
  iconOnly = false,
}) => {
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; placement: "top" | "bottom" } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const tooltipId = useId();

  const visible = !dismissed && (open || hovered || focused);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = 224;
    const pad = 8;
    const placeTop = rect.top > 92;
    const left = Math.min(
      Math.max(pad, rect.left + rect.width / 2 - width / 2),
      Math.max(pad, window.innerWidth - width - pad),
    );
    setCoords({
      top: placeTop ? rect.top - 8 : rect.bottom + 8,
      left,
      placement: placeTop ? "top" : "bottom",
    });
  }, []);

  useLayoutEffect(() => {
    if (!visible) return;
    updatePosition();
    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);
    return () => {
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [visible, updatePosition]);

  useEffect(() => {
    if (!visible) return;
    const onOutside = (e: PointerEvent) => {
      if (!triggerRef.current?.contains(e.target as Node)) {
        setOpen(false);
        setHovered(false);
        setFocused(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        setHovered(false);
        setDismissed(true);
      }
    };
    document.addEventListener("pointerdown", onOutside);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onOutside);
      window.removeEventListener("keydown", onKey);
    };
  }, [visible]);

  const portalNode =
    visible && coords && typeof document !== "undefined"
      ? createPortal(
          <span
            id={tooltipId}
            role="tooltip"
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              width: 224,
              transform: coords.placement === "top" ? "translateY(-100%)" : "translateY(0)",
            }}
            className="pointer-events-none z-[100] rounded-[6px] border border-white/15 bg-raised px-2.5 py-2 text-[11px] font-sans font-normal normal-case leading-snug text-bone shadow-2xl text-left whitespace-normal"
          >
            <strong className="block text-prism-soft font-medium mb-0.5">{label}</strong>
            {tip}
          </span>,
          document.body,
        )
      : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Explain ${label}`}
        aria-describedby={visible ? tooltipId : undefined}
        aria-expanded={open}
        onMouseEnter={() => {
          setDismissed(false);
          setHovered(true);
        }}
        onMouseLeave={() => {
          setHovered(false);
          setDismissed(false);
        }}
        onFocus={() => {
          setDismissed(false);
          setFocused(true);
        }}
        onBlur={() => {
          setFocused(false);
          setOpen(false);
          setDismissed(false);
        }}
        onClick={(e) => {
          e.stopPropagation();
          setDismissed(false);
          setOpen((v) => !v);
        }}
        className={
          iconOnly
            ? `inline-flex items-center justify-center rounded p-1 text-ink-3 hover:text-prism-soft transition-colors bg-transparent shrink-0 ${className}`
            : `relative inline-flex items-center gap-1 cursor-help border-b border-dotted border-white/25 hover:border-prism/60 transition-colors bg-transparent p-0 text-inherit font-inherit ${className}`
        }
      >
        {iconOnly ? <Info className="w-3 h-3" aria-hidden="true" /> : label}
      </button>
      {portalNode}
    </>
  );
};
