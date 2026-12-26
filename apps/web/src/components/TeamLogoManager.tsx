import React, { useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2, Trash2, X } from "lucide-react";
import { removeTeamLogo, uploadTeamLogo } from "../lib/cloudApi";
import { prepareTeamLogoPayload, type PreparedTeamLogoPayload } from "../lib/teamLogo";
import { usePrismDialog } from "./PrismDialog";
import { TeamLogoBadge } from "./TeamLogoBadge";

export interface TeamLogoManagerProps {
  teamId: string;
  teamName: string;
  clanTag?: string | null;
  logoUrl?: string | null;
  compact?: boolean;
  onChanged: (nextLogoUrl: string | null) => void | Promise<void>;
}

interface PendingCropState {
  file: File;
  prepared: PreparedTeamLogoPayload;
  zoom: number;
  offsetX: number;
  offsetY: number;
}

export const TeamLogoManager: React.FC<TeamLogoManagerProps> = ({
  teamId,
  teamName,
  clanTag,
  logoUrl,
  compact = false,
  onChanged,
}) => {
  const { confirm } = usePrismDialog();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | "crop" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingCrop, setPendingCrop] = useState<PendingCropState | null>(null);

  useEffect(() => {
    if (!pendingCrop) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && busy !== "upload") {
        setPendingCrop(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pendingCrop, busy]);

  const commitUpload = async (prepared: PreparedTeamLogoPayload) => {
    setError(null);
    setBusy("upload");
    try {
      const res = await uploadTeamLogo(teamId, {
        mimeType: prepared.mimeType,
        dataBase64: prepared.dataBase64,
      });
      setPendingCrop(null);
      await onChanged(res.logoUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload team logo");
    } finally {
      setBusy(null);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    setBusy("upload");
    try {
      const prepared = await prepareTeamLogoPayload(file);
      if (prepared.wasCropped) {
        setPendingCrop({ file, prepared, zoom: 1, offsetX: 0, offsetY: 0 });
        setBusy(null);
        return;
      }
      const res = await uploadTeamLogo(teamId, {
        mimeType: prepared.mimeType,
        dataBase64: prepared.dataBase64,
      });
      await onChanged(res.logoUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload team logo");
    } finally {
      setBusy(null);
    }
  };

  const handleAdjustCrop = async (next: { zoom: number; offsetX: number; offsetY: number }) => {
    if (!pendingCrop) return;
    setPendingCrop((prev) => (prev ? { ...prev, ...next } : null));
    setBusy("crop");
    try {
      const updated = await prepareTeamLogoPayload(pendingCrop.file, next);
      setPendingCrop((prev) => (prev ? { ...prev, prepared: updated, ...next } : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update crop preview");
    } finally {
      setBusy(null);
    }
  };

  const handleRemove = async () => {
    if (!logoUrl) return;
    const ok = await confirm({
      title: "Remove team logo",
      message: `Remove the current logo for ${teamName}? The badge will revert to team initials.`,
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!ok) return;
    setError(null);
    setBusy("remove");
    try {
      await removeTeamLogo(teamId);
      await onChanged(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove team logo");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={compact ? "space-y-2" : "rounded-lg border border-white/[0.08] bg-[#08090a] p-3.5 space-y-2.5"}>
      <div className="flex items-center gap-3 flex-wrap">
        <TeamLogoBadge
          name={teamName}
          clanTag={clanTag}
          logoUrl={logoUrl}
          size={compact ? "md" : "lg"}
        />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="text-xs font-medium text-bone">Team logo</div>
          <p className="text-[11px] text-[#949ca8] leading-snug">
            PNG, JPEG, or WebP. Resized to a 512&times;512 square (non-square images open a crop preview first).
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <input
              ref={inputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
              aria-label={`Upload logo for ${teamName}`}
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => inputRef.current?.click()}
              className="min-h-[44px] sm:min-h-[36px] px-3 rounded-[6px] border border-white/12 bg-[#171a1f] hover:border-prism/50 text-xs font-medium text-bone inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {busy === "upload" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ImagePlus className="w-3.5 h-3.5 text-prism" />
              )}
              {logoUrl ? "Replace logo" : "Upload logo"}
            </button>
            {logoUrl && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={handleRemove}
                className="min-h-[44px] sm:min-h-[36px] px-3 rounded-[6px] border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-xs font-medium text-rose-200 inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {busy === "remove" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                Remove
              </button>
            )}
          </div>
        </div>
      </div>

      {error && !pendingCrop && (
        <p role="alert" className="text-[11px] text-rose-300">
          {error}
        </p>
      )}

      {pendingCrop && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="prism-logo-crop-title"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && busy !== "upload") setPendingCrop(null);
          }}
        >
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-t-[14px] sm:rounded-xl border-t border-x sm:border border-white/10 bg-[#101214] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 id="prism-logo-crop-title" className="text-sm font-semibold text-bone">
                  Preview &amp; crop team logo
                </h3>
                <p className="text-[11px] text-[#949ca8]">
                  This image isn&apos;t square ({pendingCrop.prepared.sourceWidth}&times;{pendingCrop.prepared.sourceHeight} px). Adjust framing before uploading.
                </p>
              </div>
              <button
                type="button"
                disabled={busy === "upload"}
                onClick={() => setPendingCrop(null)}
                aria-label="Cancel logo crop"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-md text-[#949ca8] hover:text-bone"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-white/10 bg-[#08090a] p-3 flex flex-col items-center gap-2">
                <img
                  src={pendingCrop.prepared.previewDataUrl}
                  alt="Logo preview on dark badge"
                  className="w-24 h-24 rounded-lg object-cover border border-white/10"
                />
                <span className="text-[10px] font-mono text-[#949ca8]">Dark background</span>
              </div>
              <div className="rounded-lg border border-white/10 bg-[#f4f5f7] p-3 flex flex-col items-center gap-2">
                <img
                  src={pendingCrop.prepared.previewDataUrl}
                  alt="Logo preview on light badge"
                  className="w-24 h-24 rounded-lg object-cover border border-black/10"
                />
                <span className="text-[10px] font-mono text-slate-600">Light background</span>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="text-[#a0a6b2]">Horizontal position</span>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.05}
                  value={pendingCrop.offsetX}
                  onChange={(e) =>
                    void handleAdjustCrop({
                      zoom: pendingCrop.zoom,
                      offsetX: Number(e.target.value),
                      offsetY: pendingCrop.offsetY,
                    })
                  }
                  className="w-full accent-prism"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[#a0a6b2]">Vertical position</span>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.05}
                  value={pendingCrop.offsetY}
                  onChange={(e) =>
                    void handleAdjustCrop({
                      zoom: pendingCrop.zoom,
                      offsetX: pendingCrop.offsetX,
                      offsetY: Number(e.target.value),
                    })
                  }
                  className="w-full accent-prism"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[#a0a6b2]">Zoom ({pendingCrop.zoom.toFixed(1)}&times;)</span>
                <input
                  type="range"
                  min={1}
                  max={2.5}
                  step={0.1}
                  value={pendingCrop.zoom}
                  onChange={(e) =>
                    void handleAdjustCrop({
                      zoom: Number(e.target.value),
                      offsetX: pendingCrop.offsetX,
                      offsetY: pendingCrop.offsetY,
                    })
                  }
                  className="w-full accent-prism"
                />
              </label>
            </div>

            {error && (
              <p role="alert" className="text-xs text-rose-300">
                {error}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy === "upload"}
                onClick={() => setPendingCrop(null)}
                className="min-h-[44px] sm:min-h-[36px] px-3 rounded-md border border-white/10 text-xs text-[#a0a6b2] hover:text-bone disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void commitUpload(pendingCrop.prepared)}
                className="min-h-[44px] sm:min-h-[36px] px-4 rounded-md bg-prism hover:bg-prism-soft text-prism-ink text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {busy === "upload" && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Use &amp; Upload Logo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
