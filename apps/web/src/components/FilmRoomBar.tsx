import React, { useState } from "react";
import {
  Check,
  Compass,
  Crosshair,
  Link2,
  LogOut,
  MapPin,
  Radio,
  RefreshCw,
  Users,
} from "lucide-react";
import type { FilmRoomParticipant, FilmRoomRole } from "../lib/filmRoom";

export interface FilmRoomBarProps {
  roomId: string;
  role: FilmRoomRole;
  status: "connecting" | "connected" | "disconnected";
  transport: "supabase" | "broadcast_channel";
  participants: FilmRoomParticipant[];
  followHost: boolean;
  laserMode: boolean;
  pingMode: boolean;
  onCopyInvite: () => void;
  onToggleFollowHost: () => void;
  onResyncNow: () => void;
  onToggleLaser: () => void;
  onTogglePing: () => void;
  onLeave: () => void;
}

export const FilmRoomBar: React.FC<FilmRoomBarProps> = ({
  roomId,
  role,
  status,
  transport,
  participants,
  followHost,
  laserMode,
  pingMode,
  onCopyInvite,
  onToggleFollowHost,
  onResyncNow,
  onToggleLaser,
  onTogglePing,
  onLeave,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    onCopyInvite();
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const count = Math.max(1, participants.length);

  return (
    <div
      data-testid="film-room-bar"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-prism/30 bg-[#101412] px-2.5 sm:px-3 py-1.5 text-[11px]"
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-emerald-300 shrink-0">
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              status === "connected" ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
            }`}
          />
          {status === "connected" ? "LIVE FILM ROOM" : status.toUpperCase()}
        </span>
        <span className="font-mono text-bone font-semibold tracking-wider shrink-0">{roomId}</span>
        <span
          className="inline-flex items-center gap-1 text-ink-2 shrink-0"
          title={participants.map((p) => `${p.name} (${p.role})`).join(", ")}
        >
          <Users className="w-3 h-3 text-prism" aria-hidden="true" />
          <span>{count}</span>
        </span>
        <span className="hidden sm:inline-flex items-center gap-1 rounded px-1.5 py-0.5 bg-white/[0.05] text-ink-2 text-[10px] uppercase tracking-wide">
          <Radio className="w-2.5 h-2.5 text-prism" aria-hidden="true" />
          {role === "host" ? "Host (Coach)" : followHost ? "Synced to Coach" : "Free Cam"}
        </span>
        {transport === "broadcast_channel" && (
          <span className="hidden md:inline text-[10px] text-amber-300/80">
            Local tab sync
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {role === "host" && (
          <button
            type="button"
            data-testid="film-room-laser-btn"
            aria-pressed={laserMode}
            onClick={onToggleLaser}
            className={`inline-flex items-center gap-1 rounded-[5px] border px-2 py-1 text-[11px] font-medium transition-colors ${
              laserMode
                ? "border-prism/70 bg-prism/20 text-prism-hi"
                : "border-white/12 bg-[#161a1f] text-slate-200 hover:border-white/25"
            }`}
            title="Move pointer over map to broadcast a live laser dot to all viewers"
          >
            <Crosshair className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>Laser</span>
          </button>
        )}

        <button
          type="button"
          data-testid="film-room-ping-btn"
          aria-pressed={pingMode}
          onClick={onTogglePing}
          className={`inline-flex items-center gap-1 rounded-[5px] border px-2 py-1 text-[11px] font-medium transition-colors ${
            pingMode
              ? "border-sky-400/70 bg-sky-500/20 text-sky-200"
              : "border-white/12 bg-[#161a1f] text-slate-200 hover:border-white/25"
          }`}
          title="Click or tap on the map to drop a live radar ping visible to the room"
        >
          <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>Ping</span>
        </button>

        {role === "viewer" && (
          <>
            <button
              type="button"
              data-testid="film-room-freecam-btn"
              onClick={onToggleFollowHost}
              className={`inline-flex items-center gap-1 rounded-[5px] border px-2 py-1 text-[11px] font-medium transition-colors ${
                !followHost
                  ? "border-amber-400/60 bg-amber-500/15 text-amber-200"
                  : "border-white/12 bg-[#161a1f] text-slate-200 hover:border-white/25"
              }`}
              title={followHost ? "Unlock camera & timeline for Free Cam" : "Re-lock onto Coach's view"}
            >
              <Compass className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>{followHost ? "Free Cam" : "Follow Coach"}</span>
            </button>
            {!followHost && (
              <button
                type="button"
                onClick={onResyncNow}
                className="inline-flex items-center gap-1 rounded-[5px] border border-prism/50 bg-prism/15 px-2 py-1 text-[11px] font-medium text-prism-hi hover:bg-prism/25"
              >
                <RefreshCw className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>Re-sync</span>
              </button>
            )}
          </>
        )}

        <button
          type="button"
          data-testid="film-room-copy-btn"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded-[5px] border border-prism/40 bg-prism/15 px-2 py-1 text-[11px] font-medium text-prism-hi hover:bg-prism/25"
          title="Copy shareable Film Room invite link"
        >
          {copied ? (
            <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
          ) : (
            <Link2 className="w-3 h-3 shrink-0" aria-hidden="true" />
          )}
          <span>{copied ? "Copied" : "Invite"}</span>
        </button>

        <button
          type="button"
          data-testid="film-room-leave-btn"
          onClick={onLeave}
          className="inline-flex items-center gap-1 rounded-[5px] border border-rose-500/35 bg-rose-500/12 px-2 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-500/20"
          title={role === "host" ? "End Film Room for everyone" : "Leave Film Room"}
        >
          <LogOut className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>{role === "host" ? "End" : "Leave"}</span>
        </button>
      </div>
    </div>
  );
};
