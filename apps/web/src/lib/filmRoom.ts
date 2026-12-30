import type { RealtimeChannel } from "@supabase/supabase-js";
import type { AnnotationGeometry } from "./api";
import { supabase } from "./supabaseClient";

export type FilmRoomRole = "host" | "viewer";

export interface FilmRoomParticipant {
  id: string;
  name: string;
  role: FilmRoomRole;
}

export interface FilmRoomCamera {
  zoom: number;
  panX: number;
  panY: number;
}

export interface FilmRoomSyncState {
  timeMs: number;
  playing: boolean;
  speed: number;
  camera: FilmRoomCamera;
  layerMode?: string;
  sentAtMs: number;
  senderId: string;
  senderName: string;
}

export interface FilmRoomLaserEvent {
  wx: number;
  wz: number;
  active: boolean;
  senderId: string;
  senderName: string;
  color: string;
}

export interface FilmRoomPingEvent {
  id: string;
  wx: number;
  wz: number;
  senderId: string;
  senderName: string;
  color: string;
  createdAtMs: number;
}

export interface FilmRoomStrokeItem {
  id: string;
  color: string;
  geometry: AnnotationGeometry;
}

export interface FilmRoomStrokesEvent {
  strokes: FilmRoomStrokeItem[];
  senderId: string;
}

export interface FilmRoomHandlers {
  onStatusChange?: (status: "connecting" | "connected" | "disconnected") => void;
  onParticipantsChange?: (participants: FilmRoomParticipant[]) => void;
  onSyncState?: (state: FilmRoomSyncState) => void;
  onLaser?: (laser: FilmRoomLaserEvent) => void;
  onPing?: (ping: FilmRoomPingEvent) => void;
  onStrokes?: (evt: FilmRoomStrokesEvent) => void;
  onSyncRequested?: () => void;
  onHostEnded?: () => void;
}

export interface FilmRoomSession {
  roomId: string;
  role: FilmRoomRole;
  transport: "supabase" | "broadcast_channel";
  participantId: string;
  sendSyncState: (state: Omit<FilmRoomSyncState, "sentAtMs" | "senderId" | "senderName">) => void;
  sendLaser: (laser: { wx: number; wz: number; active: boolean; color?: string }) => void;
  sendPing: (ping: { wx: number; wz: number; color?: string }) => FilmRoomPingEvent;
  sendStrokes: (strokes: FilmRoomStrokeItem[]) => void;
  requestSync: () => void;
  endRoom: () => void;
  leave: () => void;
}

const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateFilmRoomCode(length = 6): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = "";
  for (let i = 0; i < length; i++) {
    out += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
  }
  return out;
}

export function sanitizeFilmRoomCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
  if (cleaned.length < 4 || cleaned.length > 24) return null;
  return cleaned;
}

export function buildFilmRoomShareUrl(replayId: string, roomId: string, tMs?: number): string {
  if (typeof window === "undefined") return `/replays/${encodeURIComponent(replayId)}?room=${encodeURIComponent(roomId)}`;
  const url = new URL(`/replays/${encodeURIComponent(replayId)}`, window.location.origin);
  url.searchParams.set("room", roomId);
  if (typeof tMs === "number" && Number.isFinite(tMs) && tMs > 0) {
    url.searchParams.set("t", String(Math.round(tMs)));
  }
  return url.toString();
}

function makeParticipantId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().slice(0, 12);
  }
  return `u_${Math.random().toString(36).slice(2, 10)}`;
}

type WireEnvelope =
  | { type: "sync_state"; payload: FilmRoomSyncState }
  | { type: "laser"; payload: FilmRoomLaserEvent }
  | { type: "ping"; payload: FilmRoomPingEvent }
  | { type: "strokes"; payload: FilmRoomStrokesEvent }
  | { type: "request_sync"; payload: { senderId: string } }
  | { type: "host_ended"; payload: { senderId: string } }
  | { type: "presence_hello"; payload: FilmRoomParticipant }
  | { type: "presence_bye"; payload: { id: string } };

export interface CreateFilmRoomOptions {
  replayId: string;
  roomId: string;
  role: FilmRoomRole;
  userName: string;
  handlers: FilmRoomHandlers;
  forceBroadcastChannel?: boolean;
}

export function createFilmRoomSession(opts: CreateFilmRoomOptions): FilmRoomSession {
  const participantId = makeParticipantId();
  const safeName = (opts.userName || (opts.role === "host" ? "Coach" : "Player")).trim().slice(0, 32);
  const channelKey = `prism:filmroom:${opts.replayId}:${opts.roomId}`;
  const selfParticipant: FilmRoomParticipant = { id: participantId, name: safeName, role: opts.role };

  const useSupabase = !opts.forceBroadcastChannel && Boolean(supabase);
  let closed = false;
  let sbChannel: RealtimeChannel | null = null;
  let bc: BroadcastChannel | null = null;
  const localParticipants = new Map<string, FilmRoomParticipant>([[participantId, selfParticipant]]);

  const emitLocalParticipants = () => {
    opts.handlers.onParticipantsChange?.([...localParticipants.values()]);
  };

  const dispatchEnvelope = (env: WireEnvelope) => {
    if (closed) return;
    switch (env.type) {
      case "sync_state":
        if (env.payload.senderId !== participantId) opts.handlers.onSyncState?.(env.payload);
        break;
      case "laser":
        if (env.payload.senderId !== participantId) opts.handlers.onLaser?.(env.payload);
        break;
      case "ping":
        if (env.payload.senderId !== participantId) opts.handlers.onPing?.(env.payload);
        break;
      case "strokes":
        if (env.payload.senderId !== participantId) opts.handlers.onStrokes?.(env.payload);
        break;
      case "request_sync":
        if (env.payload.senderId !== participantId && opts.role === "host") {
          opts.handlers.onSyncRequested?.();
        }
        break;
      case "host_ended":
        if (env.payload.senderId !== participantId) opts.handlers.onHostEnded?.();
        break;
      case "presence_hello":
        if (env.payload.id !== participantId) {
          const existed = localParticipants.has(env.payload.id);
          localParticipants.set(env.payload.id, env.payload);
          emitLocalParticipants();
          if (!existed && bc) {
            bc.postMessage({ type: "presence_hello", payload: selfParticipant } satisfies WireEnvelope);
          }
        }
        break;
      case "presence_bye":
        if (localParticipants.delete(env.payload.id)) {
          emitLocalParticipants();
        }
        break;
    }
  };

  const sendEnvelope = (env: WireEnvelope) => {
    if (closed) return;
    if (sbChannel) {
      void sbChannel.send({
        type: "broadcast",
        event: env.type,
        payload: env.payload,
      });
    } else if (bc) {
      try {
        bc.postMessage(env);
      } catch {
        // Ignore closed channel
      }
    }
  };

  opts.handlers.onStatusChange?.("connecting");

  if (useSupabase && supabase) {
    sbChannel = supabase.channel(channelKey, {
      config: {
        broadcast: { self: false },
        presence: { key: participantId },
      },
    });

    const syncPresenceList = () => {
      if (!sbChannel) return;
      const state = sbChannel.presenceState<FilmRoomParticipant>();
      const byId = new Map<string, FilmRoomParticipant>();
      for (const entries of Object.values(state)) {
        for (const item of entries) {
          if (item && item.id) {
            byId.set(item.id, {
              id: item.id,
              name: item.name || "Member",
              role: item.role === "host" ? "host" : "viewer",
            });
          }
        }
      }
      if (!byId.has(participantId)) {
        byId.set(participantId, selfParticipant);
      }
      opts.handlers.onParticipantsChange?.([...byId.values()]);
    };

    sbChannel
      .on("broadcast", { event: "sync_state" }, ({ payload }) =>
        dispatchEnvelope({ type: "sync_state", payload: payload as FilmRoomSyncState }),
      )
      .on("broadcast", { event: "laser" }, ({ payload }) =>
        dispatchEnvelope({ type: "laser", payload: payload as FilmRoomLaserEvent }),
      )
      .on("broadcast", { event: "ping" }, ({ payload }) =>
        dispatchEnvelope({ type: "ping", payload: payload as FilmRoomPingEvent }),
      )
      .on("broadcast", { event: "strokes" }, ({ payload }) =>
        dispatchEnvelope({ type: "strokes", payload: payload as FilmRoomStrokesEvent }),
      )
      .on("broadcast", { event: "request_sync" }, ({ payload }) =>
        dispatchEnvelope({ type: "request_sync", payload: payload as { senderId: string } }),
      )
      .on("broadcast", { event: "host_ended" }, ({ payload }) =>
        dispatchEnvelope({ type: "host_ended", payload: payload as { senderId: string } }),
      )
      .on("presence", { event: "sync" }, syncPresenceList)
      .on("presence", { event: "join" }, syncPresenceList)
      .on("presence", { event: "leave" }, syncPresenceList)
      .subscribe((status) => {
        if (closed) return;
        if (status === "SUBSCRIBED") {
          opts.handlers.onStatusChange?.("connected");
          void sbChannel?.track(selfParticipant);
          if (opts.role === "viewer") {
            sendEnvelope({ type: "request_sync", payload: { senderId: participantId } });
          }
        } else if (status === "CLOSED" || status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          opts.handlers.onStatusChange?.("disconnected");
        }
      });
  } else if (typeof BroadcastChannel !== "undefined") {
    bc = new BroadcastChannel(channelKey);
    bc.onmessage = (ev) => {
      if (ev.data && typeof ev.data === "object" && "type" in ev.data) {
        dispatchEnvelope(ev.data as WireEnvelope);
      }
    };
    opts.handlers.onStatusChange?.("connected");
    emitLocalParticipants();
    sendEnvelope({ type: "presence_hello", payload: selfParticipant });
    if (opts.role === "viewer") {
      sendEnvelope({ type: "request_sync", payload: { senderId: participantId } });
    }
  } else {
    opts.handlers.onStatusChange?.("connected");
    emitLocalParticipants();
  }

  return {
    roomId: opts.roomId,
    role: opts.role,
    transport: useSupabase ? "supabase" : "broadcast_channel",
    participantId,
    sendSyncState(state) {
      sendEnvelope({
        type: "sync_state",
        payload: {
          ...state,
          sentAtMs: Date.now(),
          senderId: participantId,
          senderName: safeName,
        },
      });
    },
    sendLaser({ wx, wz, active, color = "#d4ff3b" }) {
      sendEnvelope({
        type: "laser",
        payload: { wx, wz, active, senderId: participantId, senderName: safeName, color },
      });
    },
    sendPing({ wx, wz, color = "#38bdf8" }) {
      const ping: FilmRoomPingEvent = {
        id: `${participantId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        wx,
        wz,
        senderId: participantId,
        senderName: safeName,
        color,
        createdAtMs: Date.now(),
      };
      sendEnvelope({ type: "ping", payload: ping });
      return ping;
    },
    sendStrokes(strokes) {
      sendEnvelope({
        type: "strokes",
        payload: { strokes, senderId: participantId },
      });
    },
    requestSync() {
      sendEnvelope({ type: "request_sync", payload: { senderId: participantId } });
    },
    endRoom() {
      if (opts.role === "host") {
        sendEnvelope({ type: "host_ended", payload: { senderId: participantId } });
      }
      this.leave();
    },
    leave() {
      if (closed) return;
      if (bc) {
        try {
          bc.postMessage({ type: "presence_bye", payload: { id: participantId } } satisfies WireEnvelope);
        } catch {
          // Ignore
        }
        bc.close();
        bc = null;
      }
      if (sbChannel && supabase) {
        const ch = sbChannel;
        sbChannel = null;
        void supabase.removeChannel(ch);
      }
      closed = true;
      opts.handlers.onStatusChange?.("disconnected");
    },
  };
}
