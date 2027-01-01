import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Compass,
  Lock,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { ReleaseFeatureDiagram } from "../components/ReleaseFeatureDiagram";
import {
  LATEST_RELEASE,
  PRISM_RELEASES,
  RELEASE_CATEGORY_META,
  markReleaseSeen,
  type PrismRelease,
  type ReleaseActionTarget,
  type ReleaseCategory,
  type ReleaseFeatureItem,
} from "../data/releases";

export interface UpdatesPageProps {
  publicMode?: boolean;
  onNavigateTarget?: (target: ReleaseActionTarget) => void;
  onRequireAuth?: () => void;
  onBackToLanding?: () => void;
  onMarkedSeen?: () => void;
}

const CATEGORY_LABEL_BY_ID: Record<ReleaseCategory, string> = {
  replay: "2D Replay",
  analytics: "Analytics",
  strategy: "Strategy",
  fixes: "Fixes",
};

function getBadgeClassName(badge: NonNullable<ReleaseFeatureItem["badge"]>): string {
  switch (badge) {
    case "NEW":
      return "border-prism/40 bg-prism/15 text-prism";
    case "BROADCAST":
      return "border-opp/40 bg-opp/15 text-opp";
    case "UPGRADED":
      return "border-emerald-500/35 bg-emerald-500/15 text-emerald-300";
  }
}

export const UpdatesPage: React.FC<UpdatesPageProps> = ({
  publicMode = false,
  onNavigateTarget,
  onRequireAuth,
  onBackToLanding,
  onMarkedSeen,
}) => {
  const [activeCategory, setActiveCategory] = useState<"all" | ReleaseCategory>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const onMarkedSeenRef = useRef(onMarkedSeen);
  onMarkedSeenRef.current = onMarkedSeen;

  useEffect(() => {
    if (publicMode) return;
    markReleaseSeen(LATEST_RELEASE.id);
    onMarkedSeenRef.current?.();
  }, [publicMode]);

  const spotlightFeatures = useMemo(
    () => LATEST_RELEASE.features.filter((f) => f.spotlight),
    [],
  );

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const isFiltered = activeCategory !== "all" || trimmedQuery.length > 0;

  const filteredReleases = useMemo(() => {
    const out: Array<{ release: PrismRelease; features: ReleaseFeatureItem[] }> = [];
    for (const release of PRISM_RELEASES) {
      const releaseMatchesQuery =
        trimmedQuery.length === 0 ||
        release.version.toLowerCase().includes(trimmedQuery) ||
        release.codename.toLowerCase().includes(trimmedQuery);

      const matchingFeatures = release.features.filter((feature) => {
        if (activeCategory !== "all" && feature.category !== activeCategory) {
          return false;
        }
        if (releaseMatchesQuery) return true;
        return (
          feature.title.toLowerCase().includes(trimmedQuery) ||
          feature.summary.toLowerCase().includes(trimmedQuery) ||
          feature.whereToFind.toLowerCase().includes(trimmedQuery)
        );
      });

      if (matchingFeatures.length > 0) {
        out.push({ release, features: matchingFeatures });
      }
    }
    return out;
  }, [activeCategory, trimmedQuery]);

  const totalMatchingUpdates = useMemo(
    () => filteredReleases.reduce((sum, entry) => sum + entry.features.length, 0),
    [filteredReleases],
  );

  const handleFeatureAction = (feature: ReleaseFeatureItem) => {
    if (publicMode) {
      onRequireAuth?.();
      return;
    }
    onNavigateTarget?.(feature.target);
  };

  const resetFilters = () => {
    setActiveCategory("all");
    setSearchQuery("");
  };

  return (
    <div
      data-testid="updates-page"
      className={`min-w-0 w-full overflow-x-hidden space-y-6 ${
        publicMode ? "mx-auto max-w-6xl px-4 sm:px-6 py-6 sm:py-8" : "mx-auto max-w-6xl"
      }`}
    >
      {/* Top Header Row */}
      <header className="space-y-3 min-w-0">
        {publicMode && onBackToLanding && (
          <div>
            <button
              type="button"
              onClick={onBackToLanding}
              className="inline-flex items-center gap-1.5 min-h-[38px] rounded-[6px] border border-white/[0.10] bg-surface px-3 text-xs font-medium text-ink-2 hover:text-bone hover:border-white/[0.18] hover:bg-raised transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Back to PRISM</span>
            </button>
          </div>
        )}

        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-bone inline-flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-prism shrink-0" aria-hidden="true" />
              <span>What&apos;s New</span>
            </h1>
            <span className="inline-flex items-center rounded border border-prism/40 bg-prism/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-prism tabular-nums">
              {LATEST_RELEASE.version}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-ink-2 max-w-2xl leading-relaxed">
            Shipped tactical tools, 2D replay engines, and competitive workflows across PRISM.
          </p>
        </div>
      </header>

      {/* Featured Latest Release Hero */}
      <section
        aria-labelledby="latest-release-hero-title"
        className="prism-ticks rounded-[8px] border border-white/[0.10] border-l-2 border-l-prism bg-surface p-4 sm:p-5 space-y-4 min-w-0"
      >
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center rounded border border-prism/40 bg-prism/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-prism tabular-nums">
              LATEST · {LATEST_RELEASE.version}
            </span>
            <span className="font-mono text-[11px] text-ink-3 tabular-nums">
              {LATEST_RELEASE.dateLabel}
            </span>
          </div>
          <h2
            id="latest-release-hero-title"
            className="text-base sm:text-lg font-semibold tracking-tight text-bone"
          >
            {LATEST_RELEASE.codename}
          </h2>
          <p className="text-xs sm:text-sm text-ink-2 leading-relaxed max-w-3xl">
            {LATEST_RELEASE.summary}
          </p>
        </div>

        {/* 4 Flagship Spotlight Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 min-w-0">
          {spotlightFeatures.map((feature) => (
            <article
              key={feature.id}
              className="bg-canvas border border-white/[0.08] rounded-[6px] overflow-hidden flex flex-col min-w-0 hover:border-white/[0.16] transition-colors"
            >
              <ReleaseFeatureDiagram
                diagramKey={feature.diagramKey}
                className="w-full h-[96px] border-b border-white/[0.06] shrink-0"
              />
              <div className="p-3 flex-1 flex flex-col gap-2 min-w-0">
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <h3 className="text-xs sm:text-[13px] font-semibold text-bone leading-snug min-w-0">
                    {feature.title}
                  </h3>
                  {feature.badge && (
                    <span
                      className={`inline-flex items-center shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider ${getBadgeClassName(
                        feature.badge,
                      )}`}
                    >
                      {feature.badge}
                    </span>
                  )}
                </div>

                <p className="text-[11.5px] text-ink-2 leading-relaxed flex-1">
                  {feature.summary}
                </p>

                <div
                  className="flex items-center gap-1.5 font-mono text-[10.5px] text-ink-3 bg-inset border border-white/[0.07] rounded px-2 py-1 min-w-0"
                  title={`Where to find it: ${feature.whereToFind}`}
                >
                  <Compass className="w-3 h-3 shrink-0 text-prism/75" aria-hidden="true" />
                  <span className="truncate">{feature.whereToFind}</span>
                </div>

                <button
                  type="button"
                  data-testid={`updates-cta-${feature.id}`}
                  onClick={() => handleFeatureAction(feature)}
                  className="mt-0.5 min-h-[38px] w-full inline-flex items-center justify-between gap-2 rounded-[6px] border border-prism/35 bg-prism/10 px-3 text-xs font-semibold text-prism hover:bg-prism hover:text-prism-ink transition-colors"
                >
                  <span className="truncate">
                    {publicMode ? "Sign in to Try" : feature.ctaLabel}
                  </span>
                  {publicMode ? (
                    <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  )}
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Category Filter Bar + Search Input */}
      <section
        aria-label="Filter release updates"
        className="rounded-[8px] border border-white/[0.08] bg-surface p-3 space-y-2.5 min-w-0"
      >
        <div className="flex flex-col md:flex-row md:items-center gap-2.5 min-w-0">
          <div
            role="tablist"
            aria-label="Update categories"
            className="prism-scroll-pills flex items-center gap-1.5 overflow-x-auto min-w-0 md:flex-1"
          >
            {RELEASE_CATEGORY_META.map((cat) => {
              const isActive = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-testid={`updates-filter-${cat.id}`}
                  onClick={() => setActiveCategory(cat.id)}
                  className={`min-h-[38px] px-3 rounded-[6px] border text-xs font-medium whitespace-nowrap transition-colors ${
                    isActive
                      ? "border-prism/50 bg-prism/15 text-prism"
                      : "border-white/[0.08] bg-canvas text-ink-2 hover:text-bone hover:border-white/[0.16] hover:bg-raised"
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-72 lg:w-80 shrink-0 min-w-0">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ink-3"
              aria-hidden="true"
            />
            <input
              type="text"
              data-testid="updates-search-input"
              aria-label="Filter updates by keyword"
              placeholder="Filter updates (e.g. OBS, Spawn, Veto, Discord)..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-[38px] rounded-[6px] border border-white/[0.10] bg-canvas pl-8 pr-9 text-xs text-bone placeholder:text-ink-3 focus:border-prism/50 focus:outline-none"
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                aria-label="Clear search filter"
                onClick={() => setSearchQuery("")}
                className="absolute right-0 top-0 h-[38px] w-[38px] inline-flex items-center justify-center rounded-r-[6px] text-ink-3 hover:text-bone hover:bg-raised transition-colors"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-ink-3 tabular-nums">
          <span>
            {totalMatchingUpdates} {totalMatchingUpdates === 1 ? "update" : "updates"} across{" "}
            {filteredReleases.length} {filteredReleases.length === 1 ? "release" : "releases"}
          </span>
          {isFiltered && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 text-prism hover:text-prism-soft transition-colors"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Reset filters</span>
            </button>
          )}
        </div>
      </section>

      {/* Chronological Release Timeline */}
      {filteredReleases.length === 0 ? (
        <div className="rounded-[8px] border border-white/[0.08] bg-surface p-8 text-center space-y-3">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-bone">No updates match your filters</h3>
            <p className="text-xs text-ink-2">
              Try a broader keyword or switch back to All categories to view every shipped release.
            </p>
          </div>
          <button
            type="button"
            onClick={resetFilters}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-[6px] border border-prism/40 bg-prism/15 px-4 text-xs font-semibold text-prism hover:bg-prism hover:text-prism-ink transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset filters</span>
          </button>
        </div>
      ) : (
        <div className="space-y-7 md:border-l md:border-white/[0.08] md:pl-5 md:ml-2 min-w-0">
          {filteredReleases.map(({ release, features }) => {
            const isLatest = release.id === LATEST_RELEASE.id;
            return (
              <section
                key={release.id}
                aria-labelledby={`release-heading-${release.id}`}
                className="relative space-y-3 min-w-0"
              >
                {/* Desktop timeline spine node */}
                <span
                  aria-hidden="true"
                  className={`hidden md:block absolute -left-[25px] top-1.5 w-2.5 h-2.5 rounded-full ring-4 ring-canvas ${
                    isLatest
                      ? "bg-prism"
                      : "bg-raised border border-white/[0.28]"
                  }`}
                />

                {/* Release Version Header */}
                <div className="flex flex-wrap items-baseline justify-between gap-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span
                      className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                        isLatest
                          ? "border-prism/40 bg-prism/15 text-prism"
                          : "border-white/[0.12] bg-raised text-bone"
                      }`}
                    >
                      {release.version}
                    </span>
                    <span className="font-mono text-[11px] text-ink-3 tabular-nums">
                      {release.dateLabel}
                    </span>
                    <h2
                      id={`release-heading-${release.id}`}
                      className="text-sm sm:text-base font-semibold text-bone tracking-tight"
                    >
                      {release.codename}
                    </h2>
                  </div>
                  <span className="font-mono text-[10.5px] text-ink-3 tabular-nums">
                    {features.length} {features.length === 1 ? "item" : "items"}
                  </span>
                </div>

                {/* Release Feature Cards Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 min-w-0">
                  {features.map((feature) => {
                    const isDuplicatedInSpotlight = isLatest && Boolean(feature.spotlight);
                    return (
                      <article
                        key={feature.id}
                        className="rounded-[8px] border border-white/[0.08] bg-surface overflow-hidden flex flex-col min-w-0 hover:border-white/[0.14] transition-colors"
                      >
                        <ReleaseFeatureDiagram
                          diagramKey={feature.diagramKey}
                          className="w-full h-[96px] border-b border-white/[0.06] shrink-0"
                        />

                        <div className="p-3.5 flex-1 flex flex-col gap-2.5 min-w-0">
                          <div className="flex items-start justify-between gap-2 min-w-0">
                            <h3 className="text-sm font-semibold text-bone leading-snug min-w-0">
                              {feature.title}
                            </h3>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="inline-flex items-center rounded border border-white/[0.08] bg-raised px-1.5 py-0.5 font-mono text-[10px] text-ink-2">
                                {CATEGORY_LABEL_BY_ID[feature.category]}
                              </span>
                              {feature.badge && (
                                <span
                                  className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wider ${getBadgeClassName(
                                    feature.badge,
                                  )}`}
                                >
                                  {feature.badge}
                                </span>
                              )}
                            </div>
                          </div>

                          <p className="text-xs text-ink-2 leading-relaxed flex-1">
                            {feature.summary}
                          </p>

                          <div className="pt-1 flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
                            <div
                              className="flex-1 flex items-center gap-1.5 font-mono text-[10.5px] text-ink-3 bg-inset border border-white/[0.07] rounded px-2 py-1.5 min-w-0"
                              title={`Where to find it: ${feature.whereToFind}`}
                            >
                              <Compass
                                className="w-3 h-3 shrink-0 text-prism/75"
                                aria-hidden="true"
                              />
                              <span className="truncate">{feature.whereToFind}</span>
                            </div>

                            <button
                              type="button"
                              data-testid={
                                isDuplicatedInSpotlight
                                  ? `updates-timeline-cta-${feature.id}`
                                  : `updates-cta-${feature.id}`
                              }
                              onClick={() => handleFeatureAction(feature)}
                              className="min-h-[38px] shrink-0 inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-white/[0.12] bg-canvas px-3 text-xs font-medium text-bone hover:border-prism/45 hover:text-prism hover:bg-raised transition-colors"
                            >
                              <span>{publicMode ? "Sign in to Try" : feature.ctaLabel}</span>
                              {publicMode ? (
                                <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              ) : (
                                <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
