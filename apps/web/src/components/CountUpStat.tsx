import React, { useEffect, useState } from "react";
import { animate, useReducedMotion } from "motion/react";

interface CountUpStatProps {
  label: string;
  mobileLabel?: string;
  value: number | null;
  loading: boolean;
  helper?: string;
  decimals?: number;
  allowNegative?: boolean;
}

/**
 * Reactive rolling counter with tabular monospace digits.
 * Shows a loading skeleton while fetching, respects decimals & negative values,
 * aligns screen-reader aria-label with displayed text, and falls back to "—"
 * when null or non-finite.
 */
export const CountUpStat: React.FC<CountUpStatProps> = ({
  label,
  mobileLabel,
  value,
  loading,
  helper,
  decimals = 0,
  allowNegative = false,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const isValid = value !== null && Number.isFinite(value);
  const safeDecimals = Math.max(0, Math.min(4, Math.floor(decimals)));
  const target = isValid
    ? allowNegative
      ? Number(value.toFixed(safeDecimals))
      : Math.max(0, Number(value.toFixed(safeDecimals)))
    : 0;
  const [displayValue, setDisplayValue] = useState(0);

  useEffect(() => {
    if (!isValid) {
      setDisplayValue(0);
      return;
    }
    if (prefersReducedMotion || target === 0) {
      setDisplayValue(target);
      return;
    }

    const controls = animate(0, target, {
      duration: 0.9,
      ease: [0.16, 1, 0.3, 1],
      onUpdate(latest) {
        const rounded = Number(latest.toFixed(safeDecimals));
        setDisplayValue(rounded);
      },
    });

    return () => {
      controls.stop();
    };
  }, [isValid, target, safeDecimals, prefersReducedMotion]);

  const formatNum = (n: number) =>
    n.toLocaleString(undefined, {
      minimumFractionDigits: safeDecimals,
      maximumFractionDigits: safeDecimals,
    });

  return (
    <div className="rounded-lg border border-white/[0.09] bg-surface/90 px-3 py-2.5 sm:px-5 sm:py-4 flex flex-col gap-0.5 sm:gap-1 min-w-0">
      <div className="font-mono text-[10.5px] sm:text-[11px] leading-tight tracking-[0.01em] text-ink-3 whitespace-nowrap">
        {mobileLabel ? (
          <>
            <span className="sm:hidden">{mobileLabel}</span>
            <span className="hidden sm:inline">{label}</span>
          </>
        ) : (
          label
        )}
      </div>
      {loading ? (
        <div
          aria-label={`Loading ${label}`}
          className="h-7 sm:h-9 w-16 sm:w-20 rounded bg-white/[0.06] animate-pulse mt-0.5"
        />
      ) : !isValid ? (
        <div
          aria-label={`${label}: unavailable`}
          className="font-mono tabular-nums text-xl sm:text-3xl font-semibold text-ink-3 leading-tight"
        >
          —
        </div>
      ) : (
        <div
          aria-label={`${label}: ${formatNum(target)}`}
          className="font-mono tabular-nums text-xl sm:text-3xl font-semibold text-bone leading-tight tracking-tight"
        >
          {formatNum(displayValue)}
        </div>
      )}
      {helper && (
        <div className="hidden sm:block text-[11px] text-ink-3 truncate">{helper}</div>
      )}
    </div>
  );
};
