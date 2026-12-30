import { describe, expect, it, vi } from "vitest";
import {
  createFilmRoomSession,
  generateFilmRoomCode,
  sanitizeFilmRoomCode,
  type FilmRoomPingEvent,
  type FilmRoomSyncState,
} from "../src/lib/filmRoom";

describe("filmRoom helpers & sync transport", () => {
  it("generates unambiguous 6-char room codes and sanitizes inputs", () => {
    const code = generateFilmRoomCode();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(sanitizeFilmRoomCode("  ab-12_cd ")).toBe("AB-12_CD");
    expect(sanitizeFilmRoomCode("x")).toBeNull();
    expect(sanitizeFilmRoomCode(null)).toBeNull();
  });

  it("syncs playback state, laser, and map pings across BroadcastChannel sessions", async () => {
    const receivedSync = vi.fn<(state: FilmRoomSyncState) => void>();
    const receivedPing = vi.fn<(ping: FilmRoomPingEvent) => void>();
    const syncRequested = vi.fn();

    const host = createFilmRoomSession({
      replayId: "replay-123",
      roomId: "TEST01",
      role: "host",
      userName: "CoachMarco",
      forceBroadcastChannel: true,
      handlers: {
        onSyncRequested: syncRequested,
        onPing: receivedPing,
      },
    });

    const viewer = createFilmRoomSession({
      replayId: "replay-123",
      roomId: "TEST01",
      role: "viewer",
      userName: "Player1",
      forceBroadcastChannel: true,
      handlers: {
        onSyncState: receivedSync,
      },
    });

    await new Promise((r) => setTimeout(r, 25));
    expect(syncRequested).toHaveBeenCalledTimes(1);

    host.sendSyncState({
      timeMs: 42_500,
      playing: true,
      speed: 1,
      camera: { zoom: 1.8, panX: 24, panY: -12 },
      layerMode: "tactical",
    });

    viewer.sendPing({ wx: 12.5, wz: -8.25 });

    await new Promise((r) => setTimeout(r, 25));

    expect(receivedSync).toHaveBeenCalledTimes(1);
    expect(receivedSync.mock.calls[0][0]).toMatchObject({
      timeMs: 42_500,
      playing: true,
      speed: 1,
      camera: { zoom: 1.8, panX: 24, panY: -12 },
      senderName: "CoachMarco",
    });

    expect(receivedPing).toHaveBeenCalledTimes(1);
    expect(receivedPing.mock.calls[0][0]).toMatchObject({
      wx: 12.5,
      wz: -8.25,
      senderName: "Player1",
    });

    host.endRoom();
    viewer.leave();
  });
});
