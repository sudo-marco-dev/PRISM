import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  HelpCircle,
  Info,
  Maximize2,
  Shield,
  Smartphone,
  TabletSmartphone,
  X,
} from "lucide-react";

const ZARCHIVER_PLAY_URL =
  "https://play.google.com/store/apps/details?id=ru.zdevs.zarchiver";
const SHIZUKU_OFFICIAL_URL = "https://shizuku.rikka.app/";

const PATHS = [
  {
    id: "garena",
    label: "Garena",
    path: "Android/data/com.garena.game.codm/files/RecordFiles/HistoryFiles/",
  },
  {
    id: "global",
    label: "Global",
    path: "Android/data/com.activision.callofduty.shooter/files/RecordFiles/HistoryFiles/",
  },
] as const;

const ZARCHIVER_STEPS = [
  {
    step: 1,
    title: "Android",
    pathSegment: "0 / Android",
    src: "/guide/zarchiver/01-open-android.webp",
    alt: "ZArchiver at internal storage root with the Android folder highlighted",
    tip: "Open ZArchiver at internal storage (0) and tap the Android folder.",
  },
  {
    step: 2,
    title: "data",
    pathSegment: "Android / data",
    src: "/guide/zarchiver/02-open-data.webp",
    alt: "ZArchiver inside Android with the data folder highlighted",
    tip: "Tap data. On Android 13+, grant ZArchiver access via Shizuku if prompted.",
  },
  {
    step: 3,
    title: "CODM folder",
    pathSegment: "data / com.garena.game.codm",
    src: "/guide/zarchiver/03-open-codm.webp",
    alt: "ZArchiver inside Android/data with com.garena.game.codm (Call of Duty) highlighted and other apps blurred",
    tip: "Scroll down and tap com.garena.game.codm (look for the Call of Duty icon). On Global CODM, tap com.activision.callofduty.shooter instead.",
  },
  {
    step: 4,
    title: "files",
    pathSegment: "com.garena.game.codm / files",
    src: "/guide/zarchiver/04-open-files.webp",
    alt: "ZArchiver inside com.garena.game.codm with the files folder highlighted",
    tip: "Tap the files folder (not cache).",
  },
  {
    step: 5,
    title: "RecordFiles",
    pathSegment: "files / RecordFiles",
    src: "/guide/zarchiver/05-open-recordfiles.webp",
    alt: "ZArchiver scrolled inside files with the RecordFiles folder highlighted",
    tip: "Scroll down past PufferQts and tap RecordFiles (skip GMRecordFiles, which is empty).",
  },
  {
    step: 6,
    title: "HistoryFiles",
    pathSegment: "RecordFiles / HistoryFiles",
    src: "/guide/zarchiver/06-open-historyfiles.webp",
    alt: "ZArchiver inside RecordFiles with the HistoryFiles folder highlighted",
    tip: "Tap HistoryFiles to view your saved match folders.",
  },
  {
    step: 7,
    title: "Your UID",
    pathSegment: "HistoryFiles / <UID>",
    src: "/guide/zarchiver/07-open-uid.webp",
    alt: "ZArchiver inside HistoryFiles with numeric player UID folders blurred and the newest folder highlighted",
    tip: "Open your account UID folder (usually the newest date with the most items).",
  },
  {
    step: 8,
    title: "Sort by Date",
    pathSegment: "View → Date + Desc",
    src: "/guide/zarchiver/08-sort-by-date.webp",
    alt: "ZArchiver View and Sort popup with Date and Desc highlighted",
    tip: "Tap the View icon at the top-right, then choose Date and Desc so your newest scrims appear at the top.",
  },
  {
    step: 9,
    title: "Copy .bin",
    pathSegment: "Long-press → Copy",
    src: "/guide/zarchiver/09-copy-bins.webp",
    alt: "ZArchiver long-press context menu on a .bin replay file with Copy highlighted",
    tip: "Long-press a .bin file and tap Copy (or use ⋮ → Multi-select to grab multiple scrim maps at once).",
  },
  {
    step: 10,
    title: "Paste in Download",
    pathSegment: "0 / Download → Paste",
    src: "/guide/zarchiver/10-paste-download.webp",
    alt: "ZArchiver at internal storage root with the Download folder and clipboard Paste button highlighted",
    tip: "Go back to internal storage (0), open Download, and tap the clipboard Paste button at the bottom-right. Then select those .bin files here.",
  },
] as const;

type GuideTab = "android13" | "android10" | "ios";

const GUIDE_TABS: ReadonlyArray<readonly [GuideTab, string]> = [
  ["android13", "Android 13+"],
  ["android10", "Android 10–12"],
  ["ios", "iOS / iPad"],
];

export const BinImportGuide: React.FC = () => {
  const [tab, setTab] = useState<GuideTab>("android13");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [activeStepIdx, setActiveStepIdx] = useState<number | null>(null);

  const copyTimerRef = useRef<number | null>(null);
  const lastTriggerRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const swipeStartXRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (activeStepIdx === null) return;
    closeBtnRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setActiveStepIdx(null);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        setActiveStepIdx((prev) =>
          prev === null ? null : (prev + 1) % ZARCHIVER_STEPS.length,
        );
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        setActiveStepIdx((prev) =>
          prev === null
            ? null
            : (prev - 1 + ZARCHIVER_STEPS.length) % ZARCHIVER_STEPS.length,
        );
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeStepIdx]);

  const closeLightbox = () => {
    setActiveStepIdx(null);
    window.setTimeout(() => lastTriggerRef.current?.focus(), 0);
  };

  const activeStep = activeStepIdx === null ? null : ZARCHIVER_STEPS[activeStepIdx];

  const handleCopy = async (id: string, value: string) => {
    setCopyError(null);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedId(null);
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      setCopiedId(null);
      setCopyError("Copy failed — select and copy the folder path manually.");
    }
  };

  const handleSwipeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    swipeStartXRef.current = e.clientX;
  };

  const handleSwipeEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (swipeStartXRef.current === null || activeStepIdx === null) return;
    const dx = e.clientX - swipeStartXRef.current;
    swipeStartXRef.current = null;
    if (dx <= -48) {
      setActiveStepIdx((activeStepIdx + 1) % ZARCHIVER_STEPS.length);
    } else if (dx >= 48) {
      setActiveStepIdx((activeStepIdx - 1 + ZARCHIVER_STEPS.length) % ZARCHIVER_STEPS.length);
    }
  };

  return (
    <div className="rounded-lg border border-white/[0.08] bg-[#08090a] p-4 flex flex-col justify-between gap-3">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-[#f4f5f7] flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-prism shrink-0" />
            How to find &amp; import .bin replays
          </h2>
          <div
            role="tablist"
            aria-label="Device operating system guide"
            className="inline-flex rounded-md border border-white/10 bg-[#101214] p-0.5 text-xs gap-0.5"
          >
            {GUIDE_TABS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => {
                  setTab(id);
                  setCopyError(null);
                }}
                className={`min-h-[44px] sm:min-h-[36px] px-2.5 rounded font-medium transition-colors whitespace-nowrap ${
                  tab === id ? "bg-white/12 text-[#f4f5f7]" : "text-[#9aa3b2] hover:text-[#f4f5f7]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {tab !== "ios" && (
          <div className="space-y-1.5">
            {PATHS.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-2 rounded border border-white/[0.08] bg-[#101214] px-2.5 py-2"
              >
                <div className="min-w-0">
                  <span className="text-[11px] font-medium text-prism-soft mr-1.5">{p.label}:</span>
                  <code className="font-mono text-[11px] text-[#f4f5f7] break-all">
                    {p.path}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopy(p.id, p.path)}
                  aria-label={`Copy ${p.label} replay path`}
                  className="shrink-0 min-h-[44px] min-w-[68px] inline-flex items-center justify-center gap-1.5 px-2.5 rounded-md border border-white/12 bg-[#08090a] text-xs text-[#d4d8df] hover:text-[#f4f5f7] hover:border-prism/40 transition-colors"
                >
                  {copiedId === p.id ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-prism" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy
                    </>
                  )}
                </button>
              </div>
            ))}
            {copyError && (
              <div role="alert" className="text-[11px] text-rose-200 px-1">
                {copyError}
              </div>
            )}
          </div>
        )}

        {tab === "android13" && (
          <div className="space-y-2.5">
            <ol className="space-y-1.5 text-xs text-[#b5bcc9] list-decimal list-inside leading-relaxed">
              <li>
                <span className="text-[#f4f5f7] font-medium">Option A — USB to PC (easiest):</span>{" "}
                Plug your phone into a laptop/PC, pick <span className="text-[#f4f5f7]">File Transfer</span>, open the folder path above, copy the newest <code className="font-mono text-[#f4f5f7]">.bin</code> files, then upload them here.
              </li>
              <li>
                <span className="text-[#f4f5f7] font-medium">Option B — On phone (no PC):</span>{" "}
                Android 13+ blocks direct browsing of <code className="font-mono text-[#f4f5f7]">Android/data</code>. Install <span className="text-[#f4f5f7]">ZArchiver</span> + <span className="text-[#f4f5f7]">Shizuku</span>, pair Shizuku once via <span className="text-[#f4f5f7]">Developer options → Wireless debugging → Pair with pairing code</span>, start Shizuku, approve ZArchiver inside it, then copy <code className="font-mono text-[#f4f5f7]">.bin</code> files into <span className="text-[#f4f5f7]">Download</span>.
              </li>
              <li>
                Tap <span className="text-prism-soft font-medium">Select .bin File(s)</span> in the import panel and pick the files from <span className="text-[#f4f5f7]">Download</span>.
              </li>
            </ol>

            <a
              href={SHIZUKU_OFFICIAL_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-2.5 rounded-md border border-white/[0.08] bg-[#101214] px-3 py-2 min-h-[48px] transition-colors hover:border-prism/50"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-md border border-white/10 bg-[#08090a] flex items-center justify-center text-prism shrink-0">
                  <Shield className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#f4f5f7] leading-tight truncate">
                    Shizuku (official site)
                  </div>
                  <div className="text-[11px] text-[#9aa3b2] leading-tight truncate">
                    Required on Android 13+ without a PC · Pairing guide
                  </div>
                </div>
              </div>
              <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded border border-white/10 bg-[#08090a] text-[11px] font-medium text-prism-soft">
                Guide
                <ExternalLink className="w-3 h-3" />
              </span>
            </a>
          </div>
        )}

        {tab === "android10" && (
          <ol className="space-y-1.5 text-xs text-[#b5bcc9] list-decimal list-inside leading-relaxed">
            <li>
              Open <span className="text-[#f4f5f7] font-medium">ZArchiver</span> (or a file manager with <code className="font-mono text-[#f4f5f7]">Android/data</code> access) and browse to the Garena or Global path above.
            </li>
            <li>
              Sort by <span className="text-[#f4f5f7]">Date</span> (newest first) to spot your scrim maps—each replay is a <code className="font-mono text-[#f4f5f7]">.bin</code> file.
            </li>
            <li>
              Copy the <code className="font-mono text-[#f4f5f7]">.bin</code> files into <span className="text-[#f4f5f7]">Download</span>, then tap <span className="text-prism-soft font-medium">Select .bin File(s)</span> in the import panel.
            </li>
          </ol>
        )}

        {tab !== "ios" && (
          <div className="space-y-2 pt-0.5">
            <a
              href={ZARCHIVER_PLAY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-2.5 rounded-md border border-white/[0.08] bg-[#101214] px-3 py-2 min-h-[48px] transition-colors hover:border-prism/50"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src="/guide/zarchiver/zarchiver-icon.webp"
                  alt="ZArchiver app icon"
                  width={32}
                  height={32}
                  className="w-8 h-8 shrink-0 object-contain"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#f4f5f7] leading-tight truncate">
                    ZArchiver
                  </div>
                  <div className="text-[11px] text-[#9aa3b2] leading-tight truncate">
                    ZDevs · Google Play
                  </div>
                </div>
              </div>
              <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded border border-white/10 bg-[#08090a] text-[11px] font-medium text-prism-soft">
                Play Store
                <ExternalLink className="w-3 h-3" />
              </span>
            </a>
            <div className="flex items-center justify-between text-[11px] text-[#9aa3b2]">
              <span className="font-medium text-[#d4d8df]">Full step-by-step path (10 steps)</span>
              <span>Tap any step to enlarge</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
              {ZARCHIVER_STEPS.map((item, idx) => (
                <button
                  key={item.step}
                  type="button"
                  onClick={(e) => {
                    lastTriggerRef.current = e.currentTarget;
                    setActiveStepIdx(idx);
                  }}
                  aria-label={`View step ${item.step} screenshot: ${item.title}`}
                  className="group rounded border border-white/[0.08] bg-[#101214] overflow-hidden text-left transition-colors hover:border-prism/50 focus:outline-none focus-visible:border-prism"
                >
                  <div className="relative aspect-[6/7] bg-[#181b1f] overflow-hidden">
                    <img
                      src={item.src}
                      alt={item.alt}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute top-1 left-1 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded bg-[#08090a]/90 border border-white/15 font-mono text-[10px] font-semibold text-prism tabular-nums">
                      {item.step}
                    </span>
                    <span className="absolute bottom-1 right-1 p-1 rounded bg-[#08090a]/85 text-[#f4f5f7] opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
                      <Maximize2 className="w-3 h-3" />
                    </span>
                  </div>
                  <div className="px-1.5 py-1.5 text-[11px] font-medium text-[#d4d8df] truncate group-hover:text-[#f4f5f7]">
                    {item.title}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {tab === "ios" && (
          <div className="rounded border border-amber-500/25 bg-amber-500/10 p-3 space-y-2 text-xs text-amber-100/95 leading-relaxed">
            <div className="flex items-center gap-1.5 font-medium text-amber-200">
              <TabletSmartphone className="w-4 h-4 shrink-0" />
              iPhone &amp; iPad limitation
            </div>
            <p>
              Apple sandboxes Call of Duty: Mobile app data, so raw <code className="font-mono">.bin</code> files cannot be grabbed directly inside the iOS Files app.
            </p>
            <p className="text-[#f4f5f7]">
              <strong>Best workaround:</strong> Ask any teammate on <strong>Android</strong> who played the same custom scrim to upload the match once—PRISM automatically shares the replay and full stats with the entire team.
            </p>
          </div>
        )}
      </div>

      <div className="rounded border border-prism/20 bg-prism/[0.06] px-3 py-2.5 flex items-start gap-2 text-[11px] text-[#b5bcc9]">
        <Info className="w-3.5 h-3.5 text-prism shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p>
            <span className="text-[#f4f5f7] font-medium">Custom rooms only · Multi-POV safe:</span>{" "}
            All 5 players can upload the same scrim—duplicates merge automatically with zero double-counted stats.
          </p>
          <p className="text-[#9aa3b2] flex items-start gap-1.5">
            <Smartphone className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              Max <strong className="text-[#f4f5f7] font-medium">25 MB</strong> per file (up to 50 files per batch). Make sure you watched/saved the in-game replay so the <code className="font-mono text-[#f4f5f7]">.bin</code> is written.
            </span>
          </p>
        </div>
      </div>

      {activeStep &&
        activeStepIdx !== null &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`ZArchiver step ${activeStep.step}: ${activeStep.title}`}
            onClick={closeLightbox}
            className="fixed inset-0 z-[95] flex items-end md:items-center justify-center bg-black/80 p-0 md:p-4"
          >
            <div
              onClick={(event) => event.stopPropagation()}
              className="w-full max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-[14px] md:rounded-lg border-t border-x md:border border-white/15 bg-[#101214] shadow-2xl prism-safe-bottom md:pb-0"
            >
              <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/10">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-prism/15 border border-prism/35 font-mono text-[11px] font-semibold text-prism tabular-nums shrink-0">
                    {activeStep.step}/{ZARCHIVER_STEPS.length}
                  </span>
                  <span className="text-xs font-semibold text-[#f4f5f7] truncate">
                    {activeStep.title}
                  </span>
                </div>
                <button
                  ref={closeBtnRef}
                  type="button"
                  onClick={closeLightbox}
                  aria-label="Close screenshot preview"
                  className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-md text-[#b5bcc9] hover:text-[#f4f5f7] hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div
                className="bg-[#08090a] touch-pan-y select-none"
                onPointerDown={handleSwipeStart}
                onPointerUp={handleSwipeEnd}
              >
                <img
                  src={activeStep.src}
                  alt={activeStep.alt}
                  className="w-full aspect-[6/7] max-h-[58dvh] object-contain mx-auto pointer-events-none"
                />
              </div>
              <div className="px-3 py-3 space-y-2.5 border-t border-white/10">
                <div className="font-mono text-[11px] text-prism-soft truncate">
                  {activeStep.pathSegment}
                </div>
                <p className="text-xs text-[#b5bcc9] leading-relaxed">{activeStep.tip}</p>
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setActiveStepIdx(
                        (activeStepIdx - 1 + ZARCHIVER_STEPS.length) % ZARCHIVER_STEPS.length,
                      )
                    }
                    className="min-h-[44px] min-w-[96px] inline-flex items-center justify-center gap-1.5 px-3 rounded-md border border-white/12 bg-[#08090a] text-xs font-medium text-[#d4d8df] hover:border-prism/50 hover:text-[#f4f5f7]"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    Prev
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveStepIdx((activeStepIdx + 1) % ZARCHIVER_STEPS.length)
                    }
                    className="min-h-[44px] min-w-[96px] inline-flex items-center justify-center gap-1.5 px-3 rounded-md border border-white/12 bg-[#08090a] text-xs font-medium text-[#d4d8df] hover:border-prism/50 hover:text-[#f4f5f7]"
                  >
                    Next
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
