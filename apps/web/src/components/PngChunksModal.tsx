import React, { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, Image as ImageIcon, X } from "lucide-react";
import { base64PngToBlob, type DebriefPngChunk } from "../lib/api";

export interface PngChunksModalProps {
  chunks: DebriefPngChunk[] | null;
  onClose: () => void;
}

function deferredBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function safeDecodePng(base64: string): Blob | null {
  try {
    if (!base64 || typeof base64 !== "string") return null;
    return base64PngToBlob(base64);
  } catch {
    return null;
  }
}

export const PngChunksModal: React.FC<PngChunksModalProps> = ({ chunks, onClose }) => {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [downloadingAll, setDownloadingAll] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<{ done: number; total: number } | null>(null);
  const [notice, setNotice] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<number, boolean>>({});
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(true);
  const copyTimerRef = useRef<number | null>(null);

  const isOpen = Boolean(chunks && chunks.length > 0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setNotice(null);
    setBrokenImages({});
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!chunks || chunks.length === 0) return null;

  const canClipboard =
    typeof navigator !== "undefined" &&
    Boolean(navigator.clipboard?.write) &&
    typeof ClipboardItem !== "undefined";

  const handleCopyChunk = async (chunk: DebriefPngChunk) => {
    setNotice(null);
    const blob = safeDecodePng(chunk.base64);
    if (!blob) {
      setNotice({ tone: "error", text: `Could not decode PNG data for "${chunk.title}".` });
      return;
    }
    try {
      if (canClipboard) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        setCopiedIdx(chunk.index);
        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => {
          if (mountedRef.current) {
            setCopiedIdx((cur) => (cur === chunk.index ? null : cur));
          }
        }, 2500);
        return;
      }
      deferredBlobDownload(blob, chunk.filename);
      setNotice({ tone: "info", text: `Clipboard image copy unavailable — downloaded ${chunk.filename} instead.` });
    } catch {
      deferredBlobDownload(blob, chunk.filename);
      setNotice({ tone: "info", text: `Clipboard blocked — downloaded ${chunk.filename} instead.` });
    }
  };

  const handleSaveChunk = (chunk: DebriefPngChunk) => {
    setNotice(null);
    const blob = safeDecodePng(chunk.base64);
    if (!blob) {
      setNotice({ tone: "error", text: `Could not decode PNG data for "${chunk.title}".` });
      return;
    }
    deferredBlobDownload(blob, chunk.filename);
  };

  const handleDownloadAll = async () => {
    setNotice(null);
    setDownloadingAll(true);
    setDownloadProgress({ done: 0, total: chunks.length });
    let failed = 0;
    try {
      for (let i = 0; i < chunks.length; i++) {
        if (!mountedRef.current) break;
        const ch = chunks[i];
        const blob = safeDecodePng(ch.base64);
        if (!blob) {
          failed++;
        } else {
          deferredBlobDownload(blob, ch.filename);
        }
        if (mountedRef.current) {
          setDownloadProgress({ done: i + 1, total: chunks.length });
        }
        if (i < chunks.length - 1 && mountedRef.current) {
          await new Promise((r) => window.setTimeout(r, 180));
        }
      }
      if (mountedRef.current && failed > 0) {
        setNotice({ tone: "error", text: `${failed} PNG part(s) failed to decode and were skipped.` });
      }
    } finally {
      if (mountedRef.current) {
        setDownloadingAll(false);
        setDownloadProgress(null);
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/75 p-0 md:p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="png-chunks-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="w-full max-w-4xl max-h-[90dvh] flex flex-col rounded-t-[14px] md:rounded-xl border-t border-x md:border border-white/15 bg-[#101214] shadow-2xl overflow-hidden prism-safe-bottom md:pb-0"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#08090a] px-4 py-3">
          <div>
            <h2 id="png-chunks-modal-title" className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-sky-400" />
              Messenger HD PNG Chunks ({chunks.length} parts)
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Each part stays under 2048px so Messenger keeps text sharp. Copy and paste into chat, or save all files.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={downloadingAll}
              onClick={() => void handleDownloadAll()}
              className="inline-flex items-center gap-1.5 rounded border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 min-h-[44px] md:min-h-[34px] text-xs font-medium text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              {downloadingAll
                ? `Saving ${downloadProgress?.done ?? 0}/${downloadProgress?.total ?? chunks.length}…`
                : `Download All (${chunks.length} PNGs)`}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close PNG chunks"
              className="inline-flex items-center justify-center rounded border border-white/10 bg-[#171a1f] p-2 min-h-[44px] min-w-[44px] md:min-h-[34px] md:min-w-[34px] text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {notice && (
          <div
            role={notice.tone === "error" ? "alert" : "status"}
            className={`px-4 py-2 text-xs flex items-center justify-between gap-2 border-b ${
              notice.tone === "error"
                ? "border-rose-500/30 bg-rose-500/10 text-rose-200"
                : "border-sky-500/30 bg-sky-500/10 text-sky-200"
            }`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss notice"
              className="text-[11px] opacity-80 hover:opacity-100 min-h-[32px] px-2"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="overflow-y-auto p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          {chunks.map((ch) => (
            <div
              key={ch.index}
              className="rounded-lg border border-white/10 bg-[#08090a] overflow-hidden flex flex-col"
            >
              <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-[#171a1f] px-3 py-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-100 truncate">{ch.title}</div>
                  <div className="text-[10px] font-mono text-slate-400">
                    {ch.width}×{ch.height} px · {ch.index}/{ch.total}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleCopyChunk(ch)}
                    className="inline-flex items-center justify-center gap-1 rounded border border-prism/40 bg-prism/15 px-2.5 py-1 min-h-[44px] md:min-h-[30px] text-[11px] font-medium text-prism-hi hover:bg-prism/25"
                    title="Copy PNG to clipboard to paste into Messenger"
                  >
                    {copiedIdx === ch.index ? (
                      <>
                        <Check className="w-3 h-3 text-prism-soft" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        Copy
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveChunk(ch)}
                    className="inline-flex items-center justify-center gap-1 rounded border border-white/15 bg-[#101214] px-2.5 py-1 min-h-[44px] md:min-h-[30px] text-[11px] font-medium text-slate-200 hover:border-sky-500/50"
                  >
                    <Download className="w-3 h-3 text-sky-300" />
                    Save
                  </button>
                </div>
              </div>
              <div className="p-2 bg-[#08090a] flex items-center justify-center">
                {brokenImages[ch.index] ? (
                  <div className="w-full py-10 text-center text-xs text-rose-300 border border-dashed border-rose-500/30 rounded">
                    Preview unavailable for this PNG chunk.
                  </div>
                ) : (
                  <img
                    src={`data:image/png;base64,${ch.base64}`}
                    alt={ch.title}
                    onError={() => setBrokenImages((prev) => ({ ...prev, [ch.index]: true }))}
                    className="w-full h-auto rounded border border-white/[0.06]"
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
