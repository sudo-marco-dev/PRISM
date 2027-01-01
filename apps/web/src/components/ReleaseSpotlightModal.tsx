import React, { useMemo } from "react";
import { ArrowRight, Compass, Sparkles, X } from "lucide-react";
import { ModalDetent } from "./MotionPrimitives";
import { ReleaseFeatureDiagram } from "./ReleaseFeatureDiagram";
import { LATEST_RELEASE, markReleaseSeen } from "../data/releases";

export interface ReleaseSpotlightModalProps {
  open: boolean;
  onDismiss: () => void;
  onExploreAll: () => void;
}

export const ReleaseSpotlightModal: React.FC<ReleaseSpotlightModalProps> = ({
  open,
  onDismiss,
  onExploreAll,
}) => {
  const spotlightFeatures = useMemo(
    () => LATEST_RELEASE.features.filter((f) => f.spotlight).slice(0, 4),
    [],
  );

  const handleDismiss = () => {
    markReleaseSeen(LATEST_RELEASE.id);
    onDismiss();
  };

  const handleExploreAll = () => {
    markReleaseSeen(LATEST_RELEASE.id);
    onExploreAll();
  };

  return (
    <ModalDetent
      open={open}
      onClose={handleDismiss}
      ariaLabelledBy="release-spotlight-title"
      maxWidthClass="max-w-xl"
      paddingClass="p-4 sm:p-5"
    >
      <div data-testid="release-spotlight-modal" className="space-y-4 min-w-0">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 min-w-0">
          <div className="space-y-1.5 min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded border border-prism/40 bg-prism/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-prism tabular-nums">
              <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>WHAT&apos;S NEW · {LATEST_RELEASE.version}</span>
            </span>
            <h2
              id="release-spotlight-title"
              className="text-base sm:text-lg font-semibold tracking-tight text-bone leading-snug"
            >
              {LATEST_RELEASE.codename}
            </h2>
          </div>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Close release spotlight"
            className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center shrink-0 rounded-[6px] border border-white/[0.08] bg-canvas text-ink-3 hover:text-bone hover:border-white/[0.16] hover:bg-raised transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Intro */}
        <p className="text-xs text-ink-2 leading-relaxed">{LATEST_RELEASE.summary}</p>

        {/* Top 4 Spotlight Features */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 min-w-0">
          {spotlightFeatures.map((feature) => (
            <div
              key={feature.id}
              className="rounded-[6px] border border-white/[0.08] bg-canvas overflow-hidden flex flex-col min-w-0"
            >
              <ReleaseFeatureDiagram
                diagramKey={feature.diagramKey}
                className="w-full h-[76px] border-b border-white/[0.06] shrink-0"
              />
              <div className="p-2.5 flex-1 flex flex-col gap-1.5 min-w-0">
                <div className="flex items-start justify-between gap-1.5 min-w-0">
                  <h3 className="text-xs font-semibold text-bone leading-snug">{feature.title}</h3>
                  {feature.badge && (
                    <span className="inline-flex items-center shrink-0 rounded border border-prism/40 bg-prism/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-prism">
                      {feature.badge}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-ink-2 leading-snug line-clamp-2 flex-1">
                  {feature.summary}
                </p>
                <div
                  className="flex items-center gap-1 font-mono text-[10px] text-ink-3 bg-inset border border-white/[0.07] rounded px-1.5 py-0.5 min-w-0"
                  title={feature.whereToFind}
                >
                  <Compass className="w-2.5 h-2.5 shrink-0 text-prism/75" aria-hidden="true" />
                  <span className="truncate">{feature.whereToFind}</span>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Footer CTAs */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2 border-t border-white/[0.08]">
          <button
            type="button"
            data-testid="spotlight-dismiss-btn"
            onClick={handleDismiss}
            className="h-[38px] px-4 rounded-[6px] border border-white/[0.12] bg-canvas text-xs font-medium text-bone hover:bg-raised hover:border-white/[0.20] transition-colors inline-flex items-center justify-center"
          >
            Got it
          </button>
          <button
            type="button"
            data-testid="spotlight-explore-btn"
            onClick={handleExploreAll}
            className="h-[38px] px-4 rounded-[6px] bg-prism text-xs font-semibold text-prism-ink hover:brightness-110 transition-all inline-flex items-center justify-center gap-1.5"
          >
            <span>Explore All Updates</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </button>
        </div>
      </div>
    </ModalDetent>
  );
};
